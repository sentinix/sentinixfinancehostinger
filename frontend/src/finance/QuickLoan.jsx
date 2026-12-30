import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { inr, dateText, finPath, MODES, amountText } from './fin.js';
import { useLoad, Loading, ErrorBox, Figures, ClientPicker, may } from './ui.jsx';
import { T } from './i18n.js';

const STEPS = ['Borrower', 'Amount and interest', 'Security and give'];
const digitsOf = v => String(v || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');

// + Give New Loan in three steps: who, how much at what rate (the monthly interest shows as it is typed), what stands behind it. Given today, with the other terms from the
// Finance settings; the full form keeps every choice. Without the right to give money, the loan is sent for approval instead.
export default function QuickLoan({ ctx, onSaved }) {
  const { data, error, reload } = useLoad(() => Promise.all([api('/finance/clients'), api('/finance/settings')]).then(([c, s]) => ({ clients: c.clients, settings: s.settings })), []);
  const t = ctx.data.today, canAdd = may(ctx, 'finance');
  const [step, setStep] = useState(0), [isNew, setIsNew] = useState(false), [clientId, setClientId] = useState(''), [who, setWho] = useState({ name: '', phone: '', shopNo: '' }), [dup, setDup] = useState(null);
  const [f, setF] = useState({ amount: '', ratePct: null, method: 'cycle30', security: '', mode: 'cash', reference: '' });
  const [prev, setPrev] = useState(null), [pErr, setPErr] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(null);
  const made = useRef(null), seq = useRef(0);   // made: a borrower saved by a first try whose loan failed, so a second try does not add them again
  const s = data && data.settings, rate = f.ratePct != null ? f.ratePct : s && s.ratePeriod === 'month' ? s.ratePct : '';
  const terms = () => ({ amount: amountText(f.amount), dateGiven: t, ratePct: rate, ratePeriod: 'month', method: f.method, security: f.security });
  useEffect(() => {
    const n = ++seq.current;
    setPErr('');
    if (!s || !amountText(f.amount) || !amountText(rate)) { setPrev(null); return undefined; }
    const timer = setTimeout(() => api('/finance/loans/preview', 'POST', terms()).then(r => n === seq.current && setPrev(r), e => { if (n === seq.current) { setPrev(null); setPErr(e.message); } }), 150);
    return () => clearTimeout(timer);
  }, [f.amount, rate, f.method, !!s]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error && !data) return <div className="fsheet"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <Loading />;
  const client = data.clients.find(c => c.id === clientId), name = isNew ? who.name.trim() : client ? client.name : '';
  const canGive = may(ctx, 'financeapprove') || (!s.requireApproval && may(ctx, 'finance'));
  const set = k => e => { setErr(''); setF({ ...f, [k]: e.target.value }); }, setW = k => e => { setErr(''); setDup(null); made.current = null; setWho({ ...who, [k]: e.target.value }); };
  const next = async e => {
    e.preventDefault(); setErr('');
    if (step === 0) {
      if (!isNew) { if (!client) return setErr(T('Choose the borrower.')); return setStep(1); }
      if (who.name.trim().length < 2) return setErr(T('Enter the borrower’s name.'));
      if (!/^\d{10}$/.test(digitsOf(who.phone))) return setErr(T('Enter a 10-digit phone number.'));
      if (!who.shopNo.trim()) return setErr(T('Enter the shop number.'));
      if (made.current) return setStep(1);
      setBusy(true);
      try { const r = await api(`/finance/clients/check?phone=${digitsOf(who.phone)}`); if (r.existing) setDup(r.existing); else setStep(1); } catch (x) { setErr(x.message); }
      return setBusy(false);
    }
    if (step === 1) { if (!prev || pErr) return setErr(pErr || T('Enter the loan amount and the rate.')); return setStep(2); }
    if (busy || !prev) return undefined;
    setBusy(true);
    try {
      let id = clientId;
      if (isNew) { if (!made.current) made.current = await api('/finance/clients', 'POST', { name: who.name, shopNo: who.shopNo, phone: who.phone }); id = made.current.id; }
      setDone(await api('/finance/loans', 'POST', { ...terms(), clientId: id, action: canGive ? 'disburse' : 'submit', disbursementMode: f.mode, disbursementReference: f.mode === 'cash' ? '' : f.reference }));
      onSaved();
    } catch (x) { setErr(x.message); }
    return setBusy(false);
  };
  if (done) return (
    <div className="fsheet">
      <div className="fok" role="status"><b>{done.status === 'active' ? T('{0} given to {1} · Loan {2}', [inr(done.principalPaise), name, done.loanNo]) : T('Loan {0} for {1} is waiting for approval', [done.loanNo, name])}</b>
        {done.nextDue && done.status === 'active' && <span>{T('First interest: {0} on {1}', [inr(done.nextDue.estimatePaise), dateText(done.nextDue.dueDate)])}</span>}</div>
      <div className="acts"><button type="button" className="btn pri" autoFocus onClick={ctx.closeSheet}>{T('Done')}</button><Link className="btn" to={finPath.loan(done.id)} onClick={ctx.closeSheet}>{T('Open the loan')}</Link></div>
    </div>
  );
  const live = <div className="fq-live" aria-live="polite"><span>{f.method === 'cycle30' ? T('Borrower pays every 30 days') : T('Borrower pays every month')}</span><b className="num">{prev ? inr(prev.monthlyInterestPaise) : '–'}</b></div>;
  return (
    <form className="fsheet fquick" onSubmit={next}>
      <div className="fq-head"><div><small>{T('Step {0} of 3', [step + 1])} · {T(STEPS[step])}</small><h2>{T('Give New Loan')}</h2></div></div>
      <div className="fq-steps" aria-hidden="true">{STEPS.map((x, k) => <i key={x} className={k <= step ? 'on' : ''} />)}</div>
      {step === 0 && <>
        {canAdd && <fieldset className="fpills"><legend>{T('Has this person borrowed before?')}</legend>{[[false, 'Yes, choose from the list'], [true, 'No, new borrower']].map(([k, txt]) => <label key={txt} className={isNew === k ? 'on' : ''}><input type="radio" name="qnew" checked={isNew === k} onChange={() => { setIsNew(k); setErr(''); setDup(null); }} />{T(txt)}</label>)}</fieldset>}
        {!isNew ? <label className="field">{T('Borrower')}<ClientPicker clients={data.clients} value={clientId} onChange={v => { setClientId(v); setErr(''); }} placeholder={T('Search name, shop number or phone')} /></label> : <>
          <label className="field">{T('Borrower name')}<input type="text" value={who.name} onChange={setW('name')} maxLength={80} autoFocus /></label>
          <div className="frow"><label className="field">{T('WhatsApp phone')}<input type="tel" inputMode="numeric" value={who.phone} onChange={setW('phone')} maxLength={16} placeholder={T('10 digits')} /></label>
            <label className="field">{T('Shop number')}<input type="text" value={who.shopNo} onChange={setW('shopNo')} maxLength={30} /></label></div>
          {dup && <div className="note">{T('This phone number belongs to {0} (Shop {1}, {2}).', [dup.name, dup.shopNo, dup.clientNo])}{' '}{dup.status === 'active' && <button type="button" className="btn sm" onClick={() => { setIsNew(false); setClientId(dup.id); setDup(null); }}>{T('Use {0}', [dup.name])}</button>}</div>}</>}
        {client && !isNew && client.activeLoans > 0 && <p className="sub">{T('{0} already has {1} running, with {2} of principal still out.', [client.name, client.activeLoans, inr(client.principalOutPaise)])}</p>}
      </>}
      {step === 1 && <>
        <div className="frow"><label className="field">{T('Loan amount (₹)')}<input className="big" type="text" inputMode="decimal" value={f.amount} onChange={set('amount')} placeholder={T('e.g. 200000')} autoFocus /></label>
          <label className="field">{T('Interest a month (%)')}<input className="big" type="text" inputMode="decimal" value={rate} onChange={set('ratePct')} /></label></div>
        {live}
        <fieldset className="fradio"><legend>{T('When some principal comes back')}</legend>
          {[['cycle30', 'Interest comes down', '30-day cycle, charged on the principal still out'], ['flat', 'Interest stays the same', 'Charged on the original amount']].map(([k, a, h]) => <label key={k} className={f.method === k ? 'on' : ''}><input type="radio" name="qmethod" checked={f.method === k} onChange={() => setF({ ...f, method: k })} /><span><b>{T(a)}</b><small>{T(h)}</small></span></label>)}</fieldset>
      </>}
      {step === 2 && prev && <>
        <Figures items={[[T('Borrower'), name], [T('Loan amount'), inr(prev.terms.principalPaise)], [T('Date given'), dateText(t)], [T('First due date'), dateText(prev.firstDueDate)]]} />
        {live}
        <label className="field">{T('Security / guarantor / chit')}<input type="text" value={f.security} onChange={set('security')} maxLength={200} placeholder={T('e.g. Cheque 1024, or guarantor Balaji K')} autoFocus /></label>
        {canGive ? <><fieldset className="fpills"><legend>{T('Money given by')}</legend>{MODES.filter(m => m[0] !== 'other').map(([k, txt]) => <label key={k} className={f.mode === k ? 'on' : ''}><input type="radio" name="qgive" checked={f.mode === k} onChange={() => setF({ ...f, mode: k })} />{T(txt)}</label>)}</fieldset>
          {f.mode !== 'cash' && <label className="field">{T('Reference (optional)')}<input type="text" value={f.reference} onChange={set('reference')} maxLength={80} placeholder={T('Cheque / UTR number')} /></label>}</>
          : <p className="note">{T('An approver confirms when the money is given; until then it is not counted as outstanding.')}</p>}
      </>}
      {(err || (step === 1 && pErr)) && <div className="alert" role="alert">{err || pErr}</div>}
      <div className="acts"><button className="btn pri" disabled={busy || (step === 1 && !prev)}>{busy ? T('Saving…') : step < 2 ? T('Next ›') : canGive ? T('Confirm: {0} is given', [inr(prev.terms.principalPaise)]) : T('Send for approval')}</button>
        {step > 0 && <button type="button" className="btn fquiet" disabled={busy} onClick={() => { setErr(''); setStep(step - 1); }}>{T('‹ Back')}</button>}
        <button type="button" className="btn fquiet" disabled={busy} onClick={ctx.closeSheet}>{T('Cancel')}</button></div>
      <Link className="fq-more" to={finPath.newLoan(isNew ? '' : clientId)} onClick={ctx.closeSheet}>{T('Another date, an end date or grace days: open the full form ›')}</Link>
    </form>
  );
}
