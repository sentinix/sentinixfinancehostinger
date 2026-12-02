import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { Head, Shop, LedgerSheet, ScopeNote } from '../components/parts.jsx';
import { money, fmtDate, formData } from '../utils/format.js';
import LoanTerms from '../thandal/LoanTerms.jsx';
import { EditMemberSheet, MemberHistorySheet } from '../thandal/MemberEdit.jsx';
import { bySize, schemeOfChit } from './Schemes.jsx';

export default function Members({ ctx }) {
  const { data, L, act, openSheet, memberOf, blockOf, can } = ctx;
  const [k, setK] = React.useState(0), defPct = data.settings.deductionPct == null ? 10 : data.settings.deductionPct;
  const add = async e => {
    e.preventDefault(); const form = e.target;
    if (await act(() => api('/members', 'POST', formData(e)), 'Member added. Hand over the chit amount to start collection.')) { form.reset(); setK(k + 1); ctx.navigate('/handover'); }
  };
  const open = c => openSheet(<LedgerSheet ctx={ctx} chitId={c.id} />);
  const editButtons = m => <><button className="btn sm" onClick={() => openSheet(<EditMemberSheet ctx={ctx} member={m} />)}>Edit</button><button className="btn sm ghost" onClick={() => openSheet(<MemberHistorySheet ctx={ctx} member={m} />)}>History</button></>;
  const archivedShops = data.members.filter(m => m.archived), archivedIds = new Set(archivedShops.map(m => m.id));
  // Filter by scheme (biggest first), or the loans on typed-in terms; Schemes links here with ?scheme=
  const [params, setParams] = useSearchParams(), schemeFilter = params.get('scheme') || 'all';
  const onScheme = c => { const s = schemeOfChit(data.schemes, c); return schemeFilter === 'all' || (schemeFilter === 'custom' ? !s : !!s && s.id === schemeFilter); };
  const chits = data.chits.filter(c => !archivedIds.has(c.memberId) && onScheme(c)); // archived shops' chits are all closed
  return (
    <>
      <Head title={L('Members', 'உறுப்பினர்கள்')} sub={`${data.members.length - archivedShops.length} shop owners, ${chits.length} chits${archivedShops.length ? `, ${archivedShops.length} archived` : ''}. Select a row to open the passbook and calendar.`} />
      <ScopeNote ctx={ctx} />
      {can('members') && <details className="panel"><summary style={{ cursor: 'pointer', fontWeight: 600 }}>Add a member</summary>
        <form className="form" style={{ marginTop: 14 }} onSubmit={add}>
          <label className="field">Shop name<input type="text" name="name" required /></label>
          <label className="field">Owner<input type="text" name="owner" required /></label>
          <label className="field">Mobile<input type="text" name="phone" inputMode="numeric" /></label>
          <label className="field">Shop number<input type="text" name="shopNo" required placeholder="VA-214" /></label>
          <label className="field">Block<select name="blockId">{data.blocks.filter(b => !b.archived).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <LoanTerms key={k} defPct={defPct} schemes={data.schemes.filter(s => !s.archived)} />
          <button className="btn pri">Add member</button>
        </form>
      </details>}
      <div className="filters">
        <label className="field" style={{ margin: 0 }}>Scheme<select value={schemeFilter} onChange={e => setParams(e.target.value === 'all' ? {} : { scheme: e.target.value })}>
          <option value="all">All schemes</option>
          {[...data.schemes].sort(bySize).map(x => <option key={x.id} value={x.id}>{x.name} · {money(x.amount)}{x.archived ? ' (archived)' : ''}</option>)}
          <option value="custom">Typed-in terms</option></select></label>
      </div>
      <div className="panel scroll"><table>
        <thead><tr><th>Shop</th><th>Member</th><th>Scheme</th><th>Repaid</th><th className="r">Arrears</th><th>Collector</th>{can('members') && <th></th>}</tr></thead>
        <tbody>{chits.map(c => { const m = memberOf(c);
          return (
            <tr className="click" key={c.id} tabIndex={0} onClick={() => open(c)} onKeyDown={e => { if (e.key === 'Enter') open(c); }}>
              <td><Shop>{m.shopNo}</Shop></td>
              <td><b>{m.name}</b><br /><span className="sub">{m.owner} · {m.phone}</span></td>
              <td>{c.schemeName}<br /><span className="sub">{c.startDate ? `from ${fmtDate(c.startDate)}` : 'awaiting handover'}</span></td>
              <td style={{ minWidth: 150 }}><span className="num">{c.paidDays} / {c.days} days · bal {money(c.balance)}</span><br /><span className="sub">{c.startDate ? `${fmtDate(c.startDate)} to ${fmtDate(c.endDate)}` : 'Not started'}</span>
                <div className="bar lt" style={{ height: 6, marginTop: 4 }}><i style={{ width: (c.paidDays / c.days) * 100 + '%' }} /></div></td>
              <td className="r num">{c.status === 'awaiting' ? <span className="chip gold">Awaiting handover</span> : c.status === 'closed' ? <span className="chip">Closed</span>
                : c.arrearDays ? <span className="chip bad">{c.arrearDays} days · {money(c.arrearDays * c.daily)}</span> : <span className="chip good">Up to date</span>}</td>
              <td>{blockOf(c).collector}</td>
              {can('members') && <td onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}><div className="acts">{editButtons(m)}</div></td>}
            </tr>
          ); })}</tbody>
      </table></div>
      {archivedShops.length > 0 && <div className="panel"><h2>Archived shops</h2>
        <p className="sub">Every chit closed. Kept for the record; open a passbook to see the history.</p>
        <div className="rows" style={{ marginTop: 6 }}>
          {archivedShops.map(m => { const cs = data.chits.filter(c => c.memberId === m.id), b = data.blocks.find(x => x.id === m.blockId);
            return (
              <div className="row" key={m.id}><Shop>{m.shopNo}</Shop>
                <div className="who"><b>{m.name}</b><span>{m.owner} · {b ? b.name : 'No block'} · {cs.length} closed chit{cs.length === 1 ? '' : 's'}</span></div>
                <span className="chip">Archived</span>
                {cs[0] && <button className="btn sm" onClick={() => open(cs[cs.length - 1])}>Passbook</button>}
                {can('members') && editButtons(m)}
                {can('members') && <button className="btn sm" onClick={() => act(() => api(`/members/${m.id}/archived`, 'PUT', { archived: false }), `${m.name} restored`)}>Restore</button>}
              </div>
            ); })}
        </div>
      </div>}
    </>
  );
}
