// A member's months, and spreading one payment across the months chosen (oldest first), for the record-payment forms.
import { dueDate, monthCount, monthName } from './calc.js';
import { DAYS_GUIDE, monthPayments } from './payments.js';

const money2 = n => Math.round(n * 100) / 100;

// Every month this member pays: what is due (null until its auction is entered), paid, and the balance (null if not known).
export function memberMonths(g, cid, payments) {
  const mb = g.members.find(m => m.cid === cid);
  if (!mb) return [];
  const rows = [];
  for (let m = mb.from; m <= Math.min(mb.to, monthCount(g)); m++) {
    const r = monthPayments(g, m, payments).rows.find(x => x.cid === cid);
    if (r) rows.push({ month: m, label: monthName(g, m), dueDate: dueDate(g, m), pays: r.pays, due: r.due, paid: r.paid, balance: r.balance, guide: r.due === null ? null : Math.round(r.due / DAYS_GUIDE) });
  }
  return rows;
}

// Months still to be paid: money owed, or an auction not entered yet (the amount is not known, so it can be paid into).
export const isPending = r => r.balance === null || r.balance > 0.005;

// What the chosen months still need in all (known balances only).
export const owedIn = months => money2(months.reduce((t, r) => t + (r.balance === null ? 0 : Math.max(0, r.balance)), 0));

// Spread amount over the chosen months, oldest first, each up to its balance (a month whose auction is not entered takes
// whatever is left). leftover is what the months could not take: it is an advance on the last month, for approvers.
export function allocate(amount, months) {
  const sorted = [...months].sort((a, b) => a.month - b.month);
  let left = money2(amount);
  const parts = [];
  for (const r of sorted) {
    const cap = r.balance === null ? Infinity : Math.max(0, r.balance);
    const take = money2(Math.min(left, cap));
    if (take > 0) { parts.push({ month: r.month, amount: take }); left = money2(left - take); }
  }
  return { parts, leftover: left > 0.004 ? left : 0 };
}
