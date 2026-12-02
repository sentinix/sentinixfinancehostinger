// All interest rules live here. Dates are 'YYYY-MM-DD' strings, months are 'YYYY-MM'.
const pad = n => String(n).padStart(2, '0');
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const METHOD = { monthly: 'Monthly', daily: 'Daily', perday: 'Per day' };

export const todayIso = () => {
  const n = new Date();
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
};
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const dueIso = (ym, day) => {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${pad(Math.min(day, daysInMonth(y, m)))}`;
};
export const shiftYm = (ym, by) => {
  let [y, m] = ym.split('-').map(Number);
  m += by;
  if (m < 1) { m = 12; y--; }
  if (m > 12) { m = 1; y++; }
  return `${y}-${pad(m)}`;
};
export const addDay = d => {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
};
export const nice = d => { const [y, m, dd] = d.split('-'); return `${dd}-${MON[m - 1]}-${y}`; };
export const monthLabel = ym => `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
export const num = n => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(n));
export const inr = n => '₹' + num(n);
export const paidKey = (loanId, ym) => `${loanId}|${ym}`;

const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);

// Principal outstanding at the end of date d.
export const out = (loan, d) => loan.principal - sum(loan.repayments.filter(r => r.date <= d), r => r.amount);

// Interest falling due in month ym, or null when nothing is due.
export function loanInt(loan, ym) {
  if (loan.method === 'perday') return null; // per-day loans are collected day by day (perDayView), not by month
  const due = dueIso(ym, loan.dueDay);
  if (due <= loan.start) return null;
  let from = dueIso(shiftYm(ym, -1), loan.dueDay);
  if (from < loan.start) from = loan.start;
  let bal = out(loan, from);
  if (bal <= 0) return null;
  let amount = 0, days = 0;
  if (loan.method === 'daily') {
    for (let d = from; d < due; d = addDay(d)) { amount += Math.max(0, out(loan, d)) * loan.rate / 100 / 30; days++; }
  } else {
    // Monthly: balance on the due date (repayments dated before the due date count).
    bal = Math.max(0, loan.principal - sum(loan.repayments.filter(r => r.date < due), r => r.amount));
    amount = bal * loan.rate / 100;
  }
  if (amount <= 0) return null;
  return { due, amount: Math.round(amount), bal, days };
}

const repaymentInterest = loan => sum(loan.repayments, r => r.interest || 0);
const marks = (loan, paid) => Object.keys(paid).filter(k => k.startsWith(loan.id + '|'));

// Months of this loan marked received, oldest first: [{ ym, date, amount }].
export const receivedMarks = (loan, paid) =>
  marks(loan, paid).map(k => ({ ym: k.split('|')[1], date: paid[k].date, amount: paid[k].amount || 0 })).sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.ym.localeCompare(b.ym));

// Interest received = months marked received + interest entered in repayments.
// The latest interest received for a loan, { date, amount, ym }, or null if none is marked yet.
export const lastReceived = (loan, paid) =>
  marks(loan, paid).map(k => ({ ...paid[k], ym: k.split('|')[1] })).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] || null;

export const interestReceived = (loan, paid, days = {}) =>
  sum(marks(loan, paid), k => paid[k].amount || 0) + repaymentInterest(loan) + sum(Object.values(days), p => p.amount || 0);

// Interest entered in repayments (a little every day, say) is applied to the months it can pay, in date order: a payment goes to the
// oldest month still owing that has begun by the payment's date, so a payment can clear that month's interest or an earlier one's,
// never a later month's. Money paid in September cannot make October "paid", and interest entered for months already marked
// received is not carried forward. Returns the unmarked months that had interest, each with what is still owed: [{ ym, left }].
function afterRepayments(loan, paid) {
  const pays = loan.repayments.filter(r => (r.interest || 0) > 0).sort((a, b) => a.date.localeCompare(b.date));
  if (!pays.length) return [];
  const last = pays[pays.length - 1].date, months = [];
  for (let m = loan.start.slice(0, 7); ; m = shiftYm(m, 1)) {
    let start = m + '-01'; // a payment dated before the month begins cannot pay it
    if (start < loan.start) start = loan.start;
    if (start > last) break;
    const r = loanInt(loan, m);
    if (r && !paid[paidKey(loan.id, m)]) months.push({ ym: m, start, left: r.amount });
  }
  for (const p of pays) {
    let credit = p.interest;
    for (const mo of months) {
      if (credit <= 0 || mo.start > p.date) break;
      const take = Math.min(credit, mo.left);
      mo.left -= take; credit -= take;
    }
  }
  return months;
}

// Interest not yet received, from the loan date through lastYm.
export function pending(loan, paid, lastYm) {
  const left = Object.fromEntries(afterRepayments(loan, paid).map(x => [x.ym, x.left]));
  let total = 0, months = 0;
  for (let m = loan.start.slice(0, 7); m <= lastYm; m = shiftYm(m, 1)) {
    const r = loanInt(loan, m);
    if (!r || paid[paidKey(loan.id, m)]) continue;
    const owed = left[m] === undefined ? r.amount : left[m];
    if (owed > 0.5) { total += owed; months++; }
  }
  return { total: Math.round(total), months };
}

// Months whose interest was paid in full through repayments rather than marked received, as a Set of 'YYYY-MM'.
export const coveredMonths = (loan, paid) => new Set(afterRepayments(loan, paid).filter(x => x.left <= 0.5).map(x => x.ym));

// Interest falling due in month ym for every loan, with whether it was marked received (p) or paid through repayments (c),
// earliest due first.
export const monthRows = (loans, paid, ym) =>
  loans.map(l => ({ l, r: loanInt(l, ym), p: paid[paidKey(l.id, ym)], c: coveredMonths(l, paid).has(ym) })).filter(o => o.r).sort((a, b) => a.r.due.localeCompare(b.r.due));

// Interest from months before ym that was never marked received.
export function earlierPending(loans, paid, ym) {
  const a = { total: 0, count: 0 };
  for (const l of loans) {
    const left = Object.fromEntries(afterRepayments(l, paid).map(x => [x.ym, x.left]));
    for (let m = l.start.slice(0, 7); m < ym; m = shiftYm(m, 1)) {
      const r = loanInt(l, m);
      if (!r || paid[paidKey(l.id, m)]) continue;
      const owed = left[m] === undefined ? r.amount : left[m];
      if (owed > 0.5) { a.total += owed; a.count++; }
    }
  }
  return a;
}

// ---- Per-day loans: loan.perDay a day on the full loan, every day after the loan date, holidays included, until the
// principal is repaid. A part repayment lowers it in proportion from the next day: the day's amount is
// perDay x (balance at the end of the day before / loan amount), to the rupee. A day is due while that balance is above
// zero, so the day the last of the principal comes back is still charged. days is the state's
// { 'YYYY-MM-DD': { amount, received } }.
const dayBefore = d => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };
export const dayRate = (loan, d) => Math.round(loan.perDay * Math.max(0, out(loan, dayBefore(d))) / loan.principal);
export function perDayView(loan, days = {}, today) {
  const list = [];
  let paidDays = 0, paidAmount = 0, missedDays = 0, missedAmount = 0, closedOn = null;
  for (let d = addDay(loan.start); d <= today; d = addDay(d)) {
    if (out(loan, dayBefore(d)) <= 0) { closedOn = dayBefore(d); break; }
    const p = days[d], amount = dayRate(loan, d);
    const status = p ? 'paid' : d < today ? 'missed' : 'due';
    if (p) { paidDays++; paidAmount += p.amount || 0; } else if (status === 'missed') { missedDays++; missedAmount += amount; }
    list.push({ date: d, status, paid: p || null, amount });
  }
  // Days paid ahead (after today) count too.
  for (const [d, p] of Object.entries(days)) if (d > today) { paidDays++; paidAmount += p.amount || 0; list.push({ date: d, status: 'paid', paid: p, amount: p.amount || 0 }); }
  const dueToday = list.some(x => x.date === today && x.status === 'due');
  // rateNow: the amount for today (tomorrow's, if a repayment came in today), for collecting and for showing
  const rateNow = closedOn ? 0 : dayRate(loan, today);
  return { list, paidDays, paidAmount, missedDays, missedAmount, dueToday, closed: !!closedOn, closedOn, rateNow, rateNext: closedOn ? 0 : dayRate(loan, addDay(today)),
    // what is owed now: the missed days, and today if it is not paid yet
    owed: missedAmount + (dueToday ? rateNow : 0) };
}

// A per-day loan over a date range: the days charged in it (up to today), how many of those are paid, and the
// daily interest that came in during the range (by the date it was received).
export function perDayInRange(loan, days = {}, from, to, today) {
  const end = to < today ? to : today;
  const charged = perDayView(loan, days, end).list.filter(x => x.date >= from && x.date <= end);
  const got = Object.entries(days).filter(([d, p]) => { const r = p.received || d; return r >= from && r <= to; });
  const missed = charged.filter(x => x.status === 'missed');
  return { days: charged.length, due: charged.reduce((t, x) => t + x.amount, 0), paidDays: charged.filter(x => x.status === 'paid').length,
    missedDays: missed.length, missedAmount: missed.reduce((t, x) => t + x.amount, 0),
    paidAmount: charged.filter(x => x.status === 'paid').reduce((t, x) => t + (x.paid.amount || 0), 0),
    received: got.reduce((t, [, p]) => t + (p.amount || 0), 0), receivedDays: got.length };
}

// A WhatsApp number from what was typed: digits only, and India's 91 in front of a 10-digit mobile number.
export const waNumber = phone => {
  const d = String(phone || '').replace(/\D/g, '').replace(/^0+/, '');
  return d.length === 10 ? '91' + d : d;
};

// The daily passbook of a per-day loan, as on `today`: a row per day charged (its interest, paid / missed / due, when it
// was received and how much, and the interest still unpaid up to that day), with each principal repayment on its date.
export function passbookData(loan, days = {}, today) {
  const v = perDayView(loan, days, today), rows = [];
  const reps = [...loan.repayments].filter(r => r.amount > 0).sort((a, b) => a.date.localeCompare(b.date));
  let unpaid = 0, ri = 0, bal = loan.principal;
  const repaymentsUpTo = d => {
    while (ri < reps.length && reps[ri].date <= d) {
      bal -= reps[ri].amount;
      rows.push({ kind: 'repayment', date: reps[ri].date, text: `Principal repaid ${num(reps[ri].amount)}, balance ${num(Math.max(0, bal))}`, amount: reps[ri].amount, unpaid });
      ri++;
    }
  };
  for (const x of v.list.filter(x => x.date <= today).sort((a, b) => a.date.localeCompare(b.date))) {
    if (x.status !== 'paid') unpaid += x.amount;
    rows.push({ kind: 'day', date: x.date, due: x.amount, status: x.status, received: x.paid ? x.paid.received || x.date : '', paid: x.paid ? x.paid.amount || 0 : 0, unpaid });
    repaymentsUpTo(x.date); // a repayment on a day comes after that day's interest, which is still charged at the old rate
  }
  repaymentsUpTo(today);
  const dayRows = rows.filter(r => r.kind === 'day');
  return { rows, view: v,
    charged: dayRows.reduce((t, r) => t + r.due, 0), paid: dayRows.reduce((t, r) => t + r.paid, 0), unpaid,
    days: dayRows.length, paidDays: dayRows.filter(r => r.status === 'paid').length, missedDays: dayRows.filter(r => r.status === 'missed').length,
    balance: Math.max(0, out(loan, today)) };
}

// Rows and totals for the statement of account, as on `today`.
export function statementData(loan, paid, today, days = {}) {
  const ev = [{ d: loan.start, o: 0, t: 'Loan given' }];
  if (loan.method === 'perday') {
    // One line per month: the days charged in it, and the days' interest received in it.
    const v = perDayView(loan, days, today), byMonth = {};
    for (const x of v.list) if (x.date <= today) {
      const m = x.date.slice(0, 7), b = byMonth[m] = byMonth[m] || { n: 0, amt: 0, last: x.date, rates: new Set() };
      b.n++; b.amt += x.amount; b.last = x.date; b.rates.add(x.amount);
    }
    for (const [m, b] of Object.entries(byMonth))
      ev.push({ d: b.last, o: 1, t: `Interest ${monthLabel(m)}: ${b.n} days` + (b.rates.size === 1 ? ` at ${num([...b.rates][0])}` : ' (lower after a repayment)'), chg: b.amt });
    const got = {};
    for (const [d, p] of Object.entries(days)) { const m = (p.received || d).slice(0, 7); (got[m] = got[m] || { n: 0, amt: 0, last: p.received || d }).n++; got[m].amt += p.amount || 0; if ((p.received || d) > got[m].last) got[m].last = p.received || d; }
    for (const [m, g] of Object.entries(got)) ev.push({ d: g.last, o: 2, t: `Daily interest received in ${monthLabel(m)} (${g.n} days)`, ir: g.amt });
  }
  for (let m = loan.start.slice(0, 7); m <= today.slice(0, 7); m = shiftYm(m, 1)) {
    const r = loanInt(loan, m);
    if (r && r.due <= today) ev.push({ d: r.due, o: 1, t: 'Interest due for ' + monthLabel(m), chg: r.amount });
  }
  marks(loan, paid).forEach(k => {
    const p = paid[k];
    ev.push({ d: p.date, o: 2, t: 'Interest received for ' + monthLabel(k.split('|')[1]), ir: p.amount || 0 });
  });
  loan.repayments.forEach(r => ev.push({ d: r.date, o: 2, t: 'Repayment', pr: r.amount || 0, ir: r.interest || 0 }));
  ev.sort((a, b) => a.d.localeCompare(b.d) || a.o - b.o);

  let bal = loan.principal, charged = 0, received = 0, principalPaid = 0;
  const rows = ev.map(e => {
    if (e.pr) { bal -= e.pr; principalPaid += e.pr; }
    if (e.chg) charged += e.chg;
    if (e.ir) received += e.ir;
    return [nice(e.d), e.t, e.chg ? num(e.chg) : '', e.ir ? num(e.ir) : '', e.pr ? num(e.pr) : '', num(Math.max(0, bal))];
  });
  bal = Math.max(0, bal);
  const interestPending = Math.max(0, charged - received);
  return { rows, charged, received, principalPaid, balance: bal, interestPending, totalDue: bal + interestPending };
}
