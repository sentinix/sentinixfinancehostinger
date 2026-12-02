// Vegetables wholesale: the vegetable master, vendors / customers / transport companies, the day's rate board and the settings.
const { VegItem, VegParty, VegRate, VegInvoice, VegReturn, VegDistribution, Setting } = require('../models');
const S = require('../services/vegStore');
const A = require('../services/vegAccounts');
const V = require('../services/vegBook');
const { nextNo } = require('../services/financeStore');
const { text, strip, has, money, signedMoney, count, phoneOf, dateOf, reasonOf } = require('../services/vegInput');
const { today, isDate } = require('../utils/dates');
const { fail } = require('../utils/http');

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const KINDS = ['customer', 'supplier', 'transport'];

// ---------------- Vegetables

// GET /veg/items?all=1
// GET /veg/items/frequent?days=30: how often each vegetable came in (arrival entries, load invoices) and was sold (bills, Sales entry lines) in the last days,
// so the vegetable choice puts the usual ones on top (most arrived and most sold first). { score: { itemId: n }, arrived, sold }.
exports.frequentItems = async (req, res) => {
  const M = require('../models'), days = Math.min(90, Math.max(1, Number(req.query.days) || 30)), from = require('../utils/dates').addDays(require('../utils/dates').today(), -(days - 1));
  const d = { date: { $gte: from } };
  const [arr, loads, sales, bills] = await Promise.all([
    M.VegArrival.find({ ...d, status: { $ne: 'cancelled' } }).select('lines.itemId').lean(),
    M.VegLoadInvoice.find({ ...d, status: 'posted' }).select('lines.itemId').lean(),
    M.VegDaySale.find({ ...d, status: 'open' }).select('itemId').lean(),
    M.VegInvoice.find({ ...d, status: 'posted' }).select('lines.itemId').lean()]);
  const arrived = {}, sold = {}, add = (m, id) => { if (id) m[id] = (m[id] || 0) + 1; };
  for (const x of [...arr, ...loads]) for (const l of x.lines || []) add(arrived, l.itemId);
  for (const l of sales) add(sold, l.itemId);
  for (const x of bills) for (const l of x.lines || []) add(sold, l.itemId);
  const score = {}; for (const m of [arrived, sold]) for (const [k, v] of Object.entries(m)) score[k] = (score[k] || 0) + v;
  res.json({ days, score, arrived, sold });
};

// GET /veg/items/farmers?days=180: for each vegetable, the farmers who brought it lately (arrivals and load invoices), most often first, so the
// Farmer choice on an arrival line can list only them once the vegetable is chosen. { days, farmers: { itemId: [vendorId, ...] } }
exports.itemFarmers = async (req, res) => {
  const M = require('../models'), D = require('../utils/dates'), days = Math.min(365, Math.max(1, Number(req.query.days) || 180)), from = D.addDays(D.today(), -(days - 1));
  const [arr, loads] = await Promise.all([
    M.VegArrival.find({ date: { $gte: from }, status: { $ne: 'cancelled' } }).select('vendorId lines.itemId').lean(),
    M.VegLoadInvoice.find({ date: { $gte: from }, status: 'posted' }).select('lines.vendorId lines.itemId').lean()]);
  const n = {}, add = (itemId, vendorId) => { if (!itemId || !vendorId) return; const m = n[itemId] || (n[itemId] = {}); m[vendorId] = (m[vendorId] || 0) + 1; };
  for (const a of arr) for (const l of a.lines || []) add(l.itemId, a.vendorId);
  for (const x of loads) for (const l of x.lines || []) add(l.itemId, l.vendorId);
  const farmers = Object.fromEntries(Object.entries(n).map(([k, m]) => [k, Object.entries(m).sort((a, b) => b[1] - a[1]).map(([v]) => v)]));
  res.json({ days, farmers });
};

// ---- A vegetable's picture. The browser makes it small (at most 480 px) and a thumbnail; both arrive as image data URLs.
const IMG = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const picture = (v, what, max) => { const g = String(v || ''); if (!IMG.test(g)) fail(`The ${what} must be a PNG, JPEG or WebP image`); if (g.length > max) fail(`The ${what} is too large: use a smaller picture`); return g; };
// PUT /veg/items/:id/image { image, thumb }: set or replace the picture (purchase staff, like the rest of the vegetable master).
exports.setItemImage = async (req, res) => {
  const M = require('../models'), it = await VegItem.findOne({ id: String(req.params.id) }).lean() || fail('No such vegetable', 404);
  const image = picture(req.body.image, 'picture', 85000), thumb = picture(req.body.thumb, 'thumbnail', 12000), at = Date.now();
  const had = await M.VegItemImage.exists({ itemId: it.id });
  await M.VegItemImage.updateOne({ itemId: it.id }, { $set: { image, thumb, by: req.user.username } }, { upsert: true });
  await VegItem.updateOne({ id: it.id }, { $set: { imageAt: at } });
  res.locals.audit = { vegetable: it.name + (it.variety ? ' · ' + it.variety : ''), picture: had ? 'replaced' : 'added' };
  res.json({ id: it.id, imageAt: at, thumb });
};
// DELETE /veg/items/:id/image: take the picture off.
exports.removeItemImage = async (req, res) => {
  const M = require('../models'), it = await VegItem.findOne({ id: String(req.params.id) }).lean() || fail('No such vegetable', 404);
  await M.VegItemImage.deleteOne({ itemId: it.id });
  await VegItem.updateOne({ id: it.id }, { $set: { imageAt: 0 } });
  res.locals.audit = { vegetable: it.name + (it.variety ? ' · ' + it.variety : ''), picture: 'removed' };
  res.json({ id: it.id, imageAt: 0 });
};
// GET /veg/items/images: every vegetable's thumbnail, { images: { itemId: dataUrl } }, for lists and the vegetable choice.
exports.itemThumbs = async (req, res) => {
  const rows = await require('../models').VegItemImage.find({}).select('itemId thumb').lean();
  res.json({ images: Object.fromEntries(rows.map(r => [r.itemId, r.thumb])) });
};
// GET /veg/items/:id/image: the picture itself, { image }.
exports.itemImage = async (req, res) => {
  const r = await require('../models').VegItemImage.findOne({ itemId: String(req.params.id) }).select('image').lean() || fail('This vegetable has no picture', 404);
  res.json({ image: r.image });
};

exports.listItems = async (req, res) => {
  const items = await VegItem.find(req.query.all ? {} : { active: true }).sort({ name: 1, variety: 1 }).lean();   // with its product code, if any
  res.json({ items: items.map(strip) });
};
function readItem(b, partial) {
  const v = {}, sent = k => !partial || b[k] !== undefined;
  if (sent('code')) { v.code = text(b.code, 20).toUpperCase().replace(/\s+/g, ''); if (v.code && !/^[A-Z0-9][A-Z0-9-]*$/.test(v.code)) fail('The product code has letters, numbers and - only'); }
  if (sent('name')) v.name = text(b.name, 60) || fail('Enter the vegetable name');
  if (sent('variety')) v.variety = text(b.variety, 60);
  if (sent('localName')) v.localName = text(b.localName, 60);
  if (sent('category')) v.category = text(b.category, 40);
  for (const [k, f, w] of [['basicBox', 'basicBoxPaise', 'per box'], ['basicBag', 'basicBagPaise', 'per bag'], ['basicKg', 'basicKgPaise', 'per kg']]) if (sent(k)) v[f] = b[k] === '' || b[k] == null ? 0 : money(b[k], `the basic price ${w}`, { zero: true });   // leftover load stock on the Farmer Patti
  if (sent('lowStock')) v.lowStockMilli = b.lowStock === '' || b.lowStock == null ? 0 : (() => { try { return V.toMilli(b.lowStock); } catch (e) { return fail('Enter the low-stock warning in kg'); } })();
  if (b.active !== undefined) v.active = !!b.active;
  return v;
}
// A product code belongs to one vegetable.
const codeFree = async (code, id = '') => { if (code && await VegItem.exists({ code, id: { $ne: id } })) fail(`The product code ${code} is already used`, 409); };
// POST /veg/items { code?, name, variety?, localName?, category?, lowStock? }
exports.createItem = async (req, res) => {
  const v = readItem(req.body);
  if (await VegItem.exists({ name: new RegExp('^' + esc(v.name) + '$', 'i'), variety: new RegExp('^' + esc(v.variety) + '$', 'i') })) fail('This vegetable and variety is already in the list', 409);
  await codeFree(v.code);
  const item = await VegItem.create({ ...v, createdBy: req.user.username });
  res.locals.audit = { entityId: item.id, next: v };
  res.status(201).json(strip(item.toObject()));
};
// PUT /veg/items/:id
exports.updateItem = async (req, res) => {
  const was = await VegItem.findOne({ id: String(req.params.id) }).lean() || fail('No such vegetable', 404), set = readItem(req.body, true);
  await codeFree(set.code, was.id);
  try { await VegItem.updateOne({ id: was.id }, { $set: set }); } catch (e) { if (e.code === 11000) fail(e.keyPattern && e.keyPattern.code ? 'This product code is already used' : 'This vegetable and variety is already in the list', 409); throw e; }
  res.locals.audit = { previous: Object.fromEntries(Object.keys(set).map(k => [k, was[k]])), next: set };
  res.json(strip({ ...was, ...set }));
};

// POST /veg/items/import { rows: [{ code?, name, variety?, localName? }], save? }: vegetables from an Excel sheet. Every row is checked first: one with a
// mistake (no name, a bad code) stops the import; a vegetable and variety (or a product code) already in the list, or repeated in the file, is skipped.
// Without save it only answers the check; with save the new ones are added together.
exports.importItems = async (req, res) => {
  const raw = Array.isArray(req.body.rows) ? req.body.rows : [];
  if (!raw.length) fail('The sheet has no rows');
  if (raw.length > 1000) fail('At most 1000 rows at a time');
  const all = await VegItem.find({}).select('id code name variety').lean();
  const key = (n, v) => `${String(n).toLowerCase()}|${String(v || '').toLowerCase()}`;
  const names = new Set(all.map(i => key(i.name, i.variety))), codes = new Set(all.filter(i => i.code).map(i => i.code));
  const seenNames = new Set(), seenCodes = new Set();
  const rows = raw.map((r, i) => {
    const out = { row: i + 2, code: text(r && r.code, 20), name: text(r && r.name, 60), variety: text(r && r.variety, 60), localName: text(r && r.localName, 60) };
    let v;
    try { v = readItem({ code: out.code, name: out.name, variety: out.variety, localName: out.localName }); } catch (e) { return { ...out, status: 'error', reason: e.message }; }
    Object.assign(out, v);
    const k = key(v.name, v.variety);
    if (names.has(k)) return { ...out, status: 'skip', reason: 'Already in the list' };
    if (v.code && codes.has(v.code)) return { ...out, status: 'skip', reason: `Product code ${v.code} is already used` };
    if (seenNames.has(k)) return { ...out, status: 'skip', reason: 'Repeated in the file' };
    if (v.code && seenCodes.has(v.code)) return { ...out, status: 'skip', reason: `Product code ${v.code} is repeated in the file` };
    seenNames.add(k); if (v.code) seenCodes.add(v.code);
    return { ...out, status: 'new', item: v };
  });
  const summary = { new: rows.filter(r => r.status === 'new').length, skipped: rows.filter(r => r.status === 'skip').length, errors: rows.filter(r => r.status === 'error').length };
  const answer = rows.map(({ item, ...r }) => r);
  if (!req.body.save) return res.json({ rows: answer, summary });
  if (summary.errors) fail(`Row ${rows.find(r => r.status === 'error').row}: ${rows.find(r => r.status === 'error').reason}. Correct the sheet; nothing was added.`);
  if (!summary.new) fail('Nothing new to add: every vegetable is already in the list');
  const made = await VegItem.insertMany(rows.filter(r => r.status === 'new').map(r => ({ ...r.item, createdBy: req.user.username })));
  res.locals.audit = { next: { added: made.length, skipped: summary.skipped, names: made.slice(0, 50).map(m => m.name + (m.variety ? ' · ' + m.variety : '')) } };
  res.status(201).json({ rows: answer, summary });
};

// DELETE /veg/items/:id: only a vegetable never used (no Patti, stock, delivery, invoice, return, wastage or day-end count); its rates of the day
// go with it. One that was used is made inactive instead, so its history stays.
exports.deleteItem = async (req, res) => {
  const was = await VegItem.findOne({ id: String(req.params.id) }).lean() || fail('No such vegetable', 404), m = require('../models');
  const used = await Promise.all([m.VegBatch.exists({ itemId: was.id }), m.VegMove.exists({ itemId: was.id }), m.VegWastage.exists({ itemId: was.id }), m.VegPatti.exists({ 'lines.itemId': was.id }),
    m.VegDistribution.exists({ 'lines.itemId': was.id }), m.VegInvoice.exists({ 'lines.itemId': was.id }), m.VegReturn.exists({ 'lines.itemId': was.id }), m.VegDayClose.exists({ 'lines.itemId': was.id })]);
  if (used.some(Boolean)) fail(`${was.name} has been bought or sold, so it cannot be deleted. Make it inactive instead.`, 409);
  await VegRate.deleteMany({ itemId: was.id });
  await VegItem.deleteOne({ id: was.id }); await require("../models").VegItemImage.deleteOne({ itemId: was.id });   // and its picture
  res.locals.audit = { entityId: was.id, previous: { code: was.code, name: was.name, variety: was.variety } };
  res.json({ ok: true });
};

// ---------------- Vendors, customers, transport companies

// GET /veg/parties?kind=&q=&all=1: with what each owes or is owed (and, for customers, their trays).
// Counter staff (the counter permissions and no other Vegetables one) see only farmers and customers, and only who they are: no balances or trays.
const COUNTER_ONLY = req => has(req, 'vegcounter', 'vegcounterparty') && !has(req, 'veg', 'vegview', 'vegapprove', 'vegreports', 'vegcollect', 'vegpurchase', 'vegsell');
// The front desk (the vegdesk permission and no other Vegetables one).
const DESK_ONLY = req => has(req, 'vegdesk') && !has(req, 'veg', 'vegview', 'vegapprove', 'vegreports', 'vegcollect', 'vegpurchase', 'vegsell');
const PLAIN = ['id', 'partyNo', 'kind', 'name', 'shopNo', 'phone', 'place', 'active'];
exports.listParties = async (req, res) => {
  const kind = KINDS.includes(req.query.kind) ? req.query.kind : null, q = text(req.query.q).toLowerCase();
  // A Field Collector's farmers (for the Load invoice): only who they are, never what is owed to them.
  if (req.user.collectorOnly && kind === 'supplier') {
    let list = await VegParty.find({ kind, ...(req.query.all ? {} : { active: true }) }).select(PLAIN.join(' ')).sort({ name: 1 }).lean();
    if (q) list = list.filter(p => (p.name + ' ' + p.partyNo + ' ' + p.shopNo + ' ' + p.place).toLowerCase().includes(q));
    return res.json({ parties: list.map(p => Object.fromEntries(PLAIN.map(k => [k, p[k]]))) });
  }
  if (COUNTER_ONLY(req)) {
    if (!['supplier', 'customer'].includes(kind)) fail('The counter sees farmers and customers only', 403);
    let list = await VegParty.find({ kind, ...(req.query.all ? {} : { active: true }) }).select(PLAIN.join(' ')).sort({ name: 1 }).lean();
    if (q) list = list.filter(p => (p.name + ' ' + p.partyNo + ' ' + p.shopNo + ' ' + p.place).toLowerCase().includes(q));
    // A customer's balance (what they owe) is shown beside the name where a buyer is chosen, so the right one is picked among look-alikes (the same name with a hyphen, etc.). Farmers: never.
    const bal = kind === 'customer' ? await A.balancesOf(list) : null;
    return res.json({ parties: list.map(p => ({ ...Object.fromEntries(PLAIN.map(k => [k, p[k]])), ...(bal ? { duePaise: (bal.get(p.id) || {}).duePaise || 0 } : {}) })) });
  }
  if (DESK_ONLY(req)) {   // the front desk: customers with what they owe (to collect) and their trays; farmers only as who they are and their trays, never what is owed to them
    if (!['supplier', 'customer'].includes(kind)) fail('The counter and collection desk sees farmers and customers only', 403);
    if (kind === 'supplier') {
      let plain = await VegParty.find({ kind, ...(req.query.all ? {} : { active: true }) }).select(PLAIN.join(' ')).sort({ name: 1 }).lean();
      if (q) plain = plain.filter(p => (p.name + ' ' + p.partyNo + ' ' + p.shopNo + ' ' + p.place).toLowerCase().includes(q));
      const t = await S.trayTotals({ partyId: { $in: plain.map(p => p.id) } });
      return res.json({ parties: plain.map(p => ({ ...Object.fromEntries(PLAIN.map(k => [k, p[k]])), trays: t.byParty[p.id] || 0 })) });
    }
  }
  let list = await A.partiesWithBalances({ ...(kind ? { kind } : {}), ...(req.query.all ? {} : { active: true }) });
  if (q) { const d = q.replace(/\D/g, ''); list = list.filter(p => (p.name + ' ' + p.partyNo + ' ' + p.shopNo + ' ' + p.place).toLowerCase().includes(q) || (d && p.phone.includes(d))); }
  const trays = await S.trayTotals({ partyId: { $in: list.map(p => p.id) } });
  res.json({ parties: list.map(p => ({ ...strip(p), trays: trays.byParty[p.id] || 0 })) });
};

const VEHICLE_DATES = ['insurance', 'fc', 'pollution', 'tax', 'permit'];
const VEHICLE_DATE_NAMES = { insurance: 'Insurance date', fc: 'FC date', pollution: 'Pollution date', tax: 'Tax date', permit: 'Permit date' };
const CREDIT = ['creditLimitPaise', 'premium', 'premiumGracePct'];
function readParty(b, partial) {
  const v = {}, sent = k => !partial || b[k] !== undefined;
  if (sent('name')) v.name = text(b.name) || fail('Name is required');
  if (sent('shopNo')) v.shopNo = text(b.shopNo, 20).toUpperCase();
  if (sent('phone')) v.phone = phoneOf(b.phone);
  if (sent('place')) v.place = text(b.place);
  for (const [k, what] of [['coolyBoxRate', 'cooly per box'], ['coolyBigBoxRate', 'cooly per big box'], ['coolyBagRate', 'cooly per bag'], ['postageBoxRate', 'postage per box'], ['postageBagRate', 'postage per bag']])
    if (b[k] !== undefined && (!partial || b[k] !== undefined)) { const x = String(b[k] == null ? '' : b[k]).trim(); if (x && !/^\d+(\.\d{1,2})?$/.test(x)) fail(`The ${what} is an amount in rupees (at most 2 decimals), or blank`); v[k] = x; }   // a farmer's own rates (blank: Settings')
  if (sent('address')) v.address = text(b.address, 200);
  if (sent('delivery')) v.delivery = text(b.delivery, 200);
  if (sent('openingBalance')) v.openingBalancePaise = signedMoney(b.openingBalance, 'the opening balance');
  if (sent('creditLimit')) v.creditLimitPaise = money(b.creditLimit, 'the credit limit', { zero: true });
  if (b.premium !== undefined) v.premium = !!b.premium;
  if (sent('premiumGracePct')) { const g = String(b.premiumGracePct == null ? '' : b.premiumGracePct).trim(), n = g === '' ? 0 : Number(g); if (!Number.isFinite(n) || n < 0 || n > 100) fail('The premium allowance is a % from 0 to 100'); v.premiumGracePct = Math.round(n * 100) / 100; }
  // A transport company's vehicles: a list of { no, brand } (or numbers), or text with commas or new lines where each may carry its brand in brackets,
  // "TN 58 AB 1234 (Tata)". Numbers in capitals, each once; the brands are kept by number.
  if (sent('vehicles')) {
    const list = Array.isArray(b.vehicles) ? b.vehicles : String(b.vehicles || '').split(/[,;\n]/), nos = [], brands = {}, docs = {};
    for (const x of list) {
      const m = x && typeof x === 'object' ? null : /^(.*?)\s*\(([^)]*)\)\s*$/.exec(String(x || ''));
      const no = text(x && typeof x === 'object' ? x.no : m ? m[1] : x, 20).toUpperCase().replace(/\s+/g, ' '), brand = text(x && typeof x === 'object' ? x.brand : m ? m[2] : '', 40);
      if (!no || /^\[OBJECT OBJECT\]$/.test(no) || nos.includes(no) || nos.length >= 50) continue;   // never keep a number that was really an object
      nos.push(no); if (brand) brands[no] = brand;
      // A vehicle the company owns keeps its model and the dates its papers run out (insurance, FC, pollution, tax, permit); any other vehicle keeps none.
      if (x && typeof x === 'object' && x.owned) {
        const d = { model: text(x.model, 40) };
        for (const k of VEHICLE_DATES) { const t = text(x[k], 10); if (t && !isDate(t)) fail(`${no}: ${VEHICLE_DATE_NAMES[k]} must be a date`); d[k] = t; }
        docs[no] = d;
      }
    }
    v.vehicles = nos; v.vehicleBrands = brands; v.vehicleDocs = docs;
  }
  if (b.active !== undefined) v.active = !!b.active;
  return v;
}
// Selling staff keep the customers; purchase staff the vendors and transport companies.
const mayKeep = (req, kind) => { if (!has(req, 'veg', kind === 'customer' ? 'vegsell' : 'vegpurchase')) fail(kind === 'customer' ? 'Adding customers needs the Vegetables selling permission' : 'Adding vendors and transport needs the Vegetables purchase permission', 403); };
const shopTaken = kind => fail(kind === 'supplier' ? 'Another farmer already has this code' : kind === 'transport' ? 'Another transport company already has this transport number' : 'Another customer already has this shop number', 409, { code: 'shop_taken' });

// POST /veg/parties { kind, name, shopNo?, phone?, place?, address?, delivery?, openingBalance?, openingTrays? }: shopNo is a customer's shop number or a
// farmer's (vendor's) code or a transport company's transport number; place is a farmer's area; address is a transport company's details.
exports.createParty = async (req, res) => {
  const kind = KINDS.includes(req.body.kind) ? req.body.kind : fail('Choose customer, vendor or transport');
  // The counter may add a farmer or customer (with "counter adds farmers and customers"), never edit, delete or import them.
  if (!((kind !== 'transport' && has(req, 'vegcounterparty', 'vegdesk')) || (kind === 'supplier' && has(req, 'vegcollect')))) mayKeep(req, kind);   // the front desk (vegdesk) may add a farmer or customer too; the Field Collector a farmer (for a Load invoice)
  const v = readParty(req.body);
  if (COUNTER_ONLY(req) || DESK_ONLY(req)) { delete v.openingBalancePaise; req.body.openingTrays = 0; }   // the counter and the front desk add who they are, never opening figures
  if (kind !== 'customer' || !has(req, 'vegapprove')) for (const k of CREDIT) delete v[k];   // the credit limit: a customer's, set by the Vegetable admin
  if (!v.shopNo && await VegParty.exists({ kind, name: new RegExp('^' + esc(v.name) + '$', 'i'), active: true }))
    fail(kind === 'supplier' ? 'A farmer with this name already exists. Give a code to tell them apart.' : kind === 'transport' ? 'A transport company with this name already exists. Give a transport number to tell them apart.' : `A ${kind} with this name already exists. Give a shop number to tell them apart.`, 409);
  // The same mobile number on another of the same kind is most likely the same person entered twice: warn, and save only when confirmed.
  if (v.phone && !req.body.confirmDuplicate) {
    const twin = await VegParty.findOne({ kind, phone: v.phone }).select('name shopNo partyNo').lean();
    if (twin) fail(`${twin.name}${twin.shopNo ? ' (' + twin.shopNo + ')' : ''} already has the mobile number ${v.phone}. Save anyway only if this is a different person.`, 409, { code: 'duplicate_phone', twin: { name: twin.name, shopNo: twin.shopNo, partyNo: twin.partyNo } });
  }
  const openingTrays = count(req.body.openingTrays, 'opening trays');
  let p;
  try { p = await VegParty.create({ ...v, kind, partyNo: await nextNo('vegPartySeq', 'VP'), createdBy: req.user.username }); }
  catch (e) { if (e.code === 11000 && /shopNo/.test(e.message)) shopTaken(kind); throw e; }
  if (openingTrays) await S.postTray({ type: 'party_opening', partyId: p.id, qty: openingTrays, date: today(), ref: { kind: 'party', id: p.id, no: p.partyNo }, note: 'Opening trays', by: req.user.username });
  res.locals.audit = { entityId: p.id, next: { kind, ...v, openingTrays } };
  res.status(201).json(strip(p.toObject()));
};

// POST /veg/parties/import { kind: customer | supplier | transport, rows: [{ code?, name, phone?, place?, address?, balance? }], save? }: customers, farmers or transport
// companies from an Excel sheet. code is a customer's shop number, a farmer's code or a transport number; place a farmer's area; address a transport company's details. Every row is checked first: one with a mistake (no name, a bad phone) stops
// the import; one whose code is already used (or repeated in the file), or with the same name and no code as someone already there, is skipped.
// Without save it only answers the check; with save the new ones are added, each with the next number.
exports.importParties = async (req, res) => {
  const kind = KINDS.includes(req.body.kind) ? req.body.kind : fail('Choose customers, farmers or transport companies');
  mayKeep(req, kind);
  const raw = Array.isArray(req.body.rows) ? req.body.rows : [];
  if (!raw.length) fail('The sheet has no rows');
  if (raw.length > 1000) fail('At most 1000 rows at a time');
  const there = await VegParty.find({ kind }).select('name shopNo active').lean();
  const codes = new Set(there.filter(p => p.shopNo).map(p => p.shopNo)), names = new Set(there.filter(p => p.active).map(p => p.name.toLowerCase()));
  const seenCodes = new Set(), seenNames = new Set(), word = kind === 'supplier' ? 'Farmer code' : kind === 'transport' ? 'Transport number' : 'Shop number';
  const rows = raw.map((r, i) => {
    const out = { row: i + 2, code: text(r && r.code, 20), name: text(r && r.name), phone: text(r && r.phone, 20), place: text(r && r.place), address: text(r && r.address, 200), vehicles: text(r && r.vehicles, 300),
      balance: kind === 'transport' ? '' : String((r && r.balance) ?? '').replace(/[₹,\s]/g, '') };
    let v;
    // The opening balance (customers: what they owe us; farmers: what we owe them), as on the Add form: blank or 0 is none.
    try { v = readParty({ name: out.name, shopNo: out.code, phone: out.phone, place: out.place, address: r && r.address, ...(kind === 'transport' ? { vehicles: r && r.vehicles } : { openingBalance: out.balance }) }); } catch (e) { return { ...out, status: 'error', reason: e.message }; }
    out.openingBalancePaise = v.openingBalancePaise || 0;
    Object.assign(out, { code: v.shopNo, name: v.name, phone: v.phone, place: v.place, address: v.address, vehicles: (v.vehicles || []).map(n => n + ((v.vehicleBrands || {})[n] ? ` (${v.vehicleBrands[n]})` : '')).join(', ') });
    const n = v.name.toLowerCase();
    if (v.shopNo && codes.has(v.shopNo)) return { ...out, status: 'skip', reason: `${word} ${v.shopNo} is already used` };
    if (v.shopNo && seenCodes.has(v.shopNo)) return { ...out, status: 'skip', reason: `${word} ${v.shopNo} is repeated in the file` };
    if (!v.shopNo && names.has(n)) return { ...out, status: 'skip', reason: 'Already in the list (give a code to add another with this name)' };
    if (!v.shopNo && seenNames.has(n)) return { ...out, status: 'skip', reason: 'Repeated in the file' };
    if (v.shopNo) seenCodes.add(v.shopNo); seenNames.add(n);
    return { ...out, status: 'new', party: v };
  });
  const summary = { new: rows.filter(r => r.status === 'new').length, skipped: rows.filter(r => r.status === 'skip').length, errors: rows.filter(r => r.status === 'error').length };
  const answer = rows.map(({ party, ...r }) => r);
  if (!req.body.save) return res.json({ rows: answer, summary });
  const bad = rows.find(r => r.status === 'error');
  if (bad) fail(`Row ${bad.row}: ${bad.reason}. Correct the sheet; nothing was added.`);
  if (!summary.new) fail('Nothing new to add: everyone is already in the list');
  const made = [];
  for (const r of rows.filter(x => x.status === 'new')) made.push(await VegParty.create({ ...r.party, kind, partyNo: await nextNo('vegPartySeq', 'VP'), createdBy: req.user.username }));
  res.locals.audit = { next: { kind, added: made.length, skipped: summary.skipped, openingBalancePaise: made.reduce((t, m) => t + (m.openingBalancePaise || 0), 0), names: made.slice(0, 50).map(m => (m.shopNo ? m.shopNo + ' ' : '') + m.name) } };
  res.status(201).json({ rows: answer, summary });
};

// PUT /veg/parties/:id
exports.updateParty = async (req, res) => {
  const was = await VegParty.findOne({ id: String(req.params.id) }).lean() || fail('No such customer, vendor or transport', 404);
  mayKeep(req, was.kind);
  const set = readParty(req.body, true);
  if (set.openingBalancePaise !== undefined && set.openingBalancePaise !== was.openingBalancePaise && !has(req, 'vegapprove')) fail('Only an approver can change an opening balance', 403);
  if (CREDIT.some(k => set[k] !== undefined && set[k] !== (was[k] || (k === 'premium' ? false : 0)))) { if (was.kind !== 'customer') fail('A credit limit is for customers'); if (!has(req, 'vegapprove')) fail('Only the Vegetable admin sets a credit limit', 403); }
  if (was.kind !== 'customer' || !has(req, 'vegapprove')) for (const k of CREDIT) delete set[k];
  try { await VegParty.updateOne({ id: was.id }, { $set: set }); } catch (e) { if (e.code === 11000) shopTaken(was.kind); throw e; }
  res.locals.audit = { previous: Object.fromEntries(Object.keys(set).map(k => [k, was[k]])), next: set };
  res.json(strip({ ...was, ...set }));
};

// POST /veg/parties/credit-limits { rows: [{ id, creditLimit, premium, premiumGracePct }], reason }: the credit limits of many customers in one go (the Vegetable
// admin). Every row is checked first; only the customers whose limit, premium or allowance changes are saved; each change is in the activity log with the one reason.
exports.creditLimits = async (req, res) => {
  const b = req.body || {};
  if (!has(req, 'vegapprove')) fail('Only the Vegetable admin sets a credit limit', 403);
  const reason = reasonOf(b.reason), rows = Array.isArray(b.rows) ? b.rows : [];
  if (rows.length > 5000) fail('Too many rows at once');
  const parties = new Map((await VegParty.find({ id: { $in: rows.map(r => String((r && r.id) || '')) }, kind: 'customer' }).select('id name shopNo creditLimitPaise premium premiumGracePct').lean()).map(p => [p.id, p]));
  const changes = [], word = c => (c.creditLimitPaise ? `₹${c.creditLimitPaise / 100}${c.premium ? ` premium +${c.premiumGracePct}%` : ''}` : 'no limit');
  for (const r of rows) {
    const p = parties.get(String((r && r.id) || '')) || fail('A row is not one of these customers. Open the list again.', 409);
    let v;
    try { v = readParty({ creditLimit: r.creditLimit == null ? '' : r.creditLimit, premium: !!r.premium, premiumGracePct: r.premiumGracePct == null ? '' : r.premiumGracePct }, true); }
    catch (e) { fail(`${p.name}: ${e.message}`); }
    if (!v.premium) v.premiumGracePct = 0;   // the allowance is a premium customer's only
    const was = { creditLimitPaise: p.creditLimitPaise || 0, premium: !!p.premium, premiumGracePct: p.premium ? p.premiumGracePct || 0 : 0 };
    if (CREDIT.some(k => v[k] !== was[k])) changes.push({ p, was, to: v });
  }
  if (!changes.length) fail('Nothing was changed');
  for (const c of changes) await VegParty.updateOne({ id: c.p.id, kind: 'customer' }, { $set: c.to });
  res.locals.audit = { next: { changed: changes.length, rows: changes.map(c => `${c.p.shopNo ? c.p.shopNo + ' · ' : ''}${c.p.name}: ${word(c.was)} → ${word(c.to)}`) }, reason };
  res.json({ changed: changes.length, rows: changes.map(c => ({ id: c.p.id, name: c.p.name, from: c.was, to: c.to })) });
};

// POST /veg/parties/opening-balances { kind: customer|supplier|transport, rows: [{ id, openingBalance }], reason }: many opening balances in one go (an approver).
// Every row is checked first; only the ones that change are saved; each change is listed in the activity log, with the one reason.
exports.openingBalances = async (req, res) => {
  const b = req.body || {}, kind = ['customer', 'supplier', 'transport'].includes(b.kind) ? b.kind : fail('Choose customers, farmers or transport');
  if (!has(req, 'vegapprove')) fail('Only an approver can change an opening balance', 403);
  const reason = reasonOf(b.reason), rows = Array.isArray(b.rows) ? b.rows : [];
  if (rows.length > 5000) fail('Too many rows at once');
  const parties = new Map((await VegParty.find({ id: { $in: rows.map(r => String((r && r.id) || '')) }, kind }).select('id name shopNo openingBalancePaise').lean()).map(p => [p.id, p]));
  const changes = [];
  for (const r of rows) {
    const p = parties.get(String((r && r.id) || '')) || fail('A row is not one of these ' + (kind === 'supplier' ? 'farmers' : kind + 's') + '. Open the list again.', 409);
    const v = r.openingBalance == null || String(r.openingBalance).trim() === '' ? 0 : signedMoney(r.openingBalance, `the opening balance of ${p.name}`);
    if (v !== (p.openingBalancePaise || 0)) changes.push({ p, from: p.openingBalancePaise || 0, to: v });
  }
  if (!changes.length) fail('Nothing was changed');
  for (const c of changes) await VegParty.updateOne({ id: c.p.id }, { $set: { openingBalancePaise: c.to } });
  res.locals.audit = { next: { kind, changed: changes.length, rows: changes.map(c => `${c.p.shopNo ? c.p.shopNo + ' · ' : ''}${c.p.name}: ₹${c.from / 100} → ₹${c.to / 100}`) }, reason };
  res.json({ changed: changes.length, rows: changes.map(c => ({ id: c.p.id, name: c.p.name, fromPaise: c.from, toPaise: c.to })) });
};

// DELETE /veg/parties/:id: only a customer, farmer or transport company with no history (no Patti, consignment, delivery, invoice, sale, return,
// payment, trays or batch, and no opening balance). One with history is made inactive instead, so its statement stays.
exports.deleteParty = async (req, res) => {
  const was = await VegParty.findOne({ id: String(req.params.id) }).lean() || fail('No such customer, farmer or transport', 404);
  mayKeep(req, was.kind);
  const m = require('../models'), id = was.id;
  const used = await Promise.all([m.VegPatti.exists({ vendorId: id }), m.VegBatch.exists({ vendorId: id }), m.VegTransport.exists({ $or: [{ vendorId: id }, { companyId: id }] }),
    m.VegDistribution.exists({ customerId: id }), m.VegInvoice.exists({ customerId: id }), m.VegSale.exists({ customerId: id }), m.VegReturn.exists({ partyId: id }),
    m.VegPayment.exists({ partyId: id }), m.VegTrayMove.exists({ partyId: id })]);
  if (used.some(Boolean) || was.openingBalancePaise) fail(`${was.name} has entries, so cannot be deleted. Make them inactive instead.`, 409);
  await VegParty.deleteOne({ id });
  res.locals.audit = { entityId: id, previous: { kind: was.kind, partyNo: was.partyNo, name: was.name, code: was.shopNo, place: was.place } };
  res.json({ ok: true });
};

// GET /veg/parties/:id: the party, balance, statement, trays; for a customer their invoices, returns and deliveries too.
exports.getParty = async (req, res) => {
  const p = await VegParty.findOne({ id: String(req.params.id) }).lean() || fail('No such customer, vendor or transport', 404);
  const [bal, ledger, trays, trayRows] = await Promise.all([A.balanceOf(p), A.ledgerOf(p), S.trayTotals({ partyId: p.id }), require('../models').VegTrayMove.find({ partyId: p.id }).sort({ date: -1, _id: -1 }).limit(200).lean()]);
  const extra = {};
  if (p.kind === 'customer') {
    const [inv, ret, dis] = await Promise.all([VegInvoice.find({ customerId: p.id }).sort({ date: -1, _id: -1 }).limit(200).lean(), VegReturn.find({ partyId: p.id }).sort({ date: -1 }).limit(100).lean(), VegDistribution.find({ customerId: p.id }).sort({ date: -1 }).limit(100).lean()]);
    extra.invoices = inv.map(i => ({ id: i.id, invoiceNo: i.invoiceNo, date: i.date, totalPaise: i.totalPaise, status: i.status, items: i.lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)}`).join(', ') }));
    extra.returns = ret.map(r => ({ id: r.id, no: r.no, date: r.date, amountPaise: r.amountPaise, status: r.status }));
    extra.deliveries = dis.map(d => ({ id: d.id, no: d.no, date: d.date, status: d.status, items: d.lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)}`).join(', ') }));
    // What they bought, by vegetable.
    const by = new Map();
    for (const i of inv.filter(i => i.status === 'posted')) for (const l of i.lines) { const x = by.get(l.itemName) || { item: l.itemName, qtyMilli: 0, amountPaise: 0 }; x.qtyMilli += l.qtyMilli; x.amountPaise += l.netPaise; by.set(l.itemName, x); }
    extra.purchases = [...by.values()].map(x => ({ ...x, qty: V.qtyText(x.qtyMilli) })).sort((a, b) => b.amountPaise - a.amountPaise);
  }
  if (p.kind === 'transport') {
    // Every vehicle tracked on its own: its trips (the loads it brought, with the farmer and the Patti) and its freight. A trip with no vehicle number
    // is listed as "No vehicle"; a vehicle on the list with no trips yet shows with nothing.
    const m = require('../models'), trips = await m.VegTransport.find({ companyId: p.id, status: { $ne: 'cancelled' } }).sort({ arrivalDate: -1, _id: -1 }).limit(1000).lean();
    const [farmers, pattis] = await Promise.all([VegParty.find({ id: { $in: [...new Set(trips.map(t => t.vendorId).filter(Boolean))] } }).select('id name shopNo').lean(),
      m.VegPatti.find({ id: { $in: trips.map(t => t.pattiId).filter(Boolean) } }).select('id pattiNo figures').lean()]);
    const fn = new Map(farmers.map(f => [f.id, f])), pn = new Map(pattis.map(x => [x.id, x]));
    extra.trips = trips.map(t => ({ id: t.id, no: t.no, date: t.arrivalDate || t.dispatchDate, vehicleNo: t.vehicleNo || '', farmer: (fn.get(t.vendorId) || {}).name || '', pattiId: t.pattiId,
      pattiNo: (pn.get(t.pattiId) || {}).pattiNo || '', kgMilli: ((pn.get(t.pattiId) || {}).figures || {}).receivedMilli || 0, freightPaise: t.freightPaise + t.otherPaise + (t.coolyPaise || 0) + (t.postagePaise || 0) + (t.cottonBoxPaise || 0), status: t.status }));
    const brandOf = no => (p.vehicleBrands || {})[no] || '', docOf = no => (p.vehicleDocs || {})[no];
    const by = new Map((p.vehicles || []).map(v => [v, { vehicleNo: v, brand: brandOf(v), owned: !!docOf(v), docs: docOf(v) || null, trips: 0, kgMilli: 0, freightPaise: 0, lastDate: '' }]));
    for (const t of extra.trips) {
      const k = t.vehicleNo || '', x = by.get(k) || { vehicleNo: k, brand: brandOf(k), owned: !!docOf(k), docs: docOf(k) || null, trips: 0, kgMilli: 0, freightPaise: 0, lastDate: '' };
      x.trips++; x.kgMilli += t.kgMilli; x.freightPaise += t.freightPaise; if (t.date > x.lastDate) x.lastDate = t.date; by.set(k, x);
    }
    extra.vehicles = [...by.values()];
  }
  // A customer who stopped buying (owes, no bill for over the days, nothing paid since): shown on the bill screens; stopOn: credit billing is stopped for them.
  if (p.kind === 'customer') { const vs = await S.vegSettings(), st = await require('../services/vegCredit').stoppedBuying({ ...p, ...bal }, Number(vs.stopStoppedDays) || 3); if (st) extra.stopped = { ...st, stopOn: !!vs.stopStoppedBuyers }; }
  res.json({ party: { ...strip(p), ...bal, trays: trays.byParty[p.id] || 0, ...(extra.stopped ? { stopped: extra.stopped } : {}) }, ledger, trayLedger: trayRows.map(strip), ...extra });
};

// ---------------- The day's selling rates

// GET /veg/rates?date=&customerId=: the rate board for the day, and (for a customer) the rate they were last billed for each vegetable.
exports.getRates = async (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : today();
  const rates = await VegRate.find({ date }).lean();
  let last = {};
  if (req.query.customerId) {
    const inv = await VegInvoice.find({ customerId: String(req.query.customerId), status: 'posted' }).sort({ date: -1, _id: -1 }).limit(60).select('date lines.itemId lines.ratePaise').lean();
    for (const i of inv) for (const l of i.lines) if (!last[l.itemId]) last[l.itemId] = { ratePaise: l.ratePaise, date: i.date };
  }
  res.json({ date, rates: Object.fromEntries(rates.map(r => [r.itemId, r.ratePaise])), lastForCustomer: last });
};
// PUT /veg/rates { date?, rates: [{ itemId, rate }] }: set the day's rates ('' removes one). Earlier invoices keep their own rates.
exports.setRates = async (req, res) => {
  const date = dateOf(req.body.date || today(), 'The rate date'), list = Array.isArray(req.body.rates) ? req.body.rates.slice(0, 500) : [];
  const ids = new Set((await VegItem.find({ id: { $in: list.map(r => String(r.itemId || '')) } }).select('id').lean()).map(i => i.id));
  for (const r of list) {
    if (!ids.has(String(r.itemId))) fail('Choose a vegetable from the list');
    if (r.rate === '' || r.rate == null) await VegRate.deleteOne({ date, itemId: r.itemId });
    else await VegRate.updateOne({ date, itemId: r.itemId }, { $set: { ratePaise: money(r.rate, 'the rate', { zero: true }), by: req.user.username } }, { upsert: true });
  }
  res.locals.audit = { next: { date, rates: list.length } };
  res.json({ ok: true });
};

// ---------------- Settings

exports.getSettings = async (req, res) => res.json({ settings: await S.vegSettings() });
// PUT /veg/settings: only the keys sent change. An approver only.
exports.updateSettings = async (req, res) => {
  const b = req.body || {}, v = {}, bool = k => { if (b[k] !== undefined) v[k] = !!b[k]; };
  if (b.businessName !== undefined) v.businessName = text(b.businessName, 80);
  if (b.invoiceFooter !== undefined) v.invoiceFooter = text(b.invoiceFooter, 200);
  if (b.wastageDays !== undefined) { const n = Number(b.wastageDays); if (!Number.isInteger(n) || n < 1 || n > 60) fail('Days before unsold vegetables are written off: a whole number from 1 to 60'); v.wastageDays = String(n); }
  if (b.wasteRate !== undefined) { if (!/^\d+(\.\d{1,2})?$/.test(String(b.wasteRate))) fail('The rate for unsold vegetables is an amount in rupees per kg (at most 2 decimals)'); v.wasteRate = String(b.wasteRate); }
  for (const [k, what] of [['coolyBoxRate', 'cooly per box'], ['coolyBigBoxRate', 'cooly per big box'], ['coolyBagRate', 'cooly per bag'], ['postageBoxRate', 'postage per box'], ['postageBagRate', 'postage per bag']])
    if (b[k] !== undefined) { const x = String(b[k] == null ? '' : b[k]).trim(); if (x && !/^\d+(\.\d{1,2})?$/.test(x)) fail(`The ${what} is an amount in rupees (at most 2 decimals), or blank`); v[k] = x; }
  if (b.packTypes !== undefined) {   // [{ id?, name, cooly }]: the pack types and their cooly (₹ each)
    const list = Array.isArray(b.packTypes) ? b.packTypes : fail('The pack types must be a list'), seen = new Set();
    v.packTypes = list.filter(x => x && String(x.name || '').trim()).slice(0, 30).map(x => {
      const name = text(x.name, 30), cooly = String(x.cooly == null ? '' : x.cooly).trim(), id = text(x.id, 20) || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20);
      if (cooly && !/^\d+(\.\d{1,2})?$/.test(cooly)) fail(`The cooly of ${name} is an amount in rupees (at most 2 decimals), or blank`);
      if (seen.has(name.toLowerCase())) fail(`The pack type ${name} is listed twice`); seen.add(name.toLowerCase());
      return { id, name, cooly };
    });
  }
  if (b.commissionPct !== undefined) { const p = Number(b.commissionPct); if (!(p >= 0 && p <= 100) || !/^\d+(\.\d{1,2})?$/.test(String(b.commissionPct))) fail('The commission is a percentage from 0 to 100 (at most 2 decimals)'); v.commissionPct = String(b.commissionPct); }
  for (const [k, n] of [['shopTagline', 80], ['shopAddress', 160], ['shopPhone', 80], ['proprietor', 60], ['shopBlessing', 80], ['shopNameTa', 80], ['shopTaglineTa', 80], ['shopNo', 40]]) if (b[k] !== undefined) v[k] = text(b[k], n);
  if (b.shopLogo !== undefined) { const g = String(b.shopLogo || ''); if (g && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(g)) fail('The logo must be a PNG, JPEG or WebP image'); if (g.length > 70000) fail('The logo is too large: use a smaller picture'); v.shopLogo = g; }
  if (b.taxLabel !== undefined) v.taxLabel = text(b.taxLabel, 20) || 'Tax';
  if (b.taxRatePct !== undefined) { const p = Number(b.taxRatePct); if (!(p >= 0 && p <= 50) || !/^\d+(\.\d{1,2})?$/.test(String(b.taxRatePct))) fail('The tax rate is a percentage from 0 to 50 (at most 2 decimals)'); v.taxRatePct = String(b.taxRatePct); }
  ['taxEnabled', 'roundOff', 'allowNegativeStock', 'requireInspection', 'loadStock', 'oneBillPerDay'].forEach(bool);
  // Stop billing customers who stopped buying: the Super Admin's switch and days.
  if (b.stopStoppedBuyers !== undefined || b.stopStoppedDays !== undefined) {   // (sent unchanged with the other settings by anyone: only a change is the Super Admin's)
    const cur = await S.vegSettings(), on = b.stopStoppedBuyers !== undefined ? !!b.stopStoppedBuyers : !!cur.stopStoppedBuyers;
    let days = cur.stopStoppedDays;
    if (b.stopStoppedDays !== undefined) { const n = Number(b.stopStoppedDays); if (!Number.isInteger(n) || n < 1 || n > 365) fail('Days without buying: a whole number from 1 to 365'); days = String(n); }
    if (on !== !!cur.stopStoppedBuyers || days !== String(cur.stopStoppedDays)) {
      if (!req.user.isAdmin) fail('Only the Super Admin can turn stop billing on or off, or change its days', 403);
      v.stopStoppedBuyers = on; v.stopStoppedDays = days;
    }
  }
  if (v.loadStock === true && !(await S.vegSettings()).loadStock) v.loadStockFrom = require('../utils/dates').today();   // the day it was turned on
  if (b.batchAllocation !== undefined) v.batchAllocation = ['fifo', 'manual'].includes(b.batchAllocation) ? b.batchAllocation : fail('Choose FIFO or manual batch selection');
  if (b.pattiAmountOn !== undefined) v.pattiAmountOn = ['accepted', 'received'].includes(b.pattiAmountOn) ? b.pattiAmountOn : fail('Choose to pay vendors on the accepted or the received weight');
  const list = (k, max) => { if (b[k] !== undefined) { const l = [...new Set((Array.isArray(b[k]) ? b[k] : String(b[k]).split(',')).map(x => text(x, 40)).filter(Boolean))].slice(0, max); if (!l.length) fail('Keep at least one ' + k.replace(/s$/, '')); v[k] = l; } };
  list('locations', 20); list('grades', 10); list('expenseCategories', 40);
  const was = await S.vegSettings(), set = Object.fromEntries(Object.entries(v).map(([k, x]) => ['veg.' + k, x]));
  await Setting.updateOne({}, { $set: set });
  res.locals.audit = { previous: Object.fromEntries(Object.keys(v).map(k => [k, was[k]])), next: v };
  res.json({ settings: await S.vegSettings() });
};
