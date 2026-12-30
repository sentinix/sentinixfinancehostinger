// Reports of a simple Chit group built on the central dues calculation (./chitDues): the profit and loss, the day's collection, the daily summary, the money flow and the excess
// members' share. Pure (no database).
'use strict';
const { monthDue, extraWinnersPaise } = require('./chitAuction');

// The month states and what members owe and have paid are decided in ./chitDues (the one calculation every screen uses).
const { groupLedger, COLLECTED, STATUS } = require('./chitDues');
const { lateFeeOf } = require('./chitLateFee');

// A group's profit and loss, from the entries that stand. Money in: what members paid (payments, old advances and
// excess held with the member used here, less excess moved out to be held; moves between groups and takeovers only shift money inside).
// Money out: payouts to winners and refunds paid to members who discontinued. Cash held = in − out. Income: the commission on every auction, the interest kept in the last month, the part of each
// dividend that does not divide evenly by the months (given to no one), and the discount of a month's extra winners (only the first winner's auction sets the dividend). Still owed: to winners, refunds pending, and members' gross overdue dues of finalized months (shortagePaise; the net after advances and the advances themselves are shown beside it).
// The excess members ticked in Collection: everything they paid in the group (up to a day) is still to be paid back to them, so it is taken off cash in hand.
// ids: the group's excessMemberIds; payments: the group's entries. Their moves and takeovers count too, so it is what stands paid for them.
const excessOwedPaise = (ids = [], payments = [], date = '9999-12-31') => { const set = new Set(ids || []); return payments.filter(p => p.status === 'held' && set.has(p.memberId) && (p.date || '') <= date).reduce((t, p) => t + p.amountPaise, 0); };
// What the ticked members paid for the months whose auction is done: money paid for a month not auctioned yet (an advance) is not counted, as in the Full report.
// l: the group's ledger (members, months); ids: its excessMemberIds; payments: the entries; date: up to the day.
const excessAuctionedPaise = (l, ids, payments, date = '9999-12-31', paybacks = []) => { if (!(ids || []).length) return 0; const cur = l.months.find(m => !m.isDue); return officeCash(l, ids, payments, date, cur && cur.month, paybacks).excessPaidPaise; };
// What was paid back to the ticked excess members by a day (payback entries: held ones only).
const paidBackPaise = (paybacks = [], date = '9999-12-31', memberId = null) => paybacks.filter(p => p.status === 'held' && (p.date || '') <= date && (memberId === null || p.memberId === memberId)).reduce((t, p) => t + p.amountPaise, 0);
// The cash as the office counts it, split in two (Full report summary and Final report): the excess members' money for the months auctioned (their total, still to
// pay them), and this month's collection: what every member paid towards the month being collected (curMonth) and later months, plus what members other than
// the excess members paid above the due on the months auctioned. l: the group's groupLedger; curMonth: the month being collected (none when every month is done).
function officeCash(l, ids, payments, date, curMonth, paybacks = []) {
  const xIds = new Set(ids || []);
  let monthCollectionPaise = 0, excessAheadPaise = 0;
  for (const r of l.members) for (const c of r.months) {
    const x = xIds.has(r.memberId);
    if (curMonth && c.month >= curMonth) { const p = Math.max(0, c.paidPaise || 0); monthCollectionPaise += p; if (x) excessAheadPaise += p; } else if (!x) monthCollectionPaise += c.advancePaise || 0;
  }
  // What was already paid back to them comes off what is still to pay them.
  return { excessPaidPaise: Math.max(0, excessOwedPaise(ids, payments, date) - excessAheadPaise - paidBackPaise(paybacks, date)), monthCollectionPaise, excessAheadPaise };
}
// What each ticked member is still owed: what they paid for the months auctioned, less what was paid back to them. { memberId: paise }.
function excessByMember(l, ids, payments, date, curMonth, paybacks = []) {
  const out = {};
  for (const id of ids || []) {
    let ahead = 0;
    if (curMonth) { const r = l.members.find(x => x.memberId === id); for (const c of (r ? r.months : [])) if (c.month >= curMonth) ahead += Math.max(0, c.paidPaise || 0); }
    out[id] = Math.max(0, excessOwedPaise([id], payments, date) - ahead - paidBackPaise(paybacks, date, id));
  }
  return out;
}
// The money actually paid out on a refund: the amount owed less what the company kept back (commission), which is income.
const refundCashPaise = x => x.refundPaise - (x.keptPaise || 0);
function groupPL({ auctions = [], payments = [], payouts = [], exits = [], paybacks = [], shortagePaise = 0, netOutstandingPaise = 0, advanceBalancePaise = 0 }) {
  const held = list => list.filter(x => x.status === 'held'), sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
  const a = held(auctions), pays = held(payments).filter(p => COLLECTED.includes(p.kind)), outs = held(payouts), xs = held(exits);
  // A payout kept by the company (an auction it took in a member's name) settles the winner's payout but no money leaves: it stays in cash held.
  const collectedPaise = sum(pays, p => p.amountPaise), settledPaise = sum(outs, p => p.amountPaise), paidOutPaise = sum(outs.filter(p => p.mode !== 'company'), p => p.amountPaise);
  const refundsPaidPaise = sum(xs.filter(x => x.refundStatus === 'paid'), refundCashPaise), refundKeptPaise = sum(xs.filter(x => x.refundStatus === 'paid'), x => x.keptPaise || 0), refundsPendingPaise = sum(xs.filter(x => x.refundStatus !== 'paid'), x => x.refundPaise);
  const paidBack = paidBackPaise(paybacks);   // excess members paid back: money out of the group's cash held
  const commissionPaise = sum(a, x => x.commissionPaise || 0), leftoverPaise = sum(a, x => x.leftoverPaise || 0), interestPaise = sum(a, x => x.interestPaise || 0);
  // Late fees: the company's income, kept out of collected and cash held, which are the group's own money (for its winners).
  const lateFeePaise = lateFeeOf(payments);
  const netPayablePaise = sum(a, x => x.netPayablePaise || 0), extraPaise = extraWinnersPaise(a);
  return {
    collectedPaise, paidOutPaise, refundsPaidPaise, paidBackPaise: paidBack, cashHeldPaise: collectedPaise - paidOutPaise - refundsPaidPaise - paidBack,
    commissionPaise, interestPaise, leftoverPaise, extraWinnersPaise: extraPaise, refundKeptPaise, lateFeePaise, incomePaise: commissionPaise + interestPaise + leftoverPaise + extraPaise + refundKeptPaise + lateFeePaise,
    toPayWinnersPaise: Math.max(0, netPayablePaise - settledPaise), refundsPendingPaise, duesOutstandingPaise: shortagePaise, netDuesOutstandingPaise: netOutstandingPaise, advanceBalancePaise,
    auctions: a.length, payouts: outs.length, discontinued: xs.length
  };
}

// A group's money month by month: what came in (the payments that count as collected, as in groupPL), what went out (payouts to winners, then refunds paid), the month's
// excess (in more than out) or shortage (out more than in) and the running balance, each month with its entries by day so every figure can be traced to a member. The last
// balance is the group's cash held (collected − paid out − refunds). Reversed entries never count. months: [{ month, date }]; names: { memberId: name };
// collection: the Collection screen's own month figures ([{ month, owedPaise, paidPaise, shortagePaise, unpaidMembers }]) to put beside each month; today: months with nothing in them are listed only once their auction date has come. Answers { months: [{ month, date, inPaise, outPaise, netPaise, balancePaise, entries }], refunds, totals }.
// An entry: { id, dir: 'in' | 'out', kind, date, memberName, amountPaise, mode, note, deductionPaise? }; amounts of money in keep their sign (excess held back is negative).
const TRANSFERS = ['move_in', 'move_out', 'takeover_in', 'takeover_out'];
function fundHistory({ months = [], payments = [], payouts = [], exits = [], paybacks = [], names = {}, collection = [], today = '9999-12-31' }) {
  const held = list => list.filter(x => x.status === 'held'), byMonth = new Map();
  const put = (month, e) => { if (!byMonth.has(month)) byMonth.set(month, []); byMonth.get(month).push(e); };
  for (const p of held(payments)) if (COLLECTED.includes(p.kind)) put(p.month, { id: p.id, dir: 'in', kind: p.kind, date: p.date, memberName: names[p.memberId] || '', amountPaise: p.amountPaise, mode: p.mode || '', note: p.note || '' });
  // Money moved between months or groups, or taken over by a company seat, is in no total (it only shifts money inside) but the Collection screen counts it as paid: shown so the two can be compared.
  for (const p of held(payments)) if (TRANSFERS.includes(p.kind)) put(p.month, { id: p.id, dir: 'move', kind: p.kind, date: p.date, memberName: names[p.memberId] || '', amountPaise: p.amountPaise, mode: '', note: p.note || '' });
  for (const p of held(payouts)) put(p.month, { id: p.id, dir: 'out', kind: 'payout', date: p.date, memberName: p.memberName || names[p.memberId] || '', amountPaise: p.amountPaise, mode: p.mode || '', note: p.note || '', deductionPaise: p.deductionPaise || 0 });
  const refunds = [...held(exits).filter(x => x.refundStatus === 'paid').map(x => ({ id: x.id, dir: 'out', kind: 'refund', date: x.refundDate, memberName: x.memberName || names[x.memberId] || '', amountPaise: refundCashPaise(x), mode: x.refundMode || '', note: x.refundNote || '' })),
    ...held(paybacks).map(x => ({ id: x.id, dir: 'out', kind: 'payback', date: x.date, memberName: x.memberName || names[x.memberId] || '', amountPaise: x.amountPaise, mode: x.mode || '', note: x.note || 'Excess paid back' }))];
  const rank = e => (e.dir === 'in' ? 0 : e.dir === 'move' ? 1 : 2), order = (a, b) => a.date.localeCompare(b.date) || rank(a) - rank(b);
  const figures = entries => { const inPaise = sum0(entries.filter(e => e.dir === 'in'), e => e.amountPaise), outPaise = sum0(entries.filter(e => e.dir === 'out'), e => e.amountPaise); return { inPaise, outPaise, netPaise: inPaise - outPaise }; };
  let balance = 0;
  const rows = months.filter(m => byMonth.has(m.month) || (m.date && m.date <= today)).map(m => {
    const entries = (byMonth.get(m.month) || []).sort(order), f = figures(entries);
    balance += f.netPaise;
    const c = collection.find(x => x.month === m.month);
    return { month: m.month, date: m.date, ...f, balancePaise: balance, entries, ...(c ? { collection: { owedPaise: c.owedPaise, paidPaise: c.paidPaise, shortagePaise: c.shortagePaise, unpaidMembers: c.unpaidMembers } } : {}) };
  });
  const refundRow = refunds.length ? (() => { const entries = refunds.sort(order), f = figures(entries); balance += f.netPaise; return { month: 0, date: '', ...f, balancePaise: balance, entries }; })() : null;
  const all = refundRow ? [...rows, refundRow] : rows, T = figures(all.flatMap(r => r.entries));
  return { months: rows, refunds: refundRow, totals: { ...T, balancePaise: balance } };
}
const sum0 = (list, f) => list.reduce((t, x) => t + f(x), 0);

// The day's collection sheet: one row per member with the money received from them that day, cash apart from UPI and bank ("account"), in the order they first
// paid. payments: ChitPayment entries of the day (payments and old advances); deposits: ChitWallet deposits of the day (money received and kept with the member);
// reversed ones never count. people: { memberId: { name, phone } }; groupNames: { groupId: name }. An entry with no mode (old advances) is kept apart (unknownPaise): in the total,
// never guessed to be cash, as in Cash Management.
// A late fee taken with a payment is money received, so it is in the cash and account figures; lateFeePaise says how much of them it is.
function dayCollection({ payments = [], deposits = [], people = {}, groupNames = {} }) {
  const live = [...payments.filter(p => p.status === 'held' && (p.kind === 'payment' || p.kind === 'advance' || p.kind === 'deduction')), ...deposits.filter(d => d.status === 'held' && d.kind === 'deposit')]
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const rows = [], byId = {};
  for (const e of live) {
    let r = byId[e.memberId];
    if (!r) {
      const who = people[e.memberId] || {};
      r = byId[e.memberId] = { memberId: e.memberId, name: who.name || '', phone: who.phone || '', cashPaise: 0, accountPaise: 0, upiPaise: 0, bankPaise: 0, unknownPaise: 0, deductionPaise: 0, groups: [], receipts: [], heldPaise: 0, lateFeePaise: 0 };
      rows.push(r);
    }
    if (e.kind === 'deduction') {   // kept back from the winner's payout against what they owed: no money changes hands, so cash and account stay as they are
      r.deductionPaise += e.amountPaise;
      if (e.groupId) { const g = groupNames[e.groupId] || ''; if (g && !r.groups.includes(g)) r.groups.push(g); }
      continue;
    }
    const mode = e.mode || 'unknown', got = e.amountPaise + (e.lateFeePaise || 0);
    r.lateFeePaise += e.lateFeePaise || 0;
    if (mode === 'cash') r.cashPaise += got; else if (mode === 'unknown') r.unknownPaise += got; else { r.accountPaise += got; if (mode === 'upi') r.upiPaise += got; else r.bankPaise += got; }
    if (e.groupId) { const g = groupNames[e.groupId] || ''; if (g && !r.groups.includes(g)) r.groups.push(g); } else r.heldPaise += e.amountPaise;
    if (e.receiptNo && !r.receipts.includes(e.receiptNo)) r.receipts.push(e.receiptNo);
  }
  for (const r of rows) { r.totalPaise = r.cashPaise + r.accountPaise + r.unknownPaise; r.collectedPaise = r.totalPaise + r.deductionPaise; }
  const sum = k => rows.reduce((t, r) => t + r[k], 0);
  return { rows, totals: { cashPaise: sum('cashPaise'), accountPaise: sum('accountPaise'), upiPaise: sum('upiPaise'), bankPaise: sum('bankPaise'), unknownPaise: sum('unknownPaise'), totalPaise: sum('totalPaise'), deductionPaise: sum('deductionPaise'), lateFeePaise: sum('lateFeePaise'), collectedPaise: sum('collectedPaise'), members: rows.length } };
}

// The consolidated sheet of every group as of a day (Chit → Daily summary). Every entry dated after the day is left out, so any earlier day can be printed again.
// groups: [{ group (shaped: id, name, number, valuePaise, months, auctions[dates]), members: [{ id, name, phone }], auctions, payments, payouts, exits }]; date: 'YYYY-MM-DD'.
// For each group: cash held (collected − paid to winners − refunds), the next auction (month and date), the "excess" (members beyond the months, and the shares they
// have brought in so far), what members still owe (by month), and what is still to pay to winners. Also every company chit month taken.
const ORD = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
function dailySummary({ groups, date }) {
  const upTo = list => list.filter(x => x.date <= date);
  const out = [], balance = [], company = [], toPay = [], pending = [];
  for (const { group: g, members, auctions, payments, payouts, exits, paybacks } of groups) {
    const a = upTo(auctions), pays = upTo(payments), outs = upTo(payouts), xs = upTo(exits), pbs = upTo(paybacks || []);
    const l = groupLedger({ group: g, members: members.map(m => ({ ...m, inGroup: true })), auctions: a, payments: pays, today: date });
    const pl = groupPL({ auctions: a, payments: pays, payouts: outs, exits: xs, paybacks: pbs, shortagePaise: l.totals.grossOverduePaise, netOutstandingPaise: l.totals.netOutstandingPaise, advanceBalancePaise: l.totals.advanceBalancePaise });
    const next = l.months.find(m => !m.datePassed), excess = Math.max(0, members.length - g.months);
    const dueSoFarEach = l.months.filter(m => m.isDue).reduce((t, m) => t + m.duePaise, 0);
    out.push({ id: g.id, name: g.name, number: g.number, valuePaise: g.valuePaise, months: g.months, memberCount: members.length,
      nextMonth: next ? next.month : null, nextDate: next ? next.date : '', ended: !next,
      cashHeldPaise: pl.cashHeldPaise, collectedPaise: pl.collectedPaise, paidOutPaise: pl.paidOutPaise, refundsPaidPaise: pl.refundsPaidPaise,
      shortPaise: l.totals.grossOverduePaise, netOutstandingPaise: l.totals.netOutstandingPaise, advanceBalancePaise: l.totals.advanceBalancePaise, grossDuePaise: l.totals.grossDuePaise,
      futureEstimatedPaise: l.totals.futureEstimatedPaise, auctionPendingMonths: l.months.filter(m => m.status === STATUS.PENDING).map(m => m.month),
      toPayWinnersPaise: pl.toPayWinnersPaise, excess, excessPaise: excess * dueSoFarEach,
      excessMembersTicked: (g.excessMemberIds || []).length, excessOwedPaise: excessAuctionedPaise(l, g.excessMemberIds, pays, date, pbs) });
    for (const mo of l.months.filter(m => m.status === STATUS.PENDING)) pending.push({ groupId: g.id, groupName: g.name, month: mo.month, monthText: ORD(mo.month), date: mo.date, estimatedSharePaise: mo.estimatedSharePaise, members: members.length });
    for (const mo of l.months.filter(m => m.isDue)) {
      const rows = l.members.map(r => ({ memberId: r.memberId, name: r.name, phone: r.phone, shortPaise: Math.max(0, r.months[mo.month - 1].duePaise - r.months[mo.month - 1].paidPaise) })).filter(r => r.shortPaise > 0);
      if (rows.length) balance.push({ groupId: g.id, groupName: g.name, month: mo.month, monthText: ORD(mo.month), date: mo.date, rows, shortPaise: rows.reduce((t, r) => t + r.shortPaise, 0) });
    }
    for (const x of a.filter(x => x.status === 'held')) {
      const paid = outs.filter(p => p.auctionId === x.id && p.status === 'held').reduce((t, p) => t + p.amountPaise, 0);
      if (x.type === 'company') company.push({ groupId: g.id, groupName: g.name, month: x.month, winnerName: x.winnerName, netPayablePaise: x.netPayablePaise, paidOutPaise: paid });
      if (x.netPayablePaise > paid) toPay.push({ auctionId: x.id, groupId: g.id, groupName: g.name, month: x.month, winnerName: x.winnerName, toPayPaise: x.netPayablePaise - paid });
    }
  }
  balance.sort((x, y) => x.date.localeCompare(y.date) || x.groupName.localeCompare(y.groupName));
  const sum = (list, k) => list.reduce((t, x) => t + x[k], 0);
  const cashHeldPaise = sum(out, 'cashHeldPaise'), shortPaise = sum(balance, 'shortPaise'), toPayPaise = sum(toPay, 'toPayPaise');
  return { date, groups: out, balance, company, toPay, auctionPending: pending,
    totals: { cashHeldPaise, shortPaise, netOutstandingPaise: sum(out, 'netOutstandingPaise'), advanceBalancePaise: sum(out, 'advanceBalancePaise'), estimatedPendingPaise: sum(pending, 'estimatedSharePaise'), toPayPaise, excessPaise: sum(out, 'excessPaise'), companyPaise: sum(company, 'netPayablePaise'),
      excessOwedPaise: sum(out, 'excessOwedPaise'), grandPaise: cashHeldPaise - toPayPaise - sum(out, 'excessOwedPaise') } };
}

// Chit money for a date range (Reports → Chit, Overall and Cash flow): every movement of money with its date, and the income earned on auctions held in the range.
// In: money received from members (payments and old advances) and money received and kept with them as excess. Out: paid to auction winners, and refunds paid to
// members who left. Moves between months, groups and held excess are not money in or out. Income: commission, last-month interest, amounts left undivided and the extra winners' discount, on the
// auctions held in the range. Reversed entries never count. Lists are already limited to the range; groupNames: { groupId: name }.
// The money that actually left with a payout: none for a deduction (the winner's dues) or for a payout kept by the company (an auction it took in a member's name).
const payoutCashPaise = p => (p.mode === 'company' ? 0 : p.amountPaise - (p.deductionPaise || 0));
const FLOW_KINDS = { payment: 'Collections from members', deposit: 'Kept with members as excess', payout: 'Paid to auction winners', refund: 'Refunds to members who left', payback: 'Excess paid back to members', late_fee: 'Late fees from members' };
function chitFlow({ payments = [], deposits = [], payouts = [], exits = [], paybacks = [], auctions = [], groupNames = {} }) {
  const held = list => list.filter(x => x.status === 'held'), events = [];
  const add = (dir, kind, x, date, amountPaise) => { if (amountPaise > 0) events.push({ date, dir, kind: FLOW_KINDS[kind], groupId: x.groupId || '', groupName: groupNames[x.groupId] || '', amountPaise }); };
  for (const p of held(payments)) if (p.kind === 'payment' || p.kind === 'advance') { add('in', 'payment', p, p.date, p.amountPaise); add('in', 'late_fee', p, p.date, p.lateFeePaise || 0); }
  for (const d of held(deposits)) if (d.kind === 'deposit') add('in', 'deposit', d, d.date, d.amountPaise);
  for (const p of held(payouts)) add('out', 'payout', p, p.date, payoutCashPaise(p));   // a deduction, or a payout kept by the company, is no money out (nor in)
  for (const x of held(exits)) if (x.refundStatus === 'paid') add('out', 'refund', x, x.refundDate, refundCashPaise(x));
  for (const x of held(paybacks)) add('out', 'payback', x, x.date, x.amountPaise);
  events.sort((a, b) => a.date.localeCompare(b.date) || a.groupName.localeCompare(b.groupName));
  const a = held(auctions), sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
  const income = { commissionPaise: sum(a, x => x.commissionPaise || 0), interestPaise: sum(a, x => x.interestPaise || 0), leftoverPaise: sum(a, x => x.leftoverPaise || 0), extraWinnersPaise: extraWinnersPaise(a), auctions: a.length };
  income.refundKeptPaise = sum(held(exits).filter(x => x.refundStatus === 'paid'), x => x.keptPaise || 0);   // kept back from refunds handed over in the range
  income.lateFeePaise = lateFeeOf(payments);   // late fees received in the range
  income.incomePaise = income.commissionPaise + income.interestPaise + income.leftoverPaise + income.extraWinnersPaise + income.refundKeptPaise + income.lateFeePaise;
  const inPaise = sum(events.filter(e => e.dir === 'in'), e => e.amountPaise), outPaise = sum(events.filter(e => e.dir === 'out'), e => e.amountPaise);
  return { events, income, totals: { inPaise, outPaise, netPaise: inPaise - outPaise } };
}

// The excess members' money of a group, month by month: members beyond the number of months (12 in a 10-month chit = 2) each pay a share every month, on top of
// what the month's chit needs (months × one share). months: the ledger's month rows ({ month, date, isDue, duePaise, paidPaise }). For each month: due = extra
// members × the month's share (once the month is due); collected = what was paid for the month above months × the share, up to the due (shortages of any member
// come off it first). Answers { excessMembers, months: [{ month, date, isDue, sharePaise, duePaise, collectedPaise, shortPaise }], duePaise, collectedPaise }.
function excessByMonth({ months = [], groupMonths, memberCount }) {
  const extra = Math.max(0, memberCount - groupMonths);
  const rows = months.map(m => {
    // Only a finalized month (auction recorded) has a settled share, so only then is any of it counted as the excess members' money; earlier payments for it stay advances.
    const due = m.isDue ? extra * m.duePaise : 0, collected = extra && m.isDue ? Math.max(0, Math.min(due, m.paidPaise - groupMonths * m.duePaise)) : 0;
    return { month: m.month, date: m.date, isDue: m.isDue, status: m.status, sharePaise: m.duePaise, duePaise: due, collectedPaise: collected, shortPaise: Math.max(0, due - collected) };
  });
  const sum = k => rows.reduce((t, r) => t + r[k], 0);
  return { excessMembers: extra, months: rows, duePaise: sum('duePaise'), collectedPaise: sum('collectedPaise') };
}

// The Chit cash book: every movement of money by day with how it was paid (cash, UPI, bank), and the running balance of cash and of the account (UPI + bank), so the
// physical cash and the bank statement can be compared at close. In: collections from members and money kept with them as excess. Out: money paid to auction winners
// (less what was deducted for their dues, which moves no money) and refunds paid to members who left. Reversed entries never count. Lists hold every entry up to `to`
// (older ones make the opening balance); from/to: 'YYYY-MM-DD', both included. Answers { from, to, opening, rows (days with money moving), totals, closing }, each
// balance { cashPaise, accountPaise }.
const payMode = m => (m === 'upi' || m === 'bank' ? m : 'cash');
// What the company auctions moved in the period, for the cash book to show on its own line (already inside the totals above).
const companyTotals = (entries, from, to) => entries.filter(e => e.date >= from && e.date <= to).reduce((t, e) => (e.kind === 'disbursement' ? { ...t, outPaise: t.outPaise + e.cashPaise } : { ...t, inPaise: t.inPaise + e.cashPaise }), { inPaise: 0, outPaise: 0 });
function cashBook({ from, to, payments = [], deposits = [], payouts = [], exits = [], paybacks = [], companyEntries = [] }) {
  const held = list => list.filter(x => x.status === 'held'), moves = [];
  const add = (dir, date, mode, paise) => { if (paise > 0 && date && date <= to) moves.push({ dir, date, mode: payMode(mode), paise }); };
  for (const p of held(payments)) if (p.kind === 'payment' || p.kind === 'advance') add('in', p.date, p.mode, p.amountPaise + (p.lateFeePaise || 0));   // with the late fee taken with it
  for (const d of held(deposits)) if (d.kind === 'deposit') add('in', d.date, d.mode, d.amountPaise);
  for (const p of held(payouts)) add('out', p.date, p.mode, payoutCashPaise(p));
  for (const x of held(exits)) if (x.refundStatus === 'paid') add('out', x.refundDate, x.refundMode, refundCashPaise(x));
  for (const x of held(paybacks)) add('out', x.date, x.mode, x.amountPaise);   // excess members paid back
  // Company auctions (services/chitCompany): the cash given out is money out, the cash that comes back is money in. Allocations only say which auction it belongs to, so each entry counts once, by its cash.
  for (const e of held(companyEntries)) add(e.kind === 'disbursement' ? 'out' : 'in', e.date, e.mode, e.cashPaise);
  const sign = m => (m.dir === 'in' ? 1 : -1), opening = { cashPaise: 0, accountPaise: 0 }, byDay = {};
  for (const m of moves) {
    if (m.date < from) { opening[m.mode === 'cash' ? 'cashPaise' : 'accountPaise'] += sign(m) * m.paise; continue; }
    const d = byDay[m.date] || (byDay[m.date] = { date: m.date, cashInPaise: 0, upiInPaise: 0, bankInPaise: 0, cashOutPaise: 0, upiOutPaise: 0, bankOutPaise: 0 });
    d[m.mode + (m.dir === 'in' ? 'In' : 'Out') + 'Paise'] += m.paise;
  }
  let cash = opening.cashPaise, account = opening.accountPaise;
  const rows = Object.values(byDay).sort((a, b) => a.date.localeCompare(b.date)).map(d => {
    const accountInPaise = d.upiInPaise + d.bankInPaise, accountOutPaise = d.upiOutPaise + d.bankOutPaise;
    cash += d.cashInPaise - d.cashOutPaise; account += accountInPaise - accountOutPaise;
    return { ...d, accountInPaise, accountOutPaise, inPaise: d.cashInPaise + accountInPaise, outPaise: d.cashOutPaise + accountOutPaise, cashBalancePaise: cash, accountBalancePaise: account };
  });
  const sum = k => rows.reduce((t, r) => t + r[k], 0);
  return { from, to, opening, rows, closing: { cashPaise: cash, accountPaise: account },
    company: companyTotals(held(companyEntries), from, to), lateFeePaise: lateFeeOf(payments.filter(p => p.date >= from && p.date <= to)),   // the late fees of the period, already inside the totals
    totals: { cashInPaise: sum('cashInPaise'), upiInPaise: sum('upiInPaise'), bankInPaise: sum('bankInPaise'), cashOutPaise: sum('cashOutPaise'), accountOutPaise: sum('accountOutPaise'), inPaise: sum('inPaise'), outPaise: sum('outPaise') } };
}

// Corrections: every payment amount or date that was changed, and every payment, held-excess entry, payout and auction that was reversed, with who, when and why, newest
// first. Dates only (the day it was done). Lists hold every such entry; from/to limit the day it was done. Answers { rows, totals }; a row { at, type: 'edited' | 'reversed',
// what, groupName, memberName, month, by, reason, amountPaise, date, beforePaise, beforeDate (edits: what it was before this change; amountPaise/date: what it became) }.
function correctionRows({ payments = [], wallets = [], payouts = [], auctions = [], groupNames = {}, memberNames = {}, from = '', to = '9999-12-31' }) {
  const rows = [], inRange = d => d && d >= from && d <= to;
  const base = (x, what) => ({ what, groupName: groupNames[x.groupId] || '', memberName: memberNames[x.memberId || x.winnerId] || x.memberName || x.winnerName || '', month: x.month || null });
  const reversed = (x, what, amountPaise, date) => { if (x.status === 'reversed' && inRange(x.reversedAt)) rows.push({ ...base(x, what), type: 'reversed', at: x.reversedAt, by: x.reversedBy || '', reason: x.reverseReason || '', amountPaise, date, beforePaise: null, beforeDate: '', lateFeePaise: x.lateFeePaise || 0 }); };
  for (const p of payments) {
    if (p.kind !== 'payment' && p.kind !== 'advance') continue;
    const edits = p.edits || [];
    edits.forEach((e, i) => {
      const after = edits.slice(i + 1).find(x => x.fromCollectedBy);   // the person this change gave it to
      const next = edits[i + 1], amountPaise = next ? next.fromAmountPaise : p.amountPaise, date = next ? next.fromDate : p.date;
      if (inRange(e.at)) rows.push({ ...base(p, 'Payment'), type: 'edited', at: e.at, by: e.by || '', reason: e.reason || '', amountPaise, date, beforePaise: e.fromAmountPaise, beforeDate: e.fromDate,
        lateFeePaise: (next ? next.fromLateFeePaise : p.lateFeePaise) || 0, beforeLateFeePaise: e.fromLateFeePaise || 0, ...(e.fromCollectedBy ? { beforeCollectedBy: e.fromCollectedBy, collectedBy: after ? after.fromCollectedBy : p.collectedBy || '' } : {}) });
    });
    reversed(p, p.kind === 'advance' ? 'Advance' : 'Payment', p.amountPaise, p.date);
  }
  for (const w of wallets) if (w.kind === 'deposit') reversed(w, 'Kept with member (excess)', w.amountPaise, w.date);
  for (const x of payouts) reversed(x, 'Payout to winner', x.amountPaise - (x.deductionPaise || 0), x.date);
  for (const a of auctions) reversed(a, 'Auction', a.netPayablePaise || 0, a.date);
  rows.sort((a, b) => b.at.localeCompare(a.at) || a.what.localeCompare(b.what) || a.memberName.localeCompare(b.memberName));
  return { rows, totals: { edited: rows.filter(r => r.type === 'edited').length, reversed: rows.filter(r => r.type === 'reversed').length } };
}

module.exports = { excessOwedPaise, excessAuctionedPaise, excessByMember, paidBackPaise, officeCash, refundCashPaise, payoutCashPaise, groupLedger, STATUS, groupPL, dayCollection, dailySummary, chitFlow, excessByMonth, cashBook, correctionRows, fundHistory };
