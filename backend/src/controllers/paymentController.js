const { Setting, PaymentMode, Block, Member, Chit, Payment } = require('../models');
const { PUBLIC, findOr404, getSettings, isActive } = require('../services/dataService');
const { ledger } = require('../services/calc');
const { assertChitVisible, dayLocked, visibleBlockIds } = require('../services/scope');
const { today, nowTime, nowHM, isHM, clock, isDate, addDays, diffDays } = require('../utils/dates');
const { newId } = require('../utils/ids');
const { str, fail, need, ok } = require('../utils/http');

// POST /api/chits/:id/payments  { days, mode, forDate?, date?, time? }
// date is the day the money was received (today or earlier, not before the collection start; default today) and decides which day it
// pays on the calendar. time ('HH:MM', not in the future on today) is when it was taken; without it the receipt is stamped with the current time.
// forDate: collect one chosen missed day (from the calendar). Everything else about the receipt is as usual.
exports.collect = async (req, res) => {
  const c = await findOr404(Chit, req.params.id, 'Chit'), now = today();
  let t = now; // the collection date
  if (req.body.date) {
    t = String(req.body.date);
    if (!isDate(t)) fail('Enter the date the money was received');
    if (t > now) fail('The collection date cannot be in the future');
  }
  if (!c.handoverDate || c.closed) fail('This chit is not open for collection');
  if (c.startDate > t) fail(t === now ? 'Collection for this chit starts on ' + c.startDate : 'Collection for this chit starts on ' + c.startDate + ', so it cannot be dated before that');
  const days = Math.round(Number(req.body.days));
  if (!(days >= 1)) fail('Enter the number of days being paid');
  const forDate = req.body.forDate ? String(req.body.forDate) : '';
  if (forDate && (!/^\d{4}-\d{2}-\d{2}$/.test(forDate) || days !== 1)) fail('Choose one missed day to collect');
  if (forDate && forDate > t) fail('The money cannot be dated before the day it pays for');
  if (!(await isActive(PaymentMode, req.body.mode))) fail('Choose an active payment mode');
  let time = nowTime();
  if (req.body.time) {
    if (!isHM(req.body.time)) fail('Enter the time as hours and minutes');
    if (t === now && req.body.time > nowHM()) fail('The time cannot be in the future');
    time = clock(req.body.time);
  }
  await assertChitVisible(req.user, c);
  const m = await Member.findOne({ id: c.memberId }).lean();
  const b = m ? await Block.findOne({ id: m.blockId }).lean() : null;
  const collector = b ? b.collector : '';
  if (await dayLocked(t, collector)) fail(`${collector}'s cash for ${t === now ? 'today' : t} is already received at the office. Untick it on Day close to add more.`, 409);

  if (forDate) { // only a day the calendar shows as missed can be collected on its own
    const pays = await Payment.find({ chitId: c.id, voided: { $ne: true } }).select(PUBLIC).sort({ date: 1, _id: 1 }).lean();
    const day = ledger(await getSettings(), c, pays).days.find(x => x.date === forDate);
    if (!day || day.status !== 'missed') fail('That day is not a missed day on this chit');
  }

  // Reserve the days atomically so two collectors entering the same shop at once cannot overpay.
  const reserved = await Chit.findOneAndUpdate(
    { id: c.id, closed: { $ne: true }, paidDays: { $lte: c.days - days } },
    { $inc: { paidDays: days } }, { new: true });
  if (!reserved) {
    const now = await Chit.findOne({ id: c.id }).lean();
    fail(`Only ${Math.max(0, c.days - (now.paidDays || 0))} days remain on this chit`);
  }
  try {
    // Atomic counter: every receipt number is used once, even with several collectors.
    const s = await Setting.findOneAndUpdate({}, { $inc: { receiptNo: 1 } }, { new: true }).lean();
    const payment = { id: newId('p'), chitId: c.id, date: t, time, days, amount: days * c.daily,
      mode: req.body.mode, collector, by: req.user.username, receiptNo: s.prefix + '-' + s.receiptNo, forDate };
    await Payment.create(payment);
    ok(res, { payment });
  } catch (e) {
    await Chit.updateOne({ id: c.id }, { $inc: { paidDays: -days } }); // give the reserved days back
    if (e && e.code === 11000 && forDate) fail('That day has already been collected', 409);
    throw e;
  }
};

// POST /api/payments/:id/void  { reason }: the receipt stays on record, marked void, and stops counting.
// Anyone who collects may void their own receipt from today until the day is closed for that collector.
// The 'void' permission can void any receipt from any day, closed or not. Every void needs a reason.
exports.voidPayment = async (req, res) => {
  const p = await findOr404(Payment, req.params.id, 'Payment');
  if (p.voided) fail('This receipt is already void');
  const reason = need(str(req.body.reason), 'Give a reason for voiding this receipt');
  if (!req.user.permissions.includes('void')) {
    if (p.date !== today()) fail('Only today\'s receipts can be voided here. Ask a manager to correct an earlier day.', 403);
    if (p.by !== req.user.username) fail('You can only void receipts you entered yourself. Ask a manager.', 403);
    if (await dayLocked(p.date, p.collector)) fail(`${p.collector}'s cash for today is already received at the office. Ask a manager.`, 409);
  }
  const chit = await Chit.findOne({ id: p.chitId }).lean();
  if (chit) await assertChitVisible(req.user, chit);
  const done = await Payment.findOneAndUpdate({ id: p.id, voided: { $ne: true } },
    { $set: { voided: true, voidReason: reason, voidedBy: req.user.username, voidDate: today(), voidedAt: new Date() } });
  if (!done) fail('This receipt is already void');
  // Give the days back; a chit that was closed now has a balance again, so it reopens.
  await Chit.updateOne({ id: p.chitId }, { $inc: { paidDays: -p.days }, $set: { closed: false } });
  res.locals.audit = { receiptNo: p.receiptNo, amount: p.amount, days: p.days, date: p.date, chitId: p.chitId, enteredBy: p.by }; // for the activity log
  ok(res);
};

const rupees = n => '₹' + Number(n).toLocaleString('en-IN');

// PUT /api/payments/:id  { mode?, date?, time?, days? }: correct a receipt. Only what is sent changes; who took it, the receipt
// number and the collector stay. Whoever may void a receipt may edit it (their own, today, before the day is closed; 'void' any).
// date is the day the money was received (today or earlier, not before the collection start, not before the day a missed-day receipt
// pays for); days changes the amount (days x the daily amount) and is checked against what the chit still has to collect. Each edit
// is kept in the receipt's history.
exports.updatePayment = async (req, res) => {
  const p = await findOr404(Payment, req.params.id, 'Payment');
  if (p.voided) fail('This receipt is void, so it cannot be edited');
  const chit = await Chit.findOne({ id: p.chitId }).lean();
  if (!chit) fail('Chit not found', 404);
  await assertChitVisible(req.user, chit);
  const any = req.user.permissions.includes('void'), now = today();
  if (!any) {
    if (p.date !== now) fail('Only today\'s receipts can be edited here. Ask a manager to correct an earlier day.', 403);
    if (p.by !== req.user.username) fail('You can only edit receipts you entered yourself. Ask a manager.', 403);
    if (await dayLocked(p.date, p.collector)) fail(`${p.collector}'s cash for today is already received at the office. Ask a manager.`, 409);
  }
  const b = req.body, set = {}, changes = [], has = k => b[k] !== undefined && b[k] !== '';

  if (has('mode') && b.mode !== p.mode) {
    if (!(await isActive(PaymentMode, b.mode))) fail('Choose an active payment mode');
    set.mode = b.mode; changes.push({ field: 'Paid by', from: p.mode, to: b.mode });
  }
  let date = p.date;
  if (has('date') && b.date !== p.date) {
    date = String(b.date);
    if (!isDate(date)) fail('Enter the date the money was received');
    if (date > now) fail('The collection date cannot be in the future');
    if (chit.startDate && date < chit.startDate) fail(`Collection for this chit starts on ${chit.startDate}, so it cannot be dated before that`);
    if (p.forDate && date < p.forDate) fail('The money cannot be dated before the day it pays for');
    if (!any && (await dayLocked(date, p.collector))) fail(`${p.collector}'s cash for ${date} is already received at the office`, 409);
    set.date = date; changes.push({ field: 'Collection date', from: p.date, to: date });
  }
  if (has('time')) {
    if (!isHM(b.time)) fail('Enter the time as hours and minutes');
    if (date === now && b.time > nowHM()) fail('The time cannot be in the future');
    const t = clock(b.time);
    if (t !== p.time) { set.time = t; changes.push({ field: 'Time', from: p.time, to: t }); }
  }
  let delta = 0;
  if (has('days') && Math.round(Number(b.days)) !== p.days) {
    const n = Math.round(Number(b.days));
    if (!(n >= 1)) fail('Enter the number of days being paid');
    if (p.forDate && n !== 1) fail('A missed-day receipt covers exactly one day');
    if (chit.closed) fail('This chit is closed, so the days on its receipts cannot change');
    delta = n - p.days;
    set.days = n; set.amount = n * chit.daily;
    changes.push({ field: 'Days', from: String(p.days), to: String(n) }, { field: 'Amount', from: rupees(p.amount), to: rupees(set.amount) });
  }
  if (!changes.length) fail('Nothing was changed');

  // The chit's running total of days paid moves first and atomically, so two receipts changed at once cannot overpay it.
  if (delta > 0) {
    const ok_ = await Chit.findOneAndUpdate({ id: chit.id, closed: { $ne: true }, paidDays: { $lte: chit.days - delta } }, { $inc: { paidDays: delta } });
    if (!ok_) { const now_ = await Chit.findOne({ id: chit.id }).lean(); fail(`Only ${Math.max(0, chit.days - (now_.paidDays || 0))} more days can be added to this chit`); }
  } else if (delta < 0) await Chit.updateOne({ id: chit.id }, { $inc: { paidDays: delta } });
  const undo = () => (delta ? Chit.updateOne({ id: chit.id }, { $inc: { paidDays: -delta } }) : null);
  try {
    const done = await Payment.findOneAndUpdate({ id: p.id, voided: { $ne: true } },
      { $set: { ...set, edited: true }, $push: { history: { at: new Date().toISOString(), date: now, time: nowTime(), by: req.user.username, changes } } });
    if (!done) { await undo(); fail('This receipt was voided just now, so it cannot be edited'); }
  } catch (e) { await undo(); throw e; }
  res.locals.audit = { receiptNo: p.receiptNo, chitId: p.chitId, changes: changes.map(x => `${x.field}: ${x.from} → ${x.to}`) };
  ok(res);
};

// GET /api/payments/:id: one receipt with the edits made to it (newest first), for the edit screen.
exports.getPayment = async (req, res) => {
  const { history, ...p } = await findOr404(Payment, req.params.id, 'Payment');
  const chit = await Chit.findOne({ id: p.chitId }).lean();
  if (chit) await assertChitVisible(req.user, chit);
  res.json({ payment: p, history: [...(history || [])].reverse(), daily: chit ? chit.daily : p.days ? p.amount / p.days : 0, startDate: chit ? chit.startDate : '' });
};

// GET /api/payments?from=YYYY-MM-DD&to=YYYY-MM-DD&q=: the receipts of a date range (default the last 7 days; at most a year), newest
// first, voided ones included and marked, with the shop each belongs to. q narrows by shop number, shop, owner or receipt number.
// Like every Thandal screen it holds only the shops the user may see. At most 500 rows come back (truncated: true when there are more).
const HISTORY_LIMIT = 500;
exports.list = async (req, res) => {
  const to = req.query.to || today(), from = req.query.from || addDays(to, -6);
  if (!isDate(from) || !isDate(to)) fail('Choose a from and to date');
  if (from > to) fail('The from date is after the to date');
  if (diffDays(from, to) > 366) fail('Choose at most a year');
  const q = String(req.query.q || '').trim().toLowerCase();
  const ids = await visibleBlockIds(req.user);
  const pays = await Payment.find({ date: { $gte: from, $lte: to } }).select(PUBLIC + ' -history').sort({ date: -1, receiptNo: -1 }).lean();
  const chits = await Chit.find({ id: { $in: [...new Set(pays.map(x => x.chitId))] } }).select('id memberId schemeName').lean();
  const members = await Member.find({ id: { $in: [...new Set(chits.map(c => c.memberId))] } }).select('id name owner shopNo blockId').lean();
  const blocks = Object.fromEntries((await Block.find().select('id name').lean()).map(b => [b.id, b.name]));
  const chitOf = Object.fromEntries(chits.map(c => [c.id, c])), memberOf = Object.fromEntries(members.map(m => [m.id, m]));
  const rows = [];
  for (const p of pays) {
    const c = chitOf[p.chitId] || {}, m = memberOf[c.memberId] || {};
    if (ids && !ids.includes(m.blockId)) continue;
    const row = { ...p, shopNo: m.shopNo || '', member: m.name || '', owner: m.owner || '', block: blocks[m.blockId] || '', scheme: c.schemeName || '' };
    if (q && ![row.shopNo, row.member, row.owner, row.receiptNo].some(v => String(v).toLowerCase().includes(q))) continue;
    rows.push(row);
  }
  res.json({ from, to, payments: rows.slice(0, HISTORY_LIMIT), truncated: rows.length > HISTORY_LIMIT });
};
