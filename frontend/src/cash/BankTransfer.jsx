import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api/client.js';
import { paiseINR, parsePaise } from '../chit/shared.js';
import { dateText, localToday } from '../chit/chitBook.js';
import { afterTransfer } from './cashView.js';

const money = p => (p < 0 ? '−' : '') + paiseINR(Math.abs(p)).replace(/\.00$/, '');
const clock = () => { const t = new Date(); return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`; };

// The button and its window, for Cash Management and the Chit day summary. Shown only to a login that may enter cash. onSaved: load the screen's figures again.
export default function BankTransferButton({ ctx, date, onSaved, className = 'btn sm', label }) {
  const [open, setOpen] = useState(false), { L } = ctx, may = k => ctx.can(k) || (ctx.user && ctx.user.isAdmin);
  if (!may('cashentry') && !may('cashapprove')) return null;
  return <><button type="button" className={className} onClick={() => setOpen(true)}>{label || L('Cash ↔ Bank Transfer', 'ரொக்கம் ↔ வங்கி மாற்றம்')}</button>
    {open && createPortal(<div className="ac bt-host"><BankTransfer ctx={ctx} date={date} onClose={() => setOpen(false)} onSaved={onSaved} /></div>, document.querySelector('main') || document.body)}</>;   // in <main>, out of the toolbar it was opened from: it keeps the module's colors and none of the toolbar's styles
}

// Cash ↔ Bank Transfer: cash paid into the bank, or drawn from it. It is a Cash Management entry (POST /cash/transactions, 'to_bank' or 'from_bank'): the money changes place, so
// the cash and the bank / UPI balance change by the same amount and the two together stay as they were. The balances shown are the server's, at the end of the day chosen.
function BankTransfer({ ctx, date: first, onClose, onSaved }) {
  const { L } = ctx, today = localToday(), box = useRef(null), sending = useRef(false);
  const [f, setF] = useState({ kind: 'to_bank', date: first && first < today ? first : today, amount: '', reference: '', note: '' }), set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const [now, setNow] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { const back = document.activeElement; box.current?.querySelector('[name=amount]')?.focus(); return () => back?.focus?.(); }, []);
  useEffect(() => { const k = e => e.key === 'Escape' && !sending.current && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  useEffect(() => { let live = true; setNow(null); setError(''); api(`/cash/transfer?date=${f.date}`).then(x => live && setNow(x), e => live && setError(e.message)); return () => { live = false; }; }, [f.date]);
  const paise = parsePaise(f.amount), ok = paise > 0, after = now && ok ? afterTransfer(now, f.kind, paise) : null, toBank = f.kind === 'to_bank';
  const save = async e => {
    e.preventDefault();
    if (!ok || !now || now.approved || sending.current) return;
    sending.current = true; setBusy(true); setError('');
    try {
      const t = await api('/cash/transactions', 'POST', { ...f, time: f.date === today ? clock() : '' });
      ctx.toast(t.status === 'pending' ? L('Saved. The balances change once it is approved.', 'சேமிக்கப்பட்டது. ஒப்புதலுக்குப் பின் இருப்பு மாறும்.') : L('Transfer saved', 'மாற்றம் சேமிக்கப்பட்டது'));
      onClose(); if (onSaved) onSaved();
    } catch (x) { setError(x.message); } finally { sending.current = false; setBusy(false); }
  };
  const lines = now ? [[now.office ? L('Cash in hand (office)', 'கையிருப்பு ரொக்கம் (அலுவலகம்)') : L('Cash in hand (from the records)', 'கையிருப்பு ரொக்கம் (பதிவுகளின்படி)'), now.cashPaise, after && after.cashPaise],
    [L('Bank / UPI balance', 'வங்கி / UPI இருப்பு'), now.accountPaise, after && after.accountPaise], [L('Available (cash + bank)', 'இருப்பு (ரொக்கம் + வங்கி)'), now.cashPaise + now.accountPaise, after && after.cashPaise + after.accountPaise]] : [];
  return (
    <div className="ac-ov" onMouseDown={e => e.target === e.currentTarget && !busy && onClose()}>
      <form className="ac-modal wa-box bt-box" role="dialog" aria-modal="true" aria-labelledby="bt-title" ref={box} onSubmit={save}>
        <div className="wa-head"><h2 id="bt-title">{L('Cash ↔ Bank Transfer', 'ரொக்கம் ↔ வங்கி மாற்றம்')}</h2><button type="button" className="chit-nav-item" aria-label={L('Close', 'மூடு')} disabled={busy} onClick={onClose}>✕</button></div>
        <div className="wa-body">
          <div className="bt-kinds" role="group" aria-label={L('Direction', 'திசை')}>{[['to_bank', L('Cash → Bank', 'ரொக்கம் → வங்கி'), L('Cash deposited in the bank', 'வங்கியில் செலுத்திய ரொக்கம்')], ['from_bank', L('Bank → Cash', 'வங்கி → ரொக்கம்'), L('Cash withdrawn from the bank', 'வங்கியிலிருந்து எடுத்த ரொக்கம்')]].map(([k, a, b]) =>
            <button key={k} type="button" className="btn choice" aria-pressed={f.kind === k} onClick={() => set('kind', k)}><b>{a}</b><small>{b}</small></button>)}</div>
          <div className="wa-pick">
            <label>{L('Amount (₹)', 'தொகை (₹)')}<input name="amount" inputMode="decimal" autoComplete="off" value={f.amount} onChange={e => set('amount', e.target.value)} required /></label>
            <label>{L('Date', 'தேதி')}<input type="date" value={f.date} max={today} onChange={e => e.target.value && set('date', e.target.value)} required /></label>
            <label>{L('Bank slip / reference no.', 'வங்கி சீட்டு / குறிப்பு எண்')}<input value={f.reference} maxLength={100} onChange={e => set('reference', e.target.value)} /></label>
            <label>{L('Remarks', 'குறிப்பு')}<input value={f.note} maxLength={300} onChange={e => set('note', e.target.value)} /></label>
          </div>
          {!now ? !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p> : <table className="bt-table">
            <thead><tr><th className="l">{L(`At the end of ${dateText(now.date)}`, `${dateText(now.date)} இறுதியில்`)}</th><th>{L('Now', 'இப்போது')}</th><th>{L('After', 'பின்')}</th></tr></thead>
            <tbody>{lines.map(([label, a, b], i) => <tr key={label} className={i === 2 ? 'bt-sum' : undefined}><td className="l">{label}</td><td className={a < 0 ? 'neg' : ''}>{money(a)}</td><td className={b < 0 ? 'neg' : ''}>{b == null ? '—' : money(b)}</td></tr>)}</tbody></table>}
          {now && now.approved && <div className="alert" role="alert">{L(`The cash of ${dateText(now.date)} is already approved. Reopen the day in Cash Management, or choose another date.`, `${dateText(now.date)} ரொக்கம் ஏற்கனவே ஒப்புதல் பெற்றது. பண நிர்வாகத்தில் நாளை மீண்டும் திறக்கவும் அல்லது வேறு தேதியைத் தேர்வு செய்யவும்.`)}</div>}
          {now && !now.approved && now.countedOn && <p className="note">{L(`The office cash was counted on ${dateText(now.countedOn)}, after this date. That count already shows this transfer, so from then on only the bank balance changes.`, `அலுவலக ரொக்கம் இந்தத் தேதிக்குப் பின் ${dateText(now.countedOn)} அன்று எண்ணப்பட்டது. அந்த எண்ணிக்கையில் இந்த மாற்றம் ஏற்கனவே உள்ளது; அதன் பின் வங்கி இருப்பு மட்டும் மாறும்.`)}</p>}
          {after && (toBank ? after.cashPaise : after.accountPaise) < 0 && <p className="note neg" role="status">{toBank ? L('This is more cash than the records show in hand. Check the amount and the date.', 'பதிவுகளில் உள்ள கையிருப்பு ரொக்கத்தை விட இது அதிகம். தொகையையும் தேதியையும் சரிபார்க்கவும்.')
            : L('This is more than the bank balance on record. Check the amount and the date.', 'பதிவில் உள்ள வங்கி இருப்பை விட இது அதிகம். தொகையையும் தேதியையும் சரிபார்க்கவும்.')}</p>}
          {now && now.needsApproval && <p className="note">{L('The balances change once someone who approves cash accepts this entry.', 'ரொக்க ஒப்புதல் அளிப்பவர் ஏற்ற பின் இருப்பு மாறும்.')}</p>}
          {error && <div className="alert" role="alert">{error}</div>}
          <div className="wa-acts"><button type="button" className="btn sm quiet" disabled={busy} onClick={onClose}>{L('Cancel', 'ரத்து')}</button><button className="btn pri" disabled={busy || !ok || !now || now.approved}>{L('Save transfer', 'மாற்றத்தைச் சேமி')}</button></div>
        </div>
      </form>
    </div>
  );
}
