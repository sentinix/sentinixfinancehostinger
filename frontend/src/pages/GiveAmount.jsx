import React, { useState } from 'react';
import { api } from '../api/client.js';
import { Head, KV, Shop, LedgerSheet, ScopeNote, CollectSheet } from '../components/parts.jsx';
import CustomerSheet from '../components/CustomerSheet.jsx';
import EditLoanSheet from '../thandal/EditLoan.jsx';
import { money, fmtDate } from '../utils/format.js';
import { loanPreview, tomorrow } from '../thandal/loan.js';

// Give an amount to a customer on terms typed in (amount, days, deduction), then see every member's collection:
// the daily amount to collect beside their name, how many days they have missed, and a calendar.
export default function GiveAmount({ ctx }) {
  const { data, L, act, openSheet, memberOf, blockOf, can } = ctx;
  const defPct = data.settings.deductionPct == null ? 10 : data.settings.deductionPct;
  const [q, setQ] = useState(''), [memberId, setMemberId] = useState('');
  const [f, setF] = useState({ amount: '', days: '', deductionPct: String(defPct), startDate: tomorrow(data.today) });
  const [handNow, setHandNow] = useState(true), [onlyBehind, setOnlyBehind] = useState(false), [busy, setBusy] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.value });

  const needle = q.trim().toLowerCase();
  const customers = data.members.filter(m => !m.archived).sort((a, b) => a.shopNo.localeCompare(b.shopNo))
    .filter(m => !needle || (m.name + m.owner + m.shopNo + m.phone).toLowerCase().includes(needle) || m.id === memberId);
  const who = data.members.find(m => m.id === memberId);
  const running = who ? data.chits.filter(c => c.memberId === who.id && c.status !== 'closed').length : 0;
  const typed = f.amount !== '' || f.days !== '';
  const p = loanPreview({ ...f, startDate: handNow && can('handover') ? f.startDate : '' });
  const canHand = can('handover');

  const submit = async e => {
    e.preventDefault();
    if (!who || !p.ok) return;
    setBusy(true);
    const hand = handNow && canHand;
    const done = await act(() => api(`/members/${who.id}/loans`, 'POST', { amount: p.amount, days: p.days, deductionPct: Number(f.deductionPct), handoverNow: hand, startDate: f.startDate }),
      hand ? `${money(p.handover)} given to ${who.shopNo || who.name}. Collection starts ${fmtDate(f.startDate)}.` : 'Loan saved. Hand it over from the Handover screen.');
    setBusy(false);
    if (done) setF({ ...f, amount: '', days: '' });
  };

  const chits = data.chits.filter(c => c.status !== 'closed' && !(memberOf(c).archived))
    .filter(c => !onlyBehind || c.arrearDays > 0)
    .sort((a, b) => b.arrearDays - a.arrearDays || memberOf(a).shopNo.localeCompare(memberOf(b).shopNo));
  const locked = c => !!data.dayClose[blockOf(c).collector];

  return (
    <>
      <Head title={L('Give amount', 'தொகை வழங்கு')} sub="Choose a customer, enter the amount and the days, and hand it over. Collection runs from the start date for that many days." />
      <ScopeNote ctx={ctx} />
      {can('members') && <form className="panel" onSubmit={submit}>
        <h2>New loan</h2>
        <div className="form" style={{ marginTop: 12 }}>
          <label className="field" style={{ gridColumn: '1 / -1' }}>Customer
            <div className="acts" style={{ flexWrap: 'nowrap' }}>
              <input type="search" placeholder="Search shop number, shop, owner or mobile" value={q} onChange={e => setQ(e.target.value)} aria-label="Search customers" style={{ flex: '1 1 200px' }} />
              <button type="button" className="btn pri plus" title="Add a new customer" aria-label="Add a new customer" onClick={() => openSheet(<CustomerSheet ctx={ctx} onAdded={id => { setQ(''); setMemberId(id); }} />)}>+</button>
            </div>
            <select value={memberId} onChange={e => setMemberId(e.target.value)} required aria-label="Customer">
              <option value="">{customers.length ? 'Select a customer' : 'No customer matches. Use + to add one.'}</option>
              {customers.map(m => <option key={m.id} value={m.id}>{m.shopNo ? m.shopNo + ' · ' : ''}{m.name}{m.owner && m.owner !== m.name ? ` (${m.owner})` : ''}</option>)}
            </select>
          </label>
          <label className="field">Amount to give (₹)<input type="number" min="1" step="1" value={f.amount} onChange={set('amount')} required inputMode="numeric" /></label>
          <label className="field">Days to repay<input type="number" min="1" max="730" step="1" value={f.days} onChange={set('days')} required inputMode="numeric" placeholder="100" /></label>
          <label className="field">Deduction (%)<input type="number" min="0" max="50" step="0.5" value={f.deductionPct} onChange={set('deductionPct')} required /></label>
          {canHand && <label className="field">First collection date<input type="date" min={data.today} value={f.startDate} onChange={set('startDate')} disabled={!handNow} required={handNow} /></label>}
        </div>
        {canHand && <label className="check" style={{ marginTop: 6 }}><input type="checkbox" checked={handNow} onChange={e => setHandNow(e.target.checked)} />
          <span><b>Hand over the cash now</b><small>{handNow ? 'The loan starts collecting on the date above.' : 'It waits on the Handover screen until it is handed over.'}</small></span></label>}
        {who && <p className="sub" style={{ marginTop: 8 }}>{[who.shopNo && <b key="s">{who.shopNo}</b>, who.name, who.owner, who.phone].filter(Boolean).reduce((a, x, i) => (i ? [...a, ' · ', x] : [x]), [])}{running ? ` · already has ${running} running loan${running === 1 ? '' : 's'}` : ''}</p>}
        {typed && !p.ok && <div className="alert" role="alert" style={{ marginTop: 10 }}>{p.error}</div>}
        {p.ok && <div style={{ marginTop: 10 }}>
          <KV k="Daily collection">{money(p.daily)} × {p.days} days</KV>
          <KV k={`Deduction ${f.deductionPct}%`}>− {money(p.deduction)}</KV>
          <div className="kv"><span>Cash to hand over</span><b className="num" style={{ fontFamily: 'var(--display)', fontSize: 22 }}>{money(p.handover)}</b></div>
          <KV k="Total to collect back">{money(p.amount)}</KV>
          {p.endDate && <KV k="Collection">{fmtDate(p.startDate)} to {fmtDate(p.endDate)}</KV>}
        </div>}
        <div className="acts" style={{ marginTop: 12 }}><button className="btn pri" disabled={!who || !p.ok || busy}>{handNow && canHand ? 'Give amount' : 'Save loan'}</button></div>
      </form>}

      <div className="panel">
        <div className="head"><div><h2>Members and collection</h2><p className="sub">The daily amount sits beside each name. Missed days show in red; open the calendar to see which days.</p></div>
          <div className="filters"><button aria-pressed={onlyBehind} onClick={() => setOnlyBehind(!onlyBehind)}>Behind only</button></div></div>
        <div className="rows" style={{ marginTop: 6 }}>
          {chits.length ? chits.map(c => { const m = memberOf(c), paidToday = c.todayDays > 0;
            return (
              <div className="row" key={c.id}>
                <Shop>{m.shopNo}</Shop>
                <div className="who"><b>{m.name}</b>
                  <span>{m.owner} · {c.startDate ? `${fmtDate(c.startDate)} to ${fmtDate(c.endDate)} · day ${Math.min(c.elapsed, c.days)} of ${c.days}` : `${money(c.amount)} · ${c.days} days`}</span></div>
                {c.status === 'awaiting' ? <span className="chip gold">Awaiting handover</span>
                  : c.arrearDays > 0 ? <span className="chip bad">Missed {c.arrearDays} day{c.arrearDays === 1 ? '' : 's'} · {money(c.arrearDays * c.daily)}</span>
                  : <span className="chip good">Up to date</span>}
                <div className="acts">
                  {c.status !== 'awaiting' && can('collect') && (paidToday ? <span className="chip good">Collected {money(c.todayAmount)}</span>
                    : c.dueToday && !locked(c) ? <button className="btn sm pri" onClick={() => openSheet(<CollectSheet ctx={ctx} chit={c} />)}>Collect {money(c.daily)}</button> : null)}
                  {(can('members') || (c.handoverDate && can('handover'))) && <button className="btn sm" onClick={() => openSheet(<EditLoanSheet ctx={ctx} chit={c} />)}>Edit</button>}
                  <button className="btn sm" onClick={() => openSheet(<LedgerSheet ctx={ctx} chitId={c.id} />)}>Calendar</button>
                </div>
              </div>
            ); }) : <p className="sub">{onlyBehind ? 'Nobody is behind.' : 'No running loans yet. Give the first amount above.'}</p>}
        </div>
      </div>
    </>
  );
}
