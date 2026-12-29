// The payment plan of one member's place in a chit group: they pay the month's instalment every day, every week, or once (monthly, as everyone did before plans). Pure (no
// database), integer paise.
//
// A plan changes nothing the member owes. The month's target is the central figure (chit value ÷ months − the same month's dividend, ./chitDues), and what they have paid is
// every entry of that month added up; dues, shortages, advances and reports do not know about plans. The plan only says how much should have come in by today:
//   rate      daily: target ÷ the group's collection days (30, or 26 without Sundays); weekly: target ÷ 4; monthly: the target. Rounded up to the next whole rupee.
//   expected  rate × the days or weeks gone in the collection month, never above the target; the whole target on its last day (a month may have fewer days than 30 or 26).
//   missed    the days or weeks not paid before today's (or this week's): 0 when only today's is still to come.
//   catch-up  expected − paid, never above what is left of the month; behind = catch-up ÷ rate, rounded up.
// The collection month runs from the day after a month's auction to the day of the next auction, or from the auction date itself to the day before the next one when the group
// counts its collection from the same day (group.countFrom, the Final report's own setting). The last month runs to what would be the next auction date.
// Until a month's auction is recorded its dividend is not known, so its target is the full share (estimated: true).
'use strict';
const { addDays, diffDays } = require('../utils/dates');

const PLANS = ['daily', 'weekly', 'monthly'], COLLECTION_DAYS = [30, 26], WEEKS = 4;
const collectionDaysOf = g => (COLLECTION_DAYS.includes(g.collectionDaysInMonth) ? g.collectionDaysInMonth : 30);
// The company's own member and the places it took over have no plan: nobody goes to collect from them.
const canPlan = m => !!m && !m.isCompany && m.kind !== 'seat';
const planOf = (group, member) => { const x = canPlan(member) && (group.memberPlans || []).find(p => p.memberId === member.id); return (x && x.paymentPlan) || 'monthly'; };
// What a screen sent: { plan } ('monthly' when nothing was sent) or { error }.
function readPlan(v) {
  const plan = v === undefined || v === null || v === '' ? 'monthly' : String(v).toLowerCase();
  return PLANS.includes(plan) ? { plan } : { error: 'Choose the payment plan: daily, weekly or monthly' };
}

// group: shaped (auctions: [date…], afterLast: what would be the auction date after the last one, countFrom).
function cycleOf(group, month) {
  const shift = group.countFrom === 'same' ? 0 : 1, next = group.auctions[month] || group.afterLast || addDays(group.auctions[month - 1], 30);
  return { month, start: addDays(group.auctions[month - 1], shift), end: addDays(next, shift - 1) };
}
// The month being collected on a day: the latest whose collection month has begun; month 1 before that.
function currentCycle(group, day) {
  let month = 1;
  for (let m = 2; m <= group.months; m++) if (cycleOf(group, m).start <= day) month = m;
  return cycleOf(group, month);
}
const isSunday = d => new Date(d + 'T00:00:00Z').getUTCDay() === 0;
// The days, weeks or months of the plan gone by (today counted), out of how many.
function elapsedOf(plan, { start, end }, day, collectionDays) {
  const of = plan === 'daily' ? collectionDays : plan === 'weekly' ? WEEKS : 1;
  if (day < start) return { elapsed: 0, of };
  if (day >= end || plan === 'monthly') return { elapsed: of, of };
  const days = diffDays(start, day) + 1;
  if (plan === 'weekly') return { elapsed: Math.min(of, Math.ceil(days / 7)), of };
  let n = days;
  if (collectionDays === 26) { n = 0; for (let i = 0; i < days; i++) if (!isSunday(addDays(start, i))) n++; }
  return { elapsed: Math.min(of, n), of };
}
const wholeRupee = (paise, parts) => Math.ceil(paise / (parts * 100)) * 100;

// One member's month being collected. months: their months from groupLedger. today: 'YYYY-MM-DD'.
function planProgress({ group, member, months, today }) {
  const paymentPlan = planOf(group, member), cycle = currentCycle(group, today), c = months[cycle.month - 1];
  const targetPaise = c.duePaise, paidPaise = Math.max(0, c.paidPaise), remainingPaise = Math.max(0, targetPaise - paidPaise);
  const { elapsed, of } = elapsedOf(paymentPlan, cycle, today, collectionDaysOf(group));
  const ratePaise = paymentPlan === 'monthly' ? targetPaise : Math.min(targetPaise, wholeRupee(targetPaise, of));
  const expectedPaise = elapsed >= of ? targetPaise : Math.min(targetPaise, ratePaise * elapsed);
  const catchUpPaise = Math.min(remainingPaise, Math.max(0, expectedPaise - paidPaise));
  // What should have come in before today (daily) or before this week (weekly); once the collection month is over, all of it.
  const before = today > cycle.end ? of : paymentPlan === 'daily' ? elapsedOf(paymentPlan, cycle, addDays(today, -1), collectionDaysOf(group)).elapsed : Math.max(0, elapsed - 1);
  const missedPaise = Math.max(0, (before >= of ? targetPaise : Math.min(targetPaise, ratePaise * before)) - paidPaise);
  return { paymentPlan, month: cycle.month, start: cycle.start, end: cycle.end, elapsed, of, estimated: !c.isDue, targetPaise, paidPaise, remainingPaise, ratePaise, expectedPaise,
    catchUpPaise, missed: ratePaise ? Math.ceil(missedPaise / ratePaise) : 0, behind: ratePaise ? Math.ceil(catchUpPaise / ratePaise) : 0,
    previousShortPaise: months.reduce((t, x) => t + (x.month < cycle.month ? x.overduePaise : 0), 0) };   // earlier months' shortage: apart, never in the catch-up
}

// How far a member is ahead of their own plan on a day: a daily or weekly member's money above what should have come in by then, less any earlier month's shortage, and
// how many whole days or weeks that is. A monthly member's is their advance. advancePaise: the member's advance from groupLedger (money of a month not finalized is in it).
function aheadOfPlan({ group, member, months, advancePaise, today }) {
  const p = planProgress({ group, member, months, today });
  if (p.paymentPlan === 'monthly') return { paymentPlan: p.paymentPlan, aheadPaise: advancePaise, aheadBy: 0 };
  const later = advancePaise - months[p.month - 1].advancePaise + Math.max(0, p.paidPaise - p.targetPaise);   // for the months after this one, and above this month's target
  const aheadPaise = Math.max(0, later + Math.max(0, Math.min(p.paidPaise, p.targetPaise) - p.expectedPaise) - p.previousShortPaise);
  return { paymentPlan: p.paymentPlan, aheadPaise, aheadBy: p.ratePaise ? Math.floor(aheadPaise / p.ratePaise) : 0 };
}

module.exports = { PLANS, COLLECTION_DAYS, collectionDaysOf, planOf, readPlan, cycleOf, planProgress, aheadOfPlan };
