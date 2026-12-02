import React, { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../api/client.js';
import { Head, KV } from '../components/parts.jsx';
import { money, fmtDate } from '../utils/format.js';
import { investmentView, duePayouts, rateText, payText, periodText, monthEnd } from '../investors/calc.js';
import { InvestorSheet, InvestmentSheet, PaySheet, MovementSheet } from '../investors/Forms.jsx';

// Investors: money taken from investors and the interest paid to them. Talks to /api/investors ('investors' permission).
// /investors is what to pay; /investors/list is every investor and their investments.
const sumOf = (list, f) => list.reduce((t, x) => t + f(x), 0);

export default function Investors({ ctx }) {
  const { L, openSheet, toast, data } = ctx;
  const listTab = useLocation().pathname === '/investors/list';
  const [db, setDb] = useState(null), [error, setError] = useState(''), [openId, setOpenId] = useState(null);
  const today = data.today;

  // Every call answers with the whole state. Sheets get the error text back so they can show it.
  const call = useCallback(async (path, method, body, msg) => {
    try { setDb(await api(path, method, body)); setError(''); if (msg) toast(msg); return true; }
    catch (e) { return e.message; }
  }, [toast]);
  useEffect(() => { api('/investors/state').then(setDb).catch(e => setError(e.message)); }, []);
  useEffect(() => { setOpenId(null); }, [listTab]);

  if (!db) return <>{error ? <div className="alert" role="alert">{error}</div> : <p className="sub">Loading…</p>}</>;

  const byId = Object.fromEntries(db.investors.map(p => [p.id, p]));
  const views = db.investments.map(inv => investmentView(inv, today));
  const pay = (v, p) => openSheet(<PaySheet ctx={ctx} investor={byId[v.inv.investorId]} inv={v.inv} period={p}
    save={b => call(`/investors/investments/${v.inv.id}/payouts`, 'POST', b, `Paid ${money(+b.amount)} to ${byId[v.inv.investorId].name}`)} />);
  const editPay = (v, payout) => openSheet(<PaySheet ctx={ctx} investor={byId[v.inv.investorId]} inv={v.inv} period={v.schedule.find(s => s.key === payout.period)} payout={payout}
    save={b => call(`/investors/investments/${v.inv.id}/payouts/${payout.id}`, 'PUT', b, 'Interest paid corrected')} />);
  const undo = (v, payout) => call(`/investors/investments/${v.inv.id}/payouts/${payout.id}`, 'DELETE', null, 'Payout removed').then(r => r !== true && toast(r));
  const shared = { ctx, db, byId, views, today, call, pay, editPay, undo, openSheet, toast };

  return (
    <>
      <Head title={listTab ? L('Investors', 'முதலீட்டாளர்கள்') : L('Interest payouts', 'வட்டி செலுத்துதல்')}
        sub={listTab ? 'Money taken from investors, on the terms agreed with each.' : 'Interest to pay to investors this month, and anything overdue.'}>
        {listTab && <button className="btn pri" onClick={() => openSheet(<InvestorSheet ctx={ctx} save={b => call('/investors/people', 'POST', b, 'Investor added')} />)}>Add investor</button>}
      </Head>
      {error && <div className="alert" role="alert">{error}</div>}
      {listTab ? (openId && byId[openId] ? <Detail {...shared} person={byId[openId]} back={() => setOpenId(null)} /> : <List {...shared} open={setOpenId} />) : <Payouts {...shared} />}
    </>
  );
}

function Payouts({ views, byId, today, pay, editPay, undo }) {
  const due = duePayouts(views, today), overdue = due.filter(x => x.p.due < today);
  const monthStart = today.slice(0, 8) + '01', last = monthEnd(today);
  const paidThisMonth = views.flatMap(v => v.inv.payouts.filter(p => p.date >= monthStart && p.date <= last).map(p => ({ v, payout: p, period: v.schedule.find(s => s.key === p.period) })))
    .sort((a, b) => b.payout.date.localeCompare(a.payout.date));
  const live = views.filter(v => v.status !== 'closed');
  const maturing = views.filter(v => v.inv.maturityDate && v.inv.maturityDate >= today && v.inv.maturityDate <= last && v.balance > 0);
  return (
    <>
      <div className="grid g4">
        <div className="panel stat"><small>To pay by month end</small><b className="num">{money(sumOf(due, x => x.p.amount))}</b><span className="sub">{due.length} payout{due.length === 1 ? '' : 's'}</span></div>
        <div className="panel stat"><small>Overdue</small><b className="num" style={overdue.length ? { color: 'var(--bad)' } : null}>{money(sumOf(overdue, x => x.p.amount))}</b><span className="sub">{overdue.length} payout{overdue.length === 1 ? '' : 's'}</span></div>
        <div className="panel stat"><small>Paid this month</small><b className="num">{money(sumOf(paidThisMonth, x => x.payout.amount))}</b><span className="sub">{paidThisMonth.length} payout{paidThisMonth.length === 1 ? '' : 's'}</span></div>
        <div className="panel stat"><small>Money held from investors</small><b className="num">{money(sumOf(live, v => v.balance))}</b><span className="sub">{live.length} running investment{live.length === 1 ? '' : 's'}</span></div>
      </div>
      {maturing.length > 0 && <div className="note">Maturing this month: {maturing.map(v => `${byId[v.inv.investorId].name} on ${fmtDate(v.inv.maturityDate)} (${money(v.balance)} principal)`).join('; ')}. Record the principal returned as money out.</div>}
      <div className="panel"><h2>To pay</h2>
        <div className="rows" style={{ marginTop: 6 }}>
          {due.length ? due.map(({ v, p }) => { const who = byId[v.inv.investorId];
            return (
              <div className="row" key={v.inv.id + p.key}>
                <div className="who"><b>{who.name}{v.inv.label ? ' · ' + v.inv.label : ''}</b><span>{periodText(v.inv, p, fmtDate)} · {rateText(v.inv, money)}{who.phone ? ' · ' + who.phone : ''}</span></div>
                <b className="num">{money(p.amount)}</b>
                {p.due < today ? <span className="chip bad">Overdue since {fmtDate(p.due)}</span> : p.due === today ? <span className="chip gold">Due today</span> : <span className="chip">Due {fmtDate(p.due)}</span>}
                <button className="btn sm pri" onClick={() => pay(v, p)}>Mark paid</button>
              </div>); })
            : <p className="sub">Nothing to pay this month.</p>}
        </div>
      </div>
      <div className="panel"><h2>Paid this month</h2>
        <div className="rows" style={{ marginTop: 6 }}>
          {paidThisMonth.length ? paidThisMonth.map(({ v, payout, period }) => (
            <div className="row" key={payout.id}>
              <div className="who"><b>{byId[v.inv.investorId].name}{v.inv.label ? ' · ' + v.inv.label : ''}</b><span>{period ? periodText(v.inv, period, fmtDate) : 'Period ' + payout.period} · {payout.mode}{payout.note ? ' · ' + payout.note : ''}{payout.by ? ' · by ' + payout.by : ''}</span></div>
              <b className="num">{money(payout.amount)}</b><span className="chip good">Paid {fmtDate(payout.date)}</span>
              <button className="btn sm" onClick={() => editPay(v, payout)}>Edit</button>
              <button className="btn sm ghost" onClick={() => undo(v, payout)}>Undo</button>
            </div>))
            : <p className="sub">No interest paid yet this month.</p>}
        </div>
      </div>
      <p className="sub">Interest is the agreed rate on the balance. Money put in during a period earns the full period's interest; money taken out earns only for the days before it went out.</p>
    </>
  );
}

function List({ db, views, today, open }) {
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const rows = db.investors.map(p => { const vs = views.filter(v => v.inv.investorId === p.id);
    const next = vs.flatMap(v => v.unpaid).sort((a, b) => a.due.localeCompare(b.due))[0];
    return { p, vs, next, balance: sumOf(vs, v => v.balance), paid: sumOf(vs, v => v.interestPaid), overdue: sumOf(vs, v => v.overdue.length) }; })
    .filter(r => !needle || (r.p.name + ' ' + r.p.phone).toLowerCase().includes(needle));
  const active = rows.filter(r => !r.p.archived), archived = rows.filter(r => r.p.archived);
  if (!db.investors.length) return <div className="panel"><h2>No investors yet</h2><p className="sub">Add an investor, then add their investment with the amount, start date and the interest terms agreed.</p></div>;
  return (
    <>
      <div className="filters"><div style={{ flex: '1 1 240px' }}><input type="search" placeholder="Search name or mobile" value={q} onChange={e => setQ(e.target.value)} aria-label="Search investors" /></div></div>
      <InvestorTable rows={active} open={open} />
      {archived.length > 0 && <div className="panel"><h2>Archived investors</h2>
        <p className="sub">All their money has been returned. Kept for the record; open one to see its history or restore it.</p>
        <InvestorTable rows={archived} open={open} plain />
      </div>}
      {!rows.length && <p className="sub">No investors match.</p>}
    </>
  );
}

function InvestorTable({ rows, open, plain }) {
  if (!rows.length) return null;
  return (
      <div className={plain ? 'scroll' : 'panel scroll'} style={plain ? { marginTop: 8 } : null}><table>
        <thead><tr><th>Investor</th><th className="r">Money in now</th><th className="r">Interest paid</th><th>Next payout</th><th>Investments</th></tr></thead>
        <tbody>{rows.map(({ p, vs, next, balance, paid, overdue }) => (
          <tr className="click" key={p.id} tabIndex={0} onClick={() => open(p.id)} onKeyDown={e => { if (e.key === 'Enter') open(p.id); }}>
            <td><b>{p.name}</b><br /><span className="sub">{p.phone || 'No mobile'}</span></td>
            <td className="r num">{money(balance)}</td>
            <td className="r num">{money(paid)}</td>
            <td>{overdue ? <span className="chip bad">{overdue} overdue</span> : next ? <span className="num">{money(next.amount)} on {fmtDate(next.due)}</span> : <span className="sub">None</span>}</td>
            <td>{vs.length ? vs.map(v => <div key={v.inv.id} className="sub">{rateText(v.inv, money)}, {payText(v.inv)}</div>) : <span className="sub">None yet</span>}</td>
          </tr>))}
        </tbody>
      </table></div>
  );
}

function Detail({ ctx, person, views, today, call, pay, editPay, undo, openSheet, toast, back }) {
  const mine = views.filter(v => v.inv.investorId === person.id);
  const [confirm, setConfirm] = useState('');
  const removeInvestor = () => call(`/investors/people/${person.id}`, 'DELETE', null, 'Investor removed').then(r => (r === true ? back() : toast(r)));
  const held = mine.reduce((t, v) => t + v.deposited - v.withdrawn, 0); // all money in less all money out, as the server counts it
  const setArchived = archived => call(`/investors/people/${person.id}/archived`, 'PUT', { archived }, archived ? `${person.name} archived` : `${person.name} restored`).then(r => r !== true && toast(r));
  return (
    <>
      <div><button className="btn sm ghost" style={{ paddingLeft: 0 }} onClick={back}>← All investors</button></div>
      <div className="panel">
        <div className="head"><div><h2>{person.name}{person.archived && <span className="chip" style={{ marginLeft: 8, verticalAlign: 'middle' }}>Archived</span>}</h2><p className="sub">{person.phone || 'No mobile'}{person.note ? ' · ' + person.note : ''}</p></div>
          <div className="acts">
            <button className="btn sm" onClick={() => openSheet(<InvestorSheet ctx={ctx} investor={person} save={b => call(`/investors/people/${person.id}`, 'PUT', b, 'Saved')} />)}>Edit</button>
            {!mine.length && (confirm === person.id ? <><button className="btn sm pri" onClick={removeInvestor}>Yes, remove</button><button className="btn sm" onClick={() => setConfirm('')}>Keep</button></>
              : <button className="btn sm ghost" onClick={() => setConfirm(person.id)}>Remove</button>)}
            {person.archived ? <button className="btn sm pri" onClick={() => setArchived(false)}>Restore</button> : <>
              <button className="btn sm" onClick={() => setArchived(true)} disabled={held > 0} title={held > 0 ? `${money(held)} is still with you. Record the money returned first.` : 'Move to Archived investors'}>Archive</button>
              <button className="btn sm pri" onClick={() => openSheet(<InvestmentSheet ctx={ctx} investor={person} save={b => call('/investors/investments', 'POST', b, 'Investment added')} />)}>Add investment</button>
            </>}
          </div></div>
        {person.archived ? <div className="note" style={{ marginTop: 10 }}>Archived: all money has been returned. No new investment or money in can be recorded until it is restored. Any interest still due keeps showing on Interest payouts.</div>
          : held > 0 && mine.length > 0 && <p className="sub" style={{ marginTop: 6 }}>Can be archived once all money is returned ({money(held)} still with you).</p>}
        <div style={{ marginTop: 10 }}>
          <KV k="Money in now">{money(mine.reduce((t, v) => t + v.balance, 0))}</KV>
          <KV k="Interest paid so far">{money(mine.reduce((t, v) => t + v.interestPaid, 0))}</KV>
        </div>
      </div>
      {mine.length ? mine.map(v => <Investment key={v.inv.id} {...{ ctx, person, v, today, call, pay, editPay, undo, openSheet, toast }} />)
        : <p className="sub">No investments yet. Use "Add investment" to record the money and the terms agreed.</p>}
    </>
  );
}

function Investment({ ctx, person, v, today, call, pay, editPay, undo, openSheet, toast }) {
  const { inv } = v, [confirm, setConfirm] = useState(false), [all, setAll] = useState(false);
  const base = `/investors/investments/${inv.id}`;
  const removable = !inv.payouts.length && inv.movements.length === 1;
  const moves = [...inv.movements].sort((a, b) => a.date.localeCompare(b.date));
  const schedule = all ? v.schedule : v.schedule.slice(-12);
  const move = type => openSheet(<MovementSheet ctx={ctx} investor={person} inv={inv} type={type} balance={v.balance} save={b => call(`${base}/movements`, 'POST', b, type === 'deposit' ? 'Money in recorded' : 'Money out recorded')} />);
  const editMove = m => openSheet(<MovementSheet ctx={ctx} investor={person} inv={inv} balance={v.balance} entry={m} opening={m.id === inv.movements[0].id}
    save={b => call(`${base}/movements/${m.id}`, 'PUT', b, 'Entry corrected')} />);
  return (
    <div className="panel">
      <div className="head">
        <div><h2>{inv.label || 'Investment from ' + fmtDate(inv.startDate)}</h2>
          <p className="sub">{rateText(inv, money)}, {payText(inv)} · from {fmtDate(inv.startDate)}{inv.maturityDate ? ' · matures ' + fmtDate(inv.maturityDate) : ''}</p></div>
        <span className={'chip' + (v.status === 'overdue' ? ' bad' : v.status === 'closed' ? '' : ' good')}>{v.status === 'overdue' ? `${v.overdue.length} overdue` : v.status === 'closed' ? 'Closed' : 'Running'}</span>
      </div>
      <div className="grid g2" style={{ marginTop: 10 }}>
        <div>
          <KV k="Money in now">{money(v.balance)}</KV>
          <KV k="Put in / taken out">{money(v.deposited)} / {money(v.withdrawn)}</KV>
          <KV k="Interest paid so far">{money(v.interestPaid)}</KV>
          {v.accrued !== null && <KV k="Interest built up so far">{money(v.accrued)}</KV>}
          {v.next && <KV k={v.next.key === 'M' ? 'Interest at maturity' : 'Next payout'}>{money(v.next.amount)} on {fmtDate(v.next.due)}</KV>}
        </div>
        <div>
          <h3 style={{ margin: '0 0 4px', fontSize: 14 }}>Money in and out</h3>
          {moves.map(m => (
            <div className="kv" key={m.id}><span>{fmtDate(m.date)} · {m.type === 'deposit' ? 'In' : 'Out'}{m.note ? ' · ' + m.note : ''}</span>
              <b className="num" style={m.type === 'withdrawal' ? { color: 'var(--bad)' } : null}>{m.type === 'deposit' ? '+' : '−'} {money(m.amount)}
                <button className="btn sm ghost" style={{ padding: '0 0 0 8px' }} aria-label="Edit entry" onClick={() => editMove(m)}>Edit</button>
                {m.id !== inv.movements[0].id && <button className="btn sm ghost" style={{ padding: '0 0 0 8px' }} aria-label="Remove entry"
                  onClick={() => call(`${base}/movements/${m.id}`, 'DELETE', null, 'Entry removed').then(r => r !== true && toast(r))}>×</button>}</b></div>))}
          <div className="acts" style={{ marginTop: 8 }}>
            {!person.archived && <button className="btn sm" onClick={() => move('deposit')}>Money in</button>}
            {v.balance > 0 && <button className="btn sm" onClick={() => move('withdrawal')}>Money out</button>}
          </div>
        </div>
      </div>
      <div className="scroll" style={{ marginTop: 12 }}><table>
        <thead><tr><th>{inv.payEvery === 0 ? 'Payout' : 'Period'}</th><th>Due</th><th className="r">Interest</th><th>Status</th><th /></tr></thead>
        <tbody>{schedule.map(p => (
          <tr key={p.key}>
            <td>{periodText(inv, p, fmtDate)}</td><td className="num">{fmtDate(p.due)}</td>
            <td className="r num">{money(p.amount)}{p.carried > 0 ? <><br /><span className="sub">includes {money(p.carried)} for money added in earlier periods</span></> : null}{p.key === 'M' && !p.payout && p.due > today ? <><br /><span className="sub">{money(p.accrued)} built up so far</span></> : null}</td>
            <td>{p.payout ? <span className="chip good">Paid {money(p.payout.amount)} on {fmtDate(p.payout.date)} · {p.payout.mode}</span>
              : p.amount <= 0 ? <span className="chip">Nothing due</span> : p.due < today ? <span className="chip bad">Overdue</span> : p.due === today ? <span className="chip gold">Due today</span> : <span className="chip">Upcoming</span>}</td>
            <td className="r">{p.payout ? <div className="acts" style={{ justifyContent: 'flex-end' }}><button className="btn sm" onClick={() => editPay(v, p.payout)}>Edit</button><button className="btn sm ghost" onClick={() => undo(v, p.payout)}>Undo</button></div>
              : p.amount > 0 && <button className={'btn sm' + (p.due <= today ? ' pri' : '')} onClick={() => pay(v, p)}>Mark paid</button>}</td>
          </tr>))}
        </tbody>
      </table></div>
      {v.schedule.length > 12 && <button className="btn sm ghost" onClick={() => setAll(!all)}>{all ? 'Show the latest 12 periods' : `Show all ${v.schedule.length} periods`}</button>}
      <div className="acts" style={{ marginTop: 12 }}>
        <button className="btn sm" onClick={() => openSheet(<InvestmentSheet ctx={ctx} investor={person} inv={inv} locked={inv.payouts.length > 0} save={b => call(base, 'PUT', b, 'Terms saved')} />)}>Edit terms</button>
        {removable && (confirm ? <><span className="sub">Remove this investment?</span><button className="btn sm pri" onClick={() => call(base, 'DELETE', null, 'Investment removed').then(r => r !== true && toast(r))}>Yes, remove</button><button className="btn sm" onClick={() => setConfirm(false)}>Keep</button></>
          : <button className="btn sm ghost" onClick={() => setConfirm(true)}>Remove investment</button>)}
      </div>
    </div>
  );
}
