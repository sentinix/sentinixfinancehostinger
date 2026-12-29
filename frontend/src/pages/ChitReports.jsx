import React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import DayBook from './ChitDayBook.jsx';
import ChitDay from './ChitDay.jsx';
import ChitSummary from './ChitSummary.jsx';
import ChitCollectionReport from './ChitCollectionReport.jsx';
import ChitReport from './ChitReport.jsx';
import ChitFullReport from './ChitFullReport.jsx';
import ChitFinalReport from './ChitFinalReport.jsx';
import ChitAdvanceReport from './ChitAdvanceReport.jsx';
import ChitCheckReport from './ChitCheckReport.jsx';
import GroupAuctionScheduleReport from './GroupAuctionScheduleReport.jsx';
import ChitProfitFund from './ChitProfitFund.jsx';
import ChitInterestRef from './ChitInterestRef.jsx';
import ChitCorrections from './ChitCorrections.jsx';
import PastDates from './PastDates.jsx';
import ClosedGroups from '../chit/ClosedGroups.jsx';
import { HANDOVER_VIEW } from '../cash/handoverView.js';
import { PARTS, readPlace, reportsPath } from '../chit/reports.js';

const partNames = L => ({
  summary: L('Summary', 'சுருக்கம்'), sheet: L('Collection sheet', 'வசூல் தாள்'), position: L('Daily summary', 'தினசரி சுருக்கம்'), collections: L('Collection report', 'வசூல் அறிக்கை'), payments: L('Payments report', 'வரவு அறிக்கை'),
  full: L('Full Report', 'முழு அறிக்கை'), final: L('Final Report', 'இறுதி அறிக்கை'), advance: L('Advance Report', 'முன்பண அறிக்கை'), check: L('Check Report', 'சரிபார்ப்பு அறிக்கை'), auctions: L('Auction Report', 'ஏல அறிக்கை'), interest: L('Internal Interest Ref. (1.5%)', 'உள் வட்டி குறிப்பு (1.5%)')
});

// Reports & Cash Tally: every Chit report on one page, in its tabs (chit/reports.js). The day or period chosen is in the address and is kept from one part to the next.
// Who sees what is as it was on the separate screens: past-date requests need the Chit permission to ask and the Super Admin to answer (the server checks both); Audit & Internal needs the Chit permission.
export default function ChitReports({ ctx, groups, members, canEdit }) {
  const { L } = ctx, navigate = useNavigate(), [params] = useSearchParams(), { tab, part } = readPlace(params), d = params.get('d') || '', to = params.get('to') || '', last = to > d ? to : d;
  const requests = canEdit || ctx.user.isAdmin, waiting = (ctx.waiting || {}).chit || 0, names = partNames(L);
  const goDay = (day, o = {}) => navigate(reportsPath(tab, part, { d: day, to: o.to }), { replace: true }), one = { L, date: last, onDate: goDay };   // a one-day report opens on the last day of the period
  const tabs = [['day', L('Day Summary & Cash Tally', 'நாள் சுருக்கம் & ரொக்கச் சரிபார்ப்பு')], ['groups', L('Group & Advance Statements', 'குழு & முன்பண அறிக்கைகள்')], ['profit', L('Profit & Company Fund', 'லாபம் & நிறுவன நிதி')],
    ['approvals', requests ? L('Approvals & Corrections', 'அனுமதிகள் & திருத்தங்கள்') : L('Corrections', 'திருத்தங்கள்')], ...(canEdit ? [['internal', L('Audit & Internal', 'தணிக்கை & உள் பயன்பாடு')]] : [])];
  return (
    <div className="grid rp" style={{ gap: 14 }}>
      <div role="navigation" className={canEdit ? 'rp-tabs five' : 'rp-tabs'} aria-label={L('Reports', 'அறிக்கைகள்')}>{tabs.map(([k, text]) => <Link key={k} to={reportsPath(k, '', { d, to })} aria-current={tab === k ? 'page' : undefined}>{text}
        {k === 'approvals' && requests && waiting > 0 && <span className="appr-count" aria-label={L(`${waiting} waiting`, `${waiting} காத்திருக்கிறது`)}>{waiting}</span>}</Link>)}</div>
      {PARTS[tab] && tabs.some(t => t[0] === tab) && <div className="rp-bar"><div role="navigation" className="rp-parts" aria-label={tabs.find(t => t[0] === tab)[1]}>{PARTS[tab].map(k => <Link key={k} to={reportsPath(tab, k, { d, to })} replace aria-current={part === k ? 'page' : undefined}>{names[k]}</Link>)}</div>
        {tab === 'day' && HANDOVER_VIEW.some(ctx.can) && <Link className="btn rp-handover" to={'/cash/handover' + (last ? '?d=' + last : '')}>{L('Agent EOD Cash Handover', 'முகவர் நாள் முடிவு ரொக்க ஒப்படைப்பு')}</Link>}</div>}
      {tab === 'day' && (part === 'sheet' ? <ChitDay {...one} groups={groups} /> : part === 'position' ? <ChitSummary {...one} /> : part === 'collections' ? <ChitCollectionReport {...one} />
        : part === 'payments' ? <ChitReport L={L} groups={groups} members={members} canEdit={canEdit} /> : <DayBook key={d + to} L={L} groups={groups} date={d} to={to} onGo={goDay} />)}
      {tab === 'groups' && (part === 'final' ? <><ClosedGroups L={L} /><ChitFinalReport {...one} /></> : part === 'advance' ? <ChitAdvanceReport {...one} /> : part === 'check' ? <ChitCheckReport {...one} /> : part === 'auctions' ? <GroupAuctionScheduleReport L={L} groups={groups} id={params.get('g') || ''} onPick={g => navigate(reportsPath(tab, part, { d, to, g }))} /> : <ChitFullReport {...one} />)}
      {tab === 'profit' && <ChitProfitFund L={L} />}
      {tab === 'internal' && (canEdit ? <ChitInterestRef L={L} /> : <div className="alert" role="alert">{L('This report is for managers only.', 'இந்த அறிக்கை மேலாளர்களுக்கு மட்டும்.')}</div>)}
      {tab === 'approvals' && <>{requests && <PastDates ctx={ctx} waiting={ctx.waiting} only="chit" />}
        <div className="grid" style={{ gap: 8 }}><div className="rp-title"><h2>{L('Corrections', 'திருத்தங்கள்')}</h2><p className="sub">{L('Entries already edited or reversed: who did it, when and why. A record to check, with nothing to approve.', 'ஏற்கனவே திருத்திய அல்லது திரும்பப் பெற்ற பதிவுகள்: யார், எப்போது, ஏன். சரிபார்க்க மட்டும்; அனுமதிக்க எதுவும் இல்லை.')}</p></div><ChitCorrections L={L} /></div></>}
    </div>
  );
}
