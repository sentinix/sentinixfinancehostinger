import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { waNumber } from '../auction/collection.js';
import WhatsAppStatement from '../chit/WhatsAppStatement.jsx';
import MemberPicker from '../chit/MemberPicker.jsx';
import { dateText, phoneText, MODE_TEXT } from '../chit/chitBook.js';
import { collectable } from '../chit/chitHome.js';
import { memberCollectPath, suggestMembers } from '../chit/memberPay.js';
import { openGroup, shownMonths, dividendMonths, unpaidMonths, payoutAt, statementText, rupees } from '../chit/passbook.js';
import { printReceipt } from '../chit/receipt.js';
import { GraceBadge, GraceEditor, LateLine } from '../chit/LateFee.jsx';

const LIST = 30;   // members listed before something is typed
const PILL = L => ({ paid: ['good', L('Paid', 'செலுத்தியது')], pending: ['gold', L('Pending', 'நிலுவை')], overdue: ['bad', L('Overdue', 'தாமதம்')], auction_pending: ['', L('Auction not recorded', 'ஏலம் பதிவாகவில்லை')], not_due: ['', L('Not due yet', 'தவணை வரவில்லை')] });
const monthText = (L, m) => L(`Month ${m}`, `மாதம் ${m}`);
const modeText = (L, m) => (m === 'cash' ? L('Cash', 'ரொக்கம்') : m === 'bank' ? L('Bank', 'வங்கி') : MODE_TEXT[m] || m);
// How one entry of a month came: the way it was paid, or where it was moved from or to.
function entryText(L, e) {
  const at = `${e.otherGroup ? e.otherGroup + ' · ' : ''}${e.otherMonth ? monthText(L, e.otherMonth) : ''}`;
  if (e.kind === 'payment' || e.kind === 'advance') return modeText(L, e.mode) || L('Mode not recorded', 'முறை பதிவாகவில்லை');
  if (e.kind === 'deduction') return L('Taken off the auction payout', 'ஏல வழங்கலில் கழித்தது');
  if (e.kind === 'move_in') return L(`Moved from ${at || 'another month'}`, `${at || 'வேறு மாதம்'}-இலிருந்து மாற்றியது`);
  if (e.kind === 'move_out') return L(`Moved to ${at || 'another month'}`, `${at || 'வேறு மாதம்'}-க்கு மாற்றியது`);
  if (e.kind === 'credit_in' || e.kind === 'credit_out') return L('Old amount', 'பழைய தொகை');
  return L('Place taken over', 'இடம் மாற்றம்');
}

// Member passbook: staff find a member by name or phone and see, for each of their groups, what they paid, their dividends and their place in the auction; send the statement
// to the member's phone, or open Collect for them. Read only. fieldLogin: a Field Collector, who can print only the receipts their login may open.
export default function ChitPassbook({ L, members, memberId, groupId, onPick, canCollect, canEdit = false, business, fieldLogin = false }) {
  const people = useMemo(() => collectable(members).filter(m => (m.groups || []).length || m.id === memberId), [members, memberId]);
  const [wa, setWa] = useState(null);   // the WhatsApp window: { memberId, groupId?, book? }
  const [q, setQ] = useState(''), [state, setState] = useState({ id: '', data: null, error: '' });
  useEffect(() => {
    if (!memberId) return undefined;
    let live = true;
    setState({ id: memberId, data: null, error: '' });
    api(`/chit/members/${encodeURIComponent(memberId)}/passbook`).then(data => live && setState({ id: memberId, data, error: '' }), e => live && setState({ id: memberId, data: null, error: e.message }));
    return () => { live = false; };
  }, [memberId]);
  const reload = () => api(`/chit/members/${encodeURIComponent(memberId)}/passbook`).then(data => setState({ id: memberId, data, error: '' }));
  const data = memberId && state.id === memberId ? state.data : null;
  return (
    <div className="pb">
      {wa && <WhatsAppStatement L={L} business={business} {...wa} onClose={() => setWa(null)} />}
      <div className="pb-find"><MemberPicker L={L} members={people} value={memberId} onPick={id => onPick(id)} onQuery={setQ} suggestEmpty={false} autoFocus={!memberId} label={L('Find a member', 'உறுப்பினரைத் தேடு')} /></div>
      {!memberId ? <People L={L} people={people} q={q} onPick={onPick} onWhatsApp={id => setWa({ memberId: id })} />
        : state.error ? <div className="alert" role="alert">{state.error}</div>
        : !data ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>
        : <Book key={memberId} L={L} data={data} groupId={groupId} onGroup={g => onPick(memberId, g)} canEdit={canEdit} reload={reload} canCollect={canCollect} business={business} onWhatsApp={g => setWa({ memberId, groupId: g, book: data })} fieldLogin={fieldLogin} />}
    </div>
  );
}

// Everyone in a group, following what is typed, with what each has to pay.
function People({ L, people, q, onPick, onWhatsApp }) {
  const [dues, setDues] = useState(null);
  useEffect(() => { let live = true; api('/chit/dues').then(r => live && setDues(new Map(r.rows.map(x => [x.memberId, x.shortPaise]))), () => { /* the list still opens a passbook */ }); return () => { live = false; }; }, []);
  const list = suggestMembers(people, q, people.length), shown = list.slice(0, LIST);
  if (!list.length) return <p className="note">{people.length ? L(`No member matches “${q}”.`, `“${q}” என்ற உறுப்பினர் இல்லை.`) : L('Nobody is in a group yet.', 'இன்னும் யாரும் குழுவில் இல்லை.')}</p>;
  return <>
    <ul className="pb-people">{shown.map(m => { const due = dues && (dues.get(m.id) || 0);
      return <li key={m.id}><button type="button" className="chit-nav-item" onClick={() => onPick(m.id)}>
        <span><b>{m.name}</b><small>{phoneText(m.phone)} · {(m.groups || []).map(g => g.name).join(', ')}</small></span>
        {due != null && <span className={due ? 'neg' : 'pos'}>{due ? rupees(due) : L('No dues', 'நிலுவை இல்லை')}</span>}</button>
        <button type="button" className="btn sm pb-wa" aria-label={L(`WhatsApp statement for ${m.name}`, `${m.name}: WhatsApp அறிக்கை`)} onClick={() => onWhatsApp(m.id)}>WhatsApp</button></li>; })}</ul>
    {shown.length < list.length && <p className="sub">{L(`Showing ${shown.length} of ${list.length}. Type a name or phone number to find the others.`, `${list.length}-இல் ${shown.length} மட்டும். மற்றவர்களைத் தேட பெயர் அல்லது போன் நம்பரை டைப் செய்யுங்கள்.`)}</p>}
  </>;
}

function Book({ L, data, groupId, onGroup, canCollect, canEdit, reload, business, onWhatsApp, fieldLogin }) {
  const [grace, setGrace] = useState(''), [tab, setTab] = useState('passbook'), { member, groups, today } = data, g = openGroup(groups, groupId);
  if (!g) return <p className="note">{L(`${member.name} is not in any chit group.`, `${member.name} எந்த சீட்டு குழுவிலும் இல்லை.`)}</p>;
  const text = statementText({ business, member, g, today }, L), wa = waNumber(member.phone), won = g.won[0], digits = String(member.phone || '').replace(/[^\d+]/g, '');
  const tabs = [['passbook', L('Passbook', 'பாஸ்புக்')], ['dividends', L('Dividends', 'ஈவு')], ['auction', L('Auction', 'ஏலம்')]];
  const others = groups.filter(x => x !== g && x.shortPaise > 0), otherPaise = others.reduce((t, x) => t + x.shortPaise, 0);
  return (
    <div className="pb-cols">
      <section className="pb-card">
        <div className="pb-who"><div><h2>{member.name}</h2>{digits && <a href={`tel:${digits}`}>{phoneText(member.phone)}</a>}</div>
          <span className={'pb-tag' + (won ? ' won' : '')}>{won ? L(`Prized · month ${won.month}`, `சீட்டு எடுத்தவர் · மாதம் ${won.month}`) : L('Not prized', 'சீட்டு எடுக்காதவர்')}</span></div>
        {groups.length > 1 ? <div className="pb-groups" role="group" aria-label={L('Chit group', 'சீட்டு குழு')}>{groups.map(x => <button key={x.group.id} type="button" className="chit-nav-item" aria-pressed={x === g} onClick={() => onGroup(x.group.id)}>{x.group.name}{x.shortPaise > 0 && <i aria-label={L('has dues', 'நிலுவை உள்ளது')} />}</button>)}</div> : null}
        <p className="pb-group">{groups.length > 1 ? '' : g.group.name + ' · '}{g.group.number} · {rupees(g.group.valuePaise)} · {L(`${g.group.months} months`, `${g.group.months} மாதங்கள்`)}</p>
        <dl><div><dt>{L('Paid so far', 'செலுத்தியது')}</dt><dd>{rupees(g.paidPaise)}</dd></div><div><dt>{L('Dividend', 'ஈவு')}</dt><dd className="gold">{rupees(g.dividendPaise)}</dd></div>
          <div><dt>{L('Balance due', 'நிலுவை')}</dt><dd className={g.shortPaise ? 'due' : 'clear'}>{rupees(g.shortPaise)}</dd></div></dl>
        {(g.advancePaise > 0 || otherPaise > 0) && <p className="pb-group">{g.advancePaise > 0 && L(`${rupees(g.advancePaise)} of what is paid is an advance. `, `செலுத்தியதில் ${rupees(g.advancePaise)} முன்பணம். `)}{otherPaise > 0 && L(`Also owes ${rupees(otherPaise)} in ${others.length === 1 ? others[0].group.name : `${others.length} other groups`}.`, `${others.length === 1 ? others[0].group.name + '-இல்' : `மற்ற ${others.length} குழுக்களில்`} ${rupees(otherPaise)} நிலுவை உள்ளது.`)}</p>}
        {g.group.enableLateFee && !member.isCompany && member.kind !== 'seat' && (grace === g.group.id ? <GraceEditor key={g.group.id} L={L} groupId={g.group.id} member={{ ...member, extraGraceDays: g.extraGraceDays, graceNote: g.graceNote }} onSaved={reload} onClose={() => setGrace('')} />
          : <div className="pb-group lf-line">{L('Late fee', 'தாமதக் கட்டணம்')}: {g.lateFeePaise > 0 ? L(`${rupees(g.lateFeePaise)} if paid today`, `இன்று செலுத்தினால் ${rupees(g.lateFeePaise)}`) : L('none today', 'இன்று இல்லை')} <GraceBadge L={L} days={g.extraGraceDays} note={g.graceNote} showNote />{canEdit && <> <button type="button" className="btn sm quiet" onClick={() => setGrace(g.group.id)}>{g.extraGraceDays ? L('Change extra days', 'கூடுதல் நாட்களை மாற்று') : L('Give extra days', 'கூடுதல் நாட்கள் தரவும்')}</button></>}</div>)}
        <div className="pb-share"><button type="button" className="btn collect" onClick={() => onWhatsApp(g.group.id)}>{L('WhatsApp statement', 'WhatsApp அறிக்கை')}</button>
          <a className="btn pb-quiet" href={`sms:${wa ? '+' + wa : digits}?body=${encodeURIComponent(text.replace(/\*/g, ''))}`}>SMS</a></div>
      </section>
      <section className="pb-main">
        <div className="pb-tabs" role="tablist">{tabs.map(([k, label]) => <button key={k} type="button" role="tab" id={'pb-t-' + k} aria-controls="pb-panel" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>)}</div>
        <div id="pb-panel" role="tabpanel" aria-labelledby={'pb-t-' + tab} className="pb-panel">
          {tab === 'passbook' ? <Passbook L={L} g={g} member={member} canCollect={canCollect} fieldLogin={fieldLogin} today={today} /> : tab === 'dividends' ? <Dividends L={L} g={g} /> : <Auction key={g.group.id} L={L} g={g} member={member} today={today} />}
        </div>
      </section>
    </div>
  );
}

function Passbook({ L, g, member, canCollect, fieldLogin, today }) {
  const [error, setError] = useState(''), rows = shownMonths(g), due = unpaidMonths(g), pill = PILL(L);
  const print = async e => { setError(''); try { printReceipt(await api(e.linkId ? `/chit/collections/${e.linkId}/receipt` : `/chit/payments/${e.id}/receipt`)); } catch (x) { setError(x.message); } };
  const log = canCollect && <Link className="btn collect" to={memberCollectPath(member.id)}>{L('+ Log receipt', '+ வசூல் பதிவு')}</Link>;
  return <>
    {due.length > 0 ? <div className="pb-due"><div><span>{L(`${due.length} month${due.length === 1 ? '' : 's'} to pay`, `${due.length} மாதம் செலுத்த வேண்டும்`)}</span><b>{rupees(g.shortPaise)}</b></div>{log}</div>
      : <div className="pb-due clear"><b>{g.months.some(m => m.state === 'paid') ? L('Every month due so far is paid', 'இதுவரையான எல்லா மாதங்களும் செலுத்தப்பட்டன') : L('Nothing is due yet', 'இன்னும் தவணை எதுவும் இல்லை')}</b>{log}</div>}
    {error && <p className="neg" role="alert">{error}</p>}
    <p className="pb-note">{L(`Full share ${rupees(g.basePaise)} a month, less the dividend.`, `மாதம் முழு பங்கு ${rupees(g.basePaise)}, ஈவு கழித்து.`)}</p>
    <ul className="pb-months">{rows.map(m => { const [tone, label] = pill[m.state], final = !['auction_pending', 'not_due'].includes(m.state);
      return <li key={m.month}>
        <div className="pb-row"><div><b>{monthText(L, m.month)}</b> <span className={'chip ' + tone}>{label}</span>
          <small>{dateText(m.date)}{m.spare ? ` · ${L('spare place, nothing to pay', 'காலி இடம், செலுத்த வேண்டியதில்லை')}` : m.dividendPaise > 0 ? ` · ${L('dividend', 'ஈவு')} −${rupees(m.dividendPaise)}` : ''}</small>{(m.shortPaise > 0 || m.late.chargedPaise > 0) && <small><LateLine L={L} x={{ month: m.month, ...m.late, ...(m.shortPaise > 0 ? {} : { feePaise: 0 }) }} days={m.shortPaise > 0 ? g.extraGraceDays : 0} note={g.graceNote} date={today} /></small>}</div>
          <div className="pb-amt"><b>{rupees(m.duePaise)}</b>{!final && !m.spare ? <small>{L('estimate', 'மதிப்பீடு')}</small> : m.shortPaise > 0 && m.paidPaise > 0 ? <small className="neg">{L(`${rupees(m.shortPaise)} left`, `${rupees(m.shortPaise)} பாக்கி`)}</small> : m.advancePaise > 0 ? <small className="pos">{L(`${rupees(m.advancePaise)} extra`, `${rupees(m.advancePaise)} கூடுதல்`)}</small> : null}</div></div>
        {m.entries.length > 0 && <ul className="pb-entries">{m.entries.map(e => <li key={e.id}><span>{dateText(e.date)} · {entryText(L, e)}
          {e.receiptNo && (!fieldLogin || e.linkId ? <> · <button type="button" className="chit-nav-item pb-link" onClick={() => print(e)}>{e.receiptNo}</button></> : ` · ${e.receiptNo}`)}</span><span>{e.amountPaise < 0 ? '−' : ''}{rupees(Math.abs(e.amountPaise))}{e.lateFeePaise > 0 && ` + ${L('late fee', 'தாமதக் கட்டணம்')} ${rupees(e.lateFeePaise)}`}</span></li>)}</ul>}
      </li>; })}</ul>
  </>;
}

// The dividend of each auctioned month: one bar a month (one series, so no legend), and the same figures listed under it.
function Dividends({ L, g }) {
  const rows = dividendMonths(g), max = Math.max(1, ...rows.map(m => m.dividendPaise));
  if (!rows.length) return <p className="note">{L('No dividend yet: it comes with each recorded auction.', 'இன்னும் ஈவு இல்லை: ஒவ்வொரு ஏலத்துடனும் வரும்.')}</p>;
  const k = p => (p >= 10000000 ? `₹${+(p / 10000000).toFixed(1)}L` : p >= 1000000 ? `₹${+(p / 100000).toFixed(1)}k` : rupees(p));
  return <>
    <div className="pb-box"><span className="ch-label">{L('Total dividend received', 'பெற்ற மொத்த ஈவு')}</span><div className="pb-total"><b>{rupees(g.dividendPaise)}</b><span className="sub">{L(`over ${rows.length} month${rows.length === 1 ? '' : 's'}`, `${rows.length} மாதங்களில்`)}</span></div>
      <div className="pb-chart" aria-hidden="true">{rows.map(m => <div key={m.month} title={`${monthText(L, m.month)} · ${dateText(m.date)} · ${rupees(m.dividendPaise)}`}><span>{k(m.dividendPaise)}</span><i style={{ height: `${Math.max(2, m.dividendPaise / max * 100)}px` }} /><small>{L(`M${m.month}`, `மா${m.month}`)}</small></div>)}</div></div>
    <div className="pb-box"><h3>{L('Month by month', 'மாதம் வாரியாக')}</h3><ul className="pb-list">{[...rows].reverse().map(m => <li key={m.month}><span>{monthText(L, m.month)} <small>{dateText(m.date)}</small></span><b className="pos">+{rupees(m.dividendPaise)}</b></li>)}</ul></div>
  </>;
}

// Where the member stands in this group's auctions, and what they would receive at a bid.
function Auction({ L, g, member, today }) {
  const A = g.auction, [bid, setBid] = useState(A.lastBidPaise ? String(A.lastBidPaise / 100) : ''), r = payoutAt(g, bid);
  const line = (k, v, cls = '') => <div className={'ar-line ' + cls}><span>{k}</span><b>{v}</b></div>;
  const [tone, head] = A.lock === 'won' ? ['', L('Already prized', 'ஏற்கனவே சீட்டு எடுத்தவர்')] : A.lock === 'debt' ? ['bad', L('Cannot bid: bad debt', 'ஏலம் கேட்க முடியாது: வராக்கடன்')] : A.lock === 'done' ? ['', L('Auctions finished', 'ஏலங்கள் முடிந்தன')]
    : g.shortPaise > 0 ? ['gold', L('Can bid, dues pending', 'ஏலம் கேட்கலாம், நிலுவை உள்ளது')] : ['good', L('Can bid', 'ஏலம் கேட்கலாம்')];
  const problem = { high: L('The bid cannot be more than the chit value', 'ஏலத் தொகை சீட்டு மதிப்பை விட அதிகமாக இருக்க முடியாது'), low: L(`A first bid is at least the commission, ${rupees(A.floorPaise)} last time`, `முதல் ஏலம் குறைந்தது கமிஷன் தொகை, கடந்த முறை ${rupees(A.floorPaise)}`) }[r.problem];
  return <>
    <div className="pb-box"><div className="pb-status"><h3>{L('Auction standing', 'ஏல நிலை')}</h3><span className={'chip ' + tone}>{head}</span></div>
      <div className="ar-lines">
        {A.month > 0 && line(A.date < today ? L('Next auction (late)', 'அடுத்த ஏலம் (தாமதம்)') : L('Next auction', 'அடுத்த ஏலம்'), `${monthText(L, A.month)} · ${dateText(A.date)}`)}
        {line(L('Owes in this group', 'இந்த குழுவில் நிலுவை'), rupees(g.shortPaise), g.shortPaise ? 'neg' : 'pos')}
        {A.badDebtPaise > 0 && line(L('Bad debt from a completed chit', 'முடிந்த சீட்டின் வராக்கடன்'), rupees(A.badDebtPaise), 'neg')}
        {A.lastMonth > 0 && line(L(`Last winning bid (month ${A.lastMonth})`, `கடைசி வெற்றி ஏலம் (மாதம் ${A.lastMonth})`), rupees(A.lastBidPaise))}
      </div>
      {A.lock === 'debt' && <p className="sub">{L('They can take only the last month until the bad debt is collected.', 'வராக்கடன் வசூலாகும் வரை கடைசி மாதம் மட்டுமே எடுக்கலாம்.')}</p>}</div>
    {g.won.map(w => <div className="pb-box" key={w.auctionId}><h3>{L(`Won month ${w.month}`, `மாதம் ${w.month} ஏலம் எடுத்தார்`)} <span className="sub">{dateText(w.date)}</span></h3><div className="ar-lines">
      {line(L('Bid (discount)', 'ஏலம் (தள்ளுபடி)'), rupees(w.auctionPaise))}{line(L('Prize amount', 'பரிசுத் தொகை'), rupees(w.netPayablePaise))}{line(L('Paid out, with dues taken off', 'வழங்கியது, கழித்த நிலுவையுடன்'), rupees(w.paidOutPaise), 'pos')}{line(L('Still to pay them', 'வழங்க வேண்டியது'), rupees(w.toPayPaise), 'total' + (w.toPayPaise ? ' neg' : ''))}</div></div>)}
    {!A.lock && <div className="pb-box pb-payout"><h3>{L(`If ${member.name} wins month ${A.month}`, `மாதம் ${A.month}-ஐ ${member.name} எடுத்தால்`)}</h3>
      <label>{L('Bid (₹ discount)', 'ஏலம் (₹ தள்ளுபடி)')}<input inputMode="decimal" value={bid} onChange={e => setBid(e.target.value)} placeholder={L('For example 80,000', 'எ.கா. 80,000')} /></label>
      {problem && <p className="neg" role="status">{problem}</p>}
      <div className="ar-lines">{line(L('Chit value', 'சீட்டு மதிப்பு'), rupees(g.group.valuePaise))}{line(L('Less the bid', 'ஏலம் கழித்து'), r.problem ? '—' : '−' + rupees(r.bidPaise), 'gold')}
        {line(L('Less dues in this group', 'இந்த குழுவின் நிலுவை கழித்து'), r.problem ? '—' : r.offPaise ? '−' + rupees(r.offPaise) : rupees(0), r.offPaise ? 'neg' : '')}</div>
      <div className="ar-net"><b>{L('They would receive', 'அவர் பெறுவது')}</b><strong>{r.problem ? '—' : rupees(r.netPaise)}</strong></div>
      {!r.problem && r.offPaise < g.shortPaise && <p className="neg">{L(`${rupees(g.shortPaise - r.offPaise)} of the dues would still be left to pay.`, `நிலுவையில் ${rupees(g.shortPaise - r.offPaise)} இன்னும் பாக்கி இருக்கும்.`)}</p>}
      <p className="sub">{L('For reference only; nothing is saved.', 'தகவலுக்கு மட்டும்; எதுவும் சேமிக்கப்படாது.')} {A.month === g.group.months && L('The last month can also be given without an auction, less commission and interest.', 'கடைசி மாதத்தை ஏலம் இல்லாமல் கமிஷன், வட்டி கழித்தும் வழங்கலாம்.')}</p></div>}
  </>;
}
