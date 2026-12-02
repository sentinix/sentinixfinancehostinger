// Vegetables wholesale: requests to edit or delete a bill (invoice) or an arrival. Anyone who works on bills or arrivals but is not an approver asks, with a reason;
// an approver approves (a delete is then done at once; an edit lets the one who asked change the bill once) or refuses with an answer. An approver does not need to ask.
const { VegChangeRequest, VegInvoice, VegArrival, VegPatti } = require('../models');
const U = require('../services/vegUndo');
const { text, strip, has, deskOnly, reasonOf, dayEdit } = require('../services/vegInput');
const { nowTime, today } = require('../utils/dates');
const { fail } = require('../utils/http');
const sell = require('./vegSalesController');
const arrive = require('./vegArrivalEntryController');

const stamp = () => `${today()} ${nowTime()}`;

// The thing asked about: its number, and whether it can be changed at all. The collector at the desk (deskOnly) asks only about what they entered themselves.
async function target(kind, id, action, req) {
  const own = req && deskOnly(req) ? req.user.username : '';
  if (kind === 'invoice') {
    const i = await VegInvoice.findOne({ id: String(id || '') }).lean();
    if (!i || (own && i.by !== own)) fail('No such invoice', 404);
    if (i.status !== 'posted') fail('This invoice is already cancelled', 409);
    return { no: i.invoiceNo, rec: i, mine: !!req && ((i.by === req.user.username && i.date === today()) || dayEdit(req, i.date)) };
  }
  if (kind === 'arrival') {
    const a = await VegArrival.findOne({ id: String(id || '') }).lean();
    if (!a || !a.entryStatus || (own && a.createdBy !== own)) fail('No such arrival', 404);
    if (a.status === 'cancelled') fail('This arrival is already discarded', 409);
    if (action === 'edit') fail('An arrival is corrected with "Ask correction" on it; ask to delete it here', 400);
    // Deleted at once only while nothing was made from it (no bill, no Patti): otherwise those would go with it, which is the admin's call.
    const clean = async () => !(a.lines || []).some(l => l.billStatus || l.paidPattiId || (l.retailSoldMilli || 0) > 0) && !(await U.invoicesOfArrival(a)).length && !(await U.stockPattisOfArrival(a)).length;
    return { no: a.no, rec: a, mine: !!req && ((a.createdBy === req.user.username && a.date === today()) || dayEdit(req, a.date)) && await clean() };
  }
  return fail('Choose a bill or an arrival', 400);
}

// POST /veg/change-requests { kind: 'invoice'|'arrival', targetId, action: 'edit'|'delete', reason }
exports.create = async (req, res) => {
  const b = req.body || {}, kind = String(b.kind || ''), action = String(b.action || ''), reason = reasonOf(b.reason), by = req.user.username;
  if (!['edit', 'delete'].includes(action)) fail('Choose edit or delete', 400);
  const t = await target(kind, b.targetId, action, req);
  if (await VegChangeRequest.exists({ kind, targetId: String(b.targetId), action, status: { $in: ['open', 'approved'] } })) fail(`There is already a request to ${action} ${t.no}`, 409);
  // Whoever made a bill or an arrival deletes it on its own day without asking (the collector at the desk fixes their own mistake); an earlier day needs the admin.
  if (action === 'delete' && t.mine && !has(req, 'vegapprove')) {
    const why = `${reason} (deleted on its own day by ${by})`.slice(0, 200);
    if (kind === 'invoice') await U.undoInvoice(req, t.rec, why); else await U.undoArrival(req, t.rec, why);
    const r = (await VegChangeRequest.create({ kind, targetId: String(b.targetId), targetNo: t.no, action, reason, by, at: stamp(), status: 'done', answer: 'Own entry, deleted on its own day', answeredBy: by, answeredAt: stamp() })).toObject();
    res.locals.audit = { entityId: r.id, next: { kind, no: t.no, action, reason, done: 'own entry, same day' } };
    return res.status(201).json(strip(r));
  }
  const r = (await VegChangeRequest.create({ kind, targetId: String(b.targetId), targetNo: t.no, action, reason, by, at: stamp() })).toObject();
  res.locals.audit = { entityId: r.id, next: { kind, no: t.no, action, reason } };
  res.status(201).json(strip(r));
};

// GET /veg/change-requests?status=open|approved|rejected|done&kind&targetId: an approver sees every request, anyone else only their own.
exports.list = async (req, res) => {
  const f = {};
  if (!has(req, 'vegapprove')) f.by = req.user.username;
  for (const k of ['status', 'kind', 'targetId']) if (req.query[k]) f[k] = String(req.query[k]);
  const rows = await VegChangeRequest.find(f).sort({ _id: -1 }).limit(300).lean();
  res.json({ rows: rows.map(strip), open: rows.filter(r => r.status === 'open').length });
};

// POST /veg/change-requests/:id/approve { answer? }
exports.approve = async (req, res) => {
  const r = await VegChangeRequest.findOne({ id: String(req.params.id) }).lean() || fail('No such request', 404), by = req.user.username;
  if (r.status !== 'open') fail('This request was already answered', 409);
  const won = await VegChangeRequest.findOneAndUpdate({ id: r.id, status: 'open' }, { $set: { status: r.action === 'delete' ? 'done' : 'approved', answer: text(req.body.answer, 200), answeredBy: by, answeredAt: stamp() } }, { new: true }).lean();
  if (!won) fail('This request was answered a moment ago', 409);
  try {
    if (r.action === 'delete') {
      const why = `${r.reason} (asked by ${r.by}, approved by ${by})`.slice(0, 200);
      // A bill alone (its Pattis stay); an arrival with its bills and Pattis (services/vegUndo.js).
      if (r.kind === 'invoice') await U.undoInvoice(req, await VegInvoice.findOne({ id: r.targetId }).lean() || fail('No such invoice', 404), why);
      else await U.undoArrival(req, await VegArrival.findOne({ id: r.targetId }).lean() || fail('No such arrival', 404), why);
    }
  } catch (e) {   // it could not be done: the request stays open for another look
    await VegChangeRequest.updateOne({ id: r.id }, { $set: { status: 'open', answer: '', answeredBy: '', answeredAt: '' } });
    throw e;
  }
  res.locals.audit = { entityId: r.id, next: { kind: r.kind, no: r.targetNo, action: r.action, asked: r.reason, by: r.by }, reason: text(req.body.answer, 200) };
  res.json(strip(won));
};

// POST /veg/change-requests/:id/reject { answer }
exports.reject = async (req, res) => {
  const r = await VegChangeRequest.findOne({ id: String(req.params.id) }).lean() || fail('No such request', 404), by = req.user.username, answer = reasonOf(req.body.answer);
  const won = await VegChangeRequest.findOneAndUpdate({ id: r.id, status: 'open' }, { $set: { status: 'rejected', answer, answeredBy: by, answeredAt: stamp() } }, { new: true }).lean();
  if (!won) fail('This request was already answered', 409);
  res.locals.audit = { entityId: r.id, next: { kind: r.kind, no: r.targetNo, action: r.action, asked: r.reason, answer }, reason: answer };
  res.json(strip(won));
};

// ---------------- Delete with what was made from it (an approver: the Super Admin or the Vegetables admin)

const recordOf = async (kind, id) => {
  if (kind === 'arrival') { const a = await VegArrival.findOne({ id: String(id || '') }).lean(); if (!a || !a.entryStatus) fail('No such arrival', 404); if (a.status === 'cancelled') fail('This arrival is already deleted', 409); return { rec: a, no: a.no }; }
  if (kind === 'invoice') { const i = await VegInvoice.findOne({ id: String(id || '') }).lean() || fail('No such bill', 404); if (i.status !== 'posted') fail('This bill is already deleted', 409); return { rec: i, no: i.invoiceNo }; }
  if (kind === 'patti') { const p = await VegPatti.findOne({ id: String(id || '') }).lean() || fail('No such Patti', 404); if (p.status === 'cancelled') fail('This Patti is already deleted', 409); return { rec: p, no: p.pattiNo }; }
  return fail('Choose an arrival, a bill or a Patti', 400);
};
// GET /veg/delete-plan?kind=arrival|invoice|patti&id: what deleting it takes with it (bills, Pattis, money received and paid), to show before confirming.
exports.deletePlan = async (req, res) => {
  const kind = String(req.query.kind || ''), { rec, no } = await recordOf(kind, req.query.id);
  res.json({ kind, id: rec.id, no, ...(await U.planFor(kind, rec)) });
};
// POST /veg/delete { kind, id, reason }: deletes it with everything made from it, in order (Pattis with their payments reversed, then bills, then the arrival).
// All of it is kept, marked deleted, with the reason; the activity log lists every number.
exports.deleteAll = async (req, res) => {
  const b = req.body || {}, kind = String(b.kind || ''), reason = reasonOf(b.reason), { rec, no } = await recordOf(kind, b.id), by = req.user.username;
  const why = `${reason} (deleted by ${by})`.slice(0, 200);
  let done;
  const keepStock = !!b.keepStock && kind === 'arrival';
  if (keepStock && !require('../services/pastDate').superFor(req.user, 'veg')) fail('Only the Super Admin can delete an arrival and keep its stock', 403);
  if (kind === 'arrival') done = await U.undoArrival(req, rec, why, { keepStock });
  else if (kind === 'invoice') done = await U.undoInvoice(req, rec, why);
  else done = { pattis: [await U.undoPatti(req, rec, why)], invoices: [] };
  res.locals.audit = { entityId: rec.id, next: { kind, no, pattis: done.pattis.map(p => `${p.pattiNo}${p.paymentsReversed ? ` (${p.paymentsReversed} payment(s) reversed)` : ''}`), invoices: done.invoices }, reason };
  res.json({ kind, no, ...done });
};
