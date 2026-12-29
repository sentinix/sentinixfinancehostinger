// Chit → Daily summary: the consolidated sheet of every group as of a day, as one table for Print / PDF / Excel (section headings as rows), like the sheet written by
// hand: collection details (cash held per group, next auction), excess members, company chits, the balance still to collect by group and month, and the totals.
import { reportsPath } from './reports.js';
import { dateText } from './chitBook.js';

export const summaryPath = date => reportsPath('day', 'position', { d: date });

export function summaryTable(r) {
  const T = r.totals, rows = [], head = t => rows.push([t, '', '', '']);
  head('COLLECTION DETAILS (money held in each group, cash + bank)');
  for (const g of r.groups) rows.push([g.name, g.nextMonth || 'Ended', g.nextDate ? dateText(g.nextDate) : '', g.cashHeldPaise]);
  const excess = r.groups.filter(g => g.excess > 0);
  if (excess.length) { head('EXCESS MEMBERS (included in the money held)'); for (const g of excess) rows.push([`${g.name} · Excess ${g.excess}`, '', '', g.excessPaise]); }
  if (r.company.length) { head('COMPANY CHIT TAKEN'); for (const c of r.company) rows.push([c.winnerName, c.month, c.groupName, c.netPayablePaise]); }
  head('BALANCE AMOUNT (still to collect)');
  for (const b of r.balance) { rows.push([`${b.groupName} · ${dateText(b.date)} · ${b.monthText}`, b.month, '', '']); for (const x of b.rows) rows.push([`   ${x.name}`, '', '', x.shortPaise]); }
  if ((r.auctionPending || []).length) { head('AUCTION PENDING (Estimated Share, not counted in the balance)'); for (const p of r.auctionPending) rows.push([`${p.groupName} · ${dateText(p.date)}`, p.month, 'Auction Pending', p.estimatedSharePaise]); }
  if (r.toPay.length) { head('PAYOUTS STILL TO MAKE'); for (const p of r.toPay) rows.push([`${p.groupName} · ${p.winnerName}`, p.month, '', p.toPayPaise]); }
  rows.push(['Total money held', '', '', T.cashHeldPaise], ['Gross overdue still to collect (finalized months)', '', '', T.shortPaise], ['Advance balance (not applied)', '', '', T.advanceBalancePaise || 0], ['Net outstanding after advances', '', '', T.netOutstandingPaise || 0], ['Less: payouts still to make', '', '', T.toPayPaise]);
  if (T.excessOwedPaise) rows.push(['Less: still to pay excess members', '', '', T.excessOwedPaise]);
  return {
    title: `Daily summary · ${dateText(r.date)}`, subtitle: `${r.groups.length} groups · money held ${short(T.cashHeldPaise)} · gross overdue ${short(T.shortPaise)} · net ${short(T.netOutstandingPaise || 0)} · payouts to make ${short(T.toPayPaise)}`,
    columns: [{ label: 'Group / member' }, { label: 'Month' }, { label: 'Date / group' }, { label: 'Amount', money: true }],
    rows, foot: [T.excessOwedPaise ? 'Grand total (money held − payouts to make − excess members)' : 'Grand total (money held − payouts to make)', '', '', T.grandPaise]
  };
}
const short = p => '₹' + (p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
