import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { inr, monthText, finPath, dateText } from './fin.js';
import { useLoad, Loading, ErrorBox, FinHead, Stat, may } from './ui.jsx';
import { T } from './i18n.js';

// The Finance dashboard: a few figures that each open the matching records, and four small charts. Every number is from the server's
// records; money moved (collected, given, accrued) follows the date filter, balances are as of today.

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

export default function FinDashboard({ ctx }) {
  const t = ctx.data.today, list = ranges(t), [pick, setPick] = useState('all');
  const [, , from, to] = list.find(r => r[0] === pick);
  const { data, error, loading, reload } = useLoad(() => api(`/finance/dashboard?from=${from}&to=${to}`), [from, to]);
  const canMake = may(ctx, 'finance', 'financeapprove'), canPay = may(ctx, 'financecollect'), reports = may(ctx, 'financereports');
  const rep = key => (reports ? finPath.reports(key) : undefined);
  const c = data && data.cards, label = T(pick === 'all' ? 'all time' : pick === 'month' ? 'this month' : list.find(r => r[0] === pick)[1]);
  return (
    <>
      <FinHead title={T('Finance dashboard')} sub={T('Balances as of {0}. Money moved: {1}.', [dateText(t), label])}>
        {canPay && <Link className="btn pri collect" to={finPath.collect()}>{T('Record Payment')}</Link>}
        {canMake && <Link className="btn" to={finPath.newLoan()}>{T('+ Create Finance Transaction')}</Link>}
      </FinHead>
      <div className="filters" role="group" aria-label={T('Period')}>{list.map(([k, txt]) => <button key={k} type="button" aria-pressed={pick === k} onClick={() => setPick(k)}>{T(txt)}</button>)}</div>
      <ErrorBox error={error} retry={reload} />
      {loading && !data ? <Loading /> : data && <>
        <h2 className="fsec">{T('Today')}</h2>
        <div className="fstats">
          <Stat label={T('Today’s collections')} value={inr(c.todayCollectionsPaise)} to={rep('daily-collection') && `${rep('daily-collection')}&from=${t}&to=${t}`} />
          <Stat label={T('This month’s collections')} value={inr(c.monthCollectionsPaise)} to={rep('monthly-collection') && `${rep('monthly-collection')}&from=${t.slice(0, 8)}01&to=${t}`} />
          <Stat label={T('Total overdue')} value={inr(c.overduePaise)} tone={c.overduePaise ? 'neg' : ''} to={finPath.dues('overdue_interest')} hint={T('{0} transaction{1} overdue', [c.overdueLoans, c.overdueLoans === 1 ? '' : 's'])} />
          {(c.pendingApproval > 0 || c.drafts > 0) && <Stat label={T('Waiting for approval')} value={String(c.pendingApproval)} to={finPath.loans() + '?status=pending'} hint={c.drafts ? `${c.drafts} draft${c.drafts === 1 ? '' : 's'}` : ''} />}
        </div>
        <h2 className="fsec">{T('Outstanding now')}</h2>
        <div className="fstats">
          <Stat label={T('Active clients')} value={String(c.activeClients)} to={finPath.clients() + '?status=active'} />
          <Stat label={T('Principal outstanding')} value={inr(c.principalOutPaise)} to={rep('principal-outstanding')} />
          <Stat label={T('Interest pending')} value={inr(c.interestPendingPaise)} to={rep('pending-interest') || finPath.dues('due_today')} hint={T('Charged and not yet paid')} />
          <Stat label={T('Active transactions')} value={String(c.activeLoans)} to={finPath.loans() + '?status=active'} />
          <Stat label={T('Overdue transactions')} value={String(c.overdueLoans)} tone={c.overdueLoans ? 'neg' : ''} to={finPath.loans() + '?status=overdue'} />
          <Stat label={T('Closed transactions')} value={String(c.closedLoans)} to={finPath.loans() + '?status=closed'} />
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
                return <div key={b.label} className="fhbar"><span>{T(b.label)}</span><div><i className="s1" style={{ width: `${(100 * b.amountPaise) / max}%` }} /></div><b className="num">{inr(b.amountPaise)} <span className="sub">({b.count}{' '}{T('transaction')}{b.count === 1 ? '' : 's'})</span></b></div>; })}</div>}
          </div>
        </div>
      </>}
    </>
  );
}
