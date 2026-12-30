import React, { useState } from 'react';
import { api } from '../api/client.js';
import MemberPicker from '../chit/MemberPicker.jsx';
import { phoneText } from '../chit/chitBook.js';

const save = async ({ clientId, memberId, reload, toast, L, setBusy }) => {
  setBusy(true);
  try { await api('/client-ledger/links', 'POST', { clientId, memberId }); toast(L('Saved', 'சேமிக்கப்பட்டது')); await reload(); } catch (e) { toast(e.message); } finally { setBusy(false); }
};
// The same phone number under two names: only a person can say whether it is one client.
export function SamePhone({ L, client, member, reload, toast }) {
  const [busy, setBusy] = useState(false), answer = memberId => save({ clientId: client.id, memberId, reload, toast, L, setBusy });
  return <div className="cl-ask no-print" role="group" aria-label={L('Same phone number', 'ஒரே போன் எண்')}><p><b>{L('Same phone number, different names. Is this one person?', 'ஒரே போன் எண், வெவ்வேறு பெயர்கள். இவர் ஒருவரா?')}</b><br />
    {L('Chit', 'சீட்டு')}: {member.memberName} · {L('Finance', 'நிதி')}: {client.name} ({client.clientNo}) · {phoneText(client.phone)}</p>
    <div className="cl-acts"><button type="button" className="btn pri" disabled={busy} onClick={() => answer(member.memberId)}>{L('Same person, join', 'ஒருவரே, இணை')}</button><button type="button" className="btn" disabled={busy} onClick={() => answer('')}>{L('Different people', 'வேறு நபர்கள்')}</button></div></div>;
}
// On a client's page: what they are joined to, with separating them, or joining them by hand to the other business's record.
export function LinkBox({ L, person, rows, reload, toast }) {
  const [open, setOpen] = useState(false), [pick, setPick] = useState(''), [busy, setBusy] = useState(false), run = (clientId, memberId) => save({ clientId, memberId, reload, toast, L, setBusy });
  const others = person.memberId ? rows.filter(r => !r.memberId).map(r => ({ id: r.clients[0].id, name: `${r.name} (${r.clients[0].clientNo})`, phone: r.phone })) : rows.filter(r => r.memberId).map(r => ({ id: r.memberId, name: r.name, phone: r.phone }));
  return <div className="cl-link no-print">
    {person.memberId && person.clients.map(c => <div key={c.id}><span>{L(`Joined with Finance client ${c.name} (${c.clientNo})`, `நிதி வாடிக்கையாளர் ${c.name} (${c.clientNo}) உடன் இணைந்தது`)}{person.how === 'auto' && `, ${L('same phone and name, or the same PAN', 'ஒரே போன் & பெயர், அல்லது ஒரே PAN')}`}</span>
      <button type="button" className="btn sm" disabled={busy} onClick={() => run(c.id, '')}>{L('Separate', 'பிரி')}</button></div>)}
    {!open ? <button type="button" className="btn sm" onClick={() => setOpen(true)}>{person.memberId ? L('Join a Finance client', 'நிதி வாடிக்கையாளரை இணை') : L('Join a Chit member', 'சீட்டு உறுப்பினரை இணை')}</button>
      : <div className="cl-join"><MemberPicker L={L} label={person.memberId ? L('Finance client', 'நிதி வாடிக்கையாளர்') : L('Chit member', 'சீட்டு உறுப்பினர்')} members={others} value={pick} onPick={setPick} />
        <button type="button" className="btn pri" disabled={!pick || busy} onClick={() => (person.memberId ? run(pick, person.memberId) : run(person.clients[0].id, pick))}>{L('Join', 'இணை')}</button><button type="button" className="btn" onClick={() => { setOpen(false); setPick(''); }}>{L('Cancel', 'வேண்டாம்')}</button></div>}
  </div>;
}
export function PanBox({ L, person, reload, toast }) {
  const [v, setV] = useState(null), [tan, setTan] = useState(''), [busy, setBusy] = useState(false), fin = person.clients[0];
  const put = async e => { e.preventDefault(); setBusy(true); try { await api('/client-ledger/pan', 'POST', { memberId: person.memberId, clientId: (fin || {}).id, pan: v, ...(fin ? { tan } : {}) }); toast(L('Saved', 'சேமிக்கப்பட்டது')); setV(null); await reload(); } catch (x) { toast(x.message); } finally { setBusy(false); } };
  if (v === null) return <button type="button" className="btn sm no-print" onClick={() => { setV(person.pan); setTan(person.tan || ''); }}>{fin ? L('PAN and TAN', 'PAN, TAN') : person.pan ? L('Change PAN', 'PAN மாற்று') : L('Add PAN', 'PAN சேர்')}</button>;
  return <form className="cl-pan no-print" onSubmit={put}><input aria-label="PAN" autoFocus value={v} maxLength={10} placeholder="ABCDE1234F" onChange={e => setV(e.target.value.toUpperCase())} />{fin && <input aria-label={L('TAN, if they cut TDS', 'TDS பிடிப்பவர் என்றால் TAN')} title={L('TAN, if they cut TDS from the interest they pay', 'செலுத்தும் வட்டியில் TDS பிடிப்பவர் என்றால் அவர் TAN')} value={tan} maxLength={10} placeholder="TAN: ABCD12345E" onChange={e => setTan(e.target.value.toUpperCase())} />}<button className="btn sm pri" disabled={busy}>{L('Save', 'சேமி')}</button><button type="button" className="btn sm" onClick={() => setV(null)}>{L('Cancel', 'வேண்டாம்')}</button></form>;
}
