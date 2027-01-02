import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import SearchSelect from '../components/SearchSelect.jsx';
import { Tile, Tiles } from './Tiles.jsx';
import { paiseINR, parsePaise } from './shared.js';
import { bpText, dateText, timeText, collectionPath, interestText, sameDividendAsBefore } from './chitBook.js';
import { payoutsPath } from './tasks.js';
import GuarantorCheck from './GuarantorCheck.jsx';
import { roomMonth, bidders, highest, bidProblem, commissionOf, bidTime, savedRoom, keepRoom } from './auctionRoom.js';

const whole = p => paiseINR(p).replace(/\.00$/, ''), rupees = p => String(p / 100);
const RAISES = step => (step ? [step, step * 2, step * 4] : [250000, 500000, 1000000]);   // paise: from the group's minimum raise when it has one

// The bidding room of one group's month: staff key in each bid as it is called; the highest bid's figures are worked out by the server with the group's own rules; declaring
// the winner records the auction (with its bids) and, when chosen, takes what the winner already owes in this group off the payout. The money itself is paid in Pay winners.
export default function AuctionRoom({ L, group, data, month: asked, toast, onSaved, onClose }) {
  const [month] = useState(() => roomMonth(data, asked)), [saved] = useState(() => savedRoom(group.id, month)), value = data.group.valuePaise;
  const [bids, setBids] = useState(saved ? saved.bids : []), [pct, setPct] = useState(saved ? saved.pct : bpText(data.lastCommissionBp));
  const [memberId, setMemberId] = useState(''), [amount, setAmount] = useState(''), [tried, setTried] = useState(false), [deduct, setDeduct] = useState(true);
  const [fg, setFg] = useState(null), [dues, setDues] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState(null), box = useRef(null);
  const people = bidders(data, month), top = highest(bids), commission = commissionOf(value, pct), floor = commission === null ? null : Math.max(commission, group.minBidPaise || 0), date = (data.months[month - 1] || {}).date;

  useEffect(() => { if (!done) keepRoom(group.id, month, { bids, pct }); }, [group.id, month, bids, pct, done]);
  useEffect(() => { api(`/chit/groups-dues?groupId=${encodeURIComponent(group.id)}`).then(r => setDues(new Map(((r.groups[0] || {}).members || []).map(m => [m.memberId, m.shortPaise])))).catch(e => setError(e.message)); }, [group.id]);
  useEffect(() => {
    const was = document.body.style.overflow; document.body.style.overflow = 'hidden';
    if (box.current) box.current.focus();
    return () => { document.body.style.overflow = was; };
  }, []);
  // The figures of the highest bid, worked out by the server as for the form.
  const query = top && floor !== null ? `type=auction&month=${month}&amount=${rupees(top.paise)}&commissionPct=${encodeURIComponent(pct)}` : '';
  useEffect(() => {
    setFg(null);
    if (!query) return undefined;
    let live = true;
    const t = setTimeout(() => api(`/chit/groups/${group.id}/auctions/figures?${query}`).then(d => live && setFg(d), e => live && setError(e.message)), 120);
    return () => { live = false; clearTimeout(t); };
  }, [group.id, query]);

  const problem = floor === null ? L('Enter the commission as a percentage, such as 3', 'கமிஷனை சதவீதமாக உள்ளிடவும், எ.கா. 3') : bidProblem({ amount, memberId, bids, floorPaise: floor, valuePaise: value, stepPaise: group.bidStepPaise }, L);
  const place = e => {
    e.preventDefault();
    if (problem) { setTried(true); return; }
    const p = people.find(m => m.id === memberId);
    setBids([...bids, { memberId, name: p.name, paise: parsePaise(amount), at: new Date().toISOString() }]); setAmount(''); setTried(false); setError('');
  };
  const F = fg && fg.ok ? fg : null, owes = top && dues ? dues.get(top.memberId) || 0 : 0, off = F && deduct ? Math.min(owes, F.netPayablePaise) : 0;
  const declare = async () => {
    if (!F || !dues || busy) return;
    const same = sameDividendAsBefore(data.months, month, F.dividendPaise);
    if (!window.confirm(L(`Declare ${top.name} the winner of month ${month} at ${whole(top.paise)}?\n\nDividend ${paiseINR(F.dividendPaise)} each; every member pays ${paiseINR(F.contributionPaise)} for month ${month}.${off ? `\n${paiseINR(off)} already owed in this group is taken off the payout.` : ''}${same ? `\n\nCheck: this is the same dividend as month ${month - 1}.` : ''}\n\nOnly the Owner can undo this.`,
      `மாதம் ${month}-இன் வெற்றியாளராக ${top.name}-ஐ ${whole(top.paise)}-க்கு அறிவிக்கவா?\n\nஈவு ஒருவருக்கு ${paiseINR(F.dividendPaise)}; ஒவ்வொரு உறுப்பினரும் மாதம் ${month}-க்கு ${paiseINR(F.contributionPaise)} செலுத்த வேண்டும்.${off ? `\nஇந்த குழுவின் பாக்கி ${paiseINR(off)} வழங்கலில் கழிக்கப்படும்.` : ''}${same ? `\n\nசரிபார்க்கவும்: மாதம் ${month - 1}-இன் அதே ஈவு.` : ''}\n\nஉரிமையாளர் மட்டுமே இதை ரத்து செய்ய முடியும்.`))) return;
    setBusy(true); setError('');
    let a;
    try {
      a = await api(`/chit/groups/${group.id}/auctions`, 'POST', { type: 'auction', month, memberId: top.memberId, amount: rupees(top.paise), commissionPct: String(pct).trim(), bids: bids.map(b => ({ memberId: b.memberId, amount: rupees(b.paise), at: b.at })) });
    } catch (e) { setError(e.message); setBusy(false); return; }
    let taken = 0, failed = '';
    if (off) try { await api(`/chit/auctions/${a.id}/payouts`, 'POST', { amount: '', deduction: rupees(off), sameGroup: true, note: 'Dues in this group' }); taken = off; } catch (e) { failed = e.message; }
    keepRoom(group.id, month, null);
    setDone({ id: a.id, name: top.name, netPaise: a.netPayablePaise - taken, dividendPaise: a.dividendPaise, contributionPaise: a.contributionPaise, taken, failed });
    toast?.(L('Auction saved', 'ஏலம் சேமிக்கப்பட்டது')); setBusy(false); onSaved && onSaved();
  };
  const lockText = { won: L('prized, locked', 'சீட்டு எடுத்தவர், பூட்டப்பட்டது'), debt: L('owes bad debt, locked', 'வராக்கடன் உள்ளது, பூட்டப்பட்டது'), company: L('company: use the form', 'நிறுவனம்: படிவத்தைப் பயன்படுத்தவும்') };
  const line = (k, v, cls = '') => <div className={'ar-line ' + cls}><span>{k}</span><b>{v}</b></div>;
  const base = top ? top.paise : floor || 0;
  return (
    <div className="ov ar-ov"><div className="ar" role="dialog" aria-modal="true" aria-label={L('Bidding room', 'ஏல அறை')} tabIndex={-1} ref={box} onKeyDown={e => { if (e.key === 'Escape' && !busy && e.target.getAttribute('aria-expanded') !== 'true') onClose(); }}>
      <header><div><span className="ch-flag">{L(`Auction · Month ${month} of ${data.group.months}`, `ஏலம் · மாதம் ${month} / ${data.group.months}`)}</span><h2>{group.name} <span>({group.number})</span></h2><p>{dateText(date)}{group.auctionTime && ` · ${timeText(group.auctionTime)}`}</p></div>
        <div className="ar-value"><span>{L('Total chit value', 'மொத்த சீட்டு மதிப்பு')}</span><b>{whole(value)}</b></div>
        <button type="button" className="btn ar-close" aria-label={L('Close', 'மூடு')} onClick={onClose} disabled={busy}>✕</button></header>
      {!month ? <div className="ar-done"><p className="note">{L('Every month of this group already has its auction.', 'இந்த குழுவின் எல்லா மாதங்களுக்கும் ஏலம் பதிவாகிவிட்டது.')}</p></div>
        : done ? <div className="ar-done"><h3>{L(`${done.name} is the winner of month ${month}`, `மாதம் ${month}-இன் வெற்றியாளர் ${done.name}`)}</h3>
          {done.failed && <p className="alert" role="alert">{L(`The auction is saved, but the dues were not taken off the payout: ${done.failed}. Enter the deduction in Pay winners.`, `ஏலம் சேமிக்கப்பட்டது, ஆனால் பாக்கி வழங்கலில் கழிக்கப்படவில்லை: ${done.failed}. வெற்றியாளருக்கு வழங்கும்போது கழிக்கவும்.`)}</p>}
          <div className="ar-card">{done.taken > 0 && line(L('Dues taken off the payout', 'வழங்கலில் கழித்த பாக்கி'), whole(done.taken))}{line(L('Still to pay the winner', 'வெற்றியாளருக்கு வழங்க வேண்டியது'), paiseINR(done.netPaise), 'total')}
            {line(L('Dividend for each member', 'ஒரு உறுப்பினருக்கு ஈவு'), paiseINR(done.dividendPaise), 'pos')}{line(L(`Each member pays for month ${month}`, `மாதம் ${month}-க்கு ஒவ்வொருவரும் செலுத்த வேண்டியது`), paiseINR(done.contributionPaise))}</div>
          {(() => { const w = data.months.flatMap(m => m.auctions).find(a => a.id === done.id); return w && w.guarantorNeeded && done.netPaise > 0 && <GuarantorCheck L={L} key={String(w.guarantor.verified)} groupId={group.id} member={{ id: w.winnerId, name: w.winnerName }} guarantor={w.guarantor} canEdit onSaved={onSaved} />; })()}
          <div className="row">{done.netPaise > 0 && <Link className="btn pri" to={payoutsPath(done.id)}>{L('Pay the winner', 'வெற்றியாளருக்கு வழங்கு')}</Link>}<Link className="btn collect" to={collectionPath(group.id, month)}>{L('Collect this month', 'இந்த மாத வசூல்')}</Link><button type="button" className="btn sm quiet" onClick={onClose}>{L('Close', 'மூடு')}</button></div></div>
        : <div className="ar-cols">
          <section>
            <div className="ar-top"><div><span>{L('Highest bid (discount)', 'அதிகபட்ச ஏலம் (தள்ளுபடி)')}</span>{top ? <><b>{whole(top.paise)}</b> <em>{L('by ', '· ')}<strong>{top.name}</strong></em></> : <b className="none">{L('No bid yet', 'இன்னும் ஏலம் இல்லை')}</b>}</div>
              <div className="ar-floor"><label>{L('Commission %', 'கமிஷன் %')}<input inputMode="decimal" value={pct} onChange={e => setPct(e.target.value)} /></label><span>{L('Minimum bid', 'குறைந்தபட்ச ஏலத் தொகை')} {floor === null ? '—' : whole(floor)}</span></div></div>
            <div className="ar-loghead"><span>{L(`Bids (${bids.length})`, `ஏலக் கேட்புகள் (${bids.length})`)}</span>{bids.length > 0 && <button type="button" className="btn sm quiet" onClick={() => setBids(bids.slice(0, -1))}>{L('Undo last bid', 'கடைசி ஏலத்தை நீக்கு')}</button>}</div>
            {!bids.length ? <p className="sub">{L('Bids show here, the newest first. They are kept on this device until the winner is declared.', 'ஏலக் கேட்புகள் இங்கே வரும், புதியது முதலில். வெற்றியாளரை அறிவிக்கும் வரை இந்தச் சாதனத்தில் இருக்கும்.')}</p>
              : <ul className="ar-log">{[...bids].reverse().map((b, i) => <li key={bids.length - i} className={i ? '' : 'lead'}><div><b>{b.name}</b>{!i && <span className="chip good">{L('Leading', 'முன்னிலை')}</span>}<span className="sub">{bidTime(b.at)}</span></div><div><b>−{whole(b.paise)}</b><span className="sub">{L(`Takes ${whole(value - b.paise)}`, `பெறுவது ${whole(value - b.paise)}`)}</span></div></li>)}</ul>}
            <form className="ar-bid" onSubmit={place}>
              <label>{L('Bidding member', 'ஏலம் கேட்பவர்')}<SearchSelect L={L} value={memberId} onChange={setMemberId} emptyLabel={L('Choose the member', 'உறுப்பினரைத் தேர்ந்தெடு')} placeholder={L('Type a name', 'பெயரை எழுதுங்கள்')} options={people.filter(m => !m.lock).map(m => ({ value: m.id, label: m.name }))} /></label>
              <label>{L('Bid (₹ discount)', 'ஏலம் (₹ தள்ளுபடி)')}<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder={L(`${top ? 'More than' : 'From'} ${whole(base)}`, `${whole(base)} ${top ? '-க்கு மேல்' : 'முதல்'}`)} /></label>
              <button className="btn collect">{L('Place bid', 'ஏலம் பதிவு')}</button>
              <div className="ar-raise"><span className="sub">{L('Quick raise:', 'உயர்த்து:')}</span>{RAISES(group.bidStepPaise).map(r => <button key={r} type="button" className="btn sm quiet" onClick={() => setAmount(rupees(base + r))}>+{whole(r)}</button>)}</div>
              {problem && (tried || amount) && <p className={tried ? 'neg' : 'sub'} role="status">{problem}</p>}
            </form>
            {people.some(m => m.lock) && <details className="ar-locked"><summary>{L(`Cannot bid (${people.filter(m => m.lock).length})`, `ஏலம் கேட்க முடியாதவர்கள் (${people.filter(m => m.lock).length})`)}</summary><p className="sub">{people.filter(m => m.lock).map(m => `${m.name} (${lockText[m.lock]})`).join(', ')}</p></details>}
          </section>
          <section className="ar-sums">
            <h3>{L('Dividend and payout', 'ஈவு மற்றும் வழங்கல்')}</h3>
            {fg && !fg.ok && <p className="neg" role="alert">{fg.error}</p>}
            <Tiles>{[[L('Auction amount', 'ஏலத் தொகை'), top && whole(top.paise)], [L(`Commission (${pct || '—'}%)`, `கமிஷன் (${pct || '—'}%)`), F && paiseINR(F.commissionPaise)], [L('Net payable', 'நிகர வழங்கல்'), F && paiseINR(F.netPayablePaise), 'pos'],
              [L('Interest (INT) / month', 'வட்டி (INT) / மாதம்'), F && interestText(F.interestHundredths), 'gold'], [L('Profit (dividend) each', 'லாபம் (ஈவு) ஒருவருக்கு'), F && paiseINR(F.dividendPaise), 'pos'], [L(`Month ${month} payable each`, `மாதம் ${month} ஒருவர் செலுத்துவது`), F && paiseINR(F.contributionPaise)]]
              .map(([k, v, tone]) => <Tile key={k} label={k} value={v || '—'} className={v && v !== '—' ? tone : ''} />)}</Tiles>
            {F && <details className="ar-how"><summary>{L('How this is worked out', 'இது எப்படி கணக்கிடப்பட்டது')}</summary><div className="ar-card">
              {line(L('Winning bid', 'வெற்றி ஏலம்'), whole(top.paise))}{line(L(`Less commission (${pct}%)`, `கமிஷன் கழித்து (${pct}%)`), '−' + paiseINR(F.commissionPaise), 'gold')}{line(L('To share as dividend', 'ஈவாகப் பகிர்வது'), paiseINR(F.differencePaise), 'total')}
              {line(L(`Dividend for each member (÷ ${data.group.months} months)`, `ஒரு உறுப்பினருக்கு ஈவு (÷ ${data.group.months} மாதங்கள்)`), paiseINR(F.dividendPaise), 'pos')}
              {F.interestHundredths != null && <p className="sub">{L(`Interest: ${paiseINR(F.differencePaise)} ÷ net payable ${paiseINR(F.netPayablePaise)} ÷ ${F.remainingMonths} months left = ${interestText(F.interestHundredths)} a month`, `வட்டி: ${paiseINR(F.differencePaise)} ÷ நிகர வழங்கல் ${paiseINR(F.netPayablePaise)} ÷ மீதி ${F.remainingMonths} மாதங்கள் = மாதம் ${interestText(F.interestHundredths)}`)}</p>}</div></details>}
            <div className="ar-card">{line(L('Chit value', 'சீட்டு மதிப்பு'), whole(value))}{line(L('Less winning bid', 'வெற்றி ஏலம் கழித்து'), top ? '−' + whole(top.paise) : '—', 'neg')}{line(L('Net payable', 'நிகர வழங்கல்'), F ? paiseINR(F.netPayablePaise) : '—', 'total')}
              {top && dues && owes > 0 && <label className="check ar-owes"><input type="checkbox" checked={deduct} onChange={e => setDeduct(e.target.checked)} /> <span>{L(`Take off what ${top.name} owes in ${group.name}`, `${group.name}-இல் ${top.name} பாக்கியைக் கழி`)}</span><b className="neg">{deduct ? '−' + paiseINR(off) : whole(owes)}</b></label>}
              {top && dues && !owes && <p className="sub">{L(`${top.name} owes nothing in this group.`, `${top.name}-க்கு இந்த குழுவில் பாக்கி இல்லை.`)}</p>}
              <div className="ar-net"><div><b>{L('Net payout', 'கையில் கொடுப்பது')}</b><span className="sub">{top ? L(`to ${top.name}`, top.name) : ''}</span></div><strong>{F ? paiseINR(F.netPayablePaise - off) : '—'}</strong></div></div>
            {error && <p className="neg" role="alert">{error}</p>}
            <button type="button" className="btn pri ar-declare" disabled={!F || !dues || busy} onClick={declare}>{busy ? L('Saving…', 'சேமிக்கிறது…') : top ? L(`Declare ${top.name} the winner`, `${top.name}-ஐ வெற்றியாளராக அறிவி`) : L('Declare the winner', 'வெற்றியாளரை அறிவி')}</button>
            <p className="sub">{L('Records the auction and the dividend. The money is then paid in Pay winners.', 'ஏலமும் ஈவும் பதிவாகும். பணம் பின்னர் "வெற்றியாளர்களுக்கு வழங்கு" பகுதியில் வழங்கப்படும்.')}</p>
          </section></div>}
    </div></div>
  );
}
