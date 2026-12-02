import React from 'react';
import { api } from '../api/client.js';
import { Head, KV, Shop, ScopeNote } from '../components/parts.jsx';
import { money, fmtDate, download } from '../utils/format.js';

export default function DayClose({ ctx }) {
  const { data, L, act, toast, memberOf, blockOf } = ctx, s = data.summary;
  const chitById = Object.fromEntries(data.chits.map(c => [c.id, c]));
  const due = data.chits.filter(c => c.dueToday);
  const collectors = [...new Set(data.blocks.filter(b => !b.archived).map(b => b.collector))];
  const late = data.chits.filter(c => c.status !== 'closed' && c.arrearDays >= 3).sort((a, b) => b.arrearDays - a.arrearDays);
  const voided = data.voidedToday || [];
  // Today's receipts, including the ones voided, so the day book shows every receipt number.
  const csv = () => { const q = v => '"' + String(v).replace(/"/g, '""') + '"';
    download(`daybook-${data.today}.csv`, 'Receipt,Time,Shop,Member,Scheme,Days,Amount,Mode,Collector,Entered by,Status\n' +
      [...data.todayPayments, ...voided.filter(p => p.date === data.today)].sort((a, b) => a.receiptNo.localeCompare(b.receiptNo, 'en', { numeric: true })).map(p => { const c = chitById[p.chitId], m = memberOf(c);
        return [p.receiptNo, p.time, m.shopNo, q(m.name), q(c.schemeName), p.days, p.voided ? 0 : p.amount, p.mode, p.collector, p.by || '', p.voided ? q(`Void (${p.amount}): ${p.voidReason}, by ${p.voidedBy}`) : 'Valid'].join(','); }).join('\n')); };
  const remind = c => { const m = memberOf(c);
    navigator.clipboard.writeText(`Vanakkam ${m.owner}, your Thandal (${c.schemeName}) for shop ${m.shopNo} has ${c.arrearDays} days pending, ${money(c.arrearDays * c.daily)}. Kindly pay our collector ${blockOf(c).collector} today.`)
      .then(() => toast('Reminder copied'), () => toast('Could not copy')); };
  return (
    <>
      <Head title={L('Day close', 'நாள் முடிவு')} sub="Tally each collector, then tick their cash as received. That locks the day for them: no more collections, and their receipts can only be voided by someone with Void any receipt."><button className="btn" onClick={csv}>Download day book (CSV)</button></Head>
      <ScopeNote ctx={ctx} />
      <div className="panel"><h2>Cash position today</h2>
        <div style={{ marginTop: 10 }}>
          <KV k="Collected from shops (cash in)">+ {money(s.collected)}</KV><KV k={`Handed over on new chits (${s.handedCountToday}) (cash out)`}>− {money(s.handedOutToday)}</KV>
          <KV k="Net cash movement">{money(s.collected - s.handedOutToday)}</KV><KV k="Deduction income on new chits">{money(s.deductionToday)}</KV>
        </div>
      </div>
      <div className="grid g2">
        {collectors.map(a => { const mine = due.filter(c => blockOf(c).collector === a), pays = data.todayPayments.filter(p => p.collector === a);
          const cash = pays.filter(p => p.mode === 'Cash').reduce((x, p) => x + p.amount, 0), total = pays.reduce((x, p) => x + p.amount, 0);
          return (
            <div className="panel" key={a}>
              <div className="head"><h2>{a}</h2><span className="chip">{mine.filter(c => c.todayDays > 0).length} of {mine.length} shops</span></div>
              <div style={{ marginTop: 10 }}><KV k="Cash to hand over">{money(cash)}</KV><KV k="Non-cash received">{money(total - cash)}</KV><KV k="Total">{money(total)}</KV></div>
              <label className="check" style={{ borderTop: '1px solid var(--line)', marginTop: 8 }}>
                <input type="checkbox" checked={!!data.dayClose[a]} onChange={e => act(() => api('/dayclose', 'POST', { collector: a, received: e.target.checked }))} /><span>Cash received at office{data.dayClose[a] ? ' · day locked' : ''}</span>
              </label>
            </div>
          ); })}
      </div>
      <div className="panel"><h2>Voided today</h2>
        <div className="rows" style={{ marginTop: 6 }}>
          {voided.length ? voided.map(p => { const c = chitById[p.chitId], m = memberOf(c);
            return <div className="row" key={p.id}><Shop>{m.shopNo}</Shop><div className="who"><b>{p.receiptNo} · {money(p.amount)}{p.date !== data.today ? ' · from ' + fmtDate(p.date) : ''}</b><span>{p.voidReason} · voided by {p.voidedBy}{p.by ? ', entered by ' + p.by : ''}</span></div><span className="chip bad">Void</span></div>; })
            : <p className="sub">No receipts voided today.</p>}
        </div>
      </div>
      <div className="panel"><h2>Missed 3 days or more</h2>
        <div className="rows" style={{ marginTop: 6 }}>
          {late.length ? late.map(c => { const m = memberOf(c);
            return <div className="row" key={c.id}><Shop>{m.shopNo}</Shop><div className="who"><b>{m.name}</b><span>{m.owner} · {m.phone} · {blockOf(c).collector}</span></div>
              <span className="chip bad">{c.arrearDays} days · {money(c.arrearDays * c.daily)}</span><button className="btn sm" onClick={() => remind(c)}>Copy reminder</button></div>; })
            : <p className="sub">No member has missed 3 or more days.</p>}
        </div>
      </div>
    </>
  );
}
