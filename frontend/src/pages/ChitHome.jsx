import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { paiseINR } from '../chit/shared.js';
import { dateText, timeText, localToday, phoneText, auctionPath, collectionPath, groupPath } from '../chit/chitBook.js';
import { dayPath } from '../chit/dayReport.js';
import { groupDuesPath } from '../chit/groupDues.js';
import { homeGroups, ledgerRows, filterLedger, membersBehind } from '../chit/chitHome.js';
import { memberCollectPath } from '../chit/memberPay.js';
import { roomPath } from '../chit/auctionRoom.js';
import { payoutsPath } from '../chit/tasks.js';
import { printReceipt } from '../chit/receipt.js';
import WhatsAppStatement from '../chit/WhatsAppStatement.jsx';

// One figure that has to load on its own: a slow or failed report never blanks the rest of the page. No answer in 10 seconds: it is asked once more; none 20 seconds
// after that: the part says so, with a button to try again. An answer that comes later still fills it in.
function useJson(path, L) {
  const [state, setState] = useState({ data: null, error: '' }), [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true, got = false;
    const ask = () => api(path).then(data => { if (live) { got = true; setState({ data, error: '' }); } }, e => { if (live && !got) setState({ data: null, error: e.message }); });
    setState({ data: null, error: '' }); ask();
    const again = setTimeout(() => { if (!got) ask(); }, 10000);
    const giveUp = setTimeout(() => { if (!got) setState(s => (s.data || s.error ? s : { data: null, error: L('No answer from the server yet.', 'சர்வரிடமிருந்து இன்னும் பதில் இல்லை.') })); }, 30000);
    return () => { live = false; clearTimeout(again); clearTimeout(giveUp); };
  }, [path, turn]);
  return { ...state, retry: () => setTurn(t => t + 1) };
}
const whole = p => paiseINR(p).replace(/\.00$/, '');
const CARDS = 6, ROWS = window.matchMedia && window.matchMedia('(max-width:760px)').matches ? 8 : 25;   // a phone shows fewer members before Show all

function Kpi({ to, label, value, tone = '', mark = '', state = { data: true }, sub, L }) {
  return <Link to={to} className={'ch-kpi ' + mark}><span className="ch-label">{label}</span>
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

// One job of the day: what it is, the amount, and the button that opens it.
function Job({ tone, tag, title, sub, amount, children }) {
  return <li className="ch-job"><span className={'ch-tag ' + tone}>{tag}</span><div className="ch-job-what"><b>{title}</b><span className="sub">{sub}</span></div>{amount && <b className="ch-job-amt">{amount}</b>}<div className="ch-job-do">{children}</div></li>;
}

// What needs doing today: auctions of today and late ones, winners to pay, then the members who are behind (one line a member, over all their groups).
function Attention({ L, auctions, toPay, late, ready, failed, canEdit, canCollect, onRemind }) {
  const [all, setAll] = useState(false), total = auctions.length + toPay.length + late.length, cut = (list, n) => (all ? list : list.slice(0, n));
  const shown = [cut(auctions, FIRST.auctions), cut(toPay, FIRST.payouts), cut(late, FIRST.dues)], hidden = total - shown.reduce((t, x) => t + x.length, 0);
  return (
    <div className="panel ch-jobs">
      <div className="ch-title"><h2>{L('Needs Your Attention Today', 'இன்று கவனிக்க வேண்டியவை')}</h2>{ready && total > 0 && <span className="sub">{[auctions.length && L(`${auctions.length} auction${auctions.length === 1 ? '' : 's'}`, `${auctions.length} ஏலம்`), toPay.length && L(`${toPay.length} winner${toPay.length === 1 ? '' : 's'} to pay`, `${toPay.length} பேருக்கு வழங்க வேண்டும்`), late.length && L(`${late.length} member${late.length === 1 ? '' : 's'} late`, `${late.length} பேர் தாமதம்`)].filter(Boolean).join(' · ')}</span>}</div>
      {total > 0 && <ul>
        {shown[0].map(x => <Job key={'a' + x.group.id} tone="auction" tag={L('Auction', 'ஏலம்')} title={L(`${x.group.name}, month ${x.month}`, `${x.group.name}, மாதம் ${x.month}`)}
          sub={<>{x.inDays === 0 ? L('Today', 'இன்று') : <span className="neg">{L(`${-x.inDays} day${x.inDays === -1 ? '' : 's'} late`, `${-x.inDays} நாள் தாமதம்`)}</span>} · {dateText(x.date)}{x.group.auctionTime && ` · ${timeText(x.group.auctionTime)}`}</>} amount={whole(x.group.valuePaise)}>
          <Link className="btn sm pri" to={canEdit ? roomPath(x.group.id, x.month) : auctionPath(x.group.id, x.month)}>{canEdit ? L('Start Auction', 'ஏலம் தொடங்கு') : L('View', 'பார்')}</Link></Job>)}
        {shown[1].map(p => <Job key={'p' + p.auctionId} tone="payout" tag={L('Prize', 'பரிசு')} title={p.winnerName} sub={`${p.groupName} · ${L(`Month ${p.month}`, `மாதம் ${p.month}`)}`} amount={whole(p.toPayPaise)}>
          <Link className="btn sm pay" to={payoutsPath(p.auctionId)}>{canEdit ? L('Pay Winner', 'வெற்றியாளருக்கு வழங்கு') : L('View', 'பார்')}</Link></Job>)}
        {shown[2].map(m => <Job key={'d' + m.memberId} tone="due" tag={L('Late', 'தாமதம்')} title={m.name} sub={`${m.groups.join(', ')} · ${L(`${m.months} month${m.months === 1 ? '' : 's'} short`, `${m.months} மாத பாக்கி`)}`} amount={whole(m.shortPaise)}>
          <button type="button" className="btn sm quiet" aria-label={L(`WhatsApp reminder to ${m.name}`, `${m.name}: WhatsApp நினைவூட்டல்`)} onClick={() => onRemind(m.memberId)}>WhatsApp</button>
          {canCollect && <Link className="btn sm collect" to={memberCollectPath(m.memberId)}>{L('Collect', 'வசூல் செய்')}</Link>}</Job>)}
      </ul>}
      {!ready ? <p className="note">{L('Still checking winners and members…', 'வெற்றியாளர்களையும் உறுப்பினர்களையும் பார்க்கிறது…')}</p> : !total && !failed && <p className="note">{L('Nothing is waiting: no auction today, every winner is paid and nobody is late.', 'எதுவும் காத்திருக்கவில்லை: இன்று ஏலம் இல்லை, எல்லா வெற்றியாளர்களுக்கும் வழங்கப்பட்டது, யாரும் தாமதமில்லை.')}</p>}
      {hidden > 0 && <button type="button" className="btn sm quiet" onClick={() => setAll(true)}>{L(`Show all ${total}`, `அனைத்தும் காட்டு (${total})`)}</button>}
    </div>
  );
}
const FIRST = { auctions: 3, payouts: 3, dues: 5 };

// Chit home, the daily desk: Quick Collect (find), four figures, and what needs doing today with its button. The next auction, the group cards and what every member has to pay for
// the month are one tap below; tapping a group shows only its members. find: the member search; bar: the menu buttons, on a phone.
export default function ChitHome({ groups, canEdit, canCollect = canEdit, business = '', find = null, bar = null, L = en => en }) {
  const today = localToday(), day = useJson(`/chit/day?date=${today}`, L), dues = useJson('/chit/groups-dues', L), summary = useJson(`/chit/to-pay?date=${today}`, L);
  const [picked, setPicked] = useState(''), [allCards, setAllCards] = useState(false), [more, setMore] = useState(false), [remind, setRemind] = useState(''), D = day.data, G = dues.data, S = summary.data;
  const cards = useMemo(() => homeGroups(groups, today), [groups, today]), byId = useMemo(() => new Map((G ? G.groups : []).map(g => [g.id, g])), [G]);
  const rows = useMemo(() => ledgerRows(G && G.groups, new Set(cards.map(x => x.group.id))), [G, cards]), behind = useMemo(() => membersBehind(G && G.groups), [G]);
  const waiting = cards.filter(x => x.next), chosen = cards.find(x => x.group.id === picked), shownCards = allCards ? cards : cards.slice(0, CARDS);
  const running = cards.filter(x => x.group.status !== 'upcoming'), later = cards.length - running.length, tickets = running.reduce((t, x) => t + x.group.memberCount, 0);
  const auctions = waiting.filter(x => x.next.inDays <= 0).map(x => x.next), toPay = S ? [...S.toPay].sort((a, b) => b.toPayPaise - a.toPayPaise) : [], owed = toPay.reduce((t, p) => t + p.toPayPaise, 0);
  return (
    <div className="grid ch-home" style={{ gap: 16 }}>
      {find && <div className="ch-quick">{find}</div>}
      <div className="ch-kpis">
        <Kpi L={L} mark="good" to={dayPath(today)} label={L('Collected Today', 'இன்று வசூல்')} state={day} tone="pos" value={D && whole(D.totals.totalPaise)} sub={D && L(`Cash ${whole(D.totals.cashPaise)} · UPI / Bank ${whole(D.totals.accountPaise)}`, `ரொக்கம் ${whole(D.totals.cashPaise)} · UPI / வங்கி ${whole(D.totals.accountPaise)}`)} />
        <Kpi L={L} mark="bad" to={groupDuesPath} label={L('Total Member Shortage', 'உறுப்பினர்கள் மொத்த பாக்கி')} state={dues} tone={G && G.totals.shortPaise ? 'neg' : 'pos'} value={G && whole(G.totals.shortPaise)} sub={behind.length ? L(`${behind.length} member${behind.length === 1 ? '' : 's'} to pay`, `${behind.length} உறுப்பினர்கள் செலுத்த வேண்டும்`) : L('Everyone has paid', 'அனைவரும் செலுத்தியுள்ளனர்')} />
        <Kpi L={L} mark="gold" to={payoutsPath()} label={L('Winners Waiting for Payout', 'வழங்க வேண்டிய வெற்றியாளர்கள்')} state={summary} tone={owed ? 'gold' : ''} value={whole(owed)} sub={toPay.length ? L(`${toPay.length} winner${toPay.length === 1 ? '' : 's'} to pay`, `${toPay.length} பேருக்கு வழங்க வேண்டும்`) : L('No pending payouts', 'வழங்க வேண்டியது எதுவும் இல்லை')} />
        <Kpi L={L} to="/chit" label={L('Running Chit Groups', 'நடக்கும் சீட்டு குழுக்கள்')} value={L(`${running.length} group${running.length === 1 ? '' : 's'}`, `${running.length} குழுக்கள்`)} sub={L(`${tickets} member ticket${tickets === 1 ? '' : 's'}`, `${tickets} இடங்கள்`) + (later ? L(` · ${later} start${later === 1 ? 's' : ''} later`, ` · ${later} பின்னர் தொடங்கும்`) : '')} />
      </div>
      {bar}
      {(summary.error || dues.error || day.error) && <div className="alert" role="alert">{summary.error || dues.error || day.error} <button type="button" className="btn sm" onClick={() => [day, dues, summary].forEach(x => x.error && x.retry())}>{L('Try again', 'மீண்டும் முயற்சி')}</button></div>}
      <Attention L={L} auctions={auctions} toPay={toPay} late={behind.filter(m => m.late)} ready={!!((S || summary.error) && (G || dues.error))} failed={!!(summary.error || dues.error)} canEdit={canEdit} canCollect={canCollect} onRemind={setRemind} />
      <button type="button" className="cm-more" aria-expanded={more} onClick={() => setMore(!more)}>{more ? '▾' : '▸'} {L('Next auction, groups and every member', 'அடுத்த ஏலம், குழுக்கள், எல்லா உறுப்பினர்கள்')}</button>
      {more && <>
        <NextAuction L={L} x={waiting[0]} dues={waiting[0] && byId.get(waiting[0].group.id)} canEdit={canEdit} />
        <div>
          <div className="ch-title"><h2>{L('Active chit groups', 'நடப்பு சீட்டு குழுக்கள்')}</h2><span className="sub">{L('Tap a group to see only its members below', 'ஒரு குழுவைத் தொட்டால் அதன் உறுப்பினர்கள் மட்டும் கீழே வரும்')}</span></div>
          {!cards.length ? <p className="note">{L('No active group.', 'நடப்பு குழு இல்லை.')}</p> : <div className="ch-groups">{shownCards.map(x => <GroupCard key={x.group.id} L={L} x={x} dues={byId.get(x.group.id)} on={picked === x.group.id} onPick={setPicked} canCollect={canCollect} />)}</div>}
          {shownCards.length < cards.length && <button type="button" className="btn sm" style={{ marginTop: 12 }} onClick={() => setAllCards(true)}>{L(`Show all ${cards.length} groups`, `எல்லா ${cards.length} குழுக்களும்`)}</button>}
        </div>
        {G ? <Ledger L={L} rows={rows} groupId={picked} groupName={chosen ? chosen.group.name : ''} onAll={() => setPicked('')} canCollect={canCollect} /> : !dues.error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      </>}
      {remind && <WhatsAppStatement L={L} business={business} memberId={remind} onClose={() => setRemind('')} />}
    </div>
  );
}
