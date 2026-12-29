// Chit → Month sheet: one group's month as it is kept on paper (see the backend's services/chitSheet.js). Pure helpers for the screen and the Print / PDF / Excel table.
import { dateText } from './chitBook.js';

export const sheetPath = (groupId, month) => '/chit/sheet' + (groupId ? `?g=${encodeURIComponent(groupId)}${month ? `&m=${month}` : ''}` : '');
// The month to open first: the one being collected now. A month is collected from its auction to the day before the next one: the last month whose auction is
// done (an auction held early moves the sheet on at once) or whose auction date is today or earlier (month 1 before the first auction).
export function currentMonth(group, today) {
  const dates = group.auctionDates || [], held = group.heldMonths || [];
  return Math.min(group.months || Infinity, Math.max(1, dates.filter(d => d <= today).length, ...held));
}
export const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
// 'DD-MM-YYYY', as written on the sheet.
export const sheetDate = d => (d ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : '');
export const memberLabel = m => `${m.no}. ${m.name}${m.wonMonth ? ` (won ${ordinal(m.wonMonth)})` : ''}${m.inGroup ? '' : ' (left)'}`;

// The grid as rows: paid before the auction, every day, after the next auction (only when there is something), with each member's amount and the day total.
export function sheetRows(s) {
  const rows = [];
  const line = (key, label, cell, total) => rows.push({ key, label, cells: s.members.map(cell), total });
  if (s.totals.beforePaise) line('before', 'Paid before the auction', m => m.beforePaise || null, s.totals.beforePaise);
  for (const d of s.dates) line(d, sheetDate(d), m => m.byDate[d] || null, s.dayTotals[d] || null);
  if (s.totals.afterPaise) line('after', 'After the next auction', m => m.afterPaise || null, s.totals.afterPaise);
  return rows;
}
// For Print / PDF / Excel: the same grid, then TOTAL, AMOUNT DUE and BALANCE lines.
export function sheetTable(s) {
  const value = `₹${(s.group.valuePaise / 100).toLocaleString('en-IN')}`;
  return {
    title: `${s.group.name} - ${value} - ${ordinal(s.month)} month`,
    subtitle: `${s.group.ownDates ? '' : `Auction every month on the ${ordinal(s.group.auctionDay)} · `}${s.group.ownDates ? 'This' : 'this'} auction ${dateText(s.auctionDate)} · ${sheetDate(s.from)} to ${sheetDate(s.to)}${s.dueIsEstimate ? ' · amount due is an estimate (auction not recorded yet)' : ''}`,
    columns: [{ label: 'Date' }, ...s.members.map(m => ({ label: memberLabel(m), money: true })), { label: 'Total', money: true }],
    rows: [...sheetRows(s).map(r => [r.label, ...r.cells, r.total]),
      ['TOTAL', ...s.members.map(m => m.paidPaise), s.totals.paidPaise],
      ['AMOUNT DUE', ...s.members.map(m => m.duePaise), s.totals.duePaise],
      ['BALANCE', ...s.members.map(m => m.balancePaise), s.totals.balancePaise]]
  };
}
