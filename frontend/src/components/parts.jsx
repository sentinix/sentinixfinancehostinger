import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { money, fmtDate, toDate, formData, nowHM, to24 } from '../utils/format.js';
import LoanTerms from '../thandal/LoanTerms.jsx';
import { dueRows, requestsFor } from '../thandal/collectDays.js';

export const Head = ({ title, sub, children }) => (
  <div className="head"><div><h1>{title}</h1><p className="sub">{sub}</p></div><div className="acts">{children}</div></div>
);
export const KV = ({ k, children }) => <div className="kv"><span>{k}</span><b className="num">{children}</b></div>;
export const Shop = ({ children }) => <span className="shop">{children || '–'}</span>;

// Shown to users without 'See all shops': they only get their linked collector's blocks.
export function ScopeNote({ ctx }) {
  const { data, user } = ctx;
  if (data.scope !== 'mine') return null;
  return <div className="note">{user.collector ? `Showing ${user.collector}'s blocks only.` : 'Your account is not linked to a collector, so no shops are shown. Ask your administrator.'}</div>;
}

// The person who entered a receipt can void it today until their collector's day is closed; 'void' can always.
export const canVoid = (ctx, p) => ctx.can('void') || (p.by === ctx.user.username && p.date === ctx.data.today && !ctx.data.dayClose[p.collector]);

// ---- Correct a receipt: how it was paid, the day and time it was received, and (for an ordinary receipt) how many days. Each edit
// is kept in the receipt's history, shown below. A wrong shop or a wrong entry altogether is voided instead.
export function EditPaymentSheet({ ctx, paymentId, shopNo }) {
  const { data, act, closeSheet } = ctx;
  const [info, setInfo] = useState(null), [err, setErr] = useState('');
  const [f, setF] = useState(null);
  useEffect(() => {
    api(`/payments/${paymentId}`).then(r => { setInfo(r); const p = r.payment; setF({ mode: p.mode, date: p.date, time: to24(p.time), days: p.days }); }, e => setErr(e.message));
  }, [paymentId]);
  if (err) return <><p className="sub">{err}</p><button className="btn" onClick={closeSheet}>Close</button></>;
  if (!info || !f) return <p className="sub">Loading…</p>;
  const { payment: p, history, daily, startDate } = info, set = k => e => setF({ ...f, [k]: e.target.value });
  const body = {};
  if (f.mode !== p.mode) body.mode = f.mode;
  if (f.date !== p.date) body.date = f.date;
  if (f.time && f.time !== to24(p.time)) body.time = f.time;
  if (Number(f.days) !== p.days) body.days = Number(f.days);
  const changed = Object.keys(body).length > 0, amount = Number(f.days) * daily;
  const save = async e => { e.preventDefault(); if (await act(() => api(`/payments/${p.id}`, 'PUT', body), `Receipt ${p.receiptNo} updated`)) closeSheet(); };
  return (
    <form onSubmit={save} className="form" style={{ gap: 12 }}>
      <div><span className="chip">{shopNo} · {p.receiptNo}</span><h2 style={{ marginTop: 8 }}>Edit receipt</h2>
        <p className="sub">{money(p.amount)} · {p.days} day{p.days === 1 ? '' : 's'}{p.forDate ? ` · for ${fmtDate(p.forDate)}` : ''}{p.by ? ' · entered by ' + p.by : ''}. Every change is kept in the receipt's history.</p></div>
      <div className="filters">{data.modes.map(x => <button type="button" key={x} aria-pressed={f.mode === x} onClick={() => setF({ ...f, mode: x })}>{x}</button>)}</div>
      <label className="field">Collection date<input type="date" value={f.date} min={startDate || undefined} max={data.today} required onChange={e => setF({ ...f, date: e.target.value || p.date })} /></label>
      <label className="field">Time received<input type="time" value={f.time} max={f.date === data.today ? nowHM() : undefined} onChange={set('time')} /></label>
      {p.forDate ? <p className="sub">This receipt pays one missed day, so its days cannot change.</p>
        : <label className="field">Days paid<input type="number" min="1" step="1" value={f.days} onChange={set('days')} required inputMode="numeric" /><small>{Number(f.days) >= 1 ? `Amount ${money(amount)} (${money(daily)} a day)` : ''}</small></label>}
      <div className="acts"><button className="btn pri" style={{ flex: 1 }} disabled={!changed || !(Number(f.days) >= 1)}>Save changes</button><button type="button" className="btn" onClick={closeSheet}>Cancel</button></div>
      <h3>Edit history</h3>
      {history.length === 0 ? <p className="sub">Not edited yet.</p> : (
        <div className="rows">
          {history.map((h, i) => (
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

// ---- Void a wrong receipt. It stays on record, marked void with the reason; its days go back on the chit.
const REASONS = ['Entered by mistake', 'Wrong shop', 'Wrong number of days', 'Wrong payment mode'];
export function VoidSheet({ ctx, payment: p, shopNo, detail }) {
  const { act, closeSheet } = ctx;
  const [reason, setReason] = useState('');
  const submit = async e => { e.preventDefault(); if (await act(() => api(`/payments/${p.id}/void`, 'POST', { reason }), `Receipt ${p.receiptNo} voided`)) closeSheet(); };
  return (
    <>
      <div><span className="chip">{shopNo} · {p.receiptNo}</span><h2 style={{ marginTop: 8 }}>Void this receipt?</h2>
        <p className="sub">{money(p.amount)} · {fmtDate(p.date)}{p.time ? ' ' + p.time : ''} · {detail || `${p.days} day${p.days === 1 ? '' : 's'}, ${p.mode}`}{p.by ? ' · entered by ' + p.by : ''}</p></div>
      <form className="grid" style={{ gap: 12 }} onSubmit={submit}>
        <div className="filters">{REASONS.map(r => <button type="button" key={r} aria-pressed={reason === r} onClick={() => setReason(r)}>{r}</button>)}</div>
        <label className="field">Reason<input type="text" value={reason} onChange={e => setReason(e.target.value)} required maxLength="80" /></label>
        <p className="sub">The receipt stays on record, marked void with your name and this reason. It stops counting and its days go back on the chit.</p>
        <div className="acts"><button className="btn pri" style={{ flex: 1 }}>Void receipt</button><button type="button" className="btn" onClick={closeSheet}>Cancel</button></div>
      </form>
    </>
  );
}

// ---- Collect from a shop. When days are owed, each owed day is its own row: its date, its amount, and (for a missed day) the date
// the money was received. Choose the days being paid; each is saved as its own receipt. With nothing owed it collects days ahead.
export function CollectSheet({ ctx, chit }) {
  const { data, openSheet, closeSheet, memberOf, toast, reload } = ctx, m = memberOf(chit), today = data.today;
  const [mode, setMode] = useState(data.modes[0]);
  const [start] = useState(nowHM), [time, setTime] = useState(start); // when the money was taken; sent only if changed, else the server stamps the moment of saving
  const [rows, setRows] = useState(null); // the days owed, from the shop's calendar; null while it loads
  const [chosen, setChosen] = useState(new Set()), [on, setOn] = useState({}); // days being paid, and the date each missed day's money came in
  const [n, setN] = useState(1), [busy, setBusy] = useState(false); // days ahead, when nothing is owed
  useEffect(() => {
    let live = true;
    api(`/chits/${chit.id}/ledger`).then(l => {
      if (!live) return;
      const due = dueRows(l.days, today, chit.daily);
      setRows(due);
      const first = due.find(r => r.kind === 'today') || due[0]; // as before: today's day, else the oldest owed
      setChosen(new Set(first ? [first.date] : []));
    }, () => live && setRows([]));
    return () => { live = false; };
  }, [chit.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const max = chit.days - chit.paidDays;
  const owed = rows && rows.length > 0;
  const toggle = d => { const c = new Set(chosen); c.has(d) ? c.delete(d) : c.add(d); setChosen(c); };
  const count = owed ? chosen.size : n, total = count * chit.daily;

  const submit = async () => {
    if (!count) return;
    setBusy(true);
    const reqs = owed ? requestsFor(rows, chosen, on, today) : [{ days: n }], saved = [];
    try {
      for (const r of reqs) saved.push((await api(`/chits/${chit.id}/payments`, 'POST', { ...r, mode, ...(time !== start ? { time } : {}) })).payment);
    } catch (e) { toast(e.message); }
    await reload();
    setBusy(false);
    if (!saved.length) return;
    const paid = saved.reduce((t, p) => t + p.days, 0), got = saved.reduce((t, p) => t + p.amount, 0);
    const after = { ...chit, paidDays: chit.paidDays + paid, balance: chit.balance - got };
    openSheet(saved.length === 1 ? <ReceiptSheet ctx={ctx} payment={saved[0]} chit={after} /> : <ReceiptsSheet ctx={ctx} payments={saved} chit={after} />);
  };
  return (
    <>
      <div><span className="chip">{m.shopNo} · {chit.schemeName}</span><h2 style={{ marginTop: 8 }}>{m.name}</h2><p className="sub">{m.owner} · {chit.dueDays} day{chit.dueDays === 1 ? '' : 's'} due including today</p></div>
      {rows === null ? <p className="sub">Loading the days…</p> : owed ? (
        <div>
          <div className="head" style={{ marginBottom: 6 }}><b>Days owed</b>
            <div className="acts"><button type="button" className="btn sm" onClick={() => setChosen(new Set(rows.map(r => r.date)))}>All {rows.length}</button><button type="button" className="btn sm ghost" onClick={() => setChosen(new Set())}>None</button></div></div>
          <div className="rows">
            {rows.map(r => (
              <div className="row" key={r.date} style={{ alignItems: 'center' }}>
                <label className="check-inline" style={{ flex: 1 }}><input type="checkbox" checked={chosen.has(r.date)} onChange={() => toggle(r.date)} />
                  <span><b>{fmtDate(r.date)}</b>{r.kind === 'today' ? ' · today' : ''}<small style={{ display: 'block' }}>{money(r.amount)}</small></span></label>
                {r.kind === 'missed'
                  ? <label className="field" style={{ minWidth: 150, margin: 0 }}>Received on<input type="date" value={on[r.date] || today} min={r.date} max={today} onChange={e => setOn({ ...on, [r.date]: e.target.value || today })} disabled={!chosen.has(r.date)} /></label>
                  : <span className="sub">Received today</span>}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="step">
          <button onClick={() => setN(Math.max(1, n - 1))} aria-label="Fewer days">−</button>
          <b className="num">{n} day{n === 1 ? '' : 's'} ahead</b>
          <button onClick={() => setN(Math.min(max, n + 1))} aria-label="More days">+</button>
          <span className="num" style={{ marginLeft: 'auto', fontFamily: 'var(--display)', fontSize: 24 }}>{money(n * chit.daily)}</span>
        </div>
      )}
      <div className="filters">{data.modes.map(x => <button key={x} aria-pressed={mode === x} onClick={() => setMode(x)}>{x}</button>)}</div>
      <label className="field">Time received<input type="time" value={time} max={nowHM()} required onChange={e => setTime(e.target.value)} /></label>
      <div className="acts"><button className="btn pri collect" style={{ flex: 1 }} disabled={busy || !count} onClick={submit}>{busy ? 'Saving…' : count > 1 ? `Collect ${money(total)} for ${count} days` : `Collect ${money(total)}`}</button><button className="btn" onClick={closeSheet}>Cancel</button></div>
    </>
  );
}

// ---- Several days collected at once: a receipt for each day, with its date and amount
export function ReceiptsSheet({ ctx, payments, chit }) {
  const { data, toast, closeSheet, memberOf } = ctx, m = memberOf(chit), biz = data.settings.business;
  const total = payments.reduce((t, p) => t + p.amount, 0);
  const line = p => `${fmtDate(p.forDate || p.date)}: ${money(p.amount)} (receipt ${p.receiptNo}${p.forDate && p.forDate !== p.date ? `, received ${fmtDate(p.date)} ${p.time}` : `, ${p.time}`})`;
  const text = `${biz}, Thandal\nShop ${m.shopNo}, ${m.name}\nScheme ${chit.schemeName}\n${payments.map(line).join('\n')}\nReceived ${money(total)} by ${payments[0].mode} for ${payments.length} days\nPaid ${chit.paidDays} of ${chit.days} days. Balance: ${money(chit.balance)}\nCollector: ${payments[0].collector}`;
  const copy = () => navigator.clipboard.writeText(text).then(() => toast('Receipts copied'), () => toast('Could not copy. Select the text manually.'));
  return (
    <>
      <div className="slip">
        <h3>{biz}</h3><span className="sub">Koyambedu Market · {payments.length} receipts</span>
        <div style={{ marginTop: 10 }}>
          <KV k="Shop">{m.shopNo} · {m.name}</KV><KV k="Scheme">{chit.schemeName}</KV>
          {payments.map(p => <KV key={p.id} k={`${fmtDate(p.forDate || p.date)} · ${p.receiptNo}`}>{money(p.amount)}{p.forDate && p.forDate !== p.date ? ` · received ${fmtDate(p.date)}` : ''}</KV>)}
          <KV k="Total received">{money(total)} · {payments[0].mode}</KV><KV k="Paid so far">{chit.paidDays} of {chit.days} days</KV><KV k="Balance">{money(chit.balance)}</KV><KV k="Collector">{payments[0].collector}</KV>
        </div>
      </div>
      <div className="acts"><button className="btn pri" style={{ flex: 1 }} onClick={copy}>Copy for WhatsApp</button><button className="btn" onClick={closeSheet}>Close</button></div>
    </>
  );
}

export function ReceiptSheet({ ctx, payment: p, chit }) {
  const { data, toast, closeSheet, memberOf } = ctx, m = memberOf(chit), biz = data.settings.business;
  const text = `${biz}, Thandal\nReceipt ${p.receiptNo}\n${fmtDate(p.date)} ${p.time}\nShop ${m.shopNo}, ${m.name}\nScheme ${chit.schemeName}\nReceived ${money(p.amount)} by ${p.mode} for ${p.days} day(s)\nPaid ${chit.paidDays} of ${chit.days} days. Balance: ${money(chit.balance)}\nCollector: ${p.collector}`;
  const copy = () => navigator.clipboard.writeText(text).then(() => toast('Receipt copied'), () => toast('Could not copy. Select the text manually.'));
  return (
    <>
      <div className="slip">
        <h3>{biz}</h3><span className="sub">Koyambedu Market · {p.receiptNo}</span>
        <div style={{ marginTop: 10 }}>
          <KV k="Shop">{m.shopNo} · {m.name}</KV><KV k="Scheme">{chit.schemeName}</KV><KV k="Received">{money(p.amount)} · {p.mode}</KV>
          <KV k="Days covered">{p.days}</KV>{p.forDate && <KV k="For the day">{fmtDate(p.forDate)}</KV>}<KV k="Paid so far">{chit.paidDays} of {chit.days} days</KV><KV k="Balance">{money(chit.balance)}</KV><KV k="Date">{fmtDate(p.date)} · {p.time}</KV><KV k="Collector">{p.collector}</KV>{p.by && <KV k="Entered by">{p.by}</KV>}
        </div>
      </div>
      <div className="acts"><button className="btn pri" style={{ flex: 1 }} onClick={copy}>Copy for WhatsApp</button><button className="btn" onClick={closeSheet}>Close</button></div>
    </>
  );
}

// ---- Collect one chosen missed day from the calendar
export function CollectDaySheet({ ctx, chit, date }) {
  const { data, act, openSheet, closeSheet, memberOf } = ctx, m = memberOf(chit), [mode, setMode] = useState(data.modes[0]);
  const [start] = useState(nowHM), [time, setTime] = useState(start);
  const [received, setReceived] = useState(data.today); // the day the money came in (not before the day it pays for)
  const submit = async () => {
    const res = await act(() => api(`/chits/${chit.id}/payments`, 'POST', { days: 1, mode, forDate: date, ...(time !== start ? { time } : {}), ...(received !== data.today ? { date: received } : {}) }));
    if (res) openSheet(<ReceiptSheet ctx={ctx} payment={res.payment} chit={{ ...chit, paidDays: chit.paidDays + 1, balance: chit.balance - res.payment.amount }} />);
  };
  return (
    <>
      <div><span className="chip">{m.shopNo} · {chit.schemeName}</span><h2 style={{ marginTop: 8 }}>{m.name}</h2><p className="sub">Missed day: {fmtDate(date)}</p></div>
      <KV k="Amount for this day">{money(chit.daily)}</KV>
      <div className="filters">{data.modes.map(x => <button key={x} aria-pressed={mode === x} onClick={() => setMode(x)}>{x}</button>)}</div>
      <div className="form">
        <label className="field">Collection date<input type="date" value={received} min={date} max={data.today} required onChange={e => setReceived(e.target.value || data.today)} /></label>
        <label className="field">Time received<input type="time" value={time} max={received === data.today ? nowHM() : undefined} required onChange={e => setTime(e.target.value)} /></label>
      </div>
      <div className="acts"><button className="btn pri collect" style={{ flex: 1 }} onClick={submit}>Collect {money(chit.daily)} for {fmtDate(date)}</button><button className="btn" onClick={closeSheet}>Cancel</button></div>
    </>
  );
}

// ---- Month-by-month collection calendar built from the real payment dates
function Calendar({ days, today, onPick }) {
  if (!days.length) return null;
  const status = Object.fromEntries(days.map(d => [d.date, d.status]));
  const first = toDate(days[0].date), last = toDate(days[days.length - 1].date), months = [];
  for (let cur = new Date(first.getFullYear(), first.getMonth(), 1); cur <= last; cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1)) months.push(new Date(cur));
  const cls = { paid: 'p', covered: 'p', missed: 'm', due: 'u', upcoming: 'u' };
  const key = (y, mo, d) => `${y}-${String(mo + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return (
    <>
      <div className="cals">
        {months.map(mo => {
          const y = mo.getFullYear(), mm = mo.getMonth(), n = new Date(y, mm + 1, 0).getDate();
          return (
            <div key={y + '-' + mm}>
              <div className="calh">{mo.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</div>
              <div className="cal">
                {'SMTWTFS'.split('').map((x, i) => <b key={i}>{x}</b>)}
                {Array.from({ length: mo.getDay() }, (_, i) => <i key={'x' + i} className="x" />)}
                {Array.from({ length: n }, (_, i) => { const k = key(y, mm, i + 1); const pick = onPick && status[k] === 'missed';
                  return pick ? <i key={k} role="button" tabIndex={0} className="m pick" title={'Collect ' + fmtDate(k)} aria-label={'Missed ' + fmtDate(k) + '. Collect it.'} onClick={() => onPick(k)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(k); } }}>{i + 1}</i>
                    : <i key={k} className={(cls[status[k]] || 'x') + (k === today ? ' t' : '')}>{i + 1}</i>; })}
              </div>
            </div>
          );
        })}
      </div>
      <div className="acts"><span className="chip good">Collected</span><span className="chip bad">Missed</span><span className="chip">Upcoming</span><span className="chip gold">Today is outlined</span></div>
      {onPick && days.some(d => d.status === 'missed') && <p className="sub">Tap a red day to collect it.</p>}
    </>
  );
}

// ---- Passbook: summary, calendar, PDF statement, start another chit
export function LedgerSheet({ ctx, chitId }) {
  const { data, act, toast, openSheet, closeSheet, can } = ctx;
  const [led, setLed] = useState(null);
  useEffect(() => { api(`/chits/${chitId}/ledger`).then(setLed).catch(e => { toast(e.message); closeSheet(); }); }, [chitId]);
  if (!led) return <p className="sub">Loading…</p>;
  const { chit: c, member: m, block, totals } = led;
  const shopChits = data.chits.filter(x => x.memberId === m.id).sort((a, b) => (a.startDate || '9999').localeCompare(b.startDate || '9999'));
  const pickable = can('collect') && !!c.handoverDate && !c.closed && !(block && data.dayClose[block.collector]);
  const another = async e => { e.preventDefault(); if (await act(() => api(`/members/${m.id}/loans`, 'POST', formData(e)), 'New chit added. Hand it over from the Handover screen.')) closeSheet(); };
  const openChits = shopChits.filter(x => x.status !== 'closed').length;
  const setArchived = async on => { if (await act(() => api(`/members/${m.id}/archived`, 'PUT', { archived: on }), on ? `${m.name} archived` : `${m.name} restored`)) closeSheet(); };
  return (
    <>
      {shopChits.length > 1 && <div className="filters" aria-label="This shop's chits">
        {shopChits.map(x => <button key={x.id} aria-pressed={x.id === chitId} onClick={() => x.id !== chitId && openSheet(<LedgerSheet ctx={ctx} chitId={x.id} />)}>
          {money(x.amount)} · {x.startDate ? fmtDate(x.startDate) : 'awaiting handover'}{x.status === 'closed' ? ' · closed' : ''}</button>)}
      </div>}
      <div><span className="chip">{m.shopNo} · {block ? block.name : ''}</span><h2 style={{ marginTop: 8 }}>{m.name}</h2><p className="sub">{m.owner} · {m.phone} · {c.schemeName}</p></div>
      <div>
        <KV k="Chit amount">{money(c.amount)}</KV><KV k={`Deduction ${c.deductionPct}%`}>− {money(c.deduction)}</KV>
        <KV k={c.handoverDate ? `Handed over on ${fmtDate(c.handoverDate)}` : 'To hand over'}>{money(c.handover)}</KV>
        {c.startDate && <><KV k="First collection">{fmtDate(c.startDate)}</KV><KV k="Last collection">{fmtDate(c.endDate)}</KV></>}
      </div>
      <Calendar days={led.days} today={data.today} onPick={pickable ? date => openSheet(<CollectDaySheet ctx={ctx} chit={c} date={date} />) : null} />
      <div>
        <KV k="Collected (cash in)">{c.paidDays} days · {money(totals.in)}</KV><KV k="Missed days">{c.arrearDays > 0 ? <span className="chip bad">{c.arrearDays} day{c.arrearDays === 1 ? '' : 's'} · {money(c.arrearDays * c.daily)}</span> : 'None'}</KV><KV k="Due now">{c.dueDays} days · {money(c.dueDays * c.daily)}</KV>
        <KV k="Balance to collect">{money(c.balance)}</KV><KV k="Late fee">{money(c.lateFee)}</KV>
      </div>
      <div className="acts"><button className="btn pri" style={{ flex: 1 }} onClick={() => import('../utils/pdf.js').then(m => m.statementPdf(led, data.settings.business)).catch(() => toast('Could not create the PDF. Check the internet connection and try again.'))}>Download statement (PDF)</button><button className="btn" onClick={closeSheet}>Close</button></div>
      {can('void') && led.rows.some(r => r.paymentId) && <details style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Correct a receipt</summary>
        <div className="rows" style={{ marginTop: 6 }}>
          {led.rows.filter(r => r.paymentId).reverse().map(r => <div className="row" key={r.paymentId}><div className="who"><b>{fmtDate(r.date)} · {r.receiptNo}</b><span>{r.text}</span></div><b className="num">{money(r.in)}</b>
            {r.edited && <span className="chip">Edited</span>}<button className="btn sm" onClick={() => openSheet(<EditPaymentSheet ctx={ctx} paymentId={r.paymentId} shopNo={m.shopNo} />)}>Edit</button>
            <button className="btn sm ghost" onClick={() => openSheet(<VoidSheet ctx={ctx} payment={{ id: r.paymentId, receiptNo: r.receiptNo, amount: r.in, date: r.date }} shopNo={m.shopNo} detail={r.text} />)}>Void</button></div>)}
        </div>
      </details>}
      {can('members') && (m.archived
        ? <div className="acts" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}><span className="chip">Archived shop</span><button className="btn sm" onClick={() => setArchived(false)}>Restore shop</button></div>
        : <div className="acts" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
          <button className="btn sm" onClick={() => setArchived(true)} disabled={openChits > 0} title={openChits ? `${openChits} chit${openChits === 1 ? '' : 's'} not closed yet` : 'Every chit is closed: move this shop to Archived shops'}>Archive shop</button>
          {openChits > 0 && <span className="sub">Can be archived once every chit is closed.</span>}</div>)}
      {can('members') && !m.archived && <form className="form" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }} onSubmit={another}>
        <p className="sub" style={{ gridColumn: '1 / -1', margin: 0 }}><b>Start another chit for this shop</b></p>
        <LoanTerms defPct={data.settings.deductionPct == null ? 10 : data.settings.deductionPct} schemes={data.schemes.filter(x => !x.archived)} />
        <button className="btn">Add chit</button>
      </form>}
    </>
  );
}
