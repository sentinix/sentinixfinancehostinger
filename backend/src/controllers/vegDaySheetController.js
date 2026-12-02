// Vegetables wholesale: the day's sales sheet, as the market works (Sales entry → Patti rate fixing → Credit bill).
//   Sales entry: one line per sale: vyapari (customer), vegetable, kg, rate, farmer, credit or cash, boxes. Sold on the spot, so no load is received first and no
//     stock is kept. A line is changed or deleted (kept, with who and why) only while it is in no bill and no Patti.
//   Patti rate fixing (a sale date): every farmer × vegetable of the day with the kg sold, the sale value, the average rate (value ÷ kg) and the boxes. The Patti
//     weight and rate (one or two pairs) are entered; left blank they are the kg sold at the average rate. Confirm makes each farmer's Patti (commission as in
//     Settings), paid like any Patti; its lines are claimed in one step, so a line is in one Patti only.
//   Credit bill (a date): Create makes one bill per customer from the day's lines not billed (cash lines: a cash bill, received in full), with the customer's
//     opening balance and what they paid that day, as printed (opening + veg value − today's collection = bill amount). The lines are claimed in one step, so a
//     line is billed once; cancelling the bill (Bill delete: Invoices → Cancel) frees them.
const { VegDaySale, VegParty, VegItem, VegInvoice, VegPayment, VegPatti, VegTrayMove, VegArrival, VegLoadInvoice, VegChangeRequest, VegReturn, VegBatch } = require('../models');
const S = require('../services/vegStore');
const { assertCredit } = require('../services/vegCredit');
const V = require('../services/vegBook');
const A = require('../services/vegAccounts');
const { text, strip, qty, count, money, dateOf, lineIdOf, reasonOf, editReasonOf } = require('../services/vegInput');
const { nowTime, today, diffDays } = require('../utils/dates');
const { fail, HttpError } = require('../utils/http');

const stamp = () => new Date().toISOString();
const names = async ids => new Map((await VegParty.find({ id: { $in: [...new Set(ids.filter(Boolean))] } }).select('id name shopNo kind active').lean()).map(p => [p.id, p]));
const avgRate = (valuePaise, milli) => (milli > 0 ? Math.round(valuePaise * 1000 / milli) : 0);
const line404 = async id => (await VegDaySale.findOne({ id: String(id || '') }).lean()) || fail('No such line', 404);
const locked = l => (l.invoiceId ? `Line ${l.lineNo} is in a bill: delete the bill first` : l.pattiId ? `Line ${l.lineNo} is in a Patti: cancel the Patti first` : '');

// The fields of a line from the form, checked.
// A cash sale needs no customer name: it is put on the shop's "CASH BILL" customer (made once, the first time one is entered). A credit sale always needs its customer.
async function cashCustomer(req) {
  const find = () => VegParty.findOne({ kind: 'customer', shopNo: 'CASH' }).lean();
  let c = await find();
  if (!c) {
    try { c = (await VegParty.create({ kind: 'customer', name: 'CASH BILL', shopNo: 'CASH', partyNo: await require('../services/financeStore').nextNo('vegPartySeq', 'VP'), createdBy: req.user.username })).toObject(); }
    catch (e) { c = await find(); if (!c) throw e; }
  }
  return c;
}
exports.cashCustomer = cashCustomer;
// The shop's CASH BILL customer: a counter sale with no credit. Its bills are always paid in full when made (cash, UPI, bank...), so it never owes.
const isCashParty = c => !!c && c.kind === 'customer' && c.shopNo === 'CASH';
exports.isCashParty = isCashParty;
// A Retail or Order bill just made goes into the customer's bill of that day (one bill per customer per day): the bill to send back, with what was merged.
async function oneBill(req, res, sell, inv) {
  const won = await sell.oneBillOfDay(inv, { by: req.user.username, user: req.user });
  if (!won.mergedNos) return sell.invoiceView(inv);
  if (res.locals.audit && res.locals.audit.next) res.locals.audit.next.mergedInto = `${inv.invoiceNo} → ${won.invoiceNo}`;
  return { ...(await sell.invoiceView(won)), mergedFrom: inv.invoiceNo, mergedNos: won.mergedNos };
}
// A CASH BILL bill changed (edited): what was received on it is made the bill's total again, so nothing stays owing: the difference is received in the bill's
// own mode (its last receipt's), or, when the bill came down, the receipts are reversed and the new total received again.
async function settleCashBill(inv, { by, mode = '', date }) {
  const pays = await VegPayment.find({ invoiceId: inv.id, kind: 'in', status: 'posted', mode: { $ne: 'deduction' } }).sort({ _id: 1 }).lean();
  const paid = pays.reduce((t, p) => t + p.amountPaise, 0), how = mode || (pays.length ? pays[pays.length - 1].mode : 'cash'), c = await VegParty.findOne({ id: inv.customerId }).lean(), sell = require('./vegSalesController');
  if (paid === inv.totalPaise) return;
  if (paid < inv.totalPaise) { await sell.receive({ customer: c, invoice: inv, amountPaise: inv.totalPaise - paid, mode: how, reference: '', date, note: 'With ' + inv.invoiceNo + ' (bill changed)', by }); return; }
  await VegPayment.updateMany({ id: { $in: pays.map(p => p.id) } }, { $set: { status: 'reversed', reversedDate: today(), reverseReason: `${inv.invoiceNo} changed: received again at ${(inv.totalPaise / 100).toFixed(2)}`, reversedBy: by } });
  if (inv.totalPaise > 0) await sell.receive({ customer: c, invoice: inv, amountPaise: inv.totalPaise, mode: how, reference: '', date, note: 'With ' + inv.invoiceNo + ' (bill changed)', by });
}
exports.settleCashBill = settleCashBill;
async function readLine(b, req) {
  const cash = b.mode === 'cash' || b.mode === 2 || b.mode === '2';
  if (cash && !b.customerId && req) b = { ...b, customerId: (await cashCustomer(req)).id };
  const [c, f, item] = await Promise.all([VegParty.findOne({ id: String(b.customerId || ''), kind: 'customer' }).lean(), VegParty.findOne({ id: String(b.vendorId || ''), kind: 'supplier' }).lean(),
    VegItem.findOne({ id: String(b.itemId || '') }).lean()]);
  if (!c) fail(cash ? 'Choose the customer, or leave it blank for a cash bill' : 'Choose the vyapari (customer): a credit bill needs the customer');
  if (!c.active) fail(`${c.name} is inactive`);
  if (!item) fail('Choose the vegetable');
  if (!f) fail('Choose the farmer');
  if (!f.active) fail(`${f.name} is inactive`);
  const q = qty(b.qty, 'the kg'), ratePaise = money(b.rate, 'the rate');
  return { customerId: c.id, vendorId: f.id, itemId: item.id, itemName: item.name + (item.variety ? ' · ' + item.variety : ''), qtyMilli: q, ratePaise, amountPaise: V.lineAmount(q, ratePaise),
    mode: b.mode === 'cash' || b.mode === 2 || b.mode === '2' ? 'cash' : 'credit', boxes: count(b.boxes, 'the boxes') };
}
async function rowsOf(list) {
  const n = await names(list.flatMap(l => [l.customerId, l.vendorId]));
  const nos = new Map((await VegInvoice.find({ id: { $in: list.map(l => l.invoiceId).filter(x => x && !x.startsWith('claim:')) } }).select('id invoiceNo').lean()).map(i => [i.id, i.invoiceNo]));
  const pts = new Map((await VegPatti.find({ id: { $in: list.map(l => l.pattiId).filter(Boolean) } }).select('id pattiNo').lean()).map(p => [p.id, p.pattiNo]));
  return list.map(l => ({ ...strip(l), customer: (n.get(l.customerId) || {}).name || '', shopNo: (n.get(l.customerId) || {}).shopNo || '', farmer: (n.get(l.vendorId) || {}).name || '',
    farmerCode: (n.get(l.vendorId) || {}).shopNo || '', invoiceNo: nos.get(l.invoiceId) || '', pattiNo: pts.get(l.pattiId) || '' }));
}

// ---------------- Sales entry

// GET /veg/day-sales?date: the day's lines in order, with the totals (credit and cash), by farmer and vegetable, by customer (billable), and the farmers' trays.
exports.list = async (req, res) => {
  const date = dateOf(req.query.date, 'The date');
  const list = await VegDaySale.find({ date, status: 'open' }).sort({ lineNo: 1 }).lean(), rows = await rowsOf(list);
  const sum = (xs, k) => xs.reduce((s, x) => s + x[k], 0);
  // One farmer's lot given to several customers: each farmer's vegetables of the day (kg, value, boxes, to how many customers), and each customer's billable amount.
  const byFarmer = new Map(), byCustomer = new Map();
  for (const r of rows) {
    const fk = r.vendorId + '|' + r.itemId, f = byFarmer.get(fk) || { vendorId: r.vendorId, farmer: r.farmer, farmerCode: r.farmerCode, itemId: r.itemId, itemName: r.itemName, qtyMilli: 0, amountPaise: 0, boxes: 0, customers: new Set() };
    f.qtyMilli += r.qtyMilli; f.amountPaise += r.amountPaise; f.boxes += r.boxes; f.customers.add(r.customerId); byFarmer.set(fk, f);
    const c = byCustomer.get(r.customerId) || { customerId: r.customerId, customer: r.customer, shopNo: r.shopNo, lines: 0, qtyMilli: 0, creditPaise: 0, cashPaise: 0, amountPaise: 0, boxes: 0 };
    c.lines++; c.qtyMilli += r.qtyMilli; c[r.mode === 'cash' ? 'cashPaise' : 'creditPaise'] += r.amountPaise; c.amountPaise += r.amountPaise; c.boxes += r.boxes; byCustomer.set(r.customerId, c);
  }
  // The farmers' trays: what they had with us before the day, received from them and given back to them that day, and what is with us after.
  const dayMoves = await VegTrayMove.find({ date, status: 'posted', type: { $in: ['from_vendor', 'to_vendor'] } }).select('partyId').lean();
  const fids = [...new Set([...rows.map(r => r.vendorId), ...dayMoves.map(m => m.partyId).filter(Boolean)])];
  const moves = fids.length ? await VegTrayMove.find({ partyId: { $in: fids }, status: 'posted', date: { $lte: date } }).select('partyId type qty partyDelta date').lean() : [];
  const fn = await names(fids), farmerTrays = fids.filter(id => (fn.get(id) || {}).kind === 'supplier').map(id => {
    const mine = moves.filter(m => m.partyId === id), today = mine.filter(m => m.date === date);
    return { vendorId: id, farmer: fn.get(id).name, farmerCode: fn.get(id).shopNo || '', before: mine.filter(m => m.date < date).reduce((t, m) => t + m.partyDelta, 0),
      received: today.filter(m => m.type === 'from_vendor').reduce((t, m) => t + m.qty, 0), given: today.filter(m => m.type === 'to_vendor').reduce((t, m) => t + m.qty, 0), after: mine.reduce((t, m) => t + m.partyDelta, 0) };
  }).sort((a, b) => a.farmer.localeCompare(b.farmer));
  res.json({ date, rows, farmers: [...byFarmer.values()].map(f => ({ ...f, customers: f.customers.size })).sort((a, b) => a.farmer.localeCompare(b.farmer) || a.itemName.localeCompare(b.itemName)),
    customers: [...byCustomer.values()].sort((a, b) => a.customer.localeCompare(b.customer)), farmerTrays, totals: { lines: rows.length, qtyMilli: sum(rows, 'qtyMilli'), amountPaise: sum(rows, 'amountPaise'), creditPaise: sum(rows.filter(r => r.mode === 'credit'), 'amountPaise'),
    cashPaise: sum(rows.filter(r => r.mode === 'cash'), 'amountPaise'), boxes: sum(rows, 'boxes') } });
};

// POST /veg/day-sales { date?, customerId, itemId, qty, rate, vendorId, mode?: credit|cash, boxes? }: the next line of the day.
exports.create = async (req, res) => {
  const b = req.body || {}, date = dateOf(b.date, 'The date');
  await S.assertDayOpen(date, req.user);
  const v = await readLine(b, req), last = await VegDaySale.findOne({ date }).sort({ lineNo: -1 }).select('lineNo').lean();
  const l = (await VegDaySale.create({ ...v, date, lineNo: (last ? last.lineNo : 0) + 1, createdBy: req.user.username })).toObject();
  res.locals.audit = { entityId: l.id, next: { date, lineNo: l.lineNo, itemName: l.itemName, qtyMilli: l.qtyMilli, ratePaise: l.ratePaise, amountPaise: l.amountPaise, mode: l.mode } };
  res.status(201).json((await rowsOf([l]))[0]);
};

// PUT /veg/day-sales/:id { customerId, itemId, qty, rate, vendorId, mode, boxes, reason? }: only while the line is in no bill and no Patti; kept in its edits.
exports.update = async (req, res) => {
  const l = await line404(req.params.id), b = req.body || {};
  if (l.status !== 'open') fail('This line is deleted', 409);
  if (locked(l)) fail(locked(l), 409);
  await S.assertDayOpen(l.date, req.user);
  const v = await readLine({ customerId: l.customerId, vendorId: l.vendorId, itemId: l.itemId, qty: l.qtyMilli / 1000, rate: l.ratePaise / 100, mode: l.mode, boxes: l.boxes, ...b }, req);
  const before = { customerId: l.customerId, vendorId: l.vendorId, itemId: l.itemId, qtyMilli: l.qtyMilli, ratePaise: l.ratePaise, mode: l.mode, boxes: l.boxes };
  const done = await VegDaySale.findOneAndUpdate({ id: l.id, status: 'open', invoiceId: '', pattiId: '' }, { $set: v, $push: { edits: { at: stamp(), by: req.user.username, reason: text(b.reason, 200), before, after: v } } }, { new: true }).lean();
  if (!done) fail('This line was billed or put in a Patti just now', 409);
  res.locals.audit = { entityId: l.id, previous: before, next: v, reason: text(b.reason, 200) };
  res.json((await rowsOf([done]))[0]);
};

// POST /veg/day-sales/:id/delete { reason }: kept, marked deleted; only while it is in no bill and no Patti.
exports.remove = async (req, res) => {
  const l = await line404(req.params.id), reason = text((req.body || {}).reason, 200);
  if (reason.length < 3) fail('Give a reason');
  if (locked(l)) fail(locked(l), 409);
  await S.assertDayOpen(l.date, req.user);
  const done = await VegDaySale.findOneAndUpdate({ id: l.id, status: 'open', invoiceId: '', pattiId: '' }, { $set: { status: 'deleted', deleteReason: reason, deletedBy: req.user.username, deletedAt: stamp() } }, { new: true }).lean();
  if (!done) fail('This line was deleted, billed or put in a Patti just now', 409);
  res.locals.audit = { entityId: l.id, previous: { lineNo: l.lineNo, amountPaise: l.amountPaise }, next: { status: 'deleted' }, reason };
  res.json({ ok: true });
};

// ---------------- Patti rate fixing

// The day's lines not in a Patti, by farmer and vegetable: kg sold, sale value, average rate and boxes (bags counted with them).
function fixRows(list) {
  const by = new Map();
  for (const l of list) {
    // Sold by the box / bag (Retail bill from a load: qtyMilli is the count × 1000, the rate per box): a row of its own, apart from the loose kg, as on the Patti.
    // A whole box / bag of a load sold by its weight: a row of its own too (its boxes and their kg), apart from the loose kg of the opened ones.
    const whole = require('./vegFarmerPattiController').isWhole(l);
    const k = l.vendorId + '|' + l.itemId + (l.mud ? '|mud' : '') + (l.byBox ? '|box' : '') + (whole ? '|whole' : ''), r = by.get(k) || { key: k, vendorId: l.vendorId, itemId: l.itemId, itemName: l.itemName, ...(l.mud ? { mudakku: true } : {}), ...(l.byBox ? { byBox: true } : {}), ...(whole ? { whole: true } : {}), qtyMilli: 0, valuePaise: 0, boxes: 0, lineIds: [] };
    r.qtyMilli += l.qtyMilli; r.valuePaise += l.amountPaise; r.boxes += l.byBox ? Math.round(l.qtyMilli / 1000) : (l.boxes || 0) + (l.bags || 0); r.lineIds.push(l.id);
    if (!l.byBox) { r.rates = r.rates || []; let x = r.rates.find(y => y.ratePaise === (l.ratePaise || 0)); if (!x) r.rates.push(x = { ratePaise: l.ratePaise || 0, qtyMilli: 0, valuePaise: 0, boxes: 0 }); x.qtyMilli += l.qtyMilli; x.valuePaise += l.amountPaise; x.boxes += (l.boxes || 0) + (l.bags || 0); }   // its sales by rate
    by.set(k, r);   // boxes and bags sold (a Retail bill by the bag too), as the arrival rows count them
  }
  return [...by.values()].map(r => ({ ...r, avgRatePaise: avgRate(r.valuePaise, r.qtyMilli) }));
}

// The Sales entry / Retail bill lines of the day's stock not in a Patti (Patti rate fixing: what was sold of that day's loads and arrivals, that day or later).
// A line belongs to the day its stock came: the load day of its arrival line, else its arrival's day, else its load's day, else its own date (as for the Patti).
// Each line marked Mudakku (mud) when its stock was: its arrival line's quality Poor / Average, or the load line it was sold from keyed Poor / Average, as on the farmer's Patti.
const openOfDay = async date => {
  const all = await VegDaySale.find({ date: { $gte: date }, status: 'open', pattiId: '', keptPattiId: { $in: ['', null] } }).lean();   // kept stock sold: not the farmer's
  const arrIds = [...new Set(all.filter(l => l.arrivalId).map(l => l.arrivalId))], q = new Map(), arrDay = new Map(), lineLoad = new Map();
  if (arrIds.length) for (const a of await VegArrival.find({ id: { $in: arrIds } }).select('id date lines.lineId lines.quality lines.loadId').lean()) {
    arrDay.set(a.id, a.date);
    for (const y of a.lines) { q.set(a.id + '|' + y.lineId, ['poor', 'average'].includes(y.quality)); if (y.loadId) lineLoad.set(a.id + '|' + y.lineId, y.loadId); }
  }
  const loadIds = [...new Set([...all.filter(l => !l.arrivalId && l.loadId).map(l => l.loadId), ...lineLoad.values()])], loadDay = new Map();
  if (loadIds.length) for (const x of await VegLoadInvoice.find({ id: { $in: loadIds } }).select('id date lines.lineId lines.grade').lean()) {
    loadDay.set(x.id, x.date);
    for (const y of x.lines) q.set(x.id + '|' + y.lineId, require('../services/vegLoadStock').gradeQuality(y.grade) === 'poor');
  }
  const dayOf = l => (l.arrivalId ? loadDay.get(lineLoad.get(l.arrivalId + '|' + l.arrivalLineId)) || arrDay.get(l.arrivalId) : '') || (l.loadId ? loadDay.get(l.loadId) : '') || l.date;
  return all.filter(l => dayOf(l) === date).map(l => ({ ...l, mud: !!(l.arrivalId ? q.get(l.arrivalId + '|' + l.arrivalLineId) : l.loadId ? q.get(l.loadId + '|' + l.loadLineId) : false) }));
};

// GET /veg/rate-fixing?date: the sale date's farmers and vegetables waiting for a Patti, and the Pattis already made from it.
exports.rateFixing = async (req, res) => {
  const date = dateOf(req.query.date, 'The sale date');
  // saved: the weights and rates saved for the day (Save rates), filled in on the sheet and on each farmer's Farmer Patti.
  const saved = (await require('../models').VegRateFix.find({ saleDate: date }).lean()).map(x => ({ key: x.key, vendorId: x.vendorId, itemId: x.itemId, pairs: x.pairs }));
  res.json({ ...(await rateFixingDay(date)), saved });
};
// GET /veg/rate-fixing/detail?date=&vendorId=&itemId=&mud=1: what is behind one row of Patti rate fixing, for the office to see all its kg and prices: the farmer's
// arrivals of that vegetable on the sale date (arrival no., time, buyer, kg, rejected, price, amount, its bill) and the Sales entry / Retail bill lines of it on that
// date (customer, kg, price, amount, its bill). mud=1: only Mudakku (Poor), else only the Good. Cancelled arrivals and deleted lines are left out.
exports.rateFixingDetail = async (req, res) => {
  const date = dateOf(req.query.date, 'The sale date'), vendorId = String(req.query.vendorId || ''), itemId = String(req.query.itemId || ''), mud = req.query.mud === '1';
  if (!vendorId || !itemId) fail('Choose the farmer and the vegetable');
  res.json(await rateFixingDetailOf(date, vendorId, itemId, mud));
};
// The same for the owner's rate link (its sale date only): see vegRateLinkController ownerDetail.
async function rateFixingDetailOf(date, vendorId, itemId, mud) {
  const isMud = q => q === 'poor' || q === 'average';
  const { VegArrival, VegInvoice } = require('../models');
  // The Sales entry / Retail bill lines counted on the sheet for this day (openOfDay: the day's stock, sold that day or later, Mudakku marked as on the sheet).
  const [arrivals, open] = await Promise.all([VegArrival.find({ date, vendorId, status: { $ne: 'cancelled' }, 'lines.itemId': itemId }).sort({ createdAt: 1 }).lean(), openOfDay(date)]);
  const sales = open.filter(d => d.vendorId === vendorId && String(d.itemId) === itemId && !!d.mud === mud);
  const rows = [];
  for (const a of arrivals) for (const l of a.lines) {
    if (l.itemId !== itemId || isMud(l.quality) !== mud) continue;
    const kg = Math.max(0, (l.qtyMilli || 0) - (l.rejectedMilli || 0));
    rows.push({ kind: 'arrival', ref: a.no, time: a.time || '', customerId: l.customerId || '', shopNo: l.shopNo || '', cash: !l.customerId && !!l.cashPayMode, qtyMilli: l.qtyMilli || 0, rejectedMilli: l.rejectedMilli || 0, kgMilli: kg,
      boxes: l.trays || 0, bags: l.bags || 0, ratePaise: l.ratePaise || 0, amountPaise: V.lineAmount(kg, l.ratePaise || 0), invoiceId: l.invoiceId || '', billStatus: l.billStatus || '', quality: l.quality || '' });
  }
  for (const d of sales)
    rows.push({ kind: d.byBox ? 'retail-box' : 'sale', ref: d.lineNo ? 'Line ' + d.lineNo : '', time: '', soldOn: d.date, customerId: d.customerId, shopNo: '', cash: false, qtyMilli: d.qtyMilli, rejectedMilli: 0, kgMilli: d.byBox ? 0 : d.qtyMilli,
      boxes: d.byBox ? Math.round(d.qtyMilli / 1000) : (d.boxes || 0), bags: d.bags || 0, ratePaise: d.ratePaise, amountPaise: d.amountPaise, invoiceId: d.invoiceId && !d.invoiceId.startsWith('claim:') ? d.invoiceId : '', byBox: !!d.byBox });
  const ppl = await names(rows.map(r => r.customerId)), invs = new Map((await VegInvoice.find({ id: { $in: [...new Set(rows.map(r => r.invoiceId).filter(Boolean))] } }).select('id invoiceNo').lean()).map(i => [i.id, i.invoiceNo]));
  for (const r of rows) { const c = ppl.get(r.customerId); r.buyer = r.cash ? 'CASH BILL' : c ? c.name : ''; r.shopNo = r.shopNo || (c && c.shopNo) || ''; r.invoiceNo = invs.get(r.invoiceId) || ''; }
  const sum = k => rows.reduce((t, r) => t + (r[k] || 0), 0);
  return ({ date, vendorId, itemId, mud, rows, totals: { kgMilli: sum('kgMilli'), rejectedMilli: sum('rejectedMilli'), boxes: sum('boxes'), bags: sum('bags'), amountPaise: sum('amountPaise'), avgRatePaise: avgRate(sum('amountPaise'), sum('kgMilli')) } });
}
exports.rateFixingDetailOf = rateFixingDetailOf;
// POST /veg/rate-fixing/save { saleDate, rows: [{ key, pairs: [{ qty, rate, boxes? }] }] }: Patti rate fixing's Save rates. The weights and rates are kept for the
// day's rows (a row sent with no pairs: its saved rates are taken away). No Patti is made: the Farmer Patti fills them in and the Patti is made there.
exports.saveRates = async (req, res) => {
  const b = req.body || {}, date = dateOf(b.saleDate, 'The sale date'), by = req.user.username, { VegRateFix } = require('../models');
  const day = await rateFixingDay(date), byKey = new Map(day.rows.map(r => [r.key, r])), done = [];
  const rows = Array.isArray(b.rows) ? b.rows : [];
  if (rows.length > 2000) fail('Too many rows at once');
  const plan = [];
  for (const x of rows) {
    const r = byKey.get(String(x && x.key || '')) || fail('A row is no longer waiting for a Patti (made or changed just now). Open the sheet again.', 409);
    const nm = `${r.farmer} · ${r.itemName}${r.mudakku ? ' Mudakku' : ''}`;
    const pairs = (Array.isArray(x.pairs) ? x.pairs : []).filter(y => y && !((y.qty === '' || y.qty == null) && (y.rate === '' || y.rate == null))).slice(0, 10).map((y, i) => ({
      qtyMilli: qty(y.qty, `the Patti weight ${i + 1} of ${nm}`), ratePaise: money(y.rate, `the Patti rate ${i + 1} of ${nm}`, { zero: true }), boxes: y.boxes === '' || y.boxes == null ? 0 : count(y.boxes, `the boxes ${i + 1} of ${nm}`) }));
    const total = pairs.reduce((t, y) => t + y.qtyMilli, 0);
    // The Super Admin (or the Vegetable Head, who changes like them) may put more weight on the Patti than was sold (a weighing put right), up to what came in that
    // day for the farmer's vegetable (every arrival, as the panel below the row adds them), never above; everyone else up to what was sold.
    if (total > r.qtyMilli) {
      if (!require('../services/pastDate').superFor(req.user, 'veg')) fail(`${nm}: the Patti weights (${V.qtyText(total)}) are more than was sold (${V.qtyText(r.qtyMilli)})`);
      const came = (await rateFixingDetailOf(date, r.vendorId, String(r.itemId), !!r.mudakku)).totals.kgMilli;
      if (total > Math.max(r.qtyMilli, came)) fail(`${nm}: the Patti weights (${V.qtyText(total)}) are more than came in that day (${V.qtyText(Math.max(r.qtyMilli, came))})`);
    }
    if (pairs.some(y => !(y.qtyMilli > 0))) fail(`${nm}: enter the Patti weight of each rate`);
    plan.push({ r, pairs });
  }
  for (const { r, pairs } of plan) {
    if (!pairs.length) { await VegRateFix.deleteOne({ saleDate: date, key: r.key }); continue; }
    await VegRateFix.updateOne({ saleDate: date, key: r.key }, { $set: { vendorId: r.vendorId, itemId: r.itemId, itemName: r.itemName, mudakku: !!r.mudakku, byBox: !!r.byBox, whole: !!r.whole, pairs, by } }, { upsert: true });
    done.push(`${r.farmer} · ${r.itemName}${r.mudakku ? ' Mudakku' : ''}: ${pairs.map(y => `${V.qtyText(y.qtyMilli)} @ ${(y.ratePaise / 100).toFixed(2)}`).join(' + ')}`);
  }
  res.locals.audit = { next: { saleDate: date, rows: done.length, lines: done } };
  res.json({ saved: done.length, farmers: new Set(plan.filter(x => x.pairs.length).map(x => x.r.vendorId)).size });
};
// A Patti's lines of a vegetable (not unsold stock nor load leftover): the Patti weight and rate the sheet shows and saves (PUT /veg/farmer-patti/:id).
const pattiLinesOf = (p, itemId, mud = false) => (p.lines || []).filter(l => String(l.itemId) === String(itemId) && !!l.mudakku === !!mud && !l.fromStock && !l.fromLeftover).map(l => ({ lineId: l.lineId, qtyMilli: l.receivedMilli || 0, ratePaise: l.ratePaise || 0 }));
// Groups rows into one per key: start(row) makes the group (its key in .key), add(group, row) adds a row to it.
function oneRowEach(list, start, add) {
  const by = new Map();
  for (const r of list) { const s = start(r), g = by.get(s.key) || s; add(g, r); by.set(s.key, g); }
  return [...by.values()];
}
// One sale date's Patti rate fixing sheet: the rows waiting for a Patti and the rows already fixed (with their Pattis). Also used by the rate fixing report.
// What is still in stock of the farmers' goods of that date (not sold yet): each farmer's unsold arrival stock and load leftover of the day, per vegetable, so its
// Patti weight and rate can be fixed with the sales. [{ key: vendorId|itemId, vendorId, farmer, farmerCode, itemId, itemName, kgMilli, boxes, bags, weighedMilli, loads: [no] }]
async function stockLeft(date, FP) {
  // Only the farmers with stock of that day (an arrival batch of that day still open, or a line on that day's loads); every farmer with any open stock, one by one, took minutes.
  const [batches, loads] = await Promise.all([VegBatch.find({ source: 'arrival', status: 'open', availableMilli: { $gt: 0 }, date: { $gte: date } }).select('vendorId').lean(),
    VegLoadInvoice.find({ status: 'posted', date }).select('lines.vendorId').lean()]);
  const ids = [...new Set([...batches.map(b => b.vendorId), ...loads.flatMap(x => x.lines.map(l => l.vendorId))])], out = new Map();
  const row = (id, itemId, itemName, mud) => { const k = id + '|' + itemId + (mud ? '|mud' : ''); if (!out.has(k)) out.set(k, { key: k, vendorId: id, itemId, itemName, ...(mud ? { mudakku: true } : {}), kgMilli: 0, boxes: 0, bags: 0, weighedMilli: 0, loads: [], unsoldMilli: 0, avgRatePaise: 0, boxRatePaise: 0, bagRatePaise: 0, kgRatePaise: 0, lines: [] }); return out.get(k); };
  const got = await FP.mapLimit(ids, 8, async id => [id, await FP.unsoldOf(id, date), await FP.leftoverOf(id, date)]);   // a few farmers at a time
  for (const [id, unsold, leftover] of got) {
    for (const u of unsold) { const r = row(id, u.itemId, u.itemName, u.mudakku); r.kgMilli += u.qtyMilli; r.unsoldMilli += u.qtyMilli; r.arrivalNos = [...new Set([...(r.arrivalNos || []), ...(u.arrivalNos || [])])]; r.avgRatePaise = u.avgRatePaise || u.arrivalRatePaise || 0; }   // arrival stock not sold: its kg, at the average it sold at
    for (const lo of leftover) { const r = row(id, lo.itemId, lo.itemName, lo.mudakku); r.boxes += lo.unsold.boxes; r.bags += lo.unsold.bags; r.kgMilli += (lo.unsold.kgMilli || 0) + (lo.unsold.looseMilli || 0); r.weighedMilli += lo.closingMilli || 0; r.looseLeftMilli = (r.looseLeftMilli || 0) + (lo.unsold.looseMilli || 0); if (!r.loads.includes(lo.no)) r.loads.push(lo.no); r.lines.push({ loadId: lo.loadId, lineId: lo.lineId, boxes: lo.unsold.boxes || 0, bags: lo.unsold.bags || 0, kgMilli: (lo.unsold.kgMilli || 0) + (lo.unsold.looseMilli || 0) }); Object.assign(r, { boxRatePaise: lo.boxRatePaise || 0, bagRatePaise: lo.bagRatePaise || 0, kgRatePaise: lo.kgRatePaise || 0 }); }   // load leftover: at the vegetable's basic prices to start
  }
  const list = [...out.values()].filter(r => r.kgMilli > 0 || r.boxes > 0 || r.bags > 0), n = await names(list.map(r => r.vendorId));
  return list.map(r => ({ ...r, farmer: (n.get(r.vendorId) || {}).name || '', farmerCode: (n.get(r.vendorId) || {}).shopNo || '' })).sort((a, b) => a.farmer.localeCompare(b.farmer) || a.itemName.localeCompare(b.itemName));
}
// Goods returned within two days of the bill (RETURN_DAYS) and not yet paid in a Patti: one line per farmer and vegetable under that sale on Patti rate
// fixing, its returned kg, the credit and the billed rate, so the office splits it off the sale and fixes its Patti weight and an adjusted rate (the row's
// second pair). Later returns, or a sale already in a Patti, are the company's loss: the farmer is paid as billed. Each matches a row of the day by its
// key (farmer | vegetable | mud), the farmer from the bill line's stock batch; the day is the batch's (the stock's) day or the bill's.
// The load stock of the day, per farmer and vegetable (Patti rate fixing shows it under the farmer's rows): 1. the whole boxes / bags sold and their weight,
// 2. the bags / boxes opened, their kg (weighed when opened) and the loose kg sold, 3. the whole boxes / bags still unsold and their weight (the closing stock
// weighed on Load stock), 4. the loose kg left in the opened ones. A whole pack sold has no weight of its own: its kg is the kg per pack of the line (the closing
// stock's weight per pack, else the kg loaded per pack, else the opened packs' kg per pack). Written off and kept (paid as leftover) are not counted as sold.
async function loadStockOfDay(date) {
  const { closingNow } = require('./vegLoadInvoiceController'), grade = require('../services/vegLoadStock').gradeQuality;
  const loads = await VegLoadInvoice.find({ status: 'posted', date }).select('id no lines').lean(), by = new Map();
  // The kg sold from each load line on the Retail bills / sales sheet (not by the box) and through the arrivals given from it: the loose kg and the whole
  // packs sold by their weight. Its whole
  // packs' kg is that less the loose kg sold (the weight they were sold at); only when there is none is it estimated from the kg per pack.
  const kgSold = new Map();
  if (loads.length) for (const d of await VegDaySale.find({ loadId: { $in: loads.map(x => x.id) }, status: 'open', byBox: { $ne: true } }).select('loadId loadLineId qtyMilli').lean())
    kgSold.set(d.loadId + '|' + d.loadLineId, (kgSold.get(d.loadId + '|' + d.loadLineId) || 0) + d.qtyMilli);
  // and the arrival lines given from it (billed on arrival bills): their kg less what was rejected
  if (loads.length) for (const a of await VegArrival.find({ status: { $ne: 'cancelled' }, 'lines.loadId': { $in: loads.map(x => x.id) } }).select('lines.loadId lines.loadLineId lines.qtyMilli lines.rejectedMilli').lean())
    for (const l of a.lines || []) if (l.loadId && l.loadLineId) kgSold.set(l.loadId + '|' + l.loadLineId, (kgSold.get(l.loadId + '|' + l.loadLineId) || 0) + Math.max(0, (l.qtyMilli || 0) - (l.rejectedMilli || 0)));
  for (const ld of loads) for (const l of ld.lines || []) {
    if (!l.vendorId) continue;
    const key = l.vendorId + '|' + l.itemId + (grade(l.grade) === 'poor' ? '|mud' : ''), packs = (l.boxes || 0) + (l.bags || 0), opened = (l.openedBoxes || 0) + (l.openedBags || 0);
    const closingPacks = (l.closingBoxes || 0) + (l.closingBags || 0);
    const perPack = l.closingMilli > 0 && closingPacks > 0 ? l.closingMilli / closingPacks : l.kgMilli > 0 && packs > 0 ? l.kgMilli / packs : l.looseMilli > 0 && opened > 0 ? l.looseMilli / opened : 0;
    const soldBoxes = Math.max(0, (l.soldBoxes || 0) - (l.wastedBoxes || 0) - (l.keptBoxes || 0)), soldBags = Math.max(0, (l.soldBags || 0) - (l.wastedBags || 0) - (l.keptBags || 0));
    const left = { boxes: Math.max(0, (l.boxes || 0) - (l.openedBoxes || 0) - (l.soldBoxes || 0)), bags: Math.max(0, (l.bags || 0) - (l.openedBags || 0) - (l.soldBags || 0)) };
    const g = by.get(key) || { key, vendorId: l.vendorId, itemId: l.itemId, itemName: l.itemName, loads: [], soldBoxes: 0, soldBags: 0, soldPackMilli: 0, estimated: false, openedBoxes: 0, openedBags: 0, looseMilli: 0, soldLooseMilli: 0, leftBoxes: 0, leftBags: 0, leftPackMilli: 0, weighed: false, looseLeftMilli: 0 };
    if (!g.loads.includes(ld.no)) g.loads.push(ld.no);
    const byWeight = Math.max(0, (kgSold.get(ld.id + '|' + l.lineId) || 0) - (l.soldLooseMilli || 0));   // the whole packs sold by their weight
    g.soldBoxes += soldBoxes; g.soldBags += soldBags;
    if (soldBoxes + soldBags > 0) { if (byWeight > 0) g.soldPackMilli += byWeight; else { g.soldPackMilli += Math.round((soldBoxes + soldBags) * perPack); if (!(l.closingMilli > 0)) g.estimated = true; } }
    g.openedBoxes += l.openedBoxes || 0; g.openedBags += l.openedBags || 0; g.looseMilli += l.looseMilli || 0; g.soldLooseMilli += Math.max(0, (l.soldLooseMilli || 0) - (l.wastedLooseMilli || 0) - (l.keptLooseMilli || 0));
    g.leftBoxes += left.boxes; g.leftBags += left.bags; const w = closingNow(l, left); g.leftPackMilli += w || Math.round((left.boxes + left.bags) * perPack); if (w) g.weighed = true;
    g.looseLeftMilli += Math.max(0, (l.looseMilli || 0) - (l.soldLooseMilli || 0));
    by.set(key, g);
  }
  return [...by.values()].filter(g => g.soldBoxes + g.soldBags + g.openedBoxes + g.openedBags + g.leftBoxes + g.leftBags > 0);
}
exports._loadStockOfDay = loadStockOfDay;   // for test/veg-load-stock-fixing.test.js
const RETURN_DAYS = 2;
async function returnedOfDay(date, rows) {
  if (!rows.length) return [];
  const { addDays } = require('../utils/dates'), keys = new Set(rows.map(r => r.key));
  const rets = await VegReturn.find({ kind: 'customer', status: 'posted', invoiceId: { $gt: '' }, date: { $gte: date, $lte: addDays(date, 31) } }).select('id no date invoiceId lines').lean();
  if (!rets.length) return [];
  const invs = new Map((await VegInvoice.find({ id: { $in: [...new Set(rets.map(r => r.invoiceId))] } }).select('id invoiceNo date status lines.lineId lines.itemId lines.grade lines.parts').lean()).map(i => [i.id, i]));
  const batchIds = [...new Set([...invs.values()].flatMap(i => i.lines.flatMap(l => l.parts.map(p => p.batchId))).filter(Boolean))];
  const batches = new Map((batchIds.length ? await VegBatch.find({ id: { $in: batchIds } }).select('id vendorId date').lean() : []).map(b => [b.id, b]));
  const by = new Map();
  for (const r of rets) {
    const inv = invs.get(r.invoiceId);
    if (!inv || inv.status !== 'posted' || r.date > addDays(inv.date, RETURN_DAYS)) continue;
    for (const x of r.lines) {
      const il = inv.lines.find(l => l.lineId === x.invoiceLineId); if (!il) continue;
      const sold = x.fromBatchId || x.batchId, part = il.parts.find(p => p.batchId === sold) || il.parts[il.parts.length - 1];
      if (!part || part.pattiId) continue;   // the farmer was paid for it already
      const bt = batches.get(part.batchId); if (!bt || !bt.vendorId || (bt.date !== date && inv.date !== date)) continue;
      const key = bt.vendorId + '|' + il.itemId + (il.grade === 'Mudakku' ? '|mud' : '');
      if (!keys.has(key)) continue;
      const g = by.get(key) || { key, vendorId: bt.vendorId, itemId: il.itemId, kgMilli: 0, creditPaise: 0, boxes: 0, bags: 0, nos: [], invoices: [] };
      g.kgMilli += x.qtyMilli; g.creditPaise += x.amountPaise || 0; g.boxes += x.boxes || 0; g.bags += x.bags || 0;
      if (!g.nos.includes(r.no)) g.nos.push(r.no); if (!g.invoices.includes(inv.invoiceNo)) g.invoices.push(inv.invoiceNo);
      by.set(key, g);
    }
  }
  return [...by.values()].map(g => ({ ...g, billedRatePaise: g.kgMilli ? Math.round(g.creditPaise * 1000 / g.kgMilli) : 0 }));
}
exports._returnedOfDay = returnedOfDay;   // for test/veg-return-fixing.test.js
const ord = r => (r.byBox ? 0 : r.whole ? 1 : 2);
async function rateFixingDay(date) {
  const [open, pattis] = await Promise.all([openOfDay(date), VegPatti.find({ saleDate: date, status: 'confirmed' }).sort({ _id: 1 }).lean()]);
  const FP = require('./vegFarmerPattiController'), arrival = await FP.fixingRows(date);   // the day's bills of arrival stock, at the average rate
  const n = await names([...open.map(l => l.vendorId), ...arrival.rows.map(l => l.vendorId), ...pattis.map(p => p.vendorId)]);
  // One row per farmer and vegetable, Mudakku apart from the Good (it sells at its own prices): its bills and Sales entry / Retail bill lines, the kg sold, the sale value and the average rate.
  const rows = oneRowEach([...fixRows(open), ...arrival.rows], r => ({ key: r.vendorId + '|' + r.itemId + (r.mudakku ? '|mud' : '') + (r.byBox ? '|box' : '') + (r.whole ? '|whole' : ''), source: 'day', vendorId: r.vendorId, itemId: r.itemId, itemName: r.itemName, ...(r.mudakku ? { mudakku: true } : {}), ...(r.byBox ? { byBox: true } : {}), ...(r.whole ? { whole: true } : {}), qtyMilli: 0, valuePaise: 0, boxes: 0 }),
    (g, r) => { g.qtyMilli += r.qtyMilli; g.valuePaise += r.valuePaise; g.boxes += r.boxes || 0;
      // its sales by the rate they sold at (a vegetable sold at two rates is filled in as weight / rate 1 and 2 on the sheet)
      g.rates = g.rates || []; for (const x of r.rates || []) { const y = g.rates.find(z => z.ratePaise === x.ratePaise); if (y) { y.qtyMilli += x.qtyMilli; y.valuePaise += x.valuePaise; y.boxes += x.boxes || 0; } else g.rates.push({ ratePaise: x.ratePaise, qtyMilli: x.qtyMilli, valuePaise: x.valuePaise, boxes: x.boxes || 0 }); } })
    .map(r => ({ ...r, rates: (r.rates || []).filter(x => x.qtyMilli > 0).sort((a, b) => a.ratePaise - b.ratePaise), avgRatePaise: avgRate(r.valuePaise, r.qtyMilli), farmer: (n.get(r.vendorId) || {}).name || '', farmerCode: (n.get(r.vendorId) || {}).shopNo || '' }))
    .sort((a, b) => a.farmer.localeCompare(b.farmer) || a.itemName.localeCompare(b.itemName) || ord(a) - ord(b));   // sold by the box, then whole sold by weight, then the loose kg (then its unsold line)
  for (const id of new Set(rows.map(r => r.vendorId))) if (arrival.deductions[id] == null) { const ch = await FP.loadCharges(id, date); arrival.deductions[id] = ch.freightPaise + ch.coolyPaise + ch.postagePaise + ch.cottonBoxPaise + ch.otherPaise; }
  // The day's rows already fixed (in a Patti made from this sale date): one per farmer and vegetable, with the Patti weight and rate 1 (and 2) used, so the whole day stays on the sheet.
  const fixed = [];
  for (const p of pattis) for (const l of p.lines || []) {
    const k = `f|${p.id}|${l.itemId}${l.mudakku ? '|mud' : ''}`, r = fixed.find(x => x.key === k);
    if (!r) fixed.push({ key: k, source: 'fixed', ...(l.mudakku ? { mudakku: true } : {}), pattiId: p.id, pattiNo: p.pattiNo, vendorId: p.vendorId, farmer: (n.get(p.vendorId) || {}).name || '', farmerCode: (n.get(p.vendorId) || {}).shopNo || '', itemId: l.itemId, itemName: l.itemName,
      qtyMilli: l.saleQtyMilli || l.billedMilli || 0, avgRatePaise: l.saleRatePaise || 0, valuePaise: V.lineAmount(l.saleQtyMilli || l.billedMilli || 0, l.saleRatePaise || 0), boxes: (l.boxes || 0) + (l.trays || 0),
      qty1Milli: l.receivedMilli || 0, rate1Paise: l.ratePaise || 0, qty2Milli: 0, rate2Paise: 0, pattiLines: pattiLinesOf(p, l.itemId, l.mudakku),
      allMilli: l.receivedMilli || 0, allPaise: V.lineAmount(l.receivedMilli || 0, l.ratePaise || 0) });
    else {   // every line of the vegetable on the Patti counts in the sale kg and value and in the Patti weight (a second line is weight / rate 2)
      r.qtyMilli += l.saleQtyMilli || l.billedMilli || 0; r.valuePaise += V.lineAmount(l.saleQtyMilli || l.billedMilli || 0, l.saleRatePaise || 0); r.boxes += (l.boxes || 0) + (l.trays || 0);
      r.allMilli += l.receivedMilli || 0; r.allPaise += V.lineAmount(l.receivedMilli || 0, l.ratePaise || 0);
      if (!r.qty2Milli) { r.qty2Milli = l.receivedMilli || 0; r.rate2Paise = l.ratePaise || 0; }
    }
  }
  for (const r of fixed) r.avgRatePaise = avgRate(r.valuePaise, r.qtyMilli);
  fixed.push(...await fixedElsewhere(date, new Set(pattis.map(p => p.id))));
  // One fixed row per farmer and vegetable too: its Pattis' kg and amount together (one Patti line: its weight and rate as made).
  const fixedParts = fixed.splice(0);
  fixed.push(...oneRowEach(fixedParts, r => ({ ...r, key: 'f|' + r.vendorId + '|' + r.itemId + (r.mudakku ? '|mud' : ''), parts: 0, pattiNos: [], qtyMilli: 0, valuePaise: 0, boxes: 0, pattiMilli: 0, pattiPaise: 0 }), (g, r) => {
    g.parts++; if (!g.pattiNos.includes(r.pattiNo)) g.pattiNos.push(r.pattiNo);
    g.qtyMilli += r.qtyMilli; g.valuePaise += r.valuePaise; g.boxes += r.boxes || 0;
    g.pattiMilli += r.allMilli != null ? r.allMilli : (r.qty1Milli || 0) + (r.qty2Milli || 0); g.pattiPaise += r.allPaise != null ? r.allPaise : V.lineAmount(r.qty1Milli || 0, r.rate1Paise || 0) + V.lineAmount(r.qty2Milli || 0, r.rate2Paise || 0);
  }).map(({ parts, pattiNos, pattiMilli, pattiPaise, allMilli, allPaise, ...g }) => {
    // One Patti with one or two lines of the vegetable: its weight and rate are shown as they are, and can be changed and saved from the sheet.
    const one = pattiNos.length === 1 && (g.pattiLines || []).length >= 1 && g.pattiLines.length <= 2 ? g.pattiLines : null;
    return { ...g, pattiNo: pattiNos.join(', '), avgRatePaise: avgRate(g.valuePaise, g.qtyMilli), pattiLines: one || [],
      ...(one ? { qty1Milli: one[0].qtyMilli, rate1Paise: one[0].ratePaise, qty2Milli: one[1] ? one[1].qtyMilli : 0, rate2Paise: one[1] ? one[1].ratePaise : 0 }
        : parts > 1 || pattiMilli > 0 ? { qty1Milli: pattiMilli, rate1Paise: avgRate(pattiPaise, pattiMilli), qty2Milli: 0, rate2Paise: 0 } : {}) };
  }));
  fixed.sort((a, b) => a.farmer.localeCompare(b.farmer) || a.itemName.localeCompare(b.itemName));
  const all = [...rows, ...fixed], left = await stockLeft(date, FP);
  const returned = await returnedOfDay(date, rows), loadStock = await loadStockOfDay(date);
  return ({ date, rows, fixed, returned, loadStock, deductions: arrival.deductions, shop: await S.shopHeading(await S.vegSettings()),
    day: { qtyMilli: all.reduce((s, r) => s + (r.byBox ? 0 : r.qtyMilli), 0), valuePaise: all.reduce((s, r) => s + r.valuePaise, 0), boxes: all.reduce((s, r) => s + (r.boxes || 0), 0) }, totals: { qtyMilli: rows.reduce((s, r) => s + (r.byBox ? 0 : r.qtyMilli), 0), valuePaise: rows.reduce((s, r) => s + r.valuePaise, 0), boxes: rows.reduce((s, r) => s + r.boxes, 0) },
    commissionPct: (await S.vegSettings()).commissionPct || '10', left,
    pattis: pattis.map(p => ({ id: p.id, pattiNo: p.pattiNo, date: p.date, vendorId: p.vendorId, farmer: (n.get(p.vendorId) || {}).name || '', goodsPaise: (p.figures || {}).goodsPaise || 0, netPayablePaise: (p.figures || {}).netPayablePaise || 0 })) });
}
exports.rateFixingDay = rateFixingDay;
// The day's sales already paid in a Patti made outside Patti rate fixing (Farmer Patti, Pending Pattis, a Patti of another sale date): one row per Patti and
// vegetable with the kg sold that day, so every sale of the day stays on the sheet. The Patti weight and rate are its line of that vegetable (the one of the
// same kg sold when the Patti has several), else left blank.
async function fixedElsewhere(date, skip) {
  const FP = require('./vegFarmerPattiController');
  const [invs, days] = await Promise.all([VegInvoice.find({ date, status: 'posted', 'lines.parts.pattiId': { $nin: ['', null] } }).select('lines').lean(),
    VegDaySale.find({ date, status: 'open', pattiId: { $nin: ['', null] } }).lean()]);   // sold that day
  const sold = [], isPatti = id => id && !id.startsWith('claim') && !skip.has(id);
  for (const inv of invs) for (const l of inv.lines) for (const p of l.parts) if (isPatti(p.pattiId))
    sold.push({ pattiId: p.pattiId, itemId: String(l.itemId), itemName: l.itemName, mud: l.grade === 'Mudakku', qtyMilli: p.qtyMilli, valuePaise: V.lineAmount(p.qtyMilli, l.ratePaise), boxes: 0, batchId: p.batchId });
  for (const d of days) if (isPatti(d.pattiId)) sold.push({ pattiId: d.pattiId, itemId: String(d.itemId), itemName: d.itemName, mud: false, qtyMilli: d.qtyMilli, valuePaise: d.amountPaise, ...(d.arrivalId ? { arrKey: d.arrivalId + '|' + d.arrivalLineId } : { boxes: (d.boxes || 0) + (d.bags || 0) }) });
  if (!sold.length) return [];
  const pattis = new Map((await VegPatti.find({ id: { $in: [...new Set(sold.map(s => s.pattiId))] }, status: 'confirmed' }).lean()).map(p => [p.id, p]));
  const n = await names([...pattis.values()].map(p => p.vendorId)), by = new Map(), seen = new Set();
  // A sale from an arrival: the boxes and bags entered on that arrival line (each line counted once).
  const boxOf = await FP.arrivalBoxes(sold.map(s => s.batchId));
  const arrN = new Map(); const arrIds = [...new Set(sold.filter(s => s.arrKey).map(s => s.arrKey.split('|')[0]))];
  if (arrIds.length) for (const a of await VegArrival.find({ id: { $in: arrIds } }).select('id lines.lineId lines.trays lines.bags').lean()) for (const l of a.lines) arrN.set(a.id + '|' + l.lineId, (l.trays || 0) + (l.bags || 0));
  for (const s of sold) {
    const p = pattis.get(s.pattiId); if (!p) continue;
    const k = `e|${p.id}|${s.itemId}${s.mud ? '|mud' : ''}`, r = by.get(k) || { key: k, source: 'fixed', elsewhere: true, ...(s.mud ? { mudakku: true } : {}), pattiId: p.id, pattiNo: p.pattiNo, vendorId: p.vendorId,
      farmer: (n.get(p.vendorId) || {}).name || '', farmerCode: (n.get(p.vendorId) || {}).shopNo || '', itemId: s.itemId, itemName: s.itemName, qtyMilli: 0, valuePaise: 0, boxes: 0, qty1Milli: 0, rate1Paise: 0, qty2Milli: 0, rate2Paise: 0 };
    const v = s.batchId ? boxOf.get(s.batchId) : s.arrKey ? { key: s.arrKey, n: arrN.get(s.arrKey) || 0 } : null;
    if (v && !seen.has(k + '#' + v.key)) { seen.add(k + '#' + v.key); r.boxes += v.n; }
    r.qtyMilli += s.qtyMilli; r.valuePaise += s.valuePaise; r.boxes += s.boxes || 0; by.set(k, r);
  }
  return [...by.values()].map(r => {
    const ls = (pattis.get(r.pattiId).lines || []).filter(l => String(l.itemId) === r.itemId && !l.fromStock && !l.fromLeftover && !!l.mudakku === !!r.mudakku);
    const l = ls.find(x => x.saleQtyMilli === r.qtyMilli) || (ls.length === 1 ? ls[0] : null);
    // Several lines of the vegetable on that Patti (a Farmer Patti makes one per sale rate): their kg in all at the average rate, shown (changed on the Patti itself).
    const allMilli = ls.reduce((t, x) => t + (x.receivedMilli || 0), 0), allPaise = ls.reduce((t, x) => t + V.lineAmount(x.receivedMilli || 0, x.ratePaise || 0), 0);
    return { ...r, avgRatePaise: avgRate(r.valuePaise, r.qtyMilli), pattiLines: pattiLinesOf(pattis.get(r.pattiId), r.itemId, r.mudakku), ...(l ? { qty1Milli: l.receivedMilli || 0, rate1Paise: l.ratePaise || 0 } : allMilli ? { qty1Milli: allMilli, rate1Paise: avgRate(allPaise, allMilli) } : {}) };
  });
}

// POST /veg/rate-fixing { saleDate, pattiDate?, commissionPct?, vendorIds?, rows: [{ vendorId, itemId, qty1?, rate1?, qty2?, rate2? }] }
// Makes the Patti of each farmer of the day (only vendorIds, when given) from their sales of the day's arrivals and Sales entry lines not yet in a Patti: one line per
// vegetable at the Patti weight and rate 1 (blank: the kg sold at the average rate) and, when entered, weight and rate 2. The commission (Settings, or entered) and
// the farmer's load charges are taken off.
exports.fixRates = async (req, res) => {
  const b = req.body || {}, by = req.user.username, saleDate = dateOf(b.saleDate, 'The sale date'), pattiDate = dateOf(b.pattiDate || b.saleDate, 'The Patti date'), settings = await S.vegSettings();
  await S.assertDayOpen(pattiDate, req.user);
  const FP = require('./vegFarmerPattiController');
  const only = Array.isArray(b.vendorIds) && b.vendorIds.length ? new Set(b.vendorIds.map(String)) : null;
  // left: the farmers' stock left of the day to pay and clear on their Pattis ({ vendorId, itemId, pay, rate (₹/kg, arrival stock), box, bag, kg (load leftover) }):
  // the arrival stock is bought into the shop's own stock and the load leftover kept by the shop, so nothing of it stays the farmer's unsold stock.
  const day = await rateFixingDay(saleDate), pay = new Map();
  for (const x of Array.isArray(b.left) ? b.left : []) {
    const typed = !!x && String(x.weight == null ? '' : x.weight).trim() !== '';
    if (!x || !(x.pay || typed) || !x.vendorId || !x.itemId) continue;
    const r = day.left.find(y => y.vendorId === String(x.vendorId) && y.itemId === String(x.itemId) && !!y.mudakku === !!x.mudakku); if (!r) fail('Some of the stock left was sold or paid just now. Open the sheet again.', 409);
    const t = pay.get(r.vendorId) || { stock: [], leftover: [] };
    if (typed) {   // its own row: the Patti weight and rate (₹/kg, or worked out from the amount) of all of it, shared over its unsold arrival kg and its load lines
      const W = qty(x.weight, `the Patti weight of the unsold ${r.itemName}`), rateP = money(x.rate, `the Patti rate of the unsold ${r.itemName}`);
      if (!(W > 0) || !(rateP > 0)) fail(`Enter the Patti weight and the rate or amount of the unsold ${r.itemName}`, 400);
      const kgs = m => (m / 1000).toFixed(3), rate = (rateP / 100).toFixed(2);
      let rest = W;
      if (r.unsoldMilli > 0) {
        const q = r.lines.length ? Math.min(r.unsoldMilli, rest) : rest;
        if (r.lines.length && !(rest > q)) fail(`The Patti weight of the unsold ${r.itemName} is more than ${V.qtyText(r.unsoldMilli)} kg (its arrival stock) with its load boxes / bags too`, 400);
        t.stock.push({ itemId: r.itemId, ...(r.mudakku ? { mudakku: true } : {}), qty: kgs(q), rate }); rest -= q;
      }
      const share = l => (l.boxes || 0) + (l.bags || 0) || l.kgMilli || 1, all = r.lines.reduce((s, l) => s + share(l), 0);
      const pool = rest;   // the weight left for the load lines, shared by their boxes and bags (the last line takes what is over)
      r.lines.forEach((l, i) => {
        const q = i === r.lines.length - 1 ? rest : Math.round(pool * share(l) / all);
        t.leftover.push({ loadId: l.loadId, lineId: l.lineId, qty: kgs(q), rate, boxes: String(l.boxes || 0), bags: String(l.bags || 0) }); rest -= q;
      });
      pay.set(r.vendorId, t);
      continue;
    }
    if (r.unsoldMilli > 0) t.stock.push({ itemId: r.itemId, ...(r.mudakku ? { mudakku: true } : {}), rate: x.rate });
    for (const l of r.lines) t.leftover.push({ loadId: l.loadId, lineId: l.lineId, boxRate: x.box, bagRate: x.bag, kgRate: x.kg });
    pay.set(r.vendorId, t);
  }
  const farmers = [...new Set([...day.rows.map(r => r.vendorId), ...pay.keys()])].filter(id => !only || only.has(id));
  if (!farmers.length) fail('Nothing sold that day is waiting for a Patti');
  const pctText = b.commissionPct === '' || b.commissionPct == null ? settings.commissionPct || '10' : String(b.commissionPct);
  if (!/^\d+(\.\d{1,2})?$/.test(pctText) || Number(pctText) > 100) fail('The commission is a percentage from 0 to 100 (at most 2 decimals)');
  const edits = new Map();
  for (const r of Array.isArray(b.rows) ? b.rows : []) {
    if (!r || !r.vendorId || !r.itemId) continue;
    const ik = String(r.itemId) + (r.mudakku ? '|mud' : '') + (r.byBox ? '|box' : '') + (r.whole ? '|whole' : ''), x = edits.get(String(r.vendorId)) || {}, e = x[ik] || {};   // the box row apart from the loose kg   // Mudakku's weight and rate apart from the Good
    for (const k of ['qty1', 'rate1', 'qty2', 'rate2', 'boxes1', 'boxes2']) if (!(r[k] === '' || r[k] == null)) e[k] = r[k];   // boxes1 / 2: each pair's boxes (a vegetable sold at two rates)
    x[ik] = e; edits.set(String(r.vendorId), x);
  }
  const made = [], madeOut = [];
  try {
    for (const vendorId of farmers) {
      const v = await FP.makeFixed(req, { vendorId, saleDate, pattiDate, commissionPct: pctText, edits: edits.get(vendorId) || {}, ...(pay.get(vendorId) || {}) });
      made.push(v.id); madeOut.push({ id: v.id, pattiNo: v.pattiNo, vendorId, farmer: v.vendor ? v.vendor.name : '', goodsPaise: (v.figures || {}).goodsPaise || 0, netPayablePaise: (v.figures || {}).netPayablePaise || 0 });
    }
  } catch (e) {
    for (const id of made) await FP.undoFixed(id);
    throw e;
  }
  res.locals.audit = { next: { saleDate, pattiDate, commissionPct: pctText, pattis: madeOut.map(p => ({ pattiNo: p.pattiNo, farmer: p.farmer, netPayablePaise: p.netPayablePaise })) } };
  res.status(201).json({ pattis: madeOut });
};

// Called when a Patti made by rate fixing is cancelled: its lines may be put in a Patti again.
exports.pattiCancelled = async pattiId => { await VegDaySale.updateMany({ pattiId }, { $set: { pattiId: '' } }); };

// ---------------- Credit bill

// What a customer's bill for the day would show: the veg value of the lines, the balance before the day's collection, the collection and the bill amount.
async function billFigures(customer, date, valuePaise) {
  const due = (await A.balanceOf(customer)).duePaise;
  const coll = (await VegPayment.find({ partyId: customer.id, kind: 'in', status: 'posted', date, mode: { $ne: 'deduction' } }).select('amountPaise').lean()).reduce((s, p) => s + p.amountPaise, 0);
  return { openingPaise: due + coll, collectionPaise: coll, billPaise: due + coll + valuePaise - coll };
}

// GET /veg/day-bills?date: the customers with lines of the day not billed (veg value, opening balance, today's collection, bill amount), and the day's bills.
exports.dayBills = async (req, res) => {
  const date = dateOf(req.query.date, 'The date');
  const [open, bills] = await Promise.all([VegDaySale.find({ date, status: 'open', invoiceId: '' }).lean(), VegInvoice.find({ date, saleLineIds: { $ne: [] }, note: { $ne: 'Retail bill' } }).sort({ invoiceNo: 1 }).lean()]);
  const n = await names([...open.map(l => l.customerId), ...bills.map(i => i.customerId)]), groups = new Map();
  for (const l of open) { const k = l.customerId + '|' + l.mode, g = groups.get(k) || { customerId: l.customerId, mode: l.mode, lines: 0, valuePaise: 0, boxes: 0 }; g.lines++; g.valuePaise += l.amountPaise; g.boxes += l.boxes; groups.set(k, g); }
  const waiting = [];
  for (const g of groups.values()) {
    const c = (await VegParty.findOne({ id: g.customerId }).lean()) || { id: g.customerId, name: '' };   // the whole record: its opening balance counts
    waiting.push({ ...g, customer: c.name, shopNo: c.shopNo || '', ...(g.mode === 'credit' ? await billFigures(c, date, g.valuePaise) : { openingPaise: 0, collectionPaise: 0, billPaise: g.valuePaise }) });
  }
  waiting.sort((a, b) => a.customer.localeCompare(b.customer) || a.mode.localeCompare(b.mode));
  res.json({ date, waiting, bills: bills.map(i => ({ id: i.id, invoiceNo: i.invoiceNo, customerId: i.customerId, customer: (n.get(i.customerId) || {}).name || '', shopNo: (n.get(i.customerId) || {}).shopNo || '', status: i.status,
    valuePaise: i.totalPaise, openingPaise: i.openingPaise, collectionPaise: i.collectionPaise, billPaise: i.openingPaise + i.totalPaise - i.collectionPaise, lines: i.saleLineIds.length, cash: /cash/i.test(i.note || '') })) });
};

// POST /veg/day-bills { date }: one bill per customer (credit; and a cash bill, received in full, for cash lines) from the day's lines not billed, numbered in order.
exports.createBills = async (req, res) => {
  const b = req.body || {}, by = req.user.username, date = dateOf(b.date, 'The date');
  await S.assertDayOpen(date, req.user);
  const open = await VegDaySale.find({ date, status: 'open', invoiceId: '' }).sort({ lineNo: 1 }).lean();
  if (!open.length) fail('Every line of this day is billed');
  const settings = await S.vegSettings(), sell = require('./vegSalesController'), token = 'claim:' + S.newId('bc');
  // Claim the lines in one step: a line billed at the same moment by someone else is not billed twice.
  await VegDaySale.updateMany({ id: { $in: open.map(l => l.id) }, status: 'open', invoiceId: '' }, { $set: { invoiceId: token } });
  const mine = await VegDaySale.find({ invoiceId: token }).sort({ lineNo: 1 }).lean();
  if (!mine.length) fail('These lines were billed just now', 409);
  const groups = new Map();
  for (const l of mine) { const k = l.customerId + '|' + l.mode; if (!groups.has(k)) groups.set(k, { customerId: l.customerId, mode: l.mode, lines: [] }); groups.get(k).lines.push(l); }
  const ordered = [...groups.values()], n = await names(ordered.map(g => g.customerId)), made = [], held = [], overLimits = [];
  ordered.sort((a, b) => a.lines[0].lineNo - b.lines[0].lineNo || a.mode.localeCompare(b.mode));   // numbered in the order of the sheet, as on paper
  try {
    for (const g of ordered) {
      const c = await VegParty.findOne({ id: g.customerId }).lean();
      const pre = g.lines.map(l => ({ lineId: lineIdOf(), itemId: l.itemId, itemName: l.itemName, grade: '', qtyMilli: l.qtyMilli, ratePaise: l.ratePaise, discountPaise: 0, parts: [] }));
      const f = V.invoiceFigures({ lines: pre, discountPaise: 0, charges: [] }, { taxBp: S.taxBpOf(settings), roundOff: !!settings.roundOff });
      // The credit limit: a customer it would take past it is left unbilled (their lines stay for later), unless the Vegetable admin allowed it.
      if (g.mode === 'credit') {
        let over = null;
        try { over = await assertCredit(req, c, f.totalPaise); } catch (e) { if (!(e.extra && ['credit_limit', 'stopped_buying'].includes(e.extra.code))) throw e; held.push({ customerId: c.id, customer: c.name, message: e.message, ...e.extra }); await VegDaySale.updateMany({ id: { $in: g.lines.map(l => l.id) }, invoiceId: token }, { $set: { invoiceId: '' } }); continue; }
        if (over) overLimits.push(over);
      }
      const fig = g.mode === 'credit' ? await billFigures(c, date, f.totalPaise) : { openingPaise: 0, collectionPaise: 0 };
      const { no } = await S.nextVegNo('invoice'), id = S.newId('vn'), boxes = g.lines.reduce((s, l) => s + l.boxes, 0);
      const inv = (await VegInvoice.create({ id, invoiceNo: no, date, time: nowTime(), customerId: c.id, lines: f.lines, discountPaise: 0, charges: [], taxBp: f.taxBp, taxLabel: f.taxBp ? settings.taxLabel : '',
        subtotalPaise: f.subtotalPaise, taxablePaise: f.taxablePaise, taxPaise: f.taxPaise, chargesPaise: f.chargesPaise, roundOffPaise: f.roundOffPaise, totalPaise: f.totalPaise, trays: boxes,
        note: g.mode === 'cash' ? 'Cash sales' : 'Credit sales', by, saleLineIds: g.lines.map(l => l.id), openingPaise: fig.openingPaise, collectionPaise: fig.collectionPaise })).toObject();
      made.push(inv);
      if (boxes) await S.postTray({ type: 'to_customer', partyId: c.id, qty: boxes, date, ref: { kind: 'invoice', id, no }, note: 'With ' + no, by });
      if (g.mode === 'cash') await sell.receive({ customer: c, invoice: inv, amountPaise: inv.totalPaise, mode: 'cash', reference: '', date, note: 'With ' + no, by });
      await VegDaySale.updateMany({ id: { $in: g.lines.map(l => l.id) }, invoiceId: token }, { $set: { invoiceId: id } });
    }
  } catch (e) {
    for (const inv of made) {
      await S.reverseTraysOf(inv.id, { reason: 'Bills not saved', by });
      await VegPayment.updateMany({ invoiceId: inv.id, status: 'posted' }, { $set: { status: 'reversed', reversedDate: today(), reverseReason: 'Bills not saved', reversedBy: by } });
      await VegInvoice.updateOne({ id: inv.id }, { $set: { status: 'cancelled', cancelReason: 'Bills not saved', cancelledBy: by, cancelledAt: stamp() } });
    }
    await VegDaySale.updateMany({ invoiceId: { $in: [token, ...made.map(i => i.id)] } }, { $set: { invoiceId: '' } });
    throw e;
  }
  if (!made.length && held.length) fail(held.length === 1 ? held[0].message : `Nothing billed: ${held.map(h => h.customer).join(', ')} are over the credit limit`, 409, { code: 'credit_limit', canOverride: held[0].canOverride, held });
  res.locals.audit = { next: { date, bills: made.map(i => ({ invoiceNo: i.invoiceNo, totalPaise: i.totalPaise })), ...(held.length ? { heldOverCreditLimit: held.map(h => h.customer) } : {}), ...(overLimits.length ? { overCreditLimit: overLimits } : {}) },
    ...(overLimits.length ? { reason: 'Over the credit limit: ' + overLimits[0].reason } : {}) };
  res.status(201).json({ bills: made.map(i => ({ id: i.id, invoiceNo: i.invoiceNo, customerId: i.customerId, customer: (n.get(i.customerId) || {}).name || '', valuePaise: i.totalPaise, openingPaise: i.openingPaise,
    collectionPaise: i.collectionPaise, billPaise: i.openingPaise + i.totalPaise - i.collectionPaise })), held });
};

// Called when a bill made from the day's lines is cancelled (Bill delete): its lines may be billed again.
exports.billCancelled = async (inv, reason = '', by = '') => {
  if (inv.note === 'Retail bill') {   // a Retail bill: its kg goes back to the arrivals it was sold from, and its lines are deleted (kept, marked)
    for (const l of await VegDaySale.find({ invoiceId: inv.id, status: 'open' }).lean()) { if (l.arrivalId) await giveBackToArrival(l, by, 'Retail bill cancelled: ' + reason); else if (l.loadId) await giveBackToLoad(l); }
    await VegDaySale.updateMany({ invoiceId: inv.id, status: 'open' }, { $set: { status: 'deleted', deleteReason: 'Bill cancelled: ' + reason, deletedBy: by, deletedAt: stamp() } });
    return;
  }
  await VegDaySale.updateMany({ invoiceId: inv.id }, { $set: { invoiceId: '' } });
};
// The Retail (day-sale) lines of a Retail bill, by the bill's line: a merged bill names each one (saleLineId); an older one is matched by vegetable, kg and rate.
exports.saleLinesOf = async i => {
  const m = new Map();
  if (i.note !== 'Retail bill' || !(i.saleLineIds || []).length) return m;
  const ds = await VegDaySale.find({ invoiceId: i.id, status: 'open' }).sort({ lineNo: 1 }).lean(), byId = new Map(ds.map(d => [d.id, d])), used = new Set();
  for (const l of i.lines) if (l.saleLineId && byId.has(l.saleLineId)) { m.set(l.lineId, byId.get(l.saleLineId)); used.add(l.saleLineId); }
  for (const l of i.lines) {
    if (m.has(l.lineId) || l.saleLineId || (l.parts || []).length) continue;
    const d = ds.find(x => !used.has(x.id) && x.itemId === l.itemId && x.qtyMilli === l.qtyMilli && x.ratePaise === l.ratePaise);
    if (d) { m.set(l.lineId, d); used.add(d.id); }
  }
  return m;
};
// A Retail line's kg changed or the line taken off the bill (Edit on the invoice): the kg goes back to its arrival (or load) and the new kg is taken, never more than is left.
// Returns what undoes it, if the bill cannot be saved after.
exports.changeSaleLines = async (changes, { date, ref, by, reason }) => {
  const done = [];
  const undo = async () => {
    for (const x of done.reverse()) {
      if (x.removed) {
        if (x.d.loadId) await takeFromLoad({ loadId: x.d.loadId, lineId: x.d.loadLineId, boxes: x.d.boxes, bags: x.d.bags, unit: x.d.unit, q: x.d.qtyMilli, byBox: !!x.d.byBox });
        else { const t = await takeFromArrival({ arrivalId: x.d.arrivalId, lineId: x.d.arrivalLineId, q: x.d.qtyMilli, boxes: x.d.boxes, date, ref, by }); await VegDaySale.updateOne({ id: x.d.id }, { $set: { moveId: t.moveId } }); }
        await VegDaySale.updateOne({ id: x.d.id }, { $set: { status: 'open', deleteReason: '', deletedBy: '', deletedAt: '' } });
      } else {
        await giveBackToArrival({ ...x.d, qtyMilli: x.newQty, moveId: x.newMove }, by, 'Bill edit not saved');
        const t = await takeFromArrival({ arrivalId: x.d.arrivalId, lineId: x.d.arrivalLineId, q: x.d.qtyMilli, boxes: x.d.boxes, date, ref, by });
        await VegDaySale.updateOne({ id: x.d.id }, { $set: { qtyMilli: x.d.qtyMilli, amountPaise: x.d.amountPaise, moveId: t.moveId } });
      }
    }
  };
  try {
    for (const c of changes) {
      const d = c.sale;
      if (c.remove) {
        if (d.loadId) await giveBackToLoad(d); else await giveBackToArrival(d, by, ('Taken off the bill: ' + reason).replace(/: $/, ''));
        await VegDaySale.updateOne({ id: d.id }, { $set: { status: 'deleted', deleteReason: ('Taken off the bill: ' + reason).replace(/: $/, ''), deletedBy: by, deletedAt: stamp() } });
        done.push({ d, removed: true });
        continue;
      }
      await giveBackToArrival(d, by, ('Bill edited: ' + reason).replace(/: $/, ''));
      let t;
      try { t = await takeFromArrival({ arrivalId: d.arrivalId, lineId: d.arrivalLineId, q: c.newQty, boxes: d.boxes, date, ref, by }); }
      catch (e) { const back = await takeFromArrival({ arrivalId: d.arrivalId, lineId: d.arrivalLineId, q: d.qtyMilli, boxes: d.boxes, date, ref, by }); await VegDaySale.updateOne({ id: d.id }, { $set: { moveId: back.moveId } }); throw e; }
      await VegDaySale.updateOne({ id: d.id }, { $set: { qtyMilli: c.newQty, amountPaise: V.lineAmount(c.newQty, d.ratePaise), moveId: t.moveId }, $push: { edits: { at: stamp(), by, reason, before: { qtyMilli: d.qtyMilli }, after: { qtyMilli: c.newQty } } } });
      done.push({ d, newQty: c.newQty, newMove: t.moveId });
    }
  } catch (e) { await undo(); throw e; }
  return undo;
};
// A Retail bill whose lines are already in a farmer's Patti is not cancelled (cancel the Patti first).
exports.cancelCheck = async (...invs) => {
  for (const inv of invs) if (inv.note === 'Retail bill' && await VegDaySale.exists({ invoiceId: inv.id, pattiId: { $ne: '' } })) fail(`A line of ${invs.length > 1 ? inv.invoiceNo : 'this bill'} is in a farmer's Patti. Cancel that Patti first.`, 409);
};


// ---------------- Retail bill
// What is left of an arrival line to sell: its kg less the rejected kg less what Retail bills sold (nothing once it is billed from Billing,
// nor while a farmer's Patti paid for its deleted bill: that line is billed again from Billing, to stay in the Patti).
const arrivalLeft = l => (l.billStatus || l.paidPattiId ? 0 : Math.max(0, l.qtyMilli - (l.rejectedMilli || 0) - (l.retailSoldMilli || 0)));
// Boxes left of an arrival line to sell, or null when no boxes were received on it (then boxes are not counted).
const boxesLeft = l => ((l.trays || 0) > 0 ? Math.max(0, l.trays - (l.retailSoldBoxes || 0)) : null);
const SELLABLE = { entryStatus: { $in: ['submitted', 'approved', 'billed'] }, status: { $ne: 'cancelled' } };
// GET /veg/retail-bills/arrivals: every arrival line with kg left to sell (submitted or approved; the kg not sold stays for the next days), oldest first.
exports.retailArrivals = async (req, res) => {
  // ?loads=only (the Retail bill): only load invoice lines with boxes left, by load number, whether or not their arrival is entered yet; sold by the box.
  const onlyLoads = req.query.loads === 'only';
  const list = onlyLoads ? [] : await VegArrival.find(SELLABLE).sort({ date: 1, _id: 1 }).limit(1000).lean();
  // Editing a Retail bill (?editing=id): what that bill took counts as left again, so its own lines can be kept or changed.
  const own = req.query.editing ? await VegDaySale.find({ invoiceId: String(req.query.editing), status: 'open' }).lean() : [];
  for (const d of own.filter(x => x.arrivalId)) { const a = list.find(x => x.id === d.arrivalId), l = a && a.lines.find(y => y.lineId === d.arrivalLineId); if (l) { l.retailSoldMilli = (l.retailSoldMilli || 0) - d.qtyMilli; l.retailSoldBoxes = (l.retailSoldBoxes || 0) - (d.boxes || 0); } }
  const n = await names(list.map(a => a.vendorId));
  const rows = list.flatMap(a => a.lines.filter(l => arrivalLeft(l) > 0).map(l => ({ arrivalId: a.id, no: a.no, date: a.date, vendorId: a.vendorId, mudakku: ['poor', 'average'].includes(l.quality),   // a Mudakku arrival line farmer: (n.get(a.vendorId) || {}).name || '',
    farmerCode: (n.get(a.vendorId) || {}).shopNo || '', lineId: l.lineId, itemId: l.itemId, itemName: l.itemName, acceptedMilli: l.qtyMilli - (l.rejectedMilli || 0), soldMilli: l.retailSoldMilli || 0,
    leftMilli: arrivalLeft(l), boxes: l.trays || 0, soldBoxes: l.retailSoldBoxes || 0, leftBoxes: boxesLeft(l), approved: a.entryStatus !== 'submitted' })));
  // Load invoices (the paper of a load) with boxes left and no arrival yet for that farmer and vegetable on the day: sold by the box, up to the boxes loaded; kg and rate are typed on the bill.
  const loads = await VegLoadInvoice.find({ status: 'posted' }).sort({ date: 1, _id: 1 }).limit(300).lean();
  for (const d of own.filter(x => x.loadId)) { const ld = loads.find(x => x.id === d.loadId), l = ld && ld.lines.find(y => y.lineId === d.loadLineId); if (l) { if (d.unit === 'loose') l.soldLooseMilli = (l.soldLooseMilli || 0) - d.qtyMilli; else if (d.unit === 'bag') l.soldBags = (l.soldBags || 0) - (d.bags || 0); else l.soldBoxes = (l.soldBoxes || 0) - (d.boxes || 0); if (l.kgMilli > 0 && !d.byBox && d.unit !== 'bag' && d.unit !== 'loose') l.soldMilli = (l.soldMilli || 0) - d.qtyMilli; } }
  const t = today();
  const have = new Set(list.flatMap(a => a.lines.map(l => `${a.date}|${a.vendorId}|${l.itemId}`)));
  const ln = await names(loads.flatMap(ld => ld.lines.map(l => l.vendorId)));
  const loadRows = loads.flatMap(ld => ld.lines.filter(l => (onlyLoads ? loadAnyLeft(l) : loadOpen(l) && !have.has(`${ld.date}|${l.vendorId}|${l.itemId}`))).map(l => ({ source: 'load', arrivalId: ld.id, no: ld.no, date: ld.date, vendorId: l.vendorId,
    farmer: (ln.get(l.vendorId) || {}).name || '', farmerCode: (ln.get(l.vendorId) || {}).shopNo || '', lineId: l.lineId, itemId: l.itemId, itemName: l.itemName,
    acceptedMilli: l.kgMilli > 0 ? l.kgMilli : null, soldMilli: l.soldMilli || 0, leftMilli: loadKgLeft(l),
    grade: l.grade || '', mudakku: require('../services/vegLoadStock').gradeQuality(l.grade) === 'poor',   // keyed Average or Poor: the Mudakku lot
    boxes: l.boxes || 0, soldBoxes: l.soldBoxes || 0, leftBoxes: (l.boxes || 0) > 0 ? loadBoxesLeft(l) : null, bags: l.bags || 0, soldBags: l.soldBags || 0, leftBags: (l.bags || 0) > 0 ? loadBagsLeft(l) : null, looseMilli: l.looseMilli || 0, leftLooseMilli: (l.looseMilli || 0) > 0 ? loadLooseLeft(l) : null,
    ageDays: Math.max(0, diffDays(ld.date, t)), old: ld.date < t, spPaise: l.spPaise || 0, approved: true })));
  res.json({ rows: [...rows, ...loadRows] });
};
const loadBoxesLeft = l => Math.max(0, (l.boxes || 0) - (l.openedBoxes || 0) - (l.soldBoxes || 0));   // opened boxes are loose kg now
const loadBagsLeft = l => Math.max(0, (l.bags || 0) - (l.openedBags || 0) - (l.soldBags || 0));   // opened bags are loose kg now
const loadLooseLeft = l => Math.max(0, (l.looseMilli || 0) - (l.soldLooseMilli || 0));
// Something of the line is left to sell: boxes, bags or kg (whichever it was loaded with).
const loadAnyLeft = l => ((l.boxes || 0) > 0 && loadBoxesLeft(l) > 0) || ((l.bags || 0) > 0 && loadBagsLeft(l) > 0) || loadLooseLeft(l) > 0 || (l.kgMilli > 0 && loadKgLeft(l) > 0);
// Nobody sells more of a load line than is left: no approval lets it (the Super Admin's oversell approval is gone).
// The kg left of a load line, or null when the paper gave no kg (then only the boxes are counted).
const loadKgLeft = l => require('../services/vegLoadStock').kgLeftOf(l);   // a box or bag line's kg follows its boxes and bags left
// A load line is still offered while it has boxes or kg left (whichever it was loaded with).
const loadOpen = l => ((l.boxes || 0) > 0 ? loadBoxesLeft(l) > 0 : true) && (l.kgMilli > 0 ? loadKgLeft(l) > 0 : (l.boxes || 0) > 0);
// Takes boxes out of a load invoice line for a Retail bill (no stock: the arrival is not entered yet), in one step so two bills never sell the same boxes.
// Boxes are counted where the line was loaded with boxes, kg where it was loaded with kg (both when it has both).
async function takeFromLoad({ loadId, lineId, boxes = 0, bags = 0, q = 0, byBox = false, unit = '', by = '', what = '' }) {
  const ld = await VegLoadInvoice.findOne({ id: String(loadId || ''), status: 'posted' }).lean() || fail('That load invoice was not found', 404);
  const l = ld.lines.find(x => x.lineId === String(lineId || '')) || fail('That load line was not found', 404);
  const short = (u, over, msg, code, extra) => new HttpError(msg, 409, { code, unit: u, over, loadId: ld.id, loadNo: ld.no, lineId: l.lineId, itemName: l.itemName, ...extra });
  const allow = async (u, over, msg, code, extra) => { throw short(u, over, msg, code, extra); };   // never more than is left
  let inc;
  if (unit === 'loose') {   // kg from opened bags or boxes (Open bag / Open box on Load stock)
    if (!((l.looseMilli || 0) > 0)) fail(`No bag or box of ${l.itemName} in load ${ld.no} is opened: open a bag or box first (Load stock)`, 409, { code: 'no_loose' });
    const left = loadLooseLeft(l);
    if (q > left) await allow('loose', q - left, `Only ${V.qtyText(left)} kg loose of ${l.itemName} is left in load ${ld.no}; this bill has ${V.qtyText(q)} kg`, 'short_loose', { looseLeft: left });
    inc = { 'lines.$[l].soldLooseMilli': q };
  } else if (unit === 'bag') {   // sold by the bag: only its bags are counted
    if (!((l.bags || 0) > 0)) fail(`${l.itemName} of load ${ld.no} has no bags to sell`, 409, { code: 'no_bags' });
    if (!(bags > 0)) fail(`Enter the bags for ${l.itemName} of load ${ld.no}: ${loadBagsLeft(l)} left`, 409, { code: 'bags_needed' });
    const left = loadBagsLeft(l);
    if (bags > left) await allow('bag', bags - left, `Only ${left} bag(s) of ${l.itemName} are left in load ${ld.no} (${l.bags} loaded); this bill has ${bags}`, 'short_bags', { bagsLeft: left });
    inc = { 'lines.$[l].soldBags': bags };
  } else {
    const left = loadBoxesLeft(l), kgLeft = byBox ? null : loadKgLeft(l);   // sold by the box: only its boxes are counted
    if (byBox && !((l.boxes || 0) > 0)) fail(`${l.itemName} of load ${ld.no} has no boxes to sell`, 409, { code: 'no_boxes' });
    if ((l.boxes || 0) > 0 && (byBox || unit !== 'kg')) {
      if (!(boxes > 0)) fail(`Enter the boxes for ${l.itemName} of load ${ld.no}: ${left} left`, 409, { code: 'boxes_needed' });
      if (boxes > left) await allow('box', boxes - left, `Only ${left} box(es) of ${l.itemName} are left in load ${ld.no} (${l.boxes} loaded); this bill has ${boxes}`, 'short_boxes', { boxesLeft: left });
    }
    if (unit === 'kg' && kgLeft === null) fail(`${l.itemName} of load ${ld.no} has no kg on its load invoice: sell it by the box or bag`, 409, { code: 'no_kg' });
    if (kgLeft !== null && q > kgLeft) await allow('kg', q - kgLeft, `Only ${V.qtyText(kgLeft)} kg of ${l.itemName} is left in load ${ld.no} (${V.qtyText(l.kgMilli)} kg loaded); this bill has ${V.qtyText(q)} kg`, 'short_kg', { kgLeft });
    inc = { 'lines.$[l].soldBoxes': unit === 'kg' ? 0 : boxes || 0, 'lines.$[l].soldMilli': kgLeft !== null ? q : 0 };
  }
  const sold = l.soldBoxes || 0, soldKg = l.soldMilli || 0, soldBg = l.soldBags || 0, at = v => (v ? v : { $in: [0, null] });
  const r = await VegLoadInvoice.updateOne({ id: ld.id, status: 'posted', lines: { $elemMatch: { lineId: l.lineId, soldBoxes: at(sold), soldMilli: at(soldKg), soldBags: at(soldBg), soldLooseMilli: at(l.soldLooseMilli || 0), openedBags: at(l.openedBags || 0), openedBoxes: at(l.openedBoxes || 0) } } },
    { $inc: inc }, { arrayFilters: [{ 'l.lineId': l.lineId }] });
  if (!r.matchedCount) fail(`${l.itemName} of this load was sold or changed just now. Look again.`, 409);
  return { load: ld, line: l };
}
async function giveBackToLoad(x) {
  const ld = await VegLoadInvoice.findOne({ id: x.loadId }).lean(), l = ld && ld.lines.find(y => y.lineId === x.loadLineId);
  await VegLoadInvoice.updateOne({ id: x.loadId }, { $inc: x.unit === 'loose' ? { 'lines.$[l].soldLooseMilli': -(x.qtyMilli || 0) } : x.unit === 'bag' ? { 'lines.$[l].soldBags': -(x.bags || 0) } : { 'lines.$[l].soldBoxes': x.unit === 'kg' ? 0 : -(x.boxes || 0), 'lines.$[l].soldMilli': l && l.kgMilli > 0 && !x.byBox ? -(x.qtyMilli || 0) : 0 } }, { arrayFilters: [{ 'l.lineId': x.loadLineId }] });
}
// Takes kg out of an arrival line for a Retail bill, in one step (two bills at once never sell the same kg); when the arrival is approved its stock goes too.
async function takeFromArrival({ arrivalId, lineId, q, boxes = 0, date, ref, by }) {
  const a = await VegArrival.findOne({ id: String(arrivalId || ''), ...SELLABLE }).lean() || fail('Choose the arrival (farmer and vegetable) to sell from', 400);
  const l = a.lines.find(x => x.lineId === String(lineId || '')) || fail('That arrival line was not found', 404);
  if (arrivalLeft(l) < q) fail(`Only ${V.qtyText(arrivalLeft(l))} kg of ${l.itemName} is left in arrival ${a.no || ''}`.trim(), 409, { code: 'short_arrival' });
  // A farmer's load is sold by the box: where boxes were received on the line, the bill must say how many boxes, and never more than are left.
  const bl = boxesLeft(l);
  if (bl !== null) {
    if (!(boxes > 0)) fail(`Enter the boxes for ${l.itemName} of arrival ${a.no || ''}: it came in ${l.trays} box(es), ${bl} left`.replace('  ', ' '), 409, { code: 'boxes_needed' });
    if (boxes > bl) fail(`Only ${bl} box(es) of ${l.itemName} are left in arrival ${a.no || ''} (${l.trays} received); this bill has ${boxes}`.replace('  ', ' '), 409, { code: 'short_boxes', boxesLeft: bl });
  }
  const sold = l.retailSoldMilli || 0;
  const r = await VegArrival.updateOne({ id: a.id, ...SELLABLE, lines: { $elemMatch: { lineId: l.lineId, billStatus: { $in: ['', null] }, retailSoldMilli: sold ? sold : { $in: [0, null] } } } },
    { $inc: { 'lines.$[l].retailSoldMilli': q, 'lines.$[l].retailSoldBoxes': boxes || 0 } }, { arrayFilters: [{ 'l.lineId': l.lineId }] });
  if (!r.matchedCount) fail(`${l.itemName} of this arrival was sold or changed just now. Look again.`, 409);
  const fresh = await VegArrival.findOne({ id: a.id }).select('lines').lean(), line = fresh.lines.find(x => x.lineId === l.lineId);
  let moveId = '';
  if (line.batchId) moveId = (await S.moveStock({ batchId: line.batchId, qtyMilli: -q, type: 'sale', date, ref, by, override: true })).move.id;
  return { arrival: a, line: l, moveId };
}
async function giveBackToArrival(x, by, reason) {
  await VegArrival.updateOne({ id: x.arrivalId }, { $inc: { 'lines.$[l].retailSoldMilli': -x.qtyMilli, 'lines.$[l].retailSoldBoxes': -(x.boxes || 0) } }, { arrayFilters: [{ 'l.lineId': x.arrivalLineId }] });
  if (x.moveId) await S.reverseMove(x.moveId, { reason, by });
}
// POST /veg/retail-bills { date?, customerId, lines: [{ itemId, vendorId, qty, rate, boxes? }], less?, paid?, mode?, requestId? }: one customer's sale, billed at once.
// Each line names the farmer, as on the Sales entry: no stock is needed, and the lines go to that farmer's Patti rate fixing like any sale of the day. They are
// day-sale lines already in this bill, so the Credit bill never bills them again; cancelling the bill frees them (they then wait for a Credit bill).
// less: taken off the bill (the invoice discount); paid: the collection taken now (a receipt against the bill). The old balance printed is the balance before it.
exports.retailBill = async (req, res) => {
  const b = req.body || {}, by = req.user.username, date = dateOf(b.date, 'The date', { ahead: 1 }), sell = require('./vegSalesController');
  // Tomorrow's load already written (its load invoice dated tomorrow): its Retail bills may be dated tomorrow too, but no later and not without that load.
  if (date > today() && !(await VegLoadInvoice.exists({ status: 'posted', date }))) fail('A Retail bill can be dated tomorrow only when tomorrow\'s load invoice is written', 400);
  await S.assertDayOpen(date, req.user);
  const requestId = text(b.requestId, 60);
  if (requestId) { const dup = await VegInvoice.findOne({ requestId }).lean(); if (dup) return res.json({ ...(await sell.invoiceView(await sell.mergedTarget(dup))), duplicate: true }); }
  // No customer named: a sale to an unknown buyer at the counter. It goes on the shop's CASH BILL customer and is paid in full now (nothing stays owing on it).
  const walkIn = !String(b.customerId || '').trim();
  const lines = await retailLines(walkIn ? { ...b, customerId: (await cashCustomer(req)).id } : b);
  const c = await VegParty.findOne({ id: lines[0].customerId }).lean(), settings = await S.vegSettings();
  return makeRetail(req, res, { b, by, date, sell, requestId, lines, c, settings, walkIn });
};
// A Retail bill's lines as typed: each sold from an arrival line or a load invoice line (the farmer and vegetable are theirs).
async function retailLines(b) {
  const raw = (Array.isArray(b.lines) ? b.lines : []).filter(l => l && (l.itemId || l.vendorId || String(l.qty || '').trim() || String(l.rate || '').trim()));
  if (!raw.length) fail('Add at least one vegetable');
  const lines = [];
  for (const [i, l] of raw.entries()) {
    try {
      // A line sold from a load invoice (no arrival yet): the farmer and the vegetable are the load line's.
      if (l.source === 'load') {
        const ld = await VegLoadInvoice.findOne({ id: String(l.arrivalId || ''), status: 'posted' }).lean(), ll = ld && ld.lines.find(x => x.lineId === String(l.lineId || ''));
        if (!ll) fail('Choose the load (farmer and vegetable) to sell from');
        // byBox (the Retail bill now): the boxes and the rate per box; the quantity of the line is the boxes (value = boxes × rate per box).
        // unit 'bag' (from load stock): the bags and the rate per bag, counted like boxes (byBox), marked 'bag'. unit 'kg': the kg and the rate per kg, from the line's kg.
        // Total kg typed (Retail bill: boxes, bags, total kg and price per kg): the boxes or bags are taken from the load and the line is billed as kg × price per kg.
        if (String(l.kg == null ? '' : l.kg).trim() !== '' && (l.unit === 'bag' || l.unit === 'box' || l.byBox)) {
          const bagLine = l.unit === 'bag', n = count(bagLine ? l.bags : l.boxes, bagLine ? 'the bags' : 'the boxes');
          if (!(n > 0)) fail(`Enter the ${bagLine ? 'bags' : 'boxes'} of ${ll.itemName} (load ${ld.no})`);
          lines.push({ ...(await readLine({ ...l, qty: l.kg, boxes: bagLine ? 0 : n, vendorId: ll.vendorId, itemId: ll.itemId, customerId: b.customerId, mode: 'credit' })), boxes: bagLine ? 0 : n, bags: bagLine ? n : 0, unit: bagLine ? 'bag' : '', loadId: ld.id, loadLineId: ll.lineId });
          continue;
        }
        if (l.unit === 'bag') {
          const n = count(l.bags, 'the bags');
          if (!(n > 0)) fail(`Enter the bags of ${ll.itemName} (load ${ld.no})`);
          lines.push({ ...(await readLine({ ...l, qty: n, boxes: 0, vendorId: ll.vendorId, itemId: ll.itemId, customerId: b.customerId, mode: 'credit' })), boxes: 0, bags: n, unit: 'bag', byBox: true, loadId: ld.id, loadLineId: ll.lineId });
          continue;
        }
        if (l.unit === 'kg' || l.unit === 'loose') {
          lines.push({ ...(await readLine({ ...l, boxes: 0, vendorId: ll.vendorId, itemId: ll.itemId, customerId: b.customerId, mode: 'credit' })), boxes: 0, unit: l.unit, loadId: ld.id, loadLineId: ll.lineId });
          continue;
        }
        if (l.byBox) {
          const n = count(l.boxes, 'the boxes');
          if (!(n > 0)) fail(`Enter the boxes of ${ll.itemName} (load ${ld.no})`);
          lines.push({ ...(await readLine({ ...l, qty: n, vendorId: ll.vendorId, itemId: ll.itemId, customerId: b.customerId, mode: 'credit' })), boxes: n, byBox: true, loadId: ld.id, loadLineId: ll.lineId });
          continue;
        }
        lines.push({ ...(await readLine({ ...l, vendorId: ll.vendorId, itemId: ll.itemId, customerId: b.customerId, mode: 'credit' })), loadId: ld.id, loadLineId: ll.lineId });
        continue;
      }
      // Each line is sold from an arrival: the farmer and the vegetable are the arrival's.
      const a = l.arrivalId ? await VegArrival.findOne({ id: String(l.arrivalId), ...SELLABLE }).lean() : null;
      const al = a && a.lines.find(x => x.lineId === String(l.lineId || ''));
      if (!al) fail('Choose the arrival (farmer and vegetable) to sell from');
      lines.push({ ...(await readLine({ ...l, vendorId: a.vendorId, itemId: al.itemId, customerId: b.customerId, mode: 'credit' })), arrivalId: a.id, arrivalLineId: al.lineId });
    } catch (e) { e.message = `Line ${i + 1}: ${e.message}`; throw e; }
  }
  return lines;
}
// Takes each line out of its arrival or load and records it as a day-sale line of the bill; undoes what it took when one fails.
async function takeRetail(lines, { id, no, date, by }) {
  const last = await VegDaySale.findOne({ date }).sort({ lineNo: -1 }).select('lineNo').lean(), made = [], taken = [];
  try {
    for (const [i, l] of lines.entries()) {
      if (l.loadId) {
        await takeFromLoad({ loadId: l.loadId, lineId: l.loadLineId, boxes: l.boxes, bags: l.bags, unit: l.unit, q: l.qtyMilli, byBox: !!l.byBox, by, what: `Bill ${no}` });
        taken.push({ loadId: l.loadId, loadLineId: l.loadLineId, boxes: l.boxes, bags: l.bags, unit: l.unit, qtyMilli: l.qtyMilli, byBox: !!l.byBox });
        // Its load line's leftover already paid on a farmer's Patti: this is the shop's kept stock, not the farmer's sale again.
        const ld = await VegLoadInvoice.findOne({ id: l.loadId }).select('lines.lineId lines.leftPattiId').lean(), kept = ((ld && ld.lines.find(y => y.lineId === l.loadLineId)) || {}).leftPattiId || '';
        made.push((await VegDaySale.create({ ...l, keptPattiId: kept, moveId: '', date, lineNo: (last ? last.lineNo : 0) + i + 1, invoiceId: id, createdBy: by })).toObject());
        continue;
      }
      const t = await takeFromArrival({ arrivalId: l.arrivalId, lineId: l.arrivalLineId, q: l.qtyMilli, boxes: l.boxes, date, ref: { kind: 'invoice', id, no }, by });
      taken.push({ arrivalId: l.arrivalId, arrivalLineId: l.arrivalLineId, qtyMilli: l.qtyMilli, boxes: l.boxes, moveId: t.moveId });
      made.push((await VegDaySale.create({ ...l, moveId: t.moveId, date, lineNo: (last ? last.lineNo : 0) + i + 1, invoiceId: id, createdBy: by })).toObject());
    }
  } catch (e) {
    for (const x of taken) { if (x.loadId) await giveBackToLoad(x); else await giveBackToArrival(x, by, 'Retail bill not saved'); }
    await VegDaySale.deleteMany({ id: { $in: made.map(l => l.id) } });
    throw e;
  }
  return made;
}
// Gives back what these day-sale lines took (kg, boxes, stock) and removes them: a bill that could not be saved.
async function undoRetail(made, by) {
  for (const l of made) { if (l.loadId) await giveBackToLoad(l); else await giveBackToArrival(l, by, 'Retail bill not saved'); }
  await VegDaySale.deleteMany({ id: { $in: made.map(l => l.id) } });
}
// A Retail bill's trays: those issued to the customer with it and those the customer brought back (boxes are not trays). The cash customer has no tray account.
function retailTrays(b, walkIn) {
  const issued = count(b.traysIssued, 'the trays issued'), returned = count(b.traysReturned, 'the trays returned');
  if (walkIn && (issued || returned)) fail('A bill with no customer name has no trays: choose the customer to issue or take back trays');
  return { issued, returned };
}
async function postRetailTrays({ issued, returned }, { partyId, date, ref, by }) {
  if (issued) await S.postTray({ type: 'to_customer', partyId, qty: issued, date, ref, note: 'With ' + ref.no, by });
  if (returned) await S.postTray({ type: 'from_customer', partyId, qty: returned, date, ref, note: 'Back with ' + ref.no, by });
}
async function makeRetail(req, res, { b, by, date, sell, requestId, lines, c, settings, walkIn = false }) {
  walkIn = walkIn || isCashParty(c);   // CASH BILL chosen as the customer (or brought from the arrival's buyer): paid in full now, never credit
  const less = money(b.less, 'the less amount', { zero: true });
  let paid = money(b.paid, 'the collection', { zero: true });
  const pre = lines.map(l => ({ lineId: lineIdOf(), itemId: l.itemId, itemName: l.itemName, grade: '', qtyMilli: l.qtyMilli, ratePaise: l.ratePaise, discountPaise: 0, parts: [], ...(l.byBox ? { byBox: true } : {}), ...(l.byBox && l.unit === 'bag' ? { unit: 'bag' } : {}) }));
  const f = V.invoiceFigures({ lines: pre, discountPaise: less, charges: [] }, { taxBp: S.taxBpOf(settings), roundOff: !!settings.roundOff });
  if (less > f.subtotalPaise) fail('The less amount is more than the bill');
  if (walkIn) { if (!paid) paid = f.totalPaise; else if (paid !== f.totalPaise) fail('A bill with no customer name is paid in full now: choose the customer to give credit or take a part payment'); }
  const mode = ['cash', 'upi', 'bank', 'other'].includes(b.mode) ? b.mode : 'cash';
  const overLimit = await assertCredit(req, c, f.totalPaise - Math.min(paid, f.totalPaise));   // the credit limit: what stays owing on this bill
  const tr = retailTrays(b, walkIn), opening = walkIn ? 0 : (await A.balanceOf(c)).duePaise || 0, { no } = await S.nextVegNo('invoice'), id = S.newId('vn');
  const made = await takeRetail(lines, { id, no, date, by });
  let inv;
  try {
    inv = (await VegInvoice.create({ id, invoiceNo: no, date, time: nowTime(), customerId: c.id, lines: f.lines, discountPaise: f.discountPaise || less, charges: [], taxBp: f.taxBp, taxLabel: f.taxBp ? settings.taxLabel : '',
      subtotalPaise: f.subtotalPaise, taxablePaise: f.taxablePaise, taxPaise: f.taxPaise, chargesPaise: f.chargesPaise, roundOffPaise: f.roundOffPaise, totalPaise: f.totalPaise, trays: tr.issued, traysReturned: tr.returned,
      note: 'Retail bill', retailBill: true, by, requestId, saleLineIds: made.map(l => l.id), openingPaise: opening, collectionPaise: Math.max(0, paid - f.totalPaise) })).toObject();   // collection above this bill (for the old balance): printed with the cash received
  } catch (e) {
    await undoRetail(made, by);
    if (e.code === 11000 && requestId) { const dup = await VegInvoice.findOne({ requestId }).lean(); if (dup) return res.json({ ...(await sell.invoiceView(await sell.mergedTarget(dup))), duplicate: true }); }
    throw e;
  }
  await postRetailTrays(tr, { partyId: c.id, date, ref: { kind: 'invoice', id, no }, by });
  if (paid) await sell.receive({ customer: c, invoice: inv, amountPaise: Math.min(paid, inv.totalPaise), mode, reference: text(b.reference, 80), date, note: 'With ' + no, by });
  if (paid > inv.totalPaise) await sell.receive({ customer: c, invoice: null, amountPaise: paid - inv.totalPaise, mode, reference: text(b.reference, 80), date, note: 'With ' + no + ' (old balance)', by });
  res.locals.audit = { entityId: id, next: { invoiceNo: no, customer: c.name, totalPaise: inv.totalPaise, lessPaise: less, paidPaise: paid, lines: lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)} @ ${l.ratePaise}`), ...(overLimit ? { overCreditLimit: overLimit } : {}) }, ...(overLimit ? { reason: 'Over the credit limit: ' + overLimit.reason } : {}) };
  res.status(201).json(await oneBill(req, res, sell, inv));
};

// ---------------- Order bill
// POST /veg/order-bills { date?, customerId, lines: [{ itemId, qty, rate }], less?, paid?, mode?, reference?, requestId? }: a bill for what a customer ordered, with no arrival and no farmer:
// vegetable, kg and price only (no boxes). No stock is taken and nothing goes to any farmer's Patti. It is an ordinary posted invoice (note "Order bill"): it counts in the customer's
// balance, their credit limit and the reports like any bill, and can be received against, printed and cancelled as one.
exports.orderBill = async (req, res) => {
  const b = req.body || {}, by = req.user.username, date = dateOf(b.date, 'The date'), sell = require('./vegSalesController');
  await S.assertDayOpen(date, req.user);
  const requestId = text(b.requestId, 60);
  if (requestId) { const dup = await VegInvoice.findOne({ requestId }).lean(); if (dup) return res.json({ ...(await sell.invoiceView(await sell.mergedTarget(dup))), duplicate: true }); }
  const c = await VegParty.findOne({ id: String(b.customerId || ''), kind: 'customer' }).lean() || fail('Choose the customer');
  if (!c.active) fail(`${c.name} is inactive`);
  const raw = (Array.isArray(b.lines) ? b.lines : []).filter(l => l && (l.itemId || String(l.qty || '').trim() || String(l.rate || '').trim()));
  if (!raw.length) fail('Add at least one vegetable');
  const pre = await orderLines(raw);
  const settings = await S.vegSettings(), less = money(b.less, 'the less amount', { zero: true }), paid = money(b.paid, 'the collection', { zero: true });
  return makeOrder(req, res, { b, by, date, sell, requestId, c, pre, settings, less, paid });
};
// An Order bill's lines: vegetable, kg and price.
async function orderLines(raw) {
  const items = new Map((await VegItem.find({ id: { $in: raw.map(l => String(l.itemId || '')) } }).lean()).map(x => [x.id, x]));
  return raw.map((l, i) => {
    try {
      const it = items.get(String(l.itemId || '')) || fail('Choose the vegetable');
      return { lineId: lineIdOf(), itemId: it.id, itemName: it.name + (it.variety ? ' · ' + it.variety : ''), grade: '', qtyMilli: qty(l.qty, 'the kg'), ratePaise: money(l.rate, 'the rate'), discountPaise: 0, parts: [] };
    } catch (e) { e.message = `Line ${i + 1}: ${e.message}`; throw e; }
  });
}
async function makeOrder(req, res, { b, by, date, sell, requestId, c, pre, settings, less, paid }) {
  const cashParty = isCashParty(c);   // an Order bill to CASH BILL: paid in full now, like any CASH BILL sale
  const f = V.invoiceFigures({ lines: pre, discountPaise: less, charges: [] }, { taxBp: S.taxBpOf(settings), roundOff: !!settings.roundOff });
  if (less > f.subtotalPaise) fail('The less amount is more than the bill');
  if (cashParty) { if (!paid) paid = f.totalPaise; else if (paid !== f.totalPaise) fail('A CASH BILL is paid in full now: choose the customer to give credit or take a part payment'); }
  const mode = ['cash', 'upi', 'bank', 'other'].includes(b.mode) ? b.mode : 'cash';
  const overLimit = await assertCredit(req, c, f.totalPaise - Math.min(paid, f.totalPaise));
  const opening = cashParty ? 0 : (await A.balanceOf(c)).duePaise || 0, { no } = await S.nextVegNo('invoice'), id = S.newId('vn');
  let inv;
  try {
    inv = (await VegInvoice.create({ id, invoiceNo: no, date, time: nowTime(), customerId: c.id, lines: f.lines, discountPaise: f.discountPaise || less, charges: [], taxBp: f.taxBp, taxLabel: f.taxBp ? settings.taxLabel : '',
      subtotalPaise: f.subtotalPaise, taxablePaise: f.taxablePaise, taxPaise: f.taxPaise, chargesPaise: f.chargesPaise, roundOffPaise: f.roundOffPaise, totalPaise: f.totalPaise, trays: 0,
      note: 'Order bill', orderBill: true, by, requestId, openingPaise: opening, collectionPaise: Math.max(0, paid - f.totalPaise) })).toObject();
  } catch (e) {
    if (e.code === 11000 && requestId) { const dup = await VegInvoice.findOne({ requestId }).lean(); if (dup) return res.json({ ...(await sell.invoiceView(await sell.mergedTarget(dup))), duplicate: true }); }
    throw e;
  }
  if (paid) await sell.receive({ customer: c, invoice: inv, amountPaise: Math.min(paid, inv.totalPaise), mode, reference: text(b.reference, 80), date, note: 'With ' + no, by });
  if (paid > inv.totalPaise) await sell.receive({ customer: c, invoice: null, amountPaise: paid - inv.totalPaise, mode, reference: text(b.reference, 80), date, note: 'With ' + no + ' (old balance)', by });
  res.locals.audit = { entityId: id, next: { invoiceNo: no, customer: c.name, totalPaise: inv.totalPaise, lessPaise: less, paidPaise: paid, lines: pre.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)} @ ${l.ratePaise}`), ...(overLimit ? { overCreditLimit: overLimit } : {}) }, ...(overLimit ? { reason: 'Over the credit limit: ' + overLimit.reason } : {}) };
  res.status(201).json(await oneBill(req, res, sell, inv));
};


// ---------------- Editing a Retail bill or an Order bill (the same bill number; what was paid on it stays)
// The Vegetable admin; whoever made the bill, on the same day (the collector at the desk fixes their own bill); or one an admin allowed (Request edit on the bill).
async function editGrant(req, i) {
  if (req.user.permissions.includes('vegapprove')) return null;
  if (i.by === req.user.username && i.date === today()) return null;
  if (require('../services/vegInput').dayEdit(req, i.date)) return null;   // the day's entries: anyone who may edit and delete them
  const g = await VegChangeRequest.findOne({ kind: 'invoice', targetId: i.id, action: 'edit', status: 'approved', by: req.user.username }).lean();
  if (!g) fail('Ask an approver to allow the edit first (Request edit)', 403);
  return g;
}
const receivedOn = async i => (await VegPayment.find({ invoiceId: i.id, status: 'posted' }).select('amountPaise').lean()).reduce((t, p) => t + p.amountPaise, 0)
  + (await VegReturn.find({ invoiceId: i.id, status: 'posted' }).select('amountPaise').lean()).reduce((t, r) => t + r.amountPaise, 0);
const figuresSet = (f, less) => ({ lines: f.lines, discountPaise: f.discountPaise || less, subtotalPaise: f.subtotalPaise, taxablePaise: f.taxablePaise, taxPaise: f.taxPaise, chargesPaise: f.chargesPaise,
  roundOffPaise: f.roundOffPaise, totalPaise: f.totalPaise });
async function editStart(req, note) {
  const i = await VegInvoice.findOne({ id: String(req.params.id) }).lean() || fail('No such bill', 404), b = req.body || {};
  if (i.note !== note) fail(`This is not a ${note}`, 409);
  if (i.mergedMixed) fail('This bill was merged from a Retail bill and other bills: change it with Edit on the invoice', 409);
  if (i.status !== 'posted') fail('A cancelled bill cannot be edited', 409);
  await require('../services/pastDate').assertBillDay(req.user, i.date);   // after the bill's day and the next: the Super Admin, or with their approval
  const reason = editReasonOf(b.reason), grant = await editGrant(req, i);
  await S.assertDayOpen(i.date, req.user);
  const c = await VegParty.findOne({ id: i.customerId }).lean(), settings = await S.vegSettings(), less = money(b.less, 'the less amount', { zero: true });
  return { i, b, reason, grant, c, settings, less, by: req.user.username, sell: require('./vegSalesController') };
}
async function editCheck(req, { i, c, less, f }) {
  await require('../services/pastDate').assertPastPrice(req.user, i.date, i.lines, f.lines, { oldLess: i.discountPaise || 0, newLess: less });   // an earlier day's price and less: the Super Admin and the Vegetable Head only
  if (less > f.subtotalPaise) fail('The less amount is more than the bill');
  const got = await receivedOn(i);
  if (f.totalPaise < got) fail(`The new total is less than the ₹${got / 100} already received or credited on this bill: reverse that first`, 409);
  return f.totalPaise > i.totalPaise ? assertCredit(req, c, f.totalPaise - i.totalPaise) : null;   // a bigger bill: the credit limit, as for a new one
}
const linesWord = ls => ls.map(l => (l.byBox ? `${l.itemName} ${l.bags || l.boxes || l.qtyMilli / 1000} ${l.unit === 'bag' ? 'bag' : 'box'} @ ${l.ratePaise}` : `${l.itemName} ${V.qtyText(l.qtyMilli)} @ ${l.ratePaise}`));

// GET /veg/retail-bills/:id/lines and /veg/order-bills/:id/lines: the bill as its form shows it, to change it.
exports.billLines = async (req, res) => {
  const i = await VegInvoice.findOne({ id: String(req.params.id) }).lean() || fail('No such bill', 404);
  const sell = require('./vegSalesController');
  if (i.note === 'Retail bill') {
    const ds = await VegDaySale.find({ invoiceId: i.id, status: 'open' }).sort({ lineNo: 1 }).lean();
    return res.json({ invoice: await sell.invoiceView(i), lessPaise: i.discountPaise || 0, traysIssued: i.trays || 0, traysReturned: i.traysReturned || 0, lines: ds.map(l => ({ source: l.loadId ? 'load' : 'arrival', arrivalId: l.loadId || l.arrivalId, lineId: l.loadLineId || l.arrivalLineId,
      itemId: l.itemId, vendorId: l.vendorId, qtyMilli: l.qtyMilli, ratePaise: l.ratePaise, boxes: l.boxes || 0, bags: l.bags || 0, unit: l.unit || (l.byBox ? 'box' : ''), byBox: !!l.byBox, kgPriced: !l.byBox && !!l.loadId && (l.boxes > 0 || l.bags > 0) })) });
  }
  if (i.note === 'Order bill') return res.json({ invoice: await sell.invoiceView(i), lessPaise: i.discountPaise || 0, lines: i.lines.map(l => ({ itemId: l.itemId, qtyMilli: l.qtyMilli, ratePaise: l.ratePaise })) });
  fail('Only a Retail bill or an Order bill is changed here', 409);
};

// PUT /veg/retail-bills/:id { lines (as for a new Retail bill), less?, reason }: the bill keeps its number. Its old lines give their kg and boxes back to their arrivals and loads,
// the new lines take theirs (never more than is left); if the new lines cannot be taken, the old ones are taken again as they were. A line in a farmer's Patti stops it.
exports.editRetailBill = async (req, res) => {
  const x = await editStart(req, 'Retail bill'), { i, b, reason, grant, c, settings, less, by, sell } = x;
  await exports.cancelCheck(i);
  const lines = await retailLines({ ...b, customerId: i.customerId }), tr = retailTrays(b, i.customerId === (await cashCustomer(req)).id);
  const pre = lines.map(l => ({ lineId: lineIdOf(), itemId: l.itemId, itemName: l.itemName, grade: '', qtyMilli: l.qtyMilli, ratePaise: l.ratePaise, discountPaise: 0, parts: [], ...(l.byBox ? { byBox: true } : {}), ...(l.byBox && l.unit === 'bag' ? { unit: 'bag' } : {}) }));
  const f = V.invoiceFigures({ lines: pre, discountPaise: less, charges: [] }, { taxBp: S.taxBpOf(settings), roundOff: !!settings.roundOff });
  const overLimit = await editCheck(req, { i, c, less, f });
  const old = await VegDaySale.find({ invoiceId: i.id, status: 'open' }).lean(), ref = { kind: 'invoice', id: i.id, no: i.invoiceNo };
  for (const l of old) { if (l.loadId) await giveBackToLoad(l); else await giveBackToArrival(l, by, ('Bill edited: ' + reason).replace(/: $/, '')); }
  let made;
  try { made = await takeRetail(lines, { id: i.id, no: i.invoiceNo, date: i.date, by }); }
  catch (e) {   // the old lines are taken again as they were
    for (const l of old) {
      try {
        if (l.loadId) await takeFromLoad({ loadId: l.loadId, lineId: l.loadLineId, boxes: l.boxes, bags: l.bags, unit: l.unit, q: l.qtyMilli, byBox: !!l.byBox });
        else { const t = await takeFromArrival({ arrivalId: l.arrivalId, lineId: l.arrivalLineId, q: l.qtyMilli, boxes: l.boxes, date: i.date, ref, by }); await VegDaySale.updateOne({ id: l.id }, { $set: { moveId: t.moveId } }); }
      } catch (e2) { await VegDaySale.updateOne({ id: l.id }, { $set: { status: 'deleted', deleteReason: 'Given back when a bill edit failed', deletedBy: by, deletedAt: stamp() } }); }
    }
    throw e;
  }
  await VegDaySale.updateMany({ id: { $in: old.map(l => l.id) } }, { $set: { status: 'deleted', deleteReason: ('Bill edited: ' + reason).replace(/: $/, ''), deletedBy: by, deletedAt: stamp() } });
  const done = await VegInvoice.findOneAndUpdate({ id: i.id, status: 'posted' }, { $set: { ...figuresSet(f, less), trays: tr.issued, traysReturned: tr.returned, saleLineIds: made.map(l => l.id), editedBy: by, editedAt: stamp() } }, { new: true }).lean();
  if ((i.trays || 0) !== tr.issued || (i.traysReturned || 0) !== tr.returned) { await S.reverseTraysOf(i.id, { reason: ('Bill edited: ' + reason).replace(/: $/, ''), by }); await postRetailTrays(tr, { partyId: i.customerId, date: i.date, ref, by }); }
  if (grant) await VegChangeRequest.updateOne({ id: grant.id, status: 'approved' }, { $set: { status: 'done' } });
  if (isCashParty(c)) await settleCashBill(done, { by, mode: b.mode, date: today() });   // a CASH BILL stays paid in full
  res.locals.audit = { entityId: i.id, previous: { totalPaise: i.totalPaise, lines: linesWord(old) }, next: { invoiceNo: i.invoiceNo, totalPaise: done.totalPaise, lines: linesWord(lines), ...(overLimit ? { overCreditLimit: overLimit } : {}) }, reason };
  res.json(await sell.invoiceView(done));
};

// PUT /veg/order-bills/:id { lines: [{ itemId, qty, rate }], less?, reason }: the order bill keeps its number; no stock or Patti is involved.
exports.editOrderBill = async (req, res) => {
  const x = await editStart(req, 'Order bill'), { i, b, reason, grant, c, settings, less, by, sell } = x;
  const raw = (Array.isArray(b.lines) ? b.lines : []).filter(l => l && (l.itemId || String(l.qty || '').trim() || String(l.rate || '').trim()));
  if (!raw.length) fail('Add at least one vegetable');
  const pre = await orderLines(raw);
  const f = V.invoiceFigures({ lines: pre, discountPaise: less, charges: [] }, { taxBp: S.taxBpOf(settings), roundOff: !!settings.roundOff });
  // customerId: the bill goes to another vyapari (the wrong one was billed): their credit limit takes the whole bill and the old balance printed on it is theirs.
  // Not while money was received on it for the old one (reverse that first).
  const toId = String(b.customerId || '').trim(), nc = toId && toId !== i.customerId ? await VegParty.findOne({ id: toId, kind: 'customer' }).lean() || fail('Choose the customer from the list') : null;
  if (nc && !nc.active) fail(`${nc.name} is inactive`);
  if (nc && await VegReturn.exists({ invoiceId: i.id, status: 'posted' })) fail('Goods are returned against this bill: cancel the return first, then change the customer', 409);
  if (nc && await receivedOn(i) > 0) fail('Money was received on this bill for the old customer: reverse that first, then change the customer', 409);
  if (nc) await require('../services/pastDate').assertPastPrice(req.user, i.date, i.lines, f.lines, { oldLess: i.discountPaise || 0, newLess: less });   // a new customer: editCheck is skipped, the price rule is not
  const overLimit = nc ? (less > f.subtotalPaise ? fail('The less amount is more than the bill') : await assertCredit(req, nc, f.totalPaise)) : await editCheck(req, { i, c, less, f });
  const moveTo = nc ? { customerId: nc.id, openingPaise: (await A.balanceOf(nc)).duePaise || 0 } : {};
  const done = await VegInvoice.findOneAndUpdate({ id: i.id, status: 'posted', totalPaise: i.totalPaise }, { $set: { ...figuresSet(f, less), ...moveTo, editedBy: by, editedAt: stamp() } }, { new: true }).lean();
  if (!done) fail('This bill was changed a moment ago. Open it again.', 409);
  if (nc) await VegTrayMove.updateMany({ 'ref.id': i.id, partyId: i.customerId, status: 'posted' }, { $set: { partyId: nc.id } });
  if (grant) await VegChangeRequest.updateOne({ id: grant.id, status: 'approved' }, { $set: { status: 'done' } });
  if (!nc && isCashParty(c)) await settleCashBill(done, { by, mode: b.mode, date: today() });   // a CASH BILL stays paid in full
  res.locals.audit = { entityId: i.id, previous: { totalPaise: i.totalPaise, lines: linesWord(i.lines), ...(nc ? { buyer: c ? c.name : '' } : {}) }, next: { invoiceNo: i.invoiceNo, totalPaise: done.totalPaise, lines: linesWord(pre), ...(nc ? { buyer: nc.name } : {}), ...(overLimit ? { overCreditLimit: overLimit } : {}) }, reason };
  res.json(await sell.invoiceView(done));
};
