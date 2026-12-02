// Vegetables wholesale: transport consignments, purchase Pattis (draft → inspected → confirmed into stock) and the quality history.
const { VegParty, VegItem, VegTransport, VegPatti, VegBatch, VegMove, VegPayment, VegReturn, VegArrival } = require('../models');
const A = require('../services/vegAccounts');
const V = require('../services/vegBook');
const S = require('../services/vegStore');
const { text, strip, has, money, qty, count, dateOf, optDate, reasonOf, rangeOf, lineIdOf } = require('../services/vegInput');
const { today } = require('../utils/dates');
const { fail } = require('../utils/http');

const stamp = () => new Date().toISOString();
const party404 = async (id, kind, what) => {
  const p = await VegParty.findOne({ id: String(id || '') }).lean();
  if (!p || (kind && p.kind !== kind)) fail(`Choose ${what}`, 404);
  return p;
};
const transport404 = async id => (await VegTransport.findOne({ id: String(id || '') }).lean()) || fail('No such consignment', 404);
const patti404 = async id => (await VegPatti.findOne({ id: String(id || '') }).lean()) || fail('No such Patti', 404);

// ---------------- Transport consignments

async function transportView(t) {
  const [company, vendor, patti] = await Promise.all([VegParty.findOne({ id: t.companyId }).select('id name partyNo').lean(), t.vendorId ? VegParty.findOne({ id: t.vendorId }).select('id name partyNo').lean() : null,
    t.pattiId ? VegPatti.findOne({ id: t.pattiId }).select('id pattiNo status figures').lean() : null]);
  return { ...strip(t), company: company && strip(company), vendor: vendor && strip(vendor), patti: patti && { id: patti.id, pattiNo: patti.pattiNo, status: patti.status, shortageMilli: patti.figures ? patti.figures.shortageMilli : 0 }, chargesPaise: t.freightPaise + t.otherPaise + (t.coolyPaise || 0) + (t.postagePaise || 0) + (t.cottonBoxPaise || 0) };
}

// GET /veg/transports?from&to&status&companyId&q
exports.listTransports = async (req, res) => {
  const { from, to } = rangeOf(req.query, 31), f = { $or: [{ arrivalDate: { $gte: from, $lte: to } }, { dispatchDate: { $gte: from, $lte: to } }, { status: { $in: ['dispatched', 'arrived'] } }] };
  if (req.query.status) f.status = String(req.query.status);
  if (req.query.companyId) f.companyId = String(req.query.companyId);
  const list = await VegTransport.find(f).sort({ _id: -1 }).limit(500).lean();
  const names = new Map((await VegParty.find({ id: { $in: [...new Set(list.flatMap(t => [t.companyId, t.vendorId]).filter(Boolean))] } }).select('id name').lean()).map(p => [p.id, p.name]));
  const q = text(req.query.q).toLowerCase();
  const rows = list.map(t => ({ ...strip(t), company: names.get(t.companyId) || '', vendor: names.get(t.vendorId) || '', chargesPaise: t.freightPaise + t.otherPaise + (t.coolyPaise || 0) + (t.postagePaise || 0) + (t.cottonBoxPaise || 0) }))
    .filter(t => !q || (t.no + ' ' + t.lrNo + ' ' + t.vehicleNo + ' ' + t.company + ' ' + t.vendor).toLowerCase().includes(q));
  res.json({ from, to, transports: rows });
};

function readTransport(b, partial) {
  const v = {}, sent = k => !partial || b[k] !== undefined;
  if (sent('lrNo')) v.lrNo = text(b.lrNo, 40);
  if (sent('vehicleNo')) v.vehicleNo = text(b.vehicleNo, 20).toUpperCase();
  if (sent('dispatchDate')) v.dispatchDate = optDate(b.dispatchDate, 'The dispatch date');
  if (sent('arrivalDate')) v.arrivalDate = optDate(b.arrivalDate, 'The arrival date');
  if (sent('freight')) v.freightPaise = money(b.freight, 'the freight', { zero: true });
  if (sent('cooly')) v.coolyPaise = money(b.cooly, 'the cooly', { zero: true });
  if (sent('postage')) v.postagePaise = money(b.postage, 'the postage', { zero: true });
  if (sent('cottonBox')) v.cottonBoxPaise = money(b.cottonBox, 'the cotton box', { zero: true });
  if (sent('other')) v.otherPaise = money(b.other, 'other charges', { zero: true });
  if (sent('trays')) v.trays = count(b.trays);
  for (const k of ['shortageNote', 'damageNote', 'note']) if (sent(k)) v[k] = text(b[k], 200);
  if (v.dispatchDate && v.arrivalDate && v.arrivalDate < v.dispatchDate) fail('The arrival date is before the dispatch date');
  return v;
}
// POST /veg/transports { companyId, vendorId?, lrNo, vehicleNo?, dispatchDate?, arrivalDate?, freight?, other?, trays?, notes }
exports.createTransport = async (req, res) => {
  const b = req.body, company = await party404(b.companyId, 'transport', 'the transport company'), vendor = b.vendorId ? await party404(b.vendorId, 'supplier', 'a vendor') : null;
  const v = readTransport(b);
  const t = await VegTransport.create({ ...v, no: (await S.nextVegNo('transport')).no, companyId: company.id, vendorId: vendor ? vendor.id : '', status: v.arrivalDate ? 'arrived' : 'dispatched', createdBy: req.user.username });
  res.locals.audit = { entityId: t.id, next: { no: t.no, company: company.name, ...v } };
  res.status(201).json(await transportView(t.toObject()));
};
// GET /veg/transports/:id
exports.getTransport = async (req, res) => res.json(await transportView(await transport404(req.params.id)));
// PUT /veg/transports/:id: details and notes; once the goods are received, changing the charges needs an approver.
exports.updateTransport = async (req, res) => {
  const t = await transport404(req.params.id), b = req.body, v = readTransport(b, true);
  if (t.status === 'cancelled') fail('This consignment was cancelled');
  if (b.vendorId !== undefined) v.vendorId = b.vendorId ? (await party404(b.vendorId, 'supplier', 'a vendor')).id : '';
  if (t.status === 'received' && (v.freightPaise !== undefined && v.freightPaise !== t.freightPaise || v.otherPaise !== undefined && v.otherPaise !== t.otherPaise || v.coolyPaise !== undefined && v.coolyPaise !== (t.coolyPaise || 0) || v.postagePaise !== undefined && v.postagePaise !== (t.postagePaise || 0) + (t.cottonBoxPaise || 0)) && !has(req, 'vegapprove'))
    fail('The goods are received: only an approver can change the charges', 403);
  if (v.arrivalDate && t.status === 'dispatched') v.status = 'arrived';
  await VegTransport.updateOne({ id: t.id }, { $set: v });
  res.locals.audit = { previous: Object.fromEntries(Object.keys(v).map(k => [k, t[k]])), next: v };
  res.json(await transportView({ ...t, ...v }));
};
// POST /veg/transports/:id/cancel { reason }: a consignment entered by mistake, before its goods are confirmed into stock.
exports.cancelTransport = async (req, res) => {
  const t = await transport404(req.params.id), reason = reasonOf(req.body.reason);
  if (t.status === 'received') fail('Its Patti is confirmed. Cancel the Patti first', 409);
  if (await VegPayment.exists({ transportId: t.id, status: 'posted' })) fail('Money was paid for this consignment. Reverse that payment first', 409);
  const done = await VegTransport.findOneAndUpdate({ id: t.id, status: { $nin: ['received', 'cancelled'] } }, { $set: { status: 'cancelled', cancelReason: reason, cancelledBy: req.user.username } }, { new: true }).lean();
  if (!done) fail('This consignment changed just now', 409);
  await VegPatti.updateMany({ transportId: t.id, status: 'draft' }, { $set: { transportId: '' } });
  res.locals.audit = { previous: { status: t.status }, next: { status: 'cancelled' }, reason };
  res.json(await transportView(done));
};

// ---------------- Pattis

// The lines and charges sent from the form, checked. Existing lines keep their id (and inspection) when sent back with it.
async function readPattiBody(b, was, user = '') {
  const raw = Array.isArray(b.lines) ? b.lines.slice(0, 100) : [];
  const items = new Map((await VegItem.find({ id: { $in: raw.map(l => String(l && l.itemId || '')) } }).lean()).map(i => [i.id, i]));
  const old = new Map(((was && was.lines) || []).map(l => [l.lineId, l]));
  const lines = raw.map((l, i) => {
    const item = items.get(String(l.itemId || '')) || fail(`Line ${i + 1}: choose the vegetable`);
    const prev = old.get(l.lineId), ins = l.inspection || (prev && prev.inspection) || {};
    const status = ['pending', 'passed', 'partial', 'rejected'].includes(ins.status) ? ins.status : 'pending';
    const receivedMilli = qty(l.received, `the weight received on line ${i + 1}`, { zero: true });
    let rejectedMilli = qty(l.rejected, `the rejected weight on line ${i + 1}`, { zero: true });
    // The inspection and the rejected weight agree: passed rejects nothing, rejected rejects everything, partly needs a weight; a rejection needs a reason.
    if (status === 'passed') rejectedMilli = 0;
    if (status === 'rejected') rejectedMilli = receivedMilli;
    if (status === 'partial' && !(rejectedMilli > 0)) fail(`Line ${i + 1}: enter the weight rejected`);
    if ((status === 'partial' || status === 'rejected') && text(ins.reason, 200).length < 3) fail(`Line ${i + 1}: give the reason for the rejection`);
    const same = prev && prev.inspection && prev.inspection.status === status && prev.rejectedMilli === rejectedMilli;
    const by = status === 'pending' ? '' : same ? prev.inspection.by : user, at = status === 'pending' ? '' : same ? prev.inspection.at : stamp();
    return { lineId: prev ? prev.lineId : lineIdOf(), itemId: item.id, itemName: item.name + (item.variety ? ' · ' + item.variety : ''), variety: item.variety || '',
      grade: text(l.grade, 20) || 'A',
      billedMilli: qty(l.billed, `the vendor's weight on line ${i + 1}`, { zero: true }), receivedMilli, rejectedMilli, ratePaise: money(l.rate, `the rate on line ${i + 1}`, { zero: true }),
      trays: count(l.trays, `trays on line ${i + 1}`),
      inspection: { status, condition: text(ins.condition, 80), reason: text(ins.reason, 200), by, at } };
  });
  const charges = (Array.isArray(b.charges) ? b.charges.slice(0, 20) : []).filter(c => c && (c.amount !== '' && c.amount != null)).map((c, i) => ({
    label: text(c.label, 60) || 'Charge ' + (i + 1), type: ['our_expense', 'vendor_expense', 'commission'].includes(c.type) ? c.type : fail(`Charge ${i + 1}: choose who bears it`),
    amountPaise: money(c.amount, `charge ${i + 1}`, { zero: true }), transportId: text(c.transportId, 40) }));
  return { lines, charges, traysIn: count(b.traysIn, 'trays received'), traysBack: count(b.traysBack, 'trays sent back'), note: text(b.note, 300) };
}
const figuresOf = (p, settings) => V.pattiFigures(p, { amountOn: p.status === 'draft' ? settings.pattiAmountOn : p.amountOn });

// The arrivals entered at the counter whose billed lines a Patti made from sales pays for (through its sold lines' batches).
async function arrivalsOf(p) {
  if (p.source !== 'sales' || !p.saleRefs || !p.saleRefs.length) return [];
  const moves = await VegMove.find({ id: { $in: p.saleRefs.map(r => r.moveId) } }).select('batchId').lean();
  const batches = await VegBatch.find({ id: { $in: [...new Set(moves.map(m => m.batchId))] }, arrivalId: { $ne: '' } }).select('arrivalId').lean();
  return (await VegArrival.find({ id: { $in: [...new Set(batches.map(b => b.arrivalId))] }, entryStatus: { $ne: '' } }).select('id no date').sort({ date: 1 }).lean()).map(a => ({ id: a.id, no: a.no, date: a.date }));
}
async function pattiView(p, settings) {
  settings = settings || await S.vegSettings();
  if (p.source === 'sales') p = { ...p, lines: await require('./vegFarmerPattiController').withLoadCaps(p) };   // the bags and boxes the loads brought, for the Edit Patti limits
  const f = p.status === 'draft' || !p.figures ? figuresOf(p, settings) : p.figures;
  const [vendor, transport, batches, payments] = await Promise.all([VegParty.findOne({ id: p.vendorId }).select('id name partyNo phone place').lean(),
    p.transportId ? VegTransport.findOne({ id: p.transportId }).lean() : null,
    p.status === 'draft' ? [] : VegBatch.find({ pattiId: p.id }).sort({ seq: 1 }).lean(),
    VegPayment.find({ pattiId: p.id }).sort({ _id: 1 }).lean()]);
  const settle = A.pattiSettlement({ ...p, figures: f }, payments);
  const lineFig = new Map(f.lines.map(l => [l.lineId, l]));
  const local = new Map((await VegItem.find({ id: { $in: [...new Set(p.lines.map(l => l.itemId))] } }).select('id localName').lean()).map(i => [i.id, i.localName || '']));   // the Tamil name, for the printed Patti
  return { ...strip(p), figures: f, lines: linesOf(p).map(l => ({ ...l, localName: local.get(l.itemId) || '', ...pick(lineFig.get(l.lineId)) })), vendor: vendor && strip(vendor), transport: transport && strip(transport),
    batches: batches.map(b => ({ id: b.id, batchNo: b.batchNo, itemName: b.itemName, grade: b.grade, inMilli: b.inMilli, availableMilli: b.availableMilli, costPaise: b.costPaise, unitCostPaise: V.unitCost(b), status: b.status, source: b.source })),
    payments: payments.map(strip), ...settle, advance: await A.advanceAtPatti(p), arrivals: await arrivalsOf(p), ...(await splitsOf(p)),
    pendingInspection: p.lines.filter(l => l.inspection.status === 'pending').length,
    // The shop's heading for the Patti printed for the farmer.
    shop: await S.shopHeading(settings) };
}
// Split Patti: the Patti this one was split from (splitFrom) and the other farmers' Pattis split from this one (splits, deleted ones left out).
async function splitsOf(p) {
  if (p.source !== 'sales') return {};
  const [from, kids] = await Promise.all([p.splitOf ? VegPatti.findOne({ id: p.splitOf }).select('id pattiNo vendorId status').lean() : null, VegPatti.find({ splitOf: p.id, status: 'confirmed' }).sort({ _id: 1 }).select('id pattiNo vendorId date figures lines').lean()]);
  const names = new Map((await VegParty.find({ id: { $in: [...new Set([...(from ? [from.vendorId] : []), ...kids.map(k => k.vendorId)])] } }).select('id name partyNo').lean()).map(x => [x.id, x.name]));
  return { splitFrom: from ? { id: from.id, pattiNo: from.pattiNo, vendorName: names.get(from.vendorId) || '', status: from.status } : null,
    splits: kids.map(k => ({ id: k.id, pattiNo: k.pattiNo, date: k.date, vendorId: k.vendorId, vendorName: names.get(k.vendorId) || '', netPayablePaise: (k.figures || {}).netPayablePaise || 0,
      lines: k.lines.map(l => ({ splitLineId: l.splitLineId, itemName: l.itemName, receivedMilli: l.receivedMilli, ratePaise: l.ratePaise, boxes: l.boxes || 0, bags: l.trays || 0 })) })) };
}
// A Patti made by Patti rate fixing before its boxes went in Boxes: the day's boxes were saved in the Bags field (rate fixing has no bags), so they are shown as boxes.
const linesOf = p => (p.saleDate ? p.lines.map(l => (l.trays && !l.boxes ? { ...l, boxes: l.trays, trays: 0 } : l)) : p.lines);
const pick = l => (l ? { shortageMilli: l.shortageMilli, acceptedMilli: l.acceptedMilli, payableMilli: l.payableMilli, amountPaise: l.amountPaise, costPaise: l.costPaise } : {});

// GET /veg/pattis?from&to&status&vendorId&q
exports.listPattis = async (req, res) => {
  const { from, to } = rangeOf(req.query, 31), f = { $or: [{ date: { $gte: from, $lte: to } }, { status: 'draft' }] };
  if (req.query.status) f.status = String(req.query.status);
  if (req.query.vendorId) f.vendorId = String(req.query.vendorId);
  const settings = await S.vegSettings(), list = await VegPatti.find(f).sort({ date: -1, _id: -1 }).limit(500).lean();
  const pays = await VegPayment.find({ pattiId: { $in: list.map(p => p.id) } }).select('pattiId amountPaise status').lean();
  const names = new Map((await VegParty.find({ id: { $in: [...new Set(list.map(p => p.vendorId))] } }).select('id name').lean()).map(p => [p.id, p.name]));
  const q = text(req.query.q).toLowerCase();
  const rows = list.map(p => { const fg = p.status === 'draft' || !p.figures ? figuresOf(p, settings) : p.figures;
    return { id: p.id, pattiNo: p.pattiNo, date: p.date, status: p.status, source: p.source || '', wasteOf: !!p.wasteOf, vendorId: p.vendorId, vendor: names.get(p.vendorId) || '', items: p.lines.map(l => l.itemName).join(', '),
      bags: linesOf(p).reduce((t, l) => t + (l.trays || 0), 0), boxes: linesOf(p).reduce((t, l) => t + (l.boxes || 0), 0),
      receivedMilli: fg.receivedMilli, acceptedMilli: fg.acceptedMilli, rejectedMilli: fg.rejectedMilli, shortageMilli: fg.shortageMilli, goodsPaise: fg.goodsPaise, netPayablePaise: fg.netPayablePaise,
      pendingInspection: p.lines.filter(l => l.inspection.status === 'pending').length, ...A.pattiSettlement({ ...p, figures: fg }, pays) }; })
    .filter(p => (!req.query.payStatus || p.payStatus === req.query.payStatus) && (!q || (p.pattiNo + ' ' + p.vendor + ' ' + p.items).toLowerCase().includes(q)));
  res.json({ from, to, pattis: rows });
};

// POST /veg/pattis { date, vendorId, transportId?, lines, charges, traysIn, traysBack, note }: a draft.
exports.createPatti = async (req, res) => {
  const b = req.body, vendor = await party404(b.vendorId, 'supplier', 'the vendor');
  if (!vendor.active) fail('This vendor is inactive');
  const date = dateOf(b.date, 'The purchase date'), body = await readPattiBody(b, null, req.user.username);
  const transportId = b.transportId ? (await transport404(b.transportId)).id : '';
  const p = await VegPatti.create({ ...body, date, vendorId: vendor.id, transportId, pattiNo: (await S.nextVegNo('patti')).no, createdBy: req.user.username });
  res.locals.audit = { entityId: p.id, next: { pattiNo: p.pattiNo, vendor: vendor.name, lines: body.lines.length } };
  res.status(201).json(await pattiView(p.toObject()));
};
// GET /veg/pattis/:id
exports.getPatti = async (req, res) => res.json(await pattiView(await patti404(req.params.id)));
// PUT /veg/pattis/:id: a draft is edited freely (lines, charges, trays, vendor, transport, date).
exports.updatePatti = async (req, res) => {
  const p = await patti404(req.params.id), b = req.body;
  if (p.status !== 'draft') fail('Only a draft Patti can be edited. A confirmed one is corrected by an approver.', 409);
  const set = await readPattiBody({ lines: p.lines.map(l => ({ ...l, billed: l.billedMilli / 1000, received: l.receivedMilli / 1000, rejected: l.rejectedMilli / 1000, rate: l.ratePaise / 100 })), charges: p.charges.map(c => ({ ...c, amount: c.amountPaise / 100 })), traysIn: p.traysIn, traysBack: p.traysBack, note: p.note, ...b }, p, req.user.username);
  if (b.date !== undefined) set.date = dateOf(b.date, 'The purchase date');
  if (b.vendorId !== undefined) set.vendorId = (await party404(b.vendorId, 'supplier', 'the vendor')).id;
  if (b.transportId !== undefined) set.transportId = b.transportId ? (await transport404(b.transportId)).id : '';
  const done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'draft' }, { $set: set }, { new: true }).lean();
  if (!done) fail('This Patti was confirmed just now', 409);
  res.locals.audit = { next: { lines: set.lines.length, charges: set.charges.length } };
  res.json(await pattiView(done));
};

// POST /veg/pattis/:id/inspect { lines: [{ lineId, status, condition?, reason?, rejected? }] }: quality inspection of a draft's lines.
// Rejected weight never becomes stock (unless an approver lets it in later); a rejection needs a reason.
exports.inspectPatti = async (req, res) => {
  const p = await patti404(req.params.id);
  if (p.status !== 'draft') fail('This Patti is already confirmed', 409);
  const by = new Map((Array.isArray(req.body.lines) ? req.body.lines : []).map(l => [l.lineId, l])), at = stamp();
  const lines = p.lines.map(l => {
    const x = by.get(l.lineId);
    if (!x) return l;
    const status = ['passed', 'partial', 'rejected', 'pending'].includes(x.status) ? x.status : fail('Choose passed, partly rejected or rejected');
    let rejected = x.rejected !== undefined ? qty(x.rejected, 'the rejected weight', { zero: true }) : l.rejectedMilli;
    if (status === 'rejected') rejected = l.receivedMilli;
    if (status === 'passed') rejected = 0;
    if (rejected > l.receivedMilli) fail(`${l.itemName}: rejected is more than received`);
    if (status === 'partial' && !(rejected > 0)) fail(`${l.itemName}: enter the weight rejected`);
    const reason = text(x.reason, 200);
    if ((status === 'partial' || status === 'rejected') && reason.length < 3) fail(`${l.itemName}: give the reason for the rejection`);
    return { ...l, rejectedMilli: rejected, inspection: { status, condition: text(x.condition, 80), reason, by: status === 'pending' ? '' : req.user.username, at: status === 'pending' ? '' : at } };
  });
  const done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'draft' }, { $set: { lines } }, { new: true }).lean();
  if (!done) fail('This Patti was confirmed just now', 409);
  res.locals.audit = { next: { lines: [...by.keys()].length }, entityId: p.id };
  res.json(await pattiView(done));
};

// POST /veg/pattis/:id/confirm: the accepted weight of each line becomes a batch of stock at its share of the landed cost; the vendor is owed
// the net payable; the trays received are entered; the consignment is marked received. Claimed in one atomic step (draft → confirmed), so a
// double tap confirms once; if anything after that fails, what was made is undone and the Patti goes back to draft.
exports.confirmPatti = async (req, res) => {
  const p = await patti404(req.params.id), settings = await S.vegSettings();
  const { vendor, f, made } = await confirmDraft(p, settings, req.user);
  res.locals.audit = { entityId: p.id, next: { pattiNo: p.pattiNo, vendor: vendor.name, goodsPaise: f.goodsPaise, netPayablePaise: f.netPayablePaise, landedCostPaise: f.landedCostPaise, acceptedMilli: f.acceptedMilli, batches: made.map(b => b.batchNo) } };
  res.json(await pattiView(await patti404(p.id), settings));
};
// Confirms a draft Patti into stock (see above). Answers { vendor, f: its figures, made: the batches }.
async function confirmDraft(p, settings, user) {
  if (p.status !== 'draft') fail('This Patti is already ' + p.status, 409);
  const f = V.pattiFigures(p, { amountOn: settings.pattiAmountOn }), errors = V.pattiProblems(p, f);
  if (settings.requireInspection && p.lines.some(l => l.inspection.status === 'pending')) errors.push('Inspect every line first (Quality)');
  if (p.lines.some(l => !(l.ratePaise > 0) && l.receivedMilli - l.rejectedMilli > 0)) errors.push('Enter the purchase rate on every line: rates are never assumed');
  if (errors.length) fail(errors[0], 400, { errors });
  await S.assertDayOpen(p.date, user);
  const vendor = await party404(p.vendorId, 'supplier', 'the vendor'), by = user.username;
  const claimed = await VegPatti.findOneAndUpdate({ id: p.id, status: 'draft', updatedAt: p.updatedAt }, { $set: { status: 'confirmed', amountOn: settings.pattiAmountOn, figures: stripFig(f), confirmedBy: by, confirmedAt: stamp() } }, { new: true }).lean();
  if (!claimed) fail('This Patti changed just now. Open it again.', 409);
  const made = [], ref = { kind: 'patti', id: p.id, no: p.pattiNo };
  try {
    const items = new Map((await VegItem.find({ id: { $in: p.lines.map(l => l.itemId) } }).lean()).map(i => [i.id, i]));
    const lines = [];
    for (const l of f.lines) {
      let batchId = '';
      if (l.acceptedMilli > 0) {
        const b = await S.newBatch({ item: items.get(l.itemId) || { id: l.itemId, name: l.itemName }, grade: l.grade, date: p.date, source: 'purchase', pattiId: p.id, lineId: l.lineId, vendorId: p.vendorId,
          location: settings.locations[0] || 'Main', inMilli: l.acceptedMilli, costPaise: l.costPaise, moveType: 'purchase', ref, by });
        made.push(b); batchId = b.id;
      }
      lines.push({ ...p.lines.find(x => x.lineId === l.lineId), batchId });
    }
    if (p.traysIn) await S.postTray({ type: 'from_vendor', partyId: p.vendorId, qty: p.traysIn, date: p.date, ref, note: 'With ' + p.pattiNo, by });
    if (p.traysBack) await S.postTray({ type: 'to_vendor', partyId: p.vendorId, qty: p.traysBack, date: p.date, ref, note: 'Sent back with ' + p.pattiNo, by });
    if (p.transportId) await VegTransport.updateOne({ id: p.transportId }, { $set: { status: 'received', pattiId: p.id, ...(p.date ? {} : {}) } });
    await VegPatti.updateOne({ id: p.id }, { $set: { lines } });
  } catch (e) {
    for (const b of made) { for (const m of await VegMove.find({ batchId: b.id, reversedBy: '' }).lean()) await S.reverseMove(m.id, { reason: 'Confirm failed', by, override: true }); await VegBatch.updateOne({ id: b.id }, { $set: { status: 'cancelled' } }); }
    await S.reverseTraysOf(p.id, { reason: 'Confirm failed', by });
    await VegPatti.updateOne({ id: p.id }, { $set: { status: 'draft', figures: null, confirmedBy: '', confirmedAt: '' } });
    throw e;
  }
  return { vendor, f, made };
}
const stripFig = f => ({ ...f, lines: f.lines.map(l => ({ lineId: l.lineId, itemId: l.itemId, itemName: l.itemName, grade: l.grade, billedMilli: l.billedMilli, receivedMilli: l.receivedMilli, rejectedMilli: l.rejectedMilli || 0,
  shortageMilli: l.shortageMilli, acceptedMilli: l.acceptedMilli, payableMilli: l.payableMilli, ratePaise: l.ratePaise, amountPaise: l.amountPaise, costPaise: l.costPaise })) });

// POST /veg/pattis/:id/cancel { reason }: a draft (by its makers), or a confirmed Patti (an approver) while none of its stock has moved
// and nothing was paid or returned against it. The purchase is reversed, never deleted.
// POST /veg/pattis/:id/restore { reason }: a cancelled Patti is brought back: a draft goes back to draft (to be edited and confirmed); a Patti made from sales is confirmed again with its sales
// (refused if one is in another Patti now). A Patti that was confirmed into stock had its stock taken back when it was cancelled, so it is made again instead.
exports.restorePatti = async (req, res) => {
  const p = await patti404(req.params.id), reason = reasonOf(req.body.reason), by = req.user.username;
  if (p.status !== 'cancelled') fail('Only a cancelled Patti is brought back', 409);
  let done;
  if (p.source === 'sales') done = await require('./vegFarmerPattiController').restoreSalesPatti(req, p, reason, by);
  else if (!p.confirmedAt) {
    done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'cancelled' }, { $set: { status: 'draft', cancelReason: '', cancelledBy: '', cancelledAt: '' },
      $push: { history: { at: new Date().toISOString(), by, reason: 'Brought back: ' + reason, changes: [{ field: 'status', from: 'cancelled', to: 'draft' }] } } }, { new: true }).lean();
    if (!done) fail('This Patti changed just now', 409);
  } else fail('This Patti was confirmed into stock and its stock was taken back when it was cancelled. Make a new Patti with the right date (and delete this one if it is not needed).', 409);
  res.locals.audit = { entityId: p.id, previous: { status: 'cancelled' }, next: { pattiNo: p.pattiNo, status: done.status }, reason };
  res.json(await pattiView(done));
};

// DELETE /veg/pattis/:id?reason: a cancelled Patti is deleted for good (it holds nothing now). Refused when any payment or return was ever linked to it: it is kept for the record.
exports.removePatti = async (req, res) => {
  const p = await patti404(req.params.id), reason = reasonOf(req.query.reason || (req.body || {}).reason);
  if (p.status !== 'cancelled') fail('Only a cancelled Patti is deleted. Cancel it first.', 409);
  if (await VegPayment.exists({ pattiId: p.id }) || await VegReturn.exists({ pattiId: p.id })) fail('Money was linked to this Patti (even if reversed), so it is kept for the record.', 409);
  await VegPatti.deleteOne({ id: p.id, status: 'cancelled' });
  res.locals.audit = { entityId: p.id, previous: { pattiNo: p.pattiNo, status: 'cancelled', cancelledBy: p.cancelledBy, cancelReason: p.cancelReason }, reason };
  res.json({ ok: true, pattiNo: p.pattiNo });
};

exports.cancelPatti = async (req, res) => {
  const p = await patti404(req.params.id), reason = reasonOf(req.body.reason), by = req.user.username;
  if (p.status === 'cancelled') fail('This Patti is already cancelled', 409);
  if (p.source === 'sales') { await require('./vegFarmerPattiController').cancelSalesPatti(req, p, reason, by); res.locals.audit = { previous: { status: p.status }, next: { status: 'cancelled' }, reason }; return res.json(await pattiView(await patti404(p.id))); }
  if (p.status === 'confirmed') {
    if (!has(req, 'vegapprove')) fail('Only an approver can cancel a confirmed Patti', 403);
    const batches = await VegBatch.find({ pattiId: p.id, status: 'open' }).lean();
    if (batches.some(b => b.availableMilli !== b.inMilli) || await VegMove.exists({ batchId: { $in: batches.map(b => b.id) }, type: { $nin: ['purchase', 'reversal'] }, reversedBy: '' }))
      fail('Some of this Patti\'s stock has been sold, moved or written off. Undo those first.', 409);
    if (await VegPayment.exists({ pattiId: p.id, status: 'posted' })) fail('Money was paid against this Patti. Reverse that payment first.', 409);
    if (await VegReturn.exists({ pattiId: p.id, status: 'posted' })) fail('Goods were returned against this Patti. Cancel that return first.', 409);
    await S.assertDayOpen(p.date, req.user);
    const done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'confirmed' }, { $set: { status: 'cancelled', cancelReason: reason, cancelledBy: by, cancelledAt: stamp() } }, { new: true }).lean();
    if (!done) fail('This Patti changed just now', 409);
    await undoStock(p, batches, 'Patti cancelled: ' + reason, by);
  } else {
    const done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'draft' }, { $set: { status: 'cancelled', cancelReason: reason, cancelledBy: by, cancelledAt: stamp() } }, { new: true }).lean();
    if (!done) fail('This Patti changed just now', 409);
  }
  res.locals.audit = { previous: { status: p.status }, next: { status: 'cancelled' }, reason };
  res.json(await pattiView(await patti404(p.id)));
};

// Takes a cancelled Patti's stock and trays back out (its batches), and frees its consignment.
async function undoStock(p, batches, why, by) {
  for (const b of batches) {
    for (const m of await VegMove.find({ batchId: b.id, type: 'purchase', reversedBy: '' }).lean()) await S.reverseMove(m.id, { reason: why, by });
    await VegBatch.updateOne({ id: b.id }, { $set: { status: 'cancelled' } });
  }
  await S.reverseTraysOf(p.id, { reason: why, by });
  if (p.transportId) await VegTransport.updateOne({ id: p.transportId, pattiId: p.id }, { $set: { status: 'arrived', pattiId: '' } });
}

// POST /veg/pattis/:id/correct { lines: [{ lineId, rate }], charges?, reason }: an approver corrects a confirmed Patti's rates (and charges),
// with a reason. What the vendor is owed and the cost of its batches follow; earlier sales keep their prices. Every change is kept.
exports.correctPatti = async (req, res) => {
  const p = await patti404(req.params.id), reason = require('../services/vegInput').editReasonOf(req.body.reason);
  if (p.status !== 'confirmed') fail('Only a confirmed Patti is corrected this way; edit a draft directly', 409);
  const rates = new Map((Array.isArray(req.body.lines) ? req.body.lines : []).map(l => [l.lineId, money(l.rate, 'the rate', { zero: true })]));
  const changes = [];
  const lines = p.lines.map(l => {
    if (!rates.has(l.lineId) || rates.get(l.lineId) === l.ratePaise) return l;
    changes.push({ field: `${l.itemName} rate`, from: String(l.ratePaise), to: String(rates.get(l.lineId)) });
    return { ...l, ratePaise: rates.get(l.lineId) };
  });
  let charges = p.charges;
  if (req.body.charges !== undefined) {
    charges = (await readPattiBody({ lines: [], charges: req.body.charges })).charges;
    if (JSON.stringify(charges) !== JSON.stringify(p.charges)) changes.push({ field: 'charges', from: p.charges.map(c => `${c.label} ${c.amountPaise}`).join('; '), to: charges.map(c => `${c.label} ${c.amountPaise}`).join('; ') });
  }
  if (!changes.length) fail('Nothing has changed');
  const f = V.pattiFigures({ lines, charges }, { amountOn: p.amountOn }), errors = V.pattiProblems({ lines, charges }, f);
  if (errors.length) fail(errors[0]);
  const done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'confirmed', updatedAt: p.updatedAt }, { $set: { lines, charges, figures: stripFig(f) }, $push: { history: { at: stamp(), by: req.user.username, reason, changes } } }, { new: true }).lean();
  if (!done) fail('This Patti changed just now. Open it again.', 409);
  for (const l of f.lines) { const line = lines.find(x => x.lineId === l.lineId); if (line && line.batchId) await VegBatch.updateOne({ id: line.batchId }, { $set: { costPaise: l.costPaise } }); }
  res.locals.audit = { reason, previous: { netPayablePaise: p.figures.netPayablePaise, landedCostPaise: p.figures.landedCostPaise }, next: { netPayablePaise: f.netPayablePaise, landedCostPaise: f.landedCostPaise, changes } };
  res.json(await pattiView(done));
};

// POST /veg/pattis/:id/approve-rejected { lineId, qty, reason }: an approver lets some rejected weight into stock as its own batch (grade
// 'Rejected'), at no cost (it was not paid for). Without this, rejected produce never becomes saleable stock.
exports.approveRejected = async (req, res) => {
  const p = await patti404(req.params.id), reason = reasonOf(req.body.reason), settings = await S.vegSettings();
  if (p.status !== 'confirmed') fail('Confirm the Patti first', 409);
  const l = p.lines.find(x => x.lineId === req.body.lineId) || fail('Choose a line of this Patti');
  const q = qty(req.body.qty, 'the weight to let in'), left = l.rejectedMilli - (l.rejectApprovedMilli || 0);
  if (q > left) fail(`Only ${V.qtyText(left)} kg of this line was rejected and not yet let in`);
  const claimed = await VegPatti.findOneAndUpdate({ id: p.id, lines: { $elemMatch: { lineId: l.lineId, rejectApprovedMilli: l.rejectApprovedMilli || 0 } } }, { $inc: { 'lines.$.rejectApprovedMilli': q } }, { new: true }).lean();
  if (!claimed) fail('This line changed just now', 409);
  const item = await VegItem.findOne({ id: l.itemId }).lean();
  const b = await S.newBatch({ item: item || { id: l.itemId, name: l.itemName }, grade: 'Rejected', date: today(), source: 'rejected_approved', pattiId: p.id, lineId: l.lineId, vendorId: p.vendorId,
    location: settings.locations[0] || 'Main', inMilli: q, costPaise: 0, moveType: 'purchase', ref: { kind: 'patti', id: p.id, no: p.pattiNo }, by: req.user.username });
  await VegPatti.updateOne({ id: p.id, 'lines.lineId': l.lineId }, { $set: { 'lines.$.rejectBatchId': b.id }, $push: { history: { at: stamp(), by: req.user.username, reason, changes: [{ field: `${l.itemName} rejected let in`, from: '0', to: V.qtyText(q) + ' kg' }] } } });
  res.locals.audit = { reason, next: { line: l.itemName, qty: V.qtyText(q), batchNo: b.batchNo } };
  res.json(await pattiView(await patti404(p.id)));
};

// GET /veg/quality?from&to&vendorId&itemId&status: the inspection history, line by line, and the pending inspections.
exports.quality = async (req, res) => {
  const { from, to } = rangeOf(req.query, 31), f = { status: { $ne: 'cancelled' }, $or: [{ date: { $gte: from, $lte: to } }, { status: 'draft' }] };
  if (req.query.vendorId) f.vendorId = String(req.query.vendorId);
  const pattis = await VegPatti.find(f).sort({ date: -1, _id: -1 }).limit(1000).lean();
  const names = new Map((await VegParty.find({ id: { $in: [...new Set(pattis.map(p => p.vendorId))] } }).select('id name').lean()).map(p => [p.id, p.name]));
  let rows = pattis.flatMap(p => p.lines.map(l => ({ pattiId: p.id, pattiNo: p.pattiNo, pattiStatus: p.status, date: p.date, vendorId: p.vendorId, vendor: names.get(p.vendorId) || '', lineId: l.lineId, itemId: l.itemId, itemName: l.itemName, grade: l.grade,
    receivedMilli: l.receivedMilli, rejectedMilli: l.rejectedMilli, acceptedMilli: l.receivedMilli - l.rejectedMilli, shortageMilli: Math.max(0, (l.billedMilli || l.receivedMilli) - l.receivedMilli),
    rejectApprovedMilli: l.rejectApprovedMilli || 0, status: l.inspection.status, condition: l.inspection.condition, reason: l.inspection.reason, by: l.inspection.by, at: l.inspection.at })));
  if (req.query.itemId) rows = rows.filter(r => r.itemId === req.query.itemId);
  if (req.query.status) rows = rows.filter(r => r.status === req.query.status);
  // Rejection rate by vendor and vegetable.
  const by = new Map();
  for (const r of rows.filter(r => r.pattiStatus === 'confirmed')) {
    const k = r.vendorId + '|' + r.itemId, x = by.get(k) || { vendor: r.vendor, itemName: r.itemName, receivedMilli: 0, rejectedMilli: 0, shortageMilli: 0, lines: 0 };
    x.receivedMilli += r.receivedMilli; x.rejectedMilli += r.rejectedMilli; x.shortageMilli += r.shortageMilli; x.lines++; by.set(k, x);
  }
  res.json({ from, to, rows, pending: rows.filter(r => r.status === 'pending' && r.pattiStatus === 'draft'),
    summary: [...by.values()].map(x => ({ ...x, rejectedPct: x.receivedMilli ? Math.round(x.rejectedMilli * 1000 / x.receivedMilli) / 10 : 0 })).sort((a, b) => b.rejectedPct - a.rejectedPct) });
};

Object.assign(exports, { readPattiBody, confirmDraft, undoStock, pattiView, stripFig });
