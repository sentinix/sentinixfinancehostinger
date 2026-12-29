// The internal late interest reference: what the delay of each unpaid instalment would come to at 1.5% a month. For the managers only: it is never charged, never stored, and no
// balance, passbook, receipt or message reads it. (The late fee members do pay, in groups that turned it on, is ./chitLateFee.) Pure (no database), integer paise.
//
//   interest = the instalment's unpaid amount today × 1.5% × days ÷ 30 (simple interest): for the days late so far, and for 10, 20 and 30 days (0.5%, 1.0% and 1.5%).
// Days are counted from the auction date, or the day the auction was really held when that is later; for a member on a daily or weekly plan, from the last day of that collection
// month (./chitPlan). Grace days are not taken off: they put off a late fee, not the cost of the delay. Only months whose auction is recorded, as in every dues figure (./chitDues).
'use strict';
const { diffDays } = require('../utils/dates');
const { planOf, cycleOf } = require('./chitPlan');

const RATE_BP = 150, MONTH_DAYS = 30, MARKS = [10, 20, 30];
const interestFor = (paise, days) => Math.round(paise * RATE_BP * days / (10000 * MONTH_DAYS));

function lateFrom({ group, member, month, auctions }) {
  const held = auctions.filter(a => a.status === 'held' && a.month === month).reduce((d, a) => (a.date > d ? a.date : d), group.auctions[month - 1] || '');
  const end = planOf(group, member) === 'monthly' ? '' : cycleOf(group, month).end;
  return end > held ? end : held;
}

// One member's unpaid instalments of a group. months: the member's months from groupLedger. Answers { rows, notLatePaise }: notLatePaise is unpaid but not late yet.
function memberInterest({ group, member, months, auctions, today }) {
  const rows = []; let notLatePaise = 0;
  for (const c of months) {
    if (!(c.overduePaise > 0)) continue;
    const from = lateFrom({ group, member, month: c.month, auctions }), days = diffDays(from, today);
    if (days <= 0) { notLatePaise += c.overduePaise; continue; }
    rows.push({ month: c.month, from, days, unpaidPaise: c.overduePaise, interestPaise: interestFor(c.overduePaise, days), marks: MARKS.map(d => interestFor(c.overduePaise, d)) });
  }
  return { rows, notLatePaise };
}

module.exports = { RATE_BP, MARKS, interestFor, memberInterest };
