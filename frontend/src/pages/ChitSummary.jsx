import React, { useEffect, useState } from 'react';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText, localToday, collectionPath } from '../chit/chitBook.js';
import { memberCollectPath } from '../chit/memberPay.js';
import { shiftDay } from '../chit/dayReport.js';
import { summaryTable } from '../chit/summary.js';

const short = p => (p % 100 ? paiseINR(p) : paiseINR(p).replace(/\.00$/, ''));
const Box = ({ title, children }) => <div className="box"><h3>{title}</h3>{children}</div>;

// Daily summary: every group as of a day, the way the consolidated sheet is written: cash held per group with its next auction, excess members, company chits taken,
// and on the right the balance still to collect, by group and auction month; then the totals. Print / PDF / Excel. The day is kept in the address (?d=).
export default function ChitSummary({ date, onDate, L = (en) => en }) {
  const day = date || localToday();
  const [r, setR] = useState(null), [error, setError] = useState('');
  useEffect(() => { setR(null); setError(''); api(`/chit/summary?date=${day}`).then(setR).catch(e => setError(e.message)); }, [day]);
  const T = r && r.totals, excess = r ? r.groups.filter(g => g.excess > 0) : [];
  return (
    <div className="panel">
      {r && <div className="toolbar-end"><ExportBar make={() => summaryTable(r)} L={L} /></div>}
      <div className="row daybar">
        <button type="button" className="btn sm" onClick={() => onDate(shiftDay(day, -1))}>{L('← Previous day', '← முந்தைய நாள்')}</button>
        <input type="date" aria-label={L('Day', 'நாள்')} value={day} max={localToday()} onChange={e => e.target.value && onDate(e.target.value)} style={{ maxWidth: 170 }} />
        <button type="button" className="btn sm" disabled={day >= localToday()} onClick={() => onDate(shiftDay(day, 1))}>{L('Next day →', 'அடுத்த நாள் →')}</button>
        {day !== localToday() && <button type="button" className="btn sm" onClick={() => onDate(localToday())}>{L('Today', 'இன்று')}</button>}
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {!r && !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {r && <>
        <Tiles>
          {[[L('Money held, all groups (cash + bank)', 'குழுக்களில் உள்ள பணம் (ரொக்கம் + வங்கி)'), T.cashHeldPaise, ''], [L('Gross overdue (to collect)', 'மொத்த தாமதம் (வசூலிக்க வேண்டியது)'), T.shortPaise, 'neg'], [L('Advance balance (not applied)', 'முன்பணம் (ஒதுக்கவில்லை)'), T.advanceBalancePaise || 0, ''], [L('Net outstanding after advances', 'முன்பணம் கழித்த நிலுவை'), T.netOutstandingPaise || 0, 'neg'], [L('Less: payouts to make', 'கழி: வழங்க வேண்டியவை'), T.toPayPaise, ''], ...(T.excessOwedPaise ? [[L('Less: still to pay excess members', 'கழி: கூடுதல் உறுப்பினர்களுக்கு தர வேண்டியது'), T.excessOwedPaise, '']] : []), [L('Grand total', 'மொத்த தொகை'), T.grandPaise, T.grandPaise < 0 ? 'neg' : 'pos']].map(([k, v, c]) => <Tile key={c + k} label={k} value={short(v)} className={c} />)}
        </Tiles>
        <p className="note">{L(`As of ${dateText(r.date)}. Money held, in cash and in the bank = collected − paid to winners − refunds. Grand total = money held − payouts still to make. Gross overdue counts only finalized months (auction recorded); Auction Pending and Not Due Yet months are not counted. Advances are shown apart and never applied on their own.`, `${dateText(r.date)} நிலவரப்படி. கையிருப்பு ரொக்கம் = வசூல் − வெற்றியாளர்களுக்கு வழங்கியது − திருப்பிக் கொடுத்தவை. மொத்த தொகை = கையிருப்பு ரொக்கம் − இன்னும் வழங்க வேண்டியவை.`)}</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 12 }}>
          <div className="grid" style={{ gap: 12, alignContent: 'start' }}>
            <Box title={L('Collection details', 'வசூல் விவரங்கள்')}>
              {!r.groups.length ? <p className="note">{L('No group had started by then.', 'அதுவரை எந்த குழுவும் தொடங்கவில்லை.')}</p> : <table>
                <thead><tr><th className="l">{L('Group · next auction', 'குழு · அடுத்த ஏலம்')}</th><th>{L('Money held', 'உள்ள பணம்')}</th></tr></thead>
                <tbody>{r.groups.map(g => <tr key={g.id}><td className="l" style={{ whiteSpace: 'normal' }}><Link to={collectionPath(g.id)}>{g.name}</Link>
                  <div className="sub">{g.nextMonth ? L(`Month ${g.nextMonth} · ${dateText(g.nextDate)}`, `மாதம் ${g.nextMonth} · ${dateText(g.nextDate)}`) : L('Ended', 'முடிந்தது')}</div>{(g.shortPaise > 0 || g.advanceBalancePaise > 0) && <div className="sub">{L('overdue', 'தாமதம்')} {short(g.shortPaise)} · {L('advance', 'முன்பணம்')} {short(g.advanceBalancePaise || 0)} · {L('net', 'நிகர')} {short(g.netOutstandingPaise || 0)}</div>}{(g.auctionPendingMonths || []).length > 0 && <div className="sub">{L('Auction Pending', 'ஏலம் பதிவாகவில்லை')}: {g.auctionPendingMonths.map(x => L(`month ${x}`, `மாதம் ${x}`)).join(', ')}</div>}</td><td className={g.cashHeldPaise < 0 ? 'neg' : ''}>{short(g.cashHeldPaise)}</td></tr>)}</tbody>
                <tfoot><tr><th className="l">{L('Total', 'மொத்தம்')}</th><th>{short(T.cashHeldPaise)}</th></tr></tfoot>
              </table>}
            </Box>
            {(r.auctionPending || []).length > 0 && <Box title={L('Auction Pending (not counted in the dues)', 'ஏலம் பதிவாகாத மாதங்கள் (நிலுவையில் சேரவில்லை)')}>
              <table><tbody>{r.auctionPending.map(p => <tr key={p.groupId + p.month}><td className="l" style={{ whiteSpace: 'normal' }}>{p.groupName}<div className="sub">{L(`month ${p.month} · auction date ${dateText(p.date)} passed, no auction recorded`, `மாதம் ${p.month} · ஏல தேதி ${dateText(p.date)} கடந்தது, ஏலம் பதிவாகவில்லை`)}</div></td><td><i>{L('Estimated Share', 'மதிப்பிட்ட பங்கு')} {short(p.estimatedSharePaise)}</i></td></tr>)}</tbody></table>
              <p className="sub" style={{ margin: '6px 0 0' }}>{L('Record these auctions: the real due is the share less the dividend, and it then joins the dues above.', 'இந்த ஏலங்களைப் பதிவு செய்யுங்கள்: உண்மையான நிலுவை = பங்கு − ஈவு; பின்னர் அது நிலுவையில் சேரும்.')}</p>
            </Box>}
            {excess.length > 0 && <Box title={L('Excess members', 'கூடுதல் உறுப்பினர்கள்')}>
              <table><tbody>{excess.map(g => <tr key={g.id}><td className="l" style={{ whiteSpace: 'normal' }}>{g.name}<div className="sub">{L(`Excess ${g.excess} (${g.memberCount} members, ${g.months} months)`, `கூடுதல் ${g.excess} (${g.memberCount} உறுப்பினர்கள், ${g.months} மாதங்கள்)`)}</div></td><td>{short(g.excessPaise)}</td></tr>)}</tbody></table>
              <p className="sub" style={{ margin: '6px 0 0' }}>{L('The shares the extra members have brought in so far; already part of the money held.', 'கூடுதல் உறுப்பினர்கள் இதுவரை செலுத்திய பங்கு; ஏற்கனவே கையிருப்பு ரொக்கத்தில் சேர்ந்தது.')}</p>
            </Box>}
            {r.company.length > 0 && <Box title={L('Company chit taken', 'நிறுவனம் எடுத்த சீட்டு')}>
              <table><tbody>{r.company.map(c => <tr key={c.groupId + c.month}><td className="l" style={{ whiteSpace: 'normal' }}>{c.winnerName}<div className="sub">{c.groupName} · {L(`month ${c.month}`, `மாதம் ${c.month}`)}</div></td><td>{short(c.netPayablePaise)}</td></tr>)}</tbody></table>
            </Box>}
            {r.toPay.length > 0 && <Box title={L('Payouts still to make', 'இன்னும் வழங்க வேண்டியவை')}>
              <table><tbody>{r.toPay.map(p => <tr key={p.groupId + p.month + p.winnerName}><td className="l" style={{ whiteSpace: 'normal' }}>{p.winnerName}<div className="sub">{p.groupName} · {L(`month ${p.month}`, `மாதம் ${p.month}`)}</div></td><td>{short(p.toPayPaise)}</td></tr>)}</tbody>
                <tfoot><tr><th className="l">{L('Total', 'மொத்தம்')}</th><th>{short(T.toPayPaise)}</th></tr></tfoot></table>
            </Box>}
          </div>
          <Box title={L('Balance amount (still to collect)', 'நிலுவைத் தொகை (இன்னும் வசூலிக்க வேண்டியது)')}>
            {!r.balance.length ? <p className="note">{L('Nobody owes anything for months already due.', 'தவணை வந்த மாதங்களுக்கு யாரும் நிலுவை வைக்கவில்லை.')}</p> : <table><tbody>
              {r.balance.map(b => <React.Fragment key={b.groupId + b.month}>
                <tr style={{ background: 'var(--gold-soft)' }}><td className="l" colSpan="2" style={{ whiteSpace: 'normal' }}><b>{b.groupName}</b> · {dateText(b.date)} · <b>{b.monthText}</b></td></tr>
                {b.rows.map(x => <tr key={x.memberId}><td className="l" style={{ whiteSpace: 'normal' }}><Link to={memberCollectPath(x.memberId)}>{x.name}</Link></td><td className="neg">{short(x.shortPaise)}</td></tr>)}
              </React.Fragment>)}</tbody>
              <tfoot><tr><th className="l">{L('Total', 'மொத்தம்')}</th><th>{short(T.shortPaise)}</th></tr></tfoot></table>}
          </Box>
        </div>
      </>}
    </div>
  );
}
