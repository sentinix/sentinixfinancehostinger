import React, { useState } from 'react';
import { api } from '../api/client.js';
import { Head, Shop, CollectSheet, ReceiptSheet, VoidSheet, EditPaymentSheet, ScopeNote, canVoid } from '../components/parts.jsx';
import { money } from '../utils/format.js';
import ReceiptHistory from '../thandal/ReceiptHistory.jsx';

export default function Collect({ ctx }) {
  const { data, L, act, openSheet, memberOf, blockOf, user } = ctx, s = data.summary;
  const closed = c => !!data.dayClose[blockOf(c).collector]; // cash received at the office: the day is locked
  const blocks = data.blocks.filter(b => !b.archived); // archived blocks have no active shops
  const mineIds = blocks.filter(b => user.collector && b.collector === user.collector).map(b => b.id);
  const [q, setQ] = useState(''), [block, setBlock] = useState(mineIds.length ? 'mine' : 'all');
  const needle = q.toLowerCase();
  const list = data.chits.filter(c => { const m = memberOf(c);
    return c.dueToday && (block === 'all' || (block === 'mine' ? mineIds.includes(m.blockId) : m.blockId === block)) && (!needle || (m.name + m.owner + m.shopNo).toLowerCase().includes(needle)); })
    .sort((a, b) => (a.todayDays > 0) - (b.todayDays > 0) || memberOf(a).shopNo.localeCompare(memberOf(b).shopNo));
  return (
    <>
      <Head title={L('Collect', 'வசூல்')} sub={`${s.shopsDone} of ${s.shopsDue} shops collected · ${money(s.collected)} so far`} />
      <ScopeNote ctx={ctx} />
      <div className="filters">
        <div style={{ flex: '1 1 220px' }}><input type="search" placeholder="Search shop number, shop or owner" value={q} onChange={e => setQ(e.target.value)} aria-label="Search" /></div>
        {mineIds.length > 0 && <button aria-pressed={block === 'mine'} onClick={() => setBlock('mine')}>My blocks</button>}
        <button aria-pressed={block === 'all'} onClick={() => setBlock('all')}>All</button>
        {blocks.map(b => <button key={b.id} aria-pressed={block === b.id} onClick={() => setBlock(b.id)}>{b.name}</button>)}
      </div>
      <div className="panel"><div className="rows">
        {list.length ? list.map(c => { const m = memberOf(c), pays = data.todayPayments.filter(p => p.chitId === c.id), last = pays[pays.length - 1];
          return (
            <div className="row" key={c.id}>
              <Shop>{m.shopNo}</Shop>
              <div className="who"><b>{m.name}</b><span>{m.owner} · {c.schemeName} · day {c.elapsed} of {c.days}</span></div>
              {last ? <>
                <span className="chip good">Collected {money(c.todayAmount)} · {last.mode}{last.edited ? ' · edited' : ''}</span>
                <div className="acts">
                  <button className="btn sm" onClick={() => openSheet(<ReceiptSheet ctx={ctx} payment={last} chit={c} />)}>Receipt</button>
                  {c.balance > 0 && !closed(c) && <button className="btn sm" onClick={() => openSheet(<CollectSheet ctx={ctx} chit={c} />)}>{c.dueDays > 0 ? `${c.dueDays} more due` : 'Advance'}</button>}
                  {canVoid(ctx, last) && <button className="btn sm" onClick={() => openSheet(<EditPaymentSheet ctx={ctx} paymentId={last.id} shopNo={m.shopNo} />)}>Edit</button>}
                  {canVoid(ctx, last) && <button className="btn sm ghost" onClick={() => openSheet(<VoidSheet ctx={ctx} payment={last} shopNo={m.shopNo} />)}>Void</button>}
                </div>
              </> : closed(c) ? <span className="chip">Day closed for {blockOf(c).collector}</span> : <>
                <span className={'chip' + (c.dueDays > 1 ? ' bad' : '')}>{c.dueDays > 1 ? `${c.dueDays} days due · ${money(c.dueDays * c.daily)}` : `Due ${money(c.daily)}`}</span>
                <div className="acts">
                  <button className="btn sm pri collect" onClick={() => openSheet(<CollectSheet ctx={ctx} chit={c} />)}>Collect {money(c.daily)}</button>
                </div>
              </>}
            </div>
          ); }) : <p className="sub">No shops match.</p>}
      </div></div>
      {(ctx.can('collect') || ctx.can('void')) && <ReceiptHistory ctx={ctx} />}
    </>
  );
}
