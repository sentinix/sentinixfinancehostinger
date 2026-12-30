// Finance screens: small pure helpers (no React), shared by every Finance screen and tested in test/finance.test.js.
// Every figure comes from the server in paise; nothing here works out a balance, it only shows what the server sent.
import { paiseINR } from '../chit/shared.js';
import { T } from './i18n.js';

// Who may open the Finance menu (any of these); the server checks every request again.
export const FIN_VIEW = ['finance', 'financeview', 'financecollect', 'financeapprove', 'financereverse', 'financereports', 'financesettings'];

// ₹ with Indian grouping. Whole rupees drop the paise (₹1,00,000); otherwise two decimals (₹1,354.84).
export function inr(p) {
  if (p == null || !Number.isFinite(p)) return '–';
  const s = paiseINR(p);
  return s.endsWith('.00') ? s.slice(0, -3) : s;
}
// Rupees typed in a box ("1,00,000" or "2500.5") → a clean string the API reads, or '' when it is not an amount.
export function amountText(v) {
  const t = String(v ?? '').trim().replace(/[,₹\s]/g, '');
  return /^\d+(\.\d{1,2})?$/.test(t) ? t : '';
}
export const toPaise = v => { const t = amountText(v); if (!t) return null; const [w, f = ''] = t.split('.'); return Number(w) * 100 + Number(f.padEnd(2, '0')); };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dateText = d => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : d || '–');
export const monthText = m => (m && /^\d{4}-\d{2}$/.test(m) ? `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}` : m || '');
export const daysBetween = (a, b) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8))) / 864e5);

// Status words, each with a tone for its badge. The word is always shown: colour is never the only signal.
export const STATUS = {
  active: ['Active', 'good'], inactive: ['Inactive', 'mute'], draft: ['Draft', 'mute'], pending: ['Pending Approval', 'gold'],
  overdue: ['Overdue', 'bad'], closed: ['Closed', 'mute'], foreclosed: ['Closed (Foreclosed)', 'mute'], settled: ['Settled', 'good'], cancelled: ['Cancelled', 'mute'],
  upcoming: ['Upcoming', 'info'], due_today: ['Due Today', 'gold'], reversed: ['Reversed', 'bad'], posted: ['Posted', 'good']
};
// A loan's status word: one paid off before its end date says so.
export const loanStatus = l => (l.status === 'closed' && l.closeKind === 'foreclosed' ? 'foreclosed' : l.displayStatus);
export const statusText = s => T((STATUS[s] || [s || ''])[0]);

export const METHODS = [['cycle30', '30-Day Standard Cycle (Tamil Nadu Vaddi)', 'Principal still out × monthly rate, every 30 days. Part of a cycle: by the day ÷ 30'],
  ['flat', 'Flat monthly interest', 'Original amount × monthly rate, every month'], ['reducing', 'On outstanding principal', 'Principal still owed at the start of each month × monthly rate'],
  ['daily', 'Daily simple interest', 'Principal owed each day × yearly rate ÷ 365 (or 360 / actual days)']];
export const methodText = m => T((METHODS.find(x => x[0] === m) || [m, m])[1]);
export const MODES = [['cash', 'Cash'], ['upi', 'UPI'], ['bank', 'Bank Transfer'], ['other', 'Other']];
export const modeText = m => T((MODES.find(x => x[0] === m) || ['', m || '–'])[1]);
export const pct = bp => (bp / 100).toFixed(2).replace(/\.?0+$/, '') + '%';
export const rateText = r => (r ? T(`{0} a ${r.ratePeriod}`, [pct(r.rateBp)]) : '–');   // keys '{0} a month', '{0} a year', '{0} a day'

// The payment choices at the counter, in the order shown.
export const PAY_TYPES = [
  ['auto', 'Interest and principal', 'Interest first, then principal'],
  ['interest', 'Interest only', 'Anything extra is kept as an advance for the next interest'],
  ['principal', 'Principal only', 'Reduces the amount owed'],
  ['settlement', 'Close loan early (foreclosure)', 'Everything owed on the closing date; closes the loan'],
  ['manual', 'Choose the split', 'Type how much goes to principal and to interest']
];

// The groups on Pending Dues, in the order shown.
export const DUE_TABS = [['overdue_interest', 'Interest Late'], ['overdue_principal', 'Principal Late'], ['due_today', 'Due Now'], ['upcoming', 'Coming Up'], ['maturing', 'Ending Soon'], ['closed', 'Closed']];

// A new id for one submission, so a double tap or a retry is saved once (the server remembers it).
export const requestId = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

// Sorting and paging for any table. A column is { key, type: money | num | date | text }.
export function sortRows(rows, key, dir = 'asc') {
  if (!key) return rows;
  const s = dir === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = a[key], y = b[key];
    if (x == null || x === '') return 1; if (y == null || y === '') return -1;
    return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true })) * s;
  });
}
// A list's rows came back after a save, an edit, a delete or a reload, rather than a new search, filter or dates: the same rows in any order
// (an edited row moved by the server's order), or only a few added or gone. Then the table stays on its page (pageOf keeps it within the pages
// left, so deleting the last row of the last page shows the page before). A wholly different set of rows starts again from page 1.
export const FEW_CHANGED = 3;
export function sameListRows(prevIds, nextIds) {
  if (!prevIds.length) return true;   // the first rows shown: the page kept from before (Back) stays
  const was = new Set(prevIds), now = new Set(nextIds);
  let changed = 0;
  for (const k of now) if (!was.has(k) && ++changed > FEW_CHANGED) return false;
  for (const k of was) if (!now.has(k) && ++changed > FEW_CHANGED) return false;
  return true;
}
export const pageOf = (rows, page, size) => { const pages = Math.max(1, Math.ceil(rows.length / size)), p = Math.min(Math.max(1, page), pages); return { pages, page: p, rows: rows.slice((p - 1) * size, p * size) }; };

// Search a list by the words typed: name, shop number, phone, or any other fields given.
export function matches(row, q, fields) {
  const t = String(q || '').trim().toLowerCase();
  if (!t) return true;
  const digits = t.replace(/\D/g, '');
  return fields.some(f => { const v = String(row[f] ?? '').toLowerCase(); return v.includes(t) || (digits.length >= 3 && v.replace(/\D/g, '').includes(digits)); });
}

// A report from the server ({ title, columns: [{ key, label, type }], rows, totals }) as the table the Print / PDF / Excel buttons take.
export function exportTable(report, subtitle = '', extra = {}) {   // extra: e.g. { big: true } (printed sideways at 14/12px)
  const cols = report.columns.map(c => ({ label: c.label, money: c.type === 'money', num: c.type === 'num', nowrap: c.type === 'date' || ['lastBillNo', 'invoiceNo', 'billNo'].includes(c.key), wide: c.wide || ['why', 'vegetables'].includes(c.key) }));   // a date or bill no. never breaks over two lines; a reason gets room
  const cell = (c, v) => (v == null ? '' : c.type === 'date' ? dateText(v) : v);
  const hasTotals = report.totals && Object.keys(report.totals).length > 0;
  const rowClass = report.rows.some(r => r._className) ? report.rows.map(r => r._className || '') : undefined;   // e.g. 'vrow-high': printed red
  return { ...extra, title: report.title, subtitle, columns: cols, rows: report.rows.map(r => report.columns.map(c => cell(c, r[c.key]))), ...(rowClass ? { rowClass } : {}),
    foot: hasTotals ? report.columns.map((c, i) => (i === 0 ? 'Total' : report.totals[c.key] ?? '')) : undefined };
}
// The same report as CSV text (Excel opens it): money in rupees with two decimals.
export function reportCsv(report) {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const val = (c, v) => (v == null ? '' : c.type === 'money' ? (v / 100).toFixed(2) : v);
  const lines = [report.columns.map(c => q(c.label)).join(','), ...report.rows.map(r => report.columns.map(c => q(val(c, r[c.key]))).join(','))];
  if (report.totals && Object.keys(report.totals).length) lines.push(report.columns.map((c, i) => q(i === 0 ? 'Total' : val(c, report.totals[c.key]))).join(','));
  return '﻿' + lines.join('\r\n');
}

// The client-ledger table as exportTable takes it.
export function ledgerTable(rows, title, subtitle) {
  const cols = [['date', 'Date', 'date'], ['loanNo', 'Loan number'], ['description', 'Description'], ['givenPaise', 'Amount given', 'money'], ['interestChargedPaise', 'Interest charged', 'money'],
    ['principalRepaidPaise', 'Principal repaid', 'money'], ['interestPaidPaise', 'Interest paid', 'money'], ['chargesPaise', 'Charges', 'money'], ['principalOutPaise', 'Principal still out', 'money'],
    ['interestOutPaise', 'Interest outstanding', 'money'], ['advanceBalPaise', 'Advance', 'money'], ['totalPendingPaise', 'Total pending', 'money']];
  return { title, subtitle, columns: cols.map(([, label, t]) => ({ label: T(label), money: t === 'money' })), rows: rows.map(r => cols.map(([k, , t]) => (t === 'date' ? dateText(r[k]) : r[k] ?? ''))) };
}

// The paths of the Finance screens.
export const finPath = {
  dashboard: () => '/finance', clients: () => '/finance/clients', client: id => `/finance/clients/${id}`, loans: () => '/finance/loans',
  newLoan: clientId => '/finance/loans/new' + (clientId ? `?client=${clientId}` : ''), loan: id => `/finance/loans/${id}`,
  collect: (clientId, loanId) => '/finance/collect' + (clientId ? `?client=${clientId}${loanId ? `&loan=${loanId}` : ''}` : ''),
  dues: tab => '/finance/dues' + (tab ? `?tab=${tab}` : ''), ledger: (clientId, loanId) => '/finance/ledger' + (clientId ? `?client=${clientId}${loanId ? `&loan=${loanId}` : ''}` : ''),
  reports: key => '/finance/reports' + (key ? `?r=${key}` : ''), settings: () => '/finance/settings', receipt: id => `/finance/receipt/${id}`
};

export { paiseINR };
