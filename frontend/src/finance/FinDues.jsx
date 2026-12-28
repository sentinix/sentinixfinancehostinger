import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { inr, dateText, finPath, DUE_TABS, matches } from './fin.js';
import { useLoad, Loading, ErrorBox, FinHead, DataTable, Tabs, may } from './ui.jsx';
import { T } from './i18n.js';

// Pending Dues: what is due and overdue, in groups, each with quick links to the ledger, the details and recording a payment.
// Overdue is worked out on the server from the actual due dates and each transaction's grace days.
export default function FinDues({ ctx }) {
  const [sp, setSp] = useSearchParams(), tab = sp.get('tab') || 'overdue_interest', q = sp.get('q') || '';
  const set = (k, v) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const { data, error, loading, reload } = useLoad(() => api('/finance/dues'), []);
  const collector = !!ctx.user.collectorOnly;   // a collector login: dues and Record Payment only
  const canPay = may(ctx, 'financecollect'), canNote = !collector && may(ctx, 'finance', 'financecollect');
  const rows = useMemo(() => (data ? data.rows : []).filter(r => r.categories.includes(tab)).filter(r => matches({ ...r.client, loanNo: r.loanNo }, q, ['name', 'shopNo', 'phone', 'loanNo']))
    .map(r => ({ ...r, id: r.loanId, clientName: r.client ? r.client.name : '', shopNo: r.client ? r.client.shopNo : '', phone: r.client ? r.client.phone : '' })), [data, tab, q]);
  const due = tab === 'upcoming' ? 'nextDueDate' : tab === 'maturing' || tab === 'overdue_principal' ? 'maturityDate' : tab === 'closed' ? 'closedDate' : 'dueDate';
  const cols = [
    { key: 'clientName', label: T('Client'), render: r => <><b>{r.clientName}</b><div className="sub">{T('Shop')}{' '}{r.shopNo} · <a href={`tel:${r.phone}`}>{r.phone}</a></div>
      {r.followUp && <div className="sub" title={r.followUp.note}>{T('Note:')}{' '}{r.followUp.note.slice(0, 40)}{r.followUp.remindOn ? T(' · call {0}', [dateText(r.followUp.remindOn)]) : ''}</div>}</> },
    { key: 'loanNo', label: T('Finance ID') }, { key: due, label: tab === 'closed' ? T('Closed on') : tab === 'upcoming' ? T('Next due') : tab === 'maturing' || tab === 'overdue_principal' ? T('Maturity') : T('Due date'), type: 'date' },
    ...(tab === 'upcoming' ? [{ key: 'nextDuePaise', label: T('Expected interest'), type: 'money' }] : []),
    { key: 'interestPendingPaise', label: T('Interest Pending'), type: 'money' }, { key: 'principalOutPaise', label: T('Principal Outstanding'), type: 'money' },
    { key: 'totalPendingPaise', label: T('Total Pending'), type: 'money' }, ...(tab.startsWith('overdue') ? [{ key: 'daysOverdue', label: T('Days Overdue'), type: 'num', render: r => <span className="neg">{r.daysOverdue}</span> }] : []),
    { key: 'lastPaymentDate', label: T('Last Payment'), type: 'date' },
    { key: 'a', label: T('Actions'), nosort: true, render: r => <span className="facts">
      {!collector && <><Link className="btn sm" to={finPath.ledger(r.client.id, r.loanId)}>{T('Ledger')}</Link><Link className="btn sm" to={finPath.loan(r.loanId)}>{T('Details')}</Link></>}
      {canPay && r.status !== 'closed' && <Link className="btn sm pri collect" to={finPath.collect(r.client.id, r.loanId)}>{T('Record Payment')}</Link>}
      {canNote && r.status !== 'closed' && <button type="button" className="btn sm" onClick={() => ctx.openSheet(<NoteSheet ctx={ctx} r={r} onDone={reload} />)}>{T('Note')}</button>}</span> }
  ];
  return (
    <>
      <FinHead title={T('Pending Dues')} sub={T('What is due and overdue as of {0}. Overdue means past the due date and its grace days.', [dateText(ctx.data.today)])} />
      <Tabs label={T('Dues')} value={tab} onChange={v => set('tab', v)} tabs={DUE_TABS.map(([k, t]) => [k, T(t), data ? data.counts[k] : undefined])} />
      <div className="fbar"><input type="search" className="fsearch" value={q} onChange={e => set('q', e.target.value)} placeholder={T('Search name, shop, phone or Finance ID')} aria-label={T('Search dues')} /></div>
      <ErrorBox error={error} retry={reload} />
      {loading && !data ? <Loading /> : <DataTable rows={rows} columns={cols} rowKey={r => r.loanId} empty={q ? T('Nothing matches the search.') : T('Nothing here right now.')}
        initialSort={tab.startsWith('overdue') ? { key: 'daysOverdue', dir: 'desc' } : { key: due, dir: 'asc' }} />}
    </>
  );
}

function NoteSheet({ ctx, r, onDone }) {
  const [note, setNote] = useState(''), [on, setOn] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const go = async e => { e.preventDefault(); if (note.trim().length < 2) { setErr(T('Write the note.')); return; } setBusy(true);
    try { await api(`/finance/loans/${r.loanId}/followups`, 'POST', { note, remindOn: on }); ctx.toast(T('Note added')); ctx.closeSheet(); onDone(); } catch (x) { setErr(x.message); setBusy(false); } };
  return <form className="fsheet" onSubmit={go}><h2>{T('Follow-up for {0}', [r.clientName])}</h2><p className="sub">{T('{0} · {1} pending', [r.loanNo, inr(r.totalPendingPaise)])}</p>
    <label className="field">{T('Note')}<input type="text" value={note} onChange={e => setNote(e.target.value)} autoFocus placeholder={T('e.g. Promised to pay on Friday')} maxLength={300} /></label>
    <label className="field">{T('Call again on (optional)')}<input type="date" value={on} min={ctx.data.today} onChange={e => setOn(e.target.value)} /></label>
    {err && <div className="alert">{err}</div>}<div className="acts"><button className="btn pri" disabled={busy}>{T('Save note')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{T('Cancel')}</button></div></form>;
}
