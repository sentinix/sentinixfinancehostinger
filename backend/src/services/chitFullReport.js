// Chit → Full report: the daily paper report as one sheet for a day (Reports → Full report). Pure (no database). It reuses the existing calculations and adds none of
// its own rules for dues, dividends or excess:
//   - collections, the day's chain for each group: the month auctioned that day (or, on a day with no auction, the month being collected = the last month whose auction date has come, with no payout):
//       total collection (with the excess members' share) − dues (what members still owe for it) = remaining; remaining − the payout for that day = balance.
//       When the balance is short, the group's excess payments (what earlier months collected above their own payouts, less refunds paid) cover it first, then the
//       common company fund (services/chitDues.js groupLedger for the shares; only actual receipts count as money);
//   - excess: members beyond the group's number of months (services/chitReport.js excessByMonth): their share of each finalized month and how much of it is in;
//   - shortage after auction: each auction's payout funded the same way, in month order: the money collected for its own month first (shared by that month's auctions
//     in the order they were held), then the group's excess payments, then the company fund. Eligible = what the group itself has for it; shortage = what the company
//     fund has to cover. What was paid out above the eligible part came from the company fund; what is still to pay above it is unfunded;
//   - company auctions: services/chitCompany.js, as of the day (lent, recovered, interest, outstanding, realized gain / loss), kept apart from the shortage and payout;
//   - the common company fund: the cash book (services/chitReport.js cashBook) for the day, with what is reserved for obligations already owed (winners still to be
//     paid, refunds pending, money held with members, advances for months not final) and the rest, eligible to use.
// Every list is cut at the day, so any earlier day can be printed again. Nothing here creates or changes a record.
'use strict';
const { groupLedger, STATUS } = require('./chitDues');
const { excessByMonth, cashBook, payoutCashPaise, refundCashPaise, officeCash } = require('./chitReport');
const { companyReport } = require('./chitCompany');
const { walletBalance } = require('./chitMemberPay');

const COLLECTED = ['payment', 'advance'];
const sum = (list, k) => list.reduce((t, x) => t + (typeof k === 'function' ? k(x) : x[k] || 0), 0);
const held = list => list.filter(x => x.status === 'held');
// What members have paid towards a month's share (each member counted up to their share, so money paid above it is not counted twice): total collection − dues.
const remainingOf = (l, month) => sum(l.members, r => { const c = r.months[month - 1]; return c ? Math.min(Math.max(0, c.paidPaise), c.duePaise) : 0; });

// Splits one auction's payout into the group's own money and the company fund. available: what is left of the group's money (before this auction).
function fundAuction(a, available, payouts) {
  const required = a.netPayablePaise, eligible = Math.max(0, Math.min(required, available)), shortage = Math.max(0, required - eligible);
  const mine = held(payouts).filter(p => p.auctionId === a.id).sort((x, y) => x.date.localeCompare(y.date));
  let fromGroup = eligible;
  const allocations = mine.map(p => {
    const group = Math.min(p.amountPaise, fromGroup); fromGroup -= group;
    return { payoutId: p.id, date: p.date, mode: p.mode || '', deductionPaise: p.deductionPaise || 0, amountPaise: p.amountPaise, fromGroupPaise: group, fromCompanyPaise: p.amountPaise - group };
  });
  const paid = sum(mine, 'amountPaise'), funded = sum(allocations, 'fromCompanyPaise');
  return { payoutRequiredPaise: required, eligiblePaise: eligible, shortagePaise: shortage, paidOutPaise: paid, fundedPaise: funded,
    unfundedPaise: Math.max(0, shortage - funded), stillToPayPaise: Math.max(0, required - paid), allocations };
}

// groups: [{ group (shaped), members: [{ id, name, phone }], auctions, payments, payouts, exits, wallets }]; companyAuctions: as services/chitCompanyStore.companyAuctions;
// companyEntries: every company entry; book: { payments, deposits, payouts, exits, companyEntries } for the cash book; date: 'YYYY-MM-DD'.
function fullReport({ groups, companyAuctions = [], companyEntries = [], book, wallets = [], date }) {
  const upTo = list => list.filter(x => (x.date || x.refundDate || '') <= date);
  const collections = [], excess = [], shortages = [], summary = [];
  let reservedWinners = 0, reservedRefunds = 0, reservedAdvances = 0;
  for (const { group: g, members, auctions, payments, payouts, exits, paybacks } of groups) {
    const a = upTo(auctions), pays = upTo(payments), outs = upTo(payouts), xs = exits.filter(x => x.status === 'held'), pbs = upTo(paybacks || []);
    const l = groupLedger({ group: g, members: members.map(m => ({ ...m, inGroup: true })), auctions: a, payments: pays, today: date });
    // The overall summary, like the paper sheet: what members owe for every month up to the day (overall collection), what is still unpaid (due), what was paid
    // towards it (cash in hand = overall collection − due), paid ahead (advance), and the payouts to winners so far; grand total = cash in hand − payouts − what
    // the members ticked as excess paid (still to pay them). Two more figures beside it: what the members ticked as excess have paid for the months auctioned, and this month's collection. Their sum is the cash as the office counts it.
    const T = l.totals, paidOut = sum(held(outs).filter(p => p.mode !== 'company'), 'amountPaise');   // kept by the company: no money out
    // The month being collected: the first whose auction is not entered yet (its payout is next). The excess members' total counts the months auctioned only.
    const cur = l.months.find(m => !m.isDue), { excessPaidPaise: owed, monthCollectionPaise } = officeCash(l, g.excessMemberIds, pays, date, cur && cur.month, pbs), paidBack = held(pbs).reduce((t, p) => t + p.amountPaise, 0);   // paid back to the excess members: out of the cash in hand, and off what is still owed them
    summary.push({ groupId: g.id, groupName: g.name, groupNumber: g.number, overallPaise: T.grossDuePaise, duePaise: T.grossOverduePaise, cashInHandPaise: T.grossDuePaise - T.grossOverduePaise - paidBack,
      advancePaise: T.advanceBalancePaise, payoutsPaise: paidOut, grandPaise: T.grossDuePaise - T.grossOverduePaise - paidBack - paidOut - owed,
      excessPaidPaise: owed, excessOwedPaise: owed, month: cur ? cur.month : 0, monthCollectionPaise });
    // The funding chain, month by month in order: each month's own money (what members paid towards its share), then the group's excess payments, then the company.
    const refundsPaid = sum(xs.filter(r => r.refundStatus === 'paid' && r.refundDate <= date), refundCashPaise);
    const byMonth = {};
    for (const auc of held(a)) (byMonth[auc.month] = byMonth[auc.month] || []).push(auc);
    let pool = -refundsPaid;   // the group's excess payments still free
    const funding = {};        // month → { remainingPaise, payoutPaise, fromExcessPaise, fromCompanyPaise, excessLeftPaise }
    for (const month of Object.keys(byMonth).map(Number).sort((p, q) => p - q)) {
      const mo = l.months[month - 1];
      let left = mo ? remainingOf(l, month) : 0, fromExcess = 0, fromCompany = 0;
      const remaining = left;
      for (const auc of byMonth[month].sort((p, q) => p.date.localeCompare(q.date) || String(p.createdAt).localeCompare(String(q.createdAt)))) {
        const fromMonth = Math.min(auc.netPayablePaise, left); left -= fromMonth;
        const ex = Math.min(auc.netPayablePaise - fromMonth, Math.max(0, pool)); pool -= ex; fromExcess += ex;
        const f = fundAuction(auc, fromMonth + ex, outs);
        fromCompany += f.shortagePaise;
        reservedWinners += f.stillToPayPaise;
        shortages.push({ auctionId: auc.id, groupId: g.id, groupName: g.name, groupNumber: g.number, month: auc.month, date: auc.date, winnerName: auc.winnerName, type: auc.type || 'auction',
          companyRef: auc.company && auc.company.ref ? auc.company.ref : '', isCompany: !!auc.companyWin, auctionPaise: auc.auctionPaise, fromMonthPaise: fromMonth, fromExcessPaise: ex, ...f });
      }
      pool += left;   // what the month collected above its payouts joins the group's excess payments
      funding[month] = { remainingPaise: remaining, payoutPaise: sum(byMonth[month], 'netPayablePaise'), fromExcessPaise: fromExcess, fromCompanyPaise: fromCompany, excessLeftPaise: Math.max(0, pool) };
    }
    // A. The day's row: the month auctioned that day, else the month being collected: a month is collected from its auction date to the day before the next
    // auction, so the last month whose auction date is on or before the day (month 1 before the first auction).
    const auctionedToday = held(a).filter(x => x.date === date).sort((p, q) => q.month - p.month)[0];
    const mo = auctionedToday ? l.months[auctionedToday.month - 1] : l.months.filter(m => m.date && m.date <= date).pop() || l.months[0];
    if (mo) {
      const final = mo.status === STATUS.FINAL, expected = final ? mo.owedPaise : mo.estimatedSharePaise;
      const today = sum(held(pays).filter(p => COLLECTED.includes(p.kind) && p.date === date), 'amountPaise');
      const extra = Math.max(0, members.length - g.months), excessShare = Math.min(expected, extra * mo.duePaise);
      const remaining = remainingOf(l, mo.month), dues = Math.max(0, expected - remaining);
      const f = auctionedToday ? funding[mo.month] : null, payout = f ? f.payoutPaise : 0;
      const pastPool = f ? f.excessLeftPaise : pool;
      collections.push({ groupId: g.id, groupName: g.name, groupNumber: g.number, members: members.length, month: mo.month, date: mo.date, status: mo.status, final,
        expectedPaise: expected, receivedPaise: mo.paidPaise, receivedTodayPaise: today, pendingPaise: Math.max(0, expected - mo.paidPaise), advancePaise: Math.max(0, mo.paidPaise - expected),
        auctionedToday: !!auctionedToday, collectionPaise: expected - excessShare, excessPaise: excessShare, totalPaise: expected, duesPaise: dues, remainingPaise: remaining,
        payoutPaise: payout, balancePaise: remaining - payout, fromMonthPaise: Math.min(remaining, payout), fromExcessPaise: f ? f.fromExcessPaise : 0, fromCompanyPaise: f ? f.fromCompanyPaise : 0, excessLeftPaise: Math.max(0, pastPool) });
    }
    // B. Excess members (beyond the months): their share of each finalized month, and how much of it is in.
    const x = excessByMonth({ months: l.months, groupMonths: g.months, memberCount: members.length });
    if (x.excessMembers > 0) {
      const done = x.months.filter(m => m.isDue), last = done[done.length - 1];
      excess.push({ groupId: g.id, groupName: g.name, groupNumber: g.number, count: x.excessMembers, months: done.length, lastMonth: last ? last.month : 0, lastDate: last ? last.date : '',
        sharePaise: last ? last.sharePaise : 0, duePaise: x.duePaise, collectedPaise: x.collectedPaise, shortPaise: Math.max(0, x.duePaise - x.collectedPaise),
        category: 'Members beyond the months', status: !x.duePaise ? 'No finalized month yet' : x.collectedPaise >= x.duePaise ? 'Collected' : x.collectedPaise ? 'Partly collected' : 'Not collected' });
    }
    reservedRefunds += sum(xs.filter(r => (r.date || '') <= date && !(r.refundStatus === 'paid' && r.refundDate <= date)), 'refundPaise');   // refunds owed that day
    reservedAdvances += l.totals.advanceBalancePaise || 0;
  }
  // D. Company auctions as of the day.
  const co = companyReport({ auctions: companyAuctions.filter(a => a.date <= date), entries: companyEntries.filter(e => e.date <= date), asOf: date });
  // E. The common company fund on the day.
  const cb = cashBook({ from: date, to: date, ...book });
  const day = cb.rows[0] || { cashInPaise: 0, accountInPaise: 0, cashOutPaise: 0, accountOutPaise: 0, inPaise: 0, outPaise: 0 };
  const heldWithMembers = walletBalance(wallets.filter(w => w.date <= date));
  const closing = cb.closing.cashPaise + cb.closing.accountPaise, reserved = reservedWinners + reservedRefunds + heldWithMembers + reservedAdvances;
  const dayPayouts = sum(held(book.payouts).filter(p => p.date === date), payoutCashPaise);
  const fund = {
    openingPaise: cb.opening.cashPaise + cb.opening.accountPaise, inPaise: day.inPaise, outPaise: day.outPaise, closingPaise: closing, cashPaise: cb.closing.cashPaise, accountPaise: cb.closing.accountPaise,
    collectionsTodayPaise: sum(collections, 'receivedTodayPaise'), payoutsTodayPaise: dayPayouts,
    companyOutTodayPaise: cb.company.outPaise, companyInTodayPaise: cb.company.inPaise, lateFeesTodayPaise: cb.lateFeePaise,
    reserved: { winnersPaise: reservedWinners, refundsPaise: reservedRefunds, heldWithMembersPaise: heldWithMembers, advancesPaise: reservedAdvances, totalPaise: reserved },
    eligiblePaise: closing - reserved
  };
  shortages.sort((x, y) => y.date.localeCompare(x.date) || x.groupName.localeCompare(y.groupName));
  collections.sort((x, y) => x.groupName.localeCompare(y.groupName, undefined, { numeric: true }));
  const short = shortages.filter(s => s.shortagePaise > 0 || s.stillToPayPaise > 0);
  return {
    date, collections, excess, shortages: short, allAuctions: shortages.length,
    summary: { rows: summary.sort((x, y) => x.groupName.localeCompare(y.groupName, undefined, { numeric: true })),
      totals: Object.fromEntries(['overallPaise', 'duePaise', 'excessPaidPaise', 'monthCollectionPaise', 'cashInHandPaise', 'advancePaise', 'payoutsPaise', 'excessOwedPaise', 'grandPaise'].map(k => [k, sum(summary, k)])) },
    company: { auctions: co.auctions, totals: co.totals },
    fund,
    totals: {
      collections: Object.fromEntries(['expectedPaise', 'receivedPaise', 'receivedTodayPaise', 'pendingPaise', 'collectionPaise', 'excessPaise', 'totalPaise', 'duesPaise', 'remainingPaise', 'payoutPaise', 'balancePaise', 'fromMonthPaise', 'fromExcessPaise', 'fromCompanyPaise'].map(k => [k, sum(collections, k)])),
      excess: { count: sum(excess, 'count'), duePaise: sum(excess, 'duePaise'), collectedPaise: sum(excess, 'collectedPaise'), shortPaise: sum(excess, 'shortPaise') },
      shortages: Object.fromEntries(['payoutRequiredPaise', 'fromMonthPaise', 'fromExcessPaise', 'eligiblePaise', 'shortagePaise', 'paidOutPaise', 'fundedPaise', 'unfundedPaise', 'stillToPayPaise'].map(k => [k, sum(short, k)]))
    }
  };
}

module.exports = { fullReport, fundAuction };
