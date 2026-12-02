import React, { useState } from 'react';
import { api } from '../api/client.js';
import { Head, KV, Shop } from '../components/parts.jsx';
import { money } from '../utils/format.js';

function HandoverSheet({ ctx, chit: c }) {
  const { act, closeSheet, memberOf, data } = ctx, m = memberOf(c);
  const [date, setDate] = useState(data.today); // the day the money was handed over: today unless it went out earlier
  const go = async startToday => { if (await act(() => api(`/chits/${c.id}/handover`, 'POST', { startToday, date }), `${money(c.handover)} handed over to ${m.shopNo}`)) closeSheet(); };
  return (
    <>
      <div><span className="chip">{m.shopNo} · {c.schemeName}</span><h2 style={{ marginTop: 8 }}>Hand over to {m.owner}</h2><p className="sub">{m.name}</p></div>
      <div>
        <KV k="Chit amount">{money(c.amount)}</KV><KV k={`Deduction ${c.deductionPct}%`}>− {money(c.deduction)}</KV>
        <div className="kv"><span>Cash to hand over</span><b className="num" style={{ fontFamily: 'var(--display)', fontSize: 22 }}>{money(c.handover)}</b></div>
        <KV k="To be collected">{money(c.daily)} × {c.days} days</KV>
      </div>
      <label className="field">Handover date<input type="date" value={date} max={data.today} required onChange={e => setDate(e.target.value)} /></label>
      <div className="acts"><button className="btn pri" style={{ flex: 1 }} disabled={!date} onClick={() => go(false)}>Handed over, collect from the next day</button><button className="btn" disabled={!date} onClick={() => go(true)}>Collect from this day</button></div>
      <button className="btn ghost" onClick={closeSheet}>Cancel</button>
    </>
  );
}

export default function Handover({ ctx }) {
  const { data, L, act, openSheet, memberOf } = ctx;
  const wait = data.chits.filter(c => c.status === 'awaiting');
  const soon = data.chits.filter(c => c.handoverDate && (c.status !== 'active' || c.daysLeft <= 15)).sort((a, b) => a.daysLeft - b.daysLeft || (a.status === 'closed') - (b.status === 'closed'));
  return (
    <>
      <Head title={L('Handover', 'பட்டுவாடா')} sub="Hand over new chits after the deduction, and close chits once the full amount is collected." />
      <div className="panel"><h2>Awaiting handover</h2>
        <div className="rows" style={{ marginTop: 6 }}>
          {wait.length ? wait.map(c => { const m = memberOf(c);
            return <div className="row" key={c.id}><Shop>{m.shopNo}</Shop><div className="who"><b>{m.name}</b><span>{m.owner} · {c.schemeName}</span></div>
              <span className="num">{money(c.amount)} − {money(c.deduction)} = <b>{money(c.handover)}</b></span>
              <button className="btn sm pri" onClick={() => openSheet(<HandoverSheet ctx={ctx} chit={c} />)}>Hand over</button></div>; })
            : <p className="sub">No handovers pending. Add a member to start a new chit.</p>}
        </div>
      </div>
      <div className="panel"><h2>Finishing within 15 days</h2>
        <div className="scroll" style={{ marginTop: 8 }}><table>
          <thead><tr><th>Shop</th><th>Member</th><th className="r">Handed over</th><th className="r">Collected</th><th className="r">Balance</th><th className="r">Late fee</th><th>Status</th></tr></thead>
          <tbody>{soon.length ? soon.map(c => { const m = memberOf(c);
            return <tr key={c.id}><td><Shop>{m.shopNo}</Shop></td><td><b>{m.name}</b><br /><span className="sub">{c.schemeName}</span></td>
              <td className="r num">{money(c.handover)}</td><td className="r num">{money(c.collected)}</td><td className="r num"><b>{money(c.balance)}</b></td><td className="r num">{money(c.lateFee)}</td>
              <td>{c.status === 'closed' ? <span className="chip">Closed</span>
                : c.status === 'complete' ? <button className="btn sm pri" onClick={() => act(() => api(`/chits/${c.id}/close`, 'POST', {}), `Chit closed for ${m.shopNo}`)}>Close chit</button>
                : c.status === 'overdue' ? <span className="chip bad">Term over, balance due</span> : <span className="chip gold">{c.daysLeft} days left</span>}</td></tr>; })
            : <tr><td colSpan="7">Nothing finishing soon.</td></tr>}</tbody>
        </table></div>
      </div>
    </>
  );
}
