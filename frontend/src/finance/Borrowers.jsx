import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { inr, finPath, dateText, matches, rateText } from './fin.js';
import { Stat, Tabs, DataTable, may } from './ui.jsx';
import { reminderLink } from './reminder.js';
import QuickCollect from './QuickCollect.jsx';
import QuickLoan from './QuickLoan.jsx';
import { T } from './i18n.js';

// What the Finance daily screens share (overview, Collections, Pending Dues): the borrowers with Collect and WhatsApp on the row, the overdue and collected-today figures,
// and what to do when nothing has been lent yet. rows and cards are GET /finance/home.
export const reminderOf = ctx => ({ business: ctx.data.settings.business, today: ctx.data.today });
const STATE = { overdue: 'bad', due: 'gold', on_track: 'good' };
const stateText = (r, today) => (r.state === 'overdue' ? T(r.daysOverdue === 1 ? '{0} day late' : '{0} days late', [r.daysOverdue]) : r.state === 'due' ? (r.dueDate < today ? T('Due now') : T('Due Today')) : T('On Track'));
export const WhatsApp = ({ r, o, onOpen }) => <a className="btn sm fquiet" target="_blank" rel="noopener noreferrer" href={reminderLink(r, o)} onClick={onOpen} aria-label={T('WhatsApp reminder to {0}', [r.client ? r.client.name : ''])}>WhatsApp</a>;

// Everyone overdue, each with the button that opens WhatsApp with their reminder filled in.
function OverdueReminders({ ctx, rows, o }) {
  const [sent, setSent] = useState({});
  return (
    <div className="fsheet">
      <h2>{T('Remind overdue borrowers')}</h2>
      <p className="sub">{T('WhatsApp opens with the message ready. Press send there.')}</p>
      <div className="fremind">{rows.map(r => <div key={r.loanId}><span><b>{r.client ? r.client.name : ''}</b><small>{r.loanNo} · {stateText(r, o.today)}</small></span><b className="num neg">{inr(r.duePaise)}</b>
        <span className="r"><WhatsApp r={r} o={o} onOpen={() => setSent({ ...sent, [r.loanId]: true })} />{sent[r.loanId] && <small className="pos">{T('✓ Opened')}</small>}</span></div>)}</div>
      <div className="acts"><button type="button" className="btn fquiet" onClick={ctx.closeSheet}>{T('Close')}</button></div>
    </div>
  );
}

export function LateCard({ ctx, rows, c }) {
  const late = rows.filter(r => r.state === 'overdue'), o = reminderOf(ctx);
  return (late.length > 0 ? <button type="button" className="fstat link late" data-more={T('Remind on WhatsApp ›')} onClick={() => ctx.openSheet(<OverdueReminders ctx={ctx} rows={late} o={o} />)}>
            <span>{T('Overdue Interest')}</span><b className="num neg">{inr(c.interestOverduePaise)}</b><small>{T(c.overdueBorrowers === 1 ? '{0} borrower late' : '{0} borrowers late', [c.overdueBorrowers])}{c.principalOverduePaise > 0 ? ' · ' + T('and {0} of principal past its end date', [inr(c.principalOverduePaise)]) : ''}</small></button>
            : <Stat label={T('Overdue Interest')} value={inr(0)} hint={T('Nobody is late')} />);
}
export const CollectedCard = ({ c, to }) => <Stat label={T('Collected Today')} value={inr(c.collectedPaise)} tone="pos" to={to} hint={T('Cash {0} · Bank / UPI {1}', [inr(c.collectedCashPaise), inr(c.collectedBankPaise)]) + (c.collectedOtherPaise > 0 ? ' · ' + T('Other {0}', [inr(c.collectedOtherPaise)]) : '')} />;

// Nothing lent yet: say so, and open the first step.
export function StartLending({ ctx, onSaved }) {
  const canMake = may(ctx, 'finance', 'financeapprove');
  return (
    <div className="panel fstart">
      <h2>{T('No running loans')}</h2>
      <p>{T('Your borrowers will show here with what each one has to pay, and buttons to collect and to remind on WhatsApp.')}</p>
      {canMake ? <button type="button" className="btn pri" onClick={() => ctx.openSheet(<QuickLoan ctx={ctx} onSaved={onSaved} />)}>{T('+ Give New Loan')}</button> : <p className="sub">{T('Someone with the Finance permission gives the loans.')}</p>}
    </div>
  );
}

// first: the tab open at the start: all, action (due today and overdue) or on_track.
export default function BorrowerList({ ctx, rows, onSaved, first = 'all' }) {
  const [tab, setTab] = useState(first), [q, setQ] = useState(''), canPay = may(ctx, 'financecollect'), o = reminderOf(ctx);
  const inTab = (r, k) => k === 'all' || (k === 'on_track') === (r.state === 'on_track');
  const people = k => new Set(rows.filter(r => inTab(r, k)).map(r => (r.client ? r.client.id : r.loanId))).size;
  const shown = useMemo(() => rows.filter(r => inTab(r, tab) && matches({ ...r.client, loanNo: r.loanNo }, q, ['name', 'shopNo', 'phone', 'loanNo'])).map(r => ({ ...r, name: r.client ? r.client.name : '' })), [rows, tab, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const collect = loanId => ctx.openSheet(<QuickCollect ctx={ctx} rows={rows} loanId={loanId} onSaved={onSaved} />);
  const cols = [
    { key: 'name', label: T('Borrower'), render: r => <><Link className="fname" to={finPath.loan(r.loanId)}>{r.name}</Link><div className="sub">{r.loanNo}{r.security ? ` · ${r.security}` : ''}</div></> },
    { key: 'principalOutPaise', label: T('Principal Still Out'), type: 'money', render: r => <><b>{inr(r.principalOutPaise)}</b><div className="sub">{rateText(r.rate)}</div></> },
    { key: 'monthlyInterestPaise', label: T('Monthly Interest'), type: 'money' },
    { key: 'duePaise', label: T('To pay now'), type: 'money', blankZero: true, render: r => (r.duePaise > 0 ? <><b className={r.state === 'overdue' ? 'neg' : ''}>{inr(r.duePaise)}</b>{r.principalDuePaise > 0 && <div className="sub">{T('with the principal')}</div>}</> : '–') },
    { key: 'dueDate', label: T('Due date'), type: 'date' },
    { key: 'state', label: T('Status'), nosort: true, render: r => <span className={'fbadge ' + STATE[r.state]}>{stateText(r, o.today)}</span> },
    { key: 'a', label: T('Actions'), nosort: true, render: r => <span className="facts"><WhatsApp r={r} o={o} />{canPay && <button type="button" className="btn sm pri collect" onClick={() => collect(r.loanId)}>{T('Collect')}</button>}</span> }
  ];
  return (
    <>
      <div className="fbar fhome-bar"><Tabs label={T('Borrowers')} value={tab} onChange={setTab} tabs={[['all', T('All Borrowers'), people('all')], ['action', T('Due Today & Overdue'), people('action')], ['on_track', T('On Track'), people('on_track')]]} />
        <input type="search" className="fsearch" value={q} onChange={e => setQ(e.target.value)} placeholder={T('Search borrower name or loan number')} aria-label={T('Search borrower name or loan number')} /></div>
      <DataTable rows={shown} rowKey={r => r.loanId} columns={cols} empty={q ? T('No borrower matches.') : tab === 'action' ? T('Nobody has anything to pay today.') : T('Nothing here right now.')} />
    </>
  );
}
