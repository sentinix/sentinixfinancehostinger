// The Collection screen's numbers: one row per member for a month, with a status label, filters and the receipt text.
import { calendarMonth, dueDate, inr, monthCount, monthName } from './calc.js';
import { defaultMonth, monthPayments } from './payments.js';

export const STATUS = { paid: 'Paid', partial: 'Partial', unpaid: 'Unpaid', overdue: 'Overdue', advance: 'Advance', pending: 'Auction pending' };

// The month to open first: the calendar month we are in, when the group has a start month and it falls inside the group.
export function currentMonth(g, today) {
  if (g.startMonth) for (let m = 1; m <= monthCount(g); m++) if (calendarMonth(g, m) === today.slice(0, 7)) return m;
  return defaultMonth(g);
}

export function collectionRows(g, month, payments, clients, today) {
  const view = monthPayments(g, month, payments);
  const due = dueDate(g, month);
  const late = !!due && due < today;
  const rows = view.rows.map(r => {
    const mb = g.members.find(x => x.cid === r.cid) || {};
    const c = clients.find(x => x.id === r.cid) || {};
    const mine = payments.filter(p => p.cid === r.cid && p.month === month && !p.voided).sort((a, b) => b.date.localeCompare(a.date));
    let status;
    if (r.balance === null) status = 'pending';
    else if (r.balance < 0) status = 'advance';
    else if (r.balance === 0) status = 'paid';
    else if (late) status = 'overdue';
    else status = r.paid > 0 ? 'partial' : 'unpaid';
    return { ...r, name: c.name || '(removed)', phone: c.phone || '', ticket: mb.ticket || '', status, last: mine[0] ? mine[0].date : '' };
  });
  return { entered: view.entered, due: view.due, dueDate: due, rows, totals: view.totals };
}

export function summarise(rows) {
  const n = s => rows.filter(r => r.status === s).length;
  return { members: rows.length, paid: n('paid') + n('advance'), partial: n('partial'), unpaid: n('unpaid'), overdue: n('overdue') };
}

// q matches name, phone or ticket; status 'all' or a STATUS key; pays 'all' | 'monthly' | 'daily'.
export function filterRows(rows, { q = '', status = 'all', pays = 'all' }) {
  const s = q.trim().toLowerCase();
  return rows.filter(r =>
    (!s || r.name.toLowerCase().includes(s) || r.phone.includes(s) || String(r.ticket).toLowerCase().includes(s)) &&
    (status === 'all' || (status === 'due' ? r.status === 'unpaid' || r.status === 'partial' || r.status === 'overdue' : r.status === status)) &&
    (pays === 'all' || r.pays === pays));
}

// A WhatsApp number from a phone typed any way: digits only, a 10-digit Indian number gets 91 in front; '' if too short.
export function waNumber(phone) {
  const d = String(phone || '').replace(/\D/g, '').replace(/^0+/, '');
  return d.length === 10 ? '91' + d : d.length >= 11 ? d : '';
}

export function receiptText(biz, g, name, p, balance) {
  return [
    `${biz}, Auction chit`,
    `Receipt ${p.receiptNo || '·'}`,
    `${p.date}${p.time ? ' ' + p.time : ''}`,
    `${g.name}, ${monthName(g, p.month)}`,
    `Member ${name}`,
    `Received ${inr(p.amount)} by ${p.mode}${p.ref ? ' (ref ' + p.ref + ')' : ''}`,
    balance > 0 ? `Balance for the month: ${inr(balance)}` : 'This month is fully paid',
    p.collector ? `Collector: ${p.collector}` : ''
  ].filter(Boolean).join('\n');
}
