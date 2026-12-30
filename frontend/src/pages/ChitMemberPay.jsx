import React, { useEffect, useMemo, useState } from 'react';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { Link } from 'react-router-dom';
import MoreFold from '../chit/MoreFold.jsx';
import { TaskRow } from '../chit/TaskLists.jsx';
import DuesFigures from '../chit/DuesFigures.jsx';
import { statusText, owedCell, isFinalized } from '../chit/duesView.js';
import { groupDuesLink } from '../chit/groupDues.js';
import CollectionPerson, { ME, NotPaidForm, PaidSwitch, personBody, RemarkLine } from '../components/CollectionPerson.jsx';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { useDeleted } from '../chit/useDeleted.jsx';
import { linkedText } from '../chit/linked.js';
import MemberPicker from '../chit/MemberPicker.jsx';
import { passbookPath } from '../chit/passbook.js';
import { printReceipt } from '../chit/receipt.js';
import { paiseINR } from '../chit/shared.js';
import { ApplyLateFee, LateLine } from '../chit/LateFee.jsx';
import { feeTotal, splitText } from '../chit/lateFee.js';
import { PlanBadge, PlanLine, PlanTabs, QuickChips } from '../chit/PaymentPlan.jsx';
import { PLANS, short, spreads, unitsText } from '../chit/paymentPlan.js';
import WhatsAppStatement from '../chit/WhatsAppStatement.jsx';
import PassbookPrint from '../chit/PrintableMemberPassbook.jsx';
import { printTable, pdfTable } from '../chit/exportTable.js';
import { shortRows } from '../chit/waStatement.js';
import { dateText, phoneText, MODE_TEXT, localToday, collectionPath, reportPath } from '../chit/chitBook.js';
import { wonText, chitCards, lateOf, spreadChit, splitOverChits, chitPaise, chitAllocations, splitSummary, memberPayProblem, memberPayBody, walletLabel, duesTable, matchMember, suggestMembers, memberCollectPath } from '../chit/memberPay.js';

const MODE_TA = { cash: 'ரொக்கம்', upi: 'UPI', bank: 'வங்கி' };
const modeText = (L, m) => (MODE_TEXT[m] ? L(MODE_TEXT[m], MODE_TA[m]) : m);
// Same wording as walletLabel() in memberPay.js, with Tamil.
function walletText(L, w) {
  const at = o => (o ? `${o.groupName} · Month ${o.month}` : '');
  const atTa = o => (o ? `${o.groupName} · மாதம் ${o.month}` : '');
  if (w.kind === 'deposit') return L(`Kept from payment${w.receiptNo ? ' ' + w.receiptNo : ''}${w.mode ? ' · ' + (MODE_TEXT[w.mode] || w.mode) : ''}`, `செலுத்தியதிலிருந்து வைத்தது${w.receiptNo ? ' ' + w.receiptNo : ''}${w.mode ? ' · ' + modeText(L, w.mode) : ''}`);
  if (w.kind === 'move_in') return L(`Excess moved from ${w.other ? at(w.other) : 'a group'}`, `கூடுதல் தொகை மாற்றப்பட்டது: ${w.other ? atTa(w.other) : 'ஒரு குழு'}`);
  if (w.kind === 'apply') return L(`Used for ${w.other ? at(w.other) : 'a group'}`, `பயன்படுத்தியது: ${w.other ? atTa(w.other) : 'ஒரு குழு'}`);
  return walletLabel(w);
}
const tone = p => (p > 0 ? 'pos' : p < 0 ? 'neg' : 'sub');

// Collect from member: choose the person, see each of their chits (collected, due, pending), type the amount received and assign it to the chits (oldest unpaid
// month first, changeable); all of it goes to the chits, any extra as an advance (nothing is held with the member).
// canCollect: may record payments (Chit, or a collector's 'Chit: record collections'); canEdit: may also reverse them.
export function MemberCollect({ members, canEdit, canCollect = canEdit, toast, memberId, onPick, L = (en) => en, links = true }) {
  const people = members.filter(m => m.kind !== 'seat' && (m.groups || []).length);
  // Someone not on the list of people (a place the company took over, or a person in no group with an old amount) is opened from a link: found by id.
  const listed = people.find(m => m.id === memberId), [other, setOther] = useState(null), [otherError, setOtherError] = useState('');
  const chosen = listed || (other && other.id === memberId ? other : null);
  useEffect(() => {
    setOtherError('');
    if (!memberId || listed) return undefined;
    let on = true;
    api(`/chit/members/${memberId}/dues`).then(r => on && setOther(r.member)).catch(e => on && setOtherError(e.message));
    return () => { on = false; };
  }, [memberId, !listed]); // eslint-disable-line react-hooks/exhaustive-deps
  const [q, setQ] = useState(''), [dues, setDues] = useState(null);
  useEffect(() => { if (!chosen) api('/chit/dues').then(r => setDues(Object.fromEntries(r.rows.map(x => [x.memberId, x])))).catch(() => setDues({})); }, [chosen]);
  return (
    <div className="grid" style={{ gap: 14 }}>
      <div className="panel">
        {otherError && !chosen && <p className="neg" role="alert">{otherError}</p>}
        <MemberPicker members={people} value={chosen ? chosen.id : ''} onPick={onPick} onQuery={setQ} label={L('Member', 'உறுப்பினர்')} L={L} autoFocus={!chosen} suggestEmpty={false} />
        {!people.length && <p className="note">{L('Nobody is in a group yet.', 'இன்னும் யாரும் குழுவில் இல்லை.')}</p>}
        {chosen && <p className="note" style={{ marginTop: 8 }}><button type="button" className="btn sm" onClick={() => onPick('')}>{L('← All members', '← எல்லா உறுப்பினர்கள்')}</button></p>}
        {!chosen && people.length > 0 && <MemberList people={people} q={q} dues={dues} onPick={onPick} L={L} />}
      </div>
      {chosen && <MemberPay key={chosen.id} member={chosen} canEdit={canEdit} canCollect={canCollect} toast={toast} L={L} links={links} />}
    </div>
  );
}

// Everyone who can pay, under the member box, following what is typed there: name, phone, groups, what they are short and any old amount not in a chit. Tap to collect.
const SHOW_MEMBERS = 50;
// The tabs keep those with a daily, weekly or monthly plan in any of their groups; on Daily and Weekly those behind come first.
function MemberList({ people, q, dues, onPick, L }) {
  const [plan, setPlan] = useState('all'), plansOf = m => (((dues || {})[m.id] || {}).groups || []).filter(g => g.plan && !g.seatId), pays = (m, p) => plansOf(m).some(g => g.plan.paymentPlan === p);
  const owes = m => ((dues || {})[m.id] || {}).shortPaise || 0;   // those who owe come first, the most on top
  const missed = m => plansOf(m).reduce((t, g) => t + (g.plan.paymentPlan === plan ? g.plan.catchUpPaise : 0), 0);
  const counts = dues && Object.fromEntries([['all', people.length], ...PLANS.map(p => [p, people.filter(m => pays(m, p)).length])]);
  const found = suggestMembers(plan === 'all' ? people : people.filter(m => pays(m, plan)), q, people.length), list = plan === 'daily' || plan === 'weekly' ? [...found].sort((a, b) => missed(b) - missed(a)) : !q && dues ? [...found].sort((a, b) => owes(b) - owes(a)) : found, shown = list.slice(0, SHOW_MEMBERS);
  const tabs = <PlanTabs L={L} value={plan} counts={counts} onPick={setPlan} />;
  if (!list.length) return <div style={{ marginTop: 12 }}>{tabs}<p className="note" style={{ marginTop: 10 }}>{!q ? L('No member pays this way.', 'இப்படிச் செலுத்தும் உறுப்பினர் இல்லை.') : L(`No member matches “${q}”.`, `“${q}” என்ற உறுப்பினர் இல்லை.`)}</p></div>;
  return (
    <div style={{ marginTop: 12 }}>
      {tabs}
      <p className="sub" style={{ margin: '10px 0 4px' }}>{q ? L(`${list.length} of ${people.length} members match`, `${people.length} உறுப்பினர்களில் ${list.length} பொருந்துகின்றனர்`) : L(`${list.length} member${list.length === 1 ? '' : 's'}`, `${list.length} உறுப்பினர்கள்`)}{list.length > SHOW_MEMBERS ? L(` · showing the first ${SHOW_MEMBERS}; type to narrow`, ` · முதல் ${SHOW_MEMBERS} மட்டும்; தேட டைப் செய்யுங்கள்`) : ''}</p>
      <ul className="task-list">{shown.map(m => { const d = dues && dues[m.id], plans = plansOf(m).filter(g => spreads(g.plan));
        return <TaskRow key={m.id} title={m.name} tone={d && d.shortPaise ? 'neg' : 'pos'} status={!dues ? '…' : d && d.shortPaise ? short(d.shortPaise) : L('No dues', 'நிலுவை இல்லை')}
          sub={<>{phoneText(m.phone)} · {(m.groups || []).map(g => g.name).join(', ')}{d && d.overdueMonths > 0 && <> · {L(`${d.overdueMonths} month${d.overdueMonths === 1 ? '' : 's'} short`, `${d.overdueMonths} மாத பாக்கி`)}</>}
            {plans.map(g => <span key={g.id} style={{ display: 'block' }}>{g.name} <PlanBadge L={L} plan={g.plan.paymentPlan} />{g.plan.catchUpPaise > 0 && <b className="neg pp-early"> {L(`${short(g.plan.catchUpPaise)} due up to today (${unitsText(g.plan, g.plan.behind)})`, `இன்று வரை ${short(g.plan.catchUpPaise)} பாக்கி (${unitsText(g.plan, g.plan.behind, L)})`)}</b>}</span>)}
            {d && d.walletPaise > 0 && <span className="pos" style={{ display: 'block' }}>{L('old amount', 'பழைய தொகை')} {short(d.walletPaise)}</span>}</>}>
          <button type="button" className={'btn sm' + (d && !d.shortPaise ? '' : ' pri collect')} onClick={() => onPick(m.id)}>{L('Collect', 'வசூல் செய்')}</button></TaskRow>; })}</ul>
    </div>
  );
}

function MemberPay({ member, canEdit, canCollect = canEdit, toast, L, links = true }) {
  const [d, setD] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [saved, setSaved] = useState(null);
  const blank = () => ({ amount: '', useExcess: '', mode: 'cash', date: localToday(), note: '' });
  const [f, setF] = useState(blank), [typed, setTyped] = useState({}), [manual, setManual] = useState(false), [applyFee, setApplyFee] = useState(true), [first, setFirst] = useState({}), [who, setWho] = useState(ME), [notPaid, setNotPaid] = useState(false);
  useEffect(() => { api(`/chit/members/${member.id}/dues`).then(setD).catch(e => setError(e.message)); }, [member.id]);
  const cards = useMemo(() => (d ? chitCards(d) : []), [d]);
  const { paise, bad } = chitPaise(cards, typed), { allocations, over } = chitAllocations(cards, paise, first, f.date);
  const s = splitSummary(f, paise), wallet = d ? d.wallet.balancePaise : 0;
  const problem = d ? memberPayProblem(f, s, wallet, bad, over, L) : '';
  const late = problem ? [] : lateOf(cards, allocations, s.excessPaise, f.date), feePaise = applyFee ? feeTotal(late) : 0;
  const fill = (ff = f) => { const t = splitSummary(ff, {}); const { byChit } = splitOverChits(cards, t.cashPaise + t.excessPaise, ff.date); setTyped(Object.fromEntries(Object.entries(byChit).map(([k, p]) => [k, String(p / 100)]))); setManual(false); };
  const setField = k => e => { const ff = { ...f, [k]: e.target.value }; setF(ff); if (!manual && k === 'amount') fill(ff); };
  // An old amount held outside the chits (from before): put it in the chits, as much as they have left to pay, together with anything received now.
  const oldRoom = Math.max(0, wallet - splitOverChits(cards, wallet + s.cashPaise, f.date).leftPaise);
  const putOld = p => { const ff = { ...f, useExcess: p ? String(p / 100) : '' }; setF(ff); fill(ff); };
  // A quick amount for one chit: into the month being collected, or oldest first (carry); the amount received follows the chits.
  const quick = (c, x) => { const t = { ...typed, [c.groupId]: String(x.paise / 100) }, sum = Object.values(chitPaise(cards, t).paise).reduce((a, p) => a + p, 0); setTyped(t); setFirst(v => ({ ...v, [c.groupId]: x.carry ? '' : String(c.plan.month) })); setManual(true); setF(v => ({ ...v, amount: String(Math.max(0, sum - s.excessPaise) / 100) })); };
  const save = async e => {
    e.preventDefault();
    if (problem || busy) return;
    // A month whose auction date has come is paid only on purpose: money collected now is for the month being collected.
    const late = allocations.filter(a => a.late);
    if (late.length && !window.confirm(L(`${late.map(a => `${a.name} month ${a.month} (${paiseINR(a.paise)})`).join(', ')}: the auction of ${late.length === 1 ? 'that month' : 'those months'} is already done. Money collected now normally goes to the next month.\n\nPut it in ${late.length === 1 ? 'that month' : 'those months'} on purpose, to clear the shortage?`,
      `${late.map(a => `${a.name} மாதம் ${a.month} (${paiseINR(a.paise)})`).join(', ')}: அந்த மாத ஏலம் முடிந்துவிட்டது. இப்போது வசூலிக்கும் பணம் வழக்கமாக அடுத்த மாதத்துக்குச் செல்லும்.\n\nபாக்கியை அடைக்க வேண்டுமென்றே அங்கே வைக்கவா?`))) return;
    setBusy(true); setError('');
    try {
      const r = await api(`/chit/members/${member.id}/collect`, 'POST', { ...memberPayBody(f, allocations), lateFee: String(feePaise / 100), ...personBody(who) });
      setD(r); setSaved(r.saved); setF(blank()); setTyped({}); setFirst({}); setManual(false); setApplyFee(true); setWho(ME);
      const all = r.saved.amountPaise + r.saved.excessUsedPaise + (r.saved.lateFeePaise || 0);
      toast?.(L(`Saved ${paiseINR(all)} for ${member.name}`, `${member.name}-க்கு ${paiseINR(all)} சேமிக்கப்பட்டது`));
    } catch (err) { setError(err.message); }
    setBusy(false);
  };
  const remark = async b => {
    setBusy(true); setError('');
    try { await api(`/chit/members/${member.id}/remarks`, 'POST', b); setD(await api(`/chit/members/${member.id}/dues`)); setNotPaid(false); setWho(ME); setSaved(null); toast?.(L('Remark saved', 'குறிப்பு சேமிக்கப்பட்டது')); } catch (err) { setError(err.message); }
    setBusy(false);
  };
  const receipt = async path => { try { printReceipt(await api(path)); } catch (err) { setError(err.message); } };
  const [rev, setRev] = useState(null), [reason, setReason] = useState('');
  const held = useDeleted(d ? d.wallet.entries : [], L), [linked, setLinked] = useState(null);
  const startReverse = w => { setRev(w.id); setReason(''); setLinked(null); if (w.linkId) api(`/chit/wallet/${w.id}/linked`).then(x => setLinked({ id: w.id, text: linkedText(x, L) })).catch(() => setLinked(null)); };
  const reverse = async w => { setBusy(true); try { setD(await api(`/chit/wallet/${w.id}/reverse`, 'POST', { reason: reason.trim() })); setRev(null); toast?.(L('Reversed', 'திரும்பப் பெறப்பட்டது')); } catch (err) { setError(err.message); } setBusy(false); };
  if (error && !d) return <div className="alert" role="alert">{error}</div>;
  if (!d) return <div className="panel"><p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p></div>;
  const T = d.totals;
  return (
    <div className="panel">
      <div className="head"><h3>{member.name} <span className="sub">· {phoneText(member.phone)}</span></h3><span className="row" style={{ gap: 14, padding: 0 }}><Link to={passbookPath(member.id)}>{L('Passbook', 'பாஸ்புக்')}</Link>{links && <Link to={reportPath('member', member.id)}>{L('Member report', 'உறுப்பினர் அறிக்கை')}</Link>}</span></div>
      <Tiles>
        <Tile label={L('To pay now', 'இப்போது செலுத்த வேண்டியது')} value={short(T.grossOverduePaise)} className={T.grossOverduePaise ? 'neg' : 'pos'} />
        <Tile label={L('Paid so far', 'இதுவரை செலுத்தியது')} value={short(T.allocatedPaise)} />
        {T.advanceBalancePaise > 0 && <Tile label={L('Paid ahead', 'முன்பணம்')} value={short(T.advanceBalancePaise)} className="pos" />}
      </Tiles>
      <details className="help"><summary>{L('How these figures are worked out', 'இந்த கணக்கு எப்படி வந்தது')}</summary><DuesFigures f={T} L={L} /></details>
      {saved && <div className="row" style={{ background: 'var(--good-soft)', padding: '8px 12px', borderRadius: 8, margin: '6px 0' }}>
        <span>{L('Saved', 'சேமிக்கப்பட்டது')}{saved.receiptNo ? <> · {L('receipt', 'ரசீது')} <b>{saved.receiptNo}</b></> : null}{saved.lateFeePaise > 0 && <> · {splitText(saved.amountPaise, saved.lateFeePaise, L)}</>}</span>
        {saved.receiptNo && <button type="button" className="btn sm pri" onClick={() => receipt(`/chit/collections/${saved.linkId}/receipt`)}>{L('Print receipt', 'ரசீது அச்சிடு')}</button>}
        <button type="button" className="btn sm" onClick={() => setSaved(null)}>{L('Close', 'மூடு')}</button></div>}
      {error && <p className="neg" role="alert">{error}</p>}
      {(d.remarks || []).length > 0 && <div style={{ margin: '4px 0 12px' }}><RemarkLine L={L} r={d.remarks[0]} dateText={dateText} />{d.remarks.length > 1 && <details><summary className="sub" style={{ cursor: 'pointer' }}>{L('Earlier remarks', 'முந்தைய குறிப்புகள்')}</summary>{d.remarks.slice(1).map(r => <RemarkLine key={r.id} L={L} r={r} dateText={dateText} />)}</details>}</div>}
      {canCollect && <PaidSwitch L={L} notPaid={notPaid} onChange={setNotPaid} />}
      {canCollect && notPaid ? <NotPaidForm L={L} who={who} onWho={setWho} busy={busy} today={d.today} onSave={remark} /> : canCollect ? <form onSubmit={save}>
        <div className="bid-grid">
          <label>{L('Amount received (₹)', 'பெற்ற தொகை (₹)')}<input autoFocus inputMode="decimal" value={f.amount} onChange={setField('amount')} placeholder={L('For example 15,000', 'எ.கா. 15,000')} /></label>
          <label>{L('Paid by', 'செலுத்திய முறை')}<select value={f.mode} onChange={setField('mode')}>{d.modes.map(m => <option key={m} value={m}>{modeText(L, m)}</option>)}</select></label>
          {canEdit && <label>{L('Date', 'தேதி')}<input type="date" value={f.date} max={localToday()} onChange={setField('date')} /></label>}
          <label>{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={f.note} maxLength="200" onChange={setField('note')} /></label>
          <CollectionPerson L={L} value={who} onChange={setWho} />
        </div>
        {wallet > 0 && <div className="row" style={{ background: 'var(--sunk)', padding: '8px 12px', borderRadius: 8, marginTop: 10 }}>
          <span>{L(`Old amount ${paiseINR(wallet)} is not in any chit.`, `பழைய தொகை ${paiseINR(wallet)} எந்த சீட்டிலும் இல்லை.`)}{!oldRoom && !s.excessPaise && <> {L('The chits have nothing left to pay.', 'சீட்டுகளில் செலுத்த எதுவும் பாக்கி இல்லை.')}</>}</span>
          {s.excessPaise > 0 ? <button type="button" className="btn sm" onClick={() => putOld(0)}>{L('Leave it out', 'சேர்க்க வேண்டாம்')}</button>
            : oldRoom > 0 && <button type="button" className="btn sm pri" onClick={() => putOld(oldRoom)}>{L(`Put ${paiseINR(oldRoom)} in the chits`, `${paiseINR(oldRoom)}-ஐ சீட்டுகளில் சேர்`)}</button>}</div>}
        {T.shortPaise > 0 && <div className="row" style={{ marginTop: 10 }}><button type="button" className="btn sm" onClick={() => setField('amount')({ target: { value: String(T.shortPaise / 100) } })}>{L(`Fill the full dues ${paiseINR(T.shortPaise)}`, `முழு நிலுவையையும் நிரப்பு ${paiseINR(T.shortPaise)}`)}</button></div>}
        <div className="head" style={{ marginTop: 14 }}><b>{L('Assign to the chits', 'சீட்டுகளுக்கு ஒதுக்கு')}</b><button type="button" className="btn sm" onClick={() => fill()}>{L('Split oldest first', 'பழையதிலிருந்து பிரி')}</button></div>
        <ChitList cards={cards} date={f.date} canEdit links={links} typed={typed} paise={paise} first={first} onQuick={quick} onFirst={(id, v) => setFirst(t => ({ ...t, [id]: v }))} onType={(id, v) => { setTyped(t => ({ ...t, [id]: v })); setManual(true); }} member={member} L={L} />
        <p className="note" style={{ marginTop: 8 }}>
          {L('Received', 'பெற்றது')} {paiseINR(s.cashPaise)}{s.excessPaise ? <> + {L('old amount', 'பழைய தொகை')} {paiseINR(s.excessPaise)}</> : null} · {L('to the chits', 'சீட்டுகளுக்கு')} {paiseINR(s.allocatedPaise)}
          {s.overPaise > 0 && <b className="neg"> · {L(`${paiseINR(s.overPaise)} more than received`, `பெற்றதை விட ${paiseINR(s.overPaise)} அதிகம்`)}</b>}
        </p>
        {problem && (f.amount || f.useExcess) && <p className="note">{problem}</p>}
        <ApplyLateFee L={L} late={late} on={applyFee} onChange={setApplyFee} paise={s.cashPaise} />
        <div className="row"><button className="btn pri collect" disabled={!!problem || busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L(`Save ${paiseINR(s.cashPaise + s.excessPaise + feePaise)}`, `சேமி ${paiseINR(s.cashPaise + s.excessPaise + feePaise)}`)}</button></div>
      </form> : <><p className="note">{L('You can see dues, but recording payments needs the Chit permission.', 'நிலுவையை பார்க்கலாம், ஆனால் பணம் பதிவு செய்ய சீட்டு அனுமதி வேண்டும்.')}</p><ChitList cards={cards} member={member} L={L} links={links} /></>}
      <Tiles>
        <Tile label={L('Months short', 'நிலுவை மாதங்கள்')} value={T.overdueMonths} />
      </Tiles>
      <AuctionsTaken L={L} list={d.auctionsTaken || []} cards={cards} today={d.today} />
      {d.wallet.entries.length > 0 && <>
      <div className="head" style={{ marginTop: 18 }}><h3>{L(`Old amount not in any chit: ${paiseINR(wallet)}`, `எந்த சீட்டிலும் இல்லாத பழைய தொகை: ${paiseINR(wallet)}`)}</h3>{held.toggle}</div>
      <table><tbody>{[...held.shown].reverse().map(w => <tr key={w.id} style={w.status === 'reversed' ? { opacity: 0.55 } : undefined}>
          <td className="l" style={{ whiteSpace: 'normal' }}><span className="sub">{dateText(w.date)}</span><br />{walletText(L, w)}{w.note ? <span className="sub"> · {w.note}</span> : null}{w.status === 'reversed' ? <span className="sub"> · {L('reversed', 'திரும்பப் பெறப்பட்டது')}: {w.reverseReason}</span> : null}
          <div className="row" style={{ gap: 6, marginTop: 4 }}>{w.receiptNo && <button type="button" className="btn sm" onClick={() => receipt(`/chit/wallet/${w.id}/receipt`)}>{L('Receipt', 'ரசீது')} {w.receiptNo}</button>} {canEdit && w.status === 'held' && (rev === w.id
            ? <span className="row" style={{ gap: 6 }}><input aria-label={L('Reason', 'காரணம்')} value={reason} placeholder={L('Why? (5+ letters)', 'ஏன்? (5+ எழுத்துகள்)')} onChange={x => setReason(x.target.value)} style={{ width: '10em' }} /><button type="button" className="btn sm" disabled={busy || reason.trim().length < 5} onClick={() => reverse(w)}>{L('Reverse', 'திரும்பப் பெறு')}</button><button type="button" className="btn sm" onClick={() => setRev(null)}>{L('No', 'வேண்டாம்')}</button></span>
            : <button type="button" className="btn sm" onClick={() => startReverse(w)}>{L('Reverse', 'திரும்பப் பெறு')}</button>)}</div>
          {rev === w.id && linked && linked.id === w.id && linked.text && <p className="neg" style={{ margin: '6px 0 0' }}>{linked.text}</p>}</td>
          <td className={tone(w.amountPaise)}>{w.amountPaise < 0 ? '−' + paiseINR(-w.amountPaise) : paiseINR(w.amountPaise)}</td></tr>)}</tbody></table>
      <p className="note">{L('Reversing an entry reverses the whole payment it came from, in every group.', 'ஒரு பதிவை திரும்பப் பெற்றால், அது வந்த முழு பணமும் எல்லா குழுக்களிலும் திரும்பப் பெறப்படும்.')}</p></>}
    </div>
  );
}

// The member's chits, one card each: running ones first (most pending first), finished and paid-up ones folded away.
function ChitList({ cards, canEdit = false, typed = {}, paise = {}, first = {}, onFirst, onQuick, onType, member, L, links = true, date = '' }) {
  if (!cards.length) return <p className="note">{L(`${member.name} is not in any chit group.`, `${member.name} எந்த சீட்டு குழுவிலும் இல்லை.`)}</p>;
  const now = cards.filter(c => c.running || c.pendingPaise > 0), done = cards.filter(c => !c.running && !c.pendingPaise);
  const card = c => <ChitCard key={c.groupId} c={c} date={date} canEdit={canEdit} links={links} value={typed[c.groupId] ?? ''} paise={paise[c.groupId] || 0} first={first[c.groupId] || ''} onQuick={x => onQuick(c, x)} onFirst={v => onFirst(c.groupId, v)} onType={v => onType(c.groupId, v)} L={L} />;
  return <>
    {now.map(card)}
    {done.length > 0 && <details style={{ marginTop: 8 }}><summary className="sub" style={{ cursor: 'pointer' }}>{L(`Finished and paid up (${done.length})`, `முடிந்தது மற்றும் முழுவதும் செலுத்தியது (${done.length})`)}</summary>{done.map(card)}</details>}
  </>;
}

const Stat = ({ label, value, className = '' }) => <div><div className="sub" style={{ fontSize: 12 }}>{label}</div><b className={className}>{value}</b></div>;
function ChitCard({ c, canEdit, value, paise, first = '', onFirst, onQuick, onType, L, links = true, date = '' }) {
  const spread = paise ? spreadChit(c, paise, first, date) : null;
  return (
    <div className="panel" style={{ margin: '8px 0', padding: 12, background: 'var(--sunk)' }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}><b style={{ fontSize: 16 }}>{c.name}</b> <PlanBadge L={L} plan={c.plan.paymentPlan} /> <span className="sub">· {c.number}</span>
          <div className="sub">{paiseINR(c.valuePaise)} · {L(`${c.months} months`, `${c.months} மாதங்கள்`)} · {c.running ? L(`month ${Math.max(1, c.monthsDue)} of ${c.months}`, `மாதம் ${Math.max(1, c.monthsDue)} / ${c.months}`) : L('all months over', 'எல்லா மாதங்களும் முடிந்தது')}</div></div>
        {canEdit && <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--muted)' }}>{L('Pay to this chit (₹)', 'இந்த சீட்டுக்கு செலுத்து (₹)')}
          <input aria-label={L(`Pay to ${c.name}`, `${c.name}-க்கு செலுத்து`)} inputMode="decimal" style={{ width: '9em', fontSize: 15, textTransform: 'none', color: 'var(--ink)' }} value={value} placeholder="0" onChange={e => onType(e.target.value)} />
          </label>}
        {canEdit && c.open.length > 0 && <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--muted)', minWidth: '15em' }}>{L('Pay for month', 'எந்த மாதத்திற்கு செலுத்த')}
          <select aria-label={L(`Month to pay first in ${c.name}`, `${c.name}-இல் முதலில் செலுத்தும் மாதம்`)} value={first} onChange={e => onFirst(e.target.value)} style={{ fontSize: 14, textTransform: 'none', color: 'var(--ink)' }}>
            <option value="">{L('Oldest unpaid month first', 'பழைய நிலுவை மாதம் முதலில்')}</option>
            {c.open.map(m => <option key={m.month} value={m.month}>{L('Month', 'மாதம்')} {m.month} · {dateText(m.date)} · {paiseINR(m.openPaise)}{m.isDue ? '' : ` · ${L('not due yet', 'தவணை வரவில்லை')}`}</option>)}</select></label>}
      </div>
      <PlanLine L={L} plan={c.plan} />
      {canEdit && <QuickChips L={L} plan={c.plan} paise={paise} onPick={onQuick} />}
      <p style={{ margin: '8px 0 0' }}>{c.grossOverduePaise > 0 ? <b className="neg">{L('To pay now', 'இப்போது செலுத்த வேண்டியது')} {short(c.grossOverduePaise)}</b> : <b className="pos">{L('No dues', 'நிலுவை இல்லை')}</b>}{c.advanceBalancePaise > 0 && <span className="pos"> · {L('Paid ahead', 'முன்பணம்')} {short(c.advanceBalancePaise)}</span>}</p>
      {c.overdueMonths > 0 && <div className="sub">{L(`${c.overdueMonths} month${c.overdueMonths === 1 ? '' : 's'} overdue`, `${c.overdueMonths} மாதம் தாமதம்`)}</div>}
      {c.lateMonths.filter(x => c.open.some(m => m.month === x.month)).map(x => <div key={x.month} style={{ marginTop: 2 }}><LateLine L={L} x={x} days={c.extraGraceDays} note={c.graceNote} date={date || localToday()} month /></div>)}
      {spread && spread.parts.length > 0 && <p className="note" style={{ margin: '8px 0 0' }}>{L('This pays', 'இது செலுத்துவது')}: {spread.parts.map(x => `${L('Month', 'மாதம்')} ${x.month} ${paiseINR(x.paise)}`).join(' · ')}{spread.advancePaise > 0 && L(` (${paiseINR(spread.advancePaise)} of it is an advance)`, ` (இதில் ${paiseINR(spread.advancePaise)} முன்பணம்)`)}
        {spread.overPaise > 0 && <b className="neg"> · {L(`${paiseINR(spread.overPaise)} more than all its months`, `எல்லா மாதங்களை விட ${paiseINR(spread.overPaise)} அதிகம்`)}</b>}</p>}
      <details style={{ marginTop: 6 }}><summary className="sub" style={{ cursor: 'pointer' }}>{L('Month by month', 'மாதம் வாரியாக')}</summary>
        <DuesFigures f={c} L={L} min={130} />
        <table style={{ marginTop: 4 }}><thead><tr><th className="l">{L('Month', 'மாதம்')}</th><th>{L('Owed / Estimated Share', 'நிலுவை / மதிப்பிட்ட பங்கு')}</th><th>{L('Paid', 'செலுத்தியது')}</th><th>{L('Overdue / Advance', 'தாமதம் / முன்பணம்')}</th></tr></thead>
          <tbody>{c.monthRows.map(m => <tr key={m.month} style={isFinalized(m) ? undefined : { opacity: 0.8 }}><td className="l">{L('Month', 'மாதம்')} {m.month} <span className="sub">· {dateText(m.date)}{isFinalized(m) ? '' : ` · ${statusText(L, m.status)}`}</span></td>
            <td style={isFinalized(m) ? undefined : { fontStyle: 'italic' }}>{owedCell(L, m)}</td><td>{paiseINR(m.paidPaise)}{(m.late || {}).chargedPaise > 0 && <div className="sub">{L(`+ late fee ${paiseINR(m.late.chargedPaise)}`, `+ தாமதக் கட்டணம் ${paiseINR(m.late.chargedPaise)}`)}</div>}</td>
            <td className={m.shortPaise ? 'neg' : m.advancePaise ? 'pos' : 'sub'}>{m.shortPaise ? paiseINR(m.shortPaise) : m.advancePaise ? `${L('Advance', 'முன்பணம்')} ${paiseINR(m.advancePaise)}` : isFinalized(m) ? L('Paid', 'செலுத்தியது') : '—'}</td></tr>)}</tbody></table>
        {links && <Link to={collectionPath(c.groupId)}>{L("Open this group's collection", 'இந்த குழுவின் வசூலை திற')}</Link>}
      </details>
    </div>
  );
}

// Dues and shortage: every member with what they still owe for months already due, what they paid ahead, and any old amount not in a chit; the most short first.
export function ChitDues({ onCollect, L = (en) => en, links = true, business = '', refInterest = '' }) {   // refInterest: the address of the internal interest report, for managers only
  const [wa, setWa] = useState(null);   // the WhatsApp window: { memberId } or {} for the whole list
  const [paper, setPaper] = useState(null);   // the A4 statements: { people, list? }
  const [r, setR] = useState(null), [error, setError] = useState(''), [q, setQ] = useState(''), [onlyShort, setOnlyShort] = useState(true), [open, setOpen] = useState('');   // open: the member whose months are shown
  useEffect(() => { api('/chit/dues').then(setR).catch(e => setError(e.message)); }, []);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!r) return <div className="panel"><p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p></div>;
  const rows = r.rows.filter(x => !x.isCompany && x.kind !== 'seat' && (!onlyShort || x.shortPaise > 0) && matchMember(x, q)), T = r.totals, old = r.oldAmounts || [], oldPaise = old.reduce((t, x) => t + x.paise, 0);   // the company's own member and its seats are not members' dues
  return (
    <div className="grid" style={{ gap: 14 }}>
      {wa && <WhatsAppStatement L={L} business={business} dues={{ ...r, rows }} memberId={wa.memberId} onClose={() => setWa(null)} />}
      {paper && <PassbookPrint L={L} business={business} onlyDues={onlyShort} {...paper} onClose={() => setPaper(null)} />}
      <Tiles>
        <Tile label={L('Total Member Shortage', 'உறுப்பினர்கள் மொத்த பாக்கி')} value={short(T.shortPaise)} className={T.shortPaise ? 'neg' : 'pos'} />
        <Tile label={L('Members to pay', 'செலுத்த வேண்டிய உறுப்பினர்கள்')} value={T.members} />
        <Tile label={L('Months unpaid', 'செலுத்தாத மாதங்கள்')} value={T.overdueMonths} />
        {T.advanceBalancePaise > 0 && <Tile label={L('Paid ahead', 'முன்பணம்')} value={short(T.advanceBalancePaise)} className="pos" />}
      </Tiles>
      <div className="panel">
      <div className="toolbar-end" style={{ flexWrap: 'wrap', gap: 6 }}>{refInterest && <><Link className="btn sm quiet" to={refInterest} title={L('Internal only, not collected', 'உள் பயன்பாடு மட்டும், வசூலிக்கப்படாது')}>{L('View Ref. Interest', 'குறிப்பு வட்டி')}</Link> </>}<button type="button" className="btn sm" disabled={!shortRows(rows).length} onClick={() => setWa({})}>{L('Copy list (WhatsApp)', 'பட்டியலை நகலெடு (WhatsApp)')}</button> <ExportBar make={() => duesTable(r, rows)} L={L} print={t => setPaper({ people: rows, list: () => printTable(t) })} pdf={t => setPaper({ people: rows, list: () => pdfTable(t) })} /></div>
      {oldPaise > 0 && <div className="note" style={{ margin: '8px 0' }}><b>{L(`Old amounts not in any chit: ${paiseINR(oldPaise)}.`, `எந்த சீட்டிலும் இல்லாத பழைய தொகைகள்: ${paiseINR(oldPaise)}.`)}</b> {L('Open the member to put it in a chit:', 'சீட்டில் சேர்க்க உறுப்பினரைத் திறக்கவும்:')}
        <div className="row" style={{ gap: 6, marginTop: 6 }}>{old.map(x => <button type="button" key={x.memberId} className="btn sm" onClick={() => onCollect(x.memberId)}>{x.name} · {paiseINR(x.paise)}</button>)}</div></div>}
      <div className="row" style={{ margin: '6px 0' }}>
        <input aria-label={L('Search', 'தேடு')} value={q} onChange={e => setQ(e.target.value)} placeholder={L('Name or phone', 'பெயர் அல்லது போன்')} style={{ maxWidth: 260 }} />
        <span className="row" style={{ gap: 6 }}><input id="only-short" type="checkbox" checked={onlyShort} onChange={e => setOnlyShort(e.target.checked)} /><label htmlFor="only-short" style={{ margin: 0, textTransform: 'none' }}>{L('Only members who are short', 'நிலுவை உள்ள உறுப்பினர்கள் மட்டும்')}</label></span>
      </div>
      {!rows.length ? <p className="note">{onlyShort ? L('Nobody is short.', 'யாருக்கும் நிலுவை இல்லை.') : L('No member found.', 'உறுப்பினர் கிடைக்கவில்லை.')}</p> : <ul className="task-list">{rows.map(x => { const on = open === x.memberId;
        return <React.Fragment key={x.memberId}>
          <TaskRow title={x.name} tone={x.shortPaise ? 'neg' : 'pos'} status={<>{x.shortPaise ? short(x.shortPaise) : L('No dues', 'நிலுவை இல்லை')}{x.lateFeePaise > 0 && <small className="neg">{L(`+ late fee ${short(x.lateFeePaise)}`, `+ தாமதக் கட்டணம் ${short(x.lateFeePaise)}`)}</small>}</>}
            sub={<>{phoneText(x.phone)} · {x.groups.map(g => g.name).join(', ')}{x.overdueMonths > 0 && <> · {L(`${x.overdueMonths} month${x.overdueMonths === 1 ? '' : 's'} short`, `${x.overdueMonths} மாத பாக்கி`)}</>}
              {x.advanceBalancePaise > 0 && <span style={{ display: 'block' }}>{L('Paid ahead', 'முன்பணம்')} {short(x.advanceBalancePaise)} · {L('left after it', 'கழித்தபின்')} {short(x.netOutstandingPaise)}</span>}{x.walletPaise > 0 && <span className="pos" style={{ display: 'block' }}>{L('old amount not in any chit', 'எந்த சீட்டிலும் இல்லாத பழைய தொகை')} {short(x.walletPaise)}</span>}</>}>
            <button type="button" className="btn sm" aria-expanded={on} aria-label={L(`Months of ${x.name}`, `${x.name}: மாதங்கள்`)} onClick={() => setOpen(on ? '' : x.memberId)}>{L('Months', 'மாதங்கள்')} {on ? '▴' : '▾'}</button>
            {x.shortPaise > 0 && <button type="button" className="btn sm" onClick={() => setWa({ memberId: x.memberId })}>WhatsApp</button>}
            <button type="button" className="btn sm pri collect" onClick={() => onCollect(x.memberId)}>{L('Collect', 'வசூல் செய்')}</button></TaskRow>
          {on && <li className="task-open"><div className="open-panel">
            {x.groups.map(g => <div key={g.id + (g.seatId || '')} className="sub">{links ? <Link to={groupDuesLink(g.id)}>{g.name}</Link> : g.name}{g.seatId && <span className="sub"> · {L(`place of ${g.placeOf || 'a member who left'} (company seat)`, `${g.placeOf || ''} இடம் (நிறுவன இடம்)`)}</span>}{g.auctionPendingMonths > 0 && <span className="sub"> · {L('Auction Pending', 'ஏலம் பதிவாகவில்லை')}</span>}{g.shortPaise ? <span className="neg"> · {paiseINR(g.shortPaise)} ({L(`${g.overdueMonths} month${g.overdueMonths === 1 ? '' : 's'}`, `${g.overdueMonths} மாதம்`)})</span> : L(' · paid up', ' · முழுவதும் செலுத்தியது')}
              {g.won && <span className={g.won.length ? 'pos' : 'sub'} style={{ fontWeight: 400 }}> · {wonText(g.won, L)}</span>}
              {g.seatId && g.shortPaise > 0 && <div><button type="button" className="btn sm" style={{ margin: '4px 0' }} onClick={() => onCollect(g.seatId)}>{L(`Collect for ${g.placeOf || 'this'} place`, `${g.placeOf || ''} இடத்துக்கு வசூல்`)}</button></div>}
              {(g.pending || []).length > 0 && <div className="sub" style={{ paddingLeft: 12 }}>{g.pending.map(m => <div key={m.month}>{L(`Month ${m.month}`, `மாதம் ${m.month}`)}{m.date ? ` · ${dateText(m.date)}` : ''} · {L('due', 'தவணை')} {paiseINR(m.duePaise)} · {L('paid', 'செலுத்தியது')} {paiseINR(m.paidPaise)} · <span className="neg">{L('short', 'நிலுவை')} {paiseINR(m.pendingPaise)}</span>{m.dueDate && <> · <LateLine L={L} x={{ ...m, feePaise: m.lateFeePaise, chargedPaise: 0 }} days={g.extraGraceDays} note={g.graceNote} date={r.today} /></>}</div>)}</div>}</div>)}
            <button type="button" className="btn sm" style={{ marginTop: 8 }} aria-label={L(`Print the passbook of ${x.name}`, `${x.name}: பாஸ்புக் அச்சிடு`)} onClick={() => setPaper({ people: [x] })}>{L('Print passbook', 'பாஸ்புக் அச்சிடு')}</button></div></li>}
        </React.Fragment>; })}</ul>}
      {rows.length > 0 && <p className="ch-total"><span>{L(`Total · ${rows.length} member${rows.length === 1 ? '' : 's'}`, `மொத்தம் · ${rows.length} உறுப்பினர்`)}</span><b>{short(rows.reduce((t, x) => t + x.shortPaise, 0))}</b></p>}
      <MoreFold title={L('How these figures are worked out', 'இந்த கணக்கு எப்படி வந்தது')}>
      <p className="note">{L(`As of ${dateText(r.today)}. Only finalized months (auction recorded) are counted. A month whose auction date has passed but is not recorded is Auction Pending, and a month whose date has not come is Not Due Yet: their Estimated Share is shown apart and is in no total. Gross overdue is what is unpaid of finalized months; an advance pays an earlier short month of the same group on its own; what remains of it is shown apart (net = gross overdue − advance).`, `${dateText(r.today)} நிலவரப்படி. ஏலம் பதிவான மாதங்கள் மட்டுமே கணக்கில். ஏல தேதி கடந்தும் பதிவாகாத மாதம் ''ஏலம் பதிவாகவில்லை'', தேதி வராத மாதம் ''இன்னும் தவணை வரவில்லை'': அவற்றின் மதிப்பிட்ட பங்கு தனியாகக் காட்டப்படும்.`)}</p>
      <DuesFigures f={T} L={L} />
      {r.company && r.company.members > 0 && <p className="sub">{L(`The company's own member and the places it took over are not listed and not in these totals (the company's months unpaid: ${paiseINR(r.company.shortPaise)}).`, `நிறுவனத்தின் சொந்த உறுப்பினர் மற்றும் அது எடுத்த இடங்கள் இங்கு இல்லை (நிறுவனத்தின் நிலுவை: ${paiseINR(r.company.shortPaise)}).`)}</p>}
      </MoreFold>
    </div>
    </div>
  );
}

export { memberCollectPath };

// The auctions this member has taken: group, month, date, auction amount, net payable, payout paid and what is still to pay (GET /chit/members/:id/dues → auctionsTaken).
// The groups where the member has not taken an auction are listed after, with the month the group is in and its next auction date.
function AuctionsTaken({ L, list, cards = [], today = '' }) {
  const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  const taken = new Set(list.map(a => a.groupId)), notTaken = cards.filter(c => !taken.has(c.groupId));
  if (!list.length && !notTaken.length) return null;
  const sum = k => list.reduce((t, a) => t + (a[k] || 0), 0);
  const nextOf = c => (c.monthRows || []).find(m => m.date && m.status !== 'finalized');   // the first month whose auction is not held yet (its date may have passed)
  return (
    <div style={{ margin: '10px 0' }}>
      <h4 style={{ margin: '0 0 6px' }}>{L(`Auctions · taken ${list.length} · not taken ${notTaken.length}`, `ஏலங்கள் · எடுத்தது ${list.length} · எடுக்காதது ${notTaken.length}`)}</h4>
      <div className="scroll"><table className="asprint">
        <thead><tr><th className="l">{L('Group', 'குழு')}</th><th className="l">{L('Month', 'மாதம்')}</th><th className="l">{L('Auction date', 'ஏல தேதி')}</th><th className="num">{L('Auction amount', 'ஏலத் தொகை')}</th>
          <th className="num">{L('Net payable', 'நிகர வழங்கல்')}</th><th className="num">{L('Payout paid', 'வழங்கியது')}</th><th className="num">{L('To pay', 'வழங்க வேண்டியது')}</th></tr></thead>
        <tbody>{list.map(a => <tr key={a.auctionId}>
          <td className="l" style={{ whiteSpace: 'nowrap' }}><b>{a.groupName}</b>{a.heldByCompany && <span className="sub"> · {L('company', 'நிறுவனம்')}</span>}</td>
          <td className="l">{L(`${ord(a.month)} month`, `${a.month}-ஆம் மாதம்`)}</td>
          <td className="l" style={{ whiteSpace: 'nowrap' }}>{dateText(a.date)}</td>
          <td className="num" style={{ whiteSpace: 'nowrap' }}>{paiseINR(a.auctionPaise)}</td>
          <td className="num" style={{ whiteSpace: 'nowrap' }}>{paiseINR(a.netPayablePaise)}</td>
          <td className="num pos" style={{ whiteSpace: 'nowrap' }}>{paiseINR(a.paidOutPaise)}</td>
          <td className={'num' + (a.toPayPaise ? ' neg' : '')} style={{ whiteSpace: 'nowrap' }}>{a.toPayPaise ? paiseINR(a.toPayPaise) : '—'}</td></tr>)}
          {notTaken.map(c => { const nx = nextOf(c); return <tr key={'n' + c.groupId} style={{ background: 'var(--sunk)' }}>
            <td className="l" style={{ whiteSpace: 'nowrap' }}><b>{c.name}</b></td>
            <td className="l"><span className="sub" style={{ fontWeight: 700 }}>{L('Not taken', 'எடுக்கவில்லை')}</span><br /><span className="sub">{c.running ? L(`now month ${Math.max(1, c.monthsDue)} of ${c.months}`, `இப்போது மாதம் ${Math.max(1, c.monthsDue)} / ${c.months}`) : L('all months over', 'எல்லா மாதமும் முடிந்தது')}</span></td>
            <td className="l" style={{ whiteSpace: 'nowrap' }}>{nx ? <><span className="sub">{L('next', 'அடுத்து')}</span> {dateText(nx.date)}<br /><span className="sub">{L(`${ord(nx.month)} month`, `${nx.month}-ஆம் மாதம்`)}</span>{nx.date < today && <><br /><span className="neg" style={{ fontWeight: 700 }}>{L('auction pending', 'ஏலம் நிலுவை')}</span></>}</> : '—'}</td>
            <td colSpan="4" className="sub">{L(`${Math.max(0, c.months - Math.max(0, c.monthsDue))} month${c.months - c.monthsDue === 1 ? '' : 's'} left to bid`, `ஏலத்துக்கு ${Math.max(0, c.months - Math.max(0, c.monthsDue))} மாதம் மீதம்`)}</td></tr>; })}</tbody>
        {list.length > 1 && <tfoot><tr><th className="l">{L('TOTAL', 'மொத்தம்')}</th><th /><th /><th className="num">{paiseINR(sum('auctionPaise'))}</th><th className="num">{paiseINR(sum('netPayablePaise'))}</th>
          <th className="num">{paiseINR(sum('paidOutPaise'))}</th><th className="num">{paiseINR(sum('toPayPaise'))}</th></tr></tfoot>}
      </table></div>
    </div>
  );
}
