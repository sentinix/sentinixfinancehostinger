import React, { useEffect, useMemo, useState } from 'react';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { Link } from 'react-router-dom';
import DuesFigures from '../chit/DuesFigures.jsx';
import { statusText, owedCell, isFinalized } from '../chit/duesView.js';
import { groupDuesLink } from '../chit/groupDues.js';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { useDeleted } from '../chit/useDeleted.jsx';
import { linkedText } from '../chit/linked.js';
import MemberPicker from '../chit/MemberPicker.jsx';
import { printReceipt } from '../chit/receipt.js';
import { paiseINR } from '../chit/shared.js';
import { copyText } from '../chit/AuctionReminders.jsx';
import { dateText, phoneText, MODE_TEXT, localToday, collectionPath, reportPath } from '../chit/chitBook.js';
import { wonText, chitCards, spreadChit, splitOverChits, chitPaise, chitAllocations, splitSummary, memberPayProblem, memberPayBody, walletLabel, duesTable, duesListText, duesMemberText, matchMember, suggestMembers, memberCollectPath } from '../chit/memberPay.js';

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
// month first, changeable); what is not split is held with the member and can be used later for any of their groups.
// canCollect: may record payments (Chit, or a collector's 'Chit: record collections'); canEdit: may also reverse them.
export function MemberCollect({ members, canEdit, canCollect = canEdit, toast, memberId, onPick, L = (en) => en, links = true }) {
  const people = members.filter(m => m.kind !== 'seat' && (m.groups || []).length);
  const chosen = people.find(m => m.id === memberId);
  const [q, setQ] = useState(''), [dues, setDues] = useState(null);
  useEffect(() => { if (!chosen) api('/chit/dues').then(r => setDues(Object.fromEntries(r.rows.map(x => [x.memberId, x])))).catch(() => setDues({})); }, [chosen]);
  return (
    <div className="grid" style={{ gap: 14 }}>
      <div className="panel">
        <MemberPicker members={people} value={chosen ? chosen.id : ''} onPick={onPick} onQuery={setQ} label={L('Member', 'உறுப்பினர்')} L={L} autoFocus={!chosen} suggestEmpty={false} />
        {!people.length && <p className="note">{L('Nobody is in a group yet.', 'இன்னும் யாரும் குழுவில் இல்லை.')}</p>}
        {chosen && <p className="note" style={{ marginTop: 8 }}><button type="button" className="btn sm" onClick={() => onPick('')}>{L('← All members', '← எல்லா உறுப்பினர்கள்')}</button></p>}
        {!chosen && people.length > 0 && <MemberList people={people} q={q} dues={dues} onPick={onPick} L={L} />}
      </div>
      {chosen && <MemberPay key={chosen.id} member={chosen} canEdit={canEdit} canCollect={canCollect} toast={toast} L={L} links={links} />}
    </div>
  );
}

// Everyone who can pay, under the member box, following what is typed there: name, phone, groups, what they are short and the excess held with them. Tap to collect.
const SHOW_MEMBERS = 50;
function MemberList({ people, q, dues, onPick, L }) {
  const list = suggestMembers(people, q, people.length), shown = list.slice(0, SHOW_MEMBERS);
  if (!list.length) return <p className="note" style={{ marginTop: 10 }}>{L(`No member matches “${q}”.`, `“${q}” என்ற உறுப்பினர் இல்லை.`)}</p>;
  return (
    <div style={{ marginTop: 12 }}>
      <p className="sub" style={{ margin: '0 0 4px' }}>{q ? L(`${list.length} of ${people.length} members match`, `${people.length} உறுப்பினர்களில் ${list.length} பொருந்துகின்றனர்`) : L(`${people.length} members`, `${people.length} உறுப்பினர்கள்`)}{list.length > SHOW_MEMBERS ? L(` · showing the first ${SHOW_MEMBERS}; type to narrow`, ` · முதல் ${SHOW_MEMBERS} மட்டும்; தேட டைப் செய்யுங்கள்`) : ''}</p>
      <table>
        <thead><tr><th className="l">{L('Member and groups', 'உறுப்பினர் மற்றும் குழுக்கள்')}</th><th>{L('Gross overdue', 'மொத்த தாமதம்')}</th></tr></thead>
        <tbody>{shown.map(m => { const d = dues && dues[m.id];
          return <tr key={m.id} onClick={() => onPick(m.id)} style={{ cursor: 'pointer' }}>
            <td className="l" style={{ whiteSpace: 'normal' }}><b>{m.name}</b> <span className="sub">· {phoneText(m.phone)}</span>
              <div className="sub">{(m.groups || []).map(g => g.name).join(', ')}</div>
              <button type="button" className="btn sm pri" style={{ marginTop: 6 }} onClick={e => { e.stopPropagation(); onPick(m.id); }}>{L('Collect', 'வசூல் செய்')}</button></td>
            <td style={{ whiteSpace: 'normal' }}>{!dues ? <span className="sub">…</span> : <><b className={d && d.shortPaise ? 'neg' : 'pos'}>{paiseINR(d ? d.shortPaise : 0)}</b>
              {d && d.overdueMonths > 0 && <div className="sub">{L(`${d.overdueMonths} month${d.overdueMonths === 1 ? '' : 's'}`, `${d.overdueMonths} மாதம்`)}</div>}
              {d && d.walletPaise > 0 && <div className="pos">{L('held', 'வைத்தது')} {paiseINR(d.walletPaise)}</div>}</>}</td></tr>; })}</tbody>
      </table>
    </div>
  );
}

function MemberPay({ member, canEdit, canCollect = canEdit, toast, L, links = true }) {
  const [d, setD] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [saved, setSaved] = useState(null);
  const blank = () => ({ amount: '', useExcess: '', mode: 'cash', date: localToday(), note: '' });
  const [f, setF] = useState(blank), [typed, setTyped] = useState({}), [manual, setManual] = useState(false), [first, setFirst] = useState({});
  useEffect(() => { api(`/chit/members/${member.id}/dues`).then(setD).catch(e => setError(e.message)); }, [member.id]);
  const cards = useMemo(() => (d ? chitCards(d) : []), [d]);
  const { paise, bad } = chitPaise(cards, typed), { allocations, over } = chitAllocations(cards, paise, first, f.date);
  const s = splitSummary(f, paise), wallet = d ? d.wallet.balancePaise : 0;
  const problem = d ? memberPayProblem(f, s, wallet, bad, over) : '';
  const fill = (ff = f) => { const t = splitSummary(ff, {}); const { byChit } = splitOverChits(cards, t.cashPaise + t.excessPaise, ff.date); setTyped(Object.fromEntries(Object.entries(byChit).map(([k, p]) => [k, String(p / 100)]))); setManual(false); };
  const setField = k => e => { const ff = { ...f, [k]: e.target.value }; setF(ff); if (!manual && (k === 'amount' || k === 'useExcess')) fill(ff); };
  const save = async e => {
    e.preventDefault();
    if (problem || busy) return;
    // A month whose auction date has come is paid only on purpose: money collected now is for the month being collected.
    const late = allocations.filter(a => a.late);
    if (late.length && !window.confirm(L(`${late.map(a => `${a.name} month ${a.month} (${paiseINR(a.paise)})`).join(', ')}: the auction of ${late.length === 1 ? 'that month' : 'those months'} is already done. Money collected now normally goes to the next month.\n\nPut it in ${late.length === 1 ? 'that month' : 'those months'} on purpose, to clear the shortage?`,
      `${late.map(a => `${a.name} மாதம் ${a.month} (${paiseINR(a.paise)})`).join(', ')}: அந்த மாத ஏலம் முடிந்துவிட்டது. இப்போது வசூலிக்கும் பணம் வழக்கமாக அடுத்த மாதத்துக்குச் செல்லும்.\n\nபாக்கியை அடைக்க வேண்டுமென்றே அங்கே வைக்கவா?`))) return;
    setBusy(true); setError('');
    try {
      const r = await api(`/chit/members/${member.id}/collect`, 'POST', memberPayBody(f, allocations));
      setD(r); setSaved(r.saved); setF(blank()); setTyped({}); setFirst({}); setManual(false);
      toast?.(L(`Saved ${paiseINR(r.saved.amountPaise + r.saved.excessUsedPaise)} for ${member.name}`, `${member.name}-க்கு ${paiseINR(r.saved.amountPaise + r.saved.excessUsedPaise)} சேமிக்கப்பட்டது`));
    } catch (err) { setError(err.message); }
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
      <div className="head"><h3>{member.name} <span className="sub">· {phoneText(member.phone)}</span></h3>{links && <Link to={reportPath('member', member.id)}>{L('Member report', 'உறுப்பினர் அறிக்கை')}</Link>}</div>
      <DuesFigures f={T} L={L} />
      {saved && <div className="row" style={{ background: 'var(--good-soft)', padding: '8px 12px', borderRadius: 8, margin: '6px 0' }}>
        <span>{L('Saved', 'சேமிக்கப்பட்டது')}{saved.receiptNo ? <> · {L('receipt', 'ரசீது')} <b>{saved.receiptNo}</b></> : null}{saved.keptPaise ? <> · {L(`${paiseINR(saved.keptPaise)} kept with the member`, `${paiseINR(saved.keptPaise)} உறுப்பினரிடம் வைக்கப்பட்டது`)}</> : null}</span>
        {saved.receiptNo && <button type="button" className="btn sm pri" onClick={() => receipt(`/chit/collections/${saved.linkId}/receipt`)}>{L('Print receipt', 'ரசீது அச்சிடு')}</button>}
        <button type="button" className="btn sm" onClick={() => setSaved(null)}>{L('Close', 'மூடு')}</button></div>}
      {error && <p className="neg" role="alert">{error}</p>}
      {canCollect ? <form onSubmit={save}>
        <div className="bid-grid">
          <label>{L('Amount received (₹)', 'பெற்ற தொகை (₹)')}<input autoFocus inputMode="decimal" value={f.amount} onChange={setField('amount')} placeholder={L('For example 15,000', 'எ.கா. 15,000')} /></label>
          <label>{L('Paid by', 'செலுத்திய முறை')}<select value={f.mode} onChange={setField('mode')}>{d.modes.map(m => <option key={m} value={m}>{modeText(L, m)}</option>)}</select></label>
          {canEdit && <label>{L('Date', 'தேதி')}<input type="date" value={f.date} max={localToday()} onChange={setField('date')} /></label>}
          {wallet > 0 && <label>{L(`Use held excess (₹, up to ${paiseINR(wallet)})`, `வைத்திருக்கும் கூடுதல் தொகையை பயன்படுத்து (₹, அதிகபட்சம் ${paiseINR(wallet)})`)}<input inputMode="decimal" value={f.useExcess} onChange={setField('useExcess')} placeholder="0" /></label>}
          <label>{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={f.note} maxLength="200" onChange={setField('note')} /></label>
        </div>
        {T.shortPaise > 0 && <div className="row" style={{ marginTop: 10 }}><button type="button" className="btn sm" onClick={() => setField('amount')({ target: { value: String(T.shortPaise / 100) } })}>{L(`Fill the full dues ${paiseINR(T.shortPaise)}`, `முழு நிலுவையையும் நிரப்பு ${paiseINR(T.shortPaise)}`)}</button></div>}
        <div className="head" style={{ marginTop: 14 }}><b>{L('Assign to the chits', 'சீட்டுகளுக்கு ஒதுக்கு')}</b><button type="button" className="btn sm" onClick={() => fill()}>{L('Split oldest first', 'பழையதிலிருந்து பிரி')}</button></div>
        <ChitList cards={cards} date={f.date} canEdit links={links} typed={typed} paise={paise} first={first} onFirst={(id, v) => setFirst(t => ({ ...t, [id]: v }))} onType={(id, v) => { setTyped(t => ({ ...t, [id]: v })); setManual(true); }} member={member} L={L} />
        <p className="note" style={{ marginTop: 8 }}>
          {L('Received', 'பெற்றது')} {paiseINR(s.cashPaise)}{s.excessPaise ? <> + {L('held excess', 'வைத்திருந்த கூடுதல்')} {paiseINR(s.excessPaise)}</> : null} · {L('to the chits', 'சீட்டுகளுக்கு')} {paiseINR(s.allocatedPaise)} ·{' '}
          {s.overPaise ? <b className="neg">{L(`${paiseINR(s.overPaise)} more than received`, `பெற்றதை விட ${paiseINR(s.overPaise)} அதிகம்`)}</b> : <b className={s.keepPaise ? 'pos' : ''}>{L('kept with the member', 'உறுப்பினரிடம் வைத்தது')} {paiseINR(Math.max(0, s.keepPaise))}</b>}
        </p>
        {problem && (f.amount || f.useExcess) && <p className="note">{problem}</p>}
        <div className="row"><button className="btn pri" disabled={!!problem || busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L(`Save ${paiseINR(s.cashPaise + s.excessPaise)}`, `சேமி ${paiseINR(s.cashPaise + s.excessPaise)}`)}</button></div>
      </form> : <><p className="note">{L('You can see dues, but recording payments needs the Chit permission.', 'நிலுவையை பார்க்கலாம், ஆனால் பணம் பதிவு செய்ய சீட்டு அனுமதி வேண்டும்.')}</p><ChitList cards={cards} member={member} L={L} links={links} /></>}
      <Tiles>
        <Tile label={L('Months short', 'நிலுவை மாதங்கள்')} value={T.overdueMonths} />
        <Tile label={L('Excess held with member', 'உறுப்பினரிடம் உள்ள கூடுதல் தொகை')} value={paiseINR(wallet)} className={wallet ? 'pos' : ''} />
      </Tiles>
      <AuctionsTaken L={L} list={d.auctionsTaken || []} cards={cards} today={d.today} />
      <div className="head" style={{ marginTop: 18 }}><h3>{L(`Excess held with ${member.name}: ${paiseINR(wallet)}`, `${member.name}-இடம் உள்ள கூடுதல் தொகை: ${paiseINR(wallet)}`)}</h3>{held.toggle}</div>
      {!d.wallet.entries.length ? <p className="note">{L(`Nothing held yet. Money received and not split over months is kept here, for any of ${member.name}'s groups later.`, `இன்னும் எதுவும் வைக்கப்படவில்லை. மாதங்களுக்குப் பிரிக்காத பணம் இங்கே வைக்கப்படும்; பின்னர் ${member.name}-இன் எந்த குழுவிற்கும் பயன்படுத்தலாம்.`)}</p>
        : <table><tbody>{[...held.shown].reverse().map(w => <tr key={w.id} style={w.status === 'reversed' ? { opacity: 0.55 } : undefined}>
          <td className="l" style={{ whiteSpace: 'normal' }}><span className="sub">{dateText(w.date)}</span><br />{walletText(L, w)}{w.note ? <span className="sub"> · {w.note}</span> : null}{w.status === 'reversed' ? <span className="sub"> · {L('reversed', 'திரும்பப் பெறப்பட்டது')}: {w.reverseReason}</span> : null}
          <div className="row" style={{ gap: 6, marginTop: 4 }}>{w.receiptNo && <button type="button" className="btn sm" onClick={() => receipt(`/chit/wallet/${w.id}/receipt`)}>{L('Receipt', 'ரசீது')} {w.receiptNo}</button>} {canEdit && w.status === 'held' && (rev === w.id
            ? <span className="row" style={{ gap: 6 }}><input aria-label={L('Reason', 'காரணம்')} value={reason} placeholder={L('Why? (5+ letters)', 'ஏன்? (5+ எழுத்துகள்)')} onChange={x => setReason(x.target.value)} style={{ width: '10em' }} /><button type="button" className="btn sm" disabled={busy || reason.trim().length < 5} onClick={() => reverse(w)}>{L('Reverse', 'திரும்பப் பெறு')}</button><button type="button" className="btn sm" onClick={() => setRev(null)}>{L('No', 'வேண்டாம்')}</button></span>
            : <button type="button" className="btn sm" onClick={() => startReverse(w)}>{L('Reverse', 'திரும்பப் பெறு')}</button>)}</div>
          {rev === w.id && linked && linked.id === w.id && linked.text && <p className="neg" style={{ margin: '6px 0 0' }}>{linked.text}</p>}</td>
          <td className={tone(w.amountPaise)}>{w.amountPaise < 0 ? '−' + paiseINR(-w.amountPaise) : paiseINR(w.amountPaise)}</td></tr>)}</tbody></table>}
      {d.wallet.entries.length > 0 && <p className="note">{L('Reversing an entry reverses the whole payment it came from, in every group.', 'ஒரு பதிவை திரும்பப் பெற்றால், அது வந்த முழு பணமும் எல்லா குழுக்களிலும் திரும்பப் பெறப்படும்.')}</p>}
    </div>
  );
}

// The member's chits, one card each: running ones first (most pending first), finished and paid-up ones folded away.
function ChitList({ cards, canEdit = false, typed = {}, paise = {}, first = {}, onFirst, onType, member, L, links = true, date = '' }) {
  if (!cards.length) return <p className="note">{L(`${member.name} is not in any chit group.`, `${member.name} எந்த சீட்டு குழுவிலும் இல்லை.`)}</p>;
  const now = cards.filter(c => c.running || c.pendingPaise > 0), done = cards.filter(c => !c.running && !c.pendingPaise);
  const card = c => <ChitCard key={c.groupId} c={c} date={date} canEdit={canEdit} links={links} value={typed[c.groupId] ?? ''} paise={paise[c.groupId] || 0} first={first[c.groupId] || ''} onFirst={v => onFirst(c.groupId, v)} onType={v => onType(c.groupId, v)} L={L} />;
  return <>
    {now.map(card)}
    {done.length > 0 && <details style={{ marginTop: 8 }}><summary className="sub" style={{ cursor: 'pointer' }}>{L(`Finished and paid up (${done.length})`, `முடிந்தது மற்றும் முழுவதும் செலுத்தியது (${done.length})`)}</summary>{done.map(card)}</details>}
  </>;
}

const Stat = ({ label, value, className = '' }) => <div><div className="sub" style={{ fontSize: 12 }}>{label}</div><b className={className}>{value}</b></div>;
function ChitCard({ c, canEdit, value, paise, first = '', onFirst, onType, L, links = true, date = '' }) {
  const spread = paise ? spreadChit(c, paise, first, date) : null;
  return (
    <div className="panel" style={{ margin: '8px 0', padding: 12, background: 'var(--sunk)' }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}><b style={{ fontSize: 16 }}>{c.name}</b> <span className="sub">· {c.number}</span>
          <div className="sub">{paiseINR(c.valuePaise)} · {L(`${c.months} months`, `${c.months} மாதங்கள்`)} · {c.running ? L(`month ${Math.max(1, c.monthsDue)} of ${c.months}`, `மாதம் ${Math.max(1, c.monthsDue)} / ${c.months}`) : L('all months over', 'எல்லா மாதங்களும் முடிந்தது')}</div></div>
        {canEdit && <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--muted)' }}>{L('Pay to this chit (₹)', 'இந்த சீட்டுக்கு செலுத்து (₹)')}
          <input aria-label={L(`Pay to ${c.name}`, `${c.name}-க்கு செலுத்து`)} inputMode="decimal" style={{ width: '9em', fontSize: 15, textTransform: 'none', color: 'var(--ink)' }} value={value} placeholder="0" onChange={e => onType(e.target.value)} />
          </label>}
        {canEdit && c.open.length > 0 && <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--muted)', minWidth: '15em' }}>{L('Pay for month', 'எந்த மாதத்திற்கு செலுத்த')}
          <select aria-label={L(`Month to pay first in ${c.name}`, `${c.name}-இல் முதலில் செலுத்தும் மாதம்`)} value={first} onChange={e => onFirst(e.target.value)} style={{ fontSize: 14, textTransform: 'none', color: 'var(--ink)' }}>
            <option value="">{L('Oldest unpaid month first', 'பழைய நிலுவை மாதம் முதலில்')}</option>
            {c.open.map(m => <option key={m.month} value={m.month}>{L('Month', 'மாதம்')} {m.month} · {dateText(m.date)} · {paiseINR(m.openPaise)}{m.isDue ? '' : ` · ${L('not due yet', 'தவணை வரவில்லை')}`}</option>)}</select></label>}
      </div>
      <DuesFigures f={c} L={L} min={130} />
      {c.overdueMonths > 0 && <div className="sub">{L(`${c.overdueMonths} month${c.overdueMonths === 1 ? '' : 's'} overdue`, `${c.overdueMonths} மாதம் தாமதம்`)}</div>}
      {spread && spread.parts.length > 0 && <p className="note" style={{ margin: '8px 0 0' }}>{L('This pays', 'இது செலுத்துவது')}: {spread.parts.map(x => `${L('Month', 'மாதம்')} ${x.month} ${paiseINR(x.paise)}`).join(' · ')}
        {spread.overPaise > 0 && <b className="neg"> · {L(`${paiseINR(spread.overPaise)} more than all its months`, `எல்லா மாதங்களை விட ${paiseINR(spread.overPaise)} அதிகம்`)}</b>}</p>}
      <details style={{ marginTop: 6 }}><summary className="sub" style={{ cursor: 'pointer' }}>{L('Month by month', 'மாதம் வாரியாக')}</summary>
        <table style={{ marginTop: 4 }}><thead><tr><th className="l">{L('Month', 'மாதம்')}</th><th>{L('Owed / Estimated Share', 'நிலுவை / மதிப்பிட்ட பங்கு')}</th><th>{L('Paid', 'செலுத்தியது')}</th><th>{L('Overdue / Advance', 'தாமதம் / முன்பணம்')}</th></tr></thead>
          <tbody>{c.monthRows.map(m => <tr key={m.month} style={isFinalized(m) ? undefined : { opacity: 0.8 }}><td className="l">{L('Month', 'மாதம்')} {m.month} <span className="sub">· {dateText(m.date)}{isFinalized(m) ? '' : ` · ${statusText(L, m.status)}`}</span></td>
            <td style={isFinalized(m) ? undefined : { fontStyle: 'italic' }}>{owedCell(L, m)}</td><td>{paiseINR(m.paidPaise)}</td>
            <td className={m.shortPaise ? 'neg' : m.advancePaise ? 'pos' : 'sub'}>{m.shortPaise ? paiseINR(m.shortPaise) : m.advancePaise ? `${L('Advance', 'முன்பணம்')} ${paiseINR(m.advancePaise)}` : isFinalized(m) ? L('Paid', 'செலுத்தியது') : '—'}</td></tr>)}</tbody></table>
        {links && <Link to={collectionPath(c.groupId)}>{L("Open this group's collection", 'இந்த குழுவின் வசூலை திற')}</Link>}
      </details>
    </div>
  );
}

// Dues and shortage: every member with what they still owe for months already due, what they paid ahead, and the excess held with them; the most short first.
export function ChitDues({ onCollect, L = (en) => en, links = true, toast }) {
  const [r, setR] = useState(null), [error, setError] = useState(''), [q, setQ] = useState(''), [onlyShort, setOnlyShort] = useState(true);
  useEffect(() => { api('/chit/dues').then(setR).catch(e => setError(e.message)); }, []);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!r) return <div className="panel"><p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p></div>;
  const rows = r.rows.filter(x => !x.isCompany && x.kind !== 'seat' && (!onlyShort || x.shortPaise > 0) && matchMember(x, q)), T = r.totals;   // the company's own member and its seats are not members' dues
  return (
    <div className="panel">
      <div className="toolbar-end"><button type="button" className="btn sm pri" disabled={!rows.length} onClick={() => copyText(duesListText(r, rows), toast, L, L('List copied: paste it in WhatsApp', 'பட்டியல் நகலெடுக்கப்பட்டது'))}>{L('Copy list (WhatsApp)', 'பட்டியலை நகலெடு (WhatsApp)')}</button> <ExportBar make={() => duesTable(r, rows)} L={L} /></div>
      <p className="note">{L(`As of ${dateText(r.today)}. Only finalized months (auction recorded) are counted. A month whose auction date has passed but is not recorded is Auction Pending, and a month whose date has not come is Not Due Yet: their Estimated Share is shown apart and is in no total. Gross overdue is what is unpaid of finalized months; an advance pays an earlier short month of the same group on its own; what remains of it is shown apart (net = gross overdue − advance).`, `${dateText(r.today)} நிலவரப்படி. ஏலம் பதிவான மாதங்கள் மட்டுமே கணக்கில். ஏல தேதி கடந்தும் பதிவாகாத மாதம் ''ஏலம் பதிவாகவில்லை'', தேதி வராத மாதம் ''இன்னும் தவணை வரவில்லை'': அவற்றின் மதிப்பிட்ட பங்கு தனியாகக் காட்டப்படும்.`)}</p>
      <DuesFigures f={T} L={L} />
      {r.company && r.company.members > 0 && <p className="sub">{L(`The company's own member and the places it took over are not listed and not in these totals (the company's months unpaid: ${paiseINR(r.company.shortPaise)}).`, `நிறுவனத்தின் சொந்த உறுப்பினர் மற்றும் அது எடுத்த இடங்கள் இங்கு இல்லை (நிறுவனத்தின் நிலுவை: ${paiseINR(r.company.shortPaise)}).`)}</p>}
      <Tiles>
        <Tile label={L('Members short', 'நிலுவை உள்ள உறுப்பினர்கள்')} value={T.members} />
        <Tile label={L('Months short', 'நிலுவை மாதங்கள்')} value={T.overdueMonths} />
        <Tile label={L('Auction Pending months', 'ஏலம் பதிவாகாத மாதங்கள்')} value={T.auctionPendingMonths || 0} />
        <Tile label={L('Excess held with members', 'உறுப்பினர்களிடம் உள்ள கூடுதல் தொகை')} value={paiseINR(T.walletPaise)} />
      </Tiles>
      <div className="row" style={{ margin: '6px 0' }}>
        <input aria-label={L('Search', 'தேடு')} value={q} onChange={e => setQ(e.target.value)} placeholder={L('Name or phone', 'பெயர் அல்லது போன்')} style={{ maxWidth: 260 }} />
        <span className="row" style={{ gap: 6 }}><input id="only-short" type="checkbox" checked={onlyShort} onChange={e => setOnlyShort(e.target.checked)} /><label htmlFor="only-short" style={{ margin: 0, textTransform: 'none' }}>{L('Only members who are short', 'நிலுவை உள்ள உறுப்பினர்கள் மட்டும்')}</label></span>
      </div>
      {!rows.length ? <p className="note">{onlyShort ? L('Nobody is short.', 'யாருக்கும் நிலுவை இல்லை.') : L('No member found.', 'உறுப்பினர் கிடைக்கவில்லை.')}</p> : <div className="scroll"><table>
        <thead><tr><th className="l">{L('Member and groups', 'உறுப்பினர் மற்றும் குழுக்கள்')}</th><th>{L('Short', 'நிலுவை')}</th></tr></thead>
        <tbody>{rows.map(x => <tr key={x.memberId}>
          <td className="l" style={{ whiteSpace: 'normal' }}><b>{x.name}</b>{x.kind === 'seat' ? <span className="sub"> · {L('company seat', 'நிறுவன இடம்')}</span> : null} <span className="sub">· {phoneText(x.phone)}</span>
            {x.groups.map(g => <div key={g.id + (g.seatId || '')} className="sub">{links ? <Link to={groupDuesLink(g.id)}>{g.name}</Link> : g.name}{g.seatId && <span className="sub"> · {L(`place of ${g.placeOf || 'a member who left'} (company seat)`, `${g.placeOf || ''} இடம் (நிறுவன இடம்)`)}</span>}{g.auctionPendingMonths > 0 && <span className="sub"> · {L('Auction Pending', 'ஏலம் பதிவாகவில்லை')}</span>}{g.shortPaise ? <span className="neg"> · {paiseINR(g.shortPaise)} ({L(`${g.overdueMonths} month${g.overdueMonths === 1 ? '' : 's'}`, `${g.overdueMonths} மாதம்`)})</span> : L(' · paid up', ' · முழுவதும் செலுத்தியது')}
              {g.won && <span className={g.won.length ? 'pos' : 'sub'} style={{ fontWeight: 400 }}> · {wonText(g.won, L)}</span>}
              {g.seatId && g.shortPaise > 0 && <div><button type="button" className="btn sm" style={{ margin: '4px 0' }} onClick={() => onCollect(g.seatId)}>{L(`Collect for ${g.placeOf || 'this'} place`, `${g.placeOf || ''} இடத்துக்கு வசூல்`)}</button></div>}
              {(g.pending || []).length > 0 && <div className="sub" style={{ paddingLeft: 12 }}>{g.pending.map(m => <div key={m.month}>{L(`Month ${m.month}`, `மாதம் ${m.month}`)}{m.date ? ` · ${dateText(m.date)}` : ''} · {L('due', 'தவணை')} {paiseINR(m.duePaise)} · {L('paid', 'செலுத்தியது')} {paiseINR(m.paidPaise)} · <span className="neg">{L('short', 'நிலுவை')} {paiseINR(m.pendingPaise)}</span></div>)}</div>}</div>)}
            {x.kind !== 'seat' && <button type="button" className="btn sm pri" style={{ marginTop: 6 }} onClick={() => onCollect(x.memberId)}>{L('Collect', 'வசூல் செய்')}</button>} {x.shortPaise > 0 && <button type="button" className="btn sm" style={{ marginTop: 6 }} onClick={() => copyText(duesMemberText(r, x), toast, L, L('Message copied: paste it in WhatsApp', 'செய்தி நகலெடுக்கப்பட்டது'))}>{L('Copy', 'நகலெடு')}</button>}</td>
          <td style={{ whiteSpace: 'normal' }}><b className={x.shortPaise ? 'neg' : 'pos'}>{paiseINR(x.shortPaise)}</b><div className="sub">{L(`${x.overdueMonths} month${x.overdueMonths === 1 ? '' : 's'}`, `${x.overdueMonths} மாதம்`)}</div>
            {x.advanceBalancePaise > 0 && <div className="sub">{L('advance', 'முன்பணம்')} {paiseINR(x.advanceBalancePaise)} · {L('net', 'நிகர')} {paiseINR(x.netOutstandingPaise)}</div>}{x.walletPaise > 0 && <div className="pos">{L('held', 'வைத்தது')} {paiseINR(x.walletPaise)}</div>}</td></tr>)}</tbody>
        <tfoot><tr><th className="l">{L(`Total · ${rows.length} member${rows.length === 1 ? '' : 's'}`, `மொத்தம் · ${rows.length} உறுப்பினர்`)}</th><th>{paiseINR(rows.reduce((t, x) => t + x.shortPaise, 0))}</th></tr></tfoot>
      </table></div>}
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
          {notTaken.map(c => { const nx = nextOf(c); return <tr key={'n' + c.groupId} style={{ background: 'rgba(0,0,0,.03)' }}>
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
