// Investor Borrowings: what is owed to each investor, worked out from the borrowing and its payments. Pure (no database), integer paise.
// Every cycle is 30 dates, the first day counted: borrowed on 1 Jan, the first is 1 to 30 Jan, due on 30 Jan, the next 31 Jan to 1 Mar. A full cycle is exactly principal × rate; part of
// one is by the day ÷ 30. The sums are the loans' (./financeInterest, method 'cycle30'), whose own first cycle ends a day later (15 Dec to 14 Jan); see termsOf. Principal returned inside a cycle lowers the interest from that very day: the old principal
// counts up to the day before. Returned on the cycle's last day, the day its interest falls due, the whole cycle counts. Rounded to the rupee.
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
const lastOfCycle = (b, date) => (I.diffDays(b.startDate, date) + 1) % I.CYCLE_DAYS === 0;
// The engine counts the day of a return on the old principal, so a return is given to it a day early, except on a cycle's last day.
const eventsOf = (b, pays) => [{ date: eve(b), deltaPaise: b.principalPaise }, ...posted(pays).filter(p => p.principalPaise > 0).map(p => ({ date: isDaily(b) || lastOfCycle(b, p.date) ? p.date : addDays(p.date, -1), deltaPaise: -p.principalPaise }))];
const fullCycle = (principalPaise, rateBp) => { const b = { principalPaise, rateBp, startDate: '2026-01-01' }; return I.interestFor(termsOf(b), eventsOf(b, []), FIRST).amountPaise; };

// Paid every day (payoutFrequency DAILY): one day's interest is principal × the 30-day rate ÷ 30, to the paisa, due from the day after the money came. The interest due on a date is for the day before it, so principal returned on a date lowers what falls due from the next date on; returned the very day it came, nothing is paid.
const isDaily = b => b.payoutFrequency === 'DAILY';
const dayInterest = (principalPaise, rateBp) => roundDiv(BigInt(Math.max(0, principalPaise)) * BigInt(rateBp), 300000n, 'half_up');
// Every day whose interest is due by `date`: [{ showFrom, to (the day), amountPaise }]. A day is earned on the principal held at the end of the day before.
function dailyPeriods(b, ev, date) {
  const back = ev.filter(e => e.deltaPaise < 0).sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0)), out = [];
  let held = b.principalPaise, i = 0;
  for (let to = addDays(b.startDate, 1); to <= date; to = addDays(to, 1)) {
    while (i < back.length && back[i].date < to) held += back[i++].deltaPaise;
    if (held <= 0) break;
    out.push({ showFrom: to, to, day: true, amountPaise: dayInterest(held, b.rateBp) });
  }
  return out;
}

// The borrowing as one stretch for each rate and schedule it had: a borrowing of its own, started the day those terms began, of the principal held then. until: the day the next begin.
// A monthly stretch always ends with a whole cycle (termStarts), a daily one on any day; its last day falls due on the first day of the next.
function stretches(b, pays) {
  const past = b.pastTerms || [], all = [...past, { from: b.termsFrom, rateBp: b.rateBp, rateUnit: b.rateUnit, payoutFrequency: b.payoutFrequency }];
  if (!past.length) return [{ ...b, until: '', pays }];
  const back = posted(pays);
  return all.map((t, i) => { const startDate = i ? t.from : b.startDate; return { ...b, rateBp: t.rateBp, rateUnit: t.rateUnit, payoutFrequency: t.payoutFrequency, startDate, until: i + 1 < all.length ? all[i + 1].from : '',
    principalPaise: b.principalPaise - sum(back.filter(p => p.date < startDate), p => p.principalPaise), pays: back.filter(p => p.date >= startDate) }; });
}
const upTo = (list, date) => { const on = list.filter(s => s.startDate <= date); return on.length ? on : list.slice(0, 1); };
// The borrowing with the rate and schedule it had on `date`.
const termsAt = (b, date) => { const s = upTo(stretches(b, []), date).pop(); return { ...b, rateBp: s.rateBp, rateUnit: s.rateUnit, payoutFrequency: s.payoutFrequency }; };
function earned(b, pays, date) {
  const list = upTo(stretches(b, pays), date), now = list.pop(), e = earnedIn(now, now.pays, date);
  const before = list.flatMap(s => { const last = isDaily(s) ? s.until : addDays(s.until, -1); return earnedIn(s, s.pays, last < date ? last : date).done; });
  return before.length ? { ...e, done: [...before, ...e.done], duePaise: sum(before, p => p.amountPaise) + e.duePaise } : e;
}
// The days a new rate or schedule may begin: whole cycles stay whole, so for a monthly one the first day of a cycle, up to the next one to begin; for a daily one any day up to `date` (any: true).
// suggested: the first cycle not paid in full, so interest already paid stays as it was; from the start when none was paid yet.
function termStarts(b, pays, date) {
  const now = stretches(b, pays).pop(), from = now.startDate, paid = sum(posted(pays), p => p.interestPaise), days = [b.startDate];
  if (b.principalPaise - sum(posted(pays), p => p.principalPaise) <= 0) return { any: false, days, suggested: b.startDate };
  if (isDaily(now)) return { any: true, from, to: from > date ? from : date, days, suggested: !paid ? b.startDate : from > date ? from : date };
  let d = from;
  for (; d <= date; d = addDays(d, I.CYCLE_DAYS)) if (d !== b.startDate) days.push(d);
  days.push(d);
  const e = earned(b, pays, date);
  let left = paid, open = '';
  for (const c of [...e.done, e.next]) { if (left < c.amountPaise) { open = c.showFrom; break; } left -= c.amountPaise; }
  return { any: false, days, suggested: !paid ? b.startDate : open ? days.filter(x => x <= open).pop() : d };
}

// Interest earned in one stretch up to the end of `date`: the finished cycles or days (duePaise), and the days of the cycle running (runningPaise, runningDays). next: the cycle or day falling due next.
function earnedIn(b, pays, date) {
  const t = termsOf(b), ev = eventsOf(b, pays), left = I.balanceOn(ev, date);
  if (isDaily(b)) {
    const done = dailyPeriods(b, ev, date), to = addDays(date, 1);
    return { done, duePaise: sum(done, p => p.amountPaise), runningPaise: 0, runningDays: 0, next: { showFrom: to, to, amountPaise: dayInterest(left, b.rateBp) } };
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
  const list = posted(pays), e = earned(b, pays, date), now = termsAt(b, date);
  const interestPaidPaise = sum(list, p => p.interestPaise), leftPaise = b.principalPaise - sum(list, p => p.principalPaise), held = Math.max(0, leftPaise), fullPaise = fullCycle(held, now.rateBp);
  // With no principal left nothing more is earned, so the days before the last return are owed at once.
  const owed = e.duePaise + (leftPaise > 0 ? 0 : e.runningPaise) - interestPaidPaise, duePaise = Math.max(0, owed), aheadPaise = Math.max(0, -owed);
  let paid = interestPaidPaise, since = '';
  for (const p of e.done) { if (paid < p.amountPaise) { since = p.to; break; } paid -= p.amountPaise; }
  const state = leftPaise <= 0 ? (duePaise > 0 ? 'settle' : 'closed') : duePaise <= 0 ? 'ok' : since < date ? 'late' : 'due';
  return { leftPaise, interestPaidPaise, tdsPaise: sum(list, p => p.tdsPaise), principalReturnedPaise: b.principalPaise - leftPaise, duePaise, aheadPaise, dueSince: duePaise > 0 ? since || date : '', daysLate: state === 'late' ? I.diffDays(since, date) : 0, state,
    fullPaise, payoutPaise: payout(now, held), runningPaise: leftPaise > 0 ? e.runningPaise : 0, runningDays: leftPaise > 0 ? e.runningDays : 0, next: leftPaise > 0 ? nextDue(now, e, leftPaise, aheadPaise) : null };
}
const payout = (b, principalPaise) => (isDaily(b) ? dayInterest(principalPaise, b.rateBp) : fullCycle(principalPaise, b.rateBp));

// The standing on `date` once `principalPaise` more is returned that day, before any interest is paid with it.
const withReturn = (b, pays, principalPaise, date) => standing(b, [...pays, { status: 'posted', date, principalPaise, interestPaise: 0, tdsPaise: 0 }], date);
// A cycle in which principal goes back on `date`: { from, before (days on the old principal), after (days on what is left), to, amountPaise (the cycle's whole interest) }; again: principal already
// went back in this cycle, so the days before are not all on one principal. null for a daily
// one, on a cycle's last day, or when nothing is left.
function splitOf(b, pays, principalPaise, date) {
  const hyp = [...pays, { status: 'posted', date, principalPaise, interestPaise: 0, tdsPaise: 0 }], n = earned(b, hyp, date).next;
  if (!(principalPaise > 0) || isDaily(termsAt(b, date)) || n.showFrom > date || n.amountPaise <= 0) return null;
  const before = I.diffDays(n.showFrom, date);
  return { from: n.showFrom, before, after: I.CYCLE_DAYS - before, to: n.to, amountPaise: n.amountPaise, again: posted(pays).some(p => p.principalPaise > 0 && p.date >= n.showFrom && p.date <= n.to) };
}

// The interest to fill in for a payment on `date`: what is owed; all the principal going back, also the days of the running cycle; nothing owed yet, the next cycle's or day's interest.
function interestToFill(b, pays, s, principalPaise, date) {
  const all = s.leftPaise > 0 && principalPaise >= s.leftPaise;
  if (all) return withReturn(b, pays, principalPaise, date).duePaise;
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
  const list = posted(pays).filter(p => p.date <= date), daily = isDaily(termsAt(b, date)), e = earned(b, list, date), left = b.principalPaise - sum(list, p => p.principalPaise);
  const base = { paymentId: '', borrowingId: b.id, borrowingNo: b.no, ref: '', mode: '', reference: '', note: '', from: '', to: '', days: 0, inPaise: 0, duePaise: 0, interestPaise: 0, tdsPaise: 0, principalPaise: 0 };
  const closed = left > 0 ? '' : list.filter(p => p.principalPaise > 0).map(p => p.date).sort().pop(), now = e.next;
  // Days paid ahead are named too, so the days to come are listed as far as the money reaches.
  const ahead = daily && !closed && now.amountPaise > 0 ? Math.min(3660, Math.ceil(Math.max(0, sum(list, p => p.interestPaise) - e.duePaise) / now.amountPaise)) : 0;
  const coming = Array.from({ length: Math.max(0, ahead - 1) }, (_, i) => { const to = addDays(now.to, i + 1); return { ...now, showFrom: to, to, running: true }; });
  const cycles = [...e.done, { ...now, amountPaise: closed ? e.runningPaise : now.amountPaise, running: !closed }, ...coming].filter(c => c.amountPaise > 0).map(c => (closed && closed < c.to ? { ...c, on: closed, to: addDays(closed, -1) } : c));
  let k = 0, used = 0;
  const covered = paise => { const hit = []; let n = paise; while (n > 0 && k < cycles.length) { const take = Math.min(n, cycles[k].amountPaise - used); if (take > 0) hit.push(cycles[k]); n -= take; used += take; if (used >= cycles[k].amountPaise) { k++; used = 0; } } return hit.length ? { from: hit[0].showFrom, to: hit[hit.length - 1].to } : {}; };
  const paid = [...list].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0)).flatMap(p => { const at = { ...base, paymentId: p.id, date: p.date, ref: p.voucherNo, mode: p.mode, reference: p.reference, note: p.note };
    return [p.interestPaise > 0 && { ...at, kind: 'interest', interestPaise: p.interestPaise, tdsPaise: p.tdsPaise, ...covered(p.interestPaise) }, p.principalPaise > 0 && { ...at, kind: 'principal', principalPaise: p.principalPaise }].filter(Boolean); });
  return [{ ...base, kind: 'borrowed', date: b.startDate, ref: b.no, inPaise: b.principalPaise, mode: b.mode, reference: b.reference, note: b.note },
    ...inRuns(cycles.filter(c => !c.running), new Set([...list.map(p => p.date), ...(from ? [addDays(from, -1)] : [])])).map(c => ({ ...base, kind: 'due', date: c.on || c.to, from: c.showFrom, to: c.to, days: c.days || 0, duePaise: c.amountPaise })), ...paid].sort(byDate);
}
// Days in a row with the same interest as one; a cycle stays a line of its own. stops: the dates a line must end on.
function inRuns(days, stops) {
  const out = [];
  for (const d of days) {
    const last = out[out.length - 1];
    if (!d.day) out.push(d);
    else if (last && last.each === d.amountPaise && !stops.has(last.to) && last.to.slice(0, 7) === d.to.slice(0, 7)) Object.assign(last, { to: d.to, days: last.days + 1, amountPaise: last.amountPaise + d.amountPaise });
    else out.push({ showFrom: d.showFrom, to: d.to, days: 1, each: d.amountPaise, amountPaise: d.amountPaise });
  }
  return out;
}
const ORDER = { borrowed: 0, due: 1 };
const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (ORDER[a.kind] ?? 2) - (ORDER[b.kind] ?? 2));

module.exports = { withReturn, splitOf, termsAt, termStarts, isDaily, payout, ledgerLines, byDate, standing, earned, fullCycle, interestToFill, investorKeys, posted };
