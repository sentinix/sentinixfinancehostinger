// Checking what the browser sends (Property). Every message is written for the person at the counter. Pure (no database).
'use strict';
const { toPaise } = require('./money');
const { normalizePhone } = require('./phone');
const { today, isDate, addDays, diffDays } = require('../utils/dates');
const { fail } = require('../utils/http');

const MODES = ['cash', 'upi', 'bank', 'other'];
const text = (v, max = 80) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max);
const cap = s => s[0].toUpperCase() + s.slice(1);
const strip = ({ _id, tenantId, updatedAt, ...rest }) => rest;

// Rupees → paise. zero: allow 0 (and blank as 0).
function money(v, what, { zero = false } = {}) {
  if ((v === undefined || v === null || v === '') && zero) return 0;
  let p;
  try { p = toPaise(v); } catch (e) { return fail(`Enter ${what} as an amount of money (at most 2 decimals)`); }
  if (p < 0 || (!zero && p === 0)) fail(`${cap(what)} must be more than zero`);
  return p;
}
// A business date: a real date, not in the future (or at most `ahead` days), at most a year back.
function dateOf(v, what = 'The date', { ahead = 0 } = {}) {
  const t = today(), d = v ? String(v) : t;
  if (!isDate(d)) fail(`${what} is not a valid date`);
  if (d > addDays(t, ahead)) fail(ahead ? `${what} can be up to ${ahead === 1 ? 'tomorrow' : ahead + ' days ahead'}, not later` : `${what} cannot be in the future`);
  if (diffDays(d, t) > 366) fail(`${what} is more than a year ago`);
  return d;
}
const modeOf = v => (MODES.includes(v) ? v : fail('Choose how the money moved: cash, UPI, bank or other'));
const reasonOf = v => { const r = text(v, 200); return r.length >= 5 ? r : fail('Give a reason (at least 5 letters)'); };
const phoneOf = v => { const p = normalizePhone(v); if (p && !/^\d{10}$/.test(p)) fail('Phone number: 10 digits'); return p; };
// A date range from the query: default the last `days` days, at most a year.
function rangeOf(q, days = 7) {
  const t = today(), to = isDate(q.to) ? q.to : t, from = isDate(q.from) ? q.from : addDays(to, -(days - 1));
  if (from > to) fail('The from date is after the to date');
  if (diffDays(from, to) > 366) fail('Choose at most a year');
  return { from, to };
}
module.exports = { text, strip, money, dateOf, modeOf, reasonOf, phoneOf, rangeOf };
