'use strict';
// Office hours and home access (out-of-hours access), per employee. Nothing here looks at the network, the IP address or the place the employee is in:
// "home access" only means "outside the employee's office hours".
//
// During office hours an employee uses every menu their role allows (the role's permissions still decide every action). Outside office hours only the
// areas (menus) an administrator ticked for them are open; every other API call is refused with 403 (code 'out_of_hours'). The Super Admin is never
// restricted, and an employee with office hours switched off (the default) is not either. The rules are read from the database on every request, so a
// session that crosses the closing time, a token refreshed or a change made by the administrator takes effect on the very next request.

// The areas: the menus (Vegetables by its menu groups; the other businesses as one each) and Administration. Shared with the frontend (same keys).
const AREAS = [
  ['veg.dashboard', 'Vegetables · Dashboard'], ['veg.arrivals', 'Vegetables · Arrivals (load invoice, load stock, arrival entry, billing)'],
  ['veg.sales', 'Vegetables · Sales (retail, order, credit bills, invoices, returns, rates)'], ['veg.patti', 'Vegetables · Patti (rate fixing, Farmer Patti, pending)'],
  ['veg.stock', 'Vegetables · Stock (stock, trays, wastage)'], ['veg.money', 'Vegetables · Money (payments, dues, vehicle rent, expenses)'],
  ['veg.reports', 'Vegetables · Reports'], ['veg.masters', 'Vegetables · Masters (farmers, customers, vegetables, settings)'],
  ['chit', 'Chit'], ['finance', 'Finance'], ['investors', 'Investor Borrowings'], ['ledger', 'Chit + Finance Ledger'], ['property', 'Property'], ['expenses', 'Expenses'], ['admin', 'Administration (users, roles, options, activity, backup)']
];
const AREA_KEYS = AREAS.map(a => a[0]);

// What every signed-in screen needs whatever the time: signing in and out, the app's start-up data and the lists other screens look things up in (read only).
const COMMON = [/^\/auth\//, /^\/state$/, /^\/health$/, /^\/brand$/, /^\/today$/, /^\/public\//, /^\/date-unlocks(\/|$)/];   // /today: each of its parts checks its own screen's area itself (controllers/todayController.js). /public/: the owner's rate link (no sign-in, before office hours apply)
const COMMON_GET = [/^\/veg\/items(\/|$)/, /^\/veg\/parties(\/|$)/, /^\/veg\/settings$/, /^\/settings$/, /^\/modes$/, /^\/collectors$/, /^\/collection-agents$/, /^\/veg\/stopped-customers$/];
// Each API path's area (the first that matches). A path in none of them is refused outside office hours (closed by default).
const RULES = [
  [/^\/veg\/(dashboard|arrival-dashboard)(\/|$)/, 'veg.dashboard'],
  [/^\/veg\/(load-invoices|load-stock|arrival-entries|arrivals|change-requests|box-statement|quality|transports|buy-deliver)(\/|$)/, 'veg.arrivals'],
  [/^\/veg\/(invoices|retail-bills|order-bills|day-sales|day-bills|sales-entry|returns|rates|distributions)(\/|$)/, 'veg.sales'],
  [/^\/veg\/(farmer-patti|pattis|rate-fixing|pending-pattis|farmer-stock)(\/|$)/, 'veg.patti'],
  [/^\/veg\/(stock|batches|trays|wastage|dayend|carryover|moves|opening|transfers)(\/|$)/, 'veg.stock'],
  [/^\/veg\/(payments|farmer-payout|dues|vehicle-rent|expenses|collect-plan|collect-summary)(\/|$)/, 'veg.money'],
  [/^\/veg\/(reports|daily-statement)(\/|$)/, 'veg.reports'],
  [/^\/veg\/(parties|items|settings)(\/|$)/, 'veg.masters'],
  [/^\/veg\/(delete|delete-plan)(\/|$)/, 'admin'],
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

// Sub-menus (Vegetables pages) that can be opened on their own outside office hours, with the API calls each page makes. A home-access key is either a
// menu (an area above: all of its sub-menus) or a sub-menu ('page:/veg/...'). R(re): read only (GET); W(re): any method.
const R = re => ({ re, read: true }), W = re => ({ re, read: false });
const VR = '\/veg\/reports\/', REP = keys => R(new RegExp('^' + VR + '(' + keys.join('|') + ')$'));
const SUBMENUS = [
  ['veg.dashboard', '/veg', 'Dashboard', [W(/^\/veg\/(dashboard|arrival-dashboard)(\/|$)/)]],
  ['veg.arrivals', '/veg/load-invoices', 'Load invoice', [W(/^\/veg\/load-invoices(\/|$)/)]],
  ['veg.arrivals', '/veg/load-stock', 'Load stock', [W(/^\/veg\/load-stock(\/|$)/), W(/^\/veg\/load-invoices\/[^/]+\/lines\//), R(/^\/veg\/load-invoices(\/|$)/)]],
  ['veg.arrivals', '/veg/load-invoice-report', 'Load invoice report', [R(/^\/veg\/load-invoices(\/|$)/), REP(['loadinvoices', 'loadinvoicetotals'])]],
  ['veg.arrivals', '/veg/arrival-entry', 'Arrival entry', [W(/^\/veg\/arrival-entries(\/|$)/), R(/^\/veg\/load-stock(\/|$)/), R(/^\/veg\/(rates|transports|quality)(\/|$)/)]],
  ['veg.arrivals', '/veg/arrival-register', 'Arrival register', [W(/^\/veg\/arrival-entries(\/|$)/), R(/^\/veg\/box-statement(\/|$)/)]],
  ['veg.arrivals', '/veg/arrival-report', 'Arrival report', [REP(['arrivals', 'vendorarrivals', 'itemarrivals', 'shoparrivals', 'arrivaltrays', 'vendorbills', 'arrivalcheck', 'arrivalorder', 'farmeritemdaily', 'farmeritemtotals'])]],
  ['veg.arrivals', '/veg/recent-arrivals', 'Recent arrivals', [R(/^\/veg\/arrival-entries(\/|$)/)]],
  ['veg.arrivals', '/veg/arrival-billing', 'Billing', [W(/^\/veg\/arrival-entries\/(to-bill|bill)(\/|$)/), R(/^\/veg\/(arrival-entries|invoices)(\/|$)/)]],
  ['veg.arrivals', '/veg/change-requests', 'Edit & delete requests', [W(/^\/veg\/change-requests(\/|$)/)]],
  ['veg.sales', '/veg/sales-entry', 'Sales entry', [W(/^\/veg\/(day-sales|sales-entry)(\/|$)/)]],
  ['veg.sales', '/veg/retail-bill', 'Retail bill', [W(/^\/veg\/retail-bills(\/|$)/), R(/^\/veg\/(invoices|rates)(\/|$)/)]],
  ['veg.sales', '/veg/retail-bills-report', 'Retail bill report', [REP(['retailbillsdaily', 'retailbilllist', 'retailbills', 'retailcashbills', 'retailsalesmode']), R(/^\/veg\/invoices(\/|$)/)]],
  ['veg.sales', '/veg/retail-bills-list', 'Retail bills list', [REP(['retailbillsdaily', 'retailbilllist', 'retailbills', 'retailcashbills', 'retailsalesmode']), R(/^\/veg\/invoices(\/|$)/)]],
  ['veg.sales', '/veg/order-bill', 'Order bill', [W(/^\/veg\/order-bills(\/|$)/), R(/^\/veg\/(invoices|rates)(\/|$)/)]],
  ['veg.sales', '/veg/order-bills-report', 'Order bill report', [REP(['orderbillsdaily', 'orderbills']), R(/^\/veg\/invoices(\/|$)/)]],
  ['veg.sales', '/veg/credit-bill', 'Credit bill', [W(/^\/veg\/day-bills(\/|$)/)]],
  ['veg.sales', '/veg/invoices', 'Invoices', [W(/^\/veg\/invoices(\/|$)/)]],
  ['veg.sales', '/veg/returns', 'Returns', [W(/^\/veg\/returns(\/|$)/), R(/^\/veg\/invoices(\/|$)/)]],
  ['veg.sales', '/veg/rates', "Today's rates", [W(/^\/veg\/rates(\/|$)/)]],
  ['veg.patti', '/veg/rate-fixing', 'Patti rate fixing', [W(/^\/veg\/rate-fixing(\/|$)/), R(/^\/veg\/pattis(\/|$)/)]],
  ['veg.patti', '/veg/rate-fixing-report', 'Patti rate fixing report', [REP(['ratefixing', 'ratefixingtotals'])]],
  ['veg.patti', '/veg/farmer-patti', 'Farmer Patti', [W(/^\/veg\/(farmer-patti|pattis|farmer-stock)(\/|$)/)]],
  ['veg.patti', '/veg/pending-pattis', 'Pending Pattis', [R(/^\/veg\/(pending-pattis|farmer-payout)(\/|$)/), W(/^\/veg\/arrival-entries\/[^/]+\/lines\/[^/]+\/double-entry$/)]],
  ['veg.patti', '/veg/pattis', 'Purchase & Patti', [W(/^\/veg\/pattis(\/|$)/)]],
  ['veg.stock', '/veg/stock', 'Stock & batches', [W(/^\/veg\/(stock|batches|moves|transfers|opening)(\/|$)/)]],
  ['veg.stock', '/veg/stock-balance', 'Stock balance', [R(/^\/veg\/load-stock(\/|$)/)]],
  ['veg.stock', '/veg/trays', 'Trays', [W(/^\/veg\/trays(\/|$)/)]],
  ['veg.stock', '/veg/wastage', 'Wastage', [W(/^\/veg\/wastage(\/|$)/)]],
  ['veg.money', '/veg/payments', 'Payments', [W(/^\/veg\/(payments|collect-plan|collect-summary)(\/|$)/)]],
  ['veg.money', '/veg/farmer-payments', 'Farmer payments', [R(/^\/veg\/farmer-payout(\/|$)/), W(/^\/veg\/payments\/farmer-payout$/), R(/^\/veg\/payments(\/|$)/)]],
  ['veg.money', '/veg/dues', 'Dues', [R(/^\/veg\/dues(\/|$)/)]],
  ['veg.money', '/veg/farmer-dues', 'Farmer dues', [R(/^\/veg\/dues(\/|$)/)]],
  ['veg.money', '/veg/vehicle-rent', 'Vehicle rent', [W(/^\/veg\/vehicle-rent(\/|$)/), W(/^\/veg\/load-invoices\/[^/]+\/(rent|pay-rent)$/), REP(['vehiclerent', 'vehiclerentdaily'])]],
  ['veg.money', '/veg/credit-stopped', 'Credit stopped buying', [REP(['stoppedbuying'])]],
  ['veg.money', '/veg/expenses', 'Expenses (vegetables)', [W(/^\/veg\/expenses(\/|$)/)]],
  ['veg.reports', '/veg/daily-summary', 'Daily summary', [R(/^\/veg\/daily-statement$/), REP(['dailysummary'])]],
  ['veg.reports', '/veg/collection-report', 'Collection report', [REP(['receipts', 'collections'])]],
  ['veg.reports', '/veg/farmer-statement', 'Farmer statement', [REP(['farmerstatement'])]],
  ['veg.reports', '/veg/farmer-summary', 'All farmers balance', [REP(['farmersummary'])]],
  ['veg.reports', '/veg/customer-statement', 'Customer statement', [REP(['customerstatement'])]],
  ['veg.reports', '/veg/owner-sales', 'Owner sales report', [REP(['ownersales'])]],
  ['veg.reports', '/veg/farmer-status', 'Farmer Patti status', [REP(['farmerstatus'])]],
  ['veg.reports', '/veg/vyapari-status', 'Vyapari status', [REP(['vyaparistatus'])]],
  ['veg.reports', '/veg/vyapari-daily', 'Vyapari daily status', [REP(['vyaparidaily'])]],
  ['veg.reports', '/veg/all-pattis', 'All Pattis', [REP(['allpattis', 'farmerpattis'])]],
  ['veg.reports', '/veg/reports', 'All reports', [R(/^\/veg\/reports(\/|$)/)]],
  ['veg.masters', '/veg/farmers', 'Farmers', [W(/^\/veg\/parties(\/|$)/)]],
  ['veg.masters', '/veg/customers', 'Customers & shops', [W(/^\/veg\/parties(\/|$)/)]],
  ['veg.masters', '/veg/items', 'Vegetables', [W(/^\/veg\/items(\/|$)/)]],
  ['veg.masters', '/veg/vendors', 'Transport companies', [W(/^\/veg\/parties(\/|$)/)]],
  ['veg.masters', '/veg/settings', 'Settings', [W(/^\/veg\/settings(\/|$)/)]]
].map(([area, page, label, api]) => ({ key: 'page:' + page, area, page, label, api }));
const SUB_KEYS = SUBMENUS.map(x => x.key);
// May one of the sub-menus enabled open this API call?
const subAllows = (keys, method, path) => SUBMENUS.some(x => keys.includes(x.key) && x.api.some(a => a.re.test(path) && (!a.read || String(method).toUpperCase() === 'GET')));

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
  return { restricted, inHours, exception, open: !restricted || inHours || exception, homeAreas: (a.homeAreas || []).filter(k => AREA_KEYS.includes(k) || SUB_KEYS.includes(k)),
    days: a.days, start: a.start, end: a.end, tz: a.tz, exceptionUntil: exception ? a.exceptionUntil : '' };
}
// May this request go ahead? Outside office hours (and no exception running) only the common paths and the home areas.
function allowed(access, method, path) {
  if (access.open) return { ok: true };
  const area = areaOf(method, path), p = String(path || '').split('?')[0];
  if (area === 'common' || (area && access.homeAreas.includes(area))) return { ok: true, area };
  if (subAllows(access.homeAreas, method, p)) return { ok: true, area };   // a sub-menu enabled on its own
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
  const homeAreas = (Array.isArray(b.homeAreas) ? b.homeAreas : []).map(String).filter(k => AREA_KEYS.includes(k) || SUB_KEYS.includes(k));
  return { enforce: !!b.enforce, days, start, end, tz, homeAreas: [...new Set(homeAreas)] };
}

module.exports = { SUBMENUS, SUB_KEYS, AREAS, AREA_KEYS, DEFAULTS, areaOf, inOffice, accessNow, allowed, cleanSettings, minutes };
