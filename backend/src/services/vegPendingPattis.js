// Pending farmer's Pattis and the arrivals they pay for (read only). Used by GET /veg/pending-pattis and `npm run pending-pattis`.
// A pending Patti: confirmed, with a balance still to pay (net − advance collected − paid). Its arrivals: each arrival line it pays for,
// either paid whole on it (Farmer Patti → Arrivals, or its stock bought into the shop) or its bill's sale paid in it (the bill's parts
// carry the Patti). An arrival dated after its Patti is flagged (laterThanPatti).
'use strict';
const { VegPatti, VegPayment, VegArrival, VegInvoice, VegBatch, VegParty } = require('../models');
const { pattiSettlement } = require('./vegAccounts');

async function pendingPattis({ vendorId = '', vendorText = '' } = {}) {
  const pattis = await VegPatti.find({ status: 'confirmed', ...(vendorId ? { vendorId } : {}) }).sort({ date: -1, pattiNo: -1 }).lean();   // newest first
  const pays = pattis.length ? await VegPayment.find({ pattiId: { $in: pattis.map(p => p.id) } }).select('pattiId amountPaise status').lean() : [];
  let pending = pattis.map(p => ({ p, s: pattiSettlement(p, pays) })).filter(x => x.s.balancePaise > 0);
  const partyIds = new Set(pending.map(x => x.p.vendorId));
  const ids = pending.map(x => x.p.id);

  // Bills whose sold kg these Pattis paid for: the batches sold on them, per Patti; and stock bought into the shop's own batches (from the farmer's batch).
  const invs = ids.length ? await VegInvoice.find({ 'lines.parts.pattiId': { $in: ids } }).select('id lines.parts').lean() : [];
  const batchesOf = new Map(ids.map(id => [id, new Set()]));
  for (const inv of invs) for (const l of inv.lines) for (const x of l.parts) if (batchesOf.has(x.pattiId) && x.batchId) batchesOf.get(x.pattiId).add(x.batchId);
  const bought = ids.length ? await VegBatch.find({ pattiId: { $in: ids }, source: 'purchase' }).select('pattiId parentBatchId').lean() : [];
  for (const b of bought) if (b.parentBatchId) batchesOf.get(b.pattiId).add(b.parentBatchId);
  const allBatches = [...new Set([...batchesOf.values()].flatMap(s => [...s]))];
  const refArrivals = pending.flatMap(x => [...(x.p.arrivalRefs || []), ...(x.p.stockRefs || [])].map(r => r.arrivalId)).filter(Boolean);
  const arrivals = ids.length ? await VegArrival.find({ status: { $ne: 'cancelled' }, $or: [
    { 'lines.batchId': { $in: allBatches } }, { 'lines.rejectedBatchId': { $in: allBatches } }, { 'lines.paidPattiId': { $in: ids } }, { id: { $in: refArrivals } }
  ] }).sort({ date: -1, no: -1 }).lean() : [];   // each Patti's arrivals, newest first
  for (const a of arrivals) for (const l of a.lines) if (l.customerId) partyIds.add(l.customerId);
  const parties = new Map((await VegParty.find({ id: { $in: [...partyIds] } }).select('id name code shopNo place').lean()).map(p => [p.id, p]));
  const nameOf = id => (parties.get(id) || {}).name || '';
  if (vendorText) { const t = vendorText.toLowerCase(); pending = pending.filter(x => nameOf(x.p.vendorId).toLowerCase().includes(t)); }

  return pending.map(({ p, s }) => {
    const batches = batchesOf.get(p.id), whole = new Set([...(p.arrivalRefs || []), ...(p.stockRefs || [])].map(r => r.arrivalId + '|' + r.lineId)), f = parties.get(p.vendorId) || {};
    const lines = [];
    for (const a of arrivals) for (const l of a.lines) {
      const link = l.paidPattiId === p.id || whole.has(a.id + '|' + l.lineId) ? 'whole' : batches.has(l.batchId) || batches.has(l.rejectedBatchId) ? 'sale' : '';
      if (link) lines.push({ arrivalId: a.id, arrivalNo: a.no, arrivalDate: a.date, lineId: l.lineId, itemName: l.itemName || '', qtyMilli: l.qtyMilli || 0, ratePaise: l.ratePaise || 0,
        trays: l.trays || 0, buyer: nameOf(l.customerId), invoiceId: l.invoiceId || '', invoiceNo: l.invoiceNo || '', link, laterThanPatti: a.date > p.date });
    }
    return { id: p.id, pattiNo: p.pattiNo, date: p.date, saleDate: p.saleDate || '', vendorId: p.vendorId, vendor: f.name || '', vendorCode: f.code || '', place: f.place || '',
      netPayablePaise: p.figures ? p.figures.netPayablePaise || 0 : 0, advancePaise: s.advancePaise, paidPaise: s.paidPaise, balancePaise: s.balancePaise, payStatus: s.payStatus,
      arrivals: lines, laterArrivals: lines.filter(l => l.laterThanPatti).length };
  });
}


// Arrivals with no Patti made yet: every farmer's approved arrival lines not paid in any Patti (the same rule as Farmer Patti → "Arrivals of this farmer
// not in a Patti yet"), billed or not, with what is still in stock. One entry per farmer and day (the day the stock came), the newest day first.
async function notMade({ vendorId = '' } = {}) {
  const FP = require('../controllers/vegFarmerPattiController');
  const ids = vendorId ? [vendorId] : await VegArrival.distinct('vendorId', { status: { $ne: 'cancelled' }, entryStatus: { $in: ['approved', 'billed'] } });
  const out = [];
  // A Patti is of one day: each farmer's lines are split by the day their stock came (the load's day for an arrival entered from an earlier load, else the
  // arrival's own date), one entry per farmer and day, so Make Patti makes that day's Patti only.
  const { VegLoadInvoice } = require('../models');
  for (const id of ids) {
    const rows = await FP.arrivalsOf(id);
    if (!rows.length) continue;
    const loadIds = [...new Set(rows.map(r => r.loadId).filter(Boolean))];
    const loadDay = new Map(loadIds.length ? (await VegLoadInvoice.find({ id: { $in: loadIds } }).select('id date').lean()).map(x => [x.id, x.date]) : []);
    const byDay = new Map();
    for (const r of rows) { const d = (r.loadId && loadDay.get(r.loadId) && loadDay.get(r.loadId) < r.date ? loadDay.get(r.loadId) : '') || r.date; byDay.set(d, [...(byDay.get(d) || []), r]); }
    for (const [day, list] of byDay) out.push({ vendorId: id, day, rows: list });
  }
  const batchIds = out.flatMap(f => f.rows.flatMap(r => r.batchIds));
  const left = new Map((batchIds.length ? await VegBatch.find({ id: { $in: batchIds } }).select('id availableMilli').lean() : []).map(b => [b.id, Math.max(0, b.availableMilli || 0)]));
  const partyIds = [...new Set([...out.map(f => f.vendorId), ...out.flatMap(f => f.rows.map(r => r.customerId)).filter(Boolean)])];
  const parties = new Map((partyIds.length ? await VegParty.find({ id: { $in: partyIds } }).select('id name code shopNo place').lean() : []).map(p => [p.id, p]));
  return out.map(f => {
    const v = parties.get(f.vendorId) || {};
    const lines = f.rows.map(r => ({ arrivalId: r.arrivalId, lineId: r.lineId, arrivalNo: r.no, arrivalDate: r.date, itemName: r.itemName, mudakku: !!r.mudakku, qtyMilli: r.qtyMilli, ratePaise: r.ratePaise,
      valuePaise: require('./vegBook').lineAmount(r.qtyMilli, r.ratePaise), trays: r.trays || 0, bags: r.bags || 0, billStatus: r.billStatus || '', invoiceNo: r.invoiceNo || '', buyer: (parties.get(r.customerId) || {}).name || '',
      inStockMilli: r.batchIds.reduce((t, b) => t + (left.get(b) || 0), 0) }));
    return { key: f.vendorId + '|' + f.day, day: f.day, vendorId: f.vendorId, vendor: v.name || '', vendorCode: v.code || v.shopNo || '', place: v.place || '', oldestDate: lines.reduce((d, l) => (!d || l.arrivalDate < d ? l.arrivalDate : d), ''),
      qtyMilli: lines.reduce((t, l) => t + l.qtyMilli, 0), valuePaise: lines.reduce((t, l) => t + l.valuePaise, 0), inStockMilli: lines.reduce((t, l) => t + l.inStockMilli, 0), lines };
  }).map(f => ({ ...f, latestDate: f.lines.reduce((d, l) => (l.arrivalDate > d ? l.arrivalDate : d), ''), lines: [...f.lines].sort((a, b) => String(b.arrivalDate).localeCompare(String(a.arrivalDate)) || String(b.arrivalNo).localeCompare(String(a.arrivalNo))) }))
    .sort((a, b) => b.day.localeCompare(a.day) || a.vendor.localeCompare(b.vendor));   // newest day first, the farmers A to Z within a day; each one's lines newest first
}

// Arrival lines marked a double entry: still in the books (stock and the arrival stay; delete the arrival to take them out), but out of Farmer Patti and Billing.
async function doubleEntries() {
  const list = await VegArrival.find({ status: { $ne: 'cancelled' }, 'lines.doubleEntry.at': { $nin: ['', null] } }).sort({ date: -1, no: -1 }).limit(1000).lean();   // newest first
  const rows = list.flatMap(a => a.lines.filter(l => l.doubleEntry && l.doubleEntry.at).map(l => ({ a, l })));
  const batchIds = rows.map(x => x.l.batchId).filter(Boolean);
  const left = new Map((batchIds.length ? await VegBatch.find({ id: { $in: batchIds } }).select('id availableMilli').lean() : []).map(b => [b.id, Math.max(0, b.availableMilli || 0)]));
  const parties = new Map((await VegParty.find({ id: { $in: [...new Set(rows.flatMap(x => [x.a.vendorId, x.l.customerId]).filter(Boolean))] } }).select('id name code shopNo place').lean()).map(p => [p.id, p]));
  return rows.map(({ a, l }) => { const v = parties.get(a.vendorId) || {};
    return { arrivalId: a.id, lineId: l.lineId, arrivalNo: a.no, arrivalDate: a.date, vendorId: a.vendorId, vendor: v.name || '', vendorCode: v.code || v.shopNo || '', itemName: l.itemName, qtyMilli: l.qtyMilli - (l.rejectedMilli || 0), ratePaise: l.ratePaise || 0,
      valuePaise: require('./vegBook').lineAmount(l.qtyMilli - (l.rejectedMilli || 0), l.ratePaise || 0), trays: l.trays || 0, buyer: (parties.get(l.customerId) || {}).name || '', inStockMilli: left.get(l.batchId) || 0,
      markedAt: l.doubleEntry.at, markedBy: l.doubleEntry.by, reason: l.doubleEntry.reason }; });
}

module.exports = { pendingPattis, notMade, doubleEntries };
