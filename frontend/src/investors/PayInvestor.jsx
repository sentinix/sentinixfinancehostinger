import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { inr, dateText, pct, requestId } from '../finance/fin.js';
import { Loading } from '../finance/ui.jsx';
import { MODES, isDaily } from './text.js';
import { WhyField, alsoInText, toldOwner } from './entries.jsx';

const rupees = p => (p > 0 ? (p / 100).toFixed(2).replace(/\.00$/, '') : '');

// Pay Interest / Return Principal. The interest and the TDS are filled in by the server for the date and the principal typed (GET …/quote), until one of them is typed over.
// edit: a payment being corrected; it opens as it was recorded, and what is owed is worked out as if it were not there.
export default function PayInvestor({ ctx, b, edit, onSaved }) {
  const { L } = ctx, daily = isDaily(b), t = ctx.data.today, rid = useRef(requestId()), seq = useRef(0);
  const [f, setF] = useState(edit ? { date: edit.date, principal: rupees(edit.principalPaise), interest: rupees(edit.interestPaise), tds: rupees(edit.tdsPaise), mode: edit.mode, reference: edit.reference, note: edit.note } : { date: t, principal: '', interest: null, tds: null, mode: 'cash', reference: '', note: '' }), [why, setWhy] = useState(null), [r, setR] = useState(null), [wait, setWait] = useState(true), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(null);
  useEffect(() => {
    const n = ++seq.current, q = new URLSearchParams({ date: f.date, principal: f.principal, ...(edit ? { edit: edit.id } : {}), ...(f.interest === null ? {} : { interest: f.interest }), ...(f.tds === null ? {} : { tds: f.tds }) });
    setWait(true);
    const timer = setTimeout(() => api(`/investors/borrowings/${b.id}/quote?${q}`).then(x => { if (n === seq.current) { setR(x); setErr(''); setWait(false); } }, e => { if (n === seq.current) setErr(e.message); }), r ? 250 : 0);
    return () => clearTimeout(timer);
  }, [b.id, f.date, f.principal, f.interest, f.tds]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const save = async e => {
    e.preventDefault();
    if (busy || wait) return;
    setBusy(true);
    setErr('');
    try { const x = await api(edit ? `/investors/payments/${edit.id}` : `/investors/borrowings/${b.id}/payments`, edit ? 'PUT' : 'POST', { ...(why ? { reason: why } : {}), date: r.date, interest: rupees(r.interestPaise), tds: rupees(r.tdsPaise), principal: rupees(r.principalPaise), mode: f.mode, reference: f.reference, note: f.note, requestId: rid.current }); if (x.asked) { toldOwner(ctx); onSaved(); ctx.closeSheet(); return; } setDone(x); onSaved(); } catch (x) { if (x.data && x.data.code === 'ask_owner' && why === null) setWhy(''); else setErr(x.message); }
    setBusy(false);
  };
  if (done) { const p = done.payment, a = done.borrowing; return (
    <div className="fsheet">
      <div className="fok" role="status"><b>{edit ? L(`Corrected · Voucher ${p.voucherNo}`, `திருத்தப்பட்டது · ${p.voucherNo}`) : L(`Saved · Voucher ${p.voucherNo}`, `சேமிக்கப்பட்டது · ${p.voucherNo}`)}</b><span>{L(`${inr(p.interestPaise - p.tdsPaise + p.principalPaise)} paid to ${p.name}`, `${p.name}-க்கு ${inr(p.interestPaise - p.tdsPaise + p.principalPaise)} கொடுக்கப்பட்டது`)}</span>
        {p.tdsPaise > 0 && <span>{L(`TDS of ${inr(p.tdsPaise)} is now in TDS Payable.`, `TDS ${inr(p.tdsPaise)} TDS பதிவேட்டில் சேர்ந்தது.`)}</span>}
        {done.alsoIn && <span>{alsoInText(L, done.alsoIn)}</span>}
        {a && <span>{a.leftPaise > 0 ? daily ? L(`Principal held: ${inr(a.leftPaise)}. Interest: ${inr(a.payoutPaise)} a day.`, `மீதமுள்ள அசல்: ${inr(a.leftPaise)}. நாள் வட்டி: ${inr(a.payoutPaise)}.`) : L(`Principal held: ${inr(a.leftPaise)}. Full 30-day interest: ${inr(a.fullPaise)}.`, `மீதமுள்ள அசல்: ${inr(a.leftPaise)}. 30 நாள் வட்டி: ${inr(a.fullPaise)}.`) : a.state === 'closed' ? L('Everything is paid. This borrowing is closed.', 'எல்லாம் கொடுத்தாயிற்று. இந்தக் கடன் முடிந்தது.') : L(`Principal is returned. Interest of ${inr(a.duePaise)} is still to pay.`, `அசல் திருப்பியாயிற்று. வட்டி ${inr(a.duePaise)} பாக்கி.`)}</span>}</div>
      <div className="acts"><button type="button" className="btn pri" autoFocus onClick={ctx.closeSheet}>{L('Done', 'முடிந்தது')}</button></div>
    </div>); }
  if (!r) return <div className="fsheet"><h2>{b.name}</h2>{err ? <div className="alert" role="alert">{err}</div> : <Loading />}</div>;
  const s = r.standing, x = r.tds, over = r.interestPaise - r.fillPaise, tdsHint = x.tdsPaise > 0
    ? L(`${inr(x.paidPaise)} of interest was paid to them this tax year. With this payment it is over ${inr(x.limitPaise)}, so ${pct(x.rateBp)} is deducted${x.earlierPaise > 0 ? `, also on ${inr(x.earlierPaise)} paid earlier` : ''}.`, `இந்த ஆண்டு வட்டி ${inr(x.limitPaise)} தாண்டுவதால் ${pct(x.rateBp)} பிடிக்கப்படும்${x.earlierPaise > 0 ? `; முன்பு தந்த ${inr(x.earlierPaise)}-க்கும் சேர்த்து` : ''}.`)
    : L(`Not needed until the interest paid to them crosses ${inr(x.limitPaise)} in the tax year (${inr(x.paidPaise)} so far).`, `ஆண்டு வட்டி ${inr(x.limitPaise)} தாண்டும் வரை தேவையில்லை (இதுவரை ${inr(x.paidPaise)}).`);
  return (
    <form className="fsheet fquick" onSubmit={save}>
      <div className="fq-head"><div><small>{edit ? L(`Edit payment ${edit.voucherNo}`, `${edit.voucherNo} திருத்து`) : L('Money Out', 'செலவு')} · {b.no}</small><h2>{b.name}</h2></div></div>
      <div className="iv-owed"><div><span>{L('Principal held', 'மீதமுள்ள அசல்')}</span><b className="num">{inr(s.leftPaise)}</b></div>
        <div><span>{L('Interest to pay now', 'இப்போது தர வேண்டிய வட்டி')}</span><b className={'num' + (s.state === 'late' ? ' neg' : '')}>{inr(s.duePaise)}</b></div>
        {daily && s.state !== 'ok' && s.dueSince && <div><small>{s.dueSince < r.date ? L(`Unpaid from ${dateText(s.dueSince)}`, `${dateText(s.dueSince)} முதல் பாக்கி`) : L(`For ${dateText(s.dueSince)}`, `${dateText(s.dueSince)} வட்டி`)}</small></div>}
        {s.next && daily && <div><small>{L(`Next interest, due ${dateText(s.next.to)}`, `அடுத்த வட்டி, ${dateText(s.next.to)}`)}</small><small className="num">{inr(s.next.amountPaise)}</small></div>}
        {s.next && !daily && <div><small>{L(`Cycle ${dateText(s.next.from)} to ${dateText(s.next.to)}: ${s.runningDays} of 30 days`, `சுழற்சி ${dateText(s.next.from)} முதல் ${dateText(s.next.to)}: 30-இல் ${s.runningDays} நாள்`)}</small><small className="num">{inr(s.runningPaise)}</small></div>}</div>
      {edit && r.deposited && <p className="iv-warn">{L(`The TDS of this payment was deposited on ${dateText(r.deposited)}. Its date, interest and TDS can be changed only after its challan is undone in the TDS register.`, `இதன் TDS ${dateText(r.deposited)} அன்று செலுத்தப்பட்டது. தேதி, வட்டி, TDS மாற்ற முதலில் TDS பதிவேட்டில் சலானை ரத்து செய்யவும்.`)}</p>}
      {edit && r.alsoIn && <p className="iv-warn">{alsoInText(L, r.alsoIn)}</p>}
      <label className="field">{L('Date paid', 'கொடுத்த தேதி')}<input type="date" value={f.date} min={b.startDate} max={t} onChange={set('date')} required /></label>
      <label className="field"><span><b>{L('1. Gross interest (₹)', '1. மொத்த வட்டி (₹)')}</b></span><input className="big" type="text" inputMode="decimal" value={f.interest === null ? rupees(r.interestPaise) : f.interest} onChange={set('interest')} placeholder="0" />
        <small>{over > 0 ? L(`${inr(over)} more than what is owed: it counts as paid ahead.`, `${inr(over)} கூடுதல்: முன்பணமாகச் சேரும்.`) : s.duePaise > 0 || r.after.leftPaise <= 0 ? L('Before TDS.', 'TDS-க்கு முன்.') : r.interestPaise > 0 && s.next ? L(`Nothing is owed yet. This is the interest due on ${dateText(s.next.to)}.`, `இன்னும் பாக்கி இல்லை. இது ${dateText(s.next.to)} அன்று தர வேண்டிய வட்டி.`) : L('Nothing is owed yet.', 'இன்னும் பாக்கி இல்லை.')}</small></label>
      <label className="field"><span><b>{L('2. TDS deducted (10%)', '2. பிடிக்கும் TDS (10%)')}</b></span><input type="text" inputMode="decimal" value={f.tds === null ? rupees(r.tdsPaise) : f.tds} onChange={set('tds')} placeholder="0" /><small>{tdsHint}</small>
        {f.tds !== null && r.tdsPaise !== x.tdsPaise && <button type="button" className="iv-link" onClick={() => setF({ ...f, tds: null })}>{L(`Use the suggested ${inr(x.tdsPaise)}`, `பரிந்துரைத்த ${inr(x.tdsPaise)} பயன்படுத்து`)}</button>}
        {x.tdsPaise > 0 && !b.pan && <small className="iv-warn">{L('No PAN is recorded. The law asks for 20% without a PAN.', 'PAN இல்லை. PAN இல்லாமல் 20% பிடிக்க வேண்டும்.')}{' '}<button type="button" className="iv-link" onClick={() => setF({ ...f, tds: rupees(Math.round(x.grossPaise / 500) * 100) })}>{L('Use 20%', '20% பயன்படுத்து')}</button></small>}
        {x.tdsPaise > 0 && b.senior && <small>{L('Senior citizen: type 0 if they gave you Form 121 (earlier 15H), so no TDS is due.', 'மூத்த குடிமகன்: படிவம் 121 (முன்பு 15H) தந்திருந்தால் 0 என இடவும்.')}</small>}</label>
      {s.leftPaise > 0 && <label className="field"><span><b>{L('3. Principal returned (₹)', '3. திருப்பும் அசல் (₹)')}</b>{' '}{L('Optional', 'விருப்பம்')}</span><input type="text" inputMode="decimal" value={f.principal} onChange={set('principal')} placeholder="0" />
        {r.principalPaise < s.leftPaise ? <button type="button" className="iv-link" onClick={() => setF({ ...f, principal: rupees(s.leftPaise), interest: null, tds: null })}>{L(`Return all ${inr(s.leftPaise)} with interest before this date`, `முழு அசல் ${inr(s.leftPaise)}, இந்த தேதிக்கு முன்வரை வட்டியுடன் திருப்பு`)}</button> : null}
        {r.principalPaise > 0 && r.split && r.after.leftPaise > 0 && <small>{r.split.again ? L(`With this, the interest due on ${dateText(r.split.to)} is ${inr(r.split.amountPaise)}.`, `இதனுடன் ${dateText(r.split.to)} அன்று தர வேண்டிய வட்டி ${inr(r.split.amountPaise)}.`) : L(`This cycle: ${r.split.before} days on ${inr(s.leftPaise)}, then ${r.split.after} days on ${inr(r.after.leftPaise)} from ${dateText(r.date)}. Interest due on ${dateText(r.split.to)}: ${inr(r.split.amountPaise)}.`, `இந்தச் சுழற்சி: ${r.split.before} நாள் ${inr(s.leftPaise)}-க்கு, ${dateText(r.date)} முதல் ${r.split.after} நாள் ${inr(r.after.leftPaise)}-க்கு. ${dateText(r.split.to)} அன்று தர வேண்டிய வட்டி: ${inr(r.split.amountPaise)}.`)}</small>}
        {r.principalPaise > 0 && <small>{r.after.leftPaise > 0 ? daily ? L(`Principal drops to ${inr(r.after.leftPaise)}. Interest is then ${inr(r.after.payoutPaise)} a day.`, `அசல் ${inr(r.after.leftPaise)} ஆகும். நாள் வட்டி ${inr(r.after.payoutPaise)}.`) : L(`Principal drops to ${inr(r.after.leftPaise)}. A full 30 days is then ${inr(r.after.fullPaise)}.`, `அசல் ${inr(r.after.leftPaise)} ஆகும். 30 நாள் வட்டி ${inr(r.after.fullPaise)}.`) : L('This returns all the principal.', 'முழு அசலும் திரும்பும்.')}</small>}</label>}
      <fieldset className="fpills"><legend>{L('Paid from', 'எதிலிருந்து')}</legend>{MODES(L).map(([k, txt]) => <label key={k} className={f.mode === k ? 'on' : ''}><input type="radio" name="iv-from" checked={f.mode === k} onChange={() => setF({ ...f, mode: k })} />{txt}</label>)}</fieldset>
      {f.mode === 'bank' && <label className="field">{L('Reference (optional)', 'குறிப்பு எண் (விருப்பம்)')}<input type="text" value={f.reference} onChange={set('reference')} maxLength={80} placeholder="UTR / UPI" /></label>}
      <label className="field">{L('Remarks (optional)', 'குறிப்பு (விருப்பம்)')}<input type="text" value={f.note} onChange={set('note')} maxLength={200} /></label>
      <div className="iv-pay" aria-live="polite"><div><span>{L('Gross interest', 'மொத்த வட்டி')}</span><span className="num">{inr(r.interestPaise)}</span></div>{r.tdsPaise > 0 && <div><span>{L('Less TDS, kept to deposit', 'கழிக்க TDS')}</span><span className="num">− {inr(r.tdsPaise)}</span></div>}{r.principalPaise > 0 && <div><span>{L('Principal returned', 'திருப்பும் அசல்')}</span><span className="num">{inr(r.principalPaise)}</span></div>}
        <div className="sum"><span>{L('Investor gets', 'முதலீட்டாளர் பெறுவது')}</span><span className="num">{inr(r.payPaise)}</span></div></div>
      {why !== null && <WhyField L={L} value={why} onChange={e => setWhy(e.target.value)} />}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy || wait || !(r.interestPaise + r.principalPaise)}>{busy ? L('Saving…', 'சேமிக்கிறது…') : why !== null ? L('Send to the Owner', 'உரிமையாளருக்கு அனுப்பு') : edit ? L(`Save correction: ${inr(r.payPaise)}`, `திருத்தத்தைச் சேமி: ${inr(r.payPaise)}`) : L(`Save payment of ${inr(r.payPaise)}`, `${inr(r.payPaise)} கொடுத்ததைச் சேமி`)}</button><button type="button" className="btn fquiet" disabled={busy} onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}
