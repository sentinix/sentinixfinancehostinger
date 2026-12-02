// Chit → Company auctions: pure helpers for the screens (the sums are worked out on the server, services/chitCompany.js). Forms to request bodies, the checks shown
// while typing, the filters as a query, and the tables for Print / PDF / Excel. Money from the server is in paise.
import { paiseINR, parsePaise } from './shared.js';
import { dateText } from './chitBook.js';

export const METHOD_TEXT = { none: 'No interest', flat: 'Flat (on the amount lent)', reducing: 'Reducing (on the balance)', daily: 'Daily (on the balance, by the day)' };
export const STATUS_TEXT = { pending: 'Pending', partial: 'Partially settled', settled: 'Settled' };
export const KIND_TEXT = { disbursement: 'Money given out', recovery: 'Money received' };
export const companyPath = (tab = '', id = '') => '/chit/company' + (tab || id ? `?${[tab ? `t=${tab}` : '', id ? `a=${encodeURIComponent(id)}` : ''].filter(Boolean).join('&')}` : '');

const clean = t => String(t == null ? '' : t).replace(/,/g, '').trim();
const amount = t => (clean(t) ? parsePaise(t) : 0);   // null when it is not money

// ---- Terms of a company auction.
export const blankTerms = (dueDate = '') => ({ reference: '', interestMethod: 'none', ratePct: '', ratePeriod: 'month', interestFrom: '', interestTo: '', dueDate, notes: '' });
export const termsForm = t => ({ reference: (t && t.reference) || '', interestMethod: (t && t.interestMethod) || 'none', ratePct: t && t.rateBp ? String(t.rateBp / 100) : '',
  ratePeriod: (t && t.ratePeriod) || 'month', interestFrom: (t && t.interestFrom) || '', interestTo: (t && t.interestTo) || '', dueDate: (t && t.dueDate) || '', notes: (t && t.notes) || '' });
export function termsProblem(t) {
  if (t.interestMethod !== 'none') {
    const r = Number(clean(t.ratePct));
    if (!clean(t.ratePct) || !(r > 0) || r > 100 || !/^\d+(\.\d{1,2})?$/.test(clean(t.ratePct))) return 'Enter the interest rate as a percentage, for example 1.5';
  }
  if (t.interestFrom && t.interestTo && t.interestTo <= t.interestFrom) return 'Interest must stop after it starts';
  return '';
}
export const termsBody = t => ({ reference: t.reference.trim(), interestMethod: t.interestMethod, ratePct: t.interestMethod === 'none' ? '' : clean(t.ratePct), ratePeriod: t.ratePeriod,
  interestFrom: t.interestFrom, interestTo: t.interestTo, dueDate: t.dueDate, notes: t.notes.trim() });
export const termsText = t => (!t || t.interestMethod === 'none' ? 'No interest'
  : `${(t.rateBp / 100).toFixed(2).replace(/\.?0+$/, '')}% a ${t.ratePeriod}, ${t.interestMethod}${t.interestFrom ? ` from ${dateText(t.interestFrom)}` : ' from the first disbursement'}${t.interestTo ? ` to ${dateText(t.interestTo)}` : ''}`);

// The first disbursement, given with the auction (optional): { principal, interestKept, mode, reference, date }.
export const blankGive = () => ({ on: false, principal: '', interestKept: '', mode: 'bank', reference: '', date: '' });
export function giveProblem(g) {
  if (!g.on) return '';
  const p = amount(g.principal), k = amount(g.interestKept);
  if (p === null || k === null) return 'Enter the amounts as money';
  if (!p) return 'Enter the principal given out';
  if (k > p) return 'The interest kept back cannot be more than the principal';
  return '';
}
export const giveBody = g => (g.on ? { principal: clean(g.principal), interestKept: clean(g.interestKept), mode: g.mode, reference: g.reference.trim(), date: g.date } : undefined);

// ---- A settlement entry: one payment, allocated to one or several company auctions.
export const blankLine = (auctionId = '') => ({ auctionId, principal: '', interest: '', interestDeduction: '', otherDeduction: '', otherReason: '' });
export const blankEntry = (kind = 'recovery', today = '') => ({ kind, date: today, chitMonth: '', mode: 'cash', reference: '', supportingRef: '', note: '', lines: [blankLine()] });
// The cash the entry moves (paise), or null when an amount is not money.
export function entryCash(f) {
  let t = 0;
  for (const l of f.lines.filter(x => x.auctionId)) {
    const p = amount(l.principal), i = f.kind === 'recovery' ? amount(l.interest) : 0, d = amount(l.interestDeduction);
    if (p === null || i === null || d === null) return null;
    t += f.kind === 'disbursement' ? p - d : p + i;
  }
  return t;
}
export function entryProblem(f) {
  const used = f.lines.filter(l => l.auctionId);
  if (!used.length) return 'Choose the company auction this money is for';
  if (new Set(used.map(l => l.auctionId)).size !== used.length) return 'The same auction is chosen twice; put it on one line';
  for (const [i, l] of used.entries()) {
    const at = used.length > 1 ? `Line ${i + 1}: ` : '', vals = ['principal', 'interest', 'interestDeduction', 'otherDeduction'].map(k => amount(l[k]));
    if (vals.some(v => v === null || v < 0)) return `${at}Enter the amounts as money`;
    const [p, i2, d, o] = vals;
    if (f.kind === 'disbursement') { if (!p) return `${at}Enter the principal given out`; if (d > p) return `${at}The interest kept back cannot be more than the principal`; }
    else if (!(p + i2 + d + o)) return `${at}Enter an amount received, waived or deducted`;
    if (o && clean(l.otherReason).length < 5) return `${at}Give the reason for the other deduction (at least 5 letters)`;
  }
  if (!f.date) return 'Choose the date';
  return '';
}
export const entryBody = (f, requestKey) => ({ kind: f.kind, date: f.date, chitMonth: Number(f.chitMonth) || 0, mode: f.mode, reference: f.reference.trim(), supportingRef: f.supportingRef.trim(), note: f.note.trim(),
  requestKey, allocations: f.lines.filter(l => l.auctionId).map(l => ({ auctionId: l.auctionId, principal: clean(l.principal), interest: f.kind === 'recovery' ? clean(l.interest) : '',
    interestDeduction: clean(l.interestDeduction), otherDeduction: f.kind === 'recovery' ? clean(l.otherDeduction) : '', otherReason: f.kind === 'recovery' ? l.otherReason.trim() : '' })) });
// The server's split of an amount over auctions, as form lines.
export const linesFromSplit = split => split.lines.map(l => ({ ...blankLine(l.auctionId), principal: l.principalPaise ? String(l.principalPaise / 100) : '', interest: l.interestPaise ? String(l.interestPaise / 100) : '' }));
export const newKey = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

// ---- Filters.
export const blankFilters = () => ({ from: '', to: '', month: '', groupId: '', ref: '', status: '' });
export function monthRange(ym) {
  if (!/^\d{4}-\d{2}$/.test(ym || '')) return { from: '', to: '' };
  const [y, m] = ym.split('-').map(Number), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` };
}
export function companyQuery(f) {
  const r = f.month ? monthRange(f.month) : { from: f.from, to: f.to };
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ from: r.from, to: r.to, groupId: f.groupId, ref: f.ref.trim(), status: f.status })) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : '';
}
export const filtersText = (f, groups = []) => {
  const r = f.month ? monthRange(f.month) : { from: f.from, to: f.to }, g = groups.find(x => x.id === f.groupId);
  return [r.from || r.to ? `${r.from ? dateText(r.from) : 'start'} to ${r.to ? dateText(r.to) : 'today'}` : 'All dates', g ? g.name : '', f.ref ? `ref ${f.ref}` : '', f.status ? STATUS_TEXT[f.status] : ''].filter(Boolean).join(' · ');
};
export const monthText = ym => { const [y, m] = ym.split('-').map(Number); return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`; };
export const signed = p => (p < 0 ? `−${paiseINR(-p)}` : paiseINR(p));

// ---- The reports as tables (the screen and Print / PDF / Excel use the same columns). Each: [label, key or function, money?].
const M = true;
export const REPORTS = {
  register: { title: 'Company auction register', cols: [['Ref', 'ref'], ['Group', r => `${r.groupName} · month ${r.month}`], ['Auction date', r => dateText(r.date)], ['Auction amount', 'auctionPaise', M],
    ['Net payable', 'netPayablePaise', M], ['Lent', 'lentPaise', M], ['Recovered', 'recoveredPaise', M], ['Outstanding', 'outstandingPaise', M], ['Interest due', 'interestDuePaise', M], ['Status', r => STATUS_TEXT[r.status]]] },
  outstanding: { title: 'Company outstanding balance', rows: r => r.auctions.filter(a => a.outstandingPaise > 0 || a.interestDuePaise > 0),
    cols: [['Ref', 'ref'], ['Group', r => `${r.groupName} · month ${r.month}`], ['Lent', 'lentPaise', M], ['Recovered', 'recoveredPaise', M], ['Written off', 'writtenOffPaise', M], ['Outstanding principal', 'outstandingPaise', M],
      ['Interest due', 'interestDuePaise', M], ['Expected recovery', 'expectedRecoveryPaise', M], ['Recover by', r => (r.dueDate ? dateText(r.dueDate) : '')], ['Overdue', r => (r.overdue ? 'Yes' : '')]] },
  interest: { title: 'Company interest', cols: [['Ref', 'ref'], ['Group', r => `${r.groupName} · month ${r.month}`], ['Terms', r => termsText(r.terms)], ['Charged by the terms', 'interestChargedPaise', M],
    ['Kept upfront', 'interestKeptPaise', M], ['Received', 'interestReceivedPaise', M], ['Waived', 'interestWaivedPaise', M], ['Due', 'interestDuePaise', M], ['Paid ahead', 'interestAheadPaise', M]] },
  result: { title: 'Company realized loss / gain', cols: [['Ref', 'ref'], ['Group', r => `${r.groupName} · month ${r.month}`], ['Cash out', 'cashOutPaise', M], ['Cash in', 'cashInPaise', M],
    ['Interest income', r => r.interestKeptPaise + r.interestReceivedPaise, M], ['Written off', 'writtenOffPaise', M], ['Realized gain / loss', 'realizedPaise', M], ['Interest still due', 'interestDuePaise', M],
    ['Expected gain / loss', 'expectedPaise', M], ['Principal at risk', 'atRiskPaise', M], ['Status', r => STATUS_TEXT[r.status]]] },
  cashflow: { title: 'Company cash flow by month', rows: r => r.months, cols: [['Month', r => monthText(r.month)], ['Cash out (given)', 'cashOutPaise', M], ['Principal in', 'principalInPaise', M],
    ['Interest in', 'interestInPaise', M], ['Cash in', 'cashInPaise', M], ['Net cash', 'netCashPaise', M], ['Interest kept (no cash)', 'interestKeptPaise', M], ['Waived (no cash)', 'interestWaivedPaise', M], ['Written off (no cash)', 'writtenOffPaise', M]] },
  groups: { title: 'Company auctions by chit group', rows: r => r.groups, cols: [['Group', r => `${r.groupName} · ${r.groupNumber}`], ['Company auctions', 'auctions'], ['Auction amounts', 'auctionPaise', M],
    ['Lent', 'lentPaise', M], ['Recovered', 'recoveredPaise', M], ['Outstanding', 'outstandingPaise', M], ['Interest income', r => r.interestKeptPaise + r.interestReceivedPaise, M], ['Realized', 'realizedPaise', M], ['Expected', 'expectedPaise', M]] },
  ledger: { title: 'Company ledger', rows: r => r.ledger, cols: [['Date', r => dateText(r.date)], ['Entry', 'entryRef'], ['What', r => KIND_TEXT[r.kind] + (r.status === 'reversed' ? ' (reversed)' : '')], ['Auction', r => `${r.auctionRef} · ${r.groupName}`],
    ['Cash out', 'cashOutPaise', M], ['Cash in', 'cashInPaise', M], ['Principal', 'principalPaise', M], ['Interest', 'interestPaise', M], ['Interest kept / waived', r => r.interestKeptPaise + r.interestWaivedPaise, M],
    ['Written off', 'writtenOffPaise', M], ['Principal balance', 'balancePaise', M], ['Paid by · ref', r => [r.mode ? r.mode.toUpperCase() : '', r.reference].filter(Boolean).join(' · ')]] }
};
const cellOf = (c, row) => (typeof c[1] === 'function' ? c[1](row) : row[c[1]]);
export const reportRows = (key, r) => (REPORTS[key].rows ? REPORTS[key].rows(r) : r.auctions);
// The table for Print / PDF / Excel, with a TOTAL line for the money columns (on the ledger, principal out and in and the running balance are not added up; reversed
// entries are not counted).
export function reportTable(key, r, subtitle = '') {
  const def = REPORTS[key], rows = reportRows(key, r), held = key === 'ledger' ? rows.filter(x => x.status === 'held') : rows;
  return { title: def.title, subtitle, columns: def.cols.map(c => ({ label: c[0], money: !!c[2], num: c[1] === 'auctions' })),
    rows: rows.map(row => def.cols.map(c => cellOf(c, row))),
    foot: def.cols.map((c, i) => (i === 0 ? 'TOTAL' : c[2] && !(key === 'ledger' && ['Principal balance', 'Principal'].includes(c[0])) ? held.reduce((t, row) => t + (cellOf(c, row) || 0), 0) : c[1] === 'auctions' ? held.reduce((t, row) => t + row.auctions, 0) : '')) };
}
export const cellText = (c, row) => { const v = cellOf(c, row); return c[2] ? (v == null || v === '' ? '' : signed(v)) : v; };
