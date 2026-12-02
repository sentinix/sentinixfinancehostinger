// The automatic moves of a member's money between the months of one group. Pure (no database); the controller writes what this plans (as linked move_out / move_in entries marked
// auto) and works it out again from the ordinary payments every time, so a payment deleted or changed takes its moves with it.
//   1. Money a member has paid ahead into a later month pays that member's shortage of an earlier, finalized month, oldest short month first, from the earliest later month
//      holding an advance — whenever it was paid (before or after the earlier month's auction). A move someone reversed on purpose is not made again (undone).
//   2. Once a month is finalized (its auction is recorded) and the next month's collection has started (its auction date has come, or its auction is recorded), whatever a
//      member paid above that month's due moves to the next month on its own, month after
//      month (an excess carried into a finalized month that is paid up moves on again). Nothing moves out of the last month, out of a month that is not finalized yet, for a spare
//      place, for a member who has left, or for members ticked as excess (their money is kept for later months on purpose). A deleted automatic move of an excess is
//      made again (the excess always moves on); only rule 1's moves stay undone once deleted.
'use strict';

const spareIn = (group, memberId, month) => {
  const s = (group.spares || []).find(x => x.memberId === memberId);
  return !!s && (!s.fromMonth || month < s.fromMonth);
};

// ledger: groupLedger() of the group worked out from the ordinary (non-auto) payments only. payments: those same entries (no longer needed: every advance counts). undone: Set of 'memberId|fromMonth|toMonth' for automatic moves someone reversed on purpose (never made again).
// Answers [{ memberId, from, to, amt, forward }]; forward: the excess of a finalized month moved to the next one.
function planAutoMoves({ ledger, group, excessMemberIds = [], undone = new Set(), payments = null }) {
  const want = [], ticked = new Set(excessMemberIds);
  for (const r of ledger.members) {
    const paid = r.months.map(x => x.paidPaise);   // what each month holds as the moves below are made
    const short = r.months.filter(x => x.isDue && x.overduePaise > 0).map(x => ({ month: x.month, left: x.overduePaise }));
    const ahead = r.months.filter(x => x.advancePaise > 0).map(x => ({ month: x.month, left: x.advancePaise }));
    const taken = new Map();   // month → what rule 1 has taken out of it so far
    for (const sm of short) for (const a of ahead) {
      if (a.month <= sm.month || !a.left || !sm.left || undone.has(`${r.memberId}|${a.month}|${sm.month}`)) continue;
      const amt = Math.min(a.left, sm.left); if (!(amt > 0)) continue;   // any advance, whenever paid
      a.left -= amt; sm.left -= amt; taken.set(a.month, (taken.get(a.month) || 0) + amt);
      want.push({ memberId: r.memberId, from: a.month, to: sm.month, amt, forward: false });
      paid[a.month - 1] -= amt; paid[sm.month - 1] += amt;
    }
    if (r.inGroup === false || ticked.has(r.memberId)) continue;
    for (let m = 1; m < group.months; m++) {
      const c = r.months[m - 1], nx = ledger.months[m];   // nx: the next month
      if (!c.isDue || spareIn(group, r.memberId, m)) continue;
      // The excess stays in its month while that month is being collected: it moves to the next month only once the next month's auction date has come (or its auction
      // is recorded), i.e. when the next month's collection starts.
      if (!nx || !(nx.datePassed || nx.auctionRecorded)) continue;
      const excess = paid[m - 1] - c.duePaise;
      if (excess <= 0) continue;   // always moved on, even if an earlier automatic move of it was deleted (to keep a member's excess, tick them as an excess member)
      want.push({ memberId: r.memberId, from: m, to: m + 1, amt: excess, forward: true });
      paid[m - 1] -= excess; paid[m] += excess;
    }
  }
  return want;
}

module.exports = { planAutoMoves };
