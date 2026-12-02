// Vegetables wholesale: a customer's credit limit. A customer with a limit cannot be billed on credit past it until they pay down; a premium customer
// gets an allowance over it (premiumGracePct %). The Vegetable admin may still allow one bill over the limit, with a reason (kept in the activity log).
// Cash taken with the bill does not count: only what is left owing.
'use strict';
const A = require('./vegAccounts');
const { fail } = require('../utils/http');

const rs = p => '₹' + (p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
// What the customer may owe at most (the limit, plus the premium allowance), or null when there is no limit.
const allowedOf = c => { const lim = (c && c.creditLimitPaise) || 0; return lim > 0 ? lim + (c.premium ? Math.round(lim * (Number(c.premiumGracePct) || 0) / 100) : 0) : null; };
// The admin's reason for going over the limit: sent as the X-Credit-Override header (any bill screen) or overLimitReason in the body.
const overrideOf = req => { let h = req.get ? req.get('x-credit-override') : ''; try { h = decodeURIComponent(h || ''); } catch (e) { /* keep as sent */ } return String(h || (req.body && req.body.overLimitReason) || '').trim().slice(0, 200); };

// A customer who stopped buying: owes, their last bill is more than `days` days old and nothing was paid since it (HIGH on Credit stopped buying). Null when not.
async function stoppedBuying(c, days) {
  const M = require('../models'), { today, diffDays } = require('../utils/dates');
  if (!c || c.shopNo === 'CASH' || !(((await A.balanceOf(c)).duePaise || 0) > 0)) return null;
  const last = await M.VegInvoice.findOne({ customerId: c.id, status: 'posted' }).sort({ date: -1, _id: -1 }).select('date invoiceNo').lean();
  if (!last) return null;
  const since = diffDays(last.date, today());
  if (since <= days) return null;
  const paid = await M.VegPayment.exists({ kind: 'in', status: 'posted', mode: { $ne: 'deduction' }, partyId: c.id, date: { $gte: last.date } });
  return paid ? null : { lastBill: last.date, lastBillNo: last.invoiceNo, days: since };
}
// Throws (409, code credit_limit) when billing addPaise more on credit takes the customer past what they may owe; returns null when within, or
// { …figures, reason } when the Vegetable admin allowed it over the limit (to put in the bill's audit).
async function assertCredit(req, c, addPaise) {
  // Stop billing (the Super Admin's switch): a customer who stopped buying gets no bill left owing until they pay something. A bill paid in full now is not stopped.
  if (addPaise > 0) {
    const s = await require('./vegStore').vegSettings();
    if (s.stopStoppedBuyers) {
      const days = Number(s.stopStoppedDays) || 3, st = await stoppedBuying(c, days);
      if (st) fail(`Billing ${c.name} on credit is stopped: no bill for ${st.days} days (last ${st.lastBillNo || ''} on ${st.lastBill.split('-').reverse().join('-')}) and nothing paid since. Collect a payment first (any amount), or bill it paid in full now.`, 409, { code: 'stopped_buying', ...st });
    }
  }
  const allowed = allowedOf(c);
  if (allowed === null || !(addPaise > 0)) return null;
  const due = (await A.balanceOf(c)).duePaise || 0, after = due + addPaise;
  if (after <= allowed) return null;
  const info = { customer: c.name, duePaise: due, billPaise: addPaise, afterPaise: after, limitPaise: c.creditLimitPaise, allowedPaise: allowed, premium: !!c.premium };
  const admin = req.user.permissions.includes('vegapprove'), reason = overrideOf(req);
  if (reason) {
    if (!admin) fail('Only the Vegetable admin can bill over the credit limit', 403);
    if (reason.length < 5) fail('Give the reason for billing over the credit limit (at least 5 letters)');
    return { ...info, reason };
  }
  fail(`${c.name} is over the credit limit: owes ${rs(due)}, with this bill (${rs(addPaise)}) ${rs(after)}; the limit is ${rs(c.creditLimitPaise)}${allowed > c.creditLimitPaise ? `, ${rs(allowed)} with the premium allowance` : ''}. `
    + (admin ? 'Collect a payment first, or allow this bill over the limit with a reason.' : 'Collect a payment first, or ask the Vegetable admin to allow it.'), 409, { code: 'credit_limit', canOverride: admin, ...info });
}

module.exports = { allowedOf, assertCredit, overrideOf, stoppedBuying };
