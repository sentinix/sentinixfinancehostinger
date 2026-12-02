import React, { useMemo, useRef, useState } from 'react';
import { inr, monthCount, monthName } from './calc.js';
import { STATUS } from './collection.js';
import { arrearsRows, historyRows, memberLedger, toCsv } from './ledger.js';
import { MODES } from './payments.js';
import { download, fmtDate } from '../utils/format.js';

// Print just one table, from a window of its own.
function printTable(title, node) {
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w || !node) return;
  w.document.write(`<!doctype html><title>${title}</title><style>body{font:13px sans-serif;padding:20px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:4px 8px;text-align:right}th.l,td.l{text-align:left}.reversed{color:#999;text-decoration:line-through}.noprint{display:none}</style><h2>${title}</h2>${node.outerHTML}`);
  w.document.close(); w.focus(); w.print();
}

// Member ledger, payment history and arrears for the chosen group, with print and CSV.
export default function LedgerTab({ group: g, clients, clientName, payments, today }) {
  const [view, setView] = useState('member');
  const [cid, setCid] = useState(g.members[0]?.cid || '');
  const ref = useRef(null);
  if (!payments) return <div className="panel"><p className="note">Loading payments…</p></div>;
  return (
    <div className="panel">
      <div className="row">
        {[['member', 'Member ledger'], ['history', 'Payment history'], ['arrears', 'Arrears']].map(([k, t]) =>
          <button key={k} type="button" className={'btn' + (view === k ? ' pri' : ' ghost')} onClick={() => setView(k)}>{t}</button>)}
      </div>
      {view === 'member' && <MemberView g={g} cid={cid} setCid={setCid} clients={clients} clientName={clientName} payments={payments} today={today} tref={ref} />}
      {view === 'history' && <HistoryView g={g} clientName={clientName} payments={payments} tref={ref} />}
      {view === 'arrears' && <ArrearsView g={g} clients={clients} payments={payments} today={today} tref={ref} />}
    </div>
  );
}

const Actions = ({ title, tref, onCsv }) => (
  <div className="row noprint">
    <button type="button" className="btn" onClick={() => printTable(title, tref.current)}>Print</button>
    <button type="button" className="btn" onClick={onCsv}>Download CSV</button>
  </div>
);

function MemberView({ g, cid, setCid, clients, clientName, payments, today, tref }) {
  const led = useMemo(() => (cid ? memberLedger(g, cid, payments, clients, today) : null), [g, cid, payments, clients, today]);
  const title = `${g.name} · ${clientName(cid)}`;
  const csv = () => download(`ledger-${clientName(cid)}.csv`, toCsv(
    [{ h: 'Month', k: 'label' }, { h: 'Due date', k: 'dueDate' }, { h: 'Due', k: 'due' }, { h: 'Paid', k: 'paid' }, { h: 'Balance', k: 'balance' }, { h: 'Status', k: 'status' }],
    led.months.map(m => ({ ...m, due: m.due ?? '', balance: m.balance ?? '', status: STATUS[m.status] }))));
  return (
    <>
      <div className="row">
        <label>Member<select value={cid} onChange={e => setCid(e.target.value)}>{g.members.map(m => <option key={m.cid} value={m.cid}>{clientName(m.cid)}{m.ticket ? ` · ticket ${m.ticket}` : ''}</option>)}</select></label>
        {led && <Actions title={title} tref={tref} onCsv={csv} />}
      </div>
      {!led ? <p className="note">This group has no members yet.</p> : (
        <>
          <div className="facts">
            <div><b>{inr(led.totals.due)}</b><span>Due so far</span></div>
            <div><b>{inr(led.totals.paid)}</b><span>Paid</span></div>
            <div><b className={led.totals.arrears ? 'neg' : 'pos'}>{inr(led.totals.arrears)}</b><span>Arrears</span></div>
            <div><b>{inr(led.totals.advance)}</b><span>Advance</span></div>
          </div>
          <div className="scroll">
            <table ref={tref}>
              <thead><tr><th className="l">Month</th><th className="l">Due date</th><th>Due</th><th>Paid</th><th>Balance</th><th className="l">Status</th><th className="l">Payments</th></tr></thead>
              <tbody>
                {led.months.map(m => (
                  <tr key={m.month}>
                    <td className="l">{m.label}</td><td className="l">{m.dueDate ? fmtDate(m.dueDate) : '·'}</td>
                    <td>{m.due === null ? '·' : inr(m.due)}</td><td>{m.paid ? inr(m.paid) : '·'}</td>
                    <td className={m.status === 'overdue' ? 'neg' : ''}>{m.balance === null ? '·' : m.balance < 0 ? `${inr(-m.balance)} advance` : inr(m.balance)}</td>
                    <td className="l"><span className={'tag st-' + m.status}>{STATUS[m.status]}</span></td>
                    <td className="l">{m.payments.length === 0 ? '·' : m.payments.map(p => (
                      <div key={p.id} className={p.voided ? 'reversed' : ''}>
                        {fmtDate(p.date)} · {inr(p.amount)} · {p.mode}{p.receiptNo ? ` · ${p.receiptNo}` : ''}{p.voided ? ` · reversed: ${p.voidReason || ''}` : ''}
                      </div>))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

function HistoryView({ g, clientName, payments, tref }) {
  const [f, setF] = useState({ from: '', to: '', month: 'all', collector: 'all', mode: 'all', cid: 'all' });
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const { rows, total } = useMemo(() => historyRows(payments, f), [payments, f]);
  const collectors = [...new Set(payments.map(p => p.collector).filter(Boolean))].sort();
  const csv = () => download(`payments-${g.name}.csv`, toCsv(
    [{ h: 'Date', k: 'date' }, { h: 'Time', k: 'time' }, { h: 'Receipt', k: 'receiptNo' }, { h: 'Member', k: 'name' }, { h: 'Month', k: 'monthLabel' }, { h: 'Amount', k: 'amount' }, { h: 'Mode', k: 'mode' }, { h: 'Reference', k: 'ref' }, { h: 'Collector', k: 'collector' }, { h: 'Status', k: 'status' }],
    rows.map(p => ({ ...p, name: clientName(p.cid), monthLabel: monthName(g, p.month), status: p.voided ? 'Reversed: ' + (p.voidReason || '') : 'Completed' }))));
  return (
    <>
      <div className="row">
        <label>From<input type="date" value={f.from} onChange={set('from')} /></label>
        <label>To<input type="date" value={f.to} onChange={set('to')} /></label>
        <label>Month<select value={f.month} onChange={set('month')}><option value="all">All</option>{Array.from({ length: monthCount(g) }, (_, i) => i + 1).map(m => <option key={m} value={m}>{monthName(g, m)}</option>)}</select></label>
        <label>Member<select value={f.cid} onChange={set('cid')}><option value="all">All</option>{g.members.map(m => <option key={m.cid} value={m.cid}>{clientName(m.cid)}</option>)}</select></label>
        <label>Collector<select value={f.collector} onChange={set('collector')}><option value="all">All</option>{collectors.map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Paid by<select value={f.mode} onChange={set('mode')}><option value="all">All</option>{MODES.map(m => <option key={m}>{m}</option>)}</select></label>
        <Actions title={`${g.name} · payments`} tref={tref} onCsv={csv} />
      </div>
      {rows.length === 0 ? <p className="note">No payments match.</p> : (
        <div className="scroll">
          <table ref={tref}>
            <thead><tr><th className="l">Date</th><th className="l">Receipt</th><th className="l">Member</th><th className="l">Month</th><th>Amount</th><th className="l">Paid by</th><th className="l">Collector</th><th className="l">Status</th></tr></thead>
            <tbody>
              {rows.map(p => (
                <tr key={p.id} className={p.voided ? 'reversed' : ''}>
                  <td className="l">{fmtDate(p.date)}{p.time ? ` ${p.time}` : ''}</td><td className="l">{p.receiptNo || '·'}</td><td className="l">{clientName(p.cid)}</td>
                  <td className="l">{monthName(g, p.month)}</td><td>{inr(p.amount)}</td>
                  <td className="l">{p.mode}{p.ref ? ` · ${p.ref}` : ''}</td><td className="l">{p.collector || p.by || '·'}</td>
                  <td className="l">{p.voided ? `Reversed: ${p.voidReason || ''}` : 'Completed'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td className="l" colSpan="4">Total ({rows.filter(p => !p.voided).length} payments, reversed not counted)</td><td>{inr(total)}</td><td colSpan="3" /></tr></tfoot>
          </table>
        </div>
      )}
    </>
  );
}

function ArrearsView({ g, clients, payments, today, tref }) {
  const rows = useMemo(() => arrearsRows(g, payments, clients, today), [g, payments, clients, today]);
  const total = rows.reduce((t, r) => t + r.arrears, 0);
  const csv = () => download(`arrears-${g.name}.csv`, toCsv(
    [{ h: 'Ticket', k: 'ticket' }, { h: 'Member', k: 'name' }, { h: 'Phone', k: 'phone' }, { h: 'Months', k: 'monthsText' }, { h: 'Oldest due date', k: 'oldest' }, { h: 'Arrears', k: 'arrears' }],
    rows.map(r => ({ ...r, monthsText: r.months.map(m => monthName(g, m)).join('; ') }))));
  return (
    <>
      <div className="row"><Actions title={`${g.name} · arrears`} tref={tref} onCsv={csv} /></div>
      {rows.length === 0 ? <p className="note">No member is behind: nothing is owed for a month past its due date.</p> : (
        <div className="scroll">
          <table ref={tref}>
            <thead><tr><th className="l">Ticket</th><th className="l">Member</th><th className="l">Phone</th><th className="l">Months behind</th><th className="l">Oldest due</th><th>Arrears</th></tr></thead>
            <tbody>{rows.map(r => (
              <tr key={r.cid}><td className="l">{r.ticket || '·'}</td><td className="l">{r.name}</td><td className="l">{r.phone || '·'}</td>
                <td className="l">{r.months.map(m => monthName(g, m)).join(', ')}</td><td className="l">{r.oldest ? fmtDate(r.oldest) : '·'}</td><td className="neg">{inr(r.arrears)}</td></tr>
            ))}</tbody>
            <tfoot><tr><td className="l" colSpan="5">Total arrears</td><td>{inr(total)}</td></tr></tfoot>
          </table>
        </div>
      )}
    </>
  );
}
