import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { paiseINR, parsePaise } from '../chit/shared.js';
import { bidSteps, isPattern, scheduleDates, dateText, groupBody, groupPath, localToday, ordinal, timeText } from '../chit/chitBook.js';
import { LateFeeFields } from '../chit/LateFee.jsx';
import { CollectionDays } from '../chit/PaymentPlan.jsx';
import { lateFeeLine } from '../chit/lateFee.js';
import AuctionDates from '../chit/AuctionDates.jsx';
import MinBid from '../chit/MinBid.jsx';
import { freshGroup, nextNumber, preview, stepProblem, MONTHS, SAMPLE_PCT, VALUES } from '../chit/groupWizard.js';

const whole = p => paiseINR(p).replace(/\.00$/, ''), lakh = L => v => (v >= 10000000 ? L(`₹${v / 10000000} crore`, `₹${v / 10000000} கோடி`) : `₹${v / 100000}L`);

// The sums beside the form, worked out while it is filled in.
function Preview({ L, f }) {
  const p = preview(f), line = (k, v, cls = '') => <div className={'gw-line ' + cls}><span>{k}</span><b>{v}</b></div>, dash = v => (v === null ? '—' : whole(v));
  return (
    <aside className="gw-live" aria-label={L('Live figures', 'நேரடி கணக்கு')}>
      <header><div><span className="gw-tag">{L('Live figures', 'நேரடி கணக்கு')}</span><h3>{f.name.trim() || L('Untitled group', 'பெயரிடாத குழு')}</h3></div>{f.number.trim() && <span className="gw-code">{f.number.trim()}</span>}</header>
      {!p ? <p>{L('Enter the chit value and the months to see the figures.', 'கணக்கைப் பார்க்க சீட்டு மதிப்பையும் மாதங்களையும் உள்ளிடவும்.')}</p> : <>
        <div className="gw-two"><div><span>{L('Chit value', 'சீட்டு மதிப்பு')}</span><b>{whole(p.value)}</b></div><div><span>{L('Monthly instalment', 'மாதத் தவணை')}</span><b className="up">{whole(p.base)}</b></div></div>
        <div className="gw-lines">
          {line(L('Months (one auction each)', 'மாதங்கள் (மாதம் ஒரு ஏலம்)'), p.months)}
          {line(L(`Commission per auction${p.commission === null ? '' : ` (${f.commissionPct.trim()}%)`}`, `ஒரு ஏலத்துக்கு கமிஷன்${p.commission === null ? '' : ` (${f.commissionPct.trim()}%)`}`), dash(p.commission), 'gold')}
          {line(L(`Commission if all ${p.months} months are auctioned`, `எல்லா ${p.months} மாதங்களும் ஏலம் நடந்தால் கமிஷன்`), dash(p.allCommission), 'up')}
          <hr />
          {line(p.floor === p.commission ? L('Minimum bid (the commission)', 'குறைந்தபட்ச ஏலம் (கமிஷன்)') : L('Minimum bid (your own amount)', 'குறைந்தபட்ச ஏலம் (நீங்கள் உள்ளிட்டது)'), dash(p.floor))}
          {line(L('Highest bid (no other limit)', 'அதிகபட்ச ஏலம் (வேறு வரம்பு இல்லை)'), whole(p.value))}
        </div>
        {p.sample && <div className="gw-sample"><span className="gw-tag">{L(`Example: a winning bid of ${SAMPLE_PCT}%, ${whole(p.sample.bid)}`, `உதாரணம்: ${SAMPLE_PCT}% ஏலம், ${whole(p.sample.bid)}`)}</span>
          {line(L('Winner receives', 'வெற்றியாளர் பெறுவது'), whole(p.sample.gets))}
          {line(L(`Dividend for each member (÷ ${p.months} months)`, `ஒரு உறுப்பினருக்கு ஈவு (÷ ${p.months} மாதம்)`), whole(p.sample.dividend), 'up')}
          {line(L('Each member pays that same month', 'அதே மாதம் ஒவ்வொருவரும் செலுத்துவது'), whole(p.sample.pays))}</div>}</>}
    </aside>
  );
}

// Make a chit group in three steps: value and months, commission and auction rules, dates. Nothing is saved until Create group on the last step.
export default function ChitGroupNew({ L, groups, reload, toast }) {
  const [step, setStep] = useState(1), [f, setF] = useState(freshGroup), [dayTouched, setDayTouched] = useState(false), [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState(null), moved = useRef(0);
  const put = part => setF(v => ({ ...v, ...part })), set = k => e => put({ [k]: e.target.value });
  const problem = stepProblem(step, f, groups, L), suggested = nextNumber(groups), p = preview(f), dates = scheduleDates(f);
  const can = n => n <= step || [1, 2].filter(s => s < n).every(s => !stepProblem(s, f, groups));
  const go = n => { if (!can(n)) return; moved.current = Date.now(); setTried(false); setError(''); setStep(n); };
  const submit = e => { e.preventDefault(); if (problem) setTried(true); else if (step < 3) go(step + 1); };
  const create = async () => {
    if (busy || Date.now() - moved.current < 600) return;   // a double tap on Next must not create the group
    if (problem) { setTried(true); return; }
    setBusy(true); setError('');
    try { const g = await api('/chit/groups', 'POST', groupBody(f)); await reload(); setDone(g); toast?.(L('Group created', 'குழு உருவாக்கப்பட்டது')); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const again = () => { setF(freshGroup()); setDayTouched(false); setDone(null); go(1); };
  const steps = [[1, L('Value & months', 'மதிப்பு & மாதங்கள்'), L('Name, number, pool', 'பெயர், எண், மதிப்பு')], [2, L('Commission & auction', 'கமிஷன் & ஏலம்'), L('Commission and bidding', 'கமிஷனும் ஏலமும்')], [3, L('Dates & create', 'தேதிகள் & உருவாக்கு'), L('Schedule and check', 'அட்டவணை, சரிபார்ப்பு')]];
  const chips = (list, now, pick, label) => <div className="gw-chips">{list.map(v => <button key={v} type="button" className="btn sm quiet" aria-pressed={Number(now) === v} onClick={() => pick(String(v))}>{label(v)}</button>)}</div>;
  const foot = (next, cls = 'pri') => <>{problem && tried && <p className="neg" role="alert">{problem}</p>}{error && <p className="neg" role="alert">{error}</p>}
    <div className="gw-foot">{step > 1 ? <button type="button" className="btn sm quiet" disabled={busy} onClick={() => go(step - 1)}>{L('← Back', '← பின்')}</button> : <span />}
      {step < 3 ? <button key="next" className={'btn ' + cls}>{next}</button> : <button key="create" type="button" className={'btn ' + cls} disabled={busy} onClick={create}>{next}</button>}</div></>;

  return (
    <div className="gw">
      <ol className="gw-steps">{steps.map(([n, title, sub]) => { const ok = done || n < step; return <li key={n}><button type="button" className={ok ? 'ok' : ''} aria-current={!done && n === step ? 'step' : undefined} disabled={!!done || busy || !can(n)} onClick={() => go(n)}><i>{ok ? '✓' : n}</i><span><b>{title}</b><small>{sub}</small></span></button></li>; })}</ol>
      <div className="gw-cols">
        {done ? <div className="panel gw-done"><i aria-hidden="true">✓</i><span className="chip good">{done.number}</span><h2>{L(`${done.name} is created`, `${done.name} உருவாக்கப்பட்டது`)}</h2>
          <p className="sub">{L(`${done.months} auctions, ${dateText(done.auctionDate)} to ${dateText(done.endDate)}. It has no members yet: add them next.`, `${done.months} ஏலங்கள், ${dateText(done.auctionDate)} முதல் ${dateText(done.endDate)} வரை. இன்னும் உறுப்பினர்கள் இல்லை: அடுத்து சேர்க்கவும்.`)}</p>
          <div className="row"><Link className="btn pri" to={groupPath(done.id)}>{L(`Add members to ${done.number} →`, `${done.number}-இல் உறுப்பினர்களைச் சேர் →`)}</Link><button type="button" className="btn sm quiet" onClick={again}>{L('+ Create another group', '+ இன்னொரு குழு')}</button></div></div>
        : <form className="panel gw-form" onSubmit={submit} noValidate>
          {step === 1 && <><h2>{L('Name, value and months', 'பெயர், மதிப்பு, மாதங்கள்')}</h2>
            <div className="gw-pair wide"><label>{L('Group number', 'குழு எண்')}<input value={f.number} maxLength="20" onChange={set('number')} autoFocus />{suggested && !f.number && <button type="button" className="btn sm quiet" onClick={() => put({ number: suggested })}>{L(`Use ${suggested}`, `${suggested} பயன்படுத்து`)}</button>}</label>
              <label>{L('Group name', 'குழு பெயர்')}<input value={f.name} maxLength="80" onChange={set('name')} placeholder={L('For example Lakshmi 5L', 'உதாரணம் லட்சுமி 5L')} /></label></div>
            <label>{L('Chit value (₹)', 'சீட்டு மதிப்பு (₹)')}<input className="gw-big" inputMode="decimal" value={f.value} onChange={set('value')} /></label>
            {chips(VALUES, String(f.value).replace(/,/g, ''), value => put({ value }), lakh(L))}
            <label>{L('Number of months', 'மாதங்களின் எண்ணிக்கை')}<input inputMode="numeric" value={f.months} onChange={set('months')} /></label>
            {chips(MONTHS, f.months, months => put({ months }), v => L(`${v} months`, `${v} மாதம்`))}
            <p className="sub">{L('One auction and one instalment every month. The instalment is the chit value divided by the months, even with more members than months. The dividend comes off the same month\'s instalment.', 'ஒவ்வொரு மாதமும் ஒரு ஏலம், ஒரு தவணை. உறுப்பினர்கள் அதிகமாக இருந்தாலும் தவணை = சீட்டு மதிப்பு ÷ மாதங்கள். ஈவு அதே மாதத் தவணையில் கழிக்கப்படும்.')}</p>
            {p && p.uneven > 0 && <p className="note">{L(`${whole(p.value)} does not divide evenly by ${p.months} months: each member's instalments add up to ${paiseINR(p.uneven)} less than the chit value.`, `${whole(p.value)} ${p.months} மாதங்களால் சமமாக வகுபடவில்லை: ஒரு உறுப்பினரின் தவணைகளின் கூட்டுத்தொகை சீட்டு மதிப்பை விட ${paiseINR(p.uneven)} குறைவாக இருக்கும்.`)}</p>}
            {foot(L('Next: commission & auction →', 'அடுத்து: கமிஷன் & ஏலம் →'))}</>}

          {step === 2 && <><h2>{L('Commission and auction rules', 'கமிஷன் மற்றும் ஏல விதிகள்')}</h2>
            <div className="gw-pair"><label>{L('Usual commission (%)', 'வழக்கமான கமிஷன் (%)')}<input inputMode="decimal" value={f.commissionPct} onChange={set('commissionPct')} autoFocus /><small>{L('Filled in at every auction. You can still change it there.', 'ஒவ்வொரு ஏலத்திலும் தானாக வரும். அங்கே மாற்றலாம்.')}</small></label>
              <MinBid L={L} f={f} put={put} />
              <label>{L('Each new bid must go up by', 'ஒவ்வொரு புதிய ஏலமும் உயர வேண்டிய தொகை')}<select value={f.bidStep} onChange={set('bidStep')}>{bidSteps(f.bidStep).map(v => <option key={v} value={v}>{v ? whole(Number(v) * 100) : L('Any amount', 'எந்தத் தொகையும்')}</option>)}</select><small>{L('In the bidding room, how much more than the last bid.', 'ஏல அறையில், முந்தைய ஏலத்தை விட எவ்வளவு அதிகம்.')}</small></label></div>
            <label className="check gw-tick"><input type="checkbox" checked={f.requireGuarantorBeforePayout} onChange={e => put({ requireGuarantorBeforePayout: e.target.checked })} /><span><b>{L('Guarantor check before payout (optional)', 'வழங்கும் முன் ஜாமீன்தாரர் சரிபார்ப்பு (விருப்பம்)')}</b><small>{L("Tick this only if this group needs it. A winner's money cannot be paid out until their guarantor is recorded and verified.", 'இந்த குழுவுக்குத் தேவை என்றால் மட்டும் தேர்வு செய்யுங்கள். வெற்றியாளரின் ஜாமீன்தாரர் பதிவாகி சரிபார்க்கப்படும் வரை பணம் வழங்க முடியாது.')}</small></span></label>
            <CollectionDays L={L} value={f.collectionDaysInMonth} onChange={v => put({ collectionDaysInMonth: v })} />
            <LateFeeFields L={L} f={f} put={put} />
            <div className="gw-info"><b>{L('If the company takes month 1', 'மாதம் 1-ஐ நிறுவனம் எடுத்தால்')}</b><span>{L('Record it in Monthly auction as a company chit: the company gets the full chit value, with no commission and no dividend.', 'மாத ஏலத்தில் நிறுவன சீட்டாகப் பதிவு செய்யுங்கள்: நிறுவனத்துக்கு முழு சீட்டு மதிப்பும் கிடைக்கும்; கமிஷனும் ஈவும் இல்லை.')}</span></div>
            {foot(L('Next: dates & check →', 'அடுத்து: தேதிகள் & சரிபார்ப்பு →'))}</>}

          {step === 3 && <><h2>{L('Dates', 'தேதிகள்')}</h2>
            <div className="gw-pair"><label>{L('Starting date', 'தொடங்கும் தேதி')}<input type="date" value={f.startDate} onChange={e => put({ startDate: e.target.value, dates: null, ...(dayTouched || !e.target.value ? {} : { auctionDay: String(Number(e.target.value.slice(8))) }) })} /></label>
              <label>{L('Auction time', 'ஏல நேரம்')}<input type="time" value={f.auctionTime} onChange={set('auctionTime')} /></label></div>
            <label>{L('Auction day of every month (1 to 31)', 'ஒவ்வொரு மாதமும் ஏல நாள் (1 முதல் 31)')}<input inputMode="numeric" value={f.auctionDay} onChange={e => { setDayTouched(true); put({ auctionDay: e.target.value, dates: null }); }} />
              <small>{L("Each month's instalment is due from its auction day.", 'ஒவ்வொரு மாதத் தவணையும் அதன் ஏல நாளிலிருந்து செலுத்த வேண்டும்.')}{Number(f.auctionDay) > 28 && L(' In a shorter month the auction is on its last day.', ' குறைந்த நாள் கொண்ட மாதத்தில் ஏலம் கடைசி நாளில் நடக்கும்.')}</small></label>
            {f.startDate && f.startDate < localToday() && <p className="note">{L("This group started in the past. Create it, then key in its earlier auctions and collections from the group's page: each month's payments are dated that month's auction day.", 'இந்த குழு கடந்த காலத்தில் தொடங்கியது. இதை உருவாக்கிய பின், குழு பக்கத்தில் முந்தைய ஏலங்களையும் வசூல்களையும் பதிவு செய்யுங்கள்: ஒவ்வொரு மாத தொகையும் அந்த மாத ஏல தேதியில் பதிவாகும்.')}</p>}
            <AuctionDates L={L} f={f} put={put} open={!!f.startDate && f.startDate < localToday()} />
            {dates.length > 0 && !problem && <div className="gw-check"><h3>{L('Check before you create', 'உருவாக்கும் முன் சரிபார்க்கவும்')}</h3>
              <dl>{[[L('Group', 'குழு'), `${f.name.trim()} (${f.number.trim()})`], [L('Chit value', 'சீட்டு மதிப்பு'), whole(p.value)], [L('Instalment', 'தவணை'), L(`${whole(p.base)} × ${p.months} months`, `${whole(p.base)} × ${p.months} மாதம்`)], [L('Commission', 'கமிஷன்'), f.commissionPct.trim() ? `${f.commissionPct.trim()}%` : L('Entered at each auction', 'ஒவ்வொரு ஏலத்திலும் உள்ளிடப்படும்')],
                [L('Minimum bid', 'குறைந்தபட்ச ஏலத் தொகை'), p && p.floor !== null ? whole(p.floor) : L("The auction's commission", 'அந்த ஏலத்தின் கமிஷன்')], [L('Each new bid goes up by', 'ஒவ்வொரு புதிய ஏலமும் உயர்வது'), f.bidStep ? L(`${whole(Number(f.bidStep) * 100)} or more`, `குறைந்தது ${whole(Number(f.bidStep) * 100)}`) : L('Any amount', 'எந்தத் தொகையும்')], [L('Guarantor check', 'ஜாமீன்தாரர் சரிபார்ப்பு'), f.requireGuarantorBeforePayout ? L('Before every payout', 'ஒவ்வொரு வழங்கலுக்கும் முன்') : L('Off', 'இல்லை')], [L('Late fee', 'தாமதக் கட்டணம்'), lateFeeLine({ ...f, cutoffDaysAfterAuction: Number(f.cutoffDaysAfterAuction), groupGraceDays: Number(f.groupGraceDays), lateFeeValue: parsePaise(f.lateFeeValue) || 0 }, L)], [L('Auctions', 'ஏலங்கள்'), [isPattern(f) ? L(`${ordinal(f.auctionDay)} of every month`, `ஒவ்வொரு மாதமும் ${f.auctionDay}-ஆம் தேதி`) : L('On the dates you set', 'நீங்கள் கொடுத்த தேதிகளில்'), timeText(f.auctionTime)].filter(Boolean).join(', ')], [L('First auction', 'முதல் ஏலம்'), dateText(dates[0])], [L('Last auction, group ends', 'கடைசி ஏலம், குழு முடிவு'), dateText(dates[dates.length - 1])]]
                .map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>}
            {foot(busy ? L('Creating…', 'உருவாக்குகிறது…') : L('Create group', 'குழு உருவாக்கு'), 'collect')}</>}
        </form>}
        <Preview L={L} f={f} />
      </div>
    </div>
  );
}
