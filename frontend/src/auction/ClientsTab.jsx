import React, { useState } from 'react';
import { ConfirmButton, Field } from './ui.jsx';

export default function ClientsTab({ clients, groups, onAdd, onUpdate, onDelete, onJoin, onArchive }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const add = async () => {
    if (!name.trim()) return;
    if (await onAdd({ name: name.trim(), phone: phone.trim() })) { setName(''); setPhone(''); }
  };

  const active = clients.filter(c => !c.archived), archived = clients.filter(c => c.archived);
  const running = c => groups.filter(g => !g.archived && g.members.some(m => m.cid === c.id));
  return (
    <div className="panel">
      <h2>Client Master</h2>
      <div className="row">
        <label>Name<input value={name} placeholder="Client name" onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} /></label>
        <label>Phone<input value={phone} placeholder="Optional" onChange={e => setPhone(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} /></label>
        <button onClick={add}>Add client</button>
      </div>
      {active.length === 0 ? (
        <p className="note">{archived.length ? 'No active clients. Add one above, or restore an archived one below.' : 'No clients yet. Add the first one above.'}</p>
      ) : (
        <div className="scroll">
          <table>
            <thead><tr><th>#</th><th className="l">Name</th><th className="l">Phone</th><th className="l">In groups</th><th className="l">Join another group</th><th></th></tr></thead>
            <tbody>
              {active.map((c, i) => {
                const inGroups = groups.filter(g => g.members.some(m => m.cid === c.id));
                const others = groups.filter(g => !inGroups.includes(g) && !g.archived); // archived groups take no new members
                return (
                  <tr key={c.id}>
                    <td>{i + 1}</td>
                    <td className="l"><Field className="text" value={c.name} onCommit={v => v.trim() && onUpdate({ ...c, name: v.trim() })} /></td>
                    <td className="l"><Field className="text" value={c.phone} placeholder="Phone" onCommit={v => onUpdate({ ...c, phone: v.trim() })} /></td>
                    <td className="l">{inGroups.map(g => g.name + (g.archived ? ' (archived)' : '')).join(', ') || 'None'}</td>
                    <td className="l">
                      {others.length > 0 && (
                        <select value="" onChange={e => e.target.value && onJoin(c.id, e.target.value)}>
                          <option value="">Add to group…</option>
                          {others.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                        </select>
                      )}
                    </td>
                    <td className="acts" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                      <button type="button" className="btn sm" onClick={() => onArchive(c.id, true)} disabled={running(c).length > 0}
                        title={running(c).length ? 'In a running group: archive or leave the group first' : 'Move to archived clients'}>Archive</button>
                      <ConfirmButton label="Remove" confirmLabel="Confirm remove" onConfirm={() => onDelete(c.id)} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {archived.length > 0 && <>
        <h2>Archived clients</h2>
        <p className="note">Kept for the record. They cannot join a group until restored.</p>
        <div className="scroll"><table>
          <thead><tr><th className="l">Name</th><th className="l">Phone</th><th className="l">Was in</th><th></th></tr></thead>
          <tbody>{archived.map(c => (
            <tr key={c.id}><td className="l">{c.name}</td><td className="l">{c.phone || '·'}</td>
              <td className="l">{groups.filter(g => g.members.some(m => m.cid === c.id)).map(g => g.name + (g.archived ? ' (archived)' : '')).join(', ') || 'None'}</td>
              <td><button type="button" className="btn sm" onClick={() => onArchive(c.id, false)}>Restore</button></td></tr>))}
          </tbody>
        </table></div>
      </>}
    </div>
  );
}
