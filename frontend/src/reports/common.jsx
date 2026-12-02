import React, { createContext, useContext } from 'react';
import { money, fmtDate, download } from '../utils/format.js';

// Pieces shared by every report: the date range, tables that total themselves and download as CSV.

// The Reports page passes a Map here; every table, row of figures and note on the open tab records itself in it,
// in the order shown, and "Download PDF" prints exactly that. Keys are stable, so a re-render overwrites.
export const ReportSink = createContext(null);

const pad = n => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12
const monthRange = (y, m) => { if (m < 1) { y--; m += 12; } return [`${y}-${pad(m)}-01`, `${y}-${pad(m)}-${pad(lastDay(y, m))}`]; };

// Ready-made ranges, as on `today`. The financial year runs April to March.
export function presets(today) {
  const [y, m] = today.split('-').map(Number), fy = m >= 4 ? y : y - 1;
  return [
    ['month', 'This month', monthRange(y, m)],
    ['last', 'Last month', monthRange(y, m - 1)],
    ['fy', `FY ${fy}-${String(fy + 1).slice(2)}`, [`${fy}-04-01`, `${fy + 1}-03-31`]],
    ['lastfy', `FY ${fy - 1}-${String(fy).slice(2)}`, [`${fy - 1}-04-01`, `${fy}-03-31`]]
  ];
}

export const inRange = (d, r) => !!d && d >= r.from && d <= r.to;
export const rangeText = r => `${fmtDate(r.from)} to ${fmtDate(r.to)}`;

export function RangeBar({ range, setRange, today, onPdf }) {
  const list = presets(today), current = list.find(([, , [f, t]]) => f === range.from && t === range.to);
  return (
    <div className="range-bar no-print">
      <div className="filters seg" role="group" aria-label="Date range">
        {list.map(([k, label, [from, to]]) => <button key={k} aria-pressed={current?.[0] === k} onClick={() => setRange({ from, to })}>{label}</button>)}
      </div>
      <div className="range-dates">
        <label className="range-in">From<input type="date" value={range.from} max={range.to} onChange={e => e.target.value && setRange({ ...range, from: e.target.value })} /></label>
        <label className="range-in">To<input type="date" value={range.to} min={range.from} onChange={e => e.target.value && setRange({ ...range, to: e.target.value })} /></label>
      </div>
      <div className="range-actions">
        <button className="btn sm" onClick={() => window.print()}>Print</button>
        {onPdf && <button className="btn sm pri" onClick={onPdf}>Download PDF</button>}
      </div>
    </div>
  );
}

// Group rows by a key and add up the given fields: group(list, x => x.collector, { amount: x => x.amount }).
export function group(list, keyOf, fields) {
  const map = new Map();
  for (const x of list) {
    const k = keyOf(x);
    if (!map.has(k)) map.set(k, { key: k, count: 0, ...Object.fromEntries(Object.keys(fields).map(f => [f, 0])) });
    const g = map.get(k); g.count++;
    for (const [f, fn] of Object.entries(fields)) g[f] += fn(x);
  }
  return [...map.values()];
}

const csvCell = v => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : '"' + String(v ?? '').replace(/"/g, '""') + '"');
const show = (c, v) => (c.money ? money(v) : c.date ? fmtDate(v) : v);

// A table with a totals row (columns marked sum) and a CSV download of exactly what it shows.
// cols: [{ k, h, money?, sum?, date?, r? (right-align), text? (cell to show instead of the raw value) }]
export function ReportTable({ id, title, note, cols, rows, file, range, empty = 'Nothing in this range.', limit }) {
  const sink = useContext(ReportSink);
  const totals = cols.some(c => c.sum) ? Object.fromEntries(cols.filter(c => c.sum).map(c => [c.k, rows.reduce((t, x) => t + (+x[c.k] || 0), 0)])) : null;
  const csv = () => download(`${file}${range ? `-${range.from}-to-${range.to}` : ''}.csv`,
    cols.map(c => csvCell(c.h)).join(',') + '\n' + rows.map(x => cols.map(c => csvCell(x[c.k])).join(',')).join('\n') +
    (totals ? '\n' + cols.map((c, i) => (c.sum ? csvCell(totals[c.k]) : i === 0 ? csvCell('Total') : '')).join(',') : ''));
  const shown = limit ? rows.slice(0, limit) : rows;
  if (sink) sink.set('table:' + (id || title), { kind: 'table', title, note, cols, rows, totals, empty });
  return (
    <div className="panel report">
      <div className="head"><div><h2>{title}</h2>{note && <p className="sub">{note}</p>}</div>{rows.length > 0 && <button className="btn sm no-print" onClick={csv}>Download CSV</button>}</div>
      {rows.length ? <div className="scroll" style={{ marginTop: 8 }}><table>
        <thead><tr>{cols.map(c => <th key={c.k} className={c.money || c.r ? 'r' : ''}>{c.h}</th>)}</tr></thead>
        <tbody>{shown.map((x, i) => <tr key={i}>{cols.map(c => <td key={c.k} className={c.money || c.r ? 'r num' : ''}>{c.text ? c.text(x) : show(c, x[c.k])}</td>)}</tr>)}</tbody>
        {totals && <tfoot><tr>{cols.map((c, i) => <td key={c.k} className={c.money || c.r ? 'r num' : ''}><b>{c.sum ? show(c, totals[c.k]) : i === 0 ? 'Total' : ''}</b></td>)}</tr></tfoot>}
      </table>
        {limit && rows.length > limit && <p className="sub">Showing {limit} of {rows.length}. The CSV has them all.</p>}
      </div> : <p className="sub" style={{ marginTop: 6 }}>{empty}</p>}
    </div>
  );
}

// A row of headline figures: [[label, value, hint?], …]
export function Tiles({ items }) {
  const sink = useContext(ReportSink);
  if (sink) sink.set('tiles', { kind: 'tiles', items });
  return <div className="grid g4">{items.map(([label, value, hint]) => <div className="panel stat" key={label}><small>{label}</small><b className="num">{value}</b>{hint && <span className="sub">{hint}</span>}</div>)}</div>;
}

// A sentence that belongs in the PDF too (plain text only).
export function Note({ id, text, box }) {
  const sink = useContext(ReportSink);
  if (sink) sink.set('note:' + id, { kind: 'note', text });
  return box ? <div className="note">{text}</div> : <p className="sub">{text}</p>;
}
