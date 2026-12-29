// The day's collection sheet (Chit → Day report): No., name, cash, account (UPI and bank) and the total, the way it is written by hand and submitted every day.
import { dateText } from './chitBook.js';
import { reportsPath } from './reports.js';

// The Day report opens on the collection and payout summary; view 'sheet' is the collection sheet. to: the last day, when the summary covers more than one.
export function dayPath(date, { view = '', to = '' } = {}) {
  return reportsPath('day', view, { d: date, to });
}
// The day before or after 'YYYY-MM-DD' (calendar days, no time zone involved).
export function shiftDay(date, by) {
  const [y, m, d] = date.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d + by));
  return t.toISOString().slice(0, 10);
}
// The rows shown and exported: everyone who paid, in the order they paid, then (when asked) the members of running groups who paid nothing, with 0.
export function dayRows(r, withZero = false) {
  const paid = r.rows.map(x => ({ ...x, zero: false }));
  const zero = withZero ? r.notPaid.map(x => ({ memberId: x.memberId, name: x.name, phone: x.phone, groups: x.groups, receipts: [], cashPaise: 0, accountPaise: 0, upiPaise: 0, bankPaise: 0, totalPaise: 0, deductionPaise: 0, collectedPaise: 0, heldPaise: 0, zero: true })) : [];
  return [...paid, ...zero];
}
// The bad debt collected that day (a line per person), or none. The server sends it apart from the members' figures.
export const dayBadDebt = r => (r.badDebt && r.badDebt.rows && r.badDebt.rows.length ? r.badDebt : null);
export const badName = x => x.name + (x.shopNo ? ' · Shop ' + x.shopNo : '');
// For Print / PDF / Excel: one line per member (numbered 1, 2, 3…), then the bad debt collected that day (when there is any, numbered from 1 again as on the screen), then the totals.
export function dayTable(r, withZero = false) {
  const rows = dayRows(r, withZero), T = r.totals, bad = dayBadDebt(r), B = bad ? bad.totals : { cashPaise: 0, accountPaise: 0, totalPaise: 0 };
  // Money kept back from an auction winner's payout against what they owed is part of the day's collection (it cuts their shortage) but is no cash or account money:
  // it gets its own column, and only on a day that has one, so the other days print as before.
  const ded = T.deductionPaise || 0, all = x => x.collectedPaise == null ? x.totalPaise : x.collectedPaise;
  const nameOf = x => x.name + (x.lateFeePaise ? ` (with late fee ${money(x.lateFeePaise)})` : '');
  const unk = T.unknownPaise || 0, apart = v => (unk ? [v || 0] : []);   // money whose payment mode was never recorded: its own column, only on a day that has any
  const lines = rows.map((x, i) => [i + 1, nameOf(x), x.cashPaise, x.accountPaise, ...apart(x.unknownPaise), ...(ded ? [x.deductionPaise || 0, all(x)] : [x.totalPaise])]);
  if (bad) bad.rows.forEach((x, i) => lines.push([i + 1, 'Bad debt · ' + badName(x), x.cashPaise, x.accountPaise, ...apart(0), ...(ded ? [0] : []), x.totalPaise]));
  const total = (T.collectedPaise == null ? T.totalPaise : T.collectedPaise) + B.totalPaise, label = bad ? 'Total (members + bad debt)' : 'Total';
  return {
    title: `Collection · ${dateText(r.date)}`,
    subtitle: `${T.members} member${T.members === 1 ? '' : 's'} paid${bad ? ` · bad debt collected ${money(B.totalPaise)}` : ''}${T.lateFeePaise ? ` · late fees included ${money(T.lateFeePaise)}` : ''} · cash ${money(T.cashPaise + B.cashPaise)} · account ${money(T.accountPaise + B.accountPaise)}${unk ? ` · mode not recorded ${money(unk)}` : ''}${ded ? ` · deducted from payouts ${money(ded)}` : ''} · total ${money(total)}`,
    columns: [{ label: 'No.', center: true }, { label: 'Name' }, { label: 'Cash', money: true }, { label: 'Account (UPI / bank)', money: true }, ...(unk ? [{ label: 'Mode not recorded', money: true }] : []), ...(ded ? [{ label: 'Deducted from payout', money: true }] : []), { label: 'Total', money: true }],
    rows: lines,
    foot: ['', label, T.cashPaise + B.cashPaise, T.accountPaise + B.accountPaise, ...apart(unk), ...(ded ? [ded] : []), total]
  };
}
const money = p => '₹' + (p / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
