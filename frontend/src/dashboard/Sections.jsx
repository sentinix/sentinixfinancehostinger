import React from 'react';
import { inr as auctionInr } from '../auction/calc.js';
import { inr, nice } from '../interest/calc.js';
import { rupees, monthLabel, dashboard, BUILT_IN_TYPES } from '../chitledger/utils.js';
import { money, fmtDate } from '../utils/format.js';
import { periodText } from '../investors/calc.js';

const SHOW = 6; // rows per list; the business's own screen has the rest

export function AuctionSection({ sum, clientName }) {
  if (!sum.rows.length) return <p className="sub">No auction chit groups yet.</p>;
  return (
    <div className="panel scroll"><table>
      <thead><tr><th>Group</th><th className="r">Chit value</th><th className="r">Members</th><th>Auctions</th><th>Next</th><th className="r">Commission so far</th><th className="r">Balance in hand</th></tr></thead>
      <tbody>{sum.rows.map(({ g, n, done, comm, balance, next, last }) => {
        const won = last ? g.months[last] : null;
        return (
          <tr key={g.id}>
            <td><b>{g.name}</b>{won && won.winner ? <><br /><span className="sub">Month {last} won by {clientName(won.winner)}</span></> : null}</td>
            <td className="r num">{auctionInr(g.value)}</td>
            <td className="r num">{g.members.length}</td>
            <td style={{ minWidth: 130 }}>{g.members.length ? <><span className="num">{done} of {n} months</span><div className="bar lt" style={{ height: 6, marginTop: 4 }}><i style={{ width: (done / n) * 100 + '%' }} /></div></> : <span className="sub">—</span>}</td>
            <td>{!g.members.length ? <span className="chip">No members yet</span> : next === null ? <span className="chip good">All months done</span> : <span className="chip gold">Month {next}</span>}</td>
            <td className="r num">{auctionInr(comm)}</td>
            <td className="r num" style={balance < 0 ? { color: 'var(--bad)' } : null}>{auctionInr(balance)}</td>
          </tr>
        ); })}</tbody>
    </table></div>
  );
}

export function InterestSection({ sum, today, onCollectDay, onOpen }) {
  const open = sum.rows.filter(o => !o.p).sort((a, b) => a.r.due.localeCompare(b.r.due));
  const monthly = !sum.rows.length ? (sum.daily.length ? null : <p className="sub">No client interest falls due this month.</p>) : (
    <div className="panel"><h2>Interest due this month, not yet received</h2>
      <div className="rows" style={{ marginTop: 6 }}>
        {open.length ? open.slice(0, SHOW).map(({ l, r }) => (
          <div className="row" key={l.id}><div className="who"><b>{l.name}</b><span>{l.phone ? l.phone + ' · ' : ''}{l.rate}% on {inr(r.bal)}</span></div>
            <b className="num">{inr(r.amount)}</b>{r.due < today ? <span className="chip bad">Overdue since {nice(r.due)}</span> : <span className="chip gold">Due {nice(r.due)}</span>}</div>))
          : <p className="sub">All of this month's interest is received.</p>}
        {open.length > SHOW && <p className="sub">and {open.length - SHOW} more on the Interest ledger.</p>}
      </div>
    </div>
  );
  // Per-day loans: today's interest and the days missed, with Collect today for the ones still due.
  const daily = sum.daily.length > 0 && (
    <div className="panel"><h2>Daily interest (per-day loans)</h2>
      <p className="sub">{sum.dailyDue.count ? `${sum.dailyDue.count} due today · ${inr(sum.dailyDue.amount)}` : 'Every per-day loan is paid for today.'}
        {sum.dailyMissed > 0 ? ` · ${inr(sum.dailyMissed)} missed on earlier days` : ''}</p>
      <div className="rows" style={{ marginTop: 6 }}>
        {sum.daily.slice(0, SHOW).map(({ l, v }) => (
          <div className="row" key={l.id}><div className="who"><b>{l.name}</b><span>{l.phone ? l.phone + ' · ' : ''}{inr(v.rateNow)} a day on {inr(Math.max(0, l.principal - l.repayments.reduce((t, r) => t + (r.amount || 0), 0)))}</span></div>
            {v.missedDays > 0 && <span className="chip bad">{v.missedDays} day{v.missedDays === 1 ? '' : 's'} missed · {inr(v.missedAmount)}</span>}
            {v.dueToday ? <><span className="chip gold">Due today</span>{onCollectDay && <button className="btn sm pri collect" onClick={() => onCollectDay(l, v.rateNow)}>Collect today</button>}</> : <span className="chip good">Paid today</span>}
          </div>))}
        {sum.daily.length > SHOW && <p className="sub">and {sum.daily.length - SHOW} more on the Interest ledger. <button className="btn sm ghost" onClick={onOpen}>Open</button></p>}
      </div>
    </div>
  );
  return <>{daily}{monthly}</>;
}

export function LedgerSection({ sum }) {
  if (!sum.rows.length) return <p className="sub">No outside chits recorded yet.</p>;
  return (
    <div className="panel"><h2>Installments to pay</h2>
      <div className="rows" style={{ marginTop: 6 }}>
        {sum.due.length ? sum.due.slice(0, SHOW).map(({ c, s, months, amount }) => (
          <div className="row" key={c.id}><div className="who"><b>{c.name}</b><span>{c.organiser ? c.organiser + ' · ' : ''}{rupees(c.installment)} a month{c.dueDay ? ', due day ' + c.dueDay : ''}</span></div>
            <b className="num">{rupees(amount)}</b>{s.status === 'overdue' ? <span className="chip bad">{months} months behind, from {monthLabel(s.nextMonth)}</span> : <span className="chip gold">Due {monthLabel(s.nextMonth)}</span>}</div>))
          : <p className="sub">Every outside chit is paid up for this month.</p>}
        {sum.due.length > SHOW && <p className="sub">and {sum.due.length - SHOW} more on Outside investment.</p>}
      </div>
    </div>
  );
}

// The Outside investment dashboard, in brief: totals, money by type and the installments ahead.
// Type names come with each chit (typeName), so the built-in list is enough to order them.
export function InvestmentDashboard({ chits, onOpenType }) {
  if (!chits.length) return null;
  const d = dashboard(chits, BUILT_IN_TYPES, undefined, 6), t = d.total;
  const maxPaid = Math.max(1, ...d.byType.map(x => x.paid)), maxAhead = Math.max(1, ...d.ahead.map(x => x.amount));
  return (
    <>
      <div className="grid g4">
        {[['Invested so far', rupees(t.paid), `${d.running} running, ${d.count} in all`], ['Received back', rupees(t.received), 'Prize money and maturity'],
          ['Net position', rupees(t.net), 'Received minus invested', t.net < 0], ['Still to pay', rupees(t.pending), d.overdue ? `${rupees(d.overdue)} overdue` : 'Nothing overdue']]
          .map(([label, value, hint, bad]) => (
            <div className="panel stat" key={label}><small>{label}</small><b className="num" style={bad ? { color: 'var(--bad)' } : null}>{value}</b><span className="sub">{hint}</span></div>))}
      </div>
      <div className="grid g2">
        <div className="panel"><h2>By type</h2>
          <div className="scroll"><table className="by-type">
            <thead><tr><th>Type</th><th className="r">Count</th><th>Invested so far</th><th className="r">Still to pay</th></tr></thead>
            <tbody>{d.byType.map(x => (
              <tr key={x.key}>
                <td><button className="type-link" onClick={() => onOpenType(x.key)}>{x.name}</button></td>
                <td className="r num">{x.count}</td>
                <td><span className="hbar" title={`${x.name}: ${rupees(x.paid)} invested`}><span className="trk"><i style={{ width: (x.paid / maxPaid) * 100 + '%' }} /></span><b className="num">{rupees(x.paid)}</b></span></td>
                <td className="r num">{rupees(x.pending)}</td>
              </tr>))}</tbody>
          </table></div>
        </div>
        <div className="panel"><h2>Payments ahead</h2>
          <span className="sub">{rupees(d.ahead.reduce((s, x) => s + x.amount, 0))} over the next {d.ahead.length} months</span>
          <div className="mini-cols" role="list" aria-label="Installments to pay each month" style={{ gridTemplateColumns: `repeat(${d.ahead.length},minmax(0,1fr))` }}>
            {d.ahead.map(x => (
              <div key={x.month} className="col" role="listitem" tabIndex={0} aria-label={`${monthLabel(x.month)}: ${rupees(x.amount)}`}>
                <span className="tip">{monthLabel(x.month)}<b className="num">{rupees(x.amount)}</b>{x.count} installment{x.count === 1 ? '' : 's'}</span>
                <span className="track">{x.amount > 0 && <i style={{ height: Math.max(2, (x.amount / maxAhead) * 100) + '%' }} />}</span>
                <span className="mon">{monthLabel(x.month).split(' ')[0]}</span>
              </div>))}
          </div>
        </div>
      </div>
    </>
  );
}

export function InvestorSection({ sum, today }) {
  if (!sum.investors) return <p className="sub">No investors recorded yet.</p>;
  return (
    <div className="panel"><h2>Interest to pay investors by month end</h2>
      <div className="rows" style={{ marginTop: 6 }}>
        {sum.due.length ? sum.due.slice(0, SHOW).map(({ v, p }) => (
          <div className="row" key={v.inv.id + p.key}><div className="who"><b>{sum.byId[v.inv.investorId]?.name}{v.inv.label ? ' · ' + v.inv.label : ''}</b><span>{periodText(v.inv, p, fmtDate)}</span></div>
            <b className="num">{money(p.amount)}</b>{p.due < today ? <span className="chip bad">Overdue since {fmtDate(p.due)}</span> : <span className="chip gold">Due {fmtDate(p.due)}</span>}</div>))
          : <p className="sub">Nothing to pay investors this month.</p>}
        {sum.due.length > SHOW && <p className="sub">and {sum.due.length - SHOW} more on Interest payouts.</p>}
      </div>
    </div>
  );
}
