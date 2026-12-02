import React from 'react';
import { money } from '../utils/format.js';
import { ReportTable, Tiles, Note, rangeText } from './common.jsx';
import { SOURCES, cashEvents, cashSummary } from './cashflow.js';

// Cash in and cash out for the chosen dates, each menu on its own line: Chit and Expenses.
export default function CashFlow({ chit, loaded, can, range }) {
  const data = { chit,
    expenses: can('expenses') && loaded.expenses ? loaded.expenses.expenses : null };
  const s = cashSummary(cashEvents(data, range)), shown = SOURCES.filter(x => data[x.key]);
  const loading = ['expenses'].filter(k => can(k) && !loaded[k]);
  const lines = rows => rows.map(r => ({ ...r }));
  const dayCols = [{ k: 'date', h: 'Date', date: true }, ...shown.filter(x => x.key !== 'expenses').map(x => ({ k: 'in_' + x.key, h: x.label, money: true, sum: true })),
    { k: 'in', h: 'Total in', money: true, sum: true }, ...(shown.some(x => x.key === 'expenses') ? [{ k: 'out_expenses', h: 'Expenses paid', money: true, sum: true }] : []), ...(shown.some(x => x.key === 'chit') ? [{ k: 'out_chit', h: 'Chit paid out', money: true, sum: true }] : []), { k: 'out', h: 'Total out', money: true, sum: true }, { k: 'net', h: 'Net', money: true, sum: true }];
  return (
    <>
      <Tiles items={[['Cash in', money(s.in), rangeText(range)], ['Cash out', money(s.out)], ['Net cash', money(s.net), s.in >= s.out ? 'more came in than went out' : 'more went out than came in']]} />
      {loading.length > 0 && <p className="sub">Still loading: {loading.join(', ')}.</p>}
      <ReportTable title="Cash in by menu" id="cash-in" file="cash-in" range={range} rows={lines(s.inLines)} empty="No cash came in in this range." cols={[
        { k: 'source', h: 'Menu' }, { k: 'kind', h: 'What came in' }, { k: 'amount', h: 'Amount', money: true, sum: true }]} />
      <ReportTable title="Cash out by menu" id="cash-out" file="cash-out" range={range} rows={lines(s.outLines)} empty="No cash went out in this range." cols={[
        { k: 'source', h: 'Menu' }, { k: 'kind', h: 'What went out' }, { k: 'amount', h: 'Amount', money: true, sum: true }]} />
      <ReportTable title="Day by day" note="Cash in from each menu on each day, then the day's total in, total out and net." id="cash-days" file="cash-by-day" range={range}
        rows={s.days} empty="Nothing in this range." cols={dayCols} />
      <Note id="cash" text="Cash in and out are money received and paid on each date, whatever the mode (cash, UPI or bank). Reversed receipts are not counted." />
    </>
  );
}
