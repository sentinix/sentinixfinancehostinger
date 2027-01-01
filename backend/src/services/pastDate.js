// Past dates (Chit): only the Super Admin keys in or changes entries of an earlier day freely. Anyone else works on today; an earlier day needs a
// Super Admin approval for that date (models/DateUnlock.js), usable by the one who asked on the day it was approved. Collection staff cannot ask, so for them it is
// always today. Dates are 'YYYY-MM-DD' in India time.
const { DateUnlock } = require('../models');
const { today } = require('../utils/dates');
const { fail } = require('../utils/http');

const NAME = { chit: 'Chit' };
const dmy = d => d.split('-').reverse().join('-');

async function dateAllowed(user, business, date) {
  if (!date || (user && user.isAdmin)) return true;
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
// Express middleware: checks the date in the request body (when one is sent).
const bodyDate = (business, what) => async (req, res, next) => { const d = String((req.body || {}).date || '').trim(); if (d) await assertDate(req.user, business, d, what); next(); };
// Express middleware: only the Super Admin.
const superAdmin = (req, res, next) => { if (!req.user || !req.user.isAdmin) fail('Only the Super Admin can change or reverse this', 403, { code: 'super_admin' }); next(); };
module.exports = { dateAllowed, assertDate, bodyDate, superAdmin };
