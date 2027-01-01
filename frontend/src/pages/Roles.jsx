import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';

function RoleSheet({ ctx, role, catalog, onDone }) {
  const { L, toast, closeSheet, user: me } = ctx, isNew = !role;
  const [f, setF] = useState(() => ({ name: role ? role.name : '', description: role ? role.description : '', permissions: role ? role.permissions : ['collect'] }));
  const [error, setError] = useState('');
  const toggle = k => setF({ ...f, permissions: f.permissions.includes(k) ? f.permissions.filter(x => x !== k) : [...f.permissions, k] });
  const submit = async e => {
    e.preventDefault(); setError('');
    try { await (isNew ? api('/roles', 'POST', f) : api('/roles/' + role.id, 'PUT', f)); toast(isNew ? 'Role created' : 'Role updated'); closeSheet(); onDone(); }
    catch (err) { setError(err.message); }
  };
  return (
    <>
      <h2>{isNew ? L('New role', 'புதிய பங்கு') : L('Edit role', 'பங்கைத் திருத்து')}</h2>
      {error && <div className="alert" role="alert">{error}</div>}
      <form className="grid" style={{ gap: 12 }} onSubmit={submit}>
        <label className="field">Role name<input type="text" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} required maxLength="40" placeholder="Accountant" /></label>
        <label className="field">What this role is for<input type="text" value={f.description} onChange={e => setF({ ...f, description: e.target.value })} maxLength="120" /></label>
        <fieldset className="perms"><legend>Can do</legend>
          {catalog.map(p => { const mine = me.isAdmin || me.permissions.includes(p.key);
            return (
              <label className="check" key={p.key}>
                <input type="checkbox" checked={f.permissions.includes(p.key)} onChange={() => toggle(p.key)} disabled={!mine} />
                <span><b>{p.label}</b><small>{p.hint}{!mine ? ' · you do not have this yourself' : ''}</small></span>
              </label>
            ); })}
        </fieldset>
        <p className="sub">Everyone signed in can see Today, Members and passbooks: every shop with See all shops, otherwise only the blocks of their linked collector.</p>
        <div className="acts"><button className="btn pri" style={{ flex: 1 }}>{isNew ? 'Create role' : 'Save changes'}</button><button type="button" className="btn" onClick={closeSheet}>Cancel</button></div>
      </form>
    </>
  );
}

export default function Roles({ ctx }) {
  const { L, toast, openSheet } = ctx;
  const [res, setRes] = useState(null), [confirm, setConfirm] = useState('');
  const load = useCallback(() => api('/roles').then(setRes).catch(e => toast(e.message)), [toast]);
  useEffect(() => { load(); }, [load]);
  if (!res) return <p className="sub">Loading…</p>;
  // Only permissions the server still offers are shown; keys of removed menus left on old roles are skipped.
  const label = Object.fromEntries(res.permissions.map(p => [p.key, p.label]));
  const del = async r => { try { await api('/roles/' + r.id, 'DELETE'); toast('Role deleted'); load(); } catch (e) { toast(e.message); } setConfirm(''); };
  const main = ['OWNER', 'MANAGER', 'CASHIER'].map(k => res.roles.find(r => r.main === k)).filter(Boolean), rest = res.roles.filter(r => !r.main);
  const card = r => (
          <div className="panel" key={r.id}>
            <div className="head"><div><h2>{r.name}</h2><p className="sub">{r.description || 'No description'}</p></div>
              <span className={'chip' + (r.system ? ' gold' : '')}>{r.users} user{r.users === 1 ? '' : 's'}</span></div>
            <div className="acts" style={{ marginTop: 12 }}>
              {r.system ? <span className="chip good">Every permission</span> : r.permissions.some(k => label[k]) ? r.permissions.filter(k => label[k]).map(k => <span className="chip" key={k}>{label[k]}</span>) : <span className="chip bad">No permissions: view only</span>}
            </div>
            <div className="acts" style={{ marginTop: 14 }}>
              {r.system ? <span className="sub">Locked. This role always has full access.</span> : r.main ? <span className="sub">Fixed. Make a new role for a different set of permissions.</span> : confirm === r.id ? <>
                <span className="sub">Delete this role?</span><button className="btn sm pri" onClick={() => del(r)}>Delete</button><button className="btn sm" onClick={() => setConfirm('')}>Cancel</button>
              </> : <>
                <button className="btn sm" onClick={() => openSheet(<RoleSheet ctx={ctx} role={r} catalog={res.permissions} onDone={load} />)}>Edit</button>
                {r.users ? <span className="sub">Move its users to another role to delete it.</span> : <button className="btn sm ghost" onClick={() => setConfirm(r.id)}>Delete</button>}
              </>}
            </div>
          </div>
  );
  return (
    <>
      <div className="ur-top"><p className="sub" style={{ margin: 0 }}>{L('Owner, Manager and Cashier are fixed. Give each user one role.', 'உரிமையாளர், மேலாளர், காசாளர் மாறாதவை. ஒவ்வொருவருக்கும் ஒரு பங்கு.')}</p><div className="acts">
        <button className="btn pri" onClick={() => openSheet(<RoleSheet ctx={ctx} catalog={res.permissions} onDone={load} />)}>New role</button>
      </div></div>
      <div className="grid g2">{main.map(card)}</div>
      {rest.length > 0 && <><h3 style={{ margin: '18px 0 8px' }}>{L('Other roles', 'மற்ற பங்குகள்')}</h3><div className="grid g2">{rest.map(card)}</div></>}
    </>
  );
}
