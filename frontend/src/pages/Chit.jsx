import React, { useCallback, useEffect, useState } from 'react';
import SearchSelect from '../components/SearchSelect.jsx';
import { isSuperAdmin } from '../utils/superAdmin.js';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { Head } from '../components/parts.jsx';
import { formOf, groupProblem, groupBody, groupChanged, groupLine, schedulePreview, bidSteps, timeText, ordinal, groupPath, auctionPath, reportPath, collectionPath, sortedGroups, filterGroups, blankRow, rowsToAdd, memberBody, phoneText, notInGroup, groupsToAssign, inGroupsText, savedText, dateText, rowProblem, memberRowsFromTable, templateSheet, importLine, excelName, STATUS_TEXT, roundText, suggestGroups, auctionsInMonth, calMonthText, shiftCalMonth, nextRoundForm, currentRounds, companyGuess, refundText, MODE_TEXT, localToday, auctionDates, wonMonthText, wonAmountPaise, wonDividendPaise, wonNetPaise, byWonMonth } from '../chit/chitBook.js';
import { paiseINR, parseCsv } from '../chit/shared.js';
import { matchMember } from '../chit/memberPay.js';
import ChitAuctions, { ChitCollection } from './ChitAuctions.jsx';
import ChitReport from './ChitReport.jsx';
import { MemberCollect, ChitDues, memberCollectPath } from './ChitMemberPay.jsx';
import ChitDayReport from './ChitDayBook.jsx';
import ChitSheet from './ChitSheet.jsx';
import ChitCompany from './ChitCompany.jsx';
import { companyPath } from '../chit/company.js';
import { sheetPath } from '../chit/monthSheet.js';
import ChitSummary from './ChitSummary.jsx';
import ChitFullReport from './ChitFullReport.jsx';
import ChitFinalReport from './ChitFinalReport.jsx';
import ChitAdvanceReport from './ChitAdvanceReport.jsx';
import ChitCheckReport from './ChitCheckReport.jsx';
import ChitCollectionReport from './ChitCollectionReport.jsx';
import { fullReportPath } from '../chit/fullReport.js';
import { finalReportPath } from '../chit/finalReport.js';
import { collectionReportPath } from '../chit/collectionReport.js';
import { ChitProfit, ChitPending, ChitStanding } from './ChitAnalysis.jsx';
import ChitGroupDues from './ChitGroupDues.jsx';
import ChitHome from './ChitHome.jsx';
import ChitGroupNew from './ChitGroupNew.jsx';
import ChitPassbook from './ChitPassbook.jsx';
import { passbookPath } from '../chit/passbook.js';
import ChitCashBook from './ChitCashBook.jsx';
import ChitFund from './ChitFund.jsx';
import GuarantorCheck from '../chit/GuarantorCheck.jsx';
import { GraceBadge, GraceEditor, LateFeeFields } from '../chit/LateFee.jsx';
import { lateFeeLine } from '../chit/lateFee.js';
import { CollectionDays, PlanBadge, PlanEditor, PlanSelect, PlanTabs } from '../chit/PaymentPlan.jsx';
import { collectionPlanPath, PLANS, planText } from '../chit/paymentPlan.js';
import CollectMembers from '../chit/CollectMembers.jsx';
import SparePlace from '../chit/SparePlace.jsx';
import ChitCorrections from './ChitCorrections.jsx';
import ChitDiscontinued from './ChitDiscontinued.jsx';
import ChitBadDebt from './ChitBadDebt.jsx';
import ChitExtraAuctions from './ChitExtraAuctions.jsx';
import MemberPicker from '../chit/MemberPicker.jsx';
import { collectable } from '../chit/chitHome.js';
import { summaryPath } from '../chit/summary.js';
import { dayPath } from '../chit/dayReport.js';
import ExportBar from '../chit/ExportBar.jsx';
import GroupPicker from '../chit/GroupPicker.jsx';
import { setBusiness } from '../chit/exportTable.js';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { AuctionTasks, CollectGroups, CollectSwitch, GroupTabs } from '../chit/TaskLists.jsx';
import { payoutsPath } from '../chit/tasks.js';
import ChitPayouts from './ChitPayouts.jsx';
import AuctionReminders from '../chit/AuctionReminders.jsx';

// What each Chit screen is called and what it is for, and how the in-page menu groups the screens: set up, every month, then reports.
const pageInfo = L => ({
  groups: { title: L('Chit groups', 'சீட்டு குழுக்கள்'), sub: L('Every group, how far it has run and what to do next.', 'ஒவ்வொரு குழுவும், எவ்வளவு நடந்துள்ளது, அடுத்து என்ன செய்ய வேண்டும் என்பதும்.') },
  new: { title: L('Create a new chit group', 'புதிய சீட்டு குழு உருவாக்கு'), sub: L('Chit value and months, commission and auction rules, then the dates.', 'சீட்டு மதிப்பும் மாதங்களும், கமிஷனும் ஏல விதிகளும், பிறகு தேதிகள்.') },
  members: { title: L('Members', 'உறுப்பினர்கள்'), sub: L('Everyone in your chits: add people, import from Excel and put them in groups.', 'உங்கள் சீட்டுகளில் உள்ள அனைவரும்: சேர்க்க, Excel-இல் இருந்து இறக்குமதி செய்ய, குழுக்களில் சேர்க்க.') },
  auction: { title: L('Monthly auction', 'மாத ஏலம்'), sub: L('Pick the month, record who won and see the figures.', 'மாதத்தைத் தேர்ந்தெடுத்து, வெற்றியாளரைப் பதிவு செய்து, கணக்குகளைப் பாருங்கள்.') },
  collection: { title: L('Collection', 'வசூல்'), sub: L('Collect the month’s instalment from each member of a group.', 'குழுவின் ஒவ்வொரு உறுப்பினரிடமும் மாதத் தவணையை வசூலியுங்கள்.') },
  collect: { title: L('Collect from member', 'உறுப்பினரிடம் வசூல்'), sub: L('Take one payment from a member and share it across their groups.', 'உறுப்பினரிடம் ஒரு தொகையைப் பெற்று, அவரது குழுக்களுக்குப் பிரித்துப் போடுங்கள்.') },
  passbook: { title: L('Member passbook', 'உறுப்பினர் பாஸ்புக்'), sub: L('Look up any member on a call or a visit: what they paid, their dividends, and their auction.', 'அழைப்பிலோ நேரிலோ எந்த உறுப்பினரையும் பாருங்கள்: செலுத்தியது, ஈவு, ஏலம்.') },
  payouts: { title: L('Pay winners', 'வெற்றியாளர்களுக்கு வழங்கு'), sub: L('Every auction winner still to be paid, in all groups.', 'இன்னும் வழங்க வேண்டிய எல்லா வெற்றியாளர்களும், எல்லா குழுக்களிலும்.') },
  dues: { title: L('Dues & shortage', 'நிலுவை & பற்றாக்குறை'), sub: L('Who still owes, and by how much.', 'யார் இன்னும் தர வேண்டும், எவ்வளவு என்பது.') },
  company: { title: L('Company auctions', 'நிறுவன ஏலங்கள்'), sub: L('Auctions taken by the company: what it gave out, what came back, interest, and the loss or gain.', 'நிறுவனம் எடுத்த ஏலங்கள்: கொடுத்தது, திரும்ப வந்தது, வட்டி, நஷ்டம் அல்லது லாபம்.') },
  sheet: { title: L('Month sheet', 'மாதத் தாள்'), sub: L('One group’s month as kept on paper: each day, each member, the totals, due and balance.', 'ஒரு குழுவின் மாதம் காகிதத்தில் உள்ளபடி: ஒவ்வொரு நாளும், ஒவ்வொரு உறுப்பினரும், மொத்தம், செலுத்த வேண்டியது, இருப்பு.') },
  day: { title: L('Day report', 'நாள் அறிக்கை'), sub: L('Everything received and paid on one day.', 'ஒரு நாளில் பெற்றதும் செலுத்தியதும் அனைத்தும்.') },
  check: { title: L('Check report', 'சரிபார்ப்பு அறிக்கை'), sub: L('Payouts still to give against this chit month\'s collection, and the real cash in hand.', 'கொடுக்க வேண்டிய ஏலத் தொகையும் உண்மையான கையிருப்பும்.') },
  advance: { title: L('Advance report', 'முன்பண அறிக்கை'), sub: L('Members who paid ahead of their dues, group by group, on a day.', 'ஒரு நாளில் முன்கூட்டியே செலுத்திய உறுப்பினர்கள், குழு வாரியாக.') },
  final: { title: L('Final report', 'இறுதி அறிக்கை'), sub: L('The daily sheet: each group\'s collection since its auction, excess, the balance amount, total and grand total.', 'தினசரி தாள்: ஒவ்வொரு குழுவின் ஏலத்திலிருந்து வசூல், கூடுதல், விலகியவர் இடங்கள், நிலுவைத் தொகை, மொத்தம்.') },
  colreport: { title: L('Collection report', 'வசூல் அறிக்கை'), sub: L('The payments behind each group\'s Collection figure in the Final report, to print and check.', 'இறுதி அறிக்கையின் ஒவ்வொரு குழுவின் வசூல் தொகைக்கான பணம் செலுத்தல்கள், அச்சிட்டு சரிபார்க்க.') },
  full: { title: L('Full report', 'முழு அறிக்கை'), sub: L('The daily paper report: collections and excess, shortage after auction, company auctions and the common fund.', 'தினசரி காகித அறிக்கை: வசூல் மற்றும் கூடுதல், ஏலத்துக்குப் பின் பற்றாக்குறை, நிறுவன ஏலங்கள், பொது நிதி.') },
  summary: { title: L('Daily summary', 'தினசரி சுருக்கம்'), sub: L('The day’s totals at a glance.', 'அன்றைய மொத்தங்கள் ஒரே பார்வையில்.') },
  cashbook: { title: L('Cash book', 'பண புத்தகம்'), sub: L('Money in and out by day, with cash in hand and the account balance to match the drawer and the bank.', 'நாள் வாரியாக வரவு செலவு, கையிருப்பு மற்றும் கணக்கு இருப்புடன்.') },
  fund: { title: L('Company fund', 'நிறுவன நிதி'), sub: L('The company’s overall money: what is available, what is owed to winners, and each group’s collection against its payouts.', 'நிறுவனத்தின் மொத்த பணம்: இருப்பு, வெற்றியாளர்களுக்கு தர வேண்டியது, ஒவ்வொரு குழுவின் வசூல் மற்றும் வழங்கல்.') },
  corrections: { title: L('Corrections', 'திருத்தங்கள்'), sub: L('Payments edited or reversed: who did it, when and why.', 'திருத்திய அல்லது திரும்பப் பெற்ற பணம்: யார், எப்போது, ஏன்.') },
  home: { title: L('Chit Management', 'சீட்டு மேலாண்மை'), sub: L('Active groups, the next auction and what each member has to pay.', 'நடப்பு குழுக்கள், அடுத்த ஏலம், ஒவ்வொரு உறுப்பினரும் செலுத்த வேண்டியது.') },
  groupdues: { title: L('Group dues', 'குழு வாரி நிலுவை'), sub: L('Each group: money received and what is still pending, with the members who owe it.', 'ஒவ்வொரு குழுவும்: பெற்ற தொகை, இன்னும் நிலுவை, நிலுவை உள்ள உறுப்பினர்கள்.') },
  baddebt: { title: L('Bad debt', 'வராக்கடன்'), sub: L('Money members still owe from completed chits that were never entered here: collect it, and it comes off the shortage in the Final report. A member who owes it cannot take an auction before the last month.', 'முடிந்த சீட்டுகளில் உறுப்பினர்கள் தர வேண்டிய தொகை: வசூலிக்கவும். நிலுவை இருப்பவர் கடைசி மாதத்திற்கு முன் ஏலம் எடுக்க முடியாது.') },
  extra: { title: L('Extra auctions', 'கூடுதல் ஏலங்கள்'), sub: L('Groups with two or more auctions in the same month: enter how much of an extra winner\'s payout came from the cash in hand. The Final report takes it off from the next day until the members pay it back through the month left with no winner.', 'ஒரே மாதத்தில் இரண்டு அல்லது அதிக ஏலங்கள்: கையிருப்பிலிருந்து எடுத்த தொகையைப் பதியவும்.') },
  discontinued: { title: L('Discontinued', 'விலகியவர்கள்'), sub: L('Members who left a group: what they paid is refunded. Hand over records the payout.', 'குழுவிலிருந்து விலகியவர்கள்: செலுத்தியது திருப்பித் தரப்படும். வழங்கு அதைப் பதிவு செய்யும்.') },
  standing: { title: L('Member standing', 'உறுப்பினர் நிலை'), sub: L('Each member: groups, auctions taken and not taken, shortage in each group and in all, and a score from the shortage.', 'ஒவ்வொரு உறுப்பினரும்: குழுக்கள், எடுத்த / எடுக்காத ஏலம், ஒவ்வொரு குழுவிலும் மொத்தமும் பற்றாக்குறை, மதிப்பெண்.') },
  pending: { title: L('Pending members', 'நிலுவை உறுப்பினர்கள்'), sub: L('Members with an unpaid balance, so you can follow up.', 'நிலுவை உள்ள உறுப்பினர்கள், நினைவூட்டுவதற்காக.') },
  profit: { title: L('Profit by chit', 'சீட்டு வாரியாக லாபம்'), sub: L('What each group has earned for the company.', 'ஒவ்வொரு குழுவும் நிறுவனத்துக்கு ஈட்டியது.') },
  report: { title: L('Payments report', 'வரவு அறிக்கை'), sub: L('Every payment received, by group or by member.', 'பெற்ற ஒவ்வொரு தொகையும், குழு அல்லது உறுப்பினர் வாரியாக.') }
});
// The same sections as the sidebar (App.jsx MENU_GROUPS).
const navOf = L => [
  [L('Daily work', 'தினசரி பணி'), [['home', L('Chit home', 'சீட்டு முகப்பு'), () => '/chit/home'], ['collection', L('Collection', 'வசூல்'), o => collectionPath(o && o.id)], ['collect', L('Collect from member', 'உறுப்பினரிடம் வசூல்'), (o, m) => memberCollectPath(m)], ['passbook', L('Member passbook', 'உறுப்பினர் பாஸ்புக்'), (o, m) => passbookPath(m)], ['auction', L('Monthly auction', 'மாத ஏலம்'), o => auctionPath(o && o.id)], ['payouts', L('Pay winners', 'வெற்றியாளர்களுக்கு வழங்கு'), () => payoutsPath()], ['day', L('Day report', 'நாள் அறிக்கை'), () => dayPath()], ['sheet', L('Month sheet', 'மாதத் தாள்'), o => sheetPath(o && o.id)], ['cashbook', L('Cash book', 'பண புத்தகம்'), () => '/chit/cashbook']]],
  [L('Groups & members', 'குழுக்கள் & உறுப்பினர்கள்'), [['groups', L('Groups', 'குழுக்கள்'), () => '/chit'], ['members', L('Members', 'உறுப்பினர்கள்'), () => '/chit/members'], ['groupdues', L('Group dues', 'குழு வாரி நிலுவை'), () => '/chit/group-dues'], ['discontinued', L('Discontinued', 'விலகியவர்கள்'), () => '/chit/discontinued'], ['baddebt', L('Bad debt', 'வராக்கடன்'), () => '/chit/bad-debt'], ['extra', L('Extra auctions', 'கூடுதல் ஏலங்கள்'), () => '/chit/extra-auctions']]],
  [L('Dues', 'நிலுவைகள்'), [['dues', L('Dues & shortage', 'நிலுவை & பற்றாக்குறை'), () => '/chit/dues'], ['pending', L('Pending members', 'நிலுவை உறுப்பினர்கள்'), () => '/chit/pending'], ['standing', L('Member standing', 'உறுப்பினர் நிலை'), () => '/chit/standing']]],
  [L('Reports', 'அறிக்கைகள்'), [['summary', L('Daily summary', 'தினசரி சுருக்கம்'), () => summaryPath()], ['full', L('Full report', 'முழு அறிக்கை'), () => fullReportPath()], ['final', L('Final report', 'இறுதி அறிக்கை'), () => finalReportPath()], ['check', L('Check report', 'சரிபார்ப்பு அறிக்கை'), () => '/chit/check-report'], ['advance', L('Advance report', 'முன்பண அறிக்கை'), () => '/chit/advance-report'], ['colreport', L('Collection report', 'வசூல் அறிக்கை'), () => collectionReportPath()], ['report', L('Payments report', 'வரவு அறிக்கை'), o => reportPath('group', o && o.id)], ['profit', L('Profit by chit', 'சீட்டு வாரியாக லாபம்'), () => '/chit/profit'], ['corrections', L('Corrections', 'திருத்தங்கள்'), () => '/chit/corrections']]],
  [L('Company', 'நிறுவனம்'), [['company', L('Company auctions', 'நிறுவன ஏலங்கள்'), () => companyPath()], ['fund', L('Company fund', 'நிறுவன நிதி'), () => '/chit/fund'], ['pastdates', L('Past-date approvals', 'பழைய தேதி அனுமதி'), () => '/approvals/chit', 'auction']]]
];
// Helper text that chitBook.js builds in English, rebuilt here so it follows the language.
const statusT = (L, st) => ({ running: L('Running', 'நடப்பில்'), completed: L('Completed', 'முடிந்தது'), upcoming: L('Starts later', 'பின்னர் தொடங்கும்') })[st] || '';
const roundT = (L, g) => L(roundText(g), `சுற்று ${g.round || 1}`);
const modeT = (L, m) => ({ cash: L('Cash', 'ரொக்கம்'), upi: 'UPI', bank: L('Bank', 'வங்கி') })[m] || m;
// The group's members as one table for the screen and for Print / PDF / Excel: in the order they took the auction; No., Name, Phone, Auction month, Auction amount.
const memberSheet = (group, members) => ({ title: `${group.name} · members`, subtitle: `${group.number} · ${members.length} members`,
  columns: [{ label: 'No.', num: true }, { label: 'Name' }, { label: 'Phone', nowrap: true }, { label: 'Payment plan' }, { label: 'Auction month' }, { label: 'Auction amount', money: true }, { label: 'Dividend (paise)', num: true }, { label: 'Net payable', money: true }],
  rows: byWonMonth(members).map((m, i) => [i + 1, m.name + (m.kind === 'seat' ? ' (company seat)' : ''), phoneText(m.phone), m.kind === 'seat' || m.isCompany ? '' : planText(m.paymentPlan), wonMonthText(m.won) || 'Not yet', wonAmountPaise(m.won), wonDividendPaise(m.won), wonNetPaise(m.won)]),
  foot: ['', 'TOTAL', '', '', `${members.filter(m => m.won && m.won.length).length} taken`, members.reduce((t, m) => t + (Number(wonAmountPaise(m.won)) || 0), 0), members.reduce((t, m) => t + (Number(wonDividendPaise(m.won)) || 0), 0), members.reduce((t, m) => t + (Number(wonNetPaise(m.won)) || 0), 0)] });
const groupLineT = (L, g) => L(groupLine(g), `${paiseINR(g.valuePaise)} · ${dateText(g.startDate)} முதல் ${g.months} மாதங்கள் · ஒவ்வொரு மாதமும் ${g.auctionDay}-ஆம் தேதி ஏலம் · ${dateText(g.endDate)} அன்று முடிவு`);
const refundT = (L, x) => (x.status === 'reversed' ? L('Undone', 'திரும்பப் பெறப்பட்டது') : x.refundStatus === 'paid' ? L(refundText(x), `திருப்பிச் செலுத்தியது ${dateText(x.refundDate)}${x.refundMode ? ' · ' + modeT(L, x.refundMode) : ''}`) : L('Refund pending', 'திருப்பிச் செலுத்த நிலுவை'));
const importLineT = (L, s) => L(importLine(s), `${s.rows} வரிசை · ${s.new} புதியது · ${s.duplicates} ஏற்கனவே பட்டியலில்/மீண்டும் வந்தது · ${s.errors} சிக்கலுடன்`);
const inGroupsT = (L, m) => (m.groups.length ? m.groups.map(g => g.name).join(', ') : L('Not in any group', 'எந்த குழுவிலும் இல்லை'));

// The simple Chit menu: groups (name, number, chit value, starting, ending and auction date) and their members (name and phone, kept apart), each member assignable to any
// group. Self-contained: it uses /api/chit only.
export default function Chit({ ctx }) {
  setBusiness(ctx.data && ctx.data.settings && ctx.data.settings.business);
  const { L, navigate } = ctx, { pathname: path } = useLocation(), onMembers = path === '/chit/members', onAuction = path === '/chit/auction', onReport = path === '/chit/report', onCollection = path === '/chit/collection', onMemberPay = path === '/chit/collect', onPassbook = path === '/chit/passbook', onDues = path === '/chit/dues', onGroupDues = path === '/chit/group-dues', onHome = path === '/chit/home', onCashBook = path === '/chit/cashbook', onFund = path === '/chit/fund', onCorrections = path === '/chit/corrections', onDay = path === '/chit/day', onSheet = path === '/chit/sheet', onCompany = path === '/chit/company', onSummary = path === '/chit/summary', onFull = path === '/chit/full-report', onFinal = path === '/chit/final-report', onAdvance = path === '/chit/advance-report', onCheck = path === '/chit/check-report', onColReport = path === '/chit/collection-report', onProfit = path === '/chit/profit', onPending = path === '/chit/pending', onStanding = path === '/chit/standing', onDiscontinued = path === '/chit/discontinued', onBadDebt = path === '/chit/bad-debt', onExtra = path === '/chit/extra-auctions', onPayouts = path === '/chit/payouts', onNew = path === '/chit/new', canEdit = ctx.can('auction'), canCollect = canEdit || ctx.can('chitcollect'), { id: openId } = useParams();
  const [groups, setGroups] = useState(null), [members, setMembers] = useState(null), [error, setError] = useState('');
  const load = useCallback(async () => {
    try { const [g, m] = await Promise.all([api('/chit/groups'), api('/chit/members')]); setGroups(g.groups); setMembers(m.members); setError(''); }
    catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const open = openId && groups && groups.find(g => g.id === openId);
  const [allScreens, setAllScreens] = useState(false);
  const [search] = useSearchParams(), memberParam = search.get('m') || '';
  const page = onNew ? 'new' : onPassbook ? 'passbook' : onPayouts ? 'payouts' : onExtra ? 'extra' : onBadDebt ? 'baddebt' : onDiscontinued ? 'discontinued' : onHome ? 'home' : onCashBook ? 'cashbook' : onFund ? 'fund' : onCorrections ? 'corrections' : onMembers ? 'members' : onAuction ? 'auction' : onReport ? 'report' : onCollection ? 'collection' : onMemberPay ? 'collect' : onDues ? 'dues' : onGroupDues ? 'groupdues' : onDay ? 'day' : onSheet ? 'sheet' : onCompany ? 'company' : onSummary ? 'summary' : onFull ? 'full' : onFinal ? 'final' : onAdvance ? 'advance' : onCheck ? 'check' : onColReport ? 'colreport' : onProfit ? 'profit' : onPending ? 'pending' : onStanding ? 'standing' : 'groups';
  const onGroups = page === 'groups', info = open && onGroups ? { title: open.name, sub: L(`${open.number} · group details, members and settings`, `${open.number} · குழு விவரம், உறுப்பினர்கள், அமைப்புகள்`) } : pageInfo(L)[page];

  return (
    <div className={onPassbook && memberParam ? 'ac pb-open' : 'ac'}>
      <Head title={info.title} sub={error ? L('Not loaded: ', 'ஏற்றப்படவில்லை: ') + error : info.sub}>
        {canEdit && onGroups && !open && <Link className="btn pri" to="/chit/new">{L('+ New group', '+ புதிய குழு')}</Link>}
        {onNew && <Link className="btn" to="/chit/home">{L('← Back to Chit home', '← சீட்டு முகப்புக்கு')}</Link>}
        {onHome && canCollect && <Link className="btn collect" to={memberCollectPath()}>{L('+ Record collection', '+ வசூல் பதிவு')}</Link>}
        {onHome && canEdit && <Link className="btn pri" to="/chit/new">{L('+ New chit group', '+ புதிய சீட்டு குழு')}</Link>}
      </Head>
      {error && <div className="alert" role="alert">{error}</div>}
      {members && !onMemberPay && !onPassbook && !onNew && <div className="chit-find" style={{ margin: '0 0 10px' }}><MemberPicker L={L} members={collectable(members)} value="" suggestEmpty={false} label={L('Find a member', 'உறுப்பினரைத் தேடு')} placeholder={L('Name or phone: opens their dues and Collect', 'பெயர் அல்லது போன்: நிலுவை மற்றும் வசூல் திறக்கும்')} onPick={id => id && navigate(memberCollectPath(id))} /></div>}
      <div className="chit-quick" role="navigation" aria-label={L('Everyday jobs', 'தினசரி வேலைகள்')}>
        {[['home', L('Chit home', 'சீட்டு முகப்பு'), '/chit/home'], ['collect', L('Collect money', 'வசூல்'), memberCollectPath()], ['auction', L('Auction', 'ஏலம்'), auctionPath()], ['payouts', L('Pay winners', 'வெற்றியாளர்களுக்கு வழங்கு'), payoutsPath()],
          ['groups', L('Groups', 'குழுக்கள்'), '/chit'], ['members', L('Members', 'உறுப்பினர்கள்'), '/chit/members'], ['passbook', L('Passbook', 'பாஸ்புக்'), passbookPath()], ['day', L('Day report', 'நாள் அறிக்கை'), dayPath()]]
          .map(([k, text, to]) => <Link key={k} to={to} className={['home', 'collect', 'auction', 'payouts'].includes(k) ? 'on-bar' : undefined} aria-current={page === k || (k === 'collect' && onCollection) || (k === 'groups' && onNew) ? 'page' : undefined}>{text}</Link>)}
        <button type="button" className="chit-nav-item" aria-expanded={allScreens} aria-controls="chit-all-screens" onClick={() => setAllScreens(v => !v)}>{L('All screens', 'எல்லா திரைகளும்')} {allScreens ? '▴' : '▾'}</button>
      </div>
      {allScreens && <div className="chit-nav" id="chit-all-screens" role="navigation" aria-label={L('Chit screens', 'சீட்டு திரைகள்')}>
        {navOf(L).map(([label, items]) => <div key={label} className="chit-nav-group"><span className="chit-nav-label">{label}</span>
          <div className="chit-nav-items">{items.filter(x => !x[3] || ctx.can(x[3])).map(([k, text, go]) => <button key={k} type="button" className="chit-nav-item" aria-current={page === k ? 'page' : undefined} onClick={() => navigate(go(open, memberParam))}>{text}</button>)}</div></div>)}
      </div>}
      {!groups || !members ? <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>
        : onNew ? <ChitGroupNew L={L} groups={groups} reload={load} toast={ctx.toast} />
        : onProfit ? <ChitProfit L={L} />
        : onPassbook ? <ChitPassbook L={L} members={members} canEdit={canEdit} canCollect={canCollect} business={ctx.data.settings.business} toast={ctx.toast} memberId={memberParam} groupId={search.get('g') || ''} onPick={(id, g) => navigate(passbookPath(id, g), { replace: !!memberParam })} />
        : onPayouts ? <ChitPayouts L={L} canEdit={canEdit} toast={ctx.toast} auctionId={search.get('a') || ''} onOpen={id => navigate(payoutsPath(id), { replace: true })} />
        : onHome ? <ChitHome L={L} groups={groups} canEdit={canEdit} canCollect={canCollect} />
        : onCashBook ? <ChitCashBook L={L} />
        : onFund ? <ChitFund L={L} />
        : onCorrections ? <ChitCorrections L={L} />
        : onPending ? <ChitPending L={L} />
        : onStanding ? <ChitStanding L={L} />
        : onExtra ? <ChitExtraAuctions L={L} canEdit={canEdit} toast={ctx.toast} />
        : onBadDebt ? <ChitBadDebt L={L} canEdit={canEdit} canCollect={canCollect} toast={ctx.toast} />
        : onDiscontinued ? <ChitDiscontinued L={L} canEdit={canEdit} toast={ctx.toast} />
        : onColReport ? <ChitCollectionReport L={L} date={search.get('d') || ''} onDate={d => navigate(collectionReportPath(d), { replace: true })} />
        : onCheck ? <ChitCheckReport L={L} date={search.get('d') || ''} onDate={d => navigate(`/chit/check-report?d=${d}`, { replace: true })} />
        : onAdvance ? <ChitAdvanceReport L={L} date={search.get('d') || ''} onDate={d => navigate(`/chit/advance-report?d=${d}`, { replace: true })} />
        : onFinal ? <ChitFinalReport L={L} date={search.get('d') || ''} onDate={d => navigate(finalReportPath(d), { replace: true })} />
        : onFull ? <ChitFullReport L={L} date={search.get('d') || ''} onDate={d => navigate(fullReportPath(d), { replace: true })} />
        : onSummary ? <ChitSummary L={L} date={search.get('d') || ''} onDate={d => navigate(summaryPath(d), { replace: true })} />
        : onCompany ? <ChitCompany L={L} groups={groups} canEdit={canEdit} toast={ctx.toast} tab={search.get('t') || 'register'} auctionId={search.get('a') || ''} onNav={(t, id) => navigate(companyPath(t, id), { replace: true })} />
        : onSheet ? <ChitSheet L={L} groups={groups} groupId={search.get('g') || ''} month={Number(search.get('m')) || 0} onPick={(id, m) => navigate(sheetPath(id, m), { replace: true })} />
        : onDay ? <ChitDayReport L={L} groups={groups} date={search.get('d') || ''} to={search.get('to') || ''} view={search.get('v') || ''} onGo={(d, o) => navigate(dayPath(d, o), { replace: true })} />
        : onGroupDues ? <ChitGroupDues L={L} onCollect={id => navigate(memberCollectPath(id))} />
        : onDues ? <ChitDues L={L} toast={ctx.toast} onCollect={id => navigate(memberCollectPath(id))} />
        : onMemberPay ? <div className="grid" style={{ gap: 14 }}><CollectSwitch L={L} by="member" /><MemberCollect L={L} members={members} canEdit={canEdit} canCollect={canCollect} toast={ctx.toast} memberId={memberParam} onPick={id => navigate(memberCollectPath(id), { replace: true })} /></div>
        : onReport ? <ChitReport L={L} groups={groups} members={members} canEdit={canEdit} />
        : onCollection ? <CollectionView L={L} groups={groups} canEdit={canEdit} canCollect={canCollect} toast={ctx.toast} onPick={(id, m) => navigate(collectionPath(id, m), { replace: true })} onPlan={p => navigate(collectionPlanPath(p), { replace: true })} />
        : onAuction ? <AuctionView L={L} groups={groups} canEdit={canEdit} toast={ctx.toast} onPick={(id, m) => navigate(auctionPath(id, m), { replace: true })} />
        : onMembers ? <MembersView L={L} groups={groups} members={members} canEdit={canEdit} reload={load} toast={ctx.toast} />
        : openId && !open ? <div className="panel"><p className="note">{L('That group was not found. Choose one above.', 'அந்த குழு கிடைக்கவில்லை. மேலே ஒன்றைத் தேர்ந்தெடுங்கள்.')}</p></div>
        : open ? <GroupDetail L={L} key={open.id} group={open} members={members} groups={groups} canEdit={canEdit} reload={load} toast={ctx.toast} onBack={() => navigate('/chit')} onSwitch={id => navigate(groupPath(id))} />
        : <GroupList L={L} groups={groups} />}
    </div>
  );
}

// The Monthly auction tab: choose the month, and every group's auction in it is listed (done, ready to start, or waiting on an earlier month); Start auction opens that
// group on that month. A group can also be typed in the box. The chosen group and month are kept in the address (?g=&m=), so they come back on reload.
function AuctionView({ L, groups, canEdit, toast, onPick }) {
  const [params] = useSearchParams(), list = sortedGroups(groups), chosen = list.find(g => g.id === params.get('g')) || (list.length === 1 ? list[0] : null);
  const [ym, setYm] = useState(localToday().slice(0, 7));
  if (!list.length) return <div className="panel"><p className="note">{L('No chit group yet. Make one on the Groups tab first.', 'இன்னும் சீட்டு குழு இல்லை. முதலில் குழுக்கள் தாவலில் ஒன்றை உருவாக்குங்கள்.')}</p></div>;
  return (
    <div className="grid" style={{ gap: 14 }}>
      {!chosen && <div className="panel"><h3>{L('Auctions to record', 'பதிவு செய்ய வேண்டிய ஏலங்கள்')}</h3><AuctionTasks L={L} groups={list} canEdit={canEdit} /></div>}
      <div className="panel">
        <GroupPicker L={L} groups={list} value={chosen ? chosen.id : ''} onPick={id => onPick(id)} action={L('Auction', 'ஏலம்')}
          renderList={q => <MonthAuctions L={L} groups={list} q={q} ym={ym} setYm={setYm} onPick={onPick} />} />
        {chosen && <><p className="note">{groupLineT(L, chosen)}</p><GroupTabs L={L} id={chosen.id} at="auction" /></>}
      </div>
      {!chosen && <AuctionReminders L={L} groups={list} toast={toast} />}
      {chosen && <ChitAuctions L={L} key={chosen.id} group={chosen} canEdit={canEdit} toast={toast} month={params.get('m')} room={params.get('room') === '1'} onRoom={() => onPick(chosen.id, params.get('m'))} />}
    </div>
  );
}

const stateText = (L, r) => (r.state === 'held' ? L('Done', 'முடிந்தது') : r.state === 'next' ? L('Ready', 'தயார்') : L(`Month ${r.firstOpen} not done yet`, `மாதம் ${r.firstOpen} இன்னும் முடியவில்லை`));
function MonthAuctions({ L, groups, q, ym, setYm, onPick }) {
  const match = new Set(suggestGroups(groups, q, groups.length).map(g => g.id));
  const all = auctionsInMonth(groups, ym), rows = all.filter(r => match.has(r.group.id)), done = all.filter(r => r.held).length;
  return (
    <div style={{ marginTop: 12 }}>
      <div className="row" style={{ alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" className="btn sm" onClick={() => setYm(shiftCalMonth(ym, -1))}>{L('← Previous month', '← முந்தைய மாதம்')}</button>
        <input type="month" aria-label={L('Auction month', 'ஏல மாதம்')} value={ym} onChange={e => e.target.value && setYm(e.target.value)} style={{ width: 'auto' }} />
        <button type="button" className="btn sm" onClick={() => setYm(shiftCalMonth(ym, 1))}>{L('Next month →', 'அடுத்த மாதம் →')}</button>
        {ym !== localToday().slice(0, 7) && <button type="button" className="btn sm" onClick={() => setYm(localToday().slice(0, 7))}>{L('This month', 'இந்த மாதம்')}</button>}
      </div>
      <p className="sub" style={{ margin: '8px 0 4px' }}>{all.length ? L(`${all.length} auction${all.length === 1 ? '' : 's'} in ${calMonthText(ym)} · ${done} done · ${all.length - done} to do`, `${calMonthText(ym)} மாதத்தில் ${all.length} ஏலம் · ${done} முடிந்தது · ${all.length - done} பாக்கி`) : L(`No auction in ${calMonthText(ym)}.`, `${calMonthText(ym)} மாதத்தில் ஏலம் இல்லை.`)}
        {q && all.length ? L(` · ${rows.length} match “${q}”`, ` · “${q}” உடன் ${rows.length} பொருத்தம்`) : ''}</p>
      {rows.length > 0 && <table>
        <thead><tr><th className="l">{L('Group · month', 'குழு · மாதம்')}</th><th>{L('Status', 'நிலை')}</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.group.id + r.month} onClick={() => onPick(r.group.id, r.month)} style={{ cursor: 'pointer', opacity: r.held ? 0.7 : 1 }}>
          <td className="l" style={{ whiteSpace: 'normal' }}><b>{r.group.name}</b> <span className="sub">· {r.group.number}</span>
            <div className="sub">{L(`Month ${r.month} of ${r.group.months}`, `மாதம் ${r.month} / ${r.group.months}`)} · {dateText(r.date)} · {paiseINR(r.group.valuePaise)}</div>
            <span className="row" style={{ marginTop: 6, gap: 6 }}>
              {r.state === 'waiting' && <button type="button" className="btn sm pri" onClick={e => { e.stopPropagation(); onPick(r.group.id, r.firstOpen); }}>{L(`Start month ${r.firstOpen}`, `மாதம் ${r.firstOpen} தொடங்கு`)}</button>}
              <button type="button" className={'btn sm' + (r.state === 'next' ? ' pri' : '')} onClick={e => { e.stopPropagation(); onPick(r.group.id, r.month); }}>{r.held ? L('View', 'பார்') : L(`Start month ${r.month}`, `மாதம் ${r.month} தொடங்கு`)}</button></span></td>
          <td className={r.held ? 'pos' : r.state === 'next' ? '' : 'neg'} style={{ whiteSpace: 'normal' }}>{stateText(L, r)}</td></tr>)}</tbody>
      </table>}
    </div>
  );
}

// The Collection tab: choose a group (and month), then collect from its members. Both are kept in the address (?g=&m=), so they come back on reload.
function CollectionView({ L, groups, canEdit, canCollect, toast, onPick, onPlan }) {
  const [params] = useSearchParams(), list = sortedGroups(groups), chosen = list.find(g => g.id === params.get('g')) || (list.length === 1 && !params.get('plan') ? list[0] : null);
  const plan = PLANS.includes(params.get('plan')) ? params.get('plan') : 'all', [dues, setDues] = useState(null), [failed, setFailed] = useState(false), showing = !chosen;
  const loadDues = useCallback(() => api('/chit/groups-dues').then(r => { setDues(r); setFailed(false); }, () => setFailed(true)), []);
  useEffect(() => { if (showing) loadDues(); }, [showing, loadDues]);
  if (!list.length) return <div className="panel"><p className="note">{L('No chit group yet. Make one on the Groups tab first.', 'இன்னும் சீட்டு குழு இல்லை. முதலில் குழுக்கள் தாவலில் ஒன்றை உருவாக்குங்கள்.')}</p></div>;
  return (
    <div className="grid" style={{ gap: 14 }}>
      <CollectSwitch L={L} by="group" />
      {chosen ? <PlanTabs L={L} value="" counts={null} onPick={onPlan} /> : failed && !dues ? <p className="neg" role="alert">{L('The members could not be loaded. Open the page again.', 'உறுப்பினர்களை ஏற்ற முடியவில்லை. பக்கத்தை மீண்டும் திறக்கவும்.')}</p>
        : <CollectMembers L={L} dues={dues} reload={loadDues} plan={plan} onPlan={onPlan} canCollect={canCollect} canEdit={canEdit} toast={toast} />}
      <div className="panel">
        <GroupPicker L={L} groups={list} value={chosen ? chosen.id : ''} onPick={id => onPick(id)} action={L('Collect', 'வசூல்')}
          renderList={q => <CollectGroups L={L} groups={list} dues={dues} failed={failed} q={q} canCollect={canCollect} onPick={id => onPick(id)} />} />
        {chosen && <><p className="note">{groupLineT(L, chosen)}</p><GroupTabs L={L} id={chosen.id} at="collection" /></>}
      </div>
      {chosen && <ChitCollection L={L} key={chosen.id} group={chosen} canEdit={canEdit} canCollect={canCollect} toast={toast} month={params.get('m')} onMonth={m => onPick(chosen.id, m)} />}
    </div>
  );
}

// One group as a card: its value, how far it has run, the next auction and the three things staff do most.
function GroupCard({ L, g }) {
  const dates = auctionDates(g.startDate, g.months, g.auctionDay), today = localToday(), done = dates.filter(d => d <= today).length, next = dates.find(d => d > today);
  const pct = g.months ? Math.min(100, Math.round(done / g.months * 100)) : 0;
  return (
    <div className="group-card">
      <div className="group-card-head"><div><h3><Link to={groupPath(g.id)}>{g.name}</Link></h3><span className="sub">{g.number} · {roundT(L, g)}</span></div>
        <span className={'chip ' + (g.status === 'running' ? 'good' : g.status === 'upcoming' ? 'gold' : '')}>{statusT(L, g.status)}</span></div>
      <div className="group-card-value">{paiseINR(g.valuePaise)}<span> {L('chit value', 'சீட்டு மதிப்பு')}</span></div>
      <div><div className="bar lt" role="progressbar" aria-valuemin="0" aria-valuemax={g.months} aria-valuenow={done} aria-label={L('Months run', 'நடந்த மாதங்கள்')}><i style={{ width: pct + '%' }} /></div>
        <div className="group-card-progress"><span>{g.status === 'upcoming' ? L('Not started', 'தொடங்கவில்லை') : L(`Month ${Math.min(done, g.months)} of ${g.months}`, `மாதம் ${Math.min(done, g.months)} / ${g.months}`)}</span><span>{next ? L(`Next auction ${dateText(next)}`, `அடுத்த ஏலம் ${dateText(next)}`) : L(`Ends ${dateText(g.endDate)}`, `முடிவு ${dateText(g.endDate)}`)}</span></div></div>
      <div className="group-card-stats"><div><b>{g.memberCount}</b><span>{L('Members', 'உறுப்பினர்கள்')}</span></div><div><b>{ordinal(g.auctionDay)}</b><span>{L('Auction day', 'ஏல தேதி')}</span></div></div>
      <div className="group-card-actions"><Link className="btn sm pri" to={auctionPath(g.id)}>{L('Auction', 'ஏலம்')}</Link><Link className="btn sm pri" to={collectionPath(g.id)}>{L('Collection', 'வசூல்')}</Link><Link className="btn sm" to={groupPath(g.id)}>{L('Open', 'திற')}</Link></div>
    </div>
  );
}

function GroupList({ L, groups }) {
  const [q, setQ] = useState(''), [earlier, setEarlier] = useState(false);
  if (!groups.length) return <div className="panel"><p className="note">{L('No chit group yet. Press + New group to make one.', 'இன்னும் சீட்டு குழு இல்லை. + புதிய குழு அழுத்தி உருவாக்குங்கள்.')}</p></div>;
  const all = currentRounds(groups, earlier), shown = sortedGroups(filterGroups(all, q)), hidden = groups.length - all.length;
  return (
    <div className="panel">
      <div className="toolbar"><label className="grow">{L('Find a group', 'குழுவைத் தேடு')}<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Type part of the name or number', 'பெயர் அல்லது எண்ணின் ஒரு பகுதியை டைப் செய்யுங்கள்')} /></label>
      <div className="toolbar-end"><ExportBar L={L} make={() => ({ title: 'Chit groups', subtitle: `${shown.length} group${shown.length === 1 ? '' : 's'}`,
        columns: [{ label: 'Group' }, { label: 'Number' }, { label: 'Round', num: true }, { label: 'Status' }, { label: 'Chit value', money: true }, { label: 'Starts' }, { label: 'Months', num: true }, { label: 'Auction day', num: true }, { label: 'Ends' }, { label: 'Members', num: true }],
        rows: shown.map(g => [g.name, g.number, g.round || 1, STATUS_TEXT[g.status] || '', g.valuePaise, dateText(g.startDate), g.months, g.auctionDay, dateText(g.endDate), g.memberCount]) })} /></div></div>
      {(hidden > 0 || earlier) && <label className="check"><input type="checkbox" checked={earlier} onChange={e => setEarlier(e.target.checked)} /> {L('Show earlier rounds', 'முந்தைய சுற்றுகளைக் காட்டு')}{!earlier ? ` (${hidden})` : ''}</label>}
      {!shown.length ? <p className="note">{L(`No group matches “${q}”.`, `“${q}” உடன் எந்த குழுவும் பொருந்தவில்லை.`)}</p> : (
        <div className="group-cards">{shown.map(g => <GroupCard key={g.id} L={L} g={g} />)}</div>
      )}
      <p className="note">{shown.length === all.length ? L(`${all.length} group${all.length === 1 ? '' : 's'}`, `${all.length} குழு`) : L(`${shown.length} of ${all.length} groups`, `${all.length} குழுக்களில் ${shown.length}`)}{hidden > 0 && !earlier ? L(` · ${hidden} earlier round${hidden === 1 ? '' : 's'} hidden`, ` · ${hidden} முந்தைய சுற்று மறைக்கப்பட்டுள்ளது`) : ''}</p>
    </div>
  );
}

// Change a group: name, number, chit value, dates and auction rules. A new one is made in ChitGroupNew.jsx.
function GroupForm({ L, group, onSaved }) {
  const [f, setF] = useState(formOf(group)), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const problem = groupProblem(f), changed = groupChanged(f, group), set = k => e => setF(v => ({ ...v, [k]: e.target.value }));
  const save = async e => {
    e.preventDefault();
    if (problem || busy || !changed) return;
    setBusy(true); setError('');
    try { onSaved(await api(`/chit/groups/${group.id}`, 'PUT', groupBody(f))); }
    catch (err) { setError(err.message); }
    setBusy(false);
  };
  return (
    <form className="panel" onSubmit={save}>
      <h2>{L('Group settings', 'குழு அமைப்புகள்')}</h2>
      <div className="bid-grid">
        <label>{L('Group name', 'குழு பெயர்')}<input value={f.name} maxLength="80" onChange={set('name')} /></label>
        <label>{L('Group number', 'குழு எண்')}<input value={f.number} maxLength="20" onChange={set('number')} /></label>
        <label>{L('Chit value (₹)', 'சீட்டு மதிப்பு (₹)')}<input inputMode="decimal" value={f.value} onChange={set('value')} /></label>
        <label>{L('Starting date', 'தொடங்கும் தேதி')}<input type="date" value={f.startDate} onChange={set('startDate')} /></label>
        <label>{L('Number of months', 'மாதங்களின் எண்ணிக்கை')}<input inputMode="numeric" value={f.months} onChange={set('months')} placeholder={L('For example 10', 'உதாரணம் 10')} /></label>
        <label>{L('Auction day of every month (1 to 31)', 'ஒவ்வொரு மாதமும் ஏல தேதி (1 முதல் 31)')}<input inputMode="numeric" value={f.auctionDay} onChange={set('auctionDay')} placeholder={L('For example 10', 'உதாரணம் 10')} /></label>
        <label>{L('Auction time', 'ஏல நேரம்')}<input type="time" value={f.auctionTime} onChange={set('auctionTime')} /></label>
        <label>{L('Usual commission (%)', 'வழக்கமான கமிஷன் (%)')}<input inputMode="decimal" value={f.commissionPct} onChange={set('commissionPct')} /></label>
        <label>{L('Minimum bid raise', 'குறைந்தபட்ச ஏல உயர்வு')}<select value={f.bidStep} onChange={set('bidStep')}>{bidSteps(f.bidStep).map(v => <option key={v} value={v}>{v ? paiseINR(Number(v) * 100).replace(/\.00$/, '') : L('Any higher bid', 'எந்த உயர்வும்')}</option>)}</select></label>
      </div>
      <label className="check"><input type="checkbox" checked={f.requireGuarantorBeforePayout} onChange={e => { const on = e.target.checked; setF(v => ({ ...v, requireGuarantorBeforePayout: on })); }} /> {L('Guarantor check before payout: no money goes to a winner until their guarantor is verified', 'வழங்கும் முன் ஜாமீன்தாரர் சரிபார்ப்பு: சரிபார்க்கும் வரை வெற்றியாளருக்குப் பணம் வழங்க முடியாது')}</label>
      <CollectionDays L={L} value={f.collectionDaysInMonth} onChange={v => setF(x => ({ ...x, collectionDaysInMonth: v }))} />
      <LateFeeFields L={L} f={f} put={part => setF(v => ({ ...v, ...part }))} />
      {!problem && <p className="note" role="status">{schedulePreview(f)}</p>}
      {problem && (f.name || f.number || f.value) && <p className="note">{problem}</p>}
      {error && <p className="neg" role="alert">{error}</p>}
      <div className="row"><button className="btn pri" disabled={!!problem || busy || !changed}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save', 'சேமி')}</button></div>
    </form>
  );
}

// A section that is closed until it is needed: a heading line with a chevron, the form or list inside.
function Fold({ title, hint, open, children }) {
  return <details className="fold" open={open}><summary><b>{title}</b>{hint && <span className="sub"> · {hint}</span>}</summary><div className="fold-body">{children}</div></details>;
}

function GroupDetail({ L, group, members, groups, canEdit, reload, toast, onBack, onSwitch }) {
  const [vouch, setVouch] = useState(''), [grace, setGrace] = useState(''), [full, setFull] = useState(null), [error, setError] = useState(''), [leaving, setLeaving] = useState(null), [exitsKey, setExitsKey] = useState(0);
  const loadGroup = useCallback(() => api(`/chit/groups/${group.id}`).then(g => { setFull(g); setError(''); }).catch(e => setError(e.message)), [group.id]);
  useEffect(() => { loadGroup(); }, [loadGroup]);
  const changed = async () => { await Promise.all([loadGroup(), reload()]); };
  return (
    <div className="grid" style={{ gap: 14 }}>
      <div className="panel group-top">
        <div className="head"><div><span className={'chip ' + (group.status === 'running' ? 'good' : group.status === 'upcoming' ? 'gold' : '')}>{statusT(L, group.status)}</span> <span className="sub">{roundT(L, group)}</span></div>
          <span className="row"><label className="inline">{L('Go to group', 'குழுவுக்குச் செல்')} <SearchSelect L={L} ariaLabel={L('Go to group', 'குழுவுக்குச் செல்')} value={group.id} onChange={onSwitch} options={sortedGroups(groups).map(g => ({ value: g.id, label: `${g.name} · ${g.number}` }))} /></label><button type="button" className="btn" onClick={onBack}>{L('← All groups', '← அனைத்து குழுக்கள்')}</button></span></div>
        <Tiles>
          <Tile label={L('Chit value', 'சீட்டு மதிப்பு')} value={paiseINR(group.valuePaise).replace(/\.00$/, '')} />
          <Tile label={L('Months', 'மாதங்கள்')} value={group.months} />
          <Tile label={L('Auction day (monthly)', 'ஏல தேதி (மாதந்தோறும்)')} value={ordinal(group.auctionDay)} />
          <Tile label={L('Starts', 'தொடக்கம்')} value={dateText(group.startDate)} />
          <Tile label={L('Ends', 'முடிவு')} value={dateText(group.endDate)} />
          <Tile label={L('Members', 'உறுப்பினர்கள்')} value={group.memberCount} />
        </Tiles>
        <GroupTabs L={L} id={group.id} at="members" />
        {(() => { const held = new Set(group.heldMonths || []), behind = (group.auctionDates || []).map((d, i) => [i + 1, d]).filter(([m, d]) => d <= localToday() && !held.has(m));
          return behind.length > 0 && <div className="catch-up"><span>{L(<><b>{behind.length} past month{behind.length === 1 ? '' : 's'}</b> {behind.length === 1 ? 'has' : 'have'} no auction recorded yet (month{behind.length === 1 ? '' : 's'} {behind.length > 2 ? `${behind[0][0]} to ${behind[behind.length - 1][0]}` : behind.map(x => x[0]).join(' and ')}). Key {behind.length === 1 ? 'it' : 'them'} in, then the collections: payments are dated the auction day of their month.</>,
              <><b>கடந்த {behind.length} மாதத்துக்கு</b> இன்னும் ஏலம் பதிவாகவில்லை (மாதம் {behind.length > 2 ? `${behind[0][0]} முதல் ${behind[behind.length - 1][0]} வரை` : behind.map(x => x[0]).join(', ')}). அவற்றைப் பதிவு செய்யுங்கள், பின்னர் வசூல்களையும்: தொகை அந்த மாத ஏல தேதியில் பதிவாகும்.</>)}</span>
            <span className="row"><Link className="btn sm pri" to={auctionPath(group.id, behind[0][0])}>{L('Enter past auctions', 'முந்தைய ஏலங்களைப் பதிவிடு')}</Link><Link className="btn sm" to={collectionPath(group.id, behind[0][0])}>{L('Enter past collections', 'முந்தைய வசூல்களைப் பதிவிடு')}</Link></span></div>; })()}
        {full && full.auctions && full.auctions.length > 0 && <details className="help"><summary>{L('Auction dates', 'ஏல தேதிகள்')} ({full.auctions.length})</summary><p className="note">{full.auctions.map(dateText).join(' · ')}</p></details>}</div>
      {error && <div className="alert" role="alert">{error}</div>}
      {full && <Rounds L={L} group={full} canEdit={canEdit} toast={toast} onMade={async g => { await reload(); onSwitch(g.id); }} />}
      {full && <>
        <div className="panel">
          <div className="head"><h3>{L('Members', 'உறுப்பினர்கள்')} ({full.members.length})</h3>{full.members.length > 0 && <ExportBar L={L} make={() => memberSheet(group, full.members)} />}</div>
          {full.enableLateFee && <p className="note">{L('Late fee', 'தாமதக் கட்டணம்')}: {lateFeeLine(full, L)}.</p>}
          {!full.members.length ? <p className="note">{L('No member yet. Add them below.', 'இன்னும் உறுப்பினர் இல்லை. கீழே சேருங்கள்.')}</p> : (
            <div className="scroll"><table className="stack asprint"><thead><tr><th>{L('No.', 'எண்')}</th><th className="l">{L('Name', 'பெயர்')}</th><th className="l">{L('Phone', 'தொலைபேசி')}</th><th className="l">{L('Auction month', 'ஏல மாதம்')}</th><th>{L('Auction amount', 'ஏலத் தொகை')}</th><th>{L('Dividend (paise)', 'ஈவுத்தொகை (பைசா)')}</th><th>{L('Net payable', 'நிகர வழங்கல்')}</th><th /></tr></thead>
              <tbody>{byWonMonth(full.members).map((m, i) => <React.Fragment key={m.id}><tr><td className="num">{i + 1}</td><td className="l">{m.name}{m.kind !== 'seat' && !m.isCompany && <> {canEdit ? <PlanEditor L={L} groupId={group.id} member={m} onSaved={changed} toast={toast} /> : <PlanBadge L={L} plan={m.paymentPlan} />}</>}{m.kind === 'seat' && <span className="sub"> · {L('company seat', 'நிறுவன இடம்')}</span>}{m.spareFrom !== null && m.spareFrom !== undefined && <span className="pos"> · {m.spareFrom ? L(`spare place, collected from month ${m.spareFrom}`, `மாற்று இடம், மாதம் ${m.spareFrom} முதல் வசூல்`) : L('spare place, not collecting yet', 'மாற்று இடம், இன்னும் வசூல் இல்லை')}</span>}{m.guarantor.name && <div className="sub">{L('Guarantor', 'ஜாமீன்தாரர்')}: {m.guarantor.name} {m.guarantor.verified ? <span className="pos">✓ {L('verified', 'சரிபார்த்தது')}</span> : L('(not verified)', '(சரிபார்க்கவில்லை)')}</div>}{full.enableLateFee && m.extraGraceDays > 0 && <div><GraceBadge L={L} days={m.extraGraceDays} note={m.graceNote} showNote /></div>}</td><td className="l" style={{ whiteSpace: 'nowrap' }}>{phoneText(m.phone)}</td><td className="l">{wonMonthText(m.won) || L('Not yet', 'இன்னும் இல்லை')}</td><td className="num" style={{ whiteSpace: 'nowrap' }}>{wonAmountPaise(m.won) === '' ? '' : paiseINR(wonAmountPaise(m.won))}</td><td className="num" style={{ whiteSpace: 'nowrap' }}>{wonDividendPaise(m.won) === '' ? '' : wonDividendPaise(m.won)}</td><td className="num" style={{ whiteSpace: 'nowrap' }}>{wonNetPaise(m.won) === '' ? '' : paiseINR(wonNetPaise(m.won))}</td>
                <td><span className="row" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>{canEdit && m.kind !== 'seat' && !m.isCompany && (full.requireGuarantorBeforePayout || m.guarantor.name) && <button type="button" className="btn sm" aria-expanded={vouch === m.id} onClick={() => setVouch(vouch === m.id ? '' : m.id)}>{L('Guarantor', 'ஜாமீன்தாரர்')}</button>}{canEdit && full.enableLateFee && m.kind !== 'seat' && !m.isCompany && <button type="button" className="btn sm" aria-expanded={grace === m.id} onClick={() => setGrace(grace === m.id ? '' : m.id)}>{L('Extra days', 'கூடுதல் நாட்கள்')}</button>}{canEdit && m.kind !== 'seat' && <button type="button" className="btn sm" onClick={() => setLeaving(m)}>{L('Discontinue', 'விலகல்')}</button>}{canEdit && isSuperAdmin() && <RemoveButton L={L} group={full} member={m} onDone={changed} onError={setError} />}</span></td></tr>
                {vouch === m.id && <tr><td colSpan="8" className="l"><GuarantorCheck L={L} groupId={group.id} member={m} guarantor={m.guarantor} needed={false} canEdit onSaved={changed} onClose={() => setVouch('')} /></td></tr>}
                {grace === m.id && <tr><td colSpan="8" className="l"><GraceEditor L={L} groupId={group.id} member={m} onSaved={changed} onClose={() => setGrace('')} /></td></tr>}
                {leaving && leaving.id === m.id && <tr><td colSpan="8" className="l" style={{ padding: 0 }}><Discontinue L={L} key={leaving.id} group={full} member={leaving} onCancel={() => setLeaving(null)} onDone={async () => { setLeaving(null); toast?.(L('Discontinued; refund recorded as pending', 'விலகல் பதிவானது; திருப்பிச் செலுத்தல் நிலுவையில்')); setExitsKey(k => k + 1); await changed(); }} /></td></tr>}
              </React.Fragment>)}</tbody>
              <tfoot><tr><th /><th className="l">{L('TOTAL', 'மொத்தம்')}</th><th /><th className="l">{memberSheet(group, full.members).foot[4]}</th><th className="num" style={{ whiteSpace: 'nowrap' }}>{paiseINR(memberSheet(group, full.members).foot[5])}</th><th className="num" style={{ whiteSpace: 'nowrap' }}>{memberSheet(group, full.members).foot[6]}</th><th className="num" style={{ whiteSpace: 'nowrap' }}>{paiseINR(memberSheet(group, full.members).foot[7])}</th><th /></tr></tfoot></table></div>
          )}
          {canEdit && isSuperAdmin() && full.members.length > 0 && <SparePlace L={L} group={full} members={full.members} onDone={changed} />}
        </div>
        <Exits L={L} key={exitsKey} group={full} canEdit={canEdit} toast={toast} onChanged={changed} />
        {canEdit && <Fold title={L('Add members', 'உறுப்பினர்களைச் சேர்')} hint={L('type them in', 'டைப் செய்து சேர்க்க')} open={!full.members.length}><AddMembers L={L} group={full} groups={groups} everyone={members} onDone={changed} toast={toast} /></Fold>}
        {canEdit && <Fold title={L('Import from Excel', 'Excel-இல் இருந்து இறக்குமதி')} hint={L('many at once', 'பலரை ஒரே நேரத்தில்')}><ExcelImport L={L} groups={groups} group={full} onDone={changed} toast={toast} /></Fold>}
      </>}
      <Fold title={L('Auctions', 'ஏலங்கள்')} hint={L("record and review this group's auctions", 'இந்த குழுவின் ஏலங்களைப் பதிவு செய்து பார்க்க')}><ChitAuctions L={L} group={group} canEdit={canEdit} toast={toast} /></Fold>
      {canEdit && isSuperAdmin() && <Fold title={L('Group settings', 'குழு அமைப்புகள்')} hint={L('name, value, dates, collection days, late fee', 'பெயர், மதிப்பு, தேதிகள், வசூல் நாட்கள், தாமதக் கட்டணம்')}><GroupForm L={L} group={full || group} key={full ? [full.name, full.number, full.valuePaise, full.startDate, full.months, full.auctionDay, full.collectionDaysInMonth, full.enableLateFee, full.lateFeeType, full.lateFeeValue, full.cutoffDaysAfterAuction, full.groupGraceDays].join('|') : 'x'} onSaved={() => { toast?.(L('Saved', 'சேமிக்கப்பட்டது')); changed(); }} /></Fold>}
    </div>
  );
}

// The rounds of this group: each earlier and later run, linked. A round whose months are over can be followed by the next round (same figures by default, the members
// chosen from this round; new people are added to the new round afterwards). Earlier rounds keep their own members, auctions and payments.
function Rounds({ L, group, canEdit, toast, onMade }) {
  const [open, setOpen] = useState(false), [f, setF] = useState(() => nextRoundForm(group, group.members)), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const rounds = group.rounds || [], can = canEdit && group.status === 'completed' && !group.hasNext, set = k => e => setF(v => ({ ...v, [k]: e.target.value }));
  const tick = id => setF(v => ({ ...v, memberIds: v.memberIds.includes(id) ? v.memberIds.filter(x => x !== id) : [...v.memberIds, id] }));
  if (rounds.length < 2 && !can) return null;
  const save = async e => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try { const g = await api(`/chit/groups/${group.id}/renew`, 'POST', f); toast?.(L(`Round ${g.round} started`, `சுற்று ${g.round} தொடங்கியது`)); await onMade(g); } catch (err) { setError(err.message); }
    setBusy(false);
  };
  return (
    <div className="panel">
      <div className="head"><h3>{L('Rounds', 'சுற்றுகள்')}</h3>{can && !open && <button type="button" className="btn pri" onClick={() => setOpen(true)}>{L('Start next round', 'அடுத்த சுற்றைத் தொடங்கு')}</button>}</div>
      {rounds.length > 1 && <div className="scroll"><table><tbody>{rounds.map(r => <tr key={r.id} style={r.id === group.id ? { background: 'var(--sunk)' } : undefined}>
        <td className="l"><b>{roundT(L, r)}</b>{r.id === group.id ? <span className="sub"> · {L('this one', 'இது')}</span> : null}</td><td className="l">{r.id === group.id ? r.number : <Link to={groupPath(r.id)}>{r.number}</Link>}</td>
        <td className="l">{dateText(r.startDate)} – {dateText(r.endDate)}</td><td>{L(`${r.memberCount} members`, `${r.memberCount} உறுப்பினர்கள்`)}</td><td className="l">{statusT(L, r.status)}</td><td><Link className="btn sm" to={reportPath('group', r.id)}>{L('Payments report', 'வரவு அறிக்கை')}</Link></td></tr>)}</tbody></table></div>}
      {can && !open && <p className="note">{L("This round's months are over. Start the next round to run the group again with the same or different members; this round stays as it is, with its payments.", 'இந்த சுற்றின் மாதங்கள் முடிந்துவிட்டன. அதே அல்லது வேறு உறுப்பினர்களுடன் குழுவை மீண்டும் நடத்த அடுத்த சுற்றைத் தொடங்குங்கள்; இந்த சுற்று அதன் வரவுகளுடன் அப்படியே இருக்கும்.')}</p>}
      {open && <form onSubmit={save}>
        <p className="note">{L(`Round ${(group.round || 1) + 1} of ${group.name}. Its number will be ${group.number.replace(/-R\d+$/, '')}-R${(group.round || 1) + 1}.`, `${group.name} குழுவின் சுற்று ${(group.round || 1) + 1}. இதன் எண் ${group.number.replace(/-R\d+$/, '')}-R${(group.round || 1) + 1}.`)}</p>
        <div className="bid-grid">
          <label>{L('Starting date', 'தொடங்கும் தேதி')}<input type="date" value={f.startDate} min={group.endDate} onChange={set('startDate')} /></label>
          <label>{L('Chit value (₹)', 'சீட்டு மதிப்பு (₹)')}<input inputMode="decimal" value={f.value} onChange={set('value')} /></label>
          <label>{L('Number of months', 'மாதங்களின் எண்ணிக்கை')}<input inputMode="numeric" value={f.months} onChange={set('months')} /></label>
          <label>{L('Auction day of every month', 'ஒவ்வொரு மாதமும் ஏல தேதி')}<input inputMode="numeric" value={f.auctionDay} onChange={set('auctionDay')} /></label>
        </div>
        <p><b>{L('Members who continue', 'தொடரும் உறுப்பினர்கள்')}</b> <span className="sub">{L(`(${f.memberIds.length} of ${group.members.length}) · new people can be added to the new round after it is made`, `(${group.members.length}-இல் ${f.memberIds.length}) · புதிய சுற்று உருவான பின் புதியவர்களைச் சேர்க்கலாம்`)}</span></p>
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn sm" onClick={() => setF(v => ({ ...v, memberIds: group.members.map(m => m.id) }))}>{L('All', 'அனைவரும்')}</button>
          <button type="button" className="btn sm" onClick={() => setF(v => ({ ...v, memberIds: [] }))}>{L('None', 'யாரும் இல்லை')}</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 4, margin: '8px 0' }}>
          {group.members.map(m => <label key={m.id} className="check"><input type="checkbox" checked={f.memberIds.includes(m.id)} onChange={() => tick(m.id)} /> {m.name}</label>)}
        </div>
        {error && <p className="neg" role="alert">{error}</p>}
        <div className="row"><button className="btn pri" disabled={busy || !f.startDate}>{busy ? L('Starting…', 'தொடங்குகிறது…') : L(`Start round ${(group.round || 1) + 1}`, `சுற்று ${(group.round || 1) + 1} தொடங்கு`)}</button><button type="button" className="btn" onClick={() => setOpen(false)}>{L('Cancel', 'ரத்து செய்')}</button></div>
      </form>}
    </div>
  );
}

// A member discontinues: shows what they paid (the refund), the company member who takes their place, and confirms. A winner cannot leave.
function Discontinue({ L, group, member, onCancel, onDone }) {
  const [check, setCheck] = useState(null), [companyId, setCompanyId] = useState(companyGuess(group.members, member.id)), [note, setNote] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [replace, setReplace] = useState(true);   // false: nobody takes the place (only when the group has more members than months)
  // With more members than months the company does not take the place: No replacement is chosen first.
  useEffect(() => { api(`/chit/groups/${group.id}/exits/check?memberId=${encodeURIComponent(member.id)}`).then(r => { setCheck(r); setReplace(!r.canLeaveWithoutReplacement); }).catch(e => setError(e.message)); }, [group.id, member.id]);
  // The company's members (marked "Is company") first, from any group: one need not be in this group to take the place, so no extra place of its own is made.
  // Then the other members of this group, as before.
  const [coList, setCoList] = useState([]);
  useEffect(() => { api('/chit/members').then(r => { const cos = r.members.filter(m => m.isCompany); setCoList(cos); if (cos.length) setCompanyId(id => id || cos[0].id); }).catch(() => setCoList([])); }, []);
  const inGroup = new Set(group.members.map(m => m.id));
  const companies = [...coList.map(m => ({ id: m.id, name: `${m.name} · ${L('company', 'நிறுவனம்')}${inGroup.has(m.id) ? '' : ' · ' + L('not in this group: no extra place', 'இந்த குழுவில் இல்லை')}` })),
    ...group.members.filter(m => m.id !== member.id && m.kind !== 'seat' && !m.isCompany && !coList.some(c => c.id === m.id))];
  const go = async () => {
    setBusy(true); setError('');
    try { await api(`/chit/groups/${group.id}/exits`, 'POST', replace ? { memberId: member.id, companyId, note } : { memberId: member.id, replace: false, note }); await onDone(); } catch (e) { setError(e.message); }
    setBusy(false);
  };
  return (
    <div className="panel" style={{ margin: '10px 0', background: 'var(--sunk)' }}>
      <b>{L(`Discontinue ${member.name}`, `${member.name} விலகல்`)}</b>
      {!check ? <p className="note">{error || L('Checking…', 'சரிபார்க்கிறது…')}</p> : !check.canLeave ? <><p className="neg">{check.reason}.</p><button type="button" className="btn" onClick={onCancel}>{L('Close', 'மூடு')}</button></> : <>
        {check.canLeaveWithoutReplacement && <div className="row" role="radiogroup" aria-label={L('Who takes the place', 'இடத்தை யார் ஏற்பது')} style={{ gap: 18, margin: '6px 0', flexWrap: 'wrap' }}>
          <label className="check"><input type="radio" name="exit-replace" checked={!replace} onChange={() => setReplace(false)} /> <b>{L('No replacement', 'மாற்று இல்லை')}</b></label>
          <label className="check"><input type="radio" name="exit-replace" checked={replace} onChange={() => setReplace(true)} /> {L('A company member takes the place', 'நிறுவன உறுப்பினர் இடத்தை ஏற்கிறார்')}</label></div>}
        {replace ? <>
        <p className="note">{L(<>{member.name} has paid <b>{paiseINR(check.paidPaise)}</b> in this group. That full amount is refunded to them (recorded as pending until you mark it paid). What they paid passes to a company seat that takes their place: the company pays the remaining months, and the seat can win one auction.</>, <>{member.name} இந்த குழுவில் <b>{paiseINR(check.paidPaise)}</b> செலுத்தியுள்ளார். அந்த முழுத் தொகையும் அவருக்குத் திருப்பித் தரப்படும் (நீங்கள் செலுத்தியதாகக் குறிக்கும் வரை நிலுவையாகப் பதிவாகும்). அவர் செலுத்தியது அவர் இடத்தை ஏற்கும் நிறுவன இடத்துக்குச் செல்லும்: மீதமுள்ள மாதங்களை நிறுவனம் செலுத்தும், அந்த இடம் ஒரு ஏலத்தில் வெற்றி பெறலாம்.</>)}</p>
          <div className="bid-grid">
            <label>{L('Company member who takes the place', 'இடத்தை ஏற்கும் நிறுவன உறுப்பினர்')}<SearchSelect L={L} value={companyId} onChange={setCompanyId} emptyLabel={L('Choose…', 'தேர்ந்தெடுங்கள்…')} options={companies.map(m => ({ value: m.id, label: m.name }))} /></label>
            <label>{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={note} maxLength="200" onChange={e => setNote(e.target.value)} placeholder={L('For example: moving away', 'உதாரணம்: வேறு ஊருக்கு மாறுகிறார்')} /></label>
          </div>
          {!companies.length && <p className="note">{L('Add the company as a member of this group first.', 'முதலில் நிறுவனத்தை இந்த குழுவின் உறுப்பினராகச் சேருங்கள்.')}</p>}
        </> : <>
          <p className="note">{L(<>{member.name} has paid <b>{paiseINR(check.paidPaise)}</b> in this group. That full amount is refunded to them (recorded as pending until you mark it paid). Nobody takes the place: the group has {check.members} members for {check.months} months, so the place just goes and {member.name} is no longer collected from.</>,
            <>{member.name} இந்த குழுவில் <b>{paiseINR(check.paidPaise)}</b> செலுத்தியுள்ளார். முழுத் தொகையும் திருப்பித் தரப்படும் (செலுத்தியதாகக் குறிக்கும் வரை நிலுவை). யாரும் இடத்தை ஏற்கவில்லை: குழுவில் {check.months} மாதங்களுக்கு {check.members} உறுப்பினர்கள், எனவே இந்த இடம் நீங்கும்.</>)}</p>
          <label>{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={note} maxLength="200" onChange={e => setNote(e.target.value)} placeholder={L('For example: moving away', 'உதாரணம்: வேறு ஊருக்கு மாறுகிறார்')} /></label>
        </>}
        {error && <p className="neg" role="alert">{error}</p>}
        <div className="row"><button type="button" className="btn pri" disabled={busy || (replace && !companyId)} onClick={go}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L(`Discontinue · refund ${paiseINR(check.paidPaise)}`, `விலகல் · திருப்பிச் செலுத்தல் ${paiseINR(check.paidPaise)}`)}</button><button type="button" className="btn" onClick={onCancel}>{L('Cancel', 'ரத்து செய்')}</button></div>
      </>}
    </div>
  );
}

// Who has discontinued, with each refund: pending (mark paid with the date and how), paid, or undone.
function Exits({ L, group, canEdit, toast, onChanged }) {
  const [list, setList] = useState(null), [act, setAct] = useState(null), [f, setF] = useState({ mode: 'cash', date: localToday(), reason: '' }), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const load = useCallback(() => api(`/chit/groups/${group.id}/exits`).then(r => setList(r.exits)).catch(e => setError(e.message)), [group.id]);
  useEffect(() => { load(); }, [load]);
  if (!list || !list.length) return error ? <div className="alert">{error}</div> : null;
  const run = async (path, body, said) => { setBusy(true); setError(''); try { await api(path, 'POST', body); toast?.(said); setAct(null); await load(); await onChanged(); } catch (e) { setError(e.message); } setBusy(false); };
  const pending = list.filter(x => x.status === 'held' && x.refundStatus === 'pending');
  return (
    <div className="panel">
      <div className="head"><h3>{L('Discontinued members & refunds', 'விலகிய உறுப்பினர்கள் & திருப்பிச் செலுத்தல்')}</h3><ExportBar L={L} make={() => ({ title: `${group.name} · discontinued & refunds`, subtitle: group.number,
        columns: [{ label: 'Member' }, { label: 'Left on' }, { label: 'Refund', money: true }, { label: 'Status' }, { label: 'Place taken by' }, { label: 'Note' }],
        rows: list.map(x => [x.memberName, dateText(x.date), x.refundPaise, refundText(x), x.seatId ? x.companyName : 'No replacement', x.note || '']) })} /></div>
      {pending.length > 0 && <p className="note">{L(<>Refunds pending: <b>{paiseINR(pending.reduce((t, x) => t + x.refundPaise, 0))}</b> to {pending.length} member{pending.length === 1 ? '' : 's'}.</>, <>திருப்பிச் செலுத்த நிலுவை: {pending.length} உறுப்பினருக்கு <b>{paiseINR(pending.reduce((t, x) => t + x.refundPaise, 0))}</b>.</>)}</p>}
      {error && <p className="neg" role="alert">{error}</p>}
      <div className="scroll"><table><thead><tr><th className="l">{L('Member · place taken by', 'உறுப்பினர் · இடம் ஏற்றவர்')}</th><th className="l">{L('Left on', 'விலகிய தேதி')}</th><th>{L('Refund', 'திருப்பிச் செலுத்தல்')}</th><th className="l">{L('Status', 'நிலை')}</th><th /></tr></thead>
        <tbody>{list.map(x => <React.Fragment key={x.id}><tr style={x.status === 'reversed' ? { opacity: 0.55 } : undefined}>
          <td className="l" style={{ whiteSpace: 'normal' }}><b>{x.memberName}</b>{x.note ? <span className="sub"> · {x.note}</span> : null}<br /><span className="sub">{x.seatId ? `→ ${x.companyName}` : L('No replacement', 'மாற்று இல்லை')}</span></td><td className="l">{dateText(x.date)}</td><td>{paiseINR(x.refundPaise)}</td>
          <td className={'l ' + (x.status === 'held' && x.refundStatus === 'pending' ? 'neg' : x.refundStatus === 'paid' ? 'pos' : 'sub')}>{refundT(L, x)}{x.status === 'reversed' && x.reverseReason ? ` · ${x.reverseReason}` : ''}</td>
          <td>{canEdit && x.status === 'held' && x.refundStatus === 'pending' && <span className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
            <button type="button" className="btn sm pri" onClick={() => { setAct({ id: x.id, what: 'pay' }); setF(v => ({ ...v, date: localToday() })); }}>{L('Mark refund paid', 'செலுத்தியதாகக் குறி')}</button>
            {isSuperAdmin() && <button type="button" className="btn sm" onClick={() => { setAct({ id: x.id, what: 'undo' }); setF(v => ({ ...v, reason: '' })); }}>{L('Undo', 'திரும்பப் பெறு')}</button>}</span>}</td></tr>
          {act && act.id === x.id && <tr><td colSpan="5" className="l" style={{ background: 'var(--sunk)' }}>
            {act.what === 'pay' ? <div className="row" style={{ alignItems: 'end' }}>
              <label>{L('Paid by', 'செலுத்திய முறை')}<select value={f.mode} onChange={e => setF(v => ({ ...v, mode: e.target.value }))}>{['cash', 'upi', 'bank'].map(m => <option key={m} value={m}>{modeT(L, m)}</option>)}</select></label>
              <label>{L('Date', 'தேதி')}<input type="date" value={f.date} max={localToday()} onChange={e => setF(v => ({ ...v, date: e.target.value }))} /></label>
              <button type="button" className="btn pri" disabled={busy} onClick={() => run(`/chit/exits/${x.id}/refund`, { mode: f.mode, date: f.date }, L('Refund marked paid', 'திருப்பிச் செலுத்தியதாகக் குறிக்கப்பட்டது'))}>{L(`Refund ${paiseINR(x.refundPaise)} paid`, `${paiseINR(x.refundPaise)} திருப்பிச் செலுத்தியது`)}</button>
              <button type="button" className="btn" onClick={() => setAct(null)}>{L('Cancel', 'ரத்து செய்')}</button></div>
            : <div className="row" style={{ alignItems: 'end' }}>
              <label>{L('Why undo? (5+ letters)', 'ஏன் திரும்பப் பெறுகிறீர்கள்? (5+ எழுத்துகள்)')}<input value={f.reason} onChange={e => setF(v => ({ ...v, reason: e.target.value }))} /></label>
              <button type="button" className="btn" disabled={busy || f.reason.trim().length < 5} onClick={() => run(`/chit/exits/${x.id}/reverse`, { reason: f.reason.trim() }, L(`${x.memberName} is back in the group`, `${x.memberName} மீண்டும் குழுவில் உள்ளார்`))}>{L(`Undo · put ${x.memberName} back`, `திரும்பப் பெறு · ${x.memberName}-ஐ மீண்டும் சேர்`)}</button>
              <button type="button" className="btn" onClick={() => setAct(null)}>{L('Cancel', 'ரத்து செய்')}</button></div>}
          </td></tr>}</React.Fragment>)}</tbody></table></div>
    </div>
  );
}

function RemoveButton({ L, group, member, onDone, onError }) {
  const [sure, setSure] = useState(false), [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { await api(`/chit/groups/${group.id}/members/${member.id}/remove`, 'POST', {}); await onDone(); } catch (e) { onError(e.message); } setBusy(false); setSure(false); };
  return sure ? <span><button type="button" className="btn sm" disabled={busy} onClick={go}>{L(`Remove from ${group.name}?`, `${group.name}-இல் இருந்து நீக்கவா?`)}</button> <button type="button" className="btn sm" onClick={() => setSure(false)}>{L('No', 'வேண்டாம்')}</button></span>
    : <button type="button" className="btn sm" onClick={() => setSure(true)}>{L('Remove', 'நீக்கு')}</button>;
}

// New members: a name and a phone in separate boxes; + adds another row. Someone already on the list is not added twice: they can be assigned instead.
function AddMembers({ L, group, groups, everyone, onDone, toast }) {
  const [into, setInto] = useState('');   // on the Members tab: a group to add them to as well (optional)
  const [rows, setRows] = useState([blankRow()]), [busy, setBusy] = useState(false), [said, setSaid] = useState(''), [dups, setDups] = useState([]), [pick, setPick] = useState(''), [pickPlan, setPickPlan] = useState('monthly');
  const plan = rowsToAdd(rows), set = (i, k) => e => setRows(rs => rs.map((r, j) => (j === i ? { ...r, [k]: e.target.value } : r)));
  const available = group ? notInGroup(everyone, group.id) : [], target = group ? group.id : into;
  const save = async e => {
    e.preventDefault();
    if (plan.problem || busy) return;
    setBusy(true); setSaid(''); setDups([]);
    const results = [];
    for (const r of plan.rows) {
      try { await api(group ? `/chit/groups/${group.id}/members` : '/chit/members', 'POST', { ...memberBody(r), ...(target ? { paymentPlan: r.paymentPlan || 'monthly' } : {}), ...(!group && into ? { groupId: into } : {}) }); results.push({ ok: true, i: r.i }); }
      catch (err) { results.push({ ok: false, i: r.i, error: err.message, exists: err.data && err.data.code === 'member_exists' ? err.data.existing : null }); }
    }
    setSaid(savedText(results)); setDups(results.filter(r => r.exists).map(r => r.exists));
    const keep = results.filter(r => !r.ok && !r.exists).map(r => r.i);   // rows that failed stay for correcting; saved ones and ones already on the list go
    setRows(rs => { const k = rs.filter((_, i) => keep.includes(i)); return k.length ? k : [blankRow()]; });
    if (results.some(r => r.ok)) { toast?.(L('Members added', 'உறுப்பினர்கள் சேர்க்கப்பட்டனர்')); await onDone(); }
    setBusy(false);
  };
  const assign = async id => { try { await api(`/chit/groups/${target}/members`, 'POST', { memberId: id, paymentPlan: pickPlan }); setPick(''); setPickPlan('monthly'); setDups(d => d.filter(x => x.id !== id)); toast?.(L('Assigned', 'குழுவில் சேர்க்கப்பட்டது')); await onDone(); } catch (err) { setSaid(err.message); } };
  return (
    <div className="panel">
      <h3>{L('Add members', 'உறுப்பினர்களைச் சேர்')}</h3>
      {!group && <p className="note">{L('Add people to the list here; assigning them to groups can be done now or later.', 'இங்கே பட்டியலில் ஆட்களைச் சேருங்கள்; குழுக்களில் சேர்ப்பதை இப்போதோ பின்னரோ செய்யலாம்.')}</p>}
      <form onSubmit={save}>
        {rows.map((r, i) => <div key={i} className="bid-grid" style={{ alignItems: 'end' }}>
          <label>{L('Name', 'பெயர்')}<input value={r.name} maxLength="80" onChange={set(i, 'name')} /></label>
          <label>{L('Phone number', 'தொலைபேசி எண்')}<input inputMode="tel" value={r.phone} maxLength="20" onChange={set(i, 'phone')} placeholder={L('10 digits', '10 இலக்கங்கள்')} /></label>
          {target && !r.isCompany && <label>{L('Payment plan', 'செலுத்தும் முறை')}<PlanSelect L={L} value={r.paymentPlan || 'monthly'} onChange={v => setRows(rs => rs.map((x, j) => (j === i ? { ...x, paymentPlan: v } : x)))} /></label>}
          <label className="check" title={L('The company\'s own member: it may win any number of auctions, even in one month', 'நிறுவனத்தின் சொந்த உறுப்பினர்: எத்தனை ஏலங்களிலும் வெல்லலாம், ஒரே மாதத்திலும்')}><input type="checkbox" checked={!!r.isCompany} onChange={e => { const v = e.target.checked; setRows(rs => rs.map((x, j) => (j === i ? { ...x, isCompany: v } : x))); }} /> {L('Is company?', 'நிறுவனமா?')}</label>
          {rows.length > 1 && <button type="button" className="btn sm" aria-label={L(`Remove row ${i + 1}`, `வரிசை ${i + 1} நீக்கு`)} onClick={() => setRows(rs => rs.filter((_, j) => j !== i))}>×</button>}
        </div>)}
        <div className="row">
          <button type="button" className="btn" aria-label={L('Add another member', 'மற்றொரு உறுப்பினரைச் சேர்')} title={L('Add another member', 'மற்றொரு உறுப்பினரைச் சேர்')} onClick={() => setRows(rs => [...rs, blankRow()])}>{L('+ Another person', '+ மற்றொருவர்')}</button>
          <button className="btn pri" disabled={!!plan.problem || busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save members', 'உறுப்பினர்களைச் சேமி')}</button>
        </div>
        {!group && groups.length > 0 && <label>{L('Also add them to a group (optional)', 'குழுவிலும் சேர் (விருப்பம்)')}<SearchSelect L={L} value={into} onChange={setInto} emptyLabel={L('Not now', 'இப்போது வேண்டாம்')} options={sortedGroups(groups).map(g => ({ value: g.id, label: `${g.name} · ${g.number}` }))} /></label>}
        {plan.problem && rows.some(r => r.name || r.phone) && <p className="note">{plan.problem}</p>}
      </form>
      {said && <p className="note" role="status">{said}</p>}
      {dups.map(d => <p key={d.id} className="note">{L(`${d.name} (${phoneText(d.phone)}) is already on the list.`, `${d.name} (${phoneText(d.phone)}) ஏற்கனவே பட்டியலில் உள்ளார்.`)}{target && <> <button type="button" className="btn sm" onClick={() => assign(d.id)}>{L(`Assign to ${group ? group.name : (groups.find(g => g.id === into) || {}).name}`, `${group ? group.name : (groups.find(g => g.id === into) || {}).name}-இல் சேர்`)}</button></>}</p>)}
      {available.length > 0 && <div className="row">
        <label>{L('Assign someone already on the list', 'பட்டியலில் உள்ளவரை குழுவில் சேர்')}<SearchSelect L={L} value={pick} onChange={setPick} emptyLabel={L('Choose…', 'தேர்ந்தெடுங்கள்…')} placeholder={L('Type a name or number', 'பெயர் அல்லது எண்ணை டைப் செய்யுங்கள்')} options={available.map(m => ({ value: m.id, label: `${m.name} · ${phoneText(m.phone)}` }))} /></label>
        <label>{L('Payment plan', 'செலுத்தும் முறை')}<PlanSelect L={L} value={pickPlan} onChange={setPickPlan} /></label>
        <button type="button" className="btn" disabled={!pick} onClick={() => assign(pick)}>{L('Assign', 'குழுவில் சேர்')}</button>
      </div>}
    </div>
  );
}

// Everyone on the list: change a name or number, and assign a person to another group.
function MembersView({ L, groups, members, canEdit, reload, toast }) {
  const [editing, setEditing] = useState(''), [row, setRow] = useState(blankRow()), [error, setError] = useState(''), [pick, setPick] = useState({});
  const [q, setQ] = useState(''), shown = members.filter(m => matchMember(m, q));
  const startEdit = m => { setEditing(m.id); setRow({ name: m.name, phone: m.phone, isCompany: !!m.isCompany }); setError(''); };
  const saveEdit = async () => { try { await api(`/chit/members/${editing}`, 'PUT', memberBody(row)); setEditing(''); toast?.(L('Saved', 'சேமிக்கப்பட்டது')); await reload(); } catch (e) { setError(e.message); } };
  // "Is company?": the Chit admin marks or unmarks a member as the company's own member (left out of the members' dues and Pending; may win any number of auctions).
  const setCompany = async (m, on) => { setError(''); try { await api(`/chit/members/${m.id}/company`, 'POST', { isCompany: on }); toast?.(on ? L(`${m.name} marked as the company`, `${m.name} நிறுவனமாகக் குறிக்கப்பட்டது`) : L(`${m.name} is no longer the company`, `${m.name} நிறுவனம் அல்ல`)); await reload(); } catch (e) { setError(e.message); } };
  const assign = async m => { try { await api(`/chit/groups/${pick[m.id]}/members`, 'POST', { memberId: m.id }); setPick(p => ({ ...p, [m.id]: '' })); toast?.(L('Assigned', 'குழுவில் சேர்க்கப்பட்டது')); setError(''); await reload(); } catch (e) { setError(e.message); } };
  const [adding, setAdding] = useState(members.length ? '' : 'add');
  const add = canEdit && adding && <div className="panel"><div className="head"><h3>{adding === 'add' ? L('Add members', 'உறுப்பினர்களைச் சேர்') : L('Import from Excel', 'Excel-இல் இருந்து இறக்குமதி')}</h3><button type="button" className="btn sm" onClick={() => setAdding('')}>{L('Close', 'மூடு')}</button></div>
    {adding === 'add' ? <AddMembers L={L} groups={groups} everyone={members} onDone={reload} toast={toast} /> : <ExcelImport L={L} groups={groups} onDone={reload} toast={toast} />}</div>;
  if (!members.length) return <div className="grid" style={{ gap: 14 }}>{add}<div className="panel"><p className="note">{L('No members yet. Add the first one above.', 'இன்னும் உறுப்பினர்கள் இல்லை. மேலே முதல் உறுப்பினரைச் சேருங்கள்.')}</p></div></div>;
  return (
    <div className="grid" style={{ gap: 14 }}>{add}
    <div className="panel">
      <div className="head"><h3>{L('Everyone', 'அனைவரும்')} ({members.length})</h3><span className="row">{canEdit && <><button type="button" className={'btn sm' + (adding === 'add' ? ' pri' : '')} onClick={() => setAdding('add')}>{L('+ Add members', '+ உறுப்பினர் சேர்')}</button><button type="button" className={'btn sm' + (adding === 'import' ? ' pri' : '')} onClick={() => setAdding('import')}>{L('Import from Excel', 'Excel இறக்குமதி')}</button></>}<ExportBar L={L} make={() => ({ title: 'Chit members', subtitle: `${members.length} people`, columns: [{ label: 'Name' }, { label: 'Phone' }, { label: 'Groups' }],
        rows: shown.map(m => [m.name + (m.isCompany ? ' (company)' : ''), phoneText(m.phone), (m.groups || []).map(g => g.name).join(', ')]) })} /></span></div>
      <div className="row" style={{ margin: '6px 0' }}><input type="search" aria-label={L('Search members', 'உறுப்பினர்களைத் தேடு')} value={q} onChange={e => setQ(e.target.value)} placeholder={L('Search by name or phone number', 'பெயர் அல்லது தொலைபேசி எண்ணால் தேடு')} style={{ maxWidth: 340 }} />
        {q && <span className="sub">{L(`${shown.length} of ${members.length}`, `${members.length}-இல் ${shown.length}`)}</span>}</div>
      {error && <p className="neg" role="alert">{error}</p>}
      {q && !shown.length ? <p className="note">{L(`No member matches “${q}”.`, `“${q}” உடன் எந்த உறுப்பினரும் பொருந்தவில்லை.`)}</p> : <div className="scroll"><table className="stack"><thead><tr><th className="l">{L('Name', 'பெயர்')}</th><th className="l">{L('Phone', 'தொலைபேசி')}</th><th className="l">{L('Groups', 'குழுக்கள்')}</th>{canEdit && <th className="l">{L('Assign to another group', 'மற்றொரு குழுவில் சேர்')}</th>}<th /></tr></thead>
        <tbody>{shown.map(m => {
          const free = groupsToAssign(groups, m);
          return <tr key={m.id}>
            {editing === m.id
              ? <><td className="l"><input value={row.name} maxLength="80" onChange={e => setRow(r => ({ ...r, name: e.target.value }))} /><label className="check" style={{ marginTop: 6 }}><input type="checkbox" checked={!!row.isCompany} onChange={e => { const v = e.target.checked; setRow(r => ({ ...r, isCompany: v })); }} /> {L('Is company?', 'நிறுவனமா?')}</label></td><td className="l"><input inputMode="tel" value={row.phone} maxLength="20" onChange={e => setRow(r => ({ ...r, phone: e.target.value }))} /></td></>
              : <><td className="l"><Link to={reportPath('member', m.id)} title={L('Payments report', 'வரவு அறிக்கை')}>{m.name}</Link>{m.isCompany && <> <span className="tag">{L('Company', 'நிறுவனம்')}</span></>}
                {canEdit && m.kind !== 'seat' && <label className="check" style={{ marginTop: 4, fontSize: 13 }} title={L('The company\'s own member: not in the members\' dues or Pending; may win any number of auctions', 'நிறுவனத்தின் சொந்த உறுப்பினர்: நிலுவையில் இல்லை')}><input type="checkbox" checked={!!m.isCompany} onChange={e => setCompany(m, e.target.checked)} /> {L('Is company?', 'நிறுவனமா?')}</label>}</td><td className="l">{phoneText(m.phone)}</td></>}
            <td className="l">{inGroupsT(L, m)}</td>
            {canEdit && <td className="l">{free.length > 0 && <><SearchSelect L={L} ariaLabel={L(`Assign ${m.name}`, `${m.name}-ஐ குழுவில் சேர்`)} value={pick[m.id] || ''} onChange={v => setPick(p => ({ ...p, [m.id]: v }))} emptyLabel={L('Choose group…', 'குழுவைத் தேர்ந்தெடுங்கள்…')} options={free.map(g => ({ value: g.id, label: g.name }))} /> <button type="button" className="btn sm" disabled={!pick[m.id]} onClick={() => assign(m)}>{L('Assign', 'குழுவில் சேர்')}</button></>}</td>}
            <td>{canEdit && isSuperAdmin() && (editing === m.id ? <><button type="button" className="btn sm" disabled={!!rowProblem(row)} onClick={saveEdit}>{L('Save', 'சேமி')}</button> <button type="button" className="btn sm" onClick={() => setEditing('')}>{L('Cancel', 'ரத்து செய்')}</button></> : <button type="button" className="btn sm" onClick={() => startEdit(m)}>{L('Edit', 'திருத்து')}</button>)}</td>
          </tr>;
        })}</tbody></table></div>}
    </div>
    </div>
  );
}


const importLabel = (L, st) => ({ new: L('New', 'புதியது'), duplicate: L('Skipped', 'தவிர்க்கப்பட்டது'), error: L('Problem', 'சிக்கல்') })[st];
// Members from an Excel (.xlsx) or CSV file with a Name and a Phone column: the server checks every row first (nothing is saved), then Import adds the new ones. Someone
// already on the list, or the same number twice in the file, is skipped; one row with a problem stops the import until the file is corrected. Optionally into a group.
function ExcelImport({ L, groups, group, onDone, toast }) {
  const [rows, setRows] = useState(null), [excelRows, setExcelRows] = useState([]), [file, setFile] = useState(''), [into, setInto] = useState(group ? group.id : ''), [check, setCheck] = useState(null), [done, setDone] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const body = (list, g) => ({ rows: list, ...(g ? { groupId: g } : {}) });
  const runCheck = async (list, g) => { setBusy(true); setError(''); try { setCheck(await api('/chit/members/import/check', 'POST', body(list, g))); } catch (e) { setCheck(null); setError(e.message); } setBusy(false); };
  const choose = async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    setRows(null); setCheck(null); setDone(null); setError(''); setFile(f.name);
    try {
      let table;
      if (/\.xlsx$/i.test(f.name)) { const { readSheet } = await import('read-excel-file/browser'); table = await readSheet(f); }
      else if (/\.csv$/i.test(f.name) || f.type === 'text/csv') table = parseCsv(await f.text());
      else { setError(L('Choose an Excel .xlsx file (or .csv). An older .xls file: open it in Excel and save it as .xlsx.', 'Excel .xlsx கோப்பை (அல்லது .csv) தேர்ந்தெடுங்கள். பழைய .xls கோப்பு என்றால்: Excel-இல் திறந்து .xlsx ஆக சேமியுங்கள்.')); return; }
      const r = memberRowsFromTable(table);
      if (r.error) { setError(r.error); return; }
      setRows(r.rows); setExcelRows(r.excelRows); await runCheck(r.rows, into);
    } catch (err) { setError(L('Could not read the file: ', 'கோப்பைப் படிக்க முடியவில்லை: ') + err.message); }
  };
  const run = async () => {
    setBusy(true); setError('');
    try { const r = await api('/chit/members/import', 'POST', body(rows, into)); setDone(r); setCheck(null); setRows(null); toast?.(L(`${r.summary.new} member${r.summary.new === 1 ? '' : 's'} imported`, `${r.summary.new} உறுப்பினர் இறக்குமதி ஆனார்கள்`)); await onDone(); }
    catch (e) { setError(e.message); }
    setBusy(false);
  };
  const template = async () => { const { default: writeExcelFile } = await import('write-excel-file/browser'); await writeExcelFile(templateSheet(), { sheet: 'Members', columns: [{ width: 28 }, { width: 16 }] }).toFile('chit-members-template.xlsx'); };
  const s = check && check.summary, shown = (done || check), can = s && !s.errors && (s.new > 0 || s.assigned > 0) && !busy;
  return (
    <div className="panel">
      <h3>{L('Import from Excel', 'Excel-இல் இருந்து இறக்குமதி')}</h3>
      <p className="note">{L(<>An Excel file with a <b>Name</b> column and a <b>Phone</b> column (the first row is the headings). Every row is checked before anything is saved: a number already on the list, or repeated in the file, is skipped.</>, <><b>Name</b> மற்றும் <b>Phone</b> நெடுவரிசைகள் உள்ள Excel கோப்பு (முதல் வரிசை தலைப்புகள்). எதையும் சேமிக்கும் முன் ஒவ்வொரு வரிசையும் சரிபார்க்கப்படும்: ஏற்கனவே பட்டியலில் உள்ள அல்லது கோப்பில் மீண்டும் வந்த எண் தவிர்க்கப்படும்.</>)} <button type="button" className="btn sm" onClick={() => template().catch(e => setError(e.message))}>{L('Download a blank sheet', 'வெற்று தாளைப் பதிவிறக்கு')}</button></p>
      <div className="bid-grid" style={{ alignItems: 'end' }}>
        <label>{L('Excel file', 'Excel கோப்பு')}<input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={choose} /></label>
        {!group && groups.length > 0 && <label>{L('Also add them to a group (optional)', 'குழுவிலும் சேர் (விருப்பம்)')}<SearchSelect L={L} value={into} onChange={v => { setInto(v); if (rows) runCheck(rows, v); }} emptyLabel={L('Not now', 'இப்போது வேண்டாம்')} options={sortedGroups(groups).map(g => ({ value: g.id, label: `${g.name} · ${g.number}` }))} /></label>}
      </div>
      {error && <p className="neg" role="alert">{error}</p>}
      {busy && !s && <p className="note">{L('Checking…', 'சரிபார்க்கிறது…')}</p>}
      {s && <p role="status"><b>{file}</b>: {importLineT(L, s)}{s.assigned > 0 && L(` · ${s.assigned} will be added to ${check.group.name}`, ` · ${s.assigned} பேர் ${check.group.name}-இல் சேர்க்கப்படுவார்கள்`)}</p>}
      {s && s.errors > 0 && <p className="neg">{L('Correct the rows marked Problem in the file and choose it again. Nothing has been saved.', 'கோப்பில் “சிக்கல்” எனக் குறித்த வரிசைகளைத் திருத்தி மீண்டும் தேர்ந்தெடுங்கள். எதுவும் சேமிக்கப்படவில்லை.')}</p>}
      {done && <p className="pos" role="status">{L(`Imported: ${done.summary.new} new member${done.summary.new === 1 ? '' : 's'}${done.summary.duplicates ? `, ${done.summary.duplicates} skipped` : ''}${done.group ? `, ${done.summary.assigned} added to ${done.group.name}` : ''}.`, `இறக்குமதி ஆனது: ${done.summary.new} புதிய உறுப்பினர்${done.summary.duplicates ? `, ${done.summary.duplicates} தவிர்க்கப்பட்டனர்` : ''}${done.group ? `, ${done.group.name}-இல் ${done.summary.assigned} பேர் சேர்க்கப்பட்டனர்` : ''}.`)}</p>}
      {shown && <div className="scroll" style={{ maxHeight: 280, overflowY: 'auto' }}><table><thead><tr><th>{L('Row', 'வரிசை')}</th><th className="l">{L('Name', 'பெயர்')}</th><th className="l">{L('Phone', 'தொலைபேசி')}</th><th className="l">{L('Result', 'முடிவு')}</th></tr></thead>
        <tbody>{shown.report.map(r => <tr key={r.row}><td>{excelRows[r.row - 1] || r.row}</td><td className="l">{r.name}</td><td className="l">{r.phone}</td>
          <td className="l"><span className={r.status === 'error' ? 'neg' : r.status === 'new' ? 'pos' : 'sub'}>{done && r.status === 'new' ? L('Added', 'சேர்க்கப்பட்டது') : importLabel(L, r.status)}</span>{r.messages.length > 0 && ' · ' + r.messages.join(', ')}</td></tr>)}</tbody></table></div>}
      {s && <div className="row"><button type="button" className="btn pri" disabled={!can} onClick={run}>{busy ? L('Importing…', 'இறக்குமதி ஆகிறது…') : s.new > 0 ? L(`Import ${s.new} new member${s.new === 1 ? '' : 's'}`, `${s.new} புதிய உறுப்பினரை இறக்குமதி செய்`) : L(`Add ${s.assigned} to ${check.group ? check.group.name : 'the group'}`, `${s.assigned} பேரை ${check.group ? check.group.name : 'குழுவில்'}${check.group ? '-இல்' : ''} சேர்`)}</button><button type="button" className="btn" onClick={() => { setCheck(null); setRows(null); setFile(''); }}>{L('Cancel', 'ரத்து செய்')}</button></div>}
    </div>
  );
}
