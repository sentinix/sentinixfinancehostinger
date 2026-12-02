// Vegetables wholesale: checking what the browser sends. Every message is written for the person at the counter. Pure (no database).
'use strict';
const V = require('./vegBook');
const { toPaise } = require('./money');
const { normalizePhone } = require('./phone');
const { today, isDate, diffDays } = require('../utils/dates');
const { fail } = require('../utils/http');

const MODES = ['cash', 'upi', 'bank', 'other'];
const text = (v, max = 80) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max);
const cap = s => s[0].toUpperCase() + s.slice(1);
const strip = ({ _id, tenantId, updatedAt, ...rest }) => rest;
const has = (req, ...ks) => ks.some(k => req.user.permissions.includes(k));

// Rupees → paise. zero: allow 0 (and blank as 0).
function money(v, what, { zero = false } = {}) {
  if ((v === undefined || v === null || v === '') && zero) return 0;
  let p;
  try { p = toPaise(v); } catch (e) { return fail(`Enter ${what} as an amount of money (at most 2 decimals)`); }
  if (p < 0 || (!zero && p === 0)) fail(`${cap(what)} must be more than zero`);
  return p;
}
// A signed amount (an opening balance).
function signedMoney(v, what) {
  if (v === undefined || v === null || v === '') return 0;
  try { return toPaise(v); } catch (e) { return fail(`Enter ${what} as an amount of money`); }
}
// kg → thousandths. zero: allow 0.
function qty(v, what = 'the quantity', { zero = false } = {}) {
  if ((v === undefined || v === null || v === '') && zero) return 0;
  let m;
  try { m = V.toMilli(v); } catch (e) { return fail(`Enter ${what} in kg (at most 3 decimals)`); }
  if (!zero && !(m > 0)) fail(`${cap(what)} must be more than zero`);
  return m;
}
const count = (v, what = 'trays') => { const n = v === undefined || v === '' || v === null ? 0 : Number(v); return Number.isInteger(n) && n >= 0 && n <= 1e6 ? n : fail(`Enter ${what} as a whole number`); };
// A business date: a real date, not in the future, at most a year back.
function dateOf(v, what = 'The date', { ahead = 0 } = {}) {   // ahead: days after today allowed (a Load invoice of the next day's load)
  const t = today(), d = v ? String(v) : t;
  if (!isDate(d)) fail(`${what} is not a valid date`);
  if (d > require('../utils/dates').addDays(t, ahead)) fail(ahead ? `${what} can be up to ${ahead === 1 ? 'tomorrow' : ahead + ' days ahead'}, not later` : `${what} cannot be in the future`);
  if (diffDays(d, t) > 366) fail(`${what} is more than a year ago`);
  return d;
}
const optDate = (v, what) => (v ? (isDate(String(v)) ? String(v) : fail(`${what} is not a valid date`)) : '');
const modeOf = v => (MODES.includes(v) ? v : fail('Choose how the money moved: cash, UPI, bank or other'));
const reasonOf = v => { const r = text(v, 200); return r.length >= 5 ? r : fail('Give a reason (at least 5 letters)'); };
// The reason for an edit: optional (kept in the history and the activity log when given). Deletes and cancels still need reasonOf.
const editReasonOf = v => text(v, 200);
const phoneOf = v => { const p = normalizePhone(v); if (p && !/^\d{10}$/.test(p)) fail('Phone number: 10 digits'); return p; };
// A date range from the query: default the last `days` days, at most a year.
function rangeOf(q, days = 7) {
  const t = today(), to = isDate(q.to) ? q.to : t, from = isDate(q.from) ? q.from : require('../utils/dates').addDays(to, -(days - 1));
  if (from > to) fail('The from date is after the to date');
  if (diffDays(from, to) > 366) fail('Choose at most a year');
  return { from, to };
}
const lineIdOf = () => 'l' + Math.random().toString(36).slice(2, 9);

// The front desk (vegdesk and no other Vegetables permission): it sees only what it entered itself.
const deskOnly = req => has(req, 'vegdesk') && !has(req, 'veg', 'vegview', 'vegapprove', 'vegreports', 'vegcollect', 'vegpurchase', 'vegsell');
// The day's entries: whoever holds 'edit and delete the day's entries' (vegdayedit) changes any entry dated today, made by anyone (earlier days stay with the admin).
const dayEdit = (req, date) => has(req, 'vegdayedit') && !!date && date === require('../utils/dates').today();
module.exports = { dayEdit, MODES, text, strip, has, deskOnly, money, signedMoney, qty, count, dateOf, optDate, modeOf, reasonOf, editReasonOf, phoneOf, rangeOf, lineIdOf };
