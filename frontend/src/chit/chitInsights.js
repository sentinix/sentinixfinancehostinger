// Chit insights: the top pending members across all groups, the cash book and the corrections list as tables. Pure: the server works out the figures
// (GET /chit/groups-dues, /chit/cashbook, /chit/corrections).
import { dateText } from './chitBook.js';
import { paiseINR } from './shared.js';

export const cashBookPath = '/chit/cashbook';
export const correctionsPath = '/chit/corrections';
export const AGE_LABELS = { 1: '1 month behind', 2: '2 months behind', 3: '3 or more months behind' };
// The Group dues page filtered to the members that far behind (1, 2, 3).
export const ageLink = age => `/chit/group-dues?age=${age}`;

// The people with the most pending across all their groups, biggest first (at most n). A member is one person in every group they are in.
// Each { memberId, name, phone, kind, groups: [names with pending], shortPaise, maxMonths, oldestUnpaidDate }.
export function topPending(groups, n = 10) {
  const by = new Map();
  for (const g of groups) for (const m of g.members) {
    if (!(m.shortPaise > 0)) continue;
    const p = by.get(m.memberId) || { memberId: m.memberId, name: m.name, phone: m.phone, kind: m.kind, groups: [], shortPaise: 0, maxMonths: 0, oldestUnpaidDate: '' };
    p.groups.push(g.name); p.shortPaise += m.shortPaise; p.maxMonths = Math.max(p.maxMonths, m.overdueMonths);
    if (m.oldestUnpaidDate && (!p.oldestUnpaidDate || m.oldestUnpaidDate < p.oldestUnpaidDate)) p.oldestUnpaidDate = m.oldestUnpaidDate;
    by.set(m.memberId, p);
  }
  return [...by.values()].sort((a, b) => b.shortPaise - a.shortPaise || a.name.localeCompare(b.name)).slice(0, n);
}

// The cash book as a table (Print / PDF / Excel): one line per day with money moving, then the totals; the opening and closing balances are in the subtitle.
export function cashBookTable(r) {
  const T = r.totals;
  return {
    title: `Cash book · ${dateText(r.from)} to ${dateText(r.to)}`,
    subtitle: `Opening cash ${paiseINR(r.opening.cashPaise)} · closing cash ${paiseINR(r.closing.cashPaise)} · opening account ${paiseINR(r.opening.accountPaise)} · closing account ${paiseINR(r.closing.accountPaise)}${r.lateFeePaise ? ` · late fees included in money in ${paiseINR(r.lateFeePaise)}` : ''}`,
    columns: [{ label: 'Date' }, { label: 'Cash in', money: true }, { label: 'UPI in', money: true }, { label: 'Bank in', money: true }, { label: 'Cash out', money: true }, { label: 'Account out', money: true }, { label: 'Cash in hand', money: true }, { label: 'Account balance', money: true }],
    rows: r.rows.map(d => [dateText(d.date), d.cashInPaise, d.upiInPaise, d.bankInPaise, d.cashOutPaise, d.accountOutPaise, d.cashBalancePaise, d.accountBalancePaise]),
    foot: ['Total', T.cashInPaise, T.upiInPaise, T.bankInPaise, T.cashOutPaise, T.accountOutPaise, r.closing.cashPaise, r.closing.accountPaise]
  };
}
// What a correction changed, in words: "₹5,000.00 → ₹500.00" and "1 Oct 2026 → 3 Oct 2026" for an edit; the amount and date of the entry for a reversal.
export function correctionChange(x) {
  if (x.type !== 'edited') return `${paiseINR(x.amountPaise)}${x.lateFeePaise ? ` + late fee ${paiseINR(x.lateFeePaise)}` : ''} · ${dateText(x.date)}`;
  const parts = [];
  if (x.beforePaise !== x.amountPaise) parts.push(`${paiseINR(x.beforePaise)} → ${paiseINR(x.amountPaise)}`);
  if ((x.beforeLateFeePaise || 0) !== (x.lateFeePaise || 0)) parts.push(`late fee ${paiseINR(x.beforeLateFeePaise || 0)} → ${paiseINR(x.lateFeePaise || 0)}`);
  if (x.beforeDate !== x.date) parts.push(`${dateText(x.beforeDate)} → ${dateText(x.date)}`);
  return parts.join(' · ');
}
export function correctionsTable(r) {
  return {
    title: `Corrections · ${dateText(r.from)} to ${dateText(r.to)}`, subtitle: `${r.totals.edited} edited · ${r.totals.reversed} reversed`,
    columns: [{ label: 'Done on' }, { label: 'What' }, { label: 'Entry' }, { label: 'Member' }, { label: 'Group' }, { label: 'Month', num: true }, { label: 'Change' }, { label: 'By' }, { label: 'Reason' }],
    rows: r.rows.map(x => [dateText(x.at), x.type === 'edited' ? 'Edited' : 'Reversed', x.what, x.memberName, x.groupName, x.month || '', correctionChange(x), x.by, x.reason])
  };
}
// The first day of the month of 'YYYY-MM-DD'.
export const monthStart = d => d.slice(0, 8) + '01';
