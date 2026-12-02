// Member ledgers, payment history and arrears for an auction chit group, built from the same month rows as the Collection screen.
import { monthCount, monthName } from './calc.js';
import { collectionRows } from './collection.js';

const money2 = n => Math.round(n * 100) / 100;

// One member, month by month: what they owe, paid, the balance, and every payment (reversed ones too, marked).
export function memberLedger(g, cid, payments, clients, today) {
  const months = [];
  for (let m = 1; m <= monthCount(g); m++) {
    const view = collectionRows(g, m, payments, clients, today);
    const r = view.rows.find(x => x.cid === cid);
    if (!r) continue;
    const list = payments.filter(p => p.cid === cid && p.month === m).sort((a, b) => a.date.localeCompare(b.date) || String(a.receiptNo).localeCompare(String(b.receiptNo), 'en', { numeric: true }));
    months.push({ month: m, label: monthName(g, m), dueDate: view.dueDate, due: r.due, paid: r.paid, balance: r.balance, status: r.status, payments: list });
  }
  const sum = f => money2(months.reduce((t, x) => t + f(x), 0));
  return { months, totals: {
    due: sum(x => x.due || 0), paid: sum(x => x.paid),
    arrears: sum(x => (x.status === 'overdue' ? x.balance : 0)),
    advance: sum(x => (x.balance !== null && x.balance < 0 ? -x.balance : 0))
  } };
}

// Members who owe for months already past their due date.
export function arrearsRows(g, payments, clients, today) {
  return g.members.map(mb => {
    const c = clients.find(x => x.id === mb.cid) || {};
    const led = memberLedger(g, mb.cid, payments, clients, today);
    const late = led.months.filter(x => x.status === 'overdue');
    return { cid: mb.cid, name: c.name || '(removed)', phone: c.phone || '', ticket: mb.ticket || '', months: late.map(x => x.month), arrears: led.totals.arrears, oldest: late[0] ? late[0].dueDate : '' };
  }).filter(r => r.arrears > 0).sort((a, b) => b.arrears - a.arrears);
}

// Every payment, newest first, narrowed by date range, month, collector, mode and member. Reversed ones stay listed but add nothing to the total.
export function historyRows(payments, { from = '', to = '', month = 'all', collector = 'all', mode = 'all', cid = 'all' } = {}) {
  const rows = payments.filter(p =>
    (!from || p.date >= from) && (!to || p.date <= to) && (month === 'all' || p.month === Number(month)) &&
    (collector === 'all' || (p.collector || '') === collector) && (mode === 'all' || p.mode === mode) && (cid === 'all' || p.cid === cid))
    .sort((a, b) => b.date.localeCompare(a.date) || String(b.receiptNo).localeCompare(String(a.receiptNo), 'en', { numeric: true }));
  return { rows, total: money2(rows.filter(p => !p.voided).reduce((t, p) => t + p.amount, 0)) };
}

const cell = v => (typeof v === 'number' ? String(money2(v)) : '"' + String(v ?? '').replace(/"/g, '""') + '"');
export const toCsv = (cols, rows) => [cols.map(c => cell(c.h)).join(','), ...rows.map(r => cols.map(c => cell(r[c.k])).join(','))].join('\n');
