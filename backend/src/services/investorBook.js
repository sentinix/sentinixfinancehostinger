// Investor Borrowings: what is owed to each investor, worked out from the borrowing and its payments. Pure (no database), integer paise.
// Every cycle is 30 dates, the first day counted: borrowed on 1 Jan, the first is 1 to 30 Jan, due on 30 Jan, the next 31 Jan to 1 Mar. A full cycle is exactly principal × rate; part of
// one is by the day ÷ 30. The sums are the loans' (./financeInterest, method 'cycle30'), whose own first cycle ends a day later (15 Dec to 14 Jan); see termsOf. Principal returned inside a cycle lowers the interest from the next day. Rounded to the rupee.
'use strict';
const I = require('./financeInterest');
const { nameKey } = require('./clientLedger');
const { roundDiv } = require('./money');
const { addDays } = require('../utils/dates');

const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
const posted = list => list.filter(p => p.status === 'posted');
// A loan's first cycle takes in 31 dates, every later one 30. So that all of an investor's are 30, the terms begin one empty cycle early and the money counts from the eve of the start
// date: the borrowing's first cycle is the engine's FIRST one.
const FIRST = 2, eve = b => addDays(b.startDate, -1);
const termsOf = b => ({ method: 'cycle30', principalPaise: b.principalPaise, interestStartDate: addDays(eve(b), -I.CYCLE_DAYS), rates: [{ fromPeriod: 1, rateBp: b.rateBp, ratePeriod: 'month' }], precision: 'rupee', rounding: 'half_up' });
const eventsOf = (b, pays) => [{ date: eve(b), deltaPaise: b.principalPaise }, ...posted(pays).filter(p => p.principalPaise > 0).map(p => ({ date: p.date, deltaPaise: -p.principalPaise }))];
const fullCycle = (principalPaise, rateBp) => { const b = { principalPaise, rateBp, startDate: '2026-01-01' }; return I.interestFor(termsOf(b), eventsOf(b, []), FIRST).amountPaise; };

// Paid every day (payoutFrequency DAILY): one day's interest is principal × the 30-day rate ÷ 30, to the paisa, due from the day after the money came. Principal returned on a date still earns that date, as in a cycle; returned the very day it came, one day is paid.
const isDaily = b => b.payoutFrequency === 'DAILY';
const dayInterest = (principalPaise, rateBp) => roundDiv(BigInt(Math.max(0, principalPaise)) * BigInt(rateBp), 300000n, 'half_up');
// Every day whose interest is due by `date`: [{ showFrom, to (the day), amountPaise }]. A day is earned on the principal held at the end of the day before; the first day, on all of it.
function dailyPeriods(b, ev, date) {
  const back = ev.filter(e => e.deltaPaise < 0).sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0)), out = [];
  let held = b.principalPaise, i = 0;
  for (let to = addDays(b.startDate, 1); to <= date; to = addDays(to, 1)) {
    if (out.length) while (i < back.length && back[i].date < to) held += back[i++].deltaPaise;
    if (held <= 0) break;
    out.push({ showFrom: to, to, amountPaise: dayInterest(held, b.rateBp) });
  }
  return out;
}

// Interest earned up to the end of `date`: the finished cycles or days (duePaise), and the days of the cycle running (runningPaise, runningDays). next: the cycle or day falling due next.
function earned(b, pays, date) {
  const t = termsOf(b), ev = eventsOf(b, pays), left = I.balanceOn(ev, date);
  if (isDaily(b)) {
    const done = dailyPeriods(b, ev, date), first = date === b.startDate, to = addDays(date, 1);
    return { done, duePaise: sum(done, p => p.amountPaise), runningPaise: first ? dayInterest(b.principalPaise, b.rateBp) : 0, runningDays: first ? 1 : 0, next: { showFrom: to, to, amountPaise: dayInterest(first ? b.principalPaise : left, b.rateBp) } };
  }
  const done = I.duePeriods(t, ev, date).slice(FIRST - 1), k = date < b.startDate ? 0 : I.periodAt(t, date), next = I.interestFor(t, ev, Math.max(FIRST, k));
  if (!k) return { done, duePaise: 0, runningPaise: 0, runningDays: 0, next };
  const run = I.interestFor(t, left > 0 ? [...ev, { date, deltaPaise: -left }] : ev, k);
  return { done, duePaise: sum(done, p => p.amountPaise), runningPaise: run.amountPaise, runningDays: run.coveredDays, next };
}

// The next interest to fall due. Paid some days ahead (daily only), it is the first day not fully paid.
function nextDue(b, e, leftPaise, aheadPaise) {
  const n = e.next;
  if (!isDaily(b) || n.amountPaise <= 0 || aheadPaise < n.amountPaise) return { from: n.showFrom, to: n.to, amountPaise: Math.max(0, n.amountPaise - aheadPaise) };
  const day = dayInterest(leftPaise, b.rateBp);
  if (day <= 0) return { from: n.showFrom, to: n.to, amountPaise: 0 };
  const rest = aheadPaise - n.amountPaise, to = addDays(n.to, 1 + Math.floor(rest / day));
  return { from: to, to, amountPaise: day - rest % day };
}

// Where a borrowing stands on `date`. state: late (a cycle or day ended before today and is not paid) | due (ends today) | ok | settle (all principal returned, interest still to pay) | closed.
// fullPaise: the interest of 30 days on the principal held. payoutPaise: what is paid each time, a day's or a cycle's.
function standing(b, pays, date) {
  const list = posted(pays), e = earned(b, pays, date);
  const interestPaidPaise = sum(list, p => p.interestPaise), leftPaise = b.principalPaise - sum(list, p => p.principalPaise), held = Math.max(0, leftPaise), fullPaise = fullCycle(held, b.rateBp);
  // With no principal left nothing more is earned, so the days up to the last return are owed at once.
  const owed = e.duePaise + (leftPaise > 0 ? 0 : e.runningPaise) - interestPaidPaise, duePaise = Math.max(0, owed), aheadPaise = Math.max(0, -owed);
  let paid = interestPaidPaise, since = '';
  for (const p of e.done) { if (paid < p.amountPaise) { since = p.to; break; } paid -= p.amountPaise; }
  const state = leftPaise <= 0 ? (duePaise > 0 ? 'settle' : 'closed') : duePaise <= 0 ? 'ok' : since < date ? 'late' : 'due';
  return { leftPaise, interestPaidPaise, tdsPaise: sum(list, p => p.tdsPaise), principalReturnedPaise: b.principalPaise - leftPaise, duePaise, aheadPaise, dueSince: duePaise > 0 ? since || date : '', daysLate: state === 'late' ? I.diffDays(since, date) : 0, state,
    fullPaise, payoutPaise: payout(b, held), runningPaise: leftPaise > 0 ? e.runningPaise : 0, runningDays: leftPaise > 0 ? e.runningDays : 0, next: leftPaise > 0 ? nextDue(b, e, leftPaise, aheadPaise) : null };
}
const payout = (b, principalPaise) => (isDaily(b) ? dayInterest(principalPaise, b.rateBp) : fullCycle(principalPaise, b.rateBp));

// The interest to fill in for a payment on `date`: what is owed; all the principal going back, also the days of the running cycle; nothing owed yet, the next cycle's or day's interest.
function interestToFill(s, principalPaise) {
  const all = s.leftPaise > 0 && principalPaise >= s.leftPaise;
  if (all) return Math.max(0, s.duePaise + s.runningPaise - s.aheadPaise);
  return s.duePaise > 0 || !s.next ? s.duePaise : principalPaise > 0 ? 0 : s.next.amountPaise;
}

// One investor may have lent more than once: the same PAN, or the same name (unless the PANs differ), is one person. Answers Map(borrowing id -> key); the key is the name's own
// (services/clientLedger nameKey) wherever it can be, so the interest paid to the same name in the Expenses menu counts towards the same yearly TDS limit.
function investorKeys(borrowings) {
  const out = new Map(), byPan = new Map(), panOf = new Map();
  for (const b of borrowings) {
    let k = (b.pan && byPan.get(b.pan)) || nameKey(b.name) || b.id;
    if (b.pan && !byPan.has(b.pan)) { if (panOf.has(k) && panOf.get(k) !== b.pan) k += ' ' + b.pan; byPan.set(b.pan, k); panOf.set(k, b.pan); }
    out.set(b.id, k);
  }
  return out;
}

// Every line of a borrowing up to the end of `date`, oldest first, as its ledger reads. kind: borrowed | due (a cycle's interest falls due on its last day; when all the principal went
// back sooner, that day) | interest (paid, with its TDS) | principal (returned). One payment can be two lines. from and to: the cycle, or the cycles an interest payment covers
// (the oldest unpaid first). Daily interest would be a line a day, so the days in a row with the same interest are one line (`days` of them), cut at every payment, at a month's end and
// before `from` (the first date shown). The lines add up to `standing`: principal = in − returned, interest = due − paid.
function ledgerLines(b, pays, date, from = '') {
  if (b.startDate > date) return [];
  const list = posted(pays).filter(p => p.date <= date), daily = isDaily(b), e = earned(b, list, date), left = b.principalPaise - sum(list, p => p.principalPaise);
  const base = { borrowingId: b.id, borrowingNo: b.no, ref: '', mode: '', reference: '', note: '', from: '', to: '', days: 0, inPaise: 0, duePaise: 0, interestPaise: 0, tdsPaise: 0, principalPaise: 0 };
  const closed = left > 0 ? '' : list.filter(p => p.principalPaise > 0).map(p => p.date).sort().pop(), now = e.next;
  // Days paid ahead are named too, so the days to come are listed as far as the money reaches.
  const ahead = daily && !closed && now.amountPaise > 0 ? Math.min(3660, Math.ceil(Math.max(0, sum(list, p => p.interestPaise) - e.duePaise) / now.amountPaise)) : 0;
  const coming = Array.from({ length: Math.max(0, ahead - 1) }, (_, i) => { const to = addDays(now.to, i + 1); return { ...now, showFrom: to, to, running: true }; });
  const cycles = [...e.done, { ...now, amountPaise: closed ? e.runningPaise : now.amountPaise, running: !closed }, ...coming].filter(c => c.amountPaise > 0).map(c => ({ ...c, to: closed && closed < c.to ? closed : c.to })).map(c => (c.showFrom > c.to ? { ...c, showFrom: c.to } : c));
  let k = 0, used = 0;
  const covered = paise => { const hit = []; let n = paise; while (n > 0 && k < cycles.length) { const take = Math.min(n, cycles[k].amountPaise - used); if (take > 0) hit.push(cycles[k]); n -= take; used += take; if (used >= cycles[k].amountPaise) { k++; used = 0; } } return hit.length ? { from: hit[0].showFrom, to: hit[hit.length - 1].to } : {}; };
  const paid = [...list].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0)).flatMap(p => { const at = { ...base, date: p.date, ref: p.voucherNo, mode: p.mode, reference: p.reference, note: p.note };
    return [p.interestPaise > 0 && { ...at, kind: 'interest', interestPaise: p.interestPaise, tdsPaise: p.tdsPaise, ...covered(p.interestPaise) }, p.principalPaise > 0 && { ...at, kind: 'principal', principalPaise: p.principalPaise }].filter(Boolean); });
  return [{ ...base, kind: 'borrowed', date: b.startDate, ref: b.no, inPaise: b.principalPaise, mode: b.mode, reference: b.reference, note: b.note },
    ...(daily ? inRuns(cycles.filter(c => !c.running), new Set([...list.map(p => p.date), ...(from ? [addDays(from, -1)] : [])])) : cycles.filter(c => !c.running)).map(c => ({ ...base, kind: 'due', date: c.to, from: c.showFrom, to: c.to, days: c.days || 0, duePaise: c.amountPaise })), ...paid].sort(byDate);
}
// Days in a row with the same interest as one. stops: the dates a line must end on.
function inRuns(days, stops) {
  const out = [];
  for (const d of days) {
    const last = out[out.length - 1];
    if (last && last.each === d.amountPaise && !stops.has(last.to) && last.to.slice(0, 7) === d.to.slice(0, 7)) Object.assign(last, { to: d.to, days: last.days + 1, amountPaise: last.amountPaise + d.amountPaise });
    else out.push({ showFrom: d.showFrom, to: d.to, days: 1, each: d.amountPaise, amountPaise: d.amountPaise });
  }
  return out;
}
const ORDER = { borrowed: 0, due: 1 };
const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (ORDER[a.kind] ?? 2) - (ORDER[b.kind] ?? 2));

module.exports = { isDaily, payout, ledgerLines, byDate, standing, earned, fullCycle, interestToFill, investorKeys, posted };
