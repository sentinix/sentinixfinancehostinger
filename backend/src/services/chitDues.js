// The one place that decides what members owe and have paid in a simple Chit group. Every screen (Dues & shortage, Group dues, Collect from member, Daily summary, Profit by
// chit, the payments reports and the member ledger) reads these figures, so they cannot disagree. Pure (no database).
//
// A month is in one of three states:
//   - 'not_due'         (Not Due Yet)    its auction date has not come. Its share is only an estimate (Estimated Share): the chit value ÷ months, less any dividend already recorded.
//   - 'auction_pending' (Auction Pending) its auction date has passed but no auction is recorded, so the dividend is unknown. The full share is shown as an estimate and is NOT counted
//                                         in dues, overdue, pending or outstanding until the auction is recorded.
//   - 'finalized'       its auction date has passed and an auction is recorded: the due is final = chit value ÷ months − the dividends of the auctions held that month.
// Only finalized months make up Gross Due and Gross Overdue. Money paid for a month that is not finalized, and money paid above a finalized month's due, is the Advance balance;
// an automatic move (services/chitAutoMoves.js) carries what a member paid above a finalized month's due on to the next month, and pays an earlier short month from a later advance. Net Outstanding = Gross Overdue − Advance balance, shown beside the gross figure.
'use strict';
const { monthDue } = require('./chitAuction');

// Entries counted as money from the member in this group: collected, and excess held with the member used here (less a month's excess moved out to be held with them).
const COLLECTED = ['payment', 'advance', 'credit_in', 'credit_out', 'deduction'];
const STATUS = { FINAL: 'finalized', PENDING: 'auction_pending', FUTURE: 'not_due' };

const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);

// group: { valuePaise, months, auctions: [date…] }; members: [{ id, name, phone, inGroup }]; auctions: every ChitAuction of the group; payments: every ChitPayment of the
// group (reversed ones too: they show in the history, they never count); today: 'YYYY-MM-DD'.
// A spare place (group.spares: [{ memberId, fromMonth }]): the member owes nothing while it is spare (fromMonth 0), and from month N on once it is filled; never a shortage before.
function isSpare(group, memberId, month) {
  const s = (group.spares || []).find(x => x.memberId === memberId);
  return !!s && (!s.fromMonth || month < s.fromMonth);
}

function groupLedger({ group, members, auctions, payments, today }) {
  const live = payments.filter(p => p.status === 'held');
  const paidOf = (memberId, month) => live.reduce((t, p) => t + (p.memberId === memberId && p.month === month ? p.amountPaise : 0), 0);
  const months = Array.from({ length: group.months }, (_, i) => {
    const month = i + 1, held = auctions.filter(a => a.month === month && a.status === 'held'), d = monthDue(group, held);
    const date = group.auctions[i] || '', datePassed = !!date && date <= today;
    // A month is final once its auction is recorded, even before its auction date (an auction held early): its due is known, so its excess moves on and its shortage
    // is carried from then. No auction yet: Not Due Yet before its date, Auction Pending after it.
    const status = held.length ? STATUS.FINAL : !datePassed ? STATUS.FUTURE : STATUS.PENDING;
    return { month, date, datePassed, status, isDue: status === STATUS.FINAL, auctionRecorded: held.length > 0, ...d };   // basePaise: the full share; duePaise: after dividends
  });
  const rows = members.map(m => {
    const perMonth = months.map(mo => {
      const share = m.inGroup && !isSpare(group, m.id, mo.month) ? mo.duePaise : 0, paid = paidOf(m.id, mo.month), final = mo.isDue;
      return { month: mo.month, status: mo.status, isDue: final, datePassed: mo.datePassed,
        duePaise: share,                                   // final when isDue; otherwise the estimate
        estimatedSharePaise: final ? 0 : share,            // what a month that is not finalized is estimated at
        paidPaise: paid, balancePaise: paid - share,
        allocatedPaise: final ? Math.min(Math.max(0, paid), share) : 0,   // paid towards this finalized month's due
        overduePaise: final ? Math.max(0, share - paid) : 0,
        advancePaise: final ? Math.max(0, paid - share) : Math.max(0, paid) };   // paid above a finalized due, or for a month not finalized
    });
    const mine = live.filter(p => p.memberId === m.id), final = perMonth.filter(x => x.isDue);
    const grossDue = sum(final, x => x.duePaise), paid = sum(perMonth, x => x.paidPaise), grossOverdue = sum(perMonth, x => x.overduePaise), advance = sum(perMonth, x => x.advancePaise);
    const firstOverdue = perMonth.find(x => x.overduePaise > 0);
    return {
      memberId: m.id, name: m.name, phone: m.phone, inGroup: m.inGroup !== false, months: perMonth,
      totalDuePaise: sum(perMonth, x => x.duePaise),       // the whole chit, with the estimated months at their estimate
      dueSoFarPaise: grossDue, grossDuePaise: grossDue, paidPaise: paid,
      allocatedPaise: sum(perMonth, x => x.allocatedPaise),
      grossOverduePaise: grossOverdue, shortPaise: grossOverdue, overdueMonths: perMonth.filter(x => x.overduePaise > 0).length, oldestUnpaidDate: firstOverdue ? months[firstOverdue.month - 1].date : '',
      advanceBalancePaise: advance,
      advanceFuturePaise: sum(perMonth.filter(x => x.status === STATUS.FUTURE), x => x.advancePaise), advancePendingPaise: sum(perMonth.filter(x => x.status === STATUS.PENDING), x => x.advancePaise),
      advanceOverpaidPaise: sum(final, x => x.advancePaise),
      netOutstandingPaise: Math.max(0, grossOverdue - advance),
      futureEstimatedPaise: sum(perMonth.filter(x => x.status === STATUS.FUTURE), x => x.estimatedSharePaise),
      auctionPendingEstimatedPaise: sum(perMonth.filter(x => x.status === STATUS.PENDING), x => x.estimatedSharePaise),
      collectedPaise: sum(mine.filter(p => COLLECTED.includes(p.kind)), p => p.amountPaise),
      movedInPaise: sum(mine.filter(p => p.kind === 'move_in'), p => p.amountPaise), movedOutPaise: -sum(mine.filter(p => p.kind === 'move_out'), p => p.amountPaise),
      balancePaise: paid - grossDue,   // the net position: > 0 ahead, < 0 behind (after advances); the gross and net figures above are the ones to show
      lastPaid: mine.filter(p => p.kind === 'payment' || p.kind === 'advance').reduce((d, p) => (p.date > d ? p.date : d), '')
    };
  });
  const monthRows = months.map(mo => {
    const cells = rows.map(r => r.months[mo.month - 1]);
    return { ...mo, owedPaise: mo.isDue ? sum(cells, c => c.duePaise) : 0, estimatedSharePaise: sum(cells, c => c.estimatedSharePaise), paidPaise: sum(cells, c => c.paidPaise),
      advancePaise: sum(cells, c => c.advancePaise), excessPaise: sum(cells, c => c.advancePaise), shortagePaise: sum(cells, c => c.overduePaise),
      unpaidMembers: cells.filter(c => c.overduePaise > 0).length };
  });
  const byId = Object.fromEntries(members.map(m => [m.id, m.name]));
  const t = k => sum(rows, r => r[k]);
  return {
    months: monthRows,
    members: rows,
    totals: {
      owedPaise: t('totalDuePaise'), dueSoFarPaise: t('dueSoFarPaise'), grossDuePaise: t('grossDuePaise'), paidPaise: t('paidPaise'), allocatedPaise: t('allocatedPaise'),
      grossOverduePaise: t('grossOverduePaise'), shortagePaise: t('grossOverduePaise'), advanceBalancePaise: t('advanceBalancePaise'), excessPaise: t('advanceBalancePaise'),
      advanceFuturePaise: t('advanceFuturePaise'), advancePendingPaise: t('advancePendingPaise'), advanceOverpaidPaise: t('advanceOverpaidPaise'),
      netOutstandingPaise: t('netOutstandingPaise'), futureEstimatedPaise: t('futureEstimatedPaise'), auctionPendingEstimatedPaise: t('auctionPendingEstimatedPaise'),
      collectedPaise: t('collectedPaise'), movedInPaise: t('movedInPaise'), movedOutPaise: t('movedOutPaise'),
      monthsDue: months.filter(m => m.isDue).length, auctionPendingMonths: months.filter(m => m.status === STATUS.PENDING).length, notDueMonths: months.filter(m => m.status === STATUS.FUTURE).length
    },
    history: [...payments].sort((a, b) => b.date.localeCompare(a.date) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .map(p => ({ id: p.id, date: p.date, month: p.month, memberId: p.memberId, memberName: byId[p.memberId] || '', kind: p.kind, mode: p.mode || '', receiptNo: p.receiptNo || '', amountPaise: p.amountPaise,
        note: p.note || '', other: p.other && p.other.groupId ? p.other : null, status: p.status, reverseReason: p.reverseReason || '', by: p.createdBy || '',
        lateFeePaise: p.lateFeePaise || 0, monthStatus: (months[p.month - 1] || {}).status || '' }))
  };
}

// What a member still owes from the months before `month` (finalized months only, as everywhere): carried on to the month being collected, so the
// collector sees one figure to collect and the shortage of an earlier month is never forgotten. perMonth: a member's months from groupLedger.
function carriedShort(perMonth, month) {
  const months = perMonth.filter(x => x.month < month && x.overduePaise > 0).map(x => ({ month: x.month, shortPaise: x.overduePaise }));
  return { previousShortPaise: sum(months, x => x.shortPaise), previousMonths: months };
}

// Money collected against a carried shortage: the oldest month first, each up to its shortage; whatever is left goes to the month being collected
// (and, above what it owes, stays there as excess, as before). Returns [{ month, amountPaise }] with the months in order.
function oldestFirst(previousMonths, month, amountPaise) {
  const parts = [];
  let left = amountPaise;
  for (const x of [...previousMonths].sort((a, b) => a.month - b.month)) {
    if (left <= 0) break;
    const take = Math.min(left, x.shortPaise);
    if (take > 0) { parts.push({ month: x.month, amountPaise: take }); left -= take; }
  }
  if (left > 0) parts.push({ month, amountPaise: left });
  return parts;
}

module.exports = { groupLedger, isSpare, carriedShort, oldestFirst, COLLECTED, STATUS };
