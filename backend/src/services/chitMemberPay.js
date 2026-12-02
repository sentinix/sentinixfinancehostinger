// Collecting from one member across every Chit group they are in: the money received is split over group months, any part not split is held with the member as excess,
// and held excess can be used for any month of any of their groups. Also what a member still owes, month by month. Pure (no database), integer paise.
'use strict';
const { toPaise } = require('./money');
const { isDate } = require('./chitBook');
const { groupLedger } = require('./chitDues');

const MODES = ['cash', 'upi', 'bank'];
const money = (v, what, errors) => {
  if (v === '' || v == null) return 0;
  try { const p = toPaise(v); if (p < 0) throw new Error(); return p; } catch (e) { errors.push(`Enter the ${what} as an amount of money`); return 0; }
};

// body: { amount (₹ received now, may be 0 when only held excess is used), useExcess (₹ of held excess to use), mode, date, note, allocations: [{ groupId, month, amount }] }.
// walletPaise: the member's held excess now; today: 'YYYY-MM-DD'. Answers { value, errors }.
function readMemberCollect(body = {}, { walletPaise = 0, today } = {}) {
  const b = body || {}, errors = [];
  const cashPaise = money(b.amount, 'amount received', errors), excessPaise = money(b.useExcess, 'held excess to use', errors);
  const allocations = [], seen = new Set();
  for (const a of Array.isArray(b.allocations) ? b.allocations : []) {
    const amountPaise = money(a && a.amount, 'amount for each month', errors);
    if (!amountPaise) continue;   // a row left empty
    const groupId = String((a && a.groupId) || ''), month = Number(a && a.month);
    if (!groupId || !Number.isInteger(month) || month < 1) { errors.push('Each amount needs its group and month'); continue; }
    const key = groupId + '|' + month;
    if (seen.has(key)) { errors.push('The same month of a group is given twice'); continue; }
    seen.add(key);
    allocations.push({ groupId, month, amountPaise });
  }
  const mode = String(b.mode || '').toLowerCase(), date = String(b.date || '').trim() || today, note = String(b.note || '').trim().slice(0, 200);
  const allocatedPaise = allocations.reduce((t, a) => t + a.amountPaise, 0);
  if (!errors.length) {
    if (!cashPaise && !excessPaise) errors.push('Enter the amount received, or the held excess to use');
    else if (cashPaise && !MODES.includes(mode)) errors.push('Choose how it was paid: cash, UPI or bank');
    else if (!isDate(date)) errors.push('The date is not a valid date');
    else if (today && date > today) errors.push('The date cannot be in the future');
    else if (excessPaise > walletPaise) errors.push(`Only ${(walletPaise / 100).toFixed(2)} of excess is held for this member`);
    else if (excessPaise > allocatedPaise) errors.push('Split the held excess you use over the months it pays for');
    else if (allocatedPaise > cashPaise + excessPaise) errors.push('The months add up to more than the amount received and the held excess used');
  }
  return { value: { cashPaise, excessPaise, allocations, allocatedPaise, mode: cashPaise ? mode : '', date, note, keepPaise: cashPaise + excessPaise - allocatedPaise }, errors };
}

// The entries a collection makes: held excess pays for the months first, in the order given, then the money received; what is left of the money received is kept
// with the member. Answers { parts: [{ groupId, month, creditPaise, cashPaise }], keepPaise }.
function planCollect({ cashPaise, excessPaise, allocations }) {
  let credit = excessPaise, cash = cashPaise;
  const parts = allocations.map(a => {
    const c = Math.min(credit, a.amountPaise); credit -= c;
    const p = a.amountPaise - c; cash -= p;
    return { groupId: a.groupId, month: a.month, creditPaise: c, cashPaise: p };
  });
  return { parts, keepPaise: cash };
}

// One member's months in each of their groups, from the central dues calculation (./chitDues). groups: [{ group (shaped: id, name, number, valuePaise, months, auctions[dates]),
// auctions, payments }]. Each month is Not Due Yet, Auction Pending or finalized; only finalized months make up the gross due and the gross overdue (shortPaise). Money for a month
// that is not finalized, or above a finalized due, is the advance (aheadPaise); it is not applied to other months unless moved. netOutstandingPaise = gross overdue − advance.
function memberDues({ groups, member, today }) {
  const rows = groups.map(({ group, auctions, payments }) => {
    const l = groupLedger({ group, members: [{ id: member.id, name: member.name, phone: member.phone, inGroup: true }], auctions, payments: payments.filter(p => p.memberId === member.id), today });
    const me = l.members[0];
    const months = me.months.map(x => ({ month: x.month, date: l.months[x.month - 1].date, status: x.status, isDue: x.isDue, duePaise: x.duePaise, estimatedSharePaise: x.estimatedSharePaise, paidPaise: x.paidPaise,
      allocatedPaise: x.allocatedPaise, shortPaise: x.overduePaise, aheadPaise: x.advancePaise, advancePaise: x.advancePaise }));
    return { group: { id: group.id, name: group.name, number: group.number, valuePaise: group.valuePaise, months: group.months }, months,
      dueSoFarPaise: me.grossDuePaise, grossDuePaise: me.grossDuePaise, paidPaise: me.paidPaise, allocatedPaise: me.allocatedPaise, shortPaise: me.grossOverduePaise, grossOverduePaise: me.grossOverduePaise,
      aheadPaise: me.advanceBalancePaise, advanceBalancePaise: me.advanceBalancePaise, advanceFuturePaise: me.advanceFuturePaise, advancePendingPaise: me.advancePendingPaise, advanceOverpaidPaise: me.advanceOverpaidPaise,
      netOutstandingPaise: me.netOutstandingPaise, futureEstimatedPaise: me.futureEstimatedPaise, auctionPendingEstimatedPaise: me.auctionPendingEstimatedPaise, auctionPendingMonths: l.totals.auctionPendingMonths,
      overdueMonths: me.overdueMonths, oldestUnpaidDate: me.oldestUnpaidDate };
  });
  const sum = f => rows.reduce((t, x) => t + f(x), 0);
  const T = k => sum(x => x[k]);
  return { groups: rows, totals: { dueSoFarPaise: T('grossDuePaise'), grossDuePaise: T('grossDuePaise'), paidPaise: T('paidPaise'), allocatedPaise: T('allocatedPaise'), shortPaise: T('grossOverduePaise'), grossOverduePaise: T('grossOverduePaise'),
    aheadPaise: T('advanceBalancePaise'), advanceBalancePaise: T('advanceBalancePaise'), advanceFuturePaise: T('advanceFuturePaise'), advancePendingPaise: T('advancePendingPaise'), advanceOverpaidPaise: T('advanceOverpaidPaise'),
    netOutstandingPaise: T('netOutstandingPaise'), futureEstimatedPaise: T('futureEstimatedPaise'), auctionPendingEstimatedPaise: T('auctionPendingEstimatedPaise'), auctionPendingMonths: T('auctionPendingMonths'), overdueMonths: T('overdueMonths') } };
}

// The balance of held excess from its entries (reversed ones never count).
const walletBalance = entries => entries.filter(e => e.status === 'held').reduce((t, e) => t + e.amountPaise, 0);

// A deduction from an auction winner's payout, for what the winner still owes: spread over their unpaid due months, oldest date first across all their groups.
// dues: memberDues(...) of the winner. Answers { parts: [{ groupId, groupName, month, amountPaise }], shortPaise } — shortPaise: everything they owe now.
function planDeduction(dues, paise) {
  const open = dues.groups.flatMap(g => g.months.filter(m => m.shortPaise > 0).map(m => ({ groupId: g.group.id, groupName: g.group.name, month: m.month, date: m.date, shortPaise: m.shortPaise })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.groupName.localeCompare(b.groupName) || a.month - b.month);
  let left = paise;
  const parts = [];
  for (const m of open) { if (left <= 0) break; const take = Math.min(left, m.shortPaise); parts.push({ groupId: m.groupId, groupName: m.groupName, month: m.month, amountPaise: take }); left -= take; }
  return { parts, shortPaise: open.reduce((t, m) => t + m.shortPaise, 0) };
}

module.exports = { readMemberCollect, planCollect, memberDues, walletBalance, planDeduction, MODES };
