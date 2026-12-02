// Auction chit collections for Day close and the reports, from /api/auction-collections (reversed payments marked, never counted).
import { monthCount, monthName } from './calc.js';
import { monthPayments } from './payments.js';

const money2 = n => Math.round(n * 100) / 100;
const live = payments => payments.filter(p => !p.voided);
const sumOf = (list, f = p => p.amount) => money2(list.reduce((t, p) => t + f(p), 0));

// What each collector took: cash (to hand over) and non-cash. Payments with no linked collector are kept under ''.
export function byCollector(payments) {
  const out = {};
  for (const p of live(payments)) {
    const c = out[p.collector || ''] || (out[p.collector || ''] = { cash: 0, nonCash: 0, total: 0, count: 0 });
    if (p.mode === 'Cash') c.cash = money2(c.cash + p.amount); else c.nonCash = money2(c.nonCash + p.amount);
    c.total = money2(c.total + p.amount); c.count++;
  }
  return out;
}

// One row per day received, newest first: how much came in by cash, UPI, bank transfer and other, and how many were reversed.
export function dailyRows(payments, from, to) {
  const days = {};
  for (const p of payments.filter(x => (!from || x.date >= from) && (!to || x.date <= to))) {
    const d = days[p.date] || (days[p.date] = { date: p.date, count: 0, cash: 0, upi: 0, bank: 0, other: 0, total: 0, reversed: 0 });
    if (p.voided) { d.reversed++; continue; }
    d.count++; d.total = money2(d.total + p.amount);
    const k = p.mode === 'Cash' ? 'cash' : p.mode === 'UPI' ? 'upi' : p.mode === 'Bank transfer' ? 'bank' : 'other';
    d[k] = money2(d[k] + p.amount);
  }
  return Object.values(days).sort((a, b) => b.date.localeCompare(a.date));
}

// Each group's auctioned months: what members owe, what has been collected towards it (whenever received), and what is pending.
export function monthlyRows(groups, payments) {
  const rows = [];
  for (const g of groups) {
    const mine = payments.filter(p => p.groupId === g.id);
    for (let m = 1; m <= monthCount(g); m++) {
      const v = monthPayments(g, m, mine);
      if (!v.entered || v.rows.length === 0) continue;
      rows.push({ group: g.name + (g.archived ? ' (archived)' : ''), month: monthName(g, m), members: v.rows.length, due: v.totals.due, collected: v.totals.paid, pending: v.totals.short });
    }
  }
  return rows;
}

export const receivedIn = (payments, from, to) => sumOf(live(payments).filter(p => p.date >= from && p.date <= to));
