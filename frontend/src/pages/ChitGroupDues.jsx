import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText, phoneText, localToday } from '../chit/chitBook.js';
import { collectionRate, membersShown, groupsShown, groupDuesTable, groupMonthsTable, groupDuesPath, daysSince, laggingMonths } from '../chit/groupDues.js';
import { AGE_LABELS, ageLink } from '../chit/chitInsights.js';
import { GraceBadge } from '../chit/LateFee.jsx';
import { dueText } from '../chit/lateFee.js';
import MoreFold from '../chit/MoreFold.jsx';
import { TaskRow } from '../chit/TaskLists.jsx';
import { short } from '../chit/paymentPlan.js';
import DuesFigures from '../chit/DuesFigures.jsx';
import { statusText, estimatedText } from '../chit/duesView.js';

const STATUS = (L, st) => ({ running: L('Running', 'நடப்பில்'), completed: L('Completed', 'முடிந்தது'), upcoming: L('Starts later', 'பின்னர் தொடங்கும்') })[st] || '';
const AGE_TA = { 1: '1 மாதம் நிலுவை', 2: '2 மாதங்கள் நிலுவை', 3: '3 அல்லது அதற்கு மேல் மாதங்கள் நிலுவை' };

// Collected against due for every month of a group, so the months that are lagging stand out.
export function MonthByMonth({ g, L = en => en, r }) {
  const lag = laggingMonths(g).length;
  return (
    <details style={{ marginTop: 8 }} open={lag > 0 && lag <= 3}>
      <summary><b>{L('Month by month', 'மாத வாரியாக')}</b> <span className="sub">· {lag ? L(`${lag} month${lag === 1 ? '' : 's'} lagging`, `${lag} மாதங்கள் பின்தங்கியுள்ளன`) : L('every due month fully collected', 'தவணை வந்த எல்லா மாதங்களும் முழுவதும் வசூல்')}</span></summary>
      {r && <div className="row" style={{ justifyContent: 'flex-end', margin: '6px 0' }}><ExportBar L={L} make={() => groupMonthsTable(r, g)} /></div>}
      <div className="scroll"><table>
        <thead><tr><th className="l">{L('Month', 'மாதம்')}</th><th>{L('Due / Estimated Share', 'நிலுவை / மதிப்பிட்ட பங்கு')}</th><th>{L('Received', 'பெற்றது')}</th><th>{L('Pending / Advance', 'நிலுவை / முன்பணம்')}</th></tr></thead>
        <tbody>{(g.monthRows || []).map(m => {
          const final = m.status ? m.status === 'finalized' : m.isDue, rate = collectionRate({ dueSoFarPaise: m.owedPaise, shortPaise: m.shortPaise });
          return <tr key={m.month} style={final ? undefined : { opacity: 0.7 }}>
            <td className="l" style={{ whiteSpace: 'normal' }}><b>{L(`Month ${m.month}`, `மாதம் ${m.month}`)}</b><div className="sub">{dateText(m.date)}{final ? '' : ` · ${statusText(L, m.status)}`}</div></td>
            <td style={{ whiteSpace: 'nowrap' }}>{final ? paiseINR(m.owedPaise) : <i>{estimatedText(L)} {paiseINR(m.estimatedSharePaise)}</i>}</td>
            <td style={{ whiteSpace: 'nowrap' }}>{paiseINR(m.paidPaise)}{final && <div className="sub">{rate}%</div>}</td>
            <td style={{ whiteSpace: 'nowrap' }}>{final ? (m.shortPaise > 0 ? <b className="neg">{paiseINR(m.shortPaise)}<div className="sub">{L(`${m.unpaidMembers} member${m.unpaidMembers === 1 ? '' : 's'}`, `${m.unpaidMembers} உறுப்பினர்கள்`)}</div></b> : <b className="pos">{L('Paid', 'செலுத்தியது')}</b>) : (m.paidPaise > 0 ? <span className="pos">{L('Advance', 'முன்பணம்')} {paiseINR(m.paidPaise)}</span> : '—')}</td></tr>;
        })}</tbody>
      </table></div>
    </details>
  );
}

// Group dues: every group on one card with the money received so far, what is still pending (months already due and unpaid), how far behind each member is, the
// month-by-month collection and the members who owe it. Collect opens the member's collection screen. A check at the top confirms the pending total agrees with
// Dues & shortage.
export default function ChitGroupDues({ onCollect, L = en => en }) {
  const [params] = useSearchParams(), only = params.get('g') || '', age = Math.min(3, Number(params.get('age')) || 0), navigate = useNavigate();
  // Filters, kept in the address so a view can be shared or reopened: g = one group, d = the as-of day (blank: today), from = only months auctioned from that day.
  const asOf = params.get('d') || '', from = params.get('from') || '', filtered = !!(asOf || from);
  const setFilter = (k, v) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); navigate(`${groupDuesPath}${n.toString() ? '?' + n : ''}`, { replace: true }); };
  const [groupList, setGroupList] = useState([]);
  useEffect(() => { api('/chit/groups').then(x => setGroupList(x.groups || [])).catch(() => setGroupList([])); }, []);
  const [r, setR] = useState(null), [error, setError] = useState(''), [q, setQ] = useState(''), [onlyPending, setOnlyPending] = useState(true), [everyone, setEveryone] = useState(false), [dates, setDates] = useState(filtered), [opened, setOpened] = useState({}), [other, setOther] = useState(null);
  useEffect(() => { setR(null); setError(''); const q = new URLSearchParams(); if (asOf) q.set('date', asOf); if (from) q.set('from', from); if (only) q.set('groupId', only);
    api('/chit/groups-dues' + (q.toString() ? '?' + q : '')).then(setR).catch(e => setError(e.message)); }, [asOf, from, only]);
  // The check against Dues & shortage is for today's full view only (that screen has no filters).
  useEffect(() => { if (r && !filtered && !only) api('/chit/dues').then(d => setOther(d.totals.shortPaise), () => setOther(null)); else setOther(null); }, [r]); // eslint-disable-line react-hooks/exhaustive-deps
  const bar = (
    <div className="row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'flex-end', margin: '0 0 10px' }}>
      <label style={{ minWidth: 220 }}>{L('Group', 'குழு')}<select value={only} onChange={e => setFilter('g', e.target.value)}>
        <option value="">{L('All groups', 'அனைத்து குழுக்களும்')}</option>
        {groupList.map(g => <option key={g.id} value={g.id}>{g.name}{g.number ? ` · ${g.number}` : ''}</option>)}</select></label>
      {dates ? <>
      <label>{L('Dues as of', 'நிலுவை தேதி')}<input type="date" value={asOf || localToday()} max={localToday()} onChange={e => setFilter('d', e.target.value === localToday() ? '' : e.target.value)} /></label>
      <label>{L('Months from (optional)', 'மாதங்கள் முதல் (விருப்பம்)')}<input type="date" value={from} max={asOf || localToday()} onChange={e => setFilter('from', e.target.value)} /></label>
      </> : <button type="button" className="btn sm" onClick={() => setDates(true)}>{L('Choose dates', 'தேதி தேர்வு')}</button>}
      {(filtered || only) && <button type="button" className="btn sm" onClick={() => navigate(groupDuesPath, { replace: true })}>{L('Clear filters', 'வடிகட்டியை நீக்கு')}</button>}
    </div>);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!r) return <div className="panel">{bar}<p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p></div>;
  const one = only ? r.groups.find(g => g.id === only) : null;
  const groups = only ? (one ? [one] : []) : groupsShown(r, q, onlyPending, age), all = !!only || everyone;   // one group's page lists every member
  const T = one ? { dueSoFarPaise: one.dueSoFarPaise, receivedPaise: one.receivedPaise, shortPaise: one.shortPaise, membersShort: one.membersShort } : r.totals;
  const buckets = (one || r).ageBuckets || r.totals.ageBuckets || [];
  return (
    <div className="grid" style={{ gap: 14 }}>
      <Tiles>
        <Tile label={L('Total Member Shortage', 'உறுப்பினர்கள் மொத்த பாக்கி')} value={short(T.shortPaise)} className={T.shortPaise ? 'neg' : 'pos'} />
        <Tile label={L('Received so far', 'இதுவரை பெற்றது')} value={short(T.receivedPaise)} className="pos" />
        <Tile label={L('Collected of what is due', 'செலுத்த வேண்டியதில் வசூலானது')} value={collectionRate(T) + '%'} className={collectionRate(T) === 100 ? 'pos' : ''} />
      </Tiles>
    <div className="panel">
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>{bar}<ExportBar make={() => groupDuesTable(r, groups, all, age)} L={L} /></div>
      {r.from && <p className="note"><b>{L(`Only the months auctioned from ${dateText(r.from)} to ${dateText(r.today)}.`, `${dateText(r.from)} முதல் ${dateText(r.today)} வரை ஏலம் நடந்த மாதங்கள் மட்டும்.`)}</b>{L(' Advances and estimates are as of the day.', ' முன்பணமும் மதிப்பீடும் அன்றைய நிலவரம்.')}</p>}
      {!one && !only && other != null && other !== r.totals.shortPaise && <p className="alert" role="alert">{L(`The totals do not agree: Group dues ${paiseINR(r.totals.shortPaise)} pending, Dues & shortage ${paiseINR(other)}. Please tell the developer.`, `மொத்தங்கள் ஒத்துப்போகவில்லை: குழு வாரி நிலுவை ${paiseINR(r.totals.shortPaise)}, நிலுவை & பற்றாக்குறை ${paiseINR(other)}.`)}</p>}
      {only && <p className="note">{one ? L(`Showing only ${one.name}. `, `${one.name} மட்டும் காட்டப்படுகிறது. `) : L('That group was not found. ', 'அந்த குழு கிடைக்கவில்லை. ')}<Link to={groupDuesPath}>{L('Show all groups', 'எல்லா குழுக்களையும் காட்டு')}</Link></p>}
      {!only && <div className="row" style={{ margin: '6px 0', flexWrap: 'wrap' }}>
        <input aria-label={L('Search', 'தேடு')} value={q} onChange={e => setQ(e.target.value)} placeholder={L('Group name or number', 'குழு பெயர் அல்லது எண்')} style={{ maxWidth: 260 }} />
        <span className="row" style={{ gap: 6 }}><input id="gd-pending" type="checkbox" checked={onlyPending} onChange={e => setOnlyPending(e.target.checked)} /><label htmlFor="gd-pending" style={{ margin: 0, textTransform: 'none' }}>{L('Only groups with pending', 'நிலுவை உள்ள குழுக்கள் மட்டும்')}</label></span>
        <span className="row" style={{ gap: 6 }}><input id="gd-all" type="checkbox" checked={everyone} onChange={e => setEveryone(e.target.checked)} /><label htmlFor="gd-all" style={{ margin: 0, textTransform: 'none' }}>{L('Show every member', 'எல்லா உறுப்பினர்களையும் காட்டு')}</label></span>
      </div>}
      {!groups.length ? (only ? null : <p className="note">{onlyPending ? L('No group has anything pending.', 'எந்த குழுவுக்கும் நிலுவை இல்லை.') : L('No group found.', 'குழு கிடைக்கவில்லை.')}</p>)
        : groups.map(g => {
          const rate = collectionRate(g), members = membersShown(g, all, only ? 0 : age), on = opened[g.id] ?? !!(only || age || everyone);
          return (
            <div key={g.id} className="group-card" style={{ margin: '12px 0', padding: 12, border: '1px solid var(--line)', borderRadius: 10 }}>
              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <span><b style={{ fontSize: '1.05em' }}>{g.name}</b> <span className="sub">· {g.number} · {STATUS(L, g.status)} · {L(`${g.memberCount} members`, `${g.memberCount} உறுப்பினர்கள்`)}</span></span>
                <span className="row" style={{ gap: 8, alignItems: 'center' }}><b className={g.shortPaise ? 'neg' : 'pos'}>{g.shortPaise ? short(g.shortPaise) : L('All paid up', 'முழுவதும் செலுத்தியது')}</b>
                  <button type="button" className="btn sm" aria-expanded={on} aria-label={L(`Details of ${g.name}`, `${g.name}: விவரம்`)} onClick={() => setOpened(o => ({ ...o, [g.id]: !on }))}>{on ? L('Close', 'மூடு') : L('Open', 'திற')} {on ? '▴' : '▾'}</button></span>
              </div>
              <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={rate} aria-label={L('Collected of due so far', 'செலுத்த வேண்டியதில் வசூலானது')} style={{ height: 8, background: 'var(--line)', borderRadius: 4, overflow: 'hidden' }}>
                <div style={{ width: rate + '%', height: '100%', background: rate === 100 ? 'var(--good)' : 'var(--gold)' }} />
              </div>
              <div className="sub" style={{ marginTop: 2 }}>{L(`${rate}% of what is due has been collected`, `செலுத்த வேண்டியதில் ${rate}% வசூலாகியுள்ளது`)}</div>
              {on && <>
                {members.length > 0 && <ul className="task-list" style={{ marginTop: 8 }}>{members.map(m => <TaskRow key={m.memberId} title={m.name} tone={m.shortPaise ? 'neg' : 'pos'}
                  status={<>{m.shortPaise > 0 ? short(m.shortPaise) : L('Paid', 'செலுத்தியது')}{m.lateFeePaise > 0 && <small className="neg">{L(`+ late fee ${short(m.lateFeePaise)}`, `+ தாமதக் கட்டணம் ${short(m.lateFeePaise)}`)}</small>}</>}
                  sub={<>{phoneText(m.phone)}{m.kind === 'seat' ? <> · {L('company seat', 'நிறுவன இடம்')}</> : null} · {L('paid', 'செலுத்தியது')} {short(m.allocatedPaise)} / {short(m.grossDuePaise)}
                    {m.shortPaise > 0 && <span style={{ display: 'block' }}>{L(`${m.overdueMonths} month${m.overdueMonths === 1 ? '' : 's'} short, since`, `${m.overdueMonths} மாத பாக்கி,`)} {dateText(m.oldestUnpaidDate)} ({L(`${daysSince(r.today, m.oldestUnpaidDate)} days`, `${daysSince(r.today, m.oldestUnpaidDate)} நாட்கள்`)}){m.lastPaid ? ` · ${L('last paid', 'கடைசியாக செலுத்தியது')} ${dateText(m.lastPaid)}` : ` · ${L('nothing paid yet', 'இன்னும் எதுவும் செலுத்தவில்லை')}`}</span>}
                    {m.advanceBalancePaise > 0 && <span className="pos" style={{ display: 'block' }}>{L('paid ahead', 'முன்பணம்')} {short(m.advanceBalancePaise)}{m.shortPaise > 0 && <> · {L('left after it', 'கழித்தபின்')} {short(m.netOutstandingPaise)}</>}</span>}
                    {m.lateDueDate && <span className="lf-line"><span className={m.lateFeePaise ? 'neg' : 'sub'}>{dueText({ dueDate: m.lateDueDate }, L)}</span> <GraceBadge L={L} days={m.extraGraceDays} note={m.graceNote} /></span>}</>}>
                  {m.shortPaise > 0 && m.kind !== 'seat' && <button type="button" className="btn sm pri collect" onClick={() => onCollect(m.memberId)}>{L('Collect', 'வசூல் செய்')}</button>}</TaskRow>)}</ul>}
                <MonthByMonth g={g} L={L} r={r} />
                <details style={{ marginTop: 8 }}><summary><b>{L('Detailed figures', 'விரிவான கணக்கு')}</b></summary>
              <DuesFigures f={g} L={L} min={130} />
              <div className="row" style={{ gap: 16, flexWrap: 'wrap', margin: '4px 0' }}>
                <span><span className="sub">{L('Months due', 'தவணை வந்த மாதங்கள்')}</span><br /><b>{g.monthsDue} / {g.months}</b></span>
                {g.auctionPendingMonths > 0 && <span><span className="sub">{L('Auction Pending', 'ஏலம் பதிவாகவில்லை')}</span><br /><b>{g.auctionPendingMonths}</b></span>}
                {g.nextAuction && <span><span className="sub">{L('Next auction', 'அடுத்த ஏலம்')}</span><br /><b>{dateText(g.nextAuction)}</b></span>}
              </div>
                <ExportBar L={L} make={() => groupDuesTable(r, [g], true, 0)} /></details>
              </>}
            </div>
          );
        })}
      <MoreFold title={L('How far behind, and how these figures are worked out', 'எவ்வளவு பின்தங்கி உள்ளனர், இந்த கணக்கு எப்படி வந்தது')} open={age > 0}>
      {buckets.some(b => b.members > 0) && <div style={{ margin: '10px 0' }}>
        <b>{L('How far behind', 'எவ்வளவு பின்தங்கி உள்ளனர்')}</b>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8, marginTop: 6 }}>
          {buckets.map(b => <Link key={b.months} to={ageLink(b.months)} aria-current={age === b.months ? 'true' : undefined} className="home-tile" style={{ display: 'block', padding: '10px 12px', borderRadius: 12, textDecoration: 'none', color: 'inherit', background: 'var(--sunk)', border: age === b.months ? '2px solid var(--gold)' : '1px solid var(--line)' }}>
            <span className="sub">{L(AGE_LABELS[b.months], AGE_TA[b.months])}</span><br /><b className={b.shortPaise ? 'neg' : ''}>{paiseINR(b.shortPaise)}</b> <span className="sub">· {L(`${b.members} member${b.members === 1 ? '' : 's'}`, `${b.members} உறுப்பினர்கள்`)}</span></Link>)}
        </div>
        {age > 0 && !only && <p className="note">{L(`Showing only members ${AGE_LABELS[age]}. `, `${AGE_TA[age]} உள்ளவர்கள் மட்டும். `)}<Link to={groupDuesPath}>{L('Show all', 'எல்லோரையும் காட்டு')}</Link></p>}
      </div>}
      <p className="note">{L(`As of ${dateText(r.today)}${r.isToday === false ? ' (only entries dated up to that day)' : ''}. Gross due = what members owe for finalized months (auction date passed and auction recorded). A month whose auction date has passed but is not recorded is Auction Pending; a month whose date has not come is Not Due Yet: their Estimated Share is shown apart and is not counted. An advance pays an earlier short month of the same group on its own.`, `${dateText(r.today)} நிலவரப்படி. மொத்த நிலுவை = ஏலம் பதிவான மாதங்களுக்கு செலுத்த வேண்டியது. ஏல தேதி கடந்தும் பதிவாகாத மாதம் ''ஏலம் பதிவாகவில்லை'', தேதி வராத மாதம் ''இன்னும் தவணை வரவில்லை'': இவற்றின் மதிப்பிட்ட பங்கு கணக்கில் சேராது.`)}</p>
      <DuesFigures f={one || r.totals} L={L} />
      {!one && !only && other != null && other === r.totals.shortPaise && <p className="note pos">{L(`✓ Agrees with Dues & shortage: both show ${paiseINR(other)} pending.`, `✓ நிலுவை & பற்றாக்குறையுடன் ஒத்துப்போகிறது: இரண்டிலும் ${paiseINR(other)} நிலுவை.`)}</p>}
      </MoreFold>
    </div>
    </div>
  );
}
