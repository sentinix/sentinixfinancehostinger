import React from 'react';
import { presets } from '../reports/common.jsx';

const NAMES = L => ({ month: L('This month', 'இந்த மாதம்'), last: L('Last month', 'கடந்த மாதம்') });
export const thisYear = today => { const [from, to] = presets(today).find(p => p[0] === 'fy')[2]; return { from, to: to < today ? to : today }; };
// The dates of a report: a ready-made period or any two dates, never past today.
export default function Period({ L, today, range, onRange }) {
  const list = presets(today).map(([k, text, [from, to]]) => [k, NAMES(L)[k] || text, { from, to: to < today ? to : today }]);
  list.push(['all', L('All Years', 'அனைத்து ஆண்டுகள்'), { from: '2019-01-01', to: today }]);
  return <div className="cl-period no-print"><div className="filters seg" role="group" aria-label={L('Period', 'காலம்')}>{list.map(([k, text, r]) => <button type="button" className="btn" key={k} title={k === 'all' ? L('2019 to today', '2019 முதல் இன்று வரை') : undefined} aria-pressed={r.from === range.from && r.to === range.to} onClick={() => onRange(r)}>{text}</button>)}</div>
    <label>{L('From', 'முதல்')}<input type="date" value={range.from} max={range.to} onChange={e => e.target.value && onRange({ ...range, from: e.target.value })} /></label><label>{L('To', 'வரை')}<input type="date" value={range.to} min={range.from} max={today} onChange={e => e.target.value && onRange({ ...range, to: e.target.value })} /></label></div>;
}
