// Vegetables wholesale: who to follow up for money. Every customer who owes, with their credit limit, how much of it they use and how many days it is since they last
// paid; no payment for more than NO_PAY_DAYS days, or over the credit limit, is a HIGH alert. The report and the dashboard share this one place.
'use strict';
const M = require('../models');
const A = require('./vegAccounts');
const { allowedOf } = require('./vegCredit');
const { today, diffDays } = require('../utils/dates');

const NO_PAY_DAYS = 3;   // more than this many days without receiving money from a customer who owes is a high alert
const RANK = { HIGH: 0, WATCH: 1, OK: 2 };

// The level and the reasons for one customer. due: what they owe (paise); limitPaise, allowedPaise (limit + premium allowance, or null); days: since they last paid (null: unknown).
function levelOf({ duePaise, limitPaise, allowedPaise, days }) {
  const why = []; let level = 'OK';
  const over = allowedPaise !== null && duePaise > allowedPaise, usedPct = limitPaise > 0 ? Math.round(duePaise * 100 / limitPaise) : null;
  if (over) { level = 'HIGH'; why.push('Over the credit limit'); }
  else if (usedPct !== null && usedPct >= 80) { level = 'WATCH'; why.push(`${usedPct}% of the credit limit used`); }
  if (days === null) { if (level === 'OK') level = 'WATCH'; why.push('No payment or bill date to count from'); }
  else if (days > NO_PAY_DAYS) { level = 'HIGH'; why.push(`No money received for ${days} days`); }
  else if (days >= NO_PAY_DAYS - 1 && level === 'OK') { level = 'WATCH'; why.push(`No money received for ${days} days`); }
  return { level, why: why.join(' · '), usedPct, over };
}

// One row per customer who owes, worst first. opts.customerId / opts.shopNo narrow it.
async function followUpRows(opts = {}) {
  const f = { kind: 'customer' }; if (opts.customerId) f.id = opts.customerId; if (opts.shopNo) f.shopNo = String(opts.shopNo).toUpperCase();
  const owing = (await A.partiesWithBalances(f)).filter(c => c.duePaise > 0), ids = owing.map(c => c.id), t = today();
  const lastPaid = new Map(), firstBill = new Map();
  for (const p of await M.VegPayment.find({ kind: 'in', status: 'posted', mode: { $ne: 'deduction' }, partyId: { $in: ids } }).select('partyId date').lean()) if (!lastPaid.has(p.partyId) || lastPaid.get(p.partyId) < p.date) lastPaid.set(p.partyId, p.date);
  for (const i of await M.VegInvoice.find({ customerId: { $in: ids }, status: 'posted' }).select('customerId date').lean()) if (!firstBill.has(i.customerId) || firstBill.get(i.customerId) > i.date) firstBill.set(i.customerId, i.date);
  const rows = owing.map(c => {
    const paid = lastPaid.get(c.id) || '', since = paid || firstBill.get(c.id) || '', days = since ? Math.max(0, diffDays(since, t)) : null;
    const limitPaise = c.creditLimitPaise || 0, allowedPaise = allowedOf(c), v = levelOf({ duePaise: c.duePaise, limitPaise, allowedPaise, days });
    return { customerId: c.id, shopNo: c.shopNo, customer: c.name, phone: c.phone, place: c.place || '', duePaise: c.duePaise, creditLimitPaise: limitPaise, usedPct: v.usedPct, lastPaid: paid, days, alert: v.level, why: v.why, over: v.over };
  });
  rows.sort((a, b) => RANK[a.alert] - RANK[b.alert] || (b.days === null ? -1 : a.days === null ? 1 : b.days - a.days) || b.duePaise - a.duePaise);
  return rows;
}

module.exports = { followUpRows, levelOf, NO_PAY_DAYS };
