// Expenses: what the business spends. Every route needs the 'expenses' permission.
const { Expense, CashTxn, FinPayment, PaymentMode, ChitGroup, Setting } = require('../models');
const D = require('../services/daybook');
const OH = require('../services/officeHours');
const { loadMoves } = require('./cashController');
const { incomeBetween } = require('./chitBookController');
const { PUBLIC, findOr404, isActive } = require('../services/dataService');
const { today, isDate } = require('../utils/dates');
const { str, fail, need } = require('../utils/http');


const LIMIT = 2000;
// A Cashier sees and changes the day-to-day expenses, never interest paid to an investor typed here.
const counter = req => req.user.role === 'CASHIER', mine = e => D.counterHead(e.code || D.expenseCode(e.category, e.payee, e.note));
const assertMine = (req, e) => { if (counter(req) && !mine(e)) fail('Your role does not open this expense', 403, { code: 'role' }); };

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
  const code = str(b.code);
  if (code && !D.EXPENSE_CODES.includes(code)) fail('Choose a ledger head for expenses: ' + D.EXPENSE_CODES.join(', '));
  return { date, category, module, code, amount, mode, payee: str(b.payee).slice(0, 80), note: str(b.note).slice(0, 200) };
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
  if (counter(req)) rows = rows.filter(mine);
  const text = String(req.query.q || '').trim().toLowerCase();
  if (text) rows = rows.filter(e => [e.category, e.payee, e.note].some(v => String(v || '').toLowerCase().includes(text)));
  const categories = (counter(req) ? [...new Set(rows.map(e => e.category))] : await Expense.distinct('category')).sort((a, b) => a.localeCompare(b));
  res.json({ expenses: rows.slice(0, LIMIT), truncated: rows.length > LIMIT, categories });
};

// POST /api/expenses { date, category, module? (chit | finance | common), code? (ledger head), amount, mode?, payee?, note? }
exports.create = async (req, res) => {
  const e = await Expense.create({ ...(await fields(req.body)), by: req.user.username });
  res.locals.audit = { amount: e.amount, category: e.category, module: e.module, date: e.date };
  res.status(201).json(e.toJSON());
};

// PUT /api/expenses/:id: same fields. The old values are in the activity log.
exports.update = async (req, res) => {
  const e = (await Expense.findOne({ id: String(req.params.id || '') })) || fail('Expense not found', 404);
  assertMine(req, e);
  res.locals.audit = { before: { date: e.date, category: e.category, module: e.module, code: e.code, amount: e.amount, mode: e.mode, payee: e.payee, note: e.note } };
  e.set({ ...(await fields(req.body)), updatedBy: req.user.username });
  await e.save();
  res.json(e.toJSON());
};

// DELETE /api/expenses/:id: removed for good; the delete password (Options) is asked for by the DELETE guard.
exports.remove = async (req, res) => {
  const e = await findOr404(Expense, req.params.id, 'Expense');
  assertMine(req, e);
  res.locals.audit = { deleted: true, date: e.date, category: e.category, module: e.module, amount: e.amount, mode: e.mode, payee: e.payee, note: e.note };
  await Expense.deleteOne({ id: e.id });
  res.json({ ok: true, id: e.id });
};

// ---- Varavu (inwards) & Outward report (services/daybook.js): the money of every business under the ledger heads.

// All of it is Cash Management's, so only a login that may see that (now: outside office hours, only when it is open to them) gets all; another sees the expenses alone.
const CASH = ['cashview', 'cashentry', 'cashcount', 'cashapprove', 'cashcorrect'];
const has = (req, ...keys) => keys.some(k => req.user.permissions.includes(k));
const seesAll = req => has(req, ...CASH) && OH.allowed(req.user.access, 'GET', '/cash/overview').ok;

// GET /api/expenses/daybook?from&to: the lines of the dates, newest first, and the money in and out of each module.
// Who typed in each entry made by hand, who approved it and who corrected it last: their name as it was then (services/actor.js), or the username on entries from before.
async function addWho(list) {
  const ids = source => list.filter(l => l.source === source).map(l => l.sourceId), name = (x, k) => x[k + 'Name'] || x[k] || '';
  const [ex, cash] = await Promise.all([Expense.find({ id: { $in: ids('expense') } }).select('id by byName updatedBy updatedByName').lean(), CashTxn.find({ id: { $in: ids('cash_txn') } }).select('id createdBy createdByName approvedBy approvedByName edits').lean()]);
  const who = new Map([...ex.map(x => ['expense:' + x.id, { by: name(x, 'by'), edited: name(x, 'updatedBy') }]), ...cash.map(x => { const e = (x.edits || []).at(-1); return ['cash_txn:' + x.id, { by: name(x, 'createdBy'), approved: name(x, 'approvedBy'), edited: e ? name(e, 'by') : '' }]; })]);
  for (const l of list) { const w = who.get(l.source + ':' + l.sourceId); if (w) l.who = w; }
}
// The profit or loss of each business in the dates (services/daybook.js profit), for a login that may see profit. other: the chit income the owner's formula leaves out, told beside it.
async function profitOf(list, from, to) {
  const [chit, receipts] = await Promise.all([incomeBetween(from, to), FinPayment.find({ status: 'posted', date: { $gte: from, $lte: to } }).select('interestPaise chargesPaise').lean()]), add = k => receipts.reduce((t, p) => t + (p[k] || 0), 0);
  return { ...D.profit(list, { commissionPaise: chit.commissionPaise, interestPaise: add('interestPaise'), chargesPaise: add('chargesPaise') }), lateFeePaise: chit.lateFeePaise, otherChitPaise: chit.interestPaise + chit.leftoverPaise + chit.extraWinnersPaise + chit.refundKeptPaise };
}
exports.daybook = async (req, res) => {
  const { from, to } = req.query;
  if (!isDate(from) || !isDate(to)) fail('Choose valid from and to dates');
  if (from > to) fail('The from date is after the to date');
  const all = seesAll(req), [data, setting] = await Promise.all([loadMoves(to, req.user), Setting.findOne().select('daybookSecond').lean()]), second = (setting && setting.daybookSecond) || [];
  const list = D.lines(data.moves.filter(m => m.date >= from && (all || m.source === 'expense' || (counter(req) && m.source === 'cash_txn' && !m.transfer))), new Set(second), true).filter(l => !counter(req) || D.counterHead(l.code));
  await addWho(list);
  const may = { expense: has(req, 'expenses'), cash: (all && has(req, 'cashentry', 'cashapprove')) || has(req, 'varavu'), partners: has(req, 'partners'), counter: counter(req), correct: all && has(req, 'cashcorrect'), second: all && has(req, 'auction') };
  const pl = all && has(req, 'plview') ? await profitOf(list, from, to) : null;
  res.json({ from, to, today: today(), all, may, lines: list, ...D.summary(list), pl, ...(may.second ? { second, groups: data.groups.map(g => ({ id: g.id, name: g.name, number: g.number })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) } : {}) });
};

// PUT /api/expenses/daybook/second { groupIds }: the chit groups whose collections go under 02ND Chit instead of V-CHIT. It changes this report only, for every date.
exports.setSecond = async (req, res) => {
  if (!seesAll(req)) fail('You do not have permission to do this', 403);
  const ids = [...new Set((Array.isArray(req.body.groupIds) ? req.body.groupIds : fail('Choose the chit groups')).map(String))];
  if ((await ChitGroup.countDocuments({ id: { $in: ids } })) !== ids.length) fail('No such chit group', 404);
  const was = await Setting.findOneAndUpdate({}, { $set: { daybookSecond: ids } }).select('daybookSecond').lean();
  res.locals.audit = { previous: { groupIds: (was && was.daybookSecond) || [] }, next: { groupIds: ids } };
  res.json({ second: ids });
};
