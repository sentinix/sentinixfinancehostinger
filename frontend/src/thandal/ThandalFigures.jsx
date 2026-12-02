import React from 'react';
import { ShopWho } from '../components/parts.jsx';
import { money, fmtDate, toDate } from '../utils/format.js';
import { thandalDashboard } from './dashboard.js';

const monthName = (ym, long) => toDate(ym + '-01').toLocaleDateString('en-IN', long ? { month: 'long', year: 'numeric' } : { month: 'short' });
const SHOW = 8; // overdue loans listed

function Stat({ label, value, hint, bad }) {
  return <div className="panel stat"><small>{label}</small><b className="num" style={bad ? { color: 'var(--bad)' } : null}>{value}</b><span className="sub">{hint}</span></div>;
}

function Cols({ items, label, today }) {
  const max = Math.max(1, ...items.map(x => x.amount));
  return (
    <div className="mini-cols" role="list" aria-label={label} style={{ gridTemplateColumns: `repeat(${items.length},minmax(0,1fr))` }}>
      {items.map(x => (
        <div key={x.key} className="col" role="listitem" tabIndex={0} aria-label={`${x.long}: ${money(x.amount)}`}>
          <span className="tip">{x.long}<b className="num">{money(x.amount)}</b>{x.note}</span>
          <span className="track">{x.amount > 0 && <i style={{ height: Math.max(2, (x.amount / max) * 100) + '%', ...(x.key === today ? { background: 'var(--gold)' } : null) }} />}</span>
          <span className="mon">{x.short}</span>
        </div>))}
    </div>
  );
}

// The Thandal dashboard: the whole business in figures, not just today. Shown on its own page and on Today.
export default function ThandalFigures({ ctx }) {
  const { data, memberOf, blockOf } = ctx;
  const d = thandalDashboard(data.chits, data.blocks, blockOf, data.today), t = d.total;
  const net = Math.round(t.collected - t.given), maxGiven = Math.max(1, ...d.byBlock.map(b => b.given));
  const pct = t.lent ? Math.round((t.collected / t.lent) * 100) : 0;
  return (
    <>
      {!t.loans && !d.awaiting.count ? <div className="panel"><p className="sub">No loans given yet.</p></div> : <>
        <div className="grid stat4">
          <Stat label="Cash given out" value={money(t.given)} hint={`${t.loans} loan${t.loans === 1 ? '' : 's'} · ${t.running} running`} />
          <Stat label="Deduction earned" value={money(t.deduction)} hint={`Kept at handover, on loans of ${money(t.lent)}`} />
          <Stat label="Collected so far" value={money(t.collected)} hint={`${pct}% of the loans`} />
          <Stat label="Net position" value={money(net)} hint="Collected minus cash given out" bad={net < 0} />
          <Stat label="Still to collect" value={money(t.toCollect)} hint={`From ${t.running} running loan${t.running === 1 ? '' : 's'}`} />
          <Stat label="Arrears" value={money(t.arrears)} hint={t.behind ? `${t.behind} shop${t.behind === 1 ? '' : 's'} behind` : 'Nobody behind'} bad={t.arrears > 0} />
          <Stat label="Past the end date" value={money(d.overdue.amount)} hint={`${d.overdue.list.length} loan${d.overdue.list.length === 1 ? '' : 's'} still owing`} bad={d.overdue.amount > 0} />
          <Stat label="Awaiting handover" value={money(d.awaiting.amount)} hint={`${d.awaiting.count} loan${d.awaiting.count === 1 ? '' : 's'} · ${t.closed} closed`} />
        </div>

        <div className="panel"><h2>By block</h2>
          <div className="scroll"><table className="by-type">
            <thead><tr><th>Block</th><th className="r">Loans</th><th>Cash given out</th><th className="r">Deduction</th><th className="r">Collected</th><th className="r">Still to collect</th><th className="r">Arrears</th></tr></thead>
            <tbody>{d.byBlock.map(b => (
              <tr key={b.id}>
                <td><b>{b.name}</b></td>
                <td className="r num">{b.loans}{b.running !== b.loans ? <span className="sub"> ({b.running} running)</span> : null}</td>
                <td><span className="hbar" title={`${b.name}: ${money(b.given)} given out`}><span className="trk"><i style={{ width: (b.given / maxGiven) * 100 + '%' }} /></span><b className="num">{money(b.given)}</b></span></td>
                <td className="r num">{money(b.deduction)}</td>
                <td className="r num">{money(b.collected)}</td>
                <td className="r num">{money(b.toCollect)}</td>
                <td className="r num" style={b.arrears ? { color: 'var(--bad)' } : null}>{money(b.arrears)}</td>
              </tr>))}</tbody>
          </table></div>
        </div>

        <div className="grid g2">
          <div className="panel"><h2>Collection, last 14 days</h2>
            <span className="sub">{money(data.trend.reduce((s, x) => s + x.amount, 0))} in 14 days</span>
            <Cols label="Money collected each day" today={data.today}
              items={data.trend.map(x => ({ key: x.date, amount: x.amount, long: fmtDate(x.date), short: x.date.slice(8), note: x.date === data.today ? 'Today' : '' }))} />
          </div>
          <div className="panel"><h2>Cash given out by month</h2>
            <span className="sub">{money(d.handed.reduce((s, x) => s + x.amount, 0))} over the last {d.handed.length} months</span>
            <Cols label="Cash handed over each month" today={data.today.slice(0, 7)}
              items={d.handed.map(x => ({ key: x.month, amount: x.amount, long: monthName(x.month, true), short: monthName(x.month), note: `${x.count} loan${x.count === 1 ? '' : 's'}` }))} />
          </div>
        </div>

        {d.overdue.list.length > 0 && <div className="panel"><h2>Past the end date, still owing</h2>
          <div className="rows" style={{ marginTop: 6 }}>
            {d.overdue.list.slice(0, SHOW).map(c => { const m = memberOf(c);
              return <div className="row" key={c.id}><ShopWho m={m} /><div className="who"><span>Ended {fmtDate(c.endDate)} · {c.paidDays} of {c.days} days paid · {blockOf(c)?.name}</span></div><b className="num" style={{ color: 'var(--bad)' }}>{money(c.balance)}</b></div>; })}
            {d.overdue.list.length > SHOW && <p className="sub">and {d.overdue.list.length - SHOW} more</p>}
          </div>
        </div>}
      </>}
    </>
  );
}
