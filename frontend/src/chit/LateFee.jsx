import React, { useState } from 'react';
import { api } from '../api/client.js';
import { paiseINR } from './shared.js';
import { dateText } from './chitBook.js';
import { dueText, feeTotal, isLate, lateFeeProblem } from './lateFee.js';

// "+5d Grace" beside a member's due date: why a late fee has not come yet. The note is its tooltip, and is written out where there is room (showNote).
export function GraceBadge({ L, days, note, showNote = false }) {
  if (!(days > 0)) return null;
  const why = L(`${days} extra day${days === 1 ? '' : 's'} before a late fee`, `தாமதக் கட்டணத்துக்கு முன் கூடுதலாக ${days} நாள்`) + (note ? ` · ${note}` : '');
  return <><span className="chip gold lf-badge" title={why} aria-label={why}>{L(`+${days}d Grace`, `+${days} நாள் சலுகை`)}</span>{showNote && note ? <span className="sub"> {note}</span> : null}</>;
}

// One unpaid month's last day without a late fee, the badge, and the fee once the day (date) is past it. x: { month, dueDate, feePaise, chargedPaise }.
export function LateLine({ L, x, days, note, date, month = false }) {
  if (!x || !x.dueDate) return null;
  const late = isLate(x, date);
  return <span className="lf-line"><span className={late ? 'neg' : 'sub'}>{month ? `${L(`Month ${x.month}`, `மாதம் ${x.month}`)}: ` : ''}{dueText(x, L)}</span> <GraceBadge L={L} days={days} note={note} />
    {late && <span className="neg"> · {L(`late fee ${paiseINR(x.feePaise)}`, `தாமதக் கட்டணம் ${paiseINR(x.feePaise)}`)}</span>}{x.chargedPaise > 0 && <span className="sub"> · {L(`late fee ${paiseINR(x.chargedPaise)} taken`, `தாமதக் கட்டணம் ${paiseINR(x.chargedPaise)} பெறப்பட்டது`)}</span>}</span>;
}

// The switch on a receipt that is late: on, the fee is added on top of the instalment; off, this receipt has none. late: the late months (lateParts); paise: the instalment.
export function ApplyLateFee({ L, late, on, onChange, paise }) {
  if (!late.length) return null;
  const fee = feeTotal(late);
  return (
    <div className="lf-apply">
      <label className="check"><input type="checkbox" role="switch" checked={on} onChange={e => onChange(e.target.checked)} /><span><b>{L('Apply Late Fee', 'தாமதக் கட்டணம் சேர்')}</b>
        <small>{late.map(x => `${x.name ? x.name + ' · ' : ''}${L(`Month ${x.month}, last day was ${dateText(x.dueDate)}`, `மாதம் ${x.month}, கடைசி நாள் ${dateText(x.dueDate)}`)}: ${paiseINR(x.feePaise)}`).join(' · ')}</small></span></label>
      <div className="lf-sum" role="status"><span>{L('Instalment', 'தவணை')} <b>{paiseINR(paise)}</b></span><span>{L('Late fee', 'தாமதக் கட்டணம்')} <b>{paiseINR(on ? fee : 0)}</b></span><span className="lf-total">{L('Total to take', 'பெற வேண்டிய மொத்தம்')} <b>{paiseINR(paise + (on ? fee : 0))}</b></span></div>
    </div>
  );
}

// The late fee part of a group's settings: one switch, and the rest only while it is on. f: the form (lateFee.js lateFeeForm); put({ … }) changes it.
export function LateFeeFields({ L, f, put }) {
  const set = k => e => put({ [k]: e.target.value }), problem = lateFeeProblem(f, L), n = v => Number(v) || 0, days = n(f.cutoffDaysAfterAuction) + n(f.groupGraceDays);
  return (
    <div className="lf-set">
      <label className="check gw-tick"><input type="checkbox" role="switch" checked={f.enableLateFee} onChange={e => put({ enableLateFee: e.target.checked })} /><span><b>{L('Late fee', 'தாமதக் கட்டணம்')}</b>
        <small>{f.enableLateFee ? L('Added to a receipt when a member pays after their last day. Staff can switch it off on any receipt.', 'கடைசி நாளுக்குப் பின் செலுத்தினால் ரசீதில் சேரும். எந்த ரசீதிலும் ஊழியர் நீக்கலாம்.') : L('Off: no member of this group is charged a late fee.', 'இல்லை: இந்த குழுவில் யாருக்கும் தாமதக் கட்டணம் இல்லை.')}</small></span></label>
      {f.enableLateFee && <>
        <div className="bid-grid">
          <label>{L('Pay within (days after the auction)', 'செலுத்த வேண்டிய நாட்கள் (ஏலத்துக்குப் பின்)')}<input inputMode="numeric" value={f.cutoffDaysAfterAuction} onChange={set('cutoffDaysAfterAuction')} /></label>
          <label>{L('Grace days for the whole group', 'முழு குழுவுக்கும் சலுகை நாட்கள்')}<input inputMode="numeric" value={f.groupGraceDays} onChange={set('groupGraceDays')} /></label>
          <label>{L('Late fee as', 'கட்டண வகை')}<select value={f.lateFeeType} onChange={e => put({ lateFeeType: e.target.value, lateFeeValue: '' })}><option value="flat">{L('Fixed amount (₹)', 'நிலையான தொகை (₹)')}</option><option value="percent">{L('Percentage (%)', 'சதவீதம் (%)')}</option></select></label>
          <label>{f.lateFeeType === 'percent' ? L('Late fee (% of the unpaid instalment)', 'கட்டணம் (செலுத்தாத தவணையில் %)') : L('Late fee (₹ for each late month)', 'கட்டணம் (தாமதமான ஒவ்வொரு மாதத்துக்கும் ₹)')}<input inputMode="decimal" value={f.lateFeeValue} onChange={set('lateFeeValue')} /></label>
        </div>
        <p className="note">{problem || L(`A member who pays more than ${days} day${days === 1 ? '' : 's'} after the auction is charged once for that month. Months already unpaid past their last day are charged too. Extra days for one member are given in the members list.`, `ஏலத்துக்குப் பின் ${days} நாட்களுக்கு மேல் செலுத்தினால் அந்த மாதத்துக்கு ஒருமுறை கட்டணம். ஏற்கனவே கடைசி நாள் கடந்த மாதங்களுக்கும் கட்டணம் உண்டு. ஒரு உறுப்பினருக்குக் கூடுதல் நாட்களை உறுப்பினர் பட்டியலில் தரலாம்.`)}</p></>}
    </div>
  );
}

// Extra days for one member of a group, with a note; for every month until changed. member: { id, name, extraGraceDays, graceNote }.
export function GraceEditor({ L, groupId, member, onSaved, onClose }) {
  const [days, setDays] = useState(member.extraGraceDays ? String(member.extraGraceDays) : ''), [note, setNote] = useState(member.graceNote || ''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const save = async d => {
    if (busy) return;
    if (!/^\d*$/.test(d.trim()) || Number(d) > 365) { setError(L('Enter the days as a whole number (0 to 365)', 'நாட்களை முழு எண்ணாக உள்ளிடவும் (0 முதல் 365)')); return; }
    setBusy(true); setError('');
    try { await api(`/chit/groups/${groupId}/grace/${member.id}`, 'PUT', { extraGraceDays: d.trim() || '0', graceNote: Number(d) ? note : '' }); await onSaved(); onClose(); } catch (e) { setError(e.message); setBusy(false); }
  };
  return (
    <div className="gu" onKeyDown={e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); save(days); } }}>
      <b>{L(`Extra days for ${member.name}`, `${member.name}-க்கு கூடுதல் நாட்கள்`)}</b>
      <div className="gu-fields"><label>{L('Extra grace days', 'கூடுதல் சலுகை நாட்கள்')}<input inputMode="numeric" value={days} placeholder="0" onChange={e => setDays(e.target.value)} autoFocus /></label>
        <label>{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={note} maxLength="200" onChange={e => setNote(e.target.value)} placeholder={L('For example: requested time till 25th', 'எ.கா. 25 வரை நேரம் கேட்டார்')} /></label></div>
      <p className="sub">{L('Added to their last day in every month of this group, until you change it.', 'மாற்றும் வரை, இந்த குழுவின் ஒவ்வொரு மாதமும் கடைசி நாளுடன் சேரும்.')}</p>
      <div className="row"><button type="button" className="btn sm pri" disabled={busy} onClick={() => save(days)}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save', 'சேமி')}</button>
        {member.extraGraceDays > 0 && <button type="button" className="btn sm quiet" disabled={busy} onClick={() => save('0')}>{L('Remove extra days', 'கூடுதல் நாட்களை நீக்கு')}</button>}
        <button type="button" className="btn sm quiet" disabled={busy} onClick={onClose}>{L('Cancel', 'ரத்து செய்')}</button></div>
      {error && <p className="neg" role="alert">{error}</p>}
    </div>
  );
}
