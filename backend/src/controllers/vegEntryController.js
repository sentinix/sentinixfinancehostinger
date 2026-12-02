// Vegetables wholesale: receive a farmer's load, then sell it to customers line by line.
//   Load (arrival): a farmer's vegetables as they come off the vehicle (bags, bag weight, kg), kept as stock owned by that farmer, with the
//   vehicle's freight, cooly, postage and other charges on the load's consignment. The farmer's Patti is made later, from what was sold.
//   Sales entry: one screen, one line per customer / vegetable / farmer / kg / rate / cash or credit. It makes each customer's invoice and takes the
//   kilograms out of that farmer's stock (oldest load first), so the farmer's Patti can be made from the same lines.
const { VegArrival, VegBatch, VegMove, VegParty, VegItem, VegTransport, VegInvoice, VegPayment, VegPatti } = require('../models');
const S = require('../services/vegStore');
const V = require('../services/vegBook');
const sell = require('./vegSalesController');
const { text, strip, qty, count, money, dateOf, lineIdOf, rangeOf, has } = require('../services/vegInput');
const { today, diffDays } = require('../utils/dates');
const { toPaise } = require('../services/money');
const { writeOff } = require('./vegStockController');
const { fail } = require('../utils/http');

const farmer404 = async id => { const p = await VegParty.findOne({ id: String(id || '') }).lean(); if (!p || p.kind !== 'supplier') fail('Choose the farmer', 404); if (!p.active) fail(`${p.name} is inactive`); return p; };
const chargesOf = t => (t ? (t.freightPaise || 0) + (t.otherPaise || 0) + (t.coolyPaise || 0) + (t.postagePaise || 0) + (t.cottonBoxPaise || 0) : 0);

// ---------------- Loads

// Reads the vehicle part of a load: { companyId, vehicleNo?, lrNo?, freight?, cooly?, postage?, other? } or nothing.
async function readVehicle(b) {
  const t = b && typeof b === 'object' ? b : {};
  const any = t.companyId || t.vehicleNo || t.lrNo || ['freight', 'cooly', 'postage', 'cottonBox', 'other'].some(k => t[k] !== undefined && t[k] !== '' && t[k] !== null);
  if (!any) return null;
  const company = await VegParty.findOne({ id: String(t.companyId || ''), kind: 'transport' }).lean() || fail('Choose the transport company');
  if (!company.active) fail(`${company.name} is inactive`);
  return { company, vehicleNo: text(t.vehicleNo, 20).toUpperCase(), lrNo: text(t.lrNo, 40), freightPaise: money(t.freight, 'the freight', { zero: true }), coolyPaise: money(t.cooly, 'the cooly', { zero: true }),
    postagePaise: money(t.postage, 'the postage', { zero: true }), cottonBoxPaise: money(t.cottonBox, 'the cotton box', { zero: true }), otherPaise: money(t.other, 'the other charges', { zero: true }) };
}

async function loadView(a) {
  const [farmer, t, batches] = await Promise.all([VegParty.findOne({ id: a.vendorId }).select('id name shopNo place').lean(), a.transportId ? VegTransport.findOne({ id: a.transportId }).lean() : null,
    VegBatch.find({ arrivalId: a.id }).select('id availableMilli inMilli status').lean()]);
  const by = new Map(batches.map(b => [b.id, b]));
  const lines = a.lines.map(l => { const b = by.get(l.batchId); return { ...l, soldMilli: b ? l.qtyMilli - Math.max(0, b.availableMilli) : 0, leftMilli: b && b.status === 'open' ? Math.max(0, b.availableMilli) : 0 }; });
  const company = t ? await VegParty.findOne({ id: t.companyId }).select('id name').lean() : null;
  return { ...strip(a), farmer: farmer && strip(farmer), lines, totalMilli: lines.reduce((s, l) => s + l.qtyMilli, 0), soldMilli: lines.reduce((s, l) => s + l.soldMilli, 0), leftMilli: lines.reduce((s, l) => s + l.leftMilli, 0),
    transport: t && { ...strip(t), company: company ? company.name : '', chargesPaise: chargesOf(t) } };
}

// POST /veg/arrivals { date?, vendorId, vehicle?: { companyId, vehicleNo?, lrNo?, freight?, cooly?, postage?, other? }, lines: [{ itemId, grade?, bags?, bagWeight?, qty? }], note? }
// qty (kg) left blank is bags × bag weight.
exports.createArrival = async (req, res) => {
  const b = req.body, by = req.user.username, date = dateOf(b.date, 'The date');
  await S.assertDayOpen(date, req.user);
  const vendor = await farmer404(b.vendorId), vehicle = await readVehicle(b.vehicle), settings = await S.vegSettings();
  const raw = Array.isArray(b.lines) ? b.lines : [];
  if (!raw.length || raw.length > 60) fail('Add at least one vegetable (at most 60)');
  const items = new Map((await VegItem.find({ id: { $in: raw.map(l => String(l && l.itemId || '')) } }).lean()).map(i => [i.id, i]));
  const lines = raw.map((l, i) => {
    const item = items.get(String(l.itemId || '')) || fail(`Line ${i + 1}: choose the vegetable`);
    const bags = count(l.bags, `bags on line ${i + 1}`), bagWeightMilli = qty(l.bagWeight, `the bag weight on line ${i + 1}`, { zero: true });
    const q = l.qty === '' || l.qty == null ? bags * bagWeightMilli : qty(l.qty, `the kg on line ${i + 1}`);
    if (!(q > 0)) fail(`Line ${i + 1}: enter the kg (or the bags and the weight of a bag)`);
    return { lineId: lineIdOf(), itemId: item.id, itemName: item.name + (item.variety ? ' · ' + item.variety : ''), grade: text(l.grade, 20) || (settings.grades || ['A'])[0], bags, bagWeightMilli, qtyMilli: q };
  });
  const { no } = await S.nextVegNo('arrival');
  const a = (await VegArrival.create({ no, date, vendorId: vendor.id, vehicleNo: vehicle ? vehicle.vehicleNo : '', lines, note: text(b.note, 200), createdBy: by })).toObject();
  const ref = { kind: 'arrival', id: a.id, no }, made = [];
  let consignment = null;
  try {
    for (const l of lines) {
      const bt = await S.newBatch({ item: items.get(l.itemId), grade: l.grade, date, source: 'arrival', arrivalId: a.id, lineId: l.lineId, vendorId: vendor.id, location: (settings.locations || ['Main'])[0] || 'Main',
        inMilli: l.qtyMilli, costPaise: 0, moveType: 'purchase', ref, by });
      made.push(bt); l.batchId = bt.id;
    }
    if (vehicle) {
      consignment = (await VegTransport.create({ no: (await S.nextVegNo('transport')).no, companyId: vehicle.company.id, vendorId: vendor.id, vehicleNo: vehicle.vehicleNo, lrNo: vehicle.lrNo, dispatchDate: date, arrivalDate: date,
        freightPaise: vehicle.freightPaise, coolyPaise: vehicle.coolyPaise, postagePaise: vehicle.postagePaise, cottonBoxPaise: vehicle.cottonBoxPaise, otherPaise: vehicle.otherPaise, status: 'arrived', arrivalId: a.id, note: 'Load ' + no, createdBy: by })).toObject();
      if (vehicle.vehicleNo) await VegParty.updateOne({ id: vehicle.company.id }, { $addToSet: { vehicles: vehicle.vehicleNo } });
    }
    await VegArrival.updateOne({ id: a.id }, { $set: { lines, transportId: consignment ? consignment.id : '' } });
  } catch (e) {
    for (const bt of made) {
      for (const m of await VegMove.find({ batchId: bt.id, type: 'purchase', reversedBy: '' }).lean()) await S.reverseMove(m.id, { reason: 'Load not saved', by });
      await VegBatch.updateOne({ id: bt.id }, { $set: { status: 'cancelled' } });
    }
    if (consignment) await VegTransport.updateOne({ id: consignment.id }, { $set: { status: 'cancelled', cancelReason: 'Load not saved', cancelledBy: by } });
    await VegArrival.updateOne({ id: a.id }, { $set: { status: 'cancelled', cancelReason: 'Load not saved: ' + text(e.message, 150), cancelledBy: by } });
    throw e;
  }
  res.locals.audit = { entityId: a.id, next: { no, farmer: vendor.name, lines: lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)}`), chargesPaise: chargesOf(consignment) } };
  res.status(201).json(await loadView(await VegArrival.findOne({ id: a.id }).lean()));
};

// GET /veg/arrivals?from&to&vendorId&status: newest first; loads still open are always listed.
exports.listArrivals = async (req, res) => {
  const { from, to } = rangeOf(req.query, 31), f = { $or: [{ date: { $gte: from, $lte: to } }, { status: 'open' }] };
  if (req.query.vendorId) f.vendorId = String(req.query.vendorId);
  f.status = req.query.status ? String(req.query.status) : { $ne: 'pending' };   // an arrival entry not yet approved is not a load
  const list = await VegArrival.find(f).sort({ date: -1, _id: -1 }).limit(300).lean();
  const names = new Map((await VegParty.find({ id: { $in: [...new Set(list.map(a => a.vendorId))] } }).select('id name').lean()).map(p => [p.id, p.name]));
  const batches = await VegBatch.find({ arrivalId: { $in: list.map(a => a.id) }, status: 'open' }).select('arrivalId availableMilli').lean();
  const left = new Map();
  for (const b of batches) left.set(b.arrivalId, (left.get(b.arrivalId) || 0) + Math.max(0, b.availableMilli));
  const settings = await S.vegSettings(), days = Number(settings.wastageDays || 3);
  res.json({ from, to, wastageDays: days, arrivals: list.map(a => { const ageDays = diffDays(a.date, today()), leftMilli = left.get(a.id) || 0; return ({ ...strip(a), farmer: names.get(a.vendorId) || '', totalMilli: a.lines.reduce((s, l) => s + l.qtyMilli, 0), leftMilli,
    items: a.lines.map(l => l.itemName).join(', '), ageDays, due: a.status === 'open' && a.entryStatus !== 'approved' && leftMilli > 0 && ageDays >= days }); }) });
};

exports.getArrival = async (req, res) => res.json(await loadView(await VegArrival.findOne({ id: String(req.params.id) }).lean() || fail('No such load', 404)));

// POST /veg/arrivals/:id/cancel { reason }: a load entered by mistake, only while none of it has been sold.
exports.cancelArrival = async (req, res) => {
  const a = await VegArrival.findOne({ id: String(req.params.id) }).lean() || fail('No such load', 404), by = req.user.username, reason = text(req.body.reason, 200);
  if (reason.length < 5) fail('Give a reason (at least 5 letters)');
  if (a.status !== 'open') fail('This load is already ' + a.status, 409);
  if (a.entryStatus) fail('This is an arrival entered at the counter: undo its approval from the arrival register', 409);
  const batches = await VegBatch.find({ arrivalId: a.id, status: 'open' }).lean();
  if (batches.some(b => b.availableMilli !== b.inMilli)) fail('Some of this load has already been sold or moved, so it cannot be cancelled', 409);
  await S.assertDayOpen(a.date, req.user);
  for (const b of batches) {
    for (const m of await VegMove.find({ batchId: b.id, type: 'purchase', reversedBy: '' }).lean()) await S.reverseMove(m.id, { reason: 'Load cancelled: ' + reason, by });
    await VegBatch.updateOne({ id: b.id }, { $set: { status: 'cancelled' } });
  }
  if (a.transportId) await VegTransport.updateOne({ id: a.transportId }, { $set: { status: 'cancelled', cancelReason: 'Load cancelled', cancelledBy: by } });
  await VegArrival.updateOne({ id: a.id }, { $set: { status: 'cancelled', cancelReason: reason, cancelledBy: by } });
  res.locals.audit = { previous: { status: 'open' }, next: { status: 'cancelled' }, reason };
  res.json(await loadView(await VegArrival.findOne({ id: a.id }).lean()));
};

// GET /veg/farmer-stock: every farmer's vegetables still in stock, to choose from on the sales entry. One row per batch.
exports.farmerStock = async (req, res) => {
  const batches = await VegBatch.find({ status: 'open', availableMilli: { $gt: 0 }, vendorId: { $ne: '' }, entryHeld: { $ne: true } }).sort({ date: 1, seq: 1 }).limit(2000).lean();
  const names = new Map((await VegParty.find({ id: { $in: [...new Set(batches.map(b => b.vendorId))] } }).select('id name shopNo').lean()).map(p => [p.id, p]));
  const arrivals = new Map((await VegArrival.find({ id: { $in: [...new Set(batches.map(b => b.arrivalId).filter(Boolean))] } }).select('id no').lean()).map(a => [a.id, a.no]));
  res.json({ stock: batches.map(b => ({ batchId: b.id, batchNo: b.batchNo, loadNo: arrivals.get(b.arrivalId) || '', date: b.date, vendorId: b.vendorId, farmer: (names.get(b.vendorId) || {}).name || '', farmerCode: (names.get(b.vendorId) || {}).shopNo || '',
    itemId: b.itemId, itemName: b.itemName, grade: b.grade, availableMilli: b.availableMilli })) });
};

// ---------------- Sales entry

// Undoes an invoice made a moment ago by a sales entry that could not finish.
async function undoInvoice(inv, by) {
  for (const l of inv.lines) for (const p of l.parts) if (p.moveId) await S.reverseMove(p.moveId, { reason: 'Sales entry not saved', by });
  await S.reverseTraysOf(inv.id, { reason: 'Sales entry not saved', by });
  await VegPayment.updateMany({ invoiceId: inv.id, status: 'posted' }, { $set: { status: 'reversed', reversedDate: today(), reverseReason: 'Sales entry not saved', reversedBy: by } });
  await VegInvoice.updateOne({ id: inv.id }, { $set: { status: 'cancelled', cancelReason: 'Sales entry not saved', cancelledBy: by, cancelledAt: new Date().toISOString() } });
}

// POST /veg/sales-entry { date?, lines: [{ customerId, vendorId, itemId, qty, rate, mode?: 'credit'|'cash', boxes? }], note? }
// Each line is sold out of that farmer's stock of that vegetable, oldest first. One invoice is made for each customer (and each of cash / credit);
// a cash invoice is received in full. Everything is checked before anything is saved; if a step fails after that, what was made is undone.
exports.salesEntry = async (req, res) => {
  const b = req.body, by = req.user.username, date = dateOf(b.date, 'The date', { ahead: 1 }), raw = Array.isArray(b.lines) ? b.lines : [];   // up to tomorrow (tomorrow's load)
  if (!raw.length) fail('Add at least one line');
  if (raw.length > 200) fail('At most 200 lines');
  await S.assertDayOpen(date, req.user);
  const settings = await S.vegSettings();
  const customers = new Map(), farmers = new Map(), left = new Map(), items = new Map();
  const planned = [];
  for (const [i, l] of raw.entries()) {
    const n = i + 1;
    if (!l || typeof l !== 'object') fail(`Line ${n}: fill it in or remove it`);
    if (!customers.has(l.customerId)) { const c = await sell.customer404(l.customerId); if (!c.active) fail(`${c.name} is inactive`); customers.set(c.id, c); }
    if (!farmers.has(l.vendorId)) farmers.set(l.vendorId, await VegParty.findOne({ id: String(l.vendorId || ''), kind: 'supplier' }).lean() || fail(`Line ${n}: choose the farmer`, 404));
    if (!items.has(l.itemId)) items.set(l.itemId, await VegItem.findOne({ id: String(l.itemId || '') }).lean() || fail(`Line ${n}: choose the vegetable`, 404));
    const q = qty(l.qty, `the kg on line ${n}`), rate = money(l.rate, `the rate on line ${n}`), mode = l.mode === 'cash' ? 'cash' : 'credit', boxes = count(l.boxes, `boxes on line ${n}`);
    const key = l.vendorId + '|' + l.itemId;
    if (!left.has(key)) left.set(key, (await VegBatch.find({ vendorId: String(l.vendorId), itemId: String(l.itemId), status: 'open', availableMilli: { $gt: 0 }, entryHeld: { $ne: true } }).sort({ date: 1, seq: 1 }).lean()).map(x => ({ ...x })));
    let need = q;
    const parts = [];
    for (const bt of left.get(key)) {
      if (need <= 0) break;
      const take = Math.min(need, bt.availableMilli);
      if (take > 0) { parts.push({ batchId: bt.id, grade: bt.grade, qtyMilli: take }); bt.availableMilli -= take; need -= take; }
    }
    if (need > 0) fail(`Line ${n}: only ${V.qtyText(q - need)} kg of ${items.get(l.itemId).name} from ${farmers.get(l.vendorId).name} is in stock`, 409, { code: 'short_stock' });
    planned.push({ customerId: String(l.customerId), mode, rate, boxes, parts, itemId: String(l.itemId), vendorId: String(l.vendorId) });
  }
  const groups = new Map();
  for (const p of planned) { const k = p.customerId + '|' + p.mode; if (!groups.has(k)) groups.set(k, { customerId: p.customerId, mode: p.mode, lines: [], boxes: 0 }); const g = groups.get(k); g.boxes += p.boxes; for (const x of p.parts) g.lines.push({ itemId: p.itemId, grade: x.grade, batchId: x.batchId, qty: (x.qtyMilli / 1000).toFixed(3), rate: (p.rate / 100).toFixed(2) }); }
  const made = [];
  try {
    for (const g of groups.values()) {
      const r = await sell.makeInvoice(req, { customerId: g.customerId, date, lines: g.lines, trays: g.boxes, note: text(b.note, 200) || 'Sales entry' });
      made.push(r.inv);
      if (g.mode === 'cash') await sell.receive({ customer: r.customer, invoice: r.inv, amountPaise: r.inv.totalPaise, mode: 'cash', reference: '', date, note: 'With ' + r.inv.invoiceNo, by });
    }
  } catch (e) {
    for (const inv of made) await undoInvoice(inv, by);
    throw e;
  }
  res.locals.audit = { next: { invoices: made.map(i => i.invoiceNo), totalPaise: made.reduce((s, i) => s + i.totalPaise, 0), lines: planned.length } };
  res.status(201).json({ invoices: await Promise.all(made.map(i => sell.invoiceView(i))), totalPaise: made.reduce((s, i) => s + i.totalPaise, 0) });
};

// ---------------- Closing a load: the unsold rest goes to wastage and the farmer is paid the minimum amount

// Writes off what is left of a load, makes the farmer's Patti for it at the minimum rate (settings: wasteRate, ₹ per kg), and closes the load. The load's
// charges not yet taken in a Patti come off this Patti, but never more than the Patti is worth. { patti, wastedMilli } or null when nothing was left.
async function closeLoad(a, { date, by, user, why }) {
  const settings = await S.vegSettings(), rate = toPaise(settings.wasteRate || '1') || 0, ref = { kind: 'arrival', id: a.id, no: a.no };
  const batches = (await VegBatch.find({ arrivalId: a.id, status: 'open', availableMilli: { $gt: 0 } }).lean());
  const wasted = new Map();
  for (const bt of batches) {
    await writeOff({ batch: bt, qtyMilli: bt.availableMilli, reason: 'unsold', note: `Load ${a.no}: ${why}`, date, source: ref, by });
    const k = bt.itemId + '|' + bt.grade, w = wasted.get(k) || { itemId: bt.itemId, itemName: bt.itemName, grade: bt.grade, qtyMilli: 0 };
    w.qtyMilli += bt.availableMilli; wasted.set(k, w);
  }
  let patti = null;
  const wastedMilli = [...wasted.values()].reduce((s, w) => s + w.qtyMilli, 0);
  if (wastedMilli && rate > 0) {
    const lines = [...wasted.values()].map(w => ({ lineId: lineIdOf(), itemId: w.itemId, itemName: w.itemName, grade: w.grade, billedMilli: w.qtyMilli, receivedMilli: w.qtyMilli, rejectedMilli: 0, ratePaise: rate, saleQtyMilli: 0, saleRatePaise: 0, inspection: { status: 'passed' } }));
    const goods = lines.reduce((s, l) => s + V.lineAmount(l.receivedMilli, l.ratePaise), 0);
    const cons = await VegTransport.find({ vendorId: a.vendorId, arrivalId: a.id, status: { $in: ['arrived', 'dispatched'] }, pattiId: '' }).lean();
    let room = goods;
    const charges = [];
    for (const [label, key] of [['Freight', 'freightPaise'], ['Cooly', 'coolyPaise'], ['Postage', 'postagePaise'], ['Cotton box', 'cottonBoxPaise'], ['Others', 'otherPaise']]) {
      const due = cons.reduce((s, t) => s + (t[key] || 0), 0), take = Math.min(due, room);
      if (take > 0) { charges.push({ label, type: 'vendor_expense', amountPaise: take }); room -= take; }
    }
    const fig = V.pattiFigures({ lines, charges }, { amountOn: 'received' });
    const { no } = await S.nextVegNo('patti');
    patti = (await VegPatti.create({ pattiNo: no, date, vendorId: a.vendorId, source: 'sales', wasteOf: a.id, lines, charges, status: 'confirmed', amountOn: 'received', figures: require('./vegPurchaseController').stripFig(fig),
      transportIds: cons.map(t => t.id), confirmedBy: by, confirmedAt: new Date().toISOString(), note: `Load ${a.no}: ${V.qtyText(wastedMilli)} kg unsold, written off at the minimum rate`, createdBy: by })).toObject();
    if (cons.length) await VegTransport.updateMany({ id: { $in: cons.map(t => t.id) }, pattiId: '' }, { $set: { pattiId: patti.id, status: 'received' } });
  }
  await VegArrival.updateOne({ id: a.id, status: 'open' }, { $set: { status: 'closed', closeReason: 'unsold', closedBy: by, closedAt: new Date().toISOString() } });
  return { patti, wastedMilli };
}

// POST /veg/arrivals/:id/close { date?, reason? }: when the load is as old as the days in settings (or, for an approver, earlier, with a reason).
exports.closeArrival = async (req, res) => {
  const a = await VegArrival.findOne({ id: String(req.params.id) }).lean() || fail('No such load', 404), by = req.user.username, date = dateOf(req.body.date, 'The date');
  if (a.status !== 'open') fail('This load is already ' + a.status, 409);
  if (a.entryStatus === 'approved') fail('This arrival entered at the counter is approved and not billed yet: it is not written off as unsold', 409);
  await S.assertDayOpen(date, req.user);
  const days = Number((await S.vegSettings()).wastageDays || 3), age = diffDays(a.date, date);
  let why = `unsold after ${age} day(s)`;
  if (age < days) {
    if (!has(req, 'vegapprove')) fail(`A load is written off after ${days} days. Only an approver can close it earlier.`, 403);
    const reason = text(req.body.reason, 200);
    if (reason.length < 5) fail('Give a reason for closing the load early (at least 5 letters)');
    why = 'closed early: ' + reason;
  }
  const r = await closeLoad(a, { date, by, user: req.user, why });
  res.locals.audit = { entityId: a.id, next: { no: a.no, wastedMilli: r.wastedMilli, patti: r.patti ? r.patti.pattiNo : '', why } };
  res.json({ load: await loadView(await VegArrival.findOne({ id: a.id }).lean()), patti: r.patti && { id: r.patti.id, pattiNo: r.patti.pattiNo, netPayablePaise: r.patti.figures.netPayablePaise }, wastedMilli: r.wastedMilli });
};

// POST /veg/arrivals/close-due { date? }: every open load that has reached the days in settings, in one go.
exports.closeDue = async (req, res) => {
  const by = req.user.username, date = dateOf(req.body.date, 'The date'), days = Number((await S.vegSettings()).wastageDays || 3);
  await S.assertDayOpen(date, req.user);
  const done = [], failed = [];
  for (const a of await VegArrival.find({ status: 'open', entryStatus: { $ne: 'approved' } }).sort({ date: 1 }).lean()) {   // an approved arrival waits to be billed
    if (diffDays(a.date, date) < days) continue;
    try { const r = await closeLoad(a, { date, by, user: req.user, why: `unsold after ${diffDays(a.date, date)} day(s)` }); done.push({ no: a.no, wastedMilli: r.wastedMilli, patti: r.patti ? r.patti.pattiNo : '' }); }
    catch (e) { failed.push({ no: a.no, message: e.message }); }
  }
  res.locals.audit = { next: { closed: done.map(d => d.no), failed: failed.map(f => f.no) } };
  res.json({ done, failed });
};

// A load whose vegetables are all sold, and every sale paid in a Patti, is closed. Called after a farmer's Patti is made.
exports.closeFinished = async vendorId => {
  const open = await VegArrival.find({ vendorId, status: 'open', entryStatus: { $ne: 'approved' } }).lean();
  for (const a of open) {
    const left = await VegBatch.find({ arrivalId: a.id, status: 'open', availableMilli: { $gt: 0 } }).select('id').lean();
    if (left.length) continue;
    const ids = (await VegBatch.find({ arrivalId: a.id }).select('id').lean()).map(b => b.id), mine = new Set(ids);
    const unpaid = (await VegInvoice.find({ status: 'posted', 'lines.parts.batchId': { $in: ids } }).select('lines').lean()).some(inv => inv.lines.some(l => l.parts.some(p => mine.has(p.batchId) && !p.pattiId)));
    if (!unpaid) await VegArrival.updateOne({ id: a.id, status: 'open' }, { $set: { status: 'closed', closeReason: 'sold', closedBy: 'system', closedAt: new Date().toISOString() } });
  }
};
