// Chit → Final report: the office's daily paper sheet for a day. Pure (no database); it reuses the existing calculations and adds no rules of its own.
//   Left (money that should be with the company; discontinued places are not part of this report):
//     - each group's month being collected: the first month not auctioned before the day (an auction on the day itself keeps its month here, for its payout).
//       Amount = what members paid towards it and later months, plus what they paid above the due on the months auctioned (services/chitReport.js officeCash,
//       as the Full report's this month's collection); received = what came in from the group's members since the last auction (only to cross-check);
//     - excess: only the groups that have members ticked as excess in Collection: what they paid for the months auctioned (the rest is in the month being
//       collected). A group with none ticked has no Excess line: the members beyond its months are not counted unless they are ticked;
//     - company: auctions the company won (its own member) and nothing was paid out to a person: the net payable less what was lent out or paid on it; and auctions the company took in a member's name (nobody else bid). Their payout is kept by the company, so it is still in hand: the net payable less
//       what was paid from it to later winners before the day (a payment on the day itself comes off as that day's payout, as usual).
//     - payouts not given: winners of earlier months whose payout is not paid in full: the money is still in hand (the net payable less what was paid before the day).
//   Right (balance amount): what members still owe for finalized months, by group and month (the same list as the Daily summary), the members ticked as
//   excess included: what an excess member has not paid for an auctioned month is a shortage like anyone's.
//   Taken from cash in hand: a month with two or more auctions whose collection was not enough, the rest of the extra winner's payout taken from the cash in hand
//   (ChitCashDraw). From the day after it was taken it comes off the total, less what the group's members have paid back through the month(s) left with no winner
//   (see cashInHand); that paid-back money is taken off the group's Collection line, where it would otherwise be counted again.
//   Left total = collection + excess + company + payouts not given (+ bad debt collected). Total = left − dues (bad debt included) − taken from cash in hand; grand total = total − the money paid to auction winners (payouts not given are still cash in hand: never taken off)
//   that day, except what was paid that day to winners of earlier months (they are off the left already, by the payout-not-given list getting shorter) (a payout kept by the company is no money paid).
// Every list is cut at the day, so any earlier day prints as it was.
'use strict';
const { groupLedger } = require('./chitDues');
const bad = require('./chitBadDebt');
const { dailySummary, payoutCashPaise, officeCash } = require('./chitReport');

const COLLECTED = ['payment', 'advance'];
const sum = (list, k) => list.reduce((t, x) => t + (typeof k === 'function' ? k(x) : x[k] || 0), 0);
const held = list => list.filter(x => x.status === 'held');
const ORD = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const byName = (x, y) => x.groupName.localeCompare(y.groupName, undefined, { numeric: true });

// ---- Taken from cash in hand -----------------------------------------------------------------------------------------------------------------------------------------------
// The months with two or more auctions in a group (held, up to the day): { month: [auctions] }.
function extraMonths(auctions) {
  const by = {};
  for (const a of held(auctions)) (by[a.month] = by[a.month] || []).push(a);
  return Object.fromEntries(Object.entries(by).filter(([, list]) => list.length > 1));
}
// A group's money taken from the cash in hand, as of the day: each draw taken before the day, and what the members have paid back since. Every extra auction in a month leaves
// one month at the end of the chit with no winner (two winners in month 5 of 20: month 20); what members pay towards those months (while nobody has won them) pays the
// cash in hand back, oldest draw first. l: the group's ledger on the day; draws: ChitCashDraw of the group.
function cashInHand(g, l, auctions, draws, date) {
  const taken = held(draws || []).filter(d => d.date < date).sort((x, y) => x.date.localeCompare(y.date) || String(x.createdAt || '').localeCompare(String(y.createdAt || '')));
  if (!taken.length) return { rows: [], takenPaise: 0, repaidPaise: 0, outstandingPaise: 0, recoveryMonths: [] };
  const a = held(auctions.filter(x => (x.date || '') <= date)), extras = Object.values(extraMonths(a)).reduce((t, list) => t + list.length - 1, 0);
  const auctioned = new Set(a.map(x => x.month)), last = g.months || l.months.length;
  const recoveryMonths = Array.from({ length: Math.min(extras, last) }, (_, i) => last - i).filter(m => !auctioned.has(m)).sort((x, y) => x - y);
  const paidBack = sum(l.members.flatMap(r => r.months.filter(c => recoveryMonths.includes(c.month))), c => Math.max(0, c.paidPaise || 0));
  const takenPaise = sum(taken, 'amountPaise'), repaidPaise = Math.min(paidBack, takenPaise);
  let left = repaidPaise;
  const rows = taken.map(d => { const back = Math.min(left, d.amountPaise); left -= back;
    return { drawId: d.id, auctionId: d.auctionId, groupId: g.id, groupName: g.name, groupNumber: g.number, month: d.month, monthText: ORD(d.month), date: d.date, winnerName: d.winnerName,
      takenPaise: d.amountPaise, repaidPaise: back, amountPaise: d.amountPaise - back }; });
  return { rows, takenPaise, repaidPaise, outstandingPaise: takenPaise - repaidPaise, recoveryMonths };
}

// ---- The Collection report -------------------------------------------------------------------------------------------------------------------------------------------
// Money moved between months, groups or the member's held balance is kept in the ledger as its own entries (move_out / move_in, credit_out / credit_in, takeover_out / takeover_in,
// the two halves sharing a linkId). A transfer is never new cash: it takes the amount off one month and puts it on another, so the report shows the cash received and the
// transfers apart (see cashPaise / transferPaise). Nothing here changes what the Final report counts.
const OUT_KINDS = ['move_out', 'credit_out', 'takeover_out'], IN_KINDS = ['move_in', 'credit_in', 'takeover_in'], TRANSFER_KINDS = [...OUT_KINDS, ...IN_KINDS];
const rs = p => { const v = Math.abs(Math.round(p)), r = String(Math.floor(v / 100)), c = String(v % 100).padStart(2, '0'); const g = r.length > 3 ? r.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + r.slice(-3) : r; return (p < 0 ? '-' : '') + '₹' + g + '.' + c; };

// What a transfer entry says about itself, and what the ledger says about its other half (looked up by linkId, never guessed): where it went or came from, the reference, and
// whether the matching entry exists. linked: { linkId: [{ id, groupId, month, kind, status, source }] } for the entries sharing a reference (any group, and the member's held balance).
function moveOf(p, memberName, linked, byId, reversedEntry = false) {
  const out = OUT_KINDS.includes(p.kind), wallet = p.kind === 'credit_out' || p.kind === 'credit_in', o = p.other || {};
  const named = !!(o.groupName || o.groupId), where = wallet ? "the member's held balance" : named ? `${o.groupName || o.groupId}${o.month ? ' (month ' + o.month + ')' : ''}` : '';
  const pair = (p.linkId ? linked[p.linkId] || [] : []).filter(x => x.id !== p.id), heldPair = pair.find(x => x.status === 'held'), anyPair = pair[0];
  const counterpart = !p.linkId ? 'no reference' : heldPair ? 'found' : anyPair ? 'reversed' : 'missing';
  const mismatch = !!(heldPair && heldPair.source === 'payment' && named && ((o.groupId && heldPair.groupId !== o.groupId) || (o.month && heldPair.month !== o.month)));
  const amt = rs(Math.abs(p.amountPaise)), note = counterpart === 'missing' ? ' The matching entry was not found.' : counterpart === 'reversed' && !reversedEntry ? ' The matching entry is reversed.' : mismatch ? ' The matching entry is for a different group or month than recorded.' : '';
  const text = (out ? (where ? `${amt} moved out to ${where} for ${memberName}.` : `${amt} moved out for ${memberName}. Destination not recorded.`)
    : (where ? `${amt} received from ${where} for ${memberName}.` : `${amt} received for ${memberName}. Source not recorded.`)) + note;
  const orig = out && p.fromPaymentId && byId[p.fromPaymentId] ? { id: p.fromPaymentId, date: byId[p.fromPaymentId].date, receiptNo: byId[p.fromPaymentId].receiptNo || '', amountPaise: byId[p.fromPaymentId].amountPaise } : null;
  return { direction: out ? 'out' : 'in', groupId: o.groupId || '', groupName: wallet ? '' : o.groupName || '', month: wallet ? 0 : o.month || 0, wallet, recorded: !!where, where, reference: p.linkId || '', counterpart, mismatch, text, original: orig };
}

// The Collection report: for each group the lines that make up its Collection amount in the Final report, one per member and month, with the group's total. Same rule as the
// Final report (see officeCash): what members paid towards the month being collected and the months after it (the ticked excess members' money for those months included),
// and what the other members paid above the due on the months already auctioned. The total is exactly the Final report's Collection amount. Under it: the money of the period
// that is not in the amount, with the reason, and the transfers that were reversed (they change nothing). linked: see moveOf.
function collectionReport({ groups, date, linked = {} }) {
  const upTo = list => list.filter(x => (x.date || '') <= date), out = [];
  for (const { group: g, members, auctions, payments, draws } of groups) {
    const a = held(upTo(auctions)), allPays = upTo(payments), pays = held(allPays), byId = Object.fromEntries(allPays.map(p => [p.id, p]));
    const l = groupLedger({ group: g, members: members.map(m => ({ ...m, inGroup: true })), auctions: a, payments: pays, today: date });
    if (!l.months.length) continue;
    const cur = l.months.find(m => !m.isDue || a.some(v => v.month === m.month && v.date === date)), shown = cur || l.months[l.months.length - 1];
    const ex = new Set(g.excessMemberIds || []), rows = [], names = Object.fromEntries(members.map(m => [m.id, m.name])), inLedger = new Set(l.members.map(m => m.memberId));
    const order = (u, v) => u.date.localeCompare(v.date) || String(u.createdAt || '').localeCompare(String(v.createdAt || ''));
    // One ledger entry as the report shows it: the amount, how it was paid, and for a transfer where it went or came from.
    const entryOf = p => ({ id: p.id, date: p.date, kind: p.kind, mode: p.mode || '', receiptNo: p.receiptNo || '', note: p.note || '', amountPaise: p.amountPaise,
      move: TRANSFER_KINDS.includes(p.kind) ? moveOf(p, names[p.memberId] || '', linked, byId) : null });
    // Every entry behind a member's month, the way the ledger adds them up (payments, and money moved in or out), so the lines can be checked against the receipts.
    const entries = (memberId, month) => pays.filter(p => p.memberId === memberId && p.month === month).sort(order).map(entryOf);
    const lastPaid = list => list.reduce((d, p) => (COLLECTED.includes(p.kind) && p.date > d ? p.date : d), '');
    const split = (list, countedPaise, above) => {   // how much of what is counted is cash received and how much is transfers: a transfer is never new cash
      const other = sum(list.filter(e => !COLLECTED.includes(e.kind)), 'amountPaise');
      const transfer = above ? Math.max(0, Math.min(other, countedPaise)) : (countedPaise > 0 ? other : 0);
      return { cashPaise: countedPaise - transfer, transferPaise: transfer };
    };
    for (const r of l.members) for (const c of r.months) {
      const x = ex.has(r.memberId);
      if (cur && c.month >= cur.month) {
        const amt = Math.max(0, c.paidPaise || 0), pl = entries(r.memberId, c.month);
        if (amt || pl.length) rows.push({ memberId: r.memberId, memberName: r.name, month: c.month, kind: 'towards', date: lastPaid(pl), amountPaise: amt, paidPaise: c.paidPaise, duePaise: c.duePaise, payments: pl, excess: x, ...split(pl, amt, false) });
      } else if (!x && (c.advancePaise || 0) > 0) {
        const pl = entries(r.memberId, c.month);
        rows.push({ memberId: r.memberId, memberName: r.name, month: c.month, kind: 'above', date: lastPaid(pl), amountPaise: c.advancePaise, paidPaise: c.paidPaise, duePaise: c.duePaise, payments: pl, excess: false, ...split(pl, c.advancePaise, true) });
      }
    }
    rows.sort((p, q) => p.memberName.localeCompare(q.memberName) || p.month - q.month);
    // The other money that came in since the last auction (the day after the previous month's auction date) and is not in the amount, with the reason: so every payment of the period
    // is seen either counted above or here. Payments already shown inside a line above are not repeated.
    const curMonth = cur ? cur.month : l.months.length + 1, prevDate = (l.months[curMonth - 2] || {}).date || '', inPeriod = d => !prevDate || d > prevDate;
    const shownIds = new Set(rows.flatMap(r => r.payments.map(e => e.id)));
    const notCounted = pays.filter(p => inPeriod(p.date) && !shownIds.has(p.id)).sort(order).map(p => {
      const e = entryOf(p);
      const reason = e.move ? e.move.text : !inLedger.has(p.memberId) ? `${names[p.memberId] || 'This member'} is not in this group's member list now`
        : ex.has(p.memberId) ? `Excess member: paid for month ${p.month}, which is on the Excess line` : `Paid for month ${p.month}, already auctioned: it clears the due and nothing is over`;
      return { ...e, memberId: p.memberId, memberName: names[p.memberId] || '', month: p.month, reason };
    });
    // Transfers that were reversed: kept on record with who and why, and they change no figure (a reversed entry never counts).
    const reversedTransfers = allPays.filter(p => p.status === 'reversed' && TRANSFER_KINDS.includes(p.kind) && (inPeriod(p.date) || (p.reversedAt && inPeriod(p.reversedAt)))).sort(order).map(p => {
      const mv = moveOf(p, names[p.memberId] || '', linked, byId, true);
      return { id: p.id, date: p.date, memberId: p.memberId, memberName: names[p.memberId] || '', month: p.month, kind: p.kind, amountPaise: p.amountPaise, reversalPaise: -p.amountPaise, reason: p.reverseReason || '', reversedAt: p.reversedAt || '',
        reversedBy: p.reversedBy || '', reference: p.linkId || '', move: mv, text: `Reversed: ${mv.text} Reversal of ${rs(Math.abs(p.amountPaise))}${p.reverseReason ? ', reason: ' + p.reverseReason : ''}${p.reversedAt ? ', on ' + p.reversedAt : ''}${p.reversedBy ? ' by ' + p.reversedBy : ''}. Transfer reference ${p.linkId || 'not recorded'}.` };
    });
    // Reconciliation: every entry of the period is in a line above or in the not counted list, and nothing is in both.
    const countedIds = shownIds, notIds = new Set(notCounted.map(e => e.id)), periodIds = pays.filter(p => inPeriod(p.date)).map(p => p.id);
    const unlisted = periodIds.filter(id => !countedIds.has(id) && !notIds.has(id)), twice = [...notIds].filter(id => countedIds.has(id));
    const cashPaise = sum(rows, 'cashPaise'), transferPaise = sum(rows, 'transferPaise');
    // Money paid back to the cash in hand (see cashInHand) is off the total, as it is off the Final report's Collection line.
    const back = Math.min(cashInHand(g, l, auctions, draws, date).repaidPaise, sum(rows, 'amountPaise'));
    out.push({ groupId: g.id, groupName: g.name, groupNumber: g.number, month: shown.month, monthText: ORD(shown.month), date: shown.date, rows, totalPaise: sum(rows, 'amountPaise') - back, cashInHandRepaidPaise: back, cashPaise, transferPaise,
      notCounted, notCountedPaise: sum(notCounted, 'amountPaise'), notCountedFrom: prevDate, reversedTransfers,
      reconciliation: { periodEntries: periodIds.length, unlisted: unlisted.length, countedTwice: twice.length, ok: !unlisted.length && !twice.length } });
  }
  out.sort(byName);
  return { date, groups: out, totalPaise: sum(out, 'totalPaise'), cashPaise: sum(out, 'cashPaise'), transferPaise: sum(out, 'transferPaise'), cashInHandRepaidPaise: sum(out, 'cashInHandRepaidPaise') };
}

// groups: [{ group (shaped), members: [{ id, name, phone }], auctions, payments, payouts, exits }]; date: 'YYYY-MM-DD'.
function finalReport({ groups, date, companyCash = {}, badDebts = [] }) {
  const upTo = list => list.filter(x => (x.date || '') <= date);
  const collections = [], excess = [], company = [], unpaid = [], sameDay = [], payouts = [], cashTaken = [];
  let earlierToday = 0;
  for (const { group: g, members, auctions, payments, payouts: outs, exits, paybacks, draws } of groups) {
    const a = held(upTo(auctions)), pays = upTo(payments), pbs = upTo(paybacks || []);
    const l = groupLedger({ group: g, members: members.map(m => ({ ...m, inGroup: true })), auctions: a, payments: pays, today: date });
    const done = l.months.filter(m => m.isDue);
    const cur = l.months.find(m => !m.isDue || a.some(v => v.month === m.month && v.date === date));
    const cash = officeCash(l, g.excessMemberIds, pays, date, cur && cur.month, pbs), drawn = cashInHand(g, l, auctions, draws, date);
    // Members' money that paid the cash in hand back is no longer the group's collection (it is off the Taken from cash in hand block instead).
    const back = Math.min(drawn.repaidPaise, Math.max(0, cash.monthCollectionPaise));
    cashTaken.push(...drawn.rows);
    if (cur) {
      // What the amount is made of, so it can be traced to a member: the month being collected, money paid for later months, and money paid above an auctioned month's due.
      const xs = new Set(g.excessMemberIds || []), ahead = [], above = [];
      let nowPaise = 0;
      for (const r of l.members) for (const c of r.months) {
        if (c.month === cur.month) nowPaise += Math.max(0, c.paidPaise || 0);
        else if (c.month > cur.month && (c.paidPaise || 0) > 0) ahead.push({ name: r.name, month: c.month, monthText: ORD(c.month), amountPaise: c.paidPaise });
        else if (c.month < cur.month && !xs.has(r.memberId) && (c.advancePaise || 0) > 0) above.push({ name: r.name, month: c.month, monthText: ORD(c.month), amountPaise: c.advancePaise });
      }
      collections.push({ groupId: g.id, groupName: g.name, groupNumber: g.number, month: cur.month, monthText: ORD(cur.month), date: cur.date, auctioned: cur.isDue,
        amountPaise: cash.monthCollectionPaise - back, parts: { monthPaise: nowPaise, aheadPaise: sum(ahead, 'amountPaise'), abovePaise: sum(above, 'amountPaise'), ahead, above, cashInHandRepaidPaise: back } });
    }
    else if (l.months.length) {   // every month auctioned: the group stays on the Collection list until it is settled
      const last = l.months[l.months.length - 1];
      collections.push({ groupId: g.id, groupName: g.name, groupNumber: g.number, month: last.month, monthText: ORD(last.month), date: last.date, auctioned: true,
        amountPaise: cash.monthCollectionPaise - back, parts: back ? { cashInHandRepaidPaise: back } : undefined });
    }
    if ((g.excessMemberIds || []).length) {   // the members ticked as excess in Collection: what they paid for the months auctioned (the line is listed with its members even when nothing is paid yet)
      // Every month auctioned: the group is finished, so its Excess line is left out of this report (the rest of the group still shows).
      if (l.months.some(m => !m.isDue)) excess.push({ groupId: g.id, groupName: g.name, groupNumber: g.number, count: g.excessMemberIds.length, months: done.length, amountPaise: cash.excessPaidPaise, collectedPaise: cash.excessPaidPaise, ticked: true,
        completed: false });
    }
    for (const h of a.filter(v => v.heldByCompany)) {
      const used = sum(held(outs).filter(p => p.fromHeldId === h.id && p.date < date), payoutCashPaise), left = h.netPayablePaise - used;
      if (left > 0) company.push({ auctionId: h.id, groupId: g.id, groupName: g.name, groupNumber: g.number, month: h.month, date: h.date, nameUsed: h.winnerName, netPayablePaise: h.netPayablePaise, usedPaise: used, amountPaise: left });
    }
    // Company auctions (the company's own member won; nothing is paid out to a person): the money stays in the company's hands, so it is on the left, less what was lent out
    // from it (the company module's disbursements, cash out) and what was paid out on it as a payout, as of the day. Auctions taken and kept (above) are not repeated here.
    for (const h of a.filter(v => v.companyWin && !v.heldByCompany)) {
      const lent = companyCash[h.id] || 0, paid = sum(held(outs).filter(p => p.auctionId === h.id && p.mode !== 'company' && p.date < date), payoutCashPaise), left = h.netPayablePaise - lent - paid;
      if (left > 0) company.push({ auctionId: h.id, groupId: g.id, groupName: g.name, groupNumber: g.number, month: h.month, date: h.date, nameUsed: h.winnerName, netPayablePaise: h.netPayablePaise, usedPaise: lent + paid, amountPaise: left, companyAuction: true });
    }
    // Payouts not given yet: a winner of an earlier month (one already off the Collection line) whose payout has not been paid in full by the end of the day. The money is still
    // in hand, so it is on the left, like the company rows; once the payout is settled (a payment made today counts) the winner leaves the list. What was paid today to these
    // winners left the list, but it was still in hand at the start of the day, so it is on the left (payoutsEarlierPaise) and comes off in the grand total with the other payouts of the day. Company auctions and the ones kept are listed above.
    const colMonth = cur ? cur.month : l.months.length ? l.months[l.months.length - 1].month : 0;
    for (const v of a.filter(v => !v.companyWin && !v.heldByCompany && v.month < colMonth)) {
      const mine = held(outs).filter(p => p.auctionId === v.id && p.date <= date), paid = sum(mine, 'amountPaise'), left = (v.netPayablePaise || 0) - paid;
      earlierToday += sum(mine.filter(p => p.date === date), payoutCashPaise);
      if (left > 0) unpaid.push({ auctionId: v.id, groupId: g.id, groupName: g.name, groupNumber: g.number, month: v.month, date: v.date, winnerName: v.winnerName, netPayablePaise: v.netPayablePaise || 0, paidPaise: paid, amountPaise: left });
    }
    // Winners of the auction held today (the month being collected): their payout comes out of this group's Collection line above, so they are only listed here, to see who is
    // still to be paid. Nothing on this list is added to or taken off any total; from the next day they move to the list above.
    for (const v of a.filter(v => !v.companyWin && !v.heldByCompany && !(v.month < colMonth))) {
      const paid = sum(held(outs).filter(p => p.auctionId === v.id && p.date <= date), 'amountPaise'), left = (v.netPayablePaise || 0) - paid;
      if (left > 0) sameDay.push({ auctionId: v.id, groupId: g.id, groupName: g.name, groupNumber: g.number, month: v.month, date: v.date, winnerName: v.winnerName, netPayablePaise: v.netPayablePaise || 0, paidPaise: paid, amountPaise: left });
    }
    for (const p of held(outs).filter(p => p.date === date && payoutCashPaise(p) > 0)) {
      const auc = auctions.find(v => v.id === p.auctionId) || {}, from = p.fromHeldId ? auctions.find(v => v.id === p.fromHeldId) : null;
      payouts.push({ payoutId: p.id, groupId: g.id, groupName: g.name, month: auc.month || 0, winnerName: auc.winnerName || '', mode: p.mode || '', amountPaise: payoutCashPaise(p),
        fromHeldMonth: from ? from.month : 0 });
    }
  }
  // Every member's shortage is listed, the ticked excess members' too (what an excess member has not paid for an auctioned month is a shortage like anyone's).
  // Dues: members who owe for months already due. The company's own member and its seats are the company's, never members' dues: left out (as on Dues & shortage).
  const coIds = new Set(groups.flatMap(x => (x.members || []).filter(m => m.isCompany).map(m => m.id)));
  const owes = r => r.shortPaise > 0 && !coIds.has(r.memberId);
  const dues = dailySummary({ groups, date }).balance.map(b => ({ ...b, rows: b.rows.filter(owes), shortPaise: sum(b.rows.filter(owes), 'shortPaise') })).filter(b => b.rows.length);
  // Bad debt: what members still owe from completed chits is a shortage too (one block of its own, a line per person), and what was collected is money in hand.
  const owing = badDebts.filter(d => bad.balance(d, date) > 0), badCollected = badDebts.filter(d => d.status !== 'cancelled' && d.date <= date && bad.collected(d, date) > 0);
  if (owing.length) dues.push({ groupId: 'bad-debt', groupName: 'Bad debt (completed chits)', badDebt: true, monthText: '', date: '', rows: owing.map(d => ({ memberId: d.memberId || d.id, name: d.name + (d.shopNo ? ' · Shop ' + d.shopNo : '') + (d.previousChit ? ' · ' + d.previousChit : ''), shortPaise: bad.balance(d, date) })), shortPaise: owing.reduce((t, d) => t + bad.balance(d, date), 0) });
  const badCollectedPaise = badCollected.reduce((t, d) => t + bad.collected(d, date), 0);
  collections.sort(byName); excess.sort(byName); company.sort((x, y) => byName(x, y) || x.month - y.month); unpaid.sort((x, y) => byName(x, y) || x.month - y.month); sameDay.sort((x, y) => byName(x, y) || x.month - y.month); payouts.sort(byName);
  const collectionsPaise = sum(collections, 'amountPaise'), excessPaise = sum(excess, 'amountPaise'), companyPaise = sum(company, 'amountPaise'), unpaidPaise = sum(unpaid, 'amountPaise');
  cashTaken.sort((x, y) => byName(x, y) || x.month - y.month || x.date.localeCompare(y.date));
  const cashInHandPaise = sum(cashTaken, 'amountPaise');
  const leftPaise = collectionsPaise + excessPaise + companyPaise + unpaidPaise + earlierToday + badCollectedPaise, duePaise = sum(dues, 'shortPaise'), totalPaise = leftPaise - duePaise - cashInHandPaise, payoutsPaise = sum(payouts, 'amountPaise');
  return { date, collections, excess, company, unpaid, sameDay, dues, payouts, cashTaken: cashTaken.filter(x => x.amountPaise > 0), badCollected: badCollected.map(d => ({ id: d.id, name: d.name, previousChit: d.previousChit || '', amountPaise: bad.collected(d, date) })),
    totals: { sameDayPaise: sum(sameDay, 'amountPaise'), cashInHandPaise, badCollectedPaise, collectionsPaise, excessPaise, companyPaise, unpaidPaise, payoutsEarlierPaise: earlierToday, leftPaise, duePaise, totalPaise, payoutsPaise, grandPaise: totalPaise - payoutsPaise } };
}

module.exports = { finalReport, collectionReport, TRANSFER_KINDS, extraMonths, cashInHand };
