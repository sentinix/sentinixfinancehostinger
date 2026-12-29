import React, { useState } from 'react';
import { api } from '../api/client.js';
import { dateText, phoneText } from './chitBook.js';
import { isSuperAdmin } from '../utils/superAdmin.js';

// A member's guarantor in one group: the warning while a payout has to wait for it, with the name, phone and notes to record and verify here. It can sit inside another
// form, so it is not one itself. member: { id, name }; guarantor: { name, phone, notes, verified, … }; needed: the group holds payouts back for it.
export default function GuarantorCheck({ L, groupId, member, guarantor: g, needed = true, canEdit, onSaved, onClose }) {
  const [f, setF] = useState({ name: g.name, phone: g.phone, notes: g.notes, verified: g.verified }), [open, setOpen] = useState(!!onClose), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const set = k => e => setF(v => ({ ...v, [k]: e.target.value }));
  const save = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try { await api(`/chit/groups/${groupId}/guarantors/${member.id}`, 'PUT', f); setOpen(false); await onSaved(); if (onClose) onClose(); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  // The check is each group's own choice, so the Super Admin can turn it off right where it stops them.
  const turnOff = async () => {
    if (busy || !window.confirm(L('Turn off the guarantor check for this group? Every winner in this group can then be paid without a guarantor. You can turn it on again in Group settings.', 'இந்த குழுவுக்கு ஜாமீன்தாரர் சரிபார்ப்பை நிறுத்தவா? இந்த குழுவின் எல்லா வெற்றியாளர்களுக்கும் ஜாமீன்தாரர் இல்லாமல் பணம் வழங்கலாம். குழு அமைப்புகளில் மீண்டும் இயக்கலாம்.'))) return;
    setBusy(true); setError('');
    try { await api(`/chit/groups/${groupId}/guarantor-check`, 'PUT', { on: false }); await onSaved(); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const who = [g.name, phoneText(g.phone), g.notes].filter(Boolean).join(' · ');
  if (g.verified && !open) return <div className="gu ok"><span><b>✓ {L('Guarantor verified', 'ஜாமீன்தாரர் சரிபார்க்கப்பட்டார்')}</b> {who}{g.verifiedAt && <span className="sub"> · {g.verifiedBy}, {dateText(g.verifiedAt)}</span>}</span>{canEdit && <button type="button" className="btn sm quiet" onClick={() => setOpen(true)}>{L('Change', 'மாற்று')}</button>}</div>;
  return (
    <div className={'gu' + (needed && !g.verified ? ' wait' : '')} role={needed && !g.verified ? 'alert' : undefined} onKeyDown={e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); if (e.target.type !== 'checkbox') save(); } }}>
      <b>{needed && !g.verified ? L('Guarantor verification required before releasing payout', 'பணம் வழங்கும் முன் ஜாமீன்தாரர் சரிபார்ப்பு தேவை') : L(`Guarantor of ${member.name}`, `${member.name}-இன் ஜாமீன்தாரர்`)}</b>
      {!canEdit ? <span className="sub">{who || L('No guarantor recorded yet.', 'இன்னும் ஜாமீன்தாரர் பதிவாகவில்லை.')}</span> : <>
        <div className="gu-fields">
          <label>{L("Guarantor's name", 'ஜாமீன்தாரர் பெயர்')}<input value={f.name} maxLength="80" onChange={set('name')} /></label>
          <label>{L('Phone', 'தொலைபேசி')}<input inputMode="tel" value={f.phone} maxLength="16" onChange={set('phone')} /></label>
          <label>{L('Notes (optional)', 'குறிப்பு (விருப்பம்)')}<input value={f.notes} maxLength="200" onChange={set('notes')} placeholder={L('For example: cheque or ID seen', 'எ.கா. காசோலை அல்லது அடையாள அட்டை பார்த்தது')} /></label></div>
        <div className="row"><label className="check"><input type="checkbox" checked={f.verified} onChange={e => { const verified = e.target.checked; setF(v => ({ ...v, verified })); }} /> {L('I have verified this guarantor', 'இந்த ஜாமீன்தாரரைச் சரிபார்த்தேன்')}</label>
          <button type="button" className="btn sm" disabled={busy || f.name.trim().length < 2} onClick={save}>{busy ? L('Saving…', 'சேமிக்கிறது…') : f.verified ? L('Save as verified', 'சரிபார்த்ததாகச் சேமி') : L('Save', 'சேமி')}</button>
          {(onClose || g.verified) && <button type="button" className="btn sm quiet" disabled={busy} onClick={() => (onClose ? onClose() : setOpen(false))}>{L('Cancel', 'ரத்து செய்')}</button>}</div></>}
      {needed && !g.verified && (canEdit && isSuperAdmin()
        ? <div className="row"><span className="sub">{L('No guarantor needed in this group?', 'இந்த குழுவுக்கு ஜாமீன்தாரர் தேவையில்லையா?')}</span><button type="button" className="btn sm quiet" disabled={busy} onClick={turnOff}>{L('Turn off the check for this group', 'இந்த குழுவுக்குச் சரிபார்ப்பை நிறுத்து')}</button></div>
        : <span className="sub">{L('If this group does not need a guarantor, the Super Admin can turn the check off here or in Group settings.', 'இந்த குழுவுக்கு ஜாமீன்தாரர் தேவையில்லை என்றால், சூப்பர் அட்மின் இங்கே அல்லது குழு அமைப்புகளில் சரிபார்ப்பை நிறுத்தலாம்.')}</span>)}
      {error && <p className="neg" role="alert">{error}</p>}
    </div>
  );
}
