import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { fmtDate } from '../utils/format.js';

// Correct a shop's details. Only what is changed is saved, and each edit is kept in the shop's history.
export function EditMemberSheet({ ctx, member: m }) {
  const { data, act, closeSheet } = ctx;
  const [f, setF] = useState({ name: m.name, owner: m.owner, phone: m.phone === 'Not given' ? '' : m.phone, shopNo: m.shopNo, blockId: m.blockId });
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const blocks = data.blocks.filter(b => !b.archived || b.id === m.blockId);
  const save = async e => {
    e.preventDefault();
    if (await act(() => api(`/members/${m.id}`, 'PUT', f), `${f.name} updated`)) closeSheet();
  };
  return (
    <form onSubmit={save} className="form" style={{ gap: 12 }}>
      <div><span className="chip">{m.shopNo || 'No shop number'}</span><h2 style={{ marginTop: 8 }}>Edit {m.name}</h2><p className="sub">Every change is kept in the shop's history: who, when, and what it was before.</p></div>
      <label className="field">Shop name<input type="text" value={f.name} onChange={set('name')} required /></label>
      <label className="field">Owner<input type="text" value={f.owner} onChange={set('owner')} /></label>
      <label className="field">Mobile<input type="text" inputMode="numeric" value={f.phone} onChange={set('phone')} /></label>
      <label className="field">Shop number<input type="text" value={f.shopNo} onChange={set('shopNo')} placeholder="VA-214" /></label>
      <label className="field">Block<select value={f.blockId} onChange={set('blockId')}>{!f.blockId && <option value="">No block</option>}{blocks.map(b => <option key={b.id} value={b.id}>{b.name}{b.archived ? ' (archived)' : ''}</option>)}</select></label>
      <div className="acts"><button className="btn pri" style={{ flex: 1 }}>Save changes</button><button type="button" className="btn" onClick={closeSheet}>Cancel</button></div>
    </form>
  );
}

// The edits made to a shop's details, newest first.
export function MemberHistorySheet({ ctx, member: m }) {
  const [rows, setRows] = useState(null), [err, setErr] = useState('');
  useEffect(() => { api(`/members/${m.id}/history`).then(r => setRows(r.history), e => setErr(e.message)); }, [m.id]);
  return (
    <>
      <div><span className="chip">{m.shopNo || 'No shop number'}</span><h2 style={{ marginTop: 8 }}>Edit history: {m.name}</h2></div>
      {err ? <p className="sub">{err}</p> : !rows ? <p className="sub">Loading…</p> : rows.length === 0 ? <p className="sub">No edits yet. Changes to the shop's name, owner, mobile, number or block will be listed here.</p> : (
        <div className="rows">
          {rows.map((h, i) => (
            <div className="row" key={i} style={{ alignItems: 'flex-start' }}>
              <div className="who" style={{ flex: 1 }}>
                <b>{fmtDate(h.date)} · {h.time}</b><span style={{ display: 'block' }}>by {h.by}</span>
                {h.changes.map(c => <span key={c.field} style={{ display: 'block' }}>{c.field}: <s>{c.from || 'empty'}</s> → <b>{c.to || 'empty'}</b></span>)}
              </div>
            </div>
          ))}
        </div>
      )}
      <button className="btn" onClick={ctx.closeSheet}>Close</button>
    </>
  );
}
