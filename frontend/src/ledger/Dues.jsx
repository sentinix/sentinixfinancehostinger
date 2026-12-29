import React, { useState } from 'react';
import ExportBar from '../chit/ExportBar.jsx';
import { phoneText } from '../chit/chitBook.js';
import { dueLines, duesTable, totals } from './ledger.js';
import { dueWhat, inr } from './text.js';
import { Fig, Mod } from './bits.jsx';

// Every ticket and loan with something overdue. Winners who stopped paying come first, in red, with the guarantor to ask.
export default function Dues({ L, f, d, list, onOpen }) {
  const [only, setOnly] = useState(false), all = dueLines(list, f), red = all.filter(x => x.prized), lines = only && f !== 'finance' ? red : all, t = totals(list), sum = l => l.reduce((s, x) => s + x.overduePaise, 0);
  return <>
    <div className="tiles">
      <Fig label={L('Total overdue', 'மொத்த பாக்கி')} value={t.overduePaise} tone="neg" sub={L(`${new Set(all.map(x => x.key)).size} clients`, `${new Set(all.map(x => x.key)).size} பேர்`)} />
      {f !== 'finance' && <Fig label={L('Chit shortage', 'சீட்டு பாக்கி')} value={t.chitOverduePaise} sub={L('the same as Dues & pending', 'நிலுவை பக்கத்தில் உள்ளதே')} />}
      {f !== 'chit' && <Fig label={L('Finance overdue', 'நிதி தாமதம்')} value={t.loanOverduePaise} sub={L('the same as Finance dues', 'நிதி நிலுவையில் உள்ளதே')} />}
      {f !== 'finance' && <Fig label={L('Prized and not paying', 'ஏலம் எடுத்து செலுத்தாதோர்')} value={sum(red)} tone={red.length ? 'neg' : ''} sub={L(`${red.length} ticket${red.length === 1 ? '' : 's'}`, `${red.length} சீட்டுகள்`)} />}
    </div>
    <div className="panel">
      <div className="cl-bar">{f !== 'finance' && <label className="check"><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} /> {L('Only prized members who owe', 'ஏலம் எடுத்து பாக்கி உள்ளவர்கள் மட்டும்')}</label>}<ExportBar L={L} make={() => duesTable(lines, d.today, x => dueWhat(L, x))} /></div>
      {f !== 'finance' && <p className="note">{L('Chit: share less that month\'s dividend (dividend ÷ number of months), for months with an auction recorded.', 'சீட்டு: பங்கு − அந்த மாத ஈவு (ஈவு ÷ மாதங்களின் எண்ணிக்கை), ஏலம் பதிவான மாதங்களுக்கு.')}</p>}
      {!lines.length ? <p className="note">{L('Nothing is overdue.', 'பாக்கி எதுவும் இல்லை.')}</p> : <div className="scroll db-cardrows"><table>
        <thead><tr><th>{L('Client', 'வாடிக்கையாளர்')}</th><th className="l">{L('Account', 'கணக்கு')}</th><th className="l">{L('What is due', 'எது பாக்கி')}</th><th className="l">{L('Guarantor', 'ஜாமீன்தாரர்')}</th><th>{L('Overdue', 'பாக்கி')}</th><th aria-label={L('Open', 'திற')} /></tr></thead>
        <tbody>{lines.map(x => <tr key={x.module + x.id + x.key} className={x.prized ? 'cl-red' : undefined}>
          <td className="db-name"><b>{x.name}</b><div className="sub">{phoneText(x.phone)}</div>{x.prized && <span className="chip bad">{L(`Prized, month ${x.prized.join(', ')}`, `ஏலம் எடுத்தார், மாதம் ${x.prized.join(', ')}`)}</span>}</td>
          <td className="l" data-label={L('Account', 'கணக்கு')}><Mod L={L} m={x.module} /><div>{x.ref}</div></td><td className="l cl-wrap" data-label={L('What is due', 'எது பாக்கி')}>{dueWhat(L, x)}</td>
          <td className="l" data-label={L('Guarantor', 'ஜாமீன்தாரர்')}>{!x.prized ? '—' : x.guarantor.name ? <b>{x.guarantor.name}{x.guarantor.verified && ' ✓'}</b> : <span className="neg">{L('Not recorded', 'பதிவாகவில்லை')}</span>}</td><td data-label={L('Overdue', 'பாக்கி')} className="neg">{inr(x.overduePaise)}</td>
          <td className="cl-act"><button type="button" className="btn sm" onClick={() => onOpen(x.key)}>{L('Open & print', 'திற & அச்சிடு')}</button></td></tr>)}</tbody>
        <tfoot><tr><td className="db-name">{L('Total', 'மொத்தம்')}</td><td /><td /><td /><td data-label={L('Overdue', 'பாக்கி')}>{inr(sum(lines))}</td><td /></tr></tfoot></table></div>}
    </div>
  </>;
}
