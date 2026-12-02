import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { paiseINR } from '../chit/shared.js';
import { reportPath, localToday, dateText } from '../chit/chitBook.js';
import { fundFigures, fundTable, scheduleText } from '../chit/fundView.js';
import { companyPath } from '../chit/company.js';
import FundHistory from '../chit/FundHistory.jsx';

const STATUS_TA = { running: 'நடப்பில்', completed: 'முடிந்தது', upcoming: 'பின்னர் தொடங்கும்' }, STATUS_EN = { running: 'Running', completed: 'Completed', upcoming: 'Starts later' };

// Company fund: the company's overall money in one place. What is available (the Cash book: every group and the company auctions), what is still to pay winners, and each group's
// collection against what it has paid out, with the company auctions' lent, recovered and outstanding. Figures only; the Cash book has the day-by-day entries.
export default function ChitFund({ L = en => en }) {
  const [f, setF] = useState(null), [error, setError] = useState(''), [open, setOpen] = useState(null);
  useEffect(() => {
    const day = localToday();
    Promise.all([api('/chit/pl'), api(`/chit/cashbook?from=${day}&to=${day}`), api('/chit/company')]).then(([pl, book, company]) => setF(fundFigures({ pl, book, company }))).catch(e => setError(e.message));
  }, []);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!f) return <div className="panel"><p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p></div>;
  const T = f.totals, C = f.company;
  return (
    <div className="panel">
      <div className="toolbar-end"><ExportBar make={() => fundTable(f)} L={L} /></div>
      <p className="note">{L(`As of ${dateText(f.today)}. Available is the Cash book's cash in hand plus the account balance, for every group and the company auctions. It does not hold back money already promised to winners: that is the "still to pay winners" line.`, `${dateText(f.today)} நிலவரப்படி. இருப்பு என்பது பண புத்தகத்தின் கையிருப்பு மற்றும் கணக்கு இருப்பு, எல்லா குழுக்களும் நிறுவன ஏலங்களும் உட்பட. வெற்றியாளர்களுக்கு தர வேண்டியது இதில் கழிக்கப்படவில்லை.`)}</p>
      <Tiles>
        <Tile label={L('Available (cash + account)', 'இருப்பு (ரொக்கம் + கணக்கு)')} value={paiseINR(f.availablePaise)} className={f.availablePaise < 0 ? 'neg' : 'pos'} />
        <Tile label={L('Cash in hand', 'கையிருப்பு ரொக்கம்')} value={paiseINR(f.cashPaise)} className={f.cashPaise < 0 ? 'neg' : ''} />
        <Tile label={L('Account (UPI + bank)', 'கணக்கு (UPI + வங்கி)')} value={paiseINR(f.accountPaise)} className={f.accountPaise < 0 ? 'neg' : ''} />
        <Tile label={L('Still to pay winners', 'வெற்றியாளர்களுக்கு தர வேண்டியது')} value={paiseINR(f.owedPaise)} className={f.owedPaise ? 'neg' : ''} />
        {f.excessOwedPaise > 0 && <Tile label={L('Still to pay excess members', 'கூடுதல் உறுப்பினர்களுக்கு தர வேண்டியது')} value={paiseINR(f.excessOwedPaise)} className="neg" />}
        {f.refundKeptPaise > 0 && <Tile label={L('Kept from refunds (income)', 'விலகியவர் தொகையில் வைத்தது (வருமானம்)')} value={paiseINR(f.refundKeptPaise)} className="pos" />}
        <Tile label={f.excessOwedPaise > 0 ? L('Left after paying winners and excess members', 'வெற்றியாளர்கள், கூடுதல் உறுப்பினர்களுக்கு தந்த பின் மீதம்') : L('Left after paying winners', 'வெற்றியாளர்களுக்கு தந்த பின் மீதம்')} value={paiseINR(f.afterOwedPaise)} className={f.afterOwedPaise < 0 ? 'neg' : 'pos'} />
      </Tiles>
      <h3 style={{ margin: '14px 0 4px' }}>{L('Company auctions', 'நிறுவன ஏலங்கள்')} <Link className="sub" to={companyPath()}>{L('open', 'திற')} →</Link></h3>
      <Tiles>
        <Tile label={L(`Given out (${C.auctions} auction${C.auctions === 1 ? '' : 's'})`, `கொடுத்தது (${C.auctions} ஏலம்)`)} value={paiseINR(C.lentPaise)} />
        <Tile label={L('Came back (principal)', 'திரும்பி வந்தது (அசல்)')} value={paiseINR(C.recoveredPaise)} className="pos" />
        <Tile label={L('Still to recover', 'இன்னும் வர வேண்டியது')} value={paiseINR(C.outstandingPaise)} className={C.outstandingPaise ? 'neg' : ''} />
        <Tile label={L('Gain / loss so far', 'இதுவரை லாபம் / நஷ்டம்')} value={paiseINR(C.realizedPaise)} className={C.realizedPaise < 0 ? 'neg' : 'pos'} />
      </Tiles>
      <h3 style={{ margin: '14px 0 4px' }}>{L('Group by group', 'குழு வாரியாக')}</h3>
      {!f.groups.length ? <p className="note">{L('No group yet.', 'இன்னும் குழு இல்லை.')}</p> : <div className="scroll"><table>
        <thead><tr><th className="l">{L('Group', 'குழு')}</th><th>{L('Collected', 'வசூல்')}</th><th>{L('Paid out', 'வழங்கியது')}</th><th>{L('Refunds', 'திருப்பியது')}</th><th>{L('In the group', 'குழுவில் உள்ளது')}</th><th>{L('Still to pay winners', 'வெற்றியாளர்களுக்கு தர வேண்டியது')}</th></tr></thead>
        <tbody>{f.groups.map(g => <React.Fragment key={g.id}><tr onClick={() => setOpen(o => (o === g.id ? null : g.id))} style={{ cursor: 'pointer' }} aria-expanded={open === g.id}>
          <td className="l">{open === g.id ? '▾' : '▸'} <b>{g.name}</b> <span className="sub">· {g.number} · {L(STATUS_EN[g.status] || '', STATUS_TA[g.status] || '')}</span>
            {g.schedule && <div className={'sub' + (g.schedule.auctionPending ? ' neg' : '')} style={{ paddingLeft: 14, whiteSpace: 'normal' }}>{scheduleText(g.schedule, L)}</div>}</td>
          <td>{paiseINR(g.collectedPaise)}</td><td>{paiseINR(g.paidOutPaise)}</td><td>{g.refundsPaidPaise ? paiseINR(g.refundsPaidPaise) : '—'}</td>
          <td className={g.heldPaise < 0 ? 'neg' : ''}><b>{paiseINR(g.heldPaise)}</b></td><td className={g.toPayPaise ? 'neg' : ''}>{g.toPayPaise ? paiseINR(g.toPayPaise) : '—'}</td></tr>{open === g.id && <tr><td colSpan="6" style={{ background: 'var(--sunk)' }}><div className="row" style={{ justifyContent: 'space-between', margin: '4px 0' }}><span className="sub">{L('Month by month. Tap a month to see every entry and member.', 'மாதம் வாரியாக. ஒரு மாதத்தை தட்டினால் ஒவ்வொரு பதிவும் உறுப்பினரும் தெரியும்.')}</span><Link className="sub" to={reportPath('group', g.id)}>{L('Group report', 'குழு அறிக்கை')} →</Link></div><FundHistory groupId={g.id} L={L} /></td></tr>}</React.Fragment>)}</tbody>
        <tfoot><tr><th className="l">{L('Total', 'மொத்தம்')}</th><th>{paiseINR(T.collectedPaise)}</th><th>{paiseINR(T.paidOutPaise)}</th><th>{paiseINR(T.refundsPaidPaise)}</th><th>{paiseINR(T.heldPaise)}</th><th>{paiseINR(T.toPayPaise)}</th></tr></tfoot>
      </table></div>}
    </div>
  );
}
