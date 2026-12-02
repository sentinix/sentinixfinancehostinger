// Vegetables wholesale: the farmer's Patti made from what was sold of the farmer's loads.
//   The sold lines of a farmer's loads that no Patti has paid yet are grouped by vegetable and sale rate. The Patti shows what the customers took and
//   paid (sale kg, rate, value) beside the Patti's own kg and rate (entered; the same unless they differ), then takes off the commission (a percentage), the
//   vehicle's freight, cooly and postage, koni and other deductions. It is confirmed at once (a Patti made from sales has no stock of its own); the
//   farmer is owed its net payable, like any Patti. A line is paid in one Patti only; cancelling the Patti frees them again.
const { healPaidPatti } = require('../services/vegPaidPatti');
const { VegArrival, VegBatch, VegDaySale, VegInvoice, VegMove, VegPatti, VegParty, VegPayment, VegReturn, VegTransport, VegLoadInvoice, VegItem, VegTrayMove } = require('../models');
const S = require('../services/vegStore');
const V = require('../services/vegBook');
const A = require('../services/vegAccounts');
const buy = require('./vegPurchaseController');
const { text, qty, money, count, dateOf, lineIdOf, has, reasonOf } = require('../services/vegInput');
const { fail } = require('../utils/http');

const stamp = () => new Date().toISOString();
const farmer404 = async id => { const p = await VegParty.findOne({ id: String(id || '') }).lean(); if (!p || p.kind !== 'supplier') fail('Choose the farmer', 404); return p; };
const rowKey = (itemId, ratePaise) => `${itemId}|${ratePaise}`;

// The farmer's sales waiting for a Patti: the sold lines of posted invoices (waitingInvoices) and, with opts.withDay (the Farmer Patti), the day-sale lines of the Sales entry
// and the Retail bill (cash or credit) that no Patti has paid yet. Patti rate fixing pays the day-sale lines of one day itself, so it asks for the invoice rows only.
// opts.daily (the Farmer Patti): one row per vegetable per sale date, at that day's average rate (value ÷ kg), its bills and Sales entry / Retail bill lines together
// (lines sold by the box stay on their own).
// The Patti day of a farmer's arrival line: the day its load came (an arrival entered today from yesterday's load is yesterday's), else the arrival's own day.
// Returns { line: "arrivalId|lineId" → day, batch: batchId → day } for the arrival lines that took from a load of another day.
async function loadDays(vendorId, arrivals) {
  const list = arrivals || await VegArrival.find({ vendorId, status: { $ne: 'cancelled' }, 'lines.loadId': { $nin: ['', null] } }).select('id date lines.lineId lines.loadId lines.batchId lines.rejectedBatchId').lean();
  const ids = [...new Set(list.flatMap(a => a.lines.map(l => l.loadId)).filter(Boolean))];
  const day = new Map(ids.length ? (await VegLoadInvoice.find({ id: { $in: ids } }).select('id date').lean()).map(x => [x.id, x.date]) : []), line = new Map(), batch = new Map();
  for (const a of list) for (const l of a.lines) { const d = l.loadId && day.get(l.loadId); if (!d || d === a.date) continue;
    line.set(a.id + '|' + l.lineId, d); for (const b of [l.batchId, l.rejectedBatchId]) if (b) batch.set(b, d); }
  return { line, batch };
}
// Runs fn over the list a few at a time (the farmers of a sheet: each needs several queries; one after another took minutes), keeping the list's order.
async function mapLimit(list, n, fn) {
  const out = new Array(list.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (next < list.length) { const i = next++; out[i] = await fn(list[i], i); } }));
  return out;
}
exports.mapLimit = mapLimit;
// The farmers who can have stock of one day (Patti rate fixing, a Farmer Patti of one date): an arrival batch of that day, or a line on that day's load invoices (an
// arrival entered later from that day's load is that day's stock). Others have nothing of that day, so they are not looked at.
async function farmersOfDay(date, { daySales = false } = {}) {
  const [b, l, d] = await Promise.all([VegBatch.distinct('vendorId', { source: 'arrival', date }), VegLoadInvoice.distinct('lines.vendorId', { date }),
    daySales ? VegDaySale.distinct('vendorId', { status: 'open', pattiId: '', date: { $gte: date } }) : []]);
  return [...new Set([...b, ...l, ...d])].filter(Boolean);
}
exports.farmersOfDay = farmersOfDay;
async function waiting(vendorId, upTo, opts = {}) {
  let rows = [...(await waitingInvoices(vendorId, upTo, opts)), ...(opts.withDay ? await waitingDaySales(vendorId, upTo, opts) : [])];
  if (opts.daily) {
    const by = new Map();
    for (const r of rows) {
      const k = r.byBox ? r.key : `v|${r.itemId}|${r.saleDate}${r.mudakku ? '|mud' : ''}`, g = by.get(k);
      if (!g) { by.set(k, { ...r, key: k, refs: [...r.refs], bagFrom: [...(r.bagFrom || [])] }); continue; }
      g.saleQtyMilli += r.saleQtyMilli; g.saleValuePaise += r.saleValuePaise; g.refs.push(...r.refs); g.bagFrom.push(...(r.bagFrom || [])); g.ownBoxes = (g.ownBoxes || 0) + (r.ownBoxes || 0); g.ownBags = (g.ownBags || 0) + (r.ownBags || 0); if (r.lastDate > g.lastDate) g.lastDate = r.lastDate;
      if (g.source !== r.source) delete g.source;   // a bill and a Sales entry line of the same day: one row
    }
    // The day's average rate, rounded off to whole rupees (₹16.67 → ₹17).
    rows = [...by.values()].map(r => ({ ...r, saleRatePaise: r.saleQtyMilli > 0 ? Math.round(r.saleValuePaise * 10 / r.saleQtyMilli) * 100 : 0 }))
      .sort((a, b) => (a.saleDate < b.saleDate ? -1 : a.saleDate > b.saleDate ? 1 : String(a.itemName).localeCompare(String(b.itemName))));
  }
  return withBags(vendorId, rows);
}
// Patti rate fixing (opts.average): a row's sales split by the rate they sold at ({ ratePaise, qtyMilli, valuePaise, boxes }), so a vegetable sold at two
// rates (30 boxes at ₹80, 20 boxes at ₹85) can be paid at each. bagFrom / own boxes and bags give each rate's boxes (withBags).
function addRate(r, ratePaise, qtyMilli, valuePaise, bagFrom = [], ownBoxes = 0, ownBags = 0) {
  r.rates = r.rates || [];
  let x = r.rates.find(y => y.ratePaise === ratePaise);
  if (!x) r.rates.push(x = { ratePaise, qtyMilli: 0, valuePaise: 0, bagFrom: [], ownBoxes: 0, ownBags: 0 });
  x.qtyMilli += qtyMilli; x.valuePaise += valuePaise; x.bagFrom.push(...bagFrom); x.ownBoxes += ownBoxes; x.ownBags += ownBags;
}
exports.addRate = addRate;
// Each row's bags and boxes to start the Patti with: those entered on the arrival lines its sales came from (Arrival entry), each arrival line counted once.
async function withBags(vendorId, rows) {
  const batchIds = [...new Set(rows.flatMap(r => (r.bagFrom || []).filter(x => !x.startsWith('a|'))))], lineKeys = new Set(rows.flatMap(r => (r.bagFrom || []).filter(x => x.startsWith('a|'))));
  const ids = [...new Set([...lineKeys].map(k => k.split('|')[1]))];
  const list = batchIds.length || ids.length ? await VegArrival.find({ vendorId, $or: [...(batchIds.length ? [{ 'lines.batchId': { $in: batchIds } }] : []), ...(ids.length ? [{ id: { $in: ids } }] : [])] }).select('id lines.lineId lines.batchId lines.bags lines.trays lines.loadId lines.loadLineId').lean() : [];
  // An arrival line entered by kg only (no bags or boxes typed) from a load line: the load line's bags and boxes, that load line counted once.
  const fromLoad = list.flatMap(a => a.lines.filter(l => !l.bags && !l.trays && l.loadId && l.loadLineId)), loadLines = new Map();
  if (fromLoad.length) for (const x of await VegLoadInvoice.find({ id: { $in: [...new Set(fromLoad.map(l => l.loadId))] } }).select('id lines.lineId lines.bags lines.boxes').lean()) for (const y of x.lines) loadLines.set(x.id + '|' + y.lineId, y);
  const byBatch = new Map(), byLine = new Map();
  for (const a of list) for (const l of a.lines) {
    const ll = !l.bags && !l.trays && l.loadId && loadLines.get(l.loadId + '|' + l.loadLineId);
    const v = ll ? { key: 'L|' + l.loadId + '|' + l.loadLineId, bags: ll.bags || 0, boxes: ll.boxes || 0 } : { key: a.id + '|' + l.lineId, bags: l.bags || 0, boxes: l.trays || 0 };
    if (l.batchId) byBatch.set(l.batchId, v); byLine.set('a|' + a.id + '|' + l.lineId, v);
  }
  const seen = new Set();
  return rows.map(({ bagFrom, ownBoxes, ownBags, ...r }) => {
    let bags = ownBags || 0, boxes = ownBoxes || 0;
    for (const k of bagFrom || []) { const v = k.startsWith('a|') ? byLine.get(k) : byBatch.get(k); if (v && !seen.has(v.key)) { seen.add(v.key); bags += v.bags; boxes += v.boxes; } }
    // Each sale rate's boxes and bags (an arrival line counted once, with the first rate it sold at).
    const rates = r.rates ? (() => { const seenR = new Set(); return r.rates.map(({ bagFrom: bf, ownBoxes: ob, ownBags: og, ...x }) => { let b = og || 0, bx = ob || 0;
      for (const k of bf || []) { const v = k.startsWith('a|') ? byLine.get(k) : byBatch.get(k); if (v && !seenR.has(v.key)) { seenR.add(v.key); b += v.bags; bx += v.boxes; } }
      return { ...x, boxes: bx + b }; }).sort((p, q) => p.ratePaise - q.ratePaise); })() : undefined;
    return { ...r, bags, boxes, ...(rates ? { rates } : {}) };
  });
}
// A Retail bill / sales sheet line of a whole box or bag from a load, sold by its weight (not by the box, not loose kg of an opened bag).
const isWhole = l => !l.byBox && !l.arrivalId && !!l.loadId && ((l.boxes || 0) + (l.bags || 0)) > 0;
exports.isWhole = isWhole;
async function waitingDaySales(vendorId, upTo, opts = {}) {
  let lines = await VegDaySale.find({ vendorId, status: 'open', pattiId: '', keptPattiId: { $in: ['', null] }, date: opts.on ? (opts.later ? { $gte: opts.on } : opts.on) : opts.anyDate ? { $exists: true } : { $lte: upTo } }).sort({ date: 1, lineNo: 1 }).lean();
  const arrIds = [...new Set(lines.map(l => l.arrivalId).filter(Boolean))], qual = new Map(), arrDay = new Map();
  if (arrIds.length) for (const a of await VegArrival.find({ id: { $in: arrIds } }).select('id date lines.lineId lines.quality').lean()) { arrDay.set(a.id, a.date); for (const x of a.lines) qual.set(a.id + '|' + x.lineId, x.quality); }
  if (opts.on && opts.later) {   // a Patti of one day: that day's lines, and later lines sold from that day's arrival or load
    // Each line belongs to the day its stock came: its arrival's load day, its arrival's day, its load's day, else its own date.
    const loadIds = [...new Set(lines.filter(l => l.loadId).map(l => l.loadId))], ld = await loadDays(vendorId);
    const loadDay = new Map(loadIds.length ? (await VegLoadInvoice.find({ id: { $in: loadIds } }).select('id date').lean()).map(x => [x.id, x.date]) : []);
    const dayOfLine = l => (l.arrivalId ? ld.line.get(l.arrivalId + '|' + l.arrivalLineId) || arrDay.get(l.arrivalId) : '') || (l.loadId ? loadDay.get(l.loadId) : '') || l.date;
    lines = lines.filter(l => dayOfLine(l) === opts.on);
  }
  // A Retail bill line sold straight from a load line: Mudakku when that load line was keyed Average or Poor.
  const lineLoads = [...new Set(lines.filter(l => !l.arrivalId && l.loadId).map(l => l.loadId))], loadGrade = new Map();
  if (lineLoads.length) for (const x of await VegLoadInvoice.find({ id: { $in: lineLoads } }).select('id lines.lineId lines.grade').lean()) for (const y of x.lines) loadGrade.set(x.id + '|' + y.lineId, y.grade);
  const by = new Map();
  for (const l of lines) {
    const m = l.arrivalId ? QCLASS(qual.get(l.arrivalId + '|' + l.arrivalLineId)) : l.loadId ? QCLASS(require('../services/vegLoadStock').gradeQuality(loadGrade.get(l.loadId + '|' + l.loadLineId))) : '';
    if (opts.skip && l.arrivalId && opts.skip.lines.has(l.arrivalId + '|' + l.arrivalLineId)) continue;   // a Retail bill line of an arrival paid whole on this Patti
    // Lines sold by the box (Retail bill from a load) stay in rows of their own: their quantity is boxes, their rate per box.
    // A whole box / bag of a load sold by its weight (a kg line with its boxes / bags): its own row in a Patti of one day (Patti rate fixing), apart from the loose kg.
    const whole = !!opts.average && isWhole(l);
    const k = 'd|' + (l.byBox ? 'box|' : '') + (whole ? 'whole|' : '') + (opts.average ? String(l.itemId) : opts.daily ? `${l.itemId}|${l.date}` : rowKey(l.itemId, l.ratePaise)) + QKEY(m), r = by.get(k) || { key: k, source: 'daysale', ...QFLAG(m), itemId: l.itemId, itemName: l.itemName, saleDate: opts.daily ? l.date : '', saleQtyMilli: 0, saleRatePaise: l.ratePaise, saleValuePaise: 0, refs: [], lastDate: '', bagFrom: [], ...(l.byBox ? { byBox: true } : {}), ...(whole ? { whole: true } : {}) };
    if (l.arrivalId) r.bagFrom.push('a|' + l.arrivalId + '|' + l.arrivalLineId);
    else { r.ownBoxes = (r.ownBoxes || 0) + (l.boxes || 0); r.ownBags = (r.ownBags || 0) + (l.bags || 0); }   // sold straight from a load: its own boxes and bags
    r.saleQtyMilli += l.qtyMilli; r.saleValuePaise += l.amountPaise; r.refs.push({ daySaleId: l.id }); if (l.date > r.lastDate) r.lastDate = l.date;
    if (opts.average && !l.byBox) addRate(r, l.ratePaise || 0, l.qtyMilli, l.amountPaise, l.arrivalId ? ['a|' + l.arrivalId + '|' + l.arrivalLineId] : [], l.arrivalId ? 0 : l.boxes || 0, l.arrivalId ? 0 : l.bags || 0);
    by.set(k, r);
  }
  const out = [...by.values()];
  if (opts.average || opts.daily) for (const r of out) r.saleRatePaise = r.saleQtyMilli > 0 ? Math.round(r.saleValuePaise * 1000 / r.saleQtyMilli) : 0;
  return out;
}
// The farmer's sold lines not yet paid in a Patti: [{ key, itemId, itemName, saleQtyMilli, saleRatePaise, saleValuePaise, refs: [{ invoiceId, moveId }] }]. Only the
// farmer's own loads (stock received through "Receive load") count: stock bought on an old Patti was paid there.
// The stock of arrival lines that took kept stock (a load line's leftover already paid on a farmer's Patti): their sales are not the farmer's again.
async function keptBatches(vendorId) {
  const list = await VegArrival.find({ vendorId, 'lines.keptPattiId': { $nin: ['', null] } }).select('lines.keptPattiId lines.batchId lines.rejectedBatchId').lean();
  return new Set(list.flatMap(a => a.lines.filter(l => l.keptPattiId).flatMap(l => [l.batchId, l.rejectedBatchId])).filter(Boolean));
}
async function waitingInvoices(vendorId, upTo, opts = {}) {   // opts.on: only the sales of that day; opts.average: one row per vegetable, at the average of its sale rates (value ÷ kg)
  const kept = await keptBatches(vendorId), batches = (await VegBatch.find({ vendorId, source: 'arrival' }).select('id date').lean()).filter(b => !kept.has(b.id)), batchIds = batches.map(b => b.id);
  if (!batchIds.length) return [];
  const ids = new Set(batchIds), dayOf = new Map(batches.map(b => [b.id, b.date]));
  if (opts.on && opts.later) for (const [b, d] of (await loadDays(vendorId)).batch) dayOf.set(b, d);   // stock of an arrival entered from an earlier day's load: that day's
  // A Patti of one day (opts.on): that day's sales, and the later sales of the stock that came in that day (yesterday's stock sold today belongs to yesterday's Patti).
  const ofDay = (inv, p) => !opts.on || (opts.later ? (dayOf.get(p.batchId) || inv.date) === opts.on : inv.date === opts.on);   // later (Farmer Patti): the day the stock came; Patti rate fixing keeps to its sale date   // later: Farmer Patti only (Patti rate fixing keeps to its sale date)
  const invoices = await VegInvoice.find({ status: 'posted', date: opts.on ? (opts.later ? { $gte: opts.on } : opts.on) : opts.anyDate ? { $exists: true } : { $lte: upTo }, 'lines.parts.batchId': { $in: batchIds } }).sort({ date: 1, _id: 1 }).lean();
  const by = new Map(), cls = await classBatches([...new Set(invoices.flatMap(inv => inv.lines.flatMap(l => l.parts.map(p => p.batchId))))].filter(id => ids.has(id)));
  // A Patti of one day (Patti rate fixing, opts.average): the stock of an arrival line given from a load as whole boxes / bags (loadUnit box or bag) is a row of its
  // own (whole), apart from the loose kg, as on the sheet.
  const wholeB = opts.average ? await wholeBatches([...new Set(invoices.flatMap(inv => inv.lines.flatMap(l => l.parts.map(p => p.batchId))))].filter(id => ids.has(id))) : new Set();
  for (const inv of invoices) for (const l of inv.lines) for (const m of ['', 'mud']) for (const w of opts.average ? [false, true] : [false]) {
    const mine = l.parts.filter(p => ids.has(p.batchId) && ofDay(inv, p) && !p.pattiId && !(opts.skip && opts.skip.batches.has(p.batchId)) && (cls.get(p.batchId) || '') === m && (!opts.average || wholeB.has(p.batchId) === w));   // skip: the sales of arrival lines paid whole on this Patti
    if (!mine.length) continue;
    const q = mine.reduce((s, p) => s + p.qtyMilli, 0);
    const k = (opts.average ? String(l.itemId) : opts.daily ? `${l.itemId}|${inv.date}` : rowKey(l.itemId, l.ratePaise)) + QKEY(m) + (w ? '|whole' : '');
    const r = by.get(k) || { key: k, ...(w ? { whole: true } : {}), itemId: l.itemId, itemName: l.itemName, saleDate: opts.daily ? inv.date : '', saleQtyMilli: 0, saleRatePaise: l.ratePaise, saleValuePaise: 0, refs: [], lastDate: '', bagFrom: [], ...QFLAG(m) };
    r.bagFrom.push(...mine.map(p => p.batchId));
    r.saleQtyMilli += q; r.saleValuePaise += V.lineAmount(q, l.ratePaise); r.refs.push(...mine.map(p => ({ invoiceId: inv.id, moveId: p.moveId }))); if (inv.date > r.lastDate) r.lastDate = inv.date;
    if (opts.average) addRate(r, l.ratePaise || 0, q, V.lineAmount(q, l.ratePaise), mine.map(p => p.batchId));
    by.set(k, r);
  }
  const out = [...by.values()];
  if (opts.average || opts.daily) for (const r of out) r.saleRatePaise = r.saleQtyMilli > 0 ? Math.round(r.saleValuePaise * 1000 / r.saleQtyMilli) : 0;
  return out;
}
// The charges of the farmer's loads' consignments not yet taken in a Patti.
async function loadCharges(vendorId, on = '') {
  const rentShares = await require('../services/vegRent').sharesOf(vendorId, on), rentPaise = rentShares.reduce((s, r) => s + r.amountPaise, 0);
  const list = await VegTransport.find({ vendorId, arrivalId: { $ne: '' }, status: { $in: ['arrived', 'dispatched'] }, pattiId: '' }).lean();
  const sum = k => list.reduce((s, t) => s + (t[k] || 0), 0);
  return { rentPaise, rentShares, freightPaise: sum('freightPaise') + rentPaise, coolyPaise: sum('coolyPaise'), postagePaise: sum('postagePaise'), cottonBoxPaise: sum('cottonBoxPaise'), otherPaise: sum('otherPaise'), transportIds: list.map(t => t.id), count: list.length };
}

// The farmer's unsold stock, per vegetable: arrival batches with kg left that are not waiting to be billed or sold elsewhere (a counter arrival's line still open for
// Billing is left to Billing until it is in a Patti), oldest first, and the average rate the vegetable sold at from the farmer's arrivals (value ÷ kg; 0 when none sold).
// [{ itemId, itemName, qtyMilli, avgRatePaise, arrivalRatePaise (the arrival's price, used when it never sold), batches: [{ batch, entryLine }] }]. Buying it on a Patti moves it into a batch of the shop's own, so its later sales are not paid again.
async function unsoldOf(vendorId, on = '') {   // on: only the stock that came in on that date (a Patti of one day)
  let all = await VegBatch.find({ vendorId, source: 'arrival', status: { $ne: 'cancelled' }, ...(on ? { date: { $gte: on } } : {}) }).sort({ date: 1, seq: 1, _id: 1 }).lean();
  if (on) { const ld = (await loadDays(vendorId)).batch; all = all.filter(b => (ld.get(b.id) || b.date) === on); }   // the stock of that day: an arrival entered from that day's load counts too
  const kept = await keptBatches(vendorId), open = all.filter(b => b.status === 'open' && b.availableMilli > 0 && !kept.has(b.id));   // kept stock is the shop's, paid already
  if (!open.length) return [];
  const arrList = await VegArrival.find({ id: { $in: [...new Set(open.map(b => b.arrivalId).filter(Boolean))] } }).lean();
  await healPaidPatti(arrList);   // a line still linked to a cancelled Patti is free again
  const arrivals = new Map(arrList.map(a => [a.id, a]));
  const by = new Map();
  for (const b of open) {
    const a = arrivals.get(b.arrivalId);
    if (a && a.status === 'cancelled') continue;
    const l = a && a.entryStatus ? a.lines.find(x => x.lineId === b.lineId) : null;   // a counter arrival (Arrival entry) has a line per batch
    if (l && l.billStatus && l.billStatus !== 'in_patti') continue;
    if (l && l.paidPattiId) continue;   // paid whole on a Patti already (Farmer Patti → Arrivals)
    const c = QCLASS((a ? a.lines.find(x => x.lineId === b.lineId) || {} : {}).quality), k = b.itemId + QKEY(c);   // Mudakku (Poor / Average) apart from the Good
    const r = by.get(k) || { key: k, itemId: b.itemId, itemName: b.itemName, ...QFLAG(c), qtyMilli: 0, avgRatePaise: 0, arrivalRatePaise: 0, priced: 0, pricedValue: 0, batches: [] };
    const al = a ? a.lines.find(x => x.lineId === b.lineId) : null;   // the price typed on the arrival, when there is one
    // Never more than the arrival line itself has left (its kg less rejected and less what Retail bills sold from it): its batch could still show the kg
    // sold from it, and the same kg was then counted sold on the sheet and unsold here.
    const lineLeft = al ? Math.max(0, (al.qtyMilli || 0) - (al.rejectedMilli || 0) - (al.retailSoldMilli || 0)) : b.availableMilli, avail = Math.min(b.availableMilli, lineLeft);
    if (!(avail > 0)) continue;
    if (al && al.ratePaise > 0) { r.priced += avail; r.pricedValue += V.lineAmount(avail, al.ratePaise); }
    r.qtyMilli += avail; r.batches.push({ batch: { ...b, availableMilli: avail }, entryLine: l ? { arrivalId: a.id, lineId: l.lineId, open: !l.billStatus } : null });
    if (a && a.no && !(r.arrivalNos || []).includes(a.no)) r.arrivalNos = [...(r.arrivalNos || []), a.no];   // shown on the Unsold row: where the kg is
    by.set(k, r);
  }
  if (!by.size) return [];
  const ids = new Set(all.map(b => b.id)), sold = new Map(), cls = await classBatches([...ids]);   // the average it sold at, Mudakku apart from the Good
  for (const inv of await VegInvoice.find({ status: 'posted', 'lines.parts.batchId': { $in: [...ids] } }).select('lines').lean()) for (const l of inv.lines) for (const c of ['', 'mud']) {
    const q = l.parts.filter(x => ids.has(x.batchId) && (cls.get(x.batchId) || '') === c).reduce((t, x) => t + x.qtyMilli, 0); if (!q) continue;
    const k = l.itemId + QKEY(c), s = sold.get(k) || { q: 0, v: 0 }; s.q += q; s.v += V.lineAmount(q, l.ratePaise); sold.set(k, s);
  }
  return [...by.values()].map(({ priced, pricedValue, ...r }) => { const s = sold.get(r.key); return { ...r, avgRatePaise: s && s.q > 0 ? Math.round(s.v * 1000 / s.q) : 0, arrivalRatePaise: priced > 0 ? Math.round(pricedValue * 1000 / priced) : 0 }; }).sort((a, b) => a.itemName.localeCompare(b.itemName));
}
const unsoldRow = ({ batches, ...r }) => r;

// The farmer's arrival lines not paid in any Patti yet, whatever their stock shows (sold, billed, written off or left): each can be put in a Patti whole,
// at its kg (less rejected) and the arrival's price. Only approved counter arrivals (Arrival entry), lines with stock made, and none of whose sales
// a Patti has paid (its bill, its Retail bill lines), not bought as unsold stock and not closed as written off.
// [{ arrivalId, lineId, no, date, itemId, itemName, qtyMilli, ratePaise, trays, billStatus, invoiceNo, customerId, batchIds }]
async function arrivalsOf(vendorId, on = '') {   // on: only the arrivals of that date (a Patti of one day)
  // on: the arrival lines of that day: arrivals of that date, and later arrivals entered from that day's load; a line entered from an earlier load is that day's.
  let list = await VegArrival.find({ vendorId, status: { $ne: 'cancelled' }, entryStatus: { $in: ['approved', 'billed'] }, ...(on ? { $or: [{ date: on }, { date: { $gt: on }, 'lines.loadId': { $nin: ['', null] } }] } : {}) }).sort({ date: 1, no: 1 }).lean();
  if (on && list.length) { const ld = await loadDays(vendorId, list); list = list.map(a => ({ ...a, lines: a.lines.filter(l => (ld.line.get(a.id + '|' + l.lineId) || a.date) === on) })).filter(a => a.lines.length); }
  if (!list.length) return [];
  await healPaidPatti(list);   // a line still linked to a cancelled Patti is free again
  const cand = list.flatMap(a => a.lines.filter(l => l.batchId && !l.paidPattiId && !l.keptPattiId && !(l.doubleEntry && l.doubleEntry.at) && l.billStatus !== 'in_patti' && l.qtyMilli - (l.rejectedMilli || 0) > 0).map(l => ({ a, l, batchIds: [l.batchId, l.rejectedBatchId].filter(Boolean) })));
  if (!cand.length) return [];
  const allIds = cand.flatMap(c => c.batchIds);
  const paidBatches = new Set();
  for (const inv of await VegInvoice.find({ status: 'posted', 'lines.parts.batchId': { $in: allIds } }).select('lines.parts').lean())
    for (const l of inv.lines) for (const x of l.parts) if (x.pattiId && !x.pattiId.startsWith('claim')) paidBatches.add(x.batchId);
  for (const pt of await VegPatti.find({ status: 'confirmed', 'stockRefs.fromBatchId': { $in: allIds } }).select('stockRefs').lean()) for (const r of pt.stockRefs) paidBatches.add(r.fromBatchId);
  const paidDay = new Set((await VegDaySale.find({ vendorId, arrivalId: { $in: list.map(a => a.id) }, pattiId: { $nin: ['', null] } }).select('arrivalId arrivalLineId').lean()).map(d => d.arrivalId + '|' + d.arrivalLineId));
  const wasted = new Set((await VegPatti.find({ status: 'confirmed', wasteOf: { $in: list.map(a => a.id) } }).select('wasteOf').lean()).map(x => x.wasteOf));
  // Still the farmer's arrival stock: a line whose stock a Patti bought ("Patti now, bill later": its batch is the shop's own now) is paid on that Patti.
  const live = new Set((await VegBatch.find({ id: { $in: cand.map(c => c.l.batchId) }, status: { $ne: 'cancelled' }, source: 'arrival' }).select('id').lean()).map(b => b.id));
  return cand.filter(({ a, l, batchIds }) => live.has(l.batchId) && !wasted.has(a.id) && !paidDay.has(a.id + '|' + l.lineId) && !batchIds.some(id => paidBatches.has(id)))
    .map(({ a, l, batchIds }) => ({ arrivalId: a.id, lineId: l.lineId, no: a.no, date: a.date, itemId: l.itemId, itemName: l.itemName, qtyMilli: l.qtyMilli - (l.rejectedMilli || 0), ratePaise: l.ratePaise || 0,
      trays: l.trays || 0, bags: l.bags || 0, loadId: l.loadId || '', ...QFLAG(QCLASS(l.quality)), billStatus: l.billStatus || '', invoiceNo: l.invoiceNo || '', customerId: l.customerId || '', batchIds }));
}
const arrivalRow = ({ batchIds, ...r }) => r;

// Selling from load stock: the farmer's load lines with leftover not paid yet: what was written off to wastage and what is still unsold (boxes, bags,
// kg, loose kg), at the vegetable's basic prices (per box, bag, kg). on: only the loads of that date.
async function leftoverOf(vendorId, on = '') {
  const { closingNow } = require('./vegLoadInvoiceController');   // the closing stock's kg of the boxes and bags still unsold
  const loads = await require('./vegLoadInvoiceController').withUnlinked(await VegLoadInvoice.find({ status: 'posted', 'lines.vendorId': vendorId, ...(on ? { date: on } : {}) }).sort({ date: 1, _id: 1 }).limit(500).lean());   // an arrival entered without its load line: not leftover (it is paid with the arrival)
  const left = l => ({ boxes: Math.max(0, (l.boxes || 0) - (l.openedBoxes || 0) - (l.soldBoxes || 0)), bags: Math.max(0, (l.bags || 0) - (l.openedBags || 0) - (l.soldBags || 0)), kgMilli: require('../services/vegLoadStock').kgLeftOf(l) || 0, looseMilli: Math.max(0, (l.looseMilli || 0) - (l.soldLooseMilli || 0)) });
  const rows = loads.flatMap(ld => ld.lines.filter(l => l.vendorId === vendorId && !l.leftPattiId).map(l => {
    const u = left(l), w = { boxes: l.wastedBoxes || 0, bags: l.wastedBags || 0, kgMilli: l.wastedMilli || 0, looseMilli: l.wastedLooseMilli || 0, packMilli: l.wastedPackMilli || 0 };
    return { key: ld.id + '|' + l.lineId, loadId: ld.id, lineId: l.lineId, no: ld.no, loadNo: ld.loadNo || '', date: ld.date, itemId: l.itemId, itemName: l.itemName, ...(require('../services/vegLoadStock').gradeQuality(l.grade) === 'poor' ? { mudakku: true } : {}), unsold: u, wasted: w,
      boxes: u.boxes + w.boxes, bags: u.bags + w.bags, kgMilli: u.kgMilli + w.kgMilli + u.looseMilli + w.looseMilli, packMilli: w.packMilli + closingNow(l, u), closingMilli: closingNow(l, u), snap: { soldBoxes: (l.stored || l).soldBoxes || 0, soldBags: (l.stored || l).soldBags || 0, soldMilli: (l.stored || l).soldMilli || 0, soldLooseMilli: l.soldLooseMilli || 0, openedBags: l.openedBags || 0, openedBoxes: l.openedBoxes || 0 } };
  })).filter(r => r.boxes > 0 || r.bags > 0 || r.kgMilli > 0);
  const items = new Map((await VegItem.find({ id: { $in: [...new Set(rows.map(r => r.itemId))] } }).select('id basicBoxPaise basicBagPaise basicKgPaise').lean()).map(i => [i.id, i]));
  for (const r of rows) { const i = items.get(r.itemId) || {}; Object.assign(r, { boxRatePaise: i.basicBoxPaise || 0, bagRatePaise: i.basicBagPaise || 0, kgRatePaise: i.basicKgPaise || 0 }); }
  return rows;
}
const leftoverRow = ({ snap, ...r }) => ({ ...r, amountPaise: r.boxes * r.boxRatePaise + r.bags * r.bagRatePaise + V.lineAmount(r.kgMilli, r.kgRatePaise) });
// Releases the leftover a Patti paid (a failed save or a cancel): the load line is no longer marked paid (its boxes were never taken out of stock), and what
// was sold of it since (kept stock) is the farmer's sale again, for their next Patti.
async function releaseLeftover(p, refs) {
  if ((refs || []).length) {
    await VegDaySale.updateMany({ keptPattiId: p.id }, { $set: { keptPattiId: '' } });
    await VegArrival.updateMany({ 'lines.keptPattiId': p.id }, { $set: { 'lines.$[l].keptPattiId': '' } }, { arrayFilters: [{ 'l.keptPattiId': p.id }] });
  }
  for (const r of refs || []) await VegLoadInvoice.updateOne({ id: r.loadId }, { $set: { 'lines.$[l].leftPattiId': '' }, $inc: {
    'lines.$[l].keptBoxes': -(r.keptBoxes || 0), 'lines.$[l].keptBags': -(r.keptBags || 0), 'lines.$[l].keptMilli': -(r.keptMilli || 0), 'lines.$[l].keptLooseMilli': -(r.keptLooseMilli || 0) } }, { arrayFilters: [{ 'l.lineId': r.lineId, 'l.leftPattiId': p.id }] });
}
// The arrival lines asked for ("arrivalId|lineId" or { arrivalId, lineId }), as the skip list of waiting(): their sales are paid with the line, not as sale rows.
const skipOf = rows => ({ batches: new Set(rows.flatMap(r => r.batchIds)), lines: new Set(rows.map(r => r.arrivalId + '|' + r.lineId)) });
const pickArrivals = (all, want) => { const by = new Map(all.map(r => [r.arrivalId + '|' + r.lineId, r])); return want.map(k => by.get(k)); };

// Undoes stock bought on a Patti (a failed save or a cancel): the shop's batch goes (only while none of it has moved), the farmer's batch gets it back, the counter line is freed.
async function returnStock(p, refs, by, why) {
  for (const s of [...refs].reverse()) {
    if (s.batchId) {
      const nb = await VegBatch.findOne({ id: s.batchId }).lean();
      if (nb && nb.status === 'open') {
        const inn = await VegMove.findOne({ batchId: nb.id, type: 'transfer_in', reversedBy: { $in: ['', null] } }).lean();
        if (inn) await S.reverseMove(inn.id, { reason: why, by });
        await VegBatch.updateOne({ id: nb.id }, { $set: { status: 'cancelled' } });
      }
    }
    if (s.swapped) await VegArrival.updateOne({ id: s.arrivalId }, { $set: { 'lines.$[l].batchId': s.fromBatchId } }, { arrayFilters: [{ 'l.lineId': s.lineId, 'l.batchId': s.batchId }] });
    if (s.outMoveId) await S.reverseMove(s.outMoveId, { reason: why, by });
    if (s.claimed && !(await VegPatti.exists({ id: { $ne: p.id }, status: 'confirmed', stockRefs: { $elemMatch: { arrivalId: s.arrivalId, lineId: s.lineId } } })))
      await VegArrival.updateOne({ id: s.arrivalId }, { $set: { 'lines.$[l].billStatus': '', 'lines.$[l].invoiceNo': '' } }, { arrayFilters: [{ 'l.lineId': s.lineId, 'l.billStatus': 'in_patti' }] });
  }
}

// GET /veg/farmer-patti/queue?date: the farmers with sold vegetables (up to that day; today by default) or stock not billed, waiting for a Patti.
// Where each arrival waiting for the Patti came from: its number, vegetable, kg, boxes and bags, and the load invoice it was sold from (none when the arrival
// did not pick its load line), so the waiting list says which load the arrivals' kg belong to.
async function arrivalSources(arr) {
  if (!arr.length) return [];
  const ids = [...new Set(arr.map(r => r.loadId).filter(Boolean))];
  const lis = new Map((ids.length ? await VegLoadInvoice.find({ id: { $in: ids } }).select('id no loadNo date').lean() : []).map(x => [x.id, x]));
  return arr.map(r => { const li = lis.get(r.loadId); return { no: r.no, date: r.date, itemName: r.itemName, qtyMilli: r.qtyMilli, trays: r.trays || 0, bags: r.bags || 0, billStatus: r.billStatus || '', invoiceNo: r.invoiceNo || '',
    loadId: li ? li.id : '', loadInvoiceNo: li ? li.no : '', loadNo: li ? li.loadNo || '' : '', loadDate: li ? li.date : '' }; });
}
exports.queue = async (req, res) => {
  const upTo = req.query.date ? dateOf(req.query.date, 'The date') : require('../utils/dates').today(), only = req.query.only === '1';   // only=1: just the sales of that one date (not the earlier days)
  // One date: only the farmers with stock of that day (and Sales entry / Retail lines from that day on). All dates: every farmer with stock or open lines.
  const batches = only ? [] : await VegBatch.find({ source: 'arrival' }).select('vendorId').lean(), dayLines = only ? [] : await VegDaySale.find({ status: 'open', pattiId: '' }).select('vendorId').lean();   // a farmer with only Sales entry / Retail bill sales is listed too
  const ofDay = only ? await farmersOfDay(upTo, { daySales: true }) : [];
  const loadFarmers = (await VegLoadInvoice.find({ status: 'posted', ...(only ? { date: upTo } : {}) }).select('lines.vendorId lines.leftPattiId').limit(500).lean()).flatMap(x => x.lines.filter(l => !l.leftPattiId).map(l => l.vendorId));   // a farmer with load leftover too
  const ids = [...new Set([...batches.map(b => b.vendorId), ...dayLines.map(l => l.vendorId), ...loadFarmers, ...ofDay])].filter(Boolean);
  // Each farmer's figures, a few farmers at a time (one after another took minutes).
  const out = (await mapLimit(ids, 8, async id => {
    const rows = await waiting(id, upTo, { withDay: true, ...(only ? { on: upTo, later: true } : { anyDate: true }) }), unsold = await unsoldOf(id, only ? upTo : ''), arr = await arrivalsOf(id, only ? upTo : ''), lo = await leftoverOf(id, only ? upTo : '');   // only=1: the arrivals and unsold stock of that date too; otherwise any date (a Patti can be made of unsold stock before any bill: the stock is then the shop's, billed later)
    if (!rows.length && !unsold.length && !arr.length && !lo.length) return null;
    const f = await VegParty.findOne({ id }).select('id name shopNo place').lean(), lc = await require('../services/vegLoadCheck').loadCheck(id, upTo);   // the Patti date's loads: do they add up?
    return ({ vendorId: id, loadCheck: { vegetables: lc.length, problems: lc.filter(r => !r.matches).map(r => r.itemName) }, farmer: f ? f.name : '', farmerCode: f ? f.shopNo : '', place: f ? f.place : '', qtyMilli: rows.reduce((s, r) => s + r.saleQtyMilli, 0), valuePaise: rows.reduce((s, r) => s + r.saleValuePaise, 0),
      lastDate: rows.reduce((d, r) => (r.lastDate > d ? r.lastDate : d), ''), unsoldMilli: unsold.reduce((s, r) => s + r.qtyMilli, 0), arrivalsMilli: arr.reduce((s, r) => s + r.qtyMilli, 0),
      arrivals: await arrivalSources(arr) });
  })).filter(Boolean);
  res.json({ farmers: out.sort((a, b) => a.farmer.localeCompare(b.farmer)) });
};

// GET /veg/farmer-patti/overdue: farmers with sales of EARLIER days (before today) not yet in a Patti, for the Dashboard banner. Each with the oldest
// sale day waiting, the kg and the sale value; the oldest first.
exports.overdue = async (req, res) => {
  const D = require('../utils/dates'), yesterday = D.addDays(D.today(), -1);
  const batches = await VegBatch.find({ source: 'arrival', date: { $lte: yesterday } }).select('vendorId').lean(), dayLines = await VegDaySale.find({ status: 'open', pattiId: '', date: { $lte: yesterday } }).select('vendorId').lean();
  const out = (await mapLimit([...new Set([...batches.map(b => b.vendorId), ...dayLines.map(l => l.vendorId)])], 8, async id => {   // a few farmers at a time
    const rows = await waiting(id, yesterday, { withDay: true, daily: true });   // the sales up to yesterday, one row per vegetable per day
    if (!rows.length) return null;
    const f = await VegParty.findOne({ id }).select('id name shopNo place').lean();
    return ({ vendorId: id, farmer: f ? f.name : '', farmerCode: f ? f.shopNo : '', place: f ? f.place : '', oldestDate: rows.reduce((d, r) => (!d || (r.saleDate && r.saleDate < d) ? r.saleDate || d : d), ''),
      days: new Set(rows.map(r => r.saleDate).filter(Boolean)).size, qtyMilli: rows.reduce((s, r) => s + r.saleQtyMilli, 0), valuePaise: rows.reduce((s, r) => s + r.saleValuePaise, 0) });
  })).filter(Boolean);
  res.json({ upTo: yesterday, farmers: out.sort((a, b) => (a.oldestDate || '').localeCompare(b.oldestDate || '') || a.farmer.localeCompare(b.farmer)) });
};

// GET /veg/farmer-patti/prepare?vendorId&date: what the Patti would be made of, for the form.
exports.prepare = async (req, res) => {
  const f = await farmer404(req.query.vendorId), date = dateOf(req.query.date, 'The Patti date'), settings = await S.vegSettings();
  // arrivals=arrivalId|lineId,…: the arrival lines ticked to be paid whole; their sales are left out of the rows (paid with the line).
  const on = req.query.only === '1' ? date : '';   // a Patti of one day: only that date's sales, arrivals and unsold stock
  const arrivals = await arrivalsOf(f.id, on), ticked = pickArrivals(arrivals, String(req.query.arrivals || '').split(',').filter(Boolean)).filter(Boolean);
  const rows = await waiting(f.id, date, { average: req.query.average === '1', withDay: req.query.average !== '1', daily: req.query.average !== '1', ...(req.query.only === '1' ? { on: date, later: true } : { anyDate: true }), ...(ticked.length ? { skip: skipOf(ticked) } : {}) });
  // The weights and rates saved on Patti rate fixing for each row's sale date (Save rates): its Patti kg and rate, and a line more for each further weight and rate.
  const fixes = await require('../models').VegRateFix.find({ vendorId: f.id, saleDate: { $in: [...new Set(rows.map(r => r.saleDate).filter(Boolean))] } }).sort({ key: 1 }).lean();
  const fixedOf = r => fixes.filter(x => x.saleDate === r.saleDate && String(x.itemId) === String(r.itemId) && !!x.mudakku === !!r.mudakku && !!x.byBox === !!r.byBox)
    .sort((x, y) => (y.whole ? 1 : 0) - (x.whole ? 1 : 0)).flatMap(x => x.pairs.map(y => ({ qtyMilli: y.qtyMilli, ratePaise: y.ratePaise, boxes: y.boxes || 0 })));
  const bal = (await A.partiesWithBalances({ id: f.id }))[0];
  res.json({ farmer: { id: f.id, name: f.name, shopNo: f.shopNo, place: f.place }, date, loadCheck: await require('../services/vegLoadCheck').loadCheck(f.id, date), rows: rows.map(({ refs, ...r }) => { const fx = fixedOf(r); return fx.length ? { ...r, fixed: fx } : r; }), unsold: (await unsoldOf(f.id, on)).map(unsoldRow), arrivals: arrivals.map(arrivalRow), leftover: (await leftoverOf(f.id, on)).map(leftoverRow), charges: await loadCharges(f.id, on), commissionPct: settings.commissionPct || '10',
    // cooly / postage per box and bag: the rates in Settings; blank = the loads' own
    // bigBoxes: the farmer's big boxes on the loads of the Patti date (Load invoice: box size Big), at the cooly per big box
    ...await (async () => { const ls = (await VegLoadInvoice.find({ status: 'posted', date, 'lines.vendorId': f.id }).select('lines.vendorId lines.boxSize lines.packType lines.boxes lines.bags').lean()).flatMap(x => x.lines.filter(l => l.vendorId === f.id));
      // packLines: the farmer's load lines of the Patti date (pack type, size, boxes, bags) for the cooly by pack type; packTypes: their rates (Settings)
      return { bigBoxes: ls.filter(l => l.boxSize === 'big').reduce((u, l) => u + (l.boxes || 0), 0), packLines: ls.map(l => ({ packType: l.packType || '', boxSize: l.boxSize || '', boxes: l.boxes || 0, bags: l.bags || 0 })), packTypes: settings.packTypes || [] }; })(),
    packRates: { coolyBigBox: settings.coolyBigBoxRate || '', coolyBox: settings.coolyBoxRate || '', coolyBag: settings.coolyBagRate || '', postageBox: settings.postageBoxRate || '', postageBag: settings.postageBagRate || '' },   // the rates in Settings (one for every farmer)   // cooly / postage per box and bag (Settings): blank = the loads' own
    balancePaise: bal ? bal.duePaise : 0, advanceOutstandingPaise: await A.advanceOutstanding(f.id) });
};

// POST /veg/farmer-patti { vendorId, date?, commissionPct?, rows: [{ key, qty?, rate?, bags?, boxes? }], stock?: [{ itemId, qty?, rate?, bags?, boxes? }], freight?, cooly?, koni?, postage?, other? (the "Advance" deduction, once "Others"), cottonBox?, advance? (advance collected), note? }
// A row's Patti kg and rate are entered; left blank they are what was sold. The commission is a percentage of the goods. advance: Advance collected,
// the farmer's earlier advance recovered from this Patti (at most what is outstanding and the Patti's net payable); balance payable = net − advance − paid.
// Moves the chosen unsold stock of a farmer into the shop's own batches for a Patti (each move is guarded, so stock sold or moved meanwhile stops it: the caller puts back what was `took`).
// plan: [{ u (the unsold row), q (milli), rate, lineId, bags, boxes }]. `took` collects what was moved, for undoing.
async function transferStock(plan, { patti, farmerId, date, by, took }) {
  const stockPlan = plan;
  const ref = { kind: 'patti', id: patti.id, no: patti.pattiNo }, why = 'Unsold, bought on Patti ' + patti.pattiNo;
  for (const s of stockPlan) {
    let need = s.q;
    for (const { batch: bt, entryLine } of s.u.batches) {
      if (!need) break;
      const take = Math.min(need, bt.availableMilli), r = { fromBatchId: bt.id, outMoveId: '', batchId: '', arrivalId: entryLine ? entryLine.arrivalId : '', lineId: entryLine ? entryLine.lineId : '', claimed: false, qtyMilli: take };
      took.push(r);
      // A counter arrival's line not billed yet ("Patti now, bill later"): the farmer is paid on this Patti and the line stays for Billing (its shop, or the one chosen
      // there). Its whole kg is taken, and the line is pointed at the shop's new batch, so the bill takes from it and the farmer is not paid again for that sale.
      const swap = !!(entryLine && entryLine.open);
      if (swap && take < bt.availableMilli) fail(`${s.u.itemName}: an arrival is put in the Patti whole (${V.qtyText(bt.availableMilli)} kg of it is left). Enter at least that kg.`, 400);
      r.outMoveId = (await S.moveStock({ batchId: bt.id, qtyMilli: -take, type: 'transfer_out', date, ref, reason: why, by })).move.id;
      r.batchId = (await S.newBatch({ item: { id: bt.itemId, name: bt.itemName }, grade: bt.grade, date, source: 'purchase', pattiId: patti.id, lineId: s.lineId, vendorId: farmerId, parentBatchId: bt.id,
        arrivalId: swap ? entryLine.arrivalId : '', location: bt.location, inMilli: take, costPaise: V.lineAmount(take, s.rate), moveType: 'transfer_in', ref, by })).id;
      if (swap) {
        const c = await VegArrival.updateOne({ id: entryLine.arrivalId, status: { $ne: 'cancelled' }, lines: { $elemMatch: { lineId: entryLine.lineId, batchId: bt.id, billStatus: { $in: ['', null] } } } },
          { $set: { 'lines.$[l].batchId': r.batchId } }, { arrayFilters: [{ 'l.lineId': entryLine.lineId }] });
        if (!c.modifiedCount) fail(`${s.u.itemName}: that arrival was billed or changed just now. Open the farmer again.`, 409);
        r.swapped = true;
      }
      need -= take;
    }
    if (need > 0) fail(`${s.u.itemName}: some of the unsold stock was sold or moved just now. Open the farmer again.`, 409);
  }
}

// Puts arrival lines in Patti p: the line is marked paid in it (guarded: a line already paid stops it), its bill's sales and its Retail bill lines are paid in it.
async function claimArrivals(p, rows) {
  const refs = [], dayIds = [], arrivalRefs = [];
  for (const r of rows) {
    const c = await VegArrival.updateOne({ id: r.arrivalId, vendorId: p.vendorId, status: { $ne: 'cancelled' }, lines: { $elemMatch: { lineId: r.lineId, paidPattiId: { $in: ['', null] } } } },   // the Patti's own farmer's arrival only
      { $set: { 'lines.$[l].paidPattiId': p.id } }, { arrayFilters: [{ 'l.lineId': r.lineId }] });
    if (!c.modifiedCount) fail(`${r.itemName} (${r.no}) was put in another Patti just now. Open the farmer again.`, 409);
    arrivalRefs.push({ arrivalId: r.arrivalId, lineId: r.lineId, batchIds: r.batchIds, billed: !!r.billStatus });
    for (const inv of await VegInvoice.find({ status: 'posted', 'lines.parts.batchId': { $in: r.batchIds } }).select('id').lean()) {
      await VegInvoice.updateOne({ id: inv.id }, { $set: { 'lines.$[].parts.$[x].pattiId': p.id } }, { arrayFilters: [{ 'x.batchId': { $in: r.batchIds }, 'x.pattiId': { $in: ['', null] } }] });
      const now = await VegInvoice.findOne({ id: inv.id }).lean();
      refs.push(...now.lines.flatMap(l => l.parts).filter(x => x.pattiId === p.id && r.batchIds.includes(x.batchId)).map(x => ({ invoiceId: inv.id, moveId: x.moveId })));
    }
    const days = await VegDaySale.find({ arrivalId: r.arrivalId, arrivalLineId: r.lineId, status: 'open', pattiId: '' }).select('id').lean();
    if (days.length) { await VegDaySale.updateMany({ id: { $in: days.map(d => d.id) }, pattiId: '' }, { $set: { pattiId: p.id } }); dayIds.push(...days.map(d => d.id)); }
  }
  await VegPatti.updateOne({ id: p.id }, { $set: { arrivalRefs }, $push: { saleRefs: { $each: refs }, daySaleIds: { $each: dayIds } } });
}
// A Patti not saved or cancelled: its arrival lines are no longer paid in it (they may go in a Patti again). Their sales are freed with the Patti's own.
const freeArrivals = pattiId => VegArrival.updateMany({ 'lines.paidPattiId': pattiId }, { $set: { 'lines.$[l].paidPattiId': '' } }, { arrayFilters: [{ 'l.paidPattiId': pattiId }] });

async function make(req, b) {
  const by = req.user.username, date = dateOf(b.date, 'The Patti date'), settings = await S.vegSettings();
  await S.assertDayOpen(date, req.user);
  const f = await farmer404(b.vendorId);
  if (!f.active) fail(`${f.name} is inactive`);
  // Arrival lines paid whole on this Patti: { arrivalId, lineId, qty? (blank: its kg less rejected), rate? (blank: the arrival's price), bags?, boxes? }.
  const wantArr = Array.isArray(b.arrivals) ? b.arrivals.filter(x => x && x.arrivalId && x.lineId) : [];
  if (new Set(wantArr.map(x => x.arrivalId + '|' + x.lineId)).size !== wantArr.length) fail('The same arrival line is chosen twice');
  const dayOnly = b.on || (b.only ? date : '');   // a Patti of one day: its arrivals and unsold stock come from that date only
  const arrAll = wantArr.length ? await arrivalsOf(f.id, dayOnly) : [], arrRows = pickArrivals(arrAll, wantArr.map(x => x.arrivalId + '|' + x.lineId));
  const arrPlan = wantArr.map((x, i) => {
    const r = arrRows[i]; if (!r) fail('That arrival is paid in a Patti already, or is not this farmer\'s approved arrival. Open the farmer again.', 409);
    const q = x.qty === '' || x.qty == null ? r.qtyMilli : qty(x.qty, `the kg of ${r.itemName} (${r.no})`), rate = x.rate === '' || x.rate == null ? r.ratePaise : money(x.rate, `the rate of ${r.itemName} (${r.no})`, { zero: true });
    if (!(rate > 0)) fail(`Enter the rate for ${r.itemName} (${r.no})`);
    const out = { r, q, rate, lineId: lineIdOf(), bags: count(x.bags, `the bags of ${r.itemName}`), boxes: count(x.boxes, `the boxes of ${r.itemName}`) };
    pattiLimits(`${r.itemName} (${r.no})`, { q, maxMilli: r.qtyMilli, boxes: out.boxes, maxBoxes: r.trays || 0, bags: out.bags, maxBags: r.bags || 0 });
    return out;
  });
  const sold = await waiting(f.id, date, { average: !!b.average, withDay: !b.average || !!b.merge, daily: !b.average, ...(b.on || b.only ? { on: b.on || date, later: !b.on || !!b.fixing } : { anyDate: true }), ...(arrPlan.length ? { skip: skipOf(arrPlan.map(a => a.r)) } : {}) });   // only: just the sales of the Patti date
  // Unsold stock bought on this Patti: { itemId, qty? (blank: all of it), rate? (blank: the average it sold at) } per vegetable.
  const wantStock = Array.isArray(b.stock) ? b.stock.filter(x => x && x.itemId) : [];
  const sKey = x => String(x.itemId) + (x.mudakku ? '|mud' : '');   // Mudakku apart from the Good
  if (new Set(wantStock.map(sKey)).size !== wantStock.length) fail('The same vegetable is chosen twice in the unsold stock');
  const unsold = wantStock.length ? new Map((await unsoldOf(f.id, dayOnly)).map(r => [r.key, r])) : new Map();
  const stockPlan = wantStock.map(x => {
    const u = unsold.get(sKey(x)); if (!u) fail('That vegetable has no unsold stock of this farmer now. Open the farmer again.', 409);
    const q = x.qty === '' || x.qty == null ? u.qtyMilli : qty(x.qty, `the unsold kg of ${u.itemName}`), rate = x.rate === '' || x.rate == null ? u.avgRatePaise || u.arrivalRatePaise : money(x.rate, `the rate of ${u.itemName}`, { zero: true });
    if (q > u.qtyMilli) fail(`Only ${V.qtyText(u.qtyMilli)} kg of ${u.itemName} is unsold`, 409);
    if (!(rate > 0)) fail(`Enter the rate for the unsold ${u.itemName}`);
    return { u, q, rate, lineId: lineIdOf(), bags: count(x.bags, `the bags of ${u.itemName}`), boxes: count(x.boxes, `the boxes of ${u.itemName}`) };
  });
  // Load leftover paid on this Patti, like an arrival row: { loadId, lineId, qty (kg), rate (₹/kg), bags?, boxes? } — one line at kg × rate, its bags and boxes
  // no more than are left. (Older screens: { boxRate?, bagRate?, kgRate? } per unit, blank: the vegetable's basic prices.)
  const wantLeft = Array.isArray(b.leftover) ? b.leftover.filter(x => x && x.loadId && x.lineId) : [];
  const loAll = wantLeft.length ? new Map((await leftoverOf(f.id, dayOnly)).map(r => [r.key, r])) : new Map();
  const leftPlan = wantLeft.map(x => {
    const r = loAll.get(x.loadId + '|' + x.lineId); if (!r) fail('That load leftover is paid in a Patti already, or is not this farmer\'s. Open the farmer again.', 409);
    const rate = (v, d, w) => (v === '' || v == null ? d : money(v, `the leftover rate per ${w} of ${r.itemName}`, { zero: true }));
    if (!(x.qty === '' || x.qty == null)) {   // like an arrival row: kg, rate per kg, bags, boxes
      const q = qty(x.qty, `the leftover kg of ${r.itemName} (load ${r.no})`), kr = money(x.rate, `the leftover rate per kg of ${r.itemName} (load ${r.no})`);
      const bags = count(x.bags, `the leftover bags of ${r.itemName}`), boxes = count(x.boxes, `the leftover boxes of ${r.itemName}`);
      pattiLimits(`${r.itemName} leftover (${r.no})`, { q, maxMilli: r.boxes || r.bags ? 0 : r.kgMilli || 0, boxes, maxBoxes: r.boxes || 0, bags, maxBags: r.bags || 0 });
      return { r, perKg: { q, rate: kr, bags, boxes } };
    }
    const p = { r, box: rate(x.boxRate, r.boxRatePaise, 'box'), bag: rate(x.bagRate, r.bagRatePaise, 'bag'), kg: rate(x.kgRate, r.kgRatePaise, 'kg') };
    if ((r.boxes && !(p.box > 0)) || (r.bags && !(p.bag > 0)) || (r.kgMilli && !(p.kg > 0))) fail(`Enter the leftover price of ${r.itemName} (load ${r.no}), or its basic price in Vegetables`);
    return p;
  });
  if (!sold.length && !stockPlan.length && !arrPlan.length && !leftPlan.length) fail('Nothing sold of this farmer is waiting for a Patti');
  const edits = new Map((Array.isArray(b.rows) ? b.rows : []).map(r => [String(r && r.key), r]));
  // Patti rate fixing (merge): one line per vegetable, all its sales together (good and Mudakku, bills and Sales entry lines): the Patti weight and rate 1 (blank: the kg
  // sold at the average rate) and, when entered, weight and rate 2. Lines sold by the box stay on their own (their quantity is boxes).
  const overOk = require('../services/pastDate').superFor(req.user, 'veg');   // the Super Admin / Vegetable Head may put more kg on the Patti than was sold
  const capOf = overOk ? await arrivalsCap(b.on || date, f.id, sold) : () => 0;   // ... up to what came in that day, never above
  const lines = b.merge ? mergedLines(sold, b.mergeEdits || {}, f, overOk, capOf) : sold.flatMap((r, i) => {
    const e = edits.get(r.key) || {}, n = i + 1;
    const q = e.qty === '' || e.qty == null ? r.saleQtyMilli : qty(e.qty, `the Patti kg on line ${n}`), rate = e.rate === '' || e.rate == null ? r.saleRatePaise : money(e.rate, `the Patti rate on line ${n}`, { zero: true });
    const bags = b.fixing && (e.bags === '' || e.bags == null) ? r.bags || 0 : count(e.bags, `the bags on line ${n}`), boxes = b.fixing && (e.boxes === '' || e.boxes == null) ? r.boxes || 0 : count(e.boxes, `the boxes on line ${n}`);   // rate fixing: the boxes and bags of its sales
    // more: further weights and rates of the same sales (fixed on Patti rate fixing: 750 kg at ₹80, then 600 kg at ₹85): a line each, all of them within what was sold.
    const more = (Array.isArray(e.more) ? e.more : []).filter(y => y && !((y.qty === '' || y.qty == null) && (y.rate === '' || y.rate == null))).slice(0, 10).map((y, k) => ({
      q: qty(y.qty, `the Patti kg ${k + 2} on line ${n}`), rate: money(y.rate, `the Patti rate ${k + 2} on line ${n}`, { zero: true }), boxes: y.boxes === '' || y.boxes == null ? 0 : count(y.boxes, `the boxes ${k + 2} on line ${n}`) }));
    const allBoxes = boxes + more.reduce((t, y) => t + y.boxes, 0);
    pattiLimits(`Line ${n} (${r.itemName})`, { q: q + more.reduce((t, y) => t + y.q, 0), maxMilli: overOk ? Math.max(r.saleQtyMilli, capOf(r.itemId, r.mudakku)) : r.saleQtyMilli, boxes: allBoxes, maxBoxes: r.boxes || 0, bags, maxBags: r.bags || 0, byBox: r.byBox });
    const line = (lq, lr, lbags, lboxes) => ({ lineId: lineIdOf(), itemId: r.itemId, itemName: r.itemName, grade: 'A', billedMilli: lq, receivedMilli: lq, rejectedMilli: 0, ratePaise: lr, saleQtyMilli: r.saleQtyMilli, saleRatePaise: r.saleRatePaise,
      trays: lbags, boxes: lboxes, maxBoxes: r.boxes || 0, maxBags: r.bags || 0, limits: true, ...(r.mudakku ? { mudakku: true } : {}), inspection: { status: 'passed' } });
    return [line(q, rate, bags, boxes), ...more.map(y => line(y.q, y.rate, 0, y.boxes))];
  });
  for (const s of arrPlan) lines.push({ lineId: s.lineId, itemId: s.r.itemId, itemName: s.r.itemName, grade: 'A', billedMilli: s.q, receivedMilli: s.q, rejectedMilli: 0, ratePaise: s.rate, saleQtyMilli: s.r.qtyMilli, saleRatePaise: s.r.ratePaise,
    fromArrival: true, arrivalId: s.r.arrivalId, arrivalLineId: s.r.lineId, trays: s.bags, boxes: s.boxes, maxBoxes: s.r.trays || 0, maxBags: s.r.bags || 0, limits: true, ...(s.r.mudakku ? { mudakku: true } : {}), inspection: { status: 'passed' } });
  for (const s of stockPlan) lines.push({ lineId: s.lineId, itemId: s.u.itemId, itemName: s.u.itemName, grade: 'A', billedMilli: s.q, receivedMilli: s.q, rejectedMilli: 0, ratePaise: s.rate, saleQtyMilli: 0, saleRatePaise: s.u.avgRatePaise, fromStock: true, trays: s.bags, boxes: s.boxes, ...(s.u.mudakku ? { mudakku: true } : {}), inspection: { status: 'passed' } });
  // A leftover line per unit: boxes and bags counted (their "kg" is the count, as for boxes sold on a Retail bill), at the rate per box or bag; kg at the rate per kg.
  for (const s of leftPlan.filter(x => x.perKg)) { const k = s.perKg;
    lines.push({ lineId: lineIdOf(), itemId: s.r.itemId, itemName: s.r.itemName, grade: 'A', billedMilli: k.q, receivedMilli: k.q, rejectedMilli: 0, ratePaise: k.rate,
      saleQtyMilli: 0, saleRatePaise: k.rate, fromLeftover: true, trays: k.bags, boxes: k.boxes, maxBoxes: s.r.boxes || 0, maxBags: s.r.bags || 0, limits: true, ...(s.r.mudakku ? { mudakku: true } : {}), inspection: { status: 'passed' } }); }   // limits: editing the Patti keeps them too
  for (const s of leftPlan.filter(x => !x.perKg)) for (const [n, rate, w, kgLike] of [[s.r.boxes, s.box, 'boxes', false], [s.r.bags, s.bag, 'bags', false], [s.r.kgMilli, s.kg, 'kg', true]]) if (n > 0)
    lines.push({ lineId: lineIdOf(), itemId: s.r.itemId, itemName: `${s.r.itemName} · leftover ${kgLike ? '' : n + ' ' + w + ' '}(${s.r.no})`.replace('  ', ' '), grade: 'A', billedMilli: kgLike ? n : n * 1000, receivedMilli: kgLike ? n : n * 1000, rejectedMilli: 0, ratePaise: rate,
      saleQtyMilli: 0, saleRatePaise: rate, fromLeftover: true, trays: w === 'bags' ? n : 0, boxes: w === 'boxes' ? n : 0, ...(s.r.mudakku ? { mudakku: true } : {}), inspection: { status: 'passed' } });
  const pctText = b.commissionPct === '' || b.commissionPct == null ? settings.commissionPct || '10' : String(b.commissionPct);
  if (!/^\d+(\.\d{1,2})?$/.test(pctText) || Number(pctText) > 100) fail('The commission is a percentage from 0 to 100 (at most 2 decimals)');
  const goods = lines.reduce((s, l) => s + V.lineAmount(l.receivedMilli, l.ratePaise), 0), bp = Math.round(Number(pctText) * 100);
  const commission = Number((BigInt(goods) * BigInt(bp) + 5000n) / 10000n);
  const ded = [['Freight', 'freight'], ['Cooly', 'cooly'], ['Koni', 'koni'], ['Postage', 'postage'], ['Advance', 'other'], ['Cotton box', 'cottonBox']].map(([label, k]) => ({ label, type: 'vendor_expense', amountPaise: money(b[k], `the ${label.toLowerCase()}`, { zero: true }) }));
  const charges = [...(commission > 0 ? [{ label: `Commission @ ${pctText}%`, type: 'commission', amountPaise: commission }] : []), ...ded.filter(c => c.amountPaise > 0)];
  const fig = V.pattiFigures({ lines, charges }, { amountOn: 'received' }), problems = V.pattiProblems({ lines, charges }, fig);
  if (problems.length) fail(problems[0], 400, { errors: problems });
  // The advance taken back on this Patti: as given; not given at all (Patti rate fixing), the farmer's advance outstanding, as much as the Patti amount allows.
  const outstanding = await A.advanceOutstanding(f.id), advancePaise = b.advance === undefined ? Math.max(0, Math.min(outstanding, fig.netPayablePaise)) : money(b.advance, 'the advance collected', { zero: true });
  if (advancePaise > outstanding) fail(outstanding > 0 ? `The advance collected is more than ${f.name}'s outstanding advance (₹${(outstanding / 100).toFixed(2)})` : `${f.name} has no advance outstanding`);
  if (advancePaise > fig.netPayablePaise) fail('The advance collected is more than the Patti amount');
  const allRefs = sold.flatMap(r => r.refs), refs = allRefs.filter(r => r.invoiceId), dayIds = allRefs.filter(r => r.daySaleId).map(r => r.daySaleId), lc = await loadCharges(f.id, b.on || ''), transportIds = lc.transportIds;
  const { no } = await S.nextVegNo('patti'), took = [];
  const p = (await VegPatti.create({ pattiNo: no, date, vendorId: f.id, source: 'sales', saleDate: b.on || '', commissionPct: pctText, lines, charges, status: 'confirmed', phase: b.closed ? 'closed' : 'open', amountOn: 'received', figures: buy.stripFig(fig), saleRefs: refs, daySaleIds: dayIds, transportIds, advancePaise,
    confirmedBy: by, confirmedAt: stamp(), note: text(b.note, 300), createdBy: by })).toObject();
  try {
    // Each sold line is claimed for this Patti in one step; one already paid elsewhere (a Patti made at the same moment) stops this one.
    const byInvoice = new Map();
    for (const r of refs) byInvoice.set(r.invoiceId, [...(byInvoice.get(r.invoiceId) || []), r.moveId]);
    for (const [invoiceId, moveIds] of byInvoice) await VegInvoice.updateOne({ id: invoiceId }, { $set: { 'lines.$[].parts.$[p].pattiId': p.id } }, { arrayFilters: [{ 'p.moveId': { $in: moveIds }, 'p.pattiId': { $in: ['', null] } }] });
    const claimed = await VegInvoice.find({ id: { $in: [...byInvoice.keys()] } }).lean();
    const got = claimed.reduce((s, inv) => s + inv.lines.reduce((t, l) => t + l.parts.filter(x => x.pattiId === p.id).length, 0), 0);
    if (refs.length && got !== refs.length) fail('Some of these sales were paid in another Patti just now. Open the farmer again.', 409);
    // The Sales entry / Retail bill lines of the Patti are claimed in one step too.
    if (dayIds.length) { const dg = await VegDaySale.updateMany({ id: { $in: dayIds }, status: 'open', pattiId: '' }, { $set: { pattiId: p.id } }); if (dg.modifiedCount !== dayIds.length) fail('Some of these sales were put in another Patti, changed or deleted just now. Open the farmer again.', 409); }
    // Two Pattis collecting the same advance at the same moment: the one that takes it below zero is undone.
    if (advancePaise && (await A.advanceOutstanding(f.id, { raw: true })) < 0) fail('That advance was collected in another Patti just now. Open the farmer again.', 409);
    if (transportIds.length) await VegTransport.updateMany({ id: { $in: transportIds }, pattiId: '' }, { $set: { pattiId: p.id, status: 'received' } });
    // The vehicle rent of the farmer's loads (the day's, for a Patti of one day) is in the freight deducted: it is taken, once.
    const freightTaken = (ded.find(c => c.label === 'Freight') || {}).amountPaise || 0;
    if (lc.rentPaise > 0 && freightTaken >= lc.rentPaise) { await require('../services/vegRent').take(lc.rentShares, f.id, p.id); await VegPatti.updateOne({ id: p.id }, { $set: { rentTakes: lc.rentShares.map(r => ({ loadId: r.loadId, amountPaise: r.amountPaise })) } }); }
    // The unsold stock: out of the farmer's batches (oldest first) into batches of the shop's own. A counter arrival's line is claimed first (so Billing and the Retail bill
    // no longer take it); each move is guarded, so stock sold or moved meanwhile stops this Patti and everything is put back.
    await transferStock(stockPlan, { patti: { id: p.id, pattiNo: no }, farmerId: f.id, date, by, took });
    if (took.length) await VegPatti.updateOne({ id: p.id }, { $set: { stockRefs: took } });
    // The arrival lines paid whole: each claimed in one step (another Patti at the same moment stops this one); the sales already made of it are paid here,
    // and a bill made of it later goes into this Patti (the line's paidPattiId, as Billing does after a deleted bill).
    if (arrPlan.length) await claimArrivals(p, arrPlan.map(a => a.r));
    // The load leftover: each line claimed in one step (as it was when listed) and paid; what is still unsold stays in Load stock, to be sold.
    const leftRefs = [];
    for (const s of leftPlan) {
      const r = s.r, sn = r.snap, at = v => (v ? v : { $in: [0, null] }), u = r.unsold;
      const k = { keptBoxes: u.boxes, keptBags: u.bags, keptMilli: u.kgMilli, keptLooseMilli: u.looseMilli };
      const c = await VegLoadInvoice.updateOne({ id: r.loadId, status: 'posted', lines: { $elemMatch: { lineId: r.lineId, leftPattiId: { $in: ['', null] }, soldBoxes: at(sn.soldBoxes), soldBags: at(sn.soldBags), soldMilli: at(sn.soldMilli), soldLooseMilli: at(sn.soldLooseMilli), openedBags: at(sn.openedBags), openedBoxes: at(sn.openedBoxes) } } },
        { $set: { 'lines.$[l].leftPattiId': p.id }, $inc: {   // paid, but not cleared: the boxes stay in Load stock to sell (kept* only marks what the Patti paid)
          'lines.$[l].keptBoxes': k.keptBoxes, 'lines.$[l].keptBags': k.keptBags, 'lines.$[l].keptMilli': k.keptMilli, 'lines.$[l].keptLooseMilli': k.keptLooseMilli } }, { arrayFilters: [{ 'l.lineId': r.lineId }] });
      if (!c.modifiedCount) fail(`${r.itemName} of load ${r.no} was sold or changed just now. Open the farmer again.`, 409);
      leftRefs.push({ loadId: r.loadId, lineId: r.lineId, ...k });
      await VegPatti.updateOne({ id: p.id }, { $set: { leftRefs } });
    }
  } catch (e) {
    await releaseLeftover(p, (await VegPatti.findOne({ id: p.id }).select('leftRefs').lean() || {}).leftRefs);
    await returnStock(p, took, by, 'Patti not saved');
    await VegInvoice.updateMany({ 'lines.parts.pattiId': p.id }, { $set: { 'lines.$[].parts.$[p].pattiId': '' } }, { arrayFilters: [{ 'p.pattiId': p.id }] });
    await VegDaySale.updateMany({ pattiId: p.id }, { $set: { pattiId: '' } });
    await freeArrivals(p.id);
    await VegPatti.updateOne({ id: p.id }, { $set: { status: 'cancelled', cancelReason: 'Not saved: ' + text(e.message, 150), cancelledBy: by, cancelledAt: stamp() } });
    throw e;
  }
  await require('./vegEntryController').closeFinished(f.id);
  const audit = { entityId: p.id, next: { pattiNo: no, farmer: f.name, ...(arrPlan.length ? { arrivalsPaid: arrPlan.map(s => `${s.r.no} ${s.r.itemName} ${V.qtyText(s.q)} kg @ ${(s.rate / 100).toFixed(2)}`) } : {}), ...(stockPlan.length ? { unsoldBought: stockPlan.map(s => `${s.u.itemName} ${V.qtyText(s.q)} kg @ ${(s.rate / 100).toFixed(2)}`) } : {}), goodsPaise: fig.goodsPaise, netPayablePaise: fig.netPayablePaise, advancePaise, balancePayablePaise: fig.netPayablePaise - advancePaise, commissionPct: pctText, lines: lines.length } };
  return { audit, view: await buy.pattiView(await VegPatti.findOne({ id: p.id }).lean(), settings) };
}
// The Farmer Patti is saved only when the Load check of the Patti date matches: every box and bag the farmer loaded that day is sold (arrivals, Retail
// bills), written off, opened or left, and none sold twice. A Patti made on figures that do not add up would pay the farmer wrongly.
exports.create = async (req, res) => {
  const b = req.body || {}, date = dateOf(b.date, 'The Patti date');
  const bad = (await require('../services/vegLoadCheck').loadCheck(String(b.vendorId || ''), date)).filter(r => !r.matches);
  if (bad.length) fail(`The Load check of ${date.split('-').reverse().join('/')} does not match for ${bad.map(r => r.itemName).join(', ')}: correct the arrivals, Retail bills or Load stock first, then save the Patti`, 409, { code: 'load_check', items: bad.map(r => r.itemName) });
  const r = await make(req, b);
  res.locals.audit = r.audit;
  res.status(201).json(r.view);
};

// Patti rate fixing (the day sheet's page) makes the Pattis of the day's arrival sales through this: one line per vegetable at the average rate (or the rate entered),
// the farmer's load charges taken off as in the Farmer Patti, the commission as entered. edits: { [row key (itemId, or itemId|mud for Mudakku)]: { qty1, rate1 } }.
const rupees = paise => (paise / 100).toFixed(2);
// The kg that came in that day for a farmer's vegetable (every arrival less rejected, and the day's Sales entry / Retail lines, as Patti rate fixing's panel adds
// them): the most the Super Admin / Vegetable Head may put on the Patti when it is more than was sold.
async function arrivalsCap(day, vendorId, rows) {
  const caps = new Map();
  for (const k of new Set(rows.map(r => String(r.itemId) + (r.mudakku ? '|mud' : '')))) {
    const [itemId, m] = k.split('|');
    caps.set(k, ((await require('./vegDaySheetController').rateFixingDetailOf(day, vendorId, itemId, m === 'mud')).totals || {}).kgMilli || 0);
  }
  return (itemId, mud) => caps.get(String(itemId) + (mud ? '|mud' : '')) || 0;
}
exports.arrivalsCap = arrivalsCap;
function mergedLines(sold, edits, f, overOk = false, capOf = () => 0) {
  const by = new Map(), bl = v => v === undefined || v === '' || v === null;
  for (const r of sold) {
    // Mudakku (Poor / Average) is a line of its own: it sells at its own prices, so its weight and rate are fixed apart from the Good.
    const mud = !!r.mudakku, k = String(r.itemId) + (mud ? '|mud' : '') + (r.byBox ? '|box' : '') + (r.whole ? '|whole' : ''), g = by.get(k) || { itemId: String(r.itemId), itemName: r.itemName, mud, byBox: !!r.byBox, whole: !!r.whole, q: 0, v: 0, boxes: 0, bags: 0 };
    g.q += r.saleQtyMilli; g.v += r.saleValuePaise; g.boxes += r.boxes || 0; g.bags += r.bags || 0; by.set(k, g);
  }
  const lines = [];
  for (const g of by.values()) {
    const e = edits[g.itemId + (g.mud ? '|mud' : '') + (g.byBox ? '|box' : '') + (g.whole ? '|whole' : '')] || {}, avg = g.q > 0 ? Math.round(g.v * 1000 / g.q) : 0, nm = `${f.name} · ${g.itemName}${g.mud ? ' Mudakku' : ''}`;
    const pairs = [{ q: bl(e.qty1) ? g.q : qty(e.qty1, `the Patti weight 1 of ${nm}`), p: bl(e.rate1) ? avg : money(e.rate1, `the Patti rate 1 of ${nm}`, { zero: true }) }];
    if (!bl(e.qty2) || !bl(e.rate2)) pairs.push({ q: qty(e.qty2, `the Patti weight 2 of ${nm}`), p: money(e.rate2, `the Patti rate 2 of ${nm}`, { zero: true }) });
    pattiLimits(nm, { q: pairs.reduce((s, x) => s + x.q, 0), maxMilli: overOk && !g.byBox ? Math.max(g.q, capOf(g.itemId, g.mud)) : g.q, byBox: g.byBox });
    // Two pairs with each one's boxes (a vegetable sold at two rates: 30 boxes at one, 20 at the other): the boxes go on their own lines, when they add up to the boxes
    // sold (bags are kept on the first line). Otherwise all of them on the first line, as before.
    const bx = [e.boxes1, e.boxes2].map(v => (bl(v) ? null : Number(v)));
    const splitBoxes = pairs.length === 2 && !g.bags && bx.every(v => Number.isInteger(v) && v >= 0) && bx[0] + bx[1] === g.boxes;
    const boxesOf = i => (splitBoxes ? bx[i] : i === 0 ? g.boxes : 0);
    pairs.forEach((x, i) => lines.push({ lineId: lineIdOf(), itemId: g.itemId, itemName: g.itemName, grade: 'A', billedMilli: x.q, receivedMilli: x.q, rejectedMilli: 0, ratePaise: x.p, saleQtyMilli: g.q, saleRatePaise: avg,
      trays: i === 0 ? g.bags : 0, boxes: boxesOf(i), maxBoxes: g.boxes, maxBags: g.bags, limits: true, ...(g.mud ? { mudakku: true } : {}), inspection: { status: 'passed' } }));
  }
  return lines;
}
// stock / leftover: the farmer's stock left of the sale date paid and cleared on the Patti too (as on the Farmer Patti: unsold arrival stock bought, load leftover kept).
exports.makeFixed = async (req, { vendorId, saleDate, pattiDate, commissionPct, edits, stock, leftover }) => {   // edits: { [itemId]: { qty1, rate1, qty2, rate2 } }
  const ch = await loadCharges(vendorId, saleDate);
  const r = await make(req, { vendorId, date: pattiDate, on: saleDate, fixing: true, merge: true, mergeEdits: edits || {}, average: true, closed: true, commissionPct, stock: stock || [], leftover: leftover || [], freight: rupees(ch.freightPaise), cooly: rupees(ch.coolyPaise), postage: rupees(ch.postagePaise),
    cottonBox: rupees(ch.cottonBoxPaise), other: rupees(ch.otherPaise), note: `Patti rate fixing · sales of ${saleDate}` });
  return r.view;
};
// The day's arrival sales not yet in a Patti, per farmer and vegetable at the average rate, and each farmer's load charges (what Confirm will take off).
exports.fixingRows = async date => {
  const rows = [], deductions = {}, ids = await farmersOfDay(date);   // only the farmers with stock of that day (every farmer ever, one by one, took minutes)
  const each = await mapLimit(ids, 8, async id => { const w = await waiting(id, date, { average: true, on: date, later: true }); return { id, w, ch: w.length ? await loadCharges(id, date) : null }; });
  for (const { id, w, ch } of each) {   // the sales of that day's stock (its loads and arrivals), billed that day or later
    if (!w.length) continue;
    deductions[id] = ch.freightPaise + ch.coolyPaise + ch.postagePaise + ch.cottonBoxPaise + ch.otherPaise;
    for (const r of w) rows.push({ key: `a|${id}|${r.itemId}${r.mudakku ? '|mud' : ''}${r.whole ? '|whole' : ''}`, rowKey: r.key, ...(r.mudakku ? { mudakku: true } : {}), ...(r.whole ? { whole: true } : {}), source: 'arrival', vendorId: id, itemId: r.itemId, itemName: r.itemName, qtyMilli: r.saleQtyMilli, valuePaise: r.saleValuePaise, avgRatePaise: r.saleRatePaise, boxes: (r.boxes || 0) + (r.bags || 0), rates: r.rates || [], lineIds: [] });   // the boxes and bags entered on its arrivals
  }
  return { rows, deductions };
};
// Takes a Patti made by rate fixing back (its sold lines and load charges freed), when a later farmer of the same Confirm fails.
exports.undoFixed = async pattiId => {
  // the stock left it paid and cleared: the load leftover back on its load lines, the arrival stock back to the farmer
  const pt = await VegPatti.findOne({ id: pattiId }).select('id leftRefs stockRefs').lean();
  if (pt) { await releaseLeftover(pt, pt.leftRefs); await returnStock(pt, pt.stockRefs || [], 'system', 'Patti not saved: another farmer of the same Confirm failed'); }
  await VegInvoice.updateMany({ 'lines.parts.pattiId': pattiId }, { $set: { 'lines.$[].parts.$[p].pattiId': '' } }, { arrayFilters: [{ 'p.pattiId': pattiId }] });
  await VegTransport.updateMany({ pattiId }, { $set: { pattiId: '', status: 'arrived' } });
  await require('../services/vegRent').free(pattiId);
  await VegDaySale.updateMany({ pattiId }, { $set: { pattiId: '' } });
  await VegPatti.updateOne({ id: pattiId }, { $set: { status: 'cancelled', cancelReason: 'Not saved: another farmer of the same Confirm failed', cancelledBy: 'system', cancelledAt: stamp() } });
};



// Cancels a Patti made from sales (an approver; nothing paid against it): its sold lines and its loads' charges are freed to be paid again.
// PUT /veg/farmer-patti/:id { reason, date?, rows: [{ lineId, qty?, rate?, bags?, boxes? }], commissionPct?, freight?, cooly?, koni?, postage?, other?, cottonBox?, advance?, note? }
// Edit a saved Patti made from sales: its date, the Patti kg and rate of each row, the commission and the deductions, the advance collected and the note. The sales and the unsold
// stock it holds can change too: a row of unsold stock bought on the Patti takes a new kg (the stock moves between the farmer and the shop) and rate (the shop's batch cost follows). What is left blank or not sent stays as saved. The amount is worked
// out again; it cannot go below what is already paid and collected. Every change is kept with the name and the reason.
const DEDUCTIONS = [['Freight', 'freight'], ['Cooly', 'cooly'], ['Koni', 'koni'], ['Postage', 'postage'], ['Advance', 'other'], ['Cotton box', 'cottonBox']];
// The sales a Patti took for some of its rows: the invoice sales and the Sales entry / Retail lines of the same vegetable and sale rate (a lone row of a vegetable takes the vegetable's sales at any rate).
async function salesOfRows(p, rows) {
  const refs = [], moveIds = new Set(), daySaleIds = new Set();
  const invs = new Map((await VegInvoice.find({ id: { $in: [...new Set((p.saleRefs || []).map(r => r.invoiceId))] } }).lean()).map(i => [i.id, i]));
  const days = await VegDaySale.find({ id: { $in: p.daySaleIds || [] } }).lean();
  const alone = it => p.lines.filter(l => !l.fromStock && String(l.itemId) === String(it)).length === 1;
  const mine = (item, rate) => rows.some(r => String(r.itemId) === String(item) && (r.saleRatePaise === rate || alone(item)));
  for (const r of p.saleRefs || []) {
    const inv = invs.get(r.invoiceId), l = inv && inv.lines.find(x => x.parts.some(y => y.moveId === r.moveId));
    if (l && mine(l.itemId, l.ratePaise)) { refs.push(r); moveIds.add(r.moveId); }
  }
  for (const d of days) if (mine(d.itemId, d.ratePaise)) daySaleIds.add(d.id);
  return { refs, moveIds, daySaleIds };
}
// The quality class of a sale, from its arrival line: 'mud' Mudakku (முடக்கு) when the arrival's quality was average, '' otherwise. Mudakku is a row of its
// own on the Patti, at the average rate of its own sales, and its Patti line is marked.
const QCLASS = q => (q === 'poor' || q === 'average' ? 'mud' : '');   // Poor is Mudakku (Average, from before Good/Poor only, too)
const QFLAG = c => (c === 'mud' ? { mudakku: true } : {});
const QKEY = c => (c ? '|' + c : '');
// The batches of arrival lines given from a load as whole boxes / bags (loadUnit box or bag): their sales are whole packs sold by their weight.
async function wholeBatches(batchIds) {
  const out = new Set(); if (!batchIds.length) return out;
  for (const a of await VegArrival.find({ 'lines.batchId': { $in: batchIds } }).select('lines.batchId lines.loadUnit').lean())
    for (const l of a.lines) if (l.batchId && ['box', 'bag'].includes(l.loadUnit)) out.add(l.batchId);
  return out;
}
async function classBatches(batchIds) {   // batch id → its arrival line's quality class (the rejected kg's own batch goes with it)
  const out = new Map(); if (!batchIds.length) return out;
  for (const a of await VegArrival.find({ $or: [{ 'lines.batchId': { $in: batchIds } }, { 'lines.rejectedBatchId': { $in: batchIds } }] }).select('lines.batchId lines.rejectedBatchId lines.quality').lean())
    for (const l of a.lines) { if (l.batchId) out.set(l.batchId, QCLASS(l.quality)); if (l.rejectedBatchId) out.set(l.rejectedBatchId, QCLASS(l.quality)); }
  return out;
}
// A Patti row's boxes and bags limit, raised to what the farmer's loads of the Patti date brought of that vegetable: a row whose arrivals were entered by kg only
// (no bags or boxes on the arrival) was kept to 0 bags, though the load invoice had them. Not for a split row, unsold stock bought or a load leftover (their own limits).
async function withLoadCaps(p) {
  const fits = l => l.limits && !l.splitLineId && !l.fromStock && !l.fromLeftover;
  if (p.source !== 'sales' || !(p.lines || []).some(fits)) return p.lines || [];
  const cap = new Map();
  for (const x of await VegLoadInvoice.find({ status: 'posted', date: p.date, 'lines.vendorId': p.vendorId }).select('lines.vendorId lines.itemId lines.boxes lines.bags').lean())
    for (const l of x.lines) if (l.vendorId === p.vendorId) { const c = cap.get(l.itemId) || { boxes: 0, bags: 0 }; c.boxes += l.boxes || 0; c.bags += l.bags || 0; cap.set(l.itemId, c); }
  return p.lines.map(l => { const c = fits(l) && cap.get(l.itemId); return c ? { ...l, maxBoxes: Math.max(l.maxBoxes || 0, c.boxes), maxBags: Math.max(l.maxBags || 0, c.bags) } : l; });
}
exports.withLoadCaps = withLoadCaps;
// Never more on a Patti than came in: its kg no more than was sold or received (less rejected), its boxes and bags no more than the arrivals brought.
function pattiLimits(what, { q, maxMilli, boxes, maxBoxes, bags, maxBags, byBox }) {
  if (maxMilli > 0 && q > maxMilli) fail(byBox ? `${what}: only ${Math.round(maxMilli / 1000)} box(es) were sold; the Patti cannot have more` : `${what}: only ${V.qtyText(maxMilli)} kg came in; the Patti kg cannot be more`, 400, { code: 'patti_over' });
  if (maxBoxes != null && boxes > maxBoxes) fail(maxBoxes ? `${what}: only ${maxBoxes} box(es) came in; the Patti cannot have more` : `${what}: no boxes came in`, 400, { code: 'patti_over' });
  if (maxBags != null && bags > maxBags) fail(maxBags ? `${what}: only ${maxBags} bag(s) came in; the Patti cannot have more` : `${what}: no bags came in`, 400, { code: 'patti_over' });
}
// Changing the farmer of a Patti: everything the Patti paid for goes to the new farmer with it — its arrivals (all their lines, with their stock and Retail bill
// lines), the load invoice lines it paid (with their Retail bill lines), their load charges and the Patti's own tray entries. Refused, before anything changes,
// when one of those is also paid in another Patti (cancel or edit that Patti first) or already belongs to another farmer. Returns the step that moves them.
async function farmerMove(p, to, { by, reason }) {
  const from = p.vendorId;
  const moves = (p.saleRefs || []).length ? await VegMove.find({ id: { $in: p.saleRefs.map(r => r.moveId) } }).select('batchId').lean() : [];
  const soldBatches = moves.length ? await VegBatch.find({ id: { $in: [...new Set(moves.map(m => m.batchId))] } }).select('arrivalId').lean() : [];
  const days = await VegDaySale.find({ $or: [{ id: { $in: p.daySaleIds || [] } }, { pattiId: p.id }] }).select('id arrivalId loadId loadLineId').lean();
  const arrivalIds = [...new Set([...(p.arrivalRefs || []).map(r => r.arrivalId), ...(p.stockRefs || []).map(r => r.arrivalId), ...soldBatches.map(b => b.arrivalId), ...days.map(d => d.arrivalId),
    ...p.lines.map(l => l.arrivalId)].filter(Boolean))];
  const loadLines = new Map([...days.filter(d => d.loadId).map(d => [d.loadId + '|' + d.loadLineId, { loadId: d.loadId, lineId: d.loadLineId }]), ...(p.leftRefs || []).map(r => [r.loadId + '|' + r.lineId, { loadId: r.loadId, lineId: r.lineId }])].values());
  const arrivals = await VegArrival.find({ id: { $in: arrivalIds } }).lean(), loads = await VegLoadInvoice.find({ id: { $in: [...new Set(loadLines.map(x => x.loadId))] } }).lean();
  const names = new Map((await VegParty.find({ id: { $in: [...new Set([from, to.id, ...arrivals.map(a => a.vendorId)])] } }).select('id name').lean()).map(x => [x.id, x.name]));
  for (const a of arrivals) if (a.vendorId !== from) fail(`Arrival ${a.no} is ${names.get(a.vendorId) || 'another farmer'}'s, not this Patti's farmer: correct it first`, 409);
  const lineOf = x => { const ld = loads.find(y => y.id === x.loadId), l = ld && ld.lines.find(y => y.lineId === x.lineId); return { ld, l }; };
  for (const x of loadLines) { const { ld, l } = lineOf(x); if (l && l.vendorId !== from) fail(`Load ${ld.no}: ${l.itemName} is ${names.get(l.vendorId) || 'another farmer'}'s, not this Patti's farmer`, 409); }
  // What else of these arrivals and load lines is paid in a Patti (it must be this one, or a cancelled one).
  const batchIds = (await VegBatch.find({ arrivalId: { $in: arrivalIds } }).select('id').lean()).map(b => b.id);
  const loadCond = loadLines.map(x => ({ loadId: x.loadId, loadLineId: x.lineId }));
  const [otherDays, invs, otherPattis] = await Promise.all([
    VegDaySale.find({ status: 'open', pattiId: { $nin: ['', null, p.id] }, $or: [{ arrivalId: { $in: arrivalIds } }, ...loadCond] }).select('pattiId').lean(),
    batchIds.length ? VegInvoice.find({ status: 'posted', 'lines.parts.batchId': { $in: batchIds } }).select('lines.parts').lean() : [],
    VegPatti.find({ id: { $ne: p.id }, status: 'confirmed', $or: [{ 'arrivalRefs.arrivalId': { $in: arrivalIds } }, { 'stockRefs.arrivalId': { $in: arrivalIds } }, { 'lines.arrivalId': { $in: arrivalIds } }] }).select('id').lean()]);
  const bset = new Set(batchIds);
  const ids = new Set([...otherDays.map(d => d.pattiId), ...invs.flatMap(i => i.lines.flatMap(l => l.parts.filter(x => bset.has(x.batchId)).map(x => x.pattiId))), ...arrivals.flatMap(a => a.lines.map(l => l.paidPattiId)),
    ...loadLines.map(x => (lineOf(x).l || {}).leftPattiId), ...otherPattis.map(x => x.id)].filter(x => x && x !== p.id && !String(x).startsWith('claim')));
  const live = ids.size ? await VegPatti.find({ id: { $in: [...ids] }, status: 'confirmed' }).select('pattiNo').lean() : [];
  if (live.length) fail(`Some of what this Patti paid for is also paid in ${live.map(x => x.pattiNo).join(', ')}. Cancel or edit that Patti first, then change the farmer.`, 409, { code: 'other_patti' });
  const change = `Vendor: ${names.get(from) || from} → ${to.name}`, why = `Patti ${p.pattiNo}: farmer changed${reason ? ': ' + reason : ''}`.slice(0, 200), at = stamp();
  return {
    arrivals: arrivals.map(a => a.no),
    apply: async () => {
      if (arrivalIds.length) await VegArrival.updateMany({ id: { $in: arrivalIds }, vendorId: from }, { $set: { vendorId: to.id, updatedBy: by }, $push: { history: { kind: 'corrected', at, by, reason: why, changes: [change] } } });
      await VegBatch.updateMany({ vendorId: from, $or: [{ arrivalId: { $in: arrivalIds } }, { pattiId: p.id }] }, { $set: { vendorId: to.id } });
      await VegDaySale.updateMany({ vendorId: from, $or: [{ arrivalId: { $in: arrivalIds } }, { id: { $in: days.map(d => d.id) } }, ...loadCond] }, { $set: { vendorId: to.id } });
      for (const x of loadLines) await VegLoadInvoice.updateOne({ id: x.loadId }, { $set: { 'lines.$[l].vendorId': to.id } }, { arrayFilters: [{ 'l.lineId': x.lineId, 'l.vendorId': from }] });
      await VegTransport.updateMany({ vendorId: from, $or: [{ id: { $in: p.transportIds || [] } }, { pattiId: p.id }, { arrivalId: { $in: arrivalIds } }] }, { $set: { vendorId: to.id } });
      await VegTrayMove.updateMany({ 'ref.id': p.id, partyId: from }, { $set: { partyId: to.id } });
    }
  };
}
exports.update = async (req, res) => {
  const p = await patti404(req.params.id), b = req.body || {}, by = req.user.username, reason = require('../services/vegInput').editReasonOf(b.reason);
  if (p.status !== 'confirmed') fail(p.status === 'cancelled' ? 'This Patti is cancelled' : 'Only a confirmed Patti can be edited', 409);
  const date = b.date ? dateOf(b.date, 'The Patti date') : p.date;
  // A new farmer (the Patti was made for the wrong one): checked here, moved after the Patti is saved.
  const toFarmer = b.vendorId !== undefined && String(b.vendorId || '') !== '' && String(b.vendorId) !== p.vendorId ? await farmer404(b.vendorId) : null;
  await S.assertDayOpen(p.date, req.user); if (date !== p.date) await S.assertDayOpen(date, req.user);
  const edits = new Map((Array.isArray(b.rows) ? b.rows : []).map(r => [String(r && r.lineId), r || {}]));
  const blank = v => v === undefined || v === '' || v === null, stockEdits = [], splitAdj = [];
  // A vegetable row may be taken out of the Patti: its sales are free again (paid in the next Patti). Not the unsold stock bought on this Patti (cancel the Patti for that), and not the last row.
  const removeIds = new Set((Array.isArray(b.remove) ? b.remove : []).map(String));
  for (const id of removeIds) { const l = p.lines.find(x => x.lineId === id) || fail('No such row in this Patti', 404); if (l.fromStock) fail(`${l.itemName} is unsold stock bought on this Patti. Cancel the Patti to put it back with the farmer.`, 409); if (l.fromArrival) fail(`${l.itemName} is an arrival paid whole on this Patti. Cancel the Patti to free it.`, 409);
    if (l.splitMilli > 0) fail(`Some of ${l.itemName} was split to another farmer's Patti. Delete that split Patti first.`, 409, { code: 'has_splits' }); }
  const keep = (await withLoadCaps(p)).filter(l => !removeIds.has(l.lineId));   // the limits raised to the loads' bags and boxes
  if (removeIds.size && !keep.length) fail('A Patti needs at least one row. Cancel the Patti instead.', 409);
  const splitFromNo = p.splitOf ? ((await VegPatti.findOne({ id: p.splitOf }).select('pattiNo').lean()) || {}).pattiNo || '' : '';
  // The Super Admin / Vegetable Head may put more kg than was sold, up to what came in on the sale day; everyone else up to what was sold.
  const editHead = require('../services/pastDate').superFor(req.user, 'veg'), editCap = editHead ? await arrivalsCap(p.saleDate || p.date, p.vendorId, keep) : () => 0;
  const lines = keep.map((l, i) => {
    const e = edits.get(l.lineId) || {}, n = i + 1, out = { ...l };
    const q = blank(e.qty) ? l.receivedMilli : qty(e.qty, `the Patti kg on line ${n}`), r = blank(e.rate) ? l.ratePaise : money(e.rate, `the Patti rate on line ${n}`, { zero: true });
    out.billedMilli = q; out.receivedMilli = q; out.ratePaise = r;
    if (l.fromStock && (q !== l.receivedMilli || r !== l.ratePaise)) stockEdits.push({ l, q, r });   // unsold stock bought on this Patti: its kg and rate change the shop's stock too (done below)
    if (e.bags !== undefined) out.trays = count(e.bags, `the bags on line ${n}`);
    if (e.boxes !== undefined) out.boxes = count(e.boxes, `the boxes on line ${n}`);
    // Never more than came in (the kg sold or received, the boxes and bags the arrivals brought): checked when changed.
    const boxesMoved = (out.boxes || 0) !== (l.boxes || 0), bagsMoved = (out.trays || 0) !== (l.trays || 0);
    // A split Patti's row keeps the kg, boxes and bags it was given (delete it and split again to change them); a row split from keeps what it has left after the split.
    // An approver (admin, manager, Vegetable Head…) may change the kg, boxes and bags of a split Patti's row: the farmer it was split from gets or gives up the difference.
    if (l.splitLineId && (q !== l.receivedMilli || boxesMoved || bagsMoved)) {
      if (!has(req, 'vegapprove')) fail(`${l.itemName} was split from Patti ${splitFromNo}: its kg, boxes and bags stay as split. Only an approver changes them, or delete this Patti and split again.`, 409, { code: 'split_fixed' });
      splitAdj.push({ lineId: l.splitLineId, itemName: l.itemName, dq: q - l.receivedMilli, dBoxes: (out.boxes || 0) - (l.boxes || 0), dBags: (out.trays || 0) - (l.trays || 0) });
      out.maxBoxes = out.boxes || 0; out.maxBags = out.trays || 0;   // the split row's own limits follow
      return out;
    }
    if (l.splitMilli > 0 && q !== l.receivedMilli && !l.fromStock && !l.fromLeftover && l.saleQtyMilli > 0 && q > l.saleQtyMilli - l.splitMilli)
      fail(`${l.itemName}: ${V.qtyText(l.splitMilli)} kg of it is split to other farmers, so this Patti can have at most ${V.qtyText(Math.max(0, l.saleQtyMilli - l.splitMilli))} kg`, 400, { code: 'patti_over' });
    if (q !== l.receivedMilli || boxesMoved || bagsMoved)
      // Editing a saved Patti (any day): only its kg is held to what was sold; its boxes and bags (counted for the cooly) are as the office corrects them, not
      // checked against the arrivals or loads (an arrival entered by kg only, or a load of another day, had blocked the change: "no boxes came in").
      pattiLimits(`${l.itemName}`, { q: q !== l.receivedMilli ? q : 0, maxMilli: l.fromStock || l.fromLeftover ? 0 : editHead ? Math.max(l.saleQtyMilli || 0, editCap(l.itemId, l.mudakku)) : l.saleQtyMilli || 0 });
    return out;
  });
  const pctText = blank(b.commissionPct) ? p.commissionPct || '10' : String(b.commissionPct);
  if (!/^\d+(\.\d{1,2})?$/.test(pctText) || Number(pctText) > 100) fail('The commission is a percentage from 0 to 100 (at most 2 decimals)');
  const goods = lines.reduce((s, l) => s + V.lineAmount(l.receivedMilli, l.ratePaise), 0), bp = Math.round(Number(pctText) * 100);
  const commission = Number((BigInt(goods) * BigInt(bp) + 5000n) / 10000n);
  const old = label => { const c = p.charges.find(x => x.type === 'vendor_expense' && x.label === label); return c ? c.amountPaise : 0; };
  const ded = DEDUCTIONS.map(([label, k]) => ({ label, type: 'vendor_expense', amountPaise: blank(b[k]) && b[k] !== '' ? old(label) : money(b[k], `the ${label.toLowerCase()}`, { zero: true }) }));
  const known = new Set(DEDUCTIONS.map(d => d[0]));
  const charges = [...(commission > 0 ? [{ label: `Commission @ ${pctText}%`, type: 'commission', amountPaise: commission }] : []), ...ded.filter(c => c.amountPaise > 0),
    ...p.charges.filter(c => c.type !== 'commission' && !known.has(c.label))];
  const fig = V.pattiFigures({ lines, charges }, { amountOn: p.amountOn || 'received' }), problems = V.pattiProblems({ lines, charges }, fig);
  if (problems.length) fail(problems[0], 400, { errors: problems });
  const advancePaise = blank(b.advance) && b.advance !== '' ? p.advancePaise || 0 : money(b.advance, 'the advance collected', { zero: true }), outstanding = (await A.advanceOutstanding(p.vendorId)) + (p.advancePaise || 0);
  if (advancePaise > outstanding) fail(outstanding > 0 ? `The advance collected is more than the farmer's outstanding advance (₹${(outstanding / 100).toFixed(2)})` : 'The farmer has no advance outstanding');
  if (advancePaise > fig.netPayablePaise) fail('The advance collected is more than the Patti amount');
  const paid = (await VegPayment.find({ pattiId: p.id, status: 'posted' }).select('amountPaise').lean()).reduce((t, x) => t + x.amountPaise, 0);
  if (toFarmer && advancePaise > 0) fail('The advance collected is the old farmer\'s: set Advance collected to 0 to change the farmer (collect it again after).', 409);
  if (toFarmer && paid > 0) fail(`₹${(paid / 100).toFixed(2)} is already paid on this Patti to the old farmer. Reverse that payment first to change the farmer.`, 409);
  const fm = toFarmer ? await farmerMove(p, toFarmer, { by, reason }) : null;
  if (fig.netPayablePaise - advancePaise < paid) fail(`The Patti amount would be less than the ₹${(paid / 100).toFixed(2)} already paid on it. Reverse that payment first.`, 409);
  // The unsold stock bought on this Patti: a new rate changes the cost of the shop's batches; a new kg takes the stock back to the farmer and buys the new kg again (only while none of it was sold or
  // moved, and not for an arrival bought whole). It all stops here, before the Patti is saved, when it cannot be done.
  let stockRefs = p.stockRefs || [];
  const stockChanged = stockEdits.length > 0;
  for (const { l, q, r } of stockEdits) {
    const batches = await VegBatch.find({ pattiId: p.id, lineId: l.lineId, status: { $ne: 'cancelled' } }).lean(), mine = stockRefs.filter(x => batches.some(bt => bt.id === x.batchId));
    if (q === l.receivedMilli) { for (const bt of batches) await VegBatch.updateOne({ id: bt.id }, { $set: { costPaise: V.lineAmount(bt.inMilli, r) } }); continue; }
    if (mine.some(x => x.swapped)) fail(`${l.itemName}: this stock is an arrival that was bought whole. Change only its rate, or delete the Patti and make it again.`, 409);
    if (batches.some(bt => bt.status !== 'open' || bt.availableMilli !== bt.inMilli)) fail(`${l.itemName}: some of this stock has been sold or moved. Change only its rate.`, 409);
    const unsoldNow = (await unsoldOf(p.vendorId)).find(x => String(x.itemId) === String(l.itemId) && !!x.mudakku === !!l.mudakku);
    if ((unsoldNow ? unsoldNow.qtyMilli : 0) + l.receivedMilli < q) fail(`${l.itemName}: only ${V.qtyText((unsoldNow ? unsoldNow.qtyMilli : 0) + l.receivedMilli)} kg can be in this Patti (what is unsold with the farmer and what it has now).`, 409);
    await returnStock(p, mine, by, `Patti ${p.pattiNo} edited`);
    const row = (await unsoldOf(p.vendorId)).find(x => String(x.itemId) === String(l.itemId) && !!x.mudakku === !!l.mudakku), took = [];
    try {
      if (!row) fail(`${l.itemName}: the stock is not with the farmer now. Open the Patti again.`, 409);
      await transferStock([{ u: row, q, rate: r, lineId: l.lineId }], { patti: p, farmerId: p.vendorId, date, by, took });
    } catch (e) {
      await returnStock(p, took, by, 'Patti edit failed');
      try {   // put the stock as it was
        const back = (await unsoldOf(p.vendorId)).find(x => String(x.itemId) === String(l.itemId) && !!x.mudakku === !!l.mudakku), again = [];
        await transferStock([{ u: back, q: l.receivedMilli, rate: l.ratePaise, lineId: l.lineId }], { patti: p, farmerId: p.vendorId, date: p.date, by, took: again });
        await VegPatti.updateOne({ id: p.id }, { $set: { stockRefs: [...stockRefs.filter(x => !mine.includes(x)), ...again] } });
      } catch (e2) { /* the stock is left with the farmer: an admin can check it */ }
      throw e;
    }
    stockRefs = [...stockRefs.filter(x => !mine.includes(x)), ...took];
  }
  const note = b.note === undefined ? p.note : text(b.note, 300), changes = [];
  const note1 = (field, from, to) => { if (String(from) !== String(to)) changes.push({ field, from: String(from), to: String(to) }); };
  note1('date', p.date, date); note1('goods', (p.figures || {}).goodsPaise || 0, fig.goodsPaise); note1('commissionPct', p.commissionPct || '', pctText); note1('deductions', (p.figures || {}).vendorExpensePaise || 0, fig.vendorExpensePaise);
  note1('advance', p.advancePaise || 0, advancePaise); note1('netPayable', (p.figures || {}).netPayablePaise || 0, fig.netPayablePaise); note1('note', p.note || '', note);
  if (toFarmer) changes.push({ field: 'farmer', from: (await VegParty.findOne({ id: p.vendorId }).select('name').lean() || {}).name || p.vendorId, to: toFarmer.name });
  keep.forEach((l, i) => { const m = lines[i]; note1(`${l.itemName} kg`, l.receivedMilli, m.receivedMilli); note1(`${l.itemName} rate`, l.ratePaise, m.ratePaise); });
  for (const id of removeIds) { const l = p.lines.find(x => x.lineId === id); changes.push({ field: 'row removed', from: `${l.itemName} ${V.qtyText(l.receivedMilli)} kg`, to: '' }); }
  const release = removeIds.size ? await salesOfRows(p, p.lines.filter(l => removeIds.has(l.lineId))) : null;
  // The Patti this one was split from takes (or gives back) the kg, boxes and bags changed on its split rows, and its figures are worked out again.
  let parentUndo = null;
  if (splitAdj.length) {
    const par = p.splitOf ? await VegPatti.findOne({ id: p.splitOf, status: 'confirmed' }).lean() : null;
    if (!par) fail('The Patti this was split from is not there (or is cancelled): the kg of a split row cannot be changed', 409);
    const pl = par.lines.map(x => ({ ...x }));
    for (const a of splitAdj) {
      const row = pl.find(x => x.lineId === a.lineId) || fail(`${a.itemName}: the row it was split from is gone`, 409);
      const nq = row.receivedMilli - a.dq, nb = (row.boxes || 0) - a.dBoxes, ng = (row.trays || 0) - a.dBags;
      if (nq < 0) fail(`${a.itemName}: only ${V.qtyText(row.receivedMilli)} kg more is left on ${par.pattiNo} to give to this Patti`, 400, { code: 'split_over' });
      if (nb < 0) fail(`${a.itemName}: only ${row.boxes || 0} more box(es) are left on ${par.pattiNo}`, 400, { code: 'split_over' });
      if (ng < 0) fail(`${a.itemName}: only ${row.trays || 0} more bag(s) are left on ${par.pattiNo}`, 400, { code: 'split_over' });
      row.receivedMilli = nq; row.billedMilli = Math.max(nq, (row.billedMilli || 0) - a.dq); row.boxes = nb; row.trays = ng;
      row.splitMilli = (row.splitMilli || 0) + a.dq; row.splitBoxes = (row.splitBoxes || 0) + a.dBoxes; row.splitBags = (row.splitBags || 0) + a.dBags;
    }
    const pch = chargesOf(pl, par.commissionPct || '10', par.charges.filter(c => c.type !== 'commission')), pfig = V.pattiFigures({ lines: pl, charges: pch }, { amountOn: par.amountOn || 'received' }), pprob = V.pattiProblems({ lines: pl, charges: pch }, pfig);
    if (pprob.length) fail(`${par.pattiNo}: ${pprob[0]}`, 400, { errors: pprob });
    const padv = par.advancePaise || 0, ppaid = await paidOn(par.id);
    if (pfig.netPayablePaise < padv) fail(`${par.pattiNo} would be less than the advance it collected (₹${(padv / 100).toFixed(2)})`, 409);
    if (pfig.netPayablePaise - padv < ppaid) fail(`${par.pattiNo} would be less than the ₹${(ppaid / 100).toFixed(2)} already paid on it. Reverse that payment first.`, 409);
    const pdone = await VegPatti.findOneAndUpdate({ id: par.id, status: 'confirmed', updatedAt: par.updatedAt }, { $set: { lines: pl, charges: pch, figures: buy.stripFig(pfig) }, $push: { history: { at: stamp(), by, reason: `Split Patti ${p.pattiNo} changed: ${reason}`.slice(0, 200), changes: splitAdj.map(a => ({ field: `${a.itemName} kg`, from: '', to: `${a.dq > 0 ? 'gave' : 'took back'} ${V.qtyText(Math.abs(a.dq))} kg to ${p.pattiNo}` })) } } }, { new: true }).lean();
    if (!pdone) fail(`${par.pattiNo} was changed just now. Open it again.`, 409);
    parentUndo = par;
  }
  const done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'confirmed', ...(stockChanged ? {} : { updatedAt: p.updatedAt }) },
    { $set: { date, lines, charges, figures: buy.stripFig(fig), commissionPct: pctText, advancePaise, note, ...(toFarmer ? { vendorId: toFarmer.id } : {}), ...(stockChanged ? { stockRefs } : {}), ...(release ? { saleRefs: (p.saleRefs || []).filter(r => !release.moveIds.has(r.moveId)), daySaleIds: (p.daySaleIds || []).filter(x => !release.daySaleIds.has(x)) } : {}) }, $push: { history: { at: stamp(), by, reason: 'Edited: ' + reason, changes } } }, { new: true }).lean();
  if (!done) { if (parentUndo) await VegPatti.updateOne({ id: parentUndo.id }, { $set: { lines: parentUndo.lines, charges: parentUndo.charges, figures: parentUndo.figures } }); fail('This Patti was changed just now. Open it again.', 409); }
  if (fm) await fm.apply();   // the arrivals, their stock and sales, the load lines and charges go to the new farmer with the Patti
  if (release) {   // the removed rows' sales are free again
    const byInv = new Map(); for (const r of release.refs) byInv.set(r.invoiceId, [...(byInv.get(r.invoiceId) || []), r.moveId]);
    for (const [invoiceId, mids] of byInv) await VegInvoice.updateOne({ id: invoiceId }, { $set: { 'lines.$[].parts.$[x].pattiId': '' } }, { arrayFilters: [{ 'x.moveId': { $in: mids }, 'x.pattiId': p.id }] });
    if (release.daySaleIds.size) await VegDaySale.updateMany({ id: { $in: [...release.daySaleIds] }, pattiId: p.id }, { $set: { pattiId: '' } });
  }
  res.locals.audit = { entityId: p.id, previous: { goodsPaise: (p.figures || {}).goodsPaise, netPayablePaise: (p.figures || {}).netPayablePaise }, next: { pattiNo: p.pattiNo, goodsPaise: fig.goodsPaise, netPayablePaise: fig.netPayablePaise, advancePaise, commissionPct: pctText, ...(toFarmer ? { farmer: toFarmer.name, arrivalsMoved: fm.arrivals } : {}) }, reason };
  // Paid in full after the change (its amount came down to what is paid): it closes by itself, as a payment closes it; more due again opens one closed so.
  await require('./vegMoneyController').settlePhase([p.id], by);
  res.json(await buy.pattiView(await VegPatti.findOne({ id: p.id }).lean() || done));
};

// A cancelled Patti made from sales is brought back as it was: its sales are claimed again (refused when one of them is in another Patti now), with its load charges and the
// advance it collected. A Patti that took unsold stock (which went back to the farmer) or was made by Patti rate fixing is made again instead.
// GET /veg/pattis/:id/trace: where a Patti's vegetables came from, to check it (a deleted one too): every arrival it took (paid whole, its unsold stock
// bought, or its sales on bills and Retail bills) with that arrival's farmer now, flagged when it is not the Patti's farmer, and any change of the
// arrival's farmer in its history; the bills and Retail bill / Sales entry lines it paid; and who deleted it, when and why.
exports.trace = async (req, res) => {
  const p = await VegPatti.findOne({ id: String(req.params.id || '') }).lean() || fail('No such Patti', 404);
  const how = new Map(), add = (arrivalId, lineId, kind, qtyMilli) => { if (!arrivalId) return; const k = arrivalId + '|' + (lineId || ''); const x = how.get(k) || { arrivalId, lineId: lineId || '', kinds: new Set(), qtyMilli: 0 }; x.kinds.add(kind); x.qtyMilli += qtyMilli || 0; how.set(k, x); };
  for (const r of p.arrivalRefs || []) add(r.arrivalId, r.lineId, 'paid whole', 0);
  for (const r of p.stockRefs || []) add(r.arrivalId, r.lineId, 'unsold stock bought', r.qtyMilli);
  const moves = (p.saleRefs || []).length ? await VegMove.find({ id: { $in: p.saleRefs.map(r => r.moveId) } }).select('id batchId qtyMilli').lean() : [];
  const batches = new Map((await VegBatch.find({ id: { $in: [...new Set([...moves.map(m => m.batchId), ...(p.stockRefs || []).map(r => r.fromBatchId)])] } }).select('id batchNo arrivalId lineId vendorId').lean()).map(b => [b.id, b]));
  for (const m of moves) { const b = batches.get(m.batchId); if (b) add(b.arrivalId, b.lineId, 'sold on a bill', -m.qtyMilli); }
  const days = (p.daySaleIds || []).length ? await VegDaySale.find({ id: { $in: p.daySaleIds } }).lean() : [];
  for (const d of days) add(d.arrivalId, d.arrivalLineId, 'sold on a Retail bill', d.qtyMilli);
  const arrivals = new Map((await VegArrival.find({ id: { $in: [...new Set([...how.values()].map(x => x.arrivalId))] } }).lean()).map(a => [a.id, a]));
  const invIds = [...new Set((p.saleRefs || []).map(r => r.invoiceId))], invs = invIds.length ? await VegInvoice.find({ id: { $in: invIds } }).select('id invoiceNo date customerId status').lean() : [];
  const partyIds = [p.vendorId, ...[...arrivals.values()].map(a => a.vendorId), ...invs.map(i => i.customerId), ...days.flatMap(d => [d.customerId, d.vendorId])].filter(Boolean);
  const parties = new Map((await VegParty.find({ id: { $in: [...new Set(partyIds)] } }).select('id name shopNo').lean()).map(x => [x.id, x]));
  const who = id => { const x = parties.get(id) || {}; return { id: id || '', name: x.name || '', code: x.shopNo || '' }; };
  const rows = [...how.values()].map(x => {
    const a = arrivals.get(x.arrivalId), l = a && a.lines.find(y => y.lineId === x.lineId);
    const vendorChanges = a ? (a.history || []).filter(h => (h.changes || []).some(c => /^Vendor:/.test(c))).map(h => ({ at: h.at, by: h.by, kind: h.kind, reason: h.reason, changes: h.changes.filter(c => /^Vendor:/.test(c)) })) : [];
    return { arrivalId: x.arrivalId, no: a ? a.no : '', date: a ? a.date : '', status: a ? (a.status === 'cancelled' ? 'discarded' : a.entryStatus || a.status) : 'missing', farmer: who(a && a.vendorId),
      otherFarmer: !!a && a.vendorId !== p.vendorId, itemName: l ? l.itemName : '', kgMilli: l ? l.qtyMilli - (l.rejectedMilli || 0) : 0, qtyMilli: x.qtyMilli, how: [...x.kinds],
      inPattiNow: l ? l.paidPattiId || '' : '', createdBy: a ? a.createdBy || '' : '', vendorChanges };
  }).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.no).localeCompare(String(b.no))));
  res.json({ id: p.id, pattiNo: p.pattiNo, date: p.date, status: p.status, farmer: who(p.vendorId), cancelledBy: p.cancelledBy || '', cancelledAt: p.cancelledAt || '', cancelReason: p.cancelReason || '',
    arrivals: rows, bills: invs.map(i => ({ id: i.id, invoiceNo: i.invoiceNo, date: i.date, status: i.status, customer: who(i.customerId).name })),
    daySales: days.map(d => ({ id: d.id, date: d.date, itemName: d.itemName, qtyMilli: d.qtyMilli, customer: who(d.customerId).name, farmer: who(d.vendorId), otherFarmer: d.vendorId !== p.vendorId, status: d.status, inPattiNow: d.pattiId || '' })),
    history: (p.history || []).map(h => ({ at: h.at, by: h.by, reason: h.reason })) });
};

exports.restoreSalesPatti = async (req, p, reason, by) => {
  if (p.splitOf) { const from = await VegPatti.findOne({ id: p.splitOf }).select('pattiNo').lean(); fail(`This Patti was split from ${from ? from.pattiNo : 'another Patti'}. Split that Patti again instead.`, 409); }
  if (p.wasteOf) fail('This Patti is for vegetables written off at the minimum rate. Reverse the write-off in Wastage instead.', 409);
  if (p.saleDate) fail('This Patti was made by Patti rate fixing. Make it again there with the right date.', 409);
  if ((p.leftRefs || []).length) fail('This Patti paid load leftover, which is free again since it was deleted. Make the Patti again from Farmer Patti.', 409);
  await S.assertDayOpen(p.date, req.user);
  // The arrival lines it paid whole and the Retail bill / Sales entry lines it paid are taken back first, each only if still free and the Patti's own
  // farmer's (an arrival whose farmer was changed since is named, to be corrected first); anything taken is let go again if a later step fails.
  const arrRefs = p.arrivalRefs || [], dayIds = p.daySaleIds || [], tookArr = [], tookDays = [], tookStock = [];
  const letGo = async () => {
    if (tookStock.length) await returnStock(p, tookStock, by, 'Patti ' + p.pattiNo + ' not brought back');
    for (const r of tookArr) await VegArrival.updateOne({ id: r.arrivalId }, { $set: { 'lines.$[l].paidPattiId': '' } }, { arrayFilters: [{ 'l.lineId': r.lineId, 'l.paidPattiId': p.id }] });
    if (tookDays.length) await VegDaySale.updateMany({ id: { $in: tookDays }, pattiId: p.id }, { $set: { pattiId: '' } });
  };
  try {
    if (arrRefs.length) {
      const arrs = await VegArrival.find({ id: { $in: [...new Set(arrRefs.map(r => r.arrivalId))] } }).lean();
      await healPaidPatti(arrs);
      const names = new Map((await VegParty.find({ id: { $in: arrs.map(a => a.vendorId) } }).select('id name shopNo').lean()).map(x => [x.id, x]));
      for (const r of arrRefs) {
        const a = arrs.find(x => x.id === r.arrivalId), l = a && a.lines.find(y => y.lineId === r.lineId);
        if (!a || a.status === 'cancelled' || !l) fail(`An arrival this Patti paid is deleted or changed (${a ? a.no : 'not found'}). Make the Patti again from Farmer Patti.`, 409);
        if (a.vendorId !== p.vendorId) { const v = names.get(a.vendorId) || {}; fail(`${a.no} (${l.itemName}) is now ${v.shopNo || v.name || 'another farmer'}'s arrival, not this Patti's farmer's. Correct the arrival's farmer first, or make the Patti again.`, 409, { code: 'other_farmer' }); }
        const c = await VegArrival.updateOne({ id: a.id, vendorId: p.vendorId, status: { $ne: 'cancelled' }, lines: { $elemMatch: { lineId: r.lineId, paidPattiId: { $in: ['', null] } } } }, { $set: { 'lines.$[l].paidPattiId': p.id } }, { arrayFilters: [{ 'l.lineId': r.lineId }] });
        if (!c.modifiedCount) fail(`${a.no} (${l.itemName}) is in another Patti now. Make the Patti again from Farmer Patti.`, 409);
        tookArr.push(r);
      }
    }
    if (dayIds.length) {
      const d = await VegDaySale.updateMany({ id: { $in: dayIds }, vendorId: p.vendorId, status: 'open', pattiId: { $in: ['', null] } }, { $set: { pattiId: p.id } });
      tookDays.push(...(await VegDaySale.find({ id: { $in: dayIds }, pattiId: p.id }).select('id').lean()).map(x => x.id));
      if (d.modifiedCount !== dayIds.length) fail('Some of the Retail bill / Sales entry lines of this Patti are in another Patti now, changed or deleted. Make the Patti again from Farmer Patti.', 409);
    }
    // The unsold stock it bought (given back to the farmer when it was deleted) is bought again: the same kg from the same batches at the Patti's cost,
    // only while that stock is still there, untouched by bills, and still this farmer's; an arrival line pointed at the shop's batch is pointed again.
    if ((p.stockRefs || []).length) {
      const ref = { kind: 'patti', id: p.id, no: p.pattiNo }, why = 'Unsold, bought again on Patti ' + p.pattiNo + ' (brought back)';
      const names = new Map((await VegParty.find({ kind: 'supplier' }).select('id name shopNo').lean()).map(x => [x.id, x]));
      for (const r of p.stockRefs) {
        const [ob, fb] = await Promise.all([VegBatch.findOne({ id: r.batchId }).lean(), VegBatch.findOne({ id: r.fromBatchId }).lean()]);
        const a = r.arrivalId ? await VegArrival.findOne({ id: r.arrivalId }).lean() : null, l = a && a.lines.find(y => y.lineId === r.lineId), what = `${(fb || ob || {}).itemName || ''}${a ? ' (' + a.no + ')' : ''}`;
        if (!ob || !fb || fb.status !== 'open') fail(`${what}: that stock is no longer there. Make the Patti again from Farmer Patti.`, 409);
        const owner = (a && a.vendorId) || fb.vendorId;
        if (owner !== p.vendorId || fb.vendorId !== p.vendorId) { const v = names.get(owner) || {}; fail(`${what} is now ${v.shopNo || v.name || 'another farmer'}'s, not this Patti's farmer's. Correct the arrival's farmer first, or make the Patti again.`, 409, { code: 'other_farmer' }); }
        if (fb.availableMilli < r.qtyMilli) fail(`${what}: only ${V.qtyText(fb.availableMilli)} kg of it is left now (the Patti bought ${V.qtyText(r.qtyMilli)} kg). Make the Patti again from Farmer Patti.`, 409);
        if (r.swapped && (!l || l.batchId !== fb.id || l.billStatus || fb.availableMilli !== r.qtyMilli)) fail(`${what} was billed or changed since. Make the Patti again from Farmer Patti.`, 409);
        const n = { fromBatchId: fb.id, outMoveId: '', batchId: '', arrivalId: r.arrivalId || '', lineId: r.lineId || '', claimed: false, qtyMilli: r.qtyMilli };
        tookStock.push(n);
        n.outMoveId = (await S.moveStock({ batchId: fb.id, qtyMilli: -r.qtyMilli, type: 'transfer_out', date: p.date, ref, reason: why, by })).move.id;
        n.batchId = (await S.newBatch({ item: { id: ob.itemId, name: ob.itemName }, grade: ob.grade, date: ob.date, source: 'purchase', pattiId: p.id, lineId: ob.lineId, vendorId: p.vendorId, parentBatchId: fb.id,
          arrivalId: r.swapped ? r.arrivalId : '', location: ob.location, inMilli: r.qtyMilli, costPaise: ob.costPaise, moveType: 'transfer_in', ref, by })).id;
        if (r.swapped) {
          const c = await VegArrival.updateOne({ id: r.arrivalId, vendorId: p.vendorId, lines: { $elemMatch: { lineId: r.lineId, batchId: fb.id, billStatus: { $in: ['', null] } } } }, { $set: { 'lines.$[l].batchId': n.batchId } }, { arrayFilters: [{ 'l.lineId': r.lineId }] });
          if (!c.modifiedCount) fail(`${what} was billed or changed just now. Open it again.`, 409);
          n.swapped = true;
        }
      }
    }
  } catch (e) { await letGo(); throw e; }
  if ((p.advancePaise || 0) > await A.advanceOutstanding(p.vendorId)) { await letGo(); fail('The advance this Patti collected has been collected in another Patti since. Make the Patti again from Farmer Patti.', 409); }
  const refs = p.saleRefs || [], moveIds = refs.map(r => r.moveId), byInvoice = new Map();
  for (const r of refs) byInvoice.set(r.invoiceId, [...(byInvoice.get(r.invoiceId) || []), r.moveId]);
  const token = 'claim~' + S.newId('c'), ids = [...byInvoice.keys()];
  const swap = (from, to) => VegInvoice.updateMany({ id: { $in: ids } }, { $set: { 'lines.$[].parts.$[p].pattiId': to } }, { arrayFilters: [{ 'p.pattiId': from, 'p.moveId': { $in: moveIds } }] });
  for (const [invoiceId, mids] of byInvoice) await VegInvoice.updateOne({ id: invoiceId, status: 'posted' }, { $set: { 'lines.$[].parts.$[p].pattiId': token } }, { arrayFilters: [{ 'p.moveId': { $in: mids }, 'p.pattiId': { $in: ['', null] } }] });
  const claimed = await VegInvoice.find({ id: { $in: ids }, status: 'posted' }).lean();
  const got = claimed.reduce((n, inv) => n + inv.lines.reduce((t, l) => t + l.parts.filter(x => x.pattiId === token && moveIds.includes(x.moveId)).length, 0), 0);
  if (got !== refs.length) { await swap(token, ''); await letGo(); fail('Some of this Patti\'s sales are in another Patti now (or their bill was cancelled). Make the Patti again from Farmer Patti with the right date.', 409); }
  let done = null;
  try {
    done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'cancelled' }, { $set: { status: 'confirmed', cancelReason: '', cancelledBy: '', cancelledAt: '' },
      $push: { history: { at: stamp(), by, reason: 'Brought back: ' + reason, changes: [{ field: 'status', from: 'cancelled', to: 'confirmed' }] } } }, { new: true }).lean();
  } catch (e) { await swap(token, ''); await letGo(); throw e; }
  if (!done) { await swap(token, ''); await letGo(); fail('This Patti changed just now. Open it again.', 409); }
  await swap(token, p.id);
  if (tookStock.length) { await VegPatti.updateOne({ id: p.id }, { $set: { stockRefs: tookStock } }); done = { ...done, stockRefs: tookStock }; }
  if ((p.transportIds || []).length) await VegTransport.updateMany({ id: { $in: p.transportIds }, pattiId: '' }, { $set: { pattiId: p.id, status: 'received' } });
  if ((p.rentTakes || []).length) await require('../services/vegRent').take(p.rentTakes.map(r => ({ loadId: r.loadId, amountPaise: r.amountPaise })), p.vendorId, p.id);   // brought back: its vehicle rent shares are taken again
  return done;
};

exports.cancelSalesPatti = async (req, p, reason, by) => {
  if (p.wasteOf) fail('This Patti is for vegetables written off at the minimum rate. Reverse the write-off in Wastage instead.', 409);
  { const kids = await liveSplits(p.id); if (kids.length) fail(`This Patti was split into ${kids.map(x => x.pattiNo).join(', ')}. Delete those first (their kg comes back here).`, 409, { code: 'has_splits' }); }
  if (await VegPayment.exists({ pattiId: p.id, status: 'posted' })) fail('Money was paid against this Patti. Reverse that payment first.', 409);
  await S.assertDayOpen(p.date, req.user);
  // Unsold stock bought on it goes back to the farmer, only while none of it has been sold or moved.
  const refs = p.stockRefs || [];
  if (refs.length) {
    const nbs = await VegBatch.find({ id: { $in: refs.map(s => s.batchId).filter(Boolean) } }).lean();
    if (nbs.some(x => x.status !== 'open' || x.availableMilli !== x.inMilli)) fail('Some of the unsold stock bought on this Patti has been sold or moved since. Undo that first.', 409);
  }
  const done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'confirmed' }, { $set: { status: 'cancelled', cancelReason: reason, cancelledBy: by, cancelledAt: stamp() } }, { new: true }).lean();
  if (!done) fail('This Patti changed just now', 409);
  if (p.splitOf) {   // a split Patti: its kg and deductions go back to the Patti it was split from (it holds no sales of its own)
    try { await giveBack(p, by, reason); } catch (e) { await VegPatti.updateOne({ id: p.id, status: 'cancelled' }, { $set: { status: 'confirmed', cancelReason: '', cancelledBy: '', cancelledAt: '' } }); throw e; }
    return;
  }
  if (refs.length) await returnStock(p, refs, by, `Patti ${p.pattiNo} cancelled`);
  const paidArrivals = await arrivalsPaidBy(p.id);   // before the bills let go of this Patti
  await VegInvoice.updateMany({ 'lines.parts.pattiId': p.id }, { $set: { 'lines.$[].parts.$[p].pattiId': '' } }, { arrayFilters: [{ 'p.pattiId': p.id }] });
  await VegTransport.updateMany({ pattiId: p.id }, { $set: { pattiId: '', status: 'arrived' } });
  await require('../services/vegRent').free(p.id);   // the vehicle rent shares in its freight are free to be taken again
  await freeArrivals(p.id);   // arrival lines paid whole on it: free to go in a Patti again
  await releaseLeftover(p, p.leftRefs);   // load leftover paid on it: free again (the unsold kept by the shop is left on its load line again)
  await require('./vegDaySheetController').pattiCancelled(p.id);   // made by Patti rate fixing or from Sales entry / Retail bill lines: those lines may be put in a Patti again
  // Arrivals closed as sold when this Patti paid for them are open again: they can be corrected and put in a new Patti.
  if (paidArrivals.length) await VegArrival.updateMany({ id: { $in: paidArrivals }, status: 'closed', closeReason: 'sold' }, { $set: { status: 'open', closeReason: '', closedBy: '', closedAt: '' } });
};
// The arrivals a farmer's Patti pays for: their stock sold on bills it pays (batches split from an arrival's batch count as that arrival's), or lines paid whole on it.
async function arrivalsPaidBy(pattiId) {
  let ids = [...new Set((await VegInvoice.find({ 'lines.parts.pattiId': pattiId }).select('lines.parts').lean())
    .flatMap(i => i.lines.flatMap(l => l.parts || [])).filter(pt => pt.pattiId === pattiId).map(pt => pt.batchId))];
  const out = new Set((await VegArrival.find({ 'lines.paidPattiId': pattiId }).select('id').lean()).map(a => a.id));
  for (let depth = 0; ids.length && depth < 5; depth++) {
    const bs = await VegBatch.find({ id: { $in: ids } }).select('arrivalId parentBatchId').lean();
    for (const b of bs) if (b.arrivalId) out.add(b.arrivalId);
    ids = bs.filter(b => !b.arrivalId && b.parentBatchId).map(b => b.parentBatchId);
  }
  return [...out];
}
exports.arrivalsPaidBy = arrivalsPaidBy;

// ---------------- Split Patti: a load that came under one farmer's name held other farmers' goods.
// POST /veg/farmer-patti/:id/split { reason, parts: [{ vendorId, date?, commissionPct?, note?, rows: [{ lineId, qty, boxes?, bags?, rate? }], freight?, cooly?, koni?, postage?, other?, cottonBox? }] }
// Each part makes a confirmed Patti of that farmer (splitOf = this Patti) with the kg, boxes and bags taken off this Patti's rows (at the row's Patti rate unless
// another is entered) and its own commission (this Patti's percentage unless entered). The deductions entered for a part are taken off this Patti's same deduction as far
// as it has it; the rest is the split Patti's own. This Patti keeps the rest (its sales, arrivals and charges stay here); its commission is worked out again, and it may not go below its advance collected and
// what is paid on it. Deleting a split Patti gives its kg, boxes, bags and deductions back to this Patti. Every split is kept in both Pattis' history and the activity log.
const pctOf = (v, dflt) => { const t = v === '' || v == null ? String(dflt || '10') : String(v); if (!/^\d+(\.\d{1,2})?$/.test(t) || Number(t) > 100) fail('The commission is a percentage from 0 to 100 (at most 2 decimals)'); return t; };
const chargesOf = (lines, pctText, rest) => {
  const goods = lines.reduce((s, l) => s + V.lineAmount(l.receivedMilli, l.ratePaise), 0), c = Number((BigInt(goods) * BigInt(Math.round(Number(pctText) * 100)) + 5000n) / 10000n);
  return [...(c > 0 ? [{ label: `Commission @ ${pctText}%`, type: 'commission', amountPaise: c }] : []), ...rest.filter(x => x.amountPaise > 0)];
};
const paidOn = async id => (await VegPayment.find({ pattiId: id, status: 'posted' }).select('amountPaise').lean()).reduce((t, x) => t + x.amountPaise, 0);
const blankV = v => v === undefined || v === '' || v === null;
exports.split = async (req, res) => {
  const p = await patti404(req.params.id), b = req.body || {}, by = req.user.username, reason = reasonOf(b.reason);
  if (p.status !== 'confirmed') fail(p.status === 'cancelled' ? 'This Patti is deleted' : 'Only a confirmed Patti can be split', 409);
  await S.assertDayOpen(p.date, req.user);
  const parts = Array.isArray(b.parts) ? b.parts.filter(Boolean) : [];
  if (!parts.length) fail('Choose the farmer to split to and the kg they get');
  if (parts.length > 20) fail('Split into at most 20 farmers at a time');
  const owner = await VegParty.findOne({ id: p.vendorId }).select('id name').lean() || { name: '' };
  const lines = p.lines.map(l => ({ ...l })), byId = new Map(lines.map(l => [l.lineId, l])), seen = new Set(), plans = [];
  const ded = new Map(p.charges.filter(c => c.type === 'vendor_expense').map(c => [c.label, c.amountPaise]));   // this Patti's deductions not yet given to a split
  for (const [i, x] of parts.entries()) {
    const f = await farmer404(x.vendorId);
    if (f.id === p.vendorId) fail(`Split ${i + 1}: choose another farmer, not this Patti's own`);
    if (seen.has(f.id)) fail(`${f.name} is chosen twice: put all their vegetables in one split`);
    seen.add(f.id);
    if (!f.active) fail(`${f.name} is inactive`);
    const date = x.date ? dateOf(x.date, `The date of ${f.name}'s Patti`) : p.date;
    if (date !== p.date) await S.assertDayOpen(date, req.user);
    const pctText = pctOf(x.commissionPct, p.commissionPct);
    const rows = (Array.isArray(x.rows) ? x.rows : []).filter(r => r && r.lineId && !(blankV(r.qty) || Number(r.qty) === 0));
    if (!rows.length) fail(`Enter the kg ${f.name} gets`);
    if (new Set(rows.map(r => String(r.lineId))).size !== rows.length) fail(`${f.name}: the same row is chosen twice`);
    const kid = rows.map(r => {
      const l = byId.get(String(r.lineId)) || fail('No such row in this Patti', 404);
      if (l.fromStock) fail(`${l.itemName} is unsold stock bought on this Patti: it cannot be split`, 409);
      const q = qty(r.qty, `the kg of ${l.itemName} for ${f.name}`), boxes = count(r.boxes, `the boxes of ${l.itemName} for ${f.name}`), bags = count(r.bags, `the bags of ${l.itemName} for ${f.name}`);
      const rate = blankV(r.rate) ? l.ratePaise : money(r.rate, `the rate of ${l.itemName} for ${f.name}`, { zero: true });
      if (!(q > 0)) fail(`Enter the kg of ${l.itemName} for ${f.name}`);
      if (q > l.receivedMilli) fail(`${l.itemName}: only ${V.qtyText(l.receivedMilli)} kg is left on this Patti to split`, 400, { code: 'split_over' });
      if (boxes > (l.boxes || 0)) fail(`${l.itemName}: only ${l.boxes || 0} box(es) are left on this Patti to split`, 400, { code: 'split_over' });
      if (bags > (l.trays || 0)) fail(`${l.itemName}: only ${l.trays || 0} bag(s) are left on this Patti to split`, 400, { code: 'split_over' });
      if (!(rate > 0)) fail(`Enter the rate of ${l.itemName} for ${f.name}`);
      l.receivedMilli -= q; l.billedMilli = Math.max(l.receivedMilli, (l.billedMilli || 0) - q); l.boxes = (l.boxes || 0) - boxes; l.trays = (l.trays || 0) - bags;
      l.splitMilli = (l.splitMilli || 0) + q; l.splitBoxes = (l.splitBoxes || 0) + boxes; l.splitBags = (l.splitBags || 0) + bags;
      return { lineId: lineIdOf(), splitLineId: l.lineId, itemId: l.itemId, itemName: l.itemName, variety: l.variety, grade: l.grade || 'A', billedMilli: q, receivedMilli: q, rejectedMilli: 0, ratePaise: rate,
        saleQtyMilli: 0, saleRatePaise: l.saleRatePaise || 0, trays: bags, boxes, maxBoxes: boxes, maxBags: bags, limits: true, ...(l.mudakku ? { mudakku: true } : {}), ...(l.fromLeftover ? { fromLeftover: true } : {}), inspection: { status: 'passed' } };
    });
    // A farmer's deduction is taken off this Patti's same deduction as far as it has it; the rest is the split Patti's own (this Patti never had it).
    const taken = [];
    const kidDed = DEDUCTIONS.map(([label, k]) => {
      const a = money(x[k], `the ${label.toLowerCase()} of ${f.name}`, { zero: true }), left = ded.get(label) || 0, t = Math.min(a, left);
      ded.set(label, left - t);
      if (t > 0) taken.push({ label, amountPaise: t });
      return { label, type: 'vendor_expense', amountPaise: a };
    });
    const charges = chargesOf(kid, pctText, kidDed), fig = V.pattiFigures({ lines: kid, charges }, { amountOn: 'received' }), problems = V.pattiProblems({ lines: kid, charges }, fig);
    if (problems.length) fail(`${f.name}: ${problems[0]}`, 400, { errors: problems });
    plans.push({ f, date, pctText, lines: kid, charges, fig, taken, note: text(x.note, 300) });
  }
  // What this Patti keeps: its own rows less what was split off, its deductions less those given, and the commission on what is left.
  const rest = p.charges.filter(c => c.type !== 'commission').map(c => (c.type === 'vendor_expense' && ded.has(c.label) ? { ...c, amountPaise: ded.get(c.label) } : c));
  const charges = chargesOf(lines, p.commissionPct || '10', rest), fig = V.pattiFigures({ lines, charges }, { amountOn: p.amountOn || 'received' }), problems = V.pattiProblems({ lines, charges }, fig);
  if (problems.length) fail(`What is left on ${p.pattiNo}: ${problems[0]}`, 400, { errors: problems });
  const adv = p.advancePaise || 0, paid = await paidOn(p.id);
  if (fig.netPayablePaise < adv) fail(`What is left on ${p.pattiNo} (₹${rupees(fig.netPayablePaise)}) would be less than the advance it collected (₹${rupees(adv)}). Lower the advance collected first.`, 409);
  if (fig.netPayablePaise - adv < paid) fail(`What is left on ${p.pattiNo} would be less than the ₹${rupees(paid)} already paid on it. Reverse that payment first.`, 409);
  for (const k of plans) k.no = (await S.nextVegNo('patti')).no;
  const at = stamp(), changes = plans.flatMap(k => k.lines.map(l => ({ field: `split to ${k.f.name} (${k.no})`, from: l.itemName, to: `${V.qtyText(l.receivedMilli)} kg @ ${rupees(l.ratePaise)}` })));
  changes.push({ field: 'netPayable', from: String((p.figures || {}).netPayablePaise || 0), to: String(fig.netPayablePaise) });
  const done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'confirmed', updatedAt: p.updatedAt }, { $set: { lines, charges, figures: buy.stripFig(fig) }, $push: { history: { at, by, reason: 'Split: ' + reason, changes } } }, { new: true }).lean();
  if (!done) fail('This Patti was changed just now. Open it again.', 409);
  const made = [];
  try {
    for (const k of plans) made.push((await VegPatti.create({ pattiNo: k.no, date: k.date, vendorId: k.f.id, source: 'sales', splitOf: p.id, splitTaken: k.taken, commissionPct: k.pctText, lines: k.lines, charges: k.charges,
      status: 'confirmed', phase: 'closed', closedBy: by, closedAt: at, amountOn: 'received', figures: buy.stripFig(k.fig), confirmedBy: by, confirmedAt: at,
      note: k.note || `Split from Patti ${p.pattiNo} (${owner.name})`.slice(0, 300), history: [{ at, by, reason: `Split from Patti ${p.pattiNo} of ${owner.name}: ${reason}`.slice(0, 300), changes: [] }], createdBy: by })).toObject());
  } catch (e) {   // nothing half done: the split Pattis made are marked not saved and this Patti is put back as it was
    if (made.length) await VegPatti.updateMany({ id: { $in: made.map(m => m.id) } }, { $set: { status: 'cancelled', cancelReason: 'Not saved: ' + text(e.message, 150), cancelledBy: by, cancelledAt: stamp() } });
    await VegPatti.updateOne({ id: p.id }, { $set: { lines: p.lines, charges: p.charges, figures: p.figures }, $push: { history: { at: stamp(), by, reason: 'Split not saved: ' + text(e.message, 150), changes: [] } } });
    throw e;
  }
  res.locals.audit = { entityId: p.id, previous: { netPayablePaise: (p.figures || {}).netPayablePaise }, next: { pattiNo: p.pattiNo, netPayablePaise: fig.netPayablePaise,
    splitTo: made.map(m => `${m.pattiNo} ${(plans.find(k => k.no === m.pattiNo) || {}).f.name}: ${m.lines.map(l => `${l.itemName} ${V.qtyText(l.receivedMilli)} kg @ ${rupees(l.ratePaise)}`).join(', ')} = ₹${rupees(m.figures.netPayablePaise)}`) }, reason };
  res.status(201).json({ ...(await buy.pattiView(done)), made: made.map(m => ({ id: m.id, pattiNo: m.pattiNo, vendorId: m.vendorId, vendorName: (plans.find(k => k.no === m.pattiNo) || {}).f.name, netPayablePaise: m.figures.netPayablePaise })) });
};
// A split Patti deleted: its kg, boxes, bags and deductions go back to the Patti it was split from, whose commission is worked out again.
async function giveBack(k, by, why) {
  for (let tries = 0; tries < 3; tries++) {
    const p = await VegPatti.findOne({ id: k.splitOf }).lean();
    if (!p || p.status !== 'confirmed') return null;
    const lines = p.lines.map(l => ({ ...l })), changes = [];
    for (const kl of k.lines) {
      const l = lines.find(x => x.lineId === kl.splitLineId); if (!l) continue;
      l.receivedMilli += kl.receivedMilli; l.billedMilli = (l.billedMilli || 0) + kl.receivedMilli; l.boxes = (l.boxes || 0) + (kl.boxes || 0); l.trays = (l.trays || 0) + (kl.trays || 0);
      l.splitMilli = Math.max(0, (l.splitMilli || 0) - kl.receivedMilli); l.splitBoxes = Math.max(0, (l.splitBoxes || 0) - (kl.boxes || 0)); l.splitBags = Math.max(0, (l.splitBags || 0) - (kl.trays || 0));
      changes.push({ field: `${l.itemName} kg`, from: V.qtyText(l.receivedMilli - kl.receivedMilli), to: V.qtyText(l.receivedMilli) });
    }
    const back = new Map((Array.isArray(k.splitTaken) ? k.splitTaken : k.charges.filter(c => c.type === 'vendor_expense')).filter(c => c.amountPaise > 0).map(c => [c.label, c.amountPaise]));
    const rest = p.charges.filter(c => c.type !== 'commission').map(c => { if (c.type !== 'vendor_expense' || !back.has(c.label)) return c; const a = back.get(c.label); back.delete(c.label); return { ...c, amountPaise: c.amountPaise + a }; });
    for (const [label, a] of back) rest.push({ label, type: 'vendor_expense', amountPaise: a });
    const charges = chargesOf(lines, p.commissionPct || '10', rest), fig = V.pattiFigures({ lines, charges }, { amountOn: p.amountOn || 'received' });
    changes.push({ field: 'netPayable', from: String((p.figures || {}).netPayablePaise || 0), to: String(fig.netPayablePaise) });
    const done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'confirmed', updatedAt: p.updatedAt }, { $set: { lines, charges, figures: buy.stripFig(fig) },
      $push: { history: { at: stamp(), by, reason: `Split Patti ${k.pattiNo} deleted, given back: ${why}`.slice(0, 300), changes } } }, { new: true }).lean();
    if (done) return done;
  }
  fail('The Patti it was split from was changed a moment ago. Try again.', 409);
}
const liveSplits = id => VegPatti.find({ splitOf: id, status: 'confirmed' }).select('pattiNo').lean();
exports.liveSplits = liveSplits;

// ---------------- A Patti stays open until the user closes it: later sales of the farmer, to other customers, can be added to it.

const pattiDay = p => p.saleDate || p.date;   // the day a Patti is of
const isOpen = p => p.source === 'sales' && p.status === 'confirmed' && p.phase === 'open';
const patti404 = async id => { const p = await VegPatti.findOne({ id: String(id || '') }).lean(); if (!p || p.source !== 'sales' || p.wasteOf) fail('No such Patti made from sales', 404); return p; };
const saleKey = (invoiceId, lineId) => `${invoiceId}|${lineId}`;

// The farmer's sales (one per invoice line) that no Patti has paid: from the farmer's own loads, on posted invoices only. A line's weight is what came out of the farmer's batches.
// day: only the sales of that day's stock (a Patti is of one day: its load invoices, arrivals and bills): a sale belongs to the day its stock came (its load's day,
// else its arrival's day), as for the Patti of the day.
async function eligibleSales(vendorId, day = '') {
  const kept = await keptBatches(vendorId), bs = (await VegBatch.find({ vendorId, source: 'arrival' }).select('id date').lean()).filter(b => !kept.has(b.id));
  const ld = day ? await loadDays(vendorId) : null, stockDay = new Map(bs.map(b => [b.id, (ld && ld.batch.get(b.id)) || b.date]));
  const batchIds = bs.filter(b => !day || stockDay.get(b.id) === day).map(b => b.id);
  const dayOut = await eligibleDaySales(vendorId, day);   // the Sales entry / Retail bill (cash or credit) lines of the farmer no Patti has paid
  if (!batchIds.length) return dayOut;
  const mine = new Set(batchIds);
  const invoices = await VegInvoice.find({ status: 'posted', 'lines.parts.batchId': { $in: batchIds } }).sort({ date: 1, _id: 1 }).lean();
  const names = new Map((await VegParty.find({ id: { $in: [...new Set(invoices.map(i => i.customerId))] } }).select('id name shopNo').lean()).map(c => [c.id, c]));
  const out = [];
  for (const inv of invoices) for (const l of inv.lines) {
    const parts = l.parts.filter(x => mine.has(x.batchId) && !x.pattiId);
    if (!parts.length) continue;
    const q = parts.reduce((t, x) => t + x.qtyMilli, 0), c = names.get(inv.customerId) || {};
    out.push({ key: saleKey(inv.id, l.lineId), invoiceId: inv.id, invoiceNo: inv.invoiceNo, lineId: l.lineId, date: inv.date, time: inv.time || '', customerId: inv.customerId, customer: c.name || '', shopNo: c.shopNo || '',
      itemId: l.itemId, itemName: l.itemName, qtyMilli: q, ratePaise: l.ratePaise, valuePaise: V.lineAmount(q, l.ratePaise), moveIds: parts.map(x => x.moveId) });
  }
  return [...out, ...dayOut].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
async function eligibleDaySales(vendorId, day = '') {
  let lines = await VegDaySale.find({ vendorId, status: 'open', pattiId: '', keptPattiId: { $in: ['', null] } }).sort({ date: 1, lineNo: 1 }).lean();
  if (day && lines.length) {   // the day its stock came: its arrival's load day, its arrival's day, its load's day, else its own date
    const ld = await loadDays(vendorId), arrIds = [...new Set(lines.map(l => l.arrivalId).filter(Boolean))], loadIds = [...new Set(lines.map(l => l.loadId).filter(Boolean))];
    const arrDay = new Map(arrIds.length ? (await VegArrival.find({ id: { $in: arrIds } }).select('id date').lean()).map(a => [a.id, a.date]) : []);
    const loadDay = new Map(loadIds.length ? (await VegLoadInvoice.find({ id: { $in: loadIds } }).select('id date').lean()).map(x => [x.id, x.date]) : []);
    lines = lines.filter(l => ((l.arrivalId ? ld.line.get(l.arrivalId + '|' + l.arrivalLineId) || arrDay.get(l.arrivalId) : '') || (l.loadId ? loadDay.get(l.loadId) : '') || l.date) === day);
  }
  const names = new Map((await VegParty.find({ id: { $in: [...new Set(lines.map(l => l.customerId))] } }).select('id name shopNo').lean()).map(c => [c.id, c]));
  return lines.map(l => { const c = names.get(l.customerId) || {}; return { key: 'd~' + l.id, daySaleId: l.id, invoiceId: '', invoiceNo: l.mode === 'cash' ? 'Cash sale' : 'Sales entry', lineId: l.id, date: l.date, time: '', customerId: l.customerId, customer: c.name || '', shopNo: c.shopNo || '',
    itemId: l.itemId, itemName: l.itemName, qtyMilli: l.qtyMilli, ratePaise: l.ratePaise, valuePaise: l.amountPaise, moveIds: [] }; });
}

// Per vegetable, for the farmer's loads: received, sold (valid sales, less customer returns), what is left in stock, what was sold but is in no Patti, and a status.
async function farmerStock(vendorId) {
  const batches = await VegBatch.find({ vendorId, source: 'arrival', status: { $ne: 'cancelled' } }).lean();
  const ids = new Set(batches.map(b => b.id)), by = new Map();
  // arrivals / sales: the breakdown of each vegetable (where its kg came from, and the bills that sold it), for the stock panel's rows.
  const row = (itemId, itemName) => { if (!by.has(itemId)) by.set(itemId, { itemId, itemName, receivedMilli: 0, soldMilli: 0, remainingMilli: 0, notInPattiMilli: 0, notInPattiValuePaise: 0, notInPattiSales: 0, arrivals: [], sales: [] }); return by.get(itemId); };
  const arrNo = new Map((await VegArrival.find({ id: { $in: [...new Set(batches.map(b => b.arrivalId).filter(Boolean))] } }).select('id no date').lean()).map(a => [a.id, a]));
  for (const b of batches) { const r = row(b.itemId, b.itemName), a = arrNo.get(b.arrivalId) || {}; r.receivedMilli += b.inMilli; r.remainingMilli += b.availableMilli;
    r.arrivals.push({ arrivalId: b.arrivalId || '', no: a.no || b.batchNo, date: a.date || b.date, batchNo: b.batchNo, receivedMilli: b.inMilli, remainingMilli: b.availableMilli }); }
  if (ids.size) {
    const invs = await VegInvoice.find({ status: 'posted', 'lines.parts.batchId': { $in: [...ids] } }).select('id invoiceNo date customerId lines').lean();
    const cust = new Map((await VegParty.find({ id: { $in: [...new Set(invs.map(i => i.customerId))] } }).select('id name shopNo').lean()).map(c => [c.id, c]));
    const pattiNo = new Map((await VegPatti.find({ id: { $in: [...new Set(invs.flatMap(i => i.lines.flatMap(l => l.parts.map(x => x.pattiId))).filter(x => x && !x.startsWith('claim')))] } }).select('id pattiNo').lean()).map(x => [x.id, x.pattiNo]));
    for (const inv of invs) for (const l of inv.lines) {
      const mine = l.parts.filter(x => ids.has(x.batchId)); if (!mine.length) continue;
      const q = mine.reduce((t, x) => t + x.qtyMilli, 0), r = row(l.itemId, l.itemName), open = mine.filter(x => !x.pattiId).reduce((t, x) => t + x.qtyMilli, 0);
      r.soldMilli += q; if (open) { r.notInPattiMilli += open; r.notInPattiValuePaise += V.lineAmount(open, l.ratePaise); r.notInPattiSales += 1; }
      const c = cust.get(inv.customerId) || {}, pids = [...new Set(mine.map(x => x.pattiId).filter(x => x && !x.startsWith('claim')))];
      r.sales.push({ invoiceId: inv.id, invoiceNo: inv.invoiceNo, date: inv.date, customer: c.name || '', shopNo: c.shopNo || '', qtyMilli: q, ratePaise: l.ratePaise, notInPattiMilli: open, pattis: pids.map(x => pattiNo.get(x) || '').filter(Boolean) });
    }
    for (const ret of await VegReturn.find({ kind: 'customer', status: 'posted', 'lines.batchId': { $in: [...ids] } }).select('date lines').lean()) for (const l of ret.lines) {
      if (ids.has(l.batchId)) { const r = row(l.itemId, l.itemName); r.soldMilli -= l.qtyMilli; r.sales.push({ invoiceId: '', invoiceNo: 'Return', date: ret.date || '', customer: '', shopNo: '', qtyMilli: -l.qtyMilli, ratePaise: l.ratePaise || 0, notInPattiMilli: 0, pattis: [] }); }
    }
  }
  // The farmer's load stock still unsold (load invoice lines, any date, not paid as leftover on a Patti): boxes, bags and kg per vegetable, with each load.
  for (const lo of await leftoverOf(vendorId)) {
    const u = lo.unsold; if (!(u.boxes || u.bags || u.kgMilli || u.looseMilli)) continue;
    const r = row(lo.itemId, lo.itemName); r.load = r.load || { boxes: 0, bags: 0, kgMilli: 0, weighedMilli: 0, loads: [] };
    r.load.boxes += u.boxes; r.load.bags += u.bags; r.load.kgMilli += (u.kgMilli || 0) + (u.looseMilli || 0); r.load.weighedMilli += lo.closingMilli || 0;
    r.load.loads.push({ loadId: lo.loadId, no: lo.no, loadNo: lo.loadNo, date: lo.date, boxes: u.boxes, bags: u.bags, kgMilli: (u.kgMilli || 0) + (u.looseMilli || 0), weighedMilli: lo.closingMilli || 0 });
  }
  const loadLeft = r => !!(r.load && (r.load.boxes || r.load.bags || r.load.kgMilli));
  const rows = [...by.values()].sort((a, b) => a.itemName.localeCompare(b.itemName)).map(r => {
    const odd = r.remainingMilli < 0 || r.soldMilli < 0 || r.soldMilli > r.receivedMilli || r.notInPattiMilli > r.soldMilli, unsold = r.remainingMilli > 0 || loadLeft(r);
    const status = odd ? 'check' : unsold && r.notInPattiMilli > 0 ? 'unsold_and_waiting' : unsold ? 'unsold' : r.notInPattiMilli > 0 ? 'waiting' : 'finished';
    return { ...r, status, arrivals: r.arrivals.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)), sales: r.sales.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)) };
  });
  const sum = k => rows.reduce((t, r) => t + r[k], 0);
  return { rows, totals: { receivedMilli: sum('receivedMilli'), soldMilli: sum('soldMilli'), remainingMilli: sum('remainingMilli'), notInPattiMilli: sum('notInPattiMilli'), notInPattiValuePaise: sum('notInPattiValuePaise') } };
}

// GET /veg/farmer-patti/:id/more: the Patti's farmer's eligible sales and stock, for "Add more sales" and the stock panel. Works for a closed Patti too (view only).
exports.more = async (req, res) => {
  // A Patti is of one day (its sale day, else its date): only that day's sales and load leftover can be added to it, never another day's.
  const p = await patti404(req.params.id), day = pattiDay(p), sales = await eligibleSales(p.vendorId, day), stock = await farmerStock(p.vendorId);
  const leftover = (await leftoverOf(p.vendorId, day)).map(leftoverRow);   // the farmer's load leftover of that day, to pay on this Patti too (Add to Patti)
  res.json({ pattiId: p.id, open: isOpen(p), sales: sales.map(({ moveIds, ...r }) => r), stock, leftover });
};

// POST /veg/farmer-patti/:id/add-sales { sales: [key] }: adds the chosen eligible sales to the open Patti and recalculates it (goods, commission, net). A sale is claimed for this
// Patti in one conditional step, so it can never be paid in two Pattis; one taken meanwhile is refused and the list is to be reopened. The Patti's own kg and rate on a line (as the
// user entered them) are kept: the added sales' kg are added to that line at the line's Patti rate.
// POST /veg/farmer-patti/:id/add-leftover { lines: [{ loadId, lineId, box?, bag?, kg? }] }: the farmer's load leftover (unsold boxes, bags, kg, and what was written off)
// paid on this open Patti instead of a Patti of its own, at the rate per box, bag or kg given (default: the vegetable's basic price), as a new Patti would pay it.
// Each load line is claimed in one guarded step (as it was when listed): what is still unsold stays in Load stock. The Patti is worked out again.
exports.addLeftover = async (req, res) => {
  const p = await patti404(req.params.id), by = req.user.username, want = Array.isArray((req.body || {}).lines) ? req.body.lines.filter(x => x && x.loadId && x.lineId) : [];
  if (!isOpen(p)) fail(p.status === 'cancelled' ? 'This Patti is cancelled' : 'This Patti is closed: only an approver can reopen it before more is added', 409);
  if (!want.length) fail('Choose the load leftover to add', 400);
  await S.assertDayOpen(require('../utils/dates').today(), req.user);
  const all = new Map((await leftoverOf(p.vendorId, pattiDay(p))).map(r => [r.loadId + '|' + r.lineId, r]));   // that day's leftover only
  const plan = want.map(w => { const r = all.get(w.loadId + '|' + w.lineId) || fail('Some of this leftover is no longer there (sold, or paid in another Patti). The list has been refreshed.', 409, { code: 'leftover_unavailable' });
    const rate = (v, d, what) => (v === '' || v == null ? d : money(v, `the ${what} rate of ${r.itemName} (${r.no})`, { zero: true }));
    return { r, box: rate(w.box, r.boxRatePaise, 'box'), bag: rate(w.bag, r.bagRatePaise, 'bag'), kg: rate(w.kg, r.kgRatePaise, 'kg') }; });
  const lines = p.lines.map(l => ({ ...l }));
  for (const s of plan) for (const [n, rate, w, kgLike] of [[s.r.boxes, s.box, 'boxes', false], [s.r.bags, s.bag, 'bags', false], [s.r.kgMilli, s.kg, 'kg', true]]) if (n > 0)
    lines.push({ lineId: lineIdOf(), itemId: s.r.itemId, itemName: `${s.r.itemName} · leftover ${kgLike ? '' : n + ' ' + w + ' '}(${s.r.no})`.replace('  ', ' '), grade: 'A', billedMilli: kgLike ? n : n * 1000, receivedMilli: kgLike ? n : n * 1000, rejectedMilli: 0, ratePaise: rate,
      saleQtyMilli: 0, saleRatePaise: rate, fromLeftover: true, trays: w === 'bags' ? n : 0, boxes: w === 'boxes' ? n : 0, ...(s.r.mudakku ? { mudakku: true } : {}), inspection: { status: 'passed' } });
  const pctText = p.commissionPct || '10', goods = lines.reduce((t, l) => t + V.lineAmount(l.receivedMilli, l.ratePaise), 0), bp = Math.round(Number(pctText) * 100);
  const commission = Number((BigInt(goods) * BigInt(bp) + 5000n) / 10000n);
  const charges = [...(commission > 0 ? [{ label: `Commission @ ${pctText}%`, type: 'commission', amountPaise: commission }] : []), ...p.charges.filter(c => c.type !== 'commission')];
  const fig = V.pattiFigures({ lines, charges }, { amountOn: p.amountOn || 'received' }), problems = V.pattiProblems({ lines, charges }, fig);
  if (problems.length) fail(problems[0], 400, { errors: problems });
  // Each load line claimed in one guarded step; what this request took is put back if anything after fails.
  const leftRefs = [];
  try {
    for (const s of plan) {
      const r = s.r, sn = r.snap, at = v => (v ? v : { $in: [0, null] }), u = r.unsold, k = { keptBoxes: u.boxes, keptBags: u.bags, keptMilli: u.kgMilli, keptLooseMilli: u.looseMilli };
      const c = await VegLoadInvoice.updateOne({ id: r.loadId, status: 'posted', lines: { $elemMatch: { lineId: r.lineId, leftPattiId: { $in: ['', null] }, soldBoxes: at(sn.soldBoxes), soldBags: at(sn.soldBags), soldMilli: at(sn.soldMilli), soldLooseMilli: at(sn.soldLooseMilli), openedBags: at(sn.openedBags), openedBoxes: at(sn.openedBoxes) } } },
        { $set: { 'lines.$[l].leftPattiId': p.id }, $inc: {   // paid, but not cleared: the boxes stay in Load stock to sell (kept* only marks what the Patti paid)
          'lines.$[l].keptBoxes': k.keptBoxes, 'lines.$[l].keptBags': k.keptBags, 'lines.$[l].keptMilli': k.keptMilli, 'lines.$[l].keptLooseMilli': k.keptLooseMilli } }, { arrayFilters: [{ 'l.lineId': r.lineId }] });
      if (!c.modifiedCount) fail(`${r.itemName} of load ${r.no} was sold or changed just now. The list has been refreshed.`, 409, { code: 'leftover_unavailable' });
      leftRefs.push({ loadId: r.loadId, lineId: r.lineId, ...k });
    }
    const done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'confirmed', phase: 'open', updatedAt: p.updatedAt },
      { $set: { lines, charges, figures: buy.stripFig(fig) }, $push: { leftRefs: { $each: leftRefs }, history: { at: stamp(), by, reason: `Added load leftover: ${plan.map(s => `${s.r.itemName} (${s.r.no})`).join(', ')}`.slice(0, 200), changes: [{ field: 'goods', from: String((p.figures || {}).goodsPaise || 0), to: String(fig.goodsPaise) }] } } }, { new: true }).lean();
    if (!done) fail('This Patti was changed just now. Open it again.', 409);
    res.locals.audit = { entityId: p.id, next: { pattiNo: p.pattiNo, leftover: plan.map(s => `${s.r.no} ${s.r.itemName}`), goodsPaise: fig.goodsPaise, netPayablePaise: fig.netPayablePaise } };
    res.json(await buy.pattiView(done));
  } catch (e) { await releaseLeftover(p, leftRefs); throw e; }
};

exports.addSales = async (req, res) => {
  const p = await patti404(req.params.id), by = req.user.username, keys = (req.body || {}).sales;
  if (!isOpen(p)) fail(p.status === 'cancelled' ? 'This Patti is cancelled' : 'This Patti is closed: only an approver can reopen it before more sales are added', 409);
  if (!Array.isArray(keys) || !keys.length) fail('Choose the sales to add', 400);
  if (keys.length > 200) fail('Add at most 200 sales at a time', 400);
  const list = keys.map(k => String(k || ''));
  if (new Set(list).size !== list.length) fail('The same sale is chosen twice', 400);
  await S.assertDayOpen(require('../utils/dates').today(), req.user);
  const eligible = new Map((await eligibleSales(p.vendorId, pattiDay(p))).map(x => [x.key, x]));   // that day's sales only
  const gone = list.filter(k => !eligible.has(k));
  if (gone.length) fail('Some of these sales are no longer available (paid in another Patti, cancelled, or not this farmer\'s). The list has been refreshed.', 409, { code: 'sale_unavailable', keys: gone });
  const chosen = list.map(k => eligible.get(k)), lines = p.lines.map(l => ({ ...l }));
  for (const x of chosen) {
    const at = lines.find(l => !l.fromStock && l.itemId === x.itemId && l.saleRatePaise === x.ratePaise);
    if (at) { at.saleQtyMilli += x.qtyMilli; at.billedMilli += x.qtyMilli; at.receivedMilli += x.qtyMilli; }
    else lines.push({ lineId: lineIdOf(), itemId: x.itemId, itemName: x.itemName, grade: 'A', billedMilli: x.qtyMilli, receivedMilli: x.qtyMilli, rejectedMilli: 0, ratePaise: x.ratePaise, saleQtyMilli: x.qtyMilli, saleRatePaise: x.ratePaise, inspection: { status: 'passed' } });
  }
  const pctText = p.commissionPct || '10', goods = lines.reduce((s, l) => s + V.lineAmount(l.receivedMilli, l.ratePaise), 0), bp = Math.round(Number(pctText) * 100);
  const commission = Number((BigInt(goods) * BigInt(bp) + 5000n) / 10000n);
  const charges = [...(commission > 0 ? [{ label: `Commission @ ${pctText}%`, type: 'commission', amountPaise: commission }] : []), ...p.charges.filter(c => c.type !== 'commission')];
  const fig = V.pattiFigures({ lines, charges }, { amountOn: p.amountOn || 'received' }), problems = V.pattiProblems({ lines, charges }, fig);
  if (problems.length) fail(problems[0], 400, { errors: problems });
  const dayIds = chosen.filter(x => x.daySaleId).map(x => x.daySaleId), refs = chosen.flatMap(x => x.moveIds.map(moveId => ({ invoiceId: x.invoiceId, moveId }))), moveIds = refs.map(r => r.moveId), byInvoice = new Map();
  for (const r of refs) byInvoice.set(r.invoiceId, [...(byInvoice.get(r.invoiceId) || []), r.moveId]);
  // Each request claims its sales under its own token (not the Patti's id), so a request that loses a race frees only what it took itself; the token becomes the Patti's id once the Patti is saved.
  const token = 'claim~' + S.newId('c'), ids = [...byInvoice.keys()];
  const swap = (from, to) => VegInvoice.updateMany({ id: { $in: ids } }, { $set: { 'lines.$[].parts.$[p].pattiId': to } }, { arrayFilters: [{ 'p.pattiId': from, 'p.moveId': { $in: moveIds } }] });
  for (const [invoiceId, mids] of byInvoice) await VegInvoice.updateOne({ id: invoiceId, status: 'posted' }, { $set: { 'lines.$[].parts.$[p].pattiId': token } }, { arrayFilters: [{ 'p.moveId': { $in: mids }, 'p.pattiId': { $in: ['', null] } }] });
  const claimed = await VegInvoice.find({ id: { $in: ids }, status: 'posted' }).lean();
  const got = claimed.reduce((s, inv) => s + inv.lines.reduce((t, l) => t + l.parts.filter(x => x.pattiId === token && moveIds.includes(x.moveId)).length, 0), 0);
  if (got !== refs.length) { await swap(token, ''); fail('Some of these sales were paid in another Patti just now. The list has been refreshed.', 409, { code: 'sale_unavailable' }); }
  if (dayIds.length) {   // the Sales entry / Retail bill lines are claimed in one step too
    const dg = await VegDaySale.updateMany({ id: { $in: dayIds }, status: 'open', pattiId: '' }, { $set: { pattiId: token } });
    if (dg.modifiedCount !== dayIds.length) { await VegDaySale.updateMany({ pattiId: token }, { $set: { pattiId: '' } }); await swap(token, ''); fail('Some of these sales were paid in another Patti just now. The list has been refreshed.', 409, { code: 'sale_unavailable' }); }
  }
  const swapDay = to => dayIds.length ? VegDaySale.updateMany({ pattiId: token }, { $set: { pattiId: to } }) : null;
  let done = null;
  try {
    done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'confirmed', phase: 'open', updatedAt: p.updatedAt },
      { $set: { lines, charges, figures: buy.stripFig(fig) }, $push: { saleRefs: { $each: refs }, daySaleIds: { $each: dayIds }, history: { at: stamp(), by, reason: `Added ${chosen.length} sale(s)`, changes: [{ field: 'goods', from: String((p.figures || {}).goodsPaise || 0), to: String(fig.goodsPaise) }] } } }, { new: true }).lean();
  } catch (e) { await swap(token, ''); await swapDay(''); throw e; }
  if (!done) { await swap(token, ''); await swapDay(''); fail('This Patti was changed just now. Open it again.', 409); }
  await swap(token, p.id); await swapDay(p.id);
  res.locals.audit = { entityId: p.id, next: { pattiNo: p.pattiNo, added: chosen.map(x => `${x.invoiceNo} ${x.itemName} ${x.qtyMilli}`), goodsPaise: fig.goodsPaise, netPayablePaise: fig.netPayablePaise } };
  res.json(await buy.pattiView(done));
};

// POST /veg/farmer-patti/:id/close: the user closes the Patti: no more sales can be added. Only on purpose, never by itself. Closing again is refused harmlessly.
exports.close = async (req, res) => {
  const p = await patti404(req.params.id), by = req.user.username;
  if (p.status === 'cancelled') fail('This Patti is cancelled', 409);
  if (p.phase === 'closed' || p.phase !== 'open') fail('This Patti is already closed', 409);
  const done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'confirmed', phase: 'open' }, { $set: { phase: 'closed', closedBy: by, closedAt: stamp() }, $push: { history: { at: stamp(), by, reason: 'Closed', changes: [] } } }, { new: true }).lean();
  if (!done) fail('This Patti was closed or changed just now', 409);
  const left = await eligibleSales(p.vendorId, pattiDay(p)), stock = await farmerStock(p.vendorId);
  res.locals.audit = { entityId: p.id, next: { pattiNo: p.pattiNo, closedBy: by, salesLeftOut: left.length, unsoldMilli: stock.totals.remainingMilli } };
  res.json({ ...(await buy.pattiView(done)), leftOut: { sales: left.length, qtyMilli: left.reduce((t, x) => t + x.qtyMilli, 0), valuePaise: left.reduce((t, x) => t + x.valuePaise, 0), unsoldMilli: stock.totals.remainingMilli } });
};

// POST /veg/farmer-patti/:id/reopen { reason }: an approver reopens a closed Patti to add more sales. A reason is required and kept. Nothing paid or collected on it changes; the
// sales it already holds are checked to still be its own first.
exports.reopen = async (req, res) => {
  const p = await patti404(req.params.id), by = req.user.username, reason = require('../services/vegInput').reasonOf((req.body || {}).reason);
  if (p.status !== 'confirmed') fail('Only a confirmed Patti can be reopened', 409);
  if (p.phase === 'open') fail('This Patti is already open', 409);
  const held = new Set(p.saleRefs.map(r => r.moveId));
  const mine = (await VegInvoice.find({ id: { $in: [...new Set(p.saleRefs.map(r => r.invoiceId))] } }).lean()).reduce((n, inv) => n + inv.lines.reduce((t, l) => t + l.parts.filter(x => held.has(x.moveId) && x.pattiId === p.id).length, 0), 0);
  if (mine !== p.saleRefs.length) fail('Some of the sales in this Patti are now in another Patti or changed: it cannot be reopened. Ask for the difference to be checked.', 409, { code: 'refs_changed' });
  const done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'confirmed', phase: { $ne: 'open' } }, { $set: { phase: 'open' }, $push: { history: { at: stamp(), by, reason: 'Reopened: ' + reason, changes: [{ field: 'phase', from: 'closed', to: 'open' }] } } }, { new: true }).lean();
  if (!done) fail('This Patti was reopened or changed just now', 409);
  res.locals.audit = { entityId: p.id, next: { pattiNo: p.pattiNo, reopenedBy: by }, reason };
  res.json(await buy.pattiView(done));
};

// A bill's kg or vegetable was edited: the confirmed Patti that paid for the sale is made again from it. ops: [{ itemId, ratePaise, deltaMilli }] change the Patti's sale lines (the
// Patti kg moves with them); addRefs / dropMoveIds change the sales the Patti holds. The commission is worked out again and the charges and advance stay. dry: only checks (nothing saved).
exports.adjustSales = async (pattiId, { ops, addRefs = [], dropMoveIds = [], why = 'Bill edited' }, { by, dry = false } = {}) => {
  for (let tries = 0; tries < 3; tries++) {
    const p = await VegPatti.findOne({ id: pattiId }).lean();
    if (!p || p.status !== 'confirmed') return null;
    const lines = p.lines.map(l => ({ ...l }));
    for (const o of ops) {
      if (!o.deltaMilli) continue;
      let at = lines.find(l => !l.fromStock && String(l.itemId) === String(o.itemId) && l.saleRatePaise === o.ratePaise) || lines.find(l => !l.fromStock && String(l.itemId) === String(o.itemId));
      if (!at) {
        if (o.deltaMilli < 0) fail(`Patti ${p.pattiNo} has no line for ${o.itemName || 'this vegetable'} to take the kg from`, 409);
        lines.push({ lineId: lineIdOf(), itemId: o.itemId, itemName: o.itemName, grade: 'A', billedMilli: o.deltaMilli, receivedMilli: o.deltaMilli, rejectedMilli: 0, ratePaise: o.ratePaise, saleQtyMilli: o.deltaMilli, saleRatePaise: o.ratePaise, inspection: { status: 'passed' } });
        continue;
      }
      if (at.splitMilli > 0 && at.receivedMilli + o.deltaMilli < 0) fail(`Patti ${p.pattiNo}: ${V.qtyText(at.splitMilli)} kg of ${at.itemName} was split to other farmers. Delete that split Patti first.`, 409, { code: 'has_splits' });
      at.saleQtyMilli = Math.max(0, (at.saleQtyMilli || 0) + o.deltaMilli); at.billedMilli = Math.max(0, at.billedMilli + o.deltaMilli); at.receivedMilli = Math.max(0, at.receivedMilli + o.deltaMilli);
    }
    const kept = lines.filter(l => l.fromStock || l.saleQtyMilli > 0 || l.receivedMilli > 0 || l.splitMilli > 0);
    if (!kept.length) fail(`Patti ${p.pattiNo} would be left with no sales. Cancel that Patti first.`, 409);
    const pctText = p.commissionPct || '10', goods = kept.reduce((s, l) => s + V.lineAmount(l.receivedMilli, l.ratePaise), 0), bp = Math.round(Number(pctText) * 100);
    const commission = Number((BigInt(goods) * BigInt(bp) + 5000n) / 10000n);
    const charges = [...(commission > 0 ? [{ label: `Commission @ ${pctText}%`, type: 'commission', amountPaise: commission }] : []), ...p.charges.filter(c => c.type !== 'commission')];
    const fig = V.pattiFigures({ lines: kept, charges }, { amountOn: p.amountOn || 'received' }), problems = V.pattiProblems({ lines: kept, charges }, fig);
    if (problems.length) fail(problems[0], 400, { errors: problems });
    const paid = (await VegPayment.find({ pattiId: p.id, status: 'posted' }).select('amountPaise').lean()).reduce((t, x) => t + x.amountPaise, 0);
    if (fig.netPayablePaise - (p.advancePaise || 0) < paid) fail(`Patti ${p.pattiNo} would be less than the ₹${(paid / 100).toFixed(2)} already paid on it. Reverse that payment first.`, 409);
    if (fig.netPayablePaise < (p.advancePaise || 0)) fail(`Patti ${p.pattiNo} would be less than the advance it collected`, 409);
    if (dry) return { pattiNo: p.pattiNo, from: (p.figures || {}).netPayablePaise || 0, to: fig.netPayablePaise };
    const drop = new Set(dropMoveIds), saleRefs = [...(p.saleRefs || []).filter(r => !drop.has(r.moveId)), ...addRefs];
    const done = await VegPatti.findOneAndUpdate({ id: p.id, status: 'confirmed', updatedAt: p.updatedAt },
      { $set: { lines: kept, charges, figures: buy.stripFig(fig), saleRefs }, $push: { history: { at: stamp(), by, reason: String(why).slice(0, 200), changes: [{ field: 'goods', from: String((p.figures || {}).goodsPaise || 0), to: String(fig.goodsPaise) }, { field: 'netPayable', from: String((p.figures || {}).netPayablePaise || 0), to: String(fig.netPayablePaise) }] } } }, { new: true }).lean();
    if (done) return { pattiNo: p.pattiNo, from: (p.figures || {}).netPayablePaise || 0, to: fig.netPayablePaise };
  }
  fail('A Patti was changed a moment ago. Open the bill again.', 409);
};
// A bill's rate was changed (arrival price corrected after its Patti was made): the Patti that paid for that sale shows the new sale value and average for the vegetable
// (its lines' saleRatePaise: the day's average, on the Patti and on Patti rate fixing). The Patti rate paid to the farmer and its amount stay as they were.
// qtyMilli: the kg of the sale in this Patti; fromPaise / toPaise: the bill's rate before and after.
exports.adjustSaleRate = async (pattiId, { itemId, itemName, qtyMilli, fromPaise, toPaise, why = 'Bill rate changed' }, { by } = {}) => {
  const p = await VegPatti.findOne({ id: pattiId, status: 'confirmed' }).lean();
  if (!p || !(qtyMilli > 0) || fromPaise === toPaise) return null;
  const delta = V.lineAmount(qtyMilli, toPaise) - V.lineAmount(qtyMilli, fromPaise);
  let changed = false;
  const lines = p.lines.map(l => {
    if (l.fromStock || l.fromLeftover || String(l.itemId) !== String(itemId) || !(l.saleQtyMilli > 0)) return l;
    const value = V.lineAmount(l.saleQtyMilli, l.saleRatePaise || 0) + delta, rate = Math.max(0, Math.round(value * 1000 / l.saleQtyMilli));
    if (rate === l.saleRatePaise) return l;
    changed = true; return { ...l, saleRatePaise: rate };
  });
  if (!changed) return null;
  const was = (p.lines.find(l => String(l.itemId) === String(itemId) && !l.fromStock) || {}).saleRatePaise || 0, now = (lines.find(l => String(l.itemId) === String(itemId) && !l.fromStock) || {}).saleRatePaise || 0;
  await VegPatti.updateOne({ id: p.id }, { $set: { lines }, $push: { history: { at: stamp(), by: by || '', reason: String(why).slice(0, 200), changes: [{ field: `${itemName || 'sale'} average`, from: String(was), to: String(now) }] } } });
  return { pattiNo: p.pattiNo, from: was, to: now };
};
// POST /veg/farmer-patti/cash-sale { vendorId, date?, customerId, itemId, qty, rate }: a cash sale of the farmer's vegetable typed on the Patti page. It is made as a real Sales entry line
// (cash, for this farmer), so it is on the day's sheet, in the customer's records and waits for a Patti like any other sale; the Patti page lists it at once.
exports.cashSale = async (req, res) => {
  await farmer404((req.body || {}).vendorId);
  req.body = { ...req.body, mode: 'cash' };   // no customer chosen: a cash bill (the day sheet's readLine puts it on the CASH BILL customer)
  return require('./vegDaySheetController').create(req, res);
};
// GET /veg/farmer-patti/cash-sales?vendorId: the farmer's cash sales no bill and no Patti has taken, to be corrected or removed on the Patti page before the Patti is made.
exports.cashSales = async (req, res) => {
  const f = await farmer404(req.query.vendorId);
  const lines = await VegDaySale.find({ vendorId: f.id, status: 'open', mode: 'cash', pattiId: '', invoiceId: '' }).sort({ date: 1, lineNo: 1 }).lean();
  const names = new Map((await VegParty.find({ id: { $in: [...new Set(lines.map(l => l.customerId))] } }).select('id name').lean()).map(c => [c.id, c.name]));
  res.json({ rows: lines.map(l => ({ id: l.id, date: l.date, lineNo: l.lineNo, customer: names.get(l.customerId) || '', itemId: l.itemId, itemName: l.itemName, qtyMilli: l.qtyMilli, ratePaise: l.ratePaise, amountPaise: l.amountPaise })) });
};
const cashLine404 = async id => { const l = await VegDaySale.findOne({ id: String(id || '') }).lean(); if (!l || l.mode !== 'cash') fail('No such cash sale', 404); return l; };
// PUT /veg/farmer-patti/cash-sales/:id { itemId?, qty?, rate? }: the vegetable, kg or price of a cash sale corrected (only while it is in no Patti and no bill; the day sheet keeps what it was).
exports.cashSaleEdit = async (req, res) => {
  await cashLine404(req.params.id);
  req.body = { ...req.body, mode: 'cash', reason: (req.body && req.body.reason) || 'Corrected on the Farmer Patti page' };
  return require('./vegDaySheetController').update(req, res);
};
// POST /veg/farmer-patti/cash-sales/:id/delete: a wrong cash sale removed (kept, marked deleted, on the day sheet's record).
exports.cashSaleRemove = async (req, res) => {
  await cashLine404(req.params.id);
  req.body = { ...req.body, reason: (req.body && req.body.reason) || 'Removed on the Farmer Patti page' };
  return require('./vegDaySheetController').remove(req, res);
};
exports.eligibleSales = eligibleSales; exports.farmerStock = farmerStock; exports.isOpen = isOpen;

// The boxes and bags entered on the arrival lines a set of batches came from, each arrival line counted once: batch id → { key, n }.
exports.arrivalBoxes = async batchIds => {
  const ids = [...new Set(batchIds.filter(Boolean))], out = new Map();
  if (!ids.length) return out;
  for (const a of await VegArrival.find({ $or: [{ 'lines.batchId': { $in: ids } }, { 'lines.rejectedBatchId': { $in: ids } }] }).select('id lines.lineId lines.batchId lines.rejectedBatchId lines.trays lines.bags').lean())
    for (const l of a.lines) { const v = { key: a.id + '|' + l.lineId, n: (l.trays || 0) + (l.bags || 0) }; for (const b of [l.batchId, l.rejectedBatchId]) if (b) out.set(b, v); }
  return out;
};
exports.loadCharges = loadCharges;
exports.unsoldOf = unsoldOf; exports.leftoverOf = leftoverOf;
exports.waiting = waiting; exports.unsoldOf = unsoldOf; exports.arrivalsOf = arrivalsOf;
