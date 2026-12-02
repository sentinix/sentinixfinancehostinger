import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText, localToday } from '../chit/chitBook.js';
import { shiftDay } from '../chit/dayReport.js';
import { fullSections, printFull, pdfFull, excelFull } from '../chit/fullReport.js';

const money = p => (p < 0 ? '−' + paiseINR(-p) : paiseINR(p));
const TITLE_TA = { summary: 'மொத்த சுருக்கம் (அன்று வரை எல்லா மாதங்களும்)', collections: 'வசூல் மற்றும் ஏலத் தொகை (ஒவ்வொரு குழுவும், அன்று)', excess: 'கூடுதல் (மாதங்களை விட அதிக உறுப்பினர்கள்)', shortage: 'ஏலத்துக்குப் பின் பற்றாக்குறை',
  company: 'நிறுவன ஏலங்கள் (உறுப்பினர் யாரும் எடுக்காதபோது நிறுவனம் எடுத்தது)', fund: 'பொது நிறுவன நிதி (அன்றைய ஏலத் தொகை)' };

// One section of the report: a table with its TOTAL line; highlighted rows (excess, company auctions) in yellow, as on the paper.
function Section({ L, s }) {
  return (
    <div className="box" style={{ minWidth: 0 }}>
      <h3>{L(s.title, TITLE_TA[s.key] || s.title)}</h3>
      {s.note && <p className="note" style={{ margin: '0 0 6px' }}>{s.note}</p>}
      {!s.rows.length ? <p className="note">{L('None for this day.', 'இந்த நாளுக்கு எதுவும் இல்லை.')}</p> : <div className="scroll"><table>
        <thead><tr>{s.columns.map((c, i) => <th key={i} className={c.money ? '' : 'l'}>{c.label}</th>)}</tr></thead>
        <tbody>{s.rows.map((row, i) => <tr key={i} style={(s.mark || []).includes(i) ? { background: '#fff3b0', color: '#13211a' } : undefined}>
          {s.columns.map((c, j) => <td key={j} className={(c.money ? '' : 'l') + (c.money && row[j] < 0 ? ' neg' : '')} style={c.money ? { whiteSpace: 'nowrap' } : { whiteSpace: 'normal', ...(c.black ? { color: '#000' } : {}) }}>{c.money ? (row[j] === '' || row[j] == null ? '' : money(row[j])) : row[j]}</td>)}</tr>)}</tbody>
        {s.foot && <tfoot><tr>{s.columns.map((c, j) => <th key={j} className={c.money ? '' : 'l'} style={{ whiteSpace: 'nowrap' }}>{c.money && s.foot[j] !== '' ? money(s.foot[j]) : s.foot[j]}</th>)}</tr></tfoot>}
      </table></div>}
    </div>
  );
}

// Chit → Full report: the daily paper report for a day. Left: each group's collection and the excess rows (yellow); right: the shortage after each auction and how
// it was funded; below: the company auctions, the common company fund and the checks against the other reports. Print / PDF / Excel. The day is in the address (?d=).
export default function ChitFullReport({ date, onDate, L = en => en }) {
  const day = date || localToday();
  const [r, setR] = useState(null), [error, setError] = useState('');
  useEffect(() => { setR(null); setError(''); api(`/chit/full-report?date=${day}`).then(setR).catch(e => setError(e.message)); }, [day]);
  const secs = r ? Object.fromEntries(fullSections(r).map(s => [s.key, s])) : null;
  return (
    <div className="panel">
      {r && <div className="toolbar-end"><ExportBar L={L} make={() => r} print={printFull} pdf={pdfFull} excel={excelFull} /></div>}
      <div className="row daybar">
        <button type="button" className="btn sm" onClick={() => onDate(shiftDay(day, -1))}>{L('← Previous day', '← முந்தைய நாள்')}</button>
        <input type="date" aria-label={L('Day', 'நாள்')} value={day} max={localToday()} onChange={e => e.target.value && onDate(e.target.value)} style={{ maxWidth: 170 }} />
        <button type="button" className="btn sm" disabled={day >= localToday()} onClick={() => onDate(shiftDay(day, 1))}>{L('Next day →', 'அடுத்த நாள் →')}</button>
        {day !== localToday() && <button type="button" className="btn sm" onClick={() => onDate(localToday())}>{L('Today', 'இன்று')}</button>}
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {!r && !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {r && <>
        <div className="full-tiles">
        <Tiles>
          <Tile label={L('Collected today', 'இன்று வசூல்')} value={paiseINR(r.totals.collections.receivedTodayPaise)} className="pos" />
          <Tile label={L('Dues', 'நிலுவை')} value={paiseINR(r.totals.collections.duesPaise)} />
          <Tile label={L('Remaining', 'மீதம்')} value={paiseINR(r.totals.collections.remainingPaise)} />
          <Tile label={L('Payout that day', 'அன்றைய ஏலத் தொகை')} value={paiseINR(r.totals.collections.payoutPaise)} />
          <Tile label={L('From excess payments', 'கூடுதல் வசூலிலிருந்து')} value={paiseINR(r.totals.collections.fromExcessPaise)} />
          <Tile label={L('From company fund', 'நிறுவன நிதியிலிருந்து')} value={paiseINR(r.totals.collections.fromCompanyPaise)} className={r.totals.collections.fromCompanyPaise ? 'neg' : ''} />
          <Tile label={L('Shortage after auction', 'ஏலத்துக்குப் பின் பற்றாக்குறை')} value={paiseINR(r.totals.shortages.shortagePaise)} className={r.totals.shortages.shortagePaise ? 'neg' : ''} />
          <Tile label={L('Unfunded', 'நிதி இல்லாதது')} value={paiseINR(r.totals.shortages.unfundedPaise)} className={r.totals.shortages.unfundedPaise ? 'neg' : ''} />
        </Tiles>
        </div>
        <Section L={L} s={secs.summary} />
        <Section L={L} s={secs.collections} />
        <div className="full-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 820px), 1fr))', gap: 14, alignItems: 'start' }}>
          <Section L={L} s={secs.excess} />
          <Section L={L} s={secs.shortage} />
        </div>
        <Section L={L} s={secs.company} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: 14, alignItems: 'start' }}>
          <Section L={L} s={secs.fund} />
          <div className="box"><h3>{L('Checks against the other reports', 'மற்ற அறிக்கைகளுடன் சரிபார்ப்பு')}</h3>
            <ul className="note" style={{ paddingLeft: 18 }}>{r.checks.map(c => <li key={c.what} className={c.ok ? 'pos' : 'neg'}>{c.ok ? '✓' : '✗'} {c.what}: {paiseINR(c.a)}{c.ok ? '' : L(` (the other report shows ${paiseINR(c.b)}; please tell the developer)`, ` (மற்ற அறிக்கை ${paiseINR(c.b)} காட்டுகிறது)`)}</li>)}</ul>
            <p className="note">{L(`As of the end of ${dateText(r.date)}: anything entered with a later date is left out, so an earlier day prints as it was.`, `${dateText(r.date)} முடிவில் உள்ளபடி: பின் தேதியிட்ட பதிவுகள் சேர்க்கப்படாது.`)}</p></div>
        </div>
      </>}
    </div>
  );
}
