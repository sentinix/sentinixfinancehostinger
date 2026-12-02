// Vegetables wholesale: distribution (deliveries), selling invoices and returns (customer and vendor).
//
// Stock leaves once: a delivery takes it out when dispatched, a direct invoice when billed; an invoice made from a delivery takes nothing more
// (the delivery is claimed for the invoice in one atomic step, so it can never be billed twice). Goods that come back (returned at delivery,
// returned later, or short at delivery) go back into their batch first and are then written off as wastage where they are not saleable, so
// every kilogram is traceable and its cost lands in the right report.
const { VegParty, VegItem, VegBatch, VegMove, VegDistribution, VegInvoice, VegReturn, VegPayment, VegPatti, VegWastage, VegChangeRequest, VegArrival, VegTrayMove, VegDaySale } = require('../models');
const V = require('../services/vegBook');
const S = require('../services/vegStore');
const A = require('../services/vegAccounts');
const { assertCredit } = require('../services/vegCredit');
const { writeOff } = require('./vegStockController');
const { nextNo } = require('../services/financeStore');
const { text, strip, has, deskOnly, money, qty, count, dateOf, modeOf, reasonOf, editReasonOf, rangeOf, lineIdOf } = require('../services/vegInput');
const { today, nowTime } = require('../utils/dates');
const { TZ_NAME } = require('../config/env');
const { fail } = require('../utils/http');

const customer404 = async id => { const p = await VegParty.findOne({ id: String(id || '') }).lean(); if (!p || p.kind !== 'customer') fail('Choose the customer', 404); return p; };
const dayOf = at => new Intl.DateTimeFormat('en-CA', { timeZone: TZ_NAME, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
// The person who made a record may undo it on the day they made it; an approver any time.
const mayUndo = (req, rec, by = rec.by) => has(req, 'vegapprove') || (by === req.user.username && !!rec.createdAt && dayOf(rec.createdAt) === today()) || require('../services/vegInput').dayEdit(req, rec.date);

// Lines to take out of stock: [{ itemId, grade?, batchId?, qty, … }] → each with its item and the batches it comes out of (FIFO by default).
async function planLines(raw, settings, override, allowHeld = false) {
  if (!Array.isArray(raw) || !raw.length) fail('Add at least one vegetable');
  if (raw.length > 60) fail('At most 60 lines');
  const items = new Map((await VegItem.find({ id: { $in: raw.map(l => String(l && l.itemId || '')) } }).lean()).map(i => [i.id, i]));
  const out = [];
  for (const [i, l] of raw.entries()) {
    const item = items.get(String(l.itemId || '')) || fail(`Line ${i + 1}: choose the vegetable`);
    const q = qty(l.qty, `the quantity on line ${i + 1}`), grade = text(l.grade, 20);
    // Several lines of the same vegetable plan together, so they never count the same kilograms twice.
    const want = out.filter(x => x.itemId === item.id && !l.batchId).reduce((s, x) => s + x.qtyMilli, 0);
    let parts = await S.planParts({ itemId: item.id, grade, batchId: l.batchId ? String(l.batchId) : '', qtyMilli: q + want }, settings, { override, allowHeld });
    if (want && !l.batchId) parts = trimFront(parts, want);
    out.push({ src: l, itemId: item.id, itemName: item.name + (item.variety ? ' · ' + item.variety : ''), grade, qtyMilli: q, parts });
  }
  return out;
}
// Drops the first `skip` kg of a plan (taken by an earlier line of the same vegetable).
function trimFront(parts, skip) {
  const out = [];
  for (const p of parts) {
    if (skip >= p.qtyMilli) { skip -= p.qtyMilli; continue; }
    out.push({ ...p, qtyMilli: p.qtyMilli - skip }); skip = 0;
  }
  return out;
}
const batchNos = async parts => new Map((await VegBatch.find({ id: { $in: parts.map(p => p.batchId) } }).select('id batchNo grade').lean()).map(b => [b.id, b]));

// A CASH BILL whose total changed (Invoice edit, or its arrival's correction): the money received on it is made the new total. Its receipts are reversed (kept, with who
// and why) and one new receipt for the new total is made, on the same day and by the same mode as the money first received (cash, UPI or bank). So the day's cash, the
// customer (CASH BILL, who never owes) and the bill stay right; the farmer's Patti follows the bill as for any bill edit.
async function resettleCashBill(inv, { by, reason }) {
  const pays = await VegPayment.find({ invoiceId: inv.id, status: 'posted' }).sort({ createdAt: 1 }).lean();
  const paid = pays.reduce((t, p) => t + p.amountPaise, 0);
  if (paid === inv.totalPaise) return null;
  const first = pays.find(p => p.mode !== 'deduction') || pays[0] || {}, date = first.date || inv.date, mode = first.mode && first.mode !== 'deduction' ? first.mode : 'cash';
  const why = `CASH BILL ${inv.invoiceNo} corrected: ${reason || 'total changed'}`.slice(0, 200);
  if (pays.length) await VegPayment.updateMany({ id: { $in: pays.map(p => p.id) }, status: 'posted' }, { $set: { status: 'reversed', reversedDate: today(), reverseReason: why, reversedBy: by } });
  const customer = await VegParty.findOne({ id: inv.customerId }).lean();
  return inv.totalPaise > 0 ? receive({ customer, invoice: inv, amountPaise: inv.totalPaise, mode, reference: '', date, note: `${why} (was ${paid / 100})`.slice(0, 200), by }) : null;
}
exports.resettleCashBill = resettleCashBill;

// Money received with an invoice (or later against it).
async function receive({ customer, invoice, amountPaise, mode, reference, date, note, by, requestId = '' }) {
  return (await VegPayment.create({ no: await nextNo('vegReceiptSeq', 'VR'), kind: 'in', partyId: customer.id, invoiceId: invoice ? invoice.id : '', date, amountPaise, mode, reference: text(reference), note, by, requestId })).toObject();
}

// ---------------- Distribution

async function distributionView(d) {
  const [c, inv] = await Promise.all([VegParty.findOne({ id: d.customerId }).select('id name shopNo phone partyNo address delivery').lean(), d.invoiceId ? VegInvoice.findOne({ id: d.invoiceId }).select('id invoiceNo totalPaise status').lean() : null]);
  return { ...strip(d), customer: c && strip(c), invoice: inv && strip(inv), lines: d.lines.map(l => ({ ...l, qty: V.qtyText(l.qtyMilli) })),
    totals: { qtyMilli: d.lines.reduce((s, l) => s + l.qtyMilli, 0), receivedMilli: d.lines.reduce((s, l) => s + l.receivedMilli, 0), returnedMilli: d.lines.reduce((s, l) => s + l.returnedMilli, 0), shortMilli: d.lines.reduce((s, l) => s + l.shortMilli, 0) } };
}

// GET /veg/distributions?from&to&status&customerId
exports.listDistributions = async (req, res) => {
  const { from, to } = rangeOf(req.query, 7), f = { $or: [{ date: { $gte: from, $lte: to } }, { status: 'dispatched' }] };
  if (req.query.status) f.status = String(req.query.status);
  if (req.query.customerId) f.customerId = String(req.query.customerId);
  const list = await VegDistribution.find(f).sort({ date: -1, _id: -1 }).limit(1000).lean();
  const names = new Map((await VegParty.find({ id: { $in: [...new Set(list.map(d => d.customerId))] } }).select('id name shopNo').lean()).map(p => [p.id, p]));
  res.json({ from, to, distributions: list.map(d => ({ id: d.id, no: d.no, date: d.date, status: d.status, customerId: d.customerId, customer: (names.get(d.customerId) || {}).name || '', shopNo: (names.get(d.customerId) || {}).shopNo || '',
    items: d.lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)}`).join(', '), qtyMilli: d.lines.reduce((s, l) => s + l.qtyMilli, 0), receivedMilli: d.lines.reduce((s, l) => s + l.receivedMilli, 0),
    shortMilli: d.lines.reduce((s, l) => s + l.shortMilli, 0), returnedMilli: d.lines.reduce((s, l) => s + l.returnedMilli, 0), trays: d.trays, invoiceId: d.invoiceId })) });
};

// POST /veg/distributions { customerId, date?, lines: [{ itemId, grade?, batchId?, qty, trays? }], vehicle?, note?, requestId?, override?, overrideReason? }
exports.createDistribution = async (req, res) => {
  const b = req.body, requestId = text(b.requestId, 60);
  if (requestId) { const dup = await VegDistribution.findOne({ requestId }).lean(); if (dup) return res.json({ ...(await distributionView(dup)), duplicate: true }); }
  const customer = await customer404(b.customerId);
  if (!customer.active) fail('This customer is inactive');
  const settings = await S.vegSettings(), override = S.overrideOf(req, settings), date = dateOf(b.date, 'The dispatch date');
  await S.assertDayOpen(date, req.user);
  try {
    const d = await makeDistribution({ customer, date, raw: b.lines, settings, override, overrideReason: b.overrideReason, vehicle: b.vehicle, note: b.note, requestId, by: req.user.username });
    res.locals.audit = { entityId: d.id, next: { no: d.no, customer: customer.name, lines: d.lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)}`), trays: d.trays, override } };
    res.status(201).json(await distributionView(d));
  } catch (e) {
    if (e.code === 11000 && requestId) { const dup = await VegDistribution.findOne({ requestId }).lean(); if (dup) return res.json({ ...(await distributionView(dup)), duplicate: true }); }
    throw e;
  }
};
// Takes the lines out of stock and saves one delivery to the customer (dispatched; with `delivered`, received in full there and then). If the save
// fails, the stock taken goes back. Answers the delivery.
async function makeDistribution({ customer, date, raw, settings, override = false, overrideReason = '', vehicle = '', note = '', requestId = '', by, delivered = false }) {
  const planned = await planLines(raw, settings, override), { no } = await S.nextVegNo('distribution'), id = S.newId('vd');
  const ref = { kind: 'distribution', id, no }, taken = [];
  try {
    const lines = [];
    for (const l of planned) {
      const parts = await S.takeAll(l.parts, { type: 'dispatch', date, ref, by, override, reason: override ? 'Override: ' + text(overrideReason, 150) : '' });
      taken.push(...parts);
      lines.push({ lineId: lineIdOf(), itemId: l.itemId, itemName: l.itemName, grade: l.grade, parts, qtyMilli: l.qtyMilli, trays: count(l.src.trays), ...(delivered ? { receivedMilli: l.qtyMilli } : {}) });
    }
    const trays = lines.reduce((s, l) => s + l.trays, 0);
    const d = await VegDistribution.create({ id, no, date, customerId: customer.id, lines, trays, vehicle: text(vehicle, 40), note: text(note, 200), requestId, by,
      ...(delivered ? { status: 'delivered', deliveredAt: new Date().toISOString(), deliveredBy: by } : {}) });
    if (trays) await S.postTray({ type: 'to_customer', partyId: customer.id, qty: trays, date, ref, note: 'With ' + no, by });
    return d.toObject();
  } catch (e) {
    for (const t of taken) await S.reverseMove(t.moveId, { reason: 'Dispatch not saved', by });
    throw e;
  }
}
exports.getDistribution = async (req, res) => res.json(await distributionView(await VegDistribution.findOne({ id: String(req.params.id) }).lean() || fail('No such delivery', 404)));

// Puts `qtyMilli` back into the batches of a line's parts (newest part first), as 'return_in' movements. Returns [{ batch, qtyMilli, moveId }].
async function putBack(parts, qtyMilli, { date, ref, reason, by }) {
  const out = [];
  let left = qtyMilli;
  for (const p of [...parts].reverse()) {
    if (left <= 0) break;
    const q = Math.min(left, p.qtyMilli);
    const { batch, move } = await S.moveStock({ batchId: p.batchId, qtyMilli: q, type: 'return_in', date, ref, reason, by });
    out.push({ batch, qtyMilli: q, moveId: move.id }); left -= q;
  }
  return out;
}

// POST /veg/distributions/:id/deliver { lines: [{ lineId, received, returned? }], trays?, note? }: what the customer received. Returned there
// and then goes to a customer return waiting for inspection; what is neither received nor returned is short: put back and written off
// (transit wastage), so its cost shows. Trays brought back at delivery are entered.
exports.deliver = async (req, res) => {
  const d = await VegDistribution.findOne({ id: String(req.params.id) }).lean() || fail('No such delivery', 404), b = req.body, by = req.user.username;
  if (d.status !== 'dispatched') fail('This delivery is already ' + d.status, 409);
  const given = new Map((Array.isArray(b.lines) ? b.lines : []).map(l => [l.lineId, l]));
  const lines = d.lines.map(l => {
    const x = given.get(l.lineId) || { received: l.qtyMilli / 1000 };
    const received = qty(x.received, `received for ${l.itemName}`, { zero: true }), returned = qty(x.returned, `returned for ${l.itemName}`, { zero: true });
    if (received + returned > l.qtyMilli) fail(`${l.itemName}: received and returned are more than was sent`);
    return { ...l, receivedMilli: received, returnedMilli: returned, shortMilli: l.qtyMilli - received - returned };
  });
  const date = today(), claimed = await VegDistribution.findOneAndUpdate({ id: d.id, status: 'dispatched' }, { $set: { status: 'delivered', lines, deliveredAt: new Date().toISOString(), deliveredBy: by } }, { new: true }).lean();
  if (!claimed) fail('This delivery changed just now', 409);
  const ref = { kind: 'distribution', id: d.id, no: d.no }, wastageIds = [];
  let returnId = '';
  for (const l of lines.filter(l => l.shortMilli > 0)) {
    for (const p of await putBack(l.parts, l.shortMilli, { date, ref, reason: 'Short at delivery', by })) {
      const w = await writeOff({ batch: p.batch, qtyMilli: p.qtyMilli, reason: 'transit', note: `Short at delivery ${d.no}`, date, source: ref, by });
      wastageIds.push(w.id);
    }
  }
  const back = lines.filter(l => l.returnedMilli > 0);
  if (back.length) {
    const r = await VegReturn.create({ no: (await S.nextVegNo('return')).no, kind: 'customer', date, partyId: d.customerId, distributionId: d.id, amountPaise: 0, reason: 'Returned at delivery ' + d.no, by,
      lines: back.map(l => ({ lineId: lineIdOf(), itemId: l.itemId, itemName: l.itemName, batchId: l.parts[l.parts.length - 1].batchId, batchNo: l.parts[l.parts.length - 1].batchNo, qtyMilli: l.returnedMilli, ratePaise: 0, amountPaise: 0 })) });
    returnId = r.id;
  }
  const trays = count(b.trays, 'trays brought back');
  if (trays) await S.postTray({ type: 'from_customer', partyId: d.customerId, qty: trays, date, ref, note: 'Back at delivery ' + d.no, by });
  await VegDistribution.updateOne({ id: d.id }, { $set: { returnId, wastageIds, note: text(b.note, 200) || d.note } });
  res.locals.audit = { next: { no: d.no, received: lines.map(l => `${l.itemName} ${V.qtyText(l.receivedMilli)}`), short: lines.filter(l => l.shortMilli).length, returned: back.length } };
  res.json(await distributionView(await VegDistribution.findOne({ id: d.id }).lean()));
};

// POST /veg/distributions/:id/cancel { reason }: a delivery sent by mistake, before it is delivered: its stock and trays go back.
exports.cancelDistribution = async (req, res) => {
  const d = await VegDistribution.findOne({ id: String(req.params.id) }).lean() || fail('No such delivery', 404), reason = reasonOf(req.body.reason), by = req.user.username;
  if (d.status !== 'dispatched') fail('Only a delivery not yet delivered can be cancelled', 409);
  if (!mayUndo(req, d)) fail('Only an approver can cancel this delivery (made by someone else, or on another day)', 403);
  const done = await VegDistribution.findOneAndUpdate({ id: d.id, status: 'dispatched' }, { $set: { status: 'cancelled', cancelReason: reason, cancelledBy: by } }, { new: true }).lean();
  if (!done) fail('This delivery changed just now', 409);
  for (const l of d.lines) for (const p of l.parts) await S.reverseMove(p.moveId, { reason: 'Delivery cancelled: ' + reason, by });
  await S.reverseTraysOf(d.id, { reason: 'Delivery cancelled: ' + reason, by });
  res.locals.audit = { previous: { status: 'dispatched' }, next: { status: 'cancelled' }, reason };
  res.json(await distributionView(done));
};

// ---------------- Invoices

// The invoice lines as billed: rate (₹/kg) and line discount from the form.
function rated(src, i) {
  return { ratePaise: money(src.rate, `the rate on line ${i + 1}`, { zero: true }), discountPaise: money(src.discount, `the discount on line ${i + 1}`, { zero: true }) };
}
const chargesOf = list => (Array.isArray(list) ? list.slice(0, 10) : []).filter(c => c && c.amount !== '' && c.amount != null).map((c, i) => ({ label: text(c.label, 60) || 'Charge ' + (i + 1), amountPaise: money(c.amount, `charge ${i + 1}`, { zero: true }) }));

async function invoiceView(i) {
  const [c, pays, rets] = await Promise.all([VegParty.findOne({ id: i.customerId }).select('id name shopNo phone partyNo address delivery place').lean(), VegPayment.find({ invoiceId: i.id }).sort({ _id: 1 }).lean(),
    VegReturn.find({ invoiceId: i.id }).select('id no date amountPaise status lines.invoiceLineId lines.itemId lines.itemName lines.qtyMilli lines.boxes lines.bags').lean()]);
  const paid = pays.filter(p => p.status === 'posted').reduce((s, p) => s + p.amountPaise, 0), credited = rets.filter(r => r.status === 'posted').reduce((s, r) => s + r.amountPaise, 0);
  const balance = i.status === 'posted' ? i.totalPaise - paid - credited : 0;
  const settings = await S.vegSettings();
  // What the customer owed before this bill: the account's balance now less this bill's own balance.
  // The whole customer record: their opening balance and kind count in the balance (a slimmed record left the old balance at 0).
  const full = c ? await VegParty.findOne({ id: c.id }).lean() : null;
  // A bill made by Credit bill keeps what it printed when it was made: the balance before the day's collection, and that collection (cash received).
  const fromDay = Array.isArray(i.saleLineIds) && i.saleLineIds.length > 0;
  // Any other bill: Cash Received is the money the customer paid on the bill's date (on this bill, on other bills, or collected date-wise on what they owe),
  // a Deduction line that date's deductions, and Old + this bill − cash − deduction − returns = the Net Balance as on that date.
  const dayPays = !fromDay && c ? await VegPayment.find({ partyId: c.id, kind: 'in', status: 'posted', date: i.date }).select('id amountPaise mode').lean() : [];
  // The vegetable-wise less on this bill (Receive invoice-wise: ₹ per kg off its vegetables): on each line and in the LESS AMOUNT, taken off the Net Balance;
  // one entered on the bill's own date is not counted again in its Deduction line.
  const lessPays = pays.filter(p => p.status === 'posted' && p.mode === 'deduction' && (p.lessLines || []).length), lessOf = new Map();
  for (const p of lessPays) for (const z of p.lessLines) { const x = lessOf.get(z.lineId) || { lessPaise: 0, lessPerKgPaise: 0 }; x.lessPaise += z.amountPaise || 0; x.lessPerKgPaise += z.perKgPaise || 0; lessOf.set(z.lineId, x); }
  const lineLessPaise = lessPays.reduce((t, p) => t + p.amountPaise, 0), lessIds = new Set(lessPays.map(p => p.id));
  const dayCash = dayPays.filter(p => p.mode !== 'deduction').reduce((t, p) => t + p.amountPaise, 0), billDeductionPaise = dayPays.filter(p => p.mode === 'deduction' && !lessIds.has(p.id)).reduce((t, p) => t + p.amountPaise, 0);   // a deduction is its own line on the bill
  // The Old Balance as on the bill's date: the opening balance + the customer's bills before it (earlier days, and earlier the same day) − money and deductions
  // received before that date − goods returned before that date. So each day's Net Balance is the next day's Old Balance, whenever the bill is opened or printed.
  let oldBalancePaise = fromDay ? i.openingPaise || 0 : 0;
  if (!fromDay && full) {
    const before = { $lt: i.date };
    const [bills, pays, rets] = await Promise.all([
      VegInvoice.find({ customerId: c.id, status: 'posted', id: { $ne: i.id }, $or: [{ date: before }, { date: i.date, _id: { $lt: i._id } }] }).select('totalPaise').lean(),
      VegPayment.find({ partyId: c.id, kind: 'in', status: 'posted', date: before }).select('amountPaise').lean(),
      VegReturn.find({ partyId: c.id, kind: 'customer', status: 'posted', date: before }).select('amountPaise').lean()]);
    const sum = xs => xs.reduce((t, x) => t + (x.totalPaise != null ? x.totalPaise : x.amountPaise), 0);
    oldBalancePaise = (full.openingBalancePaise || 0) + sum(bills) - sum(pays) - sum(rets);
  }
  if (c && c.kind === 'customer' && c.shopNo === 'CASH') oldBalancePaise = 0;   // a CASH BILL never prints an old balance: each one is paid when made
  const billCashPaise = fromDay ? (i.collectionPaise || 0) + paid : dayCash;
  // Trays the customer still holds of ours (this bill's trays included), from the tray ledger.
  const trayBalance = c ? ((await S.trayTotals({ partyId: c.id })).byParty[c.id] || 0) : 0;
  // The farmer each line's stock came from (the batch's vendor), so a bill split across farmers' loads shows who each line is from.
  const batchesOf = l => [l.batchId, ...(l.parts || []).map(x => x.batchId)].filter(Boolean);
  const batchIds = [...new Set(i.lines.flatMap(batchesOf))];
  const batches = batchIds.length ? await VegBatch.find({ id: { $in: batchIds } }).select('id vendorId').lean() : [];
  const farmerIds = [...new Set(batches.map(b => b.vendorId).filter(Boolean))];
  const farmers = farmerIds.length ? await VegParty.find({ id: { $in: farmerIds } }).select('id name').lean() : [];
  const farmerOf = new Map(farmers.map(f => [f.id, f.name])), vendorOfBatch = new Map(batches.map(b => [b.id, farmerOf.get(b.vendorId) || '']));
  const vendorOfLine = l => [...new Set(batchesOf(l).map(b => vendorOfBatch.get(b)).filter(Boolean))].join(', ');
  // A bill made from arrivals (Billing) prints the trays issued to the buyer on the arrival lines it bills and the trays returned on them (boxes are not trays),
  // with no tray ledger entry made.
  let arrivalTrays = 0, arrivalTraysReturned = 0;
  if (!i.trays && Array.isArray(i.arrivalLines) && i.arrivalLines.length) {
    const arr = await VegArrival.find({ id: { $in: [...new Set(i.arrivalLines.map(r => r.arrivalId))] } }).select('id lines.lineId lines.traysIssued lines.returnsCount').lean();
    const byLine = new Map(arr.flatMap(a => (a.lines || []).map(l => [a.id + '|' + l.lineId, l])));
    for (const r of new Map(i.arrivalLines.map(x => [x.arrivalId + '|' + x.lineId, x])).keys()) { const l = byLine.get(r) || {}; arrivalTrays += l.traysIssued || 0; arrivalTraysReturned += l.returnsCount || 0; }
  }
  // The boxes and bags billed on each line (shown on the bill and on Goods returned): an arrival bill's line from its arrival line (matched by the
  // line's stock batch), a line from the day's sales sheet / Retail bill from its sale line. Lines with neither show none.
  const packOf = new Map();
  if (Array.isArray(i.arrivalLines) && i.arrivalLines.length) {
    const arr = await VegArrival.find({ id: { $in: [...new Set(i.arrivalLines.map(r => r.arrivalId))] } }).select('lines.batchId lines.trays lines.bags').lean();
    for (const a of arr) for (const l of a.lines || []) if (l.batchId) packOf.set('b:' + l.batchId, { boxes: l.trays || 0, bags: l.bags || 0 });
  }
  const saleIds = [...new Set(i.lines.map(l => l.saleLineId).filter(Boolean))];
  if (saleIds.length) for (const d of await VegDaySale.find({ id: { $in: saleIds } }).select('id boxes bags').lean()) packOf.set('s:' + d.id, { boxes: d.boxes || 0, bags: d.bags || 0 });
  const packs = l => (l.saleLineId && packOf.get('s:' + l.saleLineId)) || batchesOf(l).map(b => packOf.get('b:' + b)).find(Boolean) || null;
  // The Tamil name of each vegetable (the item's local name), for the printed bill.
  const local = new Map((await VegItem.find({ id: { $in: [...new Set(i.lines.map(l => l.itemId))] } }).select('id localName').lean()).map(x => [x.id, x.localName || '']));
  return { ...strip(i), arrivalTrays, arrivalTraysReturned, oldBalancePaise, billCashPaise, billDeductionPaise, lineLessPaise, trayBalance, shop: await S.shopHeading(settings), lines: i.lines.map(l => ({ ...l, ...(lessOf.get(l.lineId) || {}), ...(packs(l) && !l.byBox ? { boxes: packs(l).boxes, bags: packs(l).bags } : {}), qty: V.qtyText(l.qtyMilli), vendor: vendorOfLine(l), localName: local.get(l.itemId) || '', paidBy: (pays.find(p => p.status === 'posted' && (p.lineIds || []).includes(l.lineId)) || {}).no || '', paidMode: (pays.find(p => p.status === 'posted' && (p.lineIds || []).includes(l.lineId)) || {}).mode || '' })), customer: c && strip(c), payments: pays.map(strip), returns: rets.map(strip), paidPaise: paid, returnsPaise: credited, balancePaise: balance,
    payStatus: i.status !== 'posted' ? 'cancelled' : balance <= 0 ? 'paid' : paid + credited > 0 ? 'partial' : 'unpaid',
    business: settings.businessName || ((await require('../models').Setting.findOne().select('business').lean()) || {}).business || '', footer: settings.invoiceFooter };
}

// Saves an invoice whose stock is already planned or taken: works out its figures, refuses what does not add up.
function figuresFor(lines, b, settings) {
  const discountPaise = money(b.discount, 'the invoice discount', { zero: true }), charges = chargesOf(b.charges);
  const f = V.invoiceFigures({ lines, discountPaise, charges }, { taxBp: S.taxBpOf(settings), roundOff: !!settings.roundOff });
  const errors = V.invoiceProblems({ lines, discountPaise }, f);
  if (errors.length) fail(errors[0], 400, { errors });
  return { f, charges };
}
const invoiceDoc = (f, charges, settings) => ({ lines: f.lines, discountPaise: f.discountPaise, charges, taxBp: f.taxBp, taxLabel: f.taxBp ? settings.taxLabel : '', subtotalPaise: f.subtotalPaise, taxablePaise: f.taxablePaise,
  taxPaise: f.taxPaise, chargesPaise: f.chargesPaise, roundOffPaise: f.roundOffPaise, totalPaise: f.totalPaise });

async function payWith(req, b, customer, invoice, date) {
  const paid = money(b.paid, 'the amount received', { zero: true });
  if (!paid) return null;
  if (paid > invoice.totalPaise) fail('The amount received is more than the invoice');
  return receive({ customer, invoice, amountPaise: paid, mode: modeOf(b.mode || 'cash'), reference: b.reference, date, note: 'With ' + invoice.invoiceNo, by: req.user.username });
}

// POST /veg/invoices { customerId, date?, lines: [{ itemId, grade?, batchId?, qty, rate, discount? }], discount?, charges?, trays?, note?,
//   paid?, mode?, reference?, requestId?, override?, overrideReason? }: a direct invoice (counter sale). Stock leaves now, FIFO by default.
// opts (from the server only, never the request): allowHeld, to bill an approved arrival's own batches; arrivalLines, the arrival lines it bills.
async function makeInvoice(req, b, opts = {}) {
  const requestId = text(b.requestId, 60);
  if (requestId) { const dup = await VegInvoice.findOne({ requestId }).lean(); if (dup) return { inv: dup, duplicate: true }; }
  const customer = await customer404(b.customerId);
  if (!customer.active) fail('This customer is inactive');
  const settings = await S.vegSettings(), override = S.overrideOf(req, settings), date = dateOf(b.date, 'The invoice date');
  await S.assertDayOpen(date, req.user);
  const planned = await planLines(b.lines, settings, override, !!opts.allowHeld);
  const pre = planned.map((l, i) => ({ lineId: lineIdOf(), itemId: l.itemId, itemName: l.itemName, grade: l.grade, qtyMilli: l.qtyMilli, ...rated(l.src, i) }));
  const { f, charges } = figuresFor(pre, b, settings);
  // The credit limit: what stays owing on this bill (cash taken with it does not count; opts.cash: received in full).
  const overLimit = await assertCredit(req, customer, opts.cash ? 0 : f.totalPaise - Math.min(f.totalPaise, money(b.paid, 'the amount received', { zero: true })));
  const { no } = await S.nextVegNo('invoice'), id = S.newId('vn'), by = req.user.username, ref = { kind: 'invoice', id, no }, taken = [];
  let inv;
  try {
    for (const [i, l] of planned.entries()) {
      const parts = await S.takeAll(l.parts, { type: 'sale', date, ref, by, override, reason: override ? 'Override: ' + text(b.overrideReason, 150) : '' });
      taken.push(...parts); f.lines[i].parts = parts;
      const g = (await batchNos(parts)).get(parts[0].batchId); if (!f.lines[i].grade && g) f.lines[i].grade = g.grade;
    }
    inv = (await VegInvoice.create({ id, invoiceNo: no, date, time: nowTime(), customerId: customer.id, ...invoiceDoc(f, charges, settings), trays: count(b.trays), note: text(b.note, 200), requestId, by,
      arrivalLines: opts.arrivalLines || [], retailBill: !!opts.retail })).toObject();
  } catch (e) {
    for (const t of taken) await S.reverseMove(t.moveId, { reason: 'Invoice not saved', by });
    if (e.code === 11000 && requestId) { const dup = await VegInvoice.findOne({ requestId }).lean(); if (dup) return { inv: dup, duplicate: true }; }
    throw e;
  }
  if (inv.trays) await S.postTray({ type: 'to_customer', partyId: customer.id, qty: inv.trays, date, ref, note: 'With ' + no, by });
  await payWith(req, b, customer, inv, date);
  return { inv, customer, audit: { entityId: id, next: { invoiceNo: no, customer: customer.name, totalPaise: inv.totalPaise, lines: inv.lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)} @ ${l.ratePaise}`), override, ...(overLimit ? { overCreditLimit: overLimit } : {}) }, ...(overLimit ? { reason: 'Over the credit limit: ' + overLimit.reason } : {}) }, overLimit };
}
exports.createInvoice = async (req, res) => {
  const r = await makeInvoice(req, req.body);
  if (r.duplicate) return res.json({ ...(await invoiceView(await mergedTarget(r.inv))), duplicate: true });
  const won = await oneBillOfDay(r.inv, { by: req.user.username, user: req.user });
  res.locals.audit = won.mergedNos ? { ...r.audit, next: { ...r.audit.next, mergedInto: `${r.inv.invoiceNo} → ${won.invoiceNo}` } } : r.audit;
  res.status(201).json({ ...(await invoiceView(won)), ...(won.mergedNos ? { mergedFrom: r.inv.invoiceNo, mergedNos: won.mergedNos } : {}) });
};

// POST /veg/distributions/:id/invoice { lines: [{ lineId, rate, discount? }], discount?, charges?, note?, paid?, mode?, reference? }: bills a
// delivered delivery's received weight. No stock moves (the dispatch took it); the delivery is claimed first, so it is billed once only.
exports.invoiceDistribution = async (req, res) => {
  const d = await VegDistribution.findOne({ id: String(req.params.id) }).lean() || fail('No such delivery', 404), b = req.body;
  if (d.status === 'invoiced') fail('This delivery is already billed', 409);
  if (d.status !== 'delivered') fail('Confirm what was delivered first', 409);
  const customer = await customer404(d.customerId), settings = await S.vegSettings(), date = dateOf(b.date || today(), 'The invoice date');
  await S.assertDayOpen(date, req.user);
  const rates = new Map((Array.isArray(b.lines) ? b.lines : []).map(l => [l.lineId, l]));
  const billable = d.lines.filter(l => l.receivedMilli > 0);
  if (!billable.length) fail('Nothing was received on this delivery, so there is nothing to bill');
  const pre = billable.map((l, i) => ({ lineId: l.lineId, itemId: l.itemId, itemName: l.itemName, grade: l.grade, qtyMilli: l.receivedMilli, parts: trimTo(l.parts, l.receivedMilli),
    ...rated(rates.get(l.lineId) || fail(`Enter the rate for ${l.itemName}`), i) }));
  const { f, charges } = figuresFor(pre, b, settings);
  const overLimit = await assertCredit(req, customer, f.totalPaise - Math.min(f.totalPaise, money(b.paid, 'the amount received', { zero: true })));
  const { no } = await S.nextVegNo('invoice'), id = S.newId('vn');
  const claimed = await VegDistribution.findOneAndUpdate({ id: d.id, status: 'delivered', invoiceId: '' }, { $set: { status: 'invoiced', invoiceId: id } }, { new: true }).lean();
  if (!claimed) fail('This delivery was billed just now', 409);
  let inv;
  try { inv = (await VegInvoice.create({ id, invoiceNo: no, date, time: nowTime(), customerId: customer.id, distributionId: d.id, ...invoiceDoc(f, charges, settings), note: text(b.note, 200), by: req.user.username })).toObject(); }
  catch (e) { await VegDistribution.updateOne({ id: d.id, invoiceId: id }, { $set: { status: 'delivered', invoiceId: '' } }); throw e; }
  await payWith(req, req.body, customer, inv, date);
  res.locals.audit = { entityId: id, next: { invoiceNo: no, distribution: d.no, customer: customer.name, totalPaise: inv.totalPaise, ...(overLimit ? { overCreditLimit: overLimit } : {}) }, ...(overLimit ? { reason: 'Over the credit limit: ' + overLimit.reason } : {}) };
  res.status(201).json(await invoiceView(inv));
};
// The first `qty` kg of a line's parts (oldest batches first): which batches the received weight came from.
function trimTo(parts, qtyMilli) {
  const out = [];
  let left = qtyMilli;
  for (const p of parts) { if (left <= 0) break; const q = Math.min(left, p.qtyMilli); out.push({ ...p, qtyMilli: q }); left -= q; }
  return out;
}

// GET /veg/invoices?from&to&customerId&status&q
exports.listInvoices = async (req, res) => {
  const { from, to } = rangeOf(req.query, 7), f = { date: { $gte: from, $lte: to } };
  if (req.query.customerId) f.customerId = String(req.query.customerId);
  if (req.query.status) f.status = String(req.query.status);
  if (req.query.merged !== '1') f.cancelReason = { $not: /^Merged into / };   // a bill merged into another is not listed: only the merged bill (?merged=1 shows them)
  if (deskOnly(req)) f.by = req.user.username;   // the front desk sees only its own bills
  const list = await VegInvoice.find(f).sort({ date: -1, _id: -1 }).limit(2000).lean(), ids = list.map(i => i.id);
  const [pays, rets, custs] = await Promise.all([VegPayment.find({ invoiceId: { $in: ids }, status: 'posted' }).select('invoiceId amountPaise').lean(), VegReturn.find({ invoiceId: { $in: ids }, status: 'posted' }).select('invoiceId amountPaise').lean(),
    VegParty.find({ id: { $in: [...new Set(list.map(i => i.customerId))] } }).select('id name shopNo').lean()]);
  const sum = (rows, k) => { const m = new Map(); for (const r of rows) m.set(r[k], (m.get(r[k]) || 0) + r.amountPaise); return m; };
  const paid = sum(pays, 'invoiceId'), cred = sum(rets, 'invoiceId'), names = new Map(custs.map(c => [c.id, c]));
  const q = text(req.query.q).toLowerCase();
  const rows = list.map(i => { const bal = i.status === 'posted' ? i.totalPaise - (paid.get(i.id) || 0) - (cred.get(i.id) || 0) : 0, c = names.get(i.customerId) || {};
    return { id: i.id, invoiceNo: i.invoiceNo, date: i.date, time: i.time, status: i.status, customerId: i.customerId, customer: c.name || '', shopNo: c.shopNo || '', items: i.lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)}`).join(', '),
      qtyMilli: i.lines.reduce((s, l) => s + l.qtyMilli, 0), totalPaise: i.status === 'posted' ? i.totalPaise : 0, paidPaise: paid.get(i.id) || 0, balancePaise: bal, distributionId: i.distributionId, by: i.by }; })
    .filter(i => !q || (i.invoiceNo + ' ' + i.customer + ' ' + i.shopNo + ' ' + i.items).toLowerCase().includes(q));
  const live = rows.filter(i => i.status === 'posted');
  res.json({ from, to, invoices: rows, totals: { invoices: live.length, totalPaise: live.reduce((s, i) => s + i.totalPaise, 0), paidPaise: live.reduce((s, i) => s + i.paidPaise, 0), balancePaise: live.reduce((s, i) => s + i.balancePaise, 0) } });
};
exports.getInvoice = async (req, res) => {
  const i = await VegInvoice.findOne({ id: String(req.params.id) }).lean();
  if (!i || (deskOnly(req) && i.by !== req.user.username)) fail('No such invoice', 404);
  res.json(await invoiceView(i));
};

// A bill whose sales a farmer's Patti pays for: deleting the bill keeps the Patti. A bill made from arrival lines may go (its lines are billed again into
// the same Patti, see billCancelled); any other bill in a Patti waits for that Patti to be deleted first, or the farmer would be paid for stock sold again.
async function pattiCheck(i) {
  const ids = [...new Set(i.lines.flatMap(l => l.parts.map(p => p.pattiId)).filter(x => x && !x.startsWith('claim')))];
  if (!ids.length) return;
  const live = await VegPatti.find({ id: { $in: ids }, status: 'confirmed' }).select('id pattiNo').lean();
  if (!live.length) return;
  const held = new Set(live.map(p => p.id)), refs = i.arrivalLines || [];
  const arr = refs.length ? await VegArrival.find({ id: { $in: [...new Set(refs.map(r => r.arrivalId))] } }).select('id lines.lineId lines.batchId lines.rejectedBatchId lines.invoiceId').lean() : [];
  const covered = new Set(arr.flatMap(a => a.lines.filter(l => l.invoiceId === i.id && refs.some(r => r.arrivalId === a.id && r.lineId === l.lineId)).flatMap(l => [l.batchId, l.rejectedBatchId])).filter(Boolean));
  if (i.lines.some(l => l.parts.some(p => held.has(p.pattiId) && !covered.has(p.batchId))))
    fail(`The sales of this bill are paid in Patti ${live.map(p => p.pattiNo).join(', ')}. Delete that Patti first (only the Patti goes; the bill stays), then this bill.`, 409, { code: 'in_patti' });
}

// POST /veg/invoices/:id/cancel { reason }: by its maker the same day, or an approver. A direct invoice's stock goes back; one made from a
// delivery frees the delivery to be billed again. Money received against it is reversed. Not while a return is posted against it.
// Cancels a posted invoice (its stock goes back, its payments are reversed, its arrival lines may be billed again). Used by the cancel route and by an approved delete request.
async function cancelCore(req, i, reason) {
  const by = req.user.username;
  if (i.status !== 'posted') fail('This invoice is already cancelled', 409);
  if (await VegReturn.exists({ invoiceId: i.id, status: 'posted' })) fail('A return is posted against this invoice. Cancel the return first.', 409);
  await S.assertDayOpen(i.date, req.user);
  if (i.saleLineIds && i.saleLineIds.length) await require('./vegDaySheetController').cancelCheck(i);
  await pattiCheck(i);
  const done = await VegInvoice.findOneAndUpdate({ id: i.id, status: 'posted' }, { $set: { status: 'cancelled', cancelReason: reason, cancelledBy: by, cancelledAt: new Date().toISOString() } }, { new: true }).lean();
  if (!done) fail('This invoice is already cancelled', 409);
  if (i.distributionId) await VegDistribution.updateOne({ id: i.distributionId, invoiceId: i.id }, { $set: { status: 'delivered', invoiceId: '' } });
  else for (const l of i.lines) for (const p of l.parts) if (p.moveId) await S.reverseMove(p.moveId, { reason: 'Invoice cancelled: ' + reason, by });
  await S.reverseTraysOf(i.id, { reason: 'Invoice cancelled: ' + reason, by });
  await VegPayment.updateMany({ invoiceId: i.id, status: 'posted' }, { $set: { status: 'reversed', reversedDate: today(), reverseReason: 'Invoice cancelled: ' + reason, reversedBy: by } });
  if (i.arrivalLines && i.arrivalLines.length) await require('./vegArrivalEntryController').billCancelled(i, reason, by);
  if (i.saleLineIds && i.saleLineIds.length) await require('./vegDaySheetController').billCancelled(i, reason, by);   // Bill delete: the day's lines may be billed again   // its arrival lines may be billed again
  return done;
}
exports.cancelCore = cancelCore;

// POST /veg/invoices/merge { ids }: a customer's bills of one day made into one (an approver). The bill with the lowest number keeps going: every vegetable of the others
// moves onto it (with its stock and its farmer's Patti), and so do the money received on them, their arrival lines and their trays; it is totalled again. The others
// are kept, marked "Merged into …" (not cancelled back: their stock and money are on the merged bill now). Arrival, Retail and Order bills, together too; their less amounts
// add up. Not with charges, goods returned, part paid and carried, nor a Credit (day's sales) or delivery bill.
exports.mergeInvoices = async (req, res) => {
  const ids = [...new Set((Array.isArray(req.body && req.body.ids) ? req.body.ids : []).map(String))], by = req.user.username;
  if (ids.length < 2) fail('Choose two or more bills of the same customer and day to merge');
  if (ids.length > 30) fail('At most 30 bills at a time');
  const list = await VegInvoice.find({ id: { $in: ids } }).lean();
  if (list.length !== ids.length) fail('A chosen bill was not found. Open the list again.', 404);
  const won = await mergeList(list, { by, user: req.user });
  res.locals.audit = { entityId: won.id, next: { merged: list.map(i => i.invoiceNo).join(', '), into: won.invoiceNo, totalPaise: won.totalPaise, lines: won.lines.length } };
  res.json(await invoiceView(won));
};
// Merges bills of one customer and day into the one with the lowest number (see above); the merged bill. Also used by Billing, which puts a customer's
// arrival bills of a day into one bill by itself (exports.mergeList).
async function mergeList(list, { by, user }) {
  const ids = list.map(i => i.id);
  list.sort((a, b) => String(a.invoiceNo).localeCompare(String(b.invoiceNo), 'en', { numeric: true }));
  const [keep, ...rest] = list, nos = list.map(i => i.invoiceNo).join(', ');
  for (const i of list) {
    if (i.status !== 'posted') fail(`${i.invoiceNo} is cancelled`, 409);
    if (i.customerId !== keep.customerId) fail('Only the bills of one customer can be merged', 409);
    if (i.date !== keep.date) fail('Only the bills of one day can be merged', 409);
    if (i.distributionId) fail(`${i.invoiceNo} is a delivery bill: those are not merged`, 409);
    if ((i.saleLineIds || []).length && i.note !== 'Retail bill') fail(`${i.invoiceNo} is a Credit bill of the day's sales: those are not merged`, 409);
    if ((i.charges || []).length || i.carriedPaise) fail(`${i.invoiceNo} has charges or a carried balance: change it to a plain bill first`, 409);
    if ((i.taxBp || 0) !== (keep.taxBp || 0)) fail('Bills with and without tax are not merged', 409);
  }
  if (await VegReturn.exists({ invoiceId: { $in: ids }, status: 'posted' })) fail('Goods are returned against one of these bills: cancel the return first', 409);
  await S.assertDayOpen(keep.date, user);
  // Arrival (plain), Retail and Order bills may be merged together. A Retail bill in it: the merged bill is a Retail bill (its sold lines go back to their arrivals when it is
  // cancelled); with other bills in it too, it is changed only by deleting and billing again (mergedMixed). Only Order bills: an Order bill. The less amounts add up.
  const isRetail = i => i.retailBill || i.note === 'Retail bill', isOrder = i => i.orderBill || i.note === 'Order bill';
  const retail = list.some(isRetail), allRetail = list.every(isRetail), anyOrder = list.some(isOrder), allOrder = list.every(isOrder);
  const settings = await S.vegSettings(), less = list.reduce((t, i) => t + (i.discountPaise || 0), 0);
  // Each Retail line keeps its day-sale line (sold from the farmer's arrival), so the merged bill can be edited on the invoice.
  const RS = require('./vegDaySheetController'), lines = [];
  for (const i of list) { const sold = isRetail(i) ? await RS.saleLinesOf(i) : new Map(); for (const l of i.lines) lines.push(sold.has(l.lineId) ? { ...l, saleLineId: sold.get(l.lineId).id } : l); }
  const f = V.invoiceFigures({ lines, discountPaise: less, charges: [] }, { taxBp: keep.taxBp || 0, roundOff: settings.roundOff });
  const paid = (await VegPayment.find({ invoiceId: { $in: ids }, status: 'posted' }).select('amountPaise').lean()).reduce((t, p) => t + p.amountPaise, 0);
  if (paid > f.totalPaise) fail('More money is received on these bills than the merged bill comes to', 409);
  // A Retail bill prints the old balance it kept when it was made: merged onto a bill that kept none, it keeps that bill's old balance as on its date.
  const opening = retail && !(keep.saleLineIds || []).length ? (await invoiceView(keep)).oldBalancePaise || 0 : keep.openingPaise || 0;
  const at = new Date().toISOString(), restIds = rest.map(i => i.id), note = retail ? 'Retail bill' : allOrder ? 'Order bill' : text([...new Set(list.map(i => i.note).filter(Boolean))].join(' · '), 200);
  // The others first, each claimed in one step (posted → merged), so a bill changed meanwhile stops it before anything moves.
  const claimed = [];
  for (const i of rest) {
    const c = await VegInvoice.findOneAndUpdate({ id: i.id, status: 'posted', updatedAt: i.updatedAt }, { $set: { status: 'cancelled', cancelReason: `Merged into ${keep.invoiceNo}`, cancelledBy: by, cancelledAt: at } }, { new: true }).lean();
    if (!c) { for (const x of claimed) await VegInvoice.updateOne({ id: x.id }, { $set: { status: 'posted', cancelReason: '', cancelledBy: '', cancelledAt: '' } }); fail(`${i.invoiceNo} was changed a moment ago. Open the list again.`, 409); }
    claimed.push(i);
  }
  const won = await VegInvoice.findOneAndUpdate({ id: keep.id, status: 'posted', updatedAt: keep.updatedAt },
    { $set: { ...invoiceDoc(f, [], { ...settings, taxLabel: keep.taxLabel || settings.taxLabel }), arrivalLines: list.flatMap(i => i.arrivalLines || []), saleLineIds: list.flatMap(i => i.saleLineIds || []),
      trays: list.reduce((t, i) => t + (i.trays || 0), 0), collectionPaise: list.reduce((t, i) => t + (i.collectionPaise || 0), 0), openingPaise: opening, note, retailBill: retail, orderBill: anyOrder && !retail, mergedMixed: retail && !allRetail || !!keep.mergedMixed, editedBy: by, editedAt: at } }, { new: true }).lean();
  if (!won) { for (const x of claimed) await VegInvoice.updateOne({ id: x.id }, { $set: { status: 'posted', cancelReason: '', cancelledBy: '', cancelledAt: '' } }); fail(`${keep.invoiceNo} was changed a moment ago. Open the list again.`, 409); }
  // What pointed at the others points at the merged bill now: money received, the arrival lines billed on them, the farmers' Pattis paying their sales, stock and trays.
  const ref = { kind: 'invoice', id: keep.id, no: keep.invoiceNo };
  await VegPayment.updateMany({ invoiceId: { $in: restIds } }, { $set: { invoiceId: keep.id } });
  await VegArrival.updateMany({ 'lines.invoiceId': { $in: restIds } }, { $set: { 'lines.$[l].invoiceId': keep.id, 'lines.$[l].invoiceNo': keep.invoiceNo } }, { arrayFilters: [{ 'l.invoiceId': { $in: restIds } }] });
  await VegPatti.updateMany({ 'saleRefs.invoiceId': { $in: restIds } }, { $set: { 'saleRefs.$[r].invoiceId': keep.id } }, { arrayFilters: [{ 'r.invoiceId': { $in: restIds } }] });
  await VegMove.updateMany({ 'ref.kind': 'invoice', 'ref.id': { $in: restIds } }, { $set: { ref } });
  await VegTrayMove.updateMany({ 'ref.id': { $in: restIds } }, { $set: { ref } });
  await VegDaySale.updateMany({ invoiceId: { $in: restIds } }, { $set: { invoiceId: keep.id } });   // a Retail bill's lines (sold from the arrivals)
  return { ...won, mergedNos: nos };
}
exports.mergeList = mergeList;
// One bill per customer per day (the setting, on by default): a bill just made (Billing, cash or credit; a Retail bill; an Order bill; a New invoice) goes into the
// customer's other bill(s) of that day, as the invoices' Merge does (the lowest number is kept). Left as its own bill when it cannot be merged: CASH BILL (each
// counter sale is its own), a delivery or Credit (day's sales) bill, charges or a carried balance, goods returned, or tax differing. The bill to show: the merged one.
async function oneBillOfDay(inv, { by, user }) {
  if (!inv || inv.status !== 'posted' || !inv.customerId) return inv;
  if ((await S.vegSettings()).oneBillPerDay === false) return inv;
  const c = await VegParty.findOne({ id: inv.customerId }).lean();
  if (!c || require('./vegDaySheetController').isCashParty(c)) return inv;
  const fits = i => !i.distributionId && !((i.saleLineIds || []).length && i.note !== 'Retail bill') && !(i.charges || []).length && !i.carriedPaise && (i.taxBp || 0) === (inv.taxBp || 0);
  if (!fits(inv)) return inv;
  const others = (await VegInvoice.find({ customerId: inv.customerId, date: inv.date, status: 'posted', id: { $ne: inv.id } }).lean()).filter(fits);
  if (!others.length) return inv;
  const returned = new Set((await VegReturn.find({ invoiceId: { $in: [inv.id, ...others.map(i => i.id)] }, status: 'posted' }).select('invoiceId').lean()).map(r => r.invoiceId));
  const into = others.filter(i => !returned.has(i.id));
  if (returned.has(inv.id) || !into.length) return inv;
  try { return await mergeList([...into, await VegInvoice.findOne({ id: inv.id }).lean()], { by, user }); }
  catch (e) { return inv; }   // left as its own bill: the invoices' Merge can still be used
}
exports.oneBillOfDay = oneBillOfDay;
// A bill merged into another (by Merge or one bill a day): the merged bill, to show for a repeated request.
async function mergedTarget(inv) {
  const m = inv && inv.status === 'cancelled' && /^Merged into (\S+)/.exec(inv.cancelReason || '');
  return (m && await VegInvoice.findOne({ invoiceNo: m[1], status: 'posted' }).lean()) || inv;
}
exports.mergedTarget = mergedTarget;
// POST /veg/invoices/:id/split { lineIds, reason }: the vegetables chosen leave the bill for a new bill of the same customer and day (an approver): the reverse of a merge.
// Each line goes with its stock, its farmer's Patti and its arrival line (or Retail line). The money received, the less amount and the trays stay on the bill.
// Not with charges, goods returned, part paid and carried, nor a Credit (day's sales) or delivery bill; not when the bill keeps less than the money received on it.
exports.splitInvoice = async (req, res) => {
  const i = await VegInvoice.findOne({ id: String(req.params.id) }).lean() || fail('No such invoice', 404), b = req.body || {}, by = req.user.username, reason = text(b.reason, 200);
  if (i.status !== 'posted') fail('A cancelled invoice cannot be split', 409);
  if (i.distributionId) fail('A delivery bill is not split', 409);
  if ((i.saleLineIds || []).length && i.note !== 'Retail bill' && !i.retailBill) fail('A Credit bill of the day\'s sales is not split: change it on the Sales entry', 409);
  if ((i.charges || []).length || i.carriedPaise) fail('This bill has charges or a carried balance: change it to a plain bill first', 409);
  if (await VegReturn.exists({ invoiceId: i.id, status: 'posted' })) fail('Goods are returned against this bill: cancel the return first', 409);
  const pick = new Set((Array.isArray(b.lineIds) ? b.lineIds : []).map(String)), moving = i.lines.filter(l => pick.has(l.lineId)), staying = i.lines.filter(l => !pick.has(l.lineId));
  if (!moving.length) fail('Choose the vegetables for the new bill');
  if (moving.length !== pick.size) fail('A chosen row is not on this bill. Open it again.', 404);
  if (!staying.length) fail('Leave at least one vegetable on this bill');
  await S.assertDayOpen(i.date, req.user);
  // Arrival lines: one goes with the rows billed from its stock; rows of one arrival line are not split between the two bills.
  const refs = i.arrivalLines || [], arr = refs.length ? await VegArrival.find({ id: { $in: [...new Set(refs.map(r => r.arrivalId))] } }).select('id no lines.lineId lines.batchId lines.rejectedBatchId lines.invoiceId lines.itemName').lean() : [];
  const batchesOf = l => new Set(l.parts.map(p => p.batchId).filter(Boolean)), movedRefs = [];
  for (const r of refs) {
    const a = arr.find(x => x.id === r.arrivalId), al = a && a.lines.find(x => x.lineId === r.lineId); if (!al) continue;
    const bs = [al.batchId, al.rejectedBatchId].filter(Boolean), uses = l => bs.some(x => batchesOf(l).has(x));
    const inNew = moving.some(uses), inOld = staying.some(uses);
    if (inNew && inOld) fail(`${al.itemName || 'A vegetable'} of arrival ${a.no} is in two rows: move both rows together`, 409);
    if (inNew) movedRefs.push(r);
  }
  // Retail lines (sold from the farmers' arrivals) go with their rows.
  const RS = require('./vegDaySheetController'), sold = (i.saleLineIds || []).length ? await RS.saleLinesOf(i) : new Map(), movedSales = moving.map(l => sold.get(l.lineId)).filter(Boolean).map(x => x.id);
  const settings = await S.vegSettings(), opts = { taxBp: i.taxBp || 0, roundOff: settings.roundOff };
  const fOld = V.invoiceFigures({ lines: staying, discountPaise: i.discountPaise || 0, charges: [] }, opts), fNew = V.invoiceFigures({ lines: moving, discountPaise: 0, charges: [] }, opts);
  if ((i.discountPaise || 0) > fOld.subtotalPaise) fail('The less amount of the bill is more than what stays on it: change the less amount first', 409);
  const paid = (await VegPayment.find({ invoiceId: i.id, status: 'posted' }).select('amountPaise').lean()).reduce((t, p) => t + p.amountPaise, 0);
  if (paid > fOld.totalPaise) fail(`₹${paid / 100} is received on this bill: more than the ₹${fOld.totalPaise / 100} that stays on it`, 409);
  const { no } = await S.nextVegNo('invoice'), id = S.newId('vn'), at = new Date().toISOString(), tl = { ...settings, taxLabel: i.taxLabel || settings.taxLabel };
  const made = (await VegInvoice.create({ id, invoiceNo: no, date: i.date, time: i.time || nowTime(), customerId: i.customerId, ...invoiceDoc(fNew, [], tl), note: i.note || '', retailBill: !!i.retailBill, orderBill: !!i.orderBill, mergedMixed: !!i.mergedMixed,
    arrivalLines: movedRefs, saleLineIds: movedSales, openingPaise: i.openingPaise || 0, by })).toObject();
  const kept = await VegInvoice.findOneAndUpdate({ id: i.id, status: 'posted', updatedAt: i.updatedAt }, { $set: { ...invoiceDoc(fOld, [], tl), arrivalLines: refs.filter(r => !movedRefs.includes(r)), saleLineIds: (i.saleLineIds || []).filter(x => !movedSales.includes(x)), editedBy: by, editedAt: at } }, { new: true }).lean();
  if (!kept) { await VegInvoice.deleteOne({ id }); fail(`${i.invoiceNo} was changed a moment ago. Open it again.`, 409); }
  // What pointed at the rows that moved points at the new bill: their stock movements, the farmers' Pattis paying them, their arrival lines and Retail lines.
  const moveIds = moving.flatMap(l => l.parts.map(p => p.moveId)).filter(Boolean), ref = { kind: 'invoice', id, no };
  if (moveIds.length) {
    await VegMove.updateMany({ id: { $in: moveIds } }, { $set: { ref } });
    await VegPatti.updateMany({ 'saleRefs.moveId': { $in: moveIds } }, { $set: { 'saleRefs.$[r].invoiceId': id } }, { arrayFilters: [{ 'r.moveId': { $in: moveIds } }] });
  }
  for (const r of movedRefs) await VegArrival.updateOne({ id: r.arrivalId }, { $set: { 'lines.$[l].invoiceId': id, 'lines.$[l].invoiceNo': no } }, { arrayFilters: [{ 'l.lineId': r.lineId }] });
  if (movedSales.length) await VegDaySale.updateMany({ id: { $in: movedSales } }, { $set: { invoiceId: id } });
  res.locals.audit = { entityId: i.id, previous: { invoiceNo: i.invoiceNo, totalPaise: i.totalPaise, lines: i.lines.length }, next: { split: i.invoiceNo, into: no, kept: kept.totalPaise, moved: made.totalPaise, rows: moving.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)}`) }, ...(reason ? { reason } : {}) };
  res.status(201).json({ kept: await invoiceView(kept), made: await invoiceView(made) });
};
// PUT /veg/invoices/:id { lines: [{ lineId, rate, discount? }], discount?, charges?, note?, reason }: changes the rates, discounts, charges and note of a posted invoice
// and, with qty / itemId on a line, its kg or vegetable (the stock, the arrival it was billed from and the farmer's Patti follow). An approver may; so may the one whose edit request an approver allowed (once). The total may not fall
// below what was already received and credited. The old figures are kept in the activity log. customerId: the bill goes to ANOTHER customer (the wrong buyer was billed): their credit limit is
// checked, the trays, the arrival lines and the Sales entry lines billed follow; not while money was received or goods returned on the bill (reverse that first).
exports.editInvoice = async (req, res) => {
  const i = await VegInvoice.findOne({ id: String(req.params.id) }).lean() || fail('No such invoice', 404), b = req.body || {}, by = req.user.username, reason = editReasonOf(b.reason);
  if (i.status !== 'posted') fail('A cancelled invoice cannot be edited', 409);
  if (!req.fromArrival) await require('../services/pastDate').assertBillDay(req.user, i.date);   // after the bill's day and the next: the Super Admin, or with their approval (an Arrival correction changes its own bill)
  let grant = null;
  if (!has(req, 'vegapprove') && !require('../services/pastDate').superFor(req.user, 'veg') && !require('../services/vegInput').dayEdit(req, i.date)) {   // the Vegetable Head too
    grant = await VegChangeRequest.findOne({ kind: 'invoice', targetId: i.id, action: 'edit', status: 'approved', by }).lean();
    if (!grant) fail('Ask an approver to allow the edit first (Request edit)', 403);
  }
  await S.assertDayOpen(i.date, req.user);
  // date: the bill moves to another day (a wrong bill date). Its stock, trays and Retail lines move with it; not while money was received or goods returned on it.
  const newDate = b.date && String(b.date).trim() !== i.date ? dateOf(b.date, 'The bill date') : '', billDate = newDate || i.date;
  if (newDate) {
    await require('../services/pastDate').assertBillDay(req.user, newDate);
    await S.assertDayOpen(newDate, req.user);
    if ((i.saleLineIds || []).length && i.note !== 'Retail bill') fail('This bill is made from the Sales entry of its day: change the date there', 409);
    const arr = (i.arrivalLines || []).length ? await VegArrival.find({ id: { $in: i.arrivalLines.map(r => r.arrivalId) } }).select('no date').lean() : [], late = arr.find(a => a.date > newDate);
    if (late) fail(`Arrival ${late.no} came on ${late.date}: the bill cannot be dated before it`, 409);
  }
  const settings = await S.vegSettings(), srcs = new Map((Array.isArray(b.lines) ? b.lines : []).map(l => [String(l.lineId || ''), l]));
  // A line's kg or vegetable may change too (the stock, its arrival and the farmer's Patti follow: services/vegInvoiceEdit).
  // Rows taken off the bill (their stock comes back, their arrival line may be billed again, the farmer's Patti follows).
  const removeIds = new Set((Array.isArray(b.remove) ? b.remove : []).map(String));
  for (const id of removeIds) if (!i.lines.some(l => l.lineId === id)) fail('No such row on this bill', 404);
  const edits = [], itemsNew = new Map((await VegItem.find({ id: { $in: [...srcs.values()].map(x => String(x.itemId || '')).filter(Boolean) } }).lean()).map(x => [x.id, x]));
  i.lines.forEach((l, k) => {
    if (removeIds.has(l.lineId)) { edits.push({ line: l, remove: true, newQty: l.qtyMilli, newItemId: '' }); return; }
    const src = srcs.get(l.lineId); if (!src) return;
    const newQty = src.qty === undefined || src.qty === '' || src.qty === null ? l.qtyMilli : qty(src.qty, `the kg on line ${k + 1}`), newItemId = src.itemId && String(src.itemId) !== l.itemId ? String(src.itemId) : '';
    if (newItemId && !itemsNew.has(newItemId)) fail(`Line ${k + 1}: choose the vegetable from the list`, 400);
    if (newQty !== l.qtyMilli || newItemId) edits.push({ line: l, newQty, newItemId });
  });
  // A Retail line (sold from a farmer's arrival on a Retail bill, merged here): its kg changes or it is taken off the bill here, its arrival following; its vegetable stays.
  const RS = require('./vegDaySheetController'), saleOf = await RS.saleLinesOf(i), saleEdits = [];
  for (let k = edits.length - 1; k >= 0; k--) {
    const e = edits[k], d = saleOf.get(e.line.lineId);
    if (!d) continue;
    if (d.pattiId) fail(`${e.line.itemName} is in a farmer's Patti: cancel that Patti first`, 409);
    if (e.newItemId) fail(`${e.line.itemName} was sold from a farmer's arrival: its vegetable is not changed. Remove the row and add the right vegetable.`, 409);
    if (!e.remove && (d.loadId || d.byBox)) fail(`${e.line.itemName} was sold from a load by the box: remove the row and add it again to change it`, 409);
    saleEdits.push({ sale: d, remove: !!e.remove, newQty: e.newQty, lineId: e.line.lineId }); edits.splice(k, 1);
  }
  // An Order line (no stock, no farmer) changes on the bill alone. A Credit bill's lines (the day's Sales entry) are still changed on the Sales entry.
  const creditBill = (i.saleLineIds || []).length && i.note !== 'Retail bill', freeEdits = [];
  for (let k = edits.length - 1; k >= 0; k--) if (!edits[k].line.parts.length && !creditBill) { freeEdits.push(edits[k]); edits.splice(k, 1); }
  const editOf = new Map([...edits.map(e => [e.line.lineId, e]), ...freeEdits.map(e => [e.line.lineId, e]), ...saleEdits.filter(x => !x.remove).map(x => [x.lineId, { newQty: x.newQty }])]);
  const pre = i.lines.filter(l => !removeIds.has(l.lineId)).map((l, k) => {
    const src = srcs.get(l.lineId), e = editOf.get(l.lineId), it = e && e.newItemId ? itemsNew.get(e.newItemId) : null;
    return { ...l, ...(src ? rated(src, k) : {}), ...(e ? { qtyMilli: e.newQty } : {}), ...(it ? { itemId: it.id, itemName: it.name + (it.variety ? ' · ' + it.variety : ''), grade: '' } : {}) };
  });
  const newLess = b.discount !== undefined && String(b.discount).trim() !== '' ? money(b.discount, 'the less amount', { zero: true }) : i.discountPaise || 0;
  await require('../services/pastDate').assertPastPrice(req.user, i.date, i.lines, pre, { oldLess: i.discountPaise || 0, newLess, fromArrival: !!req.fromArrival });   // an earlier day's price and less: the Super Admin and the Vegetable Head; others through the Arrival
  // More vegetables added to the bill: { itemId, qty, rate, discount? } each; their stock is taken when the bill is saved (FIFO), they are in no arrival and in no Patti (the farmer's next Patti pays them).
  const adds = (Array.isArray(b.add) ? b.add : []).filter(x => x && (x.itemId || x.qty || x.rate)), addIds = adds.map(() => lineIdOf());
  const addItems = new Map((await VegItem.find({ id: { $in: adds.map(x => String(x.itemId || '')) } }).lean()).map(x => [x.id, x]));
  adds.forEach((x, k) => {
    const it = addItems.get(String(x.itemId || '')) || fail(`Added line ${k + 1}: choose the vegetable`, 400);
    if (x.rate === undefined || x.rate === null || String(x.rate).trim() === '') fail(`Added line ${k + 1}: enter the rate`, 400);
    pre.push({ lineId: addIds[k], itemId: it.id, itemName: it.name + (it.variety ? ' · ' + it.variety : ''), grade: '', parts: [], qtyMilli: qty(x.qty, `the kg of added line ${k + 1}`), ...rated(x, edits.length + i.lines.length + k) });
  });
  if (!pre.length) fail('A bill needs at least one row. Cancel the bill instead.', 409);
  for (const l of pre) { const d = saleOf.get(l.lineId); if (d && d.pattiId && l.ratePaise !== d.ratePaise) fail(`${l.itemName} is in a farmer's Patti: cancel that Patti first to change its rate`, 409); }
  const { f, charges } = figuresFor(pre, { discount: b.discount !== undefined ? b.discount : i.discountPaise / 100, charges: b.charges !== undefined ? b.charges : i.charges.map(c => ({ label: c.label, amount: c.amountPaise / 100 })) }, { ...settings, taxEnabled: !!i.taxBp, taxRatePct: String(i.taxBp / 100), taxLabel: i.taxLabel || settings.taxLabel });
  const [pays, rets] = await Promise.all([VegPayment.find({ invoiceId: i.id, status: 'posted' }).select('amountPaise').lean(), VegReturn.find({ invoiceId: i.id, status: 'posted' }).select('amountPaise').lean()]);
  const taken = pays.reduce((s, p) => s + p.amountPaise, 0) + rets.reduce((s, r) => s + r.amountPaise, 0);
  // A CASH BILL is paid in full when it is made, so a correction of its kg, price or less (from the bill or from its arrival) is not refused for the money on it: the
  // money received follows the new total (resettleCashBill below). Not when goods were returned on it, nor when it moves to a named customer (that keeps its rule).
  const wasCash = !rets.length && ((await VegParty.findOne({ id: i.customerId }).select('shopNo').lean()) || {}).shopNo === 'CASH';
  if (f.totalPaise < taken && !(wasCash && !b.customerId && !b.cashBill)) fail(`The new total is less than the ${taken / 100} already received or credited on this invoice: reverse that first`, 409);
  // Another buyer: the bill moves whole to that customer. cashBill: it becomes a CASH BILL (no customer name), paid in full now (payMode: cash, UPI or bank).
  const cashBill = !!b.cashBill, cashParty = cashBill ? await require('./vegDaySheetController').cashCustomer(req) : null;
  if (cashBill && cashParty.id === i.customerId) fail('This bill is already a CASH BILL', 409);
  const payMode = ['cash', 'upi', 'bank', 'other'].includes(b.payMode) ? b.payMode : 'cash';
  const toId = cashBill ? cashParty.id : String(b.customerId || '').trim(), newCust = toId && toId !== i.customerId ? (cashBill ? cashParty : await customer404(toId)) : null;
  if (newDate && taken > 0 && !req.withArrivalDate) fail('Money was received or goods returned on this bill: reverse that first, then change the bill date, or correct the date from its arrival (Correct…), which moves the money received with it', 409);   // withArrivalDate: the Arrival's date correction, which checks and moves the money itself
  if (newCust && taken > 0) fail('Money was received or goods returned on this bill for the old customer: reverse that first, then change the buyer', 409);
  const overLimit = cashBill ? null : newCust ? await assertCredit(req, newCust, f.totalPaise)   // the new customer takes the whole bill: their credit limit, as for a new bill
    : f.totalPaise > i.totalPaise ? await assertCredit(req, await customer404(i.customerId), f.totalPaise - i.totalPaise) : null;   // a bigger bill: the credit limit, as for a new one
  const newOpening = newCust ? (await A.balanceOf(newCust)).duePaise || 0 : 0;   // what the new customer owed before this bill (the old balance printed on it)   // a bigger bill: the credit limit, as for a new one
  const doc = invoiceDoc(f, charges, { ...settings, taxLabel: i.taxLabel });
  const at = new Date().toISOString();
  const save = async (newParts, extra = {}) => {
    let takenAdds = [];
    const partsOf = new Map(newParts || []);
    if (adds.length) {   // the stock of the added vegetables goes out now (after any change of kg above), undone if the bill cannot be saved
      const planned = await planLines(adds.map(x => ({ itemId: x.itemId, qty: x.qty })), settings, true);   // a vegetable added to a bill by an approver can be sold with no stock (the stock goes below zero, written on the movement)
      try {
        for (const [k, l] of planned.entries()) {
          const got = await S.takeAll(l.parts, { type: 'sale', date: billDate, ref: { kind: 'invoice', id: i.id, no: i.invoiceNo }, by, override: true, reason: `Added to bill ${i.invoiceNo} (no stock needed): ${reason}`.slice(0, 200) });
          takenAdds.push(...got); partsOf.set(addIds[k], got.map(g => ({ ...g, pattiId: '' })));
        }
      } catch (e) { for (const t of takenAdds) await S.reverseMove(t.moveId, { reason: 'Bill edit not saved', by }); throw e; }
    }
    try {
      const lines = doc.lines.map(l => ({ ...l, ...(partsOf.has(l.lineId) ? { parts: partsOf.get(l.lineId) } : {}) }));
      const got = await VegInvoice.findOneAndUpdate({ id: i.id, status: 'posted', totalPaise: i.totalPaise }, { $set: { ...doc, lines, ...(newDate ? { date: newDate } : {}), note: b.note !== undefined ? text(b.note, 200) : i.note, editedBy: by, editedAt: at, ...(newCust ? { customerId: newCust.id, openingPaise: newOpening } : {}), ...((extra.freed || []).length ? { arrivalLines: (i.arrivalLines || []).filter(r => !extra.freed.some(f => f.arrivalId === r.arrivalId && f.lineId === r.lineId)) } : {}) } }, { new: true }).lean();
      if (!got) fail('This invoice was changed a moment ago. Open it again.', 409);
      return got;
    } catch (e) { for (const t of takenAdds) await S.reverseMove(t.moveId, { reason: 'Bill edit not saved', by }); throw e; }
  };
  let done, moved = null;
  const undoSales = saleEdits.length ? await RS.changeSaleLines(saleEdits, { date: i.date, ref: { kind: 'invoice', id: i.id, no: i.invoiceNo }, by, reason }) : null;
  try {
    if (edits.length) { moved = await require('../services/vegInvoiceEdit').run(i, edits, { settings, override: S.overrideOf(req, settings), by, reason, commit: save }); done = moved.done; }
    else done = await save(null);
  } catch (e) { if (undoSales) await undoSales(); throw e; }
  // A billed line's rate changed while its sale is in a farmer's Patti: that Patti's sale value and day's average follow (its Patti rate and amount stay).
  { const FP = require('./vegFarmerPattiController');
    for (const nl of done.lines) {
      const ol = i.lines.find(x => x.lineId === nl.lineId); if (!ol || ol.ratePaise === nl.ratePaise) continue;
      const byPatti = new Map(); for (const pt of nl.parts || []) if (pt.pattiId && !String(pt.pattiId).startsWith('claim')) byPatti.set(pt.pattiId, (byPatti.get(pt.pattiId) || 0) + (pt.qtyMilli || 0));
      for (const [pid, q] of byPatti) await FP.adjustSaleRate(pid, { itemId: nl.itemId, itemName: nl.itemName, qtyMilli: q, fromPaise: ol.ratePaise, toPaise: nl.ratePaise, why: `Bill ${i.invoiceNo} rate ${(ol.ratePaise / 100).toFixed(2)} → ${(nl.ratePaise / 100).toFixed(2)}: ${reason}` }, { by });
    } }
  // The Retail lines follow the bill: their rate (for the farmer's Patti), and those taken off leave it.
  for (const l of done.lines) { const d = saleOf.get(l.lineId); if (d && (d.ratePaise !== l.ratePaise)) await VegDaySale.updateOne({ id: d.id }, { $set: { ratePaise: l.ratePaise, amountPaise: V.lineAmount(saleEdits.find(x => x.sale.id === d.id && !x.remove)?.newQty || d.qtyMilli, l.ratePaise) } }); }
  const gone = saleEdits.filter(x => x.remove).map(x => x.sale.id);
  if (gone.length) done = await VegInvoice.findOneAndUpdate({ id: i.id }, { $pull: { saleLineIds: { $in: gone } } }, { new: true }).lean();
  if (newCust) {   // everything that named the old buyer follows: the trays sent with the bill, the arrival lines billed on it and the Sales entry lines in it
    await VegTrayMove.updateMany({ 'ref.id': i.id, partyId: i.customerId, status: 'posted' }, { $set: { partyId: newCust.id } });
    for (const r of i.arrivalLines || []) await VegArrival.updateOne({ id: r.arrivalId }, { $set: { 'lines.$[l].customerId': newCust.id, 'lines.$[l].shopNo': newCust.shopNo || '' } }, { arrayFilters: [{ 'l.lineId': r.lineId }] });
    await VegDaySale.updateMany({ invoiceId: i.id }, { $set: { customerId: newCust.id } });
    await VegDistribution.updateMany({ invoiceId: i.id }, { $set: { customerId: newCust.id } });   // a bill made from a distribution: the distribution is the new customer's too
  }
  if (newDate) {   // what was dated by the bill moves with it: its stock movements, trays and Retail lines
    await VegMove.updateMany({ 'ref.kind': 'invoice', 'ref.id': i.id }, { $set: { date: newDate } });
    await VegTrayMove.updateMany({ 'ref.id': i.id }, { $set: { date: newDate } });
    await VegDaySale.updateMany({ invoiceId: i.id }, { $set: { date: newDate } });
  }
  // A CASH BILL corrected: its money received follows the new total (still paid in full).
  if (wasCash && !newCust && !cashBill && done.totalPaise !== taken) await resettleCashBill(done, { by, reason });
  // A CASH BILL is paid in full now, on the bill's date.
  if (cashBill && done.totalPaise > 0) await receive({ customer: cashParty, invoice: done, amountPaise: done.totalPaise, mode: payMode, reference: '', date: billDate, note: `CASH BILL (was ${(await VegParty.findOne({ id: i.customerId }).select('name').lean() || {}).name || 'credit'}): ${reason}`.slice(0, 200), by });
  if (grant) await VegChangeRequest.updateOne({ id: grant.id, status: 'approved' }, { $set: { status: 'done' } });
  res.locals.audit = { entityId: i.id, previous: { totalPaise: i.totalPaise, rates: i.lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)} kg @ ${l.ratePaise}`), discountPaise: i.discountPaise }, next: { invoiceNo: i.invoiceNo, totalPaise: done.totalPaise, rates: done.lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)} kg @ ${l.ratePaise}`), discountPaise: done.discountPaise }, reason };
  if (newCust) { const was = await VegParty.findOne({ id: i.customerId }).select('name shopNo').lean(); res.locals.audit.previous.buyer = was ? `${was.shopNo ? was.shopNo + ' · ' : ''}${was.name}` : ''; res.locals.audit.next.buyer = `${newCust.shopNo ? newCust.shopNo + ' · ' : ''}${newCust.name}`; }
  if (overLimit) res.locals.audit.next = { ...res.locals.audit.next, overCreditLimit: overLimit };
  if (newDate) { res.locals.audit.previous.date = i.date; res.locals.audit.next.date = newDate; }
  if (cashBill) res.locals.audit.next = { ...res.locals.audit.next, cashBill: true, paidPaise: done.totalPaise, payMode };
  res.json({ ...(await invoiceView(done)), ...(moved ? { changes: moved.words, pattisChanged: moved.pattis } : {}), ...(adds.length ? { added: adds.length } : {}) });
};

// POST /veg/invoices/:id/date { date, reason }: the Super Admin corrects the date of any bill, of any earlier day (Retail, Order, from the Sales entry, paid or not).
// What the bill dated moves with it: its stock movements, trays and Sales entry / Retail lines, and the money received with the bill on its own day.
// Money received on a later day keeps its date, and goods returned too: the bill may not move after them.
exports.changeInvoiceDate = async (req, res) => {
  const i = await VegInvoice.findOne({ id: String(req.params.id) }).lean() || fail('No such invoice', 404), b = req.body || {}, by = req.user.username, reason = reasonOf(b.reason);
  if (i.status !== 'posted') fail('A cancelled invoice cannot be changed', 409);
  const date = dateOf(b.date, 'The bill date');
  if (date === i.date) fail('The bill is already of this date', 400);
  const arr = (i.arrivalLines || []).length ? await VegArrival.find({ id: { $in: i.arrivalLines.map(r => r.arrivalId) } }).select('no date').lean() : [], early = arr.find(a => a.date > date);
  if (early) fail(`Arrival ${early.no} came on ${early.date}: the bill cannot be dated before it`, 409);
  const [pays, rets] = await Promise.all([VegPayment.find({ invoiceId: i.id, status: 'posted' }).select('id no date').lean(), VegReturn.find({ invoiceId: i.id, status: 'posted' }).select('no date').lean()]);
  const sameDay = pays.filter(p => p.date === i.date), later = pays.find(p => p.date !== i.date && p.date < date), ret = rets.find(r => r.date < date);
  if (later) fail(`Money ${later.no} was received on ${later.date}: the bill cannot be dated after it (reverse it first)`, 409);
  if (ret) fail(`Goods return ${ret.no} is of ${ret.date}: the bill cannot be dated after it`, 409);
  const done = await VegInvoice.findOneAndUpdate({ id: i.id, status: 'posted', date: i.date }, { $set: { date, editedBy: by, editedAt: new Date().toISOString() } }, { new: true }).lean();
  if (!done) fail('This invoice was changed a moment ago. Open it again.', 409);
  await VegMove.updateMany({ 'ref.kind': 'invoice', 'ref.id': i.id }, { $set: { date } });
  await VegTrayMove.updateMany({ 'ref.id': i.id }, { $set: { date } });
  await VegDaySale.updateMany({ invoiceId: i.id }, { $set: { date } });
  if (sameDay.length) await VegPayment.updateMany({ id: { $in: sameDay.map(p => p.id) } }, { $set: { date } });
  res.locals.audit = { entityId: i.id, previous: { invoiceNo: i.invoiceNo, date: i.date }, next: { invoiceNo: i.invoiceNo, date, receiptsMoved: sameDay.map(p => p.no) }, reason };
  res.json(await invoiceView(done));
};

exports.cancelInvoice = async (req, res) => {
  const i = await VegInvoice.findOne({ id: String(req.params.id) }).lean() || fail('No such invoice', 404), reason = reasonOf(req.body.reason);
  if (i.status !== 'posted') fail('This invoice is already cancelled', 409);
  if (!mayUndo(req, i)) fail('Only an approver can cancel this invoice (made by someone else, or on another day)', 403);
  await require('../services/pastDate').assertBillDay(req.user, i.date);   // deleted, like changed, on its own day and the next only
  const done = await cancelCore(req, i, reason);
  res.locals.audit = { previous: { status: 'posted', totalPaise: i.totalPaise }, next: { status: 'cancelled' }, reason };
  res.json(await invoiceView(done));
};

// ---------------- Returns

async function returnView(r) {
  const p = await VegParty.findOne({ id: r.partyId }).select('id name shopNo partyNo kind').lean();
  const [inv, patti] = await Promise.all([r.invoiceId ? VegInvoice.findOne({ id: r.invoiceId }).select('id invoiceNo').lean() : null, r.pattiId ? VegPatti.findOne({ id: r.pattiId }).select('id pattiNo').lean() : null]);
  return { ...strip(r), party: p && strip(p), invoice: inv && strip(inv), patti: patti && strip(patti), lines: r.lines.map(l => ({ ...l, qty: V.qtyText(l.qtyMilli) })), pendingInspection: r.kind === 'customer' && r.status === 'posted' ? r.lines.filter(l => !l.inspected).length : 0 };
}

// POST /veg/returns { kind: customer|vendor, partyId, invoiceId? | pattiId?, date?, lines: [{ itemId?, batchId?, qty, rate? }], reason, trays? }
// Customer: credited at the rate billed (default: the invoice line's rate) and waiting for inspection before any stock goes back.
// Vendor: the weight leaves its batch now and is taken off what we owe the vendor (default rate: the Patti line's).
exports.createReturn = async (req, res) => {
  const b = req.body, kind = ['customer', 'vendor'].includes(b.kind) ? b.kind : fail('Choose a customer return or a vendor return');
  if (!has(req, 'veg', kind === 'customer' ? 'vegsell' : 'vegpurchase')) fail(kind === 'customer' ? 'Customer returns need the Vegetables selling permission' : 'Vendor returns need the Vegetables purchase permission', 403);
  const party = await VegParty.findOne({ id: String(b.partyId || '') }).lean();
  if (!party || party.kind !== (kind === 'customer' ? 'customer' : 'supplier')) fail(kind === 'customer' ? 'Choose the customer' : 'Choose the vendor');
  const date = dateOf(b.date, 'The return date'), reason = text(b.reason, 200), by = req.user.username, raw = Array.isArray(b.lines) ? b.lines.slice(0, 60) : [];
  if (!raw.length) fail('Add what came back');
  if (reason.length < 3) fail('Say why it came back');
  await S.assertDayOpen(date, req.user);
  const { no } = await S.nextVegNo('return'), id = S.newId('vr'), ref = { kind: 'return', id, no };
  let lines = [], invoice = null, patti = null;
  if (kind === 'customer') {
    if (b.invoiceId) {
      invoice = await VegInvoice.findOne({ id: String(b.invoiceId) }).lean();
      if (!invoice || invoice.customerId !== party.id || invoice.status !== 'posted') fail('That is not a posted invoice of this customer');
    }
    const earlier = invoice ? await VegReturn.find({ invoiceId: invoice.id, status: 'posted' }).lean() : [];
    for (const [i, l] of raw.entries()) {
      const q = qty(l.qty, `the quantity on line ${i + 1}`);
      if (invoice) {
        const il = invoice.lines.find(x => x.lineId === l.invoiceLineId) || invoice.lines.find(x => x.itemId === l.itemId) || fail(`Line ${i + 1}: choose a vegetable from the invoice`);
        const back = earlier.flatMap(r => r.lines).filter(x => x.lineId === il.lineId || x.invoiceLineId === il.lineId || (x.itemId === il.itemId && !x.invoiceLineId)).reduce((s, x) => s + x.qtyMilli, 0);
        if (q > il.qtyMilli - back) fail(`${il.itemName}: only ${V.qtyText(il.qtyMilli - back)} kg of this invoice can still come back`);
        const rate = l.rate !== undefined && l.rate !== '' ? money(l.rate, 'the credit rate', { zero: true }) : Math.floor(il.netPaise * 1000 / il.qtyMilli);
        const part = il.parts[il.parts.length - 1] || {};
        lines.push({ lineId: lineIdOf(), invoiceLineId: il.lineId, itemId: il.itemId, itemName: il.itemName, batchId: part.batchId || '', batchNo: part.batchNo || '', qtyMilli: q, ratePaise: rate, amountPaise: V.lineAmount(q, rate), boxes: count(l.boxes), bags: count(l.bags) });
      } else {
        const batch = l.batchId ? await VegBatch.findOne({ id: String(l.batchId) }).lean() : await VegBatch.findOne({ itemId: String(l.itemId || '') }).sort({ date: -1, seq: -1 }).lean();
        if (!batch) fail(`Line ${i + 1}: choose the vegetable (and batch)`);
        const rate = money(l.rate, `the credit rate on line ${i + 1}`, { zero: true });
        lines.push({ lineId: lineIdOf(), itemId: batch.itemId, itemName: batch.itemName, batchId: batch.id, batchNo: batch.batchNo, qtyMilli: q, ratePaise: rate, amountPaise: V.lineAmount(q, rate) });
      }
    }
  } else {
    if (b.pattiId) {
      patti = await VegPatti.findOne({ id: String(b.pattiId) }).lean();
      if (!patti || patti.vendorId !== party.id || patti.status !== 'confirmed') fail('That is not a confirmed Patti of this vendor');
    }
    for (const [i, l] of raw.entries()) {
      const batch = await VegBatch.findOne({ id: String(l.batchId || '') }).lean() || fail(`Line ${i + 1}: choose the batch going back`);
      if (patti && batch.pattiId !== patti.id) fail(`Line ${i + 1}: that batch is not from ${patti.pattiNo}`);
      const pl = batch.pattiId ? ((await VegPatti.findOne({ id: batch.pattiId }).select('lines').lean()) || { lines: [] }).lines.find(x => x.lineId === batch.lineId) : null;
      const q = qty(l.qty, `the quantity on line ${i + 1}`), rate = l.rate !== undefined && l.rate !== '' ? money(l.rate, 'the rate', { zero: true }) : (pl ? pl.ratePaise : 0);
      lines.push({ lineId: lineIdOf(), itemId: batch.itemId, itemName: batch.itemName, batchId: batch.id, batchNo: batch.batchNo, qtyMilli: q, ratePaise: rate, amountPaise: V.lineAmount(q, rate) });
    }
  }
  const taken = [];
  try {
    if (kind === 'vendor') for (const l of lines) { const t = await S.takeAll([{ batchId: l.batchId, qtyMilli: l.qtyMilli }], { type: 'vendor_return', date, ref, reason, by }); l.moveId = t[0].moveId; taken.push(...t); }
    const r = await VegReturn.create({ id, no, kind, date, partyId: party.id, invoiceId: invoice ? invoice.id : '', pattiId: patti ? patti.id : '', lines, amountPaise: lines.reduce((s, l) => s + l.amountPaise, 0), trays: count(b.trays), reason, by });
    if (r.trays) await S.postTray({ type: kind === 'customer' ? 'from_customer' : 'to_vendor', partyId: party.id, qty: r.trays, date, ref, note: 'With return ' + no, by });
    res.locals.audit = { entityId: id, next: { no, kind, party: party.name, amountPaise: r.amountPaise, lines: lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)}`) } };
    res.status(201).json(await returnView(r.toObject()));
  } catch (e) { for (const t of taken) await S.reverseMove(t.moveId, { reason: 'Return not saved', by }); throw e; }
};

// POST /veg/returns/:id/inspect { lines: [{ lineId, saleable, damaged, note? }] }: a customer return's goods are inspected: the saleable weight
// goes back into its batch; the damaged weight goes back and is written off (wastage, reason 'customer_return'), so its cost shows.
exports.inspectReturn = async (req, res) => {
  const r = await VegReturn.findOne({ id: String(req.params.id) }).lean() || fail('No such return', 404), by = req.user.username;
  if (r.kind !== 'customer' || r.status !== 'posted') fail('Only a posted customer return is inspected', 409);
  const given = new Map((Array.isArray(req.body.lines) ? req.body.lines : []).map(l => [l.lineId, l])), date = today(), ref = { kind: 'return', id: r.id, no: r.no };
  const lines = [...r.lines];
  for (const [i, l] of lines.entries()) {
    const x = given.get(l.lineId);
    if (!x || l.inspected) continue;
    const ok = qty(x.saleable, `saleable for ${l.itemName}`, { zero: true }), bad = qty(x.damaged, `damaged for ${l.itemName}`, { zero: true });
    if (ok + bad !== l.qtyMilli) fail(`${l.itemName}: saleable and damaged must add up to ${V.qtyText(l.qtyMilli)} kg`);
    if (!l.batchId) fail(`${l.itemName}: this bill line has no stock batch (sold on a Retail bill or the sales sheet), so it cannot go back into stock here`, 409, { code: 'return_no_batch' });
    const claimed = await VegReturn.findOneAndUpdate({ id: r.id, status: 'posted', lines: { $elemMatch: { lineId: l.lineId, inspected: false } } }, { $set: { 'lines.$.inspected': true } }).lean();
    if (!claimed) continue;
    // The goods go into a stock batch of the shop's own (the Invoices screen sells from it; its resale is the shop's). The farmer is paid for them on Patti
    // rate fixing: a return within two days of the bill is its own line there (the Patti weight and an adjusted rate, the row's second pair); a later one is
    // the company's loss (the farmer is paid as billed). The damaged kg is written off from it (the shop's loss).
    const from = await VegBatch.findOne({ id: l.batchId }).lean() || fail(`${l.itemName}: its stock batch is missing`, 409), item = await VegItem.findOne({ id: l.itemId }).lean() || { id: l.itemId, name: l.itemName };
    const batch = await S.newBatch({ item, grade: from.grade || 'A', date, source: 'customer_return', parentBatchId: from.id, location: from.location || 'Main', inMilli: l.qtyMilli, costPaise: l.ratePaise, moveType: 'return_in', ref, by });
    const move = (await VegMove.findOne({ batchId: batch.id }).sort({ _id: -1 }).lean()) || {};
    let wastageId = '';
    if (bad > 0) wastageId = (await writeOff({ batch, qtyMilli: bad, reason: 'customer_return', note: text(x.note, 150) || 'Damaged in return ' + r.no, date, source: ref, by })).id;
    lines[i] = { ...l, inspected: true, saleableMilli: ok, damagedMilli: bad, inspectedBy: by, inspectedAt: new Date().toISOString(), inspectionNote: text(x.note, 150), moveId: move.id || '', wastageId,
      toShop: true, fromBatchId: l.batchId, batchId: batch.id, batchNo: batch.batchNo };
    await VegReturn.updateOne({ id: r.id, 'lines.lineId': l.lineId }, { $set: { 'lines.$': lines[i] } });
  }
  res.locals.audit = { entityId: r.id, next: { no: r.no, inspected: [...given.keys()].length } };
  res.json(await returnView(await VegReturn.findOne({ id: r.id }).lean()));
};

// GET /veg/returns?from&to&kind&partyId
exports.listReturns = async (req, res) => {
  const { from, to } = rangeOf(req.query, 31), f = { $or: [{ date: { $gte: from, $lte: to } }, { kind: 'customer', status: 'posted', 'lines.inspected': false }] };
  if (req.query.kind) f.kind = String(req.query.kind);
  if (req.query.partyId) f.partyId = String(req.query.partyId);
  const list = await VegReturn.find(f).sort({ date: -1, _id: -1 }).limit(1000).lean();
  const names = new Map((await VegParty.find({ id: { $in: [...new Set(list.map(r => r.partyId))] } }).select('id name shopNo').lean()).map(p => [p.id, p]));
  res.json({ from, to, returns: list.map(r => ({ id: r.id, no: r.no, kind: r.kind, date: r.date, status: r.status, partyId: r.partyId, party: (names.get(r.partyId) || {}).name || '', amountPaise: r.amountPaise,
    items: r.lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)} kg`).join(', '), qtyMilli: r.lines.reduce((s, l) => s + l.qtyMilli, 0), pendingInspection: r.kind === 'customer' && r.status === 'posted' ? r.lines.filter(l => !l.inspected).length : 0, reason: r.reason })) });
};
exports.getReturn = async (req, res) => res.json(await returnView(await VegReturn.findOne({ id: String(req.params.id) }).lean() || fail('No such return', 404)));

// POST /veg/returns/:id/cancel { reason }: an approver undoes a wrong return: its stock movements and write-offs are reversed, and its
// credit (or debit) stops counting.
exports.cancelReturn = async (req, res) => {
  const r = await VegReturn.findOne({ id: String(req.params.id) }).lean() || fail('No such return', 404), reason = reasonOf(req.body.reason), by = req.user.username;
  if (r.status !== 'posted') fail('Already cancelled', 409);
  // Goods that went back into stock must still be there to be taken out again.
  for (const l of r.lines.filter(l => r.kind === 'customer' && l.moveId)) {
    const b = await VegBatch.findOne({ id: l.batchId }).lean();
    if (!b || b.availableMilli < l.saleableMilli) fail(`${l.itemName}: the returned stock has been sold or moved since. Undo that first.`, 409);
  }
  const done = await VegReturn.findOneAndUpdate({ id: r.id, status: 'posted' }, { $set: { status: 'cancelled', cancelReason: reason, cancelledBy: by } }, { new: true }).lean();
  if (!done) fail('Already cancelled', 409);
  for (const l of done.lines) {
    if (l.wastageId) {
      const w = await VegWastage.findOneAndUpdate({ id: l.wastageId, status: 'posted' }, { $set: { status: 'reversed', reversedAt: today(), reverseReason: 'Return cancelled', reversedBy: by } }).lean();
      if (w) await S.reverseMove(w.moveId, { reason: 'Return cancelled: ' + reason, by });
    }
    if (l.moveId) await S.reverseMove(l.moveId, { reason: 'Return cancelled: ' + reason, by, override: true });
  }
  await S.reverseTraysOf(r.id, { reason: 'Return cancelled: ' + reason, by });
  res.locals.audit = { previous: { status: 'posted', amountPaise: r.amountPaise }, next: { status: 'cancelled' }, reason };
  res.json(await returnView(done));
};

Object.assign(exports, { makeDistribution, distributionView, customer404 });

// Used by the load / sales-entry screens.
exports.makeInvoice = makeInvoice; exports.receive = receive; exports.customer404 = customer404; exports.invoiceView = invoiceView;
