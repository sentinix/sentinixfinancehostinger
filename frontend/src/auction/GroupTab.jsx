import React, { useState } from 'react';
import { ConfirmButton, Field } from './ui.jsx';

export default function GroupTab({ group: g, clients, clientName, onChange, onDelete, onAddClient }) {
  const used = new Set(g.members.map(m => m.cid));
  const free = clients.filter(c => !used.has(c.id) && !c.archived); // archived clients cannot join a group
  const [pick, setPick] = useState('');
  const [newName, setNewName] = useState('');
  const picked = free.some(c => c.id === pick) ? pick : free[0]?.id || '';

  const set = patch => onChange({ ...g, ...patch });
  const setMember = (i, patch) => set({ members: g.members.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  const addMember = cid => cid && set({ members: [...g.members, { cid, from: 1, to: g.divisor }] });
  const removeMember = i => {
    const cid = g.members[i].cid;
    const months = {};
    for (const k in g.months) months[k] = g.months[k].winner === cid ? { ...g.months[k], winner: '' } : g.months[k];
    set({ members: g.members.filter((_, j) => j !== i), months });
  };
  const createAndAdd = async () => {
    const name = newName.trim();
    if (!name) return;
    const c = await onAddClient({ name, phone: '' });
    if (c) { setNewName(''); onChange({ ...g, members: [...g.members, { cid: c.id, from: 1, to: g.divisor }] }); }
  };

  return (
    <>
      <div className="panel">
        <h2>Group details</h2>
        <div className="row">
          <label>Chit group name<Field value={g.name} onCommit={v => v.trim() && set({ name: v.trim() })} /></label>
          <label>Group number<Field className="mid" value={g.number || ''} maxLength="20" onCommit={v => set({ number: v.trim() })} /></label>
          <label>Status
            <select value={g.status || 'active'} onChange={e => set({ status: e.target.value })}>
              {[['draft', 'Draft'], ['active', 'Active'], ['completed', 'Completed'], ['suspended', 'Suspended'], ['closed', 'Closed']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <label title="Month 1 of the group">Start month<input type="month" value={g.startMonth || ''} onChange={e => set({ startMonth: e.target.value })} /></label>
          <label>Due day<Field className="small" type="number" min="1" max="31" value={g.dueDay ?? ''} onCommit={v => set({ dueDay: v === '' ? null : Math.min(31, Math.max(1, Math.round(+v) || 1)) })} /></label>
          <label>Chit value (₹)<Field type="number" min="0" step="1000" value={g.value} onCommit={v => set({ value: +v || 0 })} /></label>
          <label>Default commission %<Field className="mid" type="number" min="0" step="0.5" value={g.defComm} onCommit={v => set({ defComm: +v || 0 })} /></label>
          <label>Divide payment by<Field className="mid" type="number" min="1" value={g.divisor} onCommit={v => set({ divisor: Math.max(1, Math.round(+v) || 10) })} /></label>
          <ConfirmButton label="Delete group" confirmLabel="Confirm delete group" onConfirm={onDelete} />
        </div>
        <label className="wide-note">Scheme rules and notes<Field className="text" value={g.notes || ''} maxLength="400" placeholder="Auction on the 5th, late fee, rules agreed" onCommit={v => set({ notes: v })} /></label>
        <p className="note">Payments are taken while the group is Active or Completed. Once payments are recorded, the chit value, divisor and default commission, and each paid month's bid and commission, stay as they were.</p>
      </div>

      <div className="panel">
        <h2>Members in this group</h2>
        {g.members.length > 0 && (
          <div className="scroll">
            <table>
              <thead><tr><th>#</th><th className="l">Client</th><th>Ticket</th><th>Joined</th><th>Pays from month</th><th>Pays till month</th><th title="Monthly: one payment a month. Daily: small amounts on different days.">Pays</th><th className="l">Nominee</th><th className="l">Guarantor</th><th></th></tr></thead>
              <tbody>
                {g.members.map((m, i) => (
                  <tr key={m.cid}>
                    <td>{i + 1}{i >= g.divisor && <> <span className="tag">extra</span></>}</td>
                    <td className="l">{clientName(m.cid)}</td>
                    <td><Field className="small" value={m.ticket || ''} maxLength="10" aria-label={'Ticket of ' + clientName(m.cid)} onCommit={v => setMember(i, { ticket: v.trim() })} /></td>
                    <td><input type="date" value={m.joined || ''} aria-label={'Joining date of ' + clientName(m.cid)} onChange={e => setMember(i, { joined: e.target.value })} style={{ width: '10em' }} /></td>
                    <td><Field className="small" type="number" min="1" value={m.from} onCommit={v => { const from = Math.max(1, Math.round(+v) || 1); setMember(i, { from, to: Math.max(from, m.to) }); }} /></td>
                    <td><Field className="small" type="number" min="1" value={m.to} onCommit={v => setMember(i, { to: Math.max(m.from, Math.round(+v) || m.from) })} /></td>
                    <td><select value={m.pays === 'daily' ? 'daily' : 'monthly'} aria-label={'How ' + clientName(m.cid) + ' pays'} onChange={e => setMember(i, { pays: e.target.value })}><option value="monthly">Monthly</option><option value="daily">Daily</option></select></td>
                    <td><Field className="text" value={m.nominee || ''} maxLength="80" aria-label={'Nominee of ' + clientName(m.cid)} onCommit={v => setMember(i, { nominee: v.trim() })} /></td>
                    <td><Field className="text" value={m.guarantor || ''} maxLength="80" aria-label={'Guarantor of ' + clientName(m.cid)} onCommit={v => setMember(i, { guarantor: v.trim() })} /></td>
                    <td><ConfirmButton label="Remove" confirmLabel="Confirm remove" onConfirm={() => removeMember(i)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="row">
          <label>Add existing client
            <select value={picked} onChange={e => setPick(e.target.value)}>
              {free.length ? free.map(c => <option key={c.id} value={c.id}>{c.name}</option>) : <option value="">No free clients</option>}
            </select>
          </label>
          <button disabled={!picked} onClick={() => addMember(picked)}>Add member</button>
          <label>Or a new client<input value={newName} placeholder="New client name" onChange={e => setNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && createAndAdd()} /></label>
          <button className="ghost" onClick={createAndAdd}>Create and add</button>
        </div>
        <p className="note">
          Each member is set to pay months 1 to {g.divisor}. Change the months for any member if your practice is different. "Pays" says whether a member pays their month in one go or in small amounts on different days; record what they pay on the Payments tab.
        </p>
      </div>
    </>
  );
}
