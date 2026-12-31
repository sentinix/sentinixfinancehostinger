import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { reportsPath } from '../chit/reports.js';
import { Head } from '../components/parts.jsx';
import { toDate, money, fmtDate } from '../utils/format.js';
import { auctionsInMonth, auctionPath, calMonthText, dateText } from '../chit/chitBook.js';
import { memberCollectPath } from '../chit/memberPay.js';
import { FIN_VIEW } from '../finance/fin.js';
import { VEG_VIEW } from '../veg/veg.js';
import { CASH_VIEW } from '../cash/cashView.js';
import CommandCenter from '../today/CommandCenter.jsx';

// Today: the owner's page (today/CommandCenter.jsx: the money now, today's in and out, and what needs attention), then each business's own figures, folded away for whoever sees the money.
// The Chit section shows today's collection, cash held, what members still owe, what is still to pay to winners and this month's auctions;
// the Expenses section what was spent today and this month. Each shows only to users who can see that business.

const rupees = p => money((p || 0) / 100);

function Section({ k, title, open, onOpen, collect, children }) {
  return (
    <section className={'dash biz-' + k} aria-label={title}>
      <div className="dash-head"><h2><i aria-hidden="true" />{title}</h2><button className={'btn sm' + (collect ? ' collect' : '')} onClick={onOpen}>{open}</button></div>
      {children}
    </section>
  );
}

function ChitToday({ today, L }) {
  const [d, setD] = useState(null), [error, setError] = useState('');
  useEffect(() => {
    Promise.all([api(`/chit/day?date=${today}`), api(`/chit/summary?date=${today}`), api('/chit/groups')])
      .then(([day, summary, g]) => setD({ day, summary, groups: g.groups })).catch(e => setError(e.message));
  }, [today]);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!d) return <p className="sub">{L('Loading…', 'ஏற்றுகிறது…')}</p>;
  const t = d.day.totals, s = d.summary.totals, ym = today.slice(0, 7);
  const auctions = auctionsInMonth(d.groups, ym), todo = auctions.filter(a => !a.held);
  const paid = [...d.day.rows].sort((a, b) => b.totalPaise - a.totalPaise).slice(0, 6);
  return (
    <>
      <section className="hero">
        <div><span className="of">{L('Collected today', 'இன்று வசூல்')}</span><div className="big num">{rupees(t.totalPaise)}</div><span className="of num">{L(`from ${t.members} member${t.members === 1 ? '' : 's'}`, `${t.members} உறுப்பினரிடமிருந்து`)}</span></div>
        <div className="split">
          <span>{L('Cash', 'ரொக்கம்')}<br /><b className="num">{rupees(t.cashPaise)}</b></span><span>{L('Account (UPI / bank)', 'கணக்கு (UPI / வங்கி)')}<br /><b className="num">{rupees(t.accountPaise)}</b></span>
          <span>{L('Auctions left this month', 'இந்த மாதம் மீதமுள்ள ஏலங்கள்')}<br /><b className="num">{L(`${todo.length} of ${auctions.length}`, `${auctions.length}-இல் ${todo.length}`)}</b></span>
        </div>
      </section>
      <div className="grid g4">
        <div className="panel stat"><small>{L('Cash held, all groups', 'கையிருப்பு ரொக்கம், அனைத்து குழுக்கள்')}</small><b className="num">{rupees(s.cashHeldPaise)}</b></div>
        <div className="panel stat"><small>{L('Balance to collect', 'வசூலிக்க வேண்டிய நிலுவை')}</small><b className="num neg">{rupees(s.shortPaise)}</b></div>
        <div className="panel stat"><small>{L('Payouts still to make', 'இன்னும் வழங்க வேண்டிய தொகை')}</small><b className="num">{rupees(s.toPayPaise)}</b></div>
        <div className="panel stat"><small>{L('Groups running', 'நடைபெறும் குழுக்கள்')}</small><b className="num">{d.summary.groups.filter(g => !g.ended).length}</b></div>
      </div>
      <div className="grid g2">
        <div className="panel"><h2>{L('Auctions in', 'ஏலங்கள் –')} {calMonthText(ym)}</h2>
          {!auctions.length ? <p className="note">{L('No auction this month.', 'இந்த மாதம் ஏலம் இல்லை.')}</p> : <table style={{ minWidth: 0 }}><tbody>
            {auctions.map(a => <tr key={a.group.id + a.month}><td className="l" style={{ whiteSpace: 'normal' }}><Link to={auctionPath(a.group.id, a.held ? 0 : a.month)}><b>{a.group.name}</b></Link>
              <div className="sub">{L('Month', 'மாதம்')} {a.month} · {dateText(a.date)}</div></td>
              <td className={a.held ? 'pos' : a.date < today ? 'neg' : ''}>{a.held ? L('Done', 'முடிந்தது') : a.date < today ? L('Date passed', 'தேதி கடந்தது') : a.date === today ? L('Today', 'இன்று') : L('To do', 'செய்ய வேண்டும்')}</td></tr>)}
          </tbody></table>}
        </div>
        <div className="panel"><h2>{L('Paid today', 'இன்று செலுத்தியவர்கள்')}</h2>
          {!paid.length ? <p className="note">{L('No collections yet today.', 'இன்று இதுவரை வசூல் இல்லை.')}</p> : <table style={{ minWidth: 0 }}><tbody>
            {paid.map(r => <tr key={r.memberId}><td className="l" style={{ whiteSpace: 'normal' }}><Link to={memberCollectPath(r.memberId)}>{r.name}</Link>
              <div className="sub">{r.groups.join(', ') || L('Kept with the member', 'உறுப்பினரிடமே உள்ளது')}</div></td><td>{rupees(r.totalPaise)}</td></tr>)}
          </tbody></table>}
          <p className="note" style={{ marginTop: 8 }}><Link to={reportsPath('day')}>{L('Day report', 'நாள் அறிக்கை')}</Link> · <Link to={reportsPath('day', 'position')}>{L('Daily summary', 'தினசரி சுருக்கம்')}</Link></p>
        </div>
      </div>
    </>
  );
}

function FinanceToday({ L }) {
  const [d, setD] = useState(null), [error, setError] = useState('');
  useEffect(() => { api('/finance/dashboard').then(setD).catch(e => setError(e.message)); }, []);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!d) return <p className="sub">{L('Loading…', 'ஏற்றுகிறது…')}</p>;
  const c = d.cards;
  return (
    <div className="grid g4">
      <div className="panel stat"><small>{L('Collected today', 'இன்று வசூல்')}</small><b className="num">{rupees(c.todayCollectionsPaise)}</b></div>
      <div className="panel stat"><small>{L('Principal outstanding', 'நிலுவை அசல்')}</small><b className="num">{rupees(c.principalOutPaise)}</b></div>
      <div className="panel stat"><small>{L('Interest pending', 'நிலுவை வட்டி')}</small><b className="num">{rupees(c.interestPendingPaise)}</b></div>
      <div className="panel stat"><small>{L('Overdue', 'தவணை தவறியது')}</small><b className="num neg">{rupees(c.overduePaise)}</b><Link to="/finance/dues">{L(`${c.overdueLoans} overdue`, `${c.overdueLoans} தவறியவை`)}</Link></div>
    </div>
  );
}

function PropertyToday({ L }) {
  const [d, setD] = useState(null), [error, setError] = useState('');
  useEffect(() => { api('/property/dashboard').then(setD).catch(e => setError(e.message)); }, []);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!d) return <p className="sub">{L('Loading…', 'ஏற்றுகிறது…')}</p>;
  return (
    <div className="grid g4">
      <div className="panel stat"><small>{L('Rent collected today', 'இன்று வாடகை வசூல்')}</small><b className="num">{rupees(d.collectedTodayPaise)}</b><Link to="/property/payment-report">{L('Payments', 'பணம்')}</Link></div>
      <div className="panel stat"><small>{L('Rent this month', 'இந்த மாத வாடகை')}</small><b className="num">{rupees(d.collectedMonthPaise)}</b></div>
      <div className="panel stat"><small>{L('Rent pending', 'நிலுவை வாடகை')}</small><b className="num neg">{rupees(d.pendingPaise)}</b><Link to="/property/pending">{L(`${d.pendingAgreements} renters`, `${d.pendingAgreements} வாடகைதாரர்`)}</Link></div>
      <div className="panel stat"><small>{L('Deposits held', 'முன்பணம்')}</small><b className="num">{rupees(d.depositHeldPaise)}</b><Link to="/property/properties">{L(`${d.let} let · ${d.vacant} vacant`, `${d.let} வாடகையில் · ${d.vacant} காலி`)}</Link></div>
    </div>
  );
}

function VegToday({ L }) {
  const [d, setD] = useState(null), [error, setError] = useState('');
  useEffect(() => { api('/veg/dashboard').then(setD).catch(e => setError(e.message)); }, []);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!d) return <p className="sub">{L('Loading…', 'ஏற்றுகிறது…')}</p>;
  const t = d.today;
  return (
    <div className="grid g4">
      <div className="panel stat"><small>{L('Sold today', 'இன்று விற்பனை')}</small><b className="num">{rupees(t.salesPaise)}</b><Link to="/veg/invoices">{L(`${t.invoices} invoices`, `${t.invoices} பில்கள்`)}</Link></div>
      <div className="panel stat"><small>{L('Received today', 'இன்று வரவு')}</small><b className="num">{rupees(t.collected.total)}</b><Link to="/veg/payments">{L('Payments', 'பணம்')}</Link></div>
      <div className="panel stat"><small>{L('Stock on hand (at cost)', 'கையிருப்பு (அடக்க விலையில்)')}</small><b className="num">{rupees(d.stock.valuePaise)}</b><Link to="/veg/stock">{L(`${d.stock.batches} batches`, `${d.stock.batches} பேட்ச்`)}</Link></div>
      <div className="panel stat"><small>{L('Customers owe us', 'வாடிக்கையாளர் நிலுவை')}</small><b className="num neg">{rupees(d.dues.receivablePaise)}</b><Link to="/veg/dues">{L('Dues', 'நிலுவைகள்')}</Link></div>
    </div>
  );
}

function ExpensesToday({ today, L }) {
  const [list, setList] = useState(null), [error, setError] = useState('');
  useEffect(() => { api('/expenses').then(r => setList(r.expenses)).catch(e => setError(e.message)); }, []);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!list) return <p className="sub">{L('Loading…', 'ஏற்றுகிறது…')}</p>;
  const sum = xs => xs.reduce((t, x) => t + Number(x.amount || 0), 0), ym = today.slice(0, 7);
  const day = list.filter(x => x.date === today), month = list.filter(x => String(x.date).startsWith(ym));
  return (
    <div className="grid g4">
      <div className="panel stat"><small>{L('Spent today', 'இன்று செலவு')}</small><b className="num">{money(sum(day))}</b></div>
      <div className="panel stat"><small>{L('Spent in', 'செலவு –')} {calMonthText(ym)}</small><b className="num">{money(sum(month))}</b></div>
      <div className="panel stat"><small>{L('Entries this month', 'இந்த மாத பதிவுகள்')}</small><b className="num">{month.length}</b></div>
    </div>
  );
}

// The Super Admin sees how many past-date requests wait for them (Chit and Vegetables), with a link to each.
function PastDateWaiting({ L }) {
  const [n, setN] = useState(null);
  useEffect(() => { api('/date-unlocks?state=pending').then(r => setN(r.rows.reduce((t, x) => ({ ...t, [x.business]: (t[x.business] || 0) + 1 }), {}))).catch(() => setN(null)); }, []);
  if (!n || !Object.keys(n).length) return null;
  return <div className="alert" role="status" style={{ marginBottom: 12 }}><b>{L('Past-date requests waiting for your approval:', 'உங்கள் அனுமதிக்குக் காத்திருக்கும் பழைய தேதி கோரிக்கைகள்:')}</b>{' '}
    {n.chit > 0 && <Link to="/approvals/chit">{L(`Chit (${n.chit})`, `சீட்டு (${n.chit})`)}</Link>}{n.chit > 0 && n.veg > 0 && ' · '}{n.veg > 0 && <Link to="/approvals/veg">{L(`Vegetables (${n.veg})`, `காய்கறி (${n.veg})`)}</Link>}</div>;
}

export default function Today({ ctx }) {
  const { data, L, can, navigate } = ctx, fold = CASH_VIEW.some(can), [open, setOpen] = useState(false);
  return (
    <>
      {ctx.user && ctx.user.isAdmin && <PastDateWaiting L={L} />}
      <CommandCenter ctx={ctx} head={<Head title={L('Today', 'இன்று')} sub={toDate(data.today).toLocaleDateString('en-IN', { weekday: 'long' }) + ', ' + fmtDate(data.today) + ' · ' + L('every business at a glance', 'அனைத்து வணிகமும் ஒரே பார்வையில்')} />} />
      {fold && <button type="button" className="tc-more no-print" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? L('Hide the figures of each business', 'ஒவ்வொரு தொழிலின் விவரத்தை மறை') : L('Show the figures of each business', 'ஒவ்வொரு தொழிலின் விவரத்தைக் காட்டு')}</button>}
      {(!fold || open) && <>
      {FIN_VIEW.some(can) && <Section collect k="finance" title={L('Finance', 'நிதி')} open={L('Record Payment', 'வசூல் பதிவு')} onOpen={() => navigate('/finance/collect')}><FinanceToday L={L} /></Section>}
      {VEG_VIEW.some(can) && <Section k="veg" title={L('Vegetables', 'காய்கறிகள்')} open={L('Open Vegetables', 'காய்கறிகளைத் திற')} onOpen={() => navigate('/veg')}><VegToday L={L} /></Section>}
      {!VEG_VIEW.some(can) && (can('vegcounter') || can('vegdesk')) && <Section k="veg" title={L('Vegetables', 'காய்கறிகள்')} open={L('Enter an arrival', 'வரவு பதிவு')} onOpen={() => navigate('/veg/arrival-entry')}><p className="sub">{L('Enter the arrivals at the counter; the Arrival register shows the ones you entered.', 'கவுண்டரில் வரவுகளைப் பதியவும்; நீங்கள் பதிந்தவை வரவு பதிவேட்டில் தெரியும்.')}</p></Section>}
      {['property', 'propertyview'].some(can) && <Section collect={can('property')} k="property" title={L('Property', 'சொத்து')} open={L('Collect rent', 'வாடகை வசூல்')} onOpen={() => navigate(can('property') ? '/property/collect' : '/property')}><PropertyToday L={L} /></Section>}
      {can('auctionview') && <Section k="chit" title={L('Chit', 'சீட்டு')} open={L('Collect from member', 'உறுப்பினரிடம் வசூல்')} onOpen={() => navigate('/chit/collect')}><ChitToday today={data.today} L={L} /></Section>}
      {can('expenses') && <Section k="expenses" title={L('Expenses', 'செலவுகள்')} open={L('Open Expenses', 'செலவுகளைத் திற')} onOpen={() => navigate('/expenses')}><ExpensesToday today={data.today} L={L} /></Section>}
      {!can('auctionview') && !can('expenses') && !FIN_VIEW.some(can) && !VEG_VIEW.some(can) && !can('vegcounter') && !can('vegdesk') && <p className="note">{L('Nothing to show here for your role.', 'உங்கள் பங்குக்கு இங்கு காட்ட எதுவும் இல்லை.')}</p>}
      </>}
    </>
  );
}
