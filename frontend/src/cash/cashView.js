// Cash Management (Actual cash in hand): labels and the Print / PDF / Excel tables of its screens, from GET /cash/day, /cash/transactions, /cash/history,
// /cash/monthly and /cash/schemes. Money in paise. The physical cash is worked out by the server from confirmed cash only; nothing here adds to it.
import { dateText } from '../chit/chitBook.js';
import { paiseINR as money } from '../chit/shared.js';

export const CASH_VIEW = ['cashview', 'cashentry', 'cashcount', 'cashapprove', 'cashcorrect'];

export const KINDS = [
  ['received', 'Cash received', 'ரொக்கம் பெறப்பட்டது'],
  ['paid', 'Cash paid out', 'ரொக்கம் வழங்கப்பட்டது'],
  ['expense', 'Cash expense', 'ரொக்கச் செலவு'],
  ['to_bank', 'Cash deposited in the bank', 'வங்கியில் செலுத்திய ரொக்கம்'],
  ['from_bank', 'Cash withdrawn from the bank', 'வங்கியிலிருந்து எடுத்த ரொக்கம்']
];
// The two balances after a cash ↔ bank transfer: one goes down by what the other goes up, so together they stay the same.
export const afterTransfer = (b, kind, paise) => { const p = kind === 'to_bank' ? paise : -paise; return { cashPaise: b.cashPaise - p, accountPaise: b.accountPaise + p }; };
export const kindText = (k, L = en => en) => { const x = KINDS.find(r => r[0] === k); return x ? L(x[1], x[2]) : k === 'verify' ? L('Mode verified', 'முறை சரிபார்க்கப்பட்டது') : k; };
export const MODE_TEXT = { cash: ['Cash', 'ரொக்கம்'], upi: ['UPI', 'UPI'], bank: ['Bank', 'வங்கி'], unknown: ['Not known', 'தெரியவில்லை'], none: ['No money', 'பணமில்லை'] };
export const modeText = (m, L = en => en) => { const x = MODE_TEXT[m] || [m, m]; return L(x[0], x[1]); };
export const STATUS_TEXT = { open: ['Not counted', 'எண்ணப்படவில்லை'], counted: ['Counted · waiting for approval', 'எண்ணப்பட்டது · ஒப்புதலுக்காக'], verified: ['Approved', 'ஒப்புதல் பெற்றது'], reopened: ['Reopened · count again', 'மீண்டும் திறக்கப்பட்டது · மீண்டும் எண்ணவும்'] };
export const statusText = (s, L = en => en) => { const x = STATUS_TEXT[s] || [s, s]; return L(x[0], x[1]); };

// The surplus or shortage of a count: + surplus, − shortage, 0 tallies, null not counted.
export function differenceText(p, L = en => en) {
  if (p == null) return { text: L('Not counted yet', 'இன்னும் எண்ணவில்லை'), tone: '' };
  if (p === 0) return { text: L('Tallies', 'சரியாக உள்ளது'), tone: 'pos' };
  return p > 0 ? { text: L(`Surplus ${money(p)}`, `அதிகம் ${money(p)}`), tone: 'pos' } : { text: L(`Shortage ${money(-p)}`, `பற்றாக்குறை ${money(-p)}`), tone: 'neg' };
}

// The nine figures of the dashboard, in order, from a day's row (GET /cash/day row).
export function dashboardFigures(row) {
  if (!row) return [];
  return [
    ['Opening physical cash', 'தொடக்க ரொக்க இருப்பு', row.openingPaise],
    ['Actual cash collections today', 'இன்றைய உண்மையான ரொக்க வசூல்', row.collectionsPaise],
    ['Other actual cash receipts today', 'இன்றைய பிற ரொக்க வரவுகள்', row.otherReceiptsPaise],
    ['Actual cash payouts today', 'இன்றைய உண்மையான ரொக்க வழங்கல்', row.payoutsPaise],
    ['Cash expenses today', 'இன்றைய ரொக்கச் செலவுகள்', row.expensesPaise],
    ['Other actual cash payments today', 'இன்றைய பிற ரொக்கச் செலுத்தல்கள்', row.otherPaymentsPaise],
    ['Expected closing physical cash', 'எதிர்பார்க்கப்படும் இறுதி ரொக்கம்', row.expectedPaise],
    ['Actual physical cash counted', 'எண்ணிய உண்மையான ரொக்கம்', row.countedPaise],
    ['Cash surplus or shortage', 'ரொக்க அதிகம் / பற்றாக்குறை', row.differencePaise]
  ];
}

const sub = (a, b) => (a === b ? dateText(a) : `${dateText(a)} to ${dateText(b)}`);

export function historyTable(r) {
  return {
    title: 'Cash reconciliation history', subtitle: sub(r.from, r.to),
    columns: [{ label: 'Date' }, { label: 'Opening cash', money: true }, { label: 'Cash receipts', money: true }, { label: 'Cash payments', money: true }, { label: 'Expected closing', money: true },
      { label: 'Cash counted', money: true }, { label: 'Difference', money: true }, { label: 'Status' }, { label: 'Counted by' }, { label: 'Approved by' }, { label: 'Remarks' }],
    rows: r.rows.map(x => [dateText(x.date), x.openingPaise, x.receiptsPaise, x.paymentsPaise, x.expectedPaise, x.countedPaise == null ? '' : x.countedPaise, x.differencePaise == null ? '' : x.differencePaise,
      STATUS_TEXT[x.status] ? STATUS_TEXT[x.status][0] : x.status, x.countedBy, x.approvedBy, [x.remarks, x.reason].filter(Boolean).join(' · ')])
  };
}

export function monthlyTable(r) {
  return {
    title: 'Cash in hand by month', subtitle: sub(r.from, r.to),
    columns: [{ label: 'Month' }, { label: 'Opening cash', money: true }, { label: 'Cash receipts', money: true }, { label: 'Cash payments', money: true }, { label: 'of which expenses', money: true },
      { label: 'Expected closing', money: true }, { label: 'Counted closing', money: true }, { label: 'Surplus / shortage', money: true }, { label: 'Days approved', num: true }],
    rows: r.months.map(m => [m.month, m.openingPaise, m.receiptsPaise, m.paymentsPaise, m.expensesPaise, m.expectedPaise, m.countedPaise == null ? '' : m.countedPaise, m.differencePaise, `${m.verifiedDays} / ${m.days}`])
  };
}

export function movesTable(r) {
  return {
    title: 'Daily cash transactions', subtitle: sub(r.from, r.to),
    columns: [{ label: 'Date' }, { label: 'What' }, { label: 'Scheme' }, { label: 'Member / payee' }, { label: 'Reference' }, { label: 'Mode' }, { label: 'In', money: true }, { label: 'Out', money: true }, { label: 'Counted in cash' }],
    rows: r.moves.map(m => [dateText(m.date) + (m.time ? ' ' + m.time : ''), m.what, m.groupName, m.memberName, m.ref, MODE_TEXT[m.mode] ? MODE_TEXT[m.mode][0] : m.mode, m.dir === 'in' ? m.amountPaise : '', m.dir === 'out' ? m.amountPaise : '',
      m.counts ? 'Yes' : m.toVerify ? 'To verify' : m.pending ? 'Waiting for approval' : 'No (' + (MODE_TEXT[m.mode] ? MODE_TEXT[m.mode][0] : m.mode) + ')'])
  };
}

export function schemesTable(r) {
  return {
    title: 'Cash by chit scheme', subtitle: `${dateText(r.date)} · owed amounts are information only, never cash in hand`,
    columns: [{ label: 'Scheme' }, { label: 'Cash collected today', money: true }, { label: 'Cash collected this chit month', money: true }, { label: 'Cash paid out today', money: true }, { label: 'Cash paid out this chit month', money: true },
      { label: 'Unpaid member dues', money: true }, { label: 'Pending payouts (to members)', money: true }, { label: 'Company auction amount', money: true }, { label: 'Company auction given out / lent', money: true }, { label: 'Company auction received back', money: true }, { label: 'Company auction pending (to recover)', money: true }, { label: 'Company auction still with the company', money: true }, { label: 'Refunds pending (left + excess members)', money: true }],
    rows: r.rows.map(s => [`${s.groupName} · ${s.number}${s.monthFrom ? ` (chit month from ${dateText(s.monthFrom)})` : ''}`, s.collectedTodayPaise, s.collectedMonthPaise, s.paidOutTodayPaise, s.paidOutMonthPaise, s.unpaidDuesPaise, s.pendingPayoutsPaise, s.companyPrizePaise || 0, s.companyGivenPaise || 0, s.companyReceivedPaise, s.companyPendingPaise, s.companyWithCompanyPaise || 0, s.otherLiabilitiesPaise]),
    foot: ['Total', ...['collectedTodayPaise', 'collectedMonthPaise', 'paidOutTodayPaise', 'paidOutMonthPaise', 'unpaidDuesPaise', 'pendingPayoutsPaise', 'companyPrizePaise', 'companyGivenPaise', 'companyReceivedPaise', 'companyPendingPaise', 'companyWithCompanyPaise', 'otherLiabilitiesPaise'].map(k => r.rows.reduce((t, s) => t + (s[k] || 0), 0))]
  };
}

// The consolidated summary of a period (GET /cash/summary): the nine figures in order. With a chit scheme chosen, figures 2–6 are that scheme's; the opening, the
// expected available cash, the count and the difference stay company-wide (cash is kept for the company, not per scheme). The commission is shown as retained: it is
// already inside the collections (what was collected and not paid out), so it is never added to the cash again.
export function summaryFigures(s) {
  if (!s || !s.company) return [];
  const c = s.categories, k = s.company;
  return [
    ['opening', 'Opening Cash Balance', 'தொடக்க ரொக்க இருப்பு', k.openingPaise],
    ['collections', 'Total Chit Collections Received', 'மொத்த சீட்டு வசூல் (ரொக்கம்)', c.collectionsPaise],
    ['commission', 'Commission Earned or Retained', 'கமிஷன் (வசூலுக்குள் உள்ளது)', s.commission.commissionPaise],
    ['otherIn', 'Other Actual Cash Receipts', 'பிற உண்மையான ரொக்க வரவு', c.otherReceiptsPaise],
    ['payouts', 'Total Payouts Actually Paid', 'உண்மையில் வழங்கிய மொத்தம் (ரொக்கம்)', c.payoutsPaise],
    ['otherOut', 'Other Cash Expenses and Payments', 'பிற ரொக்கச் செலவுகள் & செலுத்தல்கள்', c.expensesAndOtherPaise],
    ['expected', 'Expected Available Cash Balance', 'எதிர்பார்க்கும் கையிருப்பு ரொக்கம்', k.expectedPaise],
    ['counted', 'Actual Cash Counted', 'எண்ணிய உண்மையான ரொக்கம்', k.countedPaise],
    ['difference', 'Cash Surplus or Shortage', 'ரொக்க அதிகம் / பற்றாக்குறை', k.differencePaise]
  ];
}

export function summaryTable(s, schemeName = '') {
  const f = summaryFigures(s);
  return {
    title: 'Actual cash in hand · summary', subtitle: `${sub(s.from, s.to)}${schemeName ? ' · scheme ' + schemeName + ' (balance company-wide)' : ''} · commission is inside the collections, not added`,
    columns: [{ label: 'Figure' }, { label: 'Amount', money: true }],
    rows: [...f.map(([, en, , p]) => [en, p == null ? '' : p]), ['', ''], ['Breakdown by source', ''],
      ...s.breakdown.map(l => [`${l.dir === 'in' ? 'In' : 'Out'} · ${l.label} (${l.records}) · cash`, l.cashPaise]),
      ...(s.commission.held ? [['', ''], [`Owner's commission up to ${dateText(s.commission.held.to)}`, ''], ['Commission earned (all auctions so far)', s.commission.held.earnedPaise],
        ['Taken out by the owner', s.commission.held.takenPaise], ['Commission held in the cash', s.commission.held.balancePaise],
        ...(s.company.chitMoneyPaise != null ? [["Rest of the cash: the chits' money", s.company.chitMoneyPaise]] : [])] : []),
      ['', ''], ['Not physical cash', ''], ['UPI received', s.nonCash.upiInPaise], ['UPI paid', s.nonCash.upiOutPaise], ['Bank received', s.nonCash.bankInPaise], ['Bank paid', s.nonCash.bankOutPaise], ['Cash deposited in the bank', s.nonCash.toBankPaise], ['Cash withdrawn from the bank', s.nonCash.fromBankPaise], ['Net in the account (UPI + bank)', s.nonCash.accountNetPaise],
      ['Settled without money (payouts kept, dues deducted)', s.nonCash.noMoneyPaise], ['To verify (mode not known)', s.nonCash.toVerifyPaise], ['Waiting for approval', s.nonCash.pendingPaise]]
  };
}

// The printed Dues & advance report (GET /cash/schemes-report): every scheme, each member's collection (paid towards the months due) in green, advance (paid for
// later months, kept apart) in yellow and dues (unpaid of the months due) in red, with each scheme's and the overall totals. Answers the page's HTML for printPage.
const escH = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const DUES_REPORT_STYLE = `.legend{display:flex;gap:10px;margin:8px 0 4px;font-size:12px}.chip{padding:3px 10px;border-radius:999px;font-weight:700}
.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:10px 0 6px}.card{border-radius:10px;padding:10px 12px;border:1px solid}.card span{display:block;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.03em}.card b{font-size:20px}
.cg{background:#DCFCE7;color:#15803D;border-color:#BBF7D0}.cy{background:#FEF3C7;color:#B45309;border-color:#FDE68A}.cr{background:#FEE2E2;color:#B91C1C;border-color:#FECACA}th.cg,th.cy,th.cr{text-align:right}
.sch{margin-top:18px;break-inside:auto}.sch h3{margin:0;padding:8px 12px;background:#0F172A;color:#fff;border-radius:8px 8px 0 0;font-size:15px;display:flex;justify-content:space-between;gap:10px}.sch h3 small{font-weight:400;opacity:.85}
.sch table{margin-top:0}td.cg,td.cy,td.cr{font-weight:700;text-align:right;white-space:nowrap}tbody tr td.cg,tfoot tr td.cg{background:#DCFCE7}tbody tr td.cy,tfoot tr td.cy{background:#FEF3C7}tbody tr td.cr,tfoot tr td.cr{background:#FEE2E2}tr.owes td:first-child{box-shadow:inset 4px 0 0 #B91C1C}td.m{font-size:11px;color:#64748B}td.z{color:#94A3B8;font-weight:400}`;
export function duesReportHtml(r, L = en => en, rows = null, commission = null) {
  const m = p => money(p || 0), cell = (cls, p) => `<td class="${p ? cls : 'z'}">${m(p)}</td>`;
  const card = (cls, label, p) => `<div class="card ${cls}"><span>${escH(label)}</span><b>${m(p)}</b></div>`;
  const t = r.totals, head = `<div class="legend"><span class="chip cg">${escH(L('Collection', 'வசூல்'))}</span><span class="chip cy">${escH(L('Advance', 'முன்பணம்'))}</span><span class="chip cr">${escH(L('Dues', 'நிலுவை'))}</span></div>
<div class="cards">${card('cg', L('Collection (towards months due)', 'வசூல் (தவணைக்கு)'), t.collectedPaise)}${card('cy', L('Advance (later months)', 'முன்பணம்'), t.advancePaise)}${card('cr', L(`Dues (${t.membersUnpaid} members)`, `நிலுவை (${t.membersUnpaid})`), t.unpaidPaise)}</div>
<div class="sub">${escH(L('Collection: paid towards the months whose auction is recorded, up to the day. Advance: paid for later months, kept apart (not taken off the dues). Dues: what is unpaid of those months. Outstanding amounts, not cash in hand.', 'வசூல்: ஏலம் பதிந்த மாதங்களுக்குச் செலுத்தியது. முன்பணம்: பின் மாதங்களுக்கு. நிலுவை: செலுத்தாதது.'))}</div>`;
  const schemes = r.schemes.map(s => `<div class="sch"><h3><span>${escH(s.groupName)} · ${escH(s.number)} · ${m(s.valuePaise)}</span><small>${escH(L(`${s.monthsDue} of ${s.months} months due · ${s.members.length} members · ${s.membersUnpaid} with dues`, `${s.months} இல் ${s.monthsDue} மாதங்கள் · ${s.members.length} உறுப்பினர் · ${s.membersUnpaid} நிலுவை`))}</small></h3>
<table><thead><tr><th class="c">#</th><th>${escH(L('Member', 'உறுப்பினர்'))}</th><th class="r">${escH(L('Due so far', 'இதுவரை தவணை'))}</th><th class="cg">${escH(L('Collection', 'வசூல்'))}</th><th class="cy">${escH(L('Advance', 'முன்பணம்'))}</th><th class="cr">${escH(L('Dues', 'நிலுவை'))}</th><th>${escH(L('Unpaid months', 'நிலுவை மாதங்கள்'))}</th></tr></thead>
<tbody>${s.members.map((x, i) => `<tr${x.unpaidPaise ? ' class="owes"' : ''}><td class="c">${i + 1}</td><td><b>${escH(x.name)}</b>${x.kind === 'seat' ? ' <span class="sub">(company seat)</span>' : ''}</td><td class="r n">${m(x.dueSoFarPaise)}</td>${cell('cg', x.collectedPaise)}${cell('cy', x.advancePaise)}${cell('cr', x.unpaidPaise)}<td class="m">${escH((x.unpaidMonths || []).map(u => `M${u.month}${u.date ? ' ' + dateText(u.date) : ''} ${m(u.unpaidPaise)}`).join(' · '))}</td></tr>`).join('')}</tbody>
<tfoot><tr><td></td><td>${escH(L('Total', 'மொத்தம்'))}</td><td class="r n">${m(s.dueSoFarPaise)}</td><td class="cg">${m(s.collectedPaise)}</td><td class="cy">${m(s.advancePaise)}</td><td class="cr">${m(s.unpaidPaise)}</td><td></td></tr></tfoot></table></div>`).join('');
  return `<style>${DUES_REPORT_STYLE}${rows ? SUMMARY_STYLE : ''}${commission ? COMMISSION_STYLE : ''}</style><h1>${escH(L('Chit dues & advance report', 'சீட்டு நிலுவை & முன்பண அறிக்கை'))}</h1><div class="sub">${escH(L(`As of ${dateText(r.date)} · ${r.schemes.length} scheme(s)`, `${dateText(r.date)} நிலவரம் · ${r.schemes.length} திட்டங்கள்`))}</div>${head}${rows ? schemesSummaryHtml(rows, L) : ''}${commission ? commissionHtml(commission, L) : ''}${rows ? `<h2 style="margin-top:14px">${escH(L('Members of each scheme', 'ஒவ்வொரு திட்டத்தின் உறுப்பினர்கள்'))}</h2>` : ''}${schemes || `<p class="sub">${escH(L('No scheme with members on this day.', 'இந்த நாளில் திட்டம் இல்லை.'))}</p>`}`;
}

// The summary under By chit scheme: the totals of every scheme on the day, grouped as money that actually moved in cash, what is owed to the company, what the company
// owes, the company auctions and the net outstanding position, with the schemes needing attention. From GET /cash/schemes rows; outstanding amounts are never cash in hand.
export function schemesSummary(rows = []) {
  const t = k => rows.reduce((s, x) => s + (x[k] || 0), 0), n = k => rows.filter(x => (x[k] || 0) > 0).length;
  const cash = { collectedTodayPaise: t('collectedTodayPaise'), collectedMonthPaise: t('collectedMonthPaise'), paidOutTodayPaise: t('paidOutTodayPaise'), paidOutMonthPaise: t('paidOutMonthPaise') };
  cash.netTodayPaise = cash.collectedTodayPaise - cash.paidOutTodayPaise; cash.netMonthPaise = cash.collectedMonthPaise - cash.paidOutMonthPaise;
  const toCollect = { duesPaise: t('unpaidDuesPaise'), membersUnpaid: t('membersUnpaid'), schemesWithDues: n('unpaidDuesPaise'), companyPendingPaise: t('companyPendingPaise'), advancePaise: t('advancePaise') };
  toCollect.totalPaise = toCollect.duesPaise + toCollect.companyPendingPaise;
  const toPay = { payoutsPaise: t('pendingPayoutsPaise'), winners: t('payoutsPending'), schemesWithPayouts: n('pendingPayoutsPaise'), refundsPaise: t('otherLiabilitiesPaise'),
    refundsLeftPaise: t('refundsExitsPaise'), refundsExcessPaise: t('refundsExcessPaise') };
  toPay.totalPaise = toPay.payoutsPaise + toPay.refundsPaise;
  const company = { auctions: t('companyAuctions'), amountPaise: t('companyPrizePaise'), givenPaise: t('companyGivenPaise'), receivedPaise: t('companyReceivedPaise'), pendingPaise: t('companyPendingPaise'), withCompanyPaise: t('companyWithCompanyPaise') };
  const top = (k, count = 5) => rows.filter(x => (x[k] || 0) > 0).sort((a, b) => b[k] - a[k]).slice(0, count).map(x => ({ groupId: x.groupId, groupName: x.groupName, number: x.number, amountPaise: x[k], members: k === 'unpaidDuesPaise' ? x.membersUnpaid : x.payoutsPending }));
  return { schemes: rows.length, cash, toCollect, toPay, company, netOutstandingPaise: toCollect.totalPaise - toPay.totalPaise, topDues: top('unpaidDuesPaise'), topPayouts: top('pendingPayoutsPaise') };
}

export function schemesSummaryTable(r) {
  const s = schemesSummary(r.rows), row = (a, p) => [a, p];
  return {
    title: 'Summary of all chit schemes', subtitle: `As of ${dateText(r.date)} · ${s.schemes} schemes · outstanding amounts are not cash in hand`,
    columns: [{ label: 'Figure' }, { label: 'Amount', money: true }],
    rows: [['Cash actually moved (cash only)', ''], row('Collected today', s.cash.collectedTodayPaise), row('Collected this chit month (each scheme from the day after its last auction)', s.cash.collectedMonthPaise), row('Paid out today', s.cash.paidOutTodayPaise),
      row('Paid out this chit month', s.cash.paidOutMonthPaise), row('Net cash this chit month (collected − paid out)', s.cash.netMonthPaise),
      ['', ''], ['To collect (owed to the company)', ''], row(`Unpaid member dues (${s.toCollect.membersUnpaid} members, ${s.toCollect.schemesWithDues} schemes)`, s.toCollect.duesPaise),
      row('Company auction money to recover', s.toCollect.companyPendingPaise), row('Total to collect', s.toCollect.totalPaise), row('Members\' advances held (for later months, apart)', s.toCollect.advancePaise),
      ['', ''], ['To pay (owed by the company)', ''], row(`Pending payouts to members (${s.toPay.winners} winners, ${s.toPay.schemesWithPayouts} schemes)`, s.toPay.payoutsPaise),
      row('Refunds to members who left', s.toPay.refundsLeftPaise), row('To pay back to excess members', s.toPay.refundsExcessPaise), row('Total to pay', s.toPay.totalPaise),
      ['', ''], [`Company auctions (${s.company.auctions})`, ''], row('Company auction amount', s.company.amountPaise), row('Given out / lent', s.company.givenPaise), row('Received back', s.company.receivedPaise),
      row('Pending (to recover)', s.company.pendingPaise), row('Still with the company', s.company.withCompanyPaise),
      ['', ''], row('Net outstanding (to collect − to pay)', s.netOutstandingPaise),
      ['', ''], ['Schemes with the most dues', ''], ...s.topDues.map(x => row(`${x.groupName} · ${x.number} (${x.members} members)`, x.amountPaise)),
      ...(s.topPayouts.length ? [['', ''], ['Schemes with the most payouts pending', ''], ...s.topPayouts.map(x => row(`${x.groupName} · ${x.number} (${x.members} winners)`, x.amountPaise))] : [])]
  };
}

// The summary of all schemes (schemesSummary), as a block of the printed dues & advance report: four coloured boxes, the net outstanding position and the schemes
// needing attention. rows: GET /cash/schemes rows of the same day.
export const SUMMARY_STYLE = `.sumgrid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin:12px 0}.sbox{border:1px solid #CBD5E1;border-radius:10px;padding:8px 10px;break-inside:avoid}
.sbox h4{margin:0 0 6px;font-size:13px}.sbox table{margin-top:0;border:0;font-size:12px}.sbox td{border:0;border-bottom:1px solid #F1F5F9;padding:4px 6px}.sbox td.a{text-align:right;white-space:nowrap}.sbox tr.t td{font-weight:700;border-top:2px solid #0F172A}
.sbox .nt{font-size:11px;color:#64748B}.net{border-radius:10px;padding:8px 12px;margin:4px 0 10px;font-size:13px;break-inside:avoid}.sb-cash{border-top:4px solid #0F5132}.sb-col{border-top:4px solid #B91C1C}.sb-pay{border-top:4px solid #D97706}.sb-co{border-top:4px solid #1D4ED8}`;
export function schemesSummaryHtml(rows = [], L = en => en) {
  const s = schemesSummary(rows), m = p => money(p || 0), many = (k, one, more) => `${k} ${k === 1 ? one : more}`;
  const tr = (label, p, { note = '', total = false, cls = '' } = {}) => `<tr${total ? ' class="t"' : ''}><td>${escH(label)}${note ? `<div class="nt">${escH(note)}</div>` : ''}</td><td class="a ${cls}">${m(p)}</td></tr>`;
  const box = (cls, title, body) => `<div class="sbox ${cls}"><h4>${escH(title)}</h4><table><tbody>${body}</tbody></table></div>`;
  const top = (list, unit) => list.map(x => tr(`${x.groupName} · ${x.number}`, x.amountPaise, { note: many(x.members, unit, unit + 's') })).join('');
  return `<h2 style="margin-top:14px">${escH(L(`Summary of all ${s.schemes} schemes`, `அனைத்து ${s.schemes} திட்டங்களின் சுருக்கம்`))}</h2><div class="sumgrid">
${box('sb-cash', L('Cash actually moved (cash only)', 'உண்மையில் நகர்ந்த ரொக்கம்'), tr(L('Collected today', 'இன்று வசூல்'), s.cash.collectedTodayPaise) + tr(L('Paid out today', 'இன்று வழங்கல்'), s.cash.paidOutTodayPaise)
  + tr(L('Collected this chit month', 'இந்தச் சீட்டு மாத வசூல்'), s.cash.collectedMonthPaise, { note: L('each scheme from the day after its last auction', 'கடைசி ஏலத்தின் மறுநாள் முதல்') }) + tr(L('Paid out this chit month', 'இந்தச் சீட்டு மாத வழங்கல்'), s.cash.paidOutMonthPaise) + tr(L('Net cash this chit month', 'இந்தச் சீட்டு மாத நிகர ரொக்கம்'), s.cash.netMonthPaise, { total: true, note: L('collected − paid out, in cash', 'வசூல் − வழங்கல்') }))}
${box('sb-col', L('To collect (owed to the company)', 'வசூலிக்க வேண்டியது'), tr(L('Unpaid member dues', 'செலுத்தப்படாத நிலுவை'), s.toCollect.duesPaise, { note: `${many(s.toCollect.membersUnpaid, 'member', 'members')} in ${many(s.toCollect.schemesWithDues, 'scheme', 'schemes')}` })
  + tr(L('Company auction money to recover', 'நிறுவன ஏலம் வர வேண்டியது'), s.toCollect.companyPendingPaise) + tr(L('Total to collect', 'மொத்தம் வசூலிக்க'), s.toCollect.totalPaise, { total: true })
  + tr(L("Members' advances held", 'உறுப்பினர் முன்பணம்'), s.toCollect.advancePaise, { note: L('for later months; kept apart, not taken off the dues', 'பின் மாதங்களுக்கு; தனியாக') }))}
${box('sb-pay', L('To pay (owed by the company)', 'கொடுக்க வேண்டியது'), tr(L('Pending payouts to members', 'உறுப்பினர்களுக்கு வழங்க வேண்டியது'), s.toPay.payoutsPaise, { note: `${many(s.toPay.winners, 'winner', 'winners')} in ${many(s.toPay.schemesWithPayouts, 'scheme', 'schemes')}` })
  + tr(L('Refunds to members who left', 'விலகியோருக்கு'), s.toPay.refundsLeftPaise) + tr(L('To pay back to excess members', 'கூடுதல் உறுப்பினர்களுக்கு'), s.toPay.refundsExcessPaise) + tr(L('Total to pay', 'மொத்தம் கொடுக்க'), s.toPay.totalPaise, { total: true }))}
${box('sb-co', L(`Company auctions (${s.company.auctions})`, `நிறுவன ஏலங்கள் (${s.company.auctions})`), tr(L('Company auction amount', 'நிறுவன ஏலத் தொகை'), s.company.amountPaise) + tr(L('Given out / lent', 'கொடுத்தது'), s.company.givenPaise)
  + tr(L('Received back', 'திரும்பப் பெற்றது'), s.company.receivedPaise) + tr(L('Pending (to recover)', 'வர வேண்டியது'), s.company.pendingPaise) + tr(L('Still with the company', 'நிறுவனத்திடம்'), s.company.withCompanyPaise, { total: true }))}
</div><div class="net ${s.netOutstandingPaise >= 0 ? 'cg' : 'cr'}"><b>${escH(L('Net outstanding position', 'நிகர நிலுவை நிலை'))}: ${m(s.netOutstandingPaise)}</b> = ${escH(L('to collect', 'வசூலிக்க'))} ${m(s.toCollect.totalPaise)} − ${escH(L('to pay', 'கொடுக்க'))} ${m(s.toPay.totalPaise)}. ${escH(L('Accounting amounts only, not cash in hand.', 'கணக்குத் தொகைகள் மட்டும், கையிருப்பு அல்ல.'))}</div>
${s.topDues.length || s.topPayouts.length ? `<div class="sumgrid">${s.topDues.length ? box('sb-col', L('Schemes with the most dues', 'அதிக நிலுவை உள்ள திட்டங்கள்'), top(s.topDues, 'member')) : ''}${s.topPayouts.length ? box('sb-pay', L('Schemes with the most payouts pending', 'அதிக வழங்கல் நிலுவை'), top(s.topPayouts, 'winner')) : ''}</div>` : ''}`;
}

// Commission by scheme (GET /cash/commission): Print / PDF / Excel.
export function commissionTable(r) {
  const k = ['earnedPaise', 'stillToComePaise', 'fullTermPaise', 'takenOutPaise', 'heldPaise', 'excessCollectedPaise', 'profitSoFarPaise'];
  return {
    title: "Owner's commission by scheme", subtitle: `As of ${dateText(r.date)} · already inside the cash, not added to it`,
    columns: [{ label: 'Scheme' }, { label: 'Months auctioned' }, { label: 'Per auction', money: true }, { label: 'Earned so far', money: true }, { label: 'Still to come', money: true }, { label: 'Full term', money: true },
      { label: 'Taken out by owner', money: true }, { label: 'Held in cash', money: true }, { label: "Extra members' money", money: true }, { label: 'Profit so far', money: true }],
    rows: r.rows.map(x => [`${x.groupName} · ${x.number}`, `${x.monthsAuctioned} of ${x.months}`, x.perAuctionPaise, ...k.map(f => x[f])]),
    foot: ['Total', '', '', ...k.map(f => r.totals[f])]
  };
}

// The owner's commission by scheme (GET /cash/commission) as a block of the printed dues & advance report: the totals, one row per scheme with a progress bar,
// and each scheme's auctions month by month with the running commission. Already inside the cash: shown, never added to it.
export const COMMISSION_STYLE = `.cm-bar{height:7px;border-radius:4px;background:#F1F5F9;overflow:hidden;min-width:70px}.cm-bar i{display:block;height:100%;background:#0F5132}
.cm-cards{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:8px 0}.cm-cards .card b{font-size:16px}.lad{font-size:11px;color:#334155;line-height:1.6}.lad b{color:#15803D}.lad .co{background:#FEF3C7;border-radius:4px;padding:0 3px}`;
export function commissionHtml(c, L = en => en) {
  if (!c || !c.rows) return '';
  const m = p => money(p || 0), T = c.totals, pct = x => (x.fullTermPaise ? Math.min(100, Math.round(x.earnedPaise * 100 / x.fullTermPaise)) : 0);
  const card = (cls, label, p) => `<div class="card ${cls}"><span>${escH(label)}</span><b>${m(p)}</b></div>`;
  const rows = c.rows.map(x => `<tr><td><b>${escH(x.groupName)}</b> <span class="sub">· ${escH(x.number)} · ${m(x.valuePaise)}</span></td><td class="c n">${x.monthsAuctioned}/${x.months}</td><td class="r n">${m(x.perAuctionPaise)}<div class="sub">${x.ratePct}%</div></td>
<td class="cg">${m(x.earnedPaise)}</td><td><div class="cm-bar"><i style="width:${pct(x)}%"></i></div><div class="sub">${pct(x)}%</div></td><td class="r n">${m(x.stillToComePaise)}</td><td class="r n">${m(x.fullTermPaise)}</td>
<td class="r n">${m(x.takenOutPaise)}</td><td class="r n"><b>${m(x.heldPaise)}</b></td><td class="r n">${m(x.excessCollectedPaise)}</td><td class="cg">${m(x.profitSoFarPaise)}</td></tr>
${x.ladder.length ? `<tr><td colspan="11" class="lad">${x.ladder.map(a => `<span${a.company ? ' class="co"' : ''}>M${a.month} ${escH(a.winnerName)}${a.company ? ' (company)' : ''}: <b>${m(a.commissionPaise)}</b></span>`).join(' · ')}${x.remainingMonths ? ` · <span class="sub">${x.remainingMonths} month(s) to come × ${m(x.perAuctionPaise)}</span>` : ''}</td></tr>` : ''}`).join('');
  return `<h2 style="margin-top:16px">${escH(L("Owner's commission by scheme", 'திட்டம் வாரியாக உரிமையாளர் கமிஷன்'))}</h2>
<div class="sub">${escH(L("The commission of every auction recorded, and what is still to come for the months not auctioned (at the last auction's commission, or 3% of the chit value before the first). The extra members' money is profit too. Already inside the cash, not added to it.", 'பதிந்த ஒவ்வொரு ஏலத்தின் கமிஷனும், இனி வர வேண்டியதும். ரொக்கத்துக்குள் ஏற்கனவே உள்ளது.'))}</div>
<div class="cm-cards">${card('cg', L('Commission earned so far', 'இதுவரை கமிஷன்'), T.earnedPaise)}${card('cy', L('Still to come', 'இனி வர வேண்டியது'), T.stillToComePaise)}${card('cg', L('Held in the cash', 'ரொக்கத்தில்'), T.heldAllPaise)}${card('cg', L('Profit so far', 'இதுவரை லாபம்'), T.profitSoFarPaise)}</div>
<div class="sub">${escH(L(`Full term ${m(T.fullTermPaise)} · taken out by the owner ${m(T.takenOutPaise + (T.takenOutNoSchemePaise || 0))} · extra members' money ${m(T.excessCollectedPaise)}`, `முழு காலம் ${m(T.fullTermPaise)} · எடுத்தது ${m(T.takenOutPaise + (T.takenOutNoSchemePaise || 0))} · கூடுதல் ${m(T.excessCollectedPaise)}`))}</div>
<table><thead><tr><th>${escH(L('Scheme', 'திட்டம்'))}</th><th class="c">${escH(L('Months', 'மாதம்'))}</th><th class="r">${escH(L('Per auction', 'ஒரு ஏலம்'))}</th><th class="cg">${escH(L('Earned', 'இதுவரை'))}</th><th>${escH(L('Progress', 'முன்னேற்றம்'))}</th><th class="r">${escH(L('To come', 'இனி'))}</th><th class="r">${escH(L('Full term', 'முழு காலம்'))}</th><th class="r">${escH(L('Taken out', 'எடுத்தது'))}</th><th class="r">${escH(L('Held', 'ரொக்கத்தில்'))}</th><th class="r">${escH(L('Extra members', 'கூடுதல்'))}</th><th class="cg">${escH(L('Profit', 'லாபம்'))}</th></tr></thead>
<tbody>${rows}</tbody><tfoot><tr><td>${escH(L('Total', 'மொத்தம்'))}</td><td></td><td></td><td class="cg">${m(T.earnedPaise)}</td><td></td><td class="r n">${m(T.stillToComePaise)}</td><td class="r n">${m(T.fullTermPaise)}</td><td class="r n">${m(T.takenOutPaise)}</td><td class="r n">${m(T.heldPaise)}</td><td class="r n">${m(T.excessCollectedPaise)}</td><td class="cg">${m(T.profitSoFarPaise)}</td></tr></tfoot></table>`;
}
