// Vegetables wholesale: arrival entry at the counter. The counter enters each arrival once: the farmer (vendor) and, per vegetable, the kg, the price
// per kg, the buyer (customer) and their shop number, trays, returns, the quality, the returned or rejected vegetable kg and a remark. The same record
// is then approved, billed and settled in a Patti by the admin (later phases), so nothing is typed twice.
//   draft: saved, still being entered; it can be changed or discarded.  submitted: complete and locked for the counter; only an approver changes it
//   from here (with a reason). Neither holds stock: such an entry is a load with status 'pending', which every load screen, the closing of loads and
//   the farmer's Patti leave alone.
//   approved: an approver approves a submitted arrival once. In that one step it becomes an open load and each line's kg less its rejected kg becomes
//   stock (a batch owned by the farmer, held for billing this arrival). Rejected kg never becomes stock here. Until the stock is touched an approver may
//   undo the approval (with a reason): the stock is taken back and the arrival is submitted again.
//   Corrections: the counter asks (with a reason); an approver corrects a submitted or approved arrival (with a reason; on an approved one only what
//   leaves the stock as it is) or dismisses the request. Every step is kept on the arrival (history) and in the activity log.
//   billed: each approved line is billed once to its buyer, from its own batch, on the invoice of that buyer (the Sales entry's invoices). A line is
//   claimed in one atomic step before its invoice is made, so it is never billed twice; cancelling the invoice frees it again. When every line is
//   billed (or, all rejected, decided not billed) the arrival is billed.
const { VegArrival, VegParty, VegItem, VegBatch, VegMove, VegInvoice, VegPayment, VegPatti, VegDaySale, VegLoadInvoice, VegWastage, VegReturn } = require('../models');
const Acc = require('../services/vegAccounts');
const S = require('../services/vegStore');
const { assertCredit } = require('../services/vegCredit');
const { healPaidPatti } = require('../services/vegPaidPatti');
const LS = require('../services/vegLoadStock');
// Selling from load stock (settings.loadStock): every line names the load line it came from; any line that names one is checked and counted (see vegLoadStock).
// The Super Admin (and the head of Vegetables) may save a line without choosing its load: a correction of an earlier day, whose load line is gone or already used up.
// on: the arrival's date when the lines are submitted (a draft is checked in full only when it is submitted).
const loadPlan = async (vendorId, lines, user, on = '') => LS.plan(vendorId, lines, { required: !!(await S.vegSettings()).loadStock && !require('../services/pastDate').superFor(user, 'veg'), on });
const live = a => (a && a.status !== 'cancelled' ? a.lines : []);
// An arrival may be dated tomorrow (not later) only when tomorrow's load invoice is written (tomorrow's load entered the evening before).
const arrivalDate = async (v, what = 'The date') => {
  const d = dateOf(v, what, { ahead: 1 });
  if (d > today() && !(await VegLoadInvoice.exists({ status: 'posted', date: d }))) fail(`${what} can be tomorrow only when tomorrow's load invoice is written`, 400);
  return d;
};   // what an arrival has taken from load stock (nothing once discarded)
const V = require('../services/vegBook');
const { text, strip, qty, count, money, dateOf, lineIdOf, rangeOf, has } = require('../services/vegInput');
const { nowTime, today, isHM, addDays } = require('../utils/dates');
const { TZ_NAME } = require('../config/env');
const dmy = d => String(d || '').split('-').reverse().join('-');
const { fail } = require('../utils/http');

const QUALITY = ['good', 'average', 'poor', 'rejected'];
const STATUSES = ['draft', 'submitted', 'approved', 'billed'];
const blank = v => v == null || (typeof v === 'number' && !Number.isFinite(v)) || String(v).trim() === '';   // empty, spaces or no number: nothing typed (a rejected kg left empty is 0)

// The lines sent from the form, checked. full: a submission, so every line needs its price, buyer and quality; a draft needs only the vegetable and kg.
// canPrice: whoever may set prices (the admin, purchase); the counter never does, so its lines keep what they have. Nobody needs a price to enter or submit an
// arrival: receiving and delivering is one step, the price is the admin's next step, and approval refuses a vegetable at no price.
// Trays returned on a line (the Returns box): taken off its trays, so never more than its trays.
// The trays the buyer brought back with this line: any number (they may be trays from earlier days; boxes are not trays, so they are not limited by the boxes).
function trayReturns(l, i) {
  return count(l.returns, `the trays returned on line ${i + 1}`);
}
async function readLines(raw, full, { canPrice = true, old = [], needPrice = false } = {}) {   // needPrice: a price is required (an approved arrival keeps every vegetable priced); otherwise it is the admin's step before approval
  const oldRate = new Map(old.map(l => [l.lineId, l.ratePaise || 0]));
  if (!Array.isArray(raw) || !raw.length) fail('Add at least one vegetable');
  if (raw.length > 300) fail('At most 300 vegetables in one arrival');
  const [items, buyers] = await Promise.all([VegItem.find({ id: { $in: raw.map(l => String(l && l.itemId || '')) } }).lean(),
    VegParty.find({ id: { $in: raw.map(l => String(l && l.customerId || '')).filter(Boolean) }, kind: 'customer' }).lean()]);
  const im = new Map(items.map(i => [i.id, i])), bm = new Map(buyers.map(c => [c.id, c]));
  return raw.map((l, i) => {
    const n = `Line ${i + 1}`;
    const item = im.get(String(l.itemId || '')) || fail(`${n}: choose the vegetable`);
    const q = qty(l.qty, `the kg on line ${i + 1}`);
    if (!(q > 0)) fail(`${n}: enter the kg`);
    const ratePaise = !canPrice ? oldRate.get(String(l.lineId || '')) || 0 : blank(l.rate) ? 0 : money(l.rate, `the price per kg on line ${i + 1}`, { zero: true });
    const buyer = l.customerId ? bm.get(String(l.customerId)) || fail(`${n}: choose the buyer from the customers`) : null;
    const quality = blank(l.quality) ? '' : QUALITY.includes(String(l.quality)) ? String(l.quality) : fail(`${n}: quality is Good, Average, Poor or Rejected`);
    let rejectedMilli = blank(l.rejected) ? 0 : qty(l.rejected, `the rejected kg on line ${i + 1}`, { zero: true });
    if (quality === 'rejected' && blank(l.rejected)) rejectedMilli = q;   // all of it, unless a part is given
    if (rejectedMilli > q) fail(`${n}: the rejected kg is more than the kg`);
    if (full) {
      if (needPrice && !(ratePaise > 0)) fail(`${n}: enter the price per kg`);
      // The buyer may be left out: the line goes into stock (sold on a Retail bill, billed to a shop chosen at Billing, or bought on the farmer's Patti).
      if (buyer && !buyer.active) fail(`${n}: ${buyer.name} is inactive`);
      if (!quality) fail(`${n}: choose the quality`);
    }
    return { lineId: l.lineId && String(l.lineId).length < 40 ? String(l.lineId) : lineIdOf(), itemId: item.id, itemName: item.name + (item.variety ? ' · ' + item.variety : ''), grade: 'A',
      bags: count(l.bags, `bags on line ${i + 1}`), bagWeightMilli: 0, qtyMilli: q, cashPayMode: PAY_MODES.includes(l.cashPayMode) ? l.cashPayMode : '',   // paid now, how (with or without a buyer);   // bags: entered at the counter beside the boxes (trays)
      batchId: '', ratePaise, customerId: buyer ? buyer.id : '', shopNo: buyer && buyer.shopNo ? buyer.shopNo : text(l.shopNo, 20).toUpperCase(),
      perBoxMilli: blank(l.perBox) ? 0 : qty(l.perBox, `the kg per box on line ${i + 1}`, { zero: true }),
      trays: count(l.trays, `trays on line ${i + 1}`), traysIssued: count(l.traysIssued, `trays issued on line ${i + 1}`), returnsCount: trayReturns(l, i), rejectedMilli, quality, remarks: text(l.remarks, 200),
      loadId: text(l.loadId, 40), loadLineId: text(l.loadLineId, 40), loadUnit: l.loadUnit === 'loose' ? 'loose' : '', loadCount: 0 };   // 'loose': kg from opened bags; otherwise the load line's own unit
  });
}
// What a correction changed, line by line, in words for the history and the activity log.
const kgT = m => V.qtyText(m || 0) + ' kg', rs = p => '₹' + ((p || 0) / 100).toFixed(2);
function changesOf(a, next, names) {
  const nm = id => { const p = names.get(id); return p ? (p.shopNo ? p.shopNo + ' · ' : '') + p.name : (id || '–'); }, out = [];
  if (next.date && next.date !== a.date) out.push(`Arrival date: ${dmy(a.date)} → ${dmy(next.date)}`);
  if (next.vendorId !== a.vendorId) out.push(`Vendor: ${nm(a.vendorId)} → ${nm(next.vendorId)}`);
  if ((next.note || '') !== (a.note || '')) out.push(`Remarks: "${a.note || ''}" → "${next.note || ''}"`);
  const before = new Map(a.lines.map(l => [l.lineId, l])), after = new Set(next.lines.map(l => l.lineId));
  for (const l of next.lines) {
    const o = before.get(l.lineId);
    if (!o) { out.push(`Added ${l.itemName} ${kgT(l.qtyMilli)} @ ${rs(l.ratePaise)} → ${nm(l.customerId)}`); continue; }
    const w = l.itemName + ': ', f = [];
    if (o.itemId !== l.itemId) f.push(`vegetable ${o.itemName} → ${l.itemName}`);
    if (o.qtyMilli !== l.qtyMilli) f.push(`kg ${kgT(o.qtyMilli)} → ${kgT(l.qtyMilli)}`);
    if ((o.ratePaise || 0) !== l.ratePaise) f.push(`price ${rs(o.ratePaise)} → ${rs(l.ratePaise)}`);
    if ((o.customerId || '') !== l.customerId) f.push(`buyer ${nm(o.customerId)} → ${nm(l.customerId)}`);
    if ((o.perBoxMilli || 0) !== (l.perBoxMilli || 0)) f.push(`kg per box ${kgT(o.perBoxMilli)} → ${kgT(l.perBoxMilli)}`);
    if ((o.trays || 0) !== l.trays) f.push(`trays ${o.trays || 0} → ${l.trays}`);
    if ((o.bags || 0) !== (l.bags || 0)) f.push(`bags ${o.bags || 0} → ${l.bags || 0}`);
    if ((o.cashPayMode || '') !== (l.cashPayMode || '')) f.push(`CASH BILL ${o.cashPayMode || 'no'} → ${l.cashPayMode || 'no'}`);
    if ((o.returnsCount || 0) !== l.returnsCount) f.push(`returns ${o.returnsCount || 0} → ${l.returnsCount}`);
    if ((o.traysIssued || 0) !== (l.traysIssued || 0)) f.push(`trays issued ${o.traysIssued || 0} → ${l.traysIssued || 0}`);
    if ((o.rejectedMilli || 0) !== l.rejectedMilli) f.push(`rejected ${kgT(o.rejectedMilli)} → ${kgT(l.rejectedMilli)}`);
    if ((o.quality || '') !== l.quality) f.push(`quality ${o.quality || '–'} → ${l.quality}`);
    if ((o.remarks || '') !== l.remarks) f.push(`remark "${o.remarks || ''}" → "${l.remarks}"`);
    if (f.length) out.push(w + f.join(', '));
  }
  for (const o of a.lines) if (!after.has(o.lineId)) out.push(`Removed ${o.itemName} ${kgT(o.qtyMilli)}`);
  return out;
}
const PAY_MODES = ['cash', 'upi', 'bank', 'other'];   // how a bill paid now is paid
const accepted = l => l.qtyMilli - (l.rejectedMilli || 0);   // what becomes stock at approval
const reason5 = (r, what = 'Give a reason') => { const t = text(r, 200); if (t.length < 5) fail(`${what} (at least 5 letters)`); return t; };
const stamp = () => new Date().toISOString();

async function vendorOf(id, full) {
  const v = await VegParty.findOne({ id: String(id || ''), kind: 'supplier' }).lean() || fail('Choose the vendor (farmer)', 404);
  if (full && !v.active) fail(`${v.name} is inactive`);
  return v;
}
// An entry as the screen shows it: with the vendor and buyers' names and each line's value (kg × price).
async function entryView(a) {
  await healPaidPatti([a]);   // a link to a cancelled Patti is cleared
  const ids = [a.vendorId, ...a.lines.map(l => l.customerId).filter(Boolean)];
  const names = new Map((await VegParty.find({ id: { $in: ids } }).select('id name shopNo phone').lean()).map(p => [p.id, p]));
  // A billed line is paid to the farmer in a Patti made from sales: the Patti that took its sold kg (on its invoice, from its batches).
  const billed = a.lines.filter(l => l.invoiceId && l.billStatus === 'billed'), pattiOf = new Map();
  if (billed.length) {
    const invs = await VegInvoice.find({ id: { $in: billed.map(l => l.invoiceId) } }).select('id lines.parts').lean();
    for (const l of billed) {
      const mine = new Set([l.batchId, l.rejectedBatchId].filter(Boolean)), inv = invs.find(i => i.id === l.invoiceId);
      const part = inv && inv.lines.flatMap(x => x.parts).find(x => mine.has(x.batchId) && x.pattiId);
      if (part) pattiOf.set(l.lineId, part.pattiId);
    }
  }
  for (const l of a.lines) if (l.paidPattiId && !pattiOf.has(l.lineId)) pattiOf.set(l.lineId, l.paidPattiId);   // paid whole on a farmer's Patti (Farmer Patti → Arrivals)
  // Its stock bought on a farmer's Patti ("Patti now, bill later": the line's batch is the shop's own, made by that Patti): paid on it too.
  const bought = new Map((await VegBatch.find({ id: { $in: a.lines.map(l => l.batchId).filter(Boolean) }, source: 'purchase', pattiId: { $nin: ['', null] }, status: { $ne: 'cancelled' } }).select('id pattiId').lean()).map(b => [b.id, b.pattiId]));
  const liveB = new Set((await VegPatti.find({ id: { $in: [...new Set(bought.values())] }, status: 'confirmed' }).select('id').lean()).map(p => p.id));
  for (const [k, v] of bought) if (!liveB.has(v)) bought.delete(k);   // bought on a Patti since cancelled: not in it
  for (const l of a.lines) if (!pattiOf.has(l.lineId) && bought.has(l.batchId)) pattiOf.set(l.lineId, bought.get(l.batchId));   // paid whole on a farmer's Patti (Farmer Patti → Arrivals)
  const pattis = pattiOf.size ? await VegPatti.find({ id: { $in: [...new Set(pattiOf.values())] } }).lean() : [];
  const pays = pattis.length ? await VegPayment.find({ pattiId: { $in: pattis.map(p => p.id) } }).select('pattiId amountPaise status').lean() : [];
  const pm = new Map(pattis.map(p => [p.id, { id: p.id, pattiNo: p.pattiNo, date: p.date, status: p.status, netPayablePaise: p.figures ? p.figures.netPayablePaise : 0, ...Acc.pattiSettlement(p, pays) }]));
  const lines = a.lines.map(l => ({ ...l, buyer: (names.get(l.customerId) || {}).name || '', valuePaise: V.lineAmount(l.qtyMilli, l.ratePaise || 0),
    pattiId: pattiOf.get(l.lineId) || '', pattiNo: (pm.get(pattiOf.get(l.lineId)) || {}).pattiNo || '', ...(bought.has(l.batchId) && !l.paidPattiId ? { paidPattiId: bought.get(l.batchId) } : {}) }));
  return { ...strip(a), vendor: names.get(a.vendorId) ? strip(names.get(a.vendorId)) : null, lines, pattis: [...pm.values()], totalMilli: lines.reduce((s, l) => s + l.qtyMilli, 0),
    valuePaise: lines.reduce((s, l) => s + l.valuePaise, 0), trays: lines.reduce((s, l) => s + l.trays, 0) };
}
// A counter user (the counter permission and no other Vegetables one) sees and handles only the arrivals they entered.
const COUNTER_ONLY = req => has(req, 'vegcounter', 'vegdesk') && !has(req, 'veg', 'vegview', 'vegapprove', 'vegreports', 'vegcollect', 'vegpurchase', 'vegsell');
// Who sets prices: anyone with the Vegetables, purchase or approve permission. A counter user does not, and never sees a price or a value.
const canPrice = () => true;   // the counter may give a price too, but never has to; the admin adds or corrects it before approving
const redactLine = l => ({ ...l, ratePaise: 0, valuePaise: 0 });
const redact = (req, v) => (canPrice(req) ? v : { ...v, lines: v.lines.map(redactLine), valuePaise: 0 });
const entry404 = async (id, req) => {
  const a = await VegArrival.findOne({ id: String(id || '') }).lean();
  if (!a || !a.entryStatus || (req && COUNTER_ONLY(req) && a.createdBy !== req.user.username)) fail('No such arrival', 404);
  return a;
};

// POST /veg/arrival-entries { vendorId, lines: [{ itemId, qty, rate, customerId, shopNo?, trays?, returns?, quality, rejected?, remarks? }], note?, submit? }
// A draft (submit false) or a submitted arrival. Its number, date and time are given here.
// CASH BILL lines (no buyer, a payment chosen at the counter) become their bill as soon as the arrival is submitted: no approval and no Billing. When the arrival
// has other lines too, its CASH BILL lines are moved to an arrival of their own (same farmer, date and time), which is approved and billed at once; the rest waits
// for approval as usual. A CASH BILL line with no price waits too (it cannot be billed). Anything that stops it (an earlier day, a closed day) leaves the
// arrival submitted, for approval, and says why. Returns { arrival (the one shown), cashBills: [{ invoiceNo, totalPaise, mode }], cashBillNote }.
async function autoCashBills(req, a) {
  // A line paid now (a payment mode chosen) is billed at once: to its buyer, settled on the spot, or as a CASH BILL when it has no buyer.
  const isCash = l => l.cashPayMode && l.ratePaise > 0 && accepted(l) > 0;
  const cash = a.lines.filter(isCash), waiting = a.lines.filter(l => l.cashPayMode && !isCash(l));
  const note = waiting.length ? `CASH BILL not made for ${waiting.map(l => l.itemName).join(', ')}: enter the price (it waits for approval)` : '';
  if (!cash.length || a.entryStatus !== 'submitted') return { arrival: a, cashBills: [], cashBillNote: note };
  const by = req.user.username, at = stamp();
  let target = a, shown = a;
  if (cash.length < a.lines.length) {   // the other lines stay on this arrival; the CASH BILL lines go on their own
    const { no } = await S.nextVegNo('arrival'), ids = new Set(cash.map(l => l.lineId));
    const moved = await VegArrival.findOneAndUpdate({ id: a.id, entryStatus: 'submitted', status: 'pending', lines: { $size: a.lines.length }, 'lines.lineId': { $all: [...ids] } },
      { $set: { lines: a.lines.filter(l => !ids.has(l.lineId)), updatedBy: by }, $push: { history: { kind: 'corrected', at, by, reason: 'CASH BILL lines billed on ' + no, changes: cash.map(l => `${l.itemName} ${kgT(l.qtyMilli)} → ${no} (CASH BILL)`) } } }, { new: true }).lean();
    if (!moved) return { arrival: a, cashBills: [], cashBillNote: 'CASH BILL not made: the arrival changed a moment ago. Approve and bill it as usual.' };
    shown = moved;
    target = (await VegArrival.create({ no, date: a.date, time: a.time, vendorId: a.vendorId, lines: cash, note: `CASH BILL lines of ${a.no}`, status: 'pending', entryStatus: 'submitted',
      submittedBy: a.submittedBy || by, submittedAt: a.submittedAt || at, createdBy: a.createdBy || by, updatedBy: by, history: [{ kind: 'corrected', at, by, reason: `From ${a.no}: its CASH BILL lines`, changes: [] }] })).toObject();
  }
  try {
    await approveCore(req, await VegArrival.findOne({ id: target.id }).lean());   // as saved (its timestamps)
    const fresh = await VegArrival.findOne({ id: target.id }).lean(), out = { locals: {}, statusCode: 200, status(c) { this.statusCode = c; return this; }, json(v) { this.body = v; } };
    await exports.bill({ body: { date: fresh.date, lines: fresh.lines.map(l => ({ id: fresh.id, lineId: l.lineId, ...(l.customerId ? {} : { cashBill: true }), mode: 'cash', payMode: l.cashPayMode })) }, user: req.user, headers: req.headers, get: h => req.get(h) }, out);
    const made = (out.body && out.body.invoices) || [];
    if (target === a) shown = await VegArrival.findOne({ id: a.id }).lean();
    return { arrival: shown, cashBills: made.map(i => ({ id: i.id, invoiceNo: i.invoiceNo, totalPaise: i.totalPaise, arrivalNo: target.no })), cashBillNote: note };
  } catch (e) {
    return { arrival: shown, cashBills: [], cashBillNote: `CASH BILL not made (${target.no} waits for approval): ${e.message}` };
  }
}

exports.create = async (req, res) => {
  const b = req.body, by = req.user.username, full = !!b.submit, date = await arrivalDate(b.date);
  await S.assertDayOpen(date, req.user);
  const vendor = await vendorOf(b.vendorId, full), lines = await readLines(b.lines, full, { canPrice: canPrice(req) });
  await loadPlan(vendor.id, lines, req.user, full ? date : '');
  const { no } = await S.nextVegNo('arrival'), at = new Date().toISOString();
  await LS.sync([], lines, { by, what: 'Arrival ' + no });   // taken from load stock first: never more than is left
  let a;
  try {
    a = (await VegArrival.create({ no, date, time: nowTime(), vendorId: vendor.id, lines, note: text(b.note, 200), status: 'pending', entryStatus: full ? 'submitted' : 'draft',
      ...(full ? { submittedBy: by, submittedAt: at } : {}), createdBy: by, updatedBy: by })).toObject();
  } catch (e) { await LS.sync(lines, []); throw e; }
  const auto = full ? await autoCashBills(req, a) : { arrival: a, cashBills: [], cashBillNote: '' };
  res.locals.audit = { entityId: a.id, next: { no, vendor: vendor.name, status: a.entryStatus, lines: lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)} @ ${l.ratePaise / 100} → ${l.shopNo || l.customerId || (l.cashPayMode ? 'CASH BILL' : '')}`), ...(auto.cashBills.length ? { cashBills: auto.cashBills.map(i => i.invoiceNo) } : {}) } };
  res.status(201).json({ ...redact(req, await entryView(auto.arrival)), cashBills: auto.cashBills, cashBillNote: auto.cashBillNote });
};

// PUT /veg/arrival-entries/:id { vendorId?, lines?, note?, date? }: a draft is changed freely; a submitted arrival is locked for the counter.
exports.update = async (req, res) => {
  const a = await entry404(req.params.id, req), b = req.body, by = req.user.username;
  if (a.entryStatus !== 'draft' || a.status !== 'pending') fail(a.status === 'cancelled' ? 'This draft was discarded' : 'This arrival is submitted: ask an approver to correct it', 409);
  const set = { updatedBy: by };
  if (b.vendorId !== undefined) set.vendorId = (await vendorOf(b.vendorId, false)).id;
  if (b.lines !== undefined) set.lines = await readLines(b.lines, false, { canPrice: canPrice(req), old: a.lines });
  if (b.note !== undefined) set.note = text(b.note, 200);
  if (b.date !== undefined) { set.date = await arrivalDate(b.date); await S.assertDayOpen(set.date, req.user); }
  const newLines = set.lines || a.lines.map(l => ({ ...l }));
  if (set.lines || set.vendorId) { await loadPlan(set.vendorId || a.vendorId, newLines, req.user); set.lines = newLines; await LS.sync(a.lines, newLines, { by, what: 'Arrival ' + a.no }); }
  const done = await VegArrival.findOneAndUpdate({ id: a.id, entryStatus: 'draft', status: 'pending' }, { $set: set }, { new: true }).lean();
  if (!done) { if (set.lines) await LS.sync(newLines, a.lines); fail('This arrival changed just now. Open it again.', 409); }
  res.locals.audit = { entityId: a.id, previous: { lines: a.lines.length, vendorId: a.vendorId }, next: { lines: done.lines.length, vendorId: done.vendorId } };
  res.json(redact(req, await entryView(done)));
};

// POST /veg/arrival-entries/:id/submit: a draft, checked in full, becomes submitted (once; a second press changes nothing and says so).
exports.submit = async (req, res) => {
  const a = await entry404(req.params.id, req), by = req.user.username;
  if (a.status !== 'pending' || a.entryStatus !== 'draft') fail(a.entryStatus === 'submitted' ? 'This arrival is already submitted' : 'Only a draft can be submitted', 409);
  await vendorOf(a.vendorId, true);
  const lines = await readLines(a.lines.map(l => ({ ...l, qty: l.qtyMilli / 1000, rate: l.ratePaise ? l.ratePaise / 100 : '', perBox: l.perBoxMilli ? l.perBoxMilli / 1000 : '', returns: l.returnsCount, rejected: (l.rejectedMilli || 0) / 1000, quality: l.quality })), true, { canPrice: canPrice(req), old: a.lines });
  await loadPlan(a.vendorId, lines, req.user, a.date); await LS.sync(a.lines, lines, { by, what: 'Arrival ' + a.no });
  const done = await VegArrival.findOneAndUpdate({ id: a.id, entryStatus: 'draft', status: 'pending', updatedAt: a.updatedAt },
    { $set: { entryStatus: 'submitted', lines, submittedBy: by, submittedAt: new Date().toISOString(), updatedBy: by } }, { new: true }).lean();
  if (!done) { await LS.sync(lines, a.lines); fail('This arrival changed just now. Open it again.', 409); }
  const auto = await autoCashBills(req, done);
  res.locals.audit = { entityId: a.id, previous: { status: 'draft' }, next: { status: 'submitted', no: a.no, ...(auto.cashBills.length ? { cashBills: auto.cashBills.map(i => i.invoiceNo) } : {}) } };
  res.json({ ...redact(req, await entryView(auto.arrival)), cashBills: auto.cashBills, cashBillNote: auto.cashBillNote });
};

// Deletes (discards) an arrival on an approved delete request: a draft or submitted one at once; an approved one only after its approval is undone (its stock untouched);
// never one with billed lines (cancel the bill first). It is kept, marked discarded.
exports.deleteCore = async (req, id, reason, { keepStock = false } = {}) => {
  let a = await entry404(id);
  if (a.status === 'cancelled') fail('This arrival is already discarded', 409);
  if (a.lines.some(l => l.billStatus)) fail('Some of this arrival is billed: cancel its bill first', 409, { code: 'billed_lines' });
  if (!keepStock && a.lines.some(l => (l.retailSoldMilli || 0) > 0)) fail('Some of this arrival is sold on Retail bills: cancel those bills first', 409, { code: 'retail_sold' });
  const by = req.user.username, at = stamp();
  // keepStock (the Super Admin only): the arrival is deleted but the stock it made stays in stock, whether or not it was used (no approval is undone, no stock taken back).
  if (a.entryStatus === 'approved' && !keepStock) {
    const stub = { res: { locals: {}, status() { return this; }, json() {} } };
    await exports.unapprove({ ...req, params: { id: a.id }, body: { reason: 'Delete approved: ' + reason } }, stub.res);
    a = await entry404(id);
  }
  const done = await VegArrival.findOneAndUpdate({ id: a.id, status: { $ne: 'cancelled' }, entryStatus: { $in: keepStock ? ['draft', 'submitted', 'approved', 'billed'] : ['draft', 'submitted'] } },
    { $set: { status: 'cancelled', cancelReason: reason, cancelledBy: by, updatedBy: by }, $push: { history: { kind: 'discarded', at, by, reason, changes: [] } } }, { new: true }).lean();
  if (!done) fail('This arrival was changed a moment ago. Open it again.', 409);
  if (!keepStock) await LS.sync(a.lines, []);   // the arrival deleted: what it took goes back to Load stock (kept stock stays the arrival's, not counted twice)
  return done;
};

// POST /veg/arrival-entries/:id/discard { reason }: a draft entered by mistake. It is kept, marked discarded, never deleted.
exports.discard = async (req, res) => {
  const a = await entry404(req.params.id, req), by = req.user.username, reason = text(req.body.reason, 200);
  if (reason.length < 5) fail('Give a reason (at least 5 letters)');
  const done = await VegArrival.findOneAndUpdate({ id: a.id, entryStatus: 'draft', status: 'pending' }, { $set: { status: 'cancelled', cancelReason: reason, cancelledBy: by, updatedBy: by } }, { new: true }).lean();
  if (!done) fail('Only a draft can be discarded: ask an approver about a submitted arrival', 409);
  await LS.sync(a.lines, []);   // what it took goes back to load stock
  res.locals.audit = { entityId: a.id, previous: { status: 'draft' }, next: { status: 'discarded' }, reason };
  res.json(redact(req, await entryView(done)));
};

// POST /veg/arrival-entries/:id/restore { reason, asDraft? }: the Super Admin brings back an arrival deleted or discarded by mistake. It comes back as it was before the
// delete (a draft stays a draft; an approved one comes back submitted, to be checked and approved again, which makes its stock again, and then billed again).
// Its bills and Pattis deleted with it stay deleted. The delete and the restore both stay in its history and the activity log.
exports.restore = async (req, res) => {
  const a = await entry404(req.params.id), by = req.user.username, reason = reason5(req.body.reason), at = stamp();
  if (a.status !== 'cancelled') fail('This arrival is not deleted', 409);
  const back = a.entryStatus === 'draft' || (req.body || {}).asDraft ? 'draft' : 'submitted';
  await LS.sync([], a.lines, { by, what: 'Arrival ' + a.no + ' restored' });   // what it took from load stock is taken again (never more than is left)   // asDraft: back as a draft, to key in and correct at once, then submit
  const done = await VegArrival.findOneAndUpdate({ id: a.id, status: 'cancelled' },
    { $set: { status: 'pending', entryStatus: back, cancelReason: '', cancelledBy: '', updatedBy: by, lines: a.lines.map(l => ({ ...l, batchId: '', billStatus: '', invoiceId: '', invoiceNo: '' })) },
      $push: { history: { kind: 'restored', at, by, reason, changes: [`Deleted earlier by ${a.cancelledBy || '?'}: ${a.cancelReason || ''}`.slice(0, 200)] } } }, { new: true }).lean();
  if (!done) { await LS.sync(a.lines, []); fail('This arrival was changed a moment ago. Open it again.', 409); }
  res.locals.audit = { entityId: a.id, previous: { status: 'deleted', deletedBy: a.cancelledBy, deleteReason: a.cancelReason }, next: { no: a.no, status: back }, reason };
  res.json(redact(req, await entryView(done)));
};

// GET /veg/arrival-entries/:id
exports.get = async (req, res) => res.json(redact(req, await entryView(await entry404(req.params.id, req))));

// GET /veg/arrival-entries?from&to&status&vendorId&itemId&customerId&shopNo&quality&q: one row per vegetable line, newest first, for the register.
// status: draft | submitted | approved | billed | discarded. Every status, drafts and correction=open (the arrivals the counter asked to correct) too, is of the dates chosen only.
// The latest deleted bill of each arrival line that waits to be billed again: its number, date, reason, who deleted it and when, and the price it was billed at
// (from the deleted bill itself, so bills deleted before this was added show too). Key: arrivalId|lineId.
async function deletedBills(arrivals) {
  const waiting = arrivals.filter(a => a.lines.some(l => !l.billStatus));
  if (!waiting.length) return new Map();
  const byId = new Map(waiting.map(a => [a.id, a])), out = new Map();
  const invs = await VegInvoice.find({ status: 'cancelled', 'arrivalLines.arrivalId': { $in: [...byId.keys()] } }).select('id invoiceNo date customerId cancelReason cancelledBy cancelledAt arrivalLines lines').sort({ cancelledAt: 1, _id: 1 }).lean();
  for (const i of invs) for (const r of i.arrivalLines || []) {
    const a = byId.get(r.arrivalId), l = a && a.lines.find(x => x.lineId === r.lineId);
    if (!l || l.billStatus) continue;
    const il = (i.lines || []).find(x => x.itemId === l.itemId && (x.parts || []).some(p => p.batchId === l.batchId)) || (i.lines || []).find(x => x.itemId === l.itemId);
    out.set(r.arrivalId + '|' + r.lineId, { invoiceId: i.id, invoiceNo: i.invoiceNo, date: i.date, customerId: i.customerId, reason: i.cancelReason || '', by: i.cancelledBy || '', at: i.cancelledAt || '', ratePaise: il ? il.ratePaise : 0 });
  }
  return out;
}

// What came in without an Arrival entry, as register rows (shown, not changed, here): lots bought on Purchase & Patti or Buy & deliver (the Patti), loads
// entered on Receive load, and a farmer's Sales entry lines of a day (no arrival at all; they go to Patti rate fixing). Each row says where it came from.
async function otherArrivals(from, to, vendorId) {
  const v = vendorId ? { vendorId } : {};
  const [pattis, loads, sales] = await Promise.all([
    VegPatti.find({ source: 'purchase', status: { $ne: 'cancelled' }, date: { $gte: from, $lte: to }, ...v }).lean(),
    VegArrival.find({ entryStatus: { $in: ['', null] }, status: { $ne: 'cancelled' }, date: { $gte: from, $lte: to }, ...v }).lean(),
    VegDaySale.find({ status: 'open', arrivalId: { $in: ['', null] }, date: { $gte: from, $lte: to }, ...v }).lean()]);
  const out = [];
  for (const p of pattis) for (const l of p.lines || []) out.push({ id: 'pt-' + p.id, refId: p.id, source: 'patti', no: p.pattiNo, date: p.date, time: '', vendorId: p.vendorId, lineId: l.lineId, itemId: l.itemId, itemName: l.itemName,
    qtyMilli: l.receivedMilli || l.billedMilli || 0, ratePaise: l.ratePaise || 0, customerId: '', shopNo: '', trays: l.trays || 0, rejectedMilli: l.rejectedMilli || 0, state: p.status });
  for (const a of loads) for (const l of a.lines || []) out.push({ id: 'ld-' + a.id, refId: a.id, source: 'load', no: a.no, date: a.date, time: a.time || '', vendorId: a.vendorId, lineId: l.lineId, itemId: l.itemId, itemName: l.itemName,
    qtyMilli: l.qtyMilli || 0, ratePaise: l.ratePaise || 0, customerId: '', shopNo: '', trays: l.trays || 0, rejectedMilli: l.rejectedMilli || 0, state: a.status });
  for (const l of sales) out.push({ id: `se-${l.date}-${l.vendorId}`, refId: l.date, source: 'sales', no: 'Sales entry', date: l.date, time: '', vendorId: l.vendorId, lineId: l.id, itemId: l.itemId, itemName: l.itemName,
    qtyMilli: l.qtyMilli || 0, ratePaise: l.ratePaise || 0, customerId: l.customerId, shopNo: '', trays: l.boxes || 0, rejectedMilli: 0, state: l.pattiId ? 'in Patti' : l.invoiceId ? 'billed' : 'open' });
  return out;
}

// The time a record was written ("7:15 pm", as nowTime() writes it) as minutes since midnight; an old record with no time counts as midnight.
const minutesOf = t => { const m = /(\d{1,2}):(\d{2})\s*([ap])m/i.exec(String(t || '')); return m ? ((Number(m[1]) % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0)) * 60 + Number(m[2]) : 0; };
// The moment a record was really written, in local time as "YYYY-MM-DD HH:MM": from its creation stamp (an arrival dated the 11th but entered at 1 AM on the 12th is at the 12th, 1 AM).
// A record without one falls back to its date and the time written on it.
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ_NAME, year: 'numeric', month: '2-digit', day: '2-digit' }), hmFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ_NAME, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const momentOf = (createdAt, d, t) => (createdAt ? `${dayFmt.format(new Date(createdAt))} ${hmFmt.format(new Date(createdAt))}` : stampOf(d, t));
const stampOf = (d, t) => `${d} ${String(Math.floor(minutesOf(t) / 60)).padStart(2, '0')}:${String(minutesOf(t) % 60).padStart(2, '0')}`;
// GET /veg/box-statement?from&to&fromTime&toTime&vendorId&itemId: the Box statement for a time window (from date + time to date + time, "HH:MM"): for each farmer and vegetable, the boxes
// received (arrivals entered in the window), issued to customers (those lines that name a buyer, with each customer's boxes), sold on Retail bills made in the window (from arrivals
// or loads), and remaining = received − issued − sold. Boxes only: no prices. Open to whoever can see the register (the front desk sees every arrival's boxes here).
exports.boxStatement = async (req, res) => {
  const { from, to } = rangeOf(req.query, 31), t1 = isHM(req.query.fromTime) ? req.query.fromTime : '00:00', t2 = isHM(req.query.toTime) ? req.query.toTime : '23:59';
  const start = `${from} ${t1}`, end = `${to} ${t2}`, within = (at, d, t) => { const k = momentOf(at, d, t); return k >= start && k <= end; };
  const near = { $gte: addDays(from, -7), $lte: addDays(to, 7) };   // arrivals and bills may be dated a little before or after the day they were written
  const [arrs, sales] = await Promise.all([
    VegArrival.find({ entryStatus: { $in: ['submitted', 'approved', 'billed'] }, status: { $ne: 'cancelled' }, date: near }).lean(),
    VegDaySale.find({ status: 'open', invoiceId: { $nin: ['', null] }, $or: [{ arrivalId: { $nin: ['', null] } }, { loadId: { $nin: ['', null] } }], date: near }).lean()]);
  const invs = new Map((await VegInvoice.find({ id: { $in: [...new Set(sales.map(x => x.invoiceId))] }, status: 'posted' }).select('id date time createdAt').lean()).map(i => [i.id, i]));
  const ids = [...new Set([...arrs.flatMap(a => [a.vendorId, ...a.lines.map(l => l.customerId)]), ...sales.map(x => x.vendorId)].filter(Boolean))];
  const names = new Map((await VegParty.find({ id: { $in: ids } }).select('id name shopNo').lean()).map(p => [p.id, p]));
  const vendorId = String(req.query.vendorId || ''), itemId = String(req.query.itemId || ''), m = new Map();
  const row = (v, it, name) => { const k = v + '|' + it, x = m.get(k) || { key: k, farmer: (names.get(v) || {}).name || '', itemName: name, received: 0, issued: 0, sold: 0, remaining: 0, cust: new Map() }; m.set(k, x); return x; };
  for (const a of arrs.filter(a => within(a.createdAt, a.date, a.time) && (!vendorId || a.vendorId === vendorId))) for (const l of a.lines.filter(l => !itemId || l.itemId === itemId)) {
    const x = row(a.vendorId, l.itemId, l.itemName), got = l.trays || 0;
    x.received += got;
    if (l.customerId) { x.issued += got; const c = names.get(l.customerId) || {}, y = x.cust.get(l.customerId) || { key: l.customerId, label: [c.shopNo, c.name].filter(Boolean).join(' · '), boxes: 0 }; y.boxes += got; x.cust.set(l.customerId, y); }
  }
  for (const sale of sales.filter(x => invs.has(x.invoiceId) && within(invs.get(x.invoiceId).createdAt, invs.get(x.invoiceId).date, invs.get(x.invoiceId).time) && (!vendorId || x.vendorId === vendorId) && (!itemId || x.itemId === itemId))) row(sale.vendorId, sale.itemId, sale.itemName).sold += sale.boxes || 0;
  const rows = [...m.values()].map(x => ({ ...x, remaining: x.received - x.issued - x.sold, cust: [...x.cust.values()].filter(c => c.boxes > 0).sort((a, b) => b.boxes - a.boxes) }))
    .filter(x => x.received || x.sold).sort((a, b) => a.farmer.localeCompare(b.farmer) || a.itemName.localeCompare(b.itemName));
  res.json({ from, to, fromTime: t1, toTime: t2, rows });
};
exports.list = async (req, res) => {
  const { from, to } = rangeOf(req.query, 31), st = String(req.query.status || '');
  const f = { entryStatus: { $ne: '' } };
  if (st === 'discarded') Object.assign(f, { status: 'cancelled', date: { $gte: from, $lte: to } });
  // Billed: every arrival with a billed line (one billed to several buyers whose one bill was deleted is part billed, and still listed here).
  else if (st === 'billed') Object.assign(f, { status: { $ne: 'cancelled' }, date: { $gte: from, $lte: to }, $or: [{ entryStatus: 'billed' }, { entryStatus: 'approved', 'lines.billStatus': 'billed' }] });
  else if (STATUSES.includes(st)) Object.assign(f, { entryStatus: st, status: { $ne: 'cancelled' }, date: { $gte: from, $lte: to } });
  else Object.assign(f, { status: { $ne: 'cancelled' }, date: { $gte: from, $lte: to } });
  if (req.query.vendorId) f.vendorId = String(req.query.vendorId);
  if (req.query.correction === 'open') f['correctionRequest.status'] = 'open';   // the open requests of the dates chosen
  const withOthers = !COUNTER_ONLY(req) && req.query.correction !== 'open' && !req.query.rebill && (st === '' || st === 'other');
  if (st === 'other') f.id = '__none__';   // only what came in without an Arrival entry
  const boxView = COUNTER_ONLY(req) && req.query.boxes === '1';   // the Box statement: the counter / front desk sees every arrival's boxes (and nothing else of them)
  if (COUNTER_ONLY(req) && !boxView) f.createdBy = req.user.username;
  let list = await VegArrival.find(f).sort({ date: -1, _id: -1 }).limit(500).lean();
  await healPaidPatti(list);   // links to cancelled Pattis are cleared, so a deleted Patti is never shown
  const others = withOthers ? await otherArrivals(from, to, req.query.vendorId ? String(req.query.vendorId) : '') : [];
  const ids = [...new Set([...list.flatMap(a => [a.vendorId, ...a.lines.map(l => l.customerId)]), ...others.flatMap(o => [o.vendorId, o.customerId])].filter(Boolean))];
  const names = new Map((await VegParty.find({ id: { $in: ids } }).select('id name shopNo place').lean()).map(p => [p.id, p]));
  const gone = await deletedBills(list.filter(a => a.status !== 'cancelled' && a.entryStatus === 'approved'));
  if (req.query.rebill) list = list.filter(a => a.lines.some(l => gone.has(a.id + '|' + l.lineId)));   // only arrivals with a deleted bill waiting to be billed again
  const shop = text(req.query.shopNo, 20).toUpperCase(), q = text(req.query.q, 60).toLowerCase();
  // pay: 'cash' the CASH BILL lines (paid at the counter, no customer, or the shop's CASH BILL customer), 'credit' the lines billed to a customer on credit,
  // 'none' the lines with no buyer (into stock); blank: all.
  const pay = text(req.query.pay, 10), isCash = r => (!r.customerId && !!r.cashPayMode) || String(r.shopNo || '').toUpperCase() === 'CASH';
  const payOk = r => !pay || (pay === 'cash' ? isCash(r) : pay === 'credit' ? !!r.customerId && !isCash(r) : pay === 'none' ? !r.customerId && !isCash(r) : true);
  // A line whose stock a farmer's Patti bought ("Patti now, bill later": its batch is the shop's own, made by that Patti) is paid on it: shown so, and not offered for a Patti again.
  const boughtBy = new Map((await VegBatch.find({ id: { $in: list.flatMap(a => a.lines.map(l => l.batchId)).filter(Boolean) }, source: 'purchase', pattiId: { $nin: ['', null] }, status: { $ne: 'cancelled' } }).select('id pattiId').lean()).map(b => [b.id, b.pattiId]));
  const liveBought = new Set((await VegPatti.find({ id: { $in: [...new Set(boughtBy.values())] }, status: 'confirmed' }).select('id').lean()).map(p => p.id));
  for (const [k, v] of boughtBy) if (!liveBought.has(v)) boughtBy.delete(k);   // bought on a Patti since cancelled: not shown as in it
  const pattiNoOf = new Map((await VegPatti.find({ id: { $in: [...new Set([...boughtBy.values(), ...list.flatMap(a => a.lines.map(l => l.paidPattiId))].filter(Boolean))] } }).select('id pattiNo').lean()).map(p => [p.id, p.pattiNo]));   // the Patti's number, shown on the line
  const rows = list.flatMap(a => a.lines.map(l => ({ id: a.id, no: a.no, date: a.date, time: a.time, vendorId: a.vendorId, vendor: (names.get(a.vendorId) || {}).name || '', vendorCode: (names.get(a.vendorId) || {}).shopNo || '', vendorPlace: (names.get(a.vendorId) || {}).place || '',
    lineId: l.lineId, itemId: l.itemId, itemName: l.itemName, qtyMilli: l.qtyMilli, ratePaise: l.ratePaise || 0, valuePaise: V.lineAmount(l.qtyMilli, l.ratePaise || 0), customerId: l.customerId,
    buyer: (names.get(l.customerId) || {}).name || '', shopNo: l.shopNo, trays: l.trays || 0, traysIssued: l.traysIssued || 0, bags: l.bags || 0, cashPayMode: l.cashPayMode || '', returnsCount: l.returnsCount || 0, rejectedMilli: l.rejectedMilli || 0, quality: l.quality || '', remarks: l.remarks,
    soldMilli: l.retailSoldMilli || 0, soldBoxes: l.retailSoldBoxes || 0, leftMilli: l.billStatus || a.status === 'cancelled' ? 0 : Math.max(0, l.qtyMilli - (l.rejectedMilli || 0) - (l.retailSoldMilli || 0)),   // sold on Retail bills; what is left to sell
    status: a.status === 'cancelled' ? 'discarded' : a.entryStatus === 'approved' && l.billStatus === 'billed' ? 'billed' : a.entryStatus, checked: !!l.checkedBy, checkedBy: l.checkedBy || '', deletedBill: gone.get(a.id + '|' + l.lineId) || null, invoiceId: l.invoiceId || '', invoiceNo: l.invoiceNo || '', billStatus: l.billStatus || '', paidPattiId: l.paidPattiId || boughtBy.get(l.batchId) || '', paidPattiNo: pattiNoOf.get(l.paidPattiId || boughtBy.get(l.batchId)) || '', createdBy: a.createdBy, createdAt: a.createdAt, correction: (a.correctionRequest && a.correctionRequest.status) || '' })))
    .concat(others.map(o => { const c = names.get(o.customerId) || {}, vd = names.get(o.vendorId) || {}; return { ...o, vendor: vd.name || '', vendorCode: vd.shopNo || '', vendorPlace: vd.place || '', buyer: c.name || '', shopNo: o.shopNo || c.shopNo || '',
      valuePaise: V.lineAmount(o.qtyMilli, o.ratePaise), returnsCount: 0, quality: '', remarks: '', soldMilli: 0, leftMilli: 0, status: o.source, checked: false, checkedBy: '', deletedBill: null, invoiceId: '', invoiceNo: '', billStatus: '', createdBy: '', correction: '' }; }))
    .filter(r => (!req.query.itemId || r.itemId === req.query.itemId) && (!req.query.customerId || r.customerId === req.query.customerId) && (!shop || r.shopNo === shop)
      && (!req.query.quality || r.quality === req.query.quality) && payOk(r) && (!q || `${r.no} ${r.vendor} ${r.vendorCode} ${r.itemName} ${r.buyer} ${r.shopNo}`.toLowerCase().includes(q)));
  if (boxView) for (const r of rows) Object.assign(r, { time: '', remarks: '', checked: false, checkedBy: '', deletedBill: null, invoiceId: '', invoiceNo: '', billStatus: '', createdBy: '', correction: '' });   // only the boxes, the farmer, the vegetable and the buyer
  if (!canPrice(req)) for (const r of rows) { r.ratePaise = 0; r.valuePaise = 0; if (r.deletedBill) r.deletedBill = { ...r.deletedBill, ratePaise: 0 }; }   // the counter never sees a price or a value
  const sum = k => rows.reduce((s, r) => s + r[k], 0);
  res.json({ from, to, rows, totals: { arrivals: new Set(rows.map(r => r.id)).size, qtyMilli: sum('qtyMilli'), valuePaise: sum('valuePaise'), trays: sum('trays'), returnsCount: sum('returnsCount'), rejectedMilli: sum('rejectedMilli'), soldMilli: sum('soldMilli'), leftMilli: sum('leftMilli') } });
};

// The prices (and kg) an admin gives: { lineId: ₹ per kg } or { lineId: { rate?, qty? } } (or [{ lineId, rate?, qty? }]), put on the arrival's lines. Every line
// named must exist; the rest keep theirs. A changed kg keeps the rejected kg (all of it when the line is all rejected), never more than the kg.
function withPrices(a, given) {
  const list = Array.isArray(given) ? given.map(x => [x && x.lineId, x]) : given && typeof given === 'object' ? Object.entries(given) : [];
  const map = Object.fromEntries(list.map(([k, v]) => [k, v && typeof v === 'object' ? v : { rate: v }]));
  const known = new Set(a.lines.map(l => l.lineId)), blank = v => v === '' || v == null;
  for (const k of Object.keys(map)) if (!known.has(k)) fail('One of the lines is not on this arrival', 400);
  return a.lines.map(l => {
    const g = map[l.lineId];
    if (!g) return l;
    const out = { ...l };
    if (!blank(g.rate)) out.ratePaise = money(g.rate, `the price per kg of ${l.itemName}`, { zero: true });
    if (!blank(g.qty)) {
      const q = qty(g.qty, `the kg of ${l.itemName}`);
      if (!(q > 0)) fail(`Enter the kg of ${l.itemName}`);
      if (q !== l.qtyMilli) out.rejectedMilli = l.quality === 'rejected' && (l.rejectedMilli || 0) === l.qtyMilli ? q : l.rejectedMilli || 0;
      if (out.rejectedMilli > q) fail(`${l.itemName}: the rejected kg (${kgT(out.rejectedMilli)}) is more than the kg`);
      out.qtyMilli = q;
    }
    return out;
  });
}
const unpriced = lines => lines.filter(l => !((l.ratePaise || 0) > 0));
const priceChanges = (a, lines) => lines.flatMap((l, i) => { const o = a.lines[i], f = [];
  if ((o.qtyMilli || 0) !== (l.qtyMilli || 0)) f.push(`kg ${kgT(o.qtyMilli)} → ${kgT(l.qtyMilli)}`);
  if ((o.ratePaise || 0) !== (l.ratePaise || 0)) f.push(`price ${rs(o.ratePaise)} → ${rs(l.ratePaise)}`);
  return f.length ? [`${l.itemName}: ${f.join(', ')}`] : []; });

// POST /veg/arrival-entries/:id/prices { prices: { lineId: ₹/kg | { rate?, qty? } } }: the admin checks the counter's list and enters the price (and corrects the
// kg) of each vegetable, before approving. Only a submitted arrival (no stock yet); the buyer and the rest are not touched. Kept in the history and the activity log.
exports.setPrices = async (req, res) => {
  const a = await entry404(req.params.id), by = req.user.username;
  await S.assertDate(req.user, 'veg', a.date, 'Changes to arrivals');
  if (a.entryStatus !== 'submitted' || a.status !== 'pending') fail('Prices are entered on a submitted arrival, before it is approved', 409);
  const lines = withPrices(a, req.body && req.body.prices), changes = priceChanges(a, lines);
  if (!changes.length) fail('No price or kg was changed');
  const at = stamp();
  const won = await VegArrival.findOneAndUpdate({ id: a.id, entryStatus: 'submitted', status: 'pending', updatedAt: a.updatedAt },
    { $set: { lines, updatedBy: by }, $push: { history: { kind: 'priced', at, by, reason: '', changes } } }, { new: true }).lean();
  if (!won) fail('This arrival was changed a moment ago. Open it again.', 409);
  res.locals.audit = { entityId: a.id, previous: { status: 'submitted' }, next: { no: a.no, changes } };
  res.json(await entryView(won));
};

// POST /veg/arrival-entries/:id/approve: a submitted arrival becomes an open load with its stock, once. One atomic step marks it approved (a second
// approval, or one of an arrival changed meanwhile, is refused); then each line's kg less its rejected kg becomes a batch. If a batch cannot be made,
// what was made is undone and the arrival is submitted again, so stock is never half made.
exports.approve = async (req, res) => {
  const a = await entry404(req.params.id), lines = await approveCore(req, a, req.body && req.body.prices);
  res.locals.audit = { entityId: a.id, previous: { status: 'submitted' }, next: { no: a.no, status: 'approved', stock: lines.filter(l => l.batchId).map(l => `${l.itemName} ${kgT(accepted(l))}`),
    rejected: lines.filter(l => l.rejectedMilli).map(l => `${l.itemName} ${kgT(l.rejectedMilli)}`) } };
  res.json(await entryView(await VegArrival.findOne({ id: a.id }).lean()));
};
// Approves a submitted arrival (its stock made, once); returns its lines. Shared by Approve and by Check & approve by customer.
async function approveCore(req, a, prices) {
  const by = req.user.username;
  await S.assertDate(req.user, 'veg', a.date, 'Changes to arrivals');
  if (a.entryStatus !== 'submitted' || a.status !== 'pending') fail(a.entryStatus === 'approved' || a.entryStatus === 'billed' ? 'This arrival is already approved' : 'Only a submitted arrival can be approved', 409);
  if (a.correctionRequest && a.correctionRequest.status === 'open') fail('The counter asked for a correction: correct the arrival or dismiss the request first', 409, { code: 'correction_open' });
  await vendorOf(a.vendorId, false);
  const items = new Map((await VegItem.find({ id: { $in: a.lines.map(l => l.itemId) } }).lean()).map(i => [i.id, i]));
  for (const l of a.lines) if (!items.has(l.itemId)) fail(`${l.itemName} is no longer in the vegetables list`, 409);
  if (await VegBatch.exists({ arrivalId: a.id, status: 'open' })) fail('This arrival already has stock', 409);
  // The admin checks the counter's list and gives the prices (here, or before with Prices): an arrival is never approved with a vegetable at no price.
  const priced = prices ? withPrices(a, prices) : a.lines, missing = unpriced(priced);
  if (missing.length) fail(`Enter the price of ${missing.map(l => l.itemName).join(', ')} before approving`, 409, { code: 'price_missing', lines: missing.map(l => l.lineId) });
  const priceNote = priceChanges(a, priced), at = stamp();
  const won = await VegArrival.findOneAndUpdate({ id: a.id, entryStatus: 'submitted', status: 'pending', updatedAt: a.updatedAt },
    { $set: { entryStatus: 'approved', status: 'open', approvedBy: by, approvedAt: at, updatedBy: by, lines: priced }, $push: { history: { $each: [...(priceNote.length ? [{ kind: 'priced', at, by, reason: '', changes: priceNote }] : []), { kind: 'approved', at, by, reason: '', changes: [] }] } } }, { new: true }).lean();
  if (!won) fail('This arrival was approved or changed a moment ago. Open it again.', 409);
  const lines = won.lines.map(l => ({ ...l }));
  try {
    await makeStock(won, lines, items, by, 'Approval not finished');
    await VegArrival.updateOne({ id: a.id }, { $set: { lines } });
  } catch (e) {
    await VegArrival.updateOne({ id: a.id }, { $set: { entryStatus: 'submitted', status: 'pending', approvedBy: '', approvedAt: '', lines: won.lines }, $pull: { history: { kind: { $in: ['approved', 'priced'] }, at } } });
    throw e;
  }
  return lines;
}

// POST /veg/arrival-entries/check-customer { customerId ('' = no buyer), lines: [{ id, lineId, qty?, rate? }], uncheck? }: Check & approve by customer. The
// customer's lines (on any submitted arrivals) are checked, with their kg and price corrected if given; an arrival is approved (its stock made) as soon as every
// line on it is checked, so nothing is approved half checked. uncheck takes the ticks off again (before approval). A correction of the arrival clears its ticks.
exports.checkCustomer = async (req, res) => {
  const b = req.body || {}, customerId = String(b.customerId == null ? '' : b.customerId), by = req.user.username, at = stamp(), uncheck = !!b.uncheck;
  const rows = Array.isArray(b.lines) ? b.lines : [];
  if (!rows.length) fail('Choose the lines to check');
  const who = customerId ? (await VegParty.findOne({ id: customerId }).select('name shopNo').lean() || fail('No such customer', 404)) : { name: 'No buyer' };
  const label = (who.shopNo ? who.shopNo + ' · ' : '') + who.name;
  const byArrival = new Map(); for (const r of rows) { const k = String(r.id || ''); byArrival.set(k, [...(byArrival.get(k) || []), r]); }
  // Everything is checked first: the arrivals are submitted, the lines are this customer's, the prices are given.
  const plan = [];
  for (const [id, mine] of byArrival) {
    const a = await entry404(id);
    await S.assertDate(req.user, 'veg', a.date, 'Changes to arrivals');
    if (a.entryStatus !== 'submitted' || a.status !== 'pending') fail(`${a.no} is not waiting for approval any more. Open the list again.`, 409);
    const ids = new Set(mine.map(r => String(r.lineId || '')));
    for (const lid of ids) { const l = a.lines.find(x => x.lineId === lid); if (!l || (l.customerId || '') !== customerId) fail(`${a.no}: a line is not ${label}'s`, 409); }
    let lines = uncheck ? a.lines : withPrices(a, mine.map(r => ({ lineId: r.lineId, rate: r.rate, qty: r.qty })));
    if (!uncheck) { const missing = lines.filter(l => ids.has(l.lineId) && !((l.ratePaise || 0) > 0)); if (missing.length) fail(`${a.no}: enter the price of ${missing.map(l => l.itemName).join(', ')}`); }
    lines = lines.map(l => (ids.has(l.lineId) ? { ...l, checkedBy: uncheck ? '' : by, checkedAt: uncheck ? '' : at } : l));
    plan.push({ a, lines, changes: priceChanges(a, lines) });
  }
  const approved = [], waiting = [];
  for (const { a, lines, changes } of plan) {
    const won = await VegArrival.findOneAndUpdate({ id: a.id, entryStatus: 'submitted', status: 'pending', updatedAt: a.updatedAt },
      { $set: { lines, updatedBy: by }, $push: { history: { kind: uncheck ? 'unchecked' : 'checked', at, by, reason: '', changes: [`${label}: ${uncheck ? 'check taken off' : 'checked'}`, ...changes] } } }, { new: true }).lean();
    if (!won) fail(`${a.no} was changed a moment ago. Open the list again.`, 409);
    const left = won.lines.filter(l => !l.checkedBy);
    if (uncheck || left.length) { waiting.push({ no: won.no, left: [...new Set(left.map(l => l.customerId || ''))].length }); continue; }
    try { await approveCore(req, won); approved.push(won.no); }   // every customer on it is checked: approved now
    catch (e) { waiting.push({ no: won.no, left: 0, problem: e.message }); }
  }
  res.locals.audit = { next: { customer: label, uncheck, lines: rows.length, approved, waiting: waiting.map(w => w.no) } };
  res.json({ approved, waiting });
};

// The batches an approved arrival made, refused unless none of them has been touched (nothing sold, moved or written off).
// Makes the stock of an approved arrival's lines (one batch per line with kg left after rejection), setting each line's batchId. If it cannot finish,
// the batches it made are taken back and the error is passed on.
async function makeStock(a, lines, items, by, undoReason) {
  const settings = await S.vegSettings(), ref = { kind: 'arrival', id: a.id, no: a.no }, made = [];
  try {
    for (const l of lines) {
      if (accepted(l) <= 0) continue;   // all of it rejected: nothing becomes stock
      const bt = await S.newBatch({ item: items.get(l.itemId), grade: l.grade || 'A', date: a.date, source: 'arrival', arrivalId: a.id, lineId: l.lineId, vendorId: a.vendorId,
        location: (settings.locations || ['Main'])[0] || 'Main', inMilli: accepted(l), costPaise: 0, moveType: 'purchase', ref, by, entryHeld: true });
      made.push(bt); l.batchId = bt.id;
      // Kg sold on Retail bills before the approval: out of the new stock at once.
      if (l.retailSoldMilli) await S.moveStock({ batchId: bt.id, qtyMilli: -l.retailSoldMilli, type: 'sale', date: a.date, ref, by, reason: 'Sold on Retail bills before the approval', override: true });
    }
  } catch (e) {
    await takeBack(made, undoReason, by);
    throw e;
  }
  return made;
}
// Takes untouched stock batches back out (their purchase reversed) and cancels them.
async function takeBack(batches, reason, by) {
  for (const bt of batches) {
    for (const m of await VegMove.find({ batchId: bt.id, type: { $in: ['purchase', 'sale'] }, reversedBy: '' }).sort({ _id: -1 }).lean()) await S.reverseMove(m.id, { reason, by });
    await VegBatch.updateOne({ id: bt.id }, { $set: { status: 'cancelled' } });
  }
}

async function untouchedBatches(a) {
  const batches = await VegBatch.find({ arrivalId: a.id, status: 'open' }).lean(), ids = batches.map(b => b.id);
  const used = () => VegMove.find({ batchId: { $in: ids }, type: { $nin: ['purchase', 'reversal'] }, reversedBy: '' }).lean();
  // Stock taken by a bill that is cancelled or gone is not "used": it goes back first (a cancelled bill that did not give all its stock back no longer blocks the arrival).
  let moves = await used();
  for (const m of moves.filter(x => x.ref && x.ref.kind === 'invoice' && x.ref.id)) {
    const inv = await VegInvoice.findOne({ id: m.ref.id }).select('status').lean();
    if (!inv || inv.status !== 'posted') await S.reverseMove(m.id, { reason: 'Bill ' + (m.ref.no || '') + ' is cancelled: stock returned', by: 'system' }).catch(() => {});
  }
  moves = await used();
  const fresh = await VegBatch.find({ id: { $in: ids } }).select('id availableMilli inMilli').lean();
  if (moves.length || fresh.some(b => b.availableMilli !== b.inMilli)) {
    const what = [...new Set(moves.map(m => `${m.type}${m.ref && m.ref.no ? ' ' + m.ref.no : ''} ${kgT(Math.abs(m.qtyMilli))}`))].slice(0, 4).join(', ');
    fail('Some of this arrival\'s stock has already been billed, moved or written off' + (what ? ` (${what})` : ''), 409, { code: 'stock_used' });
  }
  return batches;
}

// POST /veg/arrival-entries/:id/unapprove { reason }: an approval made by mistake, only while its stock is untouched. The stock is taken back and the
// arrival is submitted again (to be corrected and approved).
exports.unapprove = async (req, res) => {
  const a = await entry404(req.params.id), by = req.user.username, reason = reason5(req.body.reason);
  await S.assertDate(req.user, 'veg', a.date, 'Changes to arrivals');
  if (a.entryStatus !== 'approved' || a.status !== 'open') fail('Only an approved arrival, not yet billed, can have its approval undone', 409);
  const paid = a.lines.find(l => l.paidPattiId);
  if (paid) fail(`${paid.itemName} is paid in a farmer's Patti: cancel that Patti first to undo the approval`, 409);
  const batches = await untouchedBatches(a), at = stamp();
  const won = await VegArrival.findOneAndUpdate({ id: a.id, entryStatus: 'approved', status: 'open', updatedAt: a.updatedAt },
    { $set: { entryStatus: 'submitted', status: 'pending', approvedBy: '', approvedAt: '', updatedBy: by }, $push: { history: { kind: 'approval_undone', at, by, reason, changes: [] } } }, { new: true }).lean();
  if (!won) fail('This arrival was changed a moment ago. Open it again.', 409);
  const undone = [];
  try {
    for (const b of batches) {
      for (const m of await VegMove.find({ batchId: b.id, type: 'purchase', reversedBy: '' }).lean()) await S.reverseMove(m.id, { reason: 'Approval undone: ' + reason, by });
      undone.push(b);
    }
  } catch (e) {   // a batch was used meanwhile: put back what was taken and leave the arrival approved
    for (const b of undone) await S.moveStock({ batchId: b.id, qtyMilli: b.inMilli, type: 'adjust_in', date: a.date, ref: { kind: 'arrival', id: a.id, no: a.no }, reason: 'Undo of approval not finished', by });
    await VegArrival.updateOne({ id: a.id }, { $set: { entryStatus: 'approved', status: 'open', approvedBy: a.approvedBy, approvedAt: a.approvedAt }, $pull: { history: { kind: 'approval_undone', at } } });
    throw e;
  }
  await VegBatch.updateMany({ id: { $in: batches.map(b => b.id) } }, { $set: { status: 'cancelled' } });
  await VegArrival.updateOne({ id: a.id }, { $set: { lines: won.lines.map(l => ({ ...l, batchId: '' })) } });
  res.locals.audit = { entityId: a.id, previous: { status: 'approved' }, next: { no: a.no, status: 'submitted', stockTakenBack: batches.map(b => `${b.itemName} ${kgT(b.inMilli)}`) }, reason };
  res.json(await entryView(await VegArrival.findOne({ id: a.id }).lean()));
};

// POST /veg/arrival-entries/:id/correct { reason, vendorId?, lines, note? }: an approver corrects a submitted or approved arrival (a billed one too; one sold and closed
// by a farmer's Patti: its billed lines only, the Patti following its bill), with a
// reason; every change is listed in the history and the activity log, and an open request from the counter is answered. On an approved arrival the
// vendor, the vegetables and each line's stock kg (kg less rejected) stay as they are: for those, undo the approval first.
exports.correct = async (req, res) => {
  let a = await entry404(req.params.id);
  const by = req.user.username, b = req.body, reason = text(b.reason, 200);   // the reason for a correction: optional
  // Closed as sold by a farmer's Patti that has since been deleted (no Patti pays for it now): open again, so it can be corrected.
  if (a.status === 'closed' && a.closeReason === 'sold' && ['approved', 'billed'].includes(a.entryStatus) && !(await arrivalInPatti(a)))
    a = await VegArrival.findOneAndUpdate({ id: a.id, status: 'closed' }, { $set: { status: 'open', closeReason: '', closedBy: '', closedAt: '' } }, { new: true }).lean() || a;
  await S.assertDate(req.user, 'veg', a.date, 'Changes to arrivals');
  // Closed as sold by a farmer's Patti that still pays for it: its billed lines are corrected through their bill, and the bill edit takes the Patti with it.
  const soldClosed = a.status === 'closed' && a.closeReason === 'sold' && ['approved', 'billed'].includes(a.entryStatus) && a.lines.some(l => l.billStatus === 'billed');
  const approved = ['approved', 'billed'].includes(a.entryStatus) && (a.status === 'open' || soldClosed);   // billed too: a billed line's kg and price change with its bill
  // Who corrects: an approved arrival, the Vegetable admin; a submitted one, whoever checks and approves arrivals, or whoever entered it on the same day (the counter or collector fixes their own entry).
  const ownToday = a.createdBy === by && a.date === today() && a.entryStatus === 'submitted';
  const vegHead = require('../services/pastDate').superFor(req.user, 'veg');   // the Super Admin or the Vegetable Head: any arrival, billed and in a Patti too
  if (approved && !vegHead && !has(req, 'vegapprove') && !require('../services/vegInput').dayEdit(req, a.date)) fail('Correcting an approved arrival is for the Vegetable admin', 403);
  if (!approved && !vegHead && !has(req, 'vegarrivalapprove') && !ownToday && !require('../services/vegInput').dayEdit(req, a.date)) fail('Checking a submitted arrival is for whoever approves arrivals (or whoever entered it, on the same day)', 403);
  // A wrong arrival date is corrected too (an earlier day as for any entry: the Super Admin, or a past-date approval for that day; the day must be open).
  const date = b.date !== undefined && String(b.date).trim() !== '' ? await arrivalDate(b.date, 'The arrival date') : a.date;
  if (date !== a.date) { await S.assertDate(req.user, 'veg', date, 'Arrivals'); await S.assertDayOpen(date, req.user); }
  if (!(approved || (a.entryStatus === 'submitted' && a.status === 'pending'))) fail(a.entryStatus === 'draft' ? 'A draft is changed by whoever entered it' : 'Only a submitted or approved arrival can be corrected (one closed for another reason is opened again first)', 409);
  const vendor = b.vendorId !== undefined ? await vendorOf(b.vendorId, true) : await vendorOf(a.vendorId, false);
  const lines = await readLines(b.lines !== undefined ? b.lines : a.lines.map(l => ({ ...l, qty: l.qtyMilli / 1000, rate: l.ratePaise / 100, perBox: l.perBoxMilli ? l.perBoxMilli / 1000 : '', returns: l.returnsCount, rejected: (l.rejectedMilli || 0) / 1000 })), true, { needPrice: approved });
  await healPaidPatti([a]);   // a link to a cancelled Patti does not hold the line
  // Sold and in a farmer's Patti: only its billed lines change (their bill and the Patti follow); its other lines stay as they are and no vegetable is added.
  if (soldClosed) {
    const was = new Map(a.lines.map(l => [l.lineId, l]));
    for (const l of lines) {
      const o = was.get(l.lineId);
      if (!o) fail(`This arrival is sold and paid in a farmer's Patti: a new vegetable (${l.itemName}) cannot be added to it. Enter it as a new arrival.`, 409, { code: 'paid_in_patti' });
      if (o.billStatus !== 'billed' && (l.itemId !== o.itemId || l.qtyMilli !== o.qtyMilli || (l.rejectedMilli || 0) !== (o.rejectedMilli || 0) || l.ratePaise !== o.ratePaise || (l.customerId || '') !== (o.customerId || '')))
        fail(`This arrival is sold and paid in a farmer's Patti: only its billed vegetables can be corrected (${o.itemName} is not billed).`, 409, { code: 'paid_in_patti' });
    }
    if (a.lines.some(o => !lines.some(l => l.lineId === o.lineId))) fail('This arrival is sold and paid in a farmer\'s Patti: a vegetable cannot be taken off it. Delete its bill (or the Patti) first.', 409, { code: 'paid_in_patti' });
  }
  const old = new Map(a.lines.map(l => [l.lineId, l]));
  // A line paid in a farmer's Patti (paid whole on it, or its deleted bill's sale): its vegetable and kg stay, and so do the vendor and the date; its price, buyer and remarks may change.
  for (const o of a.lines.filter(x => x.paidPattiId)) {
    const l = lines.find(x => x.lineId === o.lineId);
    if (!l || l.itemId !== o.itemId || l.qtyMilli !== o.qtyMilli || (l.rejectedMilli || 0) !== (o.rejectedMilli || 0) || date !== a.date || vendor.id !== a.vendorId)
      fail(`${o.itemName} is paid in a farmer's Patti: its vegetable, kg, vendor and date stay. Cancel that Patti first to change them.`, 409, { code: 'paid_in_patti' });
  }
  // Kg already sold on Retail bills stays with its line, and a line is never corrected below it (or removed while it has sales).
  for (const l of lines) { const o = old.get(l.lineId); l.retailSoldMilli = o && o.itemId === l.itemId ? o.retailSoldMilli || 0 : 0; if (accepted(l) < l.retailSoldMilli) fail(`${V.qtyText(l.retailSoldMilli)} kg of ${l.itemName} is already sold on Retail bills: the kg less rejected cannot be less than that`, 409); }
  if (a.lines.some(o => (o.retailSoldMilli || 0) > 0 && !lines.some(l => l.lineId === o.lineId && l.itemId === o.itemId))) fail('A vegetable of this arrival is already sold on Retail bills: it cannot be removed or changed', 409);
  // Billed lines change too, and their bill follows: kg, price, vegetable and rejected kg through Invoice edit (its stock and the farmer's Patti with it);
  // a new buyer takes the line off its bill (the bill cancelled when it was its only row) and bills it to the new buyer, on the same date. The vendor and the
  // date of a billed arrival stay (they are the farmer's Patti's). Lines not billed are corrected as before.
  const billedOld = approved ? a.lines.filter(l => l.billStatus) : [], billedIds = new Set(billedOld.map(l => l.lineId)), billEdits = [], moves = [];
  let dateMove = null;
  if (billedOld.length) {
    if (date !== a.date) dateMove = await planBilledDate(a, date, req);   // its bills, the money received with them and its stock move with it (checked first)
    // A wrong farmer is corrected while no farmer's Patti pays for any of it (lines paid whole in a Patti are refused above): its stock, Retail sales and
    // write-offs follow the new farmer below, so their sales go into the new farmer's Patti; the bills stay as they are (they are the buyers').
    if (vendor.id !== a.vendorId && await arrivalInPatti(a)) fail('Some of this arrival\'s sales are paid in a farmer\'s Patti: its farmer stays. Cancel that Patti first to change it.', 409, { code: 'paid_in_patti' });
    for (const o of billedOld) {
      const l = lines.find(x => x.lineId === o.lineId), on = o.invoiceNo ? ` (on ${o.invoiceNo})` : '';
      if (!l) fail(`${o.itemName}${on} is billed: delete its bill first to take it off the arrival`, 409, { code: 'billed_lines' });
      if (o.billStatus !== 'billed') {
        if (l.qtyMilli !== o.qtyMilli || l.ratePaise !== o.ratePaise || l.itemId !== o.itemId || (l.customerId || '') !== (o.customerId || '') || (l.rejectedMilli || 0) !== (o.rejectedMilli || 0))
          fail(`${o.itemName} is marked not billed (all rejected): bill it from Billing to change it`, 409, { code: 'billed_lines' });
        continue;
      }
      const buyerMoved = (l.customerId || '') !== (o.customerId || ''), rejMoved = (l.rejectedMilli || 0) !== (o.rejectedMilli || 0);
      if ((o.rejectedBilledMilli || 0) > 0 && (buyerMoved || rejMoved || l.itemId !== o.itemId)) fail(`${o.itemName}${on}: its rejected kg is billed too, so its buyer, vegetable and rejected kg change only after that bill is deleted`, 409, { code: 'billed_lines' });
      if (accepted(l) <= 0) fail(`${o.itemName}${on}: the kg cannot go down to the rejected kg while it is billed`, 409);
      if (l.qtyMilli !== o.qtyMilli || l.ratePaise !== o.ratePaise || l.itemId !== o.itemId || rejMoved) billEdits.push({ o, l });
      if (buyerMoved) moves.push({ o, l });
    }
  }
  // Approved, not billed: prices, buyers and remarks change in place. A change of the vendor, the vegetables or the kg remakes its stock (the old stock is
  // taken back and new stock made, in one step), while that stock is untouched.
  let oldBatches = null, items = null, remake = null;
  if (approved && billedOld.length) {
    // Part billed: the billed lines keep their stock; a line not billed whose vegetable or kg changes (or that is taken off) has its own stock remade, while it is untouched.
    const changedU = lines.filter(l => { if (billedIds.has(l.lineId)) return false; const o = old.get(l.lineId); return !o || o.itemId !== l.itemId || accepted(o) !== accepted(l); });
    const goneU = a.lines.filter(o => !o.billStatus && o.batchId && (!lines.some(l => l.lineId === o.lineId) || changedU.some(c => c.lineId === o.lineId)));
    for (const l of lines) if (!changedU.includes(l)) l.batchId = (old.get(l.lineId) || {}).batchId || '';
    if (changedU.length || goneU.length) {
      oldBatches = await VegBatch.find({ id: { $in: goneU.map(o => o.batchId) }, status: 'open' }).lean();
      const moved = await VegMove.exists({ batchId: { $in: oldBatches.map(b => b.id) }, type: { $nin: ['purchase', 'reversal'] }, reversedBy: '' });
      if (moved || oldBatches.some(b => b.availableMilli !== b.inMilli)) fail('The stock of a vegetable not billed yet is already sold, moved or written off: only its price, buyer and remarks can be changed now.', 409, { code: 'stock_used' });
      items = new Map((await VegItem.find({ id: { $in: changedU.map(l => l.itemId) } }).lean()).map(i => [i.id, i]));
      for (const l of changedU) { if (!items.has(l.itemId)) fail(`${l.itemName} is no longer in the vegetables list`, 409); l.batchId = ''; }
      remake = new Set(changedU.map(l => l.lineId));
    }
  } else if (approved) {
    const same = date === a.date && vendor.id === a.vendorId && lines.length === a.lines.length && lines.every(l => { const o = old.get(l.lineId); return o && o.itemId === l.itemId && accepted(o) === accepted(l); });
    if (same) for (const l of lines) l.batchId = old.get(l.lineId).batchId || '';
    else {
      try { oldBatches = await untouchedBatches(a); } catch (e) {
        if (e.extra && e.extra.code === 'stock_used') fail('Some of this arrival\'s stock is already sold, moved or written off: only the prices, buyers and remarks can be changed now, not the date, vendor, vegetables or kg.', 409, { code: 'stock_used' });
        throw e;
      }
      items = new Map((await VegItem.find({ id: { $in: lines.map(l => l.itemId) } }).lean()).map(i => [i.id, i]));
      for (const l of lines) { if (!items.has(l.itemId)) fail(`${l.itemName} is no longer in the vegetables list`, 409); l.batchId = ''; }
    }
  }
  for (const l of lines) { const o = old.get(l.lineId); if (o && o.paidPattiId) l.paidPattiId = o.paidPattiId; }   // still paid in its farmer's Patti after the correction
  const next = { vendorId: vendor.id, note: b.note !== undefined ? text(b.note, 200) : a.note, lines, date };
  const names = new Map((await VegParty.find({ id: { $in: [a.vendorId, vendor.id, ...a.lines.map(l => l.customerId), ...lines.map(l => l.customerId)].filter(Boolean) } }).select('id name shopNo').lean()).map(p => [p.id, p]));
  const changes = changesOf(a, next, names);
  if (!changes.length) fail('Nothing was changed');
  if (dateMove) for (const x of dateMove.plan) changes.push(`Bill ${x.inv.invoiceNo} moved to ${x.to}${x.pays.length ? ` with the money received on it (${x.pays.map(p => p.no || '').filter(Boolean).join(', ') || x.pays.length + ' payment(s)'})` : ''}`);
  // A new buyer for a billed line: their credit limit and the bill's day are checked before anything is changed (so the line never ends up off its bill).
  for (const { o, l } of moves) {
    if (!l.customerId) continue;
    const inv = await VegInvoice.findOne({ id: o.invoiceId }).select('date').lean();
    if (inv) await S.assertDayOpen(inv.date, req.user);
    const c = await VegParty.findOne({ id: l.customerId, kind: 'customer' }).lean() || fail('Choose the new buyer from the customers', 404);
    await assertCredit(req, c, V.lineAmount(accepted(l), l.ratePaise !== o.ratePaise ? l.ratePaise : o.billedRatePaise || l.ratePaise));
  }
  let cur = a;
  if (billEdits.length) {
    const sell = require('./vegSalesController'), byInv = new Map();
    for (const x of billEdits) byInv.set(x.o.invoiceId, [...(byInv.get(x.o.invoiceId) || []), x]);
    for (const [invId, list] of byInv) {
      const inv = await VegInvoice.findOne({ id: invId }).lean();
      if (!inv || inv.status !== 'posted') fail(`${list[0].o.itemName}: its bill ${list[0].o.invoiceNo} is not posted. Open the arrival again.`, 409);
      const body = { reason: `Arrival ${a.no} corrected: ${reason}`.slice(0, 200), lines: list.map(({ o, l }) => {
        const il = inv.lines.find(x => (x.parts || []).some(pt => pt.batchId === o.batchId)) || fail(`${o.itemName}: its line on ${inv.invoiceNo} is not found`, 409);
        return { lineId: il.lineId, qty: String(accepted(l) / 1000), rate: String((l.ratePaise !== o.ratePaise ? l.ratePaise : il.ratePaise) / 100), discount: String((il.discountPaise || 0) / 100), ...(l.itemId !== o.itemId ? { itemId: l.itemId } : {}) };
      }) };
      const out = { locals: {}, status() { return this; }, json(x) { this.body = x; return x; } };
      await sell.editInvoice({ params: { id: invId }, body, user: req.user, headers: req.headers, get: h => req.get(h), fromArrival: true }, out);
      changes.push(`Bill ${inv.invoiceNo} changed with it`);
    }
  }
  const moved = [];   // lines taken off their bill for a new buyer: { lineId, customerId, ratePaise, date, from }
  if (moves.length) {
    const sell = require('./vegSalesController'), byInv = new Map();
    for (const x of moves) byInv.set(x.o.invoiceId, [...(byInv.get(x.o.invoiceId) || []), x]);
    for (const [invId, list] of byInv) {
      const inv = await VegInvoice.findOne({ id: invId }).lean();
      if (!inv || inv.status !== 'posted') fail(`${list[0].o.itemName}: its bill ${list[0].o.invoiceNo} is not posted. Open the arrival again.`, 409);
      const rows = list.map(({ o }) => (inv.lines.find(x => (x.parts || []).some(pt => pt.batchId === o.batchId)) || fail(`${o.itemName}: its line on ${inv.invoiceNo} is not found`, 409)).lineId);
      const why = `Arrival ${a.no}: buyer changed: ${reason}`.slice(0, 200), out = { locals: {}, status() { return this; }, json(x) { this.body = x; return x; } };
      if (rows.length >= inv.lines.length) await sell.cancelCore({ ...req, user: req.user, get: h => req.get(h) }, inv, why);   // its only rows: the bill is cancelled
      else await sell.editInvoice({ params: { id: invId }, body: { reason: why, remove: rows }, user: req.user, headers: req.headers, get: h => req.get(h), fromArrival: true }, out);
      changes.push(`${list.map(x => x.o.itemName).join(', ')} taken off bill ${inv.invoiceNo}${rows.length >= inv.lines.length ? ' (bill cancelled)' : ''}`);
      for (const { o, l } of list) moved.push({ lineId: o.lineId, customerId: l.customerId, ratePaise: l.ratePaise !== o.ratePaise ? l.ratePaise : o.billedRatePaise || l.ratePaise, date: inv.date, from: inv.invoiceNo });
    }
  }
  // Mudakku or Good changed on a billed line (moved to the other lot of the load, say): its bill line is marked to match, as Billing marks it.
  const mud = q => ['poor', 'average'].includes(q);
  for (const o of billedOld.filter(o => o.billStatus === 'billed' && o.invoiceId && o.batchId)) {
    const l = lines.find(x => x.lineId === o.lineId);
    if (!l || moves.some(m => m.o.lineId === o.lineId) || (mud(l.quality) === mud(o.quality) && l.itemId === o.itemId)) continue;   // a new vegetable on the bill loses its mark: set again
    const inv = await VegInvoice.findOne({ id: o.invoiceId, status: 'posted' }).lean(), il = inv && inv.lines.find(x => (x.parts || []).some(pt => pt.batchId === o.batchId));
    if (!il) continue;
    await VegInvoice.updateOne({ id: inv.id }, { $set: { 'lines.$[l].grade': mud(l.quality) ? 'Mudakku' : '' } }, { arrayFilters: [{ 'l.lineId': il.lineId }] });
    if (mud(l.quality) !== mud(o.quality)) changes.push(`${o.itemName} on bill ${inv.invoiceNo}: ${mud(l.quality) ? 'Mudakku' : 'Good'}`);
  }
  if (billEdits.length || moves.length) {
    cur = await VegArrival.findOne({ id: a.id }).lean();
    const now = new Map(cur.lines.map(l => [l.lineId, l]));
    for (const l of lines) {
      const o2 = billedIds.has(l.lineId) && now.get(l.lineId), o = old.get(l.lineId);
      if (o2) Object.assign(l, { ...o2, ratePaise: l.ratePaise, perBoxMilli: l.perBoxMilli, trays: l.trays, bags: l.bags, cashPayMode: l.cashPayMode, returnsCount: l.returnsCount, quality: l.quality, remarks: l.remarks, qtyMilli: l.qtyMilli, rejectedMilli: l.rejectedMilli,
        loadId: l.loadId, loadLineId: l.loadLineId, loadUnit: l.loadUnit,   // the load line chosen now (a billed line may move to another lot of the load)
        customerId: l.customerId, shopNo: l.shopNo, ...(o2.billStatus ? { billedRatePaise: l.ratePaise !== o.ratePaise ? l.ratePaise : o2.billedRatePaise } : {}) });
    }
  } else for (const l of lines) { const o = billedIds.has(l.lineId) && old.get(l.lineId); if (o) Object.assign(l, { ...o, ratePaise: l.ratePaise, perBoxMilli: l.perBoxMilli, trays: l.trays, bags: l.bags, cashPayMode: l.cashPayMode, returnsCount: l.returnsCount, quality: l.quality, remarks: l.remarks, loadId: l.loadId, loadLineId: l.loadLineId, loadUnit: l.loadUnit }); }
  await loadPlan(vendor.id, lines, req.user, date); await LS.sync(live(cur), lines, { by, what: 'Arrival ' + a.no + ' corrected' });   // load stock follows the corrected lines
  const at = stamp(), req0 = a.correctionRequest || {};
  const set = { ...next, updatedBy: by, ...(req0.status === 'open' ? { 'correctionRequest.status': 'done', 'correctionRequest.answer': reason, 'correctionRequest.answeredBy': by, 'correctionRequest.answeredAt': at } : {}) };
  const won = await VegArrival.findOneAndUpdate({ id: a.id, entryStatus: cur.entryStatus, status: cur.status, updatedAt: cur.updatedAt }, { $set: set, $push: { history: { kind: 'corrected', at, by, reason, changes } } }, { new: true }).lean();
  if (!won) { await LS.sync(lines, live(cur)); fail('This arrival was changed a moment ago. Open it again.', 409); }
  let done = won;
  if (oldBatches) {   // its stock remade for the corrected lines
    const put = async () => { await VegArrival.updateOne({ id: a.id }, { $set: { vendorId: cur.vendorId, note: cur.note, lines: cur.lines, date: cur.date }, $pull: { history: { kind: 'corrected', at } } }); await LS.sync(lines, live(cur)).catch(() => {}); };
    try { await takeBack(oldBatches, 'Arrival corrected: ' + reason, by); } catch (e) { await put(); throw e; }
    const fresh = won.lines.map(l => ({ ...l }));
    try { await makeStock(won, remake ? fresh.filter(l => remake.has(l.lineId)) : fresh, items, by, 'Correction not finished'); } catch (e) {
      for (const b of oldBatches) {   // the old stock back as it was
        await VegBatch.updateOne({ id: b.id }, { $set: { status: 'open' } });
        await S.moveStock({ batchId: b.id, qtyMilli: b.inMilli, type: 'adjust_in', date: a.date, ref: { kind: 'arrival', id: a.id, no: a.no }, reason: 'Correction not finished', by });
      }
      await put(); throw e;
    }
    done = await VegArrival.findOneAndUpdate({ id: a.id }, { $set: { lines: fresh } }, { new: true }).lean();
  }
  // A billed arrival's date corrected: each of its bills moves to the new date (its stock and tray movements with it, Invoice edit), the money received on the bill
  // on the bill's day moves with it, and the arrival's own stock is dated again. All of it was checked before anything was saved (planBilledDate).
  if (dateMove) {
    const sell = require('./vegSalesController');
    for (const x of dateMove.plan) {
      const out = { locals: {}, status() { return this; }, json(v) { this.body = v; return v; } };
      await sell.editInvoice({ params: { id: x.inv.id }, body: { reason: `Arrival ${a.no}: date corrected to ${date}: ${reason}`.slice(0, 200), date: x.to }, user: req.user, headers: req.headers, get: h => req.get(h), fromArrival: true, withArrivalDate: true }, out);
      if (x.pays.length) await VegPayment.updateMany({ id: { $in: x.pays.map(p => p.id) }, status: 'posted', date: x.inv.date }, { $set: { date: x.to } });
    }
    await VegBatch.updateMany({ id: { $in: dateMove.batchIds }, date: a.date }, { $set: { date } });
    await VegMove.updateMany({ batchId: { $in: dateMove.batchIds }, 'ref.kind': 'arrival', 'ref.id': a.id, date: a.date }, { $set: { date } });
    done = await VegArrival.findOne({ id: a.id }).lean();
  }
  // The lines given a new buyer are billed to that buyer, on the date of the bill they came off.
  for (const m of moved.filter(x => x.customerId)) {
    const out = { locals: {}, status() { return this; }, json(x) { this.body = x; return x; } };
    await exports.bill({ body: { date: m.date, lines: [{ id: a.id, lineId: m.lineId, rate: String(m.ratePaise / 100) }], reason: `Arrival ${a.no}: buyer changed: ${reason}`.slice(0, 200) }, user: req.user, headers: req.headers, get: h => req.get(h) }, out);
    const nb = out.body && out.body.invoices && out.body.invoices[0];
    if (nb) changes.push(`Billed to the new buyer on ${nb.invoiceNo} (was on ${m.from})`);
  }
  if (moved.length) done = await VegArrival.findOne({ id: a.id }).lean();
  if (billedOld.length && vendor.id !== a.vendorId) await moveToFarmer(a, vendor.id);   // a billed arrival's farmer corrected: its stock follows
  res.locals.audit = { entityId: a.id, previous: { status: a.entryStatus, lines: a.lines.length }, next: { no: a.no, status: a.entryStatus, changes, ...(date !== a.date ? { date } : {}), ...(oldBatches ? { stockRemade: true } : {}) }, reason };
  res.json(await entryView(done));
};

// A billed arrival's date corrected (the Arrival's Correct…): what moves with it, checked before anything is saved. Each bill of the arrival dated on the arrival's day
// (or before the new date) moves to the new date; a bill dated later than the new date stays. The money received on a bill on the bill's own day (a CASH BILL is paid
// in full when it is made) moves with it; money received on another day stays where it is, and is refused when it would then be before its bill. Refused (the date
// stays): any of it paid in a farmer's Patti (the Patti's date), sold on Retail bills, goods returned on a bill, a bill made from a day's Sales entry, a bill that also
// holds another arrival that came after the new date, or stock of it used anywhere but on these bills. Both days must be open. Answers { plan: [{ inv, to, pays }], batchIds }.
async function planBilledDate(a, date, req) {
  if (await arrivalInPatti(a)) fail('Some of this arrival is paid in a farmer\'s Patti: its date stays (it is the Patti\'s). Cancel that Patti first to change it.', 409, { code: 'paid_in_patti' });
  if (a.lines.some(l => (l.retailSoldMilli || 0) > 0)) fail('Some of this arrival is sold on Retail bills: its date stays. Take those sales off first to change it.', 409, { code: 'billed_lines' });
  const invIds = [...new Set(a.lines.filter(l => l.billStatus === 'billed' && l.invoiceId).map(l => l.invoiceId))];
  const invs = await VegInvoice.find({ id: { $in: invIds }, status: 'posted' }).lean(), batchIds = await batchesOfArrival(a);
  const used = await VegMove.findOne({ batchId: { $in: batchIds }, reversedBy: '', type: { $ne: 'reversal' },
    $nor: [{ type: 'purchase', 'ref.kind': 'arrival', 'ref.id': a.id }, { 'ref.kind': 'invoice', 'ref.id': { $in: invIds } }] }).select('type ref').lean();
  if (used) fail(`Some of this arrival's stock is ${used.type === 'sale' ? 'sold on another bill' : 'moved or written off'}${used.ref && used.ref.no ? ` (${used.ref.no})` : ''}: its date stays.`, 409, { code: 'stock_used' });
  const plan = [];
  for (const inv of invs) {
    const to = inv.date === a.date || inv.date < date ? date : inv.date;
    if (to === inv.date) continue;
    if ((inv.saleLineIds || []).length && inv.note !== 'Retail bill') fail(`Bill ${inv.invoiceNo} is made from the Sales entry of its day: change the date there`, 409, { code: 'billed_lines' });
    const others = (inv.arrivalLines || []).filter(r => r.arrivalId !== a.id).map(r => r.arrivalId);
    const late = others.length ? await VegArrival.findOne({ id: { $in: others }, date: { $gt: to } }).select('no date').lean() : null;
    if (late) fail(`Bill ${inv.invoiceNo} also holds arrival ${late.no} of ${late.date}: it cannot be dated before that`, 409, { code: 'billed_lines' });
    if (await VegReturn.exists({ invoiceId: inv.id, status: 'posted' })) fail(`Goods were returned on bill ${inv.invoiceNo}: reverse the return first, then change the date`, 409, { code: 'billed_lines' });
    const pays = await VegPayment.find({ invoiceId: inv.id, status: 'posted' }).select('id no date amountPaise').lean();
    const early = pays.find(p => p.date !== inv.date && p.date < to);
    if (early) fail(`Money was received on bill ${inv.invoiceNo} on ${early.date}${early.no ? ` (${early.no})` : ''}, before the new date: reverse that payment first`, 409, { code: 'billed_lines' });
    await S.assertDayOpen(inv.date, req.user); await S.assertDayOpen(to, req.user);
    plan.push({ inv, to, pays: pays.filter(p => p.date === inv.date) });
  }
  return { plan, batchIds };
}

// An arrival's stock batches, and the batches split from them (an opened bag or box), at any depth.
async function batchesOfArrival(a) {
  let ids = (await VegBatch.find({ arrivalId: a.id }).select('id').lean()).map(b => b.id), next = ids;
  while (next.length) { next = (await VegBatch.find({ parentBatchId: { $in: next }, id: { $nin: ids } }).select('id').lean()).map(b => b.id); ids = [...ids, ...next]; }
  return ids;
}
// Some of the arrival's stock is sold on a bill that a farmer's Patti (draft or confirmed) pays for, or a line of it is paid whole in one.
async function arrivalInPatti(a) {
  if (a.lines.some(l => l.paidPattiId)) return true;
  const ids = await batchesOfArrival(a), moves = (await VegMove.find({ batchId: { $in: ids } }).select('id').lean()).map(m => m.id);
  if (moves.length && await VegPatti.exists({ status: { $ne: 'cancelled' }, 'saleRefs.moveId': { $in: moves } })) return true;
  const onBills = (await VegInvoice.find({ status: 'posted', 'lines.parts.batchId': { $in: ids } }).select('lines.parts').lean())
    .flatMap(i => i.lines.flatMap(l => l.parts || [])).filter(pt => ids.includes(pt.batchId) && pt.pattiId).map(pt => pt.pattiId);
  return !!(onBills.length && await VegPatti.exists({ id: { $in: onBills }, status: { $ne: 'cancelled' } }));
}
// The farmer of a billed arrival corrected: its stock batches, the Retail bill lines sold from it and its write-offs are the new farmer's.
async function moveToFarmer(a, vendorId) {
  const ids = await batchesOfArrival(a);
  await VegBatch.updateMany({ id: { $in: ids } }, { $set: { vendorId } });
  await VegDaySale.updateMany({ arrivalId: a.id }, { $set: { vendorId } });
  await VegWastage.updateMany({ batchId: { $in: ids } }, { $set: { vendorId } });
}

// POST /veg/arrival-entries/:id/request-correction { reason }: the counter (who cannot change a submitted arrival) asks an approver to correct it.
exports.requestCorrection = async (req, res) => {
  const a = await entry404(req.params.id, req), by = req.user.username, reason = reason5(req.body.reason, 'Say what should be corrected');
  if (!['submitted', 'approved'].includes(a.entryStatus) || a.status === 'cancelled') fail(a.entryStatus === 'draft' ? 'A draft can still be changed: open it and change it' : 'This arrival cannot be corrected any more', 409);
  const at = stamp();
  const won = await VegArrival.findOneAndUpdate({ id: a.id, 'correctionRequest.status': { $ne: 'open' } },
    { $set: { correctionRequest: { status: 'open', reason, by, at, answer: '', answeredBy: '', answeredAt: '' } }, $push: { history: { kind: 'correction_asked', at, by, reason, changes: [] } } }, { new: true }).lean();
  if (!won) fail('A correction is already asked for this arrival', 409);
  res.locals.audit = { entityId: a.id, next: { no: a.no, asked: reason } };
  res.json(redact(req, await entryView(won)));
};

// POST /veg/arrival-entries/:id/dismiss-request { reason }: an approver answers the counter's request without changing the arrival.
exports.dismissRequest = async (req, res) => {
  const a = await entry404(req.params.id), by = req.user.username, reason = reason5(req.body.reason, 'Give the answer for the counter');
  const at = stamp();
  const won = await VegArrival.findOneAndUpdate({ id: a.id, 'correctionRequest.status': 'open' },
    { $set: { 'correctionRequest.status': 'dismissed', 'correctionRequest.answer': reason, 'correctionRequest.answeredBy': by, 'correctionRequest.answeredAt': at }, $push: { history: { kind: 'request_dismissed', at, by, reason, changes: [] } } }, { new: true }).lean();
  if (!won) fail('There is no open request on this arrival', 409);
  res.locals.audit = { entityId: a.id, next: { no: a.no, asked: a.correctionRequest.reason, answer: reason }, reason };
  res.json(await entryView(won));
};

// ---------------- Billing approved arrivals

const billedAll = a => a.lines.every(l => ['billed', 'not_billed', 'in_patti'].includes(l.billStatus));

// The buyer of an arrival line as Billing sees it: { customerId, buyer, buyerActive }, and badBuyer when the line names someone who is not a customer.
const buyerOf = (l, nm) => {
  if (!l.customerId) return { customerId: '', buyer: '', buyerActive: true };
  const p = nm.get(l.customerId);
  if (!p || p.kind !== 'customer') return { customerId: '', buyer: '', buyerActive: true, badBuyer: p ? `${p.name} is not a customer` : 'the buyer entered was removed' };
  return { customerId: l.customerId, buyer: p.name || '', buyerActive: p.active !== false };
};
// GET /veg/arrival-entries/to-bill?customerId&vendorId&arrivalId: every approved line not billed yet, with its stock left, for the billing screen.
exports.toBill = async (req, res) => {
  const f = { entryStatus: 'approved', status: 'open' };
  if (req.query.vendorId) f.vendorId = String(req.query.vendorId);
  if (req.query.arrivalId) f.id = { $in: String(req.query.arrivalId).split(',').filter(Boolean) };
  if (req.query.itemId) f['lines.itemId'] = String(req.query.itemId);   // one vegetable   // one arrival, or several (Bill selected from the register)
  const list = await VegArrival.find(f).sort({ date: 1, _id: 1 }).limit(500).lean();
  const ids = [...new Set(list.flatMap(a => [a.vendorId, ...a.lines.map(l => l.customerId)]).filter(Boolean))];
  const [names, batches] = await Promise.all([VegParty.find({ id: { $in: ids } }).select('id name shopNo active kind').lean(), VegBatch.find({ arrivalId: { $in: list.map(a => a.id) }, status: 'open' }).select('id availableMilli').lean()]);
  const nm = new Map(names.map(p => [p.id, p])), left = new Map(batches.map(b => [b.id, b.availableMilli])), gone = await deletedBills(list);
  const rows = list.flatMap(a => a.lines.filter(l => !l.billStatus && !(l.doubleEntry && l.doubleEntry.at) && !(l.retailSoldMilli > 0) && (!req.query.customerId || l.customerId === req.query.customerId) && (!req.query.itemId || l.itemId === String(req.query.itemId))).map(l => ({   // a line partly sold on Retail bills is sold there, not billed here
    id: a.id, no: a.no, date: a.date, vendorId: a.vendorId, vendor: (nm.get(a.vendorId) || {}).name || '', vendorCode: (nm.get(a.vendorId) || {}).shopNo || '', lineId: l.lineId, itemId: l.itemId, itemName: l.itemName,
    qtyMilli: l.qtyMilli, acceptedMilli: accepted(l), rejectedMilli: l.rejectedMilli || 0, quality: l.quality, ratePaise: l.ratePaise, valuePaise: V.lineAmount(accepted(l), l.ratePaise),
    // A buyer that is not a customer (removed, or a farmer chosen by mistake) is shown as no buyer: the shop is chosen here, or the line is left for a Retail bill.
    ...buyerOf(l, nm), shopNo: l.shopNo, trays: l.trays || 0, cashPayMode: l.cashPayMode || '',
    batchId: l.batchId, leftMilli: l.batchId ? Math.max(0, left.get(l.batchId) || 0) : 0, deletedBill: gone.get(a.id + '|' + l.lineId) || null })));
  res.json({ rows, totals: { lines: rows.length, acceptedMilli: rows.reduce((s, r) => s + r.acceptedMilli, 0), valuePaise: rows.reduce((s, r) => s + r.valuePaise, 0) } });
};

// Puts claimed lines back to "not billed" (a billing that could not finish).
const release = (claims, token) => Promise.all(claims.map(c => VegArrival.updateOne({ id: c.id }, { $set: { 'lines.$[l].billStatus': '', 'lines.$[l].invoiceId': '' } }, { arrayFilters: [{ 'l.lineId': c.lineId, 'l.invoiceId': token }] })));
// Takes back a batch made a moment ago for rejected kg that is billed (its purchase reversed, the batch cancelled).
async function dropBatch(batchId, reason, by) {
  for (const m of await VegMove.find({ batchId, type: 'purchase', reversedBy: '' }).lean()) await S.reverseMove(m.id, { reason, by });
  await VegBatch.updateOne({ id: batchId }, { $set: { status: 'cancelled' } });
}
// Undoes an invoice made a moment ago by a billing that could not finish.
async function undoInvoice(inv, by) {
  for (const l of inv.lines) for (const p of l.parts) if (p.moveId) await S.reverseMove(p.moveId, { reason: 'Billing not saved', by });
  await S.reverseTraysOf(inv.id, { reason: 'Billing not saved', by });
  await VegPayment.updateMany({ invoiceId: inv.id, status: 'posted' }, { $set: { status: 'reversed', reversedDate: today(), reverseReason: 'Billing not saved', reversedBy: by } });
  await VegInvoice.updateOne({ id: inv.id }, { $set: { status: 'cancelled', cancelReason: 'Billing not saved', cancelledBy: by, cancelledAt: stamp() } });
}

// POST /veg/arrival-entries/bill { date?, lines: [{ id, lineId, rate?, mode?: 'credit'|'cash', payMode?: 'cash'|'upi'|'bank'|'other', customerId?, cashBill?, rejectedRate?, noBill? }], reason? }
// Bills approved arrival lines: one invoice per buyer (and cash / credit), each line from its own batch at the arrival's price per kg. A different
// selling price, billing the rejected kg (rejectedRate) and marking a line all rejected as not billed (noBill) are an approver's decision, with a
// reason. Every line is claimed first (one atomic step each: a line already billed, or being billed this moment, is refused); if anything fails,
// the invoices made are undone and the lines freed, so nothing is billed half or twice.
exports.bill = async (req, res) => {
  const b = req.body, by = req.user.username, raw = Array.isArray(b.lines) ? b.lines : [], approver = has(req, 'vegapprove'), date = dateOf(b.date, 'The bill date');
  if (!raw.length) fail('Choose the lines to bill');
  if (raw.length > 200) fail('At most 200 lines at a time');
  const arrivals = new Map((await VegArrival.find({ id: { $in: [...new Set(raw.map(r => String(r && r.id || '')))] } }).lean()).map(a => [a.id, a]));
  const items = new Map((await VegItem.find({ id: { $in: [...arrivals.values()].flatMap(a => a.lines.map(l => l.itemId)) } }).lean()).map(i => [i.id, i]));
  // The buyers named on the lines that are really customers (one entered as a farmer by mistake, or removed, is treated as no buyer: the shop is chosen at Billing).
  const realBuyers = new Set((await VegParty.find({ id: { $in: [...arrivals.values()].flatMap(a => a.lines.map(l => l.customerId)).filter(Boolean) }, kind: 'customer' }).select('id').lean()).map(p => p.id));
  const plan = [], seen = new Set();
  let decided = false, cashParty = null;
  // The shop's CASH BILL customer chosen as a line's buyer (from the customer list): billed as a CASH BILL, paid in full now, never credit.
  const cashId = ((await VegParty.findOne({ kind: 'customer', shopNo: 'CASH' }).select('id').lean()) || {}).id || '';
  for (const [i, r] of raw.entries()) {
    const n = `Line ${i + 1}`, a = arrivals.get(String(r && r.id || ''));
    if (!a || !a.entryStatus) fail(`${n}: no such arrival`, 404);
    if (a.entryStatus !== 'approved' || a.status !== 'open') fail(`${n}: arrival ${a.no} is ${a.entryStatus === 'billed' ? 'already billed' : 'not approved'}`, 409);
    const l = a.lines.find(x => x.lineId === String(r.lineId || '')) || fail(`${n}: no such line on arrival ${a.no}`, 404);
    if (seen.has(a.id + l.lineId)) fail(`${n}: the same line twice`); seen.add(a.id + l.lineId);
    if (l.billStatus) fail(`${n}: ${l.itemName} of ${a.no} is already billed`, 409, { code: 'already_billed' });
    if (l.doubleEntry && l.doubleEntry.at) fail(`${n}: ${l.itemName} of ${a.no} is marked a double entry (Pending Pattis): unmark it first`, 409, { code: 'double_entry' });
    if (r.noBill) {
      if (accepted(l) > 0) fail(`${n}: only a line all rejected can be marked not billed`);
      if (!approver) fail('Only an approver decides about rejected vegetables', 403);
      decided = true; plan.push({ a, l, noBill: true }); continue;
    }
    const ratePaise = blank(r.rate) ? l.ratePaise : money(r.rate, `the price on line ${i + 1}`);
    if (ratePaise !== l.ratePaise) { if (!approver) fail('Only an approver changes the selling price of an arrival', 403); decided = true; }
    let rejectedRatePaise = 0;
    if (!blank(r.rejectedRate)) {
      if (!approver) fail('Only an approver decides to bill rejected vegetables', 403);
      if (!(l.rejectedMilli > 0)) fail(`${n}: ${l.itemName} has no rejected kg`);
      rejectedRatePaise = money(r.rejectedRate, `the rejected kg price on line ${i + 1}`); decided = true;
    }
    if (accepted(l) <= 0 && !rejectedRatePaise) fail(`${n}: ${l.itemName} of ${a.no} is all rejected: bill the rejected kg or mark it not billed (an approver)`);
    // A line entered without a buyer is billed to the shop chosen here, or as a CASH BILL (cashBill: no customer name, paid in full now, as on the Retail bill).
    // A CASH BILL chosen at the counter (cashPayMode) stays one unless a shop is chosen here.
    const named = l.customerId && realBuyers.has(l.customerId) ? l.customerId : '', own = named === cashId ? '' : named;
    const cashBill = named && named === cashId ? !r.customerId || r.customerId === cashId : !own && (r.cashBill === undefined ? !!l.cashPayMode && !r.customerId : !!r.cashBill);
    const customerId = own || (cashBill ? (cashParty = cashParty || await require('./vegDaySheetController').cashCustomer(req)).id : String(r.customerId || ''));
    if (!customerId) fail(`${n}: ${l.itemName} of ${a.no} has no buyer${l.customerId ? ' (the buyer entered is not a customer)' : ''}: choose the shop to bill, or bill it as a CASH BILL`);
    if (!own && !cashBill) {
      const c = await VegParty.findOne({ id: customerId, kind: 'customer' }).lean();
      if (!c) fail(`${n}: ${l.itemName} of ${a.no}: choose the shop from the customers`);
      if (c.active === false) fail(`${n}: ${l.itemName} of ${a.no}: ${c.name} is inactive`);
    }
    if (!items.has(l.itemId)) fail(`${n}: ${l.itemName} is no longer in the vegetables list`, 409);
    // A bill paid now (cash, and always a CASH BILL) takes how it was paid: cash, UPI or bank.
    const mode = cashBill || r.mode === 'cash' || (r.mode === undefined && own && l.cashPayMode) ? 'cash' : 'credit', payMode = PAY_MODES.includes(r.payMode) ? r.payMode : PAY_MODES.includes(l.cashPayMode) ? l.cashPayMode : 'cash';
    plan.push({ a, l, customerId, ratePaise, rejectedRatePaise, mode, payMode: mode === 'cash' ? payMode : '' });
  }
  const reason = decided ? reason5(b.reason, 'Give the reason for the price or rejected-kg decision') : text(b.reason, 200);
  await S.assertDayOpen(date, req.user);
  // Claim every line, one atomic step each.
  const token = 'claim:' + S.newId('bc'), claims = [];
  for (const p of plan) {
    // The line must be unbilled in the query itself (an older arrival has no billStatus yet): matchedCount says whether this request won it.
    const ok = await VegArrival.updateOne({ id: p.a.id, entryStatus: 'approved', status: 'open', lines: { $elemMatch: { lineId: p.l.lineId, billStatus: { $in: ['', null] }, retailSoldMilli: { $in: [0, null] } } } },
      { $set: { 'lines.$[l].billStatus': 'claiming', 'lines.$[l].invoiceId': token } }, { arrayFilters: [{ 'l.lineId': p.l.lineId }] });
    if (!ok.matchedCount) { await release(claims, token); fail(`${p.l.itemName} of ${p.a.no} was billed or changed a moment ago`, 409, { code: 'already_billed' }); }
    claims.push({ id: p.a.id, lineId: p.l.lineId });
  }
  const sell = require('./vegSalesController'), made = [], rejBatches = [], at = stamp(), result = new Map(), overLimits = [];
  const groups = new Map();
  try {
    for (const p of plan.filter(x => !x.noBill)) {
      const k = p.customerId + '|' + p.mode + '|' + p.payMode;
      if (!groups.has(k)) groups.set(k, { customerId: p.customerId, mode: p.mode, payMode: p.payMode, lines: [], refs: [], nos: new Set() });
      const g = groups.get(k);
      if (accepted(p.l) > 0) g.lines.push({ itemId: p.l.itemId, batchId: p.l.batchId, ...(['poor', 'average'].includes(p.l.quality) ? { grade: 'Mudakku' } : {}), qty: (accepted(p.l) / 1000).toFixed(3), rate: (p.ratePaise / 100).toFixed(2) });
      if (p.rejectedRatePaise) {   // the approver's decision: the rejected kg becomes stock of its own (the farmer's) and is billed on its own line
        const settings = await S.vegSettings();
        const rb = await S.newBatch({ item: items.get(p.l.itemId), grade: p.l.grade || 'A', date: p.a.date, source: 'arrival', arrivalId: p.a.id, lineId: p.l.lineId, vendorId: p.a.vendorId, parentBatchId: p.l.batchId || '',
          location: (settings.locations || ['Main'])[0] || 'Main', inMilli: p.l.rejectedMilli, costPaise: 0, moveType: 'purchase', ref: { kind: 'arrival', id: p.a.id, no: p.a.no }, by, entryHeld: true });
        rejBatches.push(rb.id); p.rejectedBatchId = rb.id;
        g.lines.push({ itemId: p.l.itemId, batchId: rb.id, qty: (p.l.rejectedMilli / 1000).toFixed(3), rate: (p.rejectedRatePaise / 100).toFixed(2) });
      }
      g.refs.push({ arrivalId: p.a.id, lineId: p.l.lineId }); g.nos.add(p.a.no); p.group = g;
    }
    for (const g of groups.values()) {
      // A bill that cannot be made says whose bill and which arrivals, so the lot with the problem is found at once.
      const r = await sell.makeInvoice(req, { customerId: g.customerId, date, lines: g.lines, note: 'Arrival ' + [...g.nos].join(', ') }, { allowHeld: true, arrivalLines: g.refs, cash: g.mode === 'cash', retail: g.mode === 'cash' })
        .catch(async e => { const c = await VegParty.findOne({ id: g.customerId }).select('name').lean(); e.message = `Bill for ${c ? c.name : 'the buyer'} (arrival ${[...g.nos].join(', ')}): ${e.message}`; throw e; });
      made.push(r.inv); if (r.overLimit) overLimits.push({ invoiceNo: r.inv.invoiceNo, ...r.overLimit }); g.inv = r.inv; g.customer = r.customer;
      if (g.mode === 'cash') await sell.receive({ customer: r.customer, invoice: r.inv, amountPaise: r.inv.totalPaise, mode: g.payMode || 'cash', reference: '', date, note: 'With ' + r.inv.invoiceNo, by });
    }
  } catch (e) {
    for (const inv of made) await undoInvoice(inv, by);
    for (const id of rejBatches) await dropBatch(id, 'Billing not saved', by);
    await release(claims, token);
    throw e;
  }
  // Mark each line billed (or not billed), and each arrival billed when all its lines are.
  for (const p of plan) {
    const set = p.noBill ? { billStatus: 'not_billed', invoiceId: '', billNote: reason } : { billStatus: 'billed', invoiceId: p.group.inv.id, invoiceNo: p.group.inv.invoiceNo, billedMilli: accepted(p.l), billedRatePaise: p.ratePaise,
      rejectedBilledMilli: p.rejectedRatePaise ? p.l.rejectedMilli : 0, rejectedRatePaise: p.rejectedRatePaise, rejectedBatchId: p.rejectedBatchId || '', billNote: p.ratePaise !== p.l.ratePaise || p.rejectedRatePaise ? reason : '',
      ...(p.l.customerId ? {} : { customerId: p.customerId, shopNo: (p.group.customer && p.group.customer.shopNo) || '' }) };
    await VegArrival.updateOne({ id: p.a.id }, { $set: Object.fromEntries(Object.entries({ ...set, billedBy: by, billedAt: at }).map(([k, v]) => ['lines.$[l].' + k, v])) }, { arrayFilters: [{ 'l.lineId': p.l.lineId, 'l.invoiceId': token }] });
    const inPatti = !p.noBill && p.l.paidPattiId ? await backInPatti(p, p.group.inv, by, at) : '';
    const words = p.noBill ? `${p.l.itemName}: all rejected, not billed` : `${p.l.itemName} ${kgT(accepted(p.l))} @ ${rs(p.ratePaise)}${p.ratePaise !== p.l.ratePaise ? ` (arrival price ${rs(p.l.ratePaise)})` : ''}`
      + (p.rejectedRatePaise ? `, rejected ${kgT(p.l.rejectedMilli)} @ ${rs(p.rejectedRatePaise)}` : '') + ` → ${p.group.inv.invoiceNo}` + (inPatti ? ` (paid in Patti ${inPatti})` : '');
    const x = result.get(p.a.id) || { a: p.a, changes: [] }; x.changes.push(words); result.set(p.a.id, x);
  }
  for (const { a, changes } of result.values()) {
    const now = await VegArrival.findOne({ id: a.id }).lean();
    await VegArrival.updateOne({ id: a.id }, { ...(billedAll(now) ? { $set: { entryStatus: 'billed' } } : {}), $push: { history: { kind: 'billed', at, by, reason: decided ? reason : '', changes } } });
  }
  // One bill per customer per day: a bill made now (credit or cash) goes into that customer's other bill(s) of the same day (the earlier number is kept), as the
  // invoices' Merge does. A bill that cannot be merged (charges, goods returned, a delivery or Credit bill, CASH BILL...) is left as it is.
  const merged = [], billedPaise = made.reduce((t, i) => t + i.totalPaise, 0);
  for (const g of groups.values()) {
    if (!g.inv) continue;
    const now = await VegInvoice.findOne({ id: g.inv.id }).lean();
    if (!now || now.status !== 'posted') continue;   // already merged into a bill of this Billing
    const won = await sell.oneBillOfDay(now, { by, user: req.user });
    if (!won.mergedNos) continue;
    merged.push({ from: now.invoiceNo, into: won.invoiceNo, nos: won.mergedNos });
    for (let k = made.length - 1; k >= 0; k--) if (made[k].id !== won.id && won.mergedNos.split(', ').includes(made[k].invoiceNo)) made.splice(k, 1);
    const w = made.findIndex(i => i.id === won.id); if (w >= 0) made[w] = won; else made.push(won);
  }
  res.locals.audit = { next: { invoices: made.map(i => i.invoiceNo), arrivals: [...result.values()].map(x => x.a.no), lines: [...result.values()].flatMap(x => x.changes), ...(overLimits.length ? { overCreditLimit: overLimits } : {}), ...(merged.length ? { mergedInto: merged.map(m => `${m.from} → ${m.into}`) } : {}) },
    reason: [decided ? reason : '', ...overLimits.map(o => 'Over the credit limit: ' + o.reason)].filter(Boolean).join(' · ') };
  res.status(201).json({ invoices: await Promise.all(made.map(i => sell.invoiceView(i))), totalPaise: billedPaise, arrivals: [...result.keys()], merged });
};

// POST /veg/arrival-entries/:id/lines/:lineId/double-entry { reason, undo? }: a line entered twice by mistake is marked a double entry (Pending Pattis): it leaves
// "Patti not made yet", Farmer Patti and Billing, and is listed under Double entries. Only a line not billed and not in a Patti. undo: unmarked (back in those lists).
// Nothing else changes: its stock and the arrival stay; to take them out, delete the arrival (an approver).
exports.doubleEntry = async (req, res) => {
  const b = req.body || {}, by = req.user.username, undo = !!b.undo, reason = reason5(b.reason, undo ? 'Give the reason for unmarking it' : 'Give the reason it is a double entry');
  const a = await VegArrival.findOne({ id: String(req.params.id) }).lean() || fail('No such arrival', 404);
  const l = a.lines.find(x => x.lineId === String(req.params.lineId)) || fail('No such line on this arrival', 404);
  if (a.status === 'cancelled') fail(`${a.no} is deleted`, 409);
  const marked = !!(l.doubleEntry && l.doubleEntry.at);
  if (undo ? !marked : marked) fail(`${l.itemName} of ${a.no} is ${undo ? 'not' : 'already'} marked a double entry`, 409);
  if (!undo && (l.billStatus || l.paidPattiId)) fail(`${l.itemName} of ${a.no} is ${l.billStatus === 'billed' ? 'billed (' + (l.invoiceNo || 'a bill') + ')' : 'in a Patti or decided at Billing'}: only a line not billed yet is marked a double entry`, 409);
  const set = undo ? { at: '', by: '', reason: '' } : { at: stamp(), by, reason };
  const r = await VegArrival.updateOne({ id: a.id, status: { $ne: 'cancelled' }, lines: { $elemMatch: { lineId: l.lineId, billStatus: l.billStatus ? l.billStatus : { $in: ['', null] }, 'doubleEntry.at': undo ? { $nin: ['', null] } : { $in: ['', null] } } } },
    { $set: { 'lines.$[l].doubleEntry': set }, $push: { history: { kind: undo ? 'double_entry_unmarked' : 'double_entry', at: stamp(), by, reason, changes: [`${l.itemName}: ${undo ? 'no longer marked a double entry' : 'marked a double entry'}`] } } }, { arrayFilters: [{ 'l.lineId': l.lineId }] });
  if (!r.modifiedCount) fail(`${l.itemName} of ${a.no} was changed a moment ago. Open the list again.`, 409);
  res.locals.audit = { entityId: a.id, next: { no: a.no, item: l.itemName, doubleEntry: !undo }, reason };
  res.json({ ok: true, arrivalId: a.id, lineId: l.lineId, doubleEntry: !undo });
};

// Called when an invoice billed from arrival lines is cancelled (its stock is already back in the arrival's batches): the lines may be billed again,
// the rejected kg billed on it is taken back out of stock, and the arrival is approved (not billed) again. Kept in the arrival's history.
// A bill deleted (or a line taken off it): the arrival's lines are to be billed again, so the boxes they took from the load stay with them (they come back to
// Load stock only when the arrival is deleted). An arrival closed by itself as sold is open again, so it is listed To bill.
const reopenSold = arrivalId => VegArrival.updateOne({ id: arrivalId, status: 'closed', closeReason: 'sold' }, { $set: { status: 'open', closeReason: '', closedBy: '', closedAt: '' } });
exports.billCancelled = async (inv, reason, by) => {
  const at = stamp(), byArrival = new Map();
  for (const r of inv.arrivalLines) byArrival.set(r.arrivalId, [...(byArrival.get(r.arrivalId) || []), r.lineId]);
  for (const [arrivalId, lineIds] of byArrival) {
    const a = await VegArrival.findOne({ id: arrivalId }).lean();
    if (!a) continue;
    const mine = a.lines.filter(l => lineIds.includes(l.lineId) && l.invoiceId === inv.id);
    if (!mine.length) continue;
    for (const l of mine) if (l.rejectedBatchId) await dropBatch(l.rejectedBatchId, 'Bill cancelled: ' + reason, by);
    const clear = { billStatus: '', invoiceId: '', invoiceNo: '', billedMilli: 0, billedRatePaise: 0, rejectedBilledMilli: 0, rejectedRatePaise: 0, rejectedBatchId: '', billedBy: '', billedAt: '', billNote: '' };
    await VegArrival.updateOne({ id: arrivalId }, { $set: { ...Object.fromEntries(Object.entries(clear).map(([k, v]) => ['lines.$[l].' + k, v])), ...(a.entryStatus === 'billed' ? { entryStatus: 'approved' } : {}) },
      $push: { history: { kind: 'bill_cancelled', at, by, reason, changes: mine.map(l => `${l.itemName}: ${inv.invoiceNo} cancelled`) } } }, { arrayFilters: [{ 'l.lineId': { $in: lineIds }, 'l.invoiceId': inv.id }] });
    await reopenSold(arrivalId);   // back in the Arrival register To bill; its boxes stay with it
    // A farmer's Patti paid for the sale of a line: the Patti stays, and the line's next bill goes into it again (billed once, paid once).
    for (const l of mine) {
      const pid = paidIn(inv, [l.batchId, l.rejectedBatchId]);
      if (!pid || !(await VegPatti.exists({ id: pid, status: 'confirmed' }))) continue;
      await VegArrival.updateOne({ id: arrivalId }, { $set: { 'lines.$[l].paidPattiId': pid } }, { arrayFilters: [{ 'l.lineId': l.lineId }] });
    }
  }
  const pattis = [...new Set(inv.lines.flatMap(l => l.parts.map(p => p.pattiId)).filter(x => x && !x.startsWith('claim')))];
  if (pattis.length) await VegPatti.updateMany({ id: { $in: pattis } }, { $pull: { saleRefs: { invoiceId: inv.id } }, $push: { history: { at, by, reason: `Bill ${inv.invoiceNo} deleted: ${reason}`.slice(0, 200), changes: [{ field: 'sales', from: inv.invoiceNo, to: 'billed again later' }] } } });
};
// One line of a bill taken off it (Invoice edit → remove the row): that arrival line may be billed again, and its arrival is approved (not billed) again. Kept in the arrival's history.
exports.lineFreed = async (inv, arrivalId, lineId, by, reason) => {
  const a = await VegArrival.findOne({ id: arrivalId }).lean(), l = a && a.lines.find(x => x.lineId === lineId && x.invoiceId === inv.id);
  if (!l) return;
  const clear = { billStatus: '', invoiceId: '', invoiceNo: '', billedMilli: 0, billedRatePaise: 0, rejectedBilledMilli: 0, rejectedRatePaise: 0, rejectedBatchId: '', billedBy: '', billedAt: '', billNote: '' };
  await VegArrival.updateOne({ id: arrivalId }, { $set: { ...Object.fromEntries(Object.entries(clear).map(([k, v]) => ['lines.$[l].' + k, v])), ...(a.entryStatus === 'billed' ? { entryStatus: 'approved' } : {}) },
    $push: { history: { kind: 'bill_line_removed', at: stamp(), by, reason: String(reason || '').slice(0, 200), changes: [`${l.itemName}: removed from ${inv.invoiceNo}`] } } }, { arrayFilters: [{ 'l.lineId': lineId, 'l.invoiceId': inv.id }] });
  await reopenSold(arrivalId);   // back To bill; its boxes stay with it
};
// The confirmed Patti that paid for the sale of these batches on a bill, if any.
const paidIn = (inv, batchIds) => ((inv.lines.flatMap(l => l.parts).find(p => p.pattiId && !p.pattiId.startsWith('claim') && batchIds.filter(Boolean).includes(p.batchId)) || {}).pattiId || '');

// A line billed again after its bill was deleted: its sale on the new bill is in the Patti that paid for it (the Patti's figures stay as agreed).
async function backInPatti(p, inv, by, at) {
  const pid = p.l.paidPattiId;
  await VegArrival.updateOne({ id: p.a.id }, { $set: { 'lines.$[l].paidPattiId': '' } }, { arrayFilters: [{ 'l.lineId': p.l.lineId }] });
  if (!(await VegPatti.exists({ id: pid, status: 'confirmed' }))) return '';
  const batchIds = [p.l.batchId, p.rejectedBatchId].filter(Boolean);
  await VegInvoice.updateOne({ id: inv.id }, { $set: { 'lines.$[].parts.$[x].pattiId': pid } }, { arrayFilters: [{ 'x.batchId': { $in: batchIds }, 'x.pattiId': { $in: ['', null] } }] });
  const now = await VegInvoice.findOne({ id: inv.id }).lean();
  const refs = now.lines.flatMap(l => l.parts).filter(x => x.pattiId === pid && batchIds.includes(x.batchId)).map(x => ({ invoiceId: inv.id, moveId: x.moveId }));
  const pt = await VegPatti.findOneAndUpdate({ id: pid }, { $push: { saleRefs: { $each: refs }, history: { at, by, reason: `Billed again on ${inv.invoiceNo}`, changes: [{ field: 'sales', from: '', to: inv.invoiceNo }] } } }, { new: true }).lean();
  return pt ? pt.pattiNo : '';
}
