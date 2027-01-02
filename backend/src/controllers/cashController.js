// Cash Management: Actual cash in hand, Daily cash transactions and Cash reconciliation history (services/cashInHand.js). It reads the existing records and keeps
// its own entries (CashTxn) and day counts (CashDay); it never writes to a Chit record and never reads or changes the Final report.
const { ChitGroup, ChitMember, ChitAuction, ChitPayment, ChitWallet, ChitBadDebt, ChitPayout, ChitExit, ChitExcessPayback, ChitCompanyEntry, Expense, CashTxn, CashDay, User, FinLoan, FinPayment, FinExpense, FinClient, PropPayment, PropExpense, PropProperty, PropTenant, InvestorBorrowing, InvestorPayment } = require('../models');
const { financeSettings } = require('../services/financeStore');
const C = require('../services/cashInHand');
const B = require('../services/chitDayBook');
const D = require('../services/daybook');
const { today, isDate, diffDays, dayOf, timeOf } = require('../utils/dates');
const { fail } = require('../utils/http');

const text = (v, max = 300) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max);
const nowIso = () => new Date().toISOString();
const can = (user, ...keys) => !!user && (user.isAdmin || keys.some(k => (user.permissions || []).includes(k)));
function amountOf(v, what = 'the amount') {
  const s = String(v == null ? '' : v).replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) fail(`Enter ${what} in rupees (up to 2 decimals)`);
  const [r, p = ''] = s.split('.'), paise = Number(r) * 100 + Number(p.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise)) fail(`${what} is too large`);
  return paise;
}
const dateOf = (v, what = 'date') => { const d = text(v, 10); if (!isDate(d)) fail(`Choose a valid ${what}`); if (d > today()) fail(`The ${what} cannot be in the future`); return d; };
function range(q) {
  const to = text(q.to, 10) || today(), from = text(q.from, 10) || to.slice(0, 7) + '-01';
  if (!isDate(from) || !isDate(to)) fail('Choose valid from and to dates');
  if (from > to) fail('The from date is after the to date');
  return { from, to };
}

// Everything the calculation needs, up to `to`: the existing records (read only), Cash Management's own entries and day counts.
async function load(to, user) {
  const data = await loadAll(to);
  return user && !can(user, 'partners') ? D.hidePartners(data) : data;   // without Partner Accounts: the amounts, not the names
}
async function loadAll(to) {
  const held = { status: 'held' }, upTo = { $lte: to };
  const [payments, deductions, deposits, badDebts, payouts, exits, paybacks, companyEntries, expenses, txns, days, groups, loans, finPayments, finExpenses, propPayments, propExpenses, fin, borrowings, investorPayments] = await Promise.all([
    ChitPayment.find({ ...held, date: upTo, kind: { $in: ['payment', 'advance'] } }).select('id kind mode date amountPaise lateFeePaise status groupId memberId month receiptNo').lean(),
    ChitPayment.find({ ...held, date: upTo, kind: 'deduction' }).select('status groupId amountPaise linkId').lean(),
    ChitWallet.find({ ...held, date: upTo, kind: 'deposit' }).select('id kind mode date amountPaise status memberId receiptNo').lean(),
    ChitBadDebt.find({ 'entries.0': { $exists: true } }).select('id name entries').lean(),
    ChitPayout.find({ ...held, date: upTo }).select('id mode date amountPaise deductionPaise status groupId memberId memberName month').lean(),
    ChitExit.find({ ...held, refundStatus: 'paid', refundDate: upTo }).select('id groupId memberName refundMode refundDate refundPaise keptPaise refundStatus status').lean(),
    ChitExcessPayback.find({ ...held, date: upTo }).select('id groupId memberId mode date amountPaise status').lean(),
    ChitCompanyEntry.find({ ...held, date: upTo }).select('id ref kind mode date cashPaise status allocations.groupId').lean(),
    Expense.find({ date: upTo }).select('id date category amount mode payee note code module').lean(),
    CashTxn.find({ date: upTo }).lean(),
    CashDay.find({ date: upTo }).lean(),
    ChitGroup.find().select('id name number valuePaise months memberIds settledAt startDate').lean(),
    FinLoan.find({ 'disbursement.date': { $gt: '', $lte: to }, 'disbursement.reversedDate': { $in: ['', null] } }).select('id loanNo clientId principalPaise disbursement').lean(),
    FinPayment.find({ status: 'posted', date: upTo, kind: { $in: ['receipt', 'refund'] } }).select('id receiptNo loanId clientId kind date amountPaise principalPaise interestPaise chargesPaise mode status').lean(),
    FinExpense.find({ status: 'posted', date: upTo }).select('id date category amountPaise mode payee note status').lean(),
    PropPayment.find({ status: 'posted', date: upTo, kind: { $in: ['rent', 'deposit', 'refund', 'rentback'] } }).select('id receiptNo propertyId renterId kind date amountPaise mode status').lean(),
    PropExpense.find({ status: 'posted', date: upTo }).select('id no propertyId date category amountPaise mode paidTo status').lean(), financeSettings(),
    InvestorBorrowing.find({ status: 'active', startDate: upTo }).select('id no name startDate principalPaise mode reference status').lean(),
    InvestorPayment.find({ status: 'posted', date: upTo }).select('id voucherNo borrowingId borrowingNo name date interestPaise tdsPaise principalPaise mode status').lean()]);
  const nameMap = async (Model, list, key, field = 'name') => { const ids = [...new Set(list.map(x => x[key]))]; return ids.length ? Object.fromEntries((await Model.find({ id: { $in: ids } }).select('id ' + field).lean()).map(x => [x.id, x[field]])) : {}; };
  const [clientNames, loanNos, renterNames, propertyNames] = await Promise.all([nameMap(FinClient, [...loans, ...finPayments], 'clientId'), nameMap(FinLoan, finPayments, 'loanId', 'loanNo'),
    nameMap(PropTenant, propPayments, 'renterId'), nameMap(PropProperty, [...propPayments, ...propExpenses], 'propertyId')]);
  const memberIds = [...new Set([...payments, ...deposits, ...payouts, ...paybacks].map(x => x.memberId).filter(Boolean))];
  const memberNames = Object.fromEntries((await ChitMember.find({ id: { $in: memberIds } }).select('id name').lean()).map(m => [m.id, m.name]));
  const groupNames = Object.fromEntries(groups.map(g => [g.id, g.name]));
  const sources = C.sourceMoves({ payments, deductions, deposits, badDebts, payouts, exits, paybacks, companyEntries, expenses, loans, finPayments, finExpenses, propPayments, propExpenses, borrowings, investorPayments, groupNames, memberNames, clientNames, loanNos, renterNames, propertyNames });
  const moves = C.settleOldDays(C.allMoves({ sources, txns }), days);
  const startDay = days.find(d => d.start) || (await CashDay.findOne({ start: true }).lean());
  const start = startDay ? { date: startDay.date, openingPaise: startDay.startOpeningPaise, verifiedBy: startDay.startVerifiedBy, by: startDay.startBy, note: startDay.startNote || '' } : null;
  return { moves, txns, days, groups, start, opening: { date: fin.openingDate || '', cashPaise: fin.openingCashPaise || 0, bankPaise: fin.openingBankPaise || 0 } };
}
const rowsOf = (data, from, to) => C.ledger({ start: data.start, days: data.days, moves: data.moves, from, to });
const publicMove = m => ({ key: m.key, source: m.source, sourceId: m.sourceId, date: m.date, time: m.time || '', head: m.head, dir: m.dir, mode: m.mode, amountPaise: m.amountPaise, groupId: m.groupId, groupName: m.groupName,
  memberName: m.memberName, what: m.what, ref: m.ref, counts: m.counts, toVerify: m.toVerify, settled: !!m.settled, module: C.moduleOf(m), pending: !!m.pending, verifiedBy: m.verifiedBy || '' });

// GET /api/cash/day?date=: the dashboard of one day: opening, the cash received and paid under each heading, the expected closing, the count and the surplus or
// shortage, the UPI and bank money (apart), every move of the day (drill-down) and the records still to verify (any day).
exports.day = async (req, res) => {
  const date = text(req.query.date, 10) || today();
  if (!isDate(date)) fail('Choose a valid date');
  const data = await load(date, req.user), [row] = rowsOf(data, date, date), day = data.days.find(d => d.date === date) || null;
  res.json({ date, today: today(), start: data.start, row: row || null, day: day && { status: day.status, countedPaise: day.countedPaise, remarks: day.remarks, reason: day.reason, countedBy: day.countedBy, countedByName: day.countedByName || '', countedAt: day.countedAt,
      approvedBy: day.approvedBy, approvedByName: day.approvedByName || '', approvedAt: day.approvedAt, snapshot: day.snapshot || null, corrections: day.corrections || [] },
    figures: C.dayFigures(data.moves, date),
    moves: data.moves.filter(m => m.date === date).map(publicMove),
    toVerify: data.moves.filter(m => m.toVerify).map(publicMove).reverse().slice(0, 500),
    toVerifyPaise: data.moves.filter(m => m.toVerify).reduce((t, m) => t + m.amountPaise, 0) });
};

// GET /api/cash/transactions?from&to&mode=&only=: every move in the range (existing records and Cash Management's entries), newest first, and the entries themselves.
exports.transactions = async (req, res) => {
  const { from, to } = range(req.query), data = await load(to, req.user), mode = text(req.query.mode, 10), only = text(req.query.only, 20), groupId = text(req.query.groupId, 40), source = text(req.query.source, 40), dir = text(req.query.dir, 4);
  let moves = data.moves.filter(m => m.date >= from && m.date <= to);
  if (mode) moves = moves.filter(m => m.mode === mode);
  if (groupId) moves = moves.filter(m => m.groupId === groupId);
  if (source) moves = moves.filter(m => m.source === source);
  if (dir === 'in' || dir === 'out') moves = moves.filter(m => m.dir === dir);
  if (only === 'counted') moves = moves.filter(m => m.counts); else if (only === 'verify') moves = moves.filter(m => m.toVerify); else if (only === 'entries') moves = moves.filter(m => m.source === 'cash_txn');
  const entries = data.txns.filter(t => t.date >= from && t.date <= to).sort((a, b) => b.date.localeCompare(a.date) || String(b.time).localeCompare(String(a.time)));
  const sum = f => moves.filter(f).reduce((t, m) => t + m.amountPaise, 0);
  res.json({ from, to, moves: moves.map(publicMove).reverse(), entries,
    totals: { cashInPaise: sum(m => m.counts && m.dir === 'in'), cashOutPaise: sum(m => m.counts && m.dir === 'out'), upiPaise: sum(m => m.mode === 'upi'), bankPaise: sum(m => m.mode === 'bank'), toVerifyPaise: sum(m => m.toVerify) } });
};

// GET /api/cash/summary?from&to&groupId=: the consolidated cash of a day, a month or any range (services/cashInHand.js summarize), company-wide, with the categories
// (optionally of one chit scheme), the commission and other income retained (shown, never added: it is already inside the collections), the money that is not physical
// cash (UPI, bank, settled without money, to verify, waiting for approval) and a breakdown by source that every figure traces back to.
exports.summary = async (req, res) => {
  const q = { ...req.query }, month = text(q.month, 7);
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) { q.from = month + '-01'; const end = C.addDay(C.addDay(month + '-28', 4).slice(0, 7) + '-01', -1); q.to = end > today() ? today() : end; }
  else if (!q.from && !q.to) { q.from = q.to = today(); }
  const { from, to } = range(q), groupId = text(q.groupId, 40);
  if (groupId && !(await ChitGroup.exists({ id: groupId }))) fail('No such chit scheme', 404);
  const [data, auctions] = await Promise.all([load(to, req.user), ChitAuction.find({ status: 'held', date: { $lte: to } }).select('groupId date status commissionPaise interestPaise leftoverPaise').lean()]);
  const start = data.start, rows = start ? rowsOf(data, from < start.date ? start.date : from, to) : [];
  res.json({ today: today(), start, ...C.summarize({ rows, moves: data.moves, from, to, groupId, auctions }),
    groups: data.groups.filter(g => (g.memberIds || []).length).map(g => ({ id: g.id, name: g.name, number: g.number, valuePaise: g.valuePaise })).sort((a, b) => b.valuePaise - a.valuePaise || a.name.localeCompare(b.name, undefined, { numeric: true })) });
};

// A day that is approved (or counted, for a new entry) is not changed silently: an entry for it waits until the day is reopened.
async function assertDayOpen(date, what) {
  const d = await CashDay.findOne({ date }).lean();
  if (d && d.status === 'verified') fail(`${date} is already approved. Reopen the day (with a reason) before ${what}`, 409, { code: 'day_verified' });
}

const KINDS = ['received', 'paid', 'expense', 'to_bank', 'from_bank'];
async function readTxn(b) {
  const kind = text(b.kind, 20);
  if (!KINDS.includes(kind)) fail('Choose the type: cash received, cash paid out, cash expense, or cash to / from the bank');
  const date = dateOf(b.date, 'transaction date'), time = text(b.time, 5);
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail('Enter the time as HH:MM');
  const amountPaise = amountOf(b.amount);
  if (amountPaise <= 0) fail('Enter the amount');
  const mode = kind === 'to_bank' || kind === 'from_bank' ? 'cash' : text(b.mode, 10) || 'cash';
  if (!C.MODES.includes(mode)) fail('Choose how it was paid: cash, UPI or bank');
  const asked = text(b.category, 20);
  // 'commission' (cash paid only): the owner taking commission out of the cash; it comes off the cash and off the commission held (services/cashInHand.js commissionHeld).
  const category = kind === 'expense' ? 'expense' : kind === 'to_bank' || kind === 'from_bank' ? 'transfer' : asked === 'commission' && kind === 'paid' ? 'commission' : ['collection', 'payout', 'other'].includes(asked) ? asked : 'other';
  let groupId = text(b.groupId, 40), groupName = '';
  if (groupId) { const g = await ChitGroup.findOne({ id: groupId }).select('id name').lean(); if (!g) fail('No such chit group'); groupName = g.name; } else groupId = '';
  let memberId = text(b.memberId, 40), memberName = text(b.memberName, 100);
  if (memberId) { const m = await ChitMember.findOne({ id: memberId }).select('id name').lean(); if (!m) fail('No such member'); memberName = m.name; } else memberId = '';
  const note = text(b.note), reference = text(b.reference, 100);
  if ((category === 'collection' || category === 'payout') && !reference && !note)
    fail('A collection or payout entered here must say why it is not in Chit (a reference or a remark): one already recorded in Chit is counted from there');
  // code: the ledger head of the Varavu & Outward report ('' : none). A head that comes by itself from its own screen is refused: the money would count twice.
  const code = text(b.code, 20);
  if (code && !D.fitsTxn(code, kind)) fail(D.HEADS[code] && D.HEADS[code].entry === 'auto' ? `${code} comes by itself from its own screen; typed here it would count twice` : 'Choose a ledger head that fits this entry');
  return { kind, code, date, time, amountPaise, mode, category, groupId, groupName, memberId, memberName, reference, note };
}

// A login without Partner Accounts neither enters nor changes an entry of a partner's account.
const assertPartner = (user, code) => { if (D.isPartner(code) && !can(user, 'partners')) fail('Partner accounts are open to the Owner only', 403, { code: 'partners' }); };

// POST /api/cash/transactions { kind, date, time?, amount, mode?, category?, groupId?, memberId?, memberName?, reference?, note? }: a new cash entry. It is counted at
// once when entered by someone who approves cash; otherwise it waits (pending) for approval. A UPI or bank entry is kept for tracking and never counted as cash.
exports.createTxn = async (req, res) => {
  const v = await readTxn(req.body);
  assertPartner(req.user, v.code);
  // Someone who may only enter the day's money (a Cashier): a ledger head of the counter, and never the bank.
  if (!can(req.user, 'cashentry', 'cashapprove') && !D.counterHead(v.code)) fail('Choose a ledger head your role may enter', 403, { code: 'role' });
  await assertDayOpen(v.date, 'adding an entry for it');
  const approver = can(req.user, 'cashapprove');
  const t = await CashTxn.create({ ...v, status: approver ? 'confirmed' : 'pending', createdBy: req.user.username, ...(approver ? { approvedBy: req.user.username, approvedAt: nowIso() } : {}) });
  res.locals.audit = { entityId: t.id, next: { kind: t.kind, ...(t.code ? { code: t.code } : {}), date: t.date, amountPaise: t.amountPaise, mode: t.mode, status: t.status } };
  res.status(201).json(t.toJSON());
};

// GET /api/cash/transfer?date=: what the Cash ↔ Bank Transfer window shows before saving (the entry itself is POST /cash/transactions, kind 'to_bank' or 'from_bank'): the cash and
// the bank / UPI balance at the end of that day, the same figures as the cards of Cash Management. approved: the day is approved, so nothing can be added to it. countedOn: the
// latest day after it on which the cash was counted and approved (or the opening entered): that count already left the money out, so from then on only the bank changes.
exports.transferInfo = async (req, res) => {
  const date = dateOf(req.query.date || today()), data = await load(date), rows = rowsOf(data, date, date);
  const later = await CashDay.find({ date: { $gt: date }, $or: [{ start: true }, { status: 'verified' }] }).sort({ date: -1 }).limit(1).select('date').lean(), day = data.days.find(d => d.date === date);
  const { office, cashPaise, accountPaise } = C.moneyNow({ moves: data.moves, rows, opening: data.opening });
  res.json({ date, office, cashPaise, accountPaise, approved: !!day && day.status === 'verified', countedOn: later.length ? later[0].date : '', needsApproval: !can(req.user, 'cashapprove') });
};

// GET /api/cash/overview: the first screen of Cash Management, for today: the cash box, the bank / UPI balance and the two together, over Chit, Finance, Property and Expenses, and
// today's money in and out, the newest first. row and status: today's count, when there is one. waiting: entries not approved yet (any day); verify: records whose mode is not known.
exports.overview = async (req, res) => {
  const date = today(), data = await load(date, req.user), row = rowsOf(data, date, date)[0] || null, todays = data.moves.filter(m => m.date === date), about = { ...(await aboutEntries(date, date)), ...(await aboutOthers(date)) };
  lines = C.feed(todays, about);
  const total = dir => lines.filter(l => l.dir === dir && !l.transfer && !l.pending && !l.toVerify).reduce((t, l) => t + l.amountPaise, 0);
  res.json({ date, ...balances(data, date), status: row ? row.status : '', countedPaise: row ? row.countedPaise : null, differencePaise: row ? row.differencePaise : null,
    inPaise: total('in'), outPaise: total('out'), lines: lines.map(({ at, id, ...l }) => ({ key: id, ...l })) });
};
// The cash box, the bank / UPI balance and the two together at the end of `date` (data: load(date)), with what is not in them yet. Also on the Today page.
function balances(data, date) {
  const count = f => { const l = data.moves.filter(f); return { records: l.length, amountPaise: l.reduce((t, m) => t + m.amountPaise, 0) }; };
  return { start: data.start, ...C.moneyNow({ moves: data.moves, rows: rowsOf(data, date, date), opening: data.opening }), waiting: count(m => m.pending), verify: count(m => m.toVerify) };
}
exports.balances = balances;
// When and by whom the day's Finance, Property and Expenses entries and Cash Management's own were saved (aboutEntries has the chit ones).
async function aboutOthers(date) {
  const pick = 'id by byName createdBy createdByName createdAt collectedBy', at = { date }, about = {};
  const lists = await Promise.all([['fin_payment', FinPayment], ['fin_expense', FinExpense], ['prop_payment', PropPayment], ['prop_expense', PropExpense], ['expense', Expense], ['cash_txn', CashTxn], ['inv_interest', InvestorPayment], ['inv_principal', InvestorPayment], ['inv_borrowing', InvestorBorrowing, 'startDate']]
    .map(async ([source, Model, on]) => [source, await Model.find(on ? { [on]: date } : at).select(pick).lean()]));
  for (const [source, list] of lists) for (const x of list) about[`${source}:${x.id}`] = { by: x.collectedBy || x.byName || x.by || x.createdByName || x.createdBy || '', ...(x.createdAt ? { enteredAt: x.createdAt.toISOString(), time: timeOf(x.createdAt) } : {}) };
  // A loan can be written before the money is given: the time it was given is kept with the disbursement.
  for (const l of await FinLoan.find({ 'disbursement.date': date }).select('id disbursement').lean()) { const t = new Date(l.disbursement.at || NaN), ok = !Number.isNaN(+t); about[`fin_loan:${l.id}`] = { by: l.disbursement.byName || l.disbursement.by || '', ...(ok ? { enteredAt: t.toISOString(), time: timeOf(t) } : {}) }; }
  return about;
}

async function txn404(id) { return (await CashTxn.findOne({ id: text(id, 40) }).lean()) || fail('No such cash entry', 404); }
const reasonOf = b => { const r = text(b.reason); if (r.length < 5) fail('Give a reason of at least 5 characters'); return r; };

// POST /api/cash/transactions/:id/approve: a pending entry (or verification) is approved and from now on counted.
exports.approveTxn = async (req, res) => {
  const t = await txn404(req.params.id);
  assertPartner(req.user, t.code);
  if (t.status !== 'pending') fail('Only an entry waiting for approval can be approved', 409);
  await assertDayOpen(t.date, 'approving an entry for it');
  const done = await CashTxn.findOneAndUpdate({ id: t.id, status: 'pending' }, { $set: { status: 'confirmed', approvedBy: req.user.username, approvedAt: nowIso() } }, { new: true }).lean();
  if (!done) fail('This entry was changed meanwhile; open it again', 409);
  res.json(done);
};

// PUT /api/cash/transactions/:id { …fields, reason }: a correction. What it was before is kept with who and why; a day already approved is reopened first.
exports.correctTxn = async (req, res) => {
  const t = await txn404(req.params.id), reason = reasonOf(req.body);
  assertPartner(req.user, t.code);
  if (t.status === 'reversed') fail('A reversed entry cannot be corrected', 409);
  if (t.kind === 'verify') fail('Reverse the verification and verify the record again', 409);
  const v = await readTxn({ ...t, amount: (t.amountPaise / 100).toFixed(2), ...req.body });
  assertPartner(req.user, v.code);
  await assertDayOpen(t.date, 'correcting an entry of it');
  if (v.date !== t.date) await assertDayOpen(v.date, 'moving an entry to it');
  const before = { kind: t.kind, code: t.code || '', date: t.date, time: t.time, amountPaise: t.amountPaise, mode: t.mode, category: t.category, groupId: t.groupId, memberName: t.memberName, reference: t.reference, note: t.note };
  const done = await CashTxn.findOneAndUpdate({ id: t.id, status: t.status }, { $set: v, $push: { edits: { at: nowIso(), by: req.user.username, reason, before } } }, { new: true }).lean();
  if (!done) fail('This entry was changed meanwhile; open it again', 409);
  res.locals.audit = { previous: before, next: v, reason };
  res.json(done);
};

// POST /api/cash/transactions/:id/reverse { reason }: a wrong entry (or verification) is reversed, kept with who and why. Never deleted.
exports.reverseTxn = async (req, res) => {
  const t = await txn404(req.params.id), reason = reasonOf(req.body);
  assertPartner(req.user, t.code);
  if (t.status === 'reversed') fail('This entry is already reversed', 409);
  await assertDayOpen(t.date, 'reversing an entry of it');
  const done = await CashTxn.findOneAndUpdate({ id: t.id, status: { $ne: 'reversed' } }, { $set: { status: 'reversed', reverseReason: reason, reversedBy: req.user.username, reversedAt: nowIso() } }, { new: true }).lean();
  if (!done) fail('This entry is already reversed', 409);
  res.json(done);
};

// POST /api/cash/verify { sourceKey, mode: 'cash' | 'upi' | 'bank', note? }: says how an existing record whose mode is not known was paid. Cash: it is counted from
// now on (once: a record can be verified only once while that verification stands). UPI or bank: it stays out of the physical cash.
exports.verify = async (req, res) => {
  const sourceKey = text(req.body.sourceKey, 120), mode = text(req.body.mode, 10);
  if (!C.MODES.includes(mode)) fail('Choose how it was paid: cash, UPI or bank');
  const data = await load(today()), m = data.moves.find(x => x.key === sourceKey);
  if (!m) fail('No such record', 404);
  if (m.source === 'cash_txn') fail('This is a Cash Management entry: correct it instead', 409);
  if (await CashTxn.exists({ kind: 'verify', sourceKey, status: { $in: ['pending', 'confirmed'] } })) fail('This record is already verified; it is counted once', 409, { code: 'already_linked' });
  if (!m.toVerify) fail(`This record already says it was paid in ${m.mode}; it is counted from there`, 409, { code: 'already_counted' });
  await assertDayOpen(m.date, 'verifying a record of it');
  const approver = can(req.user, 'cashapprove');
  let t;
  try {
    t = await CashTxn.create({ kind: 'verify', sourceKey, date: m.date, amountPaise: m.amountPaise, mode, category: m.head === 'collection' ? 'collection' : m.head === 'payout' ? 'payout' : m.head === 'expense' ? 'expense' : 'other',
      groupId: m.groupId, groupName: m.groupName, memberName: m.memberName, reference: m.ref, note: text(req.body.note) || m.what, status: approver ? 'confirmed' : 'pending', createdBy: req.user.username,
      ...(approver ? { approvedBy: req.user.username, approvedAt: nowIso() } : {}) });
  } catch (e) { if (e.code === 11000) fail('This record is already verified; it is counted once', 409, { code: 'already_linked' }); throw e; }
  res.locals.audit = { entityId: t.id, next: { sourceKey, mode, status: t.status } };
  res.status(201).json(t.toJSON());
};

// POST /api/cash/opening { date, amount, note? }: the first verified opening physical cash (counted in the drawer), entered once by someone who approves cash. Every
// later day is carried from it. Never the Final report's total. Changing it later (a wrong first count) needs a reason and keeps what it was.
exports.setOpening = async (req, res) => {
  const date = dateOf(req.body.date, 'opening date'), openingPaise = amountOf(req.body.amount, 'the opening cash'), note = text(req.body.note);
  const old = await CashDay.findOne({ start: true }).lean();
  if (old) {
    const reason = reasonOf(req.body);
    if (await CashDay.exists({ status: 'verified', date: { $gte: old.date < date ? old.date : date } })) fail('Days after the opening are already approved; reopen them first', 409);
    await CashDay.updateOne({ date: old.date }, { $unset: { start: 1, startOpeningPaise: 1 }, $push: { corrections: { at: nowIso(), by: req.user.username, reason, what: 'opening changed', before: { date: old.date, openingPaise: old.startOpeningPaise, verifiedBy: old.startVerifiedBy } } } });
  }
  if (await CashDay.exists({ status: 'verified', date: { $lt: date } })) fail('Earlier days are already approved: the opening cannot start after them', 409);
  const set = { start: true, startOpeningPaise: openingPaise, startBy: req.user.username, startVerifiedBy: req.user.username, startNote: note };
  const d = await CashDay.findOneAndUpdate({ date }, { $set: set, $setOnInsert: { date, status: 'open' } }, { new: true, upsert: true }).lean();
  res.locals.audit = { previous: old ? { date: old.date, openingPaise: old.startOpeningPaise } : null, next: { date, openingPaise } };
  res.status(201).json(d);
};

// POST /api/cash/days/:date/count { counted, remarks? }: the physical cash counted at the end of the day. It can be counted again until the day is approved.
exports.count = async (req, res) => {
  const date = dateOf(req.params.date), countedPaise = amountOf(req.body.counted, 'the cash counted'), remarks = text(req.body.remarks);
  await assertDayOpen(date, 'counting it again');
  const data = await load(date);
  if (!data.start) fail('Enter and verify the opening physical cash first', 409, { code: 'no_opening' });
  if (date < data.start.date) fail(`Cash in hand starts on ${data.start.date}`, 409);
  const old = await CashDay.findOne({ date }).lean();
  const push = old && Number.isFinite(old.countedPaise) && old.status !== 'reopened' ? { $push: { corrections: { at: nowIso(), by: req.user.username, reason: 'counted again', what: 'count', before: { countedPaise: old.countedPaise, remarks: old.remarks, countedBy: old.countedBy } } } } : {};
  const d = await CashDay.findOneAndUpdate({ date }, { $set: { countedPaise, remarks, status: 'counted', countedBy: req.user.username, countedAt: nowIso(), approvedBy: '', approvedAt: '' }, ...push, $setOnInsert: { date } }, { new: true, upsert: true }).lean();
  const [row] = rowsOf({ ...data, days: [...data.days.filter(x => x.date !== date), d] }, date, date);
  res.locals.audit = { next: { date, countedPaise, expectedPaise: row.expectedPaise, differencePaise: row.differencePaise } };
  res.json({ day: d, row });
};

// POST /api/cash/days/:date/approve { reason? }: approves the day's count. A surplus or shortage needs an explanation. The figures are kept as approved (snapshot), and the
// next day opens with this count.
exports.approveDay = async (req, res) => {
  const date = dateOf(req.params.date), data = await load(date), d = data.days.find(x => x.date === date);
  if (!d || d.status !== 'counted' || !Number.isFinite(d.countedPaise)) fail('Count the physical cash for the day first', 409);
  const [row] = rowsOf(data, date, date), reason = text(req.body.reason);
  if (row.differencePaise !== 0 && reason.length < 5) fail('Explain the surplus or shortage (at least 5 characters)');
  const pending = data.moves.filter(m => m.date === date && m.pending);
  if (pending.length) fail(`${pending.length} cash entr${pending.length === 1 ? 'y' : 'ies'} of the day still wait for approval`, 409);
  const snapshot = { allBusinesses: true, openingPaise: row.openingPaise, ...Object.fromEntries(['collectionsPaise', 'otherReceiptsPaise', 'payoutsPaise', 'expensesPaise', 'otherPaymentsPaise', 'receiptsPaise', 'paymentsPaise', 'expectedPaise', 'countedPaise', 'differencePaise'].map(k => [k, row[k]])) };
  const done = await CashDay.findOneAndUpdate({ date, status: 'counted' }, { $set: { status: 'verified', reason, approvedBy: req.user.username, approvedAt: nowIso(), snapshot } }, { new: true }).lean();
  if (!done) fail('The day was changed meanwhile; open it again', 409);
  res.locals.audit = { next: snapshot, reason };
  res.json({ day: done });
};

// POST /api/cash/days/:date/reopen { reason }: an approved day is put right. The count and figures it was approved with are kept in its corrections; it is then
// counted and approved again. Later days opened with its count, so they are reopened first (newest first).
exports.reopenDay = async (req, res) => {
  const date = dateOf(req.params.date), reason = reasonOf(req.body), d = await CashDay.findOne({ date }).lean();
  if (!d || d.status !== 'verified') fail('Only an approved day can be reopened', 409);
  const later = await CashDay.findOne({ date: { $gt: date }, status: 'verified' }).sort({ date: 1 }).lean();
  if (later) fail(`${later.date} was approved after this day and opened with its count: reopen it first`, 409);
  const before = { countedPaise: d.countedPaise, remarks: d.remarks, reason: d.reason, countedBy: d.countedBy, approvedBy: d.approvedBy, approvedAt: d.approvedAt, snapshot: d.snapshot };
  const done = await CashDay.findOneAndUpdate({ date, status: 'verified' }, { $set: { status: 'reopened', approvedBy: '', approvedAt: '' }, $unset: { snapshot: 1 }, $push: { corrections: { at: nowIso(), by: req.user.username, reason, what: 'reopened', before } } }, { new: true }).lean();
  if (!done) fail('The day was changed meanwhile; open it again', 409);
  res.locals.audit = { previous: before, reason };
  res.json({ day: done });
};

// GET /api/cash/history?from&to: one row per day (reconciliation history), newest first, each traceable to its moves (GET /cash/day?date=).
exports.history = async (req, res) => {
  const { from, to } = range(req.query), data = await load(to);
  res.json({ from, to, start: data.start, rows: rowsOf(data, from, to).reverse() });
};

// GET /api/cash/monthly?from&to: month by month, with the cash collected and paid out by chit scheme.
exports.monthly = async (req, res) => {
  const { from, to } = range({ from: req.query.from || (text(req.query.to, 10) || today()).slice(0, 4) + '-01-01', to: req.query.to });
  const data = await load(to);
  res.json({ from, to, start: data.start, months: C.monthly(rowsOf(data, from, to), data.moves).reverse() });
};

// GET /api/cash/schemes?date=: for each chit scheme (group): the cash actually collected and paid out today and in the month, and, apart, what is still owed (members'
// dues, payouts to winners, refunds) and the company auction money received and still to receive. Information only: none of the owed amounts is cash in hand.
exports.schemes = async (req, res) => {
  const date = text(req.query.date, 10) || today();
  if (!isDate(date)) fail('Choose a valid date');
  const data = await load(date), raws = await ChitGroup.find({ startDate: { $lte: date }, 'memberIds.0': { $exists: true } }).lean(), rows = [];
  // Each group's "this month" is its chit month: from the day after its last auction date (not the calendar month).
  const book = require('./chitBookController'), monthFrom = Object.fromEntries(raws.map(g => [g.id, C.chitMonthFrom(book.shapeGroup(g).auctions, date)]));
  const cash = C.schemeCash(data.moves, date, monthFrom);
  for (const raw of raws.filter(g => !(g.settledAt && g.settledAt <= date))) {
    const o = await outstandingOf(raw, date), c = cash.get(raw.id) || {}, co = o.company;
    rows.push({ groupId: raw.id, groupName: raw.name, number: raw.number, valuePaise: raw.valuePaise, members: raw.memberIds.length, months: o.group.months, monthFrom: monthFrom[raw.id] || raw.startDate,
      collectedTodayPaise: c.collectedTodayPaise || 0, collectedMonthPaise: c.collectedMonthPaise || 0, paidOutTodayPaise: c.paidOutTodayPaise || 0, paidOutMonthPaise: c.paidOutMonthPaise || 0,
      unpaidDuesPaise: o.dues.unpaidPaise, membersUnpaid: o.dues.membersUnpaid, advancePaise: o.dues.advancePaise, monthsDue: o.dues.monthsDue,
      pendingPayoutsPaise: o.payouts.pendingPaise, payoutsPending: o.payouts.pending,
      otherLiabilitiesPaise: o.refunds.pendingPaise, refundsExitsPaise: o.refunds.exitsPendingPaise, refundsExcessPaise: o.refunds.excessToPayPaise,
      companyGivenPaise: co.givenPaise, companyReceivedPaise: co.receivedPaise, companyPendingPaise: co.pendingPaise, companyWithCompanyPaise: co.withCompanyPaise, companyPrizePaise: co.prizePaise, companyAuctions: co.auctions });
  }
  rows.sort((a, b) => b.valuePaise - a.valuePaise || a.groupName.localeCompare(b.groupName, undefined, { numeric: true }));
  res.json({ date, rows });
};

// One group's outstanding amounts on `date`: members' unpaid dues (the dues engine, as Group dues), payouts still to pay to winners, refunds still to pay.
async function outstandingOf(raw, date) {
  const book = require('./chitBookController');
  await book.carryOldAdvancesOf(raw.id);
  const group = book.shapeGroup(raw);
  const [auctions, payments, payouts, exits, paybacks, people] = await Promise.all([ChitAuction.find({ groupId: raw.id }).lean(), ChitPayment.find({ groupId: raw.id }).lean(),
    ChitPayout.find({ groupId: raw.id }).lean(), ChitExit.find({ groupId: raw.id }).lean(), ChitExcessPayback.find({ groupId: raw.id }).lean(),
    ChitMember.find({ id: { $in: raw.memberIds } }).select('id name phone kind isCompany').lean()]);
  const companyIds = auctions.filter(a => a.companyWin || a.heldByCompany).map(a => a.id);
  const entries = companyIds.length ? await ChitCompanyEntry.find({ 'allocations.auctionId': { $in: companyIds } }).lean() : [];
  const refunds = C.refundsPendingAsOf({ exits, date }), excess = C.excessToPayAsOf({ group, members: people, auctions, payments, paybacks, ids: raw.excessMemberIds || [], date });
  return { group, dues: C.memberDuesAsOf({ group, members: people, auctions, payments, date }), payouts: C.pendingPayoutsAsOf({ auctions, payouts, date }),
    refunds: { ...refunds, exitsPendingPaise: refunds.pendingPaise, excessToPayPaise: excess.toPayPaise, excessMembers: excess.members, excessPaidBackPaise: excess.paidBackPaise, pendingPaise: refunds.pendingPaise + excess.toPayPaise },
    company: C.companyAuctionsAsOf({ auctions, payouts, entries, date }) };
}

// GET /api/cash/schemes-report?date=&groupId=: every scheme (or one) with its members' dues on the day, for the printed dues and advance report: what each member
// paid towards the months due (collection), what they paid ahead (advance, apart) and what is unpaid (dues), month by month. Outstanding amounts: never cash in hand.
exports.schemesReport = async (req, res) => {
  const date = text(req.query.date, 10) || today(), groupId = text(req.query.groupId, 40);
  if (!isDate(date)) fail('Choose a valid date');
  res.json(await schemesDues(date, groupId));
};
async function schemesDues(date, groupId) {
  const raws = await ChitGroup.find({ ...(groupId ? { id: groupId } : {}), startDate: { $lte: date }, 'memberIds.0': { $exists: true } }).lean(), schemes = [];
  for (const raw of raws.filter(g => !(g.settledAt && g.settledAt <= date))) {
    const o = await outstandingOf(raw, date);
    schemes.push({ groupId: raw.id, groupName: raw.name, number: raw.number, valuePaise: raw.valuePaise, months: o.group.months, monthsDue: o.dues.monthsDue,
      collectedPaise: o.dues.allocatedPaise, advancePaise: o.dues.advancePaise, unpaidPaise: o.dues.unpaidPaise, dueSoFarPaise: o.dues.dueSoFarPaise, membersUnpaid: o.dues.membersUnpaid,
      members: o.dues.members.map(m => ({ name: m.name, kind: m.kind, dueSoFarPaise: m.dueSoFarPaise, collectedPaise: m.allocatedPaise, advancePaise: m.advancePaise, unpaidPaise: m.unpaidPaise,
        overdueMonths: m.overdueMonths, unpaidMonths: m.unpaidMonths, ...m.ahead })).sort((a, b) => b.unpaidPaise - a.unpaidPaise || a.name.localeCompare(b.name)) });
  }
  schemes.sort((a, b) => b.valuePaise - a.valuePaise || a.groupName.localeCompare(b.groupName, undefined, { numeric: true }));
  const sum = k => schemes.reduce((t, x) => t + x[k], 0);
  return { date, schemes, totals: { collectedPaise: sum('collectedPaise'), advancePaise: sum('advancePaise'), unpaidPaise: sum('unpaidPaise'), dueSoFarPaise: sum('dueSoFarPaise'), membersUnpaid: sum('membersUnpaid') } };
}

// GET /api/chit/check-report?date=: (Chit module, apart from the Final report, which is not changed) the payouts still to give to winners, group by group, against what
// was collected in the group's chit month (from the day after its last auction). The collection pays the payout first; what it does not cover (the shortfall) has to
// come from the cash in hand, so the real cash in hand = the Final report's grand total − the shortfalls.
exports.checkReport = async (req, res) => {
  const date = text(req.query.date, 10) || today();
  if (!isDate(date)) fail('Choose a valid date');
  const book = require('./chitBookController'), [final, data] = await Promise.all([book.finalOf(date), load(date)]);
  const raws = (await ChitGroup.find({ startDate: { $lte: date }, 'memberIds.0': { $exists: true } }).lean()).filter(g => !(g.settledAt && g.settledAt <= date));
  const monthFrom = Object.fromEntries(raws.map(g => [g.id, C.chitMonthFrom(book.shapeGroup(g).auctions, date)])), cash = C.schemeCash(data.moves, date, monthFrom), groups = [];
  for (const raw of raws) {
    const o = await outstandingOf(raw, date), c = cash.get(raw.id) || {}, pend = o.payouts.rows.filter(r => r.pendingPaise > 0);
    const collected = c.collectedMonthPaise || 0, paidOut = c.paidOutMonthPaise || 0, pending = o.payouts.pendingPaise;
    const available = Math.max(0, collected - paidOut), shortfall = Math.max(0, pending - available);
    if (!pending && !collected) continue;
    groups.push({ groupId: raw.id, groupName: raw.name, number: raw.number, valuePaise: raw.valuePaise, monthFrom: monthFrom[raw.id] || raw.startDate,
      payouts: pend.map(r => ({ month: r.month, date: r.date, winnerName: r.winnerName, netPayablePaise: r.netPayablePaise, settledPaise: r.settledPaise, pendingPaise: r.pendingPaise })),
      payoutPendingPaise: pending, collectedMonthPaise: collected, paidOutMonthPaise: paidOut, availablePaise: available, shortfallPaise: shortfall, surplusPaise: Math.max(0, available - pending),
      stillToCollectPaise: o.dues.unpaidPaise });
  }
  groups.sort((a, b) => b.shortfallPaise - a.shortfallPaise || b.payoutPendingPaise - a.payoutPendingPaise || a.groupName.localeCompare(b.groupName, undefined, { numeric: true }));
  const sum = k => groups.reduce((t, g) => t + g[k], 0), grand = (final.totals || {}).grandPaise || 0, shortfall = sum('shortfallPaise');
  res.json({ date, groups, totals: { payoutPendingPaise: sum('payoutPendingPaise'), collectedMonthPaise: sum('collectedMonthPaise'), paidOutMonthPaise: sum('paidOutMonthPaise'), availablePaise: sum('availablePaise'),
    shortfallPaise: shortfall, stillToCollectPaise: sum('stillToCollectPaise'), grandPaise: grand, realCashPaise: grand - shortfall } });
};

// What the moves of a period do not carry: when each entry was made (the server's own time of saving), who made it and its chit month. Keyed as the moves are.
// A bad debt collection and a refund keep who recorded them but no time, so none is given.
async function aboutEntries(from, to) {
  const date = { $gte: from, $lte: to }, held = { status: 'held', date }, pick = 'id month createdBy createdAt collectedBy collectedKey';
  const [payments, deposits, badDebts, payouts, exits, paybacks, company, finance] = await Promise.all([
    ChitPayment.find({ ...held, kind: { $in: ['payment', 'advance'] } }).select(pick).lean(), ChitWallet.find({ ...held, kind: 'deposit' }).select(pick).lean(), ChitBadDebt.find({ 'entries.date': date }).select('id entries').lean(),
    ChitPayout.find(held).select(pick).lean(), ChitExit.find({ status: 'held', refundStatus: 'paid', refundDate: date }).select('id refundBy').lean(), ChitExcessPayback.find(held).select(pick).lean(), ChitCompanyEntry.find(held).select(pick).lean(),
    FinPayment.find({ status: 'posted', kind: 'receipt', date }).select('id by createdAt collectedBy collectedKey').lean()]);
  const about = {}, put = (key, x) => { about[key] = { by: x.createdBy || '', person: x.collectedKey || '', personName: x.collectedBy || '', month: x.month || 0, ...(x.createdAt ? { enteredAt: x.createdAt.toISOString(), enteredOn: dayOf(x.createdAt), time: timeOf(x.createdAt) } : {}) }; };
  for (const [source, list] of [['chit_payment', payments], ['chit_late_fee', payments], ['chit_wallet', deposits], ['chit_payout', payouts], ['chit_payout_kept', payouts], ['chit_payout_deduction', payouts], ['chit_payback', paybacks], ['chit_company', company]]) for (const x of list) put(`${source}:${x.id}`, x);
  for (const b of badDebts) for (const e of b.entries || []) about[`chit_bad_debt:${b.id}:${e.id}`] = { by: e.by || '' };
  for (const x of finance) put(`fin_payment:${x.id}`, { ...x, createdBy: x.by });
  for (const x of exits) about[`chit_refund:${x.id}`] = { by: x.refundBy || '' };
  const users = await User.find({ username: { $in: [...new Set(Object.values(about).map(x => x.by).filter(Boolean))] } }).select('username name').lean(), names = Object.fromEntries(users.map(u => [u.username, u.name]));
  // user: whose collection it is (services/collectionPerson.js); by: the name shown; enteredBy: the name of the login that entered it, when it was someone else.
  for (const x of Object.values(about)) { const login = x.by, name = names[login] || login; x.user = x.person || login; x.by = x.personName || name; x.enteredBy = x.user === login ? '' : name; delete x.person; delete x.personName; }
  return about;
}

// GET /api/chit/day-book?from&to&groupId=: the day collection and payout summary (services/chitDayBook.js): the chits' money in and out, group by group and entry by
// entry. The office cash (opening to closing) is Cash Management's, so it is given only to a login that may see that, for the whole company (never for one group).
exports.dayBook = async (req, res) => {
  const to = text(req.query.to, 10) || today(), from = text(req.query.from, 10) || to, groupId = text(req.query.groupId, 40);
  range({ from, to });
  if (diffDays(from, to) > 366) fail('Choose a period of one year or less');
  const [data, about, inPeriod] = await Promise.all([load(to, req.user), aboutEntries(from, to), ChitAuction.find({ status: 'held', date: { $gte: from, $lte: to } }).select('groupId').lean()]);
  if (groupId && !data.groups.some(g => g.id === groupId)) fail('No such chit group', 404);
  const auctions = await ChitAuction.find({ status: 'held', groupId: { $in: [...new Set(inPeriod.map(a => a.groupId))] } }).select('id groupId month date status commissionPaise dividendPaise createdAt').lean();
  const seesCash = can(req.user, 'cashview', 'cashentry', 'cashcount', 'cashapprove', 'cashcorrect');
  const rows = seesCash && !groupId ? rowsOf(data, from, to) : [], drawer = B.drawerFigures({ rows, moves: data.moves, from, to });
  res.json({ from, to, today: today(), groupId, ...B.dayBook({ moves: data.moves, about, auctions, groups: data.groups, from, to, groupId }), seesCash, cashStart: seesCash && data.start ? data.start.date : '',
    drawer, balances: B.balances({ moves: data.moves, rows: drawer ? rows : null, banked: B.bankedOf(data.txns), from, to, groupId, opening: data.opening }), transfers: groupId ? null : B.transferFigures(data.txns, from, to) });
};

// GET /api/chit/advance-report?date=&groupId=: (Chit module, near the Final report) the members who paid ahead on that day, group by group: each one's advance
// (paid beyond what is due so far), with what was due and collected. Groups with no advance are left out. The same figures as the Cash dues and advance report.
// A daily or weekly member who is ahead of their own plan is listed too (aheadPaise, aheadBy days or weeks: services/chitPlan.js aheadOfPlan), with an advance of 0 when it is
// all money of a month already due: it is never added to the advance.
exports.advanceReport = async (req, res) => {
  const date = text(req.query.date, 10) || today(), groupId = text(req.query.groupId, 40);
  if (!isDate(date)) fail('Choose a valid date');
  const all = await schemesDues(date, groupId);
  const groups = all.schemes.map(g => ({ groupId: g.groupId, groupName: g.groupName, number: g.number, valuePaise: g.valuePaise, months: g.months, monthsDue: g.monthsDue,
    members: g.members.filter(m => m.advancePaise > 0 || m.aheadPaise > 0).sort((a, b) => b.advancePaise - a.advancePaise || b.aheadPaise - a.aheadPaise || a.name.localeCompare(b.name)) }))
    .map(g => ({ ...g, advancePaise: g.members.reduce((t, m) => t + m.advancePaise, 0) })).filter(g => g.members.length);
  res.json({ date, groups, totals: { advancePaise: groups.reduce((t, g) => t + g.advancePaise, 0), members: groups.reduce((t, g) => t + g.members.filter(m => m.advancePaise > 0).length, 0), groups: groups.filter(g => g.advancePaise > 0).length } });
};

// GET /api/cash/commission?date=: the owner's commission scheme by scheme (services/cashInHand.js schemeCommission): earned so far, still to come for the months not
// auctioned, the full term, taken out by the owner, held in the cash, the extra members' money collected (profit too), and each auction month by month. Commission
// taken out with no scheme chosen is listed apart. Never added to the cash: it is already inside it.
exports.commission = async (req, res) => {
  const date = text(req.query.date, 10) || today();
  if (!isDate(date)) fail('Choose a valid date');
  const data = await load(date, req.user), book = require('./chitBookController');
  const raws = await ChitGroup.find({ startDate: { $lte: date }, 'memberIds.0': { $exists: true } }).lean(), rows = [];
  const taken = data.moves.filter(m => m.source === 'cash_txn' && m.category === 'commission' && m.counts && m.date <= date);
  for (const raw of raws.filter(g => !(g.settledAt && g.settledAt <= date))) {
    await book.carryOldAdvancesOf(raw.id);
    const group = book.shapeGroup(raw);
    const [auctions, payments, people] = await Promise.all([ChitAuction.find({ groupId: raw.id }).lean(), ChitPayment.find({ groupId: raw.id }).lean(), ChitMember.find({ id: { $in: raw.memberIds } }).select('id name').lean()]);
    const dues = C.memberDuesAsOf({ group, members: people, auctions, payments, date });
    rows.push({ groupId: raw.id, groupName: raw.name, number: raw.number, valuePaise: raw.valuePaise, members: raw.memberIds.length,
      ...C.schemeCommission({ group, auctions, withdrawals: taken.filter(m => m.groupId === raw.id), excess: dues.excess, date }) });
  }
  rows.sort((a, b) => b.valuePaise - a.valuePaise || a.groupName.localeCompare(b.groupName, undefined, { numeric: true }));
  const sum = k => rows.reduce((t, x) => t + x[k], 0), unassigned = taken.filter(m => !m.groupId || !rows.some(r => r.groupId === m.groupId)).reduce((t, m) => t + m.amountPaise, 0);
  const totals = Object.fromEntries(['earnedPaise', 'stillToComePaise', 'fullTermPaise', 'takenOutPaise', 'heldPaise', 'excessCollectedPaise', 'profitSoFarPaise'].map(k => [k, sum(k)]));
  res.json({ date, rows, totals: { ...totals, takenOutNoSchemePaise: unassigned, heldAllPaise: totals.heldPaise - unassigned } });
};

// GET /api/cash/schemes/:id?date=: the records behind one scheme's totals: each member's unpaid instalments (month by month), each winner's payout (net payable, settled,
// pending), refunds pending, and the company auctions. Outstanding amounts only: none of it is cash in hand.
exports.schemeDetail = async (req, res) => {
  const date = text(req.query.date, 10) || today();
  if (!isDate(date)) fail('Choose a valid date');
  const raw = (await ChitGroup.findOne({ id: text(req.params.id, 40) }).lean()) || fail('No such chit scheme', 404);
  const o = await outstandingOf(raw, date);
  res.json({ date, group: { id: raw.id, name: raw.name, number: raw.number, valuePaise: raw.valuePaise, months: o.group.months }, dues: o.dues, payouts: o.payouts, refunds: o.refunds, company: o.company });
};

// For the agent cash handover (controllers/cashHandoverController.js): the same moves and the same "who entered it" as here, so the two never differ.
exports.loadMoves = load;
exports.aboutEntries = aboutEntries;
