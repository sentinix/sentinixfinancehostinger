import React from 'react';
import { money } from '../utils/format.js';
import { ReportTable, Tiles, Note, rangeText } from './common.jsx';

// The Chit for the chosen dates (GET /chit/flow): money in and out by group and by kind, every entry, and the income on auctions held. Amounts come in paise.
export default function ChitFlowReport({ chit, range }) {
  const r = n => n / 100, T = chit.totals, inc = chit.income;
  const groups = new Map();
  for (const e of chit.events) {
    const name = e.groupName || 'Kept with members (no group yet)';
    const g = groups.get(name) || { group: name, in: 0, out: 0 };
    g[e.dir] += r(e.amountPaise); groups.set(name, g);
  }
  const byGroup = [...groups.values()].map(g => ({ ...g, net: g.in - g.out })).sort((a, b) => a.group.localeCompare(b.group, undefined, { numeric: true }));
  const entries = chit.events.map(e => ({ date: e.date, group: e.groupName || '—', kind: e.kind, in: e.dir === 'in' ? r(e.amountPaise) : 0, out: e.dir === 'out' ? r(e.amountPaise) : 0 }));
  const income = [['Commission on auctions', inc.commissionPaise], ['Last-month interest', inc.interestPaise], ['Undivided amounts', inc.leftoverPaise], ['Extra winners\' discount', inc.extraWinnersPaise || 0], ['Kept from refunds (commission)', inc.refundKeptPaise || 0], ['Late fees received', inc.lateFeePaise || 0]]
    .filter(([, p]) => p).map(([what, p]) => ({ what, amount: r(p) }));
  return (
    <>
      <Tiles items={[['Money in', money(r(T.inPaise)), rangeText(range)], ['Money out', money(r(T.outPaise))], ['Net cash', money(r(T.netPaise)), T.netPaise >= 0 ? 'more came in than went out' : 'more went out than came in'],
        ['Income', money(r(inc.incomePaise)), `${inc.auctions} auction${inc.auctions === 1 ? '' : 's'} held`]]} />
      <ReportTable title="Money in and out by group" id="chit-groups" file="chit-by-group" range={range} rows={byGroup} empty="No Chit money in this range." cols={[
        { k: 'group', h: 'Group' }, { k: 'in', h: 'Money in', money: true, sum: true }, { k: 'out', h: 'Money out', money: true, sum: true }, { k: 'net', h: 'Net', money: true, sum: true }]} />
      <ReportTable title="Income on auctions held" id="chit-income" file="chit-income" range={range} rows={income} empty="No income in this range." cols={[
        { k: 'what', h: 'Income' }, { k: 'amount', h: 'Amount', money: true, sum: true }]} />
      <ReportTable title="Every entry" id="chit-entries" file="chit-entries" range={range} rows={entries} empty="Nothing in this range." cols={[
        { k: 'date', h: 'Date', date: true }, { k: 'group', h: 'Group' }, { k: 'kind', h: 'What' }, { k: 'in', h: 'In', money: true, sum: true }, { k: 'out', h: 'Out', money: true, sum: true }]} />
      <Note id="chit" text="Money in is what members paid (their late fees, on their own lines, and money kept with them as excess); money out is what was paid to auction winners and refunds to members who left. Moves between months or groups are not counted. Reversed entries are not counted." />
    </>
  );
}
