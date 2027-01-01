// Past dates: only the Owner keys in or changes entries of an earlier day freely. Anyone else works on today; an earlier day needs the Owner's approval for that date
// (models/DateUnlock.js), usable by the one who asked on the day it was approved. A Cashier and collection staff cannot ask, so for them it is always today.
// Chit and Investor Borrowings: everyone but the Owner. Finance, and Cash & Expenses: the Manager and the Cashier (older roles work there as before). Dates are 'YYYY-MM-DD' in India time.
const { DateUnlock } = require('../models');
const { today } = require('../utils/dates');
const { fail } = require('../utils/http');

const NAME = { chit: 'Chit', finance: 'Finance', investors: 'Investor Borrowings', cash: 'Cash & Expenses' };
// Who may ask for an approval, business by business.
const ASKERS = { chit: ['auction'], finance: ['finance', 'financeapprove'], investors: ['invborrow'], cash: ['cashentry', 'expenses'] };
const held = (user, business) => !user.isAdmin && (['chit', 'investors'].includes(business) || ['MANAGER', 'CASHIER'].includes(user.role));
const canAsk = (user, business) => held(user, business) && user.role !== 'CASHIER' && ASKERS[business].some(k => user.permissions.includes(k));
// A Finance receipt or Not paid remark of an earlier day goes to the Owner by itself (controllers/financeController.js), a Cashier's too: that one entry is approved, the date stays closed.
const canSend = (user, business) => business === 'finance' && held(user, business) && user.permissions.includes('financecollect');
const dmy = d => d.split('-').reverse().join('-');

async function dateAllowed(user, business, date) {
  if (!date || !user || !held(user, business)) return !!user || !date;
  const t = today();
  if (date >= t) return true;   // today (a future date is refused by the caller's own check)
  if (user.role === 'CASHIER') return false;
  return !!(await DateUnlock.exists({ business, date, requestedBy: user.username, status: 'approved', validOn: t }));
}
// Refuses (403, code 'past_date') an earlier day the user has no approval for today.
async function assertDate(user, business, date, what = 'Entries') {
  if (await dateAllowed(user, business, date)) return;
  fail(canAsk(user, business) ? `${what} for ${dmy(date)} (a past date) need the Owner's approval. Ask for it in Approvals (Past dates) → ${NAME[business]}; once approved you can do it today.`
    : `${what} for ${dmy(date)} (a past date) cannot be added or changed with your login. Ask the Manager or the Owner.`, 403, { code: 'past_date', business, date });
}
// Express middleware: checks the date in the request body (when one is sent).
const bodyDate = (business, what, field = 'date') => async (req, res, next) => { const d = String((req.body || {})[field] || '').trim(); if (d) await assertDate(req.user, business, d, what); next(); };
// Express middleware: checks the date of the record about to be changed. dateOf: its date, when that is not `date`. A record that is not there is left to the controller (404).
const recordDate = (business, model, param, what, dateOf = x => x.date) => async (req, res, next) => {
  const x = await require('../models')[model].findOne({ id: String(req.params[param] || '') }).lean();
  if (x) await assertDate(req.user, business, dateOf(x, req), what);
  next();
};
// Express middleware: only the Owner.
const superAdmin = (req, res, next) => { if (!req.user || !req.user.isAdmin) fail('Only the Owner can change or reverse this', 403, { code: 'super_admin' }); next(); };
// Express middleware: the Owner, or the Manager ('correct') for an entry of today or of a day the Owner approved.
const correct = (model, param, what, dateOf) => { const check = recordDate('chit', model, param, what, dateOf);
  return async (req, res, next) => { if (!req.user.isAdmin && !req.user.permissions.includes('correct')) fail('Only the Owner can change or reverse this', 403, { code: 'super_admin' }); await check(req, res, next); }; };
module.exports = { NAME, ASKERS, canAsk, canSend, dateAllowed, assertDate, bodyDate, recordDate, superAdmin, correct };
