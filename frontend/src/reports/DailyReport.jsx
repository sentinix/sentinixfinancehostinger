import React from 'react';
import { money, download } from '../utils/format.js';
import { ReportTable, Tiles, group, rangeText } from './common.jsx';
import { varianceText } from '../thandal/variance.js';

const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
const cash = p => (p.mode === 'Cash' ? p.amount : 0);

// Thandal for a date range: collections by day, collector, block and mode; handovers and deduction income;
// voided receipts; and today's arrears. `daily` is the answer from /api/reports/daily.
export default function DailyReport({ ctx, daily, range }) {
  const { data, memberOf, blockOf } = ctx;
  const pays = daily.payments, hand = daily.handovers;
  const collected = sum(pays, p => p.amount), cashIn = sum(pays, cash), handedOut = sum(hand, h => h.handover), deduction = sum(hand, h => h.deduction);
  const fields = { amount: p => p.amount, cash, nonCash: p => p.amount - cash(p), days: p => p.days };

  const byDay = group(pays, p => p.date, fields).map(g => ({ ...g, handed: sum(hand.filter(h => h.date === g.key), h => h.handover) }));
  for (const h of hand) if (!byDay.some(d => d.key === h.date)) byDay.push({ key: h.date, count: 0, amount: 0, cash: 0, nonCash: 0, days: 0, handed: sum(hand.filter(x => x.date === h.date), x => x.handover) });
  byDay.sort((a, b) => a.key.localeCompare(b.key));

  const arrears = data.chits.filter(c => c.status !== 'closed' && c.status !== 'awaiting' && c.arrearDays > 0)
    .map(c => { const m = memberOf(c); return { shopNo: m.shopNo, member: m.name, owner: m.owner, phone: m.phone, collector: blockOf(c).collector, scheme: c.schemeName, days: c.arrearDays, amount: c.arrearDays * c.daily, balance: c.balance }; })
    .sort((a, b) => b.days - a.days);

  const receiptsCsv = () => download(`daily-receipts-${range.from}-to-${range.to}.csv`, 'Receipt,Date,Time,Shop,Member,Block,Scheme,Days,Amount,Mode,Collector,Entered by,Status,Void reason,Voided by,Shortage or excess\n' +
    [...pays.map(p => ({ ...p, status: 'Valid' })), ...daily.voided.map(p => ({ ...p, status: 'Void' }))].sort((a, b) => a.date.localeCompare(b.date) || a.receiptNo.localeCompare(b.receiptNo, 'en', { numeric: true }))
      .map(p => [p.receiptNo, p.date, p.time, p.shopNo, p.member, p.block, p.scheme, p.days, p.status === 'Void' ? 0 : p.amount, p.mode, p.collector, p.by, p.status, p.voidReason || '', p.voidedBy || '', p.status === 'Void' ? 0 : p.variance || 0]
        .map(v => (typeof v === 'number' ? v : '"' + String(v ?? '').replace(/"/g, '""') + '"')).join(',')).join('\n'));

  return (
    <>
      <Tiles items={[
        ['Collected', money(collected), `${pays.length} receipts · ${rangeText(range)}`],
        ['Cash / non-cash', `${money(cashIn)} / ${money(collected - cashIn)}`],
        ['Handed over', money(handedOut), `${hand.length} new chit${hand.length === 1 ? '' : 's'}`],
        ['Deduction income', money(deduction), 'on chits handed over in the range'],
        ['Shortage / excess', varianceText(sum(pays, p => p.variance || 0)) || 'None', 'received above or below the daily amount']
      ]} />
      <div className="acts no-print"><button className="btn" onClick={receiptsCsv} disabled={!pays.length && !daily.voided.length}>Download every receipt (CSV)</button>
        {daily.voided.length > 0 && <span className="sub">{daily.voided.length} voided receipt{daily.voided.length === 1 ? '' : 's'} ({money(sum(daily.voided, p => p.amount))}) are left out of the totals.</span>}</div>
      <ReportTable title="Day by day" file="daily-by-day" range={range} rows={byDay} cols={[
        { k: 'key', h: 'Date', date: true }, { k: 'count', h: 'Receipts', r: true, sum: true }, { k: 'cash', h: 'Cash', money: true, sum: true },
        { k: 'nonCash', h: 'Non-cash', money: true, sum: true }, { k: 'amount', h: 'Collected', money: true, sum: true }, { k: 'handed', h: 'Handed over', money: true, sum: true }]} />
      <div className="report-pair">
        <ReportTable title="By collector" file="daily-by-collector" range={range} rows={group(pays, p => p.collector || 'Unassigned', fields).sort((a, b) => b.amount - a.amount)} cols={[
          { k: 'key', h: 'Collector' }, { k: 'count', h: 'Receipts', r: true, sum: true }, { k: 'cash', h: 'Cash', money: true, sum: true }, { k: 'amount', h: 'Total', money: true, sum: true }]} />
        <ReportTable title="By payment mode" file="daily-by-mode" range={range} rows={group(pays, p => p.mode, fields).sort((a, b) => b.amount - a.amount)} cols={[
          { k: 'key', h: 'Mode' }, { k: 'count', h: 'Receipts', r: true, sum: true }, { k: 'amount', h: 'Total', money: true, sum: true }]} />
      </div>
      <ReportTable title="By block" file="daily-by-block" range={range} rows={group(pays, p => p.block || 'No block', { ...fields, shops: () => 0 }).sort((a, b) => b.amount - a.amount)
        .map(g => ({ ...g, shops: new Set(pays.filter(p => (p.block || 'No block') === g.key).map(p => p.shopNo)).size }))} cols={[
        { k: 'key', h: 'Block' }, { k: 'shops', h: 'Shops paying', r: true }, { k: 'count', h: 'Receipts', r: true, sum: true }, { k: 'days', h: 'Days paid', r: true, sum: true }, { k: 'amount', h: 'Total', money: true, sum: true }]} />
      <ReportTable title="Chits handed over" note="Cash given out, and the deduction kept as income." file="daily-handovers" range={range} rows={hand} cols={[
        { k: 'date', h: 'Date', date: true }, { k: 'shopNo', h: 'Shop' }, { k: 'member', h: 'Member' }, { k: 'scheme', h: 'Scheme' },
        { k: 'amount', h: 'Chit amount', money: true, sum: true }, { k: 'deduction', h: 'Deduction', money: true, sum: true }, { k: 'handover', h: 'Handed over', money: true, sum: true }]} />
      <ReportTable title="Voided receipts" file="daily-voided" range={range} rows={daily.voided} empty="No receipts voided in this range." cols={[
        { k: 'date', h: 'Date', date: true }, { k: 'receiptNo', h: 'Receipt' }, { k: 'shopNo', h: 'Shop' }, { k: 'amount', h: 'Amount', money: true, sum: true },
        { k: 'by', h: 'Entered by' }, { k: 'voidedBy', h: 'Voided by' }, { k: 'voidReason', h: 'Reason' }]} />
      <ReportTable title="Arrears today" note="As of today, whatever the dates above: shops behind on their daily payments, most days first." file={`daily-arrears-${data.today}`} rows={arrears} limit={50}
        empty="No shop is behind." cols={[
          { k: 'shopNo', h: 'Shop' }, { k: 'member', h: 'Member' }, { k: 'phone', h: 'Mobile' }, { k: 'collector', h: 'Collector' },
          { k: 'days', h: 'Days behind', r: true, sum: true }, { k: 'amount', h: 'Arrears', money: true, sum: true }, { k: 'balance', h: 'Balance', money: true, sum: true }]} />
    </>
  );
}
