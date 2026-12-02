import React from 'react';
import { calcMonth, calendarMonth, inr, monthCount } from './calc.js';
import { Field } from './ui.jsx';

// payments (null while loading) feed the Received column; onPay opens a month's payments below the sheet.
export default function AuctionTab({ group: g, clientName, onChange, payments, payMonth, onPay }) {
  const n = monthCount(g);
  const taken = {};
  for (const k in g.months) if (g.months[k].winner) taken[g.months[k].winner] = +k;

  const setMonth = (m, patch) =>
    onChange({ ...g, months: { ...g.months, [m]: { winner: '', bid: '', comm: '', ...g.months[m], ...patch } } });

  const received = m => {
    if (!payments) return '·';
    const t = payments.filter(p => p.month === m && !p.voided).reduce((s, p) => s + p.amount, 0);
    return t ? inr(t) : '·';
  };

  let balance = 0, commTotal = 0;
  const rows = [];
  for (let m = 1; m <= n; m++) {
    const c = calcMonth(g, m);
    if (c.entered) { balance += c.diff; commTotal += c.commAmt; }
    const show = v => (c.entered ? v : '·');
    rows.push(
      <tr key={m} className={payMonth === m ? 'sel' : ''}>
        <td>{m}{calendarMonth(g, m) && <div className="note">{new Date(calendarMonth(g, m) + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</div>}</td>
        <td className="l">
          <select value={c.winner} onChange={e => setMonth(m, { winner: e.target.value })}>
            <option value="">Select</option>
            {g.members.filter(x => !(x.cid in taken) || taken[x.cid] === m).map(x => (
              <option key={x.cid} value={x.cid}>{clientName(x.cid)}</option>
            ))}
          </select>
        </td>
        <td><Field type="number" min="0" step="100" placeholder="0" value={c.entered ? c.bid : ''} onCommit={v => setMonth(m, { bid: v === '' ? '' : +v })} /></td>
        <td><Field className="small" type="number" min="0" step="0.5" value={c.comm} onCommit={v => setMonth(m, { comm: v === '' ? '' : +v })} /></td>
        <td>{show(inr(c.receives))}</td>
        <td>{show(inr(c.commAmt))}</td>
        <td>{show(inr(c.collect))}</td>
        <td className={c.entered ? 'key' : ''}>{show(inr(c.per))}</td>
        <td>{c.payers}</td>
        <td>{show(inr(c.collected))}</td>
        <td className={c.diff < 0 ? 'neg' : 'pos'}>{show(inr(c.diff))}</td>
        <td className={balance < 0 ? 'neg' : ''}>{show(inr(balance))}</td>
        <td>{received(m)}</td>
        <td><button type="button" className={'btn sm' + (payMonth === m ? '' : ' pri')} onClick={() => onPay(payMonth === m ? null : m)}>
          {payMonth === m ? 'Close' : 'Record payment'}
        </button></td>
      </tr>
    );
  }

  return (
    <div className="panel">
      <div className="facts">
        <div><b>{inr(g.value)}</b><span>Chit value</span></div>
        <div><b>{g.members.length}</b><span>Members</span></div>
        <div><b>÷ {g.divisor}</b><span>Payment divided by</span></div>
        <div><b>{inr(commTotal)}</b><span>Commission so far</span></div>
        <div><b>{inr(balance)}</b><span>Balance in hand</span></div>
      </div>
      {g.members.length === 0 ? (
        <p className="note">Add members in Group &amp; Members to start the auction sheet.</p>
      ) : (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Month</th><th className="l">Auction winner</th><th>Bid discount</th><th>Comm %</th>
                <th>Winner gets</th><th>Commission</th><th>To collect</th><th>Per member</th>
                <th>Paying</th><th>Collected</th><th>Extra / short</th><th>Balance</th><th>Received</th><th></th>
              </tr>
            </thead>
            <tbody>{rows}</tbody>
          </table>
        </div>
      )}
      <p className="note">
        Per member = (chit value − bid discount + commission) ÷ {g.divisor}. "Paying" is how many members pay that
        month, set in Group &amp; Members. Extra collected from additional members builds the balance that pays the later months.
        Received is what members have actually paid towards that month; use Record payment to take a payment without leaving the sheet.
      </p>
    </div>
  );
}
