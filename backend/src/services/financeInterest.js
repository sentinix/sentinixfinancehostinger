// Finance: the interest engine. Pure (no database), integer paise and BigInt only, one rounding per period, so every figure can be
// recomputed from the loan's own terms and its principal movements and always gives the same answer.
//
// Interest periods run month by month from the interest start date to each due date: the first due date is the first `dueDay` of a
// month after the start (the month's last day when it is shorter), then the same day every month. So a loan starting 15 Jan with
// interest due on the 5th has a short first period 15 Jan → 5 Feb (21 of 31 days) and then 5 Feb → 5 Mar, 5 Mar → 5 Apr…; with no due day
// the start's own day is used and every period is a full month. A period's interest falls due on its last day.
//
// Methods (each loan keeps its own, with its own rate history):
//   cycle30   30-Day Standard Cycle (Tamil Nadu vaddi): interest falls due every 30 days after the interest start date, never on a day of the
//             month. A full cycle is exactly principal × monthly rate; any part of it (early closure, principal repaid inside the cycle) is
//             counted by the day ÷ 30, whatever the month. The day the loan is given is not counted, the day it is paid back is: given on
//             15 Dec, the cycles are 15 Dec – 14 Jan, 15 Jan – 13 Feb, 14 Feb – 15 Mar… (30 days each; `showFrom` is the first day shown).
//   flat      Original principal × monthly rate, every period while any principal is outstanding at the start of the period.
//   reducing  Principal outstanding at the start of the period × monthly rate (a repayment lowers the interest from the next period).
//   daily     Simple interest day by day on the principal outstanding that day: balance × annual rate ÷ the day-count base
//             (365, 360, or actual: 366 in a leap year). A monthly rate is 12 × that a year; a daily rate is used as it is.
// A part period (a short first period, the period the principal is paid off in, or the period cut by the maturity date when interest
// stops at maturity) is charged as a full month or prorated by days (`partialMonth`); the daily method is always by the day.
// Compound interest is not offered: the business rules have not approved it (docs/business-rules.md, Finance).
'use strict';
const { roundDiv, formatINR } = require('./money');

const CYCLE_DAYS = 30;
const METHODS = ['cycle30', 'flat', 'reducing', 'daily'];
const RATE_PERIODS = ['month', 'year', 'day'];
const DAY_COUNTS = ['act_365', 'act_360', 'act_act'];
const PARTIAL = ['full', 'prorate'];
const PRECISIONS = ['paise', 'rupee'];
const ROUNDINGS = ['half_up', 'half_even', 'floor', 'ceil'];

const isDate = s => { if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false; const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };
const toUTC = s => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
const fromUTC = t => new Date(t).toISOString().slice(0, 10);
const diffDays = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 864e5);   // b − a
const addDays = (s, n) => fromUTC(toUTC(s) + n * 864e5);
const lastDayOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();      // m is 1 to 12
const pad = n => String(n).padStart(2, '0');
// The `day` of the month that is `n` months after year-month (y, m), clamped to that month's last day. Always counted from the same
// anchor, so a due day of 31 gives 31 Jan, 28/29 Feb, 31 Mar… and never drifts to the 28th.
const onDay = (y, m, n, day) => { const t = (m - 1) + n, yy = y + Math.floor(t / 12), mm = (((t % 12) + 12) % 12) + 1; return `${yy}-${pad(mm)}-${pad(Math.min(day, lastDayOf(yy, mm)))}`; };
const isLeap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
// The date `months` months after `date`, on the same day (clamped to the month's end): the maturity of a loan given for that many months.
const addMonths = (date, months) => onDay(Number(date.slice(0, 4)), Number(date.slice(5, 7)), months, Number(date.slice(8, 10)));

const dueDayOf = t => t.dueDay || Number(t.interestStartDate.slice(8, 10));
// The first due date: the first `dueDay` strictly after the interest start date.
function firstDue(t) {
  const s = t.interestStartDate, y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), d = dueDayOf(t);
  const here = onDay(y, m, 0, d);
  return here > s ? { y, m, n: 0 } : { y, m, n: 1 };
}
// Period k (1, 2, 3…): { periodNo, from, to (its due date, not included in the period), days, monthDays (the days in the full month ending
// on the due date, which a part period is prorated against) }.
function periodOf(t, k) {
  if (t.method === 'cycle30') {
    const from = addDays(t.interestStartDate, CYCLE_DAYS * (k - 1)), to = addDays(from, CYCLE_DAYS);
    return { periodNo: k, from, showFrom: k === 1 ? from : addDays(from, 1), to, dueDate: to, days: CYCLE_DAYS, monthDays: CYCLE_DAYS };
  }
  const f = firstDue(t), d = dueDayOf(t);
  const due = n => onDay(f.y, f.m, f.n + n - 1, d);
  const to = due(k), from = k === 1 ? t.interestStartDate : due(k - 1);
  const monthStart = onDay(Number(to.slice(0, 4)), Number(to.slice(5, 7)), -1, d);
  return { periodNo: k, from, showFrom: from, to, dueDate: to, days: diffDays(from, to), monthDays: diffDays(monthStart, to) };
}
// The period a date falls in (from ≤ date < to), or 0 before the interest start date.
function periodAt(t, date) {
  if (date < t.interestStartDate) return 0;
  if (t.method === 'cycle30') return Math.floor(diffDays(t.interestStartDate, date) / CYCLE_DAYS) + 1;
  const f = firstDue(t), y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7));
  let k = Math.max(1, (y - f.y) * 12 + (m - f.m) - f.n);   // a close guess, then step to the exact period
  while (k > 1 && periodOf(t, k).from > date) k--;
  while (periodOf(t, k).to <= date) k++;
  return k;
}

// Principal outstanding at the end of `date` (movements dated that day included). events: [{ date, deltaPaise }].
const balanceOn = (events, date) => events.reduce((s, e) => (e.date <= date ? s + e.deltaPaise : s), 0);
// The rate in force for period k: the last change that starts on or before it.
function rateFor(t, k) {
  const list = [...(t.rates || [])].sort((a, b) => a.fromPeriod - b.fromPeriod);
  let r = list[0];
  for (const x of list) if (x.fromPeriod <= k) r = x;
  return r;
}
const pctText = bp => (bp / 100).toFixed(2).replace(/\.?0+$/, '') + '%';
const rateText = r => `${pctText(r.rateBp)} a ${r.ratePeriod}`;

// Rounds num ÷ den once, to paise or to whole rupees.
function roundAmount(num, den, t) {
  const mode = t.rounding || 'half_up';
  return t.precision === 'rupee' ? roundDiv(num, den * 100n, mode) * 100 : roundDiv(num, den, mode);
}

// Where interest stops inside [from, to): when the principal is fully repaid, or at maturity when interest stops there.
function stopIn(t, events, from, to) {
  let end = to;
  if (t.maturityDate && !t.accrueAfterMaturity && t.maturityDate < end) end = t.maturityDate > from ? t.maturityDate : from;
  if (balanceOn(events, from) <= 0) return from;   // nothing outstanding when the period starts (the interest start is never before the money is given)
  {
    const later = [...new Set(events.filter(e => e.date > from && e.date < end).map(e => e.date))].sort();
    for (const d of later) if (balanceOn(events, d) <= 0) { end = d; break; }
  }
  return end;
}

// The interest of period k, with everything needed to explain it.
function interestFor(t, events, k) {
  const p = periodOf(t, k), r = rateFor(t, k);
  const out = { ...p, method: t.method, rateBp: r.rateBp, ratePeriod: r.ratePeriod, basePaise: 0, coveredDays: 0, amountPaise: 0, formula: '' };
  const end = stopIn(t, events, p.from, p.to), covered = Math.max(0, diffDays(p.from, end));
  out.coveredDays = covered; out.coveredTo = end;
  if (!covered) { out.formula = 'No interest: no principal outstanding in this period'; return out; }
  if (t.method === 'cycle30') {
    // Principal × days on each balance, over 30: one exact fraction, rounded once, so a full cycle on one balance is exactly the monthly rate.
    const cuts = [...new Set([p.from, end, ...events.filter(e => e.date > p.from && e.date < end).map(e => e.date)])].sort(), parts = [];
    let num = 0n;
    for (let i = 0; i < cuts.length - 1; i++) {
      const bal = Math.max(0, balanceOn(events, cuts[i])), days = diffDays(cuts[i], cuts[i + 1]), last = parts[parts.length - 1];
      num += BigInt(bal) * BigInt(days);
      if (last && last.bal === bal) last.days += days; else parts.push({ bal, days });
    }
    const yearly = r.ratePeriod === 'year', dayWord = n => `${n} day${n === 1 ? '' : 's'}`;
    out.basePaise = Math.max(0, balanceOn(events, p.from));
    out.amountPaise = roundAmount(num * BigInt(r.rateBp), 10000n * BigInt(CYCLE_DAYS) * (yearly ? 12n : 1n), t);
    out.fraction = covered === CYCLE_DAYS ? '1 cycle' : `${covered}/${CYCLE_DAYS} days`;
    const rate = `${rateText(r)}${yearly ? ' ÷ 12' : ''}`;
    out.formula = parts.length > 1 ? `(${parts.map(x => `${formatINR(x.bal)} × ${dayWord(x.days)}`).join(' + ')}) × ${rate} ÷ ${CYCLE_DAYS} = ${formatINR(out.amountPaise)}`
      : `${formatINR(parts[0].bal)} × ${rate}${covered === CYCLE_DAYS ? '' : ` × ${out.fraction}`} = ${formatINR(out.amountPaise)}${covered === CYCLE_DAYS ? ` (${CYCLE_DAYS} days)` : ''}`;
    return out;
  }
  if (t.method === 'daily') {
    // Piecewise-constant balance; one exact fraction, rounded once.
    const cuts = [...new Set([p.from, end, ...events.filter(e => e.date > p.from && e.date < end).map(e => e.date)])].sort();
    let num = 0n, den;
    const mult = r.ratePeriod === 'month' ? 12n : 1n;
    const lines = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i], b = cuts[i + 1], bal = BigInt(Math.max(0, balanceOn(events, a))), days = diffDays(a, b);
      if (!days) continue;
      if (r.ratePeriod === 'day') num += bal * BigInt(days) * BigInt(r.rateBp);
      else if (t.dayCount === 'act_act') {
        // Days in a leap year count 1/366 of a year, the others 1/365.
        let leap = 0, plain = 0;
        for (let d = a; d < b; d = addDays(d, 1)) (isLeap(Number(d.slice(0, 4))) ? leap++ : plain++);
        num += bal * BigInt(r.rateBp) * mult * (BigInt(plain) * 366n + BigInt(leap) * 365n);
      } else num += bal * BigInt(days) * BigInt(r.rateBp) * mult;
      if (bal > 0n) lines.push(`${formatINR(Number(bal))} × ${days} day${days === 1 ? '' : 's'}`);
    }
    den = r.ratePeriod === 'day' ? 10000n : t.dayCount === 'act_act' ? 10000n * 365n * 366n : 10000n * (t.dayCount === 'act_360' ? 360n : 365n);
    out.basePaise = Math.max(0, balanceOn(events, p.from));
    out.amountPaise = roundAmount(num, den, t);
    const base = r.ratePeriod === 'day' ? 'a day' : t.dayCount === 'act_360' ? '÷ 360' : t.dayCount === 'act_act' ? '÷ 365/366' : '÷ 365';
    out.formula = `(${lines.join(' + ')}) × ${rateText(r)}${r.ratePeriod === 'month' ? ' (× 12 a year)' : ''} ${r.ratePeriod === 'day' ? '' : base} = ${formatINR(out.amountPaise)}`.replace(/\s+/g, ' ');
    return out;
  }
  const base = t.method === 'flat' ? t.principalPaise : Math.max(0, balanceOn(events, p.from));
  out.basePaise = base;
  const full = covered >= p.monthDays || t.partialMonth === 'full';
  const [fn, fd] = full ? [1n, 1n] : [BigInt(covered), BigInt(p.monthDays)];
  const perMonthDen = r.ratePeriod === 'year' ? 12n : 1n;
  out.amountPaise = roundAmount(BigInt(base) * BigInt(r.rateBp) * fn, 10000n * perMonthDen * fd, t);
  out.fraction = full ? '1 month' : `${covered}/${p.monthDays} days`;
  out.formula = `${formatINR(base)} × ${rateText(r)}${r.ratePeriod === 'year' ? ' ÷ 12' : ''} × ${out.fraction} = ${formatINR(out.amountPaise)}`;
  return out;
}

// Every period that has ended by `asOf` (its due date on or before it), with its interest: what the books should hold.
function duePeriods(t, events, asOf) {
  const out = [];
  if (!t.interestStartDate || asOf < t.interestStartDate) return out;
  for (let k = 1; ; k++) {
    const p = periodOf(t, k);
    if (p.to > asOf) break;
    if (t.maturityDate && !t.accrueAfterMaturity && p.from >= t.maturityDate) break;
    out.push(interestFor(t, events, k));
    if (k > 1200) break;   // a hundred years: a guard, never reached by a real loan
  }
  return out;
}

// A preview of the first `count` periods for a loan not yet given (or the next ones of a running loan), on the principal as it stands.
function schedule(t, events, count = 12, fromPeriod = 1) {
  const out = [];
  for (let k = fromPeriod; k < fromPeriod + count; k++) {
    const p = periodOf(t, k);
    if (t.maturityDate && !t.accrueAfterMaturity && p.from >= t.maturityDate) break;
    out.push(interestFor(t, events, k));
  }
  return out;
}

module.exports = { CYCLE_DAYS, METHODS, RATE_PERIODS, DAY_COUNTS, PARTIAL, PRECISIONS, ROUNDINGS, isDate, diffDays, addDays, addMonths, periodOf, periodAt, balanceOn, rateFor, interestFor, duePeriods, schedule, pctText };
