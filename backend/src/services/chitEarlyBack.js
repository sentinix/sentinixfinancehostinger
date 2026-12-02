// Chit: payments that went into a later month too early. Before 21-11-2026 Collect from member filled the month being collected up to its due and put the rest
// into the next month at once, even though that month's collection had not started (its auction date had not come). A month is collected from its auction (its
// auction date, or the day its auction was recorded if earlier) to the day before the next one; money paid in that time belongs to it (above its due it is its
// excess, moved on automatically from the next month's auction date: services/chitAutoMoves). Once per organization, each such payment is put back (re-filed,
// with the change kept on it) into the month being collected on the day it was paid. Left alone: payments someone already moved on purpose (re-filed), and
// payments part of which was moved by hand.
'use strict';

const dmy = d => (d ? d.split('-').reverse().join('-') : '');

// starts: the day each month's collection starts ([month 1's, month 2's, …]): its auction date, or the day its auction was recorded when earlier.
function monthStarts(auctionDates, heldAuctions = []) {
  return (auctionDates || []).map((d, i) => {
    const held = heldAuctions.filter(a => a.status === 'held' && a.month === i + 1 && a.date).map(a => a.date).sort()[0];
    return held && (!d || held < d) ? held : d || '';
  });
}
// The month being collected on `date`: the latest month whose collection had started by then (month 1 before the first auction).
const collectingOn = (starts, date) => { let m = 1; starts.forEach((s, i) => { if (s && s <= date) m = i + 1; }); return m; };

// payments: one group's entries. Answers [{ payment, to }]: the payments sitting in a month whose collection had not started on the day they were paid.
function earlyPayments(starts, payments) {
  const live = payments.filter(p => p.status === 'held');
  const movedOut = new Set(live.filter(x => x.kind === 'move_out' && x.fromPaymentId).map(x => x.fromPaymentId));
  const out = [];
  for (const p of live) {
    if (!['payment', 'advance'].includes(p.kind) || p.auto || !p.date || !(p.month > 1) || (p.refiles || []).length || movedOut.has(p.id)) continue;
    const start = starts[p.month - 1];
    if (!start || p.date >= start) continue;   // paid once its month's collection had started: where it belongs
    const to = collectingOn(starts, p.date);
    if (to < p.month) out.push({ payment: p, to });
  }
  return out;
}

async function earlyBackOnce() {
  const M = require('../models'), { runWithTenant, withoutTenant } = require('./tenancy');
  const { shape } = require('../controllers/chitBookController');
  const tenants = await withoutTenant(async () => M.ChitGroup.distinct('tenantId'));
  for (const tid of tenants) {
    const key = 'chit-early-back-' + tid;
    if (await M.Migration.exists({ _id: key })) continue;
    const r = await runWithTenant(tid, async () => {
      let n = 0, paise = 0;
      for (const raw of await M.ChitGroup.find({}).lean()) {
        if (!raw.startDate) continue;
        const g = shape(raw), starts = monthStarts(g.auctions, await M.ChitAuction.find({ groupId: g.id, status: 'held' }).select('month date status').lean());
        for (const x of earlyPayments(starts, await M.ChitPayment.find({ groupId: g.id }).lean())) {
          const p = x.payment, reason = `Paid ${dmy(p.date)}, before month ${p.month}'s collection started (${dmy(starts[p.month - 1])}): back to month ${x.to} (one-time fix)`;
          const u = await M.ChitPayment.updateOne({ id: p.id, status: 'held', month: p.month }, { $set: { month: x.to }, $push: { refiles: { from: p.month, to: x.to, by: 'system', at: new Date().toISOString(), reason: reason.slice(0, 200) } } });
          if (u.modifiedCount) { n++; paise += p.amountPaise; }
        }
      }
      return { n, paise };
    });
    await M.Migration.create({ _id: key });
    if (r.n) console.log(`Chit: put back ${r.n} payment(s) (₹${(r.paise / 100).toFixed(2)}) entered into a month before its collection started, in ${tid}`);
  }
}

// The one-time fix above is undone, once, everywhere (it is no longer run): every payment it re-filed (a refile by 'system' with "(one-time fix)") and still in the
// month it was put in goes back to the month it was in, with the change kept on it. Payments moved again since (by hand or bulk move) are left where they are.
const FIX_NOTE = /\(one-time fix\)$/;
function fixedByEarlyBack(payments) {
  return payments.filter(p => p.status === 'held').map(p => { const r = [...(p.refiles || [])].reverse().find(x => x.by === 'system' && FIX_NOTE.test(String(x.reason || ''))); return r && (p.refiles[p.refiles.length - 1] === r) && p.month === r.to ? { payment: p, back: r.from } : null; }).filter(Boolean);
}
async function undoEarlyBackOnce() {
  const M = require('../models'), { runWithTenant, withoutTenant } = require('./tenancy');
  const tenants = await withoutTenant(async () => M.ChitGroup.distinct('tenantId'));
  for (const tid of tenants) {
    const key = 'chit-early-back-undo-' + tid;
    if (await M.Migration.exists({ _id: key })) continue;
    const n = await runWithTenant(tid, async () => {
      let done = 0;
      for (const x of fixedByEarlyBack(await M.ChitPayment.find({ 'refiles.by': 'system', status: 'held' }).lean())) {
        const p = x.payment, u = await M.ChitPayment.updateOne({ id: p.id, status: 'held', month: p.month }, { $set: { month: x.back }, $push: { refiles: { from: p.month, to: x.back, by: 'system', at: new Date().toISOString(), reason: 'One-time fix undone: back to the month it was entered in' } } });
        if (u.modifiedCount) done++;
      }
      return done;
    });
    await M.Migration.create({ _id: key });
    if (n) console.log(`Chit: undid the one-time fix for ${n} payment(s), in ${tid}`);
  }
}

module.exports = { monthStarts, collectingOn, earlyPayments, earlyBackOnce, fixedByEarlyBack, undoEarlyBackOnce };
