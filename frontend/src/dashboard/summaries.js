// The figures each business shows on the Today dashboard, worked out with each business's own rules.
import { calcMonth, monthCount } from '../auction/calc.js';
import { monthRows, earlierPending, out, perDayView } from '../interest/calc.js';
import { summarise, monthIndexNow } from '../chitledger/utils.js';
import { investmentView, duePayouts } from '../investors/calc.js';

// Auction chit: per group, months auctioned so far, the latest and next month, commission earned and balance in hand.
export function auctionSummary(groups) {
  const rows = groups.map(g => {
    const n = monthCount(g);
    let done = 0, comm = 0, balance = 0, next = null, last = null;
    for (let m = 1; m <= n; m++) {
      const c = calcMonth(g, m);
      if (!c.entered) { if (next === null) next = m; continue; }
      done++; comm += c.commAmt; balance += c.diff; last = m;
    }
    return { g, n, done, comm, balance, next, last };
  });
  const sum = k => rows.reduce((t, r) => t + r[k], 0);
  return { rows, running: rows.filter(r => r.next !== null && r.g.members.length).length, comm: sum('comm'), balance: sum('balance') };
}

// Interest ledger: interest falling due this month, what is received and overdue, and older months still unpaid.
// daily: the per-day loans still running, with today's status and the days missed (days = the state's days map).
export function interestSummary(loans, paid, today, days = {}) {
  const ym = today.slice(0, 7), rows = monthRows(loans, paid, ym);
  const total = rows.reduce((t, o) => t + o.r.amount, 0), received = rows.reduce((t, o) => t + (o.p ? o.r.amount : 0), 0);
  const overdue = rows.filter(o => !o.p && o.r.due < today);
  const daily = loans.filter(l => l.method === 'perday' && !l.archived).map(l => ({ l, v: perDayView(l, days[l.id], today) })).filter(x => !x.v.closed)
    .sort((a, b) => b.v.owed - a.v.owed || a.l.name.localeCompare(b.l.name));
  const dueToday = daily.filter(x => x.v.dueToday);
  return { rows, total, received, overdue, earlier: earlierPending(loans, paid, ym), lent: loans.reduce((t, l) => t + Math.max(0, out(l, today)), 0),
    daily, dailyDue: { count: dueToday.length, amount: dueToday.reduce((t, x) => t + x.v.rateNow, 0) },
    dailyMissed: daily.reduce((t, x) => t + x.v.missedAmount, 0) };
}

// Chit ledger: outside chits with an installment due this month or earlier, and the overall paid / received position.
export function ledgerSummary(chits) {
  const now = monthIndexNow();
  const rows = chits.map(c => ({ c, s: summarise(c) }));
  const due = rows.filter(r => r.s.status === 'due' || r.s.status === 'overdue')
    .map(r => ({ ...r, months: Math.min(r.s.left, now - r.s.nextMonth + 1) }))
    .map(r => ({ ...r, amount: r.months * r.c.installment }))
    .sort((a, b) => a.s.nextMonth - b.s.nextMonth);
  const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
  return { rows, due, dueAmount: sum(due, r => r.amount), active: rows.filter(r => !r.s.done).length,
    paid: sum(rows, r => r.s.paid), received: sum(rows, r => r.s.received) };
}

// Investors: interest to pay to investors by the end of this month, what is overdue, and the money held.
export function investorSummary(state, today) {
  const views = state.investments.map(inv => investmentView(inv, today)), due = duePayouts(views, today);
  const byId = Object.fromEntries(state.investors.map(p => [p.id, p]));
  const live = views.filter(v => v.status !== 'closed');
  return { due, byId, overdue: due.filter(x => x.p.due < today), dueAmount: due.reduce((t, x) => t + x.p.amount, 0),
    held: live.reduce((t, v) => t + v.balance, 0), running: live.length, investors: state.investors.length };
}
