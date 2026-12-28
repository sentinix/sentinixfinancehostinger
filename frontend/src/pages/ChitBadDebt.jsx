import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { isSuperAdmin } from '../utils/superAdmin.js';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText, localToday } from '../chit/chitBook.js';
import SearchSelect from '../components/SearchSelect.jsx';

const MODES = [['cash', 'Cash', 'ரொக்கம்'], ['upi', 'UPI', 'UPI'], ['bank', 'Bank', 'வங்கி']];

// Chit → Bad debt: what members still owe from chits that were already completed (never entered in this application). Each is a shortage to collect: it is in the
// Final report's balance list, and the member cannot take an auction before the group's last month until it is settled (GET/POST /chit/bad-debts…).
export default function ChitBadDebt({ L, canEdit, canCollect, toast }) {
  const [r, setR] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [people, setPeople] = useState([]);
  const [add, setAdd] = useState(null), [act, setAct] = useState(null), [show, setShow] = useState('open');
  const load = useCallback(() => api('/chit/bad-debts').then(x => { setR(x); setError(''); }).catch(e => setError(e.message)), []);
  useEffect(() => { load(); api('/chit/members').then(d => setPeople(d.members.filter(m => m.kind !== 'seat' && !m.isCompany))).catch(() => {}); }, [load]);
  const run = async (path, body, done, after) => { setBusy(true); setError(''); try { await api(path, 'POST', body); toast?.(done); after?.(); await load(); } catch (e) { setError(e.message); } setBusy(false); };
  const rows = r ? r.rows.filter(x => show === 'all' || (show === 'open' ? x.status === 'open' && x.balancePaise > 0 : x.status === 'open' && x.balancePaise === 0)) : [];
  const T = r && r.totals;
  return (
    <div className="grid" style={{ gap: 14 }}>
      {T && <Tiles>
        <Tile label={L('Bad debt entered', 'பதிவான வராக்கடன்')} value={paiseINR(T.amountPaise)} />
        <Tile label={L('Collected', 'வசூலானது')} value={paiseINR(T.collectedPaise)} className="pos" />
        <Tile label={L('Still to collect', 'வசூலிக்க வேண்டியது')} value={paiseINR(T.balancePaise)} className={T.balancePaise ? 'neg' : ''} />
      </Tiles>}
      <div className="panel">
        <div className="head"><div className="filters" role="group" aria-label={L('Show', 'காட்டு')}>
          {[['open', L('To collect', 'வசூலிக்க')], ['done', L('Settled', 'தீர்ந்தது')], ['all', L('All', 'அனைத்தும்')]].map(([k, t]) => <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)}>{t}</button>)}</div>
          {canEdit && <button type="button" className="btn pri" onClick={() => setAdd(add ? null : { memberId: '', name: '', shopNo: '', previousChit: '', amount: '', date: localToday(), note: '' })}>{L('Add bad debt', 'வராக்கடன் சேர்')}</button>}</div>
        {error && <div className="alert" role="alert">{error}</div>}
        {add && <div className="box" style={{ display: 'grid', gap: 8, margin: '8px 0' }}>
          <label>{L('Member (if in the members list)', 'உறுப்பினர் (பட்டியலில் இருந்தால்)')}<SearchSelect L={L} ariaLabel="Member" value={add.memberId} emptyLabel={L('Not a member: type the name', 'உறுப்பினர் இல்லை: பெயர் தட்டச்சு')} onChange={v => setAdd(a => ({ ...a, memberId: v }))}
            options={people.map(m => ({ value: m.id, label: `${m.name} · ${m.phone || ''}` }))} /></label>
          {!add.memberId && <label>{L('Name', 'பெயர்')}<input value={add.name} onChange={e => setAdd(a => ({ ...a, name: e.target.value }))} /></label>}
          <label>{L('Shop number', 'கடை எண்')}<input value={add.shopNo} onChange={e => setAdd(a => ({ ...a, shopNo: e.target.value }))} /></label>
          <label>{L('Completed chit it was left in', 'எந்த முடிந்த சீட்டில்')}<input value={add.previousChit} onChange={e => setAdd(a => ({ ...a, previousChit: e.target.value }))} placeholder={L('Chit name or number', 'சீட்டு பெயர் / எண்')} /></label>
          <label>{L('Amount owed (₹)', 'தர வேண்டிய தொகை (₹)')}<input inputMode="decimal" value={add.amount} onChange={e => setAdd(a => ({ ...a, amount: e.target.value }))} /></label>
          <label>{L('Date', 'தேதி')}<input type="date" value={add.date} onChange={e => setAdd(a => ({ ...a, date: e.target.value }))} /></label>
          <label>{L('Note', 'குறிப்பு')}<input value={add.note} onChange={e => setAdd(a => ({ ...a, note: e.target.value }))} /></label>
          <div><button type="button" className="btn pri" disabled={busy || !add.amount || (!add.memberId && !add.name.trim())} onClick={() => run('/chit/bad-debts', add, L('Bad debt added', 'வராக்கடன் சேர்க்கப்பட்டது'), () => setAdd(null))}>{L('Save', 'சேமி')}</button> <button type="button" className="btn" onClick={() => setAdd(null)}>{L('Cancel', 'ரத்து')}</button></div>
        </div>}
        {!r ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p> : !rows.length ? <p className="note">{L('Nothing here.', 'எதுவும் இல்லை.')}</p> : <div className="scroll"><table>
          <thead><tr><th className="l">{L('Member · previous chit', 'உறுப்பினர் · முந்தைய சீட்டு')}</th><th>{L('Owed', 'தர வேண்டியது')}</th><th>{L('Collected', 'வசூலானது')}</th><th>{L('Balance', 'மீதம்')}</th><th /></tr></thead>
          <tbody>{rows.map(x => <React.Fragment key={x.id}><tr>
            <td className="l" style={{ whiteSpace: 'normal' }}><b>{x.name}</b>{x.memberId ? '' : <span className="sub"> · {L('not a member', 'உறுப்பினர் இல்லை')}</span>}<br /><span className="sub">{x.shopNo ? L('Shop ', 'கடை ') + x.shopNo + ' · ' : ''}{x.previousChit || '—'} · {dateText(x.date)}{x.note ? ' · ' + x.note : ''}</span></td>
            <td>{paiseINR(x.amountPaise)}</td><td className="pos">{paiseINR(x.collectedPaise)}</td><td className={x.balancePaise ? 'neg' : 'pos'}><b>{paiseINR(x.balancePaise)}</b></td>
            <td className="r">{canCollect && x.balancePaise > 0 ? <button type="button" className="btn" onClick={() => setAct(act && act.id === x.id ? null : { id: x.id, amount: '', date: localToday(), mode: 'cash', note: '', reason: '' })}>{L('Collect', 'வசூல்')}</button>
              : x.entries.length > 0 && <button type="button" className="btn" onClick={() => setAct(act && act.id === x.id ? null : { id: x.id, amount: '', date: localToday(), mode: 'cash', note: '', reason: '' })}>{L('Collections', 'வசூல்கள்')}</button>}</td></tr>
            {act && act.id === x.id && <tr><td colSpan="5" className="l" style={{ display: 'table-cell' }}><div style={{ display: 'grid', gap: 8 }}>
              {canCollect && x.balancePaise > 0 && <>
              <label>{L('Amount (₹)', 'தொகை (₹)')}<input inputMode="decimal" value={act.amount} placeholder={String(x.balancePaise / 100)} onChange={e => setAct(a => ({ ...a, amount: e.target.value }))} /></label>
              <label>{L('Date', 'தேதி')}<input type="date" value={act.date} onChange={e => setAct(a => ({ ...a, date: e.target.value }))} /></label>
              <label>{L('How', 'எப்படி')}<select value={act.mode} onChange={e => setAct(a => ({ ...a, mode: e.target.value }))}>{MODES.map(([k, en, ta]) => <option key={k} value={k}>{L(en, ta)}</option>)}</select></label>
              <label>{L('Remarks (optional)', 'குறிப்பு (விருப்பம்)')}<input value={act.note} maxLength={200} placeholder={L('Anything to note about this collection', 'இந்த வசூல் பற்றிய குறிப்பு')} onChange={e => setAct(a => ({ ...a, note: e.target.value }))} /></label>
              <div><button type="button" className="btn pri collect" disabled={busy || !act.amount} onClick={() => run(`/chit/bad-debts/${x.id}/collect`, { amount: act.amount, date: act.date, mode: act.mode, note: act.note.trim() }, L('Collected', 'வசூலானது'), () => setAct(null))}>{L('Save collection', 'வசூலைச் சேமி')}</button></div></>}
              {x.entries.length > 0 && <div className="sub">{x.entries.map(e => <div key={e.id} style={e.status === 'reversed' ? { textDecoration: 'line-through' } : null}>{dateText(e.date)} · {paiseINR(e.amountPaise)} · {e.mode} · {e.receiptNo}{e.note ? <> · <i>{e.note}</i></> : null}
                {canEdit && isSuperAdmin() && e.status === 'held' && <> <button type="button" className="btn" disabled={busy || act.reason.trim().length < 3} title={L('Type a reason below first', 'முதலில் காரணம் எழுதவும்')} onClick={() => run(`/chit/bad-debts/${x.id}/entries/${e.id}/reverse`, { reason: act.reason.trim() }, L('Collection reversed', 'வசூல் ரத்தானது'))}>{L('Reverse', 'ரத்து')}</button></>}</div>)}
                {canEdit && isSuperAdmin() && <input aria-label={L('Reason', 'காரணம்')} placeholder={L('Reason (to reverse)', 'காரணம் (ரத்து செய்ய)')} value={act.reason} onChange={e => setAct(a => ({ ...a, reason: e.target.value }))} />}</div>}
            </div></td></tr>}</React.Fragment>)}</tbody></table></div>}
      </div>
    </div>
  );
}
