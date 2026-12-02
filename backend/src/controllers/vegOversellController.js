// Selling from load stock: nobody sells more of a load line than is left. The Vegetable admin asks the Super Admin to sell more of one line (so many
// boxes, bags or kg) with a reason; the Super Admin approves or rejects it; an approval is used once by the next bill of that admin needing it, on
// the day it was approved.
const { VegOversell, VegLoadInvoice } = require('../models');
const { text, has, qty, count } = require('../services/vegInput');
const { today } = require('../utils/dates');
const { fail } = require('../utils/http');

// POST /veg/oversell { loadId, lineId, unit: box|bag|kg, extra, reason }: the Vegetable admin asks.
exports.create = async (req, res) => {
  if (!req.user.isAdmin && !has(req, 'vegapprove')) fail('Only the Vegetable admin can ask to sell more than is left', 403);
  const b = req.body || {}, unit = ['box', 'bag', 'kg', 'loose'].includes(b.unit) ? b.unit : fail('Choose boxes, bags or kg');
  const reason = text(b.reason, 200); if (reason.length < 5) fail('Give a reason (at least 5 letters)');
  const ld = await VegLoadInvoice.findOne({ id: String(b.loadId || ''), status: 'posted' }).lean() || fail('That load invoice was not found', 404);
  const l = ld.lines.find(x => x.lineId === String(b.lineId || '')) || fail('That load line was not found', 404);
  const extra = unit === 'kg' || unit === 'loose' ? qty(b.extra, 'the kg more') : count(b.extra, unit === 'box' ? 'the boxes more' : 'the bags more');
  if (!(extra > 0)) fail('Enter how much more is to be sold');
  if (await VegOversell.exists({ loadId: ld.id, lineId: l.lineId, unit, requestedBy: req.user.username, status: 'pending' })) fail('You have asked for this line already: wait for the Super Admin', 409);
  const o = (await VegOversell.create({ loadId: ld.id, loadNo: ld.no, lineId: l.lineId, vendorId: l.vendorId, itemId: l.itemId, itemName: l.itemName, unit, extra, reason,
    requestedBy: req.user.username, requestedName: req.user.name || req.user.username, requestedOn: today() })).toObject();
  res.locals.audit = { entityId: o.id, next: { load: ld.no, item: l.itemName, unit, extra, reason } };
  res.status(201).json(o);
};
// GET /veg/oversell?status=: the Super Admin sees every request; the Vegetable admin their own.
exports.list = async (req, res) => {
  const f = req.user.isAdmin ? {} : { requestedBy: req.user.username };
  if (['pending', 'approved', 'rejected', 'used'].includes(req.query.status)) f.status = req.query.status;
  const rows = await VegOversell.find(f).sort({ _id: -1 }).limit(300).lean();
  res.json({ rows: rows.map(r => ({ ...r, expired: r.status === 'approved' && r.validOn !== today() })), pending: await VegOversell.countDocuments({ ...(req.user.isAdmin ? {} : { requestedBy: req.user.username }), status: 'pending' }) });
};
const answer = status => async (req, res) => {
  const a = text((req.body || {}).answer || (req.body || {}).note, 200);
  if (status === 'rejected' && a.length < 3) fail('Say why it is rejected');
  const o = await VegOversell.findOneAndUpdate({ id: String(req.params.id), status: 'pending' }, { $set: { status, answeredBy: req.user.username, answeredOn: today(), answer: a, ...(status === 'approved' ? { validOn: today() } : {}) } }, { new: true }).lean();
  if (!o) fail('This request was answered already', 409);
  res.locals.audit = { entityId: o.id, next: { status, load: o.loadNo, item: o.itemName, unit: o.unit, extra: o.extra } };
  res.json(o);
};
exports.approve = answer('approved');
exports.reject = answer('rejected');
