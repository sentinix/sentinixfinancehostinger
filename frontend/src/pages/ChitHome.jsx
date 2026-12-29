import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { paiseINR } from '../chit/shared.js';
import { dateText, timeText, localToday, phoneText, auctionPath, collectionPath, groupPath } from '../chit/chitBook.js';
import { dayPath } from '../chit/dayReport.js';
import { groupDuesPath } from '../chit/groupDues.js';
import { homeGroups, ledgerRows, filterLedger } from '../chit/chitHome.js';
import { memberCollectPath } from '../chit/memberPay.js';
import { roomPath } from '../chit/auctionRoom.js';
import { payoutsPath } from '../chit/tasks.js';
import { printReceipt } from '../chit/receipt.js';
import { AuctionTasks, TaskRow } from '../chit/TaskLists.jsx';

// One figure that has to load on its own: a slow or failed report never blanks the rest of the page.
function useJson(path) {
  const [state, setState] = useState({ data: null, error: '' });
  useEffect(() => { let live = true; api(path).then(data => live && setState({ data, error: '' }), e => live && setState({ data: null, error: e.message })); return () => { live = false; }; }, [path]);
  return state;
}
const whole = p => paiseINR(p).replace(/\.00$/, '');
const CARDS = 6, ROWS = window.matchMedia && window.matchMedia('(max-width:760px)').matches ? 8 : 25;   // a phone shows fewer members before Show all

function Kpi({ to, label, value, tone = '', state = { data: true }, sub, L }) {
  return <Link to={to} className="ch-kpi"><span className="ch-label">{label}</span>
    {state.error ? <span className="neg">{state.error}</span> : !state.data ? <span className="sub">{L('Loading…', 'ஏற்றுகிறது…')}</span> : <><b className={tone}>{value}</b><span className="sub">{sub}</span></>}</Link>;
}

// The next auction to hold, with the days left to its date (and its time, when the group has one), or how late it is.
function NextAuction({ L, x, dues, canEdit }) {
  if (!x) return <div className="ch-next"><h2>{L('No auction is waiting', 'காத்திருக்கும் ஏலம் இல்லை')}</h2></div>;
  const { group: g, next: n } = x, late = n.inDays < 0, bp = dues && dues.cycle.commissionBp;
  const people = dues ? dues.members.filter(m => !m.cycle.spare) : [], free = people.filter(m => !m.cycle.won).length;
  return (
    <div className="ch-next">
      <div className="ch-next-top"><div>
        <span className="ch-flag">{late ? L('Auction late', 'ஏலம் தாமதம்') : L('Next auction', 'அடுத்த ஏலம்')} · {L(`Month ${n.month}`, `மாதம் ${n.month}`)}</span>
        <h2>{g.name} <span>({g.number})</span></h2>
        <p>{L('Pool', 'சீட்டு மதிப்பு')} {whole(g.valuePaise)} · {dateText(n.date)}{g.auctionTime && ` · ${timeText(g.auctionTime)}`}{bp != null && <> · {L(`Last commission ${bp / 100}%`, `கடைசி கமிஷன் ${bp / 100}%`)}</>}</p></div>
        <div className="ch-count">{n.inDays === 0 ? <b>{L('Today', 'இன்று')}</b> : <><b>{Math.abs(n.inDays)}</b><span>{late ? L(n.inDays === -1 ? 'day late' : 'days late', 'நாள் தாமதம்') : L(n.inDays === 1 ? 'day left' : 'days left', 'நாள் உள்ளது')}</span></>}</div></div>
      <div className="ch-next-foot"><span>{dues ? L(`${free} of ${people.length} members have not won yet`, `${people.length} உறுப்பினர்களில் ${free} பேர் இன்னும் எடுக்கவில்லை`) : ''}</span>
        <Link className="btn collect" to={canEdit ? roomPath(g.id, n.month) : auctionPath(g.id, n.month)}>{canEdit ? L('Enter auction room →', 'ஏல அறைக்குச் செல் →') : L('View auction →', 'ஏலத்தைப் பார் →')}</Link></div>
    </div>
  );
}

function GroupCard({ L, x, dues, on, onPick, canCollect }) {
  const { group: g, next: n } = x, c = dues && dues.cycle, done = (g.heldMonths || []).length, at = n ? n.month : g.months;
  const [tone, text] = !n ? ['good', L('Auctions done', 'ஏலங்கள் முடிந்தன')] : n.inDays === 0 ? ['gold', L('Auction today', 'இன்று ஏலம்')] : n.inDays < 0 ? ['bad', L('Auction late', 'ஏலம் தாமதம்')]
    : g.status === 'upcoming' && !done ? ['', L('Not started', 'தொடங்கவில்லை')] : dues && dues.shortPaise > 0 ? ['good', L('Collecting', 'வசூல் நடக்கிறது')] : ['good', L('Active', 'நடப்பில்')];
  const pick = () => onPick(on ? '' : g.id);
  return (
    <div className={'ch-group' + (on ? ' on' : '')}>
      <div className="ch-pick" role="button" tabIndex={0} aria-pressed={on} onClick={pick} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } }}>
        <div className="ch-group-top"><div><span className="sub">{g.number}</span><h3>{g.name}</h3></div><span className={'chip ' + tone}>{text}</span></div>
        <dl><div><dt>{L('Chit value', 'சீட்டு மதிப்பு')}</dt><dd>{whole(g.valuePaise)}</dd></div>
          <div><dt>{L('Installment', 'தவணை')}</dt><dd>{whole(Math.floor(g.valuePaise / g.months))}</dd></div>
          <div><dt>{L('Last dividend', 'கடைசி தள்ளுபடி')}</dt><dd className="pos">{c && c.isDue ? whole(c.dividendPaise) : '—'}</dd></div></dl>
        <div className="ch-prog"><b>{L(`Month ${at} of ${g.months}`, `மாதம் ${at} / ${g.months}`)}</b><span className="sub">{n ? <>{L('Next:', 'அடுத்து:')} {dateText(n.date)}</> : L('All recorded', 'எல்லாம் பதிவானது')}</span></div>
        <div className="ch-bar"><i style={{ width: `${Math.round(done / g.months * 100)}%` }} /></div>
      </div>
      <div className="ch-links"><Link to={auctionPath(g.id, n ? n.month : undefined)}>{L('Auction', 'ஏலம்')}</Link><Link to={collectionPath(g.id)}>{canCollect ? L('Collect', 'வசூல்') : L('Collection', 'வசூல்')}</Link><Link to={groupPath(g.id)}>{L('Members', 'உறுப்பினர்கள்')}</Link></div>
    </div>
  );
}

function Ledger({ L, rows, groupName, groupId, onAll, canCollect }) {
  const [q, setQ] = useState(''), [state, setState] = useState(''), [all, setAll] = useState(false), [error, setError] = useState('');
  useEffect(() => { setAll(false); }, [groupId, state, q]);
  const list = filterLedger(rows, { groupId, state, q }), shown = all ? list : list.slice(0, ROWS);
  const pill = { overdue: ['bad', L('Overdue', 'தாமதம்')], pending: ['gold', L('Pending', 'நிலுவை')], paid: ['good', L('Paid', 'செலுத்தியது')], not_due: ['', L('Not due yet', 'தவணை வரவில்லை')] };
  const print = async r => { setError(''); try { printReceipt(await api(r.linkId ? `/chit/collections/${r.linkId}/receipt` : `/chit/payments/${r.id}/receipt`)); } catch (e) { setError(e.message); } };
  return (
    <div className="panel ch-ledger">
      <div className="ch-ledger-top"><div><h3>{L('Member installment ledger', 'உறுப்பினர் தவணை பேரேடு')}{groupName && ` · ${groupName}`}</h3>
        <p className="sub">{L("Each group's latest auctioned month: net payable after the dividend.", 'ஒவ்வொரு குழுவின் கடைசியாக ஏலம் நடந்த மாதம்: தள்ளுபடி கழித்து செலுத்த வேண்டியது.')}</p></div>
        <div className="ch-filters">{groupId && <button type="button" className="btn sm" onClick={onAll}>{L('Show all groups', 'எல்லா குழுக்களும்')}</button>}
          <select aria-label={L('Status', 'நிலை')} value={state} onChange={e => setState(e.target.value)}><option value="">{L('Everyone', 'அனைவரும்')}</option><option value="owing">{L('Still to pay', 'செலுத்த வேண்டியவர்கள்')}</option><option value="overdue">{L('Overdue', 'தாமதம்')}</option><option value="paid">{L('Paid', 'செலுத்தியது')}</option></select>
          <input type="search" aria-label={L('Search member or phone', 'பெயர் அல்லது போன்')} placeholder={L('Search member or phone', 'பெயர் அல்லது போன்')} value={q} onChange={e => setQ(e.target.value)} /></div></div>
      {error && <p className="neg" role="alert">{error}</p>}
      {!list.length ? <p className="note">{L('No member matches.', 'பொருந்தும் உறுப்பினர் இல்லை.')}</p> : <div className="scroll"><table>
        <thead><tr><th className="l">{L('Member', 'உறுப்பினர்')}</th><th className="l">{L('Group', 'குழு')}</th><th>{L('Base due', 'அடிப்படை தவணை')}</th><th>{L('Dividend (−)', 'தள்ளுபடி (−)')}</th><th>{L('Net payable', 'நிகர தவணை')}</th><th className="l">{L('Status', 'நிலை')}</th><th>{L('Action', 'செயல்')}</th></tr></thead>
        <tbody>{shown.map(r => <tr key={r.key}>
          <td className="l ch-who"><b>{r.name}</b>{r.won && <span className="ch-won">{L('Prized', 'சீட்டு எடுத்தவர்')}</span>}<div className="sub">{phoneText(r.phone)}</div></td>
          <td className="l ch-grp">{r.groupName}<div className="sub">{L(`Month ${r.month}`, `மாதம் ${r.month}`)}</div></td>
          <td className="ch-base" data-label={L('Base due', 'அடிப்படை தவணை')}>{whole(r.basePaise)}</td><td className="ch-div" data-label={L('Dividend (−)', 'தள்ளுபடி (−)')}><span className={r.dividendPaise ? 'pos' : 'sub'}>{r.isDue ? whole(r.dividendPaise) : '—'}</span></td>
          <td className="ch-net" data-label={L('Net payable', 'நிகர தவணை')}><b>{whole(r.netPaise)}</b>{!r.isDue && <div className="sub">{L('estimate', 'மதிப்பீடு')}</div>}</td>
          <td className="l ch-state"><span className={'chip ' + pill[r.state][0]}>{pill[r.state][1]}</span>{r.toPayPaise > 0 && <div className="neg">{whole(r.toPayPaise)} {L('to pay', 'பாக்கி')}</div>}</td>
          <td className="ch-act">{r.toPayPaise > 0 && canCollect ? <Link className="btn sm collect" to={memberCollectPath(r.memberId)}>{L('Collect', 'வசூல் செய்')}</Link>
            : r.receipt ? <button type="button" className="btn sm quiet" title={r.receipt.no} onClick={() => print(r.receipt)}>{L('Receipt', 'ரசீது')}</button> : <Link className="btn sm quiet" to={collectionPath(r.groupId, r.month)}>{L('View', 'பார்')}</Link>}</td></tr>)}</tbody></table></div>}
      {shown.length < list.length && <button type="button" className="btn sm" style={{ marginTop: 12 }} onClick={() => setAll(true)}>{L(`Show all ${list.length}`, `அனைத்தும் காட்டு (${list.length})`)}</button>}
    </div>
  );
}

// Chit home: the day's figures beside the next auction, what the page puts under them (below: Find a member), the auctions to record and the winners to pay (each opening its own form), the active groups, and what every member
// has to pay for the month. Tapping a group shows only its members.
export default function ChitHome({ groups, canEdit, canCollect = canEdit, below = null, L = en => en }) {
  const today = localToday(), day = useJson(`/chit/day?date=${today}`), dues = useJson('/chit/groups-dues'), summary = useJson(`/chit/summary?date=${today}`);
  const [picked, setPicked] = useState(''), [allCards, setAllCards] = useState(false), D = day.data, G = dues.data, S = summary.data;
  const cards = useMemo(() => homeGroups(groups, today), [groups, today]), byId = useMemo(() => new Map((G ? G.groups : []).map(g => [g.id, g])), [G]);
  const rows = useMemo(() => ledgerRows(G && G.groups, new Set(cards.map(x => x.group.id))), [G, cards]);
  const waiting = cards.filter(x => x.next), chosen = cards.find(x => x.group.id === picked), short = new Set(rows.filter(r => r.toPayPaise > 0).map(r => r.memberId)).size;
  const receipts = D ? D.rows.reduce((t, r) => t + (r.receipts || []).length, 0) : 0, shownCards = allCards ? cards : cards.slice(0, CARDS), places = cards.reduce((t, x) => t + x.group.memberCount, 0);
  return (
    <div className="grid ch-home" style={{ gap: 16 }}>
      <div className="ch-top">
        <div className="ch-kpis">
          <Kpi L={L} to="/chit" label={L('Active pool value', 'நடப்பு சீட்டுகளின் மதிப்பு')} value={whole(cards.reduce((t, x) => t + x.group.valuePaise, 0))} sub={L(`${cards.length} active group${cards.length === 1 ? '' : 's'} · ${places} places`, `${cards.length} நடப்பு குழுக்கள் · ${places} இடங்கள்`)} />
          <Kpi L={L} to={dayPath(today)} label={L("Today's collection", 'இன்றைய வசூல்')} state={day} tone="pos" value={D && whole(D.totals.totalPaise)} sub={L(`${receipts} receipt${receipts === 1 ? '' : 's'}`, `${receipts} ரசீதுகள்`)} />
          <Kpi L={L} to={groupDuesPath} label={L('Pending / overdue', 'நிலுவை / தாமதம்')} state={dues} tone={G && G.totals.shortPaise ? 'neg' : 'pos'} value={G && whole(G.totals.shortPaise)} sub={L(`${short} member${short === 1 ? '' : 's'} to pay`, `${short} உறுப்பினர்கள் செலுத்த வேண்டும்`)} />
        </div>
        <NextAuction L={L} x={waiting[0]} dues={waiting[0] && byId.get(waiting[0].group.id)} canEdit={canEdit} />
      </div>
      {below}
      <div className="grid g2">
        <div className="panel"><h3>{L('Auctions to record', 'பதிவு செய்ய வேண்டிய ஏலங்கள்')}</h3><AuctionTasks L={L} groups={groups || []} canEdit={canEdit} limit={3} /></div>
        <div className="panel"><h3>{L('Winners to pay', 'வழங்க வேண்டிய வெற்றியாளர்கள்')}</h3>
          {summary.error ? <p className="neg">{summary.error}</p> : !S ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p> : !S.toPay.length ? <p className="note">{L('Every winner has been paid.', 'எல்லா வெற்றியாளர்களுக்கும் வழங்கப்பட்டது.')}</p> : <>
            <ul className="task-list">{[...S.toPay].sort((a, b) => b.toPayPaise - a.toPayPaise).slice(0, 3).map(p => <TaskRow key={p.auctionId} title={p.winnerName} sub={<>{p.groupName} · {L(`Month ${p.month}`, `மாதம் ${p.month}`)}</>} status={paiseINR(p.toPayPaise)} tone="neg">
              <Link className="btn sm pri" to={payoutsPath(p.auctionId)}>{canEdit ? L('Pay', 'வழங்கு') : L('View', 'பார்')}</Link></TaskRow>)}</ul>
            {S.toPay.length > 3 && <div className="row"><Link className="btn sm" to={payoutsPath()}>{L(`Show all ${S.toPay.length}`, `அனைத்தும் காட்டு (${S.toPay.length})`)}</Link></div>}</>}
        </div>
      </div>
      <div>
        <div className="ch-title"><h2>{L('Active chit groups', 'நடப்பு சீட்டு குழுக்கள்')}</h2><span className="sub">{L('Tap a group to see only its members below', 'ஒரு குழுவைத் தொட்டால் அதன் உறுப்பினர்கள் மட்டும் கீழே வரும்')}</span></div>
        {!cards.length ? <p className="note">{L('No active group.', 'நடப்பு குழு இல்லை.')}</p> : <div className="ch-groups">{shownCards.map(x => <GroupCard key={x.group.id} L={L} x={x} dues={byId.get(x.group.id)} on={picked === x.group.id} onPick={setPicked} canCollect={canCollect} />)}</div>}
        {shownCards.length < cards.length && <button type="button" className="btn sm" style={{ marginTop: 12 }} onClick={() => setAllCards(true)}>{L(`Show all ${cards.length} groups`, `எல்லா ${cards.length} குழுக்களும்`)}</button>}
      </div>
      {dues.error ? <div className="alert" role="alert">{dues.error}</div> : !G ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>
        : <Ledger L={L} rows={rows} groupId={picked} groupName={chosen ? chosen.group.name : ''} onAll={() => setPicked('')} canCollect={canCollect} />}
    </div>
  );
}
