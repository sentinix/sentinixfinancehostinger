// Payments received from the members of an auction chit group, worked out against what each member owes.
// A member owes the group's per-member amount for every month they pay (calcMonth, once that month's auction is entered).
// They may pay it in one go (monthly) or in small amounts on different days (daily); both are payments towards that month.
import { calcMonth, monthCount } from './calc.js';

export const MODES = ['Cash', 'UPI', 'Bank transfer', 'Other'];
export const DAYS_GUIDE = 30; // a daily payer's guide: the month's amount spread over 30 days
const money2 = n => Math.round(n * 100) / 100;

// Every member who pays `month`, with what they owe and what they have paid towards it.
// due is null until that month's auction is entered (the amount is not known yet).
export function monthPayments(g, month, payments) {
  const c = calcMonth(g, month);
  const due = c.entered ? Math.round(c.per) : null;
  const rows = g.members.filter(m => m.from <= month && month <= m.to).map(m => {
    const mine = payments.filter(p => p.cid === m.cid && p.month === month && !p.voided); // a reversed payment no longer counts
    const paid = money2(mine.reduce((t, p) => t + p.amount, 0));
    const balance = due === null ? null : money2(due - paid);
    return {
      cid: m.cid, pays: m.pays === 'daily' ? 'daily' : 'monthly', due, paid, balance, count: mine.length,
      guide: due === null ? null : Math.round(due / DAYS_GUIDE),
      status: due === null ? 'open' : paid >= due ? 'paid' : paid > 0 ? 'part' : 'none'
    };
  });
  const total = k => money2(rows.reduce((t, r) => t + (r[k] || 0), 0));
  return {
    entered: c.entered, due, rows,
    // still to collect adds up only what members are short by, so one member's advance does not hide another's balance
    totals: { due: total('due'), paid: total('paid'), short: money2(rows.reduce((t, r) => t + Math.max(0, r.balance || 0), 0)) }
  };
}

// The month to show first: the latest one whose auction has been entered, else month 1.
export function defaultMonth(g) {
  let m = 1;
  for (let i = 1; i <= monthCount(g); i++) if (calcMonth(g, i).entered) m = i;
  return m;
}
