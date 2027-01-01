import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import CollectionPerson, { ME, NotPaidForm, PaidSwitch, personBody } from '../components/CollectionPerson.jsx';
import { api } from '../api/client.js';
import { inr, dateText, finPath, MODES, toPaise, matches, requestId } from './fin.js';
import { useLoad, Loading, ErrorBox, Empty } from './ui.jsx';
import { T } from './i18n.js';
import { Asked, CollectionDate, announceAsked, askedText, sendText, usePastDate } from './PastDate.jsx';
import Foreclose from './Foreclose.jsx';

const rupees = p => (p > 0 ? (p / 100).toFixed(2).replace(/\.00$/, '') : '');

// Collect from the Finance overview: the date (today), the interest filled in, the principal optional, how it was paid, save. rows: the running loans (GET /finance/home); loanId: the
// borrower whose Collect was pressed, or '' to choose one first. The Collections screen keeps every other choice (a full settlement, a split by hand).
export default function QuickCollect({ ctx, rows, loanId: first = '', onSaved }) {
  const [loanId, setLoanId] = useState(first), [q, setQ] = useState('');
  if (loanId) return <CollectForm key={loanId} ctx={ctx} loanId={loanId} onSaved={onSaved} back={first ? null : () => setLoanId('')} />;
  const list = rows.filter(r => matches({ ...r.client, loanNo: r.loanNo }, q, ['name', 'shopNo', 'phone', 'loanNo'])).slice(0, 30);
  return (
    <div className="fsheet">
      <h2>{T('Who is paying?')}</h2>
      <input type="search" className="fsearch" autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder={T('Search borrower name or loan number')} aria-label={T('Search borrower name or loan number')} />
      {!list.length ? <Empty title={q ? T('No borrower matches.') : T('No running loans.')} /> : <div className="fpicklist">{list.map(r => <button key={r.loanId} type="button" onClick={() => setLoanId(r.loanId)}>
        <span><b>{r.client ? r.client.name : ''}</b><small>{r.loanNo} · {T('Principal')}{' '}{inr(r.principalOutPaise)}</small></span>
        <span className="r"><b className={r.state === 'overdue' ? 'neg' : ''}>{inr(r.duePaise || r.nextDuePaise)}</b><small>{r.duePaise ? T('to pay now') : T('due {0}', [dateText(r.dueDate)])}</small></span></button>)}</div>}
      <div className="acts"><button type="button" className="btn fquiet" onClick={ctx.closeSheet}>{T('Cancel')}</button></div>
    </div>
  );
}

function CollectForm({ ctx, loanId, onSaved, back }) {
  const { data, error, reload } = useLoad(() => api(`/finance/loans/${loanId}`), [loanId]), t = ctx.data.today;
  const [f, setF] = useState(null), [prev, setPrev] = useState(null), [pErr, setPErr] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [done, setDone] = useState(null), [who, setWho] = useState(ME), [notPaid, setNotPaid] = useState(false), [closing, setClosing] = useState(false), [date, setDate] = useState(t), [typed, setTyped] = useState(false), [asked, setAsked] = useState(false), { L } = ctx, when = usePastDate(ctx, date);   // typed: the interest was changed by hand, so it is no longer filled in
  const rid = useRef(requestId()), seq = useRef(0), loan = data && data.loan, b = loan && loan.balances;
  // What is owed now; when nothing is, the interest of the next due date less what was already paid ahead for it.
  const ahead = b && b.interestPendingPaise <= 0, next = loan && loan.nextDue;
  useEffect(() => { if (loan && !f) setF({ interest: rupees(ahead ? Math.max(0, (next ? next.estimatePaise : 0) - b.advancePaise) : b.interestPendingPaise), principal: '', charges: rupees(b.chargesPendingPaise), tds: '', mode: 'cash', reference: '' }); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const part = k => (!f || String(f[k]).trim() === '' ? 0 : toPaise(f[k]));   // null: not an amount
  const i = part('interest'), p = part('principal'), c = part('charges'), cut = part('tds'), bad = [i, p, c, cut].includes(null), total = bad ? 0 : i + p + c;
  // Interest above what is owed is not sent as interest: the server keeps the rest of the amount as an advance for the next interest.
  const body = () => ({ type: 'manual', amount: rupees(total), tds: rupees(cut), interest: rupees(Math.min(i, Math.max(0, b.interestPendingPaise - cut))), principal: rupees(p), charges: rupees(c), date, mode: f.mode, reference: f.mode === 'cash' ? '' : f.reference });
  const given = loan && loan.disbursement ? loan.disbursement.date : '', badDate = !date || date > t || (!!given && date < given);
  const whole = !!b && !bad && p > 0 && p >= b.principalOutPaise;   // all of the principal: a full settlement also takes the interest up to today and closes the loan
  useEffect(() => {
    const n = ++seq.current;
    setPrev(null); setPErr('');
    if (!f || !total || whole || badDate) return undefined;
    const timer = setTimeout(() => api(`/finance/loans/${loanId}/allocate`, 'POST', body()).then(r => { if (n !== seq.current) return; setPrev(r);
      // Principal coming back lowers the interest from the collection date: an interest not typed by hand follows it.
      if (!typed && r.returned && i + cut !== r.returned.fillPaise && r.returned.fillPaise >= cut) setF(x => ({ ...x, interest: rupees(r.returned.fillPaise - cut) })); }, e => n === seq.current && setPErr(e.message)), 250);
    return () => clearTimeout(timer);
  }, [f && f.interest, f && f.principal, f && f.charges, f && f.tds, date]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error && !data) return <div className="fsheet"><ErrorBox error={error} retry={reload} /><div className="acts"><button type="button" className="btn" onClick={ctx.closeSheet}>{T('Close')}</button></div></div>;
  if (!f) return <Loading />;
  const who0 = loan.client ? loan.client.name : '', set = k => e => { setErr(''); if (k === 'interest') setTyped(true); setF({ ...f, [k]: e.target.value }); };
  const save = async e => {
    e.preventDefault();
    if (busy || !total || whole || pErr || badDate || !when.ready) return;
    setBusy(true); setErr('');
    try { const r = await api(`/finance/loans/${loanId}/payments`, 'POST', { ...body(), ...personBody(who), ...when.body, requestId: rid.current }); if (r.asked) { setAsked(true); announceAsked(); } else { setDone(r.payment); onSaved(); } } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const remark = async b => { setBusy(true); setErr(''); try { const r = await api(`/finance/loans/${loanId}/followups`, 'POST', { ...b, ...when.body, date, notPaid: true }); if (r.asked) announceAsked(); ctx.toast(r.asked ? askedText(L, date) : L('Remark saved', 'குறிப்பு சேமிக்கப்பட்டது')); onSaved(); ctx.closeSheet(); } catch (x) { setErr(x.message); setBusy(false); } };
  if (asked) return <Asked ctx={ctx} date={date} onDone={ctx.closeSheet} />;
  if (done) return (
    <div className="fsheet">
      <div className="fok" role="status"><b>{T('Saved · Receipt {0}', [done.receiptNo])}</b><span>{T('{0} from {1} on {2}', [inr(done.amountPaise), who0, dateText(done.date)])} · {[done.interestPaise > 0 && `${T('interest')} ${inr(done.interestPaise)}`, done.principalPaise > 0 && `${T('principal')} ${inr(done.principalPaise)}`,
        done.chargesPaise > 0 && `${T('charges')} ${inr(done.chargesPaise)}`, done.advancePaise > 0 && `${T('paid ahead')} ${inr(done.advancePaise)}`].filter(Boolean).join(', ')}</span></div>
      <div className="acts"><button type="button" className="btn pri" autoFocus onClick={ctx.closeSheet}>{T('Done')}</button><Link className="btn" to={finPath.receipt(done.id)} onClick={ctx.closeSheet}>{T('Print Receipt')}</Link></div>
    </div>
  );
  const back0 = prev && prev.returned, owed = back0 ? back0.owedPaise : b.interestPendingPaise, due = back0 && back0.next;   // owed: the interest, once the principal typed counts from its date
  // TDS typed: the interest box becomes the money received, so the two together stay what is owed. It is left alone once changed by hand.
  const setTds = e => { const was = cut, v = e.target.value, now = String(v).trim() === '' ? 0 : toPaise(v); setErr(''); setF({ ...f, tds: v, ...(now !== null && was !== null && i !== null && i + was === owed && now <= owed ? { interest: rupees(owed - now) } : {}) }); };
  const after = prev && prev.after, adv = prev ? prev.allocation.advancePaise : 0, od = loan.overdue, settle = data.settlement;
  const head = <div className="fq-head"><div><small>{T('Collect')} · {loan.loanNo}</small><h2>{who0}</h2></div>{back && <button type="button" className="btn sm fquiet" onClick={back}>{T('Change borrower')}</button>}</div>, paid = <><PaidSwitch L={L} notPaid={notPaid} onChange={v => { setErr(''); setNotPaid(v); }} /><CollectionDate ctx={ctx} value={date} onChange={v => { setErr(''); setDate(v); }} min={given} when={when} />
    {badDate && <div className="alert" role="alert">{given && date && date < given ? L(`The money was given on ${dateText(given)}: choose that day or later.`, `பணம் ${dateText(given)} அன்று கொடுக்கப்பட்டது: அந்த நாள் அல்லது பிறகு உள்ள தேதியைத் தேர்ந்தெடுக்கவும்.`) : L('Choose a date up to today.', 'இன்று வரையிலான தேதியைத் தேர்ந்தெடுக்கவும்.')}</div>}</>;
  if (closing) return <Foreclose ctx={ctx} loanId={loan.id} date={badDate ? t : date} onSaved={onSaved} onClose={ctx.closeSheet} />;
  if (notPaid) return <div className="fsheet fquick">{head}{paid}{err && <div className="alert" role="alert">{err}</div>}<NotPaidForm L={L} who={who} onWho={setWho} busy={busy} today={t} blocked={badDate || !when.ready} saveText={when.ask ? sendText(L) : ''} onSave={remark} onCancel={ctx.closeSheet} /></div>;
  return (
    <form className="fsheet fquick" onSubmit={save}>
      {head}{paid}
      <div className="fconfirm fq-line"><span>{T('Principal Still Out')}</span><b className="num">{inr(b.principalOutPaise)}</b></div>
      <label className="field"><span><b>{T('1. Interest received (₹)')}</b></span><input className="big" type="text" inputMode="decimal" value={f.interest} onChange={set('interest')} placeholder="0" />
        <small>{!ahead ? T(od.overduePaise > 0 ? '{0} is owed, {1} days late' : '{0} is owed now', [inr(Math.max(0, owed)), od.daysOverdue]) : b.advancePaise > 0 ? T('Nothing is owed now. {0} is already paid ahead.', [inr(b.advancePaise)]) : next ? T('Nothing is owed yet. This is the interest due on {0}.', [dateText(next.dueDate)]) : T('Nothing is owed now.')}</small></label>
      {!ahead && <details className="fq-tds" open={f.tds !== '' || undefined}><summary>{T('The borrower deducted TDS')}</summary><label className="field"><span>{T('TDS deducted by borrower (₹)')}</span><input type="text" inputMode="decimal" value={f.tds} onChange={setTds} placeholder="0" /><small>{T('It clears the same interest, and goes to the TDS list to approve. It is not money received.')}</small></label></details>}
      {b.chargesPendingPaise > 0 && <label className="field"><span><b>{T('Charges received (₹)')}</b></span><input type="text" inputMode="decimal" value={f.charges} onChange={set('charges')} placeholder="0" /></label>}
      <label className="field"><span><b>{T('2. Principal returned (₹)')}</b>{' '}{T('Optional')}</span><input type="text" inputMode="decimal" value={f.principal} onChange={set('principal')} placeholder="0" />
        {od.principalOverduePaise > 0 && <small className="neg">{T('The end date was {0}: the principal is to come back.', [dateText(loan.maturityDate)])}</small>}</label>
      {whole ? <div className="note">{p > b.principalOutPaise ? T('Only {0} of principal is still out.', [inr(b.principalOutPaise)]) : <>{T('All the principal is coming back: use a full settlement. It adds the interest up to today and closes the loan.')}{date === t && settle && !settle.error ? ' ' + T('To pay today: {0}.', [inr(settle.payoffPaise)]) : ''}{' '}<button type="button" className="btn sm" onClick={() => setClosing(true)}>{T('Close Early')}</button></>}</div>
        : after && (p > 0 || adv > 0) && <div className="fok" role="status">
          {p > 0 && <span>{T('Principal drops to {0}.', [inr(after.principalOutPaise)])}{' '}{loan.method === 'flat' ? T('Interest stays {0} a month: this loan charges on the original amount.', [inr(after.monthlyInterestPaise)])
            : loan.method === 'cycle30' ? T('The interest becomes {0} for every 30 days.', [inr(after.monthlyInterestPaise)]) : next && loan.method === 'reducing' ? T('From {0} the interest is {1} a month.', [dateText(next.dueDate), inr(after.monthlyInterestPaise)]) : T('The interest becomes about {0} a month.', [inr(after.monthlyInterestPaise)])}</span>}
          {p > 0 && back0 && back0.recalcPaise < 0 && <span>{L(`Interest already charged comes down by ${inr(-back0.recalcPaise)}, because the principal counts from ${dateText(date)}.`, `அசல் ${dateText(date)} முதல் குறைவதால், ஏற்கனவே சேர்த்த வட்டி ${inr(-back0.recalcPaise)} குறைகிறது.`)}</span>}
          {p > 0 && due && ['cycle30', 'daily'].includes(loan.method) && <span>{L(`Next interest, due ${dateText(due.dueDate)}: ${inr(due.estimatePaise)}.`, `அடுத்த வட்டி, ${dateText(due.dueDate)} அன்று: ${inr(due.estimatePaise)}.`)}<small className="fq-sum">{due.formula}</small></span>}
          {adv > 0 && <span>{T('{0} is paid ahead: it is kept for the next interest.', [inr(adv)])}</span>}</div>}
      <fieldset className="fpills"><legend>{T('3. Paid by')}</legend>{MODES.filter(m => m[0] !== 'other').map(([k, txt]) => <label key={k} className={f.mode === k ? 'on' : ''}><input type="radio" name="qmode" checked={f.mode === k} onChange={() => setF({ ...f, mode: k })} />{T(txt)}</label>)}</fieldset>
      {f.mode !== 'cash' && <label className="field">{T('Transaction reference')}<input type="text" value={f.reference} onChange={set('reference')} placeholder={T('UPI / UTR number')} maxLength={80} /></label>}
      <CollectionPerson L={L} value={who} onChange={setWho} />
      {(err || pErr || bad) && <div className="alert" role="alert">{err || pErr || T('Enter the amounts in rupees.')}</div>}
      <div className="acts"><button className="btn pri collect" disabled={busy || !total || whole || !!pErr || badDate || !when.ready}>{busy ? T('Saving…') : when.ask ? sendText(L) : T('Save Receipt ({0})', [inr(total)])}</button><button type="button" className="btn fquiet" disabled={busy} onClick={ctx.closeSheet}>{T('Cancel')}</button></div>
      <button type="button" className="btn sm fquiet" onClick={() => setClosing(true)}>{T('Close Loan Early (Foreclosure)')}</button>
      <Link className="fq-more" to={finPath.collect(loan.clientId, loan.id)} onClick={ctx.closeSheet}>{L('Split by hand or add remarks ›', 'கையால் பிரிக்க அல்லது குறிப்பு சேர்க்க ›')}</Link>
    </form>
  );
}
