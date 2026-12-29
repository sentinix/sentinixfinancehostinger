import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { isSuperAdmin } from '../utils/superAdmin.js';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import ExportBar from '../chit/ExportBar.jsx';
import { paiseINR, parsePaise } from '../chit/shared.js';
import { dateText, phoneText, localToday, groupPath } from '../chit/chitBook.js';
import { Link } from 'react-router-dom';
import SearchSelect from '../components/SearchSelect.jsx';

const MODES = [['cash', 'Cash', 'ரொக்கம்'], ['upi', 'UPI', 'UPI'], ['bank', 'Bank', 'வங்கி']];
const modeT = (L, m) => { const x = MODES.find(([k]) => k === m); return x ? L(x[1], x[2]) : m; };

// Chit → Discontinued: every member who discontinued, in every group, with what they had paid (the full amount is refunded) and the hand-over of that refund:
// To hand over (pending) first, then Handed over (paid, with the date and how). Hand over records the payout (GET /chit/exits, POST /chit/exits/:xid/refund).
export default function ChitDiscontinued({ L, canEdit, toast }) {
  const [tab, setTab] = useState('pending'), [r, setR] = useState(null), [error, setError] = useState(''), [act, setAct] = useState(null), [busy, setBusy] = useState(false), [q, setQ] = useState('');
  // Giving a place to a member who joins in it later: { id, memberId, reason }; undo: { id, reason }. The members list loads when first needed.
  const [give, setGive] = useState(null), [undo, setUndo] = useState(null), [people, setPeople] = useState(null);
  useEffect(() => { if (give && !people) api('/chit/members').then(d => setPeople(d.members.filter(m => m.kind !== 'seat' && !m.isCompany))).catch(e => setError(e.message)); }, [give, people]);
  const run = async (path, body, done) => { setBusy(true); setError(''); try { await api(path, 'POST', body); toast?.(done); setGive(null); setUndo(null); await load(); } catch (e) { setError(e.message); } setBusy(false); };
  const load = useCallback(() => api(`/chit/exits?status=${tab}`).then(x => { setR(x); setError(''); }).catch(e => setError(e.message)), [tab]);
  useEffect(() => { setR(null); load(); }, [load]);
  const handOver = async x => {
    setBusy(true); setError('');
    const paid = handPaise(x);
    try { await api(`/chit/exits/${x.id}/refund`, 'POST', { mode: act.mode, date: act.date, note: act.note, amount: act.amount, keptNote: act.keptNote }); toast?.(L(`Handed over ${paiseINR(paid)} to ${x.memberName}${paid < x.refundPaise ? ` · ${paiseINR(x.refundPaise - paid)} kept` : ''}`, `${x.memberName}-க்கு ${paiseINR(paid)} வழங்கப்பட்டது`)); setAct(null); await load(); }
    catch (e) { setError(e.message); }
    setBusy(false);
  };
  // What is being handed over: the amount typed (blank = everything they paid); the rest is kept by the company (commission, income).
  const handPaise = x => { const t = String(act && act.amount != null ? act.amount : '').trim(); if (!t) return x.refundPaise; const p = parsePaise(t); return p == null ? -1 : p; };
  const needle = q.trim().toLowerCase(), digits = needle.replace(/\D/g, '');
  const rows = r ? r.rows.filter(x => !needle || (x.memberName + ' ' + x.groupName + ' ' + x.groupNumber).toLowerCase().includes(needle) || (digits && x.phone.includes(digits))) : [];
  const T = r ? r.totals : null;
  return (
    <div className="grid" style={{ gap: 14 }}>
      {T && <Tiles>
        <Tile label={L(`To hand over (${T.pending})`, `வழங்க வேண்டியது (${T.pending})`)} value={paiseINR(T.pendingPaise)} className={T.pendingPaise ? 'neg' : ''} />
        <Tile label={L(`Handed over (${T.paid})`, `வழங்கியது (${T.paid})`)} value={paiseINR(T.paidPaise)} className="pos" />
        {T.keptPaise > 0 && <Tile label={L('Kept by the company (income)', 'நிறுவனம் வைத்தது (வருமானம்)')} value={paiseINR(T.keptPaise)} className="pos" />}
      </Tiles>}
      <div className="panel">
        <div className="head"><div className="filters" role="group" aria-label={L('Show', 'காட்டு')}>
          {[['pending', L('To hand over', 'வழங்க வேண்டியது')], ['paid', L('Handed over', 'வழங்கியது')], ['all', L('All', 'அனைத்தும்')]].map(([k, t]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>{t}</button>)}</div>
          {r && rows.length > 0 && <ExportBar L={L} make={() => ({ title: 'Discontinued members', subtitle: `${rows.length} member${rows.length === 1 ? '' : 's'} · as of ${dateText(localToday())}`,
            columns: [{ label: 'Member' }, { label: 'Phone' }, { label: 'Group' }, { label: 'Left on' }, { label: 'Paid (refund)', money: true }, { label: 'Place' }, { label: 'Handed over' }],
            rows: rows.map(x => [x.memberName, phoneText(x.phone), `${x.groupName} · ${x.groupNumber}`, dateText(x.date), x.refundPaise, x.replaced ? `Taken by ${x.companyName}` : 'No replacement',
              x.refundStatus === 'paid' ? `${dateText(x.refundDate)} · ${modeT(en => en, x.refundMode)}` : 'Pending']),
            foot: ['Total', '', '', '', rows.reduce((t, x) => t + x.refundPaise, 0), '', ''] })} />}</div>
        <input aria-label={L('Search', 'தேடு')} value={q} onChange={e => setQ(e.target.value)} placeholder={L('Name, phone or group', 'பெயர், போன் அல்லது குழு')} style={{ maxWidth: 280, margin: '6px 0' }} />
        {error && <div className="alert" role="alert">{error}</div>}
        {!r ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p> : !rows.length ? <p className="note">{tab === 'pending' ? L('Nothing to hand over.', 'வழங்க எதுவும் இல்லை.') : L('No discontinued member.', 'விலகிய உறுப்பினர் இல்லை.')}</p> : <div className="scroll"><table>
          <thead><tr><th className="l">{L('Member · group', 'உறுப்பினர் · குழு')}</th><th className="l">{L('Left on', 'விலகிய தேதி')}</th><th>{L('Paid (refund)', 'செலுத்தியது (திருப்பித் தருவது)')}</th><th className="l">{L('Handed over', 'வழங்கியது')}</th><th /></tr></thead>
          <tbody>{rows.map(x => <React.Fragment key={x.id}><tr>
            <td className="l" style={{ whiteSpace: 'normal' }}><b>{x.memberName}</b> <span className="sub">· {phoneText(x.phone)}</span><br /><Link className="sub" to={groupPath(x.groupId)}>{x.groupName} · {x.groupNumber}</Link>
              <span className="sub"> · {x.replaced ? L(`place taken by ${x.companyName}`, `இடம் ஏற்றவர் ${x.companyName}`) : L('no replacement', 'மாற்று இல்லை')}</span>
              {x.givenTo && x.givenTo.memberId && <div className="sub pos">{L(`Place given to ${x.givenTo.memberName} on ${dateText(x.givenTo.date)}: ${paiseINR(x.givenTo.movedPaise || 0)} counted for them`, `${dateText(x.givenTo.date)} அன்று இடம் ${x.givenTo.memberName}-க்கு: ${paiseINR(x.givenTo.movedPaise || 0)} அவர் கணக்கில்`)}</div>}{x.note ? <span className="sub"> · {x.note}</span> : null}</td>
            <td className="l">{dateText(x.date)}</td>
            <td><b>{paiseINR(x.refundPaise)}</b></td>
            <td className={'l ' + (x.refundStatus === 'paid' ? 'pos' : 'neg')}>{x.refundStatus === 'paid' ? <>{`${dateText(x.refundDate)} · ${modeT(L, x.refundMode)}${x.refundBy ? ' · ' + x.refundBy : ''}`}{x.keptPaise > 0 && <div className="sub">{L(`paid ${paiseINR(x.refundPaise - x.keptPaise)} · kept ${paiseINR(x.keptPaise)} (${x.keptNote})`, `வழங்கியது ${paiseINR(x.refundPaise - x.keptPaise)} · வைத்தது ${paiseINR(x.keptPaise)} (${x.keptNote})`)}</div>}</> : L('Pending', 'நிலுவை')}</td>
            <td><span className="row" style={{ justifyContent: 'flex-end', gap: 6, flexWrap: 'wrap' }}>{canEdit && x.refundStatus === 'pending' && <button type="button" className="btn sm pri" onClick={() => setAct({ id: x.id, mode: 'cash', date: localToday(), note: '', amount: String(x.refundPaise / 100), keptNote: '' })}>{L('Hand over', 'வழங்கு')}</button>}
              {canEdit && !(x.givenTo && x.givenTo.memberId) && <button type="button" className="btn sm" onClick={() => { setUndo(null); setGive({ id: x.id, memberId: '', reason: '' }); }}>{L('Give place to a member', 'இடத்தை உறுப்பினருக்கு கொடு')}</button>}
              {canEdit && isSuperAdmin() && x.givenTo && x.givenTo.memberId && <button type="button" className="btn sm ghost" onClick={() => { setGive(null); setUndo({ id: x.id, reason: '' }); }}>{L('Take place back', 'இடத்தை திரும்பப் பெறு')}</button>}</span></td></tr>
            {give && give.id === x.id && <tr><td colSpan="5" className="l" style={{ background: 'var(--sunk)' }}>
              <p className="note" style={{ margin: '0 0 6px' }}>{x.replaced
                ? L(`The person who joins in this place takes over from ${x.companyName}'s seat: what the seat holds in ${x.groupName} counts as paid for them, month by month, so their dues go down by it. They take the seat's place in the group.`, `இந்த இடத்தில் சேருபவர் ${x.companyName} இடத்தை ஏற்கிறார்: அந்த இடம் செலுத்தியது அவர் கணக்கில் சேரும்.`)
                : L(`The person who joins in this place: what ${x.memberName} paid in ${x.groupName} (${paiseINR(x.paidPaise)}) counts as paid for them, month by month, so their dues go down by it. They are added to the group if they are not in it.`, `இந்த இடத்தில் சேருபவர்: ${x.memberName} செலுத்திய ${paiseINR(x.paidPaise)} அவர் கணக்கில் சேரும்.`)}
                {' '}{L(`The refund to ${x.memberName} is not changed.`, `${x.memberName}-க்கான திருப்பித் தொகை மாறாது.`)}</p>
              <div className="row" style={{ alignItems: 'end', flexWrap: 'wrap' }}>
                <label style={{ minWidth: 260 }}>{L('Member who takes the place', 'இடம் ஏற்கும் உறுப்பினர்')}<SearchSelect L={L} ariaLabel="Member" value={give.memberId} onChange={v => setGive(g => ({ ...g, memberId: v }))} placeholder={people ? L('Name or phone…', 'பெயர் அல்லது போன்…') : L('Loading…', 'ஏற்றுகிறது…')}
                  options={(people || []).filter(m => m.id !== x.memberId).map(m => ({ value: m.id, label: `${m.name} · ${phoneText(m.phone)}${(m.groups || []).some(g => g.id === x.groupId) ? ' · ' + L('in this group', 'இந்த குழுவில்') : ''}` }))} /></label>
                <label>{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={give.reason} maxLength="200" onChange={e => setGive(g => ({ ...g, reason: e.target.value }))} /></label>
                <button type="button" className="btn pri" disabled={busy || !give.memberId} onClick={() => run(`/chit/exits/${x.id}/give`, { memberId: give.memberId, reason: give.reason }, L('Place given', 'இடம் கொடுக்கப்பட்டது'))}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Give the place', 'இடத்தை கொடு')}</button>
                <button type="button" className="btn" onClick={() => setGive(null)}>{L('Cancel', 'ரத்து')}</button></div>
              <p className="note" style={{ margin: '6px 0 0' }}>{L('Not in the members list yet? Add them in Members first.', 'உறுப்பினர் பட்டியலில் இல்லையா? முதலில் Members-இல் சேர்க்கவும்.')}</p></td></tr>}
            {undo && undo.id === x.id && <tr><td colSpan="5" className="l" style={{ background: 'var(--sunk)' }}>
              <p className="note" style={{ margin: '0 0 6px' }}>{L(`Take the place back from ${x.givenTo.memberName}: what was counted for them is reversed${x.replaced ? ` and ${x.companyName}'s seat holds the place again` : ''}.`, `${x.givenTo.memberName}-இடமிருந்து இடம் திரும்பப் பெறப்படும்.`)}</p>
              <div className="row" style={{ alignItems: 'end', flexWrap: 'wrap' }}>
                <label>{L('Reason', 'காரணம்')}<input value={undo.reason} placeholder={L('Why? (5+ letters)', 'ஏன்? (5+ எழுத்துகள்)')} onChange={e => setUndo(u => ({ ...u, reason: e.target.value }))} /></label>
                <button type="button" className="btn pri" disabled={busy || undo.reason.trim().length < 5} onClick={() => run(`/chit/exits/${x.id}/give/undo`, { reason: undo.reason.trim() }, L('Place taken back', 'இடம் திரும்பப் பெறப்பட்டது'))}>{L('Take place back', 'இடத்தை திரும்பப் பெறு')}</button>
                <button type="button" className="btn" onClick={() => setUndo(null)}>{L('Cancel', 'ரத்து')}</button></div></td></tr>}
            {act && act.id === x.id && <tr><td colSpan="5" className="l" style={{ background: 'var(--sunk)' }}>
              <p className="note" style={{ margin: '0 0 6px' }}>{L(`${x.memberName} paid ${paiseINR(x.refundPaise)} in ${x.groupName}. Hand over all of it, or less: what is kept (for example commission) is company income.`, `${x.memberName} ${x.groupName}-இல் ${paiseINR(x.refundPaise)} செலுத்தினார். முழுவதும் அல்லது குறைவாக வழங்கலாம்: வைத்த தொகை நிறுவன வருமானம்.`)}</p>
              {handPaise(x) > x.refundPaise && <p className="neg" role="status">{L(`At most ${paiseINR(x.refundPaise)}.`, `அதிகபட்சம் ${paiseINR(x.refundPaise)}.`)}</p>}
              <div className="row" style={{ alignItems: 'end', flexWrap: 'wrap' }}>
                <label>{L('Paid by', 'செலுத்திய முறை')}<select value={act.mode} onChange={e => setAct(v => ({ ...v, mode: e.target.value }))}>{MODES.map(([k]) => <option key={k} value={k}>{modeT(L, k)}</option>)}</select></label>
                <label>{L('Date', 'தேதி')}<input type="date" value={act.date} max={localToday()} onChange={e => setAct(v => ({ ...v, date: e.target.value }))} /></label>
                <label>{L('Amount handed over (₹)', 'வழங்கும் தொகை (₹)')}<input inputMode="decimal" value={act.amount} onChange={e => setAct(v => ({ ...v, amount: e.target.value }))} style={{ maxWidth: 160 }} /></label>
                {handPaise(x) >= 0 && handPaise(x) < x.refundPaise && <label>{L(`Why ${paiseINR(x.refundPaise - handPaise(x))} is kept`, `${paiseINR(x.refundPaise - handPaise(x))} ஏன் வைக்கப்படுகிறது`)}<input value={act.keptNote} maxLength="200" placeholder={L('Commission', 'கமிஷன்')} onChange={e => setAct(v => ({ ...v, keptNote: e.target.value }))} /></label>}
                <label>{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={act.note} maxLength="200" onChange={e => setAct(v => ({ ...v, note: e.target.value }))} /></label>
                <button type="button" className="btn pri" disabled={busy || !(handPaise(x) > 0) || handPaise(x) > x.refundPaise || (handPaise(x) < x.refundPaise && act.keptNote.trim().length < 3)} onClick={() => handOver(x)}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L(`Hand over ${paiseINR(Math.max(0, handPaise(x)))}`, `${paiseINR(Math.max(0, handPaise(x)))} வழங்கு`)}</button>
                <button type="button" className="btn" onClick={() => setAct(null)}>{L('Cancel', 'ரத்து')}</button></div></td></tr>}
          </React.Fragment>)}</tbody>
          <tfoot><tr><th className="l">{L(`Total · ${rows.length}`, `மொத்தம் · ${rows.length}`)}</th><th /><th>{paiseINR(rows.reduce((t, x) => t + x.refundPaise, 0))}</th><th /><th /></tr></tfoot>
        </table></div>}
        <p className="note">{L('What a member paid is refunded when they discontinue. Hand over records the money paid back (money out in Reports & Cash Tally); if less is handed over, the rest is kept by the company as income (shown in Profit by chit and the cash flow). To undo a discontinuation, open its group.', 'விலகும் உறுப்பினர் செலுத்திய முழுத் தொகையும் திருப்பித் தரப்படும். வழங்கு அந்தத் தொகையைப் பதிவு செய்யும் (பண புத்தகத்தில் வெளிச்செல்லும் பணம்).')}</p>
      </div>
    </div>
  );
}
