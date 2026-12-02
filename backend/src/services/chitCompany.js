// Company auctions in the simple Chit menu: an auction won by a company member (a member marked "Is company"). The company takes the prize and lends it out:
// what it gives out is recorded as disbursements, and what comes back later (in parts, or at the final month) as recoveries, each allocated to the auctions it belongs to.
// Pure (no database). All money in integer paise. Everything is seen from the company's side:
//
//   principal lent        = what the disbursements say was lent (gross), never assumed from the auction amount or the net payable;
//   interest kept upfront = interest deducted from the money given out at disbursement (so cash out = principal − interest kept);
//   principal recovered   = cash received against principal;      interest received = cash received against interest;
//   interest waived       = interest let go at a recovery (no cash); written off = principal let go or an approved cost (no cash, needs a reason);
//   outstanding principal = principal lent − principal recovered − written off (never below nothing);
//   interest charged      = the interest the terms give on the principal outstanding, to a date (services/financeInterest.js: flat, reducing or daily);
//   interest due          = interest charged − interest kept − interest received − interest waived (never below nothing);
//   realized gain / loss  = interest kept + interest received − written off. Principal lent and recovered are never profit or loss: they only move money;
//   expected gain / loss  = realized + interest still due (if it is all collected); principal at risk = the outstanding principal of an auction past its recovery date.
// Cash: cash out = principal lent − interest kept; cash in = principal recovered + interest received. When an auction is settled, cash in − cash out = realized.
// Ordinary chit figures (dues, dividends, payouts, commission) are not touched here: they stay with the group (services/chitAuction.js, chitDues.js, chitReport.js).
'use strict';
const I = require('./financeInterest');
const { toPaise } = require('./money');

const INTEREST_METHODS = ['none', 'flat', 'reducing', 'daily'];
const RATE_PERIODS = ['month', 'year'];
const STATUS = { PENDING: 'pending', PARTIAL: 'partial', SETTLED: 'settled' };
const STATUS_TEXT = { pending: 'Pending', partial: 'Partially settled', settled: 'Settled' };
const MODES = ['cash', 'upi', 'bank'];
const text = (v, max = 200) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max);
const blank = v => v === '' || v == null || /^0*(\.0*)?$/.test(String(v).replace(/,/g, '').trim());
const money = (v, what, errors) => { if (blank(v)) return 0; try { const p = toPaise(String(v).replace(/,/g, '')); if (p < 0) throw new Error(); return p; } catch (e) { errors.push(`Enter ${what} as an amount of money`); return 0; } };

// The company terms of an auction: { reference?, interestMethod, ratePct, ratePeriod, interestFrom?, interestTo?, dueDate?, notes? } -> { value, errors }.
// interestFrom blank: interest runs from the first disbursement. interestTo blank: until the principal is recovered. dueDate: when the money should be back (for "at risk").
function readTerms(b = {}) {
  const errors = [], v = {};
  v.reference = text(b.reference, 60);
  if (b.interestMethod && !INTEREST_METHODS.includes(b.interestMethod)) errors.push('Choose how interest is worked out: none, flat, reducing or daily');
  v.interestMethod = INTEREST_METHODS.includes(b.interestMethod) ? b.interestMethod : 'none';
  v.ratePeriod = RATE_PERIODS.includes(b.ratePeriod) ? b.ratePeriod : 'month';
  v.rateBp = 0;
  if (v.interestMethod !== 'none') {
    try { v.rateBp = toPaise(String(b.ratePct == null ? '' : b.ratePct).trim() || 'x'); } catch (e) { errors.push('Enter the interest rate as a percentage, for example 1.5'); }
    if (v.rateBp <= 0 || v.rateBp > 10000) errors.push('The interest rate must be more than 0% and at most 100%');
  }
  for (const k of ['interestFrom', 'interestTo', 'dueDate']) { v[k] = text(b[k], 10); if (v[k] && !I.isDate(v[k])) errors.push('Choose a valid date'); }
  if (v.interestFrom && v.interestTo && v.interestTo <= v.interestFrom) errors.push('Interest must stop after it starts');
  v.notes = text(b.notes, 300);
  return { value: v, errors };
}
const termsText = t => (!t || t.interestMethod === 'none' ? 'No interest' : `${I.pctText(t.rateBp)} a ${t.ratePeriod}, ${t.interestMethod}${t.interestFrom ? ` from ${t.interestFrom}` : ' from the first disbursement'}${t.interestTo ? ` to ${t.interestTo}` : ''}`);

// A settlement entry from the screen: { kind: 'disbursement' | 'recovery', date, chitMonth?, mode, reference?, note?, supportingRef?, requestKey?,
// allocations: [{ auctionId, principal, interest, interestDeduction, otherDeduction, otherReason }] } (amounts in ₹) -> { value, errors }. The cash is worked out from the allocations.
function readEntry(b = {}, today) {
  const errors = [], v = {};
  v.kind = ['disbursement', 'recovery'].includes(b.kind) ? b.kind : (errors.push('Choose whether money was given out or received'), 'recovery');
  v.date = text(b.date, 10) || today;
  if (!I.isDate(v.date)) errors.push('Choose the date');
  else if (v.date > today) errors.push('The date cannot be in the future');
  v.chitMonth = Number(b.chitMonth) > 0 ? Math.floor(Number(b.chitMonth)) : 0;
  v.mode = String(b.mode || '').toLowerCase();
  v.reference = text(b.reference, 80); v.note = text(b.note, 300); v.supportingRef = text(b.supportingRef, 120);
  v.requestKey = text(b.requestKey, 60);
  const list = Array.isArray(b.allocations) ? b.allocations : [];
  if (!list.length) errors.push('Choose the company auction this money is for');
  if (list.length > 50) errors.push('At most 50 auctions in one entry');
  const seen = new Set();
  v.allocations = list.map((x, i) => {
    const a = x || {}, at = list.length > 1 ? `Line ${i + 1}: ` : '', e = [];
    const r = { auctionId: text(a.auctionId, 40), principalPaise: money(a.principal, 'the principal', e), interestPaise: v.kind === 'recovery' ? money(a.interest, 'the interest received', e) : 0,
      interestDeductionPaise: money(a.interestDeduction, v.kind === 'recovery' ? 'the interest waived' : 'the interest kept back', e),
      otherDeductionPaise: v.kind === 'recovery' ? money(a.otherDeduction, 'the other deduction', e) : 0, otherReason: text(a.otherReason, 200) };
    if (!r.auctionId) e.push('Choose the company auction');
    else if (seen.has(r.auctionId)) e.push('The same auction is chosen twice; put it on one line');
    seen.add(r.auctionId);
    if (r.otherDeductionPaise && r.otherReason.length < 5) e.push('Give the reason for the other deduction (at least 5 letters)');
    if (v.kind === 'disbursement') {
      if (!r.principalPaise) e.push('Enter the principal given out');
      if (r.interestDeductionPaise > r.principalPaise) e.push('The interest kept back cannot be more than the principal');
    } else if (!(r.principalPaise + r.interestPaise + r.interestDeductionPaise + r.otherDeductionPaise)) e.push('Enter an amount received, waived or deducted');
    errors.push(...e.map(m => at + m));
    return r;
  });
  v.cashPaise = v.allocations.reduce((t, r) => t + (v.kind === 'disbursement' ? r.principalPaise - r.interestDeductionPaise : r.principalPaise + r.interestPaise), 0);
  if (v.cashPaise > 0 && !MODES.includes(v.mode)) errors.push('Choose how the money was paid: cash, UPI or bank');
  if (!v.cashPaise) v.mode = '';
  return { value: v, errors };
}

// The principal movements of an auction, for the interest engine: + lent at a disbursement, − recovered or written off at a recovery.
// lines: [{ kind, date, principalPaise, otherDeductionPaise }] of the entries that stand.
const principalEvents = lines => lines.map(l => ({ date: l.date, deltaPaise: l.kind === 'disbursement' ? l.principalPaise : -(l.principalPaise + l.otherDeductionPaise) }))
  .filter(e => e.deltaPaise).sort((a, b) => a.date.localeCompare(b.date));

// The interest the terms give, from the start to `asOf` (not included), period by period, with the formula of each (services/financeInterest.js, prorated by days).
function interestCharged(terms, lines, asOf) {
  const events = principalEvents(lines), lent = lines.filter(l => l.kind === 'disbursement').reduce((t, l) => t + l.principalPaise, 0);
  if (!terms || terms.interestMethod === 'none' || !terms.rateBp || !events.length) return { chargedPaise: 0, periods: [] };
  const start = terms.interestFrom || events[0].date;
  let end = asOf;
  if (terms.interestTo && terms.interestTo < end) end = terms.interestTo;
  if (end <= start) return { chargedPaise: 0, periods: [] };
  const t = { principalPaise: lent, interestStartDate: start, dueDay: 0, method: terms.interestMethod, rates: [{ fromPeriod: 1, rateBp: terms.rateBp, ratePeriod: terms.ratePeriod }],
    dayCount: 'act_365', partialMonth: 'prorate', rounding: 'half_up', precision: 'paise', maturityDate: end, accrueAfterMaturity: false };
  const periods = [];
  for (let k = 1; k <= 1200; k++) {
    const p = I.periodOf(t, k);
    if (p.from >= end) break;
    const r = I.interestFor(t, events, k);
    if (r.amountPaise) periods.push({ from: r.from, to: r.coveredTo, amountPaise: r.amountPaise, formula: r.formula });
  }
  return { chargedPaise: periods.reduce((s, p) => s + p.amountPaise, 0), periods };
}

// Where one company auction stands on `asOf`. auction: { id, date, company: { terms, closed } }; lines: its allocations that stand, each with its entry's kind and date.
function auctionState(auction, lines, asOf) {
  const sum = (kind, k) => lines.filter(l => l.kind === kind).reduce((t, l) => t + (l[k] || 0), 0);
  const lentPaise = sum('disbursement', 'principalPaise'), interestKeptPaise = sum('disbursement', 'interestDeductionPaise');
  const recoveredPaise = sum('recovery', 'principalPaise'), interestReceivedPaise = sum('recovery', 'interestPaise');
  const interestWaivedPaise = sum('recovery', 'interestDeductionPaise'), writtenOffPaise = sum('recovery', 'otherDeductionPaise');
  const c = auction.company || {}, terms = c.terms || { interestMethod: 'none' };
  const outstandingPaise = Math.max(0, lentPaise - recoveredPaise - writtenOffPaise);
  const { chargedPaise, periods } = interestCharged(terms, lines, asOf);
  const settledInterest = interestKeptPaise + interestReceivedPaise + interestWaivedPaise;
  const interestDuePaise = Math.max(0, chargedPaise - settledInterest), interestAheadPaise = Math.max(0, settledInterest - chargedPaise);
  const realizedPaise = interestKeptPaise + interestReceivedPaise - writtenOffPaise;
  const cashOutPaise = lentPaise - interestKeptPaise, cashInPaise = recoveredPaise + interestReceivedPaise;
  const overdue = !!(terms.dueDate && terms.dueDate < asOf && outstandingPaise > 0);
  const anything = recoveredPaise + interestReceivedPaise + interestWaivedPaise + writtenOffPaise > 0;
  // Settled only when nothing is left: no principal outstanding and no interest due, or closed on purpose with nothing ever lent (the company kept the prize).
  const status = c.closed && c.closed.at ? STATUS.SETTLED : lentPaise > 0 && !outstandingPaise && !interestDuePaise ? STATUS.SETTLED : anything ? STATUS.PARTIAL : STATUS.PENDING;
  return { lentPaise, interestKeptPaise, cashOutPaise, recoveredPaise, interestReceivedPaise, interestWaivedPaise, writtenOffPaise, cashInPaise, outstandingPaise,
    interestChargedPaise: chargedPaise, interestDuePaise, interestAheadPaise, realizedPaise, expectedRecoveryPaise: outstandingPaise + interestDuePaise,
    expectedPaise: realizedPaise + interestDuePaise, atRiskPaise: overdue ? outstandingPaise : 0, overdue, status, statusText: STATUS_TEXT[status], interestPeriods: periods, termsText: termsText(terms) };
}

// Checks an entry against where its auctions stand on the entry's date: nothing is recovered, written off or waived beyond what is outstanding or due (no negative
// balances), interest is received only up to what is due when the terms give interest, and closed or reversed auctions take nothing. states: { auctionId: auctionState }.
function entryProblems(v, auctions, states) {
  const errors = [];
  v.allocations.forEach((r, i) => {
    const at = v.allocations.length > 1 ? `Line ${i + 1}: ` : '', a = auctions[r.auctionId], s = states[r.auctionId];
    if (!a) return errors.push(`${at}No such company auction`);
    if (a.status !== 'held') return errors.push(`${at}${a.company.ref} was reversed`);
    if (a.company.closed && a.company.closed.at) return errors.push(`${at}${a.company.ref} is closed; reopen it first`);
    if (v.kind === 'recovery') {
      if (r.principalPaise + r.otherDeductionPaise > s.outstandingPaise) errors.push(`${at}${a.company.ref}: only ${rupees(s.outstandingPaise)} of principal is outstanding`);
      const interestCap = (a.company.terms || {}).interestMethod === 'none' ? Infinity : s.interestDuePaise;
      if (r.interestDeductionPaise > s.interestDuePaise) errors.push(`${at}${a.company.ref}: only ${rupees(s.interestDuePaise)} of interest is due to waive`);
      else if (r.interestPaise + r.interestDeductionPaise > interestCap) errors.push(`${at}${a.company.ref}: only ${rupees(s.interestDuePaise)} of interest is due as of this date`);
    }
  });
  return errors;
}
const rupees = p => `₹${(p / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Splits one amount received over several company auctions (a final-month settlement covering earlier auctions): oldest auction first, its interest due first
// and then its principal. Returns the lines and what is left over (more than everything due: not allocated, so it cannot be applied twice).
function allocate(amountPaise, ordered) {
  let left = amountPaise;
  const lines = [];
  for (const { auctionId, state } of ordered) {
    if (left <= 0) break;
    const interest = Math.min(left, state.interestDuePaise); left -= interest;
    const principal = Math.min(left, state.outstandingPaise); left -= principal;
    if (interest || principal) lines.push({ auctionId, interestPaise: interest, principalPaise: principal });
  }
  return { lines, unallocatedPaise: left };
}

const ym = d => d.slice(0, 7);
// The company reports from every company auction and every entry. auctions: [{ ...auction, groupName, groupNumber, groupEndDate }]; entries: every entry (reversed too);
// filters: { from, to, groupId, ref, status }. Balances always use every entry up to asOf; the date range picks which auctions (by auction date) and which entries
// (by entry date) are listed.
function companyReport({ auctions, entries, asOf, filters = {} }) {
  const held = entries.filter(e => e.status === 'held');
  const linesOf = id => held.flatMap(e => e.allocations.filter(x => x.auctionId === id).map(x => ({ ...x, kind: e.kind, date: e.date })));
  const inRange = d => (!filters.from || d >= filters.from) && (!filters.to || d <= filters.to);
  const refOk = a => !filters.ref || [a.company.ref, a.company.terms && a.company.terms.reference].some(r => String(r || '').toLowerCase().includes(String(filters.ref).toLowerCase()));
  const all = auctions.map(a => ({ a, s: auctionState(a, linesOf(a.id), asOf) }));
  const rows = all.filter(({ a, s }) => inRange(a.date) && (!filters.groupId || a.groupId === filters.groupId) && refOk(a) && (!filters.status || s.status === filters.status) && (a.status === 'held' || filters.withReversed))
    .map(({ a, s }) => ({ id: a.id, ref: a.company.ref, reference: (a.company.terms || {}).reference || '', groupId: a.groupId, groupName: a.groupName, groupNumber: a.groupNumber, month: a.month, date: a.date,
      winnerName: a.winnerName, type: a.type, valuePaise: a.valuePaise, auctionPaise: a.auctionPaise, dividendPaise: a.dividendPaise, netPayablePaise: a.netPayablePaise, auctionStatus: a.status,
      dueDate: (a.company.terms || {}).dueDate || '', terms: a.company.terms, notes: (a.company.terms || {}).notes || '', closed: a.company.closed || null, ...s }));
  const shown = new Set(rows.map(r => r.id)), refOf = Object.fromEntries(auctions.map(a => [a.id, a.company.ref])), groupOf = Object.fromEntries(auctions.map(a => [a.id, a.groupName]));
  // The ledger: every allocation of every entry in the range on the auctions shown, oldest first, with each auction's running principal balance.
  const running = {}, ledger = [];
  for (const e of [...entries].sort((x, y) => x.date.localeCompare(y.date) || String(x.ref).localeCompare(String(y.ref)))) {
    for (const x of e.allocations) {
      const delta = e.status !== 'held' ? 0 : e.kind === 'disbursement' ? x.principalPaise : -(x.principalPaise + x.otherDeductionPaise);
      running[x.auctionId] = (running[x.auctionId] || 0) + delta;
      if (!shown.has(x.auctionId) || !inRange(e.date)) continue;
      const out = e.kind === 'disbursement' ? x.principalPaise - x.interestDeductionPaise : 0, inn = e.kind === 'recovery' ? x.principalPaise + x.interestPaise : 0;
      ledger.push({ entryId: e.id, entryRef: e.ref, kind: e.kind, date: e.date, chitMonth: e.chitMonth || 0, auctionId: x.auctionId, auctionRef: refOf[x.auctionId], groupName: groupOf[x.auctionId],
        cashOutPaise: out, cashInPaise: inn, principalPaise: x.principalPaise, interestPaise: x.interestPaise, interestKeptPaise: e.kind === 'disbursement' ? x.interestDeductionPaise : 0,
        interestWaivedPaise: e.kind === 'recovery' ? x.interestDeductionPaise : 0, writtenOffPaise: x.otherDeductionPaise, otherReason: x.otherReason || '', balancePaise: running[x.auctionId],
        mode: e.mode, reference: e.reference, supportingRef: e.supportingRef, note: e.note, status: e.status, reverseReason: e.reverseReason || '', createdBy: e.createdBy, reversedBy: e.reversedBy || '' });
    }
  }
  // Month by month: the cash that actually moved, and the non-cash items beside it (entries that stand only).
  const byMonth = new Map();
  for (const l of ledger.filter(x => x.status === 'held')) {
    const m = byMonth.get(ym(l.date)) || { month: ym(l.date), cashOutPaise: 0, principalInPaise: 0, interestInPaise: 0, interestKeptPaise: 0, interestWaivedPaise: 0, writtenOffPaise: 0 };
    m.cashOutPaise += l.cashOutPaise; m.principalInPaise += l.kind === 'recovery' ? l.principalPaise : 0; m.interestInPaise += l.interestPaise;
    m.interestKeptPaise += l.interestKeptPaise; m.interestWaivedPaise += l.interestWaivedPaise; m.writtenOffPaise += l.writtenOffPaise;
    byMonth.set(m.month, m);
  }
  const months = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)).map(m => ({ ...m, cashInPaise: m.principalInPaise + m.interestInPaise, netCashPaise: m.principalInPaise + m.interestInPaise - m.cashOutPaise }));
  const KEYS = ['auctionPaise', 'netPayablePaise', 'lentPaise', 'interestKeptPaise', 'cashOutPaise', 'recoveredPaise', 'interestReceivedPaise', 'interestWaivedPaise', 'writtenOffPaise', 'cashInPaise',
    'outstandingPaise', 'interestChargedPaise', 'interestDuePaise', 'realizedPaise', 'expectedRecoveryPaise', 'expectedPaise', 'atRiskPaise'];
  const total = list => Object.fromEntries([...KEYS.map(k => [k, list.reduce((t, r) => t + (r[k] || 0), 0)]), ['auctions', list.length]]);
  const groups = [...new Set(rows.map(r => r.groupId))].map(id => { const list = rows.filter(r => r.groupId === id); return { groupId: id, groupName: list[0].groupName, groupNumber: list[0].groupNumber, auctionIds: list.map(r => r.id), ...total(list) }; })
    .sort((a, b) => a.groupName.localeCompare(b.groupName, undefined, { numeric: true }));
  const statusCount = Object.fromEntries(Object.values(STATUS).map(s => [s, rows.filter(r => r.status === s).length]));
  return { asOf, filters, auctions: rows, ledger, months, groups, totals: { ...total(rows), statusCount } };
}

module.exports = { INTEREST_METHODS, RATE_PERIODS, STATUS, STATUS_TEXT, readTerms, readEntry, termsText, principalEvents, interestCharged, auctionState, entryProblems, allocate, companyReport };
