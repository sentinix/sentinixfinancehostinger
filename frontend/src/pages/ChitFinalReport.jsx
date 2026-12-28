import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText, localToday } from '../chit/chitBook.js';
import { shiftDay } from '../chit/dayReport.js';
import { TONE_SCREEN, numberedSections, printFinal, pdfFinal, excelFinal, daysTone, headParts } from '../chit/finalReport.js';

const money = p => (p < 0 ? '−' + paiseINR(-p) : paiseINR(p));
const TITLE_TA = { collections: 'வசூல் (ஒவ்வொரு குழுவும், வசூலாகும் மாதம்)', excess: 'கூடுதல்', company: 'நிறுவனம் (நிறுவனம் எடுத்த ஏலங்கள்)', unpaid: 'கொடுக்காத ஏலத் தொகை (வெற்றியாளர்கள்)', dues: 'கையிருப்பு / நிலுவைத் தொகை',
  payouts: 'அன்று கொடுத்த ஏலத் தொகை', totals: 'மொத்தம்', cashTaken: 'கையிருப்பிலிருந்து எடுத்தது' };

// One section: a table with its TOTAL line; heading and excess rows in yellow, as on the paper.
function Section({ L, s }) {
  const heads = s.heads || [], t = s.tone ? TONE_SCREEN[s.tone] : null;
  return (
    <div className="box" style={{ minWidth: 0 }}>
      <h3>{L(s.title, TITLE_TA[s.key] || s.title)}</h3>
      {s.note && <p className="note" style={{ margin: '0 0 6px' }}>{s.note}</p>}
      {!s.rows.length ? <p className="note">{L('None for this day.', 'இந்த நாளுக்கு எதுவும் இல்லை.')}</p> : <div className="scroll"><table>
        <thead><tr>{s.columns.map((c, i) => <th key={i} className={c.money ? '' : 'l'}>{c.label}</th>)}</tr></thead>
        <tbody>{s.rows.map((row, i) => heads.includes(i)
          ? <tr key={i}><td className="l" colSpan={s.columns.length} style={{ background: t ? t.head : 'var(--gold-soft)', color: t ? t.text : 'var(--ink)', fontWeight: 800 }}>{s.key === 'dues' ? (([n, rest]) => <>{n}<span style={{ color: 'var(--ink)' }}>{rest}</span></>)(headParts(row[s.titleCol || 0])) : row[s.titleCol || 0]}</td></tr>
          : <tr key={i} style={t ? { background: t.bg, color: t.text, fontWeight: 600 } : (s.mark || []).includes(i) ? { background: 'var(--gold-soft)' } : undefined}>
            {s.columns.map((c, j) => <td key={j} className={(c.money ? '' : 'l') + (c.money && row[j] < 0 ? ' neg' : '')} style={c.money || c.nowrap ? { whiteSpace: 'nowrap' } : { whiteSpace: 'normal' }}>{c.money ? (row[j] === '' || row[j] == null ? '' : money(row[j])) : c.days && daysTone(row[j]) ? <span style={{ background: daysTone(row[j]).screen[0], color: daysTone(row[j]).screen[1], fontWeight: 800, padding: '2px 8px', borderRadius: 10, display: 'inline-block' }}>{row[j]}</span> : row[j]}</td>)}</tr>)}</tbody>
        {s.foot && <tfoot><tr>{s.columns.map((c, j) => <th key={j} className={c.money ? '' : 'l'} style={{ whiteSpace: 'nowrap', ...(t ? { background: t.head, color: t.text } : {}) }}>{c.money && s.foot[j] !== '' ? money(s.foot[j]) : s.foot[j]}</th>)}</tr></tfoot>}
      </table></div>}
    </div>
  );
}

// Chit → Final report: the office's daily sheet for a day. Left: each group's month being collected, the excess members, the company rows and the payouts not given;
// right: what members still owe; below: total = left − dues and grand total = total − that day's payouts. Print / PDF / Excel. The day is in the address (?d=).
export default function ChitFinalReport({ date, onDate, L = en => en }) {
  const day = date || localToday();
  const [r, setR] = useState(null), [error, setError] = useState('');
  useEffect(() => { setR(null); setError(''); api(`/chit/final-report?date=${day}`).then(setR).catch(e => setError(e.message)); }, [day]);
  const secs = r ? Object.fromEntries(numberedSections(r).map(s => [s.key, s])) : null, T = r && r.totals;
  return (
    <div className="panel">
      {r && <div className="toolbar-end"><ExportBar L={L} make={() => r} print={printFinal} pdf={pdfFinal} excel={excelFinal} /></div>}
      <div className="row daybar">
        <button type="button" className="btn sm" onClick={() => onDate(shiftDay(day, -1))}>{L('← Previous day', '← முந்தைய நாள்')}</button>
        <input type="date" aria-label={L('Day', 'நாள்')} value={day} max={localToday()} onChange={e => e.target.value && onDate(e.target.value)} style={{ maxWidth: 170 }} />
        <button type="button" className="btn sm" disabled={day >= localToday()} onClick={() => onDate(shiftDay(day, 1))}>{L('Next day →', 'அடுத்த நாள் →')}</button>
        {day !== localToday() && <button type="button" className="btn sm" onClick={() => onDate(localToday())}>{L('Today', 'இன்று')}</button>}
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {!r && !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {r && <>
        <Tiles>
          <Tile label={L('Left total', 'இடது மொத்தம்')} value={money(T.leftPaise)} />
          <Tile label={L('Balance amount (dues)', 'நிலுவைத் தொகை')} value={money(T.duePaise)} className={T.duePaise ? 'neg' : ''} />
          {T.cashInHandPaise > 0 && <Tile label={L('Taken from cash in hand', 'கையிருப்பிலிருந்து எடுத்தது')} value={money(T.cashInHandPaise)} className="neg" />}
          <Tile label={L('Total', 'மொத்தம்')} value={money(T.totalPaise)} className={T.totalPaise < 0 ? 'neg' : ''} />
          <Tile label={L('Less paid out that day', 'அன்று கொடுத்தது')} value={money(T.payoutsPaise)} />
          <Tile label={L('Grand total', 'மொத்தத் தொகை')} value={money(T.grandPaise)} className={T.grandPaise < 0 ? 'neg' : 'pos'} />
        </Tiles>
        <div className="final-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 460px), 1fr))', gap: 14, alignItems: 'start' }}>
          <div style={{ display: 'grid', gap: 14, minWidth: 0 }}>
            <Section L={L} s={secs.collections} />
            <Section L={L} s={secs.excess} />
            <Section L={L} s={secs.company} />
            <Section L={L} s={secs.unpaid} />
            {secs.sameDay && <Section L={L} s={secs.sameDay} />}
            {secs.badCollected && <Section L={L} s={secs.badCollected} />}
            <div className="box"><b>{L('Left total', 'இடது மொத்தம்')}: {money(T.leftPaise)}</b></div>
          </div>
          <div style={{ display: 'grid', gap: 14, minWidth: 0 }}>
            <Section L={L} s={secs.dues} />
            {secs.cashTaken && <Section L={L} s={secs.cashTaken} />}
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: 14, alignItems: 'start' }}>
          <Section L={L} s={secs.payouts} />
          <Section L={L} s={secs.totals} />
        </div>
        <p className="note">{L(`As of the end of ${dateText(r.date)}: anything entered with a later date is left out, so an earlier day prints as it was.`, `${dateText(r.date)} முடிவில் உள்ளபடி: பின் தேதியிட்ட பதிவுகள் சேர்க்கப்படாது.`)}</p>
      </>}
    </div>
  );
}
