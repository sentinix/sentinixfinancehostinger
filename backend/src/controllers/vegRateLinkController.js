// Patti rate fixing: the owner's link. Staff make a link for one sale date on the Patti rate fixing sheet and send it (WhatsApp); the owner opens it on the
// phone without signing in, enters the Patti weights and rates of that day's rows and submits them. The rates wait on the link (models/VegRateLink); the
// sheet fills them in and the Pattis are made there, by the same code as always (vegDaySheetController.fixRates), so the link changes no Patti and no price.
//
// The link's secret is 32 random bytes (crypto.randomBytes); only its SHA-256 is stored. It opens one sale date's rows and nothing else: no other date
// (the date comes from the link, never from the request), no farmer's phone or account, no bills, no menu. It runs out (1–72 hours) and can be revoked;
// a submitted link takes no more changes until staff reopen it. Every making, revoking, reopening, saving and submitting is in the activity log.
const crypto = require('crypto');
const { VegRateLink, AuditLog } = require('../models');
const { fail } = require('../utils/http');
const { dateOf } = require('../services/vegInput');
const { today } = require('../utils/dates');
const { runWithTenant, withoutTenant } = require('../services/tenancy');
const V = require('../services/vegBook');

const hashOf = token => crypto.createHash('sha256').update(String(token)).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;   // 32 bytes, base64url without padding
const HOURS = { min: 1, max: 72, def: 24 };
const MAX_RATE_PAISE = 100000 * 100;      // ₹1,00,000 a kg: a typing mistake above this

const view = (l, now = new Date()) => l && ({ id: l.id, saleDate: l.saleDate, status: l.status, expired: l.status === 'active' && new Date(l.expiresAt) <= now,
  createdAt: l.createdAt, createdBy: l.createdBy, expiresAt: l.expiresAt, savedAt: l.savedAt, submittedAt: l.submittedAt, revokedAt: l.revokedAt, revokedBy: l.revokedBy,
  reopenedAt: l.reopenedAt, reopenedBy: l.reopenedBy, rates: l.rates || [] });

// The owner's typed figures checked against the day's sheet: only its rows (by key and kind), a weight in kg (≤ 3 decimals) and a rate in ₹/kg (≤ 2 decimals).
// The weight alone, the rate alone or both may be sent (nothing is required: the office fills the rest on the Patti rate fixing sheet). A blank row is left out. Pure (no database): tested in test/veg-rate-link.test.js.
function cleanRates(sheet, input, { submit = false } = {}) {
  const rows = new Map((sheet.rows || []).map(r => ['row|' + r.key, r])), left = new Map((sheet.left || []).map(r => ['left|' + r.key, r]));
  const out = [], seen = new Set();
  if (!Array.isArray(input)) fail('Send the rates as a list');
  if (input.length > 2000) fail('Too many rows');
  for (const x of input) {
    if (!x || typeof x !== 'object') continue;
    const kind = x.kind === 'left' ? 'left' : x.kind === 'row' ? 'row' : '', k = kind + '|' + String(x.key || ''), r = (kind === 'row' ? rows : left).get(k);
    if (!kind || !r) fail('Some rows are no longer on the sheet (a Patti was made or a sale changed just now). Open the link again.', 409);
    if (seen.has(k)) fail('A row was sent twice'); seen.add(k);
    const w = String(x.weight == null ? '' : x.weight).trim(), t = String(x.rate == null ? '' : x.rate).trim();
    if (!w && !t) continue;
    const what = `${r.itemName}${r.mudakku ? ' (Mudakku)' : ''} of ${r.farmer || 'the farmer'}`;
    let wm = 0, rp = 0;
    if (w) { try { wm = V.toMilli(w); } catch (e) { fail(`Enter the Patti weight of ${what} in kg (at most 3 decimals)`); } if (!(wm > 0)) fail(`The Patti weight of ${what} must be more than zero`); }
    if (t) { if (!/^\d+(\.\d{1,2})?$/.test(t)) fail(`Enter the rate of ${what} in rupees a kg (at most 2 decimals)`); rp = Math.round(Number(t) * 100); if (!(rp > 0) || rp > MAX_RATE_PAISE) fail(`The rate of ${what} must be more than zero and at most ₹1,00,000 a kg`); }
    out.push({ kind, key: r.key, vendorId: r.vendorId, itemId: String(r.itemId), itemName: r.itemName, mudakku: !!r.mudakku, weight: w ? (wm / 1000).toFixed(3).replace(/\.?0+$/, '') : '', rate: t ? (rp / 100).toFixed(2) : '' });
  }
  if (submit && !out.length) fail('Enter at least one rate before submitting');
  return out;
}

// The day's sheet as the owner sees it, as on the office's Patti rate fixing sheet: per row the farmer's name, the vegetable, the kg sold, its sale value and
// average rate (rows), or the stock left (left); the rows already in a Patti (sold, for the day's overall sales by vegetable only: not editable) and the
// day's totals. No Patti figures, deductions or payments.
async function ownerSheet(saleDate) {
  const day = await require('./vegDaySheetController').rateFixingDay(saleDate);
  return {
    rows: day.rows.map(r => ({ kind: 'row', key: r.key, vendorId: r.vendorId, itemId: String(r.itemId), farmer: r.farmer, farmerCode: r.farmerCode, itemName: r.itemName, mudakku: !!r.mudakku, unit: r.byBox ? 'box' : 'kg', ...(r.byBox ? { byBox: true } : {}), qtyMilli: r.qtyMilli, valuePaise: r.valuePaise || 0, boxes: r.boxes || 0, avgRatePaise: r.avgRatePaise })),
    left: day.left.map(r => ({ kind: 'left', key: r.key, vendorId: r.vendorId, itemId: String(r.itemId), farmer: r.farmer, farmerCode: r.farmerCode, itemName: r.itemName, mudakku: !!r.mudakku, unit: 'kg', kgMilli: r.kgMilli, weighedMilli: r.weighedMilli || 0, boxes: r.boxes || 0, bags: r.bags || 0, avgRatePaise: r.avgRatePaise || 0 })),
    fixed: day.fixed.map(r => ({ vendorId: r.vendorId, farmer: r.farmer, itemId: String(r.itemId), itemName: r.itemName, mudakku: !!r.mudakku, qtyMilli: r.qtyMilli || 0, valuePaise: r.valuePaise || 0, boxes: r.boxes || 0 })),
    day: day.day, fixedRows: day.fixed.length, shop: day.shop ? { name: day.shop.name, nameTa: day.shop.nameTa } : null
  };
}

const hoursOf = h => { if (h === undefined || h === null || h === '') return HOURS.def; const n = Number(h); if (!Number.isInteger(n) || n < HOURS.min || n > HOURS.max) fail(`The link lasts ${HOURS.min} to ${HOURS.max} hours`); return n; };

// ---------- Staff (signed in, Patti rate fixing)

// GET /veg/rate-fixing/link?date: the latest link of the sale date (its secret is never shown again), with the owner's rates.
exports.get = async (req, res) => {
  const saleDate = dateOf(req.query.date, 'The sale date');
  const l = await VegRateLink.findOne({ saleDate }).sort({ _id: -1 }).lean();
  res.json({ link: view(l) });
};

// POST /veg/rate-fixing/link { date, hours? }: a new link for the sale date. The one before (if any) is revoked and its rates carried over as the draft.
exports.create = async (req, res) => {
  const b = req.body || {}, saleDate = dateOf(b.date, 'The sale date'), hours = hoursOf(b.hours), by = req.user.username, now = new Date();
  const before = await VegRateLink.findOne({ saleDate, status: { $in: ['active', 'submitted'] } }).sort({ _id: -1 }).lean();
  if (before) await VegRateLink.updateMany({ saleDate, status: { $in: ['active', 'submitted'] } }, { $set: { status: 'revoked', revokedBy: by, revokedAt: now } });
  const token = newToken();
  // rates (Send again to owner): the office's figures now on the sheet (after it changed some) are the new link's starting rates, for the owner to check and submit
  // again; otherwise the rates of the link before carry over.
  const rates = Array.isArray(b.rates) ? cleanRates(await ownerSheet(saleDate), b.rates, { submit: false }) : before ? before.rates : [];
  const l = await VegRateLink.create({ tokenHash: hashOf(token), saleDate, expiresAt: new Date(now.getTime() + hours * 3600e3), createdBy: by, rates, savedAt: rates.length ? now : null });
  res.locals.audit = { entityId: l.id, next: { saleDate, hours, expiresAt: l.expiresAt, replaced: before ? before.id : '', ...(Array.isArray(b.rates) ? { resentWithOfficeRates: rates.length } : {}) } };
  res.status(201).json({ link: view(l.toObject()), token });   // the secret: shown this once (the screen makes the URL with its own address)
};

// POST /veg/rate-fixing/link/:id/revoke: the link stops working at once.
exports.revoke = async (req, res) => {
  const l = await VegRateLink.findOneAndUpdate({ id: req.params.id, status: { $in: ['active', 'submitted'] } }, { $set: { status: 'revoked', revokedBy: req.user.username, revokedAt: new Date() } }, { new: true }).lean();
  if (!l) fail('This link is revoked already or was replaced by a new one', 409);
  res.locals.audit = { entityId: l.id, next: { saleDate: l.saleDate, status: 'revoked' } };
  res.json({ link: view(l) });
};

// POST /veg/rate-fixing/link/:id/reopen { hours? }: the owner may change the submitted rates again (and a link run out is given more time).
exports.reopen = async (req, res) => {
  const l0 = await VegRateLink.findOne({ id: req.params.id }).lean();
  if (!l0 || l0.status === 'revoked') fail('This link is revoked or was replaced: make a new one', 409);
  const now = new Date(), hours = hoursOf((req.body || {}).hours), expiresAt = new Date(Math.max(new Date(l0.expiresAt).getTime(), now.getTime() + hours * 3600e3));
  const l = await VegRateLink.findOneAndUpdate({ id: l0.id, status: { $in: ['active', 'submitted'] } }, { $set: { status: 'active', expiresAt, reopenedBy: req.user.username, reopenedAt: now } }, { new: true }).lean();
  if (!l) fail('This link was revoked just now', 409);
  res.locals.audit = { entityId: l.id, previous: { status: l0.status, expiresAt: l0.expiresAt }, next: { status: 'active', expiresAt } };
  res.json({ link: view(l) });
};

// ---------- The owner (no sign-in: the link's secret)

// A tiny limit per address on the open link endpoints (the secret cannot be guessed; this keeps a stuck phone or a script from hammering the server).
const hits = new Map();
function limited(req) {
  const k = req.ip || '', now = Date.now(), h = (hits.get(k) || []).filter(t => now - t < 60e3);
  h.push(now); hits.set(k, h);
  if (hits.size > 5000) for (const [x, v] of hits) if (!v.some(t => now - t < 60e3)) hits.delete(x);
  if (h.length > 60) fail('Too many requests. Wait a minute and try again.', 429);
}
// The link of the secret, in its organization's context. Wrong, revoked or run out: refused (the same answer for a wrong and an unknown secret).
async function linkOf(req, fn) {
  limited(req);
  const token = String(req.params.token || '');
  if (!TOKEN_RE.test(token)) fail('This link is not valid. Ask for a new one.', 404);
  const l = await withoutTenant(() => VegRateLink.findOne({ tokenHash: hashOf(token) }).lean());
  if (!l) fail('This link is not valid. Ask for a new one.', 404);
  if (l.status === 'revoked') fail('This link was cancelled. Ask for a new one.', 410);
  return runWithTenant(l.tenantId, () => fn(l));
}
const log = (l, action, next, req) => AuditLog.create({ date: today(), by: 'owner-link', userId: '', action, entityType: 'veg_rate_link', entityId: l.id, next,
  method: req.method, route: '/public/owner-rates/:token', path: '/api/public/owner-rates/(link)', body: {}, note: { saleDate: l.saleDate, ip: req.ip || '' } })
  .catch(e => console.error('Could not write the activity log: ' + e.message));

// GET /public/owner-rates/:token: the sale date's rows to fix, with the owner's rates so far.
exports.ownerGet = async (req, res) => {
  await linkOf(req, async l => {
    const now = new Date(), expired = new Date(l.expiresAt) <= now;
    const base = { saleDate: l.saleDate, status: l.status, expired, expiresAt: l.expiresAt, submittedAt: l.submittedAt, savedAt: l.savedAt, rates: l.rates || [] };
    if (expired && l.status === 'active') return res.status(410).json({ ...base, error: 'This link has run out. Ask for a new one.' });
    res.json({ ...base, ...(await ownerSheet(l.saleDate)) });
  });
};

// GET /public/owner-rates/:token/detail?vendorId=&itemId=&mud=1: for the owner's link, what is behind one row of its sale date (every arrival and sale of that farmer and
// vegetable, with kg, price, amount and bill), as the office sees it on Patti rate fixing. Only rows of the link's own sheet; refused once the link ran out.
exports.ownerDetail = async (req, res) => {
  await linkOf(req, async l => {
    if (new Date(l.expiresAt) <= new Date()) fail('This link has run out. Ask for a new one.', 410);
    const vendorId = String(req.query.vendorId || ''), itemId = String(req.query.itemId || ''), mud = req.query.mud === '1';
    const sheet = await ownerSheet(l.saleDate), all = [...(sheet.rows || []), ...(sheet.fixed || [])];
    if (!all.some(r => r.vendorId === vendorId && String(r.itemId) === itemId)) fail('That row is not on this sheet', 404);
    res.json(await require('./vegDaySheetController').rateFixingDetailOf(l.saleDate, vendorId, itemId, mud));
  });
};

// PUT /public/owner-rates/:token { rates: [{ kind, key, weight, rate }], submit? }: save the draft, or submit (once; staff can reopen).
exports.ownerSave = async (req, res) => {
  await linkOf(req, async l => {
    const b = req.body || {}, submit = b.submit === true, now = new Date();
    if (l.status === 'submitted') fail('These rates were submitted already. Ask the office to reopen the link to change them.', 409);
    if (new Date(l.expiresAt) <= now) fail('This link has run out. Ask for a new one.', 410);
    const rates = cleanRates(await ownerSheet(l.saleDate), b.rates, { submit });
    const set = submit ? { rates, status: 'submitted', submittedAt: now, savedAt: now } : { rates, savedAt: now };
    // Only from active and not run out, in one step: two submits at once make one submission; a revoke at the same moment wins.
    const x = await VegRateLink.findOneAndUpdate({ id: l.id, status: 'active', expiresAt: { $gt: now } }, { $set: set }, { new: true }).lean();
    if (!x) fail('This link was submitted, cancelled or ran out just now. Open it again.', 409);
    log(x, submit ? 'veg_rate_link_submitted' : 'veg_rate_link_draft_saved', { saleDate: x.saleDate, rows: rates.length, rates: rates.map(r => ({ farmer: r.vendorId, item: r.itemName, mudakku: r.mudakku, kind: r.kind, weight: r.weight, rate: r.rate })) }, req);
    res.json({ ok: true, status: x.status, savedAt: x.savedAt, submittedAt: x.submittedAt, rates: x.rates });
  });
};

module.exports.cleanRates = cleanRates;
module.exports.hashOf = hashOf;
module.exports.TOKEN_RE = TOKEN_RE;
