import React, { useState } from 'react';
import ExportBar from '../chit/ExportBar.jsx';
import { phoneText } from '../chit/chitBook.js';
import { asksOf, directory, directoryTable, totals } from './ledger.js';
import { countText, inr } from './text.js';
import { Fig, Mod, Split } from './bits.jsx';
import { SamePhone } from './LinkClient.jsx';

// Every client with a ticket or a loan: billed, paid, overdue, the loan balance, and one tap to their full ledger.
export default function Directory({ L, f, d, reload, toast, onOpen }) {
  const [q, setQ] = useState(''), list = directory(d.rows, f, q), all = totals(directory(d.rows, f)), t = totals(list), asks = f === 'all' ? asksOf(d.rows) : [];
  return <>
    <div className="tiles">
      <Fig label={L('Clients', 'வாடிக்கையாளர்கள்')} value={String(directory(d.rows, f).length)} sub={countText(L, all.tickets, all.loans)} />
      <Fig label={L('Net billed to date', 'இதுவரை நிகரத் தொகை')} value={all.billedPaise} />
      <Fig label={L('Payments received', 'பெற்ற தொகை')} value={all.paidPaise} tone="pos" />
      <Fig label={L('Shortage / overdue', 'பாக்கி / தாமதம்')} value={all.overduePaise} tone="neg" sub={<Split L={L} f={f} chit={all.chitOverduePaise} finance={all.loanOverduePaise} />} />
      {f !== 'chit' && <Fig label={L('Loan balance', 'கடன் பாக்கி')} value={all.loanLeftPaise} sub={L('with interest pending', 'நிலுவை வட்டியுடன்')} />}
    </div>
    {d.edits.link && asks.map(a => <SamePhone key={a.client.id} L={L} client={a.client} member={a.member} reload={reload} toast={toast} />)}
    <div className="panel">
      <div className="cl-bar"><label className="cl-search">{L('Search', 'தேடு')}<input value={q} onChange={e => setQ(e.target.value)} placeholder={L('Name, phone, client or shop number', 'பெயர், போன், வாடிக்கையாளர் அல்லது கடை எண்')} /></label>
        <ExportBar L={L} make={() => directoryTable(list, f, d.today)} /></div>
      {!list.length ? <p className="note">{L('No client matches.', 'பொருந்தும் வாடிக்கையாளர் இல்லை.')}</p> : <div className="scroll db-cardrows"><table>
        <thead><tr><th>{L('Client', 'வாடிக்கையாளர்')}</th><th className="l">{L('Accounts', 'கணக்குகள்')}</th><th>{L('Net billed', 'நிகரத் தொகை')}</th><th>{L('Paid', 'செலுத்தியது')}</th><th>{L('Overdue', 'பாக்கி')}</th>{f !== 'chit' && <th>{L('Loan balance', 'கடன் பாக்கி')}</th>}<th aria-label={L('Open', 'திற')} /></tr></thead>
        <tbody>{list.map(r => <tr key={r.key} className={r.prized.length ? 'cl-red' : undefined}>
          <td className="db-name"><b>{r.name}</b><div className="sub">{phoneText(r.phone)}{r.clients.length > 0 && f !== 'chit' && ` · ${r.clients.map(c => c.clientNo).join(', ')}`}</div>{r.prized.length > 0 && <Prized L={L} groups={r.prized} />}</td>
          <td className="l" data-label={L('Accounts', 'கணக்குகள்')}>{r.sum.tickets > 0 && <div><Mod L={L} m="chit" /> {r.sum.tickets}</div>}{r.sum.loans > 0 && <div><Mod L={L} m="finance" /> {r.sum.loans}</div>}</td>
          <td data-label={L('Net billed', 'நிகரத் தொகை')}>{inr(r.sum.billedPaise)}</td><td data-label={L('Paid', 'செலுத்தியது')}>{inr(r.sum.paidPaise)}</td>
          <td data-label={L('Overdue', 'பாக்கி')} className={r.sum.overduePaise > 0 ? 'neg' : undefined}>{inr(r.sum.overduePaise)}</td>{f !== 'chit' && <td data-label={L('Loan balance', 'கடன் பாக்கி')}>{r.sum.loans ? inr(r.sum.loanLeftPaise) : '—'}</td>}
          <td className="cl-act"><button type="button" className="btn sm" onClick={() => onOpen(r.key)}>{L('Open & print', 'திற & அச்சிடு')}</button></td></tr>)}</tbody>
        <tfoot><tr><td className="db-name">{L(`Total, ${list.length} clients`, `மொத்தம், ${list.length} பேர்`)}</td><td className="l" data-label={L('Accounts', 'கணக்குகள்')}>{countText(L, t.tickets, t.loans)}</td><td data-label={L('Net billed', 'நிகரத் தொகை')}>{inr(t.billedPaise)}</td><td data-label={L('Paid', 'செலுத்தியது')}>{inr(t.paidPaise)}</td><td data-label={L('Overdue', 'பாக்கி')}>{inr(t.overduePaise)}</td>{f !== 'chit' && <td data-label={L('Loan balance', 'கடன் பாக்கி')}>{inr(t.loanLeftPaise)}</td>}<td /></tr></tfoot>
      </table></div>}
    </div>
  </>;
}
// A member who took the auction and has stopped paying: whom to ask.
export function Prized({ L, groups }) {
  return <div className="cl-prized">{groups.map(g => <div key={g.id}><span className="chip bad">{L('Prized, not paying', 'ஏலம் எடுத்து செலுத்தவில்லை')}</span> {g.name}: {g.guarantor && g.guarantor.name ? L(`ask guarantor ${g.guarantor.name}`, `ஜாமீன்தாரர் ${g.guarantor.name}-இடம் கேட்கவும்`) : L('no guarantor recorded', 'ஜாமீன்தாரர் பதிவாகவில்லை')}</div>)}</div>;
}
