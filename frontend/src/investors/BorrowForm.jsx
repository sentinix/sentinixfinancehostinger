import React, { useRef, useState } from 'react';
import { api } from '../api/client.js';
import { dateText, inr, toPaise, requestId } from '../finance/fin.js';
import { MODES, SCHEDULE, SECURITY } from './text.js';
import { WhyField, toldOwner } from './entries.jsx';

const DAY = 864e5, plusDays = (d, n) => (d ? new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10) : '');
// The 30-day rate in hundredths of a percent. A rate for a day may have 3 decimals.
const rateBpOf = (v, unit) => { if (unit !== 'day') return toPaise(v); const s = v.trim(); return /^(\d+\.?\d{0,3}|\.\d{1,3})$/.test(s) ? Math.round(Number(s) * 1000) * 3 : null; };
// + Record Investor Borrowing (Money In). edit: a borrowing being corrected. starts: the days a new rate or schedule may count from.
const plain = n => String(Number(n.toFixed(3)));
export default function BorrowForm({ ctx, edit, starts, onSaved }) {
  const { L } = ctx, t = ctx.data.today, rid = useRef(requestId()), e0 = edit || {}, had = (edit && edit.coming) || e0, [why, setWhy] = useState(null);
  const [f, setF] = useState({ name: e0.name || '', phone: e0.phone || '', pan: e0.pan || '', senior: !!e0.senior, amount: edit ? plain(e0.principalPaise / 100) : '', rate: edit ? plain(had.rateBp / (had.rateUnit === 'day' ? 3000 : 100)) : '', payoutFrequency: had.payoutFrequency || 'MONTHLY_30D', rateUnit: had.rateUnit || 'month', startDate: e0.startDate || t, mode: e0.mode || 'cash', reference: e0.reference || '', termsFrom: starts ? starts.suggested : '', security: e0.security ? e0.security.kind : 'note', securityDetails: e0.security ? e0.security.details : '', note: e0.note || '' });
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), set = k => e => { setErr(''); setF({ ...f, [k]: e.target.value }); };
  // A preview; the server works out the interest itself.
  const daily = f.payoutFrequency === 'DAILY', perDay = daily && f.rateUnit === 'day', typed = toPaise(f.amount), amount = typed && edit ? Math.max(0, typed - e0.principalReturnedPaise) : typed, rate = rateBpOf(f.rate, perDay ? 'day' : 'month'), month = amount && rate ? Math.round((amount * rate) / 1000000) * 100 : 0, day = amount && rate ? Math.round((amount * rate) / 300000) : 0;
  const changed = !!edit && (rate !== had.rateBp || f.payoutFrequency !== had.payoutFrequency || (perDay ? 'day' : 'month') !== had.rateUnit), whole = f.termsFrom === e0.startDate;
  const first = dateText(plusDays(f.startDate, daily ? 1 : 29));
  const save = async e => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try {
      if (edit) { const r = await api(`/investors/borrowings/${edit.id}`, 'PUT', { ...f, ...(why ? { reason: why } : {}) }); if (r.asked) toldOwner(ctx); else ctx.toast(r.borrowing.duePaise > 0 ? L(`Saved. Interest to pay now: ${inr(r.borrowing.duePaise)}`, `சேமிக்கப்பட்டது. இப்போது தர வேண்டிய வட்டி: ${inr(r.borrowing.duePaise)}`) : L('Saved', 'சேமிக்கப்பட்டது')); }
      else { const r = await api('/investors/borrowings', 'POST', { ...f, requestId: rid.current }); ctx.toast(L(`${inr(r.borrowing.principalPaise)} from ${r.borrowing.name} recorded · ${r.borrowing.no}`, `${r.borrowing.name} · ${inr(r.borrowing.principalPaise)} பதிவானது · ${r.borrowing.no}`)); }
      onSaved(); ctx.closeSheet();
    } catch (x) { if (x.data && x.data.code === 'ask_owner' && why === null) setWhy(''); else setErr(x.message); setBusy(false); }
  };
  const pills = (legend, list, k) => <fieldset className="fpills"><legend>{legend}</legend>{list.map(([v, txt]) => <label key={v} className={f[k] === v ? 'on' : ''}><input type="radio" name={'iv-' + k} checked={f[k] === v} onChange={() => setF({ ...f, [k]: v })} />{txt}</label>)}</fieldset>;
  return (
    <form className="fsheet fquick" onSubmit={save}>
      <div className="fq-head"><div><small>{edit ? edit.no : L('Money In', 'வரவு')}</small><h2>{edit ? L('Edit investor details', 'முதலீட்டாளர் விவரம் திருத்து') : L('Record Investor Borrowing', 'முதலீட்டாளர் பணம் பதிவு')}</h2></div></div>
      <label className="field">{L('Investor name', 'முதலீட்டாளர் பெயர்')}<input type="text" value={f.name} onChange={set('name')} maxLength={80} required autoFocus /></label>
      <div className="frow"><label className="field">{L('Phone', 'தொலைபேசி')}<input type="tel" inputMode="numeric" value={f.phone} onChange={set('phone')} maxLength={16} placeholder={L('10 digits', '10 இலக்கம்')} /></label>
        <label className="field">PAN<input type="text" value={f.pan} onChange={e => { setErr(''); setF({ ...f, pan: e.target.value.toUpperCase() }); }} maxLength={10} placeholder="ABCDE1234F" autoCapitalize="characters" /></label></div>
      <label className="iv-check"><input type="checkbox" checked={f.senior} onChange={e => setF({ ...f, senior: e.target.checked })} />{L('Senior citizen (60 or older)', 'மூத்த குடிமகன் (60 வயது அல்லது மேல்)')}</label>
      <>
        {pills(L('Payout schedule', 'வட்டி தரும் முறை'), SCHEDULE(L), 'payoutFrequency')}
        {daily && pills(L('The rate is', 'வட்டி விகிதம்'), [['month', L('% per month (30 days)', 'மாதத்துக்கு % (30 நாள்)')], ['day', L('% per day', 'நாளுக்கு %')]], 'rateUnit')}
        <div className="frow"><label className="field">{L('Amount borrowed (₹)', 'வாங்கிய தொகை (₹)')}<input className="big" type="text" inputMode="decimal" value={f.amount} onChange={set('amount')} placeholder={L('e.g. 500000', 'எ.கா. 500000')} required /></label>
          <label className="field">{perDay ? L('Rate (% per day)', 'வட்டி (நாளுக்கு %)') : L('Rate (% per 30 days)', 'வட்டி (30 நாளுக்கு %)')}<input className="big" type="text" inputMode="decimal" value={f.rate} onChange={set('rate')} placeholder={perDay ? L('e.g. 0.05', 'எ.கா. 0.05') : L('e.g. 1.5', 'எ.கா. 1.5')} required /></label></div>
        <div className="fq-live" aria-live="polite"><span>{L('You pay the investor', 'முதலீட்டாளருக்குத் தருவது')}{edit && e0.principalReturnedPaise > 0 && <small>{L(`on ${inr(amount)} still held`, `மீதமுள்ள அசல் ${inr(amount)}-க்கு`)}</small>}{!edit && f.startDate && <small>{L(`First interest due ${first}`, `முதல் வட்டி ${first}`)}{daily && month > 0 && L(` · ${inr(month)} in 30 days`, ` · 30 நாளில் ${inr(month)}`)}</small>}</span>
          <b className="num">{!month && !day ? '–' : daily ? L(`${inr(day)} / day`, `${inr(day)} / நாள்`) : L(`${inr(month)} every 30 days`, `30 நாளுக்கு ${inr(month)}`)}</b></div>
        {changed && starts && <div className="iv-from">{starts.any
          ? <label className="field">{L('The new rate or schedule counts from', 'புதிய வட்டி / முறை எந்த நாளிலிருந்து')}<span className="iv-row"><input type="date" value={f.termsFrom} min={e0.startDate} max={starts.to} onChange={set('termsFrom')} required /><button type="button" className="iv-link" onClick={() => setF({ ...f, termsFrom: e0.startDate })}>{L('From the start', 'தொடக்கத்திலிருந்து')}</button></span></label>
          : <label className="field">{L('The new rate or schedule counts from', 'புதிய வட்டி / முறை எந்த நாளிலிருந்து')}<select value={f.termsFrom} onChange={set('termsFrom')}>{starts.days.map((d, i) => <option key={d} value={d}>{i ? L(`${dateText(d)}, a 30-day cycle begins`, `${dateText(d)}, 30 நாள் சுழற்சி தொடக்கம்`) : L(`${dateText(d)}, from the start`, `${dateText(d)}, தொடக்கத்திலிருந்து`)}</option>)}</select></label>}
          <small className={whole && e0.interestPaidPaise > 0 ? 'iv-warn' : ''}>{whole ? L('All the interest is worked out again at the new rate. What was already paid is kept and set against it.', 'முழு வட்டியும் புதிய விகிதத்தில் மீண்டும் கணக்கிடப்படும். ஏற்கனவே தந்தது அதில் கழியும்.') : L('Interest before this day stays as it was.', 'இந்த நாளுக்கு முந்தைய வட்டி மாறாது.')}</small></div>}
        <label className="field">{L('Start date', 'தொடக்க தேதி')}<input type="date" value={f.startDate} max={t} onChange={set('startDate')} required /></label>
        {pills(L('Received by', 'பெற்ற முறை'), MODES(L), 'mode')}
        {f.mode === 'bank' && <label className="field">{L('Reference (optional)', 'குறிப்பு எண் (விருப்பம்)')}<input type="text" value={f.reference} onChange={set('reference')} maxLength={80} placeholder="UTR / UPI" /></label>}
      </>
      {pills(L('Security given to the investor', 'முதலீட்டாளருக்குக் கொடுத்த பிணை'), SECURITY(L), 'security')}
      {f.security !== 'none' && <label className="field">{L('Note / cheque details', 'பத்திரம் / காசோலை விவரம்')}<input type="text" value={f.securityDetails} onChange={set('securityDetails')} maxLength={200} placeholder={L('e.g. Cheque 004512, SBI', 'எ.கா. காசோலை 004512, SBI')} /></label>}
      <label className="field">{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input type="text" value={f.note} onChange={set('note')} maxLength={200} /></label>
      {why !== null && <WhyField L={L} value={why} onChange={e => setWhy(e.target.value)} />}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : why !== null ? L('Send to the Owner', 'உரிமையாளருக்கு அனுப்பு') : edit ? L('Save', 'சேமி') : amount ? L(`Record ${inr(amount)} received`, `${inr(amount)} வரவு பதிவு செய்`) : L('Record money received', 'வரவு பதிவு செய்')}</button><button type="button" className="btn fquiet" disabled={busy} onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}
