import React, { useEffect, useMemo, useState } from 'react';
import { calcMonth, inr, monthCount, monthName } from './calc.js';
import { STATUS, collectionRows, currentMonth, filterRows, receiptText, summarise, waNumber } from './collection.js';
import { monthPayments } from './payments.js';
import PayForm from './PayForm.jsx';
import { fmtDate } from '../utils/format.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Print one receipt from a small window of its own, so the rest of the page is not printed with it.
function printReceipt(text) {
  const w = window.open('', '_blank', 'width=420,height=560');
  if (!w) return false;
  w.document.write(`<!doctype html><title>Receipt</title><body style="font:15px/1.6 sans-serif;padding:24px"><pre style="font:inherit;white-space:pre-wrap">${esc(text)}</pre></body>`);
  w.document.close(); w.focus(); w.print();
  return true;
}

// Who owes what for one month, with a Collect window that keeps you on this page.
export default function CollectionTab({ group: g, clients, clientName, payments, today, readOnly, business, onAdd, onDelete, canApprove }) {
  const n = monthCount(g);
  const [month, setMonth] = useState(() => currentMonth(g, today));
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [pays, setPays] = useState('all');
  const [collecting, setCollecting] = useState(null); // the row being collected from
  const [done, setDone] = useState(null); // the payment just saved, shown as a receipt

  const view = useMemo(() => (payments ? collectionRows(g, month, payments, clients, today) : null), [g, month, payments, clients, today]);
  if (!payments || !view) return <div className="panel"><p className="note">Loading payments…</p></div>;
  const sum = summarise(view.rows), shown = filterRows(view.rows, { q, status, pays });
  const close = () => { setCollecting(null); setDone(null); };

  return (
    <>
      <div className="panel">
        <div className="row">
          <label>Month
            <select value={month} onChange={e => setMonth(Number(e.target.value))}>
              {Array.from({ length: n }, (_, i) => i + 1).map(m => <option key={m} value={m}>{monthName(g, m)}{calcMonth(g, m).entered ? '' : ' (auction not entered)'}</option>)}
            </select>
          </label>
          <label>Search<input type="search" value={q} placeholder="Name, phone or ticket" onChange={e => setQ(e.target.value)} /></label>
          <label>Status
            <select value={status} onChange={e => setStatus(e.target.value)}>
              <option value="all">All</option><option value="due">Not fully paid</option>
              {Object.keys(STATUS).map(k => <option key={k} value={k}>{STATUS[k]}</option>)}
            </select>
          </label>
          <label>Pays
            <select value={pays} onChange={e => setPays(e.target.value)}><option value="all">All</option><option value="monthly">Monthly</option><option value="daily">Daily</option></select>
          </label>
        </div>
        {view.entered ? (
          <div className="facts">
            <div><b>{inr(view.totals.due)}</b><span>To collect</span></div>
            <div><b>{inr(view.totals.paid)}</b><span>Collected</span></div>
            <div><b className={view.totals.short > 0 ? 'neg' : 'pos'}>{inr(view.totals.short)}</b><span>Pending</span></div>
            <div><b>{sum.paid} of {sum.members}</b><span>Members paid</span></div>
            <div><b className={sum.overdue ? 'neg' : ''}>{sum.overdue}</b><span>Overdue</span></div>
            <div><b>{view.dueDate ? fmtDate(view.dueDate) : '·'}</b><span>Due date</span></div>
          </div>
        ) : <p className="note">The auction for {monthName(g, month)} is not entered yet, so the amount due is not known. You can still record payments.</p>}
        {view.rows.length === 0 ? <p className="note">No member pays this month. Set the months each member pays under Group &amp; members.</p> : shown.length === 0 ? <p className="note">No member matches.</p> : (
          <div className="scroll">
            <table>
              <thead><tr><th className="l">Ticket</th><th className="l">Member</th><th className="l">Phone</th><th>Pays</th><th>Due</th><th>Paid</th><th>Balance</th><th className="l">Last paid</th><th className="l">Status</th><th></th></tr></thead>
              <tbody>
                {shown.map(r => (
                  <tr key={r.cid}>
                    <td className="l">{r.ticket || '·'}</td><td className="l">{r.name}</td><td className="l">{r.phone || '·'}</td>
                    <td>{r.pays === 'daily' ? 'Daily' : 'Monthly'}</td>
                    <td>{r.due === null ? '·' : inr(r.due)}</td><td>{r.paid ? inr(r.paid) : '·'}</td>
                    <td className={r.status === 'overdue' ? 'neg' : ''}>{r.balance === null ? '·' : r.balance < 0 ? `${inr(-r.balance)} advance` : inr(r.balance)}</td>
                    <td className="l">{r.last ? fmtDate(r.last) : '·'}</td>
                    <td className="l"><span className={'tag st-' + r.status}>{STATUS[r.status]}</span></td>
                    <td>{!readOnly && <button type="button" className="btn sm pri collect" onClick={() => { setDone(null); setCollecting(r); }}>Collect</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {collecting && (
        <Collect key={collecting.cid} g={g} month={month} row={view.rows.find(r => r.cid === collecting.cid) || collecting} payments={payments} today={today} business={business}
          canApprove={canApprove} done={done} onAdd={onAdd} onDelete={onDelete} onDone={setDone} onClose={close} clientName={clientName} />
      )}
    </>
  );
}

// The Collect window: the payment form (months to pay, history), then the receipt(s) to print or send on WhatsApp.
function Collect({ g, month, row, payments, today, business, canApprove, done, onAdd, onDelete, onDone, onClose, clientName }) {
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const name = clientName(row.cid);

  let body;
  if (done) {
    // One receipt per month paid; each shows what is still owed for its month now.
    const text = done.map(p => { const r = monthPayments(g, p.month, payments).rows.find(x => x.cid === row.cid); return receiptText(business, g, name, p, r && r.balance !== null ? r.balance : 0); }).join('\n- - - - -\n');
    const wa = waNumber(row.phone);
    body = (
      <>
        <h2>{done.length > 1 ? `${done.length} receipts` : `Receipt ${done[0].receiptNo || ''}`}</h2>
        <pre className="ac-receipt">{text}</pre>
        <div className="row">
          <button type="button" className="btn pri" onClick={() => printReceipt(text)}>Print</button>
          <button type="button" className="btn wa" title={wa ? 'Send to ' + row.phone : 'No valid phone number: pick the member in WhatsApp'}
            onClick={() => window.open(`https://wa.me/${wa}?text=${encodeURIComponent(text)}`, '_blank', 'noopener')}>Share on WhatsApp</button>
          <button type="button" className="btn ghost" onClick={onClose}>Done</button>
        </div>
      </>
    );
  } else {
    body = (
      <PayForm g={g} cid={row.cid} name={name} payments={payments} today={today} initialMonth={month} canApprove={canApprove} onAdd={onAdd} onDelete={onDelete} onDone={onDone} onCancel={onClose}>
        <h2>Collect from {name}</h2>
        <p className="note">Opened on {monthName(g, month)}. Tick every month this payment is for; one amount is spread over them oldest first.</p>
      </PayForm>
    );
  }
  return <div className="ac-ov" role="dialog" aria-modal="true" onMouseDown={e => e.target === e.currentTarget && onClose()}><div className="ac-modal">{body}</div></div>;
}
