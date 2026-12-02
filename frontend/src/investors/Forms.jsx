import React, { useState } from 'react';
import { money, fmtDate } from '../utils/format.js';
import { periodText, rateText, payText } from './calc.js';

// Sheets used by the Investors screens. Each gets `save`, which runs the API call and answers true on success.

export function InvestorSheet({ ctx, investor, save }) {
  const { closeSheet } = ctx;
  const [f, setF] = useState({ name: investor?.name || '', phone: investor?.phone || '', note: investor?.note || '' });
  const [error, setError] = useState('');
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const submit = async e => { e.preventDefault(); const r = await save(f); if (r === true) closeSheet(); else setError(r); };
  return (
    <>
      <h2>{investor ? 'Edit investor' : 'New investor'}</h2>
      {error && <div className="alert" role="alert">{error}</div>}
      <form className="grid" style={{ gap: 12 }} onSubmit={submit}>
        <label className="field">Name<input type="text" value={f.name} onChange={set('name')} required maxLength="80" /></label>
        <label className="field">Mobile<input type="text" value={f.phone} onChange={set('phone')} inputMode="tel" maxLength="80" /></label>
        <label className="field">Note<input type="text" value={f.note} onChange={set('note')} maxLength="200" placeholder="Bank account, nominee, reference…" /></label>
        <div className="acts"><button className="btn pri" style={{ flex: 1 }}>{investor ? 'Save' : 'Add investor'}</button><button type="button" className="btn" onClick={closeSheet}>Cancel</button></div>
      </form>
    </>
  );
}

const PAY = [['1', 'Every month'], ['3', 'Every 3 months (quarterly)'], ['6', 'Every 6 months (half-yearly)'], ['12', 'Every year'], ['0', 'All at maturity']];
const COMPOUND = [['0', 'No: simple interest'], ['1', 'Every month'], ['3', 'Every 3 months'], ['6', 'Every 6 months'], ['12', 'Every year']];

// New investment (with the amount invested) or edit the terms of one.
export function InvestmentSheet({ ctx, investor, inv, locked, save }) {
  const { closeSheet, data } = ctx;
  const [f, setF] = useState(() => inv
    ? { label: inv.label, startDate: inv.startDate, basis: inv.basis, rate: inv.rate || '', rateUnit: inv.rateUnit, fixedAmount: inv.fixedAmount || '', payEvery: String(inv.payEvery), compoundEvery: String(inv.compoundEvery), maturityDate: inv.maturityDate || '' }
    : { label: '', amount: '', startDate: data.today, basis: 'rate', rate: '', rateUnit: 'month', fixedAmount: '', payEvery: '1', compoundEvery: '0', maturityDate: '' });
  const [error, setError] = useState('');
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const atMaturity = f.payEvery === '0';
  const preview = { ...f, rate: +f.rate || 0, fixedAmount: +f.fixedAmount || 0, payEvery: +f.payEvery, compoundEvery: +f.compoundEvery };
  const submit = async e => {
    e.preventDefault();
    const body = { ...f, investorId: investor.id, payEvery: +f.payEvery, compoundEvery: +f.compoundEvery, maturityDate: f.maturityDate || null };
    const r = await save(body);
    if (r === true) closeSheet(); else setError(r);
  };
  return (
    <>
      <div><h2>{inv ? 'Edit investment terms' : 'New investment'}</h2><p className="sub">{investor.name}</p></div>
      {error && <div className="alert" role="alert">{error}</div>}
      <form className="grid" style={{ gap: 12 }} onSubmit={submit}>
        {!inv && <label className="field">Amount invested (₹)<input type="number" min="1" value={f.amount} onChange={set('amount')} required /></label>}
        <label className="field">Start date{inv ? '' : ' (the day the money came in)'}<input type="date" value={f.startDate} onChange={set('startDate')} required />
          {locked && f.startDate !== inv.startDate && <small>Interest already paid stays with its period (period 1, 2, …); the opening deposit moves to the new start date.</small>}</label>
        <label className="field">Interest is
          <select value={f.basis} onChange={set('basis')}><option value="rate">A rate on the balance</option><option value="fixed">A fixed amount per month</option></select>
        </label>
        {f.basis === 'rate' ? <div className="form" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <label className="field">Rate (%)<input type="number" min="0.01" max="100" step="0.01" value={f.rate} onChange={set('rate')} required /></label>
          <label className="field">Per<select value={f.rateUnit} onChange={set('rateUnit')}><option value="month">month</option><option value="year">year</option></select></label>
        </div> : <label className="field">Fixed amount per month (₹)<input type="number" min="1" value={f.fixedAmount} onChange={set('fixedAmount')} required /></label>}
        <label className="field">Interest is paid
          <select value={f.payEvery} onChange={set('payEvery')} disabled={locked}>{PAY.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          {locked && <small>Interest has been paid, so how often it is paid cannot change.</small>}
        </label>
        {atMaturity && f.basis === 'rate' && <label className="field">Add interest to the balance (compound)
          <select value={f.compoundEvery} onChange={set('compoundEvery')}>{COMPOUND.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
        </label>}
        <label className="field">Maturity date{atMaturity ? '' : ' (optional)'}<input type="date" value={f.maturityDate} onChange={set('maturityDate')} required={atMaturity} min={f.startDate} /></label>
        <label className="field">Name for this investment (optional)<input type="text" value={f.label} onChange={set('label')} maxLength="80" placeholder="e.g. 2026 deposit" /></label>
        {(f.basis === 'fixed' ? +f.fixedAmount > 0 : +f.rate > 0) && <div className="note">{rateText(preview, money)}, {payText(preview)}.</div>}
        <div className="acts"><button className="btn pri" style={{ flex: 1 }}>{inv ? 'Save terms' : 'Add investment'}</button><button type="button" className="btn" onClick={closeSheet}>Cancel</button></div>
      </form>
    </>
  );
}

// Mark one payout period paid, or (with `payout`) correct one already recorded. The amount starts at the worked-out interest.
export function PaySheet({ ctx, investor, inv, period, payout, save }) {
  const { closeSheet, data } = ctx;
  const [f, setF] = useState(payout ? { date: payout.date, amount: payout.amount, mode: payout.mode, note: payout.note || '' } : { date: data.today, amount: period.amount, mode: data.modes[0], note: '' });
  const modes = payout && !data.modes.includes(payout.mode) ? [...data.modes, payout.mode] : data.modes; // the mode it was paid by may since be archived
  const [error, setError] = useState('');
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const submit = async e => { e.preventDefault(); const r = await save({ ...f, period: period.key }); if (r === true) closeSheet(); else setError(r); };
  return (
    <>
      <div><span className="chip">{investor.name}{inv.label ? ' · ' + inv.label : ''}</span><h2 style={{ marginTop: 8 }}>{payout ? 'Edit interest paid' : 'Pay interest'}</h2>
        <p className="sub">{period ? `${periodText(inv, period, fmtDate)} · worked out ${money(period.amount)} · due ${fmtDate(period.due)}` : 'Period ' + payout.period}</p></div>
      {error && <div className="alert" role="alert">{error}</div>}
      <form className="grid" style={{ gap: 12 }} onSubmit={submit}>
        <label className="field">Amount paid (₹)<input type="number" min="0" value={f.amount} onChange={set('amount')} required /></label>
        <label className="field">Date paid<input type="date" value={f.date} onChange={set('date')} required /></label>
        <div className="filters">{modes.map(m => <button type="button" key={m} aria-pressed={f.mode === m} onClick={() => setF({ ...f, mode: m })}>{m}</button>)}</div>
        <label className="field">Note (optional)<input type="text" value={f.note} onChange={set('note')} maxLength="80" placeholder="Cheque no., UTR, …" /></label>
        {(period ? period.key : payout.period) === 'M' && <p className="sub">This records the interest only. Record the principal returned as a withdrawal.</p>}
        <div className="acts"><button className="btn pri" style={{ flex: 1 }}>{payout ? `Save ${money(+f.amount || 0)}` : `Mark paid ${money(+f.amount || 0)}`}</button><button type="button" className="btn" onClick={closeSheet}>Cancel</button></div>
      </form>
    </>
  );
}

// Money in (top-up) or out (part or full withdrawal of principal), or (with `entry`) correct an entry already recorded.
// The opening deposit (`opening`) keeps its type and its date (the start date, changed with the terms); its amount and note can change.
export function MovementSheet({ ctx, investor, inv, type: kind, balance, entry, opening, save }) {
  const { closeSheet, data } = ctx;
  const [f, setF] = useState(entry ? { type: entry.type, date: entry.date, amount: entry.amount, note: entry.note || '' } : { type: kind, date: data.today, amount: kind === 'withdrawal' ? balance : '', note: '' });
  const type = f.type;
  const [error, setError] = useState('');
  const set = k => e => setF({ ...f, [k]: e.target.value });
  const submit = async e => { e.preventDefault(); const r = await save(f); if (r === true) closeSheet(); else setError(r); };
  return (
    <>
      <div><span className="chip">{investor.name}{inv.label ? ' · ' + inv.label : ''}</span><h2 style={{ marginTop: 8 }}>{entry ? (opening ? 'Edit opening deposit' : 'Edit money in / out') : type === 'deposit' ? 'Money in (top-up)' : 'Money out (withdrawal)'}</h2>
        <p className="sub">Balance now {money(balance)}. Money in earns the full interest for the period it is added in; money out stops earning from this date.{opening ? ' The opening deposit is dated on the start date: change that with Edit terms.' : ''}</p></div>
      {error && <div className="alert" role="alert">{error}</div>}
      <form className="grid" style={{ gap: 12 }} onSubmit={submit}>
        {entry && !opening && <div className="filters" role="group" aria-label="In or out">
          <button type="button" aria-pressed={type === 'deposit'} onClick={() => setF({ ...f, type: 'deposit' })}>Money in</button>
          <button type="button" aria-pressed={type === 'withdrawal'} onClick={() => setF({ ...f, type: 'withdrawal' })}>Money out</button></div>}
        <label className="field">Amount (₹)<input type="number" min="1" max={type === 'withdrawal' && !entry ? balance : undefined} value={f.amount} onChange={set('amount')} required /></label>
        <label className="field">Date<input type="date" value={f.date} onChange={set('date')} required min={inv.startDate} disabled={opening} /></label>
        <label className="field">Note (optional)<input type="text" value={f.note} onChange={set('note')} maxLength="80" /></label>
        <div className="acts"><button className="btn pri" style={{ flex: 1 }}>{entry ? 'Save' : type === 'deposit' ? 'Add money in' : 'Record money out'}</button><button type="button" className="btn" onClick={closeSheet}>Cancel</button></div>
      </form>
    </>
  );
}
