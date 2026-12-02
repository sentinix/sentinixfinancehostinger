// Money collected on or after a month's auction date is for a later month (the month being collected now), not for the month already auctioned: it never pays
// that month's shortage unless the collector chooses that month on purpose (the payment is then marked `earlier`). Pure helpers, and the one-time move of the
// payments already entered that way.
//   collectMonthOf(auctions, date): the month a payment dated `date` is for: the first month whose auction date is after it (the last month at the end).
//   afterAuction(auctions, month, date): a payment for `month` dated on or after that month's auction date (never for the last month: there is no later one).
//   misplaced(auctions, payments): the payments of one group collected after their month's auction (not on purpose), with what is left of each and its month.
'use strict';

const collectMonthOf = (auctions, date) => { const i = (auctions || []).findIndex(d => d && d > date); return i < 0 ? (auctions || []).length : i + 1; };
const afterAuction = (auctions, month, date) => { const d = (auctions || [])[month - 1]; return !!d && !!date && date >= d && month < (auctions || []).length; };

function misplaced(auctions, payments) {
  const live = payments.filter(p => p.status === 'held');
  const movedOut = id => live.filter(x => x.kind === 'move_out' && x.fromPaymentId === id).reduce((t, x) => t - x.amountPaise, 0);
  const out = [];
  for (const p of live) {
    if (!['payment', 'advance'].includes(p.kind) || p.auto || p.earlier || !afterAuction(auctions, p.month, p.date)) continue;
    const to = collectMonthOf(auctions, p.date);
    if (to <= p.month) continue;
    const left = p.amountPaise - movedOut(p.id);
    if (left > 0) out.push({ payment: p, to, amountPaise: left });
  }
  return out;
}

const dmy = d => (d ? d.split('-').reverse().join('-') : '');

// Once per organization (Migration 'chit-after-auction-<tenant>'): every group's payments collected on or after their month's auction date are moved to the month
// they were collected for, as ordinary move entries linked to the payment (Delete on the move puts it back). Nothing else changes.
async function moveTenant() {
  const { ChitGroup, ChitPayment } = require('../models'), { newId } = require('../utils/ids'), { today } = require('../utils/dates');
  const { shape } = require('../controllers/chitBookController');
  let moved = 0, paise = 0;
  for (const raw of await ChitGroup.find({}).lean()) {
    if (!raw.startDate) continue;
    const g = shape(raw), list = misplaced(g.auctions, await ChitPayment.find({ groupId: g.id }).lean());
    const rows = list.flatMap(x => {
      const p = x.payment, linkId = newId('mv'), note = `Collected ${dmy(p.date)}, after month ${p.month}'s auction (${dmy(g.auctions[p.month - 1])}): for month ${x.to}`.slice(0, 200);
      return [{ id: newId('cp'), groupId: g.id, month: p.month, memberId: p.memberId, kind: 'move_out', amountPaise: -x.amountPaise, date: today(), note, linkId, fromPaymentId: p.id, other: { groupId: g.id, groupName: g.name, month: x.to }, createdBy: 'system' },
        { id: newId('cp'), groupId: g.id, month: x.to, memberId: p.memberId, kind: 'move_in', amountPaise: x.amountPaise, date: today(), note, linkId, other: { groupId: g.id, groupName: g.name, month: p.month }, createdBy: 'system' }];
    });
    if (rows.length) { await ChitPayment.insertMany(rows); moved += list.length; paise += list.reduce((t, x) => t + x.amountPaise, 0); }
  }
  return { moved, paise };
}
async function moveAfterAuctionOnce() {
  const M = require('../models'), { runWithTenant, withoutTenant } = require('./tenancy');
  const tenants = await withoutTenant(async () => M.ChitGroup.distinct('tenantId'));
  for (const tid of tenants) {
    const key = 'chit-after-auction-' + tid;
    if (await M.Migration.exists({ _id: key })) continue;
    const r = await runWithTenant(tid, moveTenant);
    await M.Migration.create({ _id: key });
    if (r.moved) console.log(`Chit: moved ${r.moved} payment(s) (₹${(r.paise / 100).toFixed(2)}) collected after their month's auction to the month they were for, in ${tid}`);
  }
}

// The one-time move above was wrong for how collections are entered (an earlier month's money is often entered later), so it is undone, once, everywhere: every
// move it made (both halves: made by 'system', note "Collected …, after month N's auction …") is marked reversed, as Delete on each would, and the payments are back in
// the month they were entered for. It never runs again (moveAfterAuctionOnce is no longer called).
const MOVE_NOTE = /^Collected \d\d-\d\d-\d{4}, after month \d+'s auction/;
async function undoAfterAuctionMovesOnce() {
  const M = require('../models'), { runWithTenant, withoutTenant } = require('./tenancy'), { today } = require('../utils/dates');
  const tenants = await withoutTenant(async () => M.ChitGroup.distinct('tenantId'));
  for (const tid of tenants) {
    const key = 'chit-after-auction-undo-' + tid;
    if (await M.Migration.exists({ _id: key })) continue;
    const r = await runWithTenant(tid, () => M.ChitPayment.updateMany({ createdBy: 'system', kind: { $in: ['move_out', 'move_in'] }, status: 'held', note: MOVE_NOTE },
      { $set: { status: 'reversed', reverseReason: 'Automatic after-auction move undone', reversedBy: 'system', reversedAt: today() } }));
    await M.Migration.create({ _id: key });
    if (r.modifiedCount) console.log(`Chit: undid ${r.modifiedCount} automatic after-auction move entr(ies) in ${tid}`);
  }
}

module.exports = { collectMonthOf, afterAuction, misplaced, moveAfterAuctionOnce, moveTenant, undoAfterAuctionMovesOnce, MOVE_NOTE };
