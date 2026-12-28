import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { inr, dateText, finPath, rateText, methodText, modeText, matches } from './fin.js';
import { useLoad, Badge, Loading, ErrorBox, FinHead, DataTable, Tabs, Figures, confirm, may, Empty, ClientPicker } from './ui.jsx';
import { LedgerView } from './FinLedger.jsx';
import { T } from './i18n.js';
import BackLink from '../components/BackLink.jsx';

// ---- Add or edit a client: name, shop number, phone. Nothing else is asked.
export function ClientForm({ ctx, client, onSaved }) {
  const navigate = useNavigate(), edit = !!client;
  const [f, setF] = useState({ name: client ? client.name : '', shopNo: client ? client.shopNo : '', phone: client ? client.phone : '' });
  const [errs, setErrs] = useState({}), [dup, setDup] = useState(null), [anyway, setAnyway] = useState(false), [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [saved, setSaved] = useState(null);
  const set = k => e => { setF({ ...f, [k]: e.target.value }); setErrs({ ...errs, [k]: '' }); if (k === 'phone') setDup(null); };
  const digits = f.phone.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  const check = async () => {
    if (!/^\d{10}$/.test(digits)) return;
    try { const r = await api(`/finance/clients/check?phone=${digits}${edit ? `&except=${client.id}` : ''}`); setDup(r.existing); } catch (e) { /* checked again on save */ }
  };
  const validate = () => {
    const e = {};
    if (f.name.trim().length < 2) e.name = 'Enter the client’s name (at least 2 letters).';
    if (!f.shopNo.trim()) e.shopNo = 'Enter the shop number.';
    if (!/^\d{10}$/.test(digits)) e.phone = 'Enter a 10-digit phone number.';
    setErrs(e); return !Object.keys(e).length;
  };
  const save = async e => {
    e.preventDefault(); setErr('');
    if (!validate() || busy) return;
    setBusy(true);
    try {
      const body = { ...f, ...(anyway ? { allowDuplicate: true, reason } : {}) };
      const r = edit ? await api(`/finance/clients/${client.id}`, 'PUT', body) : await api('/finance/clients', 'POST', body);
      if (onSaved) onSaved(r);
      if (edit) { ctx.toast(T('Client details saved')); ctx.closeSheet(); } else setSaved(r);
    } catch (x) { if (x.data && x.data.code === 'client_exists') setDup(x.data.existing); setErr(x.message); }
    setBusy(false);
  };
  if (saved) return (
    <div className="fsheet">
      <div className="fok" role="status"><b>{T('Client saved')}</b><span>{T('{0} · {1} · Shop {2}', [saved.name, saved.clientNo, saved.shopNo])}</span></div>
      <p className="sub">{T('What next?')}</p>
      <div className="acts fcol">
        <button type="button" className="btn pri" onClick={() => { ctx.closeSheet(); navigate(finPath.newLoan(saved.id)); }}>{T('Create Finance Transaction')}</button>
        <button type="button" className="btn" onClick={() => { ctx.closeSheet(); navigate(finPath.client(saved.id)); }}>{T('Open client profile')}</button>
        <button type="button" className="btn" onClick={() => { setSaved(null); setF({ name: '', shopNo: '', phone: '' }); setDup(null); setAnyway(false); setReason(''); }}>{T('Add another client')}</button>
        <button type="button" className="btn ghost" onClick={ctx.closeSheet}>{T('Close')}</button>
      </div>
    </div>
  );
  return (
    <form className="fsheet" onSubmit={save} noValidate>
      <h2>{edit ? T('Edit client') : T('Add Client')}</h2>
      {!edit && <p className="sub">{T('The client ID is given automatically.')}</p>}
      <label className="field"><span>{T('Client name')}{' '}<i className="req">{T('required')}</i></span><input type="text" value={f.name} onChange={set('name')} maxLength={80} autoFocus aria-invalid={!!errs.name} />{errs.name && <small className="ferr">{errs.name}</small>}</label>
      <label className="field"><span>{T('Shop number')}{' '}<i className="req">{T('required')}</i></span><input type="text" value={f.shopNo} onChange={set('shopNo')} maxLength={30} aria-invalid={!!errs.shopNo} />{errs.shopNo && <small className="ferr">{errs.shopNo}</small>}</label>
      <label className="field"><span>{T('Phone number')}{' '}<i className="req">{T('required')}</i></span><input type="tel" inputMode="numeric" value={f.phone} onChange={set('phone')} onBlur={check} maxLength={16} placeholder={T('10 digits')} aria-invalid={!!errs.phone} />{errs.phone && <small className="ferr">{errs.phone}</small>}</label>
      {dup && <div className="note">{T('This phone number belongs to {0} (Shop {1}, {2}).', [dup.name, dup.shopNo, dup.clientNo])} <Link to={finPath.client(dup.id)} onClick={ctx.closeSheet}>{T('Open that client')}</Link>
        {!edit && may(ctx, 'financeapprove') && <label className="check" style={{ marginTop: 8 }}><input type="checkbox" checked={anyway} onChange={e => setAnyway(e.target.checked)} /><span>{T('This is a different client: add anyway')}<small>{T('Only when two clients really share one phone. A reason is kept.')}</small></span></label>}
        {anyway && <label className="field">{T('Reason')}<input type="text" value={reason} onChange={e => setReason(e.target.value)} placeholder={T('e.g. Brothers with separate shops')} /></label>}
      </div>}
      {err && !dup && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy || (dup && !anyway)}>{busy ? T('Saving…') : edit ? T('Save changes') : T('Save client')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{T('Cancel')}</button></div>
    </form>
  );
}

// ---- The client list
export function ClientList({ ctx }) {
  const navigate = useNavigate(), [sp, setSp] = useSearchParams();
  const q = sp.get('q') || '', status = sp.get('status') || 'all';
  const setQ = (k, v) => { const n = new URLSearchParams(sp); if (v && v !== 'all') n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const { data, error, loading, reload } = useLoad(() => api('/finance/clients'), []);
  const canEdit = may(ctx, 'finance');
  const rows = useMemo(() => (data ? data.clients : []).filter(c => (status === 'all' || c.status === status) && matches(c, q, ['name', 'shopNo', 'phone', 'clientNo'])), [data, q, status]);
  const counts = data ? { all: data.clients.length, active: data.clients.filter(c => c.status === 'active').length, inactive: data.clients.filter(c => c.status === 'inactive').length } : {};
  const add = () => ctx.openSheet(<ClientForm ctx={ctx} onSaved={reload} />);
  const cols = [
    { key: 'name', label: T('Client Name'), render: c => <><b>{c.name}</b><div className="sub">{c.clientNo}</div></> },
    { key: 'shopNo', label: T('Shop Number') }, { key: 'phone', label: T('Phone Number') },
    { key: 'activeFinancePaise', label: T('Active Finance Amount'), type: 'money' }, { key: 'principalOutPaise', label: T('Principal Outstanding'), type: 'money' },
    { key: 'interestPendingPaise', label: T('Interest Pending'), type: 'money', render: c => <span className={c.overduePaise > 0 ? 'neg' : ''}>{inr(c.interestPendingPaise)}{c.overduePaise > 0 ? T(' · overdue') : ''}</span> },
    { key: 'status', label: T('Status'), render: c => <Badge status={c.status} /> },
    { key: 'actions', label: T('Actions'), nosort: true, render: c => <span className="facts" onClick={e => e.stopPropagation()}>
      <Link className="btn sm" to={finPath.client(c.id)}>{T('View')}</Link>
      {canEdit && <button type="button" className="btn sm" onClick={() => ctx.openSheet(<ClientForm ctx={ctx} client={c} onSaved={reload} />)}>{T('Edit')}</button>}
      <Link className="btn sm" to={finPath.client(c.id) + '?tab=loans'}>{T('Finance History')}</Link></span> }
  ];
  return (
    <>
      <FinHead title={T('Clients')} sub={T('Everyone you give finance to. Search by name, shop number or phone.')}>
        {canEdit && <button type="button" className="btn pri" onClick={add}>{T('+ Add Client')}</button>}
      </FinHead>
      <div className="fbar">
        <input type="search" value={q} onChange={e => setQ('q', e.target.value)} placeholder={T('Search name, shop number or phone')} aria-label={T('Search clients')} className="fsearch" />
        <div className="filters" role="group" aria-label={T('Status')}>
          {[['all', 'All'], ['active', 'Active'], ['inactive', 'Inactive']].map(([k, t]) => <button key={k} type="button" aria-pressed={status === k} onClick={() => setQ('status', k)}>{T(t)}{data ? ` (${counts[k]})` : ''}</button>)}
        </div>
      </div>
      <ErrorBox error={error} retry={reload} />
      {loading && !data ? <Loading /> : data && (data.clients.length === 0
        ? <Empty title={T('No clients yet')}>{canEdit ? <>{T('Press')}{' '}<b>{T('Add Client')}</b>{' '}{T('to add the first one.')}</> : T('Clients appear here once they are added.')}</Empty>
        : <DataTable columns={cols} rows={rows} onRow={c => navigate(finPath.client(c.id))} empty={T('No client matches “{0}”{1}.', [q, status !== 'all' ? T(status === 'active' ? ' among active clients' : ' among inactive clients') : ''])} initialSort={{ key: 'name', dir: 'asc' }} />)}
    </>
  );
}

// ---- One client: Overview, Finance Transactions, Collections, Ledger
export function ClientProfile({ ctx }) {
  const { id } = useParams(), navigate = useNavigate(), [sp, setSp] = useSearchParams(), tab = sp.get('tab') || 'overview';
  const { data, error, loading, reload } = useLoad(() => api(`/finance/clients/${id}`), [id]);
  const allClients = useLoad(() => (may(ctx, 'financeapprove') ? api('/finance/clients') : Promise.resolve({ clients: [] })), []);
  if (error && !data) return <ErrorBox error={error} retry={reload} />;
  if (!data) return <Loading />;
  const { client: c, summary: s, loans, payments } = data;
  const canEdit = may(ctx, 'finance') && !c.mergedInto, canPay = may(ctx, 'financecollect');
  const active = loans.filter(l => l.status === 'active');
  const setTab = t => { const n = new URLSearchParams(sp); n.set('tab', t); setSp(n, { replace: true }); };
  const toggle = () => confirm(ctx, { title: c.status === 'active' ? T('Make {0} inactive?', [c.name]) : T('Make {0} active again?', [c.name]), confirmLabel: c.status === 'active' ? T('Make inactive') : T('Make active'),
    children: <p className="sub">{c.status === 'active' ? T('Their running finance transactions continue and payments can still be recorded. No new finance can be given until they are active again.') : T('New finance can be given to them again.')}</p>,
    onConfirm: async () => { await api(`/finance/clients/${c.id}/status`, 'POST', { status: c.status === 'active' ? 'inactive' : 'active' }); ctx.toast(T('Status changed')); reload(); } });
  const merge = () => ctx.openSheet(<MergeSheet ctx={ctx} from={c} clients={(allClients.data || { clients: [] }).clients.filter(x => x.id !== c.id)} onDone={to => navigate(finPath.client(to))} />);
  return (
    <>
      <FinHead title={c.name} sub={<>{T('{0} · Shop {1} · {2}', [c.clientNo, c.shopNo, c.phone])} · <Badge status={c.status} />{c.mergedInto && <> · {T('merged into another record')}</>}</>}>
        {canEdit && c.status === 'active' && <Link className="btn pri" to={finPath.newLoan(c.id)}>{T('+ Create Finance Transaction')}</Link>}
        {canPay && active.length > 0 && <Link className="btn" to={finPath.collect(c.id)}>{T('Record Payment')}</Link>}
        {canEdit && <button type="button" className="btn" onClick={() => ctx.openSheet(<ClientForm ctx={ctx} client={c} onSaved={reload} />)}>{T('Edit')}</button>}
        {canEdit && <button type="button" className="btn" onClick={toggle}>{c.status === 'active' ? T('Deactivate') : T('Activate')}</button>}
        {may(ctx, 'financeapprove') && !c.mergedInto && <button type="button" className="btn ghost" onClick={merge}>{T('Merge duplicate…')}</button>}
      </FinHead>
      <BackLink backLabel={T('‹ Back')} to={finPath.clients()} className="fback">{T('‹ All clients')}</BackLink>
      <Tabs label={T('Client')} value={tab} onChange={setTab} tabs={[['overview', T('Overview')], ['loans', T('Finance Transactions'), loans.length], ['collections', T('Collections'), payments.length], ['ledger', T('Ledger')]]} />
      {tab === 'overview' && <>
        <div className="panel">
          <Figures items={[[T('Total given'), inr(s.givenPaise)], [T('Principal repaid'), inr(s.principalRepaidPaise)], [T('Principal outstanding'), inr(s.principalOutPaise)], [T('Interest pending'), inr(s.interestPendingPaise), s.overduePaise > 0 ? 'neg' : ''],
            s.advancePaise > 0 && [T('Advance held'), inr(s.advancePaise), 'pos'], [T('Total pending'), inr(s.totalPendingPaise)], s.overduePaise > 0 && [T('Overdue'), inr(s.overduePaise), 'neg'],
            [T('Interest collected'), inr(s.interestPaidPaise)], [T('Last payment'), dateText(s.lastPaymentDate)], [T('Next due'), dateText(s.nextDueDate)]]} />
        </div>
        <div className="panel"><h2>{T('Running finance')}</h2>
          {active.length === 0 ? <Empty title={T('No running finance transaction')}>{canEdit && c.status === 'active' && <Link to={finPath.newLoan(c.id)}>{T('Create one')}</Link>}</Empty> :
            <div className="fcards">{active.map(l => <LoanCard key={l.id} l={l} canPay={canPay} />)}</div>}
        </div>
        {data.followUps.length > 0 && <div className="panel"><h2>{T('Follow-up notes')}</h2><ul className="flist">{data.followUps.slice(0, 5).map(f => <li key={f.id}><b>{dateText(f.date)}</b> {f.note}{f.remindOn && <span className="sub">{' '}{T('· call again')}{' '}{dateText(f.remindOn)}</span>}{f.done && <span className="sub">{' '}{T('· done')}</span>}</li>)}</ul></div>}
        {c.history && c.history.length > 0 && <details className="panel"><summary>{T('Changes to this client ({0})', [c.history.length])}</summary><ul className="flist">{c.history.map((h, i) => <li key={i}>{T('{0} by {1}:', [dateText(h.at.slice(0, 10)), h.by])} {h.changes.map(x => `${x.field} ${x.from || '–'} → ${x.to}`).join(', ')}{h.reason ? ` (${h.reason})` : ''}</li>)}</ul></details>}
      </>}
      {tab === 'loans' && <DataTable rows={loans} onRow={l => navigate(finPath.loan(l.id))} empty={T('No finance transactions yet.')} columns={[
        { key: 'loanNo', label: T('Finance ID') }, { key: 'principalPaise', label: T('Amount given'), type: 'money' }, { key: 'rate', label: T('Rate'), render: l => rateText(l.rate) },
        { key: 'method', label: T('Method'), render: l => methodText(l.method) }, { key: 'dateGiven', label: T('Date given'), type: 'date' },
        { key: 'po', label: T('Principal outstanding'), type: 'money', render: l => inr(l.balances.principalOutPaise), nosort: true }, { key: 'ip', label: T('Interest pending'), type: 'money', render: l => inr(l.balances.interestPendingPaise), nosort: true },
        { key: 'displayStatus', label: T('Status'), render: l => <Badge status={l.displayStatus} /> },
        { key: 'a', label: T('Actions'), nosort: true, render: l => <span className="facts" onClick={e => e.stopPropagation()}><Link className="btn sm" to={finPath.loan(l.id)}>{T('View')}</Link>{canPay && l.status === 'active' && <Link className="btn sm" to={finPath.collect(c.id, l.id)}>{T('Record Payment')}</Link>}</span> }]}
        footer={false} />}
      {tab === 'collections' && <DataTable rows={payments} empty={T('No payments yet.')} columns={[
        { key: 'date', label: T('Date'), type: 'date' }, { key: 'receiptNo', label: T('Receipt') }, { key: 'loanNo', label: T('Finance ID'), render: p => (loans.find(l => l.id === p.loanId) || {}).loanNo },
        { key: 'amountPaise', label: T('Amount'), type: 'money' }, { key: 'principalPaise', label: T('Principal'), type: 'money' }, { key: 'interestPaise', label: T('Interest'), type: 'money' },
        { key: 'mode', label: T('Paid by'), render: p => (p.kind === 'refund' ? 'Refund · ' : '') + modeText(p.mode) }, { key: 'status', label: T('Status'), render: p => <Badge status={p.status} /> },
        { key: 'r', label: '', nosort: true, render: p => <Link className="btn sm" to={finPath.receipt(p.id)}>{T('Print Receipt')}</Link> }]} rowKey={p => p.id} totals={null} />}
      {tab === 'ledger' && <LedgerView ctx={ctx} clientId={c.id} />}
    </>
  );
}

export function LoanCard({ l, canPay }) {
  const b = l.balances;
  return (
    <div className="fcard">
      <div className="fcard-h"><Link to={finPath.loan(l.id)}><b>{l.loanNo}</b></Link><Badge status={l.displayStatus} /></div>
      <div className="sub">{`${inr(l.principalPaise)} given ${dateText(l.dateGiven)}`} · {rateText(l.rate)} · {methodText(l.method)}</div>
      <Figures items={[[T('Principal'), inr(b.principalOutPaise)], [T('Interest pending'), inr(b.interestPendingPaise), l.overdue.interestOverduePaise > 0 ? 'neg' : ''], [T('Next due'), l.nextDue ? `${dateText(l.nextDue.dueDate)} · ${inr(l.nextDue.estimatePaise)}` : '–']]} />
      {canPay && <Link className="btn sm pri collect" to={finPath.collect(l.clientId, l.id)}>{T('Record Payment')}</Link>}
    </div>
  );
}

function MergeSheet({ ctx, from, clients, onDone }) {
  const [into, setInto] = useState(''), [reason, setReason] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const go = async e => {
    e.preventDefault(); setErr('');
    if (!into) { setErr(T('Choose the client to keep.')); return; }
    if (reason.trim().length < 5) { setErr(T('Give a reason (at least 5 letters).')); return; }
    setBusy(true);
    try { await api(`/finance/clients/${from.id}/merge`, 'POST', { intoId: into, reason }); ctx.toast(T('Records merged')); ctx.closeSheet(); onDone(into); } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <form className="fsheet" onSubmit={go}>
      <h2>{T('Merge')}{' '}{from.name}{' '}{T('into another client')}</h2>
      <p className="sub">{T('Use this when the same person was added twice. All finance transactions, payments and notes of {0} move to the client you choose. This record stays on file, inactive, marked as merged.', [from.clientNo])}</p>
      <label className="field">{T('Client to keep')}<ClientPicker clients={clients} value={into} onChange={setInto} includeInactive /></label>
      <label className="field">{T('Reason')}<input type="text" value={reason} onChange={e => setReason(e.target.value)} placeholder={T('e.g. Same person entered twice')} /></label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy}>{busy ? T('Merging…') : T('Merge')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{T('Cancel')}</button></div>
    </form>
  );
}
