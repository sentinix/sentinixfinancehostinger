import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { inr, monthText, finPath, dateText, matches, rateText } from './fin.js';
import { useLoad, Loading, ErrorBox, FinHead, Stat, Tabs, DataTable, Empty, may } from './ui.jsx';
import { reminderLink } from './reminder.js';
import QuickCollect from './QuickCollect.jsx';
import QuickLoan from './QuickLoan.jsx';
import { T } from './i18n.js';

// The Finance overview, for daily work: four figures, then every borrower with Collect and WhatsApp on the row, whoever is latest first. The other figures and the
// charts are one tap away, under "More figures and charts". Every number is from the server's records.

function ranges(t) {
  const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)), fy = m >= 4 ? y : y - 1;
  return [['all', 'All time', '', t], ['month', 'This month', t.slice(0, 8) + '01', t], ['fy', `FY ${fy}-${String(fy + 1).slice(2)}`, `${fy}-04-01`, t]];
}

// Vertical bars, one or two series per month, with a hover tooltip and a table view. series: [{ key, label, cls }]
function BarChart({ title, rows, series, labelOf, money = true }) {
  const [hover, setHover] = useState(null), [table, setTable] = useState(false);
  const max = Math.max(1, ...rows.flatMap(r => series.map(s => r[s.key] || 0)));
  const fmt = v => (money ? inr(v) : String(v));
  const anyData = rows.some(r => series.some(s => r[s.key]));
  return (
    <div className="panel fchart">
      <div className="fchart-h"><h2>{title}</h2><button type="button" className="btn sm ghost" onClick={() => setTable(!table)}>{table ? T('Show chart') : T('Show as table')}</button></div>
      {series.length > 1 && <div className="flegend">{series.map(s => <span key={s.key}><i className={s.cls} aria-hidden="true" />{s.label}</span>)}</div>}
      {!anyData ? <p className="sub">{T('Nothing recorded in this period yet.')}</p> : table
        ? <table className="fmini"><thead><tr><th>{rows[0] && rows[0].month ? T('Month') : ''}</th>{series.map(s => <th key={s.key} className="r">{s.label}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}><td>{labelOf(r)}</td>{series.map(s => <td key={s.key} className="r num">{fmt(r[s.key] || 0)}</td>)}</tr>)}</tbody></table>
        : <div className="fbars" role="img" aria-label={title} onMouseLeave={() => setHover(null)}>
          {rows.map((r, i) => (
            <div key={i} className="fbar-col" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0}>
              <div className="fbar-stack">{series.map(s => <i key={s.key} className={s.cls} style={{ height: `${Math.max(r[s.key] > 0 ? 2 : 0, (100 * (r[s.key] || 0)) / max)}%` }} />)}</div>
              <span className="fbar-x">{labelOf(r, true)}</span>
              {hover === i && <div className="ftip" role="status"><b>{labelOf(r)}</b>{series.map(s => <span key={s.key}>{s.label}: <b className="num">{fmt(r[s.key] || 0)}</b></span>)}</div>}
            </div>
          ))}
        </div>}
    </div>
  );
}

// The figures and charts for the owner: money moved (collected, given, accrued) follows the date filter, balances are as of today.
function MoreFigures({ ctx }) {
  const t = ctx.data.today, list = ranges(t), [pick, setPick] = useState('all');
  const [, , from, to] = list.find(r => r[0] === pick);
  const { data, error, loading, reload } = useLoad(() => api(`/finance/dashboard?from=${from}&to=${to}`), [from, to]);
  const reports = may(ctx, 'financereports');
  const rep = key => (reports ? finPath.reports(key) : undefined);
  const c = data && data.cards, label = T(pick === 'all' ? 'all time' : pick === 'month' ? 'this month' : list.find(r => r[0] === pick)[1]);
  return (
    <>
      <div className="filters" role="group" aria-label={T('Period')}>{list.map(([k, txt]) => <button key={k} type="button" aria-pressed={pick === k} onClick={() => setPick(k)}>{T(txt)}</button>)}</div>
      <ErrorBox error={error} retry={reload} />
      {loading && !data ? <Loading /> : data && <>
        <h2 className="fsec">{T('Today')}</h2>
        <div className="fstats">
          <Stat label={T('Today’s collections')} value={inr(c.todayCollectionsPaise)} to={rep('daily-collection') && `${rep('daily-collection')}&from=${t}&to=${t}`} />
          <Stat label={T('This month’s collections')} value={inr(c.monthCollectionsPaise)} to={rep('monthly-collection') && `${rep('monthly-collection')}&from=${t.slice(0, 8)}01&to=${t}`} />
          <Stat label={T('Total overdue')} value={inr(c.overduePaise)} tone={c.overduePaise ? 'neg' : ''} to={finPath.dues('overdue_interest')} hint={T('{0} loan{1} overdue', [c.overdueLoans, c.overdueLoans === 1 ? '' : 's'])} />
          {(c.pendingApproval > 0 || c.drafts > 0) && <Stat label={T('Waiting for approval')} value={String(c.pendingApproval)} to={finPath.loans() + '?status=pending'} hint={c.drafts ? `${c.drafts} draft${c.drafts === 1 ? '' : 's'}` : ''} />}
        </div>
        <h2 className="fsec">{T('Outstanding now')}</h2>
        <div className="fstats">
          <Stat label={T('Active clients')} value={String(c.activeClients)} to={finPath.clients() + '?status=active'} />
          <Stat label={T('Principal still out')} value={inr(c.principalOutPaise)} to={rep('principal-outstanding')} />
          <Stat label={T('Interest pending')} value={inr(c.interestPendingPaise)} to={rep('pending-interest') || finPath.dues('due_today')} hint={T('Charged and not yet paid')} />
          <Stat label={T('Active loans')} value={String(c.activeLoans)} to={finPath.loans() + '?status=active'} />
          <Stat label={T('Overdue loans')} value={String(c.overdueLoans)} tone={c.overdueLoans ? 'neg' : ''} to={finPath.loans() + '?status=overdue'} />
          <Stat label={T('Closed loans')} value={String(c.closedLoans)} to={finPath.loans() + '?status=closed'} />
        </div>
        <h2 className="fsec">{T('Money moved · {0}', [label])}</h2>
        <div className="fstats">
          <Stat label={T('Total amount financed')} value={inr(c.financedPaise)} to={rep('disbursements') && `${rep('disbursements')}&from=${from}&to=${to}`} />
          <Stat label={T('Principal recovered')} value={inr(c.principalRecoveredPaise)} to={rep('principal-recovery') && `${rep('principal-recovery')}&from=${from}&to=${to}`} hint={T('Not income')} />
          <Stat label={T('Interest accrued')} value={inr(c.interestAccruedPaise)} to={rep('interest-accrual') && `${rep('interest-accrual')}&from=${from}&to=${to}`} hint={T('Charged (earned), net of waivers')} />
          <Stat label={T('Interest collected')} value={inr(c.interestCollectedPaise)} tone="pos" to={rep('interest-collection') && `${rep('interest-collection')}&from=${from}&to=${to}`} hint={T('Actually received')} />
        </div>
        <div className="fgrid">
          <BarChart title={T('Monthly collection trend')} rows={data.trend} series={[{ key: 'collectedPaise', label: T('Collected'), cls: 's1' }]} labelOf={(r, s) => (s ? monthText(r.month).slice(0, 3) : monthText(r.month))} />
          <BarChart title={T('Interest income trend')} rows={data.trend} series={[{ key: 'interestAccruedPaise', label: T('Accrued'), cls: 's1' }, { key: 'interestCollectedPaise', label: T('Collected'), cls: 's2' }]} labelOf={(r, s) => (s ? monthText(r.month).slice(0, 3) : monthText(r.month))} />
          <BarChart title={T('Finance disbursement trend')} rows={data.trend} series={[{ key: 'disbursedPaise', label: T('Given'), cls: 's1' }]} labelOf={(r, s) => (s ? monthText(r.month).slice(0, 3) : monthText(r.month))} />
          <div className="panel fchart"><div className="fchart-h"><h2>{T('Overdue summary')}</h2><Link className="btn sm ghost" to={finPath.dues('overdue_interest')}>{T('Open dues')}</Link></div>
            {data.overdueBuckets.every(b => !b.count) ? <p className="sub">{T('Nothing is overdue.')}{' '}</p> :
              <div className="fhbars">{data.overdueBuckets.map(b => { const max = Math.max(1, ...data.overdueBuckets.map(x => x.amountPaise));
                return <div key={b.label} className="fhbar"><span>{T(b.label)}</span><div><i className="s1" style={{ width: `${(100 * b.amountPaise) / max}%` }} /></div><b className="num">{inr(b.amountPaise)} <span className="sub">({b.count}{' '}{T('loan')}{b.count === 1 ? '' : 's'})</span></b></div>; })}</div>}
          </div>
        </div>
      </>}
    </>
  );
}

const STATE = { overdue: 'bad', due: 'gold', on_track: 'good' };
const stateText = (r, today) => (r.state === 'overdue' ? T(r.daysOverdue === 1 ? '{0} day late' : '{0} days late', [r.daysOverdue]) : r.state === 'due' ? (r.dueDate < today ? T('Due now') : T('Due Today')) : T('On Track'));
const WhatsApp = ({ r, o, onOpen }) => <a className="btn sm fquiet" target="_blank" rel="noopener noreferrer" href={reminderLink(r, o)} onClick={onOpen} aria-label={T('WhatsApp reminder to {0}', [r.client ? r.client.name : ''])}>WhatsApp</a>;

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

export default function FinDashboard({ ctx }) {
  const { data, error, loading, reload } = useLoad(() => api('/finance/home'), []);
  const [tab, setTab] = useState('all'), [q, setQ] = useState(''), [more, setMore] = useState(false), [saves, setSaves] = useState(0);
  const canMake = may(ctx, 'finance', 'financeapprove'), canPay = may(ctx, 'financecollect'), reports = may(ctx, 'financereports');
  const saved = () => { reload(); setSaves(n => n + 1); };
  const rows = data ? data.rows : [], c = data && data.cards, o = { business: ctx.data.settings.business, today: ctx.data.today };
  const inTab = (r, k) => k === 'all' || (k === 'on_track') === (r.state === 'on_track');
  const people = k => new Set(rows.filter(r => inTab(r, k)).map(r => (r.client ? r.client.id : r.loanId))).size;
  const shown = useMemo(() => rows.filter(r => inTab(r, tab) && matches({ ...r.client, loanNo: r.loanNo }, q, ['name', 'shopNo', 'phone', 'loanNo'])).map(r => ({ ...r, name: r.client ? r.client.name : '' })), [data, tab, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const collect = loanId => ctx.openSheet(<QuickCollect ctx={ctx} rows={rows} loanId={loanId} onSaved={saved} />);
  const late = rows.filter(r => r.state === 'overdue');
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
      <FinHead title={T('Finance Overview')} sub={T('Monthly interest loans, as of {0}', [dateText(o.today)])}>
        {canPay && <button type="button" className="btn pri collect" disabled={!data} onClick={() => collect('')}>{T('+ Collect Interest / Principal')}</button>}
        {canMake && <button type="button" className="btn" onClick={() => ctx.openSheet(<QuickLoan ctx={ctx} onSaved={saved} />)}>{T('+ Give New Loan')}</button>}
      </FinHead>
      <ErrorBox error={error} retry={reload} />
      {loading && !data ? <Loading /> : data && <>
        <div className="fstats fhome">
          <Stat label={T('Principal Still Out')} value={inr(c.principalOutPaise)} to={reports ? finPath.reports('principal-outstanding') : undefined} hint={`${T(c.borrowers === 1 ? '{0} borrower' : '{0} borrowers', [c.borrowers])}, ${T(c.loans === 1 ? '{0} loan' : '{0} loans', [c.loans])}`} />
          <Stat label={T('Monthly Interest Expected')} value={inr(c.monthlyInterestPaise)} tone="pos" hint={T('One full month on the loans running now')} />
          {late.length > 0 ? <button type="button" className="fstat link late" data-more={T('Remind on WhatsApp ›')} onClick={() => ctx.openSheet(<OverdueReminders ctx={ctx} rows={late} o={o} />)}>
            <span>{T('Overdue Interest')}</span><b className="num neg">{inr(c.interestOverduePaise)}</b><small>{T(c.overdueBorrowers === 1 ? '{0} borrower late' : '{0} borrowers late', [c.overdueBorrowers])}{c.principalOverduePaise > 0 ? ' · ' + T('and {0} of principal past its end date', [inr(c.principalOverduePaise)]) : ''}</small></button>
            : <Stat label={T('Overdue Interest')} value={inr(0)} hint={T('Nobody is late')} />}
          <Stat label={T('Collected Today')} value={inr(c.collectedPaise)} tone="pos" to={finPath.collect()} hint={T('Cash {0} · Bank / UPI {1}', [inr(c.collectedCashPaise), inr(c.collectedBankPaise)]) + (c.collectedOtherPaise > 0 ? ' · ' + T('Other {0}', [inr(c.collectedOtherPaise)]) : '')} />
        </div>
        {(c.pendingApproval > 0 || c.drafts > 0) && <p className="note">{[c.pendingApproval > 0 && <Link key="p" to={finPath.loans() + '?status=pending'}>{T('Loans waiting for approval: {0}', [c.pendingApproval])}</Link>, c.drafts > 0 && <Link key="d" to={finPath.loans() + '?status=draft'}>{T('Drafts: {0}', [c.drafts])}</Link>].filter(Boolean).flatMap((x, i) => (i ? [' · ', x] : [x]))}</p>}
        {rows.length === 0 ? <Empty title={T('No running loans.')} /> : <>
          <div className="fbar fhome-bar"><Tabs label={T('Borrowers')} value={tab} onChange={setTab} tabs={[['all', T('All Borrowers'), people('all')], ['action', T('Due Today & Overdue'), people('action')], ['on_track', T('On Track'), people('on_track')]]} />
            <input type="search" className="fsearch" value={q} onChange={e => setQ(e.target.value)} placeholder={T('Search borrower name or loan number')} aria-label={T('Search borrower name or loan number')} /></div>
          <DataTable rows={shown} rowKey={r => r.loanId} columns={cols} empty={q ? T('No borrower matches.') : tab === 'action' ? T('Nobody has anything to pay today.') : T('Nothing here right now.')} />
        </>}
        <button type="button" className="btn sm fquiet fmorebtn" aria-expanded={more} onClick={() => setMore(!more)}>{more ? '▾' : '▸'}{' '}{T('More figures and charts')}</button>
        {more && <MoreFigures key={saves} ctx={ctx} />}
      </>}
    </>
  );
}
