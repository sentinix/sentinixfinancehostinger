import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import CollectionPerson, { ME, NotPaidForm, PaidSwitch, personBody } from '../components/CollectionPerson.jsx';
import { api } from '../api/client.js';
import { inr, dateText, finPath, rateText, MODES, PAY_TYPES, amountText, matches, requestId } from './fin.js';
import { useLoad, Badge, Loading, ErrorBox, FinHead, Figures, Stat, may, Empty } from './ui.jsx';
import BorrowerList, { CollectedCard, LateCard, StartLending } from './Borrowers.jsx';
import { PaymentTable } from './FinLoans.jsx';
import { HandoverLink } from '../cash/HandoverSummary.jsx';
import { T } from './i18n.js';

// Collections: find the client, choose the finance transaction, type the amount, see how it is shared out, confirm, print the receipt.
export default function FinCollect({ ctx }) {
  const [sp, setSp] = useSearchParams(), clientId = sp.get('client') || '', loanId = sp.get('loan') || '';
  const choose = (c, l) => { const n = new URLSearchParams(); if (c) n.set('client', c); if (l) n.set('loan', l); setSp(n, { replace: true }); };
  const canPay = may(ctx, 'financecollect');
  const t = ctx.data.today, collector = !!ctx.user.collectorOnly;   // a collector login: only find, collect and print; the office sees the borrower list with its figures
  const home = useLoad(() => (collector ? Promise.resolve(null) : api('/finance/home')), []), todays = useLoad(() => (collector ? Promise.resolve({ payments: [] }) : api(`/finance/payments?from=${t}&to=${t}`)), [t]);
  const saved = () => { home.reload(); todays.reload(); };
  const rows = home.data ? home.data.rows : [], c = home.data && home.data.cards, due = rows.filter(r => r.duePaise > 0), people = new Set(due.map(r => (r.client ? r.client.id : r.loanId))).size;
  return (
    <>
      <FinHead title={T('Collections')} sub={clientId ? T('Record what the borrower paid.') : collector ? T('Find the borrower by name, shop number or phone, then record what they paid.') : T('Press Collect beside the person who is paying.')}><HandoverLink ctx={ctx} module="finance" /></FinHead>
      {!canPay && <p className="note">{T('You can see collections, but recording a payment needs the “Finance: record payments” permission.')}</p>}
      {clientId ? <CollectFor ctx={ctx} clientId={clientId} loanId={loanId} choose={choose} canPay={canPay} type={sp.get('type') || ''} onSaved={saved} />
        : collector ? <ClientSearch onPick={x => choose(x)} /> : <>
          <ErrorBox error={home.error} retry={home.reload} />
          {!c ? !home.error && <Loading /> : <>
            <div className="fstats fhome three">
              <Stat label={T('To Collect Now')} value={inr(due.reduce((s, r) => s + r.duePaise, 0))} hint={due.length ? T(people === 1 ? '{0} borrower' : '{0} borrowers', [people]) : T('Nobody has anything to pay today.')} />
              <LateCard ctx={ctx} rows={rows} c={c} /><CollectedCard c={c} />
            </div>
            {rows.length === 0 ? <StartLending ctx={ctx} onSaved={saved} /> : <BorrowerList ctx={ctx} rows={rows} onSaved={saved} first={due.length ? 'action' : 'all'} />}
          </>}
        </>}
      {!collector && (clientId || rows.length > 0 || (todays.data && todays.data.payments.length > 0)) && <div className="panel">
        <h2>{T('Received today')}</h2>
        <ErrorBox error={todays.error} retry={todays.reload} />
        {todays.data ? <PaymentTable ctx={ctx} showClient rows={todays.data.payments.map(p => ({ ...p, clientName: p.client ? p.client.name : '' }))} onChanged={saved} /> : <Loading />}
      </div>}
    </>
  );
}

function ClientSearch({ onPick }) {
  const { data, error, reload } = useLoad(() => api('/finance/clients'), []);
  const [q, setQ] = useState('');
  const rows = useMemo(() => (data ? data.clients : []).filter(c => c.activeLoans > 0 && matches(c, q, ['name', 'shopNo', 'phone', 'clientNo'])).slice(0, 30), [data, q]);
  return (
    <div className="panel">
      <label className="field">{T('Find the borrower')}<input type="search" className="fsearch big" autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder={T('Name, shop number or phone')} /></label>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : rows.length === 0 ? <Empty title={q ? T('No borrower with running finance matches “{0}”.', [q]) : T('No borrower has running finance yet.')} /> :
        <div className="fpicklist">{rows.map(c => <button key={c.id} type="button" onClick={() => onPick(c.id)}>
          <span><b>{c.name}</b><small>{T('Shop')}{' '}{c.shopNo} · {c.phone}</small></span>
          <span className="r"><b className={c.overduePaise ? 'neg' : ''}>{inr(c.totalPendingPaise)}</b><small>{c.activeLoans}{' '}{T('running')}{c.overduePaise ? T(' · overdue') : ''}</small></span></button>)}</div>}
    </div>
  );
}

function CollectFor({ ctx, clientId, loanId, choose, canPay, type: type0, onSaved }) {
  const { data, error, reload } = useLoad(() => api(`/finance/clients/${clientId}`), [clientId]);
  useEffect(() => { if (data && !loanId) { const act = data.loans.filter(l => l.status === 'active'); if (act.length === 1) choose(clientId, act[0].id); } }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error && !data) return <ErrorBox error={error} retry={reload} />;
  if (!data) return <Loading />;
  const c = data.client, act = data.loans.filter(l => l.status === 'active'), loan = data.loans.find(l => l.id === loanId);   // a transaction just settled stays, to show its receipt
  return (
    <>
      <div className="panel fwho">
        <div><b>{c.name}</b> <span className="sub">{T('· Shop {0} · {1} · {2}', [c.shopNo, c.phone, c.clientNo])}</span></div>
        <div className="acts">{!ctx.user.collectorOnly && <Link className="btn sm" to={finPath.client(c.id)}>{T('Borrower profile')}</Link>}<button type="button" className="btn sm" onClick={() => choose('')}>{T('Change borrower')}</button></div>
      </div>
      {act.length === 0 && !loan ? <Empty title={T('{0} has no running loan.', [c.name])} /> : act.length > 1 && <div className="fcards">
        {act.map(l => <button key={l.id} type="button" className={'fcard pick' + (l.id === loanId ? ' on' : '')} onClick={() => choose(clientId, l.id)} aria-pressed={l.id === loanId}>
          <div className="fcard-h"><b>{l.loanNo}</b><Badge status={l.displayStatus} /></div>
          <span className="sub">{inr(l.principalPaise)} · {rateText(l.rate)}</span>
          <span>{T('Pending')}{' '}<b className="num">{inr(l.balances.totalPendingPaise)}</b></span></button>)}
      </div>}
      {loan && <PayForm key={loan.id} ctx={ctx} loan={{ ...loan, client: loan.client || c }} canPay={canPay} type0={type0} onSaved={() => { reload(); onSaved(); }} />}
    </>
  );
}

function PayForm({ ctx, loan, canPay, type0, onSaved }) {
  const t = ctx.data.today, b = loan.balances, od = loan.overdue;
  const [f, setF] = useState({ amount: '', type: PAY_TYPES.some(p => p[0] === type0) ? type0 : 'auto', principal: '', interest: '', tds: '', date: t, mode: 'cash', reference: '', remarks: '' });
  const [prev, setPrev] = useState(null), [pErr, setPErr] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [done, setDone] = useState(null), [review, setReview] = useState(false), [who, setWho] = useState(ME), [notPaid, setNotPaid] = useState(false), { L } = ctx;
  const rid = useRef(requestId()), timer = useRef();
  const set = k => e => { setF({ ...f, [k]: e.target.value, ...(['date', 'tds'].includes(k) && f.type === 'settlement' ? { amount: '' } : {}) }); setReview(false); };   // a new date: the settlement amount is worked out again
  // The server works out the split (and, for a full settlement, the amount); the screen only shows it.
  useEffect(() => {
    clearTimeout(timer.current);
    const settle = f.type === 'settlement';
    if (!settle && !amountText(f.amount)) { setPrev(null); setPErr(''); return undefined; }
    timer.current = setTimeout(async () => {
      try {
        const r = await api(`/finance/loans/${loan.id}/allocate`, 'POST', { ...f, tds: amountText(f.tds), amount: settle && !amountText(f.amount) ? '' : amountText(f.amount) });
        if (settle && !amountText(f.amount) && r.settlement) { if (r.settlement.error) { setPErr(r.settlement.error); setPrev(null); } else setF(x => ({ ...x, amount: (r.settlement.payoffPaise / 100).toFixed(2).replace(/\.00$/, '') })); return; }
        setPrev(r); setPErr('');
      } catch (e) { setPrev(null); setPErr(e.message); }
    }, 300);
    return () => clearTimeout(timer.current);
  }, [f.amount, f.type, f.principal, f.interest, f.date, f.tds]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async () => {
    if (busy) return;
    setBusy(true); setErr('');
    try {
      const r = await api(`/finance/loans/${loan.id}/payments`, 'POST', { ...f, tds: amountText(f.tds), amount: amountText(f.amount), ...personBody(who), requestId: rid.current });
      setDone(r.payment); rid.current = requestId(); onSaved();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const remark = async b => { setBusy(true); setErr(''); try { await api(`/finance/loans/${loan.id}/followups`, 'POST', { ...b, notPaid: true }); ctx.toast(L('Remark saved', 'குறிப்பு சேமிக்கப்பட்டது')); setNotPaid(false); setWho(ME); onSaved(); } catch (x) { setErr(x.message); } setBusy(false); };
  if (done) return (
    <div className="panel">
      <div className="fok" role="status"><b>{T('Payment recorded · Receipt {0}', [done.receiptNo])}</b><span>{T('{0} from {1} on {2}', [inr(done.amountPaise), loan.client ? loan.client.name : '', dateText(done.date)])} · {done.settlement ? T('Full settlement: the loan is closed') : T('principal {0}, interest {1}{2}', [inr(done.principalPaise), inr(done.interestPaise), done.advancePaise ? T(', advance {0}', [inr(done.advancePaise)]) : ''])}</span></div>
      <div className="acts"><Link className="btn pri" to={finPath.receipt(done.id)}>{T('Print Receipt')}</Link><button type="button" className="btn" onClick={() => { setDone(null); setF({ ...f, amount: '', tds: '', reference: '', remarks: '', type: 'auto' }); setWho(ME); setReview(false); }}>{T('Record another payment')}</button>{!ctx.user.collectorOnly && <Link className="btn" to={finPath.ledger(loan.clientId, loan.id)}>{T('View Ledger')}</Link>}</div>
    </div>
  );
  if (loan.status !== 'active') return <div className="panel"><p className="note">{loan.status === 'closed' ? T('{0} is closed; it takes no payments.', [loan.loanNo]) : T('{0} is not running; it takes no payments.', [loan.loanNo])}</p></div>;
  const a = prev && prev.allocation, after = prev && prev.after, ok = !!a && !pErr;
  return (
    <div className="fgrid">
      <div className="panel">
        <h2>{loan.loanNo} <Badge status={loan.displayStatus} /></h2>
        <Figures items={[[T('Principal still out'), inr(b.principalOutPaise)], [T('Interest pending'), inr(b.interestPendingPaise), od.interestOverduePaise ? 'neg' : ''], b.chargesPendingPaise > 0 && [T('Charges pending'), inr(b.chargesPendingPaise)],
          [T('Overdue'), od.overduePaise ? T('{0} · {1} days', [inr(od.overduePaise), od.daysOverdue]) : T('Nothing'), od.overduePaise ? 'neg' : 'pos'], b.advancePaise > 0 && [T('Advance held'), inr(b.advancePaise), 'pos'],
          [T('Next due'), loan.nextDue ? T('{0} · about {1}', [dateText(loan.nextDue.dueDate), inr(loan.nextDue.estimatePaise)]) : '–'], [T('Last payment'), dateText(b.lastPaymentDate)]]} />
        {canPay && <PaidSwitch L={L} notPaid={notPaid} onChange={v => { setErr(''); setNotPaid(v); }} />}
        {canPay && notPaid && <>{err && <div className="alert" role="alert">{err}</div>}<NotPaidForm L={L} who={who} onWho={setWho} busy={busy} today={t} onSave={remark} /></>}
        {canPay && !notPaid && <form className="fform" onSubmit={e => { e.preventDefault(); if (ok) setReview(true); }}>
          <fieldset className="fpills"><legend>{T('Payment for')}</legend>{PAY_TYPES.map(([k, txt, hint]) => <label key={k} className={f.type === k ? 'on' : ''} title={T(hint)}><input type="radio" name="ptype" checked={f.type === k} onChange={() => { setF({ ...f, type: k, tds: k === 'principal' ? '' : f.tds, amount: k === 'settlement' ? '' : f.amount }); setReview(false); }} />{T(txt)}</label>)}</fieldset>
          <p className="sub">{T((PAY_TYPES.find(p => p[0] === f.type) || [])[2] || '')}</p>
          <label className="field"><span>{T('Amount received (₹)')}{' '}<i className="req">{T('required')}</i></span><input className="big" type="text" inputMode="decimal" value={f.amount} onChange={set('amount')} placeholder="0" autoFocus readOnly={f.type === 'settlement'} /></label>
          {f.type === 'manual' && <div className="frow"><label className="field">{T('To principal (₹)')}<input type="text" inputMode="decimal" value={f.principal} onChange={set('principal')} /></label><label className="field">{T('To interest (₹)')}<input type="text" inputMode="decimal" value={f.interest} onChange={set('interest')} /></label></div>}
          <fieldset className="fpills"><legend>{T('Paid by')}</legend>{MODES.map(([k, txt]) => <label key={k} className={f.mode === k ? 'on' : ''}><input type="radio" name="pmode" checked={f.mode === k} onChange={() => setF({ ...f, mode: k })} />{T(txt)}</label>)}</fieldset>
          <div className="frow">
            <label className="field">{T('Payment date')}<input type="date" value={f.date} max={t} min={loan.disbursement && loan.disbursement.date} onChange={set('date')} /></label>
            {f.mode !== 'cash' && <label className="field">{T('Transaction reference')}<input type="text" value={f.reference} onChange={set('reference')} placeholder={T('UPI / UTR number')} maxLength={80} /></label>}
          </div>
          {f.type !== 'principal' && <label className="field">{T('TDS deducted by borrower (₹)')}<input type="text" inputMode="decimal" value={f.tds} onChange={set('tds')} placeholder={T('Optional')} /><small className="sub">{T('Only if they cut tax from the interest. Type the money received above, without this. The TDS clears the same interest, and goes to the TDS list to approve.')}</small></label>}
          <label className="field">{T('Remarks')}<input type="text" value={f.remarks} onChange={set('remarks')} maxLength={200} placeholder={T('Optional')} /></label>
          <CollectionPerson L={L} value={who} onChange={setWho} />
          {!review && <div className="acts"><button className="btn pri big" disabled={!ok}>{T('Continue ›')}</button></div>}
        </form>}
      </div>
      {!notPaid && <div className="panel" aria-live="polite">
        <h2>{T('How it is shared out')}</h2>
        {pErr ? <div className="alert" role="alert">{pErr}</div> : !a ? <p className="sub">{T('Enter the amount to see the split and the new balance.')}</p> : <>
          <table className="fmini"><tbody>
            {a.fromAdvance && (a.fromAdvance.interest + a.fromAdvance.principal + a.fromAdvance.charges) > 0 && <tr><td>{T('From the advance held')}</td><td className="r num">{inr(a.fromAdvance.interest + a.fromAdvance.principal + a.fromAdvance.charges)}</td></tr>}
            {a.chargesPaise > 0 && <tr><td>{T('Charges')}</td><td className="r num">{inr(a.chargesPaise)}</td></tr>}
            <tr><td>{T('Interest')}</td><td className="r num">{inr(a.interestPaise)}</td></tr>
            <tr><td>{T('Principal')}</td><td className="r num">{inr(a.principalPaise)}</td></tr>
            {a.advancePaise > 0 && <tr><td>{T('Kept as advance')}</td><td className="r num">{inr(a.advancePaise)}</td></tr>}
            {prev.tdsPaise > 0 && <tr><td>{T('TDS deducted by borrower (clears interest)')}</td><td className="r num">{inr(prev.tdsPaise)}</td></tr>}
            <tr className="ftotal"><td>{T('Amount received')}</td><td className="r num">{inr(prev.amountPaise)}</td></tr>
          </tbody></table>
          <h3>{T('After this payment')}</h3>
          <Figures items={[[T('Principal still out'), inr(after.principalOutPaise)], [T('Interest pending'), inr(after.interestPendingPaise)], after.advancePaise > 0 && [T('Advance held'), inr(after.advancePaise), 'pos'], [T('Total pending'), inr(after.totalPendingPaise)]]} />
          {f.type === 'settlement' && prev.settlement && prev.settlement.earlyInterestPaise > 0 && <p className="sub">{T('Includes interest for the current period up to {0}: {1}.', [dateText(f.date), inr(prev.settlement.earlyInterestPaise)])} ({prev.settlement.early && prev.settlement.early.formula})</p>}
          {f.type === 'settlement' && <p className="note">{T('Full settlement: the loan will be closed.')}</p>}
        </>}
        {review && ok && <div className="fconfirmbox">
          <p><b>{T('Record {0} from {1} by {2} on {3}?', [inr(prev.amountPaise), loan.client ? loan.client.name : '', T(MODES.find(m => m[0] === f.mode)[1]), dateText(f.date)])}</b>{who.name && <> · {L(`collected by ${who.name}`, `வசூலித்தவர் ${who.name}`)}</>}</p>
          {err && <div className="alert" role="alert">{err}</div>}
          <div className="acts"><button type="button" className="btn pri collect big" disabled={busy} onClick={submit}>{busy ? T('Saving…') : T('Confirm payment')}</button><button type="button" className="btn" disabled={busy} onClick={() => setReview(false)}>{T('‹ Change')}</button></div>
        </div>}
      </div>}
    </div>
  );
}
