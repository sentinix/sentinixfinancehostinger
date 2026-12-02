// Interest owed to investors. Dates are 'YYYY-MM-DD' strings. Every rule for the Investors screens lives here.
//
// An investment's terms (see backend models/Investment.js):
//   basis 'rate'  : rate % per month or per year (rateUnit) on the balance from each date
//   basis 'fixed' : fixedAmount rupees per month while the investor has money in
//   payEvery 1/3/6/12 : interest paid every that many months, counted from the start date
//   payEvery 0        : paid at maturity; compoundEvery 1/3/6/12 adds interest to the balance that often, 0 = simple
//
// A period's interest is the period's rate times the balance. Money put in during a period earns the full period's
// interest; money taken out during it earns only for the days before it went out (its share of the period's days),
// so an unchanged balance always earns exactly rate × balance, whatever the length of the month.

const pad = n => String(n).padStart(2, '0');
const toUTC = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 864e5);
const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);

export const todayIso = () => { const n = new Date(); return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`; };
export const monthEnd = d => { const [y, m] = d.split('-').map(Number); return `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`; };

// The same day of the month n months later, on the month's last day when it is shorter (31 Jan + 1 month = 28/29 Feb).
// Always counted from the start date, so the payout day never drifts.
export function addMonths(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1)), Y = t.getUTCFullYear(), M = t.getUTCMonth();
  return `${Y}-${pad(M + 1)}-${pad(Math.min(d, new Date(Date.UTC(Y, M + 1, 0)).getUTCDate()))}`;
}

// % per month, whichever way the rate was agreed.
export const monthlyRate = inv => (inv.rateUnit === 'year' ? inv.rate / 12 : inv.rate);

// Principal the investor has in from the start of day d: money in or out on d counts from d.
export const principalOn = (inv, d) => sum(inv.movements.filter(m => m.date <= d), m => (m.type === 'deposit' ? m.amount : -m.amount));

// Interest earned over [from, to), part of a period of `months` months that is `fullDays` long.
// `extra` is interest already added to the balance (compounding at maturity).
function accrue(inv, from, to, fullDays, months, extra = 0) {
  if (to <= from) return 0;
  // Money put in counts for the whole period it comes in; only money taken out stops earning from its date.
  const points = [...new Set([from, ...inv.movements.filter(m => m.type === 'withdrawal').map(m => m.date).filter(d => d > from && d < to), to])].sort();
  const held = d => sum(inv.movements, m => (m.type === 'deposit' ? (m.date < to ? m.amount : 0) : m.date <= d ? -m.amount : 0));
  let amount = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const principal = held(points[i]), share = daysBetween(points[i], points[i + 1]) / fullDays;
    if (inv.basis === 'fixed') { if (principal > 0) amount += inv.fixedAmount * months * share; }
    else amount += Math.max(0, principal + extra) * (monthlyRate(inv) / 100) * months * share;
  }
  return amount;
}

const payoutFor = (inv, key) => inv.payouts.find(p => p.period === key) || null;

// Payout periods for interest paid every 1/3/6/12 months: every period that has started by `until`
// (plus any paid ahead). The last period stops at the maturity date; periods stop once all money is out for good.
export function periods(inv, until) {
  const step = inv.payEvery, end = inv.maturityDate, out = [];
  for (let k = 1; k <= 1200; k++) {
    const from = addMonths(inv.startDate, (k - 1) * step), nominalTo = addMonths(inv.startDate, k * step);
    if (end && from >= end) break;
    const key = String(k), payout = payoutFor(inv, key);
    if (from > until && !payout) break;
    if (principalOn(inv, from) <= 0 && !inv.movements.some(m => m.type === 'deposit' && m.date > from) && !payout) break;
    const to = end && nominalTo > end ? end : nominalTo;
    out.push({ key, from, due: to, amount: Math.round(accrue(inv, from, to, daysBetween(from, nominalTo), step)), payout, carried: 0 });
  }
  // Money added (dated inside a period that is already paid) earns interest the payout did not cover: it moves to the next payout still to pay.
  let short = 0;
  for (const p of out) {
    if (p.payout) short += Math.max(0, p.amount - p.payout.amount);
    else if (short > 0) { p.carried = short; p.amount += short; short = 0; }
  }
  return out;
}

// Interest paid at maturity: what it comes to on the maturity date, and what has built up by `asOf`.
// Compounding adds each step's interest to the balance; a fixed amount never compounds.
export function atMaturity(inv, asOf) {
  const step = inv.compoundEvery || 1, compound = inv.compoundEvery > 0 && inv.basis === 'rate', end = inv.maturityDate;
  let added = 0, simple = 0, soFar = 0;
  for (let k = 1; k <= 1200; k++) {
    const from = addMonths(inv.startDate, (k - 1) * step), nominalTo = addMonths(inv.startDate, k * step);
    if (from >= end) break;
    const to = nominalTo > end ? end : nominalTo, full = daysBetween(from, nominalTo);
    const a = accrue(inv, from, to, full, step, compound ? added : 0);
    if (from < asOf) soFar += to <= asOf ? a : accrue(inv, from, asOf, full, step, compound ? added : 0);
    if (compound) added += a; else simple += a;
  }
  return { key: 'M', from: inv.startDate, due: end, amount: Math.round(compound ? added : simple), accrued: Math.round(soFar), payout: payoutFor(inv, 'M') };
}

// Everything the screens show for one investment, as on `today`.
export function investmentView(inv, today) {
  const schedule = inv.payEvery === 0 ? [atMaturity(inv, today)] : periods(inv, today);
  const unpaid = schedule.filter(p => !p.payout && p.amount > 0);
  const deposited = sum(inv.movements.filter(m => m.type === 'deposit'), m => m.amount);
  const withdrawn = sum(inv.movements.filter(m => m.type === 'withdrawal'), m => m.amount);
  const balance = principalOn(inv, today);
  const overdue = unpaid.filter(p => p.due < today);
  const next = unpaid.find(p => p.due >= today) || null;
  const status = balance <= 0 && !unpaid.length ? 'closed' : overdue.length ? 'overdue' : 'active';
  return { inv, schedule, unpaid, overdue, next, deposited, withdrawn, balance, status,
    interestPaid: sum(inv.payouts, p => p.amount), accrued: inv.payEvery === 0 ? schedule[0].accrued : null };
}

// Payouts falling due up to the end of this month and not yet paid, earliest first, across every investment.
export function duePayouts(views, today) {
  const last = monthEnd(today);
  return views.flatMap(v => v.unpaid.filter(p => p.due <= last).map(p => ({ v, p }))).sort((a, b) => a.p.due.localeCompare(b.p.due));
}

// ---- Words for the terms
const EVERY = { 1: 'monthly', 3: 'every 3 months', 6: 'every 6 months', 12: 'yearly' };
const COMPOUND = { 0: 'simple interest', 1: 'compounded monthly', 3: 'compounded quarterly', 6: 'compounded half-yearly', 12: 'compounded yearly' };
const trim = n => String(Math.round(n * 100) / 100);
export function rateText(inv, money) {
  if (inv.basis === 'fixed') return `${money(inv.fixedAmount)} a month`;
  return inv.rateUnit === 'year' ? `${trim(inv.rate)}% a year (${trim(inv.rate / 12)}% a month)` : `${trim(inv.rate)}% a month (${trim(inv.rate * 12)}% a year)`;
}
export const payText = inv => (inv.payEvery === 0 ? `at maturity, ${inv.basis === 'fixed' ? 'simple interest' : COMPOUND[inv.compoundEvery]}` : 'paid ' + EVERY[inv.payEvery]);
export const periodText = (inv, p, fmt) => (p.key === 'M' ? 'Interest at maturity' : `Period ${p.key}: ${fmt(p.from)} to ${fmt(p.due)}`);
