// Finance: clients, finance transactions (loans), interest, collections, dues, the dashboard, follow-ups, expenses and settings.
// Every figure is worked out on the server from the posted records (services/financeBook.js); the browser only shows it.
// Reading needs any Finance permission; each change names the permission it needs in routes/index.js.
const { FinClient, FinLoan, FinAccrual, FinAdjustment, FinPayment, FinExpense, FinFollowUp, DateUnlock, Setting } = require('../models');
const I = require('../services/financeInterest');
const B = require('../services/financeBook');
const S = require('../services/financeStore');
const { readClient, readLoan, readPaymentMeta, readSettings, reasonOf, text, settingsOf } = require('../services/financeInput');
const { collectionPerson, rememberPerson, readRemark } = require('../services/collectionPerson');
const { toPaise, formatINR } = require('../services/money');
const { normalizePhone } = require('../services/phone');
const { today } = require('../utils/dates');
const { dateAllowed, assertDate, canSend } = require('../services/pastDate');
const { fail } = require('../utils/http');

const has = (req, k) => req.user.permissions.includes(k);
const strip = ({ _id, tenantId, createdAt, updatedAt, lock, pan, tan, ...rest }) => rest;   // pan, tan: shown on the Chit + Finance Ledger only
const client404 = async id => (await FinClient.findOne({ id: String(id || '') }).lean()) || fail('No such borrower', 404);
const loan404 = async id => (await FinLoan.findOne({ id: String(id || '') }).lean()) || fail('No such loan', 404);
const amountOf = (v, what = 'the amount') => { try { const p = toPaise(v); if (!(p > 0)) throw new Error(); return p; } catch (e) { return fail(`Enter ${what} as an amount of money, more than zero`); } };
const clientShort = c => (c ? { id: c.id, clientNo: c.clientNo, name: c.name, shopNo: c.shopNo, phone: c.phone, status: c.status } : null);
const stamp = () => new Date().toISOString();

// Every loan matching `filter`, with its figures today. Interest due by today is posted first, so the figures are complete.
async function portfolio(filter = {}) {
  const t = today();
  await S.syncAll(t, filter.clientId ? { clientId: filter.clientId } : {});
  const [loans, settings] = await Promise.all([FinLoan.find(filter).sort({ _id: 1 }).lean(), S.financeSettings()]);
  const recs = await S.recordsOf(loans.map(l => l.id));
  const clients = new Map((await FinClient.find({ id: { $in: [...new Set(loans.map(l => l.clientId))] } }).lean()).map(c => [c.id, c]));
  return { t, settings, recs, clients, views: loans.map(l => S.loanView(l, recs.get(l.id), t, settings, clients.get(l.clientId))) };
}
async function oneLoan(id) {
  const t = today(), loan = await loan404(id);
  if (loan.status === 'active') await S.syncLoan(loan.id, t);
  const fresh = await loan404(id), records = await S.recordsOf(fresh.id), settings = await S.financeSettings();
  const client = await FinClient.findOne({ id: fresh.clientId }).lean();
  return { t, loan: fresh, records, settings, client, view: S.loanView(fresh, records, t, settings, client) };
}

// ---------------- Clients

const clientExists = c => fail('A borrower with this phone number already exists.', 409, { code: 'client_exists', existing: clientShort(c) });

// GET /finance/clients?q=&status=active|inactive: every client with their finance figures.
exports.listClients = async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase(), status = String(req.query.status || '');
  let clients = await FinClient.find({ mergedInto: '' }).sort({ name: 1, _id: 1 }).lean();
  if (status === 'active' || status === 'inactive') clients = clients.filter(c => c.status === status);
  if (q) { const digits = q.replace(/\D/g, ''); clients = clients.filter(c => c.name.toLowerCase().includes(q) || c.shopNo.toLowerCase().includes(q) || c.clientNo.toLowerCase().includes(q) || (digits && c.phone.includes(digits))); }
  const { views } = await portfolio({ clientId: { $in: clients.map(c => c.id) } });
  const by = new Map();
  for (const v of views) { if (!by.has(v.clientId)) by.set(v.clientId, []); by.get(v.clientId).push(v); }
  res.json({ clients: clients.map(c => {
    const vs = (by.get(c.id) || []).filter(v => v.status === 'active' || v.status === 'closed'), act = vs.filter(v => v.status === 'active');
    const s = k => vs.reduce((t, v) => t + v.balances[k], 0);
    return { ...strip(c), history: undefined, phoneKey: undefined, loans: (by.get(c.id) || []).length, activeLoans: act.length,
      activeFinancePaise: act.reduce((t, v) => t + v.principalPaise, 0), principalOutPaise: s('principalOutPaise'), interestPendingPaise: s('interestPendingPaise'),
      advancePaise: s('advancePaise'), totalPendingPaise: s('totalPendingPaise'), overduePaise: vs.reduce((t, v) => t + v.overdue.overduePaise, 0) };
  }) });
};

// GET /finance/clients/check?phone=&except=: is the number already a client's? (the form warns before saving)
exports.checkPhone = async (req, res) => {
  const key = normalizePhone(req.query.phone);
  if (!/^\d{10}$/.test(key)) return res.json({ existing: null });
  const c = await FinClient.findOne({ phoneKey: key, mergedInto: '', id: { $ne: String(req.query.except || '') } }).lean();
  res.json({ existing: clientShort(c) });
};

// POST /finance/clients { name, shopNo, phone, status?, allowDuplicate?, reason? }
exports.createClient = async (req, res) => {
  const b = req.body, { value, errors } = readClient(b);
  if (errors.length) fail(errors[0], 400, { errors });
  const dup = await FinClient.findOne({ phoneKey: value.phoneKey, mergedInto: '' }).sort({ _id: 1 }).lean();
  let dupOf = '', dupReason = '';
  if (dup) {
    if (!b.allowDuplicate) clientExists(dup);
    if (!has(req, 'financeapprove')) fail('Only an approver can add a second borrower with the same phone number', 403);
    dupReason = reasonOf(b) || fail('Give a reason (at least 5 letters) for adding a second borrower with this phone number');
    dupOf = dup.id;
  }
  const settings = await S.financeSettings();
  const status = b.status === 'inactive' ? 'inactive' : 'active';
  let c;
  try { c = await FinClient.create({ ...value, status, dupOf, dupReason, clientNo: await S.nextNo('finClientSeq', settings.clientPrefix), createdBy: req.user.username }); }
  catch (e) { if (e.code === 11000 && /phoneKey/.test(e.message)) clientExists(await FinClient.findOne({ phoneKey: value.phoneKey, mergedInto: '' }).lean()); throw e; }
  res.locals.audit = { entityId: c.id, next: { clientNo: c.clientNo, name: c.name, shopNo: c.shopNo, phone: c.phone, status }, reason: dupReason };
  res.status(201).json(clientShort(c.toObject()));
};

// GET /finance/clients/:id: the client, their finance transactions with figures, totals, collections and follow-ups.
exports.getClient = async (req, res) => {
  const c = await client404(req.params.id);
  const { views } = await portfolio({ clientId: c.id });
  const live = views.filter(v => v.status === 'active' || v.status === 'closed');
  const s = k => live.reduce((t, v) => t + v.balances[k], 0);
  const payments = await FinPayment.find({ clientId: c.id, kind: { $in: ['receipt', 'refund'] } }).sort({ date: -1, seq: -1 }).lean();
  const nextDue = live.filter(v => v.nextDue).map(v => v.nextDue.dueDate).sort()[0] || '';
  const followUps = await FinFollowUp.find({ clientId: c.id }).sort({ date: -1, _id: -1 }).limit(50).lean();
  const merged = await FinClient.find({ mergedInto: c.id }).select('id clientNo name phone').lean();
  res.json({ client: { ...strip(c), phoneKey: undefined }, loans: views.map(v => ({ ...v, client: undefined })), payments: payments.map(strip), followUps: followUps.map(strip), merged: merged.map(strip),
    summary: { loans: views.length, activeLoans: live.filter(v => v.status === 'active').length, givenPaise: s('disbursedPaise'), principalRepaidPaise: s('principalRepaidPaise'),
      principalOutPaise: s('principalOutPaise'), interestChargedPaise: s('interestChargedPaise'), interestPaidPaise: s('interestPaidPaise'), interestPendingPaise: s('interestPendingPaise'),
      chargesPendingPaise: s('chargesPendingPaise'), advancePaise: s('advancePaise'), totalPendingPaise: s('totalPendingPaise'), overduePaise: live.reduce((t, v) => t + v.overdue.overduePaise, 0),
      lastPaymentDate: live.map(v => v.balances.lastPaymentDate).sort().pop() || '', nextDueDate: nextDue } });
};

// PUT /finance/clients/:id { name, shopNo, phone, reason? }
exports.updateClient = async (req, res) => {
  const was = await client404(req.params.id), { value, errors } = readClient(req.body);
  if (errors.length) fail(errors[0], 400, { errors });
  if (was.mergedInto) fail('This record was merged into another borrower; change that borrower instead');
  if (value.phoneKey !== was.phoneKey) {
    const dup = await FinClient.findOne({ phoneKey: value.phoneKey, mergedInto: '', id: { $ne: was.id } }).lean();
    if (dup) clientExists(dup);
  }
  const changes = ['name', 'shopNo', 'phone'].filter(k => value[k] !== was[k]).map(k => ({ field: k, from: was[k], to: value[k] }));
  if (!changes.length) return res.json(clientShort(was));
  try { await FinClient.updateOne({ id: was.id }, { $set: value, $push: { history: { at: stamp(), by: req.user.username, reason: text(req.body.reason, 300), changes } } }); }
  catch (e) { if (e.code === 11000) clientExists(await FinClient.findOne({ phoneKey: value.phoneKey, mergedInto: '' }).lean()); throw e; }
  res.locals.audit = { entityId: was.id, previous: Object.fromEntries(changes.map(c => [c.field, c.from])), next: Object.fromEntries(changes.map(c => [c.field, c.to])) };
  res.json(clientShort(await client404(was.id)));
};

// POST /finance/clients/:id/status { status: active|inactive, reason? }. An inactive client keeps their finance transactions and can still pay; no new ones start.
exports.setClientStatus = async (req, res) => {
  const was = await client404(req.params.id), status = req.body.status;
  if (!['active', 'inactive'].includes(status)) fail('Choose Active or Inactive');
  if (was.mergedInto) fail('This record was merged into another borrower');
  if (status !== was.status) {
    await FinClient.updateOne({ id: was.id }, { $set: { status }, $push: { history: { at: stamp(), by: req.user.username, reason: text(req.body.reason, 300), changes: [{ field: 'status', from: was.status, to: status }] } } });
    res.locals.audit = { entityId: was.id, previous: { status: was.status }, next: { status } };
  }
  res.json(clientShort(await client404(was.id)));
};

// POST /finance/clients/:id/merge { intoId, reason }: two records of the same person. Everything of this client (finance transactions, payments,
// interest, adjustments, follow-ups) moves to the other; this record stays, inactive, marked as merged. Approvers only.
exports.mergeClient = async (req, res) => {
  const from = await client404(req.params.id), into = await client404(req.body.intoId);
  const reason = reasonOf(req.body) || fail('Give a reason for the merge (at least 5 letters)');
  if (from.id === into.id) fail('Choose a different borrower to merge into');
  if (from.mergedInto || into.mergedInto) fail('One of these records is already merged');
  const q = { clientId: from.id }, set = { $set: { clientId: into.id } };
  const moved = { loans: (await FinLoan.updateMany(q, set)).modifiedCount };
  for (const [k, M] of [['payments', FinPayment], ['accruals', FinAccrual], ['adjustments', FinAdjustment], ['followUps', FinFollowUp]]) moved[k] = (await M.updateMany(q, set)).modifiedCount;
  await FinClient.updateOne({ id: from.id }, { $set: { status: 'inactive', mergedInto: into.id }, $push: { history: { at: stamp(), by: req.user.username, reason, changes: [{ field: 'mergedInto', from: '', to: into.clientNo }] } } });
  res.locals.audit = { entityId: from.id, previous: { clientNo: from.clientNo, name: from.name }, next: { mergedInto: into.id, clientNo: into.clientNo, moved }, reason };
  res.json({ ok: true, into: clientShort(into), moved });
};

// ---------------- Finance transactions

// POST /finance/loans/preview (the form, before saving): the terms read back, the maturity, and the first interest periods.
exports.previewLoan = async (req, res) => {
  const settings = await S.financeSettings(), { value, errors } = readLoan({ clientId: 'preview', ...req.body }, settings);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  const t = S.termsOf(value), ev = [{ date: value.dateGiven, deltaPaise: value.principalPaise }];
  const count = value.tenureMonths ? Math.min(value.tenureMonths + 1, 24) : 6;
  const periods = I.schedule(t, ev, count).filter(p => !value.maturityDate || p.from < value.maturityDate);
  // Interest up to the maturity date itself: every period until then, the last one cut there.
  const toMaturity = value.maturityDate ? I.schedule({ ...t, accrueAfterMaturity: false }, ev, I.periodAt(t, value.maturityDate)) : [];
  const full = I.interestFor({ ...t, maturityDate: '', interestStartDate: I.periodOf(t, 1).to, dueDay: t.dueDay || Number(t.interestStartDate.slice(8)) }, ev, 1);
  res.json({ terms: value, schedule: periods, monthlyInterestPaise: full.amountPaise, firstDueDate: periods[0] ? periods[0].dueDate : '',
    interestToMaturityPaise: value.maturityDate ? toMaturity.reduce((s, p) => s + p.amountPaise, 0) : null,
    dueAtMaturityPaise: value.maturityDate ? value.principalPaise + toMaturity.reduce((s, p) => s + p.amountPaise, 0) : null,
    note: 'An estimate on the full amount with no repayment. Interest is charged on each due date from the payments actually recorded.' });
};

const canDisburse = (req, settings) => has(req, 'financeapprove') || (!settings.requireApproval && has(req, 'finance'));
function checkDisburse(req, loan, settings) {
  if (!canDisburse(req, settings)) fail('Giving the money needs an approver (Finance: approve)', 403);
  if (loan.dateGiven > today()) fail(`The amount is to be given on ${loan.dateGiven}; confirm it on or after that day`);
  return { date: loan.dateGiven, mode: ['cash', 'upi', 'bank', 'other'].includes(req.body.disbursementMode) ? req.body.disbursementMode : 'cash',
    reference: text(req.body.disbursementReference, 80), by: req.user.username, at: stamp(), reversedDate: '', reverseReason: '', reversedBy: '' };
}

// GET /finance/loans?status=&clientId=&q=
exports.listLoans = async (req, res) => {
  const f = {}, st = String(req.query.status || '');
  if (['draft', 'pending', 'active', 'closed', 'cancelled'].includes(st)) f.status = st;
  if (req.query.clientId) f.clientId = String(req.query.clientId);
  let { views } = await portfolio(f);
  if (st === 'overdue') views = views.filter(v => v.displayStatus === 'overdue');
  const q = String(req.query.q || '').trim().toLowerCase();
  if (q) { const d = q.replace(/\D/g, ''); views = views.filter(v => v.loanNo.toLowerCase().includes(q) || (v.client && (v.client.name.toLowerCase().includes(q) || v.client.shopNo.toLowerCase().includes(q) || (d && v.client.phone.includes(d))))); }
  res.json({ loans: views.reverse() });
};

// POST /finance/loans { …the form, action: draft | submit | disburse, disbursementMode?, disbursementReference? }
exports.createLoan = async (req, res) => {
  const settings = await S.financeSettings(), { value, errors } = readLoan(req.body, settings);
  if (errors.length) fail(errors[0], 400, { errors });
  const client = await client404(value.clientId);
  if (client.mergedInto) fail('This borrower record was merged into another; choose that borrower');
  if (client.status !== 'active') fail(`${client.name} is inactive. Make the borrower active before giving a new finance amount.`);
  const action = ['draft', 'submit', 'disburse'].includes(req.body.action) ? req.body.action : 'draft';
  const doc = { ...value, status: action === 'draft' ? 'draft' : action === 'submit' ? 'pending' : 'active', createdBy: req.user.username, submittedBy: action === 'draft' ? '' : req.user.username };
  if (action === 'disburse') doc.disbursement = checkDisburse(req, doc, settings);
  const loan = await FinLoan.create({ ...doc, loanNo: await S.nextNo('finLoanSeq', settings.loanPrefix) });
  res.locals.audit = { entityId: loan.id, next: { loanNo: loan.loanNo, clientId: client.id, principalPaise: loan.principalPaise, rates: loan.rates, method: loan.method, status: loan.status } };
  res.status(201).json((await oneLoan(loan.id)).view);
};

// GET /finance/loans/:id: the loan, its figures, schedule (charged periods and the next ones as estimates), payments, adjustments,
// follow-ups, term changes and what a full settlement today would take.
exports.getLoan = async (req, res) => {
  const { t, loan, records, settings, view } = await oneLoan(req.params.id);
  const terms = S.termsOf(loan), events = B.principalEvents(loan, records.payments);
  let upcoming = [];
  if (loan.status === 'active' || loan.status === 'draft' || loan.status === 'pending') {
    const start = loan.status === 'active' ? Math.max(1, I.periodAt(terms, t)) : 1;
    const ev = loan.status === 'active' ? events : [{ date: loan.dateGiven, deltaPaise: loan.principalPaise }];
    upcoming = I.schedule(terms, ev, 6, start).filter(p => p.coveredDays > 0);
  }
  const followUps = await FinFollowUp.find({ loanId: loan.id }).sort({ date: -1, _id: -1 }).lean();
  res.json({ loan: view, termHistory: loan.termHistory || [], accruals: records.accruals.map(strip), adjustments: records.adjustments.map(strip), payments: records.payments.map(strip),
    upcoming, followUps: followUps.map(strip), settlement: loan.status === 'active' ? S.settlementQuote(loan, records, t, t, { minDays: settings.minInterestDays }) : null });
};

// PUT /finance/loans/:id: a draft or one waiting for approval can still be changed freely. Changes are kept in its history.
exports.updateLoan = async (req, res) => {
  const was = await loan404(req.params.id);
  if (!['draft', 'pending'].includes(was.status)) fail('The money has been given: change the terms with “Change terms” (with a reason) instead');
  const settings = await S.financeSettings(), { value, errors } = readLoan({ clientId: was.clientId, ...req.body }, settings);
  if (errors.length) fail(errors[0], 400, { errors });
  const c = await client404(value.clientId);
  if (c.status !== 'active' || c.mergedInto) fail(`${c.name} is not an active borrower`);
  const show = v => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  const changes = Object.keys(value).filter(k => show(value[k]) !== show(was[k])).map(k => ({ field: k, from: show(was[k]), to: show(value[k]) }));
  if (changes.length) {
    await FinLoan.updateOne({ id: was.id }, { $set: value, $push: { termHistory: { at: stamp(), by: req.user.username, reason: 'Edited before the money was given', changes } } });
    res.locals.audit = { entityId: was.id, previous: Object.fromEntries(changes.map(c2 => [c2.field, c2.from])), next: Object.fromEntries(changes.map(c2 => [c2.field, c2.to])) };
  }
  res.json((await oneLoan(was.id)).view);
};

// POST /finance/loans/:id/submit: a draft is sent for approval.
exports.submitLoan = async (req, res) => {
  const r = await FinLoan.updateOne({ id: String(req.params.id), status: 'draft' }, { $set: { status: 'pending', submittedBy: req.user.username } });
  if (!r.matchedCount) { await loan404(req.params.id); fail('Only a draft can be sent for approval'); }
  res.locals.audit = { entityId: req.params.id, previous: { status: 'draft' }, next: { status: 'pending' } };
  res.json((await oneLoan(req.params.id)).view);
};

// POST /finance/loans/:id/disburse { disbursementMode, disbursementReference }: the approver confirms the money was given. Only from now on
// does it count as principal outstanding and earn interest.
exports.disburseLoan = async (req, res) => {
  const was = await loan404(req.params.id), settings = await S.financeSettings();
  if (!['draft', 'pending'].includes(was.status)) fail('This loan is not waiting to be given');
  const c = await client404(was.clientId);
  if (c.status !== 'active' || c.mergedInto) fail(`${c.name} is not an active borrower`);
  const d = checkDisburse(req, was, settings);
  const r = await FinLoan.updateOne({ id: was.id, status: was.status }, { $set: { status: 'active', disbursement: d } });
  if (!r.modifiedCount) fail('Someone else changed this loan just now. Open it again.', 409);
  res.locals.audit = { entityId: was.id, previous: { status: was.status }, next: { status: 'active', disbursement: d }, approval: { by: req.user.username, permission: 'financeapprove' } };
  res.json((await oneLoan(was.id)).view);
};

// POST /finance/loans/:id/cancel { reason }: a draft or one waiting for approval is cancelled (kept, never deleted).
exports.cancelLoan = async (req, res) => {
  const was = await loan404(req.params.id), reason = reasonOf(req.body) || fail('Give a reason (at least 5 letters)');
  if (!['draft', 'pending'].includes(was.status)) fail('Only a draft or one waiting for approval can be cancelled. If the money was given by mistake, reverse the disbursement.');
  if (!has(req, 'financeapprove') && was.createdBy !== req.user.username) fail('Only an approver can cancel someone else’s loan', 403);
  await FinLoan.updateOne({ id: was.id }, { $set: { status: 'cancelled', cancelReason: reason, cancelledBy: req.user.username } });
  res.locals.audit = { entityId: was.id, previous: { status: was.status }, next: { status: 'cancelled' }, reason };
  res.json((await oneLoan(was.id)).view);
};

// POST /finance/loans/:id/reverse-disbursement { reason }: the money was recorded as given by mistake. Only while no payment stands. The interest
// charged on it is reversed with it; everything stays on record.
exports.reverseDisbursement = async (req, res) => {
  const reason = reasonOf(req.body) || fail('Give a reason (at least 5 letters)');
  const out = await S.withLock(String(req.params.id), async loan => {
    if (loan.status !== 'active') fail('Only a running loan’s disbursement can be reversed');
    if (await FinPayment.exists({ loanId: loan.id, status: 'posted', kind: { $in: ['receipt', 'refund'] } })) fail('Payments stand on this loan. Reverse them first.');
    const t = today(), set = { $set: { status: 'reversed', reversedDate: t, reverseReason: reason, reversedBy: req.user.username } };
    await FinAccrual.updateMany({ loanId: loan.id, status: 'posted' }, set);
    await FinAdjustment.updateMany({ loanId: loan.id, status: 'posted' }, set);
    await FinPayment.updateMany({ loanId: loan.id, status: 'posted' }, set);
    await FinLoan.updateOne({ id: loan.id }, { $set: { status: 'cancelled', cancelReason: reason, cancelledBy: req.user.username, 'disbursement.reversedDate': t, 'disbursement.reverseReason': reason, 'disbursement.reversedBy': req.user.username } });
    return loan;
  });
  res.locals.audit = { entityId: out.id, previous: { status: 'active' }, next: { status: 'cancelled' }, reason };
  res.json((await oneLoan(out.id)).view);
};

// POST /finance/loans/:id/terms { ratePct?, ratePeriod?, graceDays?, maturityDate?, remarks?, security?, reason }: after the money is given. A new rate counts from
// the next interest period that has not started (never backwards); every change is kept with who, when and why.
exports.changeTerms = async (req, res) => {
  const reason = reasonOf(req.body) || fail('Give a reason for the change (at least 5 letters)'), b = req.body;
  const out = await S.withLock(String(req.params.id), async loan => {
    if (loan.status !== 'active') fail('Terms can be changed here only while the loan is running');
    const t = today(), terms = S.termsOf(loan), set = {}, changes = [];
    if (b.ratePct !== undefined && b.ratePct !== '') {
      let bp; try { bp = toPaise(b.ratePct); } catch (e) { fail('Enter the interest rate as a percentage (at most 2 decimals)'); }
      if (bp < 0 || bp > 10000) fail('The interest rate must be between 0% and 100%');
      const period = b.ratePeriod || I.rateFor(terms, 1).ratePeriod;
      if (!I.RATE_PERIODS.includes(period)) fail('Choose a rate per month, year or day');
      if (period === 'day' && loan.method !== 'daily') fail('A daily rate works only with the daily interest method');
      const k = I.periodAt(terms, t), p = k ? I.periodOf(terms, k) : null;
      const lastPosted = (await FinAccrual.find({ loanId: loan.id, status: 'posted' }).select('periodNo').lean()).reduce((m, a) => Math.max(m, a.periodNo), 0);
      const fromPeriod = Math.max(lastPosted + 1, !k ? 1 : p.from === t ? k : k + 1);
      const cur = I.rateFor(terms, fromPeriod);
      if (cur.rateBp !== bp || cur.ratePeriod !== period) {
        set.rates = [...loan.rates.filter(r => r.fromPeriod < fromPeriod), { fromPeriod, rateBp: bp, ratePeriod: period }];
        changes.push({ field: 'rate', from: `${I.pctText(cur.rateBp)} a ${cur.ratePeriod}`, to: `${I.pctText(bp)} a ${period} from period ${fromPeriod} (${I.periodOf(terms, fromPeriod).showFrom})` });
      }
    }
    if (b.graceDays !== undefined && b.graceDays !== '') {
      const g = Number(b.graceDays);
      if (!Number.isInteger(g) || g < 0 || g > 365) fail('Grace days are 0 to 365');
      if (g !== loan.graceDays) { set.graceDays = g; changes.push({ field: 'graceDays', from: String(loan.graceDays), to: String(g) }); }
    }
    if (b.maturityDate !== undefined && b.maturityDate !== loan.maturityDate) {
      const m = text(b.maturityDate, 10);
      if (m && (!I.isDate(m) || m < t || m <= loan.interestStartDate)) fail('The new maturity date must be today or later');
      set.maturityDate = m; changes.push({ field: 'maturityDate', from: loan.maturityDate || 'none', to: m || 'none' });
    }
    if (b.remarks !== undefined && text(b.remarks, 300) !== loan.remarks) { set.remarks = text(b.remarks, 300); changes.push({ field: 'remarks', from: loan.remarks, to: set.remarks }); }
    if (b.security !== undefined && text(b.security, 200) !== (loan.security || '')) { set.security = text(b.security, 200); changes.push({ field: 'security', from: loan.security || '', to: set.security }); }
    if (!changes.length) fail('Nothing was changed');
    await FinLoan.updateOne({ id: loan.id }, { $set: set, $push: { termHistory: { at: stamp(), by: req.user.username, reason, changes } } });
    return { loan, changes };
  });
  res.locals.audit = { entityId: out.loan.id, previous: Object.fromEntries(out.changes.map(c => [c.field, c.from])), next: Object.fromEntries(out.changes.map(c => [c.field, c.to])), reason, approval: { by: req.user.username, permission: 'financeapprove' } };
  res.json((await oneLoan(out.loan.id)).view);
};

// GET /finance/loans/:id/ledger
exports.loanLedger = async (req, res) => {
  const { loan, records, view } = await oneLoan(req.params.id);
  res.json({ loan: view, rows: B.ledgerRows(loan, records) });
};

// ---------------- Collections

// The payment form's choices → what allocate() reads.
function paymentPlan(b) {
  const type = ['auto', 'interest', 'principal', 'manual', 'settlement'].includes(b.type) ? b.type : 'auto';
  const part = k => { if (b[k] == null || b[k] === '') return 0; try { const p = toPaise(b[k]); if (p < 0) throw new Error(); return p; } catch (e) { return fail(`Enter the ${k} part as an amount of money`); } };
  return { type, manual: type === 'manual' ? { principalPaise: part('principal'), interestPaise: part('interest'), chargesPaise: part('charges') } : {} };
}
// tdsPaise: tax the borrower cut from the interest. It clears interest before the money received is shared out.
const cutFrom = (x, tdsPaise) => ({ ...x, interestPaise: x.interestPaise - tdsPaise, payoffPaise: x.payoffPaise - tdsPaise });
function readTds(b) {
  if (b.tds == null || String(b.tds).trim() === '' || Number(b.tds) === 0) return 0;
  return amountOf(b.tds, 'the TDS the borrower cut');
}
function checkTds(tdsPaise, owedPaise, interestPaise) {
  if (!tdsPaise) return;
  if (tdsPaise > owedPaise) fail(owedPaise > 0 ? `The TDS cannot be more than the interest owed (${formatINR(owedPaise)})` : 'No interest is owed on this loan now, so there is nothing TDS can be cut from');
  if (tdsPaise > interestPaise) fail('Enter TDS only with the interest it was cut from: this payment has less interest than TDS');
}
// A full settlement's own choices: { rebate?, minDays? }. The minimum interest days come from the settings. Letting interest off, or charging other days than
// the settings say, needs an approver, as a waiver does.
function closingTerms(req, settings, plan) {
  if (plan.type !== 'settlement') return {};
  const b = req.body, minDays = b.minDays == null || b.minDays === '' ? settings.minInterestDays : Number(b.minDays);
  if (!Number.isInteger(minDays) || minDays < 0 || minDays > I.CYCLE_DAYS) fail(`Minimum interest days are 0 to ${I.CYCLE_DAYS}`);
  let rebatePaise = 0;
  if (b.rebate != null && String(b.rebate).trim() !== '') { try { rebatePaise = toPaise(b.rebate); } catch (e) { rebatePaise = -1; } if (rebatePaise < 0) fail('Enter the rebate as an amount of money'); }
  if ((rebatePaise > 0 || minDays !== settings.minInterestDays) && !has(req, 'financeapprove')) fail('A rebate, or other minimum days than the settings, needs an approver (Finance: approve)', 403);
  return { minDays, rebatePaise };
}
// What the closing receipt shows: kept with the payment, so it never changes with the settings.
const closingOf = (q, tdsPaise) => ({ foreclosed: q.foreclosed, principalPaise: q.principalPaise, interestPaise: q.interestPaise + tdsPaise, priorInterestPaise: q.priorInterestPaise, currentInterestPaise: q.earlyInterestPaise,
  rebatePaise: q.rebatePaise, chargesPaise: q.chargesPaise, advancePaise: q.advancePaise, formula: q.early ? q.early.formula : '', ...(q.cycle || {}) });
function shareOut(loan, records, settings, amountPaise, plan, date, t, tdsPaise = 0, closing = {}) {
  if (plan.type === 'settlement') {
    let q = S.settlementQuote(loan, records, date, t, closing);
    if (q.error) fail(q.error);
    checkTds(tdsPaise, q.interestPaise, q.interestPaise - tdsPaise);
    q = cutFrom(q, tdsPaise);
    if (q.payoffPaise <= 0) fail(q.advancePaise > 0 ? `Nothing is due; the borrower holds an advance of ${formatINR(q.advancePaise)}. Refund it, then close the loan.` : 'Nothing is due on this loan');
    if (amountPaise !== q.payoffPaise) fail(`The full settlement on ${date} is ${formatINR(q.payoffPaise)}`, 400, { code: 'settlement_amount', payoffPaise: q.payoffPaise });
    // The advance pays charges, interest and then principal; the money received pays the rest.
    let adv = q.advancePaise;
    const fromAdv = { charges: 0, interest: 0, principal: 0 };
    for (const k of ['interest', 'charges', 'principal']) { const use = Math.min(adv, q[k + 'Paise']); fromAdv[k] = use; adv -= use; }
    return { quote: q, fromAdv, allocation: { principalPaise: q.principalPaise - fromAdv.principal, interestPaise: q.interestPaise - fromAdv.interest, chargesPaise: q.chargesPaise - fromAdv.charges, advancePaise: 0, errors: [] } };
  }
  const was = B.balances(loan, records), opts = { type: plan.type, order: settings.allocationOrder, advanceTreatment: settings.advanceTreatment };
  // Principal returned on an earlier date lowers interest charged since, so the interest owed depends on the principal and, for an automatic split, the other way
  // round: worked out again until the two agree (the loan's interest is a small part of the principal, so this settles at once).
  let owed = was, a = null, effect = null, bal = null;
  for (let i = 0; i < 12; i++) {
    bal = { ...owed, interestPendingPaise: owed.interestPendingPaise - tdsPaise };
    // Interest typed by hand that is no longer owed once the principal counts from its date stays with the borrower as an advance.
    const manual = owed.interestPendingPaise < was.interestPendingPaise ? { ...plan.manual, interestPaise: Math.min(plan.manual.interestPaise || 0, Math.max(0, bal.interestPendingPaise)) } : plan.manual;
    a = B.allocate(bal, amountPaise, { ...opts, manual });
    effect = S.returnEffect(loan, records, Math.min(a.principalPaise, was.principalOutPaise), date, t);
    const next = was.interestPendingPaise + effect.recalcPaise;
    if (next === owed.interestPendingPaise) break;
    owed = { ...owed, interestPendingPaise: next };
  }
  if (tdsPaise > owed.interestPendingPaise) checkTds(tdsPaise, owed.interestPendingPaise, tdsPaise);
  if (a.errors.length) fail(a.errors[0], 400, { errors: a.errors });
  checkTds(tdsPaise, owed.interestPendingPaise, a.interestPaise);
  return { allocation: a, bal, effect, owedPaise: owed.interestPendingPaise };
}
const after = (bal, a) => ({ principalOutPaise: bal.principalOutPaise - a.principalPaise, interestPendingPaise: bal.interestPendingPaise - a.interestPaise,
  chargesPendingPaise: bal.chargesPendingPaise - a.chargesPaise, advancePaise: bal.advancePaise + a.advancePaise,
  totalPendingPaise: Math.max(0, bal.principalOutPaise - a.principalPaise + bal.interestPendingPaise - a.interestPaise + bal.chargesPendingPaise - a.chargesPaise - bal.advancePaise - a.advancePaise) });

// POST /finance/loans/:id/allocate { amount, type, principal?, interest?, charges?, date? }: how a payment would be shared out, before it is saved.
exports.allocatePreview = async (req, res) => {
  const { t, loan, records, settings, view } = await oneLoan(req.params.id);
  if (loan.status !== 'active') fail('Payments are taken only on a running loan');
  const date = text(req.body.date, 10) || t, plan = paymentPlan(req.body);
  if (!I.isDate(date) || (date > t && plan.type !== 'settlement')) fail('Choose a payment date up to today');
  if (date > I.addDays(t, 366)) fail('Choose a closing date within a year');
  const tds = readTds(req.body), closing = closingTerms(req, settings, plan), quote = cutFrom(S.settlementQuote(loan, records, date, t, closing), tds);
  if (plan.type === 'settlement' && (req.body.amount == null || req.body.amount === '')) {
    if (!quote.error) checkTds(tds, quote.interestPaise + tds, quote.interestPaise);
    return res.json({ loan: view, settlement: quote });
  }
  const amount = amountOf(req.body.amount, 'the amount received');
  const r = shareOut(loan, records, settings, amount, plan, date, t, tds, closing);
  const b0 = B.balances(loan, records), bal = r.bal || { ...b0, interestPendingPaise: b0.interestPendingPaise - tds }, e = r.effect;
  // returned: what the principal does to the interest from its date on, and the interest to fill in with it (what is owed, or else the next due date's less what is paid ahead).
  const returned = e && { ...e, owedPaise: r.owedPaise, fillPaise: r.owedPaise > 0 ? r.owedPaise : Math.max(0, (e.next ? e.next.estimatePaise : 0) + r.owedPaise - b0.advancePaise) };
  const a = r.allocation, left = r.quote ? { principalOutPaise: 0, interestPendingPaise: 0, chargesPendingPaise: 0, advancePaise: 0, totalPendingPaise: 0 } : after(bal, a);   // a settlement leaves nothing
  res.json({ loan: view, amountPaise: amount, tdsPaise: tds, allocation: { ...a, fromAdvance: r.fromAdv || null }, before: bal, after: { ...left, monthlyInterestPaise: S.monthlyInterest(loan, records.payments, t, a.principalPaise) }, returned, settlement: quote });
};

// ---- A past date. The Owner saves it at once (and so do the older roles, as before); the Manager too on a day the Owner opened. Otherwise a Manager's or Cashier's receipt or
// Not paid remark waits in Approvals (Past dates) as typed, and is made when the Owner approves it. Answers true when it was sent there.
async function sentToOwner(req, res, { action, loan, date, previous, next, who }) {
  if (await dateAllowed(req.user, 'finance', date)) return false;
  const u = req.user, b = req.body, reason = text(b.pastReason, 200), { pastReason, ...body } = b;
  if (!canSend(u, 'finance')) await assertDate(u, 'finance', date, 'Receipts');
  if (reason.length < 3) fail(`${date.split('-').reverse().join('-')} is a past date, so the Owner must approve this entry. Give a reason and send it.`, 403, { code: 'ask_owner', date });
  // The same press twice asks once.
  const same = body.requestId ? { 'change.body.requestId': String(body.requestId) } : { 'change.body.note': String(body.note || '') };
  if (!(await DateUnlock.exists({ business: 'finance', date, requestedBy: u.username, status: 'pending', 'change.action': action, 'change.id': loan.id, ...same }))) {
    const c = await FinClient.findOne({ id: loan.clientId }).select('name').lean();
    const x = await DateUnlock.create({ business: 'finance', date, reason, requestedBy: u.username, requestedName: u.name || u.username, requestedOn: today(),
      change: { action, id: loan.id, ref: loan.loanNo, name: c ? c.name : '', previous, next, body, who } });
    res.locals.audit = { as: 'POST /date-unlocks', entityId: x.id, reason, previous, next };
  }
  res.status(202).json({ asked: true, date });
  return true;
}
// Who an entry is recorded under. asked: it was approved later, and stays the work of the one who asked.
const byOf = (req, asked) => (asked ? { by: asked.username, byId: asked.id || '', byName: asked.name || '', approvedBy: req.user.username } : { by: req.user.username });

// A receipt's request, read and checked against the loan: everything but the writing. loan, records: with the interest posted up to today.
function readReceipt(req, settings) {
  const b = req.body, t = today(), meta = readPaymentMeta(b, t), plan = paymentPlan(b);
  if (meta.errors.length) fail(meta.errors[0]);
  return { t, meta: meta.value, amount: amountOf(b.amount, 'the amount received'), plan, tds: readTds(b), closing: closingTerms(req, settings, plan) };
}
function checkReceipt(q, loan, records, settings) {
  if (loan.status !== 'active') fail(loan.status === 'closed' ? 'This loan is closed' : 'Payments are taken only after the money is given');
  if (q.meta.date < loan.disbursement.date) fail(`The amount was given on ${loan.disbursement.date}; a payment cannot be earlier`);
  return shareOut(loan, records, settings, q.amount, q.plan, q.meta.date, q.t, q.tds, q.closing);
}
const partsOf = (q, a) => ({ amountPaise: q.amount, interestPaise: a.interestPaise, principalPaise: a.principalPaise, chargesPaise: a.chargesPaise, advancePaise: a.advancePaise, tdsPaise: q.tds });

// Writes the receipt and everything that comes with it. asked, expect: an entry the Owner has just approved, and how it was shared out when it was asked.
async function writeReceipt(req, q, settings, who, { asked = null, expect = null } = {}) {
  const { t, meta, plan, tds, amount } = q, requestId = text(req.body.requestId, 64), mark = byOf(req, asked), by = mark.by;
  return S.withLock(String(req.params.id), async loan => {
    if (requestId && await FinPayment.exists({ requestId })) throw Object.assign(new Error('Recorded already'), { code: 11000 });   // the same submission, a moment before: nothing is written twice
    if (loan.status === 'active') await S.syncLocked(loan, t);
    const records = await S.recordsOf(loan.id), r = checkReceipt(q, loan, records, settings), a = r.allocation, links = [];
    if (expect && Object.entries(partsOf(q, a)).some(([k, v]) => v !== expect[k])) fail('This loan changed after the request was sent, so the money would be shared out another way. Reject it, and ask for the entry again', 409);
    if (r.quote) {
      if (r.quote.early && r.quote.earlyInterestPaise > 0)
        links.push((await FinAccrual.create(S.accrualDoc(loan, r.quote.early, { date: meta.date, early: true, ...(loan.method === 'cycle30' ? { to: meta.date } : {}) }))).id);
      if (r.quote.rebatePaise > 0)
        links.push((await FinAdjustment.create({ loanId: loan.id, clientId: loan.clientId, kind: 'waiver_interest', date: meta.date, interestPaise: -r.quote.rebatePaise, reason: 'Rebate at early closing', by })).id);
      const used = r.fromAdv.interest + r.fromAdv.charges + r.fromAdv.principal;
      if (used > 0) links.push((await FinPayment.create({ loanId: loan.id, clientId: loan.clientId, kind: 'advance_applied', date: meta.date, amountPaise: 0, interestPaise: r.fromAdv.interest,
        chargesPaise: r.fromAdv.charges, principalPaise: r.fromAdv.principal, advancePaise: -used, ...mark, remarks: 'Advance used at full settlement' })).id);
    }
    if (tds) links.push((await FinPayment.create({ loanId: loan.id, clientId: loan.clientId, kind: 'tds', date: meta.date, amountPaise: 0, interestPaise: tds, ...mark, remarks: 'TDS cut by the borrower' })).id);
    const sameDay = !r.quote && a.principalPaise > 0 && a.principalPaise < r.bal.principalOutPaise;   // all of it back: that day still counts, as in a closing
    const p = await FinPayment.create({ loanId: loan.id, clientId: loan.clientId, kind: 'receipt', receiptNo: await S.nextNo('finReceiptSeq', settings.receiptPrefix), date: meta.date,
      amountPaise: amount, principalPaise: a.principalPaise, interestPaise: a.interestPaise, chargesPaise: a.chargesPaise, advancePaise: a.advancePaise, tdsPaise: tds, sameDay,
      paymentType: plan.type, settlement: !!r.quote, links, ...(r.quote ? { closing: closingOf(r.quote, tds) } : {}), mode: meta.mode, reference: meta.reference, remarks: meta.remarks, requestId, ...who, ...mark });
    if (r.quote) await FinLoan.updateOne({ id: loan.id }, { $set: { status: 'closed', closedDate: meta.date, closedBy: by, closeKind: r.quote.foreclosed ? 'foreclosed' : '', closeNote: `Full settlement, receipt ${p.receiptNo}` } });
    else await S.syncLocked(await loan404(loan.id), t);   // a backdated repayment: periods already charged are worked out again
    return p.toObject();
  });
}
const receiptAudit = p => ({ entityId: p.id, next: { receiptNo: p.receiptNo, loanId: p.loanId, date: p.date, collectedBy: p.collectedBy, amountPaise: p.amountPaise, principalPaise: p.principalPaise, interestPaise: p.interestPaise,
  chargesPaise: p.chargesPaise, advancePaise: p.advancePaise, tdsPaise: p.tdsPaise, mode: p.mode, settlement: p.settlement, ...(p.closing && p.closing.rebatePaise ? { rebatePaise: p.closing.rebatePaise } : {}) } });

// POST /finance/loans/:id/payments { amount, type, principal?, interest?, charges?, date, mode, reference, remarks, requestId, collectedBy?, saveCollector?, pastReason? }
// date: the day the money was collected. 202 { asked: true }: a past date, sent to the Owner.
exports.recordPayment = async (req, res) => {
  const requestId = text(req.body.requestId, 64), again = async () => { const seen = requestId && await FinPayment.findOne({ requestId }).lean(); if (!seen) return false; res.json({ duplicate: true, payment: strip(seen), loan: (await oneLoan(seen.loanId)).view }); return true; };
  if (await again()) return;
  const settings = await S.financeSettings(), q = readReceipt(req, settings), who = await collectionPerson(req);
  if (!(await dateAllowed(req.user, 'finance', q.meta.date))) {
    const { loan, records } = await oneLoan(req.params.id), r = checkReceipt(q, loan, records, settings), b0 = B.balances(loan, records), left = r.quote ? { principalOutPaise: 0, interestPendingPaise: 0 } : after(r.bal, r.allocation);
    const sent = await sentToOwner(req, res, { action: 'finance_receipt', loan, date: q.meta.date, who, previous: { principalOutPaise: b0.principalOutPaise, interestPendingPaise: b0.interestPendingPaise },
      next: { date: q.meta.date, ...partsOf(q, r.allocation), mode: q.meta.mode, reference: q.meta.reference, settlement: !!r.quote, collectedBy: who.collectedBy, principalOutPaise: left.principalOutPaise, interestPendingPaise: left.interestPendingPaise } });
    if (sent) return;
  }
  let saved;
  try { saved = await writeReceipt(req, q, settings, who); }
  catch (e) { if (e.code === 11000 && await again()) return; throw e; }
  await rememberPerson(req, who);
  res.locals.audit = receiptAudit(saved);
  res.status(201).json({ payment: strip(saved), loan: (await oneLoan(saved.loanId)).view });
};

// The Owner approved a receipt or remark of a past date (controllers/dateUnlockController.js): made now, from what was typed. Answers what the activity log keeps.
exports.applyChange = async (c, askedBy, req) => {
  const rq = { params: { id: c.id }, body: c.body, user: req.user }, approval = { by: req.user.username, requestedBy: askedBy.username };
  let out;
  if (c.action === 'finance_remark') out = { as: 'POST /finance/loans/:id/followups', ...remarkAudit(await writeRemark(rq, await loan404(c.id), c.who, askedBy)) };
  else {
    const settings = await S.financeSettings();
    try { out = { as: 'POST /finance/loans/:id/payments', previous: c.previous, ...receiptAudit(await writeReceipt(rq, readReceipt(rq, settings), settings, c.who, { asked: askedBy, expect: c.next })) }; }
    catch (e) { if (e.code === 11000) fail('This receipt is already recorded. Reject this request.', 409); throw e; }
  }
  await rememberPerson(rq, c.who);
  return { ...out, approval };
};

// POST /finance/payments/:id/reverse { reason }: a wrong payment stays on record, marked reversed with who, when and why, and stops counting.
// A full settlement reopens the finance transaction. An advance it left that has since been used for interest is un-used with it.
exports.reversePayment = async (req, res) => {
  const reason = reasonOf(req.body) || fail('Give a reason (at least 5 letters)');
  const p0 = (await FinPayment.findOne({ id: String(req.params.id) }).lean()) || fail('No such payment', 404);
  if (!['receipt', 'refund'].includes(p0.kind)) fail('This entry is made by the system; reverse the payment it came from');
  const t = today(), by = req.user.username, set = { status: 'reversed', reversedDate: t, reverseReason: reason, reversedBy: by };
  const out = await S.withLock(p0.loanId, async loan => {
    const r = await FinPayment.updateOne({ id: p0.id, status: 'posted' }, { $set: set });
    if (!r.modifiedCount) fail('This payment is already reversed');
    if (p0.links && p0.links.length) {
      await FinAccrual.updateMany({ id: { $in: p0.links }, status: 'posted' }, { $set: set });
      await FinPayment.updateMany({ id: { $in: p0.links }, status: 'posted' }, { $set: set });
      await FinAdjustment.updateMany({ id: { $in: p0.links }, status: 'posted' }, { $set: set });
    }
    const reopened = loan.status === 'closed';
    if (reopened) await FinLoan.updateOne({ id: loan.id }, { $set: { status: 'active', closedDate: '', closedBy: '', closeKind: '', closeNote: `Reopened: receipt ${p0.receiptNo} reversed` } });
    // An advance cannot go below nothing: un-use the latest advance entries until it is back to zero or more.
    let recs = await S.recordsOf(loan.id), adv = B.balances(loan, recs).advancePaise;
    const undone = [];
    for (const u of recs.payments.filter(x => x.kind === 'advance_applied' && x.status === 'posted').reverse()) {
      if (adv >= 0) break;
      await FinPayment.updateOne({ id: u.id }, { $set: { ...set, reverseReason: `Receipt ${p0.receiptNo} reversed: ${reason}` } });
      adv += -u.advancePaise; undone.push(u.id);
    }
    await S.syncLocked(await loan404(loan.id), t);
    return { reopened, undone };
  });
  res.locals.audit = { entityId: p0.id, previous: { status: 'posted', receiptNo: p0.receiptNo, amountPaise: p0.amountPaise }, next: { status: 'reversed', ...out }, reason };
  res.json({ ok: true, ...out, loan: (await oneLoan(p0.loanId)).view });
};

// GET /finance/payments/:id/receipt: the receipt, with the balances right after it.
exports.receipt = async (req, res) => {
  const p = (await FinPayment.findOne({ id: String(req.params.id) }).lean()) || fail('No such payment', 404);
  const loan = await loan404(p.loanId), client = await FinClient.findOne({ id: p.clientId }).lean(), records = await S.recordsOf(loan.id);
  const rows = B.ledgerRows(loan, records), row = rows.find(x => x.kind === 'payment' && x.ref === p.receiptNo && x.date === p.date) || rows[rows.length - 1];
  const s = await Setting.findOne().select('business').lean();
  res.json({ business: s ? s.business : '', payment: strip(p), client: clientShort(client), loan: { id: loan.id, loanNo: loan.loanNo, principalPaise: loan.principalPaise, method: loan.method, rate: I.rateFor(S.termsOf(loan), 1) },
    after: row ? { principalOutPaise: row.principalOutPaise, interestOutPaise: row.interestOutPaise, chargesOutPaise: row.chargesOutPaise, advanceBalPaise: row.advanceBalPaise, totalPendingPaise: row.totalPendingPaise } : null,
    current: B.balances(loan, records) });
};

// GET /finance/payments?from=&to=&clientId=&loanId=&mode=&status=
exports.listPayments = async (req, res) => {
  const f = { kind: { $in: ['receipt', 'refund'] } }, q = req.query;
  if (q.from || q.to) f.date = { ...(q.from ? { $gte: String(q.from) } : {}), ...(q.to ? { $lte: String(q.to) } : {}) };
  for (const k of ['clientId', 'loanId', 'mode']) if (q[k]) f[k] = String(q[k]);
  if (q.status === 'posted' || q.status === 'reversed') f.status = q.status;
  const rows = await FinPayment.find(f).sort({ date: -1, seq: -1 }).limit(2000).lean();
  const clients = new Map((await FinClient.find({ id: { $in: [...new Set(rows.map(r => r.clientId))] } }).lean()).map(c => [c.id, c]));
  const loans = new Map((await FinLoan.find({ id: { $in: [...new Set(rows.map(r => r.loanId))] } }).select('id loanNo').lean()).map(l => [l.id, l]));
  res.json({ payments: rows.map(r => ({ ...strip(r), client: clientShort(clients.get(r.clientId)), loanNo: (loans.get(r.loanId) || {}).loanNo || '' })) });
};

// POST /finance/loans/:id/refund { amount, mode, date, reason }: an advance the client holds is paid back (approvers).
exports.refundAdvance = async (req, res) => {
  const t = today(), meta = readPaymentMeta(req.body, t), reason = reasonOf(req.body) || fail('Give a reason (at least 5 letters)');
  if (meta.errors.length) fail(meta.errors[0]);
  const amount = amountOf(req.body.amount, 'the refund'), settings = await S.financeSettings();
  const p = await S.withLock(String(req.params.id), async loan => {
    if (!['active', 'closed'].includes(loan.status)) fail('Nothing to refund on this loan');
    await S.syncLocked(loan, t);
    const b = B.balances(loan, await S.recordsOf(loan.id));
    if (amount > b.advancePaise) fail(`The borrower holds an advance of ${formatINR(b.advancePaise)}; a refund cannot be more`);
    return (await FinPayment.create({ loanId: loan.id, clientId: loan.clientId, kind: 'refund', receiptNo: await S.nextNo('finReceiptSeq', settings.receiptPrefix), date: meta.value.date,
      amountPaise: -amount, advancePaise: -amount, mode: meta.value.mode, reference: meta.value.reference, remarks: reason, by: req.user.username })).toObject();
  });
  res.locals.audit = { entityId: p.id, next: { receiptNo: p.receiptNo, refundPaise: amount }, reason };
  res.status(201).json({ payment: strip(p), loan: (await oneLoan(p.loanId)).view });
};

// POST /finance/loans/:id/close { note? }: a finance transaction with nothing left to pay (including the interest of the current period up to today).
exports.closeLoan = async (req, res) => {
  const t = today();
  const loan = await S.withLock(String(req.params.id), async l => {
    if (l.status !== 'active') fail('Only a running loan can be closed');
    await S.syncLocked(l, t);
    const q = S.settlementQuote(l, await S.recordsOf(l.id), t, t, { minDays: (await S.financeSettings()).minInterestDays });
    if (q.payoffPaise > 0) fail(`${formatINR(q.payoffPaise)} is still to be paid (principal ${formatINR(q.principalPaise)}, interest to date ${formatINR(q.interestPaise)}${q.chargesPaise ? `, charges ${formatINR(q.chargesPaise)}` : ''}). Record it as a full settlement in Collections.`, 400, { code: 'not_settled', payoffPaise: q.payoffPaise });
    if (q.advancePaise > 0) fail(`The borrower still holds an advance of ${formatINR(q.advancePaise)}. Refund it first.`);
    await FinLoan.updateOne({ id: l.id }, { $set: { status: 'closed', closedDate: t, closedBy: req.user.username, closeNote: text(req.body.note, 200) || 'Closed: nothing left to pay' } });
    return l;
  });
  res.locals.audit = { entityId: loan.id, previous: { status: 'active' }, next: { status: 'closed' }, approval: { by: req.user.username, permission: 'financeapprove' } };
  res.json((await oneLoan(loan.id)).view);
};

// ---------------- Adjustments: charges, waivers, corrections

// POST /finance/loans/:id/adjustments { kind: charge | waiver_interest | waiver_charge | interest_correction, amount, direction: add | reduce (corrections), reason }
exports.addAdjustment = async (req, res) => {
  const kind = req.body.kind, reason = reasonOf(req.body) || fail('Give a reason (at least 5 letters)');
  if (!['charge', 'waiver_interest', 'waiver_charge', 'interest_correction'].includes(kind)) fail('Choose what to record');
  const amount = amountOf(req.body.amount), settings = await S.financeSettings(), t = today();
  if (kind === 'charge' && !settings.chargesEnabled) fail('Charges are switched off in Finance settings. Switch them on only if the agreement and the law allow them.');
  const j = await S.withLock(String(req.params.id), async loan => {
    if (loan.status !== 'active') fail('Adjustments are made only on a running loan');
    await S.syncLocked(loan, t);
    const b = B.balances(loan, await S.recordsOf(loan.id));
    const doc = { loanId: loan.id, clientId: loan.clientId, kind, date: t, reason, by: req.user.username };
    if (kind === 'charge') doc.chargesPaise = amount;
    if (kind === 'waiver_charge') { if (amount > b.chargesPendingPaise) fail(`Only ${formatINR(b.chargesPendingPaise)} of charges is pending`); doc.chargesPaise = -amount; }
    if (kind === 'waiver_interest') { if (amount > b.interestPendingPaise) fail(`Only ${formatINR(b.interestPendingPaise)} of interest is pending`); doc.interestPaise = -amount; }
    if (kind === 'interest_correction') {
      const down = req.body.direction === 'reduce';
      if (down && amount > b.interestPendingPaise) fail(`Only ${formatINR(b.interestPendingPaise)} of interest is pending`);
      doc.interestPaise = down ? -amount : amount;
    }
    return (await FinAdjustment.create(doc)).toObject();
  });
  res.locals.audit = { entityId: j.id, next: { loanId: j.loanId, kind, interestPaise: j.interestPaise, chargesPaise: j.chargesPaise }, reason, approval: { by: req.user.username, permission: 'financeapprove' } };
  res.status(201).json({ adjustment: strip(j), loan: (await oneLoan(j.loanId)).view });
};

// POST /finance/adjustments/:id/reverse { reason }
exports.reverseAdjustment = async (req, res) => {
  const reason = reasonOf(req.body) || fail('Give a reason (at least 5 letters)');
  const j0 = (await FinAdjustment.findOne({ id: String(req.params.id) }).lean()) || fail('No such adjustment', 404);
  if (j0.kind === 'interest_recalc') fail('A recalculation is made by the system from the payments; reverse the payment instead');
  const t = today();
  await S.withLock(j0.loanId, async loan => {
    if (loan.status === 'closed') fail('This loan is closed. To undo a rebate given at closing, reverse the closing receipt');
    const recs = await S.recordsOf(loan.id), b = B.balances(loan, { ...recs, adjustments: recs.adjustments.filter(x => x.id !== j0.id) });
    if (b.interestPendingPaise < 0 || b.chargesPendingPaise < 0) fail('This has already been paid; it cannot be reversed');
    const r = await FinAdjustment.updateOne({ id: j0.id, status: 'posted' }, { $set: { status: 'reversed', reversedDate: t, reverseReason: reason, reversedBy: req.user.username } });
    if (!r.modifiedCount) fail('This adjustment is already reversed');
  });
  res.locals.audit = { entityId: j0.id, previous: { status: 'posted', kind: j0.kind, interestPaise: j0.interestPaise, chargesPaise: j0.chargesPaise }, next: { status: 'reversed' }, reason };
  res.json({ ok: true, loan: (await oneLoan(j0.loanId)).view });
};

// POST /finance/accruals/run { asOf? }: post the interest due on every running finance transaction up to a date (today by default). Safe to
// run any number of times: a period is charged once.
exports.runAccruals = async (req, res) => {
  const t = today(), asOf = text(req.body.asOf, 10) || t;
  if (!I.isDate(asOf) || asOf > t) fail('Choose a date up to today');
  const r = await S.syncAll(asOf);
  res.locals.audit = { next: { asOf, ...r } };
  res.json({ ok: true, asOf, ...r });
};

// ---------------- Dues, dashboard

const DUE_CATS = ['upcoming', 'due_today', 'overdue_interest', 'overdue_principal', 'maturing', 'closed'];
// GET /finance/dues: every running (and closed) finance transaction with what is due, sorted by how overdue it is.
exports.dues = async (req, res) => {
  const { views } = await portfolio({ status: { $in: ['active', 'closed'] } });
  const open = await FinFollowUp.find({ done: false }).sort({ remindOn: 1 }).lean();
  const nextFollow = new Map();
  for (const f of open) if (!nextFollow.has(f.loanId)) nextFollow.set(f.loanId, f);
  const rows = views.map(v => ({ loanId: v.id, loanNo: v.loanNo, client: v.client, status: v.displayStatus, categories: v.categories,
    dueDate: v.overdue.overdueSince || v.overdue.interestDueSince || (v.nextDue ? v.nextDue.dueDate : '') || v.maturityDate || '',
    nextDueDate: v.nextDue ? v.nextDue.dueDate : '', nextDuePaise: v.nextDue ? v.nextDue.estimatePaise : 0, maturityDate: v.maturityDate,
    interestPendingPaise: v.balances.interestPendingPaise, chargesPendingPaise: v.balances.chargesPendingPaise, principalOutPaise: v.balances.principalOutPaise,
    advancePaise: v.balances.advancePaise, totalPendingPaise: v.balances.totalPendingPaise, overduePaise: v.overdue.overduePaise, interestOverduePaise: v.overdue.interestOverduePaise,
    principalOverduePaise: v.overdue.principalOverduePaise, daysOverdue: v.overdue.daysOverdue, lastPaymentDate: v.balances.lastPaymentDate, closedDate: v.closedDate,
    followUp: nextFollow.has(v.id) ? { collectedBy: nextFollow.get(v.id).collectedBy || '', notPaid: !!nextFollow.get(v.id).notPaid, note: nextFollow.get(v.id).note, remindOn: nextFollow.get(v.id).remindOn, id: nextFollow.get(v.id).id } : null }))
    .sort((a, b) => b.daysOverdue - a.daysOverdue || b.overduePaise - a.overduePaise || (a.dueDate < b.dueDate ? -1 : 1));
  res.json({ today: today(), counts: Object.fromEntries(DUE_CATS.map(c => [c, rows.filter(r => r.categories.includes(c)).length])), rows });
};

// What each running loan's borrower has to pay now, as the Finance overview, its WhatsApp reminder and the Today page read it.
function homeRows(views, t) {
  return views.map(v => {
    const b = v.balances, od = v.overdue, ended = !!v.maturityDate && v.maturityDate <= t && b.principalOutPaise > 0;   // the end date has come: the principal is to be returned
    const duePaise = Math.max(0, b.interestPendingPaise + b.chargesPendingPaise + (ended ? b.principalOutPaise : 0) - b.advancePaise);
    const state = od.overduePaise > 0 ? 'overdue' : duePaise > 0 ? 'due' : 'on_track';
    const since = [od.interestDueSince, ended ? v.maturityDate : ''].filter(Boolean).sort()[0] || t;
    return { loanId: v.id, loanNo: v.loanNo, client: v.client, security: v.security || '', rate: v.rate, method: v.method, state, duePaise,
      dueDate: state === 'overdue' ? od.overdueSince : state === 'due' ? since : v.nextDue ? v.nextDue.dueDate : v.maturityDate || '', daysOverdue: od.daysOverdue,
      principalOutPaise: b.principalOutPaise, monthlyInterestPaise: v.monthlyInterestPaise, interestPendingPaise: b.interestPendingPaise, chargesPendingPaise: b.chargesPendingPaise, advancePaise: b.advancePaise,
      principalDuePaise: ended ? b.principalOutPaise : 0, maturityDate: v.maturityDate || '', nextDuePaise: v.nextDue ? v.nextDue.estimatePaise : 0,
      interestOverduePaise: od.interestOverduePaise + od.chargesOverduePaise, principalOverduePaise: od.principalOverduePaise };
  });
}
exports.homeRows = homeRows;
// GET /finance/home: the first Finance screen. Four figures as of today, and every running loan with what the borrower has to pay now, the most overdue first.
exports.home = async (req, res) => {
  const { t, views } = await portfolio({ status: 'active' });
  const [receipts, pending, drafts] = await Promise.all([FinPayment.find({ kind: 'receipt', status: 'posted', date: t }).select('amountPaise mode').lean(),
    FinLoan.countDocuments({ status: 'pending' }), FinLoan.countDocuments({ status: 'draft' })]);
  const rows = homeRows(views, t);
  const order = { overdue: 0, due: 1, on_track: 2 };
  rows.sort((a, b) => order[a.state] - order[b.state] || b.daysOverdue - a.daysOverdue || (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
  const sum = (list, k) => list.reduce((s, x) => s + x[k], 0), people = list => new Set(list.map(x => x.client ? x.client.id : x.loanId)).size, late = rows.filter(r => r.state === 'overdue');
  const got = modes => sum(receipts.filter(p => modes.includes(p.mode)), 'amountPaise'), all = sum(receipts, 'amountPaise'), cash = got(['cash']), bank = got(['bank', 'upi']);
  res.json({ today: t, rows, cards: { principalOutPaise: sum(rows, 'principalOutPaise'), borrowers: people(rows), loans: rows.length, monthlyInterestPaise: sum(rows, 'monthlyInterestPaise'),
    interestOverduePaise: sum(rows, 'interestOverduePaise'), principalOverduePaise: sum(rows, 'principalOverduePaise'), overdueBorrowers: people(late),
    collectedPaise: all, collectedCashPaise: cash, collectedBankPaise: bank, collectedOtherPaise: all - cash - bank, pendingApproval: pending, drafts } });
};

const monthOf = d => d.slice(0, 7);
function monthsBack(to, n) { const out = []; let y = Number(to.slice(0, 4)), m = Number(to.slice(5, 7)); for (let i = 0; i < n; i++) { out.unshift(`${y}-${String(m).padStart(2, '0')}`); m--; if (!m) { m = 12; y--; } } return out; }
// GET /finance/dashboard?from=&to=: money moved in the range (all time by default); balances as of today.
exports.dashboard = async (req, res) => {
  const { t, views, recs } = await portfolio({});
  const from = I.isDate(req.query.from) ? req.query.from : '', to = I.isDate(req.query.to) && req.query.to <= t ? req.query.to : t;
  const inRange = d => d && (!from || d >= from) && d <= to;
  let financed = 0, principalRec = 0, accrued = 0, interestCol = 0, todayCol = 0, monthCol = 0, rangeCol = 0;
  const months = monthsBack(to, 12), series = Object.fromEntries(months.map(m => [m, { month: m, collectedPaise: 0, interestCollectedPaise: 0, interestAccruedPaise: 0, disbursedPaise: 0 }]));
  for (const v of views) {
    const r = recs.get(v.id), on = B.disbursedOn(v);
    if (on) { if (inRange(on)) financed += v.principalPaise; if (series[monthOf(on)] && on <= to) series[monthOf(on)].disbursedPaise += v.principalPaise; }
    for (const a of r.accruals.filter(x => B.live(x, t))) { if (inRange(a.date)) accrued += a.amountPaise; if (series[monthOf(a.date)] && a.date <= to) series[monthOf(a.date)].interestAccruedPaise += a.amountPaise; }
    for (const j of r.adjustments.filter(x => B.live(x, t))) { if (inRange(j.date)) accrued += j.interestPaise; if (series[monthOf(j.date)] && j.date <= to) series[monthOf(j.date)].interestAccruedPaise += j.interestPaise; }
    for (const p of r.payments.filter(x => B.live(x, t))) {
      if (inRange(p.date)) { principalRec += p.principalPaise; interestCol += p.interestPaise; }
      if (p.kind === 'receipt') { if (p.date === t) todayCol += p.amountPaise; if (monthOf(p.date) === monthOf(t)) monthCol += p.amountPaise; if (inRange(p.date)) rangeCol += p.amountPaise; }
      const s = series[monthOf(p.date)];
      if (s && p.date <= to) { if (p.kind === 'receipt') s.collectedPaise += p.amountPaise; s.interestCollectedPaise += p.interestPaise; }
    }
  }
  const active = views.filter(v => v.status === 'active'), sumOf = (list, f) => list.reduce((s, v) => s + f(v), 0);
  const buckets = [['1–30 days', 1, 30], ['31–60 days', 31, 60], ['61–90 days', 61, 90], ['Over 90 days', 91, 1e9]].map(([label, lo, hi]) => {
    const list = active.filter(v => v.overdue.overduePaise > 0 && v.overdue.daysOverdue >= lo && v.overdue.daysOverdue <= hi);
    return { label, count: list.length, amountPaise: sumOf(list, v => v.overdue.overduePaise) };
  });
  res.json({ today: t, from, to,
    cards: { activeClients: await FinClient.countDocuments({ status: 'active', mergedInto: '' }), financedPaise: financed, principalOutPaise: sumOf(active, v => v.balances.principalOutPaise),
      principalRecoveredPaise: principalRec, interestAccruedPaise: accrued, interestCollectedPaise: interestCol, interestPendingPaise: sumOf(active, v => v.balances.interestPendingPaise),
      advancePaise: sumOf(active, v => v.balances.advancePaise), todayCollectionsPaise: todayCol, monthCollectionsPaise: monthCol, rangeCollectionsPaise: rangeCol,
      overduePaise: sumOf(active, v => v.overdue.overduePaise), activeLoans: active.length, overdueLoans: active.filter(v => v.overdue.overduePaise > 0).length,
      closedLoans: views.filter(v => v.status === 'closed').length, pendingApproval: views.filter(v => v.status === 'pending').length, drafts: views.filter(v => v.status === 'draft').length },
    trend: months.map(m => series[m]), overdueBuckets: buckets });
};

// ---------------- Follow-ups

exports.listFollowUps = async (req, res) => {
  const f = {};
  if (req.query.loanId) f.loanId = String(req.query.loanId);
  if (req.query.open === '1') f.done = false;
  res.json({ followUps: (await FinFollowUp.find(f).sort({ date: -1, _id: -1 }).limit(500).lean()).map(strip) });
};
// POST /finance/loans/:id/followups { note, date?, remindOn?, notPaid?, collectedBy?, saveCollector?, pastReason? }: notPaid marks a visit that brought no money; date is the day of the visit.
function readVisit(b, loan) {
  const date = text(b.date, 10) || today(), notPaid = b.notPaid === true;
  if (!I.isDate(date) || date > today()) fail('Choose a date up to today');
  if (notPaid && loan.status !== 'active') fail('This loan is not running');
  if (notPaid && date < loan.disbursement.date) fail(`The amount was given on ${loan.disbursement.date}; a visit cannot be earlier`);
  return { date, notPaid };
}
// A remark that waited for the Owner may ask to come again on a day now past: it is kept as it was written.
const writeRemark = async (req, loan, who, asked = null) => {
  const v = readVisit(req.body, loan), { note, remindOn } = asked ? { note: readRemark({ note: req.body.note }, I.isDate).note, remindOn: text(req.body.remindOn, 10) } : readRemark(req.body, I.isDate);
  return (await FinFollowUp.create({ loanId: loan.id, clientId: loan.clientId, ...v, note, remindOn, ...who, ...byOf(req, asked) })).toObject();
};
const remarkAudit = f => ({ entityId: f.id, next: { loanId: f.loanId, date: f.date, note: f.note, remindOn: f.remindOn, notPaid: f.notPaid, collectedBy: f.collectedBy } });
exports.addFollowUp = async (req, res) => {
  const loan = await loan404(req.params.id), { note, remindOn } = readRemark(req.body, I.isDate), { date, notPaid } = readVisit(req.body, loan), who = await collectionPerson(req);
  if (await sentToOwner(req, res, { action: 'finance_remark', loan, date, who, previous: {}, next: { date, note, remindOn, notPaid, collectedBy: who.collectedBy } })) return;
  const f = await writeRemark(req, loan, who);
  await rememberPerson(req, who);
  res.locals.audit = remarkAudit(f);
  res.status(201).json(strip(f));
};
exports.doneFollowUp = async (req, res) => {
  const r = await FinFollowUp.findOneAndUpdate({ id: String(req.params.id), done: false }, { $set: { done: true, doneBy: req.user.username, doneDate: today() } }, { new: true }).lean();
  if (!r) fail('No such open follow-up', 404);
  res.json(strip(r));
};

// ---------------- Expenses

exports.listExpenses = async (req, res) => {
  const f = {};
  if (req.query.from || req.query.to) f.date = { ...(req.query.from ? { $gte: String(req.query.from) } : {}), ...(req.query.to ? { $lte: String(req.query.to) } : {}) };
  res.json({ expenses: (await FinExpense.find(f).sort({ date: -1, _id: -1 }).limit(2000).lean()).map(strip) });
};
// POST /finance/expenses { date, category, amount, mode: cash | bank, payee?, note? }
exports.createExpense = async (req, res) => {
  const b = req.body, t = today(), date = text(b.date, 10) || t, category = text(b.category, 40);
  if (!I.isDate(date) || date > t) fail('Choose the date it was spent (not in the future)');
  if (category.length < 2) fail('Enter what it was for (rent, salary…)');
  const x = await FinExpense.create({ date, category, amountPaise: amountOf(b.amount), mode: b.mode === 'bank' ? 'bank' : 'cash', payee: text(b.payee), note: text(b.note, 200), by: req.user.username });
  res.locals.audit = { entityId: x.id, next: { date, category, amountPaise: x.amountPaise, mode: x.mode } };
  res.status(201).json(strip(x.toObject()));
};
exports.reverseExpense = async (req, res) => {
  const reason = reasonOf(req.body) || fail('Give a reason (at least 5 letters)');
  const r = await FinExpense.findOneAndUpdate({ id: String(req.params.id), status: 'posted' }, { $set: { status: 'reversed', reversedDate: today(), reverseReason: reason, reversedBy: req.user.username } }, { new: true }).lean();
  if (!r) fail('No such expense, or it is already reversed', 404);
  res.locals.audit = { entityId: r.id, previous: { status: 'posted', amountPaise: r.amountPaise }, next: { status: 'reversed' }, reason };
  res.json(strip(r));
};

// ---------------- Settings

exports.getSettings = async (req, res) => res.json({ settings: await S.financeSettings() });
// PUT /finance/settings: only the defaults for new finance transactions and the screens change; existing transactions keep their own terms.
exports.updateSettings = async (req, res) => {
  const cur = await S.financeSettings(), { value, errors } = readSettings(req.body, cur);
  if (errors.length) fail(errors[0], 400, { errors });
  const changed = Object.keys(value).filter(k => value[k] !== cur[k]);
  if (changed.length) {
    await Setting.updateOne({}, { $set: Object.fromEntries(changed.map(k => ['finance.' + k, value[k]])) });
    res.locals.audit = { previous: Object.fromEntries(changed.map(k => [k, cur[k]])), next: Object.fromEntries(changed.map(k => [k, value[k]])) };
  }
  res.json({ settings: settingsOf({ ...cur, ...value }) });
};

exports.portfolio = portfolio;
