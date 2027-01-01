// Finance: the one calculation behind every balance. Pure (no database). A loan's figures are always worked out from its posted records:
// the disbursement, the interest accruals, the adjustments (charges, waivers, recalculations) and the payments with their allocation.
// Nothing keeps a second running copy of a balance, so a screen, a report and the ledger can never disagree.
//
// Records count as of a date: an entry counts from its own date, and a reversed entry stops counting from the day it was reversed
// (so a report for an earlier day shows what the books said that day).
'use strict';
const { diffDays, addDays } = require('./financeInterest');

const FOREVER = '9999-12-31';
const live = (x, asOf) => x.date <= asOf && !(x.status === 'reversed' && (x.reversedDate || '') <= asOf);
const sum = (list, k) => list.reduce((s, x) => s + (x[k] || 0), 0);

// When the money went out, or '' when it has not (a draft, waiting for approval, or a disbursement reversed by asOf).
function disbursedOn(loan, asOf = FOREVER) {
  const d = loan.disbursement || {};
  if (!d.date || d.date > asOf) return '';
  if (d.reversedDate && d.reversedDate <= asOf) return '';
  return d.date;
}

// Principal movements for the interest engine: + the amount given, − each principal repayment that stands.
function principalEvents(loan, payments, asOf = FOREVER) {
  const on = disbursedOn(loan, asOf);
  if (!on) return [];
  return [{ date: on, deltaPaise: loan.principalPaise },
    ...payments.filter(p => live(p, asOf) && p.principalPaise).map(p => ({ date: p.date, deltaPaise: -p.principalPaise, ...(p.sameDay ? { sameDay: true } : {}) }))];
}

// { accruals, adjustments, payments } of one loan → its figures as of a date.
function balances(loan, { accruals = [], adjustments = [], payments = [] }, asOf = FOREVER) {
  const A = accruals.filter(x => live(x, asOf)), J = adjustments.filter(x => live(x, asOf)), P = payments.filter(x => live(x, asOf));
  const disbursed = disbursedOn(loan, asOf) ? loan.principalPaise : 0;
  const principalRepaid = sum(P, 'principalPaise');
  const interestAccrued = sum(A, 'amountPaise');
  const interestAdded = J.filter(j => j.interestPaise > 0).reduce((s, j) => s + j.interestPaise, 0);
  const interestWaived = -J.filter(j => j.interestPaise < 0).reduce((s, j) => s + j.interestPaise, 0);
  const interestPaid = sum(P, 'interestPaise');
  const chargesAdded = J.filter(j => j.chargesPaise > 0).reduce((s, j) => s + j.chargesPaise, 0);
  const chargesWaived = -J.filter(j => j.chargesPaise < 0).reduce((s, j) => s + j.chargesPaise, 0);
  const chargesPaid = sum(P, 'chargesPaise');
  const advance = sum(P, 'advancePaise');
  const receipts = P.filter(p => p.kind === 'receipt'), refunds = P.filter(p => p.kind === 'refund');
  const principalOut = disbursed - principalRepaid;
  const interestCharged = interestAccrued + interestAdded - interestWaived;   // net of waivers and downward recalculations
  const interestPending = interestCharged - interestPaid, chargesPending = chargesAdded - chargesWaived - chargesPaid;
  const owed = principalOut + interestPending + chargesPending;
  const last = receipts.reduce((m, p) => (p.date > m ? p.date : m), '');
  return {
    disbursedPaise: disbursed, principalRepaidPaise: principalRepaid, principalOutPaise: principalOut,
    interestAccruedPaise: interestAccrued, interestAdjustedPaise: interestAdded - interestWaived, interestChargedPaise: interestCharged,
    interestPaidPaise: interestPaid, interestPendingPaise: interestPending,
    chargesPaise: chargesAdded - chargesWaived, chargesPaidPaise: chargesPaid, chargesPendingPaise: chargesPending,
    advancePaise: advance, owedPaise: owed, totalPendingPaise: Math.max(0, owed - advance),
    tdsCutPaise: sum(P.filter(p => p.kind === 'tds'), 'interestPaise'), collectedPaise: sum(receipts, 'amountPaise'), refundedPaise: -sum(refunds, 'amountPaise'), lastPaymentDate: last, receiptCount: receipts.length
  };
}

// First in, first out: credits (payments and reductions) clear the oldest dues first. Answers what is still unpaid of dues whose
// due date plus the grace days has passed, and the oldest unpaid due date.
function fifo(debits, credit, today, graceDays) {
  let left = credit, overdue = 0, pending = 0, oldest = '', oldestOverdue = '';
  for (const d of [...debits].sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0))) {
    const use = Math.min(left, d.amount), rest = d.amount - use;
    left -= use;
    if (rest <= 0) continue;
    pending += rest;
    if (!oldest) oldest = d.due;
    if (addDays(d.due, graceDays) < today) { overdue += rest; if (!oldestOverdue) oldestOverdue = d.due; }
  }
  return { pending, overdue, oldest, oldestOverdue };
}

// What is overdue on a loan today, and since when. Interest falls due on each period's due date; principal at the maturity date.
function overdue(loan, records, today, graceDays = loan.graceDays || 0) {
  const A = records.accruals.filter(x => live(x, today)), J = records.adjustments.filter(x => live(x, today)), P = records.payments.filter(x => live(x, today));
  const iDebits = [...A.map(a => ({ amount: a.amountPaise, due: a.date })), ...J.filter(j => j.interestPaise > 0).map(j => ({ amount: j.interestPaise, due: j.date }))];
  const iCredit = sum(P, 'interestPaise') - J.filter(j => j.interestPaise < 0).reduce((s, j) => s + j.interestPaise, 0);
  const cDebits = J.filter(j => j.chargesPaise > 0).map(j => ({ amount: j.chargesPaise, due: j.date }));
  const cCredit = sum(P, 'chargesPaise') - J.filter(j => j.chargesPaise < 0).reduce((s, j) => s + j.chargesPaise, 0);
  const i = fifo(iDebits, iCredit, today, graceDays), c = fifo(cDebits, cCredit, today, graceDays);
  const b = balances(loan, records, today);
  const matured = !!loan.maturityDate && b.principalOutPaise > 0 && addDays(loan.maturityDate, graceDays) < today;
  const since = [i.oldestOverdue, c.oldestOverdue, matured ? loan.maturityDate : ''].filter(Boolean).sort()[0] || '';
  return {
    interestOverduePaise: i.overdue, chargesOverduePaise: c.overdue, principalOverduePaise: matured ? b.principalOutPaise : 0,
    overduePaise: i.overdue + c.overdue + (matured ? b.principalOutPaise : 0),
    interestDueSince: i.oldest, overdueSince: since, daysOverdue: since ? diffDays(since, today) : 0
  };
}

// How an amount received is shared out. type:
//   auto (default)  in the policy's order over charges, interest and principal; anything left is held as an advance;
//   interest        charges and interest only; anything left is an advance (used for interest as it falls due);
//   principal       principal only;
//   manual          the amounts the user typed for principal, interest and charges; the rest is an advance.
// order: 'charges_interest_principal' (default), 'interest_charges_principal' or 'interest_principal_charges'.
// advanceTreatment: 'hold' (default: kept and used for the next interest) or 'principal' (an automatic split puts it on principal).
const ORDERS = { charges_interest_principal: ['charges', 'interest', 'principal'], interest_charges_principal: ['interest', 'charges', 'principal'], interest_principal_charges: ['interest', 'principal', 'charges'] };
function allocate(bal, amountPaise, { type = 'auto', order = 'charges_interest_principal', advanceTreatment = 'hold', manual = {} } = {}) {
  const errors = [], room = { charges: Math.max(0, bal.chargesPendingPaise), interest: Math.max(0, bal.interestPendingPaise), principal: Math.max(0, bal.principalOutPaise) };
  const got = { charges: 0, interest: 0, principal: 0 };
  let left = amountPaise;
  if (!(amountPaise > 0)) errors.push('Enter the amount received');
  if (type === 'manual') {
    for (const k of ['principal', 'interest', 'charges']) {
      const v = manual[k + 'Paise'] || 0;
      if (!Number.isSafeInteger(v) || v < 0) { errors.push(`The ${k} amount is not valid`); continue; }
      if (v > room[k]) errors.push(`${k[0].toUpperCase() + k.slice(1)} cannot be more than what is pending`);
      got[k] = v; left -= v;
    }
    if (left < 0) errors.push('The parts add up to more than the amount received');
  } else if (type === 'principal') {
    got.principal = Math.min(left, room.principal); left -= got.principal;
    if (left > 0) errors.push('This is more than the principal still out. Choose “Interest and principal” or reduce the amount');
  } else {
    const steps = (ORDERS[order] || ORDERS.charges_interest_principal).filter(k => type !== 'interest' || k !== 'principal');
    for (const k of steps) { const use = Math.min(left, room[k]); got[k] += use; left -= use; }
    if (type === 'auto' && advanceTreatment === 'principal' && left > 0) errors.push('This is more than everything pending on the loan');
  }
  return { principalPaise: got.principal, interestPaise: got.interest, chargesPaise: got.charges, advancePaise: Math.max(0, left), errors };
}

// The ledger: every entry in date order with the running balances after it. A reversal is its own line on the day it was made.
const KIND_ORDER = { disbursement: 0, accrual: 1, adjustment: 2, payment: 3, reversal: 4, disbursement_reversal: 5 };
function ledgerRows(loan, records) {
  const ev = [], on = (loan.disbursement || {}).date;
  if (on) ev.push({ kind: 'disbursement', date: on, seq: 0, ref: loan.loanNo, description: `Amount given (${loan.loanNo})`, givenPaise: loan.principalPaise });
  const add = (kind, x, row) => ev.push({ kind, date: x.date, seq: x.seq || 0, ...row });
  for (const a of records.accruals) {
    const row = { ref: loan.loanNo, description: `Interest, period ${a.periodNo} (${a.from} to ${a.to})${a.early ? ', to settlement' : ''}`, interestChargedPaise: a.amountPaise, formula: a.formula };
    add('accrual', a, row);
    if (a.status === 'reversed') ev.push({ kind: 'reversal', date: a.reversedDate, seq: a.seq || 0, ref: loan.loanNo, description: `Reversed: interest, period ${a.periodNo} (${a.reverseReason || ''})`, interestChargedPaise: -a.amountPaise, reversal: true });
  }
  const ADJ = { charge: 'Charge', waiver_interest: 'Interest waived', waiver_charge: 'Charge waived', interest_recalc: 'Interest recalculated', interest_correction: 'Interest corrected' };
  for (const j of records.adjustments) {
    const what = `${ADJ[j.kind] || j.kind}${j.periodNo ? `, period ${j.periodNo}` : ''}${j.reason ? ': ' + j.reason : ''}`;
    add('adjustment', j, { ref: j.adjNo || '', description: what, interestChargedPaise: j.interestPaise || 0, chargesPaise: j.chargesPaise || 0 });
    if (j.status === 'reversed') ev.push({ kind: 'reversal', date: j.reversedDate, seq: j.seq || 0, ref: j.adjNo || '', description: `Reversed: ${what}`, interestChargedPaise: -(j.interestPaise || 0), chargesPaise: -(j.chargesPaise || 0), reversal: true });
  }
  for (const p of records.payments) {
    const what = p.kind === 'advance_applied' ? 'Advance used for interest' : p.kind === 'tds' ? 'TDS cut by the borrower' : p.kind === 'refund' ? 'Advance refunded' : `Payment received (${p.mode || ''}${p.reference ? ', ' + p.reference : ''})${p.settlement ? ', full settlement' : ''}`;
    const row = { ref: p.receiptNo || '', description: what, principalRepaidPaise: p.principalPaise || 0, interestPaidPaise: p.interestPaise || 0, chargesPaidPaise: p.chargesPaise || 0, advancePaise: p.advancePaise || 0, cashPaise: p.amountPaise || 0 };
    add('payment', p, row);
    if (p.status === 'reversed') ev.push({ kind: 'reversal', date: p.reversedDate, seq: p.seq || 0, ref: p.receiptNo || '', description: `Reversed: ${what} (${p.reverseReason || ''})`, reversal: true,
      principalRepaidPaise: -(p.principalPaise || 0), interestPaidPaise: -(p.interestPaise || 0), chargesPaidPaise: -(p.chargesPaise || 0), advancePaise: -(p.advancePaise || 0), cashPaise: -(p.amountPaise || 0) });
  }
  if (on && loan.disbursement.reversedDate) ev.push({ kind: 'disbursement_reversal', date: loan.disbursement.reversedDate, seq: 0, ref: loan.loanNo, description: `Reversed: amount given (${loan.disbursement.reverseReason || ''})`, givenPaise: -loan.principalPaise, reversal: true });
  ev.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.seq - b.seq));
  let principal = 0, interest = 0, charges = 0, advance = 0;
  return ev.map(e => {
    principal += (e.givenPaise || 0) - (e.principalRepaidPaise || 0);
    interest += (e.interestChargedPaise || 0) - (e.interestPaidPaise || 0);
    charges += (e.chargesPaise || 0) - (e.chargesPaidPaise || 0);
    advance += e.advancePaise || 0;
    return { loanId: loan.id, loanNo: loan.loanNo, givenPaise: 0, interestChargedPaise: 0, principalRepaidPaise: 0, interestPaidPaise: 0, chargesPaise: 0, chargesPaidPaise: 0, advancePaise: 0, cashPaise: 0, ...e,
      principalOutPaise: principal, interestOutPaise: interest, chargesOutPaise: charges, advanceBalPaise: advance, totalPendingPaise: Math.max(0, principal + interest + charges - advance) };
  });
}

// The status a person sees: Draft, Pending Approval, Active, Overdue, Closed (settled) or Cancelled.
function displayStatus(loan, od) {
  if (loan.status === 'active' && od && od.overduePaise > 0) return 'overdue';
  return loan.status;
}

module.exports = { FOREVER, live, disbursedOn, principalEvents, balances, overdue, fifo, allocate, ORDERS, ledgerRows, displayStatus };
