// Expenses: what the business spends. Every route needs the 'expenses' permission.
const { Expense, PaymentMode } = require('../models');
const { PUBLIC, findOr404, isActive } = require('../services/dataService');
const { today, isDate } = require('../utils/dates');
const { str, fail, need } = require('../utils/http');


const LIMIT = 2000;

// The fields of one expense, checked. Used to add and to change.
async function fields(b) {
  const date = str(b.date), amount = Math.round(Number(b.amount) * 100) / 100;
  if (!isDate(date)) fail('Enter the date of the expense');
  if (date > today()) fail('The date cannot be in the future');
  const category = need(str(b.category).slice(0, 40), 'Choose or type a category');
  if (!(amount > 0) || !Number.isFinite(amount)) fail('Enter the amount spent');
  const mode = str(b.mode);
  if (mode && !(await isActive(PaymentMode, mode))) fail('Choose an active payment mode');
  const module = str(b.module) || 'common';
  if (!['chit', 'finance', 'common'].includes(module)) fail('Choose what the expense was for: Common, Chit or Finance');
  return { date, category, module, amount, mode, payee: str(b.payee).slice(0, 80), note: str(b.note).slice(0, 200) };
}

// GET /api/expenses?from&to&category&q: newest first. No dates = every expense (the reports use this and filter in the browser).
exports.list = async (req, res) => {
  const { from, to } = req.query, q = {};
  if (from && !isDate(from)) fail('Choose a valid from date');
  if (to && !isDate(to)) fail('Choose a valid to date');
  if (from && to && from > to) fail('The from date is after the to date');
  if (from || to) q.date = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  if (req.query.category) q.category = String(req.query.category);
  let rows = await Expense.find(q).sort({ date: -1, _id: -1 }).select(PUBLIC).lean();
  const text = String(req.query.q || '').trim().toLowerCase();
  if (text) rows = rows.filter(e => [e.category, e.payee, e.note].some(v => String(v || '').toLowerCase().includes(text)));
  const categories = (await Expense.distinct('category')).sort((a, b) => a.localeCompare(b));
  res.json({ expenses: rows.slice(0, LIMIT), truncated: rows.length > LIMIT, categories });
};

// POST /api/expenses { date, category, module? (chit | finance | common), amount, mode?, payee?, note? }
exports.create = async (req, res) => {
  const e = await Expense.create({ ...(await fields(req.body)), by: req.user.username });
  res.locals.audit = { amount: e.amount, category: e.category, module: e.module, date: e.date };
  res.status(201).json(e.toJSON());
};

// PUT /api/expenses/:id: same fields. The old values are in the activity log.
exports.update = async (req, res) => {
  const e = (await Expense.findOne({ id: String(req.params.id || '') })) || fail('Expense not found', 404);
  res.locals.audit = { before: { date: e.date, category: e.category, module: e.module, amount: e.amount, mode: e.mode, payee: e.payee, note: e.note } };
  e.set(await fields(req.body));
  await e.save();
  res.json(e.toJSON());
};

// DELETE /api/expenses/:id: removed for good; the delete password (Options) is asked for by the DELETE guard.
exports.remove = async (req, res) => {
  const e = await findOr404(Expense, req.params.id, 'Expense');
  res.locals.audit = { deleted: true, date: e.date, category: e.category, module: e.module, amount: e.amount, mode: e.mode, payee: e.payee, note: e.note };
  await Expense.deleteOne({ id: e.id });
  res.json({ ok: true, id: e.id });
};
