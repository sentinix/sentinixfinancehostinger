// The member passbook for staff (GET /chit/members/:id/passbook): one member, group by group and month by month, with the dividend, how each month was paid, whether they have taken the
// auction, and what an auction now would be measured from. The dues are the central calculation's (./chitMemberPay, ./chitDues); nothing is worked out a second way. Pure (no database).
'use strict';
const { monthDue } = require('./chitAuction');
const { isSpare, STATUS } = require('./chitDues');
const { memberDues } = require('./chitMemberPay');
const { guarantorOf } = require('./chitGuarantor');

// groups: as memberDues takes them ([{ group (shaped), auctions, payments }]); taken: the auctions the member has won; badDebtPaise: what they owe from completed chits.
function memberPassbook({ groups, member, taken = [], badDebtPaise = 0, today }) {
  const dues = memberDues({ groups, member, today });
  return dues.groups.map((d, i) => {
    const { group, auctions, payments } = groups[i], held = auctions.filter(a => a.status === 'held'), won = taken.filter(a => a.groupId === group.id);
    const mine = payments.filter(p => p.memberId === member.id && p.status === 'held').sort((a, b) => a.date.localeCompare(b.date) || new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
    const months = d.months.map(m => {
      const spare = isSpare(group, member.id, m.month), due = monthDue(group, held.filter(a => a.month === m.month)), next = d.months[m.month];
      // Unpaid is overdue once the next month's auction date has come (as on Chit home); until then it is pending.
      const state = m.status !== STATUS.FINAL ? m.status : m.shortPaise <= 0 ? 'paid' : next && next.date <= today ? 'overdue' : 'pending';
      return { month: m.month, date: m.date, state, spare, basePaise: spare ? 0 : due.basePaise, dividendPaise: spare || !m.isDue ? 0 : due.dividendsPaise,
        duePaise: m.duePaise, paidPaise: m.paidPaise, shortPaise: m.shortPaise, advancePaise: m.advancePaise, late: m.late,
        entries: mine.filter(p => p.month === m.month).map(p => ({ id: p.id, linkId: p.linkId || '', date: p.date, kind: p.kind, mode: p.mode || '', receiptNo: p.receiptNo || '', amountPaise: p.amountPaise, lateFeePaise: p.lateFeePaise || 0,
          otherGroup: (p.other && p.other.groupId !== group.id && p.other.groupName) || '', otherMonth: (p.other && p.other.month) || 0 })) };
    });
    const last = held.filter(a => a.type === 'auction').sort((a, b) => b.month - a.month)[0], open = d.months.find(m => !held.some(a => a.month === m.month));
    // Who can bid is the bidding room's rule: not a member who has won here (the company's own member can win again), nor one with bad debt before the last month.
    // Dues in the group do not stop a bid; they can be taken off the payout.
    const lock = !open ? 'done' : member.isCompany ? '' : won.length ? 'won' : badDebtPaise > 0 && member.kind !== 'seat' && open.month !== group.months ? 'debt' : '';
    // For the printed statement: the guarantor's name and whether they are verified (never their phone or the notes). The company's own places need none.
    const gu = guarantorOf(group, member.id), guarantor = { name: gu.name, verified: gu.verified, notNeeded: !!member.isCompany || member.kind === 'seat' };
    return { group: { ...d.group, status: group.status }, paymentPlan: d.plan.paymentPlan, guarantor, extraGraceDays: d.extraGraceDays, graceNote: d.graceNote, lateFeePaise: d.lateFeePaise, lateFeeChargedPaise: months.reduce((t, m) => t + m.late.chargedPaise, 0), basePaise: Math.floor(group.valuePaise / group.months), paidPaise: d.paidPaise, shortPaise: d.shortPaise, advancePaise: d.advanceBalancePaise,
      dividendPaise: months.reduce((t, m) => t + m.dividendPaise, 0), months, won,
      auction: { month: open ? open.month : 0, date: open ? open.date : '', lock, badDebtPaise, lastMonth: last ? last.month : 0, lastBidPaise: last ? last.auctionPaise : 0,
        floorPaise: last ? last.commissionPaise : 0 } };
  });
}

module.exports = { memberPassbook };
