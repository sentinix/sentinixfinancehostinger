import React from 'react';
import { money } from '../utils/format.js';
import { ReportTable, Tiles, group, inRange, rangeText } from './common.jsx';

const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);

// ---- Expenses: what was spent in the range, by category and day, then every entry.
export function ExpenseReport({ list, range }) {
  const rows = list.filter(x => inRange(x.date, range)), total = sum(rows, x => x.amount);
  const cats = group(rows, x => x.category, { amount: x => x.amount }).sort((a, b) => b.amount - a.amount).map(g => ({ category: g.key, count: g.count, amount: g.amount, share: total ? Math.round(g.amount * 1000 / total) / 10 : 0 }));
  const days = group(rows, x => x.date, { amount: x => x.amount }).sort((a, b) => a.key.localeCompare(b.key)).map(g => ({ date: g.key, count: g.count, amount: g.amount }));
  return (
    <>
      <Tiles items={[['Spent', money(total), rangeText(range)], ['Entries', String(rows.length)], ['Biggest category', cats[0] ? cats[0].category : '·', cats[0] ? money(cats[0].amount) : '']]} />
      <ReportTable title="By category" file="expenses-by-category" range={range} rows={cats} empty="No expenses in this range." cols={[
        { k: 'category', h: 'Category' }, { k: 'count', h: 'Entries', r: true, sum: true }, { k: 'amount', h: 'Amount', money: true, sum: true }, { k: 'share', h: 'Share %', r: true }]} />
      <ReportTable title="By day" file="expenses-by-day" range={range} rows={days} empty="No expenses in this range." cols={[
        { k: 'date', h: 'Date', date: true }, { k: 'count', h: 'Entries', r: true, sum: true }, { k: 'amount', h: 'Amount', money: true, sum: true }]} />
      <ReportTable title="Every expense" file="expenses" range={range} limit={100} rows={[...rows].sort((a, b) => a.date.localeCompare(b.date))} empty="No expenses in this range." cols={[
        { k: 'date', h: 'Date', date: true }, { k: 'category', h: 'Category' }, { k: 'payee', h: 'Paid to' }, { k: 'note', h: 'Note' }, { k: 'mode', h: 'Paid by' },
        { k: 'amount', h: 'Amount', money: true, sum: true }, { k: 'by', h: 'Entered by' }]} />
    </>
  );
}
