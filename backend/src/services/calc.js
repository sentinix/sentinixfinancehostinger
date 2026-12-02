// Business rules. A chit: the shop owner receives (amount - deduction) on the handover date,
// then repays `amount` as `daily` x `days`, one instalment per calendar day from startDate.
// These functions are pure: routes.js reads what they need from MongoDB and passes it in.
const { today, addDays, diffDays } = require('../utils/dates');

// paidDays: total instalment-days paid so far on this chit. todays: this chit's payments dated t.
function chitView(settings, c, t, paidDays, todays) {
  const todayDays = todays.reduce((x, p) => x + p.days, 0);
  const todayAmount = todays.reduce((x, p) => x + p.amount, 0);
  const endDate = c.startDate ? addDays(c.startDate, c.days - 1) : null;
  const elapsed = c.startDate ? Math.max(0, Math.min(c.days, diffDays(c.startDate, t) + 1)) : 0;
  const dueDays = Math.max(0, elapsed - paidDays);                       // instalments owed as of today, today included
  const todayInTerm = !!c.startDate && t >= c.startDate && t <= endDate;
  const paidForToday = todays.some(p => !p.forDate); // a payment for a chosen earlier day does not pay today's instalment
  const arrearDays = Math.max(0, dueDays - (todayInTerm && !paidForToday ? 1 : 0)); // owed from earlier days only
  const balance = (c.days - paidDays) * c.daily;
  const status = !c.handoverDate ? 'awaiting' : c.closed ? 'closed' : balance <= 0 ? 'complete' : t > endDate ? 'overdue' : 'active';
  const dueToday = !!c.handoverDate && !c.closed && c.startDate <= t && (paidDays - todayDays) < c.days;
  return { ...c, endDate, elapsed, paidDays, collected: paidDays * c.daily, dueDays, arrearDays, balance, status, dueToday,
    todayDays, todayAmount, daysLeft: Math.max(0, c.days - elapsed), lateFee: arrearDays * settings.lateFee };
}

// d: { t, settings, blocks, collectors, modes, schemes, members, chits,
//      paidByChit: { chitId: days }, todayPayments: [...], voidedToday: [...], trendSums: { date: amount },
//      dayClose: { collector: bool }, scope: 'all' | 'mine' }
function stateView(d) {
  const t = d.t, todayByChit = {};
  for (const p of d.todayPayments) (todayByChit[p.chitId] = todayByChit[p.chitId] || []).push(p);
  const chits = d.chits.map(c => chitView(d.settings, c, t, d.paidByChit[c.id] || 0, todayByChit[c.id] || []));
  const live = chits.filter(c => c.handoverDate && !c.closed), due = chits.filter(c => c.dueToday);
  const collected = d.todayPayments.reduce((x, p) => x + p.amount, 0);
  const cash = d.todayPayments.filter(p => p.mode === 'Cash').reduce((x, p) => x + p.amount, 0);
  const handedToday = chits.filter(c => c.handoverDate === t);
  const from = addDays(t, -13);
  const trend = Array.from({ length: 14 }, (_, i) => { const day = addDays(from, i); return { date: day, amount: d.trendSums[day] || 0 }; });
  return {
    today: t, settings: d.settings, blocks: d.blocks, collectors: d.collectors, modes: d.modes, archivedCollectors: d.archivedCollectors, archivedModes: d.archivedModes,
    schemes: d.schemes.map(s => ({ ...s, daily: s.amount / s.days, deduction: s.amount * s.deductionPct / 100, handover: s.amount * (1 - s.deductionPct / 100) })),
    members: d.members, chits, todayPayments: d.todayPayments, voidedToday: d.voidedToday, trend, dayClose: d.dayClose, scope: d.scope,
    summary: {
      target: due.reduce((x, c) => x + c.daily, 0), collected, cash, nonCash: collected - cash,
      shopsDue: due.length, shopsDone: due.filter(c => c.todayDays > 0).length,
      arrears: live.reduce((x, c) => x + c.arrearDays * c.daily, 0), outstanding: live.reduce((x, c) => x + c.balance, 0),
      awaiting: chits.filter(c => c.status === 'awaiting').length,
      handedOutToday: handedToday.reduce((x, c) => x + c.handover, 0), handedCountToday: handedToday.length,
      deductionToday: handedToday.reduce((x, c) => x + c.deduction, 0)
    }
  };
}

// Cash in / cash out ledger for one chit, plus a per-date status list for the calendar.
// pays: every payment on this chit that is not void, sorted by date.
// A day's status: paid (collected that day, or paid for later), covered (paid ahead), missed, due (today) or upcoming.
// A payment of several days pays its own day first, then clears the oldest missed days, then pays ahead.
// A payment with forDate pays that one chosen day only.
function ledger(settings, c, pays) {
  const t = today();
  const paidDays = pays.reduce((x, p) => x + p.days, 0);
  const view = chitView(settings, c, t, paidDays, pays.filter(p => p.date === t)), rows = [], days = [];
  let cashIn = 0;
  if (c.handoverDate) rows.push({ date: c.handoverDate, text: `Cash handed over (chit less ${c.deductionPct}% deduction)`, out: c.handover, in: 0, balance: c.amount, type: 'out' });
  if (c.startDate) {
    const by = {}, forDay = {};
    pays.forEach(p => { (by[p.date] = by[p.date] || []).push(p); if (p.forDate) forDay[p.forDate] = p; });
    const end = view.endDate, last = pays.length ? pays[pays.length - 1].date : end, stop = last > end ? last : end;
    const list = [];
    for (let d = c.startDate, i = 0; d <= stop; d = addDays(d, 1), i++) list.push({ d, inTerm: i < c.days });

    // Pass 1: the status of every day.
    const status = {}, queue = []; // queue: past days in the term that nobody has paid yet, oldest first
    let credit = 0;                // days paid ahead that have not been used yet
    for (const { d, inTerm } of list) {
      const ordinary = (by[d] || []).filter(p => !p.forDate);
      if (inTerm && forDay[d]) status[d] = 'paid';
      else if (ordinary.length) {
        status[d] = 'paid';
        let extra = ordinary.reduce((x, p) => x + p.days, 0) - (inTerm ? 1 : 0);
        while (extra > 0 && queue.length) { status[queue.shift()] = 'paid'; extra--; }
        credit += extra;
      } else if (inTerm && credit > 0) { status[d] = 'covered'; credit--; }
      else if (d > t) status[d] = 'upcoming';
      else { status[d] = d === t ? 'due' : 'missed'; if (inTerm && d < t) queue.push(d); }
    }

    // Pass 2: the cash rows and the day list, in date order.
    for (const { d, inTerm } of list) {
      const ps = by[d] || [], ordinary = ps.filter(p => !p.forDate), chosen = inTerm ? forDay[d] : null, st = status[d];
      for (const p of ps) {
        cashIn += p.amount;
        rows.push({ date: d, text: p.forDate ? `Collection for ${p.forDate}, ${p.mode}, ${p.receiptNo}` : `Collection, ${p.days} day${p.days > 1 ? 's' : ''}, ${p.mode}, ${p.receiptNo}`,
          out: 0, in: p.amount, balance: c.amount - cashIn, type: 'in', paymentId: p.id, receiptNo: p.receiptNo, edited: !!p.edited });
      }
      if (inTerm && (st === 'missed' || st === 'due')) rows.push({ date: d, text: d === t ? 'Due today' : 'Not collected', out: 0, in: 0, balance: c.amount - cashIn, type: st });
      if (inTerm || ps.length) days.push({ date: d, status: st, amount: chosen ? chosen.amount : ordinary.reduce((x, p) => x + p.amount, 0) });
    }
  }
  const out = c.handoverDate ? c.handover : 0;
  return { chit: view, rows, days, totals: { out, in: cashIn, net: cashIn - out, balance: c.amount - cashIn } };
}

module.exports = { chitView, stateView, ledger };
