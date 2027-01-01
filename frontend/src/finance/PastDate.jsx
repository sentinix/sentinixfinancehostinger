import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { dateText } from './fin.js';

// The day the money was collected, or the borrower was visited: today unless changed. An earlier day is saved at once by the Owner (and the older roles); a Manager's or Cashier's
// entry goes to the Owner in Approvals (Past dates) with a reason, unless the Owner opened that day for the Manager. The server decides again (controllers/financeController.js).
export function usePastDate(ctx, date) {
  const t = ctx.data.today, { user } = ctx, past = !!date && date < t, held = !user.isAdmin && ['MANAGER', 'CASHIER'].includes(user.role);
  const [open, setOpen] = useState([]), [reason, setReason] = useState('');
  useEffect(() => {
    if (!past || user.role !== 'MANAGER') return undefined;
    let live = true;
    api('/date-unlocks?business=finance').then(r => live && setOpen(r.rows.filter(x => x.usable).map(x => x.date)), () => {});   // not read: asked for, and the server still saves it when the day is open
    return () => { live = false; };
  }, [past]); // eslint-disable-line react-hooks/exhaustive-deps
  const ask = past && held && !open.includes(date), bad = !date || date > t;
  return { past, ask, reason, setReason, ready: !bad && (!ask || reason.trim().length >= 3), body: ask ? { pastReason: reason.trim() } : {} };
}

export function CollectionDate({ ctx, value, onChange, min, when, label, future = false }) {
  const { L } = ctx, t = ctx.data.today;
  return (
    <div className="fq-date">
      <label className="field"><span><b>{label || L('Collection date', 'வசூல் தேதி')}</b></span><input type="date" value={value} max={future ? undefined : t} min={min || undefined} required onChange={e => onChange(e.target.value)} /></label>
      {when.past && <button type="button" className="btn sm fquiet" onClick={() => onChange(t)}>{L('Back to today', 'இன்றைக்கு மாற்று')}</button>}
      {when.ask ? <label className="field wide"><span><b>{L('Reason for the past date', 'பழைய தேதிக்குக் காரணம்')}</b></span><input type="text" value={when.reason} maxLength={200} onChange={e => when.setReason(e.target.value)} placeholder={L('e.g. collected that evening, not entered', 'எ.கா. அன்று மாலை வசூலித்தது, பதியவில்லை')} />
        <small>{L('A past date needs the Owner. This goes to Approvals (Past dates) and is saved when the Owner approves it.', 'பழைய தேதிக்கு உரிமையாளர் அனுமதி தேவை. இது அனுமதிகள் (பழைய தேதிகள்) பகுதிக்குச் செல்லும்; உரிமையாளர் அனுமதித்ததும் சேமிக்கப்படும்.')}</small></label>
        : when.past && <small className="wide">{L(`A past date: it is recorded under ${dateText(value)}, not under today.`, `பழைய தேதி: இது இன்று அல்ல, ${dateText(value)} அன்று பதிவாகும்.`)}</small>}
    </div>
  );
}

export const sendText = L => L('Send to Owner for approval', 'உரிமையாளர் அனுமதிக்கு அனுப்பு');
// An entry was sent to the Owner: the number in the menu follows.
export const announceAsked = () => window.dispatchEvent(new Event('approvals-changed'));
export const askedText = (L, date) => L(`Sent to the Owner. It will be saved under ${dateText(date)} once approved.`, `உரிமையாளருக்கு அனுப்பப்பட்டது. அனுமதித்ததும் ${dateText(date)} அன்று சேமிக்கப்படும்.`);
export function Asked({ ctx, date, onDone }) {
  const { L } = ctx;
  return <div className="fsheet"><div className="fok" role="status"><b>{L('Waiting for the Owner', 'உரிமையாளர் அனுமதிக்குக் காத்திருக்கிறது')}</b><span>{askedText(L, date)}{' '}{L('Nothing has changed on the loan yet.', 'கடனில் இன்னும் எந்த மாற்றமும் இல்லை.')}</span></div>
    <div className="acts"><button type="button" className="btn pri" autoFocus onClick={onDone}>{L('Done', 'முடிந்தது')}</button></div></div>;
}
