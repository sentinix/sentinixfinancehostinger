import React, { useState } from 'react';
import { api } from '../api/client.js';

// The spare place of a group, one setting under its members list: a place the group holds until it is filled (a member who discontinues is continued by the spare). Tick it, choose
// the member and from which month they are collected ("not collecting yet" owes nothing and is never a shortage; month N owes from N on, nothing before), save; untick it to turn it off
// (the member owes every month again). member.spareFrom: null = an ordinary member, 0 = not collecting yet, N = collected from month N.
export default function SparePlace({ L = en => en, group, members, onDone }) {
  const spares = members.filter(m => m.spareFrom !== null && m.spareFrom !== undefined), candidates = members.filter(m => m.kind !== 'seat' && (m.spareFrom === null || m.spareFrom === undefined));
  const [forced, setForced] = useState(false), [pick, setPick] = useState(''), [from, setFrom] = useState('0'), [edit, setEdit] = useState({}), [busy, setBusy] = useState(false), [note, setNote] = useState(null);
  const on = forced || spares.length > 0, months = Array.from({ length: group.months }, (_, i) => i + 1);
  const put = async (memberId, body, done) => {
    setBusy(true); setNote(null);
    try { await api(`/chit/groups/${group.id}/spares/${memberId}`, 'PUT', body); await onDone(); setNote({ ok: true, text: L('Saved', 'சேமிக்கப்பட்டது') }); if (done) done(); }
    catch (e) { setNote({ ok: false, text: e.message }); }
    setBusy(false);
  };
  const body = v => (v === '0' ? { spare: true } : { spare: false, fromMonth: v });
  const toggle = async checked => {
    if (checked) { setForced(true); return; }
    if (spares.length && !window.confirm(L('Turn the spare place off? The member owes every month again.', 'மாற்று இடத்தை நிறுத்தவா? உறுப்பினர் மீண்டும் ஒவ்வொரு மாதமும் செலுத்த வேண்டும்.'))) return;
    setBusy(true); setNote(null);
    try { for (const m of spares) await api(`/chit/groups/${group.id}/spares/${m.id}`, 'PUT', { spare: false }); setForced(false); await onDone(); }
    catch (e) { setNote({ ok: false, text: e.message }); }
    setBusy(false);
  };
  const monthSelect = (value, onChange) => <select value={value} onChange={e => onChange(e.target.value)}><option value="0">{L('Not collecting yet', 'இன்னும் வசூல் இல்லை')}</option>{months.map(m => <option key={m} value={m}>{L(`Month ${m}`, `மாதம் ${m}`)}</option>)}</select>;
  return (
    <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
      <label className="check"><input type="checkbox" checked={on} disabled={busy} onChange={e => toggle(e.target.checked)} /> <b>{L('Spare place', 'மாற்று இடம்')}</b> <span className="sub">· {L('a place held until a member leaves; owes nothing and is never a shortage until it is collected', 'ஒரு உறுப்பினர் விலகும் வரை வைக்கப்படும் இடம்; வசூல் தொடங்கும் வரை செலுத்த வேண்டியதும் பற்றாக்குறையும் இல்லை')}</span></label>
      {on && <div style={{ margin: '8px 0 0 24px' }}>
        {spares.map(m => <div key={m.id} className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '4px 0' }}>
          <b>{m.name}</b>
          <label className="sub">{L('Collect from', 'வசூல் தொடக்கம்')} {monthSelect(edit[m.id] ?? String(m.spareFrom || 0), v => setEdit(x => ({ ...x, [m.id]: v })))}</label>
          <button type="button" className="btn sm pri" disabled={busy || (edit[m.id] ?? String(m.spareFrom || 0)) === String(m.spareFrom || 0)} onClick={() => put(m.id, body(edit[m.id]), () => setEdit(x => ({ ...x, [m.id]: undefined })))}>{L('Save', 'சேமி')}</button>
          <button type="button" className="btn sm" disabled={busy} onClick={() => put(m.id, { spare: false })}>{L('Remove', 'நீக்கு')}</button></div>)}
        {candidates.length > 0 && <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '4px 0' }}>
          <label className="sub">{spares.length ? L('Another spare', 'மற்றொரு மாற்று') : L('Who is the spare?', 'மாற்று இடம் யார்?')} <select value={pick} onChange={e => setPick(e.target.value)}><option value="">{L('Choose a member', 'உறுப்பினரைத் தேர்ந்தெடுங்கள்')}</option>{candidates.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
          <label className="sub">{L('Collect from', 'வசூல் தொடக்கம்')} {monthSelect(from, setFrom)}</label>
          <button type="button" className="btn sm pri" disabled={busy || !pick} onClick={() => put(pick, body(from), () => { setPick(''); setFrom('0'); })}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save', 'சேமி')}</button></div>}
        {note && <p className={note.ok ? 'pos' : 'neg'} role="status" style={{ margin: '4px 0' }}>{note.ok ? '✓ ' : ''}{note.text}</p>}
      </div>}
    </div>
  );
}
