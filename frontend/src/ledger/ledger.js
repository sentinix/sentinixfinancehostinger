// Chit + Finance Ledger: the filter, the sums over both businesses, and the words of a line. Pure (no React). Every figure is the server's (GET /client-ledger/…); here they are only
// added up for the filter chosen: All, Chit only or Finance only.
import { dateText } from './text.js';

export const PATH = '/client-ledger';
export const TABS = ['client', 'clients', 'dues', 'pl', 'tds'];
export const on = (f, module) => f === 'all' || f === module;
// The address of a tab with what is chosen, so a reload, a bookmark and Back open the same thing.
export function placeOf(params, sees) {
  const both = sees.chit && sees.finance, f = params.get('f');
  return { tab: TABS.includes(params.get('tab')) ? params.get('tab') : 'client', f: both ? (['chit', 'finance'].includes(f) ? f : 'all') : sees.chit ? 'chit' : 'finance', key: params.get('who') || '' };
}
export const link = (place, o = {}) => { const p = { ...place, ...o }, q = new URLSearchParams(); if (p.tab !== 'client') q.set('tab', p.tab); if (p.f !== 'all') q.set('f', p.f); if (p.key) q.set('who', p.key); return PATH + (q.size ? '?' + q : ''); };
export const clientQuery = key => (key.startsWith('m:') ? 'm=' : 'c=') + encodeURIComponent(key.slice(2));

const add = (list, f) => list.reduce((t, x) => t + (f(x) || 0), 0);
// One client's figures under the filter. overdue: due and unpaid now. later: what is owed but not due yet (the rest of a loan). coming: chit months still to come, at the full share.
export function sums(row, f) {
  const c = on(f, 'chit') ? row.chit : null, l = on(f, 'finance') ? row.finance : null;
  return { tickets: c ? c.tickets : 0, loans: l ? l.loans : 0, valuePaise: (c ? c.valuePaise : 0) + (l ? l.givenPaise : 0), billedPaise: (c ? c.billedPaise : 0) + (l ? l.billedPaise : 0), paidPaise: (c ? c.paidPaise : 0) + (l ? l.paidPaise : 0),
    chitOverduePaise: c ? c.overduePaise : 0, loanOverduePaise: l ? l.overduePaise : 0, overduePaise: (c ? c.overduePaise : 0) + (l ? l.overduePaise : 0), loanLeftPaise: l ? l.outstandingPaise : 0, comingPaise: c ? c.comingPaise : 0,
    advancePaise: (c ? c.advancePaise + c.heldPaise : 0) + (l ? l.advancePaise : 0) };
}
// The questions still open: a Finance client with a member's phone number and another name, once each, seen from either side.
export function asksOf(rows) {
  const seen = new Map();
  for (const r of rows) for (const c of r.check) if (!seen.has(c.clientId)) seen.set(c.clientId, r.memberId ? { client: { id: c.clientId, clientNo: c.clientNo, name: c.clientName, phone: r.phone }, member: { memberId: r.memberId, memberName: r.name } } : { client: r.clients[0], member: { memberId: c.memberId, memberName: c.memberName } });
  return [...seen.values()];
}
// A prized member with a month unpaid: the money has gone out, so the guarantor is asked.
export const prizedDues = row => (row.chit ? row.chit.groups.filter(g => g.won.length && g.shortPaise > 0) : []);
export function directory(rows, f, q = '') {
  const t = q.trim().toLowerCase(), digits = t.replace(/\D/g, '');
  const hit = r => !t || [r.name, ...r.clients.flatMap(c => [c.name, c.clientNo, c.shopNo])].some(v => String(v).toLowerCase().includes(t)) || (digits.length >= 3 && [r.phone, ...r.clients.map(c => c.phone)].some(p => p.replace(/\D/g, '').includes(digits)));
  return rows.filter(r => ((on(f, 'chit') && r.chit) || (on(f, 'finance') && r.finance)) && hit(r)).map(r => ({ ...r, sum: sums(r, f), prized: on(f, 'chit') ? prizedDues(r) : [] }));
}
const KEYS = ['tickets', 'loans', 'valuePaise', 'billedPaise', 'paidPaise', 'chitOverduePaise', 'loanOverduePaise', 'overduePaise', 'loanLeftPaise', 'comingPaise', 'advancePaise'];
export const totals = list => Object.fromEntries(KEYS.map(k => [k, add(list, r => r.sum[k])]));

// Each ticket and loan with something overdue, the largest first; a prized member's before the others.
export function dueLines(list, f) {
  return list.flatMap(r => [
    ...(on(f, 'chit') && r.chit ? r.chit.groups.filter(g => g.shortPaise > 0).map(g => ({ key: r.key, id: g.id, name: r.name, phone: r.phone, module: 'chit', ref: `${g.name} · ${g.number}`, pending: g.pending, prized: g.won.length ? g.won.map(w => w.month) : null, guarantor: g.guarantor, overduePaise: g.shortPaise })) : []),
    ...(on(f, 'finance') && r.finance ? r.finance.refs.filter(l => l.overduePaise > 0).map(l => ({ key: r.key, id: l.id, name: r.name, phone: r.phone, module: 'finance', ref: l.loanNo, since: l.since, days: l.daysOverdue, prized: null, overduePaise: l.overduePaise })) : [])
  ]).sort((a, b) => (b.prized ? 1 : 0) - (a.prized ? 1 : 0) || b.overduePaise - a.overduePaise || a.name.localeCompare(b.name));
}

// One client in full: the accounts under the filter, and the ledger with the balance owed after each line. The rows come oldest first.
export function clientView(c, f) {
  const tickets = on(f, 'chit') && c.chit ? c.chit.groups : [], loans = on(f, 'finance') && c.finance ? c.finance.loanList : [], fin = on(f, 'finance') ? c.finance : null;
  let bal = 0;
  const rows = c.rows.filter(r => on(f, r.module)).map(r => { bal += r.duePaise - r.paidPaise; return { ...r, balancePaise: bal }; });
  const due = g => add(g.months.filter(m => !['auction_pending', 'not_due'].includes(m.state)), m => m.duePaise);
  const comingPaise = add(tickets, g => g.comingPaise), overduePaise = add(tickets, g => g.shortPaise) + (fin ? fin.overduePaise : 0), loanLeftPaise = fin ? fin.outstandingPaise : 0, chitShortPaise = add(tickets, g => g.shortPaise);
  const badDebtPaise = tickets.length ? c.chit.badDebtPaise : 0, heldPaise = tickets.length ? c.chit.heldPaise : 0;
  return { tickets: tickets.map(g => ({ ...g, billedPaise: due(g) })), loans, rows, ledger: { duePaise: add(rows, r => r.duePaise), paidPaise: add(rows, r => r.paidPaise), balancePaise: bal },
    valuePaise: add(tickets, g => g.group.valuePaise) + (fin ? fin.givenPaise : 0), billedPaise: add(tickets, due) + (fin ? fin.billedPaise : 0), paidPaise: add(tickets, g => g.paidPaise) + (fin ? fin.paidPaise : 0), overduePaise,
    lateFeePaise: add(tickets, g => g.lateFeePaise), lateFeePaidPaise: add(rows.filter(r => r.kind === 'late_fee'), r => r.paidPaise), dividendPaise: add(tickets, g => g.dividendPaise), waivedPaise: add(loans, l => l.schedule.waivedPaise),
    chitShortPaise, loanLeftPaise, comingPaise, badDebtPaise, heldPaise, exposurePaise: chitShortPaise + loanLeftPaise + comingPaise + badDebtPaise, prizeLeftPaise: add(tickets, g => add(g.won, w => (w.heldByCompany ? 0 : w.toPayPaise))),
    tds: c.tds.filter(e => on(f, e.business)) };
}

// ---- Profit and loss: the lines of each column. basis: 'earned' (charged) or 'received', for the finance interest and charges.
// Total company income is the owner's own sum: chit commission + loan interest and fees + late fees. What else the chit business earned (company auctions, excess members' money) stands
// below it, so that the net profit is still that of Profit & Company Fund and the Finance report.
const CORE = { commission: 'chit', late: 'chit', interest: 'finance', charges: 'finance' };   // shown even when nothing
export function plOf(d, f, basis) {
  const cols = [...(on(f, 'chit') && d.chit ? ['chit'] : []), ...(on(f, 'finance') && d.finance ? ['finance'] : []), ...(f === 'all' && d.shared ? ['shared'] : [])], c = d.chit, l = d.finance;
  const spent = (k, head) => (d[k] ? add(d[k].expenses.filter(x => x.head === head), x => x.amountPaise) : 0);
  const line = (key, v, detail) => ({ key, chit: v.chit || 0, finance: v.finance || 0, shared: v.shared || 0, detail });
  const main = [line('commission', { chit: c && c.commissionPaise }), line('interest', { finance: l && l.interestPaise[basis] }), line('charges', { finance: l && l.chargesPaise[basis] }), line('late', { chit: c && c.lateFeePaise })];
  const more = [line('company', { chit: c && c.companyInterestPaise }), line('excess', { chit: c && c.excessPaise }), line('other', { chit: c && c.otherPaise })];
  const cost = head => ({ chit: spent('chit', head) + (head === 'badDebt' && c ? c.writtenOffPaise : 0), finance: spent('finance', head), shared: spent('shared', head) });
  const cats = [...new Set(cols.flatMap(k => d[k].expenses.filter(x => x.head === 'other').map(x => x.category)))].sort();
  const costs = [line('agent', cost('agent')), line('salary', cost('salary')), line('operating', cost('other'), cats), ...(cols.some(k => cost('investor')[k]) ? [line('investor', cost('investor'))] : []), line('bank', cost('bank')), line('badDebt', cost('badDebt'))];
  const all = r => add(cols, k => r[k]), shown = rows => rows.filter(r => cols.includes(CORE[r.key]) || cols.some(k => r[k])).map(r => ({ ...r, all: all(r) })), total = rows => { const t = Object.fromEntries(cols.map(k => [k, add(rows, r => r[k])])); return { ...t, all: add(cols, k => t[k]) }; };
  const ti = total(main), tm = total(more), tc = total(costs), net = Object.fromEntries([...cols, 'all'].map(k => [k, ti[k] + tm[k] - tc[k]]));
  return { cols, income: shown(main), more: shown(more), costs: costs.map(r => ({ ...r, all: all(r) })), totalIncome: ti, totalMore: tm, totalCosts: tc, net, commonPaise: f !== 'all' && d.shared ? add(d.shared.expenses, x => x.amountPaise) : 0 };
}

// ---- Print / PDF / Excel tables
const M = { money: true };
export const directoryTable = (list, f, today) => { const t = totals(list); return { title: 'Client directory', subtitle: `${{ all: 'Chit and Finance', chit: 'Chit only', finance: 'Finance only' }[f]} · as of ${dateText(today)}`,
  columns: [{ label: 'Client' }, { label: 'Phone' }, { label: 'Tickets', num: true }, { label: 'Loans', num: true }, { label: 'Net billed', ...M }, { label: 'Paid', ...M }, { label: 'Overdue', ...M }, { label: 'Loan balance', ...M }],
  rows: list.map(r => [r.name, r.phone, r.sum.tickets, r.sum.loans, r.sum.billedPaise, r.sum.paidPaise, r.sum.overduePaise, r.sum.loanLeftPaise]), foot: ['Total', '', t.tickets, t.loans, t.billedPaise, t.paidPaise, t.overduePaise, t.loanLeftPaise] }; };
export const duesTable = (lines, today, what) => ({ title: 'Dues and shortages', subtitle: `As of ${dateText(today)}`, columns: [{ label: 'Client' }, { label: 'Phone' }, { label: 'Module' }, { label: 'Account' }, { label: 'What is due' }, { label: 'Guarantor' }, { label: 'Overdue', ...M }],
  rows: lines.map(x => [x.name, x.phone, x.module === 'chit' ? 'Chit' : 'Finance', x.ref + (x.prized ? ' (prized)' : ''), what(x), x.guarantor ? x.guarantor.name || 'Not recorded' : '', x.overduePaise]), foot: ['Total', '', '', '', '', '', add(lines, x => x.overduePaise)], rowClass: lines.map(x => (x.prized ? 'vrow-high' : '')) });
export const printName = (name, today) => `Statement ${name} ${dateText(today)}`;
