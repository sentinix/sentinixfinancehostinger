import React, { useEffect, useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { dateText, localToday } from '../chit/chitBook.js';
import { shiftDay } from '../chit/dayReport.js';
import { correctionChange, correctionsTable } from '../chit/chitInsights.js';
import { nextDay } from '../utils/dates.js';
import { isSuperAdmin } from '../utils/superAdmin.js';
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

// One-time clean-up (Super Admin): the held-excess uses the app made by itself on 14-11-2026 (a rule since reverted), listed and undone in one step.
function AutoExcessUndo({ L }) {
  const [d, setD] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(null);
  const load = () => api('/chit/maintenance/auto-excess').then(setD).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (err) return <div className="alert" role="alert">{err}</div>;
  if (!d || (!d.rows.length && !done)) return null;
  const undo = async () => {
    if (!window.confirm(L(`Undo ${d.rows.length} held-excess entries the app made by itself (${paiseINR(d.totalPaise)})? The excess goes back to being held with each member, and the later month's money fills the short month again.`, `${d.rows.length} தானியங்கி பதிவுகளை ரத்து செய்யவா?`))) return;
    setBusy(true); try { const r = await api('/chit/maintenance/auto-excess/undo', 'POST', { reason: 'Undo: held excess applied automatically (rule reverted)' }); setDone(r); await load(); } catch (e) { setErr(e.message); } setBusy(false);
  };
  return (
    <div className="panel" style={{ borderColor: 'var(--bad, #b42318)' }}>
      {done ? <p className="pos"><b>{L(`Undone: ${done.undone} entries (${paiseINR(done.totalPaise)}). The excess is held with the members again.`, `${done.undone} பதிவுகள் ரத்து செய்யப்பட்டன.`)}</b></p> : <>
        <b>{L(`Held excess applied by the app itself on 14-11-2026: ${d.rows.length} entries · ${paiseINR(d.totalPaise)}`, `14-11-2026 அன்று தானாக பயன்படுத்தப்பட்ட கூடுதல் தொகை: ${d.rows.length} பதிவுகள்`)}</b>
        <p className="sub">{L('That rule was reverted. Undo these to put each member\'s excess back as held; the later month\'s money then fills the short month again, as before.', 'இவற்றை ரத்து செய்தால் கூடுதல் தொகை மீண்டும் உறுப்பினரிடம் இருக்கும்.')}</p>
        <table><thead><tr><th className="l">{L('Group', 'குழு')}</th><th className="l">{L('Member', 'உறுப்பினர்')}</th><th>{L('Month', 'மாதம்')}</th><th>{L('Amount', 'தொகை')}</th></tr></thead>
          <tbody>{d.rows.map(r => <tr key={r.id}><td className="l">{r.group}</td><td className="l">{r.member}</td><td>{r.month}</td><td>{paiseINR(r.amountPaise)}</td></tr>)}</tbody></table>
        <div className="row" style={{ marginTop: 8 }}><button type="button" className="btn pri" disabled={busy} onClick={undo}>{busy ? L('Undoing…', 'ரத்து செய்கிறது…') : L(`Undo all ${d.rows.length}`, `அனைத்தையும் ரத்து செய் (${d.rows.length})`)}</button></div></>}
    </div>
  );
}

// Corrections: payments whose amount or date was changed, and payments, held excess, payouts and auctions that were reversed, with who, when and why. The day it was done
// is shown (not the time). A quick way to catch mistakes and misuse.
export default function ChitCorrections({ L = en => en }) {
  const today = localToday(), [from, setFrom] = useSticky('corr-from', shiftDay(today, -30)), [to, setTo] = useSticky('corr-to', today), [r, setR] = useState(null), [error, setError] = useState('');
  useEffect(() => { setR(null); setError(''); if (from > to) { setError(L('The from date is after the to date', 'தொடக்க தேதி முடிவு தேதிக்குப் பிறகு உள்ளது')); return; } api(`/chit/corrections?from=${from}&to=${to}`).then(setR).catch(e => setError(e.message)); }, [from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>{isSuperAdmin() && <AutoExcessUndo L={L} />}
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
    </div></>
  );
}
