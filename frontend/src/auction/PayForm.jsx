import React, { useRef, useState } from 'react';
import { inr, monthName } from './calc.js';
import { MODES } from './payments.js';
import { allocate, isPending, memberMonths, owedIn } from './allocate.js';
import { fmtDate } from '../utils/format.js';
import { ConfirmButton } from './ui.jsx';

const fresh = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random());

// Record what a member pays: choose the month or months it is for (pending ones are listed), and one amount is spread over
// them oldest first. One payment (own receipt number) is saved per month. The member's payment history is shown below.
// onAdd(body) saves one payment and answers with it (or null when it was refused); onDone(saved) gets them all.
export default function PayForm({ g, cid, name, payments, today, initialMonth, canApprove, onAdd, onDelete, onDone, onCancel, children }) {
  const all = memberMonths(g, cid, payments), pending = all.filter(isPending);
  const [showPaid, setShowPaid] = useState(false); // approvers may also pick a month already paid, to record an advance
  const listed = showPaid ? all : pending;
  const [sel, setSel] = useState(() => new Set(pending.some(r => r.month === initialMonth) ? [initialMonth] : pending[0] ? [pending[0].month] : []));
  const [f, setF] = useState({ date: today, amount: '', mode: MODES[0], ref: '', note: '', advanceReason: '' });
  const [touched, setTouched] = useState(false); // once the amount is typed, choosing months no longer rewrites it
  const [busy, setBusy] = useState(false), [note, setNote] = useState('');
  const keys = useRef({}); // one key per month for this attempt, so a retry after a slow network never records a month twice
  const keyFor = m => (keys.current[m] = keys.current[m] || fresh());

  const chosen = listed.filter(r => sel.has(r.month));
  const owed = owedIn(chosen), unknown = chosen.some(r => r.balance === null);
  const only = chosen.length === 1 ? chosen[0] : null;
  // The suggestion: a daily payer's usual day for a single month, otherwise what the months chosen still owe.
  const suggested = only && only.pays === 'daily' && only.guide ? Math.min(only.guide, only.balance === null ? only.guide : Math.max(only.balance, 0) || only.guide) : owed;
  const amountText = touched ? f.amount : (suggested > 0 ? String(suggested) : '');
  const amount = Number(amountText), { parts, leftover } = amount > 0 ? allocate(amount, chosen) : { parts: [], leftover: 0 };
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const toggle = m => { const s = new Set(sel); s.has(m) ? s.delete(m) : s.add(m); setSel(s); setNote(''); };
  const needsReason = leftover > 0;
  const blocked = !chosen.length || !(amount > 0) || (leftover > 0 && !(canApprove && f.advanceReason.trim()));

  const save = async e => {
    e.preventDefault();
    if (blocked) return;
    setBusy(true); setNote('');
    const list = parts.map(p => ({ cid, month: p.month, date: f.date, amount: p.amount, mode: f.mode, ref: f.ref, note: f.note, key: keyFor(p.month) }));
    if (leftover > 0) { // more than the months owe: the rest goes on the last month as an advance
      const last = chosen[chosen.length - 1], at = list.find(b => b.month === last.month);
      if (at) { at.amount = Math.round((at.amount + leftover) * 100) / 100; Object.assign(at, { advance: true, advanceReason: f.advanceReason }); }
      else list.push({ cid, month: last.month, date: f.date, amount: leftover, mode: f.mode, ref: f.ref, note: f.note, key: keyFor(last.month), advance: true, advanceReason: f.advanceReason });
    }
    const saved = [];
    for (const body of list) { const p = await onAdd(body); if (!p) break; saved.push(p); }
    setBusy(false);
    if (saved.length === list.length) { keys.current = {}; onDone(saved); }
    else if (saved.length) { setTouched(false); setNote(`${saved.length} of ${list.length} months were saved (${saved.map(p => monthName(g, p.month)).join(', ')}). The rest was not: check the message above and save the remainder again.`); }
  };

  const mine = payments.filter(p => p.cid === cid).sort((a, b) => b.date.localeCompare(a.date) || String(b.receiptNo).localeCompare(String(a.receiptNo), 'en', { numeric: true }));
  return (
    <form className="panel ac-collect" onSubmit={save}>
      {children}
      <fieldset className="ac-months">
        <legend>Which months is it for?</legend>
        {listed.length === 0 ? <p className="note">Nothing is pending for {name}: every month is paid.</p> : listed.map(r => (
          <label className="check-inline" key={r.month}>
            <input type="checkbox" checked={sel.has(r.month)} onChange={() => toggle(r.month)} />
            <span><b>{r.label}</b>{r.dueDate ? ` · due ${fmtDate(r.dueDate)}` : ''} · {r.balance === null ? 'auction not entered: amount not known yet' : r.balance > 0 ? `${inr(r.balance)} pending` : r.balance === 0 ? 'paid' : `${inr(-r.balance)} advance`}</span>
          </label>
        ))}
        <div className="row">
          {pending.filter(r => r.balance !== null).length > 1 && <button type="button" className="btn sm" onClick={() => { setSel(new Set(pending.filter(r => r.balance !== null).map(r => r.month))); setTouched(false); }}>All pending months</button>}
          {sel.size > 0 && <button type="button" className="btn sm ghost" onClick={() => { setSel(new Set()); setTouched(false); }}>Clear</button>}
          {canApprove && all.length > pending.length && <label className="check-inline"><input type="checkbox" checked={showPaid} onChange={e => setShowPaid(e.target.checked)} /> Also show paid months (advance)</label>}
        </div>
      </fieldset>
      <div className="row">
        <label>Date received<input type="date" value={f.date} max={today} onChange={set('date')} required /></label>
        <label>Amount (₹)<input type="number" min="0.01" step="0.01" value={amountText} onChange={e => { setTouched(true); setF({ ...f, amount: e.target.value }); }} required autoFocus inputMode="decimal" /></label>
        <label>Paid by<select value={f.mode} onChange={set('mode')}>{MODES.map(x => <option key={x}>{x}</option>)}</select></label>
        {f.mode !== 'Cash' && <label>Transaction ref.<input value={f.ref} maxLength="60" placeholder="UPI / bank reference" onChange={set('ref')} /></label>}
        <label>Note<input value={f.note} maxLength="80" placeholder="Optional" onChange={set('note')} /></label>
      </div>
      {chosen.length > 1 && parts.length > 0 && <p className="note">This is saved as {parts.length} payment{parts.length === 1 ? '' : 's'}, one receipt each: {parts.map(p => `${monthName(g, p.month)} ${inr(p.amount)}`).join(' · ')}.</p>}
      {amount > 0 && chosen.length > 0 && !unknown && amount < owed && <p className="note">{inr(owed - amount)} will still be pending after this.</p>}
      {needsReason && (canApprove ? (
        <div className="row">
          <span className="note">{inr(leftover)} is more than the chosen months need: it is recorded as an advance.</span>
          <label>Reason<input value={f.advanceReason} maxLength="120" required placeholder="Why more than is owed" onChange={set('advanceReason')} /></label>
        </div>
      ) : <p className="note neg">The months chosen need only {inr(owed)}. Choose more months, or ask someone with Auction chit approvals to take more.</p>)}
      {note && <p className="note neg">{note}</p>}
      <div className="row">
        <button className="btn pri collect" disabled={busy || blocked}>{parts.length > 1 ? `Save ${parts.length} payments` : 'Save payment'}</button>
        {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>}
      </div>
      <h3>Payment history: {name}</h3>
      {mine.length === 0 ? <p className="note">No payments yet.</p> : (
        <div className="scroll">
          <table>
            <thead><tr><th className="l">Date</th><th className="l">Receipt</th><th className="l">For month</th><th>Amount</th><th className="l">Paid by</th><th className="l">Status</th>{canApprove && onDelete && <th></th>}</tr></thead>
            <tbody>
              {mine.map(p => (
                <tr key={p.id} className={p.voided ? 'reversed' : ''}>
                  <td className="l">{fmtDate(p.date)}{p.time ? ` ${p.time}` : ''}</td><td className="l">{p.receiptNo || '·'}</td><td className="l">{monthName(g, p.month)}</td>
                  <td>{inr(p.amount)}</td><td className="l">{p.mode}{p.ref ? ` · ${p.ref}` : ''}</td>
                  <td className="l">{p.voided ? `Reversed: ${p.voidReason || ''}` : p.advance ? 'Advance' : 'Completed'}</td>
                  {canApprove && onDelete && <td><ConfirmButton label="Delete" confirmLabel="Confirm delete" onConfirm={() => onDelete(p.id)} /></td>}
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td className="l" colSpan="3">Total (reversed not counted)</td><td>{inr(mine.filter(p => !p.voided).reduce((t, p) => t + p.amount, 0))}</td><td colSpan={canApprove && onDelete ? 3 : 2} /></tr></tfoot>
          </table>
        </div>
      )}
    </form>
  );
}
