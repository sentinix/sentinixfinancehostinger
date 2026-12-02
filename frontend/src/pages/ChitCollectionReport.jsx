import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText, localToday } from '../chit/chitBook.js';
import { shiftDay } from '../chit/dayReport.js';
import { numberedCollection, printCollection, pdfCollection, excelCollection } from '../chit/collectionReport.js';

const money = p => (p < 0 ? '−' + paiseINR(-p) : paiseINR(p));

// One section: a table with its TOTAL line; payments by excess members in yellow.
function Section({ s }) {
  return (
    <div className="box" style={{ minWidth: 0 }}>
      <h3>{s.title}</h3>
      {s.note && <p className="note" style={{ margin: '0 0 6px' }}>{s.note}</p>}
      <div className="scroll"><table>
        <thead><tr>{s.columns.map((c, i) => <th key={i} className={c.money ? '' : 'l'}>{c.label}</th>)}</tr></thead>
        <tbody>{s.rows.map((row, i) => <tr key={i} style={(s.mark || []).includes(i) ? { background: '#fff3b0', color: '#13211a' } : undefined}>
          {s.columns.map((c, j) => <td key={j} className={c.money ? '' : 'l'} style={c.money ? { whiteSpace: 'nowrap' } : { whiteSpace: 'normal' }}>{c.money ? (row[j] === '' || row[j] == null ? '' : money(row[j])) : row[j]}</td>)}</tr>)}
          {!s.rows.length && <tr><td className="l" colSpan={s.columns.length}>None</td></tr>}</tbody>
        <tfoot><tr>{s.columns.map((c, j) => <th key={j} className={c.money ? '' : 'l'} style={{ whiteSpace: 'nowrap' }}>{c.money && s.foot[j] !== '' ? money(s.foot[j]) : s.foot[j]}</th>)}</tr></tfoot>
      </table></div>
    </div>
  );
}

// Chit → Collection report: the payments behind each group's Collection figure in the Final report, to print and check. The day is in the address (?d=).
export default function ChitCollectionReport({ date, onDate, L = en => en }) {
  const day = date || localToday();
  const [r, setR] = useState(null), [error, setError] = useState('');
  useEffect(() => { setR(null); setError(''); api(`/chit/collection-report?date=${day}`).then(setR).catch(e => setError(e.message)); }, [day]);
  return (
    <div className="panel">
      {r && <div className="toolbar-end"><ExportBar L={L} make={() => r} print={printCollection} pdf={pdfCollection} excel={excelCollection} /></div>}
      <div className="row daybar">
        <button type="button" className="btn sm" onClick={() => onDate(shiftDay(day, -1))}>{L('← Previous day', '← முந்தைய நாள்')}</button>
        <input type="date" aria-label={L('Day', 'நாள்')} value={day} max={localToday()} onChange={e => e.target.value && onDate(e.target.value)} style={{ maxWidth: 170 }} />
        <button type="button" className="btn sm" disabled={day >= localToday()} onClick={() => onDate(shiftDay(day, 1))}>{L('Next day →', 'அடுத்த நாள் →')}</button>
        {day !== localToday() && <button type="button" className="btn sm" onClick={() => onDate(localToday())}>{L('Today', 'இன்று')}</button>}
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {!r && !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {r && <>
        <Tiles><Tile label={L('Total collected', 'மொத்த வசூல்')} value={money(r.totalPaise)} className="pos" />
          {r.badDebt && <Tile label={L('Bad debt collected', 'வராக்கடன் வசூல்')} value={money(r.badDebt.totalPaise)} className="pos" />}
          {r.badDebt && <Tile label={L('Collected with bad debt', 'வராக்கடனுடன் வசூல்')} value={money(r.totalPaise + r.badDebt.totalPaise)} />}</Tiles>
        <div style={{ display: 'grid', gap: 14 }}>{numberedCollection(r).map(s => <Section key={s.key} s={s} />)}</div>
        <p className="note">{L(`As of the end of ${dateText(r.date)}: payments entered with a later date are left out.`, `${dateText(r.date)} முடிவில் உள்ளபடி: பின் தேதியிட்ட பதிவுகள் சேர்க்கப்படாது.`)}</p>
      </>}
    </div>
  );
}
