import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import BankTransferButton from '../cash/BankTransfer.jsx';
import { handoverPath } from '../cash/handoverView.js';
import { setBusiness } from '../chit/exportTable.js';
import { memberCollectPath } from '../chit/memberPay.js';
import { payoutsPath } from '../chit/tasks.js';
import { setFinLang } from '../finance/i18n.js';
import { BOX, dueWhat, duePast, dueTitle, dueWhen, followUpLink, handoverText, heldPaise, istMinutes, lateHandover, ledgerChallan, net, partText, printSummary, promiseOwes, promiseText, promiseWhere, rupees } from './board.js';

// Opened only when pressed, so the first screen stays a small download.
const QuickCollect = React.lazy(() => import('../finance/QuickCollect.jsx')), PayInvestor = React.lazy(() => import('../investors/PayInvestor.jsx'));
const FIRST = 3, AGAIN = 5 * 60e3;

function Money({ ctx, m, date, reload }) {
  const { L } = ctx, bad = p => (p < 0 ? 'neg' : ''), may = ctx.can('cashentry') || ctx.can('cashapprove'), label = L('Reconcile Cash ↔ Bank', 'ரொக்கம் ↔ வங்கி சரிசெய்');
  return (
    <section className="tc-strip" aria-label={L('Money now', 'இப்போதைய இருப்பு')}>
      <div className="tc-fund"><span>{L('Physical Cash in Office Box', 'அலுவலகப் பெட்டியில் ரொக்கம்')}</span><b className={bad(m.cashPaise)}>{rupees(m.cashPaise)}</b>{!m.start && <small>{L('From the records: no opening cash entered', 'பதிவுகளின்படி: தொடக்க ரொக்கம் பதியவில்லை')}</small>}</div>
      <div className="tc-fund"><span>{L('Bank / UPI Balance', 'வங்கி / UPI இருப்பு')}</span><b className={bad(m.accountPaise)}>{rupees(m.accountPaise)}</b><small>{L('From the entries recorded here', 'இங்கு பதிந்தவற்றின்படி')}</small></div>
      <div className="tc-fund sum"><span>{L('Total Available Funds', 'மொத்த இருப்பு')}</span><b className={bad(m.totalPaise)}>{rupees(m.totalPaise)}</b></div>
      {may ? <BankTransferButton ctx={ctx} date={date} onSaved={reload} className="btn sm" label={label} /> : <Link className="btn sm" to="/cash">{label}</Link>}
      {(m.waiting.records > 0 || m.verify.records > 0) && <p className="tc-not">{L('Not in these balances:', 'இந்த இருப்பில் சேராதவை:')}{' '}
        {m.waiting.records > 0 && <Link to="/cash/transactions?only=entries">{L(`${rupees(m.waiting.amountPaise)} waiting for approval`, `${rupees(m.waiting.amountPaise)} ஒப்புதலுக்காக`)}</Link>}{m.waiting.records > 0 && m.verify.records > 0 && ' · '}
        {m.verify.records > 0 && <Link to="/cash">{L(`${rupees(m.verify.amountPaise)} with no cash, UPI or bank marked`, `${rupees(m.verify.amountPaise)} ரொக்கம் / UPI / வங்கி குறிக்காதவை`)}</Link>}</p>}
    </section>
  );
}

const BIZ = { chit: 'chit', finance: 'finance', investor: 'investors', office: 'property' };
function Boxes({ L, d }) {
  const names = BOX(L), side = (b, dir, label) => <div className="tc-side"><div className="tc-line top"><span>{label}</span><b className={dir === 'in' ? 'pos' : 'neg'}>{rupees(b[dir + 'Paise'])}</b></div>
    {b[dir].map(x => <div className="tc-line" key={x.key}><span>{partText(L, b.key, x.key)}</span><span>{rupees(x.amountPaise)}</span></div>)}</div>;
  return (
    <section aria-label={L("Today's money in and out", 'இன்றைய வரவு செலவு')}>
      <div className="tc-boxes">{d.boxes.map(b => <div key={b.key} className={'tc-box biz-' + BIZ[b.key]}><h2><i aria-hidden="true" />{names[b.key]}</h2>
        {side(b, 'in', L('Varavu (In)', 'வரவு'))}{side(b, 'out', L('Outward (Out)', 'செலவு'))}
        <div className="tc-line net"><span>{L('Net flow', 'நிகரம்')}</span><b className={b.netPaise < 0 ? 'neg' : b.netPaise > 0 ? 'pos' : ''}>{net(b.netPaise)}</b></div></div>)}</div>
      <p className="tc-foot"><Link to="/expenses">{L("Today's entries in Varavu & Outward", 'இன்றைய பதிவுகள்: வரவு & செலவு')}</Link>{d.noModePaise > 0 && <span>{L(`${rupees(d.noModePaise)} in these boxes has no cash, UPI or bank marked`, `இதில் ${rupees(d.noModePaise)}-க்கு ரொக்கம் / UPI / வங்கி குறிக்கவில்லை`)}</span>}</p>
    </section>
  );
}

function Alerts({ L, title, tone, list, row, foot }) {
  const [all, setAll] = useState(false);
  if (!list.length) return null;
  return (
    <section className={'tc-group ' + tone} aria-label={title}><h2>{title}<span className="tc-count">{list.length}</span></h2>
      <ul>{(all ? list : list.slice(0, FIRST)).map(row)}</ul>
      {list.length > FIRST && !all && <button type="button" className="tc-more" onClick={() => setAll(true)}>{L(`Show all ${list.length}`, `அனைத்தும் காட்டு (${list.length})`)}</button>}{foot}</section>
  );
}
function Alert({ red, name, amount, when, note, tag, children }) {
  return <li className={red ? 'red' : ''}><div className="tc-top"><b>{name}</b>{tag && <span className="tc-tag">{tag}</span>}<b className="tc-amt">{amount}</b></div><div className="tc-when">{when}</div>{note && <div className="tc-note">{note}</div>}<div className="tc-do">{children}</div></li>;
}

// The owner's morning and evening page: the money there is now, today's in and out of four businesses, and only what needs attention (GET /today).
export default function CommandCenter({ ctx, head }) {
  const { L, lang, can, navigate } = ctx, business = ctx.data.settings.business;
  setBusiness(business); setFinLang(lang);
  const [d, setD] = useState(null), [error, setError] = useState(''), [now, setNow] = useState(() => new Date()), minutes = istMinutes(now);
  const load = useCallback(() => api('/today').then(x => { setD(x); setError(''); setNow(new Date()); }, e => setError(e.message)), []);
  useEffect(() => {
    load();
    let last = Date.now();
    const again = () => { setNow(new Date()); if (document.visibilityState === 'visible' && Date.now() - last > AGAIN) { last = Date.now(); load(); } };   // the page may stay open all day
    const t = setInterval(again, 60e3); document.addEventListener('visibilitychange', again);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', again); };
  }, [load]);
  const time = now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
  const sheet = x => ctx.openSheet(<Suspense fallback={<p className="sub">{L('Loading…', 'ஏற்றுகிறது…')}</p>}>{x}</Suspense>);
  const collect = p => (p.module === 'chit' ? navigate(memberCollectPath(p.memberId)) : sheet(<QuickCollect ctx={ctx} rows={[]} loanId={p.loanId} onSaved={load} />));
  const parts = d ? d.parts : {}, sees = Object.values(parts).some(Boolean), count = d ? d.promises.length + d.handovers.length + d.deadlines.length : 0;
  const checked = [parts.promises && L('payment promises', 'வாக்குறுதிகள்'), parts.handovers && L('agent cash', 'முகவர் ரொக்கம்'), parts.investors && L('investor interest', 'முதலீட்டாளர் வட்டி'), parts.winners && L('winner payouts', 'வெற்றியாளர் தொகை'), parts.tds && 'TDS'].filter(Boolean).join(', ');
  return (
    <div className="tc">
      <div className="tc-head">{head}{d && sees && <button type="button" className="btn sm no-print" onClick={() => printSummary(d, { time, minutes }, L)}>{L('Print Owner Summary', 'சுருக்கத்தை அச்சிடு')}</button>}</div>
      {error && <div className="alert" role="alert">{error} <button type="button" className="btn sm" onClick={load}>{L('Try again', 'மீண்டும் முயற்சி')}</button></div>}
      {!d ? !error && <p className="sub" role="status">{L('Loading…', 'ஏற்றுகிறது…')}</p> : <>
        {d.money && <Money ctx={ctx} m={d.money} date={d.today} reload={load} />}
        {d.boxes && <Boxes L={L} d={d} />}
        {sees && !count && <p className="tc-clear" role="status"><b>{L('Nothing needs attention now.', 'இப்போது கவனிக்க வேண்டியது எதுவும் இல்லை.')}</b> {L(`Checked: ${checked}.`, `சரிபார்த்தவை: ${checked}.`)}</p>}
        {count > 0 && <div className="tc-alerts">
          <Alerts L={L} tone="t-bad" title={L('Broken Payment Promises', 'காப்பாற்றாத வாக்குறுதிகள்')} list={d.promises} row={p => (
            <Alert key={p.id} red={p.promisedOn < d.today} name={p.name} tag={p.module === 'chit' ? L('Prized chit', 'சீட்டு எடுத்தவர்') : L('Finance', 'நிதி')} amount={promiseOwes(L, p)} when={promiseText(L, p, d.today)} note={`${promiseWhere(p)} · “${p.note}”`}>
              <a className="btn sm quiet" target="_blank" rel="noopener noreferrer" href={followUpLink(p, { business, today: d.today }, L)} aria-label={L(`WhatsApp follow-up to ${p.name}`, `${p.name}-க்கு WhatsApp`)}>{L('WhatsApp Follow-Up', 'WhatsApp நினைவூட்டல்')}</a>
              {(p.module === 'chit' ? d.can.collectChit : d.can.collectFinance) && <button type="button" className="btn sm collect" onClick={() => collect(p)}>{L('Collect', 'வசூல்')}</button>}</Alert>)} />
          <Alerts L={L} tone="t-gold" title={L('Unverified Agent Cash', 'சரிபார்க்காத முகவர் ரொக்கம்')} list={d.handovers} row={h => (
            <Alert key={h.agent} red={lateHandover(h, minutes)} name={h.name} amount={rupees(heldPaise(h))} when={handoverText(L, h)}>
              {h.own ? <span className="sub">{L('Your own cash. Someone else has to verify it.', 'உங்கள் சொந்த வசூல். வேறொருவர் சரிபார்க்க வேண்டும்.')}</span> : <Link className={'btn sm' + (d.can.verify ? ' pri' : ' quiet')} to={handoverPath({ agent: h.agent, date: h.earlier.length ? h.earlier[0].date : '' })}>{d.can.verify ? L('Verify Handover', 'ரொக்கத்தைச் சரிபார்') : L('View', 'பார்')}</Link>}</Alert>)} />
          <Alerts L={L} tone="t-live" title={L('Payouts & Deadlines (3 days)', 'செலுத்த வேண்டியவை (3 நாள்)')} list={d.deadlines} row={x => (
            <Alert key={x.kind + (x.auctionId || x.month || x.borrowing.id)} red={duePast(x)} name={dueTitle(L, x)} amount={rupees(x.amountPaise)} when={dueWhen(L, x)} note={dueWhat(L, x)}>
              {x.kind === 'investor' ? (d.can.payInvestor ? <button type="button" className="btn sm pri" onClick={() => sheet(<PayInvestor ctx={ctx} b={x.borrowing} onSaved={load} />)}>{L('Pay Investor', 'முதலீட்டாளருக்குக் கொடு')}</button> : <Link className="btn sm quiet" to="/investors">{L('View', 'பார்')}</Link>)
                : x.kind === 'winner' ? <Link className={'btn sm' + (d.can.payWinner ? ' pri' : ' quiet')} to={payoutsPath(x.auctionId)}>{d.can.payWinner ? L('Pay Winner', 'வெற்றியாளருக்கு வழங்கு') : L('View', 'பார்')}</Link>
                : <Link className={'btn sm' + (x.may ? ' pri' : ' quiet')} to={x.may ? ledgerChallan(x) : '/client-ledger?tab=tds'}>{x.may ? L('Record Challan', 'சலான் பதிவு') : L('View', 'பார்')}</Link>}</Alert>)} />
        </div>}
        {d.promisesNotWon > 0 && can('auctionview') && <p className="tc-foot"><Link to="/chit/dues">{L(`${d.promisesNotWon} more missed a promise but have not taken a chit yet`, `சீட்டு எடுக்காத மேலும் ${d.promisesNotWon} பேர் வாக்குறுதி தவறினர்`)}</Link></p>}
      </>}
    </div>
  );
}
