import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { paiseINR } from '../chit/shared.js';
import { dateText, localToday } from '../chit/chitBook.js';
import { dayPath } from '../chit/dayReport.js';
import { groupDuesPath, groupDuesLink } from '../chit/groupDues.js';
import { upcomingAuctions, inDaysText } from '../chit/chitHome.js';
import { topPending, AGE_LABELS, ageLink } from '../chit/chitInsights.js';
import { daysSince } from '../chit/groupDues.js';
import { payoutsPath } from '../chit/tasks.js';
import { AuctionTasks, TaskRow } from '../chit/TaskLists.jsx';

// One figure that has to load on its own: a slow or failed report never blanks the rest of the page.
function useJson(path) {
  const [state, setState] = useState({ data: null, error: '' });
  useEffect(() => { let live = true; api(path).then(data => live && setState({ data, error: '' }), e => live && setState({ data: null, error: e.message })); return () => { live = false; }; }, [path]);
  return state;
}
const card = { display: 'flex', flexDirection: 'column', gap: 4, padding: '14px 16px', background: 'var(--sunk)', borderRadius: 14, textDecoration: 'none', color: 'inherit', minWidth: 0, border: '1px solid var(--line)' };
const big = { fontSize: 26, fontWeight: 700, lineHeight: 1.15 };

function HomeTile({ to, label, value, tone, state, children, L }) {
  return (
    <Link to={to} style={card} className="home-tile">
      <span className="sub" style={{ textTransform: 'uppercase', letterSpacing: '.06em', fontSize: 12, fontWeight: 600 }}>{label}</span>
      {state.error ? <span className="neg">{state.error}</span> : !state.data ? <span className="sub">{L('Loading…', 'ஏற்றுகிறது…')}</span> : <><b className={tone} style={big}>{value}</b>{children}</>}
      <span className="sub" style={{ marginTop: 'auto', paddingTop: 6 }}>{L('Open the report →', 'அறிக்கையைத் திற →')}</span>
    </Link>
  );
}

// Chit home: the auctions to record and the winners to pay, each opening its own form, then the figures of the day and who has the most pending.
export default function ChitHome({ groups, canEdit, onCollect, L = en => en }) {
  const today = localToday(), day = useJson(`/chit/day?date=${today}`), dues = useJson('/chit/groups-dues'), summary = useJson(`/chit/summary?date=${today}`);
  const auctions = upcomingAuctions(groups || [], today, 7), D = day.data, G = dues.data, S = summary.data;
  const owing = G ? G.groups.filter(g => g.shortPaise > 0) : [], withPending = owing.length, worst = owing.slice(0, 5), people = G ? topPending(G.groups, 10) : [], buckets = G ? G.totals.ageBuckets || [] : [];
  return (
    <div className="grid" style={{ gap: 14 }}>
      <div className="grid g2">
        <div className="panel"><h3>{L('Auctions to record', 'பதிவு செய்ய வேண்டிய ஏலங்கள்')}</h3><AuctionTasks L={L} groups={groups || []} canEdit={canEdit} limit={5} /></div>
        <div className="panel"><h3>{L('Winners to pay', 'வழங்க வேண்டிய வெற்றியாளர்கள்')}</h3>
          {summary.error ? <p className="neg">{summary.error}</p> : !S ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p> : !S.toPay.length ? <p className="note">{L('Every winner has been paid.', 'எல்லா வெற்றியாளர்களுக்கும் வழங்கப்பட்டது.')}</p> : <>
            <ul className="task-list">{[...S.toPay].sort((a, b) => b.toPayPaise - a.toPayPaise).slice(0, 5).map(p => <TaskRow key={p.auctionId} title={p.winnerName} sub={<>{p.groupName} · {L(`Month ${p.month}`, `மாதம் ${p.month}`)}</>} status={paiseINR(p.toPayPaise)} tone="neg">
              <Link className="btn sm pri" to={payoutsPath(p.auctionId)}>{canEdit ? L('Pay', 'வழங்கு') : L('View', 'பார்')}</Link></TaskRow>)}</ul>
            {S.toPay.length > 5 && <div className="row"><Link className="btn sm" to={payoutsPath()}>{L(`Show all ${S.toPay.length}`, `அனைத்தும் காட்டு (${S.toPay.length})`)}</Link></div>}</>}
        </div>
      </div>
      <div className="panel">
        <p className="note">{L(`Today, ${dateText(today)}. Tap a figure to open its report.`, `இன்று, ${dateText(today)}. ஒரு தொகையைத் தொட்டால் அதன் அறிக்கை திறக்கும்.`)}</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
          <HomeTile L={L} to={dayPath(today)} label={L('Received today', 'இன்று பெற்றது')} state={day} value={D && paiseINR(D.totals.totalPaise)} tone="pos">
            {D && <span className="sub">{L('Cash', 'ரொக்கம்')} {paiseINR(D.totals.cashPaise)} · {L('Account', 'கணக்கு')} {paiseINR(D.totals.accountPaise)}<br />{L(`${D.totals.members} member${D.totals.members === 1 ? '' : 's'} paid`, `${D.totals.members} உறுப்பினர்கள் செலுத்தினர்`)}</span>}
          </HomeTile>
          <HomeTile L={L} to={groupDuesPath} label={L('Gross overdue in total', 'மொத்த தாமதம்')} state={dues} value={G && paiseINR(G.totals.shortPaise)} tone={G && G.totals.shortPaise ? 'neg' : 'pos'}>
            {G && <span className="sub">{L(`${G.totals.membersShort} member${G.totals.membersShort === 1 ? '' : 's'} · ${withPending} group${withPending === 1 ? '' : 's'} with pending`, `${G.totals.membersShort} உறுப்பினர்கள் · ${withPending} குழுக்களில் நிலுவை`)}<br />{L('Advances', 'முன்பணம்')} {paiseINR(G.totals.advanceBalancePaise || 0)} · {L('net outstanding', 'நிகர நிலுவை')} {paiseINR(G.totals.netOutstandingPaise || 0)}{G.totals.auctionPendingMonths > 0 ? <><br />{L(`${G.totals.auctionPendingMonths} month(s) Auction Pending: not counted`, `${G.totals.auctionPendingMonths} மாதம் ஏலம் பதிவாகவில்லை: கணக்கில் இல்லை`)}</> : null}</span>}
          </HomeTile>
          <HomeTile L={L} to="/chit/auction" label={L('Auctions in the next 7 days', 'அடுத்த 7 நாட்களில் ஏலங்கள்')} state={{ data: true, error: '' }} value={auctions.length}>
            <span className="sub">{auctions.length ? auctions.slice(0, 3).map(a => <span key={a.groupId + a.month} style={{ display: 'block' }}>{a.name} · {dateText(a.date)} · {inDaysText(a.inDays)}</span>) : L('None scheduled', 'எதுவும் இல்லை')}{auctions.length > 3 ? L(`+ ${auctions.length - 3} more`, `+ ${auctions.length - 3} மேலும்`) : ''}</span>
          </HomeTile>
          <HomeTile L={L} to={payoutsPath()} label={L('Payouts owed to winners', 'வெற்றியாளர்களுக்கு தர வேண்டியது')} state={summary} value={S && paiseINR(S.totals.toPayPaise)} tone={S && S.totals.toPayPaise ? 'neg' : 'pos'}>
            {S && <span className="sub">{S.toPay.length ? S.toPay.slice(0, 3).map(p => <span key={p.groupId + p.month + p.winnerName} style={{ display: 'block' }}>{p.winnerName} · {paiseINR(p.toPayPaise)}</span>) : L('Nothing left to pay', 'தர வேண்டியது எதுவும் இல்லை')}{S.toPay.length > 3 ? L(`+ ${S.toPay.length - 3} more`, `+ ${S.toPay.length - 3} மேலும்`) : ''}</span>}
          </HomeTile>
        </div>
      </div>
      {buckets.some(b => b.members > 0) && <div className="panel">
        <h3 style={{ marginTop: 0 }}>{L('How far behind', 'எவ்வளவு பின்தங்கி உள்ளனர்')}</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
          {buckets.map(b => <Link key={b.months} to={ageLink(b.months)} style={{ ...card, padding: '10px 14px' }}>
            <span className="sub">{AGE_LABELS[b.months]}</span><b className={b.shortPaise ? 'neg' : ''} style={{ fontSize: 20 }}>{paiseINR(b.shortPaise)}</b>
            <span className="sub">{L(`${b.members} member${b.members === 1 ? '' : 's'} in groups`, `${b.members} உறுப்பினர்கள்`)}</span></Link>)}
        </div>
      </div>}
      {people.length > 0 && <div className="panel">
        <h3 style={{ marginTop: 0 }}>{L('Top pending members, all groups together', 'அதிக நிலுவை உள்ள உறுப்பினர்கள், எல்லா குழுக்களும்')}</h3>
        <div className="scroll"><table><tbody>{people.map((p, i) => <tr key={p.memberId}>
          <td>{i + 1}</td>
          <td className="l" style={{ whiteSpace: 'normal' }}><b>{p.name}</b>{p.kind === 'seat' ? <span className="sub"> · {L('company seat', 'நிறுவன இடம்')}</span> : null}
            <div className="sub">{p.groups.join(', ')} · {L(`up to ${p.maxMonths} month${p.maxMonths === 1 ? '' : 's'} behind`, `${p.maxMonths} மாதம் வரை நிலுவை`)} · {L(`oldest ${daysSince(G.today, p.oldestUnpaidDate)} days`, `பழையது ${daysSince(G.today, p.oldestUnpaidDate)} நாட்கள்`)}</div>
            {p.kind !== 'seat' && <button type="button" className="btn sm pri collect" style={{ marginTop: 6 }} onClick={() => onCollect(p.memberId)}>{L('Collect', 'வசூல் செய்')}</button>}</td>
          <td style={{ whiteSpace: 'nowrap' }}><b className="neg">{paiseINR(p.shortPaise)}</b></td></tr>)}</tbody></table></div>
      </div>}
      {worst.length > 0 && <div className="panel">
        <h3 style={{ marginTop: 0 }}>{L('Groups with the most pending', 'அதிக நிலுவை உள்ள குழுக்கள்')}</h3>
        <div className="scroll"><table><tbody>{worst.map(g => <tr key={g.id}>
          <td className="l" style={{ whiteSpace: 'normal' }}><Link to={groupDuesLink(g.id)}><b>{g.name}</b></Link><div className="sub">{g.number} · {L(`${g.membersShort} member${g.membersShort === 1 ? '' : 's'} pending`, `${g.membersShort} உறுப்பினர்கள் நிலுவை`)}</div></td>
          <td style={{ whiteSpace: 'nowrap' }}><b className="neg">{paiseINR(g.shortPaise)}</b><div className="sub">{L('received', 'பெற்றது')} {paiseINR(g.receivedPaise)}</div></td></tr>)}</tbody></table></div>
      </div>}
    </div>
  );
}
