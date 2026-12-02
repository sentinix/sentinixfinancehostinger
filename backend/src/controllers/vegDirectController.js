// Vegetables wholesale: buy & deliver at once. The load is taken from the farmer and delivered to the customers there and then, so one form makes both:
// the Patti (every line passed, confirmed into stock at its landed cost; the vendor is owed the net payable) and, for each customer, a delivery taken
// from that Patti's own batches and received in full. What is not delivered stays in stock. The deliveries are billed later, from Deliveries, as usual.
// Everything is checked before anything is saved; if a step fails after that, the deliveries and the Patti are undone.
const { VegBatch, VegDistribution, VegPatti, VegParty, VegTransport, VegItem } = require('../models');
const S = require('../services/vegStore');
const V = require('../services/vegBook');
const { text, has, qty, count, money, dateOf } = require('../services/vegInput');
const { fail } = require('../utils/http');
const buy = require('./vegPurchaseController'), sell = require('./vegSalesController');

const mayBuyDeliver = req => { if (!(has(req, 'veg') || (has(req, 'vegpurchase') && has(req, 'vegsell')))) fail('Buying and delivering needs both the purchase and the selling permission', 403); };

// Checks one load and answers what to save (nothing is saved here). b as for POST /veg/buy-deliver.
async function check(b, by) {
  const raw = Array.isArray(b.lines) ? b.lines : [];
  if (!raw.length) fail('Add at least one vegetable');
  const date = dateOf(b.date, 'The date');
  // The deliveries of each line: who gets how much, never more than was received.
  const customers = new Map();
  const lines = [], drops = [];
  for (const [i, l] of raw.entries()) {
    const billed = qty(l.billed, `the farmer's weight on line ${i + 1}`), received = l.received === '' || l.received == null ? billed : qty(l.received, `the weight received on line ${i + 1}`, { zero: true });
    let out = 0;
    for (const [j, x] of (Array.isArray(l.deliveries) ? l.deliveries : []).entries()) {
      if (!x || (!x.customerId && (x.qty === '' || x.qty == null))) continue;
      if (!x.customerId) fail(`Line ${i + 1}, delivery ${j + 1}: choose the customer`);
      const q = qty(x.qty, `the weight delivered on line ${i + 1}, delivery ${j + 1}`);
      if (!customers.has(x.customerId)) {
        const c = await sell.customer404(x.customerId);
        if (!c.active) fail(`${c.name} is inactive`);
        customers.set(c.id, c);
      }
      out += q;
      drops.push({ line: i, customerId: x.customerId, qtyMilli: q, trays: count(x.trays, `trays on line ${i + 1}, delivery ${j + 1}`) });
    }
    if (out > received) fail(`Line ${i + 1}: ${V.qtyText(out)} delivered is more than the ${V.qtyText(received)} received`);
    lines.push({ itemId: l.itemId, grade: l.grade, billed: l.billed, received: received / 1000, rate: l.rate, trays: l.trays, inspection: { status: 'passed' } });
  }
  if (!drops.length) fail('Enter at least one delivery: the customer and the weight');
  const vendor = await VegParty.findOne({ id: String(b.vendorId || ''), kind: 'supplier' }).lean() || fail('Choose the farmer', 404);
  if (!vendor.active) fail(`${vendor.name} is inactive`);
  const company = b.transportCompanyId ? await VegParty.findOne({ id: String(b.transportCompanyId), kind: 'transport' }).lean() || fail('Choose the transport company', 404) : null;
  if (company && !company.active) fail(`${company.name} is inactive`);
  const freightPaise = b.freight === '' || b.freight == null ? 0 : money(b.freight, 'the freight', { zero: true });
  if (freightPaise && !company) fail('Choose the transport company the freight is for');
  const body = await buy.readPattiBody({ ...b, lines }, null, by);
  const problems = V.pattiProblems(body, V.pattiFigures(body));
  if (problems.length) fail(problems[0]);
  if (body.lines.some(l => !(l.ratePaise > 0))) fail('Enter the purchase rate on every line: rates are never assumed');
  return { date, drops, customers, vendor, company, freightPaise, vehicleNo: text(b.vehicleNo, 20).toUpperCase(), body };
}

// Saves a checked load: the Patti (with its consignment when there is a transport company) and the deliveries. Undone if a step fails.
async function save(k, req) {
  const by = req.user.username, { date, drops, customers, vendor, company, freightPaise, vehicleNo, body } = k;
  const settings = await S.vegSettings();
  await S.assertDayOpen(date, req.user);
  const p = (await VegPatti.create({ ...body, date, vendorId: vendor.id, transportId: '', pattiNo: (await S.nextVegNo('patti')).no, note: body.note || 'Bought and delivered at once', createdBy: by })).toObject();
  let confirmed = false, consignment = null;
  const made = [];
  try {
    if (company) {
      consignment = (await VegTransport.create({ no: (await S.nextVegNo('transport')).no, companyId: company.id, vendorId: vendor.id, vehicleNo,
        dispatchDate: date, arrivalDate: date, freightPaise, status: 'arrived', note: 'Buy & deliver ' + p.pattiNo, createdBy: by })).toObject();
      const charges = freightPaise ? [...p.charges, { label: `Freight ${consignment.no} · ${company.name}`.slice(0, 60), type: 'our_expense', amountPaise: freightPaise, transportId: consignment.id }] : p.charges;
      await VegPatti.updateOne({ id: p.id }, { $set: { transportId: consignment.id, charges } });
      if (vehicleNo) await VegParty.updateOne({ id: company.id }, { $addToSet: { vehicles: vehicleNo } });   // a new vehicle joins the company's list
    }
    await buy.confirmDraft(await VegPatti.findOne({ id: p.id }).lean(), settings, req.user);
    confirmed = true;
    const done = await VegPatti.findOne({ id: p.id }).lean(), batches = await VegBatch.find({ pattiId: p.id }).lean();
    const batchOf = i => { const l = done.lines[i]; return l && l.batchId ? batches.find(x => x.id === l.batchId) : null; };
    for (const [customerId, customer] of customers) {
      const mine = drops.filter(d => d.customerId === customerId).map(d => {
        const batch = batchOf(d.line) || fail(`Line ${d.line + 1}: nothing of it went into stock`);
        return { itemId: batch.itemId, grade: batch.grade, batchId: batch.id, qty: d.qtyMilli / 1000, trays: d.trays };
      });
      made.push(await sell.makeDistribution({ customer, date, raw: mine, settings, note: 'With Patti ' + p.pattiNo, by, delivered: true }));
    }
  } catch (e) {
    for (const d of made) {
      for (const l of d.lines) for (const x of l.parts) await S.reverseMove(x.moveId, { reason: 'Buy & deliver not saved', by });
      await S.reverseTraysOf(d.id, { reason: 'Buy & deliver not saved', by });
      await VegDistribution.updateOne({ id: d.id }, { $set: { status: 'cancelled', cancelReason: 'Buy & deliver not saved', cancelledBy: by } });
    }
    if (confirmed) await buy.undoStock(p, await VegBatch.find({ pattiId: p.id, status: 'open' }).lean(), 'Buy & deliver not saved', by);
    if (consignment) await VegTransport.updateOne({ id: consignment.id }, { $set: { status: 'cancelled', pattiId: '', cancelReason: 'Buy & deliver not saved', cancelledBy: by } });
    await VegPatti.updateOne({ id: p.id }, { $set: { status: 'cancelled', cancelReason: 'Buy & deliver not saved: ' + text(e.message, 150), cancelledBy: by, cancelledAt: new Date().toISOString() } });
    throw e;
  }
  return { p, made, settings };
}

// With a transport company (and the freight, our expense), the load's consignment is recorded too, already received with this Patti, so the transport
// company is owed its freight and the freight is in the stock's landed cost; a vehicle number not yet on the company's list is added to it.
// POST /veg/buy-deliver { date, vendorId, transportCompanyId?, freight?, vehicleNo?, lines: [{ itemId, grade?, billed, received?, rate, trays?, deliveries: [{ customerId, qty, trays? }] }],
//   charges?, traysIn?, traysBack?, note? }: received left blank is the vendor's weight.
exports.buyDeliver = async (req, res) => {
  mayBuyDeliver(req);
  const k = await check(req.body, req.user.username);
  const { p, made, settings } = await save(k, req);
  res.locals.audit = { entityId: p.id, next: { pattiNo: p.pattiNo, vendor: k.vendor.name, ...(k.company ? { transport: k.company.name, freightPaise: k.freightPaise } : {}), deliveries: made.map(d => `${d.no} ${k.customers.get(d.customerId).name}`) } };
  const patti = await buy.pattiView(await VegPatti.findOne({ id: p.id }).lean(), settings);
  res.status(201).json({ patti, deliveries: await Promise.all(made.map(d => sell.distributionView(d))) });
};

// POST /veg/buy-deliver/import { date, rows, save? }: many loads from an Excel sheet, one row per delivery:
//   { date?, farmer, vegetable, farmerKg?, receivedKg?, rate, customer, kg, trays?, transport?, vehicle?, freight? }
// farmer, customer and transport are a code (farmer code, shop number, transport number) or a name; vegetable is its product code or its name.
// Rows of the same farmer and date are one load (one Patti); rows of the same vegetable and rate in it are one line, delivered to each row's customer.
// A line's farmer kg (and received kg) is given once or the same on each of its rows; left blank it is what was delivered. Transport, vehicle and freight
// belong to the load (given once). Every load is checked before any is saved; without save it only answers the check; with save each load is saved in turn.
exports.importBuyDeliver = async (req, res) => {
  mayBuyDeliver(req);
  const raw = Array.isArray(req.body.rows) ? req.body.rows : [];
  if (!raw.length) fail('The sheet has no rows');
  if (raw.length > 2000) fail('At most 2000 rows at a time');
  const day = dateOf(req.body.date, 'The date');
  const [parties, items] = await Promise.all([VegParty.find({}).select('id kind name shopNo active').lean(), VegItem.find({}).select('id code name variety active').lean()]);
  const low = v => String(v == null ? '' : v).trim().toLowerCase();
  const find = (kind, v, what) => {
    const want = low(v); if (!want) return null;
    const mine = parties.filter(p => p.kind === kind);
    const byCode = mine.find(p => p.shopNo && p.shopNo.toLowerCase() === want.replace(/\s+/g, ''));
    if (byCode) return byCode;
    const hits = mine.filter(p => low(p.name) === want);
    if (hits.length > 1) fail(`More than one ${what} is called "${v}": use the code`);
    return hits[0] || fail(`No ${what} "${v}"`);
  };
  const findItem = v => {
    const want = low(v);
    const byCode = items.find(i => i.code && i.code.toLowerCase() === want.replace(/\s+/g, ''));
    if (byCode) return byCode;
    const hits = items.filter(i => low(i.name + (i.variety ? ' ' + i.variety : '')) === want.replace(/\s*·\s*/g, ' ') || low(i.name) === want);
    if (hits.length > 1) fail(`More than one vegetable is called "${v}": use the product code`);
    return hits[0] || fail(`No vegetable "${v}"`);
  };
  const kgOf = v => { try { return qty(v, 'kg'); } catch (e) { return 0; } };
  // Rows → loads (by farmer and date) → lines (by vegetable and rate). A row's own mistake is reported against its row.
  const loads = new Map(), rowErrors = [];
  raw.forEach((r, i) => {
    const row = i + 2;
    try {
      const date = r.date ? dateOf(r.date, 'The date') : day;
      const farmer = find('supplier', r.farmer, 'farmer') || fail('Give the farmer (code or name)');
      const item = findItem(r.vegetable || fail('Give the vegetable (code or name)'));
      const customer = find('customer', r.customer, 'customer') || fail('Give the customer (shop number or name)');
      const company = r.transport ? find('transport', r.transport, 'transport company') : null;
      const key = farmer.id + '|' + date;
      const load = loads.get(key) || { date, farmer, rows: [], lines: new Map(), company: null, vehicle: '', freight: '' };
      const same = (what, a, b) => { if (a && b && String(a) !== String(b)) fail(`${what} differs from an earlier row`); return a || b; };
      if (company) { same('The transport company', load.company && load.company.id, company.id); load.company = company; }
      load.vehicle = same('The vehicle number', load.vehicle, String(r.vehicle || '').trim().toUpperCase());
      load.freight = same('The freight', load.freight, String(r.freight == null ? '' : r.freight).trim());
      const lk = item.id + '|' + String(r.rate);
      const line = load.lines.get(lk) || { item, rate: r.rate, farmerKg: '', receivedKg: '', deliveries: [] };
      line.farmerKg = same(`The farmer kg of ${item.name}`, line.farmerKg, String(r.farmerKg == null ? '' : r.farmerKg).trim());
      line.receivedKg = same(`The received kg of ${item.name}`, line.receivedKg, String(r.receivedKg == null ? '' : r.receivedKg).trim());
      line.deliveries.push({ customerId: customer.id, qty: r.kg, trays: r.trays || '' });
      load.lines.set(lk, line); load.rows.push(row); loads.set(key, load);
    } catch (e) { rowErrors.push({ row, reason: e.message }); }
  });
  // Each load as a Buy & deliver, checked in full.
  const out = [];
  for (const load of loads.values()) {
    const lines = [...load.lines.values()].map(l => ({ itemId: l.item.id, rate: l.rate, billed: l.farmerKg || V.qtyText(l.deliveries.reduce((t, d) => t + kgOf(d.qty), 0)), received: l.receivedKg, deliveries: l.deliveries }));
    const b = { date: load.date, vendorId: load.farmer.id, transportCompanyId: load.company ? load.company.id : '', freight: load.freight, vehicleNo: load.vehicle, lines };
    let reason = '', k = null;
    try { k = await check(b, req.user.username); } catch (e) { reason = e.message; }
    out.push({ farmer: load.farmer.name, date: load.date, rows: load.rows, lines: lines.length, customers: new Set(lines.flatMap(l => l.deliveries.map(d => d.customerId))).size,
      kgMilli: lines.reduce((t, l) => t + l.deliveries.reduce((u, d) => u + kgOf(d.qty), 0), 0), transport: load.company ? load.company.name : '', status: reason ? 'error' : 'new', reason, k });
  }
  const summary = { loads: out.length, errors: rowErrors.length + out.filter(l => l.status === 'error').length };
  const answer = { loads: out.map(({ k, ...l }) => l), rowErrors, summary };
  if (!req.body.save) return res.json(answer);
  const bad = out.find(l => l.status === 'error');
  if (rowErrors.length) fail(`Row ${rowErrors[0].row}: ${rowErrors[0].reason}. Correct the sheet; nothing was saved.`);
  if (bad) fail(`${bad.farmer} (rows ${bad.rows.join(', ')}): ${bad.reason}. Correct the sheet; nothing was saved.`);
  const saved = [];
  for (const l of out) {
    try { const { p, made } = await save(l.k, req); saved.push({ farmer: l.farmer, pattiNo: p.pattiNo, deliveries: made.length }); }
    catch (e) { res.locals.audit = { next: { saved: saved.map(x => x.pattiNo), stoppedAt: l.farmer } }; fail(`Saved ${saved.length} of ${out.length} loads (${saved.map(x => x.pattiNo).join(', ') || 'none'}); ${l.farmer}: ${e.message}`); }
  }
  res.locals.audit = { next: { loads: saved.length, pattis: saved.map(x => x.pattiNo) } };
  res.status(201).json({ ...answer, saved });
};
