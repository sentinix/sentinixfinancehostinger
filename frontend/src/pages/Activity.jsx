import React, { useCallback, useEffect, useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import { api } from '../api/client.js';
import { Head, Shop } from '../components/parts.jsx';
import { money, fmtDate } from '../utils/format.js';
import AuditTrail from '../audit/AuditTrail.jsx';
import { nextDay } from '../utils/dates.js';

// What each API change means, by method and route (see backend routes/index.js).
const ACTIONS = {
  'POST /auth/password': 'Changed own password', 'POST /auth/logout-all': 'Signed out everywhere',
  'POST /schemes': 'Created a scheme', 'PUT /schemes/:id': 'Edited a scheme', 'DELETE /schemes/:id': 'Deleted a scheme', 'PUT /schemes/:id/archived': 'Archived / restored a scheme',
  'POST /blocks': 'Added a block', 'PUT /blocks/:id': 'Edited a block', 'DELETE /blocks/:id': 'Deleted a block', 'PUT /blocks/:id/archived': 'Archived / restored a block',
  'POST /collectors': 'Added a collector', 'DELETE /collectors/:name': 'Removed a collector', 'PUT /collectors/:name/archived': 'Archived / restored a collector',
  'POST /modes': 'Added a payment mode', 'DELETE /modes/:name': 'Removed a payment mode', 'PUT /modes/:name/archived': 'Archived / restored a payment mode',
  'POST /members': 'Added a member', 'POST /members/:id/chits': 'Started another chit', 'PUT /members/:id/archived': 'Archived / restored a shop',
  'POST /chits/:id/handover': 'Handed over a chit', 'POST /chits/:id/close': 'Closed a chit',
  'POST /chits/:id/payments': 'Collected', 'POST /payments/:id/void': 'Voided a receipt',
  'POST /dayclose': 'Day close', 'PUT /settings': 'Changed business settings', 'POST /reset': 'Cleared all Thandal data', 'GET /backup': 'Downloaded a full backup',
  'POST /auction/clients': 'Added an auction client', 'PUT /auction/clients/:id': 'Edited an auction client', 'DELETE /auction/clients/:id': 'Removed an auction client', 'PUT /auction/clients/:id/archived': 'Archived / restored an auction client',
  'POST /auction/groups': 'Created an auction group', 'PUT /auction/groups/:id': 'Edited an auction group', 'DELETE /auction/groups/:id': 'Deleted an auction group', 'PUT /auction/groups/:id/archived': 'Archived / restored an auction group',
  'POST /auction/groups/:id/payments': 'Took an auction chit payment', 'POST /auction/payments/:pid/reverse': 'Reversed an auction chit receipt', 'DELETE /auction/payments/:pid': 'Deleted an auction chit receipt',
  'POST /users': 'Added a user', 'PUT /users/:id': 'Edited a user', 'POST /users/:id/password': 'Reset a password', 'DELETE /users/:id': 'Deleted a user',
  'POST /roles': 'Created a role', 'PUT /roles/:id': 'Edited a role', 'DELETE /roles/:id': 'Deleted a role'
};

const time = at => new Date(at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', second: '2-digit' }); // India time, like receipts

// A short, readable line for what was sent. Big bodies (an auction sheet) are cut short.
function details(r) {
  const b = r.body || {};
  if (r.route === '/payments/:id/void') { const n = r.note || {};
    return `${n.receiptNo || ''} · ${money(n.amount)} from ${fmtDate(n.date)}${n.enteredBy ? ', entered by ' + n.enteredBy : ''} · Reason: ${b.reason || ''}`; }
  if (r.route === '/chits/:id/payments') return `${b.days} day${b.days === 1 ? '' : 's'} · ${b.mode}`;
  if (r.route === '/backup') { const n = (r.note && r.note.counts) || {};
    return `${Object.values(n).reduce((a, b) => a + b, 0).toLocaleString('en-IN')} records${n.payments !== undefined ? `, ${n.payments.toLocaleString('en-IN')} payments` : ''}`; }
  if (r.route === '/reset') return 'Thandal members, chits and payments deleted';
  if (r.route === '/dayclose') return `${b.collector}: ${b.received ? 'cash received, day locked' : 'unticked, day reopened'}`;
  const text = Object.entries(b).map(([k, v]) => `${k}: ${typeof v === 'object' && v !== null ? JSON.stringify(v) : v}`).join(' · ');
  return text.length > 160 ? text.slice(0, 160) + '…' : text;
}

export default function Activity({ ctx }) {
  const [mode, setMode] = useState('day');
  return (
    <>
      <div className="filters" role="tablist">
        <button role="tab" aria-pressed={mode === 'day'} onClick={() => setMode('day')}>By day</button>
        <button role="tab" aria-pressed={mode === 'trail'} onClick={() => setMode('trail')}>Audit trail</button>
      </div>
      {mode === 'day' ? <DayView ctx={ctx} /> : <><Head title={ctx.L('Audit trail', 'தணிக்கை பதிவு')} sub="Who did what, to which record, when, why and who approved it." /><AuditTrail toast={ctx.toast} /></>}
    </>
  );
}

function DayView({ ctx }) {
  const { data, L, toast, memberOf } = ctx;
  const [date, setDate] = useSticky('act-date', data.today), [who, setWho] = useSticky('act-who', '');
  const [res, setRes] = useState(null);
  const load = useCallback(() => {
    setRes(null);
    api('/audit?date=' + date).then(setRes).catch(e => { toast(e.message); setRes({ rows: [] }); });
  }, [date, toast]);
  useEffect(() => { load(); }, [load]);

  const chitById = Object.fromEntries(data.chits.map(c => [c.id, c]));
  const chitOf = r => { const m = /\/chits\/([^/]+)/.exec(r.path), id = m ? m[1] : r.note && r.note.chitId; return id ? chitById[id] : null; };
  const rows = res ? res.rows.filter(r => !who || r.by === who) : [];
  const people = res ? [...new Set(res.rows.map(r => r.by))].sort() : [];
  const collected = rows.filter(r => r.route === '/chits/:id/payments').length, voids = rows.filter(r => r.route === '/payments/:id/void').length;

  return (
    <>
      <Head title={L('Activity', 'செயல்பாடு')} sub="Every change, who made it and when. Nothing here can be edited or deleted.">
        <button className="btn" onClick={load}>Refresh</button>
      </Head>
      <div className="filters">
        <input type="date" value={date} max={nextDay(data.today)} onChange={e => e.target.value && setDate(e.target.value)} aria-label="Date" style={{ width: 'auto' }} />
        <button aria-pressed={!who} onClick={() => setWho('')}>Everyone</button>
        {people.map(p => <button key={p} aria-pressed={who === p} onClick={() => setWho(p)}>{p}</button>)}
      </div>
      {res && <p className="sub">{rows.length} change{rows.length === 1 ? '' : 's'} · {collected} collection{collected === 1 ? '' : 's'} · {voids} void{voids === 1 ? '' : 's'}{res.more ? ' · showing the latest 1,000' : ''}</p>}
      <div className="panel scroll"><table>
        <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Details</th></tr></thead>
        <tbody>
          {!res ? <tr><td colSpan="4" className="sub">Loading…</td></tr>
            : rows.length ? rows.map((r, i) => { const c = chitOf(r), label = ACTIONS[`${r.method} ${r.route}`];
              return (
                <tr key={r.at + i}>
                  <td className="num">{time(r.at)}</td>
                  <td><b title={r.userId}>{r.userName || r.by}</b>{r.userName && r.userName !== r.by && <div className="sub">{r.by}</div>}</td>
                  <td>{label ? <span className={'chip' + (r.route === '/payments/:id/void' || r.method === 'DELETE' ? ' bad' : '')}>{label}</span> : <span className="sub">{r.method} {r.path}</span>}</td>
                  <td>{c && <><Shop>{memberOf(c).shopNo}</Shop> </>}{details(r)}{c && r.route === '/chits/:id/payments' ? ' · ' + money(c.daily * (r.body.days || 0)) : ''}</td>
                </tr>
              ); })
            : <tr><td colSpan="4" className="sub">No changes on this day.</td></tr>}
        </tbody>
      </table></div>
    </>
  );
}
