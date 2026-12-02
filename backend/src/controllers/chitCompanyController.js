// Company auctions in the Chit menu (services/chitCompany.js has the rules and sums): the register and reports, one auction's history, its terms, closing an auction
// with nothing to recover, and the settlement entries (disbursements and recoveries, allocated to one or several auctions). Reading needs any auction permission;
// changing needs 'auction'. Every change is audited and nothing is deleted: entries are reversed with a reason, and terms keep their history.
const { ChitAuction, ChitCompanyEntry } = require('../models');
const C = require('../services/chitCompany');
const S = require('../services/chitCompanyStore');
const { today } = require('../utils/dates');
const { fail } = require('../utils/http');

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const filtersOf = q => ({ from: DATE.test(q.from || '') ? q.from : '', to: DATE.test(q.to || '') ? q.to : '', groupId: String(q.groupId || '').slice(0, 40),
  ref: String(q.ref || '').trim().slice(0, 40), status: Object.values(C.STATUS).includes(q.status) ? q.status : '', withReversed: q.withReversed === '1' });
const auction404 = async id => (await ChitAuction.findOne({ id: String(id || ''), companyWin: true }).lean()) || fail('No such company auction', 404);
const reasonOf = b => { const r = String((b || {}).reason || '').trim(); if (r.length < 5) fail('Give a reason of at least 5 characters'); return r.slice(0, 200); };

// GET /api/chit/company?from=&to=&groupId=&ref=&status=: the register, the ledger, month-wise cash flow, by group and the totals.
exports.report = async (req, res) => res.json(await S.report(filtersOf(req.query || {})));

// GET /api/chit/company/auctions/:aid: one company auction: where it stands, its interest period by period, every entry (reversed ones too) and the history of its terms.
exports.auction = async (req, res) => {
  const a = await auction404(req.params.aid);
  const [full] = await S.companyAuctions({ id: a.id });
  const entries = (await ChitCompanyEntry.find({ 'allocations.auctionId': a.id }).sort({ date: 1, createdAt: 1 }).lean()).map(S.entryRow);
  const state = (await S.statesFor([full], today()))[a.id];
  res.json({ auction: { id: a.id, ref: a.company.ref, groupId: a.groupId, groupName: full.groupName, groupNumber: full.groupNumber, month: a.month, date: a.date, type: a.type, winnerName: a.winnerName,
    valuePaise: full.valuePaise, auctionPaise: a.auctionPaise, commissionPaise: a.commissionPaise, dividendPaise: a.dividendPaise, netPayablePaise: a.netPayablePaise, status: a.status,
    terms: a.company.terms, closed: a.company.closed, history: a.company.history || [] }, state, entries: entries.map(e => ({ ...e, allocation: e.allocations.find(x => x.auctionId === a.id) })), today: today() });
};

// PUT /api/chit/company/auctions/:aid/terms { reference, interestMethod, ratePct, ratePeriod, interestFrom, interestTo, dueDate, notes, reason }
// The reason is needed once any entry stands, and the old terms are kept in the history.
exports.updateTerms = async (req, res) => {
  const a = await auction404(req.params.aid), b = req.body || {};
  if (a.status !== 'held') fail('This auction was reversed');
  const { value, errors } = C.readTerms(b);
  if (errors.length) fail(errors[0]);
  const used = await ChitCompanyEntry.exists({ 'allocations.auctionId': a.id, status: 'held' });
  const reason = String(b.reason || '').trim().slice(0, 200);
  if (used && reason.length < 5) fail('Entries have been made for this auction: give the reason for changing its terms (at least 5 letters)');
  const before = a.company.terms;
  const done = await ChitAuction.findOneAndUpdate({ id: a.id }, { $set: { 'company.terms': value }, $push: { 'company.history': { at: new Date(), by: req.user.username, what: 'terms changed', reason, before, after: value } } }, { new: true }).lean();
  res.locals.audit = { auctionId: a.id, ref: a.company.ref, before, after: value, reason };
  res.json({ ref: done.company.ref, terms: done.company.terms });
};

// POST /api/chit/company/auctions/:aid/close { reason }: nothing was lent out (the company kept the prize), so there is nothing to recover. Only with nothing lent.
exports.close = async (req, res) => {
  const a = await auction404(req.params.aid), reason = reasonOf(req.body);
  if (a.status !== 'held') fail('This auction was reversed');
  if (a.company.closed && a.company.closed.at) fail('This auction is already closed', 409);
  const [full] = await S.companyAuctions({ id: a.id }), s = (await S.statesFor([full], today()))[a.id];
  if (s.lentPaise > 0) fail('Money has been given out for this auction: it is settled by recovering it (or writing off with a reason), not by closing');
  await ChitAuction.updateOne({ id: a.id }, { $set: { 'company.closed': { at: today(), by: req.user.username, reason } }, $push: { 'company.history': { at: new Date(), by: req.user.username, what: 'closed', reason } } });
  res.locals.audit = { auctionId: a.id, ref: a.company.ref, reason };
  res.json({ ok: true });
};
// POST /api/chit/company/auctions/:aid/reopen { reason }
exports.reopen = async (req, res) => {
  const a = await auction404(req.params.aid), reason = reasonOf(req.body);
  if (!(a.company.closed && a.company.closed.at)) fail('This auction is not closed', 409);
  await ChitAuction.updateOne({ id: a.id }, { $set: { 'company.closed': { at: '', by: '', reason: '' } }, $push: { 'company.history': { at: new Date(), by: req.user.username, what: 'reopened', reason, before: a.company.closed } } });
  res.locals.audit = { auctionId: a.id, ref: a.company.ref, reason };
  res.json({ ok: true });
};

// POST /api/chit/company/entries/preview: the same body as an entry, nothing saved; or { amount, auctionIds, date } to split an amount received over several auctions
// (oldest first, interest due then principal) for the screen to fill in.
exports.preview = async (req, res) => {
  const b = req.body || {};
  if (Array.isArray(b.auctionIds) && b.amount !== undefined) {
    const list = (await S.companyAuctions({ id: { $in: b.auctionIds.map(String) }, status: 'held' })).sort((x, y) => x.date.localeCompare(y.date) || x.month - y.month);
    const asOf = DATE.test(b.date || '') && b.date <= today() ? b.date : today(), states = await S.statesFor(list, asOf);
    const r = C.readEntry({ kind: 'recovery', date: asOf, mode: 'cash', allocations: [{ auctionId: 'x', principal: b.amount }] }, today());
    if (r.errors.length) fail(r.errors[0]);
    const split = C.allocate(r.value.cashPaise, list.map(a => ({ auctionId: a.id, state: states[a.id] })));
    return res.json({ ...split, auctions: list.map(a => ({ id: a.id, ref: a.company.ref, groupName: a.groupName, outstandingPaise: states[a.id].outstandingPaise, interestDuePaise: states[a.id].interestDuePaise })) });
  }
  const { value, errors } = C.readEntry(b, today());
  if (errors.length) fail(errors[0]);
  res.json(await S.previewEntry(value));
};

// POST /api/chit/company/entries { kind, date, chitMonth?, mode, reference?, note?, supportingRef?, requestKey?, allocations: [...] }
exports.createEntry = async (req, res) => {
  const { value, errors } = C.readEntry(req.body, today());
  if (errors.length) fail(errors[0]);
  const e = await S.saveEntry(value, req.user.username);
  if (!e.repeated) res.locals.audit = { entryId: e.id, ref: e.ref, kind: e.kind, cashPaise: e.cashPaise, mode: e.mode, allocations: e.allocations.map(x => ({ ref: x.auctionRef, principalPaise: x.principalPaise, interestPaise: x.interestPaise, interestDeductionPaise: x.interestDeductionPaise, otherDeductionPaise: x.otherDeductionPaise, otherReason: x.otherReason })) };
  res.status(e.repeated ? 200 : 201).json(e);
};

// POST /api/chit/company/entries/:eid/reverse { reason }
exports.reverseEntry = async (req, res) => {
  const reason = reasonOf(req.body), e = await S.reverseEntry(req.params.eid, reason, req.user.username);
  res.locals.audit = { entryId: e.id, ref: e.ref, kind: e.kind, cashPaise: e.cashPaise, reason };
  res.json(e);
};
