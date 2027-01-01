import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { inr, dateText, finPath, rateText, methodText, modeText, matches, METHODS, MODES, amountText, pct, statusText, loanStatus } from './fin.js';
import { useLoad, Badge, Loading, ErrorBox, FinHead, DataTable, Tabs, Figures, confirm, may, Empty, ClientPicker } from './ui.jsx';
import { T, noteText } from './i18n.js';
import { StartLending } from './Borrowers.jsx';
import QuickLoan from './QuickLoan.jsx';
import Foreclose from './Foreclose.jsx';
import BackLink from '../components/BackLink.jsx';

const today = ctx => ctx.data.today;

// ---- The list of finance transactions
export function LoanList({ ctx }) {
  const navigate = useNavigate(), [sp, setSp] = useSearchParams(), st = sp.get('status') || 'all', q = sp.get('q') || '';
  const set = (k, v) => { const n = new URLSearchParams(sp); if (v && v !== 'all') n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const { data, error, loading, reload } = useLoad(() => api('/finance/loans'), []);
  const all = data ? data.loans : [];
  const count = s => all.filter(l => (s === 'all' ? true : s === 'overdue' ? l.displayStatus === 'overdue' : l.status === s)).length;
  const rows = useMemo(() => all.filter(l => (st === 'all' || (st === 'overdue' ? l.displayStatus === 'overdue' : l.status === st)))
    .filter(l => matches({ ...l.client, loanNo: l.loanNo }, q, ['name', 'shopNo', 'phone', 'loanNo']))
    .map(l => ({ ...l, clientName: l.client ? l.client.name : '', po: l.balances.principalOutPaise, ip: l.balances.interestPendingPaise, nd: l.nextDue ? l.nextDue.dueDate : '' })), [all, st, q]);
  const canMake = may(ctx, 'finance', 'financeapprove');
  return (
    <>
      <FinHead title={T('Loans')} sub={T('Every loan given. Press a row to open it.')}>
        {canMake && <button type="button" className="btn pri" onClick={() => ctx.openSheet(<QuickLoan ctx={ctx} onSaved={reload} />)}>{T('+ Give New Loan')}</button>}
      </FinHead>
      <ErrorBox error={error} retry={reload} />
      {!data ? loading && <Loading /> : !all.length ? <StartLending ctx={ctx} onSaved={reload} /> : <>
        <div className="fbar fhome-bar"><Tabs label={T('Status')} value={st} onChange={v => set('status', v)} tabs={[['all', T('All'), count('all')], ['active', T('Running'), count('active')], ['overdue', T('Overdue'), count('overdue')], ['pending', T('Waiting for approval'), count('pending')], ['draft', T('Draft'), count('draft')], ['closed', T('Closed'), count('closed')], ['cancelled', T('Cancelled'), count('cancelled')]].filter(x => x[0] === 'all' || x[0] === st || x[2] > 0)} />
          <input type="search" className="fsearch" value={q} onChange={e => set('q', e.target.value)} placeholder={T('Search borrower name or loan number')} aria-label={T('Search loans')} /></div>
        <DataTable rows={rows} onRow={l => navigate(finPath.loan(l.id))} empty={T('No loan matches.')} columns={[
          { key: 'clientName', label: T('Borrower'), render: l => <><b>{l.clientName}</b><div className="sub">{l.loanNo}{l.security ? ` · ${l.security}` : ''}</div></> },
          { key: 'principalPaise', label: T('Amount given'), type: 'money', render: l => <>{inr(l.principalPaise)}<div className="sub">{rateText(l.rate)}</div></> }, { key: 'dateGiven', label: T('Date given'), type: 'date' },
          { key: 'po', label: T('Principal Still Out'), type: 'money' }, { key: 'ip', label: T('Interest to pay'), type: 'money' }, { key: 'nd', label: T('Next due'), type: 'date' },
          { key: 'displayStatus', label: T('Status'), render: l => <Badge status={loanStatus(l)} /> }]} />
      </>}
    </>
  );
}

// ---- Create (or edit a draft): pick the client, the amount, the rate and method, the dates; the server previews the interest; review; save.
const blank = (s, t, clientId) => ({ clientId: clientId || '', amount: '', dateGiven: t, ratePct: s.ratePct, ratePeriod: s.ratePeriod, method: s.method, interestStartDate: '', dueDay: s.dueDay ? String(s.dueDay) : '',
  tenureMonths: '', maturityDate: '', graceDays: String(s.graceDays), partialMonth: s.partialMonth, dayCount: s.dayCount, precision: s.precision, accrueAfterMaturity: s.accrueAfterMaturity, remarks: '', security: '' });
const fromLoan = l => ({ clientId: l.clientId, amount: String(l.principalPaise / 100), dateGiven: l.dateGiven, ratePct: String(l.rates[0].rateBp / 100), ratePeriod: l.rates[0].ratePeriod, method: l.method,
  interestStartDate: l.interestStartDate === l.dateGiven ? '' : l.interestStartDate, dueDay: l.dueDay ? String(l.dueDay) : '', tenureMonths: l.tenureMonths ? String(l.tenureMonths) : '', maturityDate: l.tenureMonths ? '' : l.maturityDate,
  graceDays: String(l.graceDays), partialMonth: l.partialMonth, dayCount: l.dayCount, precision: l.precision, accrueAfterMaturity: l.accrueAfterMaturity, remarks: l.remarks, security: l.security || '' });

export function LoanForm({ ctx, loan }) {
  const navigate = useNavigate(), [sp] = useSearchParams(), edit = !!loan;
  const clients = useLoad(() => api('/finance/clients'), []), settings = useLoad(() => api('/finance/settings'), []);
  const [f, setF] = useState(null), [preview, setPreview] = useState(null), [pErr, setPErr] = useState(''), [step, setStep] = useState('form');
  const [mode, setMode] = useState('cash'), [ref, setRef] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [more, setMore] = useState(false);
  useEffect(() => { if (settings.data && !f) setF(edit ? fromLoan(loan) : blank(settings.data.settings, today(ctx), sp.get('client'))); }, [settings.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const timer = useRef();
  useEffect(() => {
    if (!f) return undefined;
    clearTimeout(timer.current);
    if (!amountText(f.amount)) { setPreview(null); setPErr(''); return undefined; }
    timer.current = setTimeout(() => api('/finance/loans/preview', 'POST', body(f)).then(r => { setPreview(r); setPErr(''); }, e => { setPreview(null); setPErr(e.message); }), 350);
    return () => clearTimeout(timer.current);
  }, [f]);
  if (clients.error || settings.error) return <ErrorBox error={clients.error || settings.error} retry={() => { clients.reload(); settings.reload(); }} />;
  if (!f || !clients.data) return <Loading />;
  const s = settings.data.settings, client = clients.data.clients.find(c => c.id === f.clientId);
  const set = k => e => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const canDisburse = may(ctx, 'financeapprove') || (!s.requireApproval && may(ctx, 'finance'));
  const cycle = f.method === 'cycle30';
  const problems = [!f.clientId && T('Choose the borrower'), !amountText(f.amount) && T('Enter the amount given'), pErr].filter(Boolean);
  const save = async action => {
    setBusy(true); setErr('');
    try {
      const r = edit ? await api(`/finance/loans/${loan.id}`, 'PUT', body(f)) : await api('/finance/loans', 'POST', { ...body(f), action, disbursementMode: mode, disbursementReference: ref });
      if (edit && action === 'submit' && loan.status === 'draft') await api(`/finance/loans/${loan.id}/submit`, 'POST');
      if (edit && action === 'disburse') await api(`/finance/loans/${loan.id}/disburse`, 'POST', { disbursementMode: mode, disbursementReference: ref });
      ctx.toast(action === 'disburse' ? T('{0}: amount given and recorded', [r.loanNo]) : action === 'submit' ? T('{0} sent for approval', [r.loanNo]) : T('{0} saved as draft', [r.loanNo]));
      navigate(finPath.loan(r.id), { replace: true });
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  const giveMoney = () => confirm(ctx, { title: T('Give {0} to {1}?', [inr(preview.terms.principalPaise), client.name]), confirmLabel: T('Yes, the money is given'),
    children: <p className="sub">{T('From now on it counts as principal still out and earns interest from {0}. Paid by {1}{2}.', [dateText(preview.terms.interestStartDate), modeText(mode), ref ? ` (ref ${ref})` : ''])}</p>,
    onConfirm: async () => { await save('disburse'); } });

  return (
    <>
      <FinHead title={edit ? T('Edit {0}', [loan.loanNo]) : T('Give New Loan')} sub={step === 'form' ? T('Fill in the terms. The interest is worked out as you type.') : T('Check everything once more, then save.')} />
      <BackLink backLabel={T('‹ Back')} to={edit ? finPath.loan(loan.id) : finPath.loans()} className="fback">{T('‹ Back')}</BackLink>
      {step === 'form' && <form className="fgrid" onSubmit={e => { e.preventDefault(); if (!problems.length && preview) setStep('review'); }}>
        <div className="panel fform">
          <h2>{T('1. Borrower')}</h2>
          <label className="field"><span>{T('Borrower')}{' '}<i className="req">{T('required')}</i></span><ClientPicker clients={clients.data.clients} value={f.clientId} onChange={v => setF({ ...f, clientId: v })} /></label>
          {client ? <div className="fconfirm">{T('Shop {0} · Phone {1} · {2}', [client.shopNo, client.phone, client.clientNo])}{client.activeLoans > 0 && <> · {T('already has {0} running', [client.activeLoans])}</>}</div>
            : clients.data.clients.length === 0 && <p className="note">{T('No borrowers yet.')}{' '}<Link to={finPath.clients()}>{T('Add a borrower first')}</Link>.</p>}
          <h2>{T('2. Amount and interest')}</h2>
          <div className="frow">
            <label className="field"><span>{T('Amount given (₹)')}{' '}<i className="req">{T('required')}</i></span><input type="text" inputMode="decimal" value={f.amount} onChange={set('amount')} placeholder={T('e.g. 100000')} /></label>
            <label className="field">{T('Date given')}<input type="date" value={f.dateGiven} onChange={set('dateGiven')} max={today(ctx)} /></label>
          </div>
          <div className="frow">
            <label className="field">{T('Interest rate (%)')}<input type="text" inputMode="decimal" value={f.ratePct} onChange={set('ratePct')} /></label>
            <label className="field">{T('Per')}<select value={f.ratePeriod} onChange={set('ratePeriod')}><option value="month">{T('Month')}</option><option value="year">{T('Year')}</option>{f.method === 'daily' && <option value="day">{T('Day')}</option>}</select></label>
          </div>
          <fieldset className="fradio"><legend>{T('Interest calculation method')}</legend>
            {METHODS.map(([k, t, h]) => <label key={k} className={f.method === k ? 'on' : ''}><input type="radio" name="method" value={k} checked={f.method === k} onChange={() => setF({ ...f, method: k, ratePeriod: k !== 'daily' && f.ratePeriod === 'day' ? 'month' : f.ratePeriod })} /><span><b>{T(t)}</b><small>{T(h)}</small></span></label>)}
          </fieldset>
          <h2>{T('3. Dates')}</h2>
          {cycle && <p className="sub">{T('Interest is due every 30 days from the day it starts.')}</p>}
          <div className="frow">
            <label className="field">{T('Interest starts')}<input type="date" value={f.interestStartDate || f.dateGiven} min={f.dateGiven} onChange={set('interestStartDate')} /></label>
            {!cycle && <label className="field">{T('Monthly due day')}<select value={f.dueDay} onChange={set('dueDay')}><option value="">{T('Same day as the start')}</option>{Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={String(i + 1)}>{i + 1}{i + 1 > 28 ? T(' (or the month’s last day)') : ''}</option>)}</select></label>}
          </div>
          <div className="frow">
            <label className="field">{cycle ? T('Duration (30-day cycles)') : T('Duration (months)')}<input type="number" min="0" max="600" value={f.tenureMonths} onChange={e => setF({ ...f, tenureMonths: e.target.value, maturityDate: '' })} placeholder={T('Optional')} /></label>
            <label className="field">{T('or Maturity date')}<input type="date" value={f.maturityDate} onChange={e => setF({ ...f, maturityDate: e.target.value, tenureMonths: '' })} /></label>
            <label className="field">{T('Grace days')}<input type="number" min="0" max="365" value={f.graceDays} onChange={set('graceDays')} /></label>
          </div>
          <button type="button" className="btn ghost sm" onClick={() => setMore(!more)} aria-expanded={more}>{more ? '▾' : '▸'}{' '}{T('More options')}</button>
          {more && <div className="frow">
            {!cycle && <label className="field">{T('Part month')}<select value={f.partialMonth} onChange={set('partialMonth')}><option value="prorate">{T('Charge by days')}</option><option value="full">{T('Charge a full month')}</option></select></label>}
            {f.method === 'daily' && <label className="field">{T('Days in a year')}<select value={f.dayCount} onChange={set('dayCount')}><option value="act_365">365</option><option value="act_360">360</option><option value="act_act">{T('Actual (366 in a leap year)')}</option></select></label>}
            <label className="field">{T('Round interest to')}<select value={f.precision} onChange={set('precision')}><option value="paise">{T('Paise')}</option><option value="rupee">{T('Whole rupees')}</option></select></label>
            <label className="check"><input type="checkbox" checked={f.accrueAfterMaturity} onChange={set('accrueAfterMaturity')} /><span>{T('Interest continues after maturity')}<small>{T('Untick if the agreement stops interest at maturity')}</small></span></label>
          </div>}
          <label className="field">{T('Security / guarantor / chit')}<input type="text" value={f.security} onChange={set('security')} maxLength={200} placeholder={T('e.g. Cheque 1024, or guarantor Balaji K')} /></label>
          <label className="field">{T('Remarks')}<input type="text" value={f.remarks} onChange={set('remarks')} maxLength={300} placeholder={T('Optional')} /></label>
        </div>
        <div className="panel fpreview" aria-live="polite">
          <h2>{T('Interest preview')}</h2>
          {pErr ? <div className="alert">{pErr}</div> : !preview ? <p className="sub">{T('Enter the amount to see the interest.')}</p> : <PreviewBox p={preview} />}
          <div className="acts"><button className="btn pri" disabled={problems.length > 0 || !preview}>{T('Review ›')}</button></div>
          {problems.length > 0 && <p className="sub">{problems[0]}.</p>}
        </div>
      </form>}
      {step === 'review' && preview && <div className="fgrid">
        <div className="panel">
          <h2>{T('Review')}</h2>
          <Figures items={[[T('Borrower'), T('{0} · Shop {1}', [client.name, client.shopNo])], [T('Phone'), client.phone], [T('Amount given'), inr(preview.terms.principalPaise)], [T('Date given'), dateText(preview.terms.dateGiven)],
            [T('Rate'), rateText(preview.terms.rates[0])], [T('Method'), methodText(preview.terms.method)], [T('Interest starts'), dateText(preview.terms.interestStartDate)],
            [T('First due date'), dateText(preview.firstDueDate)], [T('Maturity'), dateText(preview.terms.maturityDate) || T('None')], [T('Grace days'), String(preview.terms.graceDays)]]} />
          {preview.terms.security && <p className="sub">{T('Security:')}{' '}{preview.terms.security}</p>}
          {preview.terms.remarks && <p className="sub">{T('Remarks:')}{' '}{preview.terms.remarks}</p>}
          {!edit || loan.status === 'draft' || loan.status === 'pending' ? <>
            {canDisburse && <div className="frow"><label className="field">{T('Money given by')}<select value={mode} onChange={e => setMode(e.target.value)}>{MODES.map(([k, t]) => <option key={k} value={k}>{T(t)}</option>)}</select></label>
              <label className="field">{T('Reference (optional)')}<input type="text" value={ref} onChange={e => setRef(e.target.value)} placeholder={T('Cheque / UTR number')} /></label></div>}
            {err && <div className="alert" role="alert">{err}</div>}
            <div className="acts">
              {canDisburse && <button type="button" className="btn pri" disabled={busy || preview.terms.dateGiven > today(ctx)} onClick={giveMoney}>{T('Confirm and give money')}</button>}
              {(!edit || loan.status === 'draft') && <button type="button" className={'btn' + (canDisburse ? '' : ' pri')} disabled={busy} onClick={() => save('submit')}>{T('Send for approval')}</button>}
              <button type="button" className="btn" disabled={busy} onClick={() => save('draft')}>{edit ? T('Save changes') : T('Save as draft')}</button>
              <button type="button" className="btn ghost" onClick={() => setStep('form')}>{T('‹ Change')}</button>
            </div>
            {!canDisburse && <p className="sub">{T('An approver confirms when the money is given; until then it is not counted as outstanding.')}</p>}
          </> : null}
        </div>
        <div className="panel"><h2>{T('Interest preview')}</h2><PreviewBox p={preview} /></div>
      </div>}
    </>
  );
}
function body(f) {
  return { clientId: f.clientId, amount: amountText(f.amount), dateGiven: f.dateGiven, ratePct: f.ratePct, ratePeriod: f.ratePeriod, method: f.method, interestStartDate: f.interestStartDate || f.dateGiven,
    dueDay: f.dueDay || 0, tenureMonths: f.tenureMonths || 0, maturityDate: f.maturityDate, graceDays: f.graceDays === '' ? 0 : f.graceDays, partialMonth: f.partialMonth, dayCount: f.dayCount,
    precision: f.precision, accrueAfterMaturity: f.accrueAfterMaturity, remarks: f.remarks, security: f.security };
}
function PreviewBox({ p }) {
  const cycle = p.terms.method === 'cycle30', end = x => (cycle && x.coveredTo > x.from ? x.coveredTo : x.to);   // the 30-day cycle shows its days, and where the end date cuts it
  return (
    <>
      <Figures items={[[cycle ? T('Interest for 30 days') : T('Interest for a full month'), inr(p.monthlyInterestPaise)], [T('First due date'), dateText(p.firstDueDate)], p.interestToMaturityPaise != null && [T('Interest to maturity'), inr(p.interestToMaturityPaise)], p.dueAtMaturityPaise != null && [T('Total at maturity'), inr(p.dueAtMaturityPaise)]]} />
      <div className="scroll"><table className="fmini"><thead><tr><th>#</th><th>{T('Period')}</th><th>{T('Due on')}</th><th className="r">{T('Interest')}</th></tr></thead>
        <tbody>{p.schedule.slice(0, 12).map(x => <tr key={x.periodNo}><td>{x.periodNo}</td><td>{dateText(x.showFrom)} – {dateText(end(x))}{cycle && <div className="sub">{x.coveredDays === 1 ? T('1 day') : T('{0} days', [x.coveredDays])}</div>}</td><td>{dateText(x.dueDate)}</td><td className="r num" title={x.formula}>{inr(x.amountPaise)}</td></tr>)}</tbody></table></div>
      <p className="sub">{p.schedule[0] && p.schedule[0].formula}</p>
      <p className="sub">{p.note}</p>
    </>
  );
}

// ---- One finance transaction
export function LoanDetail({ ctx }) {
  const { id } = useParams(), navigate = useNavigate(), [sp, setSp] = useSearchParams(), tab = sp.get('tab') || 'summary';
  const { data, error, reload } = useLoad(() => api(`/finance/loans/${id}`), [id]);
  if (error && !data) return <ErrorBox error={error} retry={reload} />;
  if (!data) return <Loading />;
  const { loan: l, accruals, adjustments, payments, upcoming, followUps, termHistory, settlement } = data, b = l.balances, c = l.client || {};
  if (sp.get('edit') === '1' && ['draft', 'pending'].includes(l.status) && may(ctx, 'finance', 'financeapprove')) return <LoanForm ctx={ctx} loan={l} />;
  const setTab = t => { const n = new URLSearchParams(sp); n.set('tab', t); setSp(n, { replace: true }); };
  const appr = may(ctx, 'financeapprove'), edit = may(ctx, 'finance', 'financeapprove'), active = l.status === 'active';
  const act = (title, path, opts = {}) => confirm(ctx, { title, reason: !!opts.reason, confirmLabel: opts.label || T('Confirm'), danger: !!opts.danger, children: opts.children,
    onConfirm: async reason => { await api(`/finance/loans/${l.id}/${path}`, 'POST', { ...(opts.body || {}), reason }); ctx.toast(opts.done || T('Saved')); reload(); } });
  const foreclose = () => ctx.openSheet(<Foreclose ctx={ctx} loanId={l.id} onSaved={reload} onClose={ctx.closeSheet} />);
  const receipts = payments.filter(p => !['advance_applied', 'tds'].includes(p.kind));
  return (
    <>
      <FinHead title={`${l.loanNo} · ${c.name || ''}`} sub={<><Badge status={loanStatus(l)} /> · {T('Shop {0} · {1} · {2} at {3}', [c.shopNo, c.phone, inr(l.principalPaise), rateText(l.rate)])}, {methodText(l.method)}</>}>
        {active && may(ctx, 'financecollect') && <Link className="btn pri collect" to={finPath.collect(l.clientId, l.id)}>{T('Collect')}</Link>}
        {active && may(ctx, 'financecollect') && b.principalOutPaise > 0 && <button type="button" className="btn" onClick={foreclose}>{T('Close Early')}</button>}
        {['draft', 'pending'].includes(l.status) && (appr) && <button type="button" className="btn pri" onClick={() => ctx.openSheet(<DisburseSheet ctx={ctx} l={l} onDone={reload} />)}>{T('Confirm disbursement')}</button>}
        {l.status === 'draft' && edit && <button type="button" className="btn" onClick={() => act(T('Send for approval?'), 'submit', { done: T('Sent for approval'), label: T('Send') })}>{T('Send for approval')}</button>}
        {['draft', 'pending'].includes(l.status) && edit && <button type="button" className="btn" onClick={() => navigate(finPath.loan(l.id) + '?edit=1')}>{T('Edit')}</button>}
        {ctx.allows('/finance/ledger') && <Link className="btn" to={finPath.ledger(l.clientId, l.id)}>{T('View Ledger')}</Link>}
        {['draft', 'pending'].includes(l.status) && edit && <button type="button" className="btn ghost" onClick={() => act(T('Cancel {0}?', [l.loanNo]), 'cancel', { reason: true, danger: true, label: T('Cancel it'), done: T('Cancelled'), children: <p className="sub">{T('It stays on record as cancelled.')}</p> })}>{T('Cancel')}</button>}
      </FinHead>
      <BackLink backLabel={T('‹ Back')} to={finPath.client(l.clientId)} className="fback">‹ {c.name}</BackLink>
      <div className="panel">
        <Figures items={[[T('Principal still out'), inr(b.principalOutPaise)], [T('Interest pending'), inr(b.interestPendingPaise), l.overdue.interestOverduePaise > 0 ? 'neg' : ''], b.chargesPendingPaise > 0 && [T('Charges pending'), inr(b.chargesPendingPaise)],
          b.advancePaise > 0 && [T('Advance held'), inr(b.advancePaise), 'pos'], [T('Total pending'), inr(b.totalPendingPaise)], l.overdue.overduePaise > 0 && [T('Overdue'), T('{0} · {1} days', [inr(l.overdue.overduePaise), l.overdue.daysOverdue]), 'neg'],
          [T('Next due'), l.nextDue ? T('{0} · about {1}', [dateText(l.nextDue.dueDate), inr(l.nextDue.estimatePaise)]) : '–'], l.interestSoFarPaise != null && [T('Interest so far this period'), inr(l.interestSoFarPaise)],
          [T('Principal repaid'), inr(b.principalRepaidPaise)], [T('Interest collected'), inr(b.interestPaidPaise)], [T('Last payment'), dateText(b.lastPaymentDate)]]} />
        {l.security && <p className="sub">{T('Security:')}{' '}<b>{l.security}</b></p>}
        {l.status === 'pending' && <p className="note">{T('Waiting for approval. The amount is not counted as outstanding until the disbursement is confirmed.')}</p>}
        {l.status === 'draft' && <p className="note">{T('Draft: not sent for approval yet. Nothing is counted until the money is given.')}</p>}
        {l.status === 'closed' && <p className="note">{T('Closed on')}{' '}{dateText(l.closedDate)}{l.closeNote ? ` · ${noteText(l.closeNote)}` : ''}.</p>}
        {l.status === 'cancelled' && <p className="note">{T('Cancelled')}{l.cancelReason ? `: ${l.cancelReason}` : ''}.</p>}
      </div>
      {active && appr && <div className="acts fmore">
        <span className="sub">{T('Approver actions:')}</span>
        <button type="button" className="btn sm" onClick={() => ctx.openSheet(<TermsSheet ctx={ctx} l={l} onDone={reload} />)}>{T('Change terms')}</button>
        <button type="button" className="btn sm" onClick={() => ctx.openSheet(<AdjustSheet ctx={ctx} l={l} onDone={reload} />)}>{T('Charge / waiver')}</button>
        {b.advancePaise > 0 && <button type="button" className="btn sm" onClick={() => ctx.openSheet(<RefundSheet ctx={ctx} l={l} onDone={reload} />)}>{T('Refund advance')}</button>}
        <button type="button" className="btn sm" onClick={() => settlement && settlement.payoffPaise > 0 ? (may(ctx, 'financecollect') ? foreclose() : ctx.toast(T('{0} is still to be paid.', [inr(settlement.payoffPaise)])))
          : act(T('Close {0}?', [l.loanNo]), 'close', { label: T('Close Loan'), done: T('Closed'), children: <p className="sub">{T('Nothing is left to pay. It will be marked Closed.')}</p> })}>{T('Close Loan')}</button>
        {receipts.filter(p => p.status === 'posted').length === 0 && <button type="button" className="btn sm ghost" onClick={() => act(T('Reverse the disbursement?'), 'reverse-disbursement', { reason: true, danger: true, label: T('Reverse disbursement'), done: T('Disbursement reversed'), children: <p className="sub">{T('Use this only if the money was recorded as given by mistake. The interest charged on it is reversed too. Everything stays on record.')}</p> })}>{T('Reverse disbursement')}</button>}
      </div>}
      <Tabs label={T('Details')} value={tab} onChange={setTab} tabs={[['summary', T('Terms & schedule')], ['payments', T('Payments'), receipts.length], ['adjustments', T('Adjustments'), adjustments.length], ['notes', T('Follow-ups'), followUps.length], ['history', T('Changes'), termHistory.length]]} />
      {tab === 'summary' && <div className="fgrid">
        <div className="panel"><h2>{T('Terms')}</h2>
          <Figures items={[[T('Amount given'), inr(l.principalPaise)], [T('Date given'), dateText(l.dateGiven)], [T('Rate'), (l.rates || []).map(r => rateText(r) + (r.fromPeriod > 1 ? T(' from period {0}', [r.fromPeriod]) : '')).join(', ')],
            [T('Method'), methodText(l.method)], [T('Interest starts'), dateText(l.interestStartDate)], [T('Due day'), l.method === 'cycle30' ? T('Every 30 days') : l.dueDay ? T('{0} of each month', [l.dueDay]) : T('Same day as the start')], [T('Maturity'), l.maturityDate ? dateText(l.maturityDate) : T('None')],
            [T('Grace days'), String(l.graceDays)], [T('Part month'), l.method === 'cycle30' ? T('By days ÷ 30') : l.partialMonth === 'full' ? T('Full month') : T('By days')], [T('Round to'), l.precision === 'rupee' ? T('Whole rupees') : T('Paise')], l.maturityDate && [T('After maturity'), l.accrueAfterMaturity ? T('Interest continues') : T('Interest stops')],
            l.disbursement && l.disbursement.date && [T('Given by'), T('{0}{1} · approved by {2}', [modeText(l.disbursement.mode), l.disbursement.reference ? ' · ' + l.disbursement.reference : '', l.disbursement.by])]]} />
          {l.remarks && <p className="sub">{T('Remarks:')}{' '}{l.remarks}</p>}
        </div>
        <div className="panel"><h2>{T('Interest charged')}</h2>
          {accruals.length === 0 ? <p className="sub">{T('No interest charged yet. The first is charged on {0}.', [dateText(upcoming[0] && upcoming[0].dueDate)])}</p> :
            <DataTable rows={accruals.map(a => ({ ...a, _className: a.status === 'reversed' ? 'reversed' : '' }))} pageSize={12} columns={[{ key: 'periodNo', label: '#', type: 'num' }, { key: 'from', label: T('From'), type: 'date' }, { key: 'to', label: T('To'), type: 'date' },
              { key: 'amountPaise', label: T('Interest'), type: 'money' }, { key: 'formula', label: T('Working'), nosort: true }, { key: 'status', label: '', render: a => (a.status === 'reversed' ? <Badge status="reversed" /> : a.early ? 'to settlement' : '') }]} totals={null} />}
          {upcoming.length > 0 && <><h3>{T('Coming up (estimate)')}</h3><table className="fmini"><tbody>{upcoming.map(x => <tr key={x.periodNo}><td>{x.periodNo}</td><td>{dateText(x.dueDate)}</td><td className="r num" title={x.formula}>{inr(x.amountPaise)}</td></tr>)}</tbody></table>
            <p className="sub">{T('On the principal as it stands today.')}</p></>}
        </div>
      </div>}
      {tab === 'payments' && <PaymentTable ctx={ctx} rows={receipts} onChanged={reload} />}
      {tab === 'adjustments' && <DataTable rows={adjustments} totals={null} empty={T('No charges, waivers or recalculations.')} columns={[{ key: 'date', label: T('Date'), type: 'date' }, { key: 'kind', label: T('What'), render: j => ADJ[j.kind] },
        { key: 'interestPaise', label: T('Interest'), type: 'money' }, { key: 'chargesPaise', label: T('Charges'), type: 'money' }, { key: 'reason', label: T('Reason'), nosort: true }, { key: 'by', label: T('By') },
        { key: 'status', label: T('Status'), render: j => <>{<Badge status={j.status} />}{j.status === 'posted' && j.kind !== 'interest_recalc' && may(ctx, 'financereverse') && <button type="button" className="btn sm" onClick={() => confirm(ctx, { title: T('Reverse this adjustment?'), reason: true, danger: true, confirmLabel: T('Reverse'), onConfirm: async reason => { await api(`/finance/adjustments/${j.id}/reverse`, 'POST', { reason }); ctx.toast(T('Adjustment reversed')); reload(); } })}>{T('Reverse')}</button>}</> }]} />}
      {tab === 'notes' && <FollowUps ctx={ctx} l={l} rows={followUps} onChanged={reload} />}
      {tab === 'history' && (termHistory.length === 0 ? <Empty title={T('No changes to the terms.')} /> : <ul className="flist panel">{termHistory.map((h, i) => <li key={i}><b>{dateText(h.at.slice(0, 10))}</b> {T('by {0}:', [h.by])} {h.changes.map(x => `${x.field}: ${x.from} → ${x.to}`).join('; ')}{h.reason ? T(' · Reason: {0}', [h.reason]) : ''}</li>)}</ul>)}
    </>
  );
}
const ADJ = { charge: 'Charge', waiver_interest: 'Interest waived', waiver_charge: 'Charge waived', interest_correction: 'Interest corrected', interest_recalc: 'Interest recalculated (system)' };

export function PaymentTable({ ctx, rows, onChanged, showClient = false }) {
  return <DataTable rows={rows.map(p => ({ ...p, _className: p.status === 'reversed' ? 'reversed' : '' }))} empty={T('No payments yet.')} totals={null} columns={[
    { key: 'date', label: T('Date'), type: 'date' }, { key: 'receiptNo', label: T('Receipt'), render: p => <>{p.receiptNo}{p.kind === 'receipt' && <div className="sub">{p.collectedBy || p.by}</div>}</> }, ...(showClient ? [{ key: 'clientName', label: T('Borrower'), render: p => p.client ? <><b>{p.client.name}</b><div className="sub">{T('Shop')}{' '}{p.client.shopNo} · {p.loanNo}</div></> : '' }] : []),
    { key: 'amountPaise', label: T('Amount'), type: 'money' }, { key: 'principalPaise', label: T('Principal'), type: 'money' }, { key: 'interestPaise', label: T('Interest'), type: 'money' },
    { key: 'advancePaise', label: T('Advance'), type: 'money' }, { key: 'mode', label: T('Paid by'), render: p => (p.kind === 'refund' ? 'Refund · ' : '') + modeText(p.mode) + (p.reference ? ` · ${p.reference}` : '') },
    { key: 'status', label: T('Status'), render: p => <span title={p.reverseReason || ''}><Badge status={p.status} />{p.settlement ? ' ' + T('settlement') : ''}</span> },
    { key: 'a', label: T('Actions'), nosort: true, render: p => <span className="facts"><Link className="btn sm" to={finPath.receipt(p.id)}>{T('Print Receipt')}</Link>
      {p.status === 'posted' && may(ctx, 'financereverse') && <button type="button" className="btn sm" onClick={() => confirm(ctx, { title: T('Reverse receipt {0}?', [p.receiptNo]), reason: true, danger: true, confirmLabel: T('Reverse payment'),
        children: <p className="sub">{T('{0} on {1}. It stays on record, marked reversed with your name and the reason, and stops counting.', [inr(Math.abs(p.amountPaise)), dateText(p.date)])}{p.settlement ? <> {T('The loan reopens.')}</> : ''}</p>,
        onConfirm: async reason => { await api(`/finance/payments/${p.id}/reverse`, 'POST', { reason }); ctx.toast(T('Receipt {0} reversed', [p.receiptNo])); onChanged(); } })}>{T('Reverse')}</button>}</span> }]} />;
}

function FollowUps({ ctx, l, rows, onChanged }) {
  const [note, setNote] = useState(''), [on, setOn] = useState(''), [busy, setBusy] = useState(false);
  const canAdd = may(ctx, 'finance', 'financecollect');
  const add = async e => { e.preventDefault(); if (note.trim().length < 2) return; setBusy(true); try { await api(`/finance/loans/${l.id}/followups`, 'POST', { note, remindOn: on }); setNote(''); setOn(''); ctx.toast(T('Note added')); onChanged(); } catch (x) { ctx.toast(x.message); } setBusy(false); };
  return (
    <div className="panel">
      {canAdd && <form className="frow" onSubmit={add}><label className="field" style={{ flex: 3 }}>{T('Note')}<input type="text" value={note} onChange={e => setNote(e.target.value)} placeholder={T('e.g. Promised to pay on Friday')} maxLength={300} /></label>
        <label className="field">{T('Call again on')}<input type="date" value={on} onChange={e => setOn(e.target.value)} /></label><button className="btn pri" disabled={busy || note.trim().length < 2}>{T('Add note')}</button></form>}
      {rows.length === 0 ? <p className="sub">{T('No follow-up notes.')}</p> : <ul className="flist">{rows.map(f => <li key={f.id}><b>{dateText(f.date)}</b> {f.notPaid && <b className="neg">{ctx.L('Not paid', 'செலுத்தவில்லை')}: </b>}{f.note} <span className="sub">{`by ${f.collectedBy || f.by}`}{f.remindOn ? T(' · call again {0}', [dateText(f.remindOn)]) : ''}{f.done ? T(' · done {0}', [dateText(f.doneDate)]) : ''}</span>
        {!f.done && canAdd && <button type="button" className="btn sm" onClick={async () => { try { await api(`/finance/followups/${f.id}/done`, 'POST'); onChanged(); } catch (x) { ctx.toast(x.message); } }}>{T('Mark done')}</button>}</li>)}</ul>}
    </div>
  );
}

function DisburseSheet({ ctx, l, onDone }) {
  const [mode, setMode] = useState('cash'), [ref, setRef] = useState('');
  return <ConfirmLike ctx={ctx} title={T('Give {0} to {1}?', [inr(l.principalPaise), l.client ? l.client.name : ''])} label={T('Yes, the money is given')}
    run={async () => { await api(`/finance/loans/${l.id}/disburse`, 'POST', { disbursementMode: mode, disbursementReference: ref }); ctx.toast(T('{0}: amount given and recorded', [l.loanNo])); onDone(); }}>
    <p className="sub">{T('Dated {0}. From now on it counts as principal still out and earns interest from {1} at {2}.', [dateText(l.dateGiven), dateText(l.interestStartDate), rateText(l.rate)])}</p>
    <div className="frow"><label className="field">{T('Money given by')}<select value={mode} onChange={e => setMode(e.target.value)}>{MODES.map(([k, t]) => <option key={k} value={k}>{T(t)}</option>)}</select></label>
      <label className="field">{T('Reference (optional)')}<input type="text" value={ref} onChange={e => setRef(e.target.value)} /></label></div>
  </ConfirmLike>;
}
// A sheet with its own fields, a confirm button that runs `run` and shows its error.
function ConfirmLike({ ctx, title, label, run, children, valid = true }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const go = async e => { e.preventDefault(); if (!valid) return; setBusy(true); setErr(''); try { await run(); ctx.closeSheet(); } catch (x) { setErr(x.message); setBusy(false); } };
  return <form className="fsheet" onSubmit={go}><h2>{title}</h2>{children}{err && <div className="alert" role="alert">{err}</div>}
    <div className="acts"><button className="btn pri" disabled={busy || !valid}>{busy ? T('Saving…') : label}</button><button type="button" className="btn" onClick={ctx.closeSheet} disabled={busy}>{T('Cancel')}</button></div></form>;
}

function TermsSheet({ ctx, l, onDone }) {
  const cur = l.rate || { rateBp: 0, ratePeriod: 'month' };
  const [f, setF] = useState({ ratePct: String(cur.rateBp / 100), ratePeriod: cur.ratePeriod, graceDays: String(l.graceDays), maturityDate: l.maturityDate || '', remarks: l.remarks || '', security: l.security || '', reason: '' });
  const set = k => e => setF({ ...f, [k]: e.target.value });
  return <ConfirmLike ctx={ctx} title={T('Change the terms of {0}', [l.loanNo])} label={T('Save change')} valid={f.reason.trim().length >= 5}
    run={async () => { await api(`/finance/loans/${l.id}/terms`, 'POST', f); ctx.toast(T('Terms changed')); onDone(); }}>
    <p className="sub">{T('A new rate counts from the next interest period that has not started; interest already charged is never changed. Every change is kept with your name and the reason.')}</p>
    <div className="frow"><label className="field">{T('Interest rate (%)')}<input type="text" inputMode="decimal" value={f.ratePct} onChange={set('ratePct')} /></label>
      <label className="field">{T('Per')}<select value={f.ratePeriod} onChange={set('ratePeriod')}><option value="month">{T('Month')}</option><option value="year">{T('Year')}</option>{l.method === 'daily' && <option value="day">{T('Day')}</option>}</select></label></div>
    <div className="frow"><label className="field">{T('Grace days')}<input type="number" min="0" value={f.graceDays} onChange={set('graceDays')} /></label><label className="field">{T('Maturity date')}<input type="date" value={f.maturityDate} onChange={set('maturityDate')} min={ctx.data.today} /></label></div>
    <label className="field">{T('Security / guarantor / chit')}<input type="text" value={f.security} onChange={set('security')} maxLength={200} /></label>
    <label className="field">{T('Remarks')}<input type="text" value={f.remarks} onChange={set('remarks')} /></label>
    <label className="field"><span>{T('Reason')}{' '}<i className="req">{T('required')}</i></span><input type="text" value={f.reason} onChange={set('reason')} placeholder={T('e.g. Rate reduced as agreed with the borrower')} /></label>
  </ConfirmLike>;
}

function AdjustSheet({ ctx, l, onDone }) {
  const [kind, setKind] = useState('waiver_interest'), [amount, setAmount] = useState(''), [dir, setDir] = useState('reduce'), [reason, setReason] = useState('');
  const b = l.balances;
  const kinds = [['waiver_interest', `Waive interest (pending ${inr(b.interestPendingPaise)})`], ['charge', 'Add a charge (late fee…)'], ['waiver_charge', `Waive a charge (pending ${inr(b.chargesPendingPaise)})`], ['interest_correction', 'Correct interest']];
  return <ConfirmLike ctx={ctx} title={T('Charge, waiver or correction on {0}', [l.loanNo])} label={T('Save')} valid={!!amountText(amount) && reason.trim().length >= 5}
    run={async () => { await api(`/finance/loans/${l.id}/adjustments`, 'POST', { kind, amount: amountText(amount), direction: dir, reason }); ctx.toast(T('Saved')); onDone(); }}>
    <label className="field">{T('What')}<select value={kind} onChange={e => setKind(e.target.value)}>{kinds.map(([k, t]) => <option key={k} value={k}>{T(t)}</option>)}</select></label>
    {kind === 'interest_correction' && <label className="field">{T('Direction')}<select value={dir} onChange={e => setDir(e.target.value)}><option value="reduce">{T('Reduce interest owed')}</option><option value="add">{T('Add interest owed')}</option></select></label>}
    <label className="field">{T('Amount (₹)')}<input type="text" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
    <label className="field"><span>{T('Reason')}{' '}<i className="req">{T('required')}</i></span><input type="text" value={reason} onChange={e => setReason(e.target.value)} /></label>
    {kind === 'charge' && <p className="sub">{T('Charges are allowed only when they are switched on in Finance settings, and only as the agreement and the law permit.')}</p>}
  </ConfirmLike>;
}

function RefundSheet({ ctx, l, onDone }) {
  const [amount, setAmount] = useState(String(l.balances.advancePaise / 100)), [mode, setMode] = useState('cash'), [reason, setReason] = useState('');
  return <ConfirmLike ctx={ctx} title={T('Refund the advance on {0}', [l.loanNo])} label={T('Record refund')} valid={!!amountText(amount) && reason.trim().length >= 5}
    run={async () => { await api(`/finance/loans/${l.id}/refund`, 'POST', { amount: amountText(amount), mode, date: ctx.data.today, reason }); ctx.toast(T('Refund recorded')); onDone(); }}>
    <p className="sub">{T('The borrower holds')}{' '}{inr(l.balances.advancePaise)}{' '}{T('paid in advance.')}</p>
    <div className="frow"><label className="field">{T('Amount (₹)')}<input type="text" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
      <label className="field">{T('Paid by')}<select value={mode} onChange={e => setMode(e.target.value)}>{MODES.map(([k, t]) => <option key={k} value={k}>{T(t)}</option>)}</select></label></div>
    <label className="field"><span>{T('Reason')}{' '}<i className="req">{T('required')}</i></span><input type="text" value={reason} onChange={e => setReason(e.target.value)} /></label>
  </ConfirmLike>;
}

export { statusText };
