// The Chit + Finance Ledger: which Chit member and which Finance client are the same person, and their two accounts read as one. Pure (no database). Nothing is worked out a second
// way: the chit figures are the member passbook's (./chitPassbook) and the Dues page's, the finance figures are the finance book's (./financeBook). Here they are only put together.
'use strict';
const B = require('./financeBook');

const nameKey = s => String(s || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const sum = (list, f) => list.reduce((t, x) => t + (f(x) || 0), 0);

// People: [{ key, member, clients: [client…], how: '' | 'auto' | 'manual', check: [{ clientId, clientNo, clientName }] }]. A Finance client belongs to a Chit member when
//   somebody said so (links); or, unasked, when the phone number AND the name are the same, or the PAN is the same. Two different PANs are never joined unasked.
// The same phone number under another name is only asked about (check, on both), never joined. The company's own member and its seats are not clients.
function people({ members, clients, links }) {
  const ms = members.filter(m => m.kind !== 'seat' && !m.isCompany), byId = new Map(ms.map(m => [m.id, m])), byPhone = new Map(ms.map(m => [m.phoneKey, m])), byPan = new Map();
  for (const m of ms) if (m.pan) byPan.set(m.pan, byPan.has(m.pan) ? null : m);   // a PAN on two members says nothing
  const said = new Map(links.map(l => [l.finClientId, l.memberId])), rows = new Map(ms.map(m => [m.id, { key: 'm:' + m.id, member: m, clients: [], how: '', check: [] }])), out = [...rows.values()];
  for (const c of clients) {
    if (c.mergedInto) continue;
    const answer = said.get(c.id), answered = answer !== undefined && (answer === '' || byId.has(answer));
    let m = answered ? byId.get(answer) || null : null, how = m ? 'manual' : '', ask = null;
    if (!answered) {
      const p = byPhone.get(c.phoneKey), clash = x => !!(x.pan && c.pan && x.pan !== c.pan), n = c.pan && byPan.get(c.pan);
      if (n) { m = n; how = 'auto'; } else if (p && !clash(p) && nameKey(p.name) && nameKey(p.name) === nameKey(c.name)) { m = p; how = 'auto'; } else if (p) ask = p;
    }
    if (m) { const r = rows.get(m.id); r.clients.push(c); if (how === 'manual' || !r.how) r.how = how; } else out.push({ key: 'c:' + c.id, member: null, clients: [c], how: '', check: ask ? [{ memberId: ask.id, memberName: ask.name, clientId: c.id }] : [] });
    if (ask) rows.get(ask.id).check.push({ clientId: c.id, clientNo: c.clientNo, clientName: c.name });
  }
  return out;
}

const live = v => v.status === 'active' || v.status === 'closed';
// A person's Finance account from their loan views. Billed: what has fallen due so far (interest and charges, net of what was let off, and principal repaid or past its last date).
// Outstanding: everything still owed, the part of the loan not yet due as well. billed − paid = interest and charges pending + matured principal − advance.
function financeFigures(views) {
  const vs = views.filter(live), b = k => sum(vs, v => v.balances[k]);
  const matured = sum(vs, v => v.overdue.principalOverduePaise);
  return { loans: vs.length, activeLoans: vs.filter(v => v.status === 'active').length, givenPaise: b('disbursedPaise'), activePaise: sum(vs.filter(v => v.status === 'active'), v => v.principalPaise),
    billedPaise: b('interestChargedPaise') + b('chargesPaise') + b('principalRepaidPaise') + matured - b('tdsCutPaise'), paidPaise: b('collectedPaise') - b('refundedPaise'), overduePaise: sum(vs, v => v.overdue.overduePaise),
    daysOverdue: Math.max(0, ...vs.map(v => v.overdue.daysOverdue || 0)), outstandingPaise: b('totalPendingPaise'), principalOutPaise: b('principalOutPaise'), interestPendingPaise: b('interestPendingPaise'), chargesPendingPaise: b('chargesPendingPaise'),
    advancePaise: b('advancePaise'), lastPaymentDate: vs.map(v => v.balances.lastPaymentDate).sort().pop() || '' };
}

// The chit half of the combined ledger from the passbook groups: each finalized month's net share when it fell due, and each payment. Money moved between the same member's own months
// or groups comes to nothing and is left out. A late fee is asked and paid at once: one line, on both sides.
function chitRows(groups) {
  const rows = [], moves = new Map();
  for (const g of groups) {
    const ref = `${g.group.name} · ${g.group.number}`, base = { module: 'chit', ref, groupId: g.group.id };
    for (const m of g.months) {
      if (!['auction_pending', 'not_due'].includes(m.state) && !m.spare) rows.push({ ...base, date: m.date, kind: 'share', month: m.month, basePaise: m.basePaise, dividendPaise: m.dividendPaise, duePaise: m.duePaise, paidPaise: 0 });
      for (const e of m.entries) {
        const r = { ...base, date: e.date, kind: e.kind, month: m.month, mode: e.mode, receiptNo: e.receiptNo, duePaise: 0, paidPaise: e.amountPaise };
        if (e.linkId && ['move_out', 'move_in'].includes(e.kind)) moves.set(e.linkId, [...(moves.get(e.linkId) || []), r]);
        else rows.push(r);
        if (e.lateFeePaise) rows.push({ ...base, date: e.date, kind: 'late_fee', month: m.month, mode: e.mode, receiptNo: e.receiptNo, duePaise: e.lateFeePaise, paidPaise: e.lateFeePaise });
      }
    }
  }
  for (const list of moves.values()) if (sum(list, r => r.paidPaise)) rows.push(...list);
  return rows;
}

// The finance half: the amount given, interest and charges as they were charged, and the money received. Interest or a charge let off is taken off the due side, so the paid side is
// only money. Reversed entries, and an advance used (no money moves), are left out. Due − paid at the end = what the person still owes on the loan (less any advance).
function financeRows(views, recs) {
  const rows = [];
  for (const v of views.filter(live)) {
    const r = recs.get(v.id), base = { module: 'finance', ref: v.loanNo, loanId: v.id }, on = B.disbursedOn(v), ok = x => x.status !== 'reversed';
    if (on) rows.push({ ...base, date: on, kind: 'given', mode: v.disbursement.mode, duePaise: v.principalPaise, paidPaise: 0 });
    for (const a of r.accruals.filter(ok)) rows.push({ ...base, date: a.date, kind: 'interest', from: a.from, to: a.to, duePaise: a.amountPaise, paidPaise: 0 });
    for (const j of r.adjustments.filter(ok)) if (j.interestPaise + j.chargesPaise) rows.push({ ...base, date: j.date, kind: j.kind, note: j.kind === 'interest_recalc' ? '' : j.reason, duePaise: j.interestPaise + j.chargesPaise, paidPaise: 0 });
    for (const p of r.payments.filter(ok)) {
      if (p.kind === 'receipt') rows.push({ ...base, date: p.date, kind: 'receipt', mode: p.mode, receiptNo: p.receiptNo, principalPaise: p.principalPaise, interestPaise: p.interestPaise, chargesPaise: p.chargesPaise, duePaise: 0, paidPaise: p.amountPaise });
      else if (p.kind === 'tds') rows.push({ ...base, date: p.date, kind: 'tds', duePaise: -p.interestPaise, paidPaise: 0 });   // no money: it lowers what is due
      else if (p.kind === 'refund') rows.push({ ...base, date: p.date, kind: 'refund', mode: p.mode, receiptNo: p.receiptNo, duePaise: -p.amountPaise, paidPaise: 0 });
    }
  }
  return rows;
}
// Oldest first; on one day what fell due comes before what was paid.
const inOrder = rows => rows.map((r, i) => [r, i]).sort(([a, i], [b, j]) => a.date.localeCompare(b.date) || (a.paidPaise ? 1 : 0) - (b.paidPaise ? 1 : 0) || i - j).map(([r]) => r);

// A loan's schedule for the printed statement: every interest period and charge posted, how much of it is paid (the oldest first, as the dues screens count it), then the next period.
function loanSchedule(v, r) {
  const ok = x => x.status !== 'reversed', fill = (lines, credit) => { let left = credit; return lines.sort((a, b) => a.date.localeCompare(b.date)).map(x => { const use = Math.min(left, x.amountPaise); left -= use; return { ...x, settledPaise: use, pendingPaise: x.amountPaise - use }; }); };
  const J = r.adjustments.filter(ok), P = r.payments.filter(ok);
  // Interest worked out again for a period (a backdated repayment) is part of that period's interest.
  const again = J.filter(j => j.kind === 'interest_recalc' && r.accruals.some(a => ok(a) && a.periodNo === j.periodNo)), extra = J.filter(j => !again.includes(j));
  const interest = [...r.accruals.filter(ok).map(a => ({ kind: 'interest', periodNo: a.periodNo, from: a.from, to: a.to, date: a.date, amountPaise: a.amountPaise + sum(again.filter(j => j.periodNo === a.periodNo), j => j.interestPaise) })),
    ...extra.filter(j => j.interestPaise > 0).map(j => ({ kind: j.kind, periodNo: j.periodNo, date: j.date, amountPaise: j.interestPaise }))];
  const charges = J.filter(j => j.chargesPaise > 0).map(j => ({ kind: j.kind, note: j.reason, date: j.date, amountPaise: j.chargesPaise }));
  const rows = [...fill(interest, sum(P, p => p.interestPaise) - sum(extra.filter(j => j.interestPaise < 0), j => j.interestPaise)), ...fill(charges, sum(P, p => p.chargesPaise) - sum(J.filter(j => j.chargesPaise < 0), j => j.chargesPaise))].sort((a, b) => a.date.localeCompare(b.date));
  return { rows, next: v.status === 'active' && v.nextDue ? { date: v.nextDue.dueDate, estimatePaise: v.nextDue.estimatePaise } : null, waivedPaise: -sum(extra, j => Math.min(0, j.interestPaise) + Math.min(0, j.chargesPaise)) };
}

module.exports = { nameKey, people, financeFigures, chitRows, financeRows, inOrder, loanSchedule };
