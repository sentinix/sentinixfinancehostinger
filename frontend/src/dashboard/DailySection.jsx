import React from 'react';
import { Link } from 'react-router-dom';
import { ShopWho, ReceiptSheet, ScopeNote } from '../components/parts.jsx';
import { money, fmtDate } from '../utils/format.js';

// Thandal on the dashboard: today's collection, block progress, the last 14 days and the latest receipts.
export default function DailySection({ ctx }) {
  const { data, memberOf, blockOf, openSheet, can } = ctx, s = data.summary;
  const pct = s.target ? Math.min(100, (s.collected / s.target) * 100) : 0;
  const due = data.chits.filter(c => c.dueToday);
  const max = Math.max(...data.trend.map(t => t.amount), s.target, 1);
  const chitById = Object.fromEntries(data.chits.map(c => [c.id, c]));
  const recent = data.todayPayments.slice(-6).reverse();
  return (
    <>
      <ScopeNote ctx={ctx} />
      <section className="hero">
        <div><span className="of">Collected today</span><div className="big num">{money(s.collected)}</div><span className="of num">of {money(s.target)} target · {s.shopsDone} of {s.shopsDue} shops</span></div>
        <div className="bar"><i style={{ width: pct + '%' }} /></div>
        <div className="split">
          <span>Cash<br /><b className="num">{money(s.cash)}</b></span><span>Non-cash<br /><b className="num">{money(s.nonCash)}</b></span>
          <span>Still to collect<br /><b className="num">{money(Math.max(0, s.target - s.collected))}</b></span>
        </div>
      </section>
      <div className="grid g4">
        <div className="panel stat"><small>Pending shops</small><b className="num">{s.shopsDue - s.shopsDone}</b></div>
        <div className="panel stat"><small>Arrears outstanding</small><b className="num">{money(s.arrears)}</b></div>
        <div className="panel stat"><small>Balance with shops</small><b className="num">{money(s.outstanding)}</b></div>
        <div className="panel stat"><small>Awaiting handover</small><b className="num">{s.awaiting}</b></div>
      </div>
      <div className="grid g2">
        <div className="panel"><h2>Block progress</h2>
          <div className="grid" style={{ gap: 12, marginTop: 12 }}>
            {data.blocks.filter(b => !b.archived).map(b => { const cs = due.filter(c => memberOf(c).blockId === b.id), d = cs.filter(c => c.todayDays > 0).length;
              return <div key={b.id}><div className="kv" style={{ border: 0 }}><b>{b.name}</b><span className="num">{d} of {cs.length} shops</span></div><div className="bar lt"><i style={{ width: (cs.length ? (d / cs.length) * 100 : 0) + '%' }} /></div></div>; })}
          </div>
        </div>
        <div className="panel"><h2>Last 14 days</h2>
          <svg viewBox="0 0 284 92" style={{ width: '100%', marginTop: 8 }} role="img" aria-label="Daily collection for the last 14 days">
            <line x1="0" y1="74.5" x2="284" y2="74.5" stroke="var(--line)" />
            {data.trend.map((t, i) => { const h = (t.amount / max) * 64; return <rect key={t.date} x={6 + i * 19.6} y={74 - h} width="13" height={Math.max(h, 1)} rx="2" fill={i === 13 ? 'var(--gold)' : 'var(--brand)'} opacity={i === 13 ? 1 : 0.55}><title>{fmtDate(t.date)}: {money(t.amount)}</title></rect>; })}
            <text x="6" y="88">{fmtDate(data.trend[0].date)}</text><text x="278" y="88" textAnchor="end">Today {money(s.collected)}</text>
          </svg>
        </div>
      </div>
      <div className="panel">
        <div className="head"><h2>Latest receipts</h2>{can('collect') && <Link className="btn sm" to="/collect">Go to collection</Link>}</div>
        <div className="rows" style={{ marginTop: 6 }}>
          {recent.length ? recent.map(p => { const c = chitById[p.chitId], m = memberOf(c);
            return <div className="row" key={p.id}><ShopWho m={m} /><div className="who"><span>{p.receiptNo} · {p.time} · {p.mode} · {blockOf(c).collector}</span></div><b className="num">{money(p.amount)}</b><button className="btn sm" onClick={() => openSheet(<ReceiptSheet ctx={ctx} payment={p} chit={c} />)}>Receipt</button></div>; })
            : <p className="sub">No collections yet today.</p>}
        </div>
      </div>
    </>
  );
}
