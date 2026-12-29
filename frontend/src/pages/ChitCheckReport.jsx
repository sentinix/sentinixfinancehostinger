import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText, localToday } from '../chit/chitBook.js';
import { shiftDay } from '../chit/dayReport.js';

const money = p => (p < 0 ? '−' + paiseINR(-p) : paiseINR(p));

// The table for Print / PDF / Excel: a line per group, then the totals and the real cash in hand.
export function checkTable(r) {
  const T = r.totals;
  return { title: 'Chit check report', subtitle: `${dateText(r.date)} · payouts to give against this chit month's collection (the Final report is not changed)`,
    columns: [{ label: 'Group' }, { label: 'Chit month from' }, { label: 'Payout still to give', money: true }, { label: 'Collected this chit month', money: true }, { label: 'Paid out this chit month', money: true },
      { label: 'Collection left for the payout', money: true }, { label: 'Short (from cash in hand)', money: true }, { label: 'Still to collect (dues)', money: true }],
    rows: [...r.groups.map(g => [`${g.groupName} · ${g.number}`, dateText(g.monthFrom), g.payoutPendingPaise, g.collectedMonthPaise, g.paidOutMonthPaise, g.availablePaise, g.shortfallPaise, g.stillToCollectPaise]),
      ['Final report grand total', '', '', '', '', '', '', T.grandPaise], ['Less short for payouts', '', '', '', '', '', '', T.shortfallPaise], ['REAL CASH IN HAND', '', '', '', '', '', '', T.realCashPaise]],
    foot: ['Total', '', T.payoutPendingPaise, T.collectedMonthPaise, T.paidOutMonthPaise, T.availablePaise, T.shortfallPaise, T.stillToCollectPaise] };
}

// Chit module · Check report (apart from the Final report): the payouts still to give, group by group, against what was collected in the group's chit month.
// The collection pays the payout first; what it does not cover comes from the cash in hand: real cash in hand = Final report grand total − the shortfalls.
export default function ChitCheckReport({ L, date, onDate }) {
  const day = date || localToday(), [r, setR] = useState(null), [error, setError] = useState(''), [open, setOpen] = useState({});
  useEffect(() => { let live = true; setR(null); setError(''); api(`/chit/check-report?date=${day}`).then(x => live && setR(x)).catch(e => live && setError(e.message)); return () => { live = false; }; }, [day]);
  const T = r && r.totals;
  return (
    <div className="panel">
      {r && <div className="toolbar-end"><ExportBar L={L} make={() => checkTable(r)} /></div>}
      <div className="row daybar">
        <button type="button" className="btn sm" onClick={() => onDate(shiftDay(day, -1))}>{L('← Previous day', '← முந்தைய நாள்')}</button>
        <input type="date" aria-label={L('Day', 'நாள்')} value={day} max={localToday()} onChange={e => e.target.value && onDate(e.target.value)} style={{ maxWidth: 170 }} />
        <button type="button" className="btn sm" disabled={day >= localToday()} onClick={() => onDate(shiftDay(day, 1))}>{L('Next day →', 'அடுத்த நாள் →')}</button>
        {day !== localToday() && <button type="button" className="btn sm" onClick={() => onDate(localToday())}>{L('Today', 'இன்று')}</button>}
      </div>
      <p className="note">{L('Each group\'s collection since its last auction pays its winner first. What the collection does not cover is short and has to come from the cash in hand, so it is taken off the Final report\'s grand total to give the real cash in hand. The Final report itself is not changed.',
        'ஒவ்வொரு குழுவின் ஏலத்திற்குப் பின் வசூல் முதலில் வெற்றியாளருக்கு. குறைவது கையிருப்பிலிருந்து; அது இறுதி அறிக்கையின் மொத்தத்திலிருந்து கழிக்கப்படுகிறது.')}</p>
      {error && <div className="alert" role="alert">{error}</div>}
      {!r && !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {r && <>
        <Tiles>
          <Tile label={L('Payouts still to give', 'கொடுக்க வேண்டிய ஏலத் தொகை')} value={money(T.payoutPendingPaise)} />
          <Tile label={L('Collected this chit month', 'இந்த சீட்டு மாத வசூல்')} value={money(T.collectedMonthPaise)} className="pos" />
          <Tile label={L('Short (from cash in hand)', 'குறைவு (கையிருப்பிலிருந்து)')} value={money(T.shortfallPaise)} className={T.shortfallPaise ? 'neg' : ''} />
          <Tile label={L('Still to collect (dues)', 'வசூலிக்க வேண்டியது')} value={money(T.stillToCollectPaise)} />
        </Tiles>
        <div className="box" style={{ marginTop: 12 }}>
          <h3>{L('Real cash in hand', 'உண்மையான கையிருப்பு')}</h3>
          <table><tbody>
            <tr><td className="l">{L('Final report grand total', 'இறுதி அறிக்கை மொத்தத் தொகை')}</td><td style={{ whiteSpace: 'nowrap' }}>{money(T.grandPaise)}</td></tr>
            <tr><td className="l">{L('Less short for payouts (payout still to give − collection left for it)', 'கழி: ஏலத் தொகைக்கு குறைவு')}</td><td style={{ whiteSpace: 'nowrap' }} className="neg">{money(T.shortfallPaise)}</td></tr>
            <tr style={{ fontWeight: 800 }}><td className="l">{L('REAL CASH IN HAND', 'உண்மையான கையிருப்பு')}</td><td style={{ whiteSpace: 'nowrap' }} className={T.realCashPaise < 0 ? 'neg' : 'pos'}>{money(T.realCashPaise)}</td></tr>
          </tbody></table>
          <p className="note">{L('Worked out from the Final report, after everything still owed to winners. It is not the cash counted in the office: that is in Day Summary & Cash Tally.', 'இறுதி அறிக்கையிலிருந்து கணக்கிட்டது, வெற்றியாளர்களுக்கு தர வேண்டியதைக் கழித்த பின். அலுவலகத்தில் எண்ணிய ரொக்கம் அல்ல: அது நாள் சுருக்கத்தில் உள்ளது.')}</p>
        </div>
        {!r.groups.length && <p className="note">{L('No payout to give and nothing collected this chit month.', 'கொடுக்க வேண்டியதும் வசூலும் இல்லை.')}</p>}
        {r.groups.length > 0 && <div className="box" style={{ marginTop: 12, minWidth: 0 }}>
          <h3>{L('Group by group', 'குழு வாரியாக')}</h3>
          <div className="scroll"><table>
            <thead><tr><th className="l">{L('Group', 'குழு')}</th><th className="l">{L('Chit month from', 'சீட்டு மாதம் முதல்')}</th><th>{L('Payout still to give', 'கொடுக்க வேண்டியது')}</th><th>{L('Collected', 'வசூல்')}</th><th>{L('Paid out', 'கொடுத்தது')}</th><th>{L('Left for payout', 'மீதம்')}</th><th>{L('Short', 'குறைவு')}</th><th>{L('Still to collect', 'வசூலிக்க வேண்டியது')}</th></tr></thead>
            <tbody>{r.groups.map(g => <React.Fragment key={g.groupId}>
              <tr style={g.shortfallPaise ? { background: 'var(--bad-soft)' } : undefined} onClick={() => setOpen(o => ({ ...o, [g.groupId]: !o[g.groupId] }))}>
                <td className="l" style={{ cursor: g.payouts.length ? 'pointer' : 'default' }}>{g.payouts.length ? (open[g.groupId] ? '▾ ' : '▸ ') : ''}{g.groupName} · {g.number}</td><td className="l" style={{ whiteSpace: 'nowrap' }}>{dateText(g.monthFrom)}</td>
                {['payoutPendingPaise', 'collectedMonthPaise', 'paidOutMonthPaise', 'availablePaise', 'shortfallPaise', 'stillToCollectPaise'].map(k => <td key={k} style={{ whiteSpace: 'nowrap', ...(k === 'shortfallPaise' && g[k] ? { fontWeight: 800, color: 'var(--bad)' } : {}) }}>{money(g[k])}</td>)}</tr>
              {open[g.groupId] && g.payouts.map((p, i) => <tr key={i} className="sub"><td className="l" colSpan={2} style={{ paddingLeft: 24 }}>{L(`Month ${p.month}`, `மாதம் ${p.month}`)} · {p.winnerName || '—'} · {dateText(p.date)}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{money(p.pendingPaise)}</td><td colSpan={5} className="l">{L(`net payable ${money(p.netPayablePaise)}, given ${money(p.settledPaise)}`, `நிகர ${money(p.netPayablePaise)}, கொடுத்தது ${money(p.settledPaise)}`)}</td></tr>)}
            </React.Fragment>)}</tbody>
            <tfoot><tr><th className="l">{L('Total', 'மொத்தம்')}</th><th></th>{['payoutPendingPaise', 'collectedMonthPaise', 'paidOutMonthPaise', 'availablePaise', 'shortfallPaise', 'stillToCollectPaise'].map(k => <th key={k} style={{ whiteSpace: 'nowrap' }}>{money(T[k])}</th>)}</tr></tfoot>
          </table></div>
        </div>}
      </>}
    </div>
  );
}
