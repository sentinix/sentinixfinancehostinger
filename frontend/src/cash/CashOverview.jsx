import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { paiseINR } from '../chit/shared.js';
import { dateText } from '../chit/chitBook.js';
import { differenceText, modeText } from './cashView.js';
import BankTransferButton from './BankTransfer.jsx';

const money = p => (p < 0 ? '−' : '') + paiseINR(Math.abs(p)).replace(/\.00$/, '');
const FIRST = 12;
const MODULES = { chit: ['Chit', 'சீட்டு'], finance: ['Finance', 'நிதி'], investor: ['Investor', 'முதலீட்டாளர்'], property: ['Property', 'சொத்து'], expense: ['Expense', 'செலவு'], transfer: ['Cash ↔ Bank', 'ரொக்கம் ↔ வங்கி'], cash: ['Cash entry', 'ரொக்கப் பதிவு'] };
// What the server writes in English at the start of a line, in Tamil. What follows it (a loan number, a month, a note) stays as it is.
const WHAT_TA = { Collection: 'வசூல்', 'Old advance': 'பழைய முன்பணம்', 'Bad debt collected': 'வராக்கடன் வசூல்', 'Paid to auction winner': 'ஏல வெற்றியாளருக்கு வழங்கியது', 'Refund to a member who left': 'விலகிய உறுப்பினருக்குத் திருப்பியது', 'Excess paid back to an excess member': 'கூடுதல் தொகை திருப்பியது',
  'Company auction money given out': 'நிறுவன ஏலப் பணம் கொடுத்தது', 'Company auction money received back': 'நிறுவன ஏலப் பணம் திரும்ப வந்தது', 'Loan given': 'கடன் வழங்கியது', 'Loan collection': 'கடன் வசூல்', 'Loan advance paid back': 'கடன் முன்பணம் திருப்பியது', 'Borrowed from investor': 'முதலீட்டாளரிடம் வாங்கியது', 'Interest paid to investor': 'முதலீட்டாளருக்கு வட்டி', 'Principal returned to investor': 'முதலீட்டாளருக்கு அசல் திருப்பியது', 'Finance expense': 'நிதி செலவு',
  'Rent received': 'வாடகை வரவு', 'Deposit received': 'முன்பணம் வரவு', 'Deposit paid back': 'முன்பணம் திருப்பியது', 'Rent paid back': 'வாடகை திருப்பியது', 'Property expense': 'சொத்து செலவு', Expense: 'செலவு', 'Cash received': 'ரொக்கம் பெறப்பட்டது', 'Cash paid out': 'ரொக்கம் வழங்கப்பட்டது', 'Cash expense': 'ரொக்கச் செலவு',
  'Cash deposited in the bank': 'வங்கியில் செலுத்திய ரொக்கம்', 'Cash withdrawn from the bank': 'வங்கியிலிருந்து எடுத்த ரொக்கம்', 'Commission taken out by the owner': 'உரிமையாளர் எடுத்த கமிஷன்' };
const whatText = (s, L) => { const i = s.indexOf(' · '), head = i < 0 ? s : s.slice(0, i); return L(s, (WHAT_TA[head] || head) + (i < 0 ? '' : s.slice(i))); };

function Line({ l, L }) {
  const [en, ta] = MODULES[l.module] || MODULES.cash, sign = l.transfer ? '⇄' : l.dir === 'in' ? '+' : '−';
  const mode = l.transfer ? (l.dir === 'out' ? L('Cash → Bank', 'ரொக்கம் → வங்கி') : L('Bank → Cash', 'வங்கி → ரொக்கம்')) : l.toVerify ? '' : modeText(l.mode, L);
  return (
    <li className={l.pending ? 'cm-line wait' : 'cm-line'}>
      <span className={'cm-tag m-' + l.module}>{L(en, ta)}</span>
      <div className="cm-what"><b>{whatText(l.what, L)}{l.name && ` — ${l.name}`}{l.groups.length > 0 && ` (${l.groups.join(', ')})`}</b>
        <span className="sub">{[l.time, mode, l.ref, l.by, l.lateFeePaise > 0 && L(`with late fee ${money(l.lateFeePaise)}`, `தாமதக் கட்டணம் ${money(l.lateFeePaise)} உட்பட`)].filter(Boolean).join(' · ')}
          {l.pending && <em>{L('Waiting for approval, not counted yet', 'ஒப்புதலுக்காக, இன்னும் சேரவில்லை')}</em>}{l.toVerify && <em>{L('Cash, UPI or bank? Not counted yet', 'ரொக்கமா, UPIயா, வங்கியா? இன்னும் சேரவில்லை')}</em>}</span></div>
      <b className={'cm-amt ' + (l.transfer ? 'move' : l.dir === 'in' ? 'pos' : 'neg')}>{sign} {money(l.amountPaise)}</b>
    </li>
  );
}

// The first screen of Cash Management: the cash box, the bank / UPI balance and the two together, then today's money in and out of Chit, Finance, Investors, Property and Expenses
// (GET /cash/overview). onOpen(part): opens the full section below at 'count', 'entry' or 'verify'.
export default function CashOverview({ L, ctx, r, onSaved, onOpen, can }) {
  const [all, setAll] = useState(false), shown = all ? r.lines : r.lines.slice(0, FIRST), n = r.lines.length;
  const box = r.countedPaise != null ? differenceText(r.differencePaise, L) : null, acts = can('cashentry') || can('cashapprove');
  const bankNote = r.accountPaise < 0 ? L('Below zero: record the cash you deposited in the bank', 'பூஜ்ஜியத்துக்குக் கீழ்: வங்கியில் செலுத்திய ரொக்கத்தைப் பதியவும்') : L('From every bank and UPI entry recorded here', 'இங்கு பதிந்த எல்லா வங்கி, UPI பதிவுகளிலிருந்து');
  return (
    <div className="cm-home">
      <div className="cm-top"><div><h1>{L('Cash & Bank Management', 'ரொக்கம் & வங்கி நிர்வாகம்')}</h1><p className="sub">{L('Chit, Finance, Investors, Property and Expenses in one place', 'சீட்டு, நிதி, முதலீட்டாளர், சொத்து, செலவுகள் ஒரே இடத்தில்')}</p></div>
      <div className="cm-acts">
        <BankTransferButton ctx={ctx} date={r.date} onSaved={onSaved} className="btn pri" label={L('⇄ Move Cash ↔ Bank', '⇄ ரொக்கம் ↔ வங்கி மாற்று')} />
        {r.start && acts && <button type="button" className="btn cm-quiet" onClick={() => onOpen('entry')}>{L('+ Add a cash entry', '+ ரொக்கப் பதிவு')}</button>}
        {r.start && can('cashcount', 'cashapprove') && <button type="button" className="btn cm-quiet" onClick={() => onOpen('count')}>{L("Count today's cash", 'இன்றைய ரொக்கத்தை எண்ணு')}</button>}
      </div></div>
      <div className="cm-cards">
        <div className="cm-card box"><span>{L('1. Physical Cash in Office Box', '1. அலுவலகப் பெட்டியில் ரொக்கம்')}</span><b className={r.cashPaise < 0 ? 'neg' : ''}>{money(r.cashPaise)}</b>
          <small>{!r.start ? L('From the records only: the opening cash is not entered yet', 'பதிவுகளின்படி மட்டும்: தொடக்க ரொக்கம் இன்னும் பதியவில்லை') : box ? <>{L('Counted today:', 'இன்று எண்ணியது:')} {money(r.countedPaise)} · <b className={box.tone}>{box.text}</b></> : L('Notes and coins that should be in the box now', 'இப்போது பெட்டியில் இருக்க வேண்டிய ரொக்கம்')}</small></div>
        <div className="cm-card bank"><span>{L('2. Bank & UPI Balance', '2. வங்கி & UPI இருப்பு')}</span><b className={r.accountPaise < 0 ? 'neg' : ''}>{money(r.accountPaise)}</b><small className={r.accountPaise < 0 ? 'neg' : ''}>{bankNote}</small></div>
        <div className="cm-card total"><span>{L('3. Total Available Money (Cash + Bank)', '3. மொத்த இருப்பு (ரொக்கம் + வங்கி)')}</span><b>{money(r.totalPaise)}</b><small>{L('Chit, Finance, Investors, Property and Expenses together', 'சீட்டு, நிதி, முதலீட்டாளர், சொத்து, செலவுகள் அனைத்தும் சேர்த்து')}</small></div>
      </div>
      {(r.waiting.records > 0 || r.verify.records > 0) && <p className="cm-alert" role="status">{L('Not in these balances yet:', 'இந்த இருப்பில் இன்னும் சேராதவை:')}
        {r.waiting.records > 0 && <Link to="/cash/transactions?only=entries">{L(`${r.waiting.records} waiting for approval (${money(r.waiting.amountPaise)})`, `${r.waiting.records} ஒப்புதலுக்காக (${money(r.waiting.amountPaise)})`)}</Link>}
        {r.verify.records > 0 && <button type="button" onClick={() => onOpen('verify')}>{L(`${r.verify.records} with no cash, UPI or bank marked (${money(r.verify.amountPaise)})`, `${r.verify.records} பதிவுகளில் ரொக்கம் / UPI / வங்கி குறிக்கவில்லை (${money(r.verify.amountPaise)})`)}</button>}</p>}
      <div className="panel cm-feed">
        <div className="cm-feed-top"><div><h3>{L("Today's Money In & Out", 'இன்றைய பண வரவு & செலவு')}</h3><span className="sub">{dateText(r.date)} · {L(`${n} ${n === 1 ? 'entry' : 'entries'}`, `${n} பதிவுகள்`)}</span></div>
          <div className="cm-sums"><span>{L('In', 'வரவு')} <b className="pos">{money(r.inPaise)}</b></span><span>{L('Out', 'செலவு')} <b className="neg">{money(r.outPaise)}</b></span></div></div>
        {!n ? <p className="note">{L('No money has moved today.', 'இன்று பண நடமாட்டம் இல்லை.')}</p> : <ul>{shown.map(l => <Line key={l.key} l={l} L={L} />)}</ul>}
        <div className="cm-feed-foot">{shown.length < n && <button type="button" className="btn sm cm-quiet" onClick={() => setAll(true)}>{L(`Show all ${n}`, `அனைத்தும் காட்டு (${n})`)}</button>}
          <Link to="/cash/transactions">{L('Other days →', 'பிற நாட்கள் →')}</Link></div>
      </div>
    </div>
  );
}
