import React, { useState } from 'react';
import { paiseINR, parsePaise } from './shared.js';
import CollectionPerson, { ME, personBody } from '../components/CollectionPerson.jsx';
import { localToday, MODE_TEXT } from './chitBook.js';

// Edit button for a payment collected from a member: opens a small form to correct the amount, how it was paid (cash, UPI, bank) and the date, with the reason. A payment collected together with other months or
// groups (linkId, one receipt): the amount changes this part only and the receipt's total follows; the date changes for every part. onSave(entry, { amount, date, reason })
// returns true when it was saved.
export default function EditPayment({ L = en => en, entry: e, busy, onSave }) {
  const [open, setOpen] = useState(false), [f, setF] = useState({ amount: '', lateFee: '', date: '', mode: 'cash', reason: '' }), [error, setError] = useState(''), [who, setWho] = useState(null);   // who: null until the collection person is changed
  const set = k => ev => setF(v => ({ ...v, [k]: ev.target.value }));
  const start = () => { setF({ amount: String(e.amountPaise / 100), lateFee: String((e.lateFeePaise || 0) / 100), date: e.date, mode: e.mode || 'cash', reason: '' }); setError(''); setWho(null); setOpen(true); };
  if (!open) return <button type="button" className="btn sm ghost" onClick={start}>{L('Edit', 'திருத்து')}</button>;
  const save = async () => {
    const p = parsePaise(f.amount);
    if (!p || p <= 0) return setError(L('Enter the amount', 'தொகையை உள்ளிடவும்'));
    const fee = e.lateFeePaise ? parsePaise(f.lateFee.trim() || '0') : 0;
    if (fee === null || fee < 0) return setError(L('Enter the late fee as money, or 0', 'தாமதக் கட்டணத்தை உள்ளிடவும், அல்லது 0'));
    if (!f.date || f.date > localToday()) return setError(L('Choose a date that is not in the future', 'எதிர்கால தேதி வேண்டாம்'));
    if (f.reason.trim().length < 5) return setError(L('Give a reason of at least 5 characters', 'குறைந்தது 5 எழுத்துகளில் காரணம் தரவும்'));
    if (p === e.amountPaise && fee === (e.lateFeePaise || 0) && f.date === e.date && f.mode === (e.mode || 'cash') && !who) return setError(L('Nothing was changed', 'எதுவும் மாற்றப்படவில்லை'));
    setError('');
    const body = { date: f.date, mode: f.mode, reason: f.reason.trim(), amount: f.amount, ...(e.lateFeePaise ? { lateFee: String(fee / 100) } : {}), ...(who ? { collectedBy: '', ...personBody(who) } : {}) };
    if (await onSave(e, body)) setOpen(false);
  };
  return (
    <div className="edit-payment" style={{ textAlign: 'left', marginTop: 6 }}>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <label>{L('Amount', 'தொகை')}<input inputMode="decimal" value={f.amount} onChange={set('amount')} style={{ width: '8em' }} /></label>
        {e.lateFeePaise > 0 && <label>{L('Late fee (0 takes it away)', 'தாமதக் கட்டணம் (0 = நீக்கு)')}<input inputMode="decimal" value={f.lateFee} onChange={set('lateFee')} style={{ width: '8em' }} /></label>}
        <label>{L('Paid by', 'செலுத்திய முறை')}<select value={f.mode} onChange={set('mode')}>{['cash', 'upi', 'bank'].map(m => <option key={m} value={m}>{m === 'upi' ? 'UPI / GPay' : L(MODE_TEXT[m], m === 'cash' ? 'ரொக்கம்' : 'வங்கி')}</option>)}</select></label>
        <label>{L('Date', 'தேதி')}<input type="date" value={f.date} max={localToday()} onChange={set('date')} style={{ width: 'auto' }} /></label>
        <label>{L('Reason', 'காரணம்')}<input value={f.reason} placeholder={L('Why? (5+ letters)', 'ஏன்? (5+ எழுத்துகள்)')} onChange={set('reason')} style={{ width: '11em' }} /></label>
      </div>
      <div className="cp-one"><CollectionPerson L={L} offerSave={!!who} value={who || { ...ME, name: e.collectedBy || e.createdBy || '' }} onChange={setWho} /></div>
      {e.linkId && <p className="note">{L(`Part of receipt ${e.receiptNo || ''} collected together with other months: the amount changes this part only and the receipt total follows; a new date, way of paying or collection person applies to the whole receipt.`, `ரசீது ${e.receiptNo || ''} இன் ஒரு பகுதி: தொகை இந்தப் பகுதிக்கு மட்டும் மாறும், ரசீது மொத்தமும் மாறும்; புதிய தேதி முழு ரசீதுக்கும் பொருந்தும்.`)}</p>}
      {error && <p className="note neg" role="alert">{error}</p>}
      <div className="row" style={{ gap: 6, marginTop: 4 }}>
        <button type="button" className="btn sm pri" disabled={busy} onClick={save}>{L('Save', 'சேமி')}</button>
        <button type="button" className="btn sm" onClick={() => setOpen(false)}>{L('Cancel', 'ரத்து')}</button>
      </div>
      {(e.edits || []).length > 0 && <p className="sub">{L('Was', 'முன்பு')}: {e.edits.map(x => `${paiseINR(x.fromAmountPaise)}${x.fromLateFeePaise ? ` + ${L('late fee', 'தாமதக் கட்டணம்')} ${paiseINR(x.fromLateFeePaise)}` : ''} · ${x.fromDate}${x.fromMode ? ' · ' + (MODE_TEXT[x.fromMode] || x.fromMode) : ''}${x.fromCollectedBy ? ' · ' + x.fromCollectedBy : ''}`).join(' → ')}</p>}
    </div>
  );
}
