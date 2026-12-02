import React from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { Head } from '../components/parts.jsx';
import { money, formData } from '../utils/format.js';
import { SchemeSheet, bySize } from './Schemes.jsx';
import CustomerSheet from '../components/CustomerSheet.jsx';

export default function Masters({ ctx }) {
  const { data, L, act, openSheet, can } = ctx;
  const [cq, setCq] = React.useState('');
  const post = (path, msg) => async e => { e.preventDefault(); const form = e.target; if (await act(() => api(path, 'POST', formData(e)), msg)) form.reset(); };
  const patch = (b, field) => e => { if (e.target.value.trim() !== String(b[field])) act(() => api('/blocks/' + b.id, 'PUT', { [field]: e.target.value }), 'Block updated'); };
  const archive = (path, name, on) => act(() => api(`/${path}/archived`, 'PUT', { archived: on }), `${name} ${on ? 'archived' : 'restored'}`);
  const blocks = data.blocks.filter(b => !b.archived), oldBlocks = data.blocks.filter(b => b.archived);
  const shops = b => data.members.filter(m => m.blockId === b.id), activeShops = b => shops(b).filter(m => !m.archived).length;
  // An older backend does not send the archived lists: treat them as empty so this screen still opens.
  const archivedCollectors = data.archivedCollectors || [], archivedModes = data.archivedModes || [];
  const allCollectors = [...data.collectors, ...archivedCollectors], allModes = [...data.modes, ...archivedModes];
  // A name list (collectors, payment modes): Archive or Delete for active entries, Restore or Delete for archived ones.
  const List = ({ items, old, path, all, inUse, archiveBlock }) => <>
    {items.map(x => { const why = archiveBlock(x);
      return (
        <div className="row" key={x}><div className="who"><b>{x}</b></div>
          <button className="btn sm" onClick={() => archive(`${path}/${encodeURIComponent(x)}`, x, true)} disabled={!!why} title={why || 'Stop offering it for anything new'}>Archive</button>
          {inUse(x) || all.length < 2 ? <span className="chip">In use</span> : <button className="btn sm ghost" onClick={() => act(() => api(`/${path}/${encodeURIComponent(x)}`, 'DELETE'), 'Removed')}>Delete</button>}</div>
      ); })}
    {old.length > 0 && <><p className="sub" style={{ marginTop: 10 }}>Archived</p>
      {old.map(x => <div className="row" key={x}><div className="who"><b>{x}</b></div><span className="chip">Archived</span>
        <button className="btn sm" onClick={() => archive(`${path}/${encodeURIComponent(x)}`, x, false)}>Restore</button>
        {!inUse(x) && all.length > 1 && <button className="btn sm ghost" onClick={() => act(() => api(`/${path}/${encodeURIComponent(x)}`, 'DELETE'), 'Removed')}>Delete</button>}</div>)}</>}
  </>;
  // Customers are the shops. They are added here (or with + on Give amount), then picked when giving an amount.
  const blockName = id => (data.blocks.find(b => b.id === id) || { name: 'No block' }).name;
  const cneedle = cq.trim().toLowerCase();
  const customers = [...data.members].sort((a, b) => !!a.archived - !!b.archived || a.shopNo.localeCompare(b.shopNo))
    .filter(m => !cneedle || (m.name + m.owner + m.shopNo + m.phone).toLowerCase().includes(cneedle));
  const openChits = m => data.chits.filter(c => c.memberId === m.id && c.status !== 'closed').length;
  const setArchived = (m, on) => act(() => api(`/members/${m.id}/archived`, 'PUT', { archived: on }), `${m.name} ${on ? 'archived' : 'restored'}`);
  return (
    <>
      <Head title={L('Masters', 'மாஸ்டர்')} sub="Everything in the dropdowns comes from here. Change a master and every screen follows. Archive what you no longer use: it stays in the records but is not offered for anything new." />
      <div className="panel"><div className="head"><div><h2>Customers</h2><p className="sub">The shops you give amounts to. Pick one on the Give amount screen; use + to add a new one.</p></div>
        {can('members') && <button className="btn pri plus" title="Add a customer" aria-label="Add a customer" onClick={() => openSheet(<CustomerSheet ctx={ctx} />)}>+</button>}</div>
        <div style={{ marginTop: 8 }}><input type="search" placeholder="Search shop number, shop, owner or mobile" value={cq} onChange={e => setCq(e.target.value)} aria-label="Search customers" /></div>
        <div className="scroll" style={{ marginTop: 8 }}><table>
          <thead><tr><th>Shop</th><th>Customer</th><th>Mobile</th><th>Block</th><th className="r">Running loans</th><th /></tr></thead>
          <tbody>{customers.length ? customers.map(m => { const n = openChits(m);
            return <tr key={m.id}><td><span className="shop">{m.shopNo || '–'}</span></td><td><b>{m.name}</b>{m.owner && m.owner !== m.name && <><br /><span className="sub">{m.owner}</span></>}</td><td>{m.phone}</td><td>{blockName(m.blockId)}</td>
              <td className="r num">{n}</td>
              <td className="r">{m.archived ? <div className="acts" style={{ justifyContent: 'flex-end' }}><span className="chip">Archived</span>{can('members') && <button className="btn sm" onClick={() => setArchived(m, false)}>Restore</button>}</div>
                : can('members') && <button className="btn sm" onClick={() => setArchived(m, true)} disabled={n > 0} title={n ? `${n} loan${n === 1 ? '' : 's'} not closed yet` : 'Stop offering this customer for new loans'}>Archive</button>}</td></tr>; })
            : <tr><td colSpan="6">{data.members.length ? 'No customer matches.' : 'No customers yet. Use + to add the first one.'}</td></tr>}</tbody>
        </table></div>
      </div>
      <div className="panel"><h2>Market blocks</h2><p className="sub">Edit a name, prefix or collector directly in the row. A block can be archived once none of its shops is active.</p>
        <div className="scroll" style={{ marginTop: 8 }}><table>
          <thead><tr><th>Block</th><th>Prefix</th><th>Collector</th><th className="r">Shops</th><th /></tr></thead>
          <tbody>{blocks.map(b => { const n = shops(b).length, live = activeShops(b);
            const why = live ? `${live} active shop${live === 1 ? '' : 's'} in this block` : blocks.length < 2 ? 'Keep at least one block active' : '';
            return <tr key={b.id + b.name + b.code}>
              <td><input type="text" defaultValue={b.name} onBlur={patch(b, 'name')} aria-label="Block name" /></td>
              <td style={{ width: 110 }}><input type="text" defaultValue={b.code} maxLength="4" onBlur={patch(b, 'code')} aria-label="Shop number prefix" /></td>
              <td><select value={b.collector} onChange={e => act(() => api('/blocks/' + b.id, 'PUT', { collector: e.target.value }), 'Block updated')} aria-label="Collector">
                {!data.collectors.includes(b.collector) && <option>{b.collector}</option>}{data.collectors.map(a => <option key={a}>{a}</option>)}</select></td>
              <td className="r num">{live}{n > live ? <span className="sub"> (+{n - live} archived)</span> : ''}</td>
              <td className="r"><div className="acts" style={{ justifyContent: 'flex-end' }}>
                <button className="btn sm" onClick={() => archive('blocks/' + b.id, b.name, true)} disabled={!!why} title={why || 'Stop offering this block for new shops'}>Archive</button>
                {n || data.blocks.length < 2 ? <span className="chip">In use</span> : <button className="btn sm ghost" onClick={() => act(() => api('/blocks/' + b.id, 'DELETE'), 'Block deleted')}>Delete</button>}
              </div></td>
            </tr>; })}</tbody>
        </table></div>
        {oldBlocks.length > 0 && <div className="rows" style={{ marginTop: 10 }}><p className="sub">Archived blocks</p>
          {oldBlocks.map(b => <div className="row" key={b.id}><div className="who"><b>{b.name}</b><span>{b.code} · {b.collector} · {shops(b).length} archived shop{shops(b).length === 1 ? '' : 's'}</span></div>
            <span className="chip">Archived</span>
            <button className="btn sm" onClick={() => archive('blocks/' + b.id, b.name, false)}>Restore</button>
            {!shops(b).length && <button className="btn sm ghost" onClick={() => act(() => api('/blocks/' + b.id, 'DELETE'), 'Block deleted')}>Delete</button>}</div>)}
        </div>}
        <form className="form" style={{ marginTop: 14 }} onSubmit={post('/blocks', 'Block added')}>
          <label className="field">New block<input type="text" name="name" required placeholder="Food grains" /></label>
          <label className="field">Shop prefix<input type="text" name="code" required maxLength="4" placeholder="FG" /></label>
          <label className="field">Collector<select name="collector">{data.collectors.map(a => <option key={a}>{a}</option>)}</select></label>
          <button className="btn pri">Add block</button>
        </form>
      </div>
      <div className="grid g2">
        <div className="panel"><h2>Collectors</h2><p className="sub">A collector can be archived once no active block is assigned to them.</p>
          <div className="rows" style={{ marginTop: 6 }}><List items={data.collectors} old={archivedCollectors} path="collectors" all={allCollectors}
            inUse={x => data.blocks.some(b => b.collector === x)} archiveBlock={x => { const n = blocks.filter(b => b.collector === x).length; return n ? `Still collects for ${n} active block${n === 1 ? '' : 's'}` : ''; }} /></div>
          <form className="form" style={{ marginTop: 10 }} onSubmit={post('/collectors', 'Collector added')}><label className="field">Name<input type="text" name="name" required /></label><button className="btn pri">Add collector</button></form>
        </div>
        <div className="panel"><h2>Payment modes</h2><p className="sub">The first mode is the one-tap button on the Collect screen. Archived modes stay on old receipts.</p>
          <div className="rows" style={{ marginTop: 6 }}><List items={data.modes} old={archivedModes} path="modes" all={allModes}
            inUse={x => data.todayPayments.some(p => p.mode === x)} archiveBlock={() => (data.modes.length < 2 ? 'Keep at least one payment mode active' : '')} /></div>
          <form className="form" style={{ marginTop: 10 }} onSubmit={post('/modes', 'Payment mode added')}><label className="field">Mode<input type="text" name="name" required placeholder="Bank transfer" /></label><button className="btn pri">Add mode</button></form>
        </div>
      </div>
      <div className="panel"><div className="head"><h2>Schemes</h2>{can('schemes') && <Link className="btn sm" to="/schemes">New scheme</Link>}</div>
        <div className="rows" style={{ marginTop: 6 }}>
          {[...data.schemes].sort(bySize).map(s => <div className="row" key={s.id}><div className="who"><b>{s.name}</b><span className="num">{money(s.amount)} chit · {money(s.daily)} × {s.days} days · {s.deductionPct}% deduction</span></div>{s.archived && <span className="chip">Archived</span>}
            {can('schemes') && <button className="btn sm" onClick={() => openSheet(<SchemeSheet ctx={ctx} scheme={s} />)}>Edit</button>}</div>)}
        </div>
      </div>
    </>
  );
}
