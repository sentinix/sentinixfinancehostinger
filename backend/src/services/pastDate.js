// Past dates (Chit and Vegetables): only the Super Admin (and, in Vegetables, the Vegetable Admin) keys in or changes entries of an earlier day freely. Anyone else works on today; an earlier day needs a
// Super Admin approval for that date (models/DateUnlock.js), usable by the one who asked on the day it was approved. Collection staff cannot ask, so for them it is
// always today. Dates are 'YYYY-MM-DD' in India time.
const { DateUnlock } = require('../models');
const { today, addDays } = require('../utils/dates');
const { fail } = require('../utils/http');

const NAME = { chit: 'Chit', veg: 'Vegetables' };
// The Super Admin, or in Vegetables whoever holds 'change like the Super Admin' (vegsuperedit: the head of Vegetables): earlier days are open to them.
const superFor = (user, business) => !!user && (!!user.isAdmin || (business === 'veg' && (user.permissions || []).includes('vegsuperedit')));
const dmy = d => d.split('-').reverse().join('-');

async function dateAllowed(user, business, date) {
  if (!date || (user && user.isAdmin)) return true;
  if (superFor(user, business)) return true;   // the Vegetable Head: earlier days of Vegetables like the Super Admin
  if (business === 'veg' && user && (user.permissions || []).includes('vegapprove')) return true;   // the Vegetable Admin keys in and corrects earlier days of Vegetables without asking
  const t = today();
  if (date >= t) return true;   // today (a future date is refused by the caller's own check)
  return !!(await DateUnlock.exists({ business, date, requestedBy: user.username, status: 'approved', validOn: t }));
}
// Refuses (403, code 'past_date') an earlier day the user has no approval for today.
async function assertDate(user, business, date, what = 'Entries') {
  if (await dateAllowed(user, business, date)) return;
  fail(`${what} for ${dmy(date)} (a past date) need the Super Admin's approval. Ask for it in ${NAME[business]} → Past-date approvals; once approved you can do it today.`, 403,
    { code: 'past_date', business, date });
}
// A Vegetables bill (wholesale, Retail or Order) may be changed on its own day and the next day. After that only the Super Admin changes it, or one
// the Super Admin gave a Past-date approval for the bill's date (asked in Vegetables → Past-date approvals, used on the day it was approved).
const billOpen = date => !date || date >= addDays(today(), -1);   // the bill's day or the next day
const approvedFor = async (user, date) => !!(user && await DateUnlock.exists({ business: 'veg', date, requestedBy: user.username, status: 'approved', validOn: today() }));
async function assertBillDay(user, date) {
  if (billOpen(date) || superFor(user, 'veg') || await approvedFor(user, date)) return;
  fail(`This bill is of ${dmy(date)}: a bill can be changed on its own day and the next day only. Ask the Super Admin for ${dmy(date)} in Vegetables → Past-date approvals; once approved you can change it today.`, 403,
    { code: 'past_bill', business: 'veg', date });
}
// The PRICE and the LESS of a bill (its rates, a line's discount, the bill's less amount) change on the bill's own day only (or a bill dated ahead, tomorrow's
// load). After that only the Super Admin and the Vegetable Head (change like the Super Admin) change them on the bill; the Vegetable Admin, the Vegetable
// Manager and the others correct the price in the Arrival (Arrival register → Correct), which changes the bill with it (fromArrival). No past-date approval
// opens it. oldLines / newLines: the bill's lines before and after ({ lineId, ratePaise, discountPaise }); a line only added is not a change. oldLess / newLess: paise.
async function assertPastPrice(user, date, oldLines, newLines, { oldLess, newLess, fromArrival = false } = {}) {
  if (fromArrival || superFor(user, 'veg') || !date || date >= today()) return;
  // A line is matched by its id, or (a bill whose lines are made again on edit: Retail and Order bills) by its vegetable: a rate or discount not among that vegetable's is a change.
  const was = new Map((oldLines || []).map(l => [l.lineId, l])), same = (l, o) => (l.ratePaise || 0) === (o.ratePaise || 0) && (l.discountPaise || 0) === (o.discountPaise || 0);
  const moved = (newLines || []).find(l => { const o = was.get(l.lineId); if (o) return !same(l, o); const of = (oldLines || []).filter(x => x.itemId && x.itemId === l.itemId); return of.length > 0 && !of.some(x => same(l, x)); });
  const lessMoved = oldLess !== undefined && newLess !== undefined && (oldLess || 0) !== (newLess || 0);
  if (!moved && !lessMoved) return;
  fail(`This bill is of ${dmy(date)}, an earlier day: its ${moved ? `price (${moved.itemName || 'a line'})` : 'less amount'} is changed on the bill's own day only. Correct the price in the Arrival (Arrival register → Correct): the bill is corrected with it. The Super Admin or the Vegetable Head can change it here.`, 403,
    { code: 'past_price', business: 'veg', date });
}
// Money received by UPI on an earlier day: the Vegetable Collector records it on the day it came in (the bank / UPI statement shows that day), without a
// past-date approval. Cash and the other modes keep the rule above (today, or an approval). A date ahead is refused by the caller's own check.
const UPI_PAST_ROLES = ['vegcollector'];
async function assertPayDate(user, date, mode, what = 'Payments') {
  if (mode === 'upi' && user && UPI_PAST_ROLES.includes(user.roleId)) return;
  await assertDate(user, 'veg', date, what);
}
// Express middleware: checks the date in the request body (when one is sent).
const bodyDate = (business, what) => async (req, res, next) => { const d = String((req.body || {}).date || '').trim(); if (d) await assertDate(req.user, business, d, what); next(); };
// Express middleware: only the Super Admin.
const superAdmin = (req, res, next) => { if (!req.user || !req.user.isAdmin) fail('Only the Super Admin can change or reverse this', 403, { code: 'super_admin' }); next(); };
// Express middleware: the Super Admin, or in that business whoever changes like the Super Admin.
const superOf = business => (req, res, next) => { if (!superFor(req.user, business)) fail('Only the Super Admin can change or reverse this', 403, { code: 'super_admin' }); next(); };

module.exports = { dateAllowed, assertDate, assertPayDate, assertBillDay, assertPastPrice, bodyDate, superAdmin, superOf, superFor };
