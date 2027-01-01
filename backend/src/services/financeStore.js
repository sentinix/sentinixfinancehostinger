// Finance: reading and writing a loan's records. The figures themselves come from the pure engine (financeInterest.js) and book
// (financeBook.js); this file loads records, numbers them, keeps one change at a time on a loan, and posts interest as it falls due.
//
// Interest is posted automatically: whenever a loan is read or paid, every interest period whose due date has come is posted once
// (a unique index per loan and period makes a second run do nothing). If the principal of a period already charged changes afterwards
// (a backdated repayment, a reversal), the difference is posted as an `interest_recalc` adjustment dated the day it was found, so the
// original charge is never rewritten and every change can be traced. An advance held by the client pays new interest as it is posted.
'use strict';
const crypto = require('crypto');
const { Setting, FinLoan, FinAccrual, FinAdjustment, FinPayment } = require('../models');
const I = require('./financeInterest');
const B = require('./financeBook');
const { settingsOf } = require('./financeInput');
const { formatINR } = require('./money');
const { fail } = require('../utils/http');

const financeSettings = async () => settingsOf(((await Setting.findOne().select('finance').lean()) || {}).finance);

// The next number of a kind: CL-0001, FN-0001, FR-0001… One atomic step, so two people never get the same number.
async function nextNo(field, prefix) {
  const s = await Setting.findOneAndUpdate({}, { $inc: { [field]: 1 } }, { new: true }).select(field).lean();
  if (!s) fail('Settings are missing. Restart the server to set up the database.', 500);
  return `${prefix}-${String(s[field]).padStart(4, '0')}`;
}

// The loan's terms in the shape the interest engine reads.
const termsOf = l => ({ principalPaise: l.principalPaise, interestStartDate: l.interestStartDate, dueDay: l.dueDay || 0, method: l.method, rates: l.rates,
  dayCount: l.dayCount, partialMonth: l.partialMonth, rounding: l.rounding, precision: l.precision, maturityDate: l.maturityDate || '', accrueAfterMaturity: l.accrueAfterMaturity !== false });

const bySeq = (a, b) => (a.seq || 0) - (b.seq || 0);
// { accruals, adjustments, payments } of one loan, or a Map of them for many.
async function recordsOf(loanIds) {
  const ids = [].concat(loanIds), q = { loanId: { $in: ids } };
  const [A, J, P] = await Promise.all([FinAccrual.find(q).lean(), FinAdjustment.find(q).lean(), FinPayment.find(q).lean()]);
  const map = new Map(ids.map(id => [id, { accruals: [], adjustments: [], payments: [] }]));
  for (const a of A.sort(bySeq)) map.get(a.loanId).accruals.push(a);
  for (const j of J.sort(bySeq)) map.get(j.loanId).adjustments.push(j);
  for (const p of P.sort(bySeq)) map.get(p.loanId).payments.push(p);
  return Array.isArray(loanIds) ? map : map.get(loanIds);
}

// One change at a time on a loan: payments, interest posting, adjustments and reversals all hold this while they work, so two people
// recording at once can never both use the same interest or principal. A lock older than 30 seconds (a crashed request) is taken over.
async function withLock(loanId, fn, Model = FinLoan, missing = 'No such loan') {
  const token = crypto.randomBytes(8).toString('hex');
  for (let i = 0; i < 60; i++) {
    const now = Date.now();
    const got = await Model.findOneAndUpdate({ id: loanId, $or: [{ 'lock.token': '' }, { 'lock.token': { $exists: false } }, { 'lock.at': { $lt: now - 30000 } }] },
      { $set: { 'lock.token': token, 'lock.at': now } }, { new: true }).lean();
    if (got) {
      try { return await fn(got); } finally { await Model.updateOne({ id: loanId, 'lock.token': token }, { $set: { 'lock.token': '', 'lock.at': 0 } }); }
    }
    if (!(await Model.exists({ id: loanId }))) fail(missing, 404);
    await new Promise(r => setTimeout(r, 100));
  }
  fail('Someone else is saving on this record. Try again in a moment.', 409);
}

// What posting interest up to asOf would do: new accruals for periods not yet charged, and recalculations for periods already charged.
function planSync(loan, records, asOf) {
  if (loan.status !== 'active') return { accruals: [], recalcs: [] };
  const due = I.duePeriods(termsOf(loan), B.principalEvents(loan, records.payments), asOf);
  const posted = new Map(records.accruals.filter(a => a.status === 'posted').map(a => [a.periodNo, a]));
  const recalc = new Map();
  for (const j of records.adjustments) if (j.kind === 'interest_recalc' && j.status === 'posted') recalc.set(j.periodNo, (recalc.get(j.periodNo) || 0) + j.interestPaise);
  const out = { accruals: [], recalcs: [] };
  for (const p of due) {
    const a = posted.get(p.periodNo);
    if (!a) { if (p.amountPaise > 0) out.accruals.push(p); continue; }
    const net = a.amountPaise + (recalc.get(p.periodNo) || 0);
    if (net !== p.amountPaise) out.recalcs.push({ period: p, deltaPaise: p.amountPaise - net });
  }
  return out;
}
const accrualDoc = (loan, p, extra = {}) => ({ loanId: loan.id, clientId: loan.clientId, periodNo: p.periodNo, from: p.showFrom, to: p.to, date: p.to, days: p.days, monthDays: p.monthDays,
  coveredDays: p.coveredDays, basePaise: p.basePaise, rateBp: p.rateBp, ratePeriod: p.ratePeriod, method: p.method, amountPaise: p.amountPaise, formula: p.formula, ...extra });

// Uses an advance the client holds for interest that has just been charged. Dated the later of the charge and the payment that made the advance.
async function useAdvance(loan, accrual) {
  const r = await recordsOf(loan.id), b = B.balances(loan, r), use = Math.min(b.advancePaise, b.interestPendingPaise, accrual.amountPaise);
  if (!(use > 0)) return null;
  const lastAdv = r.payments.filter(p => p.status === 'posted' && p.advancePaise > 0).reduce((m, p) => (p.date > m ? p.date : m), '');
  try {
    return await FinPayment.create({ loanId: loan.id, clientId: loan.clientId, kind: 'advance_applied', date: lastAdv > accrual.date ? lastAdv : accrual.date, amountPaise: 0,
      interestPaise: use, advancePaise: -use, accrualId: accrual.id, by: 'system', remarks: `Advance used for interest, period ${accrual.periodNo}` });
  } catch (e) { if (e.code === 11000) return null; throw e; }
}

// Posts what planSync found. Call it while holding the loan's lock.
async function syncLocked(loan, asOf) {
  const records = await recordsOf(loan.id), plan = planSync(loan, records, asOf);
  const made = [];
  for (const p of plan.accruals) {
    try { made.push((await FinAccrual.create(accrualDoc(loan, p))).toObject()); } catch (e) { if (e.code !== 11000) throw e; }
  }
  for (const r of plan.recalcs)
    await FinAdjustment.create({ loanId: loan.id, clientId: loan.clientId, kind: 'interest_recalc', date: asOf, periodNo: r.period.periodNo, interestPaise: r.deltaPaise, by: 'system',
      reason: `Period ${r.period.periodNo} (${r.period.showFrom} to ${r.period.to}) worked out again after a change to the principal: ${r.period.formula}` });
  for (const a of made) await useAdvance(loan, a);
  return { accruals: made.length, recalcs: plan.recalcs.length };
}
const syncLoan = (loanId, asOf) => withLock(loanId, l => syncLocked(l, asOf));

// Every active loan, up to asOf. Records are read once; only loans with something to post are locked and written.
async function syncAll(asOf, filter = {}) {
  const loans = await FinLoan.find({ ...filter, status: 'active' }).lean();
  if (!loans.length) return { loans: 0, accruals: 0, recalcs: 0 };
  const recs = await recordsOf(loans.map(l => l.id)), out = { loans: loans.length, accruals: 0, recalcs: 0 };
  for (const l of loans) {
    const plan = planSync(l, recs.get(l.id), asOf);
    if (!plan.accruals.length && !plan.recalcs.length) continue;
    const r = await syncLoan(l.id, asOf);
    out.accruals += r.accruals; out.recalcs += r.recalcs;
  }
  return out;
}

// What closing a loan on `date` takes: everything pending, plus the interest of the current period up to that date, less a rebate. A closing can be
// recorded in the current interest period only (earlier periods are already charged on the principal as it stood). A later date gives an estimate: what would
// be owed that day if nothing is paid before it. minDays: the fewest days charged on a 30-day cycle loan closed in its first cycle.
function settlementQuote(loan, records, date, today, { minDays = 0, rebatePaise = 0 } = {}) {
  const t = termsOf(loan), b = B.balances(loan, records), cycle = t.method === 'cycle30';
  const k = I.periodAt(t, date), kNow = I.periodAt(t, today);
  if (date < t.interestStartDate && date < today) return { error: `The loan can be closed from ${t.interestStartDate}, the day its interest starts` };
  if (k < kNow) {
    const p = I.periodOf(t, Math.max(1, kNow));
    return { error: `A full settlement can be dated from ${p.from} (the start of the current interest period) to today` };
  }
  if (date < b.lastPaymentDate) return { error: `A payment was recorded on ${b.lastPaymentDate}; the loan cannot be closed on an earlier date` };
  const falling = date > today ? planSync(loan, records, date).accruals.reduce((s, p) => s + p.amountPaise, 0) : 0;   // interest that falls due between today and a later date
  let early = null;
  if (k && !records.accruals.some(a => a.status === 'posted' && a.periodNo === k)) {
    const ev = [...B.principalEvents(loan, records.payments), { date, deltaPaise: -b.principalOutPaise }];
    early = I.interestFor(t, ev, k, { minDays });
    if (!early.amountPaise) early = { ...early, amountPaise: 0 };
  }
  const earlyPaise = early ? early.amountPaise : 0, prior = b.interestPendingPaise + falling, gross = prior + earlyPaise, rate = I.rateFor(t, Math.max(1, k));
  if (rebatePaise > gross) return { error: `The rebate cannot be more than the interest owed (${formatINR(gross)})` };
  const payoff = b.principalOutPaise + gross - rebatePaise + b.chargesPendingPaise - b.advancePaise;
  return { date, estimate: date > today, periodNo: k, early, earlyInterestPaise: earlyPaise, priorInterestPaise: prior, rebatePaise, principalPaise: b.principalOutPaise, interestPaise: gross - rebatePaise, chargesPaise: b.chargesPendingPaise,
    advancePaise: b.advancePaise, payoffPaise: payoff, foreclosed: !loan.maturityDate || date < loan.maturityDate, balances: b,
    cycle: cycle && early ? { from: early.showFrom, days: early.coveredDays, chargedDays: early.chargedDays, minDays, dailyPaise: Math.round(b.principalOutPaise * rate.rateBp / (10000 * I.CYCLE_DAYS * (rate.ratePeriod === 'year' ? 12 : 1))) } : null };
}

// The interest of one full month at the loan's present terms: the first whole period not started yet, on the principal as it stands (less `lessPaise`, a repayment being
// typed). The flat method charges on the original amount, so a repayment does not lower it. 0 when interest has stopped at the maturity date.
function monthlyInterest(loan, payments, today, lessPaise = 0) {
  const t = termsOf(loan);
  if (loan.status !== 'active' || (t.maturityDate && !t.accrueAfterMaturity && t.maturityDate <= today)) return 0;
  const events = B.principalEvents(loan, payments);
  if (lessPaise > 0) events.push({ date: today, deltaPaise: -lessPaise });
  return I.interestFor({ ...t, maturityDate: '' }, events, Math.max(1, I.periodAt(t, today)) + 1).amountPaise;
}

// What returning `principalPaise` on `date` does to the interest: recalcPaise, the change to interest already charged (a date inside a cycle that has since ended), and the
// interest that falls due next. Nothing is written. records: posted up to `today`.
function returnEffect(loan, records, principalPaise, date, today) {
  const t = termsOf(loan), sameDay = principalPaise < B.balances(loan, records).principalOutPaise;
  const payments = principalPaise > 0 ? [...records.payments, { kind: 'receipt', status: 'posted', date, principalPaise, sameDay }] : records.payments;
  const recalcPaise = principalPaise > 0 ? planSync(loan, { ...records, payments }, today).recalcs.reduce((s, r) => s + r.deltaPaise, 0) : 0;
  const i = I.interestFor(t, B.principalEvents(loan, payments), Math.max(1, I.periodAt(t, today)));
  return { recalcPaise, next: i.coveredDays > 0 ? { from: i.showFrom, dueDate: i.to, estimatePaise: i.amountPaise, formula: i.formula } : null };
}

// Everything a screen shows about one loan today.
function loanView(loan, records, today, settings, client) {
  const t = termsOf(loan), events = B.principalEvents(loan, records.payments);
  const bal = B.balances(loan, records), od = B.overdue(loan, records, today, loan.graceDays || 0);
  let next = null, soFar = null;
  if (loan.status === 'active') {
    const k = Math.max(1, I.periodAt(t, today)), i = I.interestFor(t, events, k);
    if (i.coveredDays > 0) next = { periodNo: k, from: i.from, dueDate: i.to, estimatePaise: i.amountPaise, formula: i.formula };
    if (today > i.from || (t.method === 'cycle30' && k === 1 && today === i.from)) {   // the 30-day cycle counts the day the loan is given
      const cut = !t.maturityDate || today < t.maturityDate || t.accrueAfterMaturity ? today : t.maturityDate;
      soFar = I.interestFor({ ...t, partialMonth: 'prorate', maturityDate: cut, accrueAfterMaturity: false }, events, k).amountPaise;
    }
  }
  const pendingNow = bal.interestPendingPaise + bal.chargesPendingPaise - bal.advancePaise;
  const cats = [];
  if (loan.status === 'closed') cats.push('closed');
  if (loan.status === 'active') {
    if (od.interestOverduePaise + od.chargesOverduePaise > 0) cats.push('overdue_interest');
    if (od.principalOverduePaise > 0) cats.push('overdue_principal');
    if (pendingNow > 0 && od.interestOverduePaise + od.chargesOverduePaise === 0) cats.push('due_today');
    if (!cats.length && next && I.diffDays(today, next.dueDate) <= settings.upcomingDays) cats.push('upcoming');
    if (loan.maturityDate && bal.principalOutPaise > 0 && loan.maturityDate >= today && I.diffDays(today, loan.maturityDate) <= settings.maturingDays) cats.push('maturing');
  }
  const { lock, termHistory, ...plain } = loan;
  return { ...plain, client: client ? { id: client.id, clientNo: client.clientNo, name: client.name, shopNo: client.shopNo, phone: client.phone, status: client.status } : null,
    displayStatus: B.displayStatus(loan, od), balances: bal, overdue: od, nextDue: next, monthlyInterestPaise: monthlyInterest(loan, records.payments, today), interestSoFarPaise: soFar, categories: cats,
    rate: t.rates && t.rates.length ? [...t.rates].sort((a, b) => b.fromPeriod - a.fromPeriod)[0] : null };
}

module.exports = { financeSettings, nextNo, termsOf, recordsOf, withLock, planSync, syncLocked, syncLoan, syncAll, settlementQuote, monthlyInterest, returnEffect, loanView, accrualDoc, useAdvance };
