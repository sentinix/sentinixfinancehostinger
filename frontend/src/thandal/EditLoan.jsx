import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { KV } from '../components/parts.jsx';
import { money, fmtDate } from '../utils/format.js';
import { loanPreview } from './loan.js';

// Correct a loan: the amount, days and deduction until something is collected, and the handover and first collection dates
// after handover. Each change is kept in the loan's history, shown below.
export default function EditLoanSheet({ ctx, chit: c }) {
  const { data, act, closeSheet, memberOf, can } = ctx, m = memberOf(c);
  const handed = !!c.handoverDate, locked = (c.paidDays || 0) > 0;
  const canTerms = can('members') && !locked, canDates = handed && can('handover');
  const [f, setF] = useState({ amount: c.amount, days: c.days, deductionPct: c.deductionPct, handoverDate: c.handoverDate || '', startDate: c.startDate || '' });
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const p = loanPreview({ ...f, startDate: f.startDate });
  const [rows, setRows] = useState(null);
  useEffect(() => { api(`/chits/${c.id}/history`).then(r => setRows(r.history), () => setRows([])); }, [c.id]);

  const body = {};
  if (canTerms) for (const k of ['amount', 'days', 'deductionPct']) if (Number(f[k]) !== Number(c[k])) body[k] = Number(f[k]);
  if (canDates) { if (f.handoverDate !== c.handoverDate) body.handoverDate = f.handoverDate; if (f.startDate !== c.startDate) body.startDate = f.startDate; }
  const changed = Object.keys(body).length > 0;
  const save = async e => {
    e.preventDefault();
    if (await act(() => api(`/chits/${c.id}`, 'PUT', body), `Loan for ${m.shopNo || m.name} updated`)) closeSheet();
  };
  return (
    <form onSubmit={save} className="form" style={{ gap: 12 }}>
      <div><span className="chip">{m.shopNo || m.name} · {c.schemeName}</span><h2 style={{ marginTop: 8 }}>Edit loan: {m.name}</h2>
        <p className="sub">Every change is kept in the loan's history: who, when, and what it was before.</p></div>
      {locked && <div className="alert-note">{c.paidDays} day{c.paidDays === 1 ? '' : 's'} already collected, so the amount, days and deduction are fixed. If a receipt was wrong, void it first.</div>}
      <label className="field">Amount to give (₹)<input type="number" min="1" step="1" value={f.amount} onChange={set('amount')} disabled={!canTerms} required inputMode="numeric" /></label>
      <label className="field">Days to repay<input type="number" min="1" max="730" step="1" value={f.days} onChange={set('days')} disabled={!canTerms} required inputMode="numeric" /></label>
      <label className="field">Deduction (%)<input type="number" min="0" max="50" step="0.5" value={f.deductionPct} onChange={set('deductionPct')} disabled={!canTerms} required /></label>
      {handed && <>
        <label className="field">Handover date<input type="date" value={f.handoverDate} max={data.today} onChange={set('handoverDate')} disabled={!canDates} required /></label>
        <label className="field">First collection date<input type="date" value={f.startDate} min={f.handoverDate} onChange={set('startDate')} disabled={!canDates} required /></label>
      </>}
      {canTerms && (p.ok ? <div>
        <KV k="Daily collection">{money(p.daily)} × {p.days} days</KV>
        <KV k={`Deduction ${f.deductionPct}%`}>− {money(p.deduction)}</KV>
        <KV k="Cash to hand over">{money(p.handover)}</KV>
        {p.endDate && <KV k="Collection">{fmtDate(f.startDate)} to {fmtDate(p.endDate)}</KV>}
      </div> : <div className="alert" role="alert">{p.error}</div>)}
      <div className="acts"><button className="btn pri" style={{ flex: 1 }} disabled={!changed || (canTerms && !p.ok)}>Save changes</button><button type="button" className="btn" onClick={closeSheet}>Cancel</button></div>
      <h3>Edit history</h3>
      {rows === null ? <p className="sub">Loading…</p> : rows.length === 0 ? <p className="sub">No edits yet.</p> : (
        <div className="rows">
          {rows.map((h, i) => (
            <div className="row" key={i} style={{ alignItems: 'flex-start' }}>
              <div className="who" style={{ flex: 1 }}>
                <b>{fmtDate(h.date)} · {h.time}</b><span style={{ display: 'block' }}>by {h.by}</span>
                {h.changes.map(x => <span key={x.field} style={{ display: 'block' }}>{x.field}: <s>{/^\d{4}-/.test(x.from) ? fmtDate(x.from) : x.from}</s> → <b>{/^\d{4}-/.test(x.to) ? fmtDate(x.to) : x.to}</b></span>)}
              </div>
            </div>
          ))}
        </div>
      )}
    </form>
  );
}
