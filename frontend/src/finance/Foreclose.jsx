import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import CollectionPerson, { ME, personBody } from '../components/CollectionPerson.jsx';
import { api } from '../api/client.js';
import { inr, dateText, finPath, MODES, amountText, requestId } from './fin.js';
import { ErrorBox, Loading, may } from './ui.jsx';
import { closingLink } from './reminder.js';
import { T } from './i18n.js';
import { Asked, CollectionDate, announceAsked, sendText, usePastDate } from './PastDate.jsx';

// Close a loan early (foreclosure): the one closing form, opened from the loan, from Collect and from Collections. The server works out every figure for the
// date chosen (POST /finance/loans/:id/allocate, type settlement); a later date shows what would be owed that day. Confirming records the receipt and closes the loan.
export default function Foreclose({ ctx, loanId, date = '', onSaved, onClose }) {
  const t = ctx.data.today, { L } = ctx, approver = may(ctx, 'financeapprove');
  const [f, setF] = useState({ date: date || t, rebate: '', minDays: '', tds: '', mode: 'cash', reference: '' }), [who, setWho] = useState(ME);
  const [res, setRes] = useState(null), [qErr, setQErr] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [sure, setSure] = useState(false), [done, setDone] = useState(null), [asked, setAsked] = useState(false), when = usePastDate(ctx, f.date);
  const rid = useRef(requestId()), seq = useRef(0);
  const set = k => e => { setF({ ...f, [k]: e.target.value }); setSure(false); setErr(''); };
  const bad = ['rebate', 'tds'].some(k => f[k].trim() !== '' && !amountText(f[k]));
  const body = () => ({ type: 'settlement', date: f.date, rebate: amountText(f.rebate), tds: amountText(f.tds), ...(f.minDays !== '' ? { minDays: f.minDays } : {}) });
  useEffect(() => {
    const n = ++seq.current;
    if (!f.date || bad) { setQErr(bad ? T('Enter the amounts in rupees.') : T('Choose the closing date.')); return undefined; }
    const timer = setTimeout(() => api(`/finance/loans/${loanId}/allocate`, 'POST', { ...body(), amount: '' })
      .then(r => { if (n !== seq.current) return; setRes(r); setQErr(r.settlement.error || ''); }, e => { if (n === seq.current) setQErr(e.message); }), res ? 200 : 0);
    return () => clearTimeout(timer);
  }, [f.date, f.rebate, f.minDays, f.tds, loanId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (asked) return <Asked ctx={ctx} date={f.date} onDone={() => { onSaved(); (onClose || ctx.closeSheet)(); }} />;
  if (done) return (
    <div className="fsheet">
      <div className="fok" role="status"><b>{T('Loan closed · Receipt {0}', [done.payment.receiptNo])}</b><span>{T('{0} from {1}', [inr(done.payment.amountPaise), done.client.name])} · {T('principal')}{' '}{inr(done.payment.closing.principalPaise)}, {T('interest')}{' '}{inr(done.payment.closing.interestPaise)}</span></div>
      <div className="acts"><Link className="btn pri" to={finPath.receipt(done.payment.id)} onClick={ctx.closeSheet}>{T('Print Settlement Receipt')}</Link>
        <a className="btn" target="_blank" rel="noopener noreferrer" href={closingLink(done)}>{T('Send WhatsApp Confirmation')}</a>
        {onClose && <button type="button" className="btn fquiet" onClick={onClose}>{T('Done')}</button>}</div>
    </div>
  );
  if (!res) return <div className="fsheet">{qErr ? <ErrorBox error={qErr} /> : <Loading />}{onClose && <div className="acts"><button type="button" className="btn fquiet" onClick={onClose}>{T('Cancel')}</button></div>}</div>;
  const loan = res.loan, q = res.settlement.error ? null : res.settlement, z = q && q.cycle, ok = !!q && !qErr && q.payoffPaise > 0, later = f.date > t, cycle = loan.method === 'cycle30';
  const submit = async e => {
    e.preventDefault();
    if (!ok || later || busy || (when.ask && !when.ready)) return undefined;
    if (!sure) return setSure(true);
    setBusy(true); setErr('');
    try {
      const r = await api(`/finance/loans/${loanId}/payments`, 'POST', { ...body(), amount: (q.payoffPaise / 100).toFixed(2), mode: f.mode, reference: f.mode === 'cash' ? '' : f.reference, ...personBody(who), ...when.body, requestId: rid.current });
      if (r.asked) { setAsked(true); announceAsked(); return setBusy(false); }
      setDone({ payment: r.payment, client: loan.client, loan: { loanNo: loan.loanNo }, business: ctx.data.settings ? ctx.data.settings.business : '' }); onSaved();
    } catch (x) { setErr(x.message); setSure(false); }
    return setBusy(false);
  };
  const row = (k, v, hint) => <tr><td>{k}{hint && <div className="sub">{hint}</div>}</td><td className="r num">{v}</td></tr>;
  return (
    <form className="fsheet fquick" onSubmit={submit}>
      <div className="fq-head"><div><small>{loan.loanNo} · {loan.client ? loan.client.name : ''}</small><h2>{T('Close Loan Early (Foreclosure)')}</h2></div></div>
      <CollectionDate ctx={ctx} label={T('Closing date')} future value={f.date} min={loan.interestStartDate} onChange={v => set('date')({ target: { value: v } })} when={when} />
      {(approver || cycle) && <div className="frow">
        {approver && <label className="field">{T('Rebate / discount (₹)')}<input type="text" inputMode="decimal" value={f.rebate} onChange={set('rebate')} placeholder="0" /></label>}
        {approver && cycle && <label className="field">{T('Minimum interest days')}<input type="number" min="0" max="30" value={f.minDays} onChange={set('minDays')} placeholder={z ? String(z.minDays) : '0'} /></label>}</div>}
      <details className="fq-tds" open={f.tds !== '' || undefined}><summary>{T('The borrower deducted TDS')}</summary><label className="field"><span>{T('TDS deducted by borrower (₹)')}</span><input type="text" inputMode="decimal" value={f.tds} onChange={set('tds')} placeholder="0" /></label></details>
      {qErr && <div className="alert" role="alert">{qErr}</div>}
      {q && !qErr && <div aria-live="polite"><table className="fmini"><tbody>
        {row(T('Principal still out'), inr(q.principalPaise))}
        {z ? row(T('Interest for {0} days', [z.chargedDays]), inr(q.earlyInterestPaise), z.chargedDays > 0 && `${T('{0} to {1}', [dateText(z.from), dateText(f.date)])}${z.chargedDays > z.days ? ` · ${T('{0} days used, at least {1} charged', [z.days, z.chargedDays])}` : ` · ${T('{0} a day', [inr(z.dailyPaise)])}`}`)
          : row(T('Interest up to the closing date'), inr(q.earlyInterestPaise), q.early && q.early.formula)}
        {q.priorInterestPaise > 0 && row(T('Unpaid interest from before'), inr(q.priorInterestPaise))}
        {q.chargesPaise > 0 && row(T('Charges'), inr(q.chargesPaise))}
        {q.rebatePaise > 0 && row(T('Rebate'), `−${inr(q.rebatePaise)}`)}
        {q.advancePaise > 0 && row(T('Less: already paid ahead'), `−${inr(q.advancePaise)}`)}
        {amountText(f.tds) && Number(amountText(f.tds)) > 0 && row(T('TDS deducted by borrower (clears interest)'), `−₹${amountText(f.tds)}`)}
      </tbody></table>
      <div className="fq-live"><span>{later ? T('To pay on {0}', [dateText(f.date)]) : T('Total to close the loan')}</span><b className="num">{inr(q.payoffPaise)}</b></div></div>}
      {later ? <p className="note">{T('This is an estimate for a later date, if nothing is paid before it. The loan can be closed on that day.')}</p> : ok ? <>
        <fieldset className="fpills"><legend>{T('Paid by')}</legend>{MODES.filter(m => m[0] !== 'other').map(([k, txt]) => <label key={k} className={f.mode === k ? 'on' : ''}><input type="radio" name="fcmode" checked={f.mode === k} onChange={() => setF({ ...f, mode: k })} />{T(txt)}</label>)}</fieldset>
        {f.mode !== 'cash' && <label className="field">{T('Transaction reference')}<input type="text" value={f.reference} onChange={e => setF({ ...f, reference: e.target.value })} placeholder={T('UPI / UTR number')} maxLength={80} /></label>}
        <CollectionPerson L={L} value={who} onChange={setWho} />
      </> : q && !qErr && <p className="note">{T('Nothing is left to receive on this loan. If an advance is held, refund it, then press Close Loan on the loan’s page.')}</p>}
      {sure && ok && <p className="note" role="status"><b>{T('{0} received and the loan closed?', [inr(q.payoffPaise)])}</b> {T('Press once more to save.')}</p>}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri collect" disabled={busy || !ok || later || (when.ask && !when.ready)}>{busy ? T('Saving…') : when.ask ? (sure ? L('Yes, send it', 'ஆம், அனுப்பு') : sendText(L)) : sure ? T('Yes, close the loan') : T('Confirm Foreclosure')}</button>
        {onClose && <button type="button" className="btn fquiet" disabled={busy} onClick={onClose}>{T('Cancel')}</button>}</div>
    </form>
  );
}
