import React, { useCallback, useEffect, useState } from 'react';
import SearchSelect from '../components/SearchSelect.jsx';
import { api } from '../api/client.js';
import { when, labelOf, searchQuery, filterProblem, changeRows, hasChange, approvalText, auditCsv } from './auditView.js';

function Detail({ row }) {
  const rows = changeRows(row.previous, row.next);
  return (
    <div className="panel" style={{ margin: '4px 0 8px' }}>
      {approvalText(row.approval) && <p className="pos">{approvalText(row.approval)}</p>}
      {row.reason && <p>Reason: <b>{row.reason}</b></p>}
      {hasChange(row) && (
        <table><thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead>
          <tbody>{rows.map(c => <tr key={c.field}><td>{c.field}</td><td>{c.before}</td><td className={c.changed ? 'neg' : ''}>{c.after}</td></tr>)}</tbody></table>
      )}
      <p className="sub">{row.method} {row.path} · record {row.entityType}{row.entityId ? ' ' + row.entityId : ''}</p>
    </div>
  );
}

// Searchable audit trail: who did what to which record, when, why and who approved it. Read only.
export default function AuditTrail({ toast }) {
  const [f, setF] = useState({ from: '', to: '', user: '', action: '', entityType: '', entityId: '', q: '' });
  const [page, setPage] = useState(1), [res, setRes] = useState(null), [actions, setActions] = useState([]), [open, setOpen] = useState('');
  const problem = filterProblem(f);
  useEffect(() => { api('/audit/actions').then(r => setActions(r.actions)).catch(() => {}); }, []);
  const load = useCallback(() => {
    if (problem) return;
    setRes(null);
    api('/audit/search?' + searchQuery(f, page)).then(setRes).catch(e => { toast(e.message); setRes({ rows: [], total: 0, pages: 1 }); });
  }, [f, page, problem, toast]);
  useEffect(() => { load(); }, [load]);
  const set = (k, v) => { setF(x => ({ ...x, [k]: v })); setPage(1); };

  const exportCsv = async () => {
    try {
      const all = await api('/audit/search?' + searchQuery(f, 1, 200)); // up to the latest 200 matching records
      const blob = new Blob([auditCsv(all.rows, actions)], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'audit-trail.csv'; a.click(); URL.revokeObjectURL(a.href);
    } catch (e) { toast(e.message); }
  };

  return (
    <>
      <div className="filters" style={{ flexWrap: 'wrap', gap: 8 }}>
        <label className="field">From<input type="date" value={f.from} onChange={e => set('from', e.target.value)} /></label>
        <label className="field">To<input type="date" value={f.to} onChange={e => set('to', e.target.value)} /></label>
        <label className="field">User<input type="text" value={f.user} onChange={e => set('user', e.target.value)} placeholder="username" /></label>
        <label className="field">Action<SearchSelect value={f.action} onChange={v => set('action', v)} emptyLabel="All actions" options={actions.map(a => ({ value: a.action, label: a.label || a.action }))} /></label>
        <label className="field">Record ID<input type="text" value={f.entityId} onChange={e => set('entityId', e.target.value)} placeholder="group, member, receipt…" /></label>
        <label className="field">Search<input type="text" value={f.q} onChange={e => set('q', e.target.value)} placeholder="reason, user, record" /></label>
        <button type="button" className="btn" onClick={exportCsv}>Download CSV</button>
      </div>
      {problem && <div className="alert" role="alert">{problem}</div>}
      {res && <p className="sub">{res.total.toLocaleString('en-IN')} record{res.total === 1 ? '' : 's'}. Audit records are permanent: nobody can edit or delete them.</p>}
      <div className="panel scroll"><table>
        <thead><tr><th>When</th><th>User</th><th>Action</th><th>Record</th><th>Reason</th></tr></thead>
        <tbody>
          {!res ? <tr><td colSpan="5" className="sub">Loading…</td></tr>
            : res.rows.length ? res.rows.map(r => (
              <React.Fragment key={r.id}>
                <tr onClick={() => setOpen(open === r.id ? '' : r.id)} style={{ cursor: 'pointer' }} aria-expanded={open === r.id}>
                  <td className="num">{when(r.at)}</td><td><b title={r.userId}>{r.userName || r.by}</b>{r.userName && r.userName !== r.by && <div className="sub">{r.by}</div>}</td>
                  <td><span className={'chip' + (/reversed|deleted|voided|cancel|cleared/.test(r.action) ? ' bad' : '')}>{labelOf(r, actions)}</span>{r.approval ? <span className="chip good" style={{ marginLeft: 6 }}>approved</span> : null}</td>
                  <td>{r.entityType}{r.entityId ? <span className="sub"> · {r.entityId}</span> : null}</td>
                  <td>{r.reason}</td>
                </tr>
                {open === r.id && <tr><td colSpan="5"><Detail row={r} /></td></tr>}
              </React.Fragment>))
            : <tr><td colSpan="5" className="sub">No records match.</td></tr>}
        </tbody>
      </table></div>
      {res && res.pages > 1 && (
        <div className="acts" style={{ justifyContent: 'center', marginTop: 12 }}>
          <button type="button" className="btn sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="sub">Page {page} of {res.pages}</span>
          <button type="button" className="btn sm" disabled={page >= res.pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </>
  );
}
