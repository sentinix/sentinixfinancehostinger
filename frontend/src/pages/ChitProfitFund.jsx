import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import FundHistory from '../chit/FundHistory.jsx';
import { ExcessByMonth } from './ChitAnalysis.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText, localToday, reportPath } from '../chit/chitBook.js';
import { companyPath } from '../chit/company.js';
import { cashLabel } from '../chit/dayBook.js';
import { COLUMNS, MONEY, profitFund, profitFundTable, rateText, scheduleText } from '../chit/profitFund.js';

const STATUS = { running: ['Running', 'நடப்பில்'], completed: ['Completed', 'முடிந்தது'], upcoming: ['Starts later', 'பின்னர் தொடங்கும்'], settled: ['Settled', 'முடிக்கப்பட்டது'] };
const money = p => (p < 0 ? '−' : '') + paiseINR(Math.abs(p)).replace(/\.00$/, '');

// Profit & Company Fund: the company's money now, then one line per group with what the company earned from it and the group's own money. Tap a group for its months.
export default function ChitProfitFund({ L = en => en }) {
  const [src, setSrc] = useState(null), [error, setError] = useState(''), [open, setOpen] = useState('');
  useEffect(() => {
    let live = true; const day = localToday();
    Promise.all([api('/chit/pl'), api(`/chit/day-book?from=${day}&to=${day}`), api('/chit/company')]).then(([pl, book, company]) => live && setSrc({ pl, book, f: profitFund({ pl, book, company }) }), e => live && setError(e.message));
    return () => { live = false; };
  }, []);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!src) return <div className="panel"><p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p></div>;
  const { pl, book, f } = src, T = f.totals, F = f.fund, C = f.company, cols = [...COLUMNS, ...MONEY], signed = p => (p < 0 ? 'neg' : '');
  const cell = (k, p) => <td key={k} data-label={L(...cols.find(c => c[0] === k).slice(1))} className={k === 'totalPaise' ? 'pos' : k === 'toPayPaise' && p > 0 ? 'neg' : signed(p)}>{k === 'totalPaise' || k === 'heldPaise' ? <b>{money(p)}</b> : p ? money(p) : '—'}</td>;
  return (
    <div className="grid" style={{ gap: 14 }}>
      <div className="panel">
        <div className="head"><h3>{L('Company fund', 'நிறுவன நிதி')} <span className="sub">· {L(`as of ${dateText(f.today)}`, `${dateText(f.today)} நிலவரப்படி`)}</span></h3></div>
        <Tiles>
          <Tile label={cashLabel(book, L)} value={money(F.cashPaise)} className={signed(F.cashPaise)} />
          <Tile label={L('Bank / UPI balance', 'வங்கி / UPI இருப்பு')} value={money(F.accountPaise)} className={signed(F.accountPaise)} />
          <Tile label={L('Available (cash + bank)', 'இருப்பு (ரொக்கம் + வங்கி)')} value={money(F.availablePaise)} className={F.availablePaise < 0 ? 'neg' : 'pos'} />
          <Tile label={L('Still to pay winners', 'வெற்றியாளர்களுக்கு தர வேண்டியது')} value={money(F.owedPaise)} className={F.owedPaise ? 'neg' : ''} />
          {F.excessOwedPaise > 0 && <Tile label={L('Still to pay excess members', 'கூடுதல் உறுப்பினர்களுக்கு தர வேண்டியது')} value={money(F.excessOwedPaise)} className="neg" />}
          <Tile label={L('Left after paying them', 'தந்த பின் மீதம்')} value={money(F.afterOwedPaise)} className={F.afterOwedPaise < 0 ? 'neg' : 'pos'} />
        </Tiles>
        {F.unknownPaise !== 0 && <p className="note neg">{L(`${money(F.unknownPaise)} has no payment mode on record, so it is in neither balance.`, `${money(F.unknownPaise)}-க்கு பணம் செலுத்திய முறை பதிவாகவில்லை; எந்த இருப்பிலும் சேரவில்லை.`)}</p>}
        {C.auctions > 0 && <p className="note"><b>{L('Company auctions', 'நிறுவன ஏலங்கள்')}</b> ({C.auctions}): {L(`given out ${money(C.lentPaise)}, came back ${money(C.recoveredPaise)}, still to recover ${money(C.outstandingPaise)}.`, `கொடுத்தது ${money(C.lentPaise)}, திரும்பியது ${money(C.recoveredPaise)}, இன்னும் வர வேண்டியது ${money(C.outstandingPaise)}.`)} <Link to={companyPath()}>{L('Open', 'திற')} →</Link></p>}
      </div>
      <div className="panel">
        <div className="head"><h3>{L('Profit, group by group', 'லாபம், குழு வாரியாக')}</h3><ExportBar make={() => profitFundTable(f)} L={L} /></div>
        <p className="sub">{L('Commission is what each auction recorded, with the rate it comes to. Company auctions is the gain or loss realized on the auctions the company took and lent out. Tap a group for its months.', 'கமிஷன்: ஒவ்வொரு ஏலத்திலும் பதிந்தது, அதன் விகிதத்துடன். நிறுவன ஏலங்கள்: நிறுவனம் எடுத்துக் கொடுத்த ஏலங்களின் லாபம்/நஷ்டம். மாதங்களுக்கு குழுவைத் தட்டவும்.')}</p>
        {!f.rows.length ? <p className="note">{L('No group yet.', 'இன்னும் குழு இல்லை.')}</p> : <div className="scroll db-cardrows rp-profit"><table>
          <thead><tr><th className="l">{L('Group', 'குழு')}</th>{cols.map(([k, en, ta]) => <th key={k} className={k === 'collectedPaise' ? 'rp-split' : undefined}>{L(en, ta)}</th>)}</tr></thead>
          <tbody>{f.rows.map(g => <React.Fragment key={g.id}><tr>
            <td className="l db-name"><button type="button" className="rp-open chit-nav-item" aria-expanded={open === g.id} onClick={() => setOpen(o => (o === g.id ? '' : g.id))}>{open === g.id ? '▾' : '▸'} {g.name}</button>
              <div className="sub">{g.number} · {L(...(STATUS[g.status] || ['', '']))}{g.auctions > 0 && <> · {L(`commission ${rateText(g.rateBp)}`, `கமிஷன் ${rateText(g.rateBp)}`)}</>}</div></td>{cols.map(([k]) => cell(k, g[k]))}</tr>
            {open === g.id && <tr className="rp-more"><td colSpan={cols.length + 1}><div className="row" style={{ justifyContent: 'space-between' }}><span className="sub">{scheduleText(g.schedule, L)}</span><Link to={reportPath('group', g.id)}>{L('Payments report', 'வரவு அறிக்கை')} →</Link></div><FundHistory groupId={g.id} L={L} /></td></tr>}</React.Fragment>)}</tbody>
          <tfoot><tr><td className="l db-name"><b>{L('Total', 'மொத்தம்')}</b></td>{cols.map(([k]) => cell(k, T[k]))}</tr></tfoot></table></div>}
        <p className="note">{L(`Members have also paid ${money(f.paidAbovePaise)} above their dues, for later months: that is not profit.`, `உறுப்பினர்கள் பின்வரும் மாதங்களுக்கு ${money(f.paidAbovePaise)} கூடுதலாகச் செலுத்தியுள்ளனர்: அது லாபம் அல்ல.`)}</p>
        <ExcessByMonth r={pl} L={L} />
      </div>
    </div>
  );
}
