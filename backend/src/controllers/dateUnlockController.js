// Past-date approvals (models/DateUnlock.js): a Chit or Vegetables admin asks to key in or correct an earlier day; the Super Admin approves or rejects it.
const { DateUnlock } = require('../models');
const { today, isDate } = require('../utils/dates');
const { fail } = require('../utils/http');
const { superFor } = require('../services/pastDate');   // the Super Admin, or for Vegetables the head of Vegetables (vegsuperedit)

// Who may ask for each business: its admins (collection and counter staff work on today only).
const ASKERS = { chit: ['auction'], veg: ['veg', 'vegapprove'] };
const canAsk = (user, business) => user.isAdmin || (ASKERS[business] || []).some(k => user.permissions.includes(k));
const askable = user => Object.keys(ASKERS).filter(b => canAsk(user, b));
// What the screen shows: an approved request whose day has passed is 'expired'.
const view = (x, t = today()) => ({ ...x, _id: undefined, __v: undefined, tenantId: undefined, state: x.status === 'approved' && x.validOn !== t ? 'expired' : x.status, usable: x.status === 'approved' && x.validOn === t });

// GET /date-unlocks?business=&state=: the Super Admin sees everyone's, anyone else their own; newest first.
exports.list = async (req, res) => {
  const u = req.user, f = {}, business = String(req.query.business || '');
  const vegHead = !u.isAdmin && superFor(u, 'veg');   // sees and answers every Vegetables request, and asks for Chit as before
  if (!u.isAdmin && !askable(u).length && !vegHead) fail('You do not have permission to do this', 403);
  if (business) { if (!ASKERS[business]) fail('Unknown business'); f.business = business; }
  if (vegHead) { if (business && business !== 'veg') { f.requestedBy = u.username; } else if (!business) { const mine = askable(u).filter(b => b !== 'veg'); f.$or = [{ business: 'veg' }, ...(mine.length ? [{ business: { $in: mine }, requestedBy: u.username }] : [])]; } }
  else if (!u.isAdmin) { f.requestedBy = u.username; f.business = business || { $in: askable(u) }; }
  const t = today(), rows = (await DateUnlock.find(f).sort({ createdAt: -1 }).limit(300).lean()).map(x => view(x, t));
  const state = String(req.query.state || '');
  res.json({ today: t, canApprove: !!u.isAdmin || (vegHead && (!business || business === 'veg')), canAsk: vegHead ? askable(u).filter(b => b !== 'veg') : askable(u), rows: state ? rows.filter(x => x.state === state) : rows, pending: rows.filter(x => x.state === 'pending').length });
};

// POST /date-unlocks { business, date, reason }
exports.create = async (req, res) => {
  const u = req.user, b = req.body || {}, business = String(b.business || ''), date = String(b.date || '').trim(), reason = String(b.reason || '').trim();
  if (!ASKERS[business]) fail('Choose Chit or Vegetables');
  if (superFor(u, business)) fail('You do not need an approval: past dates are open to you');
  if (!canAsk(u, business)) fail('Only the admin of this business can ask for a past date', 403);
  if (!isDate(date)) fail('Choose the date');
  if (date >= today()) fail('Choose a past date: today needs no approval');
  if (reason.length < 3) fail('Give a reason');
  const t = today(), open = await DateUnlock.findOne({ business, date, requestedBy: u.username, $or: [{ status: 'pending' }, { status: 'approved', validOn: t }] }).lean();
  if (open) fail(open.status === 'pending' ? 'You have already asked for this date: it is waiting for the Super Admin' : 'This date is already approved for you today', 409);
  const x = (await DateUnlock.create({ business, date, reason: reason.slice(0, 200), requestedBy: u.username, requestedName: u.name || u.username, requestedOn: t })).toObject();
  res.locals.audit = { entityId: x.id, next: { business, date, reason: x.reason } };
  res.status(201).json(view(x, t));
};

// POST /date-unlocks/:id/approve { note? } and /reject { note }: Super Admin only, once (a request still pending).
const answer = status => async (req, res) => {
  const x = await DateUnlock.findOne({ id: req.params.id }).lean() || fail('Request not found', 404);
  if (!superFor(req.user, x.business)) fail('Only the Super Admin can approve or reject', 403);
  if (x.requestedBy === req.user.username && !req.user.isAdmin) fail('Your own request is answered by the Super Admin', 403);
  const note = String((req.body || {}).note || '').trim().slice(0, 200), t = today();
  if (status === 'rejected' && note.length < 3) fail('Give a reason for rejecting');
  const done = await DateUnlock.findOneAndUpdate({ id: req.params.id, status: 'pending' },
    { $set: { status, answeredBy: req.user.username, answeredOn: t, answer: note, validOn: status === 'approved' ? t : '' } }, { new: true }).lean();
  if (!done) {
    if (!(await DateUnlock.exists({ id: req.params.id }))) fail('Request not found', 404);
    fail('This request has already been answered', 409);
  }
  res.locals.audit = { entityId: done.id, prev: { status: 'pending' }, next: { status, business: done.business, date: done.date, requestedBy: done.requestedBy, note } };
  res.json(view(done, t));
};
exports.approve = answer('approved');
exports.reject = answer('rejected');
