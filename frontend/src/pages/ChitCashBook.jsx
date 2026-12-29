import React, { useEffect, useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { paiseINR, parsePaise } from '../chit/shared.js';
import { dateText, localToday } from '../chit/chitBook.js';
import { shiftDay } from '../chit/dayReport.js';
import { cashBookTable, monthStart } from '../chit/chitInsights.js';
import { nextDay } from '../utils/dates.js';

// The day-by-day figures and balances of a cash book already loaded (also used by tests and print).
export function CashBookView({ r, L = en => en }) {
  const T = r.totals, [counted, setCounted] = useState(''), paise = parsePaise(counted), diff = paise == null ? null : paise - r.closing.cashPaise;
  return (
    <>
      <ExportBarRow r={r} L={L} />
      <Tiles>
        <Tile label={L('Cash in hand (closing)', 'கையிருப்பு ரொக்கம் (இறுதி)')} value={paiseINR(r.closing.cashPaise)} className={r.closing.cashPaise < 0 ? 'neg' : 'pos'} />
        <Tile label={L('Account balance (UPI + bank)', 'கணக்கு இருப்பு (UPI + வங்கி)')} value={paiseINR(r.closing.accountPaise)} className={r.closing.accountPaise < 0 ? 'neg' : ''} />
        <Tile label={L('Money in', 'வரவு')} value={paiseINR(T.inPaise)} />
        <Tile label={L('Money out', 'செலவு')} value={paiseINR(T.outPaise)} />
      </Tiles>
      <p className="note">{L(`Opening: cash ${paiseINR(r.opening.cashPaise)} · account ${paiseINR(r.opening.accountPaise)}. Cash in: ${paiseINR(T.cashInPaise)} · UPI ${paiseINR(T.upiInPaise)} · bank ${paiseINR(T.bankInPaise)}. Out: cash ${paiseINR(T.cashOutPaise)} · account ${paiseINR(T.accountOutPaise)}.`, `தொடக்கம்: ரொக்கம் ${paiseINR(r.opening.cashPaise)} · கணக்கு ${paiseINR(r.opening.accountPaise)}. ரொக்க வரவு: ${paiseINR(T.cashInPaise)} · UPI ${paiseINR(T.upiInPaise)} · வங்கி ${paiseINR(T.bankInPaise)}. செலவு: ரொக்கம் ${paiseINR(T.cashOutPaise)} · கணக்கு ${paiseINR(T.accountOutPaise)}.`)}</p>
      {r.company && (r.company.inPaise > 0 || r.company.outPaise > 0) && <p className="note">{L(`Company auctions are included above: given out ${paiseINR(r.company.outPaise)} · came back ${paiseINR(r.company.inPaise)}.`, `நிறுவன ஏலங்கள் மேலே சேர்ந்துள்ளன: கொடுத்தது ${paiseINR(r.company.outPaise)} · திரும்பி வந்தது ${paiseINR(r.company.inPaise)}.`)}</p>}
      {r.lateFeePaise > 0 && <p className="note">{L(`Money in includes late fees of ${paiseINR(r.lateFeePaise)}.`, `வரவில் தாமதக் கட்டணம் ${paiseINR(r.lateFeePaise)} சேர்ந்துள்ளது.`)}</p>}
      <div className="row" style={{ gap: 10, flexWrap: 'wrap', margin: '8px 0' }}>
        <label>{L('Cash counted in the drawer', 'பெட்டியில் எண்ணிய ரொக்கம்')}<input inputMode="decimal" value={counted} onChange={e => setCounted(e.target.value)} placeholder="₹" style={{ width: '11em' }} /></label>
        {diff != null && <b className={diff === 0 ? 'pos' : 'neg'} role="status">{diff === 0 ? L('✓ Matches the cash book', '✓ கணக்குடன் ஒத்துப்போகிறது') : diff > 0 ? L(`${paiseINR(diff)} more than the book`, `புத்தகத்தை விட ${paiseINR(diff)} அதிகம்`) : L(`${paiseINR(-diff)} less than the book`, `புத்தகத்தை விட ${paiseINR(-diff)} குறைவு`)}</b>}
      </div>
      {!r.rows.length ? <p className="note">{L('No money moved in this period.', 'இந்த காலத்தில் பண நடமாட்டம் இல்லை.')}</p> : <div className="scroll"><table>
        <thead><tr><th className="l">{L('Day', 'நாள்')}</th><th>{L('Cash in', 'ரொக்க வரவு')}</th><th>{L('UPI / bank in', 'UPI / வங்கி வரவு')}</th><th>{L('Paid out', 'செலவு')}</th><th>{L('Cash in hand', 'கையிருப்பு')}</th><th>{L('Account', 'கணக்கு')}</th></tr></thead>
        <tbody>{r.rows.map(d => <tr key={d.date}>
          <td className="l" style={{ whiteSpace: 'nowrap' }}>{dateText(d.date)}</td>
          <td style={{ whiteSpace: 'nowrap' }}>{d.cashInPaise ? paiseINR(d.cashInPaise) : '—'}</td>
          <td style={{ whiteSpace: 'nowrap' }}>{d.accountInPaise ? paiseINR(d.accountInPaise) : '—'}{d.upiInPaise > 0 && d.bankInPaise > 0 && <div className="sub">UPI {paiseINR(d.upiInPaise)} · {L('bank', 'வங்கி')} {paiseINR(d.bankInPaise)}</div>}</td>
          <td style={{ whiteSpace: 'nowrap' }}>{d.outPaise ? <span className="neg">{paiseINR(d.outPaise)}</span> : '—'}{d.cashOutPaise > 0 && d.accountOutPaise > 0 && <div className="sub">{L('cash', 'ரொக்கம்')} {paiseINR(d.cashOutPaise)} · {L('account', 'கணக்கு')} {paiseINR(d.accountOutPaise)}</div>}</td>
          <td style={{ whiteSpace: 'nowrap' }}><b>{paiseINR(d.cashBalancePaise)}</b></td>
          <td style={{ whiteSpace: 'nowrap' }}>{paiseINR(d.accountBalancePaise)}</td></tr>)}</tbody>
        <tfoot><tr><th className="l">{L('Total', 'மொத்தம்')}</th><th>{paiseINR(T.cashInPaise)}</th><th>{paiseINR(T.upiInPaise + T.bankInPaise)}</th><th>{paiseINR(T.outPaise)}</th><th>{paiseINR(r.closing.cashPaise)}</th><th>{paiseINR(r.closing.accountPaise)}</th></tr></tfoot>
      </table></div>}
    </>
  );
}
const ExportBarRow = ({ r, L }) => <div className="toolbar-end"><ExportBar make={() => cashBookTable(r)} L={L} /></div>;

// Cash book: every day's money in and out by cash, UPI and bank, with the running cash in hand and account balance, to compare with the drawer and the bank statement.
export default function ChitCashBook({ L = en => en }) {
  const today = localToday(), [from, setFrom] = useSticky('cash-from', monthStart(today)), [to, setTo] = useSticky('cash-to', today), [r, setR] = useState(null), [error, setError] = useState('');
  useEffect(() => { setR(null); setError(''); if (from > to) { setError(L('The from date is after the to date', 'தொடக்க தேதி முடிவு தேதிக்குப் பிறகு உள்ளது')); return; } api(`/chit/cashbook?from=${from}&to=${to}`).then(setR).catch(e => setError(e.message)); }, [from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const preset = (a, b) => { setFrom(a); setTo(b); };
  return (
    <div className="panel">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <label>{L('From', 'முதல்')}<input type="date" value={from} max={to} onChange={e => e.target.value && setFrom(e.target.value)} style={{ width: 'auto' }} /></label>
        <label>{L('To', 'வரை')}<input type="date" value={to} min={from} max={nextDay(today)} onChange={e => e.target.value && setTo(e.target.value)} style={{ width: 'auto' }} /></label>
        <button type="button" className="btn sm" onClick={() => preset(today, today)}>{L('Today', 'இன்று')}</button>
        <button type="button" className="btn sm" onClick={() => preset(shiftDay(today, -6), today)}>{L('Last 7 days', 'கடந்த 7 நாட்கள்')}</button>
        <button type="button" className="btn sm" onClick={() => preset(monthStart(today), today)}>{L('This month', 'இந்த மாதம்')}</button>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {!r && !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {r && <CashBookView r={r} L={L} />}
    </div>
  );
}
