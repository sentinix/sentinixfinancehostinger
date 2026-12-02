const { Block, Member, Chit, Payment } = require('../models');
const { PUBLIC, findOr404, getSettings } = require('../services/dataService');
const { ledger } = require('../services/calc');
const { assertChitVisible } = require('../services/scope');
const { today, addDays, isDate, nowTime } = require('../utils/dates');
const { loanTerms } = require('./memberController');
const { fail, ok } = require('../utils/http');

// POST /api/chits/:id/handover  { date?, startToday }: date is the day the money was handed over (today or earlier, default today);
// collection starts that day (startToday) or the day after.
exports.handover = async (req, res) => {
  await assertChitVisible(req.user, await findOr404(Chit, req.params.id, 'Chit'));
  const t = req.body.date ? String(req.body.date) : today();
  if (!isDate(t)) fail('Enter the date the money was handed over');
  if (t > today()) fail('The handover date cannot be in the future');
  // The filter makes this one atomic step: only one handover can win, even if two people press at once.
  const u = await Chit.updateOne({ id: req.params.id, handoverDate: null },
    { $set: { handoverDate: t, startDate: req.body.startToday ? t : addDays(t, 1) } });
  if (!u.modifiedCount) fail('This chit is already handed over');
  ok(res);
};

// POST /api/chits/:id/close: only when the full amount is collected.
exports.close = async (req, res) => {
  const c = await findOr404(Chit, req.params.id, 'Chit');
  await assertChitVisible(req.user, c);
  const [agg] = await Payment.aggregate([{ $match: { chitId: c.id, voided: { $ne: true } } }, { $group: { _id: null, days: { $sum: '$days' } } }]);
  if ((c.days - (agg ? agg.days : 0)) * c.daily > 0) fail('Balance is still due on this chit');
  await Chit.updateOne({ id: c.id }, { $set: { closed: true } });
  ok(res);
};

// GET /api/chits/:id/ledger: cash in / cash out rows and the calendar.
exports.ledger = async (req, res) => {
  const { paidDays, history, ...c } = await findOr404(Chit, req.params.id, 'Chit');
  await assertChitVisible(req.user, c);
  const [settings, pays, member] = await Promise.all([
    getSettings(),
    Payment.find({ chitId: c.id, voided: { $ne: true } }).select(PUBLIC + ' -history').sort({ date: 1, _id: 1 }).lean(),
    Member.findOne({ id: c.memberId }).select(PUBLIC + ' -history').lean()
  ]);
  const block = member ? await Block.findOne({ id: member.blockId }).select(PUBLIC).lean() : null;
  res.json({ ...ledger(settings, c, pays), member, block: block || null });
};

const rupees = n => '₹' + Number(n).toLocaleString('en-IN');

// PUT /api/chits/:id  { amount, days, deductionPct, handoverDate, startDate }: correct a loan. Only what is sent is changed.
// The amount, days and deduction can change only while nothing has been collected on the loan (once days are paid they would
// no longer add up; void the receipts first). The handover date and first collection date can change after handover (Handover
// permission): the first collection date cannot be before the handover or after the first receipt. Every change is kept in the
// loan's history (GET /api/chits/:id/history).
exports.updateLoan = async (req, res) => {
  const c = await findOr404(Chit, req.params.id, 'Chit');
  await assertChitVisible(req.user, c);
  if (c.closed) fail('This loan is closed, so it cannot be changed');
  const b = req.body, set = {}, changes = [];
  const has = k => b[k] !== undefined && b[k] !== '';

  if (has('amount') || has('days') || has('deductionPct')) {
    if (!req.user.permissions.includes('members')) fail('Changing the amount, days or deduction needs the Members permission', 403);
    const t = loanTerms({ amount: has('amount') ? b.amount : c.amount, days: has('days') ? b.days : c.days, deductionPct: has('deductionPct') ? b.deductionPct : c.deductionPct });
    const deduction = t.amount * t.deductionPct / 100;
    if (t.amount !== c.amount) changes.push({ field: 'Amount', from: rupees(c.amount), to: rupees(t.amount) });
    if (t.days !== c.days) changes.push({ field: 'Days', from: String(c.days), to: String(t.days) });
    if (t.deductionPct !== c.deductionPct) changes.push({ field: 'Deduction', from: c.deductionPct + '%', to: t.deductionPct + '%' });
    if (changes.length) {
      if ((c.paidDays || 0) > 0) fail(`${c.paidDays} day${c.paidDays === 1 ? '' : 's'} already collected, so the amount, days and deduction can no longer change. Void the receipts first if they were wrong.`, 409);
      Object.assign(set, { amount: t.amount, days: t.days, daily: t.amount / t.days, deductionPct: t.deductionPct, deduction, handover: t.amount - deduction, schemeId: 'custom', schemeName: t.name });
    }
  }

  if (has('handoverDate') || has('startDate')) {
    if (!c.handoverDate) fail('This loan is not handed over yet. Hand it over first; its dates are set then.');
    if (!req.user.permissions.includes('handover')) fail('Changing the handover or first collection date needs the Handover permission', 403);
    const handoverDate = has('handoverDate') ? String(b.handoverDate) : c.handoverDate, startDate = has('startDate') ? String(b.startDate) : c.startDate;
    if (!isDate(handoverDate) || !isDate(startDate)) fail('Enter valid dates');
    if (handoverDate > today()) fail('The handover date cannot be in the future');
    if (startDate < handoverDate) fail('Collection cannot start before the loan is handed over');
    const first = await Payment.findOne({ chitId: c.id, voided: { $ne: true } }).sort({ date: 1 }).select('date').lean();
    if (first && startDate > first.date) fail(`A receipt was already taken on ${first.date}, so collection cannot start after that day`, 409);
    if (handoverDate !== c.handoverDate) { changes.push({ field: 'Handover date', from: c.handoverDate, to: handoverDate }); set.handoverDate = handoverDate; }
    if (startDate !== c.startDate) { changes.push({ field: 'First collection date', from: c.startDate, to: startDate }); set.startDate = startDate; }
  }

  if (!changes.length) fail('Nothing was changed');
  // One atomic step: terms change only while nothing is collected, even if a collector saves a receipt at this moment.
  const where = { id: c.id, closed: { $ne: true }, ...(set.amount !== undefined ? { paidDays: 0 } : {}) };
  const u = await Chit.updateOne(where, { $set: set, $push: { history: { at: new Date().toISOString(), date: today(), time: nowTime(), by: req.user.username, changes } } });
  if (!u.modifiedCount) fail('A receipt was saved on this loan just now, so its amount and days can no longer change', 409);
  res.locals.audit = { loan: c.schemeName, changes: changes.map(x => `${x.field}: ${x.from} → ${x.to}`) };
  ok(res);
};

// GET /api/chits/:id/history: the edits made to a loan, newest first.
exports.history = async (req, res) => {
  const c = await findOr404(Chit, req.params.id, 'Chit');
  await assertChitVisible(req.user, c);
  res.json({ history: [...(c.history || [])].reverse() });
};
