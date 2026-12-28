import React, { useState } from 'react';
import { calcMonth, dueDate, inr, monthCount, monthName } from './calc.js';
import { DAYS_GUIDE, defaultMonth, monthPayments } from './payments.js';
import PayForm from './PayForm.jsx';
import { ConfirmButton } from './ui.jsx';
import { fmtDate } from '../utils/format.js';

// Record what members pay towards each month of the group, monthly or daily, and see who still owes what.
export default function PaymentsTab({ group: g, ...rest }) {
  const [month, setMonth] = useState(() => defaultMonth(g));
  const n = monthCount(g);
  return (
    <MonthPayments group={g} month={month} {...rest}>
      <div className="row">
        <label>Month
          <select value={month} onChange={e => setMonth(Number(e.target.value))}>
            {Array.from({ length: n }, (_, i) => i + 1).map(m => <option key={m} value={m}>{monthName(g, m)}{calcMonth(g, m).entered ? '' : ' (auction not entered)'}</option>)}
          </select>
        </label>
      </div>
    </MonthPayments>
  );
}

// One month's members, the record-a-payment form and the payments taken. Also opened from the auction sheet.
// canApprove: the user may record an advance above a month's balance and reverse any receipt; user: their username.
export function MonthPayments({ group: g, month, clientName, payments, today, readOnly, onAdd, onReverse, onDelete, canApprove, user, children }) {
  const [cid, setCid] = useState(''); // the member a payment is being recorded for
  const [reversing, setReversing] = useState(null); // { id, reason } of the receipt being reversed
  const [shown, setShown] = useState(month);
  if (shown !== month) { setShown(month); setCid(''); } // a new month starts with no member picked

  if (!payments) return <div className="panel">{children}<p className="note">Loading payments…</p></div>;
  const view = monthPayments(g, month, payments);
  const picked = view.rows.find(r => r.cid === cid);
  const list = payments.filter(p => p.month === month).sort((a, b) => b.date.localeCompare(a.date) || String(b.receiptNo).localeCompare(String(a.receiptNo), 'en', { numeric: true }));
  const valid = list.filter(p => !p.voided);
  const due = dueDate(g, month);
  // Anyone may reverse their own receipt on the day; others need Auction chit approvals (the server checks again).
  const mayReverse = p => !readOnly && !p.voided && (canApprove || (p.by === user && p.date === today));
  const record = r => setCid(r.cid);

  return (
    <>
      <div className="panel">
        {children}
        {view.entered ? (
          <div className="facts">
            <div><b>{inr(view.due)}</b><span>Due from each member</span></div>
            <div><b>{inr(view.totals.due)}</b><span>Due in all</span></div>
            <div><b>{inr(view.totals.paid)}</b><span>Received</span></div>
            <div><b className={view.totals.short > 0 ? 'neg' : 'pos'}>{inr(view.totals.short)}</b><span>Still to collect</span></div>
          </div>
        ) : (
          <p className="note">The auction for {monthName(g, month)} is not entered yet, so the amount due is not known. You can still record payments.</p>
        )}
        {due && <p className="note">Installment due on {fmtDate(due)}.</p>}
        {view.rows.length === 0 ? <p className="note">No member pays month {month}. Set the months each member pays under Group &amp; members.</p> : (
          <div className="scroll">
            <table>
              <thead><tr><th className="l">Member</th><th>Pays</th><th>Due</th><th>Paid</th><th>Balance</th><th></th></tr></thead>
              <tbody>
                {view.rows.map(r => (
                  <tr key={r.cid}>
                    <td className="l">{clientName(r.cid)}</td>
                    <td>{r.pays === 'daily' ? <span className="tag">Daily{r.guide ? ` · about ${inr(r.guide)} a day` : ''}</span> : 'Monthly'}</td>
                    <td>{r.due === null ? '·' : inr(r.due)}</td>
                    <td>{r.paid ? inr(r.paid) : '·'}{r.count > 1 ? <span className="note"> ({r.count})</span> : ''}</td>
                    <td className={r.status === 'paid' ? 'pos' : r.status === 'open' ? '' : 'neg'}>
                      {r.balance === null ? '·' : r.balance < 0 ? `${inr(-r.balance)} advance` : r.balance === 0 ? 'Paid' : inr(r.balance)}
                    </td>
                    <td>{!readOnly && <button type="button" className="btn sm pri collect" onClick={() => record(r)}>Record payment</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {view.rows.some(r => r.pays === 'daily') && <p className="note">Daily payers pay small amounts on different days; every payment is added up against the month's amount. The daily figure is a guide: the month's amount spread over {DAYS_GUIDE} days.</p>}
      </div>

      {!readOnly && picked && (
        <PayForm key={picked.cid + ':' + month} g={g} cid={picked.cid} name={clientName(picked.cid)} payments={payments} today={today} initialMonth={month}
          canApprove={canApprove} onAdd={onAdd} onDelete={onDelete} onDone={() => setCid('')} onCancel={() => setCid('')}>
          <h2>Record a payment from {clientName(picked.cid)}</h2>
          <p className="note">Tick the months it is for: pending months are listed, and one amount is spread over them oldest first. The date received can be in another month.</p>
        </PayForm>
      )}

      <div className="panel">
        <h2>Payments for {monthName(g, month)}</h2>
        {list.length === 0 ? <p className="note">No payments recorded for this month yet.</p> : (
          <div className="scroll">
            <table>
              <thead><tr><th className="l">Date</th><th className="l">Receipt</th><th className="l">Member</th><th>Amount</th><th className="l">Paid by</th><th className="l">Collector / note</th><th className="l">Status</th><th></th></tr></thead>
              <tbody>
                {list.map(p => (
                  <tr key={p.id} className={p.voided ? 'reversed' : ''}>
                    <td className="l">{fmtDate(p.date)}{p.time ? <div className="note">{p.time}</div> : null}</td>
                    <td className="l">{p.receiptNo || '·'}</td>
                    <td className="l">{clientName(p.cid)}</td><td>{inr(p.amount)}</td>
                    <td className="l">{p.mode}{p.ref ? <div className="note">Ref {p.ref}</div> : null}</td>
                    <td className="l">{[p.collector, p.by].filter(Boolean).join(' · ')}{p.note ? <div className="note">{p.note}</div> : null}{p.advance ? <div className="note">Advance: {p.advanceReason}</div> : null}</td>
                    <td className="l">{p.voided ? <><span className="tag rev">Reversed</span><div className="note">{p.voidReason} · {p.voidedBy}, {fmtDate(p.voidDate)}</div></> : <span className="tag ok">Completed</span>}</td>
                    <td>{mayReverse(p) && (reversing && reversing.id === p.id ? (
                      <form className="rev-form" onSubmit={async e => { e.preventDefault(); if (await onReverse(p.id, reversing.reason)) setReversing(null); }}>
                        <input value={reversing.reason} maxLength="120" required autoFocus placeholder="Reason" aria-label="Reason for reversing" onChange={e => setReversing({ ...reversing, reason: e.target.value })} />
                        <button className="btn sm ac-danger">Reverse</button> <button type="button" className="btn sm ghost" onClick={() => setReversing(null)}>Keep</button>
                      </form>
                    ) : <button type="button" className="btn sm ac-danger" onClick={() => setReversing({ id: p.id, reason: '' })}>Reverse</button>)}
                      {!readOnly && canApprove && onDelete && !(reversing && reversing.id === p.id) && <> <ConfirmButton label="Delete" confirmLabel="Confirm delete" onConfirm={() => onDelete(p.id)} /></>}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td className="l" colSpan="3">Total (reversed receipts not counted)</td><td>{inr(valid.reduce((t, p) => t + p.amount, 0))}</td><td colSpan="4" /></tr></tfoot>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
