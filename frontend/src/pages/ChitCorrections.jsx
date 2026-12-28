import React, { useEffect, useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { dateText, localToday } from '../chit/chitBook.js';
import { shiftDay } from '../chit/dayReport.js';
import { correctionChange, correctionsTable } from '../chit/chitInsights.js';
import { nextDay } from '../utils/dates.js';
import { paiseINR } from '../chit/shared.js';

// The list of corrections already loaded.
export function CorrectionsView({ r, L = en => en }) {
  return (
    <>
      <div className="toolbar-end"><ExportBar make={() => correctionsTable(r)} L={L} /></div>
      <Tiles>
        <Tile label={L('Amount or date edited', 'தொகை அல்லது தேதி திருத்தம்')} value={r.totals.edited} className={r.totals.edited ? 'neg' : 'pos'} />
        <Tile label={L('Reversed', 'திரும்பப் பெற்றது')} value={r.totals.reversed} className={r.totals.reversed ? 'neg' : 'pos'} />
      </Tiles>
      {!r.rows.length ? <p className="note">{L('No payment was edited or reversed in this period.', 'இந்த காலத்தில் எந்த பணமும் திருத்தப்படவில்லை அல்லது திரும்பப் பெறப்படவில்லை.')}</p> : <div className="scroll"><table>
        <thead><tr><th className="l">{L('Done on · by', 'செய்த நாள் · செய்தவர்')}</th><th className="l">{L('What', 'என்ன')}</th><th className="l">{L('Change and reason', 'மாற்றம் மற்றும் காரணம்')}</th></tr></thead>
        <tbody>{r.rows.map((x, i) => <tr key={i}>
          <td className="l" style={{ whiteSpace: 'nowrap' }}>{dateText(x.at)}<div className="sub">{x.by || '—'}</div></td>
          <td className="l" style={{ whiteSpace: 'normal' }}><span className={'chip ' + (x.type === 'edited' ? 'gold' : 'bad')}>{x.type === 'edited' ? L('Edited', 'திருத்தியது') : L('Reversed', 'திரும்பப் பெற்றது')}</span> <b>{x.what}</b>
            <div className="sub">{x.memberName}{x.groupName ? ` · ${x.groupName}` : ''}{x.month ? ` · ${L(`month ${x.month}`, `மாதம் ${x.month}`)}` : ''}</div></td>
          <td className="l" style={{ whiteSpace: 'normal' }}><b>{correctionChange(x)}</b><div className="sub">{x.reason}</div></td></tr>)}</tbody>
      </table></div>}
    </>
  );
}

// Corrections: payments whose amount or date was changed, and payments, held excess, payouts and auctions that were reversed, with who, when and why. The day it was done
// is shown (not the time). A quick way to catch mistakes and misuse.
export default function ChitCorrections({ L = en => en }) {
  const today = localToday(), [from, setFrom] = useSticky('corr-from', shiftDay(today, -30)), [to, setTo] = useSticky('corr-to', today), [r, setR] = useState(null), [error, setError] = useState('');
  useEffect(() => { setR(null); setError(''); if (from > to) { setError(L('The from date is after the to date', 'தொடக்க தேதி முடிவு தேதிக்குப் பிறகு உள்ளது')); return; } api(`/chit/corrections?from=${from}&to=${to}`).then(setR).catch(e => setError(e.message)); }, [from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="panel">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <label>{L('From', 'முதல்')}<input type="date" value={from} max={to} onChange={e => e.target.value && setFrom(e.target.value)} style={{ width: 'auto' }} /></label>
        <label>{L('To', 'வரை')}<input type="date" value={to} min={from} max={nextDay(today)} onChange={e => e.target.value && setTo(e.target.value)} style={{ width: 'auto' }} /></label>
        <button type="button" className="btn sm" onClick={() => { setFrom(shiftDay(today, -6)); setTo(today); }}>{L('Last 7 days', 'கடந்த 7 நாட்கள்')}</button>
        <button type="button" className="btn sm" onClick={() => { setFrom(shiftDay(today, -30)); setTo(today); }}>{L('Last 30 days', 'கடந்த 30 நாட்கள்')}</button>
        <button type="button" className="btn sm" onClick={() => { setFrom(shiftDay(today, -365)); setTo(today); }}>{L('Last year', 'கடந்த ஆண்டு')}</button>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {!r && !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {r && <CorrectionsView r={r} L={L} />}
    </div>
  );
}
