// Once, on upgrade: the first Vegetables screens kept bulk lots (VegLot) and bills (VegSale). The wholesale system keeps Pattis, batches,
// stock movements and invoices instead. Every organization's lots and bills are carried over, so nothing entered is lost and every balance
// stays the same:
//   a lot      → a confirmed Patti (one line: the lot's weight, rate and charges, inspection passed) and a batch at the lot's cost, with a
//                'purchase' movement; what the lot wrote off when closed becomes a wastage entry;
//   a bill     → an invoice with the same lines and rates, its 'sale' movements out of the lot's batch (a cancelled bill: a cancelled invoice,
//                no movements), and a note naming the old bill number. A walk-in bill goes to a customer called "Walk-in";
//   a payment  → linked to the new Patti or invoice (saleId / lotId stay on it as they were).
// The old records are left untouched. It runs once per organization (Migration 'veglegacy-<tenant>').
'use strict';
const M = require('../models');
const V = require('./vegBook');
const S = require('./vegStore');
const { runWithTenant, withoutTenant } = require('./tenancy');
const { nextNo } = require('./financeStore');

async function migrateTenant() {
  const lots = await M.VegLot.find({}).sort({ _id: 1 }).lean();
  const sales = await M.VegSale.find({}).sort({ _id: 1 }).lean();
  if (!lots.length && !sales.length) return { lots: 0, sales: 0 };
  const by = 'migration', items = new Map(), batchOf = new Map(), pattiOf = new Map();
  const itemFor = async name => {
    if (items.has(name)) return items.get(name);
    const it = (await M.VegItem.findOne({ name, variety: '' }).lean()) || (await M.VegItem.create({ name, variety: '', createdBy: by })).toObject();
    items.set(name, it); return it;
  };
  for (const lot of lots.filter(l => l.status !== 'cancelled')) {
    const item = await itemFor(lot.item);
    const line = { lineId: 'l' + lot.id, itemId: item.id, itemName: item.name, variety: '', grade: 'A', billedMilli: 0, receivedMilli: lot.qtyMilli, rejectedMilli: 0, ratePaise: lot.ratePaise, trays: 0,
      inspection: { status: 'passed', condition: '', reason: '', by, at: '' } };
    const charges = [['Transport', lot.transportPaise], ['Labour / coolie', lot.labourPaise], ['Other', lot.otherPaise]].filter(([, a]) => a > 0).map(([label, amountPaise]) => ({ label, type: 'our_expense', amountPaise, transportId: '' }));
    const f = V.pattiFigures({ lines: [line], charges }, { amountOn: 'accepted' });
    const p = await M.VegPatti.create({ pattiNo: (await S.nextVegNo('patti')).no, date: lot.date, vendorId: lot.supplierId, lines: [line], charges, status: 'confirmed', amountOn: 'accepted',
      figures: { ...f, lines: f.lines.map(l => ({ lineId: l.lineId, itemId: l.itemId, itemName: l.itemName, grade: l.grade, billedMilli: l.billedMilli, receivedMilli: l.receivedMilli, rejectedMilli: 0, shortageMilli: 0,
        acceptedMilli: l.acceptedMilli, payableMilli: l.payableMilli, ratePaise: l.ratePaise, amountPaise: l.amountPaise, costPaise: l.costPaise })) },
      note: `Carried over from lot ${lot.lotNo}${lot.note ? ' · ' + lot.note : ''}`, confirmedBy: lot.createdBy || by, confirmedAt: new Date(lot.createdAt || Date.now()).toISOString(), createdBy: lot.createdBy || by });
    const b = await S.newBatch({ item, grade: 'A', date: lot.date, source: 'purchase', pattiId: p.id, lineId: line.lineId, vendorId: lot.supplierId, location: 'Main', inMilli: lot.qtyMilli,
      costPaise: f.landedCostPaise, moveType: 'purchase', ref: { kind: 'patti', id: p.id, no: p.pattiNo }, by });
    await M.VegPatti.updateOne({ id: p.id }, { $set: { 'lines.0.batchId': b.id } });
    batchOf.set(lot.id, b); pattiOf.set(lot.id, p);
    await M.VegPayment.updateMany({ lotId: lot.id }, { $set: { pattiId: p.id } });
  }
  let walkIn = null;
  for (const s of sales) {
    let customerId = s.customerId;
    if (!customerId) {
      walkIn = walkIn || (await M.VegParty.findOne({ kind: 'customer', name: 'Walk-in' }).lean()) || (await M.VegParty.create({ kind: 'customer', name: 'Walk-in', partyNo: await nextNo('vegPartySeq', 'VP'), createdBy: by })).toObject();
      customerId = walkIn.id;
      await M.VegPayment.updateMany({ saleId: s.id, partyId: '' }, { $set: { partyId: walkIn.id } });
    }
    const { no } = await S.nextVegNo('invoice'), id = S.newId('vn'), ref = { kind: 'invoice', id, no };
    const lines = [];
    for (const l of s.lines) {
      const b = batchOf.get(l.lotId), item = await itemFor(l.item), parts = [];
      if (b && s.status === 'posted') {
        const { move } = await S.moveStock({ batchId: b.id, qtyMilli: -l.qtyMilli, type: 'sale', date: s.date, ref, reason: 'Carried over from bill ' + s.billNo, by, override: true });
        parts.push({ batchId: b.id, batchNo: b.batchNo, qtyMilli: l.qtyMilli, moveId: move.id });
      } else if (b) parts.push({ batchId: b.id, batchNo: b.batchNo, qtyMilli: l.qtyMilli, moveId: '' });
      lines.push({ lineId: 'l' + id + lines.length, itemId: item.id, itemName: item.name, grade: 'A', parts, qtyMilli: l.qtyMilli, ratePaise: l.ratePaise, discountPaise: 0 });
    }
    const f = V.invoiceFigures({ lines }, {});
    await M.VegInvoice.create({ id, invoiceNo: no, date: s.date, time: s.time, customerId, lines: f.lines, discountPaise: 0, charges: [], taxBp: 0, subtotalPaise: f.subtotalPaise, taxablePaise: f.taxablePaise, taxPaise: 0,
      chargesPaise: 0, roundOffPaise: 0, totalPaise: f.totalPaise, note: `Carried over from bill ${s.billNo}${s.note ? ' · ' + s.note : ''}`, status: s.status === 'posted' ? 'posted' : 'cancelled',
      cancelReason: s.cancelReason || '', cancelledBy: s.cancelledBy || '', legacySaleId: s.id, by: s.by || by });
    await M.VegPayment.updateMany({ saleId: s.id }, { $set: { invoiceId: id } });
  }
  // What a closed lot wrote off becomes wastage, at the lot's cost.
  for (const lot of lots.filter(l => l.status !== 'cancelled' && l.wastageMilli > 0)) {
    const b = await M.VegBatch.findOne({ id: batchOf.get(lot.id).id }).lean(), { no } = await S.nextVegNo('wastage');
    const { move } = await S.moveStock({ batchId: b.id, qtyMilli: -lot.wastageMilli, type: 'wastage', date: lot.closedDate || lot.date, ref: { kind: 'wastage', id: '', no }, reason: 'Lot closed (carried over)', by, override: true });
    const w = await M.VegWastage.create({ no, date: lot.closedDate || lot.date, batchId: b.id, batchNo: b.batchNo, itemId: b.itemId, itemName: b.itemName, qtyMilli: lot.wastageMilli, costPaise: V.valueOf(b, lot.wastageMilli),
      reason: 'other', note: `Left when lot ${lot.lotNo} was closed`, moveId: move.id, by: lot.closedBy || by });
    await M.VegMove.updateOne({ id: move.id }, { $set: { 'ref.id': w.id } });
  }
  return { lots: lots.length, sales: sales.length };
}

async function migrateLegacyVegOnce() {
  const tenants = await withoutTenant(async () => [...new Set([...(await M.VegLot.distinct('tenantId')), ...(await M.VegSale.distinct('tenantId'))])]);
  for (const tid of tenants) {
    const key = 'veglegacy-' + tid;
    if (await M.Migration.exists({ _id: key })) continue;
    const r = await runWithTenant(tid, migrateTenant);
    await M.Migration.create({ _id: key });
    if (r.lots || r.sales) console.log(`Vegetables: carried over ${r.lots} lot(s) and ${r.sales} bill(s) to Pattis and invoices in ${tid}`);
  }
}

module.exports = { migrateLegacyVegOnce, migrateTenant };
