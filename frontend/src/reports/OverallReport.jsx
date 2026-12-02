import React from 'react';
import { money } from '../utils/format.js';
import { ReportTable, Tiles, Note, rangeText } from './common.jsx';

const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);

// Every business the user can see, side by side for one date range: money in and out, and income against expense.
export default function OverallReport({ chit, loaded, can, range }) {
  const rows = [];
  if (chit) {
    rows.push({ business: 'Chit', moneyIn: chit.totals.inPaise / 100, moneyOut: chit.totals.outPaise / 100, income: chit.income.incomePaise / 100, expense: 0,
      what: 'Received from members (and kept with them as excess); paid to auction winners and refunds to members who left. Income: commission, last-month interest and undivided amounts on the auctions held.' });
  }
  if (can('expenses') && loaded.expenses) {
    const spent = sum(loaded.expenses.expenses.filter(x => x.date >= range.from && x.date <= range.to), x => x.amount);
    rows.push({ business: 'Expenses', moneyIn: 0, moneyOut: spent, income: 0, expense: spent, what: 'Rent, salaries and the other costs recorded under Expenses. Expense: the amount spent.' });
  }
  for (const r of rows) r.net = r.moneyIn - r.moneyOut;
  const tin = sum(rows, r => r.moneyIn), tout = sum(rows, r => r.moneyOut), inc = sum(rows, r => r.income), exp = sum(rows, r => r.expense);
  const loading = ['expenses'].filter(k => can(k) && !loaded[k]);
  return (
    <>
      <Tiles items={[['Money in', money(tin), rangeText(range)], ['Money out', money(tout)], ['Net cash', money(tin - tout), tin >= tout ? 'more came in than went out' : 'more went out than came in'],
        ['Income less expense', money(inc - exp), `${money(inc)} income, ${money(exp)} expenses`]]} />
      {loading.length > 0 && <p className="sub">Still loading: {loading.join(', ')}.</p>}
      <ReportTable title="Money in and out by business" file="overall" range={range} rows={rows} cols={[
        { k: 'business', h: 'Business' }, { k: 'moneyIn', h: 'Money in', money: true, sum: true }, { k: 'moneyOut', h: 'Money out', money: true, sum: true },
        { k: 'net', h: 'Net', money: true, sum: true }, { k: 'income', h: 'Income', money: true, sum: true }, { k: 'expense', h: 'Expense', money: true, sum: true },
        { k: 'what', h: 'What is counted' }]} />
      <Note id="income" text="Income here is what each business earns: the Chit's commission and interest on auctions held, less the expenses recorded." />
    </>
  );
}
