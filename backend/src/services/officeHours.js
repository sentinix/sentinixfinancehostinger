'use strict';
// Office hours and home access (out-of-hours access), per employee. Nothing here looks at the network, the IP address or the place the employee is in:
// "home access" only means "outside the employee's office hours".
//
// During office hours an employee uses every menu their role allows (the role's permissions still decide every action). Outside office hours only the
// areas (menus) an administrator ticked for them are open; every other API call is refused with 403 (code 'out_of_hours'). The Super Admin is never
// restricted, and an employee with office hours switched off (the default) is not either. The rules are read from the database on every request, so a
// session that crosses the closing time, a token refreshed or a change made by the administrator takes effect on the very next request.

// The areas: the menus (each business as one) and Administration. Shared with the frontend (same keys).
const AREAS = [
  ['chit', 'Chit'], ['finance', 'Finance'], ['investors', 'Investor Borrowings'], ['ledger', 'Chit + Finance Ledger'], ['property', 'Property'], ['expenses', 'Expenses'], ['admin', 'Administration (users, roles, options, activity, backup)']
];
const AREA_KEYS = AREAS.map(a => a[0]);

// What every signed-in screen needs whatever the time: signing in and out, the app's start-up data and the lists other screens look things up in (read only).
const COMMON = [/^\/auth\//, /^\/state$/, /^\/health$/, /^\/brand$/, /^\/today$/, /^\/date-unlocks(\/|$)/];   // /today: each of its parts checks its own screen's area itself (controllers/todayController.js).
const COMMON_GET = [/^\/settings$/, /^\/modes$/, /^\/collectors$/, /^\/collection-agents$/];
// Each API path's area (the first that matches). A path in none of them is refused outside office hours (closed by default).
const RULES = [
  [/^\/(chit|cash|chits|members|payments|schemes|blocks|dayclose|reports|collectors|modes)(\/|$)/, 'chit'],   // cash: Cash Management, the Chit company's cash
  [/^\/finance(\/|$)/, 'finance'], [/^\/investors(\/|$)/, 'investors'], [/^\/client-ledger(\/|$)/, 'ledger'], [/^\/property(\/|$)/, 'property'], [/^\/expenses(\/|$)/, 'expenses'],
  [/^\/(collection-agents|users|roles|audit|backup|reset|settings|brand)(\/|$)/, 'admin']
];
function areaOf(method, path) {
  const p = String(path || '').split('?')[0];
  if (COMMON.some(re => re.test(p))) return 'common';
  if (String(method).toUpperCase() === 'GET' && COMMON_GET.some(re => re.test(p))) return 'common';
  const r = RULES.find(([re]) => re.test(p));
  return r ? r[1] : '';
}

// Settings: { enforce, days: [0..6] (0 Sunday), start: 'HH:MM', end: 'HH:MM', tz, homeAreas: [area], exceptionUntil: ISO, exceptionReason }.
const DEFAULTS = { enforce: false, days: [1, 2, 3, 4, 5, 6], start: '09:00', end: '18:00', tz: 'Asia/Kolkata', homeAreas: [] };
const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const minutes = hm => { const m = HM.exec(String(hm || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const validTz = tz => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(); return true; } catch (e) { return false; } };
// The day of the week (0 Sunday) and the minute of the day at `now` in that time zone.
function localNow(now, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(x => [x.type, x.value]));
  return { dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday), min: Number(parts.hour) * 60 + Number(parts.minute) };
}
// Inside office hours: the start is in, the end is out ([start, end)). An overnight shift (end before start, e.g. 20:00–06:00) belongs to the day it starts on.
function inOffice(cfg, now = new Date()) {
  const c = { ...DEFAULTS, ...(cfg || {}) }, s = minutes(c.start), e = minutes(c.end), days = c.days || [];
  if (s == null || e == null || s === e) return false;
  const { dow, min } = localNow(now, validTz(c.tz) ? c.tz : DEFAULTS.tz);
  if (s < e) return days.includes(dow) && min >= s && min < e;
  if (min >= s) return days.includes(dow);
  if (min < e) return days.includes((dow + 6) % 7);
  return false;
}
// The employee's access now: restricted (rules apply), inHours, an exception running, and the areas open outside hours.
function accessNow(user, { isAdmin = false } = {}, now = new Date()) {
  // A Mongoose document's sub-document does not spread into its fields (only its internals): read it as a plain object first.
  const raw = (user && user.access) || {}, a = { ...DEFAULTS, ...(typeof raw.toObject === 'function' ? raw.toObject() : raw) };
  const restricted = !isAdmin && !!a.enforce, exception = !!(a.exceptionUntil && new Date(a.exceptionUntil) > now);
  const inHours = restricted ? inOffice(a, now) : true;
  return { restricted, inHours, exception, open: !restricted || inHours || exception, homeAreas: (a.homeAreas || []).filter(k => AREA_KEYS.includes(k)),
    days: a.days, start: a.start, end: a.end, tz: a.tz, exceptionUntil: exception ? a.exceptionUntil : '' };
}
// May this request go ahead? Outside office hours (and no exception running) only the common paths and the home areas.
function allowed(access, method, path) {
  if (access.open) return { ok: true };
  const area = areaOf(method, path);
  if (area === 'common' || (area && access.homeAreas.includes(area))) return { ok: true, area };
  return { ok: false, area };
}
// Cleans settings sent by an administrator (refuses wrong ones).
function cleanSettings(b, fail) {
  const days = Array.isArray(b.days) ? [...new Set(b.days.map(Number))].filter(d => Number.isInteger(d) && d >= 0 && d <= 6).sort() : DEFAULTS.days;
  const start = String(b.start || DEFAULTS.start), end = String(b.end || DEFAULTS.end), tz = String(b.tz || DEFAULTS.tz);
  if (minutes(start) == null || minutes(end) == null) fail('Enter the office opening and closing times as HH:MM (24 hours)');
  if (minutes(start) === minutes(end)) fail('The opening and closing times cannot be the same');
  if (!validTz(tz)) fail('Choose a valid time zone (e.g. Asia/Kolkata)');
  if (b.enforce && !days.length) fail('Choose at least one working day');
  const homeAreas = (Array.isArray(b.homeAreas) ? b.homeAreas : []).map(String).filter(k => AREA_KEYS.includes(k));
  return { enforce: !!b.enforce, days, start, end, tz, homeAreas: [...new Set(homeAreas)] };
}

module.exports = { AREAS, AREA_KEYS, DEFAULTS, areaOf, inOffice, accessNow, allowed, cleanSettings, minutes };
