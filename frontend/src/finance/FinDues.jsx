import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import CollectionPerson, { ME, personBody } from '../components/CollectionPerson.jsx';
import { api } from '../api/client.js';
import { inr, dateText, finPath, DUE_TABS, matches } from './fin.js';
import { useLoad, Loading, ErrorBox, FinHead, DataTable, Tabs, may } from './ui.jsx';
import { StartLending, WhatsApp, reminderOf } from './Borrowers.jsx';
import QuickCollect from './QuickCollect.jsx';
import { T } from './i18n.js';

// Pending Dues: what is due and overdue, in groups, each with quick links to the ledger, the details and recording a payment.
// Overdue is worked out on the server from the actual due dates and each transaction's grace days.
export default function FinDues({ ctx }) {
  const [sp, setSp] = useSearchParams(), q = sp.get('q') || '';
  const set = (k, v) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const { data, error, loading, reload } = useLoad(() => api('/finance/dues'), []);
  const tab = sp.get('tab') || (data && DUE_TABS.map(x => x[0]).find(k => k !== 'closed' && data.counts[k] > 0)) || 'overdue_interest';   // opens on the first group with someone in it
  const collector = !!ctx.user.collectorOnly;   // a collector login: dues and Record Payment only
  const canPay = may(ctx, 'financecollect'), canNote = !collector && may(ctx, 'finance', 'financecollect');
  const home = useLoad(() => (collector ? Promise.resolve(null) : api('/finance/home')), []), saved = () => { reload(); home.reload(); };
  const remind = new Map((home.data ? home.data.rows : []).map(x => [x.loanId, x]));
  const rows = useMemo(() => (data ? data.rows : []).filter(r => r.categories.includes(tab)).filter(r => matches({ ...r.client, loanNo: r.loanNo }, q, ['name', 'shopNo', 'phone', 'loanNo']))
    .map(r => ({ ...r, id: r.loanId, clientName: r.client ? r.client.name : '', shopNo: r.client ? r.client.shopNo : '', phone: r.client ? r.client.phone : '' })), [data, tab, q]);
  const due = tab === 'upcoming' ? 'nextDueDate' : tab === 'maturing' || tab === 'overdue_principal' ? 'maturityDate' : tab === 'closed' ? 'closedDate' : 'dueDate';
  const cols = [
    { key: 'clientName', label: T('Borrower'), render: r => <>{collector ? <b>{r.clientName}</b> : <Link className="fname" to={finPath.loan(r.loanId)}>{r.clientName}</Link>}<div className="sub">{r.loanNo} · <a href={`tel:${r.phone}`}>{r.phone}</a></div>
      {r.followUp && <div className="sub" title={r.followUp.note}>{r.followUp.notPaid ? ctx.L('Not paid:', 'செலுத்தவில்லை:') : T('Note:')}{' '}{r.followUp.note.slice(0, 40)}{r.followUp.remindOn ? T(' · call {0}', [dateText(r.followUp.remindOn)]) : ''}{r.followUp.collectedBy ? ` · ${r.followUp.collectedBy}` : ''}</div>}</> },
    { key: due, label: tab === 'closed' ? T('Closed on') : tab === 'maturing' || tab === 'overdue_principal' ? T('End date') : T('Due date'), type: 'date', render: r => <>{dateText(r[due])}{tab.startsWith('overdue') && <div className="neg">{T(r.daysOverdue === 1 ? '{0} day late' : '{0} days late', [r.daysOverdue])}</div>}</> },
    tab === 'upcoming' ? { key: 'nextDuePaise', label: T('Expected interest'), type: 'money' } : { key: 'interestPendingPaise', label: T('Interest to pay'), type: 'money' },
    { key: 'principalOutPaise', label: T('Principal Still Out'), type: 'money' }, { key: 'lastPaymentDate', label: T('Last Payment'), type: 'date' },
    ...(tab === 'closed' ? [] : [{ key: 'a', label: T('Actions'), nosort: true, render: r => <span className="facts">
      {remind.has(r.loanId) && <WhatsApp r={remind.get(r.loanId)} o={reminderOf(ctx)} />}
      {canNote && <button type="button" className="btn sm fquiet" onClick={() => ctx.openSheet(<NoteSheet ctx={ctx} r={r} onDone={reload} />)}>{T('Note')}</button>}
      {canPay && (collector ? <Link className="btn sm pri collect" to={finPath.collect(r.client.id, r.loanId)}>{T('Collect')}</Link>
        : <button type="button" className="btn sm pri collect" onClick={() => ctx.openSheet(<QuickCollect ctx={ctx} rows={[]} loanId={r.loanId} onSaved={saved} />)}>{T('Collect')}</button>)}</span> }])
  ];
  return (
    <>
      <FinHead title={T('Pending Dues')} sub={T('Who has to pay, as of {0}', [dateText(ctx.data.today)])} />
      <ErrorBox error={error} retry={reload} />
      {!data ? loading && <Loading /> : !data.rows.length && !collector ? <StartLending ctx={ctx} onSaved={saved} /> : <>
      <Tabs label={T('Dues')} value={tab} onChange={v => set('tab', v)} tabs={DUE_TABS.map(([k, t]) => [k, T(t), data.counts[k]])} />
      <div className="fbar"><input type="search" className="fsearch" value={q} onChange={e => set('q', e.target.value)} placeholder={T('Search name, shop, phone or loan number')} aria-label={T('Search dues')} /></div>
      <DataTable rows={rows} columns={cols} rowKey={r => r.loanId} empty={q ? T('Nothing matches the search.') : T('Nothing here right now.')}
        initialSort={tab.startsWith('overdue') ? { key: 'daysOverdue', dir: 'desc' } : { key: due, dir: 'asc' }} />
      </>}
    </>
  );
}

function NoteSheet({ ctx, r, onDone }) {
  const [who, setWho] = useState(ME), [note, setNote] = useState(''), [on, setOn] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const go = async e => { e.preventDefault(); if (note.trim().length < 2) { setErr(T('Write the note.')); return; } setBusy(true);
    try { await api(`/finance/loans/${r.loanId}/followups`, 'POST', { note, remindOn: on, ...personBody(who) }); ctx.toast(T('Note added')); ctx.closeSheet(); onDone(); } catch (x) { setErr(x.message); setBusy(false); } };
  return <form className="fsheet" onSubmit={go}><h2>{T('Follow-up for {0}', [r.clientName])}</h2><p className="sub">{T('{0} · {1} pending', [r.loanNo, inr(r.totalPendingPaise)])}</p>
    <label className="field">{T('Note')}<input type="text" value={note} onChange={e => setNote(e.target.value)} autoFocus placeholder={T('e.g. Promised to pay on Friday')} maxLength={300} /></label>
    <label className="field">{T('Call again on (optional)')}<input type="date" value={on} min={ctx.data.today} onChange={e => setOn(e.target.value)} /></label>
    <CollectionPerson L={ctx.L} value={who} onChange={setWho} />
    {err && <div className="alert">{err}</div>}<div className="acts"><button className="btn pri" disabled={busy}>{T('Save note')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{T('Cancel')}</button></div></form>;
}
