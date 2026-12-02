import React, { useEffect, useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import { api } from '../api/client.js';
import { EditPaymentSheet, VoidSheet, canVoid } from '../components/parts.jsx';
import { money, fmtDate } from '../utils/format.js';
import { nextDay } from '../utils/dates.js';

const addDays = (d, n) => { const [y, m, day] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10); };

// Every receipt of a date range, today and earlier, newest first: search by shop or receipt number, and Edit or Void the ones you
// may. Earlier days need "Void any receipt"; your own receipt of today can be changed until the day is closed.
export default function ReceiptHistory({ ctx }) {
  const { data, openSheet } = ctx, today = data.today;
  const [from, setFrom] = useSticky('rh-from', addDays(today, -6)), [to, setTo] = useSticky('rh-to', today), [q, setQ] = useState('');
  const [rows, setRows] = useState(null), [more, setMore] = useState(false), [err, setErr] = useState('');
  // Reloads when the range or the search changes, and after an edit or a void (the app's data is refreshed then).
  useEffect(() => {
    if (!from || !to || from > to) return undefined;
    let live = true;
    const t = setTimeout(() => {
      api(`/payments?from=${from}&to=${to}${q.trim() ? '&q=' + encodeURIComponent(q.trim()) : ''}`)
        .then(r => { if (live) { setRows(r.payments); setMore(r.truncated); setErr(''); } }, e => live && setErr(e.message));
    }, q ? 300 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [from, to, q, data]);
  const valid = rows ? rows.filter(p => !p.voided) : [];
  const preset = n => { setFrom(addDays(today, -n)); setTo(today); };
  return (
    <div className="panel"><div className="head"><div><h2>Receipt history</h2><p className="sub">Every receipt, today and earlier. Edit one to correct how it was paid, its date, time or days; void a wrong one.</p></div></div>
      <div className="filters" style={{ marginTop: 8 }}>
        <div style={{ flex: '1 1 200px' }}><input type="search" placeholder="Search shop number, shop, owner or receipt" value={q} onChange={e => setQ(e.target.value)} aria-label="Search receipts" /></div>
        <label className="field" style={{ margin: 0 }}>From<input type="date" value={from} max={to} onChange={e => setFrom(e.target.value || from)} /></label>
        <label className="field" style={{ margin: 0 }}>To<input type="date" value={to} min={from} max={nextDay(today)} onChange={e => setTo(e.target.value || to)} /></label>
        <button onClick={() => preset(0)}>Today</button><button onClick={() => preset(6)}>7 days</button><button onClick={() => preset(29)}>30 days</button>
      </div>
      {err ? <div className="alert" role="alert">{err}</div> : rows === null ? <p className="sub">Loading…</p> : rows.length === 0 ? <p className="sub" style={{ marginTop: 8 }}>No receipts in this range.</p> : (
        <div className="scroll" style={{ marginTop: 8 }}><table>
          <thead><tr><th>Date</th><th>Receipt</th><th>Shop</th><th className="r">Days</th><th className="r">Amount</th><th>Paid by</th><th>Collector</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {rows.map(p => {
              const can = !p.voided && canVoid(ctx, p);
              return (
                <tr key={p.id} style={p.voided ? { opacity: 0.55 } : undefined}>
                  <td>{fmtDate(p.date)}<br /><span className="sub">{p.time}</span></td>
                  <td>{p.receiptNo}</td>
                  <td><b>{p.shopNo}</b> {p.member}<br /><span className="sub">{p.scheme}{p.forDate ? ` · for ${fmtDate(p.forDate)}` : ''}</span></td>
                  <td className="r num">{p.days}</td><td className="r num">{money(p.amount)}</td>
                  <td>{p.mode}</td><td>{p.collector || '–'}{p.by ? <><br /><span className="sub">by {p.by}</span></> : null}</td>
                  <td>{p.voided ? <span className="chip bad" title={p.voidReason}>Void</span> : p.edited ? <span className="chip">Edited</span> : <span className="chip good">OK</span>}</td>
                  <td>{can ? <div className="acts">
                    <button className="btn sm" onClick={() => openSheet(<EditPaymentSheet ctx={ctx} paymentId={p.id} shopNo={p.shopNo} />)}>Edit</button>
                    <button className="btn sm ghost" onClick={() => openSheet(<VoidSheet ctx={ctx} payment={p} shopNo={p.shopNo} />)}>Void</button>
                  </div> : !p.voided && <span className="sub" title="Receipts of earlier days, and other people's, need the Void any receipt permission">{p.date === today ? 'Locked' : 'Needs a manager'}</span>}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr><td colSpan="3"><b>Total ({valid.length} receipt{valid.length === 1 ? '' : 's'}, void ones not counted)</b></td><td className="r num"><b>{valid.reduce((t, p) => t + p.days, 0)}</b></td><td className="r num"><b>{money(valid.reduce((t, p) => t + p.amount, 0))}</b></td><td colSpan="4" /></tr></tfoot>
        </table></div>
      )}
      {more && <p className="sub">Showing the latest 500. Narrow the dates or search to see the rest.</p>}
    </div>
  );
}
