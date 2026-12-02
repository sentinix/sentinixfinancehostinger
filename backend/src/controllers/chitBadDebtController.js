// Bad debt register: money members owe from completed chits that were never entered here. Add it, collect against it, reverse a mistaken collection.
const { ChitBadDebt, ChitMember, Setting } = require('../models');
const { toPaise } = require('../services/money');
const { collected, balance } = require('../services/chitBadDebt');
const { isDate } = require('../services/chitBook');
const { today } = require('../utils/dates');
const { fail } = require('../utils/http');

const view = d => ({ id: d.id, memberId: d.memberId || '', name: d.name, phone: d.phone || '', shopNo: d.shopNo || '', previousChit: d.previousChit || '', date: d.date, amountPaise: d.amountPaise, note: d.note || '',
  collectedPaise: collected(d), balancePaise: balance(d), status: d.status, cancelReason: d.cancelReason || '', entries: (d.entries || []).map(e => ({ ...e })), createdBy: d.createdBy || '' });
const amountOf = v => { const p = toPaise(v); if (!Number.isFinite(p) || p <= 0) fail('Enter an amount above zero'); return p; };
const dateOf = v => { const d = String(v || '').trim() || today(); if (!isDate(d)) fail('Choose a valid date'); return d; };
const find = async id => (await ChitBadDebt.findOne({ id: String(id || '') })) || fail('No such bad debt', 404);

// GET /api/chit/bad-debts
exports.list = async (req, res) => {
  const rows = (await ChitBadDebt.find({}).sort({ date: -1, createdAt: -1 }).lean()).map(view);
  const open = rows.filter(r => r.status === 'open');
  res.json({ rows, totals: { amountPaise: open.reduce((t, r) => t + r.amountPaise, 0), collectedPaise: open.reduce((t, r) => t + r.collectedPaise, 0), balancePaise: open.reduce((t, r) => t + r.balancePaise, 0) } });
};

// POST /api/chit/bad-debts { memberId? | name, phone?, shopNo?, previousChit, amount (₹), date?, note? }
exports.create = async (req, res) => {
  const b = req.body || {};
  let name = String(b.name || '').trim(), memberId = String(b.memberId || ''), phone = String(b.phone || '').trim();
  if (memberId) {
    const m = await ChitMember.findOne({ id: memberId }).lean();
    if (!m) fail('No such member', 404);
    name = m.name; phone = m.phone || phone;
  }
  if (!name) fail('Choose the member or type the name');
  const d = await ChitBadDebt.create({ memberId, name, phone, shopNo: String(b.shopNo || '').trim().slice(0, 40), previousChit: String(b.previousChit || '').trim().slice(0, 100), date: dateOf(b.date), amountPaise: amountOf(b.amount),
    note: String(b.note || '').trim().slice(0, 200), createdBy: req.user.username });
  res.locals.audit = { badDebtId: d.id, name, amountPaise: d.amountPaise, previousChit: d.previousChit };
  res.status(201).json(view(d.toObject()));
};

// POST /api/chit/bad-debts/:id/collect { amount, date?, mode?, note? }: never above the balance.
exports.collect = async (req, res) => {
  const d = await find(req.params.id), b = req.body || {}, amountPaise = amountOf(b.amount);
  if (d.status !== 'open') fail('This bad debt is cancelled', 409);
  const left = balance(d.toObject());
  if (amountPaise > left) fail(`Only ${(left / 100).toFixed(2)} is left to collect`, 409);
  const mode = ['cash', 'upi', 'bank'].includes(b.mode) ? b.mode : 'cash';
  const s = await Setting.findOneAndUpdate({}, { $inc: { chitReceiptNo: 1 } }, { new: true }).lean();
  if (!s) fail('The business settings are missing; set them up first');
  const receiptNo = 'C-' + String(s.chitReceiptNo).padStart(4, '0');
  d.entries.push({ date: dateOf(b.date), amountPaise, mode, receiptNo, note: String(b.note || '').trim().slice(0, 200), by: req.user.username });
  await d.save();
  res.locals.audit = { badDebtId: d.id, name: d.name, amountPaise, receiptNo };
  res.status(201).json(view(d.toObject()));
};

// POST /api/chit/bad-debts/:id/entries/:eid/reverse { reason }
exports.reverseEntry = async (req, res) => {
  const d = await find(req.params.id), e = d.entries.find(x => x.id === req.params.eid), reason = String((req.body || {}).reason || '').trim();
  if (!e) fail('No such collection', 404);
  if (e.status === 'reversed') fail('Already reversed', 409);
  if (!reason) fail('Give the reason');
  e.status = 'reversed'; e.reverseReason = reason.slice(0, 200); e.reversedBy = req.user.username;
  await d.save();
  res.locals.audit = { badDebtId: d.id, name: d.name, amountPaise: e.amountPaise, receiptNo: e.receiptNo };
  res.json(view(d.toObject()));
};

// POST /api/chit/bad-debts/:id/cancel { reason }: entered by mistake (only while nothing is collected).
exports.cancel = async (req, res) => {
  const d = await find(req.params.id), reason = String((req.body || {}).reason || '').trim();
  if (!reason) fail('Give the reason');
  if (collected(d.toObject()) > 0) fail('Reverse its collections first', 409);
  d.status = 'cancelled'; d.cancelReason = reason.slice(0, 200);
  await d.save();
  res.locals.audit = { badDebtId: d.id, name: d.name, amountPaise: d.amountPaise };
  res.json(view(d.toObject()));
};
