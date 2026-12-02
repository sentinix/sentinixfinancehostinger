// Property management: what an agreement's renter owes, worked out from its terms (pure, no database). Money in paise; dates 'YYYY-MM-DD'.
//   daily: rent + maintenance fall due every day from the start date.
//   monthly: rent + maintenance fall due once a month, on the same day of the month as the start date (rent in advance; 31st → the last day of shorter months).
// Due up to the day asked (and never after the move-out date). Rent payments (and deposit used at move-out) pay the oldest dues first; more than is due is
// an advance for the next periods.
'use strict';
const { addDays } = require('../utils/dates');

const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();   // m: 1–12
function addMonths(date, n) {
  const [y, m, d] = date.split('-').map(Number), t = y * 12 + (m - 1) + n, ny = Math.floor(t / 12), nm = t % 12 + 1;
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, daysIn(ny, nm))).padStart(2, '0')}`;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Every period due from the start up to `upTo` (inclusive) and not after the end date (first, the opening balance when there is one): { key, from, to, dueDate, label, rentPaise, maintenancePaise, duePaise }.
function periodsOf(a, upTo) {
  const last = a.endDate && a.endDate < upTo ? a.endDate : upTo, out = [], each = (a.rentPaise || 0) + (a.maintenancePaise || 0);
  // The opening balance: rent that was already pending before the system was used (one line, due on its date, paid first of all).
  const od = a.openingDate || a.startDate;
  if (a.openingPaise > 0 && od && od <= last) out.push({ key: 'opening', opening: true, from: od, to: od, dueDate: od, label: 'Opening balance (before this system)', rentPaise: a.openingPaise, maintenancePaise: 0, duePaise: a.openingPaise });
  if (!a.startDate || a.startDate > last) return out;
  if (a.cycle === 'daily') {
    for (let d = a.startDate; d <= last; d = addDays(d, 1)) out.push({ key: d, from: d, to: d, dueDate: d, label: d.split('-').reverse().join('-'), rentPaise: a.rentPaise || 0, maintenancePaise: a.maintenancePaise || 0, duePaise: each });
  } else {
    for (let i = 0; ; i++) {
      const from = addMonths(a.startDate, i);
      if (from > last) break;
      const [y, m] = from.split('-').map(Number);
      out.push({ key: from, from, to: addDays(addMonths(a.startDate, i + 1), -1), dueDate: from, label: `${MONTHS[m - 1]} ${y}`, rentPaise: a.rentPaise || 0, maintenancePaise: a.maintenancePaise || 0, duePaise: each });
    }
  }
  return out;
}

// What is paid towards dues: rent payments and deposit used at move-out (posted), less rent paid ahead that was paid back.
const live = payments => payments.filter(p => p.status !== 'reversed');
const paidOf = payments => live(payments).filter(p => p.kind === 'rent' || p.kind === 'adjust').reduce((t, p) => t + p.amountPaise, 0) - live(payments).filter(p => p.kind === 'rentback').reduce((t, p) => t + p.amountPaise, 0);
// The deposit held now: received less used at move-out (for dues and for damages) less refunded.
function depositOf(a, payments) {
  const sum = k => payments.filter(p => p.status !== 'reversed' && p.kind === k).reduce((t, p) => t + p.amountPaise, 0);
  const received = sum('deposit'), adjusted = sum('adjust'), damages = sum('damages'), refunded = sum('refund');
  return { agreedPaise: a.depositPaise || 0, receivedPaise: received, adjustedPaise: adjusted, damagesPaise: damages, refundedPaise: refunded, heldPaise: received - adjusted - damages - refunded, toCollectPaise: Math.max(0, (a.depositPaise || 0) - received) };
}

// The account of an agreement up to a day: each period with what is paid of it (oldest first) and what is pending, and the totals.
function accountOf(a, payments, upTo) {
  const periods = periodsOf(a, upTo);
  let left = paidOf(payments);
  // The opening balance stays as it was entered: payments pay the days or months (oldest first) and never reduce it; it is changed only by editing it.
  const rows = periods.map(p => { if (p.opening) return { ...p, paidPaise: 0, pendingPaise: p.duePaise }; const paid = Math.min(left, p.duePaise); left -= paid; return { ...p, paidPaise: paid, pendingPaise: p.duePaise - paid }; });
  const pending = rows.filter(r => r.pendingPaise > 0), sum = (list, k) => list.reduce((t, r) => t + r[k], 0);
  return { periods: rows, duePaise: sum(rows, 'duePaise'), paidPaise: paidOf(payments), pendingPaise: sum(rows, 'pendingPaise'), pendingCount: pending.filter(r => !r.opening).length,
    oldestPendingDate: pending.length ? pending[0].dueDate : '', advancePaise: left, deposit: depositOf(a, payments) };
}

// Move-out: the deposit held pays the unpaid dues first, then the damages; the rest is refunded (with any rent paid ahead, advancePaise). What the deposit does
// not cover, the renter still owes (owesPaise).
function settlementOf(acc, damagesPaise = 0) {
  const held = Math.max(0, acc.deposit.heldPaise), adjusted = Math.min(held, acc.pendingPaise), afterDues = held - adjusted, fromDeposit = Math.min(afterDues, damagesPaise);
  return { heldPaise: held, pendingPaise: acc.pendingPaise, damagesPaise, adjustedPaise: adjusted, damagesFromDepositPaise: fromDeposit, refundPaise: afterDues - fromDeposit,
    owesPaise: acc.pendingPaise - adjusted + damagesPaise - fromDeposit, advancePaise: Math.max(0, acc.advancePaise) };
}

module.exports = { addMonths, periodsOf, paidOf, depositOf, accountOf, settlementOf };
