import React, { useCallback, useEffect, useRef, useState } from 'react';
import SearchSelect from '../components/SearchSelect.jsx';
import { canCorrect, isSuperAdmin } from '../utils/superAdmin.js';
import { Link } from 'react-router-dom';
import ExportBar from '../chit/ExportBar.jsx';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { copyText, whatsappLink } from '../chit/AuctionReminders.jsx';
import { memberCollectPath } from '../chit/memberPay.js';
import { printReceipt } from '../chit/receipt.js';
import AuctionRoom from '../chit/AuctionRoom.jsx';
import { roomPath, roomMonth, bidTime } from '../chit/auctionRoom.js';
import { ApplyLateFee, LateLine } from '../chit/LateFee.jsx';
import { feeTotal, lateParts } from '../chit/lateFee.js';
import { PlanBadge, PlanButtons, PlanLine, QuickChips } from '../chit/PaymentPlan.jsx';
import { openingPaise, planText, spreads } from '../chit/paymentPlan.js';
import GuarantorCheck from '../chit/GuarantorCheck.jsx';
import EditPayment from '../chit/EditPayment.jsx';
import { statusText, estimatedText } from '../chit/duesView.js';
import { getBusiness } from '../chit/exportTable.js';
import { TermsFields } from './ChitCompany.jsx';
import { blankTerms, termsProblem, termsBody, blankGive, giveProblem, giveBody, companyPath } from '../chit/company.js';
import CollectionPerson, { ME, NotPaidForm, PaidSwitch, personBody, RemarkLine } from '../components/CollectionPerson.jsx';
import { api } from '../api/client.js';
import { useDeleted } from '../chit/useDeleted.jsx';
import { linkedText } from '../chit/linked.js';
import MonthActivity from '../chit/MonthActivity.jsx';
import { todayLine, filledText } from '../chit/todayLine.js';
import PendingDues from '../chit/PendingDues.jsx';
import FundsNote from '../chit/FundsNote.jsx';
import { paiseINR, parsePaise } from '../chit/shared.js';
import { dateText, payoutProblem, heldIn, nextMonth, bpText, auctionProblem, auctionReminder, auctionBody, figureTiles, chartBars, balanceText, dueLine, extraWinnerPaise, payoutLines, interestText, monthLine, AUCTION_TYPES, typeLabel, figuresQuery, companyWinner, netText, winnerOptions, seatProblem, MODE_TEXT, localToday, entryLabel, moveTargets, collectionPath, carriedText, splitOldestFirst, sameDividendAsBefore } from '../chit/chitBook.js';

// Tamil for the English words and sentences that chitBook.js builds (type names, figure labels, balances, due lines, problems); anything unknown stays as it is.
const TA = { 'Auction': 'ஏலம்', 'Company chit': 'நிறுவன சீட்டு', 'Last month': 'கடைசி மாதம்', 'Commission': 'கமிஷன்', 'Dividend': 'ஈவு', 'Net payable': 'நிகர வழங்கல்', "Winner's cost / month": 'வெற்றியாளர் செலவு / மாதம்',
  'Chit amount (each pays)': 'சீட்டுத் தொகை (ஒவ்வொருவரும்)', 'Company takes (net payable)': 'நிறுவனம் எடுப்பது (நிகர வழங்கல்)', 'Company income': 'நிறுவன வருமானம்', 'Chit amount': 'சீட்டுத் தொகை', 'Difference': 'வேறுபாடு',
  'Cash': 'ரொக்கம்', 'UPI': 'UPI', 'Bank': 'வங்கி', 'Settled': 'சரியாகிவிட்டது', 'No auction yet': 'இன்னும் ஏலம் இல்லை', 'Advance': 'முன்பணம்', 'the full chit value, company chit': 'முழு சீட்டு மதிப்பு, நிறுவன சீட்டு',
  'Paid from excess held with the member': 'உறுப்பினரிடம் வைத்திருந்த கூடுதல் தொகையிலிருந்து செலுத்தப்பட்டது', 'Deducted from auction payout': 'ஏல வழங்கலில் கழிக்கப்பட்டது', 'Excess moved to be held with the member': 'கூடுதல் தொகை உறுப்பினரிடமே வைக்க மாற்றப்பட்டது',
  'Choose the month': 'மாதத்தைத் தேர்ந்தெடுங்கள்', 'Choose the winner': 'வெற்றியாளரைத் தேர்ந்தெடுங்கள்', 'Enter the auction amount': 'ஏலத் தொகையை உள்ளிடுங்கள்', 'The auction amount cannot be more than the chit value': 'ஏலத் தொகை சீட்டு மதிப்பை விட அதிகமாக இருக்கக் கூடாது',
  'Enter the commission as a percentage, such as 3': 'கமிஷனை சதவீதமாக உள்ளிடுங்கள், உதாரணம் 3', 'Enter the interest as a percentage, such as 2': 'வட்டியை சதவீதமாக உள்ளிடுங்கள், உதாரணம் 2' };
const TA_RULES = [
  [/^Excess (.+)$/, m => `கூடுதல் ${m[1]}`], [/^Short (.+)$/, m => `குறைவு ${m[1]}`], [/^Interest (.+)$/, m => `வட்டி ${m[1]}`], [/^(\d+) auctions?$/, m => `${m[1]} ஏலம்`],
  [/^Payment(?: · (.+))?$/, m => 'வசூல்' + (m[1] ? ' · ' + ta(m[1]) : '')], [/^Taken over(.*)$/, m => 'எடுத்துக்கொள்ளப்பட்டது' + m[1]],
  [/^Moved (to|from) (.+) · Month (\d+)$/, m => `${m[2] === 'this group' ? 'இந்த குழு' : m[2]} · மாதம் ${m[3]}${m[1] === 'to' ? '-க்கு மாற்றப்பட்டது' : '-இல் இருந்து மாற்றப்பட்டது'}`],
  [/^"Last month" is only for month (\d+)$/, m => `"கடைசி மாதம்" என்பது மாதம் ${m[1]}க்கு மட்டும்`],
  [/^Each member owes (.+) − dividend (.+?)(?: \(from (.+)'s auction, the first of (\d+) winners\))? = (.+)$/, m => `ஒவ்வொரு உறுப்பினரும் ${m[1]} − ஈவு ${m[2]}${m[3] ? ` (${m[4]} வெற்றியாளர்களில் முதல்வரான ${m[3]} ஏலத்திலிருந்து)` : ''} = ${m[5]} செலுத்த வேண்டும்`],
  [/^No auction in this month, so each member owes the full (.+)$/, m => `இந்த மாதம் ஏலம் இல்லை, ஒவ்வொரு உறுப்பினரும் முழு ${m[1]} செலுத்த வேண்டும்`],
  [/^chit value − commission (.+) − interest (.+)$/, m => `சீட்டு மதிப்பு − கமிஷன் ${m[1]} − வட்டி ${m[2]}`], [/^chit value − auction (.+)$/, m => `சீட்டு மதிப்பு − ஏலம் ${m[1]}`],
  [/^(.+) · company's own place$/, m => `${m[1]} · நிறுவனத்தின் சொந்த இடம்`], [/^(.+) · taken over \(auction only\)$/, m => `${m[1]} · எடுத்துக்கொண்ட இடம் (ஏலம் மட்டும்)`],
  [/^(.+) is a place taken over from a member who left, so it must win through an auction, not as a company chit$/, m => `${m[1]} என்பது விலகிய உறுப்பினரிடமிருந்து எடுத்த இடம், அதனால் நிறுவன சீட்டாக அல்ல, ஏலத்தின் மூலமே வெல்ல வேண்டும்`] ];
function ta(t) { if (TA[t]) return TA[t]; for (const [re, f] of TA_RULES) { const m = re.exec(t); if (m) return f(m); } return t; }
const tb = (L, t) => (t ? L(t, ta(t)) : t);
const ident = en => en;

// The auction screen of a Chit group: pick the month and the winner, type the auction amount and the commission, see the figures (worked out on the server), save. Every month is listed below with its auctions.
// room: the bidding room is open (?room=1); onRoom(false) closes it.
export default function ChitAuctions({ group, canEdit, toast, month, room = false, onRoom, L = ident }) {
  const [data, setData] = useState(null), [error, setError] = useState('');
  const load = useCallback(() => api(`/chit/groups/${group.id}/auctions`).then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), [group.id]);
  useEffect(() => { load(); }, [load]);
  if (error && !data) return <div className="alert" role="alert">{error}</div>;
  if (!data) return <div className="panel"><p className="note">{L('Loading auctions…', 'ஏலங்கள் ஏற்றப்படுகிறது…')}</p></div>;
  return (
    <div className="panel">
      <div className="head"><h3>{L('Record an auction', 'ஏலத்தைப் பதிவு செய்')}</h3>{(() => { const rem = auctionReminder(group, data); return rem && <span className="row"><button type="button" className="btn sm" onClick={() => copyText(rem.text, toast, L)}>{L(`Copy reminder · ${rem.pending.length} yet to take`, `நினைவூட்டலை நகலெடு · ${rem.pending.length} பேர் இன்னும் எடுக்கவில்லை`)}</button>
        <a className="btn sm" href={whatsappLink(rem.text)} target="_blank" rel="noreferrer">WhatsApp</a></span>; })()}</div>
      <details className="help"><summary>{L('How auctions work', 'ஏலம் எப்படி நடக்கிறது')}</summary><p className="note">{L(`One auction can be entered for each winner. A month can instead be a company chit (no auction) for the company's own place; a place the company took over from a member who left wins only by auction, and the last month can be taken with commission and interest instead of an auction. A month can have more than one winner, nobody wins twice, and there is no auction after month ${data.group.months}.`, `ஒவ்வொரு வெற்றியாளருக்கும் ஒரு ஏலம் பதிவு செய்யலாம். ஒரு மாதத்தை நிறுவனத்தின் சொந்த இடத்துக்கான நிறுவன சீட்டாகவும் (ஏலம் இல்லாமல்) வைக்கலாம்; விலகிய உறுப்பினரிடமிருந்து நிறுவனம் எடுத்த இடம் ஏலத்தின் மூலம் மட்டுமே வெல்லும்; கடைசி மாதத்தை ஏலத்துக்குப் பதிலாக கமிஷன் மற்றும் வட்டியுடன் எடுக்கலாம். ஒரு மாதத்தில் ஒன்றுக்கு மேற்பட்ட வெற்றியாளர்கள் இருக்கலாம், யாரும் இரண்டு முறை வெல்ல முடியாது, மாதம் ${data.group.months}க்குப் பிறகு ஏலம் இல்லை.`)}</p></details>
      {canEdit && roomMonth(data, month) > 0 && data.eligible.length > 0 && <div className="row" style={{ marginBottom: 12 }}><Link className="btn collect" to={roomPath(group.id, roomMonth(data, month))}>{L('Open bidding room', 'ஏல அறையைத் திற')}</Link><span className="sub">{L('Enter the bids one by one, or type only the final result below.', 'ஏலக் கேட்புகளை ஒவ்வொன்றாகப் பதிவு செய்யலாம், அல்லது இறுதி முடிவை மட்டும் கீழே உள்ளிடலாம்.')}</span></div>}
      {room && canEdit && <AuctionRoom L={L} group={group} data={data} month={month} toast={toast} onSaved={load} onClose={() => onRoom && onRoom(false)} />}
      {canEdit && <AuctionEntry key={data.months.map(m => heldIn(m).length).join('.')} L={L} group={group} data={data} month={month} onReload={load} onSaved={() => { toast?.(L('Auction saved', 'ஏலம் சேமிக்கப்பட்டது')); load(); }} />}
      {error && <p className="neg" role="alert">{error}</p>}
      <MonthList L={L} data={data} canEdit={canEdit} onChanged={load} onError={setError} />
      <p className="note" style={{ marginTop: 14 }}>{L('Payments from members are entered in ', 'உறுப்பினர்களின் பணம் ')}<Link to={collectionPath(group.id, latestMonth(data))}>{L('Collection', 'வசூல்')}</Link>{L('.', ' பகுதியில் பதிவு செய்யப்படும்.')}</p>
    </div>
  );
}

// month: the month chosen on the Monthly auction list, while it has no auction yet (else the first month not held yet); the form is scrolled into view for it.
function AuctionEntry({ L, group, data, month, onSaved, onReload }) {
  const months = data.group.months, chosenMonth = Number(month) >= 1 && Number(month) <= months && !heldIn(data.months[Number(month) - 1]).length ? Number(month) : 0, form = useRef(null);
  useEffect(() => { if (chosenMonth && form.current && form.current.scrollIntoView) form.current.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [f, setF] = useState({ type: 'auction', month: chosenMonth || nextMonth(data.months), memberId: '', amount: '', commissionPct: bpText(data.lastCommissionBp), interestPct: '' }), [fg, setFg] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const set = k => e => { const v = e.target.value; setF(x => ({ ...x, [k]: v, ...(k === 'month' && x.type === 'last' && Number(v) !== months ? { type: 'auction' } : {}) })); };
  const setType = e => {
    const type = e.target.value;
    setF(x => ({ ...x, type, ...(type === 'last' ? { month: months } : {}), ...(type === 'company' && (!x.memberId || seatProblem(type, data.eligible.find(m => m.id === x.memberId))) ? { memberId: companyWinner(data.eligible, getBusiness()) } : {}) }));
  };
  // The company's own member ("Is company") may win again: its auction is a company auction, with its terms and (optionally) the money given out now.
  const winner = data.eligible.find(m => m.id === f.memberId), isCo = !!(winner && winner.isCompany);
  const [ct, setCt] = useState(() => blankTerms()), [give, setGive] = useState(blankGive);
  // Nobody else bid: the company takes the auction in this member's name and keeps the payout (to pay later winners with).
  const [heldCo, setHeldCo] = useState(false), canHold = f.type === 'auction' && !!winner, held = heldCo && canHold;
  const problem = auctionProblem(f, data.group.valuePaise, months) || seatProblem(f.type, winner) || (isCo && !(heldCo && f.type === 'auction') ? termsProblem(ct) || giveProblem(give) : '');
  const figuresOk = !auctionProblem({ ...f, memberId: 'x' }, data.group.valuePaise, months);
  const query = figuresQuery(f) + (held ? '&held=1' : '');   // taken by the company: the amount may be below the commission
  useEffect(() => {
    if (!figuresOk) { setFg(null); return undefined; }
    let live = true;   // a slower answer for an earlier keystroke must not replace the answer for what is typed now
    const t = setTimeout(() => api(`/chit/groups/${group.id}/auctions/figures?${query}`).then(d => { if (live) setFg(d); }).catch(() => { if (live) setFg(null); }), 250);
    return () => { live = false; clearTimeout(t); };
  }, [group.id, query, figuresOk]);
  const save = async e => {
    e.preventDefault();
    if (problem || busy || (fg && !fg.ok)) return;
    setBusy(true); setError('');
    // The same dividend as the month before: likely copied, or the auction is not held yet. Recording it closes the month and members who paid less show as short.
    { const firstHere = (data.months.find(m => m.month === Number(f.month)) || {}).dividendFromId, same = f.type === 'auction' && !firstHere && fg && fg.ok ? sameDividendAsBefore(data.months, f.month, fg.dividendPaise) : 0;
      if (same && !window.confirm(L(`Check: the dividend ${paiseINR(same)} is the same as month ${Number(f.month) - 1}'s.\n\nRecord month ${f.month}'s auction only after it is really held. Once recorded, the month is closed: each member owes ${paiseINR(Math.round(data.group.valuePaise / data.group.months))} − ${paiseINR(same)}, and anyone who paid less shows as short (money collected so far is no longer an advance).\n\nRecord it?`,
        `சரிபார்க்கவும்: ஈவு ${paiseINR(same)} மாதம் ${Number(f.month) - 1}-இன் ஈவுக்குச் சமம்.\n\nஏலம் உண்மையில் நடந்த பின்பே மாதம் ${f.month}-இன் ஏலத்தைப் பதிவு செய்யவும். பதிவு செய்தால் அந்த மாதம் முடிந்ததாகும்; குறைவாகச் செலுத்தியவர்கள் பாக்கியாகக் காட்டப்படுவர்.\n\nபதிவு செய்யவா?`))) { setBusy(false); return; } }
    if (held && !window.confirm(L(`Record this auction as taken by the company in ${winner.name}'s name? The payout is kept by the company (no money paid now) and can pay later winners.`, `இந்த ஏலத்தை ${winner.name} பெயரில் நிறுவனம் எடுத்ததாகப் பதிவு செய்யவா? வழங்கல் தொகை நிறுவனத்திடம் இருக்கும்.`))) { setBusy(false); return; }
    if (isCo && !held && !window.confirm(L(`Record a company auction for ${winner.name}${give.on ? ` and money given out now (₹${give.principal})` : ''}? Other members' dues follow the group's usual rules.`, `${winner.name}-க்கு நிறுவன ஏலத்தைப் பதிவு செய்யவா${give.on ? ` மற்றும் இப்போது கொடுத்த பணம் (₹${give.principal})` : ''}? மற்ற உறுப்பினர்களின் நிலுவை வழக்கமான விதிகளின்படியே.`))) { setBusy(false); return; }
    try { await api(`/chit/groups/${group.id}/auctions`, 'POST', { ...auctionBody(f), ...(isCo && !held ? { company: { ...termsBody(ct), disbursement: giveBody(give) } } : {}), ...(held ? { heldByCompany: true } : {}) }); setCt(blankTerms()); setGive(blankGive()); setHeldCo(false); onSaved(); } catch (err) { setError(err.message); }
    setBusy(false);
  };
  if (!data.eligible.length) return <p className="note">{L('Everyone in this group has already won, or there is nobody in the group yet.', 'இந்த குழுவில் எல்லோரும் ஏற்கனவே வென்றுவிட்டனர், அல்லது குழுவில் இன்னும் யாரும் இல்லை.')}</p>;
  const shownFg = fg && fg.ok && fg.type === f.type ? fg : null;
  // A month that already has a standing winner: that first auction keeps setting the dividend.
  const chosen = data.months.find(m => m.month === Number(f.month)), first = chosen && chosen.dividendFromId ? chosen.auctions.find(a => a.id === chosen.dividendFromId) : null;
  return (
    <form className="entry-card" onSubmit={save} ref={form} style={{ scrollMarginTop: 12 }}>
      <div className="bid-grid">
        <label>{L('Type', 'வகை')}<select value={f.type} onChange={setType}>{Object.entries(AUCTION_TYPES).map(([k, v]) => <option key={k} value={k}>{tb(L, v)}</option>)}</select></label>
        <label>{L('Month', 'மாதம்')}<SearchSelect L={L} value={f.month} onChange={v => set('month')({ target: { value: v } })} options={data.months.map(m => ({ value: m.month, label: L(`Month ${m.month} · ${dateText(m.date)} · ${monthLine(m)}`, `மாதம் ${m.month} · ${dateText(m.date)} · ${tb(L, monthLine(m))}`) }))} /></label>
        <label>{f.type === 'company' ? L('Company member (takes the chit)', 'நிறுவன உறுப்பினர் (சீட்டை எடுப்பவர்)') : L('Winner', 'வெற்றியாளர்')}<SearchSelect L={L} value={f.memberId} onChange={v => set('memberId')({ target: { value: v } })} emptyLabel={L('Choose the winner', 'வெற்றியாளரைத் தேர்ந்தெடுங்கள்')} placeholder={L('Type a name', 'பெயரை எழுதுங்கள்')} options={winnerOptions(data.eligible, f.type).map(m => ({ value: m.id, label: tb(L, m.label) }))} /></label>
        {f.type === 'auction' && <label>{L('Auction amount (₹)', 'ஏலத் தொகை (₹)')}<input inputMode="decimal" value={f.amount} onChange={set('amount')} placeholder={L('For example 1,00,000', 'எ.கா. 1,00,000')} /></label>}
        {f.type !== 'company' && <label>{L('Commission %', 'கமிஷன் %')}<input inputMode="decimal" value={f.commissionPct} onChange={set('commissionPct')} placeholder={L('For example 3', 'எ.கா. 3')} /></label>}
        {f.type === 'last' && <label>{L('Interest %', 'வட்டி %')}<input inputMode="decimal" value={f.interestPct} onChange={set('interestPct')} placeholder={L('For example 2', 'எ.கா. 2')} /></label>}
      </div>
      {f.type === 'company' && <p className="note">{L(`Company chit: no auction. The company takes the full chit value ${paiseINR(data.group.valuePaise)}, with no commission and no dividend, so every member pays the full share.`, `நிறுவன சீட்டு: ஏலம் இல்லை. நிறுவனம் முழு சீட்டு மதிப்பான ${paiseINR(data.group.valuePaise)} எடுக்கிறது, கமிஷனும் ஈவும் இல்லை, அதனால் ஒவ்வொரு உறுப்பினரும் முழு தவணை செலுத்த வேண்டும்.`)}</p>}
      {f.type === 'last' && <p className="note">{L('Last month: no auction. The winner gets the chit value less the commission and the interest. The commission and the interest are company income: there is no dividend, so every member pays the full share.', 'கடைசி மாதம்: ஏலம் இல்லை. வெற்றியாளருக்கு சீட்டு மதிப்பிலிருந்து கமிஷனும் வட்டியும் கழித்து வழங்கப்படும். கமிஷனும் வட்டியும் நிறுவன வருமானம்; ஈவு இல்லை, அதனால் ஒவ்வொரு உறுப்பினரும் முழு தவணை செலுத்த வேண்டும்.')}</p>}
      {isCo && !held && <div className="panel" style={{ background: 'var(--sunk)', margin: '10px 0' }}>
        <h3 style={{ margin: 0 }}>{L('Company auction', 'நிறுவன ஏலம்')}</h3>
        <p className="note">{L(`${winner.name} is the company's member: it may win more than once, even in this month. Enter the terms agreed for the money it lends out; nothing is assumed from the auction amount. Settlements are recorded later in Company auctions.`, `${winner.name} நிறுவனத்தின் உறுப்பினர்: இந்த மாதத்திலும் மீண்டும் வெல்லலாம். கொடுக்கும் பணத்துக்கான ஒப்புக்கொண்ட விதிகளை உள்ளிடுங்கள்; ஏலத் தொகையிலிருந்து எதுவும் ஊகிக்கப்படாது. தீர்வுகள் பின்னர் நிறுவன ஏலங்களில் பதிவாகும்.`)} <Link to={companyPath()}>{L('Company auctions', 'நிறுவன ஏலங்கள்')}</Link></p>
        <TermsFields L={L} t={ct} set={setCt} />
        <label className="check" style={{ marginTop: 8 }}><input type="checkbox" checked={give.on} onChange={e => { const on = e.target.checked; setGive(g => ({ ...g, on })); }} /> {L('Money given out now (first disbursement)', 'இப்போது கொடுத்த பணம் (முதல் வழங்கல்)')}</label>
        {give.on && <div className="bid-grid">
          <label>{L('Principal given out (₹)', 'கொடுத்த அசல் (₹)')}<input inputMode="decimal" value={give.principal} onChange={e => { const v = e.target.value; setGive(g => ({ ...g, principal: v })); }} /></label>
          <label>{L('Interest kept back upfront (₹, optional)', 'முன்கூட்டியே பிடித்த வட்டி (₹, விருப்பம்)')}<input inputMode="decimal" value={give.interestKept} onChange={e => { const v = e.target.value; setGive(g => ({ ...g, interestKept: v })); }} /></label>
          <label>{L('Paid by', 'செலுத்தும் முறை')}<select value={give.mode} onChange={e => { const v = e.target.value; setGive(g => ({ ...g, mode: v })); }}>{['cash', 'upi', 'bank'].map(m => <option key={m} value={m}>{m === 'upi' ? 'UPI / GPay' : tb(L, MODE_TEXT[m])}</option>)}</select></label>
          <label>{L('Reference (optional)', 'குறிப்பு (விருப்பம்)')}<input value={give.reference} maxLength="80" onChange={e => { const v = e.target.value; setGive(g => ({ ...g, reference: v })); }} /></label>
          <label>{L('Date (blank: the auction date)', 'தேதி (காலி: ஏல தேதி)')}<input type="date" value={give.date} max={localToday()} onChange={e => { const v = e.target.value; setGive(g => ({ ...g, date: v })); }} /></label>
        </div>}
      </div>}
      {canHold && <label className="check" style={{ margin: '8px 0' }}><input type="checkbox" checked={heldCo} onChange={e => setHeldCo(e.target.checked)} /> {isCo ? L(`Taken by the company (${winner.name}) and kept: not lent out; the payout pays later winners`, `நிறுவனம் (${winner.name}) எடுத்து வைத்தது: கடனாக கொடுக்கவில்லை`) : L(`Taken by the company in ${winner.name}'s name (nobody else bid): the company keeps the payout`, `${winner.name} பெயரில் நிறுவனம் எடுத்தது (வேறு யாரும் ஏலம் கேட்கவில்லை): வழங்கல் தொகை நிறுவனத்திடம்`)}</label>}
      {held && <p className="note">{L('No money is paid out now. The company keeps the amount, and later winners (for example a month\'s second winner) can be paid from it.', 'இப்போது பணம் வழங்கப்படாது. தொகை நிறுவனத்திடம் இருக்கும்; பின்னர் வெற்றி பெறுபவர்களுக்கு இதிலிருந்து வழங்கலாம்.')}</p>}
      {data.group.requireGuarantorBeforePayout && winner && !isCo && !held && winner.kind !== 'seat' && f.type !== 'company' && <GuarantorCheck L={L} key={winner.id + winner.guarantor.verified} groupId={group.id} member={winner} guarantor={winner.guarantor} canEdit onSaved={onReload} />}
      {shownFg && <Figures L={L} fg={shownFg} auctionPaise={f.type === 'auction' ? parsePaise(f.amount) : shownFg.auctionPaise} />}
      {first && f.type === 'auction' && <p className="note">{L(`Month ${f.month} already has a winner, ${first.winnerName}. Their auction sets this month's dividend (${paiseINR(first.dividendPaise)}). This winner gets their net payable; their discount after commission${shownFg ? ` (${paiseINR(extraWinnerPaise(shownFg))})` : ''} is not shared as dividend, it is company income.`, `மாதம் ${f.month}-க்கு ஏற்கனவே ${first.winnerName} வெற்றியாளர். அவரது ஏலமே இந்த மாத ஈவைத் தீர்மானிக்கும் (${paiseINR(first.dividendPaise)}). இந்த வெற்றியாளருக்கு நிகர வழங்கல் கிடைக்கும்; கமிஷன் போக அவரது தள்ளுபடி${shownFg ? ` (${paiseINR(extraWinnerPaise(shownFg))})` : ''} ஈவாகப் பகிரப்படாது, அது நிறுவன வருமானம்.`)}</p>}
      {shownFg && shownFg.leftoverPaise > 0 && <p className="note">{L(`${paiseINR(shownFg.leftoverPaise)} does not divide evenly by the months and is given to no one.`, `${paiseINR(shownFg.leftoverPaise)} மாதங்களால் சமமாகப் பிரியாது, அது யாருக்கும் வழங்கப்படாது.`)}</p>}
      {fg && !fg.ok && <p className="neg" role="status">{fg.error}</p>}
      {problem && (f.amount || f.type !== 'auction') && <p className="note">{tb(L, problem)}</p>}
      {error && <p className="neg" role="alert">{error}</p>}
      <div className="row"><button className="btn pri" disabled={!!problem || busy || (fg && !fg.ok)}>{busy ? L('Saving…', 'சேமிக்கிறது…') : f.type === 'company' ? L('Save company chit', 'நிறுவன சீட்டைச் சேமி') : f.type === 'last' ? L('Save last month', 'கடைசி மாதத்தைச் சேமி') : L('Save auction', 'ஏலத்தைச் சேமி')}</button></div>
    </form>
  );
}

// Marking an auction already recorded as taken by the company in the winner's name (or undoing that), with a reason. Marking reverses the payouts already entered for it
// (no money really left) and keeps the whole net payable with the company; undoing is possible only while nothing has been paid from the kept money.
function HeldMark({ L, a, onClose, onDone, onError }) {
  const [reason, setReason] = useState(''), [busy, setBusy] = useState(false), mark = !a.heldByCompany;
  const paid = (a.payouts || []).filter(p => p.status === 'held'), blocked = mark ? paid.some(p => p.deductionPaise > 0 || p.fromHeldId) : (a.heldUsedPaise || 0) > 0;
  const save = async () => {
    if (busy || blocked || reason.trim().length < 5) return;
    setBusy(true);
    try { await api(`/chit/auctions/${a.id}/held`, 'POST', { held: mark, reason: reason.trim() }); await onDone(); } catch (e) { onError(e.message); }
    setBusy(false);
  };
  return (
    <div className="panel" style={{ margin: '10px 0', background: 'var(--sunk)' }}>
      <div className="head"><h3>{mark ? L(`Taken by the company · Month ${a.month} · ${a.winnerName}`, `நிறுவனம் எடுத்தது · மாதம் ${a.month} · ${a.winnerName}`) : L(`Not taken by the company · Month ${a.month} · ${a.winnerName}`, `நிறுவனம் எடுக்கவில்லை · மாதம் ${a.month} · ${a.winnerName}`)}</h3><button type="button" className="btn sm" onClick={onClose}>{L('Close', 'மூடு')}</button></div>
      {mark ? <p className="note">{L(`The company took this auction ${a.companyWin ? `(${a.winnerName})` : `in ${a.winnerName}'s name`} and keeps the payout ${paiseINR(a.netPayablePaise)}. Later winners can be paid from it.`, `இந்த ஏலத்தை ${a.winnerName} பெயரில் நிறுவனம் எடுத்தது; வழங்கல் ${paiseINR(a.netPayablePaise)} நிறுவனத்திடம் இருக்கும்.`)}
        {a.companyWin && a.company && <><br />{L(`It stops being company auction ${a.company.ref} (nothing is lent out on it), so it leaves the Company auctions register. If money was already given out or recovered on it, reverse those entries first.`, `இது நிறுவன ஏலம் ${a.company.ref} ஆக இருக்காது.`)}</>}
        {paid.length > 0 && !blocked && <><br /><b className="neg">{L(`${paid.length} payout${paid.length === 1 ? '' : 's'} entered for it (${paiseINR(paid.reduce((t, p) => t + p.amountPaise, 0))}) will be reversed, as no money really left.`, `இதற்குப் பதிவு செய்த ${paid.length} வழங்கல் (${paiseINR(paid.reduce((t, p) => t + p.amountPaise, 0))}) திரும்பப் பெறப்படும்.`)}</b></>}</p>
        : <p className="note">{L(`The kept payout is reversed and ${a.winnerName} is owed ${paiseINR(a.netPayablePaise)} again.`, `வைத்த வழங்கல் திரும்பப் பெறப்படும்; ${a.winnerName}-க்கு மீண்டும் ${paiseINR(a.netPayablePaise)} வழங்க வேண்டும்.`)}</p>}
      {blocked && <p className="neg" role="status">{mark ? L('A payout of this auction kept back the winner\'s dues or was paid from other kept money: reverse that payout first.', 'இந்த ஏலத்தின் ஒரு வழங்கலை முதலில் திரும்பப் பெறுங்கள்.') : L(`${paiseINR(a.heldUsedPaise)} of the kept money has been paid to other winners: reverse those payouts first.`, `வைத்த பணத்தில் ${paiseINR(a.heldUsedPaise)} மற்றவர்களுக்கு வழங்கப்பட்டது: அவற்றை முதலில் திரும்பப் பெறுங்கள்.`)}</p>}
      <div className="row"><input aria-label={L('Reason', 'காரணம்')} value={reason} placeholder={L('Why? (5+ letters)', 'ஏன்? (5+ எழுத்துகள்)')} onChange={e => setReason(e.target.value)} style={{ maxWidth: 320 }} />
        <button type="button" className="btn pri" disabled={busy || blocked || reason.trim().length < 5} onClick={save}>{busy ? L('Saving…', 'சேமிக்கிறது…') : mark ? L('Mark as taken by company', 'நிறுவனம் எடுத்ததாகக் குறி') : L('Undo: not taken by company', 'நிறுவனம் எடுக்கவில்லை எனத் திருத்து')}</button></div>
    </div>
  );
}

function MonthList({ L, data, canEdit, onChanged, onError }) {
  const [marking, setMarking] = useState(null), [open, setOpen] = useState(null), [pay, setPay] = useState(null), [rev, setRev] = useState(null), [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [fixing, setFixing] = useState(null), [showRev, setShowRev] = useState(false);
  const reverse = async a => {
    if (reason.trim().length < 5 || busy) return;
    setBusy(true);
    try { await api(`/chit/auctions/${a.id}/reverse`, 'POST', { reason: reason.trim() }); setRev(null); setReason(''); onChanged(); } catch (e) { onError(e.message); }
    setBusy(false);
  };
  const exportAuctions = () => ({ title: L(`Auctions · ${data.group.name}`, `ஏலங்கள் · ${data.group.name}`), subtitle: L(`${data.group.months} months`, `${data.group.months} மாதங்கள்`),
    columns: [{ label: L('Month', 'மாதம்'), num: true }, { label: L('Date', 'தேதி') }, { label: L('Winner', 'வெற்றியாளர்') }, { label: L('Auction', 'ஏலம்'), money: true }, { label: L('Commission', 'கமிஷன்'), money: true }, { label: L('Dividend', 'ஈவு'), money: true },
      { label: L('Net payable', 'நிகர வழங்கல்'), money: true }, { label: L('Winner\'s cost / month', 'வெற்றியாளர் செலவு / மாதம்') }, { label: L('Each pays', 'ஒவ்வொருவரும் செலுத்துவது'), money: true }, { label: L('Paid to winner', 'வெற்றியாளருக்கு வழங்கியது'), money: true }, { label: L('Still to pay', 'இன்னும் வழங்க வேண்டியது'), money: true }],
    rows: data.months.flatMap(m => (m.auctions.length ? m.auctions : [null]).map(a => (a
      ? [m.month, dateText(m.date), a.winnerName + (typeLabel(a.type) ? ` · ${tb(L, typeLabel(a.type))}` : '') + (a.status === 'reversed' ? L(' (reversed)', ' (திரும்பப் பெறப்பட்டது)') : ''), a.auctionPaise, a.commissionPaise, a.extraWinner ? 0 : a.dividendPaise, a.netPayablePaise, interestText(a.interestHundredths), a.extraWinner ? m.duePaise : a.contributionPaise, a.status === 'held' ? a.paidOutPaise : '', a.status === 'held' ? a.toPayPaise : '']
      : [m.month, dateText(m.date), L('No auction yet', 'இன்னும் ஏலம் இல்லை'), '', '', '', '', '', '', '', '']))) });
  const shown = open && data.months.flatMap(m => m.auctions).find(a => a.id === open), paying = pay && data.months.flatMap(m => m.auctions).find(a => a.id === pay);
  return (
    <>
    <div className="row" style={{ justifyContent: 'flex-end', margin: '6px 0' }}>{data.months.some(m => m.auctions.some(a => a.status === 'reversed')) && <label className="check"><input type="checkbox" checked={showRev} onChange={e => setShowRev(e.target.checked)} /> {L('Show deleted', 'நீக்கியவற்றைக் காட்டு')}</label>}<ExportBar L={L} make={exportAuctions} /></div>
    {marking && (() => { const a = data.months.flatMap(m => m.auctions).find(x => x.id === marking); return a && <HeldMark L={L} key={a.id} a={a} onClose={() => setMarking(null)} onDone={async () => { setMarking(null); await onChanged(); }} onError={onError} />; })()}
    {paying && <Payout L={L} key={paying.id + paying.payouts.length} a={paying} held={(data.held || []).filter(h => h.auctionId !== paying.id && h.leftPaise > 0)} canEdit={canEdit} onClose={() => setPay(null)} onChanged={onChanged} onVerified={onChanged} onError={onError} />}
    {fixing && (() => { const a = data.months.flatMap(m => m.auctions).find(x => x.id === fixing); return a && <EditAuction L={L} key={a.id} a={a} group={data.group} months={data.group.months} monthDate={(data.months.find(m => m.month === a.month) || {}).date || ''} onClose={() => setFixing(null)} onSaved={() => { setFixing(null); onChanged(); }} />; })()}
    {shown && <div className="panel" style={{ margin: '10px 0' }}><div className="head"><h3>{L(`Month ${shown.month}`, `மாதம் ${shown.month}`)} · {shown.winnerName}{typeLabel(shown.type) ? ` · ${tb(L, typeLabel(shown.type))}` : ''}</h3><button type="button" className="btn sm" onClick={() => setOpen(null)}>{L('Close', 'மூடு')}</button></div><Figures L={L} fg={shown} auctionPaise={shown.auctionPaise} />
      {(shown.bids || []).length > 0 && <details className="ar-bids"><summary>{L(`Bids in the room (${shown.bids.length})`, `அறையில் வந்த ஏலக் கேட்புகள் (${shown.bids.length})`)}</summary><ol>{shown.bids.map((b, i) => <li key={i}>{b.name} · {paiseINR(b.amountPaise)}{bidTime(b.at) ? ' · ' + bidTime(b.at) : ''}</li>)}</ol></details>}</div>}
    <div className="scroll"><table><thead><tr><th className="l">{L('Month', 'மாதம்')}</th><th className="l">{L('Winner', 'வெற்றியாளர்')}</th><th>{L('Auction', 'ஏலம்')}</th><th>{L('Commission', 'கமிஷன்')}</th><th>{L('Dividend', 'ஈவு')}</th><th>{L('Net payable', 'நிகர வழங்கல்')}</th><th title={L('What taking the chit early cost the winner, as a rate a month: (auction − commission) ÷ net payable ÷ months left. For information only; nothing is charged.', 'சீட்டை முன்கூட்டியே எடுத்ததற்கு வெற்றியாளருக்கு ஆன செலவு, மாத விகிதமாக: (ஏலம் − கமிஷன்) ÷ நிகர வழங்கல் ÷ மீதமுள்ள மாதங்கள். தகவலுக்கு மட்டும்; எதுவும் வசூலிக்கப்படாது.')}>{L('Winner\'s cost / month', 'வெற்றியாளர் செலவு / மாதம்')}</th><th>{L('Each pays', 'ஒவ்வொருவரும் செலுத்துவது')}</th><th>{L('Paid to winner', 'வெற்றியாளருக்கு வழங்கியது')}</th><th /></tr></thead>
      <tbody>{data.months.flatMap(m => { const list = showRev ? m.auctions : heldIn(m); return (list.length ? list : [null]).map((a, i) => a
        ? <tr key={a.id} style={a.status === 'reversed' ? { opacity: 0.55 } : undefined}><td className="l">{i === 0 ? L(`Month ${m.month} · ${dateText(m.date)}`, `மாதம் ${m.month} · ${dateText(m.date)}`) : ''}</td><td className="l">{a.winnerName}{a.company && !a.heldByCompany && <><br /><Link className="sub" to={companyPath('register', a.id)}>{L(`Company auction ${a.company.ref}`, `நிறுவன ஏலம் ${a.company.ref}`)}</Link></>}{a.heldByCompany && <><br /><span className="sub" style={{ background: 'var(--gold-soft)', color: 'var(--gold-ink)', padding: '0 4px', borderRadius: 4 }}>{L(`Taken by company · ${paiseINR(a.heldLeftPaise || 0)} still kept`, `நிறுவனம் எடுத்தது · ${paiseINR(a.heldLeftPaise || 0)} கையிருப்பு`)}</span></>}{typeLabel(a.type) && <><br /><span className="sub">{tb(L, typeLabel(a.type))}</span></>}{a.status === 'reversed' ? L(' (reversed)', ' (திரும்பப் பெறப்பட்டது)') : ''}</td><td>{a.type === 'company' ? '—' : paiseINR(a.auctionPaise)}</td><td>{paiseINR(a.commissionPaise)}</td><td>{a.extraWinner ? <span className="sub" style={{ whiteSpace: 'normal' }}>{L(`No dividend (first winner's applies) · company ${paiseINR(extraWinnerPaise(a))}`, `ஈவு இல்லை (முதல் வெற்றியாளருடையது) · நிறுவனம் ${paiseINR(extraWinnerPaise(a))}`)}</span> : paiseINR(a.dividendPaise)}</td><td>{paiseINR(a.netPayablePaise)}</td><td>{interestText(a.interestHundredths)}{a.type === 'last' && <><br /><span className="sub">{paiseINR(a.interestPaise)}</span></>}</td><td>{paiseINR(a.extraWinner ? m.duePaise : a.contributionPaise)}</td>
          <td className={a.status !== 'held' ? 'sub' : a.toPayPaise === 0 ? 'pos' : a.paidOutPaise ? '' : 'neg'} style={{ whiteSpace: 'normal' }}>{a.status !== 'held' ? '—' : a.heldByCompany && a.toPayPaise === 0 ? L('Kept by company', 'நிறுவனம் வைத்தது') : a.toPayPaise === 0 ? L('Paid in full', 'முழுதும் செலுத்தப்பட்டது') : a.paidOutPaise ? <>{paiseINR(a.paidOutPaise)}<br /><span className="sub">{L(`${paiseINR(a.toPayPaise)} to pay`, `${paiseINR(a.toPayPaise)} வழங்க வேண்டும்`)}</span></> : L('Not paid', 'வழங்கவில்லை')}</td>
          <td>{a.status === 'held' && (canEdit && a.toPayPaise > 0 || a.payouts.length > 0) && <button type="button" className={'btn sm' + (a.toPayPaise > 0 ? ' pri' : '')} aria-expanded={pay === a.id} onClick={() => setPay(p => (p === a.id ? null : a.id))}>{canEdit && a.toPayPaise > 0 ? L('Pay out', 'வழங்கு') : L('Payouts', 'வழங்கல்கள்')}</button>} <button type="button" className="btn sm" aria-expanded={open === a.id} onClick={() => setOpen(o => (o === a.id ? null : a.id))}>{L('Figures', 'கணக்கு')}</button> {canEdit && canCorrect() && a.status === 'held' && <><button type="button" className="btn sm" aria-expanded={fixing === a.id} onClick={() => setFixing(f => (f === a.id ? null : a.id))}>{L('Edit', 'திருத்து')}</button> </>}{canEdit && canCorrect() && a.status === 'held' && (a.heldByCompany || a.type === 'auction') && <><button type="button" className="btn sm" aria-expanded={marking === a.id} onClick={() => setMarking(x => (x === a.id ? null : a.id))}>{a.heldByCompany ? L('Not company', 'நிறுவனம் அல்ல') : L('Taken by company', 'நிறுவனம் எடுத்தது')}</button> </>}{a.edits && a.edits.length > 0 && <span className="sub">{L(`Corrected ${a.edits.length}×`, `${a.edits.length} முறை திருத்தப்பட்டது`)} </span>}{canEdit && canCorrect() && a.status === 'held' && (rev === a.id
            ? <span><input aria-label={L('Reason', 'காரணம்')} value={reason} placeholder={L('Why? (5+ letters)', 'ஏன்? (5+ எழுத்துகள்)')} onChange={e => setReason(e.target.value)} style={{ width: '10em' }} /> <button type="button" className="btn sm" disabled={busy || reason.trim().length < 5} onClick={() => reverse(a)}>{L('Delete', 'நீக்கு')}</button> <button type="button" className="btn sm" onClick={() => setRev(null)}>{L('No', 'வேண்டாம்')}</button></span>
            : <button type="button" className="btn sm" onClick={() => { setRev(a.id); setReason(''); }}>{L('Delete', 'நீக்கு')}</button>)}{a.status === 'reversed' && <span className="sub">{a.reverseReason}</span>}</td></tr>
        : <tr key={'m' + m.month}><td className="l">{L(`Month ${m.month} · ${dateText(m.date)}`, `மாதம் ${m.month} · ${dateText(m.date)}`)}</td><td className="l sub" colSpan="9">{L('No auction yet', 'இன்னும் ஏலம் இல்லை')}</td></tr>); })
}</tbody></table></div>
    </>
  );
}

// Correcting an auction's figures (a commission forgotten, a wrong amount or date): the same figures as when it was recorded are worked out again on the server and shown
// before saving, with what every member will owe for the month. A reason is needed; the old figures are kept with the auction (who, when, why).
function EditAuction({ L, a, group, months, monthDate = '', onClose, onSaved }) {
  // The auction date starts as the month's own auction date (the stored date is the day the auction was entered), unless someone already corrected the date by hand.
  const corrected = (a.edits || []).some(e => e.after && e.after.date), startDate = corrected ? a.date : monthDate || a.date;
  const [f, setF] = useState({ type: a.type, month: a.month, amount: String(a.auctionPaise / 100), commissionPct: bpText(a.commissionBp), interestPct: bpText(a.interestBp || 0), date: startDate }), [reason, setReason] = useState('');
  const [fg, setFg] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const set = k => e => { const v = e.target.value; setF(x => ({ ...x, [k]: v })); };
  const problem = auctionProblem({ ...f, memberId: a.winnerId }, group.valuePaise, months), query = figuresQuery(f) + (a.heldByCompany ? '&held=1' : '') + `&was=${a.auctionPaise / 100}`;
  useEffect(() => {
    if (problem) { setFg(null); return undefined; }
    let live = true;   // a slower answer for an earlier keystroke must not replace the answer for what is typed now
    const t = setTimeout(() => api(`/chit/groups/${group.id}/auctions/figures?${query}`).then(d => { if (live) setFg(d); }).catch(() => { if (live) setFg(null); }), 250);
    return () => { live = false; clearTimeout(t); };
  }, [group.id, query, problem]);
  const fresh = fg && fg.ok ? fg : null, changed = fresh && (fresh.commissionPaise !== a.commissionPaise || fresh.auctionPaise !== a.auctionPaise || (fresh.interestPaise || 0) !== (a.interestPaise || 0) || f.date !== a.date);
  const save = async () => {
    if (!window.confirm(L(`Correct month ${a.month} (${a.winnerName})? Each member will owe ${paiseINR(fresh.contributionPaise)} for this month instead of ${paiseINR(a.contributionPaise)}, on every screen. Payments already entered stay; members show short or excess by the difference.`,
      `மாதம் ${a.month} (${a.winnerName}) திருத்தவா? இந்த மாதம் ஒவ்வொருவரும் ${paiseINR(a.contributionPaise)}-க்குப் பதில் ${paiseINR(fresh.contributionPaise)} செலுத்த வேண்டும். ஏற்கனவே பதிவான பணம் அப்படியே; வேறுபாடு குறைவு / கூடுதலாகக் காட்டப்படும்.`))) return;
    setBusy(true); setError('');
    try { await api(`/chit/auctions/${a.id}`, 'PUT', { amount: f.type === 'auction' ? f.amount.replace(/,/g, '') : undefined, commissionPct: f.commissionPct, interestPct: f.type === 'last' ? f.interestPct : undefined, date: f.date, reason: reason.trim() }); onSaved(); }
    catch (e) { setError(e.message); }
    setBusy(false);
  };
  return (
    <div className="panel" style={{ margin: '10px 0', background: 'var(--sunk)' }}>
      <div className="head"><h3>{L(`Correct month ${a.month} · ${a.winnerName}`, `மாதம் ${a.month} திருத்தம் · ${a.winnerName}`)}</h3><button type="button" className="btn sm" onClick={onClose}>{L('Close', 'மூடு')}</button></div>
      <div className="bid-grid">
        {f.type === 'auction' && <label>{L('Auction amount (₹)', 'ஏலத் தொகை (₹)')}<input inputMode="decimal" value={f.amount} onChange={set('amount')} /></label>}
        {f.type !== 'company' && <label>{L('Commission %', 'கமிஷன் %')}<input inputMode="decimal" value={f.commissionPct} onChange={set('commissionPct')} placeholder={L('For example 3', 'எ.கா. 3')} /></label>}
        {f.type === 'last' && <label>{L('Interest %', 'வட்டி %')}<input inputMode="decimal" value={f.interestPct} onChange={set('interestPct')} /></label>}
        <label>{L('Auction date', 'ஏல தேதி')}<input type="date" value={f.date} onChange={set('date')} />{monthDate && monthDate !== a.date && !corrected && <span className="sub" style={{ textTransform: 'none', letterSpacing: 0 }}>{L(`The month's auction date. Entered on ${dateText(a.date)}.`, `மாதத்தின் ஏல தேதி. பதிவு செய்த நாள் ${dateText(a.date)}.`)}</span>}</label>
        <label>{L('Reason for the correction', 'திருத்தத்தின் காரணம்')}<input value={reason} maxLength="200" onChange={e => setReason(e.target.value)} placeholder={L('For example: forgot the 3% commission', 'எ.கா. 3% கமிஷன் விடுபட்டது')} /></label>
      </div>
      {problem && <p className="note">{tb(L, problem)}</p>}
      {fresh && <div className="scroll"><table><thead><tr><th className="l" /><th>{L('Commission', 'கமிஷன்')}</th><th>{L('Dividend', 'ஈவு')}</th><th>{L('Net payable', 'நிகர வழங்கல்')}</th><th>{L('Each member pays', 'ஒவ்வொருவரும் செலுத்துவது')}</th></tr></thead><tbody>
        <tr><td className="l">{L('Now', 'இப்போது')}</td><td>{paiseINR(a.commissionPaise)}</td><td>{paiseINR(a.dividendPaise)}</td><td>{paiseINR(a.netPayablePaise)}</td><td>{paiseINR(a.contributionPaise)}</td></tr>
        <tr><td className="l"><b>{L('After the correction', 'திருத்தத்துக்குப் பின்')}</b></td><td><b>{paiseINR(fresh.commissionPaise)}</b></td><td><b>{paiseINR(fresh.dividendPaise)}</b></td><td><b>{paiseINR(fresh.netPayablePaise)}</b></td><td><b>{paiseINR(fresh.contributionPaise)}</b></td></tr>
      </tbody></table></div>}
      {fresh && a.extraWinner && <p className="note">{L('This is an extra winner of the month: its dividend is not shared, so members\' dues do not change with it.', 'இது இந்த மாதத்தின் கூடுதல் வெற்றியாளர்: இதன் ஈவு பகிரப்படாது, எனவே உறுப்பினர் நிலுவை மாறாது.')}</p>}
      {a.edits && a.edits.length > 0 && <p className="note">{L('Earlier corrections', 'முந்தைய திருத்தங்கள்')}: {a.edits.map(e => `${dateText(e.at)} · ${e.by} · ${e.reason}`).join('; ')}</p>}
      {error && <p className="neg" role="alert">{error}</p>}
      <div className="row"><button type="button" className="btn pri" disabled={!!problem || !changed || busy || reason.trim().length < 5} onClick={save}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save correction', 'திருத்தத்தைச் சேமி')}</button>{fresh && !changed && <span className="sub">{L('Change a figure to correct it.', 'திருத்த ஒரு எண்ணை மாற்றுங்கள்.')}</span>}</div>
    </div>
  );
}

// The winner's payout: the net payable, what has been paid out (each entry, with Reverse) and what is still to pay; Pay out records an amount (all or part).
// Paying the winner. What the winner still owes for months already due can be kept back as a deduction: it settles that part of the payout and is entered as the
// winner's payments (oldest unpaid month first); the rest is paid in cash, UPI or bank.
export function Payout({ L, a, held = [], canEdit, onClose, onChanged, onVerified, onError }) {
  // The settlement can be paid in several payments at once (bank, UPI/GPay, cash): one line each, saved together as separate payouts.
  const [f, setF] = useState({ deduction: '', date: localToday(), fromHeldId: '', lines: [{ amount: String(a.toPayPaise / 100), mode: 'bank', note: '' }] }), [rev, setRev] = useState(null), [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [ed, setEd] = useState(null);
  const [owed, setOwed] = useState(null), [owedGroups, setOwedGroups] = useState([]), [funds, setFunds] = useState(null);
  useEffect(() => { if (canEdit && a.toPayPaise > 0) api(`/chit/funds?groupId=${encodeURIComponent(a.groupId)}`).then(setFunds).catch(() => setFunds(null)); }, [a.groupId, a.toPayPaise, canEdit]);
  useEffect(() => { if (canEdit && a.toPayPaise > 0) api(`/chit/members/${a.winnerId}/dues`).then(d => { setOwed(d.totals.shortPaise); setOwedGroups(d.groups || []); }).catch(() => setOwed(0)); }, [a.winnerId, a.toPayPaise, canEdit]);
  const read = t => (String(t || '').trim() ? parsePaise(t) : 0), { cashPaise: cash, body } = payoutLines(f.lines), ded = read(f.deduction);
  const problem = owed === null ? 'Loading…' : payoutProblem({ cashPaise: cash, deductionPaise: ded, toPayPaise: a.toPayPaise, owedPaise: owed });
  const waits = a.guarantorNeeded && !a.guarantor.verified;   // no money goes out before the guarantor is verified; a deduction alone still can
  const set = k => e => setF(v => ({ ...v, [k]: e.target.value }));
  const setLine = (i, k) => e => { const val = e.target.value; setF(v => ({ ...v, lines: v.lines.map((x, j) => (j === i ? { ...x, [k]: val } : x)) })); };
  const others = (lines, skip) => lines.reduce((t, x, j) => t + (j === skip ? 0 : read(x.amount) || 0), 0);
  // A new line starts with what is still left to pay after the deduction and the other lines.
  const addLine = () => setF(v => { const rest = a.toPayPaise - (read(v.deduction) || 0) - others(v.lines, -1); return { ...v, lines: [...v.lines, { amount: rest > 0 ? String(rest / 100) : '', mode: v.lines.some(x => x.mode === 'cash') ? 'upi' : 'cash', note: '' }] }; });
  const dropLine = i => setF(v => ({ ...v, lines: v.lines.filter((_, j) => j !== i) }));
  // Changing the deduction pays the rest: the last payment's amount follows (to pay − deduction − the other payments).
  const setDeduction = text => setF(v => { const d = String(text).trim() ? parsePaise(text) : 0, last = v.lines.length - 1, rest = d === null ? -1 : a.toPayPaise - d - others(v.lines, last);
    return { ...v, deduction: text, lines: rest >= 0 ? v.lines.map((x, j) => (j === last ? { ...x, amount: String(rest / 100) } : x)) : v.lines }; });
  const run = async (path, body, method = 'POST') => { setBusy(true); try { await api(path, method, body); setEd(null); await onChanged(); } catch (e) { onError(e.message); } setBusy(false); };
  const startEdit = x => { setRev(null); setEd({ id: x.id, amount: String((x.amountPaise - (x.deductionPaise || 0)) / 100), mode: x.mode || 'cash', date: x.date, note: x.note || '', reason: '', deduction: x.deductionPaise || 0 }); };
  const setE = k => e => { const val = e.target.value; setEd(v => ({ ...v, [k]: val })); };
  const clean = t => String(t || '').replace(/,/g, '').trim();
  const payouts = useDeleted(a.payouts, L);
  return (
    <div className="panel" style={{ margin: '10px 0', background: 'var(--sunk)' }}>
      <div className="head"><h3>{L(`Pay out · Month ${a.month} · ${a.winnerName}`, `வழங்கல் · மாதம் ${a.month} · ${a.winnerName}`)}</h3><button type="button" className="btn sm" onClick={onClose}>{L('Close', 'மூடு')}</button></div>
      <p className="note">{L(`Net payable ${paiseINR(a.netPayablePaise)} (${netText(a)}) · paid out ${paiseINR(a.paidOutPaise)} · `, `நிகர வழங்கல் ${paiseINR(a.netPayablePaise)} (${tb(L, netText(a))}) · வழங்கியது ${paiseINR(a.paidOutPaise)} · `)}<b>{a.toPayPaise ? L(`still to pay ${paiseINR(a.toPayPaise)}`, `இன்னும் வழங்க வேண்டியது ${paiseINR(a.toPayPaise)}`) : L('paid in full', 'முழுதும் செலுத்தப்பட்டது')}</b></p>
      {a.guarantorNeeded && <GuarantorCheck L={L} key={'g' + a.guarantor.verified} groupId={a.groupId} member={{ id: a.winnerId, name: a.winnerName }} guarantor={a.guarantor} canEdit={canEdit} onSaved={onVerified} />}
      {payouts.toggle && <div className="row" style={{ justifyContent: 'flex-end' }}>{payouts.toggle}</div>}
      {payouts.shown.length > 0 && <table><tbody>{payouts.shown.map(x => <tr key={x.id} style={x.status === 'reversed' ? { opacity: 0.55 } : undefined}>
        <td className="l">{dateText(x.date)}</td><td className="l">{x.mode ? tb(L, MODE_TEXT[x.mode]) : ''}{x.fromHeldId && <span className="sub">{L(' · from the money kept by the company', ' · நிறுவனம் வைத்த பணத்திலிருந்து')}</span>}{x.deductionPaise > 0 && <span className="sub">{x.mode ? ' · ' : ''}{L(`${paiseINR(x.deductionPaise)} deducted for dues`, `நிலுவைக்கு ${paiseINR(x.deductionPaise)} கழிக்கப்பட்டது`)}</span>}{x.note ? <span className="sub"> · {x.note}</span> : null}{x.status === 'reversed' ? <span className="sub"> · {L('reversed', 'திரும்பப் பெறப்பட்டது')}{x.reversedBy ? ` (${x.reversedByName || x.reversedBy})` : ''}: {x.reverseReason}</span> : null}{x.createdBy && <div className="sub">{L(`Entered by ${x.createdByName || x.createdBy}`, `பதிந்தவர் ${x.createdByName || x.createdBy}`)}</div>}</td><td>{paiseINR(x.amountPaise)}</td>
        <td>{canEdit && x.status === 'held' && x.mode !== 'company' && (ed && ed.id === x.id   // Edit: the Chit admin (an earlier day's needs the Owner's approval for it); Delete: the Owner
          ? <span className="sub">{L('Editing', 'திருத்துகிறது')}</span>
          : rev === x.id
          ? <span className="row" style={{ justifyContent: 'flex-end' }}><input aria-label={L('Reason', 'காரணம்')} value={reason} placeholder={L('Why? (5+ letters)', 'ஏன்? (5+ எழுத்துகள்)')} onChange={e => setReason(e.target.value)} style={{ width: '10em' }} /><button type="button" className="btn sm" disabled={busy || reason.trim().length < 5} onClick={() => run(`/chit/payouts/${x.id}/reverse`, { reason: reason.trim() })}>{L('Delete', 'நீக்கு')}</button><button type="button" className="btn sm" onClick={() => setRev(null)}>{L('No', 'வேண்டாம்')}</button></span>
          : <span className="row" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn sm" onClick={() => startEdit(x)}>{L('Edit', 'திருத்து')}</button>{canCorrect() && <button type="button" className="btn sm" onClick={() => { setRev(x.id); setReason(''); setEd(null); }}>{L('Delete', 'நீக்கு')}</button>}</span>)}</td></tr>)}</tbody></table>}
      {ed && <div className="panel" style={{ margin: '8px 0', background: 'var(--sunk)' }}>
        <div className="bid-grid">
          <label>{L('Amount paid (₹)', 'செலுத்திய தொகை (₹)')}<input inputMode="decimal" value={ed.amount} onChange={setE('amount')} /></label>
          <label>{L('Paid by', 'செலுத்தும் முறை')}<select value={ed.mode} onChange={setE('mode')}>{['cash', 'upi', 'bank'].map(m => <option key={m} value={m}>{m === 'upi' ? L('UPI / GPay', 'UPI / GPay') : tb(L, MODE_TEXT[m])}</option>)}</select></label>
          <label>{L('Date', 'தேதி')}<input type="date" value={ed.date} max={localToday()} onChange={setE('date')} /></label>
          <label>{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={ed.note} maxLength="200" onChange={setE('note')} /></label>
          <label>{L('Reason for the correction', 'திருத்தத்துக்கான காரணம்')}<input value={ed.reason} placeholder={L('Why? (5+ letters)', 'ஏன்? (5+ எழுத்துகள்)')} onChange={setE('reason')} /></label>
        </div>
        {ed.deduction > 0 && <p className="note" style={{ margin: '6px 0' }}>{L(`The ${paiseINR(ed.deduction)} deducted for dues stays as it is.`, `நிலுவைக்குக் கழித்த ${paiseINR(ed.deduction)} மாறாது.`)}</p>}
        <div className="row"><button type="button" className="btn pri" disabled={busy || ed.reason.trim().length < 5} onClick={() => run(`/chit/payouts/${ed.id}`, { amount: clean(ed.amount), mode: ed.mode, date: ed.date, note: ed.note, reason: ed.reason.trim() }, 'PUT')}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save correction', 'திருத்தத்தைச் சேமி')}</button><button type="button" className="btn sm" onClick={() => setEd(null)}>{L('Cancel', 'ரத்து')}</button></div>
      </div>}
      {canEdit && a.toPayPaise > 0 && <form onSubmit={e => { e.preventDefault(); if (!problem && !busy && !(waits && cash)) run(`/chit/auctions/${a.id}/payouts`, { ...body, deduction: clean(f.deduction), date: f.date, ...(f.fromHeldId ? { fromHeldId: f.fromHeldId } : {}) }); }}>
        {owed > 0 && <p className="note" style={{ margin: '4px 0 8px' }}><b className="neg">{L(`${a.winnerName} owes ${paiseINR(owed)} for months already due.`, `${a.winnerName} நிலுவை மாதங்களுக்கு ${paiseINR(owed)} தர வேண்டும்.`)}</b>{' '}
          <button type="button" className="btn sm" onClick={() => setDeduction(String(Math.min(owed, a.toPayPaise) / 100))}>{L(`Deduct ${paiseINR(Math.min(owed, a.toPayPaise))}`, `${paiseINR(Math.min(owed, a.toPayPaise))} கழி`)}</button></p>}
        {owed > 0 && <PendingDues groups={owedGroups} L={L} />}
        {!f.fromHeldId && <FundsNote funds={funds} payPaise={cash} L={L} />}
        {owed === 0 && <p className="note" style={{ margin: '4px 0 8px' }}>{L(`${a.winnerName} owes nothing for months already due.`, `${a.winnerName} நிலுவை எதுவும் இல்லை.`)}</p>}
        <div className="bid-grid">
          <label>{L('Deduction for unpaid dues (₹)', 'நிலுவைக்கான கழிவு (₹)')}<input inputMode="decimal" value={f.deduction} onChange={e => setDeduction(e.target.value)} placeholder="0" disabled={!owed} /></label>
          <label>{L('Date', 'தேதி')}<input type="date" value={f.date} max={localToday()} onChange={set('date')} /></label>
          {held.length > 0 && <label>{L('Paid from', 'எதிலிருந்து')}<select value={f.fromHeldId} onChange={e => { const id = e.target.value, h = held.find(x => x.auctionId === id);
            // From the kept money: one payment of what it can cover (the rest, if any, can be added as another line).
            setF(v => ({ ...v, fromHeldId: id, ...(h ? { lines: [{ ...v.lines[0], amount: String(Math.min(h.leftPaise, a.toPayPaise - (read(v.deduction) || 0)) / 100) }] } : {}) })); }}>
            <option value="">{L('The usual collection / company fund', 'வழக்கமான வசூல் / நிறுவன நிதி')}</option>
            {held.map(h => <option key={h.auctionId} value={h.auctionId}>{L(`Kept by company · month ${h.month} (${h.winnerName}) · ${paiseINR(h.leftPaise)} left`, `நிறுவனம் வைத்தது · மாதம் ${h.month} (${h.winnerName}) · ${paiseINR(h.leftPaise)} மீதம்`)}</option>)}
          </select></label>}
        </div>
        {f.fromHeldId && (() => { const h = held.find(x => x.auctionId === f.fromHeldId); return h && cash > h.leftPaise ? <p className="neg" role="status">{L(`Only ${paiseINR(h.leftPaise)} is left of the money kept on month ${h.month}.`, `மாதம் ${h.month}-இல் ${paiseINR(h.leftPaise)} மட்டுமே மீதம்.`)}</p> : null; })()}
        {f.lines.map((x, i) => <div key={i} className="bid-grid" style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
          <label>{f.lines.length > 1 ? L(`Payment ${i + 1}: amount (₹)`, `வழங்கல் ${i + 1}: தொகை (₹)`) : L('Amount paid (₹)', 'செலுத்திய தொகை (₹)')}<input inputMode="decimal" value={x.amount} onChange={setLine(i, 'amount')} /></label>
          <label>{L('Paid by', 'செலுத்தும் முறை')}<select value={x.mode} onChange={setLine(i, 'mode')}>{['cash', 'upi', 'bank'].map(m => <option key={m} value={m}>{m === 'upi' ? L('UPI / GPay', 'UPI / GPay') : tb(L, MODE_TEXT[m])}</option>)}</select></label>
          <label>{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={x.note} maxLength="200" onChange={setLine(i, 'note')} placeholder={L('For example: cheque no., bank ref., UPI ref.', 'எ.கா. காசோலை எண், வங்கி / UPI குறிப்பு எண்')} /></label>
          {f.lines.length > 1 && <div style={{ display: 'flex', alignItems: 'flex-end' }}><button type="button" className="btn sm" onClick={() => dropLine(i)}>{L('Remove this payment', 'இந்த வழங்கலை நீக்கு')}</button></div>}
        </div>)}
        {f.lines.length < 10 && <div className="row" style={{ marginTop: 8 }}><button type="button" className="btn sm" onClick={addLine}>{L('+ Add another payment (cash, UPI / GPay, bank)', '+ இன்னொரு வழங்கல் சேர் (ரொக்கம், UPI / GPay, வங்கி)')}</button></div>}
        {!problem && <p className="note" style={{ margin: '8px 0' }}>{L('Settlement', 'தீர்வு')}: {paiseINR(a.toPayPaise)}{ded > 0 && <> − <b>{paiseINR(ded)}</b> {L('deducted for dues', 'நிலுவைக்கு கழிவு')}</>} = <b>{paiseINR(cash)}</b> {L('paid', 'வழங்கல்')}{f.lines.filter(x => read(x.amount)).length > 1 && <> ({f.lines.filter(x => read(x.amount)).map(x => `${x.mode === 'upi' ? 'UPI' : tb(L, MODE_TEXT[x.mode])} ${paiseINR(read(x.amount))}`).join(' + ')})</>}{a.toPayPaise - cash - ded > 0 && <> · {L(`${paiseINR(a.toPayPaise - cash - ded)} still to pay after this`, `இதன் பின் இன்னும் ${paiseINR(a.toPayPaise - cash - ded)} வழங்க வேண்டும்`)}</>}</p>}
        {problem && problem !== 'Loading…' && <p className="neg">{L(problem, problem)}</p>}
        {waits && cash > 0 && <p className="neg" role="status">{L('Verify the guarantor in the box above to release this payout, or have the Owner turn the check off there if this group does not need it.', 'இந்தத் தொகையை வழங்க மேலே உள்ள பெட்டியில் ஜாமீன்தாரரைச் சரிபார்க்கவும்; இந்த குழுவுக்குத் தேவையில்லை என்றால், உரிமையாளர் அங்கே சரிபார்ப்பை நிறுத்தலாம்.')}</p>}
        <div className="row"><button className="btn pri" disabled={!!problem || busy || (waits && cash > 0)}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L(`Record settlement ${problem ? '' : paiseINR(cash + ded)}`, `தீர்வைப் பதிவு செய் ${problem ? '' : paiseINR(cash + ded)}`)}</button></div>
      </form>}
    </div>
  );
}

// The calculator's figures as tiles, and its graph: chit amount (chit value − commission), net payable, and the difference.
function Figures({ L, fg, auctionPaise }) {
  const bars = chartBars(fg), top = Math.max(1, ...bars.map(b => b.paise));
  return (
    <div style={{ margin: '10px 0' }}>
      <Tiles>{figureTiles(fg, auctionPaise).map(([k, v]) => <Tile key={k} label={tb(L, k)} value={v} />)}</Tiles>
      {bars.length > 0 && <figure style={{ margin: '12px 0 0' }} aria-label={L('Chit amount, net payable and difference', 'சீட்டுத் தொகை, நிகர வழங்கல் மற்றும் வேறுபாடு')}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 18, height: 150, borderBottom: '1px solid var(--line)', padding: '0 8px', maxWidth: 420 }}>
          {bars.map(b => <div key={b.key} title={`${tb(L, b.label)}: ${paiseINR(b.paise)}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
            <span className="sub" style={{ fontSize: 12, color: 'var(--ink)', whiteSpace: 'nowrap' }}>{paiseINR(b.paise)}</span>
            <div style={{ width: '100%', maxWidth: 64, height: `${Math.max(2, (b.paise / top) * 120)}px`, background: b.key === 'diff' ? 'var(--gold)' : 'var(--brand)', borderRadius: '4px 4px 0 0' }} />
          </div>)}
        </div>
        <div style={{ display: 'flex', gap: 18, padding: '4px 8px 0', maxWidth: 420 }}>{bars.map(b => <span key={b.key} className="sub" style={{ flex: 1, textAlign: 'center', fontSize: 12 }}>{tb(L, b.label)}</span>)}</div>
      </figure>}
    </div>
  );
}

// "Excess ₹7,000.00" as the word over the amount, so the column stays narrow on a phone.
const twoLines = t => { const i = t.indexOf(' '); return i < 0 ? t : <>{t.slice(0, i)}<br />{t.slice(i + 1)}</>; };

// Collection for a month: what each member owes (chit value ÷ months less the month's dividends) against what they have paid, with the excess or shortage. Collect records a
// payment (several add up); an excess can be moved to another month or to another group of the same person; every entry is listed and can be reversed. Worked out on the server.
// The latest month with an auction, else month 1: the month Collection opens on.
const latestMonth = data => { const held = data.months.filter(m => heldIn(m).length); return held.length ? held[held.length - 1].month : 1; };

// The Collection menu: the month's collection of one group (its months come from the auctions list).
// canCollect: may record payments (Chit, or a collector's 'Chit: record collections'); canEdit: may also correct, move and reverse them.
export function ChitCollection({ group, canEdit, canCollect = canEdit, toast, month, onMonth, L = ident }) {
  const [data, setData] = useState(null), [error, setError] = useState('');
  useEffect(() => { api(`/chit/groups/${group.id}/auctions`).then(setData).catch(e => setError(e.message)); }, [group.id]);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!data) return <div className="panel"><p className="note">{L('Loading…', 'ஏற்றப்படுகிறது…')}</p></div>;
  const m = Number(month) >= 1 && Number(month) <= data.months.length ? Number(month) : latestMonth(data);
  return <div className="panel"><Collection L={L} group={group} data={data} canEdit={canEdit} canCollect={canCollect} toast={toast} initialMonth={m} onMonth={onMonth} /></div>;
}

// Carried-forward figures in one cell: paid of due, and the balance (short in red, excess in green).
const cumCell = (L, paid = 0, due = 0, bal = 0) => <span style={{ whiteSpace: 'nowrap' }}>{paiseINR(paid)}<div className="sub">{L(`of ${paiseINR(due)}`, `${paiseINR(due)}-இல்`)}</div>
  <div className={bal < 0 ? 'neg' : bal > 0 ? 'pos' : 'sub'}>{bal < 0 ? L(`short ${paiseINR(-bal)}`, `குறைவு ${paiseINR(-bal)}`) : bal > 0 ? L(`advance ${paiseINR(bal)}`, `முன்பணம் ${paiseINR(bal)}`) : L('even', 'சரி')}</div></span>;

// The receipt of what was just collected from a member, to print. v: the answer to a payment. One made over several months is a linked receipt; otherwise the highest number of that member's payments.
export function savedReceipt(v, memberId) {
  const r = v.rows.find(x => x.memberId === memberId);
  if (v.saved && v.saved.linkId) return { linkId: v.saved.linkId, no: v.saved.receiptNo, name: r ? r.name : '' };
  const e = r && r.entries.filter(x => x.receiptNo).sort((a, b) => b.receiptNo.localeCompare(a.receiptNo, undefined, { numeric: true }))[0];
  return e ? { id: e.id, no: e.receiptNo, name: r.name } : null;
}
export const printSaved = async x => printReceipt(await api(x.linkId ? `/chit/collections/${x.linkId}/receipt` : `/chit/payments/${x.id}/receipt`));

function Collection({ L, group, data, canEdit, canCollect = canEdit, toast, initialMonth, onMonth }) {
  const [month, setMonthState] = useState(initialMonth || latestMonth(data)), setMonth = m => { setMonthState(m); onMonth?.(m); };
  const [c, setC] = useState(null), [open, setOpen] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [allMode, setAllMode] = useState('cash'), [entry, setEntry] = useState({ mode: 'cash', date: '' }), [allDate, setAllDate] = useState(''), [allWho, setAllWho] = useState(ME);
  useEffect(() => { setC(null); setOpen(null); setEntry(e => ({ ...e, date: '' })); setAllDate(''); api(`/chit/groups/${group.id}/collection/${month}`).then(x => { setC(x); setError(''); }).catch(e => setError(e.message)); }, [group.id, month]);
  // Ticking a member as an excess member: what they paid for the months whose auction is done counts as the excess total, still to pay them (taken off cash in hand in the reports).
  const setExcess = async (r, on) => { try { await api(`/chit/groups/${group.id}/excess-members`, 'POST', { memberId: r.memberId, excess: on }); setC(await api(`/chit/groups/${group.id}/collection/${month}`)); toast?.(on ? L(`${r.name} marked as an excess member`, `${r.name} கூடுதல் உறுப்பினர்`) : L(`${r.name} is no longer an excess member`, `${r.name} கூடுதல் உறுப்பினர் இல்லை`)); } catch (e) { setError?.(e.message); } };
  const [lastReceipt, setLastReceipt] = useState(null);
  const post = async (path, body, said, method = 'POST') => {
    setBusy(true); setError('');
    try {
      const v = await api(path, method, body); setC(v); setOpen(null);
      // A corrected payment of an old receipt that left money outside the chits takes from it (or gives back), so the receipt's total stays what was received.
      const kept = v.keptChangePaise ? (v.keptChangePaise < 0 ? L(` · ${paiseINR(-v.keptChangePaise)} taken from the old amount not in any chit`, ` · பழைய தொகையிலிருந்து ${paiseINR(-v.keptChangePaise)} எடுக்கப்பட்டது`) : L(` · ${paiseINR(v.keptChangePaise)} given back to the old amount not in any chit`, ` · பழைய தொகைக்கு ${paiseINR(v.keptChangePaise)} திரும்பியது`)) : '';
      toast?.(said + kept);
      setLastReceipt(path.endsWith('/payments') && body.memberId ? savedReceipt(v, body.memberId) : null);
      return true;
    } catch (e) { setError(e.message); return false; } finally { setBusy(false); }
  };
  const receipt = async id => { try { printReceipt(await api(`/chit/payments/${id}/receipt`)); } catch (e) { setError(e.message); } };
  const lastPrint = async x => { try { await printSaved(x); } catch (e) { setError(e.message); } };
  const base = `/chit/groups/${group.id}/collection/${month}`;
  const tone = p => (p > 0 ? 'pos' : p < 0 ? 'neg' : 'sub');
  // A finished month's money above its due is the member's advance for the next month (it moves there on the next month's auction date); in the last month, excess.
  const lastMonth = (c && c.group && c.group.months) || (data.months || []).length;
  // The member's shortage with the earlier months' shortage added (one figure to collect): this month's short (a finalized month) + what earlier months are short.
  const shortWithEarlier = r => { const prev = r.previousShortPaise || 0; if (!(prev > 0)) return null;
    const now = c && c.status === 'finalized' ? Math.max(0, -(r.balancePaise || 0)) : 0, months = (r.previousMonths || []).map(x => x.month).join(', ');
    return <div className="neg" style={{ fontSize: 12.5, marginTop: 2, whiteSpace: 'normal' }}>{now > 0 ? L(`+ earlier short ${paiseINR(prev)} (month ${months})`, `+ முந்தைய குறைவு ${paiseINR(prev)} (மாதம் ${months})`) : L(`earlier short ${paiseINR(prev)} (month ${months})`, `முந்தைய குறைவு ${paiseINR(prev)} (மாதம் ${months})`)}
      <br /><b>{L(`total short ${paiseINR(now + prev)}`, `மொத்த குறைவு ${paiseINR(now + prev)}`)}</b></div>; };
  const balText = (L, paise) => (paise > 0 && month < lastMonth ? L(`Advance for month ${month + 1} ${paiseINR(paise)}`, `மாதம் ${month + 1}-க்கு முன்பணம் ${paiseINR(paise)}`) : tb(L, balanceText(paise)));
  const toggle = (r, what) => setOpen(o => (o && o.id === r.memberId && o.what === what ? null : { id: r.memberId, what }));
  // The months this member still owes here, each with its last day without a late fee; and this month when its fee was taken.
  const lateMonths = r => { const owed = new Set([...(r.previousMonths || []).map(x => x.month), ...(r.balancePaise < 0 ? [month] : [])]); return ((r.late || {}).months || []).filter(x => owed.has(x.month) || (x.month === month && x.chargedPaise > 0)); };
  // Opens the receipt with an amount (null: the usual one); the same button again closes it.
  const openCollect = (r, paise) => setOpen(o => (o && o.id === r.memberId && o.what === 'collect' && o.paise === paise ? null : { id: r.memberId, what: 'collect', paise }));
  // Who still has to pay now: a daily or weekly member when behind, anyone else until a payment is entered.
  const toCollect = x => x.duePaise > 0 && (spreads(x.plan) ? x.plan.catchUpPaise > 0 : !x.entered);
  const notYet = c ? c.rows.filter(r => !r.entered && r.duePaise > 0 && !spreads(r.plan)) : [], spreadCount = c ? c.rows.filter(r => spreads(r.plan)).length : 0;
  const panelRef = useRef(null);
  useEffect(() => { if (open && panelRef.current) panelRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [open]);
  const payDate = localToday();   // money is dated the day it is received, so it shows on that day's Day report; change the date to key in an earlier collection
  const openPanel = r => {
    const nextRow = c.rows.find(x => x.memberId !== r.memberId && toCollect(x) && c.rows.indexOf(x) > c.rows.indexOf(r)) || c.rows.find(x => x.memberId !== r.memberId && toCollect(x));
    const save = (b, goNext, who) => post(base + '/payments', { memberId: r.memberId, ...b }, L('Payment collected', 'வசூல் செய்யப்பட்டது')).then(ok => { if (ok) { setEntry({ mode: b.mode, date: b.date }); if (goNext && nextRow) setOpen({ id: nextRow.memberId, what: 'collect', who }); } return ok; });   // the next member of the same round: the same collection person
    const notPaid = async b => { setBusy(true); setError(''); try { await api(`/chit/members/${r.memberId}/remarks`, 'POST', { ...b, groupId: group.id, month }); setC(await api(base)); setOpen(null); toast?.(L('Remark saved', 'குறிப்பு சேமிக்கப்பட்டது')); } catch (e) { setError(e.message); } setBusy(false); };
    const body = open.what === 'collect' ? <CollectForm L={L} r={r} month={month} modes={c.modes} busy={busy} startPaise={open.paise} canPickDate={canEdit} defaults={{ mode: entry.mode, date: entry.date || payDate, who: open.who }} onNotPaid={notPaid} nextName={nextRow ? nextRow.name : ''} onCancel={() => setOpen(null)} onSave={save} />
      : open.what === 'move' ? <MoveForm L={L} r={r} group={c.group} month={month} busy={busy} people={c.rows.filter(x => x.memberId !== r.memberId).map(x => ({ id: x.memberId, name: x.name }))} onCancel={() => setOpen(null)} onSave={b => post(base + '/move', { memberId: r.memberId, ...b }, L('Excess moved', 'கூடுதல் தொகை மாற்றப்பட்டது'))} />
      : <Entries L={L} r={r} groupId={group.id} group={c.group} month={month} canEdit={canEdit} busy={busy} onUndoMoves={why => post(`/chit/groups/${group.id}/members/${r.memberId}/undo-moves`, { reason: why, month }, L(`All moves of ${r.name} undone: the money is back where it was collected`, `${r.name}-இன் எல்லா மாற்றங்களும் ரத்து: பணம் வசூலித்த இடத்துக்குத் திரும்பியது`))} onMove={(e, b) => post(`/chit/payments/${e.id}/move`, b, L('Payment moved', 'பணம் மாற்றப்பட்டது'))} onClose={() => setOpen(null)} onReceipt={receipt} onReverse={(e, reason) => post(`/chit/payments/${e.id}/reverse`, { reason }, L('Deleted: taken off every total', 'நீக்கப்பட்டது: எல்லா மொத்தங்களிலிருந்தும்'))} onEdit={(e, b) => post(`/chit/payments/${e.id}`, b, L('Payment corrected', 'பணம் திருத்தப்பட்டது'), 'PUT')} />;
    return <tr className="open-row"><td colSpan={month > 1 ? 4 : 3}><div ref={panelRef} key={open.id + open.what + (open.paise || '')} className="open-panel">{body}</div></td></tr>;
  };
  return (
    <div style={{ marginTop: 18 }}>
      <div className="head"><h3>{L(`${group.name} · month ${month}`, `${group.name} · மாதம் ${month}`)}</h3>
        <span className="row"><button type="button" className="btn sm" disabled={month <= 1} onClick={() => setMonth(month - 1)} aria-label={L('Previous month', 'முந்தைய மாதம்')}>←</button>
          <label style={{ margin: 0 }}>{L('Month', 'மாதம்')} <SearchSelect L={L} ariaLabel={L('Month', 'மாதம்')} value={month} onChange={v => setMonth(Number(v))} options={data.months.map(m => ({ value: m.month, label: L(`Month ${m.month} · ${dateText(m.date)}`, `மாதம் ${m.month} · ${dateText(m.date)}`) }))} /></label>
          <button type="button" className="btn sm" disabled={month >= data.months.length} onClick={() => setMonth(month + 1)} aria-label={L('Next month', 'அடுத்த மாதம்')}>→</button></span></div>
      {c && canEdit && <BulkMove L={L} group={group} c={c} month={month} toast={toast} onDone={v => setC(v)} key={group.id + '|' + month} />}
      {c && c.status !== 'finalized' && <div className="note" role="status" style={{ background: 'var(--sunk)', padding: '8px 12px', borderRadius: 8 }}><b>{statusText(L, c.status)}</b>{' · '}{c.status === 'auction_pending'
        ? L(`the auction date has passed but no auction is recorded. The ${estimatedText(L)} of ${paiseINR(c.duePaise)} a member is not counted in the dues until the auction is recorded; what is paid now is kept as an advance for this month.`, `ஏல தேதி கடந்தும் ஏலம் பதிவாகவில்லை. ஒருவருக்கான ${paiseINR(c.duePaise)} மதிப்பிட்ட பங்கு ஏலம் பதிவாகும் வரை நிலுவையில் சேராது; இப்போது செலுத்துவது இந்த மாதத்தின் முன்பணமாக இருக்கும்.`)
        : L(`this month's auction date has not come. The ${estimatedText(L)} is ${paiseINR(c.duePaise)} a member and is not counted in the dues; what is paid now is an advance.`, `இந்த மாத ஏல தேதி வரவில்லை. மதிப்பிட்ட பங்கு ஒருவருக்கு ${paiseINR(c.duePaise)}, நிலுவையில் சேராது; இப்போது செலுத்துவது முன்பணம்.`)}
        {c.status === 'auction_pending' && canEdit && <> <Link to={`/chit/auction?g=${encodeURIComponent(group.id)}&m=${month}`}>{L('Record the auction', 'ஏலத்தைப் பதிவு செய்')}</Link></>}</div>}
      {error && <p className="neg" role="alert">{error}</p>}
      {lastReceipt && <div className="row" style={{ background: 'var(--good-soft)', padding: '8px 12px', borderRadius: 8, margin: '6px 0' }}>
        <span>{L('Payment saved for ', '')}<b>{lastReceipt.name}</b>{L('', ' வசூல் சேமிக்கப்பட்டது')}{L(' · receipt ', ' · ரசீது ')}<b>{lastReceipt.no}</b></span>
        <button type="button" className="btn sm pri" onClick={() => lastPrint(lastReceipt)}>{L('Print receipt', 'ரசீது அச்சிடு')}</button><button type="button" className="btn sm" onClick={() => setLastReceipt(null)}>{L('Close', 'மூடு')}</button></div>}
      {!c ? <p className="note">{L('Loading…', 'ஏற்றப்படுகிறது…')}</p> : <>
        <div className="row" style={{ justifyContent: 'space-between' }}><p className="note" style={{ margin: 0 }}>{tb(L, dueLine(c))}.</p>
          <ExportBar L={L} make={() => ({ title: L(`Collection · ${group.name} · Month ${month}`, `வசூல் · ${group.name} · மாதம் ${month}`), subtitle: `${dateText(c.date)} · ${tb(L, dueLine(c))}`,
            columns: [{ label: L('Member', 'உறுப்பினர்') }, { label: L('Payment plan', 'செலுத்தும் முறை') }, { label: L('Owes', 'செலுத்த வேண்டியது'), money: true }, { label: L('Paid', 'செலுத்தியது'), money: true }, { label: L('Excess (+) / short (−)', 'கூடுதல் (+) / குறைவு (−)'), money: true }, { label: L('Earlier months short', 'முந்தைய மாத குறைவு'), money: true }, { label: L('Total pending', 'மொத்த நிலுவை'), money: true }, { label: L('Status', 'நிலை') },
              { label: L('B/F due', 'முன் வரவு தவணை'), money: true }, { label: L('B/F paid', 'முன் வரவு செலுத்தியது'), money: true }, { label: L('B/F balance', 'முன் வரவு மீதி'), money: true },
              { label: L('From start: due', 'தொடக்கம் முதல் தவணை'), money: true }, { label: L('From start: paid', 'தொடக்கம் முதல் செலுத்தியது'), money: true }, { label: L('From start: balance', 'தொடக்கம் முதல் மீதி'), money: true }],
            rows: c.rows.map(r => [r.name, planText(r.paymentPlan, L), r.duePaise, r.paidPaise, r.balancePaise, r.previousShortPaise, r.pendingPaise, r.spare && !r.entered ? L('Spare place', 'மாற்று இடம்') : r.entered ? balText(L, r.balancePaise) : L('Not paid', 'செலுத்தவில்லை'), r.bfDuePaise, r.bfPaidPaise, r.bfBalancePaise, r.toDuePaise, r.toPaidPaise, r.toBalancePaise]),
            foot: [L('Total', 'மொத்தம்'), '', c.totals.duePaise, c.totals.paidPaise, c.totals.balancePaise, c.totals.previousShortPaise, c.totals.pendingPaise, tb(L, balanceText(c.totals.balancePaise)), c.totals.bfDuePaise, c.totals.bfPaidPaise, c.totals.bfBalancePaise, c.totals.toDuePaise, c.totals.toPaidPaise, c.totals.toBalancePaise] })} /></div>
        {!c.rows.length ? <p className="note">{L('Nobody is in this group yet.', 'இந்த குழுவில் இன்னும் யாரும் இல்லை.')}</p> : <div className="scroll"><table>
          <thead><tr><th className="l">{L('Member · paid', 'உறுப்பினர் · செலுத்தியது')}</th><th style={{ whiteSpace: 'normal' }}>{c.status === 'finalized' ? L('Excess / short', 'கூடுதல் / குறைவு') : L('Advance', 'முன்பணம்')}</th>
            {month > 1 && <th style={{ whiteSpace: 'normal' }}>{L(`Brought forward (months 1–${month - 1})`, `முன் வரவு (மாதம் 1–${month - 1})`)}</th>}<th style={{ whiteSpace: 'normal' }}>{L(`Total from the start (to month ${month})`, `தொடக்கம் முதல் மொத்தம் (மாதம் ${month} வரை)`)}</th></tr></thead>
          <tbody>{c.rows.map(r => {
            const o = open && open.id === r.memberId ? open.what : null, live = r.entries.filter(e => e.status === 'held').length;
            return <React.Fragment key={r.memberId}><tr style={o ? { background: 'var(--sunk)' } : undefined}><td className="l" style={{ whiteSpace: 'normal' }}><b>{r.name}</b> <PlanBadge L={L} plan={r.paymentPlan} /> <span className="sub">{L(`· paid ${paiseINR(r.paidPaise)}`, `· செலுத்தியது ${paiseINR(r.paidPaise)}`)}</span>{r.spare && <span className="sub"> · {L('spare place', 'மாற்று இடம்')}</span>}
              {(canEdit || r.excess) && <label className="check" style={{ margin: '2px 0 0', fontSize: 13 }}><input type="checkbox" checked={!!r.excess} disabled={!canEdit} onChange={e => setExcess(r, e.target.checked)} /> {L('Excess member', 'கூடுதல் உறுப்பினர்')}{r.excess && <span className="sub"> · {L(`paid ${paiseINR(r.paidAllPaise || 0)} in this group (still to pay them)`, `இந்த குழுவில் ${paiseINR(r.paidAllPaise || 0)} செலுத்தினார் (தர வேண்டியது)`)}</span>}</label>}
              {r.heldPaise > 0 && <div className="pos" style={{ fontSize: 13, marginTop: 2 }}>{L(`Old amount ${paiseINR(r.heldPaise)} is not in any chit`, `பழைய தொகை ${paiseINR(r.heldPaise)} எந்த சீட்டிலும் இல்லை`)} · <Link to={memberCollectPath(r.memberId)}>{L('Put it in a chit', 'சீட்டில் சேர்')}</Link></div>}
              {r.previousShortPaise > 0 && <div className="neg" style={{ fontSize: 13, marginTop: 2 }}>{carriedText(L, r)}{r.pendingPaise !== r.previousShortPaise && <> · <b>{L(`total pending ${paiseINR(r.pendingPaise)}`, `மொத்த நிலுவை ${paiseINR(r.pendingPaise)}`)}</b></>}</div>}
              {lateMonths(r).map(x => <div key={x.month} style={{ marginTop: 2 }}><LateLine L={L} x={x} days={r.late.extraGraceDays} note={r.late.graceNote} date={localToday()} month={x.month !== month} /></div>)}
              <PlanLine L={L} plan={r.plan} /><RemarkLine L={L} r={r.remark} dateText={dateText} />
              <div className="row" style={{ marginTop: 4, gap: 6 }}>
                {canCollect && spreads(r.plan) ? <PlanButtons L={L} plan={r.plan} open={o === 'collect'} onOpen={x => openCollect(r, x)} /> : canCollect && <button type="button" className={'btn sm' + (r.pendingPaise > 0 ? ' pri collect' : '')} aria-expanded={o === 'collect'} onClick={() => openCollect(r, null)}>{L('Collect', 'வசூல் செய்')}</button>}
                {canEdit && r.movablePaise > 0 && <button type="button" className="btn sm" aria-expanded={o === 'move'} onClick={() => toggle(r, 'move')}>{L('Move advance', 'முன்பணத்தை மாற்று')}</button>}
                {r.entries.length > 0 && <button type="button" className="btn sm ghost" aria-expanded={o === 'history'} onClick={() => toggle(r, 'history')}>{L(`${live} entr${live === 1 ? 'y' : 'ies'}`, `${live} பதிவு`)}</button>}
              </div></td>
              <td className={c.status === 'finalized' ? tone(r.balancePaise) : r.paidPaise > 0 ? 'pos' : 'sub'}>{r.spare && !r.entered ? <span className="sub">{L('Spare place · not counted', 'மாற்று இடம் · கணக்கில் இல்லை')}</span> : !r.entered ? <><span className="sub">{L('Not paid', 'செலுத்தவில்லை')}</span>{shortWithEarlier(r)}</> : <>{c.status === 'finalized' ? twoLines(balText(L, r.balancePaise)) : (r.paidPaise > 0 ? `${L('Advance', 'முன்பணம்')} ${paiseINR(r.paidPaise)}` : '—')}{shortWithEarlier(r)}</>}</td>
              {month > 1 && <td>{cumCell(L, r.bfPaidPaise, r.bfDuePaise, r.bfBalancePaise)}</td>}<td>{cumCell(L, r.toPaidPaise, r.toDuePaise, r.toBalancePaise)}</td></tr>{o && openPanel(r)}</React.Fragment>;
          })}</tbody>
          <tfoot><tr><th className="l" style={{ whiteSpace: 'normal' }}>{L(`Total (${c.rows.length}) · paid ${paiseINR(c.totals.paidPaise)}`, `மொத்தம் (${c.rows.length}) · செலுத்தியது ${paiseINR(c.totals.paidPaise)}`)}</th>
            <th className={tone(c.totals.balancePaise)}>{twoLines(tb(L, balanceText(c.totals.balancePaise)))}</th>
            {month > 1 && <th>{cumCell(L, c.totals.bfPaidPaise, c.totals.bfDuePaise, c.totals.bfBalancePaise)}</th>}<th>{cumCell(L, c.totals.toPaidPaise, c.totals.toDuePaise, c.totals.toBalancePaise)}</th></tr></tfoot>
        </table></div>}
        {c.totals.excessMembers > 0 && <p className="note"><b>{L(`Excess members ticked: ${c.totals.excessMembers} · excess total ${paiseINR(c.totals.excessOwedPaise)}`, `கூடுதல் உறுப்பினர்கள்: ${c.totals.excessMembers} · மொத்தம் ${paiseINR(c.totals.excessOwedPaise)}`)}</b>{L(' (what they paid for the months whose auction is done, still to pay them: taken off in the Daily summary and Company fund. Money paid for a month not auctioned yet is not counted.)', ' (ஏலம் முடிந்த மாதங்களுக்கு செலுத்தியது; தர வேண்டியது: கையிருப்பில் கழிக்கப்படும். ஏலம் நடக்காத மாதத்திற்கு செலுத்தியது சேராது.)')}</p>}
        {(c.totals.excessMembers > 0 || c.group.settledAt || c.group.allAuctioned) && <ExcessPanel L={L} group={group} c={c} canEdit={canEdit} toast={toast} onChanged={async () => setC(await api(`/chit/groups/${group.id}/collection/${month}`))} />}
        {c.rows.length > 0 && <p className="note">{L(`Owed by all ${c.rows.length}: ${paiseINR(c.totals.duePaise)} · paid ${paiseINR(c.totals.paidPaise)} · excess ${paiseINR(c.totals.excessPaise)} · shortage ${paiseINR(c.totals.shortagePaise)}${c.totals.previousShortPaise > 0 ? ` + earlier months ${paiseINR(c.totals.previousShortPaise)} = total shortage ${paiseINR(c.totals.shortagePaise + c.totals.previousShortPaise)}` : ''}`, `மொத்தம் ${c.rows.length} பேர் செலுத்த வேண்டியது: ${paiseINR(c.totals.duePaise)} · செலுத்தியது ${paiseINR(c.totals.paidPaise)} · கூடுதல் ${paiseINR(c.totals.excessPaise)} · குறைவு ${paiseINR(c.totals.shortagePaise)}${c.totals.previousShortPaise > 0 ? ` + முந்தைய மாதங்கள் ${paiseINR(c.totals.previousShortPaise)} = மொத்த குறைவு ${paiseINR(c.totals.shortagePaise + c.totals.previousShortPaise)}` : ''}`)}
          {c.totals.previousShortPaise > 0 && <b className="neg">{L(` · earlier months short ${paiseINR(c.totals.previousShortPaise)}`, ` · முந்தைய மாத குறைவு ${paiseINR(c.totals.previousShortPaise)}`)}{c.totals.pendingPaise !== c.totals.previousShortPaise && L(` · total pending ${paiseINR(c.totals.pendingPaise)}`, ` · மொத்த நிலுவை ${paiseINR(c.totals.pendingPaise)}`)}</b>}</p>}
        {todayLine(c.today, L) && <div className="note" style={{ margin: '4px 0' }}><b>{todayLine(c.today, L)}</b>
          {(c.today.byMember || []).length > 0 && <table style={{ marginTop: 4 }}><thead><tr><th className="l">{L('Paid today', 'இன்று செலுத்தியவர்')}</th><th>{L('Amount', 'தொகை')}</th><th className="l">{L('Filled', 'நிரப்பியது')}</th></tr></thead>
            <tbody>{c.today.byMember.map(x => <tr key={x.memberId}><td className="l">{x.name}</td><td>{paiseINR(x.totalPaise)}{x.lateFeePaise > 0 && <div className="sub">{L(`+ late fee ${paiseINR(x.lateFeePaise)}`, `+ தாமதக் கட்டணம் ${paiseINR(x.lateFeePaise)}`)}</div>}</td><td className="l" style={{ whiteSpace: 'normal' }}>{filledText(x.parts, L)}
              {(x.moves || []).map((mv, k) => <div key={k} className="sub" style={{ marginTop: 3 }}>{mv.kind === 'shortage'
                ? <>↳ <b>{paiseINR(mv.amountPaise)}</b> {L(`of month ${mv.from} reduced month ${mv.to}'s shortage`, `மாதம் ${mv.from}-இலிருந்து மாதம் ${mv.to} நிலுவையில் கழிந்தது`)}{mv.stillShortPaise != null && <> · {mv.stillShortPaise > 0 ? <span className="neg">{L(`month ${mv.to} still short ${paiseINR(mv.stillShortPaise)}`, `மாதம் ${mv.to} இன்னும் நிலுவை ${paiseINR(mv.stillShortPaise)}`)}</span> : <span className="pos">{L(`month ${mv.to} now paid up`, `மாதம் ${mv.to} முழுதும் செலுத்தப்பட்டது`)}</span>}</>}</>
                : <>↳ <b>{paiseINR(mv.amountPaise)}</b> {L(`excess of month ${mv.from} moved to month ${mv.to}`, `மாதம் ${mv.from} கூடுதல் மாதம் ${mv.to}-க்கு மாற்றப்பட்டது`)}</>}</div>)}</td></tr>)}</tbody></table>}</div>}
        {canCollect && spreadCount > 0 && notYet.length > 0 && <p className="note">{L(`The ${spreadCount} daily and weekly member${spreadCount === 1 ? '' : 's'} are left out of the button below: collect from them one by one.`, `தினசரி, வாராந்திர உறுப்பினர்கள் ${spreadCount} பேர் கீழே உள்ள பொத்தானில் சேர மாட்டார்கள்: தனித்தனியாக வசூலிக்கவும்.`)}</p>}
        {canCollect && notYet.length > 0 && <div className="row">
          <button type="button" className="btn" disabled={busy} onClick={() => post(base + '/payments', { all: true, mode: allMode, date: allDate || payDate, ...personBody(allWho) }, L(`${notYet.length} payments collected`, `${notYet.length} வசூல்கள் செய்யப்பட்டன`))}>{L(`Everyone not yet paid (${notYet.length}) paid ${paiseINR(c.duePaise)} each`, `இன்னும் செலுத்தாத அனைவரும் (${notYet.length}) தலா ${paiseINR(c.duePaise)} செலுத்தினர்`)}</button>
          <select aria-label={L('Paid by', 'செலுத்தும் முறை')} value={allMode} onChange={e => setAllMode(e.target.value)}>{c.modes.map(m => <option key={m} value={m}>{tb(L, MODE_TEXT[m])}</option>)}</select>
          {canEdit && <input type="date" aria-label={L('Paid on', 'செலுத்திய தேதி')} value={allDate || payDate} max={localToday()} onChange={e => e.target.value && setAllDate(e.target.value)} style={{ width: 'auto' }} />}
          <CollectionPerson L={L} value={allWho} onChange={setAllWho} />
          {notYet.some(r => lateParts([{ months: (r.late || {}).months, month }], allDate || payDate).length) && <span className="sub">{L('No late fee is added this way. To take one, use Collect on the member.', 'இப்படிப் பதிந்தால் தாமதக் கட்டணம் சேராது. கட்டணம் பெற, உறுப்பினரின் வசூல் செய் பொத்தானைப் பயன்படுத்தவும்.')}</span>}</div>}
      </>}
    </div>
  );
}

// Paying back the excess members (what they paid for the months auctioned) and settling a finished group so it leaves the Final report and daily sheets.
function ExcessPanel({ L, group, c, canEdit, toast, onChanged }) {
  const [form, setForm] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [list, setList] = useState(null);
  const owing = c.rows.filter(r => r.excess), settled = c.group.settledAt;
  useEffect(() => { api(`/chit/groups/${group.id}/excess-paybacks`).then(setList).catch(() => {}); }, [group.id, c.totals.excessPaidBackPaise]);
  const run = async (path, body, said) => { setBusy(true); setError(''); try { await api(path, 'POST', body); toast?.(said); setForm(null); await onChanged(); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  const set = k => e => setForm(v => ({ ...v, [k]: e.target.value }));
  const back = (list && list.paybacks || []).filter(x => x.status === 'held');
  return (
    <div className="note" style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}>
      {settled && <p><b className="pos">{L(`Settled on ${settled}: this group is out of the daily sheets from that day.`, `${settled} அன்று முடிக்கப்பட்டது: அந்த நாளிலிருந்து தினசரி தாள்களில் வராது.`)}</b>
        {canEdit && isSuperAdmin() && <> <button className="btn" disabled={busy} onClick={() => run(`/chit/groups/${group.id}/unsettle`, {}, L('Group is back in the reports', 'குழு மீண்டும் அறிக்கைகளில்'))}>{L('Undo settle', 'முடித்ததை திரும்பப்பெறு')}</button></>}</p>}
      {owing.length > 0 && <div>
        <b>{L('Pay back excess members', 'கூடுதல் உறுப்பினர்களுக்கு திருப்பிக் கொடு')}</b>
        {owing.map(r => <div key={r.memberId} className="row" style={{ alignItems: 'center' }}>
          <span>{r.name}: {L('to pay back', 'தர வேண்டியது')} <b>{paiseINR(r.excessOwedPaise)}</b>{r.paidBackPaise > 0 && <span className="sub"> · {L(`paid back ${paiseINR(r.paidBackPaise)}`, `திருப்பியது ${paiseINR(r.paidBackPaise)}`)}</span>}</span>
          {canEdit && r.excessOwedPaise > 0 && !settled && <button className="btn" onClick={() => setForm({ memberId: r.memberId, name: r.name, amount: String(r.excessOwedPaise / 100), mode: 'cash', date: localToday(), note: '' })}>{L('Pay back', 'திருப்பிக் கொடு')}</button>}
        </div>)}
        {form && <form onSubmit={e => { e.preventDefault(); if (!busy) run(`/chit/groups/${group.id}/excess-paybacks`, { ...form, amount: form.amount.replace(/,/g, '') }, L(`Paid back to ${form.name}`, `${form.name}-க்கு திருப்பிக் கொடுக்கப்பட்டது`)); }}>
          <div className="bid-grid" style={{ alignItems: 'end' }}>
            <label>{L(`Amount to ${form.name} (₹)`, `${form.name}-க்கு தொகை (₹)`)}<input inputMode="decimal" value={form.amount} onChange={set('amount')} autoFocus /></label>
            <label>{L('Paid by', 'செலுத்தும் முறை')}<select value={form.mode} onChange={set('mode')}>{['cash', 'upi', 'bank'].map(m => <option key={m} value={m}>{m.toUpperCase()}</option>)}</select></label>
            <label>{L('Date', 'தேதி')}<input type="date" value={form.date} max={localToday()} onChange={set('date')} /></label>
            <label>{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={form.note} maxLength="200" onChange={set('note')} /></label>
          </div>
          <div className="row"><button className="btn pri" disabled={busy || !(parsePaise(form.amount) > 0)}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save payback', 'திருப்பிக் கொடுத்ததைச் சேமி')}</button>
            <button type="button" className="btn" onClick={() => setForm(null)}>{L('Cancel', 'ரத்து செய்')}</button></div>
        </form>}
      </div>}
      {back.length > 0 && <div className="sub">{L('Paid back: ', 'திருப்பியது: ')}{back.map((x, i) => <span key={x.id}>{i ? ' · ' : ''}{x.memberName} {paiseINR(x.amountPaise)} {x.mode} {x.date}
        {canEdit && canCorrect() && !settled && <button className="btn" style={{ marginLeft: 4 }} disabled={busy} onClick={() => { const reason = window.prompt(L('Reason for reversing this payback (min 5 characters)', 'இதை ரத்து செய்ய காரணம் (குறைந்தது 5 எழுத்துகள்)')); if (reason) run(`/chit/excess-paybacks/${x.id}/reverse`, { reason }, L('Payback reversed', 'ரத்து செய்யப்பட்டது')); }}>{L('Reverse', 'ரத்து')}</button>}</span>)}</div>}
      {canEdit && !settled && c.group.allAuctioned && <p><button className="btn" disabled={busy} onClick={() => { if (window.confirm(L('Settle this group? It leaves the daily sheets from today (you can undo this).', 'இந்த குழுவை முடிக்கவா? இன்று முதல் தினசரி தாள்களில் வராது (திரும்பப்பெறலாம்).'))) run(`/chit/groups/${group.id}/settle`, {}, L('Group settled', 'குழு முடிக்கப்பட்டது')); }}>{L('Settle group', 'குழுவை முடி')}</button>
        <span className="sub"> {L('Closes the group once nothing is open: no dues, winners paid, excess members paid back.', 'எதுவும் நிலுவையில் இல்லாதபோது குழுவை முடிக்கும்.')}</span></p>}
      {error && <p className="neg">{error}</p>}
    </div>
  );
}

// The amount starts at everything pending: this month's balance plus any earlier month's shortage. Sent with carry, the server pays the oldest month first.
// A daily or weekly member's starts at what is missed up to today, and all of it goes to this month unless Pay earlier months first is ticked. startPaise: the amount of the button that opened it.
export function CollectForm({ L, r, month, modes, busy, defaults, nextName = '', startPaise = null, onSave, onNotPaid, onCancel, canPickDate = true }) {   // canPickDate: collectors key in today only
  const owe = r.pendingPaise != null ? r.pendingPaise : Math.max(0, -r.balancePaise);
  const spread = spreads(r.plan), start = startPaise || (spread ? openingPaise(r.plan) : owe), [carry, setCarry] = useState(!spread), askEarlier = spread && r.previousShortPaise > 0;
  const [f, setF] = useState({ amount: start ? String(start / 100) : '', mode: defaults.mode, date: defaults.date, note: '' }), set = k => e => setF(v => ({ ...v, [k]: e.target.value }));
  const [who, setWho] = useState(defaults.who || ME), [notPaid, setNotPaid] = useState(false);
  const p = parsePaise(f.amount), ok = p > 0, split = carry && r.previousShortPaise > 0 && ok ? splitOldestFirst(r.previousMonths, p) : null;
  // Past the last day of a month this pays: its late fee, added unless the switch is turned off for this receipt.
  const [applyFee, setApplyFee] = useState(true), late = ok ? lateParts((split || [{ month }]).map(x => ({ months: (r.late || {}).months, month: x.month || month })), f.date) : [];
  const send = goNext => onSave({ ...f, amount: f.amount.replace(/,/g, ''), carry, lateFee: applyFee ? String(feeTotal(late) / 100) : '0', ...personBody(who) }, goNext, who);
  const head = <><b>{L(`Collect from ${r.name}`, `${r.name}-இடம் வசூல் செய்`)}</b>{owe > 0 && !spread && <span className="sub"> · {L(`still to pay ${paiseINR(owe)}`, `இன்னும் செலுத்த வேண்டியது ${paiseINR(owe)}`)}</span>}<div><PaidSwitch L={L} notPaid={notPaid} onChange={setNotPaid} /></div></>;
  if (notPaid) return <div>{head}<NotPaidForm L={L} who={who} onWho={setWho} busy={busy} today={localToday()} onSave={onNotPaid} onCancel={onCancel} /></div>;
  return (
    <form onSubmit={e => { e.preventDefault(); if (ok && !busy) send(false); }}>
      {head}
      <PlanLine L={L} plan={r.plan} />
      <QuickChips L={L} plan={r.plan} paise={p} onPick={x => { setF(v => ({ ...v, amount: String(x.paise / 100) })); setCarry(x.carry); }} />
      {askEarlier && <label className="check"><input type="checkbox" checked={carry} onChange={e => setCarry(e.target.checked)} /> {L(`Pay earlier months first (short ${paiseINR(r.previousShortPaise)})`, `முந்தைய மாதங்களுக்கு முதலில் (குறைவு ${paiseINR(r.previousShortPaise)})`)}</label>}
      {spread && ok && !carry && p > r.plan.remainingPaise && <p className="note" style={{ margin: '4px 0' }}>{L(`${paiseINR(p - r.plan.remainingPaise)} more than this month's balance of ${paiseINR(r.plan.remainingPaise)}: it is kept as an advance.`, `இந்த மாத மீதி ${paiseINR(r.plan.remainingPaise)}-ஐ விட ${paiseINR(p - r.plan.remainingPaise)} அதிகம்: முன்பணமாக இருக்கும்.`)}</p>}
      {split && <p className="note" style={{ margin: '4px 0' }}>{L('Pays ', 'செலுத்துவது: ')}{split.map((x, i) => <span key={i}>{i ? ', ' : ''}{x.month ? L(`month ${x.month} short ${paiseINR(x.amountPaise)}`, `மாதம் ${x.month} குறைவு ${paiseINR(x.amountPaise)}`) : L(`this month ${paiseINR(x.amountPaise)}`, `இந்த மாதம் ${paiseINR(x.amountPaise)}`)}</span>)}{L(' — oldest first, one receipt.', ' — பழையது முதலில், ஒரே ரசீது.')}</p>}
      <div className="bid-grid" style={{ alignItems: 'end' }}>
        <label>{L('Amount (₹)', 'தொகை (₹)')}<input inputMode="decimal" value={f.amount} onChange={set('amount')} autoFocus /></label>
        <label>{L('Paid by', 'செலுத்தும் முறை')}<select value={f.mode} onChange={set('mode')}>{modes.map(m => <option key={m} value={m}>{tb(L, MODE_TEXT[m])}</option>)}</select></label>
        {canPickDate && <label>{L('Date', 'தேதி')}<input type="date" value={f.date} max={localToday()} onChange={set('date')} /></label>}
        <label>{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={f.note} maxLength="200" onChange={set('note')} /></label>
        <CollectionPerson L={L} value={who} onChange={setWho} />
      </div>
      <ApplyLateFee L={L} late={late} on={applyFee} onChange={setApplyFee} paise={p || 0} />
      <div className="row"><button className="btn pri collect" disabled={!ok || busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save payment', 'வசூலைச் சேமி')}</button>
        {nextName && <button type="button" className="btn pri collect" disabled={!ok || busy} onClick={() => send(true)}>{L(`Save & next: ${nextName}`, `சேமித்து அடுத்தது: ${nextName}`)}</button>}
        <button type="button" className="btn" onClick={onCancel}>{L('Cancel', 'ரத்து செய்')}</button></div>
    </form>
  );
}

// Bulk move: many members' payments entered in this month that belong to another month (next month's collection sitting here), listed by collection date,
// ticked or unticked, and moved together. The whole lot can be undone at once (Undo this bulk move); Delete on one move puts back that one.
function BulkMove({ L, group, c, month, toast, onDone }) {
  // This group, or another group some of its members are in (only those members' payments can go there).
  const groups = [{ id: group.id, name: L('This group', 'இந்த குழு'), months: c.group.months }, ...[...new Map(c.rows.flatMap(r => r.otherGroups || []).map(x => [x.id, x])).values()].sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }))];
  const [on, setOn] = useState(false), [f, setF] = useState({ group: group.id, to: Math.min(month + 1, c.group.months) === month ? (month > 1 ? 1 : 2) : Math.min(month + 1, c.group.months), from: c.date || '', till: localToday() });
  const tg = groups.find(x => x.id === f.group) || groups[0], other = tg.id !== group.id;
  const months = Array.from({ length: tg.months }, (_, i) => i + 1).filter(m => other || m !== month);
  const [list, setList] = useState(null), [pick, setPick] = useState({}), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [last, setLast] = useState(null);
  const load = async () => {
    setErr(''); setList(null);
    try { const x = await api(`/chit/groups/${group.id}/bulk-move?fromMonth=${month}&toMonth=${f.to}&from=${f.from || ''}&to=${f.till || ''}${other ? '&toGroupId=' + tg.id : ''}`); setList(x); setPick(Object.fromEntries(x.rows.map(r => [r.id, true]))); }
    catch (e) { setErr(e.message); }
  };
  const chosen = list ? list.rows.filter(r => pick[r.id]) : [], total = chosen.reduce((t, r) => t + r.leftPaise, 0);
  const go = async () => {
    if (!chosen.length || busy) return;
    if (!window.confirm(L(`Move ${chosen.length} payment(s) of ${new Set(chosen.map(r => r.memberId)).size} member(s), ${paiseINR(total)} in all, from month ${month} to ${other ? tg.name + ' ' : ''}month ${f.to}? Month ${month} goes down by that much. "Undo this bulk move" puts it all back.`,
      `${chosen.length} வசூல்களை (${paiseINR(total)}) மாதம் ${month}-இலிருந்து மாதம் ${f.to}-க்கு மாற்றவா? "இந்த மொத்த மாற்றத்தை ரத்து செய்" எல்லாவற்றையும் திருப்பும்.`))) return;
    setBusy(true); setErr('');
    try {
      const v = await api(`/chit/groups/${group.id}/bulk-move`, 'POST', { fromMonth: month, toMonth: f.to, ...(other ? { toGroupId: tg.id } : {}), paymentIds: chosen.map(r => r.id) });
      onDone(v); setLast(v.bulk); setList(null);
      toast?.(L(`Moved ${v.bulk.moved} payment(s), ${paiseINR(v.bulk.amountPaise)}, to ${other ? v.bulk.toGroupName + ' ' : ''}month ${v.bulk.toMonth}${v.bulk.skipped.length ? ` · ${v.bulk.skipped.length} skipped` : ''}`, `${v.bulk.moved} வசூல்கள் மாதம் ${v.bulk.toMonth}-க்கு மாற்றப்பட்டன`));
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const undo = async () => {
    if (!last || busy || !window.confirm(L(`Undo this bulk move (${last.moved} payment(s), ${paiseINR(last.amountPaise)})? Everything goes back to month ${last.fromMonth}.`, `இந்த மொத்த மாற்றத்தை ரத்து செய்யவா? எல்லாம் மாதம் ${last.fromMonth}-க்குத் திரும்பும்.`))) return;
    setBusy(true); setErr('');
    try { const v = await api(`/chit/bulk-moves/${last.bulkId}/undo`, 'POST', {}); onDone(v); setLast(null); toast?.(L('Bulk move undone', 'மொத்த மாற்றம் ரத்து செய்யப்பட்டது')); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  if (!on) return <div className="row" style={{ margin: '0 0 8px', justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={() => setOn(true)}>{L('Bulk move…', 'மொத்தமாக மாற்று…')}</button>
    {last && <><span className="sub">{L(`Last bulk move: ${last.moved} payment(s) to ${last.toGroupId && last.toGroupId !== group.id ? last.toGroupName + ' ' : ''}month ${last.toMonth}`, `கடைசி மொத்த மாற்றம்: மாதம் ${last.toMonth}`)}</span><button type="button" className="btn sm" disabled={busy} onClick={undo}>{L('Undo this bulk move', 'இந்த மொத்த மாற்றத்தை ரத்து செய்')}</button></>}</div>;
  return (
    <div className="panel" style={{ margin: '8px 0', padding: 12, background: 'var(--sunk)' }}>
      <div className="head"><b>{L(`Bulk move: payments entered in month ${month} that belong to another month`, `மொத்த மாற்றம்: மாதம் ${month}-இல் பதிந்த பிற மாத வசூல்கள்`)}</b><button type="button" className="btn sm" onClick={() => { setOn(false); setList(null); }}>{L('Close', 'மூடு')}</button></div>
      <div className="bid-grid" style={{ alignItems: 'end' }}>
        {groups.length > 1 && <label>{L('Move to group', 'எந்த குழுவுக்கு')}<select value={tg.id} onChange={e => { const n = groups.find(x => x.id === e.target.value); setF({ ...f, group: n.id, to: n.id === group.id ? (month < c.group.months ? month + 1 : 1) : Math.min(month, n.months) }); setList(null); }}>{groups.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
        <label>{L('Move to month', 'எந்த மாதத்துக்கு')}<select value={f.to} onChange={e => { setF({ ...f, to: Number(e.target.value) }); setList(null); }}>{months.map(m => <option key={m} value={m}>{L(`Month ${m}`, `மாதம் ${m}`)}</option>)}</select></label>
        <label>{L('Collected from', 'வசூல் தேதி முதல்')}<input type="date" value={f.from} onChange={e => { setF({ ...f, from: e.target.value }); setList(null); }} /></label>
        <label>{L('Collected till', 'வசூல் தேதி வரை')}<input type="date" value={f.till} max={localToday()} onChange={e => { setF({ ...f, till: e.target.value }); setList(null); }} /></label>
        <button type="button" className="btn pri" onClick={load}>{L('Show payments', 'வசூல்களைக் காட்டு')}</button>
      </div>
      {list && list.leftOut && list.leftOut.payments > 0 && <p className="note">{L(`${list.leftOut.payments} payment(s) of ${list.leftOut.members} member(s) (${paiseINR(list.leftOut.amountPaise)}) are left out: those members are not in ${tg.name}.`, `${list.leftOut.members} உறுப்பினர்கள் ${tg.name}-இல் இல்லை: அவர்களின் ${list.leftOut.payments} வசூல்கள் விடப்பட்டன.`)}</p>}
      {list && (list.rows.length === 0 ? <p className="note">{L('No payments in this month for those dates.', 'அந்த தேதிகளில் இந்த மாதத்தில் வசூல் இல்லை.')}</p> : <>
        <div className="scroll"><table style={{ marginTop: 8 }}><thead><tr><th><input type="checkbox" aria-label={L('All', 'அனைத்தும்')} checked={chosen.length === list.rows.length} onChange={e => setPick(Object.fromEntries(list.rows.map(r => [r.id, e.target.checked])))} /></th>
          <th className="l">{L('Member', 'உறுப்பினர்')}</th><th className="l">{L('Collected', 'வசூல் தேதி')}</th><th className="l">{L('Receipt', 'ரசீது')}</th><th>{L('Amount to move', 'மாற்றும் தொகை')}</th></tr></thead>
          <tbody>{list.rows.map(r => <tr key={r.id}><td><input type="checkbox" aria-label={r.name} checked={!!pick[r.id]} onChange={e => setPick(p => ({ ...p, [r.id]: e.target.checked }))} /></td>
            <td className="l">{r.name}</td><td className="l">{dateText(r.date)}</td><td className="l">{r.receiptNo}{r.mode ? ' · ' + tb(L, MODE_TEXT[r.mode] || r.mode) : ''}</td><td>{paiseINR(r.leftPaise)}{r.leftPaise !== r.amountPaise ? <span className="sub"> {L(`of ${paiseINR(r.amountPaise)}`, `${paiseINR(r.amountPaise)}-இல்`)}</span> : null}</td></tr>)}</tbody></table></div>
        <div className="row" style={{ marginTop: 8 }}><button type="button" className="btn pri" disabled={!chosen.length || busy} onClick={go}>{busy ? L('Moving…', 'மாற்றுகிறது…') : L(`Move ${chosen.length} to ${other ? tg.name + ' ' : ''}month ${f.to} (${paiseINR(total)})`, `${chosen.length} மாதம் ${f.to}-க்கு மாற்று (${paiseINR(total)})`)}</button>
          <span className="sub">{L('Untick any that really belong to this month.', 'இந்த மாதத்துக்கே உரியவற்றைத் தேர்வு நீக்கவும்.')}</span></div></>)}
      {err && <p className="neg">{err}</p>}
    </div>
  );
}

// Moving one payment entered for the wrong month or group: all of it (or part) to another month of this group or to a month of another group the member is in.
// It can leave this month short; Delete on the move entry puts it back.
function MovePayment({ L, e, r, group, month, busy, onSave, onCancel }) {
  const targets = moveTargets(group, month, r.otherGroups);
  const [f, setF] = useState({ amount: String(e.amountPaise / 100), to: targets[0] ? targets[0].id : '', toMonth: targets[0] ? targets[0].first : 1, reason: '' });
  const t = targets.find(x => x.id === f.to) || targets[0], p = parsePaise(f.amount), ok = t && p > 0 && p <= e.amountPaise && f.reason.trim().length >= 5;
  if (!t) return null;
  const where = `${t.id === group.id ? L('this group', 'இந்த குழு') : t.name} · ${L(`month ${f.toMonth}`, `மாதம் ${f.toMonth}`)}`;
  const go = ev => {
    ev.preventDefault();
    if (!ok || busy) return;
    if (!window.confirm(L(p === e.amountPaise && t.id === group.id ? `Move this payment (${paiseINR(p)}) to month ${f.toMonth}? The payment itself, with its receipt, goes to month ${f.toMonth} and leaves month ${month}. Move it back the same way, or use Undo all moves.` : `Move ${paiseINR(p)} of this payment from month ${month} to ${where}? Month ${month} goes down by that much. Deleting the move later puts it back.`,
      `இந்த பணத்தில் ${paiseINR(p)}-ஐ மாதம் ${month}-இலிருந்து ${where}-க்கு மாற்றவா? மாதம் ${month} அந்த அளவு குறையும். பின்னர் மாற்றத்தை நீக்கினால் திரும்ப வரும்.`))) return;
    onSave({ amount: f.amount.replace(/,/g, ''), toGroupId: t.id, toMonth: Number(f.toMonth), reason: f.reason.trim() });
  };
  return (
    <form onSubmit={go} style={{ marginTop: 8 }}>
      <div className="bid-grid" style={{ alignItems: 'end' }}>
        <label>{L('Amount to move (₹)', 'மாற்றும் தொகை (₹)')}<input inputMode="decimal" value={f.amount} onChange={x => { const v = x.target.value; setF(o => ({ ...o, amount: v })); }} /></label>
        <label>{L('To group', 'எந்த குழு')}<select value={t.id} onChange={x => { const n = targets.find(y => y.id === x.target.value); setF(o => ({ ...o, to: n.id, toMonth: n.first })); }}>{targets.map(y => <option key={y.id} value={y.id}>{y.id === group.id ? L('This group', 'இந்த குழு') : y.name}</option>)}</select></label>
        <label>{L('To month', 'எந்த மாதம்')}<select value={f.toMonth} onChange={x => { const v = Number(x.target.value); setF(o => ({ ...o, toMonth: v })); }}>{t.months.map(m => <option key={m} value={m}>{L(`Month ${m}`, `மாதம் ${m}`)}</option>)}</select></label>
        <label>{L('Reason', 'காரணம்')}<input value={f.reason} maxLength="200" onChange={x => { const v = x.target.value; setF(o => ({ ...o, reason: v })); }} placeholder={L('e.g. paid for month 4', 'எ.கா. மாதம் 4-க்கு செலுத்தியது')} style={{ textAlign: 'left' }} /></label>
      </div>
      {p > e.amountPaise && <p className="neg">{L(`At most ${paiseINR(e.amountPaise)} (this payment).`, `அதிகபட்சம் ${paiseINR(e.amountPaise)} (இந்த பணம்).`)}</p>}
      <div className="row"><button className="btn sm pri" disabled={!ok || busy}>{busy ? L('Moving…', 'மாற்றுகிறது…') : L('Move', 'மாற்று')}</button><button type="button" className="btn sm" onClick={onCancel}>{L('Cancel', 'ரத்து செய்')}</button></div>
    </form>
  );
}

function MoveForm({ L, r, group, month, busy, people = [], onSave, onCancel }) {
  const [person, setPerson] = useState('');   // '' = the same person; else the id of another member of this group to give it to
  const other = people.find(x => x.id === person) || null;
  // To another person: a month of this group (the same month too: it is their payment now), never held outside a chit.
  const targets = other ? [{ id: group.id, name: 'This group', months: Array.from({ length: group.months }, (_, i) => i + 1), first: month }] : moveTargets(group, month, r.otherGroups);
  const [f, setF] = useState({ amount: String(r.movablePaise / 100), to: targets.length ? targets[0].id : '', toMonth: targets.length ? targets[0].first : 1, note: '' });
  const t = targets.find(x => x.id === f.to) || targets[0] || { id: '', months: [] }, p = parsePaise(f.amount), ok = !!t.id && p > 0 && p <= r.movablePaise;
  const pickPerson = v => { setPerson(v); const tg = v ? [{ id: group.id, months: [], first: month }] : moveTargets(group, month, r.otherGroups); setF(x => ({ ...x, to: tg.length ? tg[0].id : '', toMonth: tg.length ? tg[0].first : 1 })); };
  return (
    <form onSubmit={e => { e.preventDefault(); if (ok && !busy) onSave({ amount: f.amount.replace(/,/g, ''), toGroupId: t.id, toMonth: Number(f.toMonth), note: f.note, ...(other ? { toMemberId: other.id } : {}) }); }}>
      <b>{L(`Move ${r.name}'s advance or excess`, `${r.name}-இன் முன்பணம் அல்லது கூடுதல் தொகையை மாற்று`)}</b><span className="sub"> · {L(`up to ${paiseINR(r.movablePaise)}. It stays where it was paid until you move it here.`, `அதிகபட்சம் ${paiseINR(r.movablePaise)}. இங்கே மாற்றும் வரை அது செலுத்திய இடத்திலேயே இருக்கும்.`)}</span>
      <div className="bid-grid" style={{ alignItems: 'end' }}>
        <label>{L('Amount (₹)', 'தொகை (₹)')}<input inputMode="decimal" value={f.amount} onChange={e => setF(v => ({ ...v, amount: e.target.value }))} /></label>
        {people.length > 0 && <label>{L('For', 'யாருக்கு')}<SearchSelect L={L} value={person} onChange={pickPerson} ariaLabel={L('Move for', 'மாற்று')}
          options={[{ value: '', label: L(`${r.name} (the same person)`, `${r.name} (அதே நபர்)`) }, ...people.map(x => ({ value: x.id, label: L(`Give to ${x.name}`, `${x.name}-க்கு கொடு`) }))]} /></label>}
        <label>{L('To', 'எங்கு')}<SearchSelect L={L} value={t.id} onChange={v => { const n = targets.find(x => x.id === v); setF(x => ({ ...x, to: n.id, toMonth: n.first })); }}
          options={targets.map(x => ({ value: x.id, label: x.id === group.id ? L('This group', 'இந்த குழு') : x.name }))} /></label>
        <label>{L('Month', 'மாதம்')}<SearchSelect L={L} value={f.toMonth} onChange={x => setF(v => ({ ...v, toMonth: Number(x) }))} options={t.months.map(m => ({ value: m, label: L(`Month ${m}${t.id === group.id && m === month + 1 ? ' (next)' : ''}`, `மாதம் ${m}${t.id === group.id && m === month + 1 ? ' (அடுத்தது)' : ''}`) }))} /></label>
        <label>{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={f.note} maxLength="200" onChange={e => setF(v => ({ ...v, note: e.target.value }))} /></label>
      </div>
      {p > r.movablePaise && <p className="neg">{L(`Only the advance or excess can be moved: at most ${paiseINR(r.movablePaise)}.`, `முன்பணம் அல்லது கூடுதல் தொகையை மட்டுமே மாற்ற முடியும்: அதிகபட்சம் ${paiseINR(r.movablePaise)}.`)}</p>}
      <div className="row"><button className="btn pri" disabled={!ok || busy}>{busy ? L('Moving…', 'மாற்றுகிறது…') : L('Move', 'மாற்று')}</button><button type="button" className="btn" onClick={onCancel}>{L('Cancel', 'ரத்து செய்')}</button></div>
    </form>
  );
}

// A member's entries for the month. Delete takes an entry entered by mistake off every total and report (a reversal: the record is kept, with who deleted it and why,
// in Corrections and the activity log); deleted entries are hidden here unless asked for.
function Entries({ L, r, groupId, group, month, canEdit, busy, onReverse, onEdit, onMove, onClose, onReceipt, onUndoMoves }) {
  // Undo all moves: every move of this member's money in this group made by a person, in every month, put back (as Delete on each move would).
  const moves = r.entries.filter(e => e.status === 'held' && (e.kind === 'move_out' || e.kind === 'move_in') && !e.auto && e.createdBy !== 'system').length;
  const undoAll = () => {
    if (!window.confirm(L(`Undo every move of ${r.name}'s money in this group (all months, both sides of each move)? The money goes back to where it was collected.`,
      `இந்த குழுவில் ${r.name}-இன் எல்லா மாற்றங்களையும் ரத்து செய்யவா (எல்லா மாதங்களும்)? பணம் வசூலித்த இடத்துக்கே திரும்பும்.`))) return;
    onUndoMoves('');
  };
  const [rev, setRev] = useState(null), [reason, setReason] = useState(''), [showGone, setShowGone] = useState(false), [moving, setMoving] = useState(null), [linked, setLinked] = useState(null), [act, setAct] = useState(false);
  const gone = r.entries.filter(e => e.status === 'reversed').length, shown = r.entries.filter(e => showGone || e.status !== 'reversed');
  // A payment collected from the member over several months or groups is deleted whole: say what goes with it before it is confirmed.
  const startDelete = e => { setRev(e.id); setReason(''); setLinked(null); if (e.linkId) api(`/chit/payments/${e.id}/linked`).then(x => setLinked({ id: e.id, text: linkedText(x, L) })).catch(() => setLinked(null)); };
  const also = e => (linked && linked.id === e.id ? linked.text : '');
  const isMove = e => e.kind === 'move_out' || e.kind === 'move_in';   // a move is deleted without a reason: the money only goes back where it was collected
  const del = e => window.confirm(L(`Delete this ${e.amountPaise < 0 ? '−' + paiseINR(-e.amountPaise) : paiseINR(e.amountPaise)} entry of ${dateText(e.date)}${e.lateFeePaise > 0 ? `, with its late fee of ${paiseINR(e.lateFeePaise)}` : ''}?${also(e) ? ' ' + also(e) : ''}${isMove(e) ? ' Both sides of the move go: the money goes back where it was.' : ' It comes off every total and report. It stays listed in Corrections with your reason.'}`,
    `${dateText(e.date)} அன்றைய ${paiseINR(Math.abs(e.amountPaise))} பதிவை நீக்கவா?${also(e) ? ' ' + also(e) : ''} எல்லா மொத்தங்களிலும் அறிக்கைகளிலும் இருந்து நீங்கும். உங்கள் காரணத்துடன் திருத்தங்களில் பட்டியலிடப்படும்.`)) && onReverse(e, reason.trim());
  return (
    <div>
      <div className="head"><b>{L(`${r.name}: entries this month`, `${r.name}: இந்த மாதப் பதிவுகள்`)}</b><span className="row">{canEdit && onUndoMoves && moves > 0 && <button type="button" className="btn sm" disabled={busy} onClick={undoAll}>{L('Undo all moves', 'எல்லா மாற்றங்களையும் ரத்து செய்')}</button>}<button type="button" className="btn sm" aria-pressed={act} onClick={() => setAct(v => !v)}>{act ? L('Hide activity', 'செயல்பாட்டை மறை') : L('Activity', 'செயல்பாடு')}</button>{gone > 0 && <button type="button" className="btn sm ghost" onClick={() => setShowGone(v => !v)}>{showGone ? L('Hide deleted', 'நீக்கியவற்றை மறை') : L(`Show deleted (${gone})`, `நீக்கியவை (${gone})`)}</button>}<button type="button" className="btn sm" onClick={onClose}>{L('Close', 'மூடு')}</button></span></div>
      {act && <MonthActivity L={L} groupId={groupId} month={month} memberId={r.memberId} key={r.entries.length + '|' + r.paidPaise} />}
      {!shown.length && <p className="note">{L('No entries left this month.', 'இந்த மாதம் பதிவுகள் இல்லை.')}</p>}
      <table style={{ marginTop: 6 }}><tbody>{shown.map(e => <tr key={e.id} style={e.status === 'reversed' ? { opacity: 0.55 } : undefined}>
        <td className="l"><span className="sub">{dateText(e.date)}</span><br />{tb(L, entryLabel(e, groupId))}{(e.kind === 'payment' || e.kind === 'advance') && <span className="sub"> · {L(`for month ${e.month}`, `மாதம் ${e.month}-க்கு`)}</span>}
          {(e.refiles || []).length > 0 && (() => { const x = e.refiles[e.refiles.length - 1]; return <span className="sub"> · {L(`moved here from month ${x.from}${x.by ? ' by ' + x.by : ''}${x.at ? ' on ' + dateText(String(x.at).slice(0, 10)) : ''}`, `மாதம் ${x.from}-இலிருந்து இங்கு மாற்றப்பட்டது`)}</span>; })()}{e.collectedBy && <span className="sub"> · {L(`collected by ${e.collectedBy}`, `வசூலித்தவர் ${e.collectedBy}`)}</span>}{e.note ? <span className="sub"> · {e.note}</span> : null}{e.status === 'reversed' ? <span className="sub"> · {L('deleted', 'நீக்கப்பட்டது')}{e.reversedBy ? L(` by ${e.reversedBy}`, ` (${e.reversedBy})`) : ''}: {e.reverseReason}</span> : null}{canEdit && e.status === 'held' && e.kind === 'payment' && <EditPayment L={L} entry={e} busy={busy} onSave={onEdit} />}
          {canEdit && e.status === 'held' && (e.kind === 'payment' || e.kind === 'advance') && group && (moving === e.id
            ? <MovePayment L={L} e={e} r={r} group={group} month={month} busy={busy} onCancel={() => setMoving(null)} onSave={b => onMove(e, b)} />
            : <> <button type="button" className="btn sm ghost" onClick={() => { setMoving(e.id); setRev(null); }}>{L('Move to another month / group', 'வேறு மாதம் / குழுவுக்கு மாற்று')}</button></>)}</td>
        <td className={e.amountPaise < 0 ? 'neg' : ''}>{e.amountPaise < 0 ? '−' + paiseINR(-e.amountPaise) : paiseINR(e.amountPaise)}{e.lateFeePaise > 0 && <div className="sub">{L(`+ late fee ${paiseINR(e.lateFeePaise)}`, `+ தாமதக் கட்டணம் ${paiseINR(e.lateFeePaise)}`)}</div>}</td>
        <td>{(e.kind === 'payment' || e.kind === 'advance') && <><button type="button" className="btn sm" onClick={() => onReceipt(e.id)}>{L('Receipt', 'ரசீது')}{e.receiptNo ? ' ' + e.receiptNo : ''}</button> </>}{canEdit && e.status === 'held' && (rev === e.id
          ? <span className="row" style={{ justifyContent: 'flex-end' }}><input aria-label={L('Reason', 'காரணம்')} value={reason} placeholder={L('Why? (5+ letters)', 'ஏன்? (5+ எழுத்துகள்)')} onChange={x => setReason(x.target.value)} style={{ width: '10em' }} /><button type="button" className="btn sm fdanger" disabled={busy || reason.trim().length < 5} onClick={() => del(e)}>{L('Delete', 'நீக்கு')}</button><button type="button" className="btn sm" onClick={() => setRev(null)}>{L('No', 'வேண்டாம்')}</button></span>
          : <button type="button" className="btn sm" onClick={() => (isMove(e) ? del(e) : startDelete(e))}>{L('Delete', 'நீக்கு')}</button>)}
          {rev === e.id && also(e) && <p className="neg" style={{ margin: '6px 0 0', whiteSpace: 'normal', textAlign: 'right' }}>{also(e)}</p>}</td></tr>)}</tbody></table>
      {r.entries.some(e => e.linkId && e.status === 'held') && <p className="note">{L('Linked entries are deleted together: both sides of a move, and every part of a payment collected from the member over several groups.', 'இணைந்த பதிவுகள் ஒன்றாக நீக்கப்படும்: மாற்றத்தின் இரு பக்கங்களும், பல குழுக்களில் உறுப்பினரிடம் வசூலித்த தொகையின் ஒவ்வொரு பகுதியும்.')}</p>}
    </div>
  );
}
