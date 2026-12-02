// Vegetables wholesale: reading and writing stock, trays and numbers. The figures themselves come from the pure services/vegBook.js.
//
// Consistency without multi-document transactions (the app runs on a plain MongoDB server as well as a replica set): every change to stock
// is one atomic, conditional update of the batch's running total (refused when it would go below zero), followed by its movement record.
// An operation that takes stock from several batches takes them one by one and, if any is refused, gives back the ones already taken (each
// with its own movement record undone), so a failed request leaves stock as it was. Every movement names the record that caused it.
'use strict';
const { Setting, VegBatch, VegItem, VegMove, VegTrayMove, VegDayClose } = require('../models');
const V = require('./vegBook');
const { newId } = require('../utils/ids');
const { today } = require('../utils/dates');
const { fail } = require('../utils/http');

// ---- Settings (Setting.veg), with their defaults. Defaults only fill a form; every record keeps what it was made with.
const DEFAULTS = Object.freeze({
  businessName: '',             // on invoices and Pattis ('' = the business name in Options)
  invoiceFooter: 'Thank you',
  loadStock: false,             // sell from load stock: Load invoice lines are the stock; Arrival entry and Retail bill pick from them, never more than is left
  loadStockFrom: '',            // the day the rule started (set when it is turned on)
  oneBillPerDay: true,          // Billing: a customer's credit arrival bill made later in the day goes into the bill made earlier that day (one bill per customer per day)
  wastageDays: '3',             // days after a load arrives before what is unsold is written off
  wasteRate: '1',               // ₹ per kg a farmer is paid for unsold vegetables written off (the minimum amount)
  commissionPct: '10',          // the commission taken off a farmer's Patti made from sales (a percentage; editable on each Patti)
  // Cooly and postage taken off a farmer's Patti per box and per bag (₹): the Farmer Patti works them out from the Patti's boxes and bags (still changeable on it).
  // Blank: not used — the Patti takes the cooly / postage typed on the farmer's loads, as before.
  coolyBoxRate: '', coolyBigBoxRate: '', coolyBagRate: '',
  // Pack types (tray, small box, big box, bag…), each with its cooly (₹ each): chosen on each Load invoice line; the Farmer Patti's cooly is each pack's count × its rate.
  packTypes: [], postageBoxRate: '', postageBagRate: '',
  shopTagline: '',              // under the name on a farmer's Patti: "Green Vegetables Wholesale Merchant"
  shopAddress: '', shopPhone: '', proprietor: '',
  shopBlessing: '', shopNameTa: '', shopTaglineTa: '', shopNo: '', shopLogo: '',   // the printed bill's heading: the blessing line, the Tamil name and line, the stall number, the logo (a small image as a data URL)
  taxEnabled: false, taxLabel: 'GST', taxRatePct: '0',
  roundOff: true,               // invoice totals to the rupee, the difference shown as its own line
  stopStoppedBuyers: false,     // the Super Admin's switch: no bill left owing for a customer who stopped buying (owes, no bill for over stopStoppedDays days, nothing paid since)
  stopStoppedDays: '3',
  allowNegativeStock: false,    // when true, an approver may take stock below zero, with a reason (logged)
  batchAllocation: 'fifo',      // 'fifo': oldest batch first when none is chosen; 'manual': a batch must be chosen on every line
  pattiAmountOn: 'accepted',    // pay vendors on the accepted weight, or on the received weight
  requireInspection: true,      // every Patti line is inspected before the Patti is confirmed
  locations: ['Main'],
  grades: ['A', 'B', 'C'],
  expenseCategories: ['Rent', 'Salary', 'Electricity', 'Market fee', 'Coolie', 'Transport', 'Repairs', 'Other']
});
async function vegSettings() {
  const s = await Setting.findOne().select('veg').lean();
  return { ...DEFAULTS, ...((s && s.veg) || {}) };
}
const taxBpOf = s => (s.taxEnabled ? Math.round(Number(s.taxRatePct || 0) * 100) : 0);

// ---- Numbers: PT-0001, B-0001, INV-0001… One atomic step per number, so two people never get the same one.
const PREFIX = { patti: 'PT', batch: 'B', invoice: 'INV', distribution: 'DS', transport: 'TR', arrival: 'LD', loadInvoice: 'LI', return: 'RT', wastage: 'WS', expense: 'EX', item: 'V' };
// The shop's heading for a printed bill or Patti.
async function shopHeading(settings) {
  const st = settings || await vegSettings(), name = st.businessName || ((await require('../models').Setting.findOne().select('business').lean()) || {}).business || '';
  return { name, nameTa: st.shopNameTa || '', blessing: st.shopBlessing || '', tagline: st.shopTagline || '', taglineTa: st.shopTaglineTa || '', shopNo: st.shopNo || '', address: st.shopAddress || '', phone: st.shopPhone || '', proprietor: st.proprietor || '', logo: st.shopLogo || '' };
}
async function nextVegNo(kind) {
  const s = await Setting.findOneAndUpdate({}, { $inc: { ['vegSeq.' + kind]: 1 } }, { new: true }).select('vegSeq').lean();
  if (!s) fail('Settings are missing. Restart the server to set up the database.', 500);
  const n = s.vegSeq[kind];
  return { no: `${PREFIX[kind]}-${String(n).padStart(4, '0')}`, seq: n };
}

// ---- Day-end lock: once a day is counted and closed, stock dated that day or earlier changes only through an approver.
async function lastClosedDay() {
  const c = await VegDayClose.findOne().sort({ date: -1 }).select('date').lean();
  return c ? c.date : '';
}
async function assertDayOpen(date, user) {
  // An earlier day: only the Super Admin, or one they approved that date for today (services/pastDate.js).
  await require('./pastDate').assertDate(user, 'veg', date);
  const closed = await lastClosedDay();
  if (closed && date <= closed && !user.permissions.includes('vegapprove') && !require('./pastDate').superFor(user, 'veg')) fail(`Stock up to ${closed} is closed (day-end done). Only an approver can change it.`, 409);
}

// ---- Stock movements

// Moves `qtyMilli` (signed) of one batch, in one atomic step with its movement record. Taking stock out is refused when the batch has less,
// unless `override` (checked by the caller: settings allow it and the user is an approver), which is written on the movement.
async function moveStock({ batchId, qtyMilli, type, date, ref = {}, reason = '', by = '', override = false }) {
  if (!Number.isSafeInteger(qtyMilli) || qtyMilli === 0) fail('Nothing to move');
  const guard = qtyMilli < 0 && !override ? { availableMilli: { $gte: -qtyMilli } } : {};
  const b = await VegBatch.findOneAndUpdate({ id: batchId, status: 'open', ...guard }, { $inc: { availableMilli: qtyMilli } }, { new: true }).lean();
  if (!b) {
    const now = await VegBatch.findOne({ id: batchId }).lean();
    if (!now) fail('No such batch', 404);
    if (now.status !== 'open') fail(`Batch ${now.batchNo} is ${now.status}`, 409);
    fail(`Only ${V.qtyText(Math.max(0, now.availableMilli))} kg of ${now.itemName} is left in batch ${now.batchNo}`, 409, { code: 'short_stock', batchId, availableMilli: now.availableMilli });
  }
  try {
    const m = await VegMove.create({ batchId, itemId: b.itemId, date, type, qtyMilli, ref, reason, by, override: !!(override && b.availableMilli < 0) });
    return { batch: b, move: m.toObject() };
  } catch (e) { await VegBatch.updateOne({ id: batchId }, { $inc: { availableMilli: -qtyMilli } }); throw e; }   // the record failed: put the total back
}

// Undoes one movement with a 'reversal' movement of the opposite sign. A movement is reversed at most once (unique index).
async function reverseMove(moveId, { date = today(), reason = '', by = '', override = false } = {}) {
  const m = await VegMove.findOne({ id: moveId }).lean();
  if (!m) fail('No such stock movement', 404);
  if (m.reversedBy) return null;   // already undone
  const back = -m.qtyMilli, guard = back < 0 && !override ? { availableMilli: { $gte: -back } } : {};
  const b = await VegBatch.findOneAndUpdate({ id: m.batchId, ...guard }, { $inc: { availableMilli: back } }, { new: true }).lean();
  if (!b) fail('That stock has already been used, so this cannot be undone', 409);
  let r;
  try { r = await VegMove.create({ batchId: m.batchId, itemId: m.itemId, date, type: 'reversal', qtyMilli: back, ref: m.ref, reason, by, reversalOf: m.id }); }
  catch (e) { await VegBatch.updateOne({ id: m.batchId }, { $inc: { availableMilli: -back } }); if (e.code === 11000) return null; throw e; }
  await VegMove.updateOne({ id: m.id }, { $set: { reversedBy: r.id } });
  return r.toObject();
}

// Takes several parts out of stock together: all of them, or (if one is refused) none. parts: [{ batchId, qtyMilli }] (qty > 0).
async function takeAll(parts, { type, date, ref, reason = '', by, override = false }) {
  const done = [];
  try {
    for (const p of parts) done.push({ ...p, ...(await moveStock({ batchId: p.batchId, qtyMilli: -p.qtyMilli, type, date, ref, reason, by, override })) });
    return done.map(d => ({ batchId: d.batchId, batchNo: d.batch.batchNo, qtyMilli: d.qtyMilli, moveId: d.move.id }));
  } catch (e) {
    for (const d of done) await reverseMove(d.move.id, { date, reason: 'Undone: ' + (e.message || 'failed'), by });
    throw e;
  }
}

// Which batches a line comes out of: the batch chosen, or (with FIFO allocation) the oldest batches of that vegetable (and grade, if given).
// An approved arrival entry's batch (entryHeld) is taken only when the caller bills that arrival (allowHeld); FIFO never takes one.
async function planParts({ itemId, grade, batchId, qtyMilli }, settings, { override = false, allowHeld = false } = {}) {
  if (batchId) {
    const b = await VegBatch.findOne({ id: batchId, status: 'open' }).lean();
    if (!b || b.itemId !== itemId) fail('Choose a batch of this vegetable');
    if (b.entryHeld && !allowHeld) fail(`Batch ${b.batchNo} is an approved arrival's stock: it is billed from the arrival register`, 409);
    if (!override && b.availableMilli < qtyMilli) fail(`Only ${V.qtyText(Math.max(0, b.availableMilli))} kg of ${b.itemName} is left in batch ${b.batchNo}`, 409, { code: 'short_stock' });
    return [{ batchId: b.id, qtyMilli }];
  }
  if (settings.batchAllocation === 'manual') fail('Choose the batch for every line (settings: manual batch selection)');
  const batches = await VegBatch.find({ itemId, status: 'open', availableMilli: { $gt: 0 }, entryHeld: { $ne: true }, ...(grade ? { grade } : {}) }).lean();
  const plan = V.fifoPlan(batches, qtyMilli);
  if (plan.shortMilli > 0) {
    if (!override) fail(`Only ${V.qtyText(qtyMilli - plan.shortMilli)} kg${grade ? ' of grade ' + grade : ''} is in stock`, 409, { code: 'short_stock' });
    // An approver's override takes what is short from the newest batch (it goes below zero, and the movement says so).
    const newest = [...batches].sort((a, b) => (a.date === b.date ? b.seq - a.seq : a.date < b.date ? 1 : -1))[0]
      || await VegBatch.findOne({ itemId, status: 'open', entryHeld: { $ne: true } }).sort({ date: -1, seq: -1 }).lean();
    const into = newest || await emptyBatch(itemId, grade);   // a vegetable that never had stock: an empty batch of it is opened, and goes below zero
    if (!newest) { plan.parts.push({ batchId: into.id, qtyMilli: plan.shortMilli }); return plan.parts; }
    const p = plan.parts.find(x => x.batchId === newest.id);
    if (p) p.qtyMilli += plan.shortMilli; else plan.parts.push({ batchId: newest.id, qtyMilli: plan.shortMilli });
  }
  return plan.parts;
}

// An empty batch (0 kg) of a vegetable that has never had stock, for a sale an approver takes below zero (the sale's movement says so; a later arrival or
// purchase of it is its own batch, and Stock & batches shows this one below zero until it is adjusted).
async function emptyBatch(itemId, grade) {
  const item = await VegItem.findOne({ id: itemId }).lean() || fail('No such vegetable');
  const { no, seq } = await nextVegNo('batch');
  return (await VegBatch.create({ batchNo: no, seq, itemId: item.id, itemName: item.name + (item.variety ? ' · ' + item.variety : ''), variety: item.variety || '', grade: grade || 'A', date: today(), source: 'opening',
    location: 'Main', inMilli: 0, costPaise: 0, availableMilli: 0, createdBy: 'system' })).toObject();
}

// Whether this request may take stock below zero: settings allow it, the user is an approver, and they asked, with a reason.
function overrideOf(req, settings) {
  const asked = !!(req.body && req.body.override);
  if (!asked) return false;
  if (!settings.allowNegativeStock) fail('Stock cannot go below zero (Settings)', 409);
  if (!req.user.permissions.includes('vegapprove')) fail('Only an approver can sell or move more than is in stock', 403);
  if (String(req.body.overrideReason || '').trim().length < 5) fail('Give the reason for going below zero (at least 5 letters)');
  return true;
}

// A new batch, numbered, with its first movement (purchase, opening, transfer in or approved rejected weight).
async function newBatch({ item, grade = 'A', date, source, arrivalId = '', pattiId = '', lineId = '', vendorId = '', parentBatchId = '', location = 'Main', inMilli, costPaise, moveType, ref, by, entryHeld = false }) {
  const { no, seq } = await nextVegNo('batch');
  const b = await VegBatch.create({ batchNo: no, seq, itemId: item.id, itemName: item.name + (item.variety ? ' · ' + item.variety : ''), variety: item.variety || '', grade, date, source,
    arrivalId, pattiId, lineId, vendorId, parentBatchId, location, inMilli, costPaise, availableMilli: 0, entryHeld, createdBy: by });
  const { batch } = await moveStock({ batchId: b.id, qtyMilli: inMilli, type: moveType, date, ref, by });
  return batch;
}

// ---- Trays
async function postTray({ type, partyId = '', qty, date, ref = {}, linkId = '', note = '', by }) {
  const t = V.TRAY_TYPES[type];
  if (!t) fail('Choose what happened to the trays');
  if (!(Number.isInteger(qty) && qty > 0)) fail('Enter the number of trays');
  if (t.party && !partyId) fail('Choose who the trays are with');
  return (await VegTrayMove.create({ type, partyId: t.party ? partyId : '', qty, physicalDelta: t.physical * qty, partyDelta: t.party * qty, date, ref, linkId, note, by })).toObject();
}
async function reverseTraysOf(refId, { reason, by }) {
  await VegTrayMove.updateMany({ 'ref.id': refId, status: 'posted' }, { $set: { status: 'reversed', reversedAt: today(), reverseReason: reason, reversedBy: by } });
}
async function trayTotals(filter = {}) { return V.trayTotals(await VegTrayMove.find(filter).lean()); }

const assertDate = (...a) => require('./pastDate').assertDate(...a);
module.exports = { assertDate, DEFAULTS, vegSettings, taxBpOf, shopHeading, nextVegNo, lastClosedDay, assertDayOpen, moveStock, reverseMove, takeAll, planParts, overrideOf, newBatch, postTray, reverseTraysOf, trayTotals, newId };
