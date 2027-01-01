import React, { useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { printTable } from '../chit/exportTable.js';
import { dateText, exportTable, inr, reportCsv } from '../finance/fin.js';
import { DataTable, ErrorBox, Loading, useLoad } from '../finance/ui.jsx';
import { download } from '../utils/format.js';
import { thisYear } from '../ledger/Period.jsx';
import Dates from './Dates.jsx';
import { RowActions } from './entries.jsx';
import { MODES, TYPES, modeText, typeText } from './text.js';

const add = (l, k) => l.reduce((n, r) => n + r[k], 0);
// Every rupee moved with the investors, newest first (GET /investors/transactions). Interest is shown as paid, after TDS, so the money in and out agree with Cash Management; the TDS is
// its own line and column, because it is kept back and not paid out. Reversed entries are hidden until asked for, and never counted.
export default function Transactions({ ctx, can, onSaved, today, version, onLedger }) {
  const { L } = ctx;
  const [range, setRange] = useState(() => thisYear(today)), [who, setWho] = useState(''), [type, setType] = useState(''), [mode, setMode] = useState(''), [old, setOld] = useState(false);
  const { data, error, loading, reload } = useLoad(() => api(`/investors/transactions?from=${range.from}&to=${range.to}`), [range.from, range.to, version]);
  const all = data ? data.rows : [], match = useMemo(() => all.filter(r => (!who || r.who === who) && (!type || r.type === type) && (!mode || r.mode === mode)), [all, who, type, mode]), rows = match.filter(r => old || !r.reversed).map(r => (r.reversed ? { ...r, _className: 'iv-off' } : r)), live = match.filter(r => !r.reversed), gone = match.length - live.length;
  const totals = { inPaise: add(live, 'inPaise'), outPaise: add(live, 'outPaise'), tdsPaise: add(live, 'tdsPaise') };
  const remarks = r => [r.grossPaise > 0 && r.grossPaise !== r.outPaise && L(`Interest ${inr(r.grossPaise)} before TDS`, `TDS-க்கு முன் வட்டி ${inr(r.grossPaise)}`), r.type === 'tds' && L('Kept back to deposit', 'அரசுக்குச் செலுத்த வைத்தது'), r.reference, r.note, r.edited && !r.reversed && L(`Corrected by ${r.edited}`, `திருத்தியவர் ${r.edited}`), r.reversed && `${L('Reversed', 'ரத்து')}: ${r.reason}`].filter(Boolean).join(' · ');
  const name = data && who ? data.people.find(p => p.id === who) : null;
  const report = () => { const en = x => x, plain = r => ({ ...r, date: dateText(r.date), type: typeText(en, r.type), mode: r.mode ? modeText(en, r.mode) : '', remarks: remarks(r) });
    return { title: 'Investor transactions', columns: [{ key: 'date', label: 'Date' }, { key: 'ref', label: 'Voucher' }, { key: 'name', label: 'Investor' }, { key: 'type', label: 'Type' }, { key: 'inPaise', label: 'Money in', type: 'money' }, { key: 'outPaise', label: 'Money out', type: 'money' }, { key: 'tdsPaise', label: 'TDS', type: 'money' }, { key: 'mode', label: 'Mode' }, { key: 'by', label: 'Entered by' }, { key: 'remarks', label: 'Remarks' }], rows: rows.map(plain), totals }; };
  const about = () => [`${dateText(range.from)} to ${dateText(range.to)}`, name && name.name, type && typeText(x => x, type), mode && modeText(x => x, mode)].filter(Boolean).join(' · ');
  const print = () => { const r = report(); r.rows = r.rows.map(x => ({ ...x, type: x.type.replace(/ \(.*\)/, ''), inPaise: x.inPaise || null, outPaise: x.outPaise || null, tdsPaise: x.tdsPaise || null })); printTable(exportTable(r, about(), { big: true })); };
  const cols = [
    { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'ref', label: L('Voucher', 'வவுச்சர்') },
    { key: 'name', label: L('Investor', 'முதலீட்டாளர்'), render: r => <>{r.reversed ? r.name : <button type="button" className="fname iv-name" onClick={() => onLedger(r.who)}>{r.name}</button>}<div className="sub">{r.no}</div></> },
    { key: 'type', label: L('Type', 'வகை'), render: r => typeText(L, r.type) },
    { key: 'inPaise', label: L('Money in', 'வரவு'), type: 'money', render: r => (r.inPaise ? <b className="pos">{inr(r.inPaise)}</b> : '–') }, { key: 'outPaise', label: L('Money out', 'செலவு'), type: 'money', render: r => (r.outPaise ? <b>{inr(r.outPaise)}</b> : '–') }, { key: 'tdsPaise', label: 'TDS', type: 'money', render: r => (r.tdsPaise ? inr(r.tdsPaise) : '–') },
    { key: 'mode', label: L('Mode', 'முறை'), render: r => (r.mode ? modeText(L, r.mode) : '–') }, { key: 'by', label: L('Entered by', 'பதிந்தவர்') }, { key: 'remarks', label: L('Remarks', 'குறிப்பு'), nosort: true, render: r => remarks(r) || '–' },
    can && { key: 'a', label: L('Action', 'செயல்'), nosort: true, render: r => (r.reversed ? '–' : <RowActions ctx={ctx} r={r} onSaved={onSaved} />) }].filter(Boolean);
  const pick = (label, value, set, options) => <label>{label}<select value={value} onChange={e => set(e.target.value)}><option value="">{L('All', 'அனைத்தும்')}</option>{options.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>;
  return <>
    <div className="iv-filter">
      <Dates L={L} today={today} range={range} onRange={setRange} />
      {pick(L('Investor', 'முதலீட்டாளர்'), who, setWho, data ? data.people.map(p => [p.id, `${p.name} (${p.nos.join(', ')})`]) : [])}{pick(L('Type', 'வகை'), type, setType, TYPES(L))}{pick(L('Mode', 'முறை'), mode, setMode, MODES(L))}
      <div className="iv-acts"><button type="button" className="btn fquiet" disabled={!rows.length} onClick={print}>{L('Print', 'அச்சிடு')}</button><button type="button" className="btn fquiet" disabled={!rows.length} onClick={() => download(`investor-transactions-${range.from}-to-${range.to}.csv`, reportCsv(report()), 'text/csv;charset=utf-8')}>{L('Export Excel (.csv)', 'Excel (.csv)')}</button></div>
    </div>
    <ErrorBox error={error} retry={reload} />
    {!data ? loading && <Loading /> : <>
      {gone > 0 && <label className="iv-check"><input type="checkbox" checked={old} onChange={e => setOld(e.target.checked)} />{L(`Show ${gone} reversed (not counted in the totals)`, `ரத்து செய்த ${gone} பதிவுகளையும் காட்டு (மொத்தத்தில் சேராது)`)}</label>}
      <DataTable rows={rows} columns={cols} totals={totals} pageSize={50} empty={L('No transactions on these dates.', 'இந்த தேதிகளில் பதிவு இல்லை.')} /></>}
  </>;
}
