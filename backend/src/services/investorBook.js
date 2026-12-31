// Investor Borrowings: what is owed to each investor, worked out from the borrowing and its payments. Pure (no database), integer paise.
// The interest is the loans' own 30-Day Standard Cycle (./financeInterest, method 'cycle30'): borrowed on 15 Dec, the first cycle is 15 Dec to 14 Jan and a full cycle is exactly
// principal × rate; part of a cycle is by the day ÷ 30, the first day counted. Principal returned inside a cycle lowers the interest from the next day. Rounded to the rupee.
'use strict';
const I = require('./financeInterest');
const { nameKey } = require('./clientLedger');

const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
const posted = list => list.filter(p => p.status === 'posted');
const termsOf = b => ({ method: 'cycle30', principalPaise: b.principalPaise, interestStartDate: b.startDate, rates: [{ fromPeriod: 1, rateBp: b.rateBp, ratePeriod: 'month' }], precision: 'rupee', rounding: 'half_up' });
const eventsOf = (b, pays) => [{ date: b.startDate, deltaPaise: b.principalPaise }, ...posted(pays).filter(p => p.principalPaise > 0).map(p => ({ date: p.date, deltaPaise: -p.principalPaise }))];
const fullCycle = (principalPaise, rateBp) => I.interestFor(termsOf({ principalPaise, rateBp, startDate: '2026-01-01' }), [{ date: '2026-01-01', deltaPaise: principalPaise }], 1).amountPaise;

// Interest earned up to the end of `date`: the finished cycles (duePaise), and the days of the one running (runningPaise, runningDays).
function earned(b, pays, date) {
  const t = termsOf(b), ev = eventsOf(b, pays), done = I.duePeriods(t, ev, date), k = I.periodAt(t, date);
  if (!k) return { done, duePaise: 0, runningPaise: 0, runningDays: 0 };
  const left = I.balanceOn(ev, date), run = I.interestFor(t, left > 0 ? [...ev, { date, deltaPaise: -left }] : ev, k);
  return { done, duePaise: sum(done, p => p.amountPaise), runningPaise: run.amountPaise, runningDays: run.coveredDays };
}

// Where a borrowing stands on `date`. state: late (a cycle ended before today and is not paid) | due (ends today) | ok | settle (all principal returned, interest still to pay) | closed.
function standing(b, pays, date) {
  const t = termsOf(b), ev = eventsOf(b, pays), list = posted(pays), e = earned(b, pays, date);
  const interestPaidPaise = sum(list, p => p.interestPaise), leftPaise = b.principalPaise - sum(list, p => p.principalPaise);
  // With no principal left nothing more is earned, so the days up to the last return are owed at once.
  const owed = e.duePaise + (leftPaise > 0 ? 0 : e.runningPaise) - interestPaidPaise, duePaise = Math.max(0, owed), aheadPaise = Math.max(0, -owed);
  let paid = interestPaidPaise, since = '';
  for (const p of e.done) { if (paid < p.amountPaise) { since = p.to; break; } paid -= p.amountPaise; }
  const k = Math.max(1, I.periodAt(t, date)), c = I.interestFor(t, ev, k);
  const state = leftPaise <= 0 ? (duePaise > 0 ? 'settle' : 'closed') : duePaise <= 0 ? 'ok' : since < date ? 'late' : 'due';
  return { leftPaise, interestPaidPaise, tdsPaise: sum(list, p => p.tdsPaise), principalReturnedPaise: b.principalPaise - leftPaise, duePaise, aheadPaise, dueSince: duePaise > 0 ? since || date : '', daysLate: state === 'late' ? I.diffDays(since, date) : 0, state,
    fullPaise: fullCycle(leftPaise > 0 ? leftPaise : 0, b.rateBp), runningPaise: leftPaise > 0 ? e.runningPaise : 0, runningDays: leftPaise > 0 ? e.runningDays : 0,
    next: leftPaise > 0 ? { from: c.showFrom, to: c.to, amountPaise: Math.max(0, c.amountPaise - aheadPaise) } : null };
}

// The interest to fill in for a payment on `date`: what is owed; all the principal going back, also the days of the running cycle; nothing owed yet, this cycle's interest.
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
// (the oldest unpaid first). The lines add up to `standing`: principal = in − returned, interest = due − paid.
function ledgerLines(b, pays, date) {
  if (b.startDate > date) return [];
  const list = posted(pays).filter(p => p.date <= date), t = termsOf(b), ev = eventsOf(b, list), e = earned(b, list, date), left = b.principalPaise - sum(list, p => p.principalPaise);
  const base = { borrowingId: b.id, borrowingNo: b.no, ref: '', mode: '', reference: '', note: '', from: '', to: '', inPaise: 0, duePaise: 0, interestPaise: 0, tdsPaise: 0, principalPaise: 0 };
  const closed = left > 0 ? '' : list.filter(p => p.principalPaise > 0).map(p => p.date).sort().pop(), now = I.interestFor(t, ev, Math.max(1, I.periodAt(t, date)));
  const cycles = [...e.done, { ...now, amountPaise: closed ? e.runningPaise : now.amountPaise, running: !closed }].filter(c => c.amountPaise > 0).map(c => ({ ...c, to: closed && closed < c.to ? closed : c.to }));
  let k = 0, used = 0;
  const covered = paise => { const hit = []; let n = paise; while (n > 0 && k < cycles.length) { const take = Math.min(n, cycles[k].amountPaise - used); if (take > 0) hit.push(cycles[k]); n -= take; used += take; if (used >= cycles[k].amountPaise) { k++; used = 0; } } return hit.length ? { from: hit[0].showFrom, to: hit[hit.length - 1].to } : {}; };
  const paid = [...list].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0)).flatMap(p => { const at = { ...base, date: p.date, ref: p.voucherNo, mode: p.mode, reference: p.reference, note: p.note };
    return [p.interestPaise > 0 && { ...at, kind: 'interest', interestPaise: p.interestPaise, tdsPaise: p.tdsPaise, ...covered(p.interestPaise) }, p.principalPaise > 0 && { ...at, kind: 'principal', principalPaise: p.principalPaise }].filter(Boolean); });
  return [{ ...base, kind: 'borrowed', date: b.startDate, ref: b.no, inPaise: b.principalPaise, mode: b.mode, reference: b.reference, note: b.note },
    ...cycles.filter(c => !c.running).map(c => ({ ...base, kind: 'due', date: c.to, from: c.showFrom, to: c.to, duePaise: c.amountPaise })), ...paid].sort(byDate);
}
const ORDER = { borrowed: 0, due: 1 };
const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (ORDER[a.kind] ?? 2) - (ORDER[b.kind] ?? 2));

module.exports = { ledgerLines, byDate, standing, earned, fullCycle, interestToFill, investorKeys, posted };
