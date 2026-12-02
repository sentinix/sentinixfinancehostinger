import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { isSuperAdmin } from '../utils/superAdmin.js';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText, localToday } from '../chit/chitBook.js';

const ORD = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

// Chit → Extra auctions: every group with two or more auctions in the same month. The month's collection is not enough for every payout, so the rest is taken from the
// cash in hand: enter how much, against the extra winner. The Final report takes it off from the day after, less what the members pay back through the month left with
// no winner (GET /chit/extra-auctions, POST /chit/auctions/:id/cash-draw, POST /chit/cash-draws/:id/reverse).
export default function ChitExtraAuctions({ L, canEdit, toast }) {
  const [r, setR] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [form, setForm] = useState(null), [undo, setUndo] = useState(null);
  const load = useCallback(() => api('/chit/extra-auctions').then(x => { setR(x); setError(''); }).catch(e => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const run = async (path, body, done) => { setBusy(true); setError(''); try { await api(path, 'POST', body); toast?.(done); setForm(null); setUndo(null); await load(); } catch (e) { setError(e.message); } setBusy(false); };
  const sum = k => (r ? r.groups.reduce((s, g) => s + g.cashInHand[k], 0) : 0);
  return (
    <div className="grid" style={{ gap: 14 }}>
      {r && <Tiles>
        <Tile label={L('Groups with extra auctions', 'கூடுதல் ஏலம் உள்ள குழுக்கள்')} value={r.groups.length} />
        <Tile label={L('Taken from cash in hand', 'கையிருப்பிலிருந்து எடுத்தது')} value={paiseINR(sum('takenPaise'))} />
        <Tile label={L('Paid back', 'திரும்ப வந்தது')} value={paiseINR(sum('repaidPaise'))} className="pos" />
        <Tile label={L('Still to come back', 'இன்னும் வர வேண்டியது')} value={paiseINR(sum('outstandingPaise'))} className={sum('outstandingPaise') ? 'neg' : ''} />
      </Tiles>}
      {error && <div className="alert" role="alert">{error}</div>}
      {!r ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p> : !r.groups.length ? <div className="panel"><p className="note">{L('No group has two or more auctions in the same month.', 'ஒரே மாதத்தில் இரண்டு ஏலங்கள் உள்ள குழு இல்லை.')}</p></div>
        : r.groups.map(g => <div key={g.groupId} className="panel">
          <div className="head"><h2>{g.groupName}{g.groupNumber ? ` · ${g.groupNumber}` : ''}</h2>
            <span className="sub">{L('Taken', 'எடுத்தது')} {paiseINR(g.cashInHand.takenPaise)} · {L('paid back', 'திரும்ப வந்தது')} {paiseINR(g.cashInHand.repaidPaise)} · <b className={g.cashInHand.outstandingPaise ? 'neg' : ''}>{L('still out', 'நிலுவை')} {paiseINR(g.cashInHand.outstandingPaise)}</b>
              {g.cashInHand.recoveryMonths.length > 0 && <> · {L('paid back through', 'திரும்ப வருவது')} {g.cashInHand.recoveryMonths.map(ORD).join(', ')} {L('month (no winner)', 'மாதம் (வெற்றியாளர் இல்லை)')}</>}</span></div>
          {g.months.map(m => <div key={m.month} className="box" style={{ margin: '8px 0' }}>
            <p style={{ margin: '0 0 6px' }}><b>{ORD(m.month)} {L('month', 'மாதம்')}</b> <span className="sub">· {dateText(m.date)} · {m.auctions.length} {L('auctions', 'ஏலங்கள்')} · {L('collected', 'வசூல்')} {paiseINR(m.collectedPaise)} · {L('payouts', 'ஏலத் தொகை')} {paiseINR(m.payablePaise)}</span>
              {m.shortPaise > 0 && <span className="neg"> · {L('short', 'குறைவு')} {paiseINR(m.shortPaise)}</span>}</p>
            <div className="scroll"><table>
              <thead><tr><th className="l">{L('Winner', 'வெற்றியாளர்')}</th><th className="l">{L('Date', 'தேதி')}</th><th>{L('Payout', 'ஏலத் தொகை')}</th><th>{L('Paid', 'கொடுத்தது')}</th><th>{L('From cash in hand', 'கையிருப்பிலிருந்து')}</th><th /></tr></thead>
              <tbody>{m.auctions.map((a, i) => <React.Fragment key={a.id}><tr>
                <td className="l">{a.winnerName}{a.companyWin ? <span className="sub"> · {L('company', 'நிறுவனம்')}</span> : null}{a.heldByCompany ? <span className="sub"> · {L('kept by the company', 'நிறுவனம் வைத்தது')}</span> : null}</td>
                <td className="l">{dateText(a.date)}</td><td>{paiseINR(a.netPayablePaise)}</td><td>{paiseINR(a.paidPaise)}</td>
                <td>{a.draw ? <b>{paiseINR(a.draw.amountPaise)}</b> : '–'}{a.draw && <><br /><span className="sub">{dateText(a.draw.date)}{a.draw.note ? ' · ' + a.draw.note : ''}</span></>}</td>
                <td className="r">{canEdit && !a.draw && <button type="button" className={'btn' + (i > 0 ? ' pri' : '')} onClick={() => setForm(form && form.id === a.id ? null : { id: a.id, amount: i > 0 && m.shortPaise ? String(Math.min(m.shortPaise, a.netPayablePaise) / 100) : '', date: a.date > localToday() ? localToday() : a.date, note: '' })}>{L('Enter cash in hand', 'கையிருப்பு பதிவு')}</button>}
                  {canEdit && isSuperAdmin() && a.draw && <button type="button" className="btn" onClick={() => setUndo(undo && undo.id === a.draw.id ? null : { id: a.draw.id, reason: '' })}>{L('Reverse', 'ரத்து')}</button>}</td></tr>
                {form && form.id === a.id && <tr><td colSpan="6" className="l" style={{ display: 'table-cell' }}><div style={{ display: 'grid', gap: 8, maxWidth: 420 }}>
                  <label>{L(`How much of ${a.winnerName}'s payout came from the cash in hand (₹)`, 'கையிருப்பிலிருந்து எடுத்த தொகை (₹)')}<input inputMode="decimal" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} /></label>
                  <label>{L('Date it was taken', 'எடுத்த தேதி')}<input type="date" value={form.date} max={localToday()} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} /></label>
                  <label>{L('Note', 'குறிப்பு')}<input value={form.note} maxLength="200" onChange={e => setForm(f => ({ ...f, note: e.target.value }))} /></label>
                  <p className="note" style={{ margin: 0 }}>{L('The Final report takes it off from the day after, until the members pay it back through the month left with no winner.', 'அடுத்த நாளிலிருந்து இறுதி அறிக்கையில் கழிக்கப்படும்.')}</p>
                  <div><button type="button" className="btn pri" disabled={busy || !form.amount} onClick={() => run(`/chit/auctions/${a.id}/cash-draw`, { amount: form.amount, date: form.date, note: form.note }, L('Cash in hand entered', 'கையிருப்பு பதிவானது'))}>{L('Save', 'சேமி')}</button> <button type="button" className="btn" onClick={() => setForm(null)}>{L('Cancel', 'ரத்து')}</button></div>
                </div></td></tr>}
                {undo && a.draw && undo.id === a.draw.id && <tr><td colSpan="6" className="l" style={{ display: 'table-cell' }}><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input aria-label={L('Reason', 'காரணம்')} placeholder={L('Reason (at least 5 letters)', 'காரணம்')} value={undo.reason} onChange={e => setUndo(u => ({ ...u, reason: e.target.value }))} style={{ maxWidth: 320 }} />
                  <button type="button" className="btn" disabled={busy || undo.reason.trim().length < 5} onClick={() => run(`/chit/cash-draws/${a.draw.id}/reverse`, { reason: undo.reason.trim() }, L('Reversed', 'ரத்தானது'))}>{L('Reverse entry', 'பதிவை ரத்து செய்')}</button></div></td></tr>}
              </React.Fragment>)}</tbody></table></div>
          </div>)}
          {g.reversed.length > 0 && <p className="sub">{L('Reversed', 'ரத்தானவை')}: {g.reversed.map(d => `${ORD(d.month)} · ${d.winnerName} · ${paiseINR(d.amountPaise)} (${d.reverseReason})`).join('; ')}</p>}
        </div>)}
    </div>
  );
}
