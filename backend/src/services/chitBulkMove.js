// Bulk move: many members' payments entered in one month that belong to another (for example next month's collection sitting in the month before). Pure (no
// database): which payments of a group can be moved, and what is left of each.
//   candidates(payments, { fromMonth, from, to, memberIds? }): the payments collected from members (payment / advance, standing) in `fromMonth`, dated from `from` to
//   `to` (either may be blank), each with what is left of it (less what was already moved out of it), oldest first. Answers [{ payment, leftPaise }].
'use strict';

function candidates(payments, { fromMonth, from = '', to = '', memberIds = null }) {
  const live = payments.filter(p => p.status === 'held');
  const movedOut = id => live.filter(x => x.kind === 'move_out' && x.fromPaymentId === id).reduce((t, x) => t - x.amountPaise, 0);
  const keep = memberIds ? new Set(memberIds) : null;
  return live
    .filter(p => ['payment', 'advance'].includes(p.kind) && p.month === fromMonth && (!from || p.date >= from) && (!to || p.date <= to) && (!keep || keep.has(p.memberId)))
    .map(p => ({ payment: p, leftPaise: p.amountPaise - movedOut(p.id) }))
    .filter(x => x.leftPaise > 0)
    .sort((a, b) => a.payment.date.localeCompare(b.payment.date) || String(a.payment.receiptNo || '').localeCompare(String(b.payment.receiptNo || '')));
}

// Which moves already made are a whole payment moved to another month of its own group (made by a person, not automatic): those are re-filed instead,
// the payment itself put in that month. payments: one group's entries. Answers [{ payment, out, into }] (out / into: the two halves of the move).
function wholeMoves(payments) {
  const live = payments.filter(p => p.status === 'held'), byId = new Map(live.map(p => [p.id, p]));
  const outs = live.filter(x => x.kind === 'move_out' && x.fromPaymentId && !x.auto && x.createdBy !== 'system' && x.other && x.other.groupId === x.groupId && !x.other.memberId);
  const res = [];
  for (const out of outs) {
    const p = byId.get(out.fromPaymentId);
    if (!p || !['payment', 'advance'].includes(p.kind) || p.month !== out.month) continue;
    if (outs.filter(x => x.fromPaymentId === p.id).length !== 1 || -out.amountPaise !== p.amountPaise) continue;   // all of it, in one move
    const into = live.find(x => x.kind === 'move_in' && x.linkId === out.linkId && x.groupId === out.groupId && x.month === out.other.month);
    if (into) res.push({ payment: p, out, into });
  }
  return res;
}

// Once per organization (Migration 'chit-refile-moves-<tenant>'): every whole payment moved to another month of its group is re-filed: the payment itself goes to
// that month (with the move kept on it as a refile) and the move's two entries are marked reversed. The totals do not change.
async function refileMovesOnce() {
  const M = require('../models'), { runWithTenant, withoutTenant } = require('./tenancy'), { today } = require('../utils/dates');
  const tenants = await withoutTenant(async () => M.ChitGroup.distinct('tenantId'));
  for (const tid of tenants) {
    const key = 'chit-refile-moves-' + tid;
    if (await M.Migration.exists({ _id: key })) continue;
    const n = await runWithTenant(tid, async () => {
      let done = 0;
      for (const g of await M.ChitGroup.find({}).select('id').lean()) {
        for (const x of wholeMoves(await M.ChitPayment.find({ groupId: g.id }).lean())) {
          const r = await M.ChitPayment.updateOne({ id: x.payment.id, status: 'held', month: x.payment.month }, { $set: { month: x.into.month, ...(x.out.bulkId ? { bulkId: x.out.bulkId } : {}) },
            $push: { refiles: { from: x.payment.month, to: x.into.month, by: x.out.createdBy || '', at: x.out.createdAt ? new Date(x.out.createdAt).toISOString() : '', reason: x.out.note || '', ...(x.out.bulkId ? { bulkId: x.out.bulkId } : {}) } } });
          if (!r.modifiedCount) continue;
          await M.ChitPayment.updateMany({ id: { $in: [x.out.id, x.into.id] }, status: 'held' }, { $set: { status: 'reversed', reverseReason: `Re-filed: the payment itself is in month ${x.into.month} now`, reversedBy: 'system', reversedAt: today() } });
          done++;
        }
      }
      return done;
    });
    await M.Migration.create({ _id: key });
    if (n) console.log(`Chit: ${n} moved payment(s) re-filed into the month they were moved to, in ${tid}`);
  }
}

module.exports = { candidates, wholeMoves, refileMovesOnce };
