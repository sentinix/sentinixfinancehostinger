// Vegetables wholesale: load invoices: before the arrival, the paper of a load: each farmer, the vegetable and the boxes ("11+1" kept as written, counted
// as 12), with the total boxes. No stock or money moves: it is a record to check the load and the arrival entry against.
'use strict';
const { VegLoadInvoice, VegParty, VegItem, VegArrival, VegExpense, VegInvoice, VegPayment } = require('../models');
const { nextVegNo } = require('../services/vegStore');
const { text, strip, has, qty, dateOf, reasonOf, editReasonOf, rangeOf, lineIdOf, money, dayEdit } = require('../services/vegInput');
const { assertDate } = require('../services/pastDate');
const { fail } = require('../utils/http');

const stamp = () => new Date().toISOString();
// "11+1" → 12; "64 + 1" → 65; "3" → 3. Whole boxes only.
// Bags the same way ("4+1" → 5). A line has boxes, bags or both.
function countOf(v, n, what) {
  const t = String(v == null ? '' : v).trim().replace(/\s+/g, '');
  if (!t) return { text: '', count: 0 };
  if (!/^\d{1,5}(\+\d{1,5})*$/.test(t)) fail(`Line ${n}: enter the ${what} as a number, or numbers added like 11+1`);
  return { text: t, count: t.split('+').reduce((s, x) => s + Number(x), 0) };
}
function boxesOf(r, n) {
  const bx = countOf(r.boxes, n, 'boxes'), bg = countOf(r.bags, n, 'bags'), kgT = String(r.kg == null ? '' : r.kg).trim(), kgMilli = kgT ? qty(kgT, `the kg on line ${n}`, { zero: true }) : 0;
  if (bx.count + bg.count <= 0 && !(kgMilli > 0)) fail(`Line ${n}: enter the boxes, the bags or the kg`);
  return { boxesText: bx.text, boxes: bx.count, bagsText: bg.text, bags: bg.count, kgMilli };   // no selling price: the load invoice does not carry one
}
async function readLines(raw) {
  const rows = (Array.isArray(raw) ? raw : []).filter(r => r && (r.vendorId || r.itemId || String(r.boxes || '').trim() || String(r.bags || '').trim() || String(r.kg || '').trim()));
  if (!rows.length) fail('Add at least one farmer with the vegetable and boxes');
  if (rows.length > 300) fail('At most 300 lines in one load invoice');
  const [vendors, items] = await Promise.all([VegParty.find({ id: { $in: rows.map(r => String(r.vendorId || '')) }, kind: 'supplier' }).select('id active').lean(), VegItem.find({ id: { $in: rows.map(r => String(r.itemId || '')) } }).select('id name variety').lean()]);
  const vm = new Map(vendors.map(v => [v.id, v])), im = new Map(items.map(i => [i.id, i]));
  return rows.map((r, k) => {
    const n = k + 1;
    if (!vm.has(String(r.vendorId || ''))) fail(`Line ${n}: choose the farmer`);
    const it = im.get(String(r.itemId || '')) || fail(`Line ${n}: choose the vegetable`);
    return { lineId: text(r.lineId, 20) || lineIdOf(), vendorId: String(r.vendorId), itemId: it.id, itemName: it.name + (it.variety ? ' · ' + it.variety : ''), grade: text(r.grade, 20), boxSize: r.boxSize === 'big' ? 'big' : '', packType: text(r.packType, 20), ...boxesOf(r, n), remarks: text(r.remarks, 100) };
  });
}
const total = lines => lines.reduce((s, l) => s + l.boxes, 0), totalBags = lines => lines.reduce((s, l) => s + (l.bags || 0), 0), totalKg = lines => lines.reduce((s, l) => s + (l.kgMilli || 0), 0);
// A line's boxes (as written), bags and selling price in the history: "3", "3 + 2 bags", "4+1 bags SP 320".
const qtyWord = l => [l.boxesText, l.bagsText ? `${l.bagsText} bags` : '', l.kgMilli ? `${l.kgMilli / 1000} kg` : ''].filter(Boolean).join(' + ') + (l.spPaise ? ` SP ${l.spPaise / 100}` : ''), boxWord = l => qtyWord(l) + (l.bagsText || l.kgMilli ? '' : ' boxes');
async function view(x) {
  const ps = new Map((await VegParty.find({ id: { $in: [...new Set(x.lines.map(l => l.vendorId))] } }).select('id name shopNo').lean()).map(p => [p.id, p]));
  return { ...strip(x), lines: x.lines.map(l => { const p = ps.get(l.vendorId) || {}; return { ...l, farmer: p.name || '', farmerCode: p.shopNo || '' }; }) };
}
const changesOf = (a, b) => {
  const out = [], key = l => l.lineId, before = new Map(a.lines.map(l => [key(l), l]));
  if (a.date !== b.date) out.push(`Date ${a.date} → ${b.date}`);
  if ((a.loadNo || '') !== (b.loadNo || '')) out.push(`Load no. ${a.loadNo || '–'} → ${b.loadNo || '–'}`);
  if ((a.vehicle || '') !== (b.vehicle || '')) out.push(`Vehicle ${a.vehicle || '–'} → ${b.vehicle || '–'}`);
  if ((a.rentPaise || 0) !== (b.rentPaise || 0)) out.push(`Vehicle rent ₹${(a.rentPaise || 0) / 100} → ₹${(b.rentPaise || 0) / 100}`);
  for (const l of b.lines) { const o = before.get(key(l)); if (!o) out.push(`Added ${l.itemName} ${boxWord(l)}`); else if (o.vendorId !== l.vendorId || o.itemId !== l.itemId || o.boxesText !== l.boxesText || (o.bagsText || '') !== (l.bagsText || '') || (o.kgMilli || 0) !== (l.kgMilli || 0) || (o.spPaise || 0) !== (l.spPaise || 0) || (o.grade || '') !== (l.grade || '')) out.push(`${o.itemName}${o.grade ? ' ' + o.grade : ''} ${qtyWord(o)} → ${l.itemName}${l.grade ? ' ' + l.grade : ''} ${qtyWord(l)}${o.vendorId !== l.vendorId ? ' (farmer changed)' : ''}`); }
  for (const o of a.lines) if (!b.lines.some(l => key(l) === key(o))) out.push(`Removed ${o.itemName} ${boxWord(o)}`);
  if (a.totalBoxes !== b.totalBoxes) out.push(`Total boxes ${a.totalBoxes} → ${b.totalBoxes}`);
  if ((a.totalBags || 0) !== (b.totalBags || 0)) out.push(`Total bags ${a.totalBags || 0} → ${b.totalBags || 0}`);
  return out;
};
const one = async id => VegLoadInvoice.findOne({ id: String(id) }).lean() || fail('No such load invoice', 404);

// GET /veg/load-invoices?from&to&status&q: newest first, with the total boxes.
exports.list = async (req, res) => {
  const { from, to } = rangeOf(req.query, 7), f = { date: { $gte: from, $lte: to } };
  f.status = req.query.status === 'cancelled' ? 'cancelled' : 'posted';
  const rows = await Promise.all((await VegLoadInvoice.find(f).sort({ date: -1, _id: -1 }).limit(500).lean()).map(view));
  // The vehicle rent of each load (set, paid, due), shown on the list.
  const paidBy = await paidByLoad(rows.map(r => r.id));
  for (const r of rows) r.rent = { rentPaise: r.rentPaise || 0, paidPaise: paidBy.get(r.id) || 0, duePaise: Math.max(0, (r.rentPaise || 0) - (paidBy.get(r.id) || 0)) };
  addGroups(rows, o => ({ rent: o.rent.rentPaise, paid: o.rent.paidPaise })); for (const r of rows) { if (r.group) r.rent.group = r.group; if (r.trip) r.rent.trip = r.trip; r.rent.own = !!r.rentOwn; }
  const q = text(req.query.q).toLowerCase();
  const shown = q ? rows.filter(x => [x.no, x.loadNo, x.vehicle, ...x.lines.flatMap(l => [l.farmer, l.farmerCode, l.itemName])].join(' ').toLowerCase().includes(q)) : rows;
  res.json({ from, to, rows: shown, totals: { invoices: shown.length, boxes: shown.reduce((s, x) => s + x.totalBoxes, 0), bags: shown.reduce((s, x) => s + (x.totalBags || 0), 0), kgMilli: shown.reduce((s, x) => s + (x.totalKgMilli || 0), 0) } });
};
// Selling from load stock (settings.loadStock): what each line has left. A line is loaded with boxes, bags and/or kg; each is counted on its own.
const leftOf = l => ({ boxes: Math.max(0, (l.boxes || 0) - (l.openedBoxes || 0) - (l.soldBoxes || 0)), bags: Math.max(0, (l.bags || 0) - (l.openedBags || 0) - (l.soldBags || 0)), looseMilli: Math.max(0, (l.looseMilli || 0) - (l.soldLooseMilli || 0)), kgMilli: require('../services/vegLoadStock').kgLeftOf(l) });   // a box or bag line's kg follows its boxes and bags left
const hasLeft = x => x.boxes > 0 || x.bags > 0 || x.looseMilli > 0 || (x.kgMilli !== null && x.kgMilli > 0);
exports.leftOf = leftOf;
// The closing stock's kg for the boxes and bags still left: all of it while none are sold since; otherwise shared out per box or bag weighed.
const closingNow = (l, left) => {
  const n = (l.closingBoxes || 0) + (l.closingBags || 0), now = (left.boxes || 0) + (left.bags || 0);
  return l.closingMilli > 0 && n > 0 && now > 0 ? (now >= n ? l.closingMilli : Math.round(l.closingMilli * now / n)) : 0;
};
exports.closingNow = closingNow;
// Arrivals entered without picking their load line took from it all the same: counted as sold from the line (services/vegLoadUnlinked), read only.
async function withUnlinked(loads) {
  const takes = await require('../services/vegLoadUnlinked').unlinkedTakes(loads);
  for (const x of loads) for (const l of x.lines) { const t = takes.get(x.id + '|' + l.lineId); if (!t) continue;
    l.stored = { soldBoxes: l.soldBoxes || 0, soldBags: l.soldBags || 0, soldMilli: l.soldMilli || 0 };   // as in the database (a guarded update matches these)
    l.soldBoxes = (l.soldBoxes || 0) + t.boxes; l.soldBags = (l.soldBags || 0) + t.bags; if (l.kgMilli > 0) l.soldMilli = (l.soldMilli || 0) + t.kgMilli; l.viaArrival = t; }
  return loads;
}
exports.withUnlinked = withUnlinked;
// GET /veg/load-stock?from&to&all=1&q: every load line as stock: farmer, vegetable, load, loaded / sold / left (boxes, bags, kg), its age in days.
// Lines with nothing left are left out unless all=1. Without dates: every load with stock left (any date), so yesterday's leftovers show too.
exports.stock = async (req, res) => {
  const t = require('../utils/dates').today(), dated = req.query.from || req.query.to, { from, to } = rangeOf(req.query, 7);
  const f = { status: 'posted', ...(dated ? { date: { $gte: from, $lte: to } } : {}) };
  if (req.query.vendorId) f['lines.vendorId'] = String(req.query.vendorId);
  const loads = await VegLoadInvoice.find(f).sort({ date: 1, _id: 1 }).limit(dated ? 2000 : 500).lean();
  // ?arrival=id (editing an Arrival entry): what that arrival took counts as left again, so its own lines can be kept or changed.
  const own = req.query.arrival ? await VegArrival.findOne({ id: String(req.query.arrival), status: { $ne: 'cancelled' } }).select('lines').lean() : null;
  for (const al of own ? own.lines.filter(x => x.loadId && x.loadCount > 0) : []) { const ld = loads.find(x => x.id === al.loadId), l = ld && ld.lines.find(y => y.lineId === al.loadLineId); const k = { box: 'soldBoxes', bag: 'soldBags', kg: 'soldMilli', loose: 'soldLooseMilli' }[al.loadUnit]; if (l && k) l[k] = (l[k] || 0) - al.loadCount; }
  await withUnlinked(loads);   // arrivals entered without their load line: counted as sold from it, so the line is not offered for Wastage
  const parties = new Map((await VegParty.find({ id: { $in: [...new Set(loads.flatMap(x => x.lines.map(l => l.vendorId)))] } }).select('id name shopNo').lean()).map(p => [p.id, p]));
  const q = text(req.query.q).toLowerCase(), all = req.query.all === '1', wasteDays = Number((await require('../services/vegStore').vegSettings()).wastageDays) || 3;
  const rows = loads.flatMap(x => x.lines.map(l => {
    const v = parties.get(l.vendorId) || {}, left = leftOf(l);
    return { loadId: x.id, no: x.no, loadNo: x.loadNo || '', date: x.date, ageDays: Math.max(0, require('../utils/dates').diffDays(x.date, t)), old: x.date < t, lineId: l.lineId, vendorId: l.vendorId, farmer: v.name || '', farmerCode: v.shopNo || '',
      itemId: l.itemId, itemName: l.itemName, grade: l.grade || '', boxes: l.boxes || 0, bags: l.bags || 0, kgMilli: l.kgMilli || 0, soldBoxes: l.soldBoxes || 0, soldBags: l.soldBags || 0, soldMilli: l.soldMilli || 0,
      openedBags: l.openedBags || 0, openedBoxes: l.openedBoxes || 0, looseMilli: l.looseMilli || 0, soldLooseMilli: l.soldLooseMilli || 0, leftLooseMilli: left.looseMilli,
      wastedBoxes: l.wastedBoxes || 0, wastedBags: l.wastedBags || 0, wastedMilli: l.wastedMilli || 0, wastedLooseMilli: l.wastedLooseMilli || 0, wastedPackMilli: l.wastedPackMilli || 0,
      closingMilli: l.closingMilli || 0, closingBoxes: l.closingBoxes || 0, closingBags: l.closingBags || 0, closingDate: l.closingDate || '', closingNowMilli: closingNow(l, left),
      leftBoxes: left.boxes, leftBags: left.bags, leftMilli: left.kgMilli, hasLeft: hasLeft(left), paid: !!l.leftPattiId, ...(l.viaArrival ? { viaArrival: l.viaArrival } : {}), due: hasLeft(left) && Math.max(0, require('../utils/dates').diffDays(x.date, t)) >= wasteDays, unit: (l.boxes || 0) > 0 ? 'box' : (l.bags || 0) > 0 ? 'bag' : 'kg' };
  })).filter(r => (!req.query.vendorId || r.vendorId === String(req.query.vendorId)) && (all || r.hasLeft) && (!q || [r.no, r.loadNo, r.farmer, r.farmerCode, r.itemName].join(' ').toLowerCase().includes(q)));
  const sum = k => rows.reduce((s, r) => s + (r[k] || 0), 0);
  res.json({ on: !!(await require('../services/vegStore').vegSettings()).loadStock, from: dated ? from : '', to: dated ? to : '', today: t, rows, totals: { lines: rows.length, boxes: sum('boxes'), bags: sum('bags'), kgMilli: sum('kgMilli'), leftBoxes: sum('leftBoxes'), leftBags: sum('leftBags'), leftMilli: sum('leftMilli'), oldLines: rows.filter(r => r.old && r.hasLeft).length, dueLines: rows.filter(r => r.due).length }, wastageDays: wasteDays });
};
// POST /veg/load-invoices/:id/lines/:lineId/open-bag { kg, bags? (1) }: bags opened (split) to sell by the kg; their weight, weighed now, becomes loose kg.
// POST /veg/load-invoices/:id/lines/:lineId/open-box { kg, boxes? (1) }: the same for boxes (a 39 kg box: 30 kg to one buyer, 9 kg to another).
const openPack = unit => async (req, res) => {
  const box = unit === 'box', b = req.body || {}, raw = box ? b.boxes : b.bags, n = raw === undefined || String(raw).trim() === '' ? 1 : Number(raw), word = box ? 'boxes' : 'bags';
  if (!Number.isInteger(n) || n < 1 || n > 100) fail(`Open 1 to 100 ${word} at a time`);
  const milli = qty(b.kg, `the kg of the opened ${box ? 'box' : 'bag'}(s)`);
  if (!(milli > 0)) fail(`Weigh the opened ${box ? 'box' : 'bag'}(s) and enter the kg`);
  const x = await require('../services/vegLoadStock').openPacks({ loadId: req.params.id, lineId: req.params.lineId, n, milli, by: req.user.username, unit });
  const l = x.lines.find(y => y.lineId === req.params.lineId);
  res.locals.audit = { entityId: x.id, next: { no: x.no, item: l && l.itemName, [box ? 'boxesOpened' : 'bagsOpened']: n, kg: milli / 1000 } };
  res.json({ ok: true, line: l && { ...l, left: leftOf(l) } });
};
exports.openBag = openPack('bag');
exports.openBox = openPack('box');
// PUT /veg/load-invoices/:id/lines/:lineId/opened { unit: 'bag' | 'box', count, kg, reason }: corrects what was opened of the line in all (a wrong count or weight).
exports.editOpened = async (req, res) => {
  const b = req.body || {}, unit = b.unit === 'box' ? 'box' : 'bag', n = Number(String(b.count == null ? '' : b.count).trim() || NaN), word = unit === 'box' ? 'boxes' : 'bags';
  if (!Number.isInteger(n) || n < 0 || n > 1000) fail(`Enter the ${word} opened in all (0 to undo the opening)`);
  const milli = String(b.kg == null ? '' : b.kg).trim() === '' ? 0 : qty(b.kg, `the kg of the opened ${word}`, { zero: true });
  const reason = require('../services/vegInput').reasonOf(b.reason);
  const x = await require('../services/vegLoadStock').editOpened({ loadId: req.params.id, lineId: req.params.lineId, n, milli, by: req.user.username, reason, unit });
  const l = x.lines.find(y => y.lineId === req.params.lineId);
  res.locals.audit = { entityId: x.id, next: { no: x.no, item: l && l.itemName, [unit === 'box' ? 'boxesOpened' : 'bagsOpened']: n, looseKg: l ? (l.looseMilli || 0) / 1000 : 0, reason } };
  res.json({ ok: true, line: l && { ...l, left: leftOf(l) } });
};
// POST /veg/load-stock/wastage { lines: [{ loadId, lineId, kg }], note? }: the Vegetable admin moves what is left of load lines (unsold, kept too long) to Wastage:
// every box, bag, kg and loose kg left, each line in one guarded step, with a Wastage entry (reason unsold) that can be reversed from the Wastage page.
// Winding up the sale: boxes or bags left need their total kg (kg), weighed now, so the farmer's Patti is made on the whole kg. The Super Admin and the
// Vegetable Head (change like the Super Admin) may leave the kg out (and the note): the boxes and bags are written off without their kg.
exports.toWastage = async (req, res) => {
  const b = req.body || {}, want = (Array.isArray(b.lines) ? b.lines : []).filter(x => x && x.loadId && x.lineId), by = req.user.username, note = text(b.note, 200), done = [];
  if (!want.length) fail('Choose the load lines to move to wastage');
  const S = require('../services/vegStore'), date = require('../utils/dates').today(), kgOptional = require('../services/pastDate').superFor(req.user, 'veg');
  const packKg = (w, l, ld, packs) => {
    const m = qty(w.kg, `the total kg of the ${packs} of ${l.itemName} left (load ${ld.no})`, { zero: true });
    return m > 0 || kgOptional ? m || 0 : fail(`${l.itemName} of load ${ld.no}: enter the total kg of the ${packs} left, so the Patti has the whole kg`, 400, { code: 'kg_needed', loadId: ld.id, lineId: l.lineId });
  };
  // Every line's kg is checked first, so a missing one moves nothing.
  for (const w of want) {
    const ld = await VegLoadInvoice.findOne({ id: String(w.loadId), status: 'posted' }).lean(), l = ld && ld.lines.find(x => x.lineId === String(w.lineId));
    if (!l) continue;
    const seen = JSON.parse(JSON.stringify(l)); await withUnlinked([{ ...ld, lines: [seen] }]);
    const left = leftOf(seen), packs = [left.boxes ? left.boxes + ' box(es)' : '', left.bags ? left.bags + ' bag(s)' : ''].filter(Boolean).join(' and ');
    if (packs) packKg(w, l, ld, packs);
  }
  for (const w of want) {
    const ld = await VegLoadInvoice.findOne({ id: String(w.loadId), status: 'posted' }).lean(), l = ld && ld.lines.find(x => x.lineId === String(w.lineId));
    if (!l) continue;
    const seen = JSON.parse(JSON.stringify(l)); await withUnlinked([{ ...ld, lines: [seen] }]);   // an arrival entered without this load line took from it: not written off
    const left = leftOf(seen), kgLeft = left.kgMilli || 0;
    if (!hasLeft(left)) continue;
    const packs = [left.boxes ? left.boxes + ' box(es)' : '', left.bags ? left.bags + ' bag(s)' : ''].filter(Boolean).join(' and ');
    const packMilli = packs ? packKg(w, l, ld, packs) : 0;
    const at = v => (v ? v : { $in: [0, null] });
    const r = await VegLoadInvoice.updateOne({ id: ld.id, lines: { $elemMatch: { lineId: l.lineId, soldBoxes: at(l.soldBoxes || 0), soldBags: at(l.soldBags || 0), soldMilli: at(l.soldMilli || 0), soldLooseMilli: at(l.soldLooseMilli || 0), openedBags: at(l.openedBags || 0), openedBoxes: at(l.openedBoxes || 0) } } },
      { $inc: { 'lines.$[l].soldBoxes': left.boxes, 'lines.$[l].soldBags': left.bags, 'lines.$[l].soldMilli': kgLeft, 'lines.$[l].soldLooseMilli': left.looseMilli,
        'lines.$[l].wastedBoxes': left.boxes, 'lines.$[l].wastedBags': left.bags, 'lines.$[l].wastedMilli': kgLeft, 'lines.$[l].wastedLooseMilli': left.looseMilli, 'lines.$[l].wastedPackMilli': packMilli } }, { arrayFilters: [{ 'l.lineId': l.lineId }] });
    if (!r.matchedCount) fail(`${l.itemName} of load ${ld.no} was sold or changed just now. Look again.`, 409);
    const { no } = await S.nextVegNo('wastage');
    const what = [left.boxes ? left.boxes + ' box(es)' : '', left.bags ? left.bags + ' bag(s)' : '', packMilli ? `(${packMilli / 1000} kg)` : '', kgLeft ? kgLeft / 1000 + ' kg' : '', left.looseMilli ? left.looseMilli / 1000 + ' kg loose' : ''].filter(Boolean).join(', ');
    const rec = (await require('../models').VegWastage.create({ no, date, batchId: '', batchNo: ld.no, itemId: l.itemId, itemName: l.itemName, qtyMilli: kgLeft + left.looseMilli + packMilli, boxes: left.boxes, bags: left.bags, looseMilli: left.looseMilli, packMilli,
      vendorId: l.vendorId, loadId: ld.id, loadLineId: l.lineId, costPaise: 0, reason: 'unsold', note: (`Load ${ld.no} of ${ld.date.split('-').reverse().join('/')}: ${what}` + (note ? ' · ' + note : '')).slice(0, 200), source: { kind: 'load', id: ld.id, no: ld.no }, by })).toObject();
    await VegLoadInvoice.updateOne({ id: ld.id }, { $push: { history: { at: new Date().toISOString(), by, kind: 'wastage', reason: note, changes: [`${l.itemName}: ${what} moved to wastage (${no})`] } } });
    done.push({ no, itemName: l.itemName, loadNo: ld.no, what, qtyMilli: kgLeft + left.looseMilli + packMilli });
  }
  res.locals.audit = { next: { moved: done.map(d => `${d.loadNo} ${d.itemName}: ${d.what} (${d.no})`) }, reason: note };
  res.json({ moved: done });
};
// POST /veg/load-stock/closing { lines: [{ loadId, lineId, kg }] }: winding up the day's sale without wastage: the boxes and bags left are weighed and their total kg
// kept as closing stock. Nothing is written off: they stay in Load stock and are sold the next day; the farmer's Patti takes their kg (load leftover).
// A line entered again (the next evening) gets the new kg; kg 0 clears it.
exports.closingStock = async (req, res) => {
  const b = req.body || {}, want = (Array.isArray(b.lines) ? b.lines : []).filter(x => x && x.loadId && x.lineId), by = req.user.username, date = require('../utils/dates').today(), done = [];
  if (!want.length) fail('Choose the load lines for the closing stock');
  const plan = [];
  for (const w of want) {   // every line checked first, so a wrong one saves nothing
    const ld = await VegLoadInvoice.findOne({ id: String(w.loadId), status: 'posted' }).lean(), l = ld && ld.lines.find(x => x.lineId === String(w.lineId));
    if (!l) fail('That load line was not found (deleted?). Look again.', 404);
    if (l.leftPattiId) continue;   // paid to the farmer on a Patti already (its kg is on that Patti): still in stock to sell, no closing kg needed
    const seen = JSON.parse(JSON.stringify(l)); await withUnlinked([{ ...ld, lines: [seen] }]);
    const left = leftOf(seen), packs = [left.boxes ? left.boxes + ' box(es)' : '', left.bags ? left.bags + ' bag(s)' : ''].filter(Boolean).join(' and ');
    if (!packs) fail(`${l.itemName} of load ${ld.no} has no boxes or bags left`, 409, { code: 'nothing_left' });
    const m = qty(w.kg, `the total kg of the ${packs} of ${l.itemName} left (load ${ld.no})`, { zero: true });
    if (!(m > 0) && !(l.closingMilli > 0)) fail(`${l.itemName} of load ${ld.no}: enter the total kg of the ${packs} left`, 400, { code: 'kg_needed', loadId: ld.id, lineId: l.lineId });
    plan.push({ ld, l, left, packs, m });
  }
  for (const { ld, l, left, packs, m } of plan) {
    const set = m > 0 ? { closingMilli: m, closingBoxes: left.boxes, closingBags: left.bags, closingDate: date, closingBy: by } : { closingMilli: 0, closingBoxes: 0, closingBags: 0, closingDate: '', closingBy: '' };
    const what = m > 0 ? `${packs} = ${m / 1000} kg kept as closing stock` : 'closing stock cleared';
    await VegLoadInvoice.updateOne({ id: ld.id }, { $set: Object.fromEntries(Object.entries(set).map(([k, v]) => [`lines.$[l].${k}`, v])), $push: { history: { at: new Date().toISOString(), by, kind: 'closing_stock', reason: '', changes: [`${l.itemName}: ${what}`] } } }, { arrayFilters: [{ 'l.lineId': l.lineId }] });
    done.push({ loadNo: ld.no, itemName: l.itemName, what, closingMilli: m });
  }
  res.locals.audit = { next: { closingStock: done.map(d => `${d.loadNo} ${d.itemName}: ${d.what}`) } };
  res.json({ saved: done });
};
// Puts back load stock written off (the Wastage page's Reverse): what the entry took is left again on its load line.
exports.canUnWaste = async w => {
  const ld = await VegLoadInvoice.findOne({ id: w.loadId }).lean(), l = ld && ld.lines.find(x => x.lineId === w.loadLineId);
  if (l && l.leftPattiId) fail('This leftover is paid to the farmer on a Patti: delete that Patti first to put the stock back', 409);
};
exports.unWaste = async w => {
  await VegLoadInvoice.updateOne({ id: w.loadId }, { $inc: { 'lines.$[l].soldBoxes': -(w.boxes || 0), 'lines.$[l].soldBags': -(w.bags || 0), 'lines.$[l].soldMilli': -((w.qtyMilli || 0) - (w.looseMilli || 0) - (w.packMilli || 0)), 'lines.$[l].soldLooseMilli': -(w.looseMilli || 0),
    'lines.$[l].wastedBoxes': -(w.boxes || 0), 'lines.$[l].wastedBags': -(w.bags || 0), 'lines.$[l].wastedMilli': -((w.qtyMilli || 0) - (w.looseMilli || 0) - (w.packMilli || 0)), 'lines.$[l].wastedLooseMilli': -(w.looseMilli || 0), 'lines.$[l].wastedPackMilli': -(w.packMilli || 0) } }, { arrayFilters: [{ 'l.lineId': w.loadLineId }] });
};
// Selling from load stock: a load invoice is changed or deleted on its own day only (one dated tomorrow, until then); the Super Admin always.
async function assertLoadDay(req, x) {
  const s = await require('../services/vegStore').vegSettings();
  if (s.loadStock && !require('../services/pastDate').superFor(req.user, 'veg') && x.date < require('../utils/dates').today()) fail(`Load invoice ${x.no} is of ${x.date.split('-').reverse().join('/')}: it can be changed only on its own day (its stock is being sold). Ask the Super Admin.`, 403, { code: 'load_day_over' });
}
// GET /veg/load-invoices/:id
exports.get = async (req, res) => { const x = await one(req.params.id); res.json({ ...(await view(x)), rent: await rentOf(x, today()) }); };

// ---- Vehicle rent paid from the retail cash sales
// The rent of a load: what is set, what is paid (posted Vehicle rent expenses of this load), what is due, and the retail cash sales of the day
// (cash received on Retail bills and CASH BILLs that day, less what was already taken out of them for rents) that can pay it.
const today = () => require('../utils/dates').today();
// What is paid of each load's rent: posted Vehicle rent expenses of the load, and its share of a payment made for a vehicle's loads together.
async function paidByLoad(ids) {
  const paid = new Map(), set = new Set(ids);
  for (const e of ids.length ? await VegExpense.find({ $or: [{ loadInvoiceId: { $in: ids } }, { 'rentLoads.loadInvoiceId': { $in: ids } }], status: 'posted' }).select('loadInvoiceId amountPaise rentLoads').lean() : []) {
    if (set.has(e.loadInvoiceId)) paid.set(e.loadInvoiceId, (paid.get(e.loadInvoiceId) || 0) + e.amountPaise);
    for (const l of e.rentLoads || []) if (set.has(l.loadInvoiceId)) paid.set(l.loadInvoiceId, (paid.get(l.loadInvoiceId) || 0) + l.amountPaise);
  }
  return paid;
}
exports.paidByLoad = paidByLoad;
// Loads of the same trip (same day, same load no., same vehicle, e.g. one lorry's load written on two sheets for different vegetables) share ONE rent: it is kept on the first of them
// (the lowest number), the others carry none, so it is counted once. group: who shares it, the group's rent, paid and due.
const normV = v => String(v || '').trim().toUpperCase().replace(/\s+/g, ' ');
const sameTrip = (a, b) => !!(a.loadNo && normV(a.vehicle)) && a.date === b.date && a.loadNo === b.loadNo && normV(a.vehicle) === normV(b.vehicle);   // the same lorry trip
const shares = (a, b) => sameTrip(a, b) && !a.rentOwn && !b.rentOwn;   // and both of them share the trip's one rent
const byNo = (a, b) => String(a.no).localeCompare(String(b.no), 'en', { numeric: true });
function addGroups(rows, own) {   // own(r) → { rent, paid } of that load alone
  for (const r of rows) {
    const trip = rows.filter(o => sameTrip(r, o)).sort(byNo);
    if (trip.length > 1) r.trip = { nos: trip.map(o => o.no), shareNos: trip.filter(o => o.id === r.id || !o.rentOwn).map(o => o.no) };
    if (r.rentOwn) continue;
    const m = rows.filter(o => shares(r, o)).sort(byNo);
    if (m.length < 2) continue;
    const rent = m.reduce((s, o) => s + own(o).rent, 0), paid = m.reduce((s, o) => s + own(o).paid, 0);
    r.group = { nos: m.map(o => o.no), rentOn: m[0].no === r.no ? '' : m[0].no, rentPaise: rent, paidPaise: paid, duePaise: Math.max(0, rent - paid) };
  }
}
async function retailCash(date) {
  const cash = await VegParty.findOne({ kind: 'customer', shopNo: 'CASH' }).select('id').lean();
  const bills = await VegInvoice.find({ status: 'posted', date, $or: [{ retailBill: true }, { note: /^Retail bill/ }, ...(cash ? [{ customerId: cash.id }] : [])] }).select('id').lean();
  const [pays, used] = await Promise.all([bills.length ? VegPayment.find({ invoiceId: { $in: bills.map(b => b.id) }, kind: 'in', status: 'posted', mode: 'cash', date }).select('amountPaise').lean() : [],
    VegExpense.find({ fromRetailCash: true, status: 'posted', date }).select('amountPaise').lean()]);
  const receivedPaise = pays.reduce((s, p) => s + p.amountPaise, 0), usedPaise = used.reduce((s, e) => s + e.amountPaise, 0);
  return { date, receivedPaise, usedPaise, availablePaise: Math.max(0, receivedPaise - usedPaise) };
}
async function rentOf(x, date) {
  const paid = (await VegExpense.find({ $or: [{ loadInvoiceId: x.id }, { 'rentLoads.loadInvoiceId': x.id }], status: 'posted' }).sort({ date: 1, _id: 1 }).lean()).map(e => ({ ...e, shareFor: e.loadInvoiceId === x.id ? e.amountPaise : ((e.rentLoads || []).find(l => l.loadInvoiceId === x.id) || {}).amountPaise || 0 })), paidPaise = paid.reduce((s, e) => s + e.shareFor, 0);
  const ps = new Map((await VegParty.find({ id: { $in: [...new Set((x.lines || []).map(l => l.vendorId))] } }).select('id name shopNo').lean()).map(p => [p.id, p]));
  return { rentPaise: x.rentPaise || 0, byLine: !!x.rentByLine, lines: (x.lines || []).map(l => ({ lineId: l.lineId, vendorId: l.vendorId, farmer: (ps.get(l.vendorId) || {}).name || '', farmerCode: (ps.get(l.vendorId) || {}).shopNo || '', itemName: l.itemName, grade: l.grade || '', boxes: l.boxes || 0, bags: l.bags || 0, rentPaise: x.rentByLine ? l.rentPaise || 0 : 0 })), paidPaise, duePaise: Math.max(0, (x.rentPaise || 0) - paidPaise), payments: paid.map(e => ({ id: e.id, no: e.no, date: e.date, amountPaise: e.shareFor, fromRetailCash: !!e.fromRetailCash, by: e.by })), retailCash: await retailCash(date) };
}
// GET /veg/load-invoices/:id/rent?date=
exports.rent = async (req, res) => res.json(await rentOf(await one(req.params.id), dateOf(req.query.date || today())));
// GET /veg/vehicle-rent?from&to&date: the loads of the dates with their rent, what is paid and what is due, and the retail cash sales of a day that can pay them (the Vehicle rent page).
exports.vehicleRent = async (req, res) => {
  const { from, to } = rangeOf(req.query, 14), date = dateOf(req.query.date || today());
  const loads = await VegLoadInvoice.find({ date: { $gte: from, $lte: to }, status: 'posted' }).sort({ date: -1, _id: -1 }).limit(500).lean();
  const paid = await paidByLoad(loads.map(l => l.id));
  const rows = loads.map(l => ({ id: l.id, no: l.no, loadNo: l.loadNo || '', date: l.date, vehicle: l.vehicle || '', boxes: l.totalBoxes, rentOwn: !!l.rentOwn, rentPaise: l.rentPaise || 0, paidPaise: paid.get(l.id) || 0, duePaise: Math.max(0, (l.rentPaise || 0) - (paid.get(l.id) || 0)) }));
  addGroups(rows, o => ({ rent: o.rentPaise, paid: o.paidPaise }));
  // The loads of one vehicle together: their rent, paid and due (the Pay vehicle rent list pays a vehicle's loads in one payment).
  const norm = v => String(v || '').trim().toUpperCase().replace(/\s+/g, ' '), vm = new Map();
  for (const r of rows) { const k = norm(r.vehicle); if (!k) continue; const v = vm.get(k) || { vehicle: r.vehicle, loads: 0, rentPaise: 0, paidPaise: 0, duePaise: 0 }; v.loads++; v.rentPaise += r.rentPaise; v.paidPaise += r.paidPaise; v.duePaise += r.duePaise; vm.set(k, v); }
  res.json({ from, to, date, retailCash: await retailCash(date), vehicles: [...vm.values()].sort((a, b) => b.duePaise - a.duePaise), rows, totals: { rentPaise: rows.reduce((s, r) => s + r.rentPaise, 0), paidPaise: rows.reduce((s, r) => s + r.paidPaise, 0), duePaise: rows.reduce((s, r) => s + r.duePaise, 0) } });
};
// POST /veg/vehicle-rent/pay { vehicle, amount?, mode?, fromRetailCash?, date?, note? }: the rent due on all the loads of one vehicle, paid in one payment (cash, UPI, bank or other).
// One expense (Vehicle rent) for the whole amount, shared over the loads oldest first, so each load shows what of its rent is paid.
exports.payVehicleRent = async (req, res) => {
  const b = req.body || {}, norm = v => String(v || '').trim().toUpperCase().replace(/\s+/g, ' '), vehicle = norm(b.vehicle), date = dateOf(b.date || today());
  if (!vehicle) fail('Choose the vehicle');
  const mode = ['cash', 'upi', 'bank', 'other'].includes(b.mode) ? b.mode : 'cash', fromRetailCash = mode === 'cash' && b.fromRetailCash !== false && b.fromRetailCash !== 'false';
  await assertDate(req.user, 'veg', date, 'Vehicle rent');
  const loads = (await VegLoadInvoice.find({ status: 'posted', rentPaise: { $gt: 0 } }).sort({ date: 1, _id: 1 }).limit(2000).lean()).filter(l => norm(l.vehicle) === vehicle);
  const paid = await paidByLoad(loads.map(l => l.id)), due = loads.map(l => ({ l, due: Math.max(0, (l.rentPaise || 0) - (paid.get(l.id) || 0)) })).filter(x => x.due > 0), totalDue = due.reduce((s, x) => s + x.due, 0), cash = await retailCash(date);
  if (!(totalDue > 0)) fail('No rent is due for this vehicle', 409);
  const amountPaise = b.amount === undefined || b.amount === '' ? Math.min(totalDue, fromRetailCash ? cash.availablePaise : totalDue) : money(b.amount, 'the rent paid');
  if (!(amountPaise > 0)) fail(fromRetailCash ? `There is no retail cash left on ${date.split('-').reverse().join('/')} to pay the rent from` : 'Enter the rent paid', 409);
  if (amountPaise > totalDue) fail(`That is more than the rent due for this vehicle (₹${totalDue / 100})`, 409);
  if (fromRetailCash && amountPaise > cash.availablePaise) fail(`That is more than the retail cash sales left that day (₹${cash.availablePaise / 100})`, 409);
  let left = amountPaise; const shares = [];
  for (const x of due) { if (left <= 0) break; const take = Math.min(x.due, left); shares.push({ loadInvoiceId: x.l.id, amountPaise: take, no: x.l.no }); left -= take; }
  const e = await VegExpense.create({ no: (await nextVegNo('expense')).no, date, category: 'Vehicle rent', amountPaise, mode, payee: vehicle, loadInvoiceId: '', rentLoads: shares.map(({ loadInvoiceId, amountPaise: a }) => ({ loadInvoiceId, amountPaise: a })), fromRetailCash,
    note: (text(b.note, 120) || `Vehicle ${vehicle} · loads ${shares.map(s => s.no).join(', ')}`) + (fromRetailCash ? ' · from retail cash sales' : ''), by: req.user.username });
  res.locals.audit = { entityId: e.id, next: { no: e.no, vehicle, amountPaise, mode, date, loads: shares.map(s => s.no), fromRetailCash } };
  res.status(201).json({ no: e.no, amountPaise, loads: shares.map(s => ({ no: s.no, amountPaise: s.amountPaise })), duePaise: totalDue - amountPaise });
};
// POST /veg/load-invoices/:id/rent { rent } or { lines: [{ lineId, rent }] }: the vehicle rent of a load set on its own (from the Vehicle rent page), kept in its history.
// With lines, the rent is set for each vegetable of the load (some loads are rented per vegetable): the load's rent is their total, its own (not shared with the trip),
// and each farmer's Patti takes the rent of their own lines. { rent } goes back to one rent for the whole load.
exports.setRent = async (req, res) => {
  const x = await one(req.params.id), b = req.body || {};
  if (x.status !== 'posted') fail('This load invoice is deleted', 409);
  if (Array.isArray(b.lines)) return setLineRents(req, res, x, b.lines);
  const rentPaise = money(b.rent, 'the vehicle rent', { zero: true });
  // scope: 'load' (this load's own rent, paid on its own) or 'trip' (one rent shared by the loads of the same trip, kept on the first of them).
  const all = x.loadNo && normV(x.vehicle) ? (await VegLoadInvoice.find({ date: x.date, loadNo: x.loadNo, status: 'posted' }).lean()).filter(o => sameTrip(x, o)).sort(byNo) : [x];
  const scope = b.scope === 'load' || all.length < 2 ? 'load' : 'trip', paidMap = await paidByLoad(all.map(m => m.id)), paidOf = m => paidMap.get(m.id) || 0;
  const changes = new Map(), put = (m, fields, msg) => { changes.set(m.id, { ...(changes.get(m.id) || {}), fields: { ...((changes.get(m.id) || {}).fields || {}), ...fields }, msgs: [...((changes.get(m.id) || {}).msgs || []), msg] }); };
  const money2 = v => `₹${(v || 0) / 100}`;
  if (scope === 'load') {
    if (rentPaise < paidOf(x)) fail(`${money2(paidOf(x))} of the rent is already paid: the rent cannot be less than that`, 409);
    if (x.rentOwn && (x.rentPaise || 0) === rentPaise) fail('Nothing was changed');
    const shared = all.filter(m => !m.rentOwn).sort(byNo);
    if (!x.rentOwn && shared.length > 1 && shared[0].id === x.id && (x.rentPaise || 0) > 0) put(shared[1], { rentPaise: (shared[1].rentPaise || 0) + x.rentPaise }, `Vehicle rent ${money2(shared[1].rentPaise)} → ${money2((shared[1].rentPaise || 0) + x.rentPaise)} (the trip's shared rent moved here from ${x.no})`);
    if (x.rentByLine) put(x, { rentByLine: false, lines: x.lines.map(l => ({ ...l, rentPaise: 0 })) }, 'Vehicle rent for the whole load (not for each vegetable)');
    put(x, { rentOwn: true, rentPaise }, `Vehicle rent ${money2(x.rentPaise)} → ${money2(rentPaise)} (this load's own rent)`);
  } else {
    const shared = all.filter(m => m.id === x.id || !m.rentOwn).sort(byNo), lead = shared[0], paid = shared.reduce((t, m) => t + paidOf(m), 0), before = shared.reduce((t, m) => t + (m.rentPaise || 0), 0);
    if (rentPaise < paid) fail(`${money2(paid)} of the rent is already paid: the rent cannot be less than that`, 409);
    if (x.rentByLine) put(x, { rentByLine: false, lines: x.lines.map(l => ({ ...l, rentPaise: 0 })) }, 'Vehicle rent for the whole load (not for each vegetable)');
    if (!x.rentOwn && rentPaise === before && (lead.rentPaise || 0) === rentPaise) fail('Nothing was changed');
    for (const m of shared) { const next = m.id === lead.id ? rentPaise : 0; if ((m.rentPaise || 0) !== next || (m.id === x.id && m.rentOwn)) put(m, { rentPaise: next, ...(m.id === x.id ? { rentOwn: false } : {}) }, `Vehicle rent ${money2(m.rentPaise)} → ${money2(next)} (one rent for ${shared.map(o => o.no).join(' + ')}, kept on ${lead.no})`); }
  }
  for (const [id, c] of changes) await VegLoadInvoice.updateOne({ id, status: 'posted' }, { $set: c.fields, $push: { history: { at: stamp(), by: req.user.username, kind: 'changed', reason: '', changes: c.msgs } } });
  res.locals.audit = { entityId: x.id, previous: { rentPaise: x.rentPaise || 0 }, next: { no: x.no, rentPaise, scope, loads: all.map(m => m.no) } };
  res.json(await rentOf(await one(x.id), today()));
};
// The rent set for each vegetable (line) of a load: { lineId, rent } for each line (a line left out keeps none). The load's rent becomes their total and its own.
async function setLineRents(req, res, x, raw) {
  const want = new Map(raw.filter(r => r && r.lineId).map(r => [String(r.lineId), r])), money2 = v => `₹${(v || 0) / 100}`;
  for (const id of want.keys()) if (!x.lines.some(l => l.lineId === id)) fail('A vegetable of this load was not found (changed just now?). Open it again.', 409);
  const lines = x.lines.map((l, k) => ({ ...l, rentPaise: want.has(l.lineId) ? money(want.get(l.lineId).rent, `the rent of line ${k + 1} (${l.itemName})`, { zero: true }) : 0 }));
  const rentPaise = lines.reduce((s, l) => s + l.rentPaise, 0), paid = (await paidByLoad([x.id])).get(x.id) || 0;
  if (rentPaise < paid) fail(`${money2(paid)} of the rent is already paid: the rent cannot be less than that`, 409);
  const was = new Map(x.lines.map(l => [l.lineId, x.rentByLine ? l.rentPaise || 0 : null]));
  const changes = lines.filter(l => was.get(l.lineId) !== l.rentPaise).map(l => `Rent of ${l.itemName}: ${was.get(l.lineId) == null ? '–' : money2(was.get(l.lineId))} → ${money2(l.rentPaise)}`);
  if (!changes.length && x.rentOwn && (x.rentPaise || 0) === rentPaise) fail('Nothing was changed');
  if (!x.rentByLine) changes.unshift('Vehicle rent set for each vegetable');
  if ((x.rentPaise || 0) !== rentPaise) changes.push(`Vehicle rent ${money2(x.rentPaise)} → ${money2(rentPaise)}`);
  // The rent the trip shared, if held here, moves to the next load of the trip (as for a load's own rent).
  const trip = x.loadNo && normV(x.vehicle) ? (await VegLoadInvoice.find({ date: x.date, loadNo: x.loadNo, status: 'posted' }).lean()).filter(o => sameTrip(x, o)).sort(byNo) : [x];
  const shared = trip.filter(m => !m.rentOwn);
  if (!x.rentOwn && shared.length > 1 && shared[0].id === x.id && (x.rentPaise || 0) > 0) {
    const nx = shared[1];
    await VegLoadInvoice.updateOne({ id: nx.id, status: 'posted' }, { $set: { rentPaise: (nx.rentPaise || 0) + x.rentPaise }, $push: { history: { at: stamp(), by: req.user.username, kind: 'changed', reason: '', changes: [`Vehicle rent ${money2(nx.rentPaise)} → ${money2((nx.rentPaise || 0) + x.rentPaise)} (the trip's shared rent moved here from ${x.no})`] } } });
  }
  await VegLoadInvoice.updateOne({ id: x.id, status: 'posted' }, { $set: { lines, rentByLine: true, rentOwn: true, rentPaise }, $push: { history: { at: stamp(), by: req.user.username, kind: 'changed', reason: '', changes } } });
  res.locals.audit = { entityId: x.id, previous: { rentPaise: x.rentPaise || 0 }, next: { no: x.no, rentPaise, scope: 'line', lines: lines.map(l => `${l.itemName}: ${l.rentPaise / 100}`) } };
  res.json(await rentOf(await one(x.id), today()));
}
// POST /veg/load-invoices/:id/pay-rent { amount, mode?, fromRetailCash?, date?, note? }: rent paid to the vehicle in cash, UPI, bank or other (an expense, Vehicle rent, linked to the load).
// Paid in cash it can be taken out of the retail cash sales of the day (fromRetailCash, the default for cash). A load with no rent set takes the amount as its rent.
exports.payRent = async (req, res) => {
  const x = await one(req.params.id), b = req.body || {}, date = dateOf(b.date || today()), mode = ['cash', 'upi', 'bank', 'other'].includes(b.mode) ? b.mode : 'cash', fromRetailCash = mode === 'cash' && b.fromRetailCash !== false && b.fromRetailCash !== 'false';
  if (x.status !== 'posted') fail('This load invoice is deleted', 409);
  await assertDate(req.user, 'veg', date, 'Vehicle rent');
  const r = await rentOf(x, date);
  if (r.rentPaise > 0 && !(r.duePaise > 0)) fail('The rent of this load is paid in full', 409);
  const amountPaise = b.amount === undefined || b.amount === '' ? (r.duePaise > 0 ? Math.min(r.duePaise, fromRetailCash ? r.retailCash.availablePaise : r.duePaise) : 0) : money(b.amount, 'the rent paid');
  if (!(amountPaise > 0)) fail(fromRetailCash ? `There is no retail cash left on ${date.split('-').reverse().join('/')} to pay the rent from` : 'Enter the rent paid', 409);
  if (r.rentPaise > 0 && amountPaise > r.duePaise) fail(`That is more than the rent due (₹${r.duePaise / 100})`, 409);
  if (fromRetailCash && amountPaise > r.retailCash.availablePaise) fail(`That is more than the retail cash sales left that day (₹${r.retailCash.availablePaise / 100})`, 409);
  const e = await VegExpense.create({ no: (await nextVegNo('expense')).no, date, category: 'Vehicle rent', amountPaise, mode, payee: x.vehicle || '', loadInvoiceId: x.id, fromRetailCash,
    note: (text(b.note, 120) || `Load ${x.no}${x.loadNo ? ' (' + x.loadNo + ')' : ''}`) + (fromRetailCash ? ' · from retail cash sales' : ''), by: req.user.username });
  let fresh = x;
  if (!(r.rentPaise > 0)) {   // no rent was set: what is paid is the rent
    fresh = await VegLoadInvoice.findOneAndUpdate({ id: x.id }, { $set: { rentPaise: amountPaise }, $push: { history: { at: stamp(), by: req.user.username, kind: 'changed', reason: '', changes: [`Vehicle rent ₹0 → ₹${amountPaise / 100} (paid ${e.no})`] } } }, { new: true }).lean() || x;
  }
  res.locals.audit = { entityId: x.id, next: { no: x.no, rentPaid: e.no, amountPaise, mode, date, fromRetailCash } };
  res.status(201).json(await rentOf(fresh, date));
};
// POST /veg/load-invoices { date?, loadNo?, vehicle?, note?, lines: [{ vendorId, itemId, grade?, boxes: "11+1", remarks? }] }
exports.create = async (req, res) => {
  const b = req.body || {}, date = dateOf(b.date, 'The date', { ahead: 1 });   // the next day's load may be written the evening before
  await assertDate(req.user, 'veg', date, 'Load invoices');
  const lines = await readLines(b.lines), { no } = await nextVegNo('loadInvoice');
  const x = (await VegLoadInvoice.create({ no, date, loadNo: text(b.loadNo, 20), vehicle: text(b.vehicle, 40), rentPaise: money(b.rent, 'the vehicle rent', { zero: true }), note: text(b.note, 200), lines, totalBoxes: total(lines), totalBags: totalBags(lines), totalKgMilli: totalKg(lines), by: req.user.username,
    history: [{ at: stamp(), by: req.user.username, kind: 'created', reason: '', changes: [] }] })).toObject();
  res.locals.audit = { entityId: x.id, next: { no, date, loadNo: x.loadNo, lines: lines.length, totalBoxes: x.totalBoxes, totalBags: x.totalBags } };
  res.status(201).json(await view(x));
};
// Changed or deleted by whoever wrote it, or the Vegetable admin; an earlier day as for any entry (the Super Admin, or a past-date approval).
// PUT /veg/load-invoices/:id { date?, loadNo?, vehicle?, note?, lines, reason }
exports.update = async (req, res) => {
  const x = await one(req.params.id), b = req.body || {}, reason = editReasonOf(b.reason);
  if (x.status !== 'posted') fail('This load invoice is deleted', 409);
  await assertLoadDay(req, x);
  if (!has(req, 'vegapprove') && x.by !== req.user.username && !dayEdit(req, x.date)) fail('Only whoever wrote it or the Vegetable admin can change it', 403);
  const date = b.date ? dateOf(b.date, 'The date', { ahead: 1 }) : x.date;
  await assertDate(req.user, 'veg', x.date, 'Load invoices'); if (date !== x.date) await assertDate(req.user, 'veg', date, 'Load invoices');
  const lines = b.lines !== undefined ? await readLines(b.lines) : x.lines;
  // Boxes already sold on Retail bills stay with their line: the line cannot go, change farmer or vegetable, or drop below the boxes sold.
  for (const o of x.lines) {
    if (!(o.soldBoxes > 0) && !(o.soldMilli > 0) && !(o.soldBags > 0) && !(o.openedBags > 0) && !(o.openedBoxes > 0)) continue;
    const n = lines.find(l => l.lineId === o.lineId);
    if (!n) fail(`${o.itemName} of this load is sold on Retail bills: cancel those bills before removing the line`, 409, { code: 'load_sold' });
    if (o.soldMilli > 0 && n.kgMilli < o.soldMilli) fail(`${o.itemName} of this load has ${o.soldMilli / 1000} kg sold on Retail bills: the kg cannot go below that`, 409, { code: 'load_sold' });
    n.soldMilli = o.soldMilli || 0;
    // The vegetable of a line already sold: only the Super Admin (or the Vegetable Head), and what was made from the line (its sales, arrivals, stock, bills,
    // returns and wastage) changes to the new vegetable with it (moveItem below); refused while any of it is in a Patti.
    if (n.itemId !== o.itemId && !require('../services/pastDate').superFor(req.user, 'veg')) fail(`${o.itemName} of this load is sold on Retail bills: only the Super Admin or the Vegetable Head can change its vegetable (the sales, arrivals and bills change with it)`, 403, { code: 'load_sold' });
    // The farmer of a line already sold: only the Super Admin (or the Vegetable Head, who changes like the Super Admin), and the sales, arrivals and
    // stock of the line move to the right farmer with it (moveFarmer below); refused while any of it is in a Patti.
    if (n.vendorId !== o.vendorId && !require('../services/pastDate').superFor(req.user, 'veg')) fail(`${o.itemName} of this load is sold on Retail bills: only the Super Admin can change its farmer (the sales move to the new farmer with it)`, 403, { code: 'load_sold' });
    if (n.boxes < (o.soldBoxes || 0) + (o.openedBoxes || 0)) fail(`${o.itemName} of this load has ${(o.soldBoxes || 0) + (o.openedBoxes || 0)} box(es) sold or opened: the boxes cannot go below that`, 409, { code: 'load_sold' });
    n.soldBoxes = o.soldBoxes || 0; n.openedBoxes = o.openedBoxes || 0;
    if (n.bags < (o.soldBags || 0) + (o.openedBags || 0)) fail(`${o.itemName} of this load has ${(o.soldBags || 0) + (o.openedBags || 0)} bag(s) sold or opened: the bags cannot go below that`, 409, { code: 'load_sold' });
    Object.assign(n, { soldBags: o.soldBags || 0, openedBags: o.openedBags || 0, looseMilli: o.looseMilli || 0, soldLooseMilli: o.soldLooseMilli || 0 });
  }
  // Rent set for each vegetable: each kept line keeps its rent, and the load's rent is their total (a removed line takes its rent with it).
  const oldRent = new Map(x.lines.map(o => [o.lineId, o.rentPaise || 0]));
  if (x.rentByLine) for (const l of lines) l.rentPaise = oldRent.get(l.lineId) || 0;
  const next = { date, loadNo: b.loadNo !== undefined ? text(b.loadNo, 20) : x.loadNo, vehicle: b.vehicle !== undefined ? text(b.vehicle, 40) : x.vehicle,
    rentPaise: x.rentByLine ? lines.reduce((s, l) => s + (l.rentPaise || 0), 0) : b.rent !== undefined ? money(b.rent, 'the vehicle rent', { zero: true }) : x.rentPaise || 0, note: b.note !== undefined ? text(b.note, 200) : x.note, lines, totalBoxes: total(lines), totalBags: totalBags(lines), totalKgMilli: totalKg(lines) };
  const changes = changesOf(x, next);
  if (!changes.length && next.note === x.note) fail('Nothing was changed');
  // A line whose farmer changed (the load was written against the wrong farmer): its sales, arrivals, stock and wastage are checked now (nothing
  // in a Patti yet) and moved to the new farmer once the load is saved.
  const moved = lines.filter(n => { const o = x.lines.find(l => l.lineId === n.lineId); return o && o.vendorId !== n.vendorId; }).map(n => ({ lineId: n.lineId, itemName: n.itemName, from: x.lines.find(l => l.lineId === n.lineId).vendorId, to: n.vendorId }));
  const plans = [];
  for (const m of moved) plans.push(await farmerMovePlan(x, m));
  // A line whose vegetable changed (written as the wrong vegetable): what was made from it is checked now and changed to the new vegetable once the load is saved.
  const reItem = lines.filter(n => { const o = x.lines.find(l => l.lineId === n.lineId); return o && o.itemId !== n.itemId; }).map(n => { const o = x.lines.find(l => l.lineId === n.lineId); return { lineId: n.lineId, fromId: o.itemId, fromName: o.itemName, toId: n.itemId, toName: n.itemName }; });
  const itemPlans = [];
  for (const m of reItem) itemPlans.push(await itemMovePlan(x, m));
  const done = await VegLoadInvoice.findOneAndUpdate({ id: x.id, status: 'posted', updatedAt: x.updatedAt }, { $set: next, $push: { history: { at: stamp(), by: req.user.username, kind: 'changed', reason, changes } } }, { new: true }).lean();
  if (!done) fail('This load invoice was changed a moment ago. Open it again.', 409);
  const movedNote = [];
  for (const pl of plans) movedNote.push(await moveFarmer(pl));
  for (const pl of itemPlans) movedNote.push(await moveItem(pl));
  if (movedNote.some(Boolean)) await VegLoadInvoice.updateOne({ id: x.id }, { $push: { history: { at: stamp(), by: req.user.username, kind: 'changed', reason: reason || 'Farmer or vegetable corrected', changes: movedNote.filter(Boolean) } } });
  res.locals.audit = { entityId: x.id, previous: { totalBoxes: x.totalBoxes, lines: x.lines.length }, next: { no: x.no, changes, moved: movedNote.filter(Boolean) }, reason };
  res.json(await view(done));
};
// A load line written against the wrong farmer: what was made from it carries that farmer and moves to the right one. Checked first (refused while any of it
// is in a Patti: the Patti is deleted first, then the farmer changed, then the Patti made again for the right farmer):
//  - the Retail bill / sales sheet lines sold from the line (VegDaySale loadId + loadLineId),
//  - the arrivals given from it (VegArrival lines loadId + loadLineId: the arrival is the farmer's, so it moves only when all its lines are from this line),
//    and their stock batches (the bill shows the farmer from the batch),
//  - the wastage written off from it, and Pattis that paid the line's leftover (leftRefs) or took a share of the load's rent for the old farmer.
async function farmerMovePlan(x, m) {
  const { VegDaySale, VegPatti, VegBatch, VegWastage } = require('../models');
  const arrivals = await VegArrival.find({ vendorId: m.from, lines: { $elemMatch: { loadId: x.id, loadLineId: m.lineId } } }).select('id no lines.loadId lines.loadLineId lines.paidPattiId lines.batchId').lean();
  // sold straight from the load line, or from an arrival given from it
  const sales = await VegDaySale.find({ status: 'open', $or: [{ loadId: x.id, loadLineId: m.lineId }, ...(arrivals.length ? [{ arrivalId: { $in: arrivals.map(a => a.id) } }] : [])] }).select('id pattiId keptPattiId').lean();
  const inPatti = [...new Set([...sales.map(s => s.pattiId).filter(Boolean), ...arrivals.flatMap(a => a.lines.map(l => l.paidPattiId)).filter(Boolean)])];
  const leftPattis = await VegPatti.find({ status: 'confirmed', leftRefs: { $elemMatch: { loadId: x.id, lineId: m.lineId } } }).select('id pattiNo').lean();
  const rentPattis = (x.rentTaken || []).filter(r => r.vendorId === m.from && r.pattiId).map(r => r.pattiId);
  const all = [...new Set([...inPatti, ...leftPattis.map(p => p.id), ...rentPattis])];
  if (all.length) {
    const nos = (await VegPatti.find({ id: { $in: all }, status: 'confirmed' }).select('pattiNo').lean()).map(p => p.pattiNo);
    if (nos.length) fail(`${m.itemName} of this load is already paid in the old farmer's Patti ${nos.join(', ')}: delete that Patti first, change the farmer, then make the Patti again`, 409, { code: 'load_in_patti' });
  }
  const mixed = arrivals.filter(a => a.lines.some(l => !(l.loadId === x.id && l.loadLineId === m.lineId)));
  if (mixed.length) fail(`${m.itemName}: arrival ${mixed.map(a => a.no).join(', ')} has other vegetables of the old farmer too: correct that arrival first`, 409, { code: 'load_arrival_mixed' });
  const batchIds = arrivals.flatMap(a => a.lines.map(l => l.batchId)).filter(Boolean);
  const wastage = await VegWastage.countDocuments({ loadId: x.id, loadLineId: m.lineId });
  return { m, x, saleIds: sales.map(s => s.id), arrivalIds: arrivals.map(a => a.id), arrivalNos: arrivals.map(a => a.no), batchIds, wastage, VegDaySale, VegBatch, VegWastage };
}
// A load line written as the wrong vegetable: what was made from it carries that vegetable and changes to the right one. Checked first (refused while any of it is in
// a Patti: the Patti is deleted first, then the vegetable changed, then the Patti made again):
//  - the arrival lines given from the load line (VegArrival lines loadId + loadLineId) and their stock batches and stock moves,
//  - the Retail bill / sales sheet lines sold from the load line or from those arrival lines (VegDaySale),
//  - the bill (invoice) lines sold from those batches or merged from those sales lines, the returns of them, and the wastage written off from the line or its batches.
async function itemMovePlan(x, m) {
  const { VegDaySale, VegPatti, VegBatch, VegWastage, VegMove, VegReturn } = require('../models');
  const arrivals = await VegArrival.find({ lines: { $elemMatch: { loadId: x.id, loadLineId: m.lineId } } }).select('id no lines.lineId lines.loadId lines.loadLineId lines.paidPattiId lines.batchId').lean();
  const arrLines = arrivals.flatMap(a => a.lines.filter(l => l.loadId === x.id && l.loadLineId === m.lineId).map(l => ({ a, l })));
  const sales = await VegDaySale.find({ status: { $ne: 'cancelled' }, $or: [{ loadId: x.id, loadLineId: m.lineId }, ...arrLines.map(({ a, l }) => ({ arrivalId: a.id, arrivalLineId: l.lineId }))] }).select('id pattiId keptPattiId').lean();
  const batchIds = arrLines.map(({ l }) => l.batchId).filter(Boolean);
  const inPatti = [...new Set([...sales.flatMap(s => [s.pattiId, s.keptPattiId]).filter(Boolean), ...arrLines.map(({ l }) => l.paidPattiId).filter(Boolean)])];
  const leftPattis = await VegPatti.find({ status: 'confirmed', leftRefs: { $elemMatch: { loadId: x.id, lineId: m.lineId } } }).select('id').lean();
  const all = [...new Set([...inPatti, ...leftPattis.map(p => p.id)])];
  if (all.length) {
    const nos = (await VegPatti.find({ id: { $in: all }, status: 'confirmed' }).select('pattiNo').lean()).map(p => p.pattiNo);
    if (nos.length) fail(`${m.fromName} of this load is already paid in Patti ${nos.join(', ')}: delete that Patti first, change the vegetable, then make the Patti again`, 409, { code: 'load_in_patti' });
  }
  const saleIds = sales.map(s => s.id);
  const invoices = await VegInvoice.find({ $or: [...(batchIds.length ? [{ 'lines.parts.batchId': { $in: batchIds } }] : []), ...(saleIds.length ? [{ 'lines.saleLineId': { $in: saleIds } }] : [])] }).select('id no lines.lineId lines.itemId lines.parts.batchId lines.saleLineId').lean();
  return { m, x, arrLines, saleIds, batchIds, invoices, VegDaySale, VegBatch, VegWastage, VegMove, VegReturn };
}
async function moveItem(pl) {
  const { m, x } = pl, to = { itemId: m.toId, itemName: m.toName };
  for (const { a, l } of pl.arrLines) await VegArrival.updateOne({ id: a.id }, { $set: { 'lines.$[l].itemId': to.itemId, 'lines.$[l].itemName': to.itemName } }, { arrayFilters: [{ 'l.lineId': l.lineId }] });
  if (pl.saleIds.length) await pl.VegDaySale.updateMany({ id: { $in: pl.saleIds } }, { $set: to });
  if (pl.batchIds.length) { await pl.VegBatch.updateMany({ id: { $in: pl.batchIds } }, { $set: to }); await pl.VegMove.updateMany({ batchId: { $in: pl.batchIds } }, { $set: { itemId: to.itemId } }); }
  const bills = [];
  for (const inv of pl.invoices) {
    const ids = inv.lines.filter(l => l.itemId === m.fromId && ((l.parts || []).some(p => pl.batchIds.includes(p.batchId)) || (l.saleLineId && pl.saleIds.includes(l.saleLineId)))).map(l => l.lineId);
    for (const lineId of ids) await VegInvoice.updateOne({ id: inv.id }, { $set: { 'lines.$[l].itemId': to.itemId, 'lines.$[l].itemName': to.itemName } }, { arrayFilters: [{ 'l.lineId': lineId }] });
    if (ids.length) bills.push(inv.no);
  }
  if (pl.batchIds.length) for (const k of ['batchId', 'fromBatchId'])   // returns of those bills: sold from the batch (fromBatchId once inspected into the shop's stock)
    await pl.VegReturn.updateMany({ ['lines.' + k]: { $in: pl.batchIds } }, { $set: { 'lines.$[l].itemId': to.itemId, 'lines.$[l].itemName': to.itemName } }, { arrayFilters: [{ ['l.' + k]: { $in: pl.batchIds } }] });
  const w = await pl.VegWastage.updateMany({ $or: [{ loadId: x.id, loadLineId: m.lineId }, ...(pl.batchIds.length ? [{ batchId: { $in: pl.batchIds } }] : [])] }, { $set: to });
  const what = [pl.arrLines.length ? `${pl.arrLines.length} arrival line(s)` : '', pl.saleIds.length ? `${pl.saleIds.length} sale line(s)` : '', bills.length ? `bill ${bills.join(', ')}` : '', w.modifiedCount ? `${w.modifiedCount} wastage entr(ies)` : ''].filter(Boolean);
  return `${m.fromName} → ${m.toName}${what.length ? ': ' + what.join(', ') + ' changed with it' : ''}`;
}
async function moveFarmer(pl) {
  const { m, x } = pl;
  if (pl.saleIds.length) await pl.VegDaySale.updateMany({ id: { $in: pl.saleIds }, pattiId: '' }, { $set: { vendorId: m.to } });
  if (pl.arrivalIds.length) await VegArrival.updateMany({ id: { $in: pl.arrivalIds } }, { $set: { vendorId: m.to } });
  if (pl.batchIds.length || pl.arrivalIds.length) await pl.VegBatch.updateMany({ $or: [{ id: { $in: pl.batchIds } }, { arrivalId: { $in: pl.arrivalIds } }] }, { $set: { vendorId: m.to } });
  if (pl.wastage) await pl.VegWastage.updateMany({ loadId: x.id, loadLineId: m.lineId }, { $set: { vendorId: m.to } });
  const names = new Map((await VegParty.find({ id: { $in: [m.from, m.to] } }).select('id name').lean()).map(p => [p.id, p.name]));
  const what = [pl.saleIds.length ? `${pl.saleIds.length} sale line(s)` : '', pl.arrivalIds.length ? `arrival ${pl.arrivalNos.join(', ')}` : '', pl.wastage ? `${pl.wastage} wastage entr(ies)` : ''].filter(Boolean);
  return what.length ? `${m.itemName}: ${what.join(', ')} moved from ${names.get(m.from) || m.from} to ${names.get(m.to) || m.to}` : '';
}
// POST /veg/load-invoices/:id/cancel { reason }: deleted, kept (marked deleted, with the reason).
exports.cancel = async (req, res) => {
  const x = await one(req.params.id), reason = reasonOf((req.body || {}).reason);
  if (x.status !== 'posted') fail('This load invoice is already deleted', 409);
  if (!has(req, 'vegapprove') && x.by !== req.user.username && !dayEdit(req, x.date)) fail('Only whoever wrote it or the Vegetable admin can delete it', 403);
  await assertLoadDay(req, x);
  await assertDate(req.user, 'veg', x.date, 'Load invoices');
  const sold = x.lines.find(l => l.soldBoxes > 0 || l.soldMilli > 0 || l.soldBags > 0 || l.openedBags > 0 || l.openedBoxes > 0);
  if (sold) fail(`${sold.itemName} of this load is sold on Retail bills: cancel those bills first`, 409, { code: 'load_sold' });
  const done = await VegLoadInvoice.findOneAndUpdate({ id: x.id, status: 'posted' }, { $set: { status: 'cancelled', cancelReason: reason, cancelledBy: req.user.username, cancelledAt: stamp() }, $push: { history: { at: stamp(), by: req.user.username, kind: 'deleted', reason, changes: [] } } }, { new: true }).lean();
  if (!done) fail('This load invoice is already deleted', 409);
  res.locals.audit = { entityId: x.id, previous: { status: 'posted', totalBoxes: x.totalBoxes }, next: { no: x.no, status: 'deleted' }, reason };
  res.json(await view(done));
};
exports._farmerMove = { farmerMovePlan, moveFarmer };   // for test/veg-load-farmer-move.test.js
