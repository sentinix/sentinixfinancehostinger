// Past-date approvals (models/DateUnlock.js): a Chit admin asks to key in or correct an earlier day; the Owner approves or rejects it.
const { DateUnlock } = require('../models');
const { today, isDate } = require('../utils/dates');
const { fail } = require('../utils/http');
const investors = require('./investorController'), finance = require('./financeController');

// Who may ask for each business: its admins (collection and counter staff work on today only).
const { ASKERS, canAsk, canSend } = require('../services/pastDate');
const askable = user => Object.keys(ASKERS).filter(b => canAsk(user, b));
// Whose own requests are shown: also a Cashier's, whose Finance entries of a past date are sent by the Collect form.
const listable = user => Object.keys(ASKERS).filter(b => canAsk(user, b) || canSend(user, b));
// What the screen shows: an approved request whose day has passed is 'expired'.
// One approved for a change only is 'applied': the change is made and the date was never opened.
const view = (x, t = today()) => ({ ...x, ...(x.change ? { change: { ...x.change, body: undefined, who: undefined } } : {}), _id: undefined, __v: undefined, tenantId: undefined, state: x.status === 'approved' && x.change ? 'applied' : x.status === 'approved' && x.validOn !== t ? 'expired' : x.status, usable: x.status === 'approved' && x.validOn === t });

// GET /date-unlocks?business=&state=: the Owner sees everyone's, anyone else their own; newest first.
exports.list = async (req, res) => {
  const u = req.user, f = {}, business = String(req.query.business || '');
  if (!u.isAdmin && !listable(u).length) fail('You do not have permission to do this', 403);
  if (business && !ASKERS[business]) fail('Unknown business');
  f.business = business || { $in: u.isAdmin ? Object.keys(ASKERS) : listable(u) };   // requests of a business since removed (Vegetables) are not shown
  if (!u.isAdmin) f.requestedBy = u.username;
  const t = today(), rows = (await DateUnlock.find(f).sort({ createdAt: -1 }).limit(300).lean()).map(x => view(x, t));
  const state = String(req.query.state || '');
  res.json({ today: t, canApprove: !!u.isAdmin, canAsk: askable(u), rows: state ? rows.filter(x => x.state === state) : rows, pending: rows.filter(x => x.state === 'pending').length });
};

// POST /date-unlocks { business, date, reason }
exports.create = async (req, res) => {
  const u = req.user, b = req.body || {}, business = String(b.business || ''), date = String(b.date || '').trim(), reason = String(b.reason || '').trim();
  if (!ASKERS[business]) fail('Choose the business');
  if (u.isAdmin) fail('You do not need an approval: past dates are open to you');
  if (!canAsk(u, business)) fail('Only the admin of this business can ask for a past date', 403);
  if (!isDate(date)) fail('Choose the date');
  if (date >= today()) fail('Choose a past date: today needs no approval');
  if (reason.length < 3) fail('Give a reason');
  const t = today(), open = await DateUnlock.findOne({ business, date, requestedBy: u.username, change: { $exists: false }, $or: [{ status: 'pending' }, { status: 'approved', validOn: t }] }).lean();
  if (open) fail(open.status === 'pending' ? 'You have already asked for this date: it is waiting for the Owner' : 'This date is already approved for you today', 409);
  const x = (await DateUnlock.create({ business, date, reason: reason.slice(0, 200), requestedBy: u.username, requestedName: u.name || u.username, requestedOn: t })).toObject();
  res.locals.audit = { entityId: x.id, next: { business, date, reason: x.reason } };
  res.status(201).json(view(x, t));
};

// POST /date-unlocks/:id/approve { note? } and /reject { note }: Owner only, once (a request still pending).
const answer = status => async (req, res) => {
  const x = await DateUnlock.findOne({ id: req.params.id }).lean() || fail('Request not found', 404);
  if (!req.user.isAdmin) fail('Only the Owner can approve or reject', 403);
  const note = String((req.body || {}).note || '').trim().slice(0, 200), t = today();
  if (status === 'rejected' && note.length < 3) fail('Give a reason for rejecting');
  const done = await DateUnlock.findOneAndUpdate({ id: req.params.id, status: 'pending' },
    { $set: { status, answeredBy: req.user.username, answeredOn: t, answer: note, validOn: status === 'approved' && !x.change ? t : '' } }, { new: true }).lean();
  if (!done) {
    if (!(await DateUnlock.exists({ id: req.params.id }))) fail('Request not found', 404);
    fail('This request has already been answered', 409);
  }
  if (done.change && status === 'approved') {
    const asked = { username: done.requestedBy, id: done.requestedById, name: done.requestedByName || done.requestedName };
    try { res.locals.audit = { ...(await (done.business === 'finance' ? finance.applyChange(done.change, asked, req) : investors.applyChange(done.change, asked, req.user.username))), reason: done.reason }; }
    catch (e) { await DateUnlock.updateOne({ id: done.id, status: 'approved' }, { $set: { status: 'pending', answeredBy: '', answeredOn: '', answer: '' } }); throw e; }
    return res.json(view(done, t));
  }
  res.locals.audit = { entityId: done.id, prev: { status: 'pending' }, next: { status, business: done.business, date: done.date, requestedBy: done.requestedBy, note } };
  res.json(view(done, t));
};
exports.approve = answer('approved');
exports.reject = answer('rejected');
