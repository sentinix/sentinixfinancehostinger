import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { forgetPeople } from './CollectionPerson.jsx';

// Users & Roles → Field Agents: the Collection Agents list. The people who collect Chit and Finance money without a login; their names are offered on every collection form.
const BLANK = { name: '', phone: '', route: '' };
export default function CollectionAgents({ ctx }) {
  const { L, toast } = ctx, [agents, setAgents] = useState(null), [f, setF] = useState(BLANK), [edit, setEdit] = useState(null), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const load = () => api('/collection-agents').then(r => { setAgents(r.agents); setErr(''); }, e => setErr(e.message));
  useEffect(() => { load(); }, []);
  const run = async (fn, said) => { setBusy(true); setErr(''); try { await fn(); forgetPeople(); await load(); toast(said); setBusy(false); return true; } catch (e) { setErr(e.message); setBusy(false); return false; } };
  const add = async e => { e.preventDefault(); if (await run(() => api('/collection-agents', 'POST', f), L('Agent added', 'முகவர் சேர்க்கப்பட்டார்'))) setF(BLANK); };
  const put = (a, more, said) => run(() => api('/collection-agents/' + a.id, 'PUT', { name: a.name, phone: a.phone, route: a.route, active: !a.archived, ...more }), said);
  const save = async e => { e.preventDefault(); if (await put(edit, {}, L('Agent changed', 'முகவர் மாற்றப்பட்டார்'))) setEdit(null); };
  const row = a => (edit && edit.id === a.id ? <form className="row cp-edit" key={a.id} onSubmit={save}>
    <input type="text" aria-label={L('Name', 'பெயர்')} value={edit.name} maxLength={80} required onChange={e => setEdit({ ...edit, name: e.target.value })} /><input type="tel" aria-label={L('Phone', 'போன்')} value={edit.phone} maxLength={16} placeholder={L('Phone (optional)', 'போன் (விருப்பம்)')} onChange={e => setEdit({ ...edit, phone: e.target.value })} /><input type="text" aria-label={L('Route or area', 'வழித்தடம்')} value={edit.route || ''} maxLength={80} placeholder={L('Route (optional)', 'வழித்தடம் (விருப்பம்)')} onChange={e => setEdit({ ...edit, route: e.target.value })} />
    <button className="btn sm pri" disabled={busy}>{L('Save', 'சேமி')}</button><button type="button" className="btn sm quiet" onClick={() => setEdit(null)}>{L('Cancel', 'ரத்து')}</button></form>
    : <div className="row" key={a.id}><div className="who"><b>{a.name}</b>{(a.phone || a.route) && <span>{[a.phone, a.route].filter(Boolean).join(' · ')}</span>}</div>{a.archived ? <><span className="chip">{L('Not active', 'செயலில் இல்லை')}</span><button type="button" className="btn sm quiet" disabled={busy} onClick={() => put(a, { active: true }, L('Agent active again', 'முகவர் மீண்டும் செயலில்'))}>{L('Make active', 'செயலில் வை')}</button></>
      : <><button type="button" className="btn sm quiet" onClick={() => { setErr(''); setEdit(a); }}>{L('Edit', 'திருத்து')}</button><button type="button" className="btn sm quiet" disabled={busy} onClick={() => put(a, { active: false }, L('Agent is no longer suggested', 'முகவர் பெயர் இனி காட்டப்படாது'))}>{L('Make inactive', 'செயலிழக்கச் செய்')}</button></>}</div>);
  return (
    <div className="panel"><h2>{L('Field Agents (no login)', 'வசூல் முகவர்கள் (உள்நுழைவு இல்லை)')}</h2>
      <p className="sub">{L('People who collect Chit and Finance money without a login. Their names are offered as the collection person. People with a login are offered by themselves. Old receipts keep the name they were saved with.', 'உள்நுழைவு இல்லாமல் சீட்டு, நிதி பணம் வசூலிப்பவர்கள். வசூலித்தவர் பெயரில் இவர்கள் காட்டப்படுவர். உள்நுழைவு உள்ளவர்கள் தானாகவே காட்டப்படுவர். பழைய ரசீதுகளில் பெயர் மாறாது.')}</p>
      {err && <div className="alert" role="alert">{err}</div>}
      {!agents ? !err && <p className="sub">{L('Loading…', 'ஏற்றுகிறது…')}</p> : <div className="rows" style={{ marginTop: 6 }}>{!agents.length && <p className="note">{L('No agents yet. Add the first one below.', 'இன்னும் முகவர் இல்லை. கீழே சேர்க்கவும்.')}</p>}{agents.filter(a => !a.archived).map(row)}{agents.filter(a => a.archived).map(row)}</div>}
      <form className="form" style={{ marginTop: 10 }} onSubmit={add}><label className="field">{L('Name', 'பெயர்')}<input type="text" value={f.name} maxLength={80} required onChange={e => setF({ ...f, name: e.target.value })} /></label>
        <label className="field">{L('Phone (optional)', 'போன் (விருப்பம்)')}<input type="tel" value={f.phone} maxLength={16} onChange={e => setF({ ...f, phone: e.target.value })} /></label>
        <label className="field">{L('Route or area (optional)', 'வழித்தடம் (விருப்பம்)')}<input type="text" value={f.route} maxLength={80} onChange={e => setF({ ...f, route: e.target.value })} /></label><button className="btn pri" disabled={busy}>{L('Add agent', 'முகவரைச் சேர்')}</button></form>
    </div>
  );
}
