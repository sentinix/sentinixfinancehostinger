import React, { useRef, useState } from 'react';
import { api } from '../api/client.js';
import { inr, toPaise, requestId } from '../finance/fin.js';
import { MODES, SECURITY } from './text.js';

// + Record Investor Borrowing (Money In). edit: a borrowing whose investor details and security are corrected; its amount, rate and date stay as recorded.
export default function BorrowForm({ ctx, edit, onSaved }) {
  const { L } = ctx, t = ctx.data.today, rid = useRef(requestId()), e0 = edit || {};
  const [f, setF] = useState({ name: e0.name || '', phone: e0.phone || '', pan: e0.pan || '', senior: !!e0.senior, amount: '', rate: '', startDate: t, mode: 'cash', reference: '', security: e0.security ? e0.security.kind : 'note', securityDetails: e0.security ? e0.security.details : '', note: e0.note || '' });
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), set = k => e => { setErr(''); setF({ ...f, [k]: e.target.value }); };
  const amount = toPaise(f.amount), rate = toPaise(f.rate), monthly = amount && rate ? Math.round((amount * rate) / 1000000) * 100 : 0;   // a preview; the server works out the interest itself
  const save = async e => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try {
      if (edit) { await api(`/investors/borrowings/${edit.id}`, 'PUT', f); ctx.toast(L('Saved', 'சேமிக்கப்பட்டது')); }
      else { const r = await api('/investors/borrowings', 'POST', { ...f, requestId: rid.current }); ctx.toast(L(`${inr(r.borrowing.principalPaise)} from ${r.borrowing.name} recorded · ${r.borrowing.no}`, `${r.borrowing.name} · ${inr(r.borrowing.principalPaise)} பதிவானது · ${r.borrowing.no}`)); }
      onSaved(); ctx.closeSheet();
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  const pills = (legend, list, k) => <fieldset className="fpills"><legend>{legend}</legend>{list.map(([v, txt]) => <label key={v} className={f[k] === v ? 'on' : ''}><input type="radio" name={'iv-' + k} checked={f[k] === v} onChange={() => setF({ ...f, [k]: v })} />{txt}</label>)}</fieldset>;
  return (
    <form className="fsheet fquick" onSubmit={save}>
      <div className="fq-head"><div><small>{edit ? edit.no : L('Money In', 'வரவு')}</small><h2>{edit ? L('Edit investor details', 'முதலீட்டாளர் விவரம் திருத்து') : L('Record Investor Borrowing', 'முதலீட்டாளர் பணம் பதிவு')}</h2></div></div>
      <label className="field">{L('Investor name', 'முதலீட்டாளர் பெயர்')}<input type="text" value={f.name} onChange={set('name')} maxLength={80} required autoFocus /></label>
      <div className="frow"><label className="field">{L('Phone', 'தொலைபேசி')}<input type="tel" inputMode="numeric" value={f.phone} onChange={set('phone')} maxLength={16} placeholder={L('10 digits', '10 இலக்கம்')} /></label>
        <label className="field">PAN<input type="text" value={f.pan} onChange={e => { setErr(''); setF({ ...f, pan: e.target.value.toUpperCase() }); }} maxLength={10} placeholder="ABCDE1234F" autoCapitalize="characters" /></label></div>
      <label className="iv-check"><input type="checkbox" checked={f.senior} onChange={e => setF({ ...f, senior: e.target.checked })} />{L('Senior citizen (60 or older)', 'மூத்த குடிமகன் (60 வயது அல்லது மேல்)')}</label>
      {!edit && <>
        <div className="frow"><label className="field">{L('Amount borrowed (₹)', 'வாங்கிய தொகை (₹)')}<input className="big" type="text" inputMode="decimal" value={f.amount} onChange={set('amount')} placeholder={L('e.g. 500000', 'எ.கா. 500000')} required /></label>
          <label className="field">{L('Rate (% per 30 days)', 'வட்டி (30 நாளுக்கு %)')}<input className="big" type="text" inputMode="decimal" value={f.rate} onChange={set('rate')} placeholder={L('e.g. 1.5', 'எ.கா. 1.5')} required /></label></div>
        <div className="fq-live" aria-live="polite"><span>{L('You pay the investor every 30 days', '30 நாளுக்கு ஒருமுறை தர வேண்டிய வட்டி')}</span><b className="num">{monthly ? inr(monthly) : '–'}</b></div>
        <label className="field">{L('Start date', 'தொடக்க தேதி')}<input type="date" value={f.startDate} max={t} onChange={set('startDate')} required /></label>
        {pills(L('Received by', 'பெற்ற முறை'), MODES(L), 'mode')}
        {f.mode === 'bank' && <label className="field">{L('Reference (optional)', 'குறிப்பு எண் (விருப்பம்)')}<input type="text" value={f.reference} onChange={set('reference')} maxLength={80} placeholder="UTR / UPI" /></label>}
      </>}
      {pills(L('Security given to the investor', 'முதலீட்டாளருக்குக் கொடுத்த பிணை'), SECURITY(L), 'security')}
      {f.security !== 'none' && <label className="field">{L('Note / cheque details', 'பத்திரம் / காசோலை விவரம்')}<input type="text" value={f.securityDetails} onChange={set('securityDetails')} maxLength={200} placeholder={L('e.g. Cheque 004512, SBI', 'எ.கா. காசோலை 004512, SBI')} /></label>}
      <label className="field">{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input type="text" value={f.note} onChange={set('note')} maxLength={200} /></label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : edit ? L('Save', 'சேமி') : amount ? L(`Record ${inr(amount)} received`, `${inr(amount)} வரவு பதிவு செய்`) : L('Record money received', 'வரவு பதிவு செய்')}</button><button type="button" className="btn fquiet" disabled={busy} onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}
