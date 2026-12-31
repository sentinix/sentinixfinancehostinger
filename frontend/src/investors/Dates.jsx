import React from 'react';
import { presets } from '../reports/common.jsx';

// The dates of the Transactions and the Ledger: a ready-made period, or any two dates, never past today. first: [words, range] of one more choice, on top.
export default function Dates({ L, today, range, onRange, first }) {
  const names = { month: L('This month', 'இந்த மாதம்'), last: L('Last month', 'கடந்த மாதம்') }, cut = d => (d < today ? d : today);
  const list = [...(first ? [first] : []), ...presets(today).map(([k, text, [from, to]]) => [names[k] || text, { from, to: cut(to) }]), ...(first ? [] : [[L('All years', 'அனைத்து ஆண்டுகள்'), { from: '2015-01-01', to: today }]])], at = list.findIndex(x => x[1].from === range.from && x[1].to === range.to);
  return <><label>{L('Period', 'காலம்')}<select value={at} onChange={e => onRange(list[Number(e.target.value)][1])}>{at < 0 && <option value={-1}>{L('Chosen dates', 'தேர்ந்த தேதிகள்')}</option>}{list.map(([text], i) => <option key={i} value={i}>{text}</option>)}</select></label>
    <label>{L('From', 'முதல்')}<input type="date" value={range.from} max={range.to} onChange={e => e.target.value && onRange({ ...range, from: e.target.value })} /></label><label>{L('To', 'வரை')}<input type="date" value={range.to} min={range.from} max={today} onChange={e => e.target.value && onRange({ ...range, to: e.target.value })} /></label></>;
}
