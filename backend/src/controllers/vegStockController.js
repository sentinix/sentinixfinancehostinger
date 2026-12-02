// Vegetables wholesale: stock on hand by vegetable and batch, the movement ledger, opening stock, location transfers, wastage, the day-end
// count with next-day carryover, and the tray ledger.
const { VegItem, VegBatch, VegMove, VegWastage, VegDayClose, VegTrayMove, VegParty, VegArrival, VegPatti } = require('../models');
const V = require('../services/vegBook');
const S = require('../services/vegStore');
const { text, strip, has, deskOnly, money, qty, count, dateOf, reasonOf, rangeOf } = require('../services/vegInput');
const { today, diffDays, isDate } = require('../utils/dates');
const { fail } = require('../utils/http');

const batch404 = async id => (await VegBatch.findOne({ id: String(id || '') }).lean()) || fail('No such batch', 404);
const batchRow = (b, t = today()) => ({ id: b.id, batchNo: b.batchNo, itemId: b.itemId, itemName: b.itemName, grade: b.grade, date: b.date, ageDays: diffDays(b.date, t), source: b.source, location: b.location,
  pattiId: b.pattiId, vendorId: b.vendorId, inMilli: b.inMilli, availableMilli: b.availableMilli, costPaise: b.costPaise, unitCostPaise: V.unitCost(b), valuePaise: V.valueOf(b, Math.max(0, b.availableMilli)), status: b.status, entryHeld: !!b.entryHeld });

// GET /veg/stock?itemId&location&grade&all=1: every batch with stock (all=1: also the empty ones of the last 30 days), and totals by vegetable.
exports.stock = async (req, res) => {
  const f = { status: 'open' };
  if (req.query.itemId) f.itemId = String(req.query.itemId);
  if (req.query.location) f.location = String(req.query.location);
  if (req.query.grade) f.grade = String(req.query.grade);
  if (!req.query.all) f.availableMilli = { $ne: 0 };
  else f.$or = [{ availableMilli: { $ne: 0 } }, { date: { $gte: require('../utils/dates').addDays(today(), -30) } }];
  const batches = (await VegBatch.find(f).sort({ itemName: 1, date: 1, seq: 1 }).lean()).map(b => batchRow(b));
  const vendors = new Map((await VegParty.find({ id: { $in: [...new Set(batches.map(b => b.vendorId).filter(Boolean))] } }).select('id name').lean()).map(p => [p.id, p.name]));
  const items = new Map();
  for (const b of batches) {
    // sellableMilli: what an invoice can take (an approved arrival's stock is billed from the arrival register only).
    const x = items.get(b.itemId) || { itemId: b.itemId, itemName: b.itemName, availableMilli: 0, sellableMilli: 0, valuePaise: 0, batches: 0, oldestDate: b.date };
    x.availableMilli += b.availableMilli; if (!b.entryHeld) x.sellableMilli += b.availableMilli; x.valuePaise += b.valuePaise; x.batches++; if (b.date < x.oldestDate) x.oldestDate = b.date; items.set(b.itemId, x);
  }
  const lows = new Map((await VegItem.find({ lowStockMilli: { $gt: 0 } }).select('id lowStockMilli').lean()).map(i => [i.id, i.lowStockMilli]));
  res.json({ batches: batches.map(b => ({ ...b, vendor: vendors.get(b.vendorId) || '' })),
    items: [...items.values()].map(x => ({ ...x, low: lows.has(x.itemId) && x.availableMilli < lows.get(x.itemId) })),
    totals: { availableMilli: batches.reduce((s, b) => s + b.availableMilli, 0), valuePaise: batches.reduce((s, b) => s + b.valuePaise, 0), batches: batches.length } });
};

// GET /veg/batches/:id: the batch and every movement of it, with the running stock. The movements always add up to the batch's stock.
exports.getBatch = async (req, res) => {
  const b = await batch404(req.params.id);
  const moves = await VegMove.find({ batchId: b.id }).sort({ _id: 1 }).lean();
  let run = 0;
  res.json({ batch: batchRow(b), moves: moves.map(m => { run += m.qtyMilli; return { ...strip(m), runningMilli: run }; }), ledgerMilli: run, matches: run === b.availableMilli });
};

// GET /veg/moves?from&to&type&itemId: the stock movement ledger.
exports.moves = async (req, res) => {
  const { from, to } = rangeOf(req.query, 7), f = { date: { $gte: from, $lte: to } };
  if (req.query.type) f.type = String(req.query.type);
  if (req.query.itemId) f.itemId = String(req.query.itemId);
  const moves = await VegMove.find(f).sort({ date: -1, _id: -1 }).limit(2000).lean();
  const batches = new Map((await VegBatch.find({ id: { $in: [...new Set(moves.map(m => m.batchId))] } }).select('id batchNo itemName').lean()).map(b => [b.id, b]));
  res.json({ from, to, moves: moves.map(m => ({ ...strip(m), batchNo: (batches.get(m.batchId) || {}).batchNo, itemName: (batches.get(m.batchId) || {}).itemName })) });
};

// POST /veg/opening { itemId, qty, rate (cost per kg), grade?, date?, location? }: stock on hand when the business starts using the system. An approver.
exports.opening = async (req, res) => {
  const b = req.body, item = await VegItem.findOne({ id: String(b.itemId || '') }).lean() || fail('Choose the vegetable'), settings = await S.vegSettings();
  const q = qty(b.qty), rate = money(b.rate, 'the cost per kg', { zero: true }), date = dateOf(b.date, 'The date'), grade = text(b.grade, 20) || 'A';
  const location = text(b.location, 40) || settings.locations[0] || 'Main';
  if (!settings.locations.includes(location)) fail('Choose a location from Settings');
  await S.assertDayOpen(date, req.user);
  const batch = await S.newBatch({ item, grade, date, source: 'opening', location, inMilli: q, costPaise: V.lineAmount(q, rate), moveType: 'opening', ref: { kind: 'opening', id: '', no: 'Opening stock' }, by: req.user.username });
  res.locals.audit = { entityId: batch.id, next: { item: item.name, qty: V.qtyText(q), ratePaise: rate, batchNo: batch.batchNo } };
  res.status(201).json(batchRow(batch));
};

// POST /veg/transfers { batchId, qty, toLocation, date? }: moves stock to another location. It keeps its purchase date, Patti, grade and cost
// per kg: a new batch at the new place, with a transfer-out from the old one and a transfer-in to the new one.
exports.transfer = async (req, res) => {
  const b = req.body, from = await batch404(b.batchId), settings = await S.vegSettings();
  const q = qty(b.qty), to = text(b.toLocation, 40), date = dateOf(b.date);
  if (!settings.locations.includes(to)) fail('Choose a location from Settings');
  if (to === from.location) fail('It is already there');
  await S.assertDayOpen(date, req.user);
  const ref = { kind: 'transfer', id: from.id, no: `${from.batchNo} → ${to}` }, by = req.user.username;
  const out = await S.moveStock({ batchId: from.id, qtyMilli: -q, type: 'transfer_out', date, ref, by });
  let nb;
  try {
    nb = await S.newBatch({ item: { id: from.itemId, name: from.itemName }, grade: from.grade, date: from.date, source: 'transfer', pattiId: from.pattiId, lineId: from.lineId, vendorId: from.vendorId,
      parentBatchId: from.id, location: to, inMilli: q, costPaise: V.valueOf(from, q), moveType: 'transfer_in', ref, by });
  } catch (e) { await S.reverseMove(out.move.id, { reason: 'Transfer failed', by }); throw e; }
  res.locals.audit = { next: { from: from.batchNo, to: nb.batchNo, location: to, qty: V.qtyText(q) } };
  res.status(201).json({ from: batchRow(out.batch), to: batchRow(nb) });
};

// ---------------- Wastage

async function writeOff({ batch, qtyMilli, reason, note, date, source = {}, by }) {
  const { no } = await S.nextVegNo('wastage');
  const { move } = await S.moveStock({ batchId: batch.id, qtyMilli: -qtyMilli, type: 'wastage', date, ref: { kind: 'wastage', id: '', no }, reason: reason + (note ? ': ' + note : ''), by });
  try {
    const w = await VegWastage.create({ no, date, batchId: batch.id, batchNo: batch.batchNo, itemId: batch.itemId, itemName: batch.itemName, qtyMilli, costPaise: V.valueOf(batch, qtyMilli), reason, note, source, moveId: move.id, by });
    await VegMove.updateOne({ id: move.id }, { $set: { 'ref.id': w.id } });
    return w.toObject();
  } catch (e) { await S.reverseMove(move.id, { reason: 'Wastage not saved', by }); throw e; }
}
exports.writeOff = writeOff;

// POST /veg/wastage { batchId, qty, reason, note?, date? }
exports.createWastage = async (req, res) => {
  const b = req.body, batch = await batch404(b.batchId);
  const reason = ['spoilage', 'damage', 'transit', 'other'].includes(b.reason) ? b.reason : fail('Choose why: spoilage, damage, transit or other');
  const note = text(b.note, 200);
  if (reason === 'other' && note.length < 3) fail('Say what happened');
  const date = dateOf(b.date);
  await S.assertDayOpen(date, req.user);
  const w = await writeOff({ batch, qtyMilli: qty(b.qty), reason, note, date, by: req.user.username });
  res.locals.audit = { entityId: w.id, next: { no: w.no, batchNo: w.batchNo, item: w.itemName, qty: V.qtyText(w.qtyMilli), costPaise: w.costPaise, reason } };
  res.status(201).json(strip(w));
};
// GET /veg/wastage?from&to&itemId&reason
exports.listWastage = async (req, res) => {
  const { from, to } = rangeOf(req.query, 31), f = { date: { $gte: from, $lte: to } };
  if (req.query.itemId) f.itemId = String(req.query.itemId);
  if (req.query.reason) f.reason = String(req.query.reason);
  const rows = await VegWastage.find(f).sort({ date: -1, _id: -1 }).limit(2000).lean();
  const live = rows.filter(w => w.status === 'posted');
  res.json({ from, to, wastage: rows.map(strip), totals: { qtyMilli: live.reduce((s, w) => s + w.qtyMilli, 0), costPaise: live.reduce((s, w) => s + w.costPaise, 0) } });
};
// POST /veg/wastage/:id/reverse { reason }: an approver puts written-off stock back.
exports.reverseWastage = async (req, res) => {
  const w = await VegWastage.findOne({ id: String(req.params.id) }).lean() || fail('No such wastage entry', 404), reason = reasonOf(req.body.reason);
  if (w.status !== 'posted') fail('Already reversed', 409);
  if (w.source && w.source.kind === 'load') await require('./vegLoadInvoiceController').canUnWaste(w);   // not once its leftover is paid on a Patti
  const done = await VegWastage.findOneAndUpdate({ id: w.id, status: 'posted' }, { $set: { status: 'reversed', reversedAt: today(), reverseReason: reason, reversedBy: req.user.username } }, { new: true }).lean();
  if (!done) fail('Already reversed', 409);
  if (w.source && w.source.kind === 'load') await require('./vegLoadInvoiceController').unWaste(w);   // load stock written off: left again on its load line
  else await S.reverseMove(w.moveId, { reason: 'Wastage reversed: ' + reason, by: req.user.username });
  res.locals.audit = { previous: { status: 'posted', qty: V.qtyText(w.qtyMilli) }, next: { status: 'reversed' }, reason };
  res.json(strip(done));
};

// ---------------- Day-end count and carryover

// GET /veg/dayend?date=: every batch with stock, what the system says, whether the day is closed, and the last day closed.
exports.dayEnd = async (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : today();
  const [closed, last, batches] = await Promise.all([VegDayClose.findOne({ date }).lean(), S.lastClosedDay(), VegBatch.find({ status: 'open', availableMilli: { $ne: 0 }, date: { $lte: date } }).sort({ itemName: 1, date: 1, seq: 1 }).lean()]);
  res.json({ date, lastClosed: last, closed: closed ? strip(closed) : null, batches: batches.map(b => batchRow(b, date)) });
};
// POST /veg/dayend { date?, counts: [{ batchId, physical }], note? }: closes the day. A count below the system is written off (wastage,
// reason 'count'); above it is taken in (an approver only). Batches not counted are taken as matching. What is left is carried to the next day
// as it is. A day closes once, in order; later stock changes dated that day need an approver.
exports.closeDay = async (req, res) => {
  const b = req.body, date = dateOf(b.date, 'The day'), by = req.user.username, last = await S.lastClosedDay();
  if (last && date <= last) fail(`${date} is already closed (last closed ${last})`, 409);
  if (await VegDayClose.exists({ date })) fail('This day is already closed', 409);
  const counts = new Map((Array.isArray(b.counts) ? b.counts : []).map(c => [String(c.batchId), c.physical]));
  const batches = await VegBatch.find({ status: 'open', availableMilli: { $ne: 0 }, date: { $lte: date } }).lean();
  const plan = batches.filter(x => counts.has(x.id)).map(x => ({ batch: x, physical: qty(counts.get(x.id), `the count of ${x.batchNo}`, { zero: true }) })).filter(x => x.physical !== x.batch.availableMilli);
  if (plan.some(x => x.physical > x.batch.availableMilli) && !has(req, 'vegapprove')) fail('More was counted than the system has: only an approver can take that in', 403);
  const lines = [];
  for (const x of plan) {
    const diff = x.physical - x.batch.availableMilli, line = { batchId: x.batch.id, batchNo: x.batch.batchNo, itemId: x.batch.itemId, itemName: x.batch.itemName, systemMilli: x.batch.availableMilli, physicalMilli: x.physical, diffMilli: diff };
    if (diff < 0) { const w = await writeOff({ batch: x.batch, qtyMilli: -diff, reason: 'count', note: 'Day-end count ' + date, date, source: { kind: 'dayend', id: '', no: date }, by }); line.wastageId = w.id; line.moveId = w.moveId; }
    else { const { move } = await S.moveStock({ batchId: x.batch.id, qtyMilli: diff, type: 'adjust_in', date, ref: { kind: 'dayend', id: '', no: date }, reason: 'Day-end count: more than the system', by }); line.moveId = move.id; }
    lines.push(line);
  }
  let c;
  try { c = await VegDayClose.create({ date, lines, note: text(b.note, 300), by }); }
  catch (e) { if (e.code === 11000) fail('This day was closed just now', 409); throw e; }
  res.locals.audit = { next: { date, differences: lines.length, written: lines.filter(l => l.diffMilli < 0).map(l => `${l.batchNo} ${V.qtyText(l.diffMilli)}`) } };
  res.status(201).json(strip(c.toObject()));
};
// GET /veg/carryover?date=: what is carried into a day from earlier days: batches bought before it that still have stock, at their own cost.
exports.carryover = async (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : today();
  const batches = await VegBatch.find({ status: 'open', availableMilli: { $gt: 0 }, date: { $lt: date } }).sort({ date: 1, seq: 1 }).lean();
  const rows = batches.map(b => batchRow(b, date));
  if (req.query.detail) await carryDetail(batches, rows);
  res.json({ date, batches: rows, totals: { availableMilli: rows.reduce((s, b) => s + b.availableMilli, 0), valuePaise: rows.reduce((s, b) => s + b.valuePaise, 0) } });
};

// What each carried batch is and what happened to it (detail=1): the farmer, the load or arrival (or Patti) it came from, its arrival line as the
// counter saw it (accepted, rejected, sold on Retail bills, billed or not), and every movement of the batch summed by kind and listed.
const MOVE_KIND = { sale: 'sold', dispatch: 'sold', return_in: 'returned', vendor_return: 'sentBack', wastage: 'wasted', transfer_in: 'moved', transfer_out: 'moved', adjust_in: 'counted', adjust_out: 'counted' };
async function carryDetail(batches, rows) {
  const ids = batches.map(b => b.id), uniq = a => [...new Set(a.filter(Boolean))];
  const [moves, arrivals, pattis] = await Promise.all([VegMove.find({ batchId: { $in: ids } }).sort({ _id: 1 }).lean(),
    VegArrival.find({ id: { $in: uniq(batches.map(b => b.arrivalId)) } }).select('id no date vehicleNo status entryStatus lines').lean(),
    VegPatti.find({ id: { $in: uniq(batches.map(b => b.pattiId)) } }).select('id pattiNo date').lean()]);
  const arr = new Map(arrivals.map(a => [a.id, a])), pat = new Map(pattis.map(x => [x.id, x]));
  const custIds = arrivals.flatMap(a => a.lines.map(l => l.customerId));
  const parties = new Map((await VegParty.find({ id: { $in: uniq([...batches.map(b => b.vendorId), ...custIds]) } }).select('id name shopNo').lean()).map(x => [x.id, x]));
  const byBatch = new Map(ids.map(id => [id, []]));
  for (const m of moves) byBatch.get(m.batchId).push(m);
  batches.forEach((b, i) => {
    const r = rows[i], list = byBatch.get(b.id) || [], v = parties.get(b.vendorId) || {}, a = arr.get(b.arrivalId), x = pat.get(b.pattiId);
    // A reversal counts against the kind of the movement it undoes.
    const kindOf = new Map(list.map(m => [m.id, m.type])), sums = { in: 0, sold: 0, returned: 0, sentBack: 0, wasted: 0, moved: 0, counted: 0 };
    for (const m of list) { const t = m.type === 'reversal' ? kindOf.get(m.reversalOf) : m.type; const k = MOVE_KIND[t] || 'in'; sums[k] += m.qtyMilli; }
    const l = a && a.lines.find(y => y.lineId === b.lineId || y.batchId === b.id || y.rejectedBatchId === b.id);
    r.vendor = v.name || ''; r.vendorCode = v.shopNo || '';
    r.from = a ? { kind: a.entryStatus ? 'arrival' : 'load', id: a.id, no: a.no, date: a.date, vehicleNo: a.vehicleNo || '', status: a.status, entryStatus: a.entryStatus || '' }
      : x ? { kind: 'patti', id: x.id, no: x.pattiNo, date: x.date } : { kind: b.source, id: '', no: '', date: b.date };
    r.line = l ? { qtyMilli: l.qtyMilli, rejectedMilli: l.rejectedMilli || 0, retailSoldMilli: l.retailSoldMilli || 0, boxes: l.trays || 0, billStatus: l.billStatus || '', invoiceNo: l.invoiceNo || '',
      billedMilli: l.billedMilli || 0, customer: (parties.get(l.customerId) || {}).name || '', shopNo: l.shopNo || '', ratePaise: l.ratePaise || 0, rejectedBatch: l.rejectedBatchId === b.id } : null;
    r.sums = sums;
    r.moves = list.map(m => ({ id: m.id, date: m.date, type: m.type, qtyMilli: m.qtyMilli, ref: m.ref, reason: m.reason, by: m.by, reversedBy: m.reversedBy || '' }));
  });
}

// ---------------- Trays

// GET /veg/trays?from&to&partyId: physical stock, every party's balance, and the ledger.
exports.trays = async (req, res) => {
  const all = await VegTrayMove.find({}).lean(), t = V.trayTotals(all);
  const parties = new Map((await VegParty.find({ id: { $in: Object.keys(t.byParty).concat(all.map(e => e.partyId)).filter(Boolean) } }).select('id name kind shopNo partyNo').lean()).map(p => [p.id, p]));
  const { from, to } = rangeOf(req.query, 31);
  let ledger = all.filter(e => e.date >= from && e.date <= to);
  if (req.query.partyId) ledger = all.filter(e => e.partyId === req.query.partyId);
  if (deskOnly(req)) ledger = ledger.filter(e => e.by === req.user.username);   // its own tray entries only (the balances stay, to see who holds trays)
  ledger.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : String(b._id).localeCompare(String(a._id))));
  const balances = Object.entries(t.byParty).filter(([, n]) => n !== 0).map(([id, n]) => { const p = parties.get(id) || {}; return { partyId: id, name: p.name || '', kind: p.kind || '', shopNo: p.shopNo || '', trays: n }; })
    .sort((a, b) => b.trays - a.trays);
  const live = all.filter(e => e.status === 'posted'), sumType = ty => live.filter(e => e.type === ty).reduce((s, e) => s + e.qty, 0);
  res.json({ from, to, physical: t.physical, withCustomers: balances.filter(b => b.kind === 'customer').reduce((s, b) => s + b.trays, 0), ownedByVendors: balances.filter(b => b.kind === 'supplier').reduce((s, b) => s + b.trays, 0),
    lost: sumType('damaged') + sumType('missing') + sumType('written_off'), balances, types: Object.entries(V.TRAY_TYPES).map(([k, x]) => ({ type: k, label: x.label })),
    ledger: ledger.slice(0, 1000).map(e => ({ ...strip(e), party: (parties.get(e.partyId) || {}).name || '', label: (V.TRAY_TYPES[e.type] || {}).label || e.type })),
    shop: await S.shopHeading() });   // shop: the printed tray balance's heading, as on the bill
};
// POST /veg/trays { type, partyId?, toPartyId? (transfer), qty, date?, note? }: one tray movement. A transfer between two customers makes two
// entries (out of one, into the other) with the same link.
exports.postTray = async (req, res) => {
  const b = req.body, type = String(b.type || ''), q = count(b.qty, 'the number of trays'), date = dateOf(b.date), note = text(b.note, 200), by = req.user.username;
  if (!(q > 0)) fail('Enter the number of trays');
  if (!has(req, 'veg', 'vegsell', 'vegpurchase') && !['to_customer', 'from_customer', 'to_vendor', 'from_vendor'].includes(type)) fail('The counter and collection desk can issue and take back trays (customers and farmers) only', 403);   // the front desk (vegdesk)
  if (['opening', 'party_opening', 'written_off'].includes(type) && !has(req, 'vegapprove')) fail('Only an approver can enter opening trays or write trays off', 403);
  const party = b.partyId ? await VegParty.findOne({ id: String(b.partyId) }).lean() || fail('Choose who the trays are with') : null;
  if (type === 'transfer') {
    const to = await VegParty.findOne({ id: String(b.toPartyId || '') }).lean() || fail('Choose the customer the trays go to');
    if (!party || party.kind !== 'customer' || to.kind !== 'customer' || party.id === to.id) fail('A transfer is from one customer to another');
    const linkId = S.newId('tl'), ref = { kind: 'transfer', id: linkId, no: '' };
    const out = await S.postTray({ type: 'transfer_out', partyId: party.id, qty: q, date, ref, linkId, note: `To ${to.name}${note ? ' · ' + note : ''}`, by });
    const inn = await S.postTray({ type: 'transfer_in', partyId: to.id, qty: q, date, ref, linkId, note: `From ${party.name}${note ? ' · ' + note : ''}`, by });
    res.locals.audit = { next: { from: party.name, to: to.name, qty: q } };
    return res.status(201).json({ entries: [strip(out), strip(inn)] });
  }
  if (['transfer_out', 'transfer_in'].includes(type)) fail('Use a transfer for moving trays between customers');
  const e = await S.postTray({ type, partyId: party ? party.id : '', qty: q, date, ref: { kind: 'manual', id: '', no: '' }, note, by });
  res.locals.audit = { next: { type, party: party ? party.name : '', qty: q } };
  res.status(201).json({ entries: [strip(e)] });
};
// POST /veg/trays/office-count { count, date?, note }: the office's own tray count ("With us now") is set to the number counted. One entry for the difference (more or fewer than the book),
// not tied to any customer or farmer; reversed like any tray entry. An approver only. Nothing to enter when the count already agrees.
exports.officeCount = async (req, res) => {
  if (!has(req, 'vegapprove')) fail('Only an approver can correct the office tray count', 403);
  const b = req.body || {}, raw = String(b.count == null ? '' : b.count).trim();
  if (!/^\d+$/.test(raw)) fail('Enter the trays counted: a whole number, 0 or more');
  const counted = Number(raw), date = dateOf(b.date), note = text(b.note, 200), by = req.user.username, now = (await S.trayTotals({})).physical, diff = counted - now;
  if (!diff) fail(`The office already has ${now} trays on the book: nothing to correct`, 409);
  const e = await S.postTray({ type: diff > 0 ? 'count_in' : 'count_out', qty: Math.abs(diff), date, ref: { kind: 'manual', id: '', no: '' }, note: note || `Counted ${counted}, the book had ${now}`, by });
  res.locals.audit = { next: { was: now, counted, difference: diff } };
  res.status(201).json({ entry: strip(e), was: now, physical: counted });
};
// POST /veg/trays/opening-import { kind: customer | supplier, rows: [{ code?, name?, trays }], date?, save? }: an approver's opening trays from an Excel sheet.
// Each row is found by its code (a customer's shop number, a farmer's code), or by its name when it has no code. Every row is checked first: one not
// found, found twice, or with a tray count that is not a whole number above 0 stops the upload; one who already has opening trays (or appears twice in
// the sheet) is skipped, so the same sheet never counts twice. Without save it only answers the check; with save each becomes an opening tray entry.
exports.importOpeningTrays = async (req, res) => {
  if (!has(req, 'vegapprove')) fail('Only an approver can enter opening trays', 403);
  const kind = ['customer', 'supplier'].includes(req.body.kind) ? req.body.kind : fail('Choose customers or farmers');
  const raw = Array.isArray(req.body.rows) ? req.body.rows : [], date = dateOf(req.body.date);
  if (!raw.length) fail('The sheet has no rows');
  if (raw.length > 2000) fail('At most 2000 rows at a time');
  const people = await VegParty.find({ kind }).select('id name shopNo active').lean();
  const byCode = new Map(people.filter(p => p.shopNo).map(p => [p.shopNo, p]));
  const had = new Map((await VegTrayMove.aggregate([{ $match: { type: 'party_opening', status: 'posted', partyId: { $in: people.map(p => p.id) } } }, { $group: { _id: '$partyId', qty: { $sum: '$qty' } } }])).map(x => [x._id, x.qty]));
  const seen = new Set();
  const rows = raw.map((r, i) => {
    const out = { row: i + 2, code: text(r && r.code, 20).toUpperCase().replace(/\s+/g, ''), name: text(r && r.name, 80), trays: text(r && r.trays, 10) };
    const n = Number(out.trays);
    if (!/^\d+$/.test(out.trays) || !(n > 0)) return { ...out, status: 'error', reason: 'Trays: a whole number above 0' };
    let p;
    if (out.code) p = byCode.get(out.code);
    else if (out.name) { const hits = people.filter(x => x.name.toLowerCase() === out.name.toLowerCase()); if (hits.length > 1) return { ...out, status: 'error', reason: 'More than one with this name: give the code' }; p = hits[0]; }
    else return { ...out, status: 'error', reason: 'Give the code or the name' };
    if (!p) return { ...out, status: 'error', reason: out.code ? `No one with the code ${out.code}` : 'No one with this name' };
    Object.assign(out, { name: p.name, code: p.shopNo || out.code });
    if (had.has(p.id)) return { ...out, status: 'skip', reason: `Already has ${had.get(p.id)} opening trays` };
    if (seen.has(p.id)) return { ...out, status: 'skip', reason: 'Repeated in the file' };
    seen.add(p.id);
    return { ...out, status: 'new', partyId: p.id, qty: n };
  });
  const summary = { new: rows.filter(r => r.status === 'new').length, skipped: rows.filter(r => r.status === 'skip').length, errors: rows.filter(r => r.status === 'error').length,
    trays: rows.filter(r => r.status === 'new').reduce((t, r) => t + r.qty, 0) };
  const answer = rows.map(({ partyId, qty, ...r }) => r);
  if (!req.body.save) return res.json({ rows: answer, summary });
  const bad = rows.find(r => r.status === 'error');
  if (bad) fail(`Row ${bad.row}: ${bad.reason}. Correct the sheet; nothing was added.`);
  if (!summary.new) fail('Nothing new to add: everyone already has opening trays');
  for (const r of rows.filter(x => x.status === 'new')) await S.postTray({ type: 'party_opening', partyId: r.partyId, qty: r.qty, date, ref: { kind: 'manual', id: '', no: '' }, note: 'Opening trays (Excel)', by: req.user.username });
  res.locals.audit = { next: { kind, people: summary.new, trays: summary.trays, skipped: summary.skipped } };
  res.status(201).json({ rows: answer, summary });
};
// GET /veg/trays/openings?kind=customer|supplier: each one's opening trays now (party_opening entries still posted), for the bulk entry.
exports.openingTrays = async (req, res) => {
  const kind = ['customer', 'supplier'].includes(req.query.kind) ? req.query.kind : fail('Choose customers or farmers');
  const ids = (await VegParty.find({ kind }).select('id').lean()).map(p => p.id);
  const rows = await VegTrayMove.aggregate([{ $match: { type: 'party_opening', status: 'posted', partyId: { $in: ids } } }, { $group: { _id: '$partyId', qty: { $sum: '$qty' } } }]);
  res.json({ kind, openings: Object.fromEntries(rows.map(r => [r._id, r.qty])) });
};
// POST /veg/trays/opening-bulk { kind, date?, reason, rows: [{ partyId, trays }] }: an approver sets many opening trays at once. For each row whose number differs
// from their opening trays now: their old opening entry is reversed (with the reason) and a new one made for the number typed (none for 0). Every row is checked
// first; only the changed ones are touched; the tray history keeps every step.
exports.openingTraysBulk = async (req, res) => {
  if (!has(req, 'vegapprove')) fail('Only an approver can enter opening trays', 403);
  const b = req.body || {}, kind = ['customer', 'supplier'].includes(b.kind) ? b.kind : fail('Choose customers or farmers'), date = dateOf(b.date), reason = reasonOf(b.reason), by = req.user.username;
  await require('../services/pastDate').assertDate(req.user, 'veg', date, 'Opening trays');
  const raw = Array.isArray(b.rows) ? b.rows : [];
  if (raw.length > 5000) fail('Too many rows at once');
  const people = new Map((await VegParty.find({ id: { $in: raw.map(r => String((r && r.partyId) || '')) }, kind }).select('id name shopNo').lean()).map(p => [p.id, p]));
  const olds = await VegTrayMove.find({ type: 'party_opening', status: 'posted', partyId: { $in: [...people.keys()] } }).lean();
  const had = new Map(); for (const m of olds) had.set(m.partyId, (had.get(m.partyId) || 0) + m.qty);
  const changes = [];
  for (const r of raw) {
    const p = people.get(String((r && r.partyId) || '')) || fail('A row is not one of these ' + (kind === 'supplier' ? 'farmers' : 'customers') + '. Open the list again.', 409);
    const t = String(r.trays == null ? '' : r.trays).trim(), n = t === '' ? 0 : Number(t);
    if (!/^\d{0,6}$/.test(t)) fail(`${p.name}: the trays are a whole number (0 or more)`);
    if (n !== (had.get(p.id) || 0)) changes.push({ p, from: had.get(p.id) || 0, to: n });
  }
  if (!changes.length) fail('Nothing was changed');
  for (const c of changes) {
    if (c.from) await VegTrayMove.updateMany({ type: 'party_opening', status: 'posted', partyId: c.p.id }, { $set: { status: 'reversed', reversedAt: today(), reverseReason: 'Opening trays set again: ' + reason, reversedBy: by } });
    if (c.to) await S.postTray({ type: 'party_opening', partyId: c.p.id, qty: c.to, date, ref: { kind: 'manual', id: '', no: '' }, note: ('Opening trays · ' + reason).slice(0, 200), by });
  }
  res.locals.audit = { next: { kind, changed: changes.length, rows: changes.map(c => `${c.p.shopNo ? c.p.shopNo + ' · ' : ''}${c.p.name}: ${c.from} → ${c.to}`) }, reason };
  res.json({ changed: changes.length, rows: changes.map(c => ({ partyId: c.p.id, name: c.p.name, from: c.from, to: c.to })) });
};
// POST /veg/trays/:id/reverse { reason }: an approver reverses a wrong tray entry (both halves of a transfer).
exports.reverseTray = async (req, res) => {
  const e = await VegTrayMove.findOne({ id: String(req.params.id) }).lean() || fail('No such tray entry', 404), reason = reasonOf(req.body.reason);
  if (e.status !== 'posted') fail('Already reversed', 409);
  const filter = e.linkId ? { linkId: e.linkId, status: 'posted' } : { id: e.id, status: 'posted' };
  const r = await VegTrayMove.updateMany(filter, { $set: { status: 'reversed', reversedAt: today(), reverseReason: reason, reversedBy: req.user.username } });
  if (!r.modifiedCount) fail('Already reversed', 409);
  res.locals.audit = { previous: { type: e.type, qty: e.qty }, next: { status: 'reversed' }, reason };
  res.json({ ok: true });
};
