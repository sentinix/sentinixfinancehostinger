// The Chit + Finance Ledger: a client's Chit account and Finance account read as one, everyone's dues over both, the profit and loss of both, and the TDS register.
// The figures are the Chit's and Finance's own (chitBookController, financeController): nothing is worked out a second way. A user sees only the business their role opens.
'use strict';
const { ChitMember, ChitGroup, ChitWallet, ChitBadDebt, ChitCompanyEntry, FinClient, FinExpense, Expense, CashTxn, Setting, LedgerLink, TdsEntry, TdsChallan, TdsDismissal, FinPayment, FinLoan, FinAccrual, ChitAuction, ChitPayment, InvestorPayment } = require('../models');
const chitBook = require('./chitBookController');
const { portfolio } = require('./financeController');
const companyStore = require('../services/chitCompanyStore');
const badDebt = require('../services/chitBadDebt');
const B = require('../services/financeBook');
const { guarantorOf } = require('../services/chitGuarantor');
const T = require('../services/tds');
const G = require('../services/tdsSuggest');
const { investorTxns } = require('../services/investorStore');
const { nameKey, people, financeFigures, chitRows, financeRows, inOrder, loanSchedule } = require('../services/clientLedger');
const { toPaise } = require('../services/money');
const { DATE } = require('../models/options');
const { today, isDate } = require('../utils/dates');
const { fail } = require('../utils/http');

const CHIT = ['auction', 'auctionread', 'auctioncollect', 'auctionpayout', 'chitcollect'], FIN = ['finance', 'financeview', 'financecollect', 'financeapprove', 'financereverse', 'financereports', 'financesettings'];
const has = (req, ...keys) => keys.some(k => req.user.permissions.includes(k));
// 'common' entries belong to both businesses: only a login with both sees them, and only one that may change both changes them.
const seesOf = req => ({ chit: has(req, ...CHIT), finance: has(req, ...FIN), common: has(req, ...CHIT) && has(req, ...FIN) });
const editsOf = req => { const chit = has(req, 'auction'), finance = has(req, 'finance', 'financeapprove'); return { chit, finance, common: chit && finance, link: chit && has(req, 'finance') }; };
const id = v => String(v == null ? '' : v).trim();

// Everyone the user may see, as people (services/clientLedger.people). A user of one business sees that business's records alone, with nothing about the other.
async function everyone(sees) {
  const [members, clients, links] = await Promise.all([sees.chit ? ChitMember.find().lean() : [], sees.finance ? FinClient.find().lean() : [], sees.chit && sees.finance ? LedgerLink.find().lean() : []]);
  return { list: people({ members, clients, links }), clients };
}
const who = (p, edits) => { const c = p.clients[0], pans = [...new Set([p.member, ...p.clients].filter(x => x && x.pan).map(x => x.pan))], full = edits.chit || edits.finance;
  return { key: p.key, memberId: p.member ? p.member.id : '', name: p.member ? p.member.name : c.name, phone: p.member ? p.member.phone : c.phone, how: p.how, check: p.check, pan: full ? pans[0] || '' : T.maskPan(pans[0]), panDiffers: pans.length > 1, tan: (p.clients.find(x => x.tan) || {}).tan || '',
    clients: p.clients.map(x => ({ id: x.id, clientNo: x.clientNo, name: x.name, phone: x.phone, shopNo: x.shopNo || '' })) }; };

// GET /client-ledger/clients: every client with a chit or a loan: billed, paid, overdue and outstanding of each business, and the winners who owe (red, with their guarantor).
exports.clients = async (req, res) => {
  const sees = seesOf(req), edits = editsOf(req), [{ list }, dues, fin, groups] = await Promise.all([everyone(sees), sees.chit ? chitBook.duesData() : null, sees.finance ? portfolio({}) : null, sees.chit ? ChitGroup.find().select('id valuePaise months guarantors').lean() : []]);
  const due = new Map((dues ? dues.rows : []).map(r => [r.memberId, r])), group = new Map(groups.map(g => [g.id, g])), views = new Map();
  for (const v of fin ? fin.views : []) views.set(v.clientId, [...(views.get(v.clientId) || []), v]);
  const rows = [];
  for (const p of list) {
    const d = p.member && due.get(p.member.id), vs = p.clients.flatMap(c => views.get(c.id) || []), f = financeFigures(vs);
    if (!(d && d.groups.length) && !f.loans) continue;
    rows.push({ ...who(p, edits),
      chit: d && d.groups.length ? { tickets: d.groups.length, valuePaise: d.groups.reduce((t, g) => t + ((group.get(g.id) || {}).valuePaise || 0), 0), billedPaise: d.grossDuePaise, paidPaise: d.paidPaise, overduePaise: d.shortPaise, advancePaise: d.aheadPaise, heldPaise: d.walletPaise,
        overdueMonths: d.overdueMonths, comingPaise: d.futureEstimatedPaise + d.auctionPendingEstimatedPaise,
        groups: d.groups.map(g => { const gu = guarantorOf(group.get(g.id) || {}, p.member.id); return { id: g.id, name: g.name, number: g.number, shortPaise: g.shortPaise, overdueMonths: g.overdueMonths, won: g.won.map(w => ({ month: w.month, toPayPaise: w.toPayPaise })), guarantor: g.won.length ? { name: gu.name, verified: gu.verified } : null,
          pending: g.pending.map(x => ({ month: x.month, date: x.date, pendingPaise: x.pendingPaise })) }; }) } : null,
      finance: f.loans ? { ...f, refs: vs.filter(v => ['active', 'closed'].includes(v.status)).map(v => ({ id: v.id, loanNo: v.loanNo, status: v.displayStatus, overduePaise: v.overdue.overduePaise, daysOverdue: v.overdue.daysOverdue, since: v.overdue.overdueSince || '', dueDate: v.nextDue ? v.nextDue.dueDate : '' })) } : null });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
  res.json({ today: today(), sees, edits, rows, duesTotalPaise: dues ? dues.totals.shortPaise : null });
};

async function personOf(sees, m, c) {
  const { list, clients } = await everyone(sees);
  const p = list.find(x => (m && x.member && x.member.id === m) || (c && x.clients.some(y => y.id === c))) || fail('No such client', 404);
  const ids = p.clients.map(x => x.id);
  return { p, clientIds: ids, mergedIds: clients.filter(x => ids.includes(x.mergedInto)).map(x => x.id) };
}

// GET /client-ledger/client?m=<Chit member id> or ?c=<Finance client id>: the whole client: each ticket (the member passbook), each loan with its schedule, the two ledgers in date
// order, old bad debt, the amount held, and the TDS entries that name them.
exports.client = async (req, res) => {
  const sees = seesOf(req), edits = editsOf(req), t = today(), { p, clientIds, mergedIds } = await personOf(sees, id(req.query.m), id(req.query.c)), m = p.member;
  const [book, wallets, debts, fin, tds] = await Promise.all([m ? chitBook.passbookOf(m) : null, m ? ChitWallet.find({ memberId: m.id, status: 'held' }).select('amountPaise').lean() : [], m ? ChitBadDebt.find({ memberId: m.id, status: 'open' }).lean() : [],
    clientIds.length ? portfolio({ clientId: { $in: clientIds } }) : null,
    TdsEntry.find({ status: 'posted', $or: [...(m ? [{ memberId: m.id }] : []), { clientId: { $in: [...clientIds, ...mergedIds] } }] }).sort({ date: 1, _id: 1 }).lean()]);
  const views = fin ? fin.views.filter(v => ['active', 'closed'].includes(v.status)) : [], groups = book ? book.groups : [];
  const coming = g => g.months.reduce((s, x) => s + (['auction_pending', 'not_due'].includes(x.state) && !x.spare ? Math.max(0, x.basePaise - x.paidPaise) : 0), 0);
  res.json({ today: t, sees, edits, person: who(p, edits),
    chit: m && groups.length ? { groups: groups.map(g => ({ ...g, comingPaise: coming(g) })), heldPaise: wallets.reduce((s, w) => s + w.amountPaise, 0), badDebtPaise: Math.max(0, badDebt.owedBy(debts, m.id)) } : null,
    finance: views.length ? { ...financeFigures(views), loanList: views.map(v => ({ id: v.id, loanNo: v.loanNo, principalPaise: v.principalPaise, dateGiven: v.disbursement.date || v.dateGiven, maturityDate: v.maturityDate, method: v.method, rate: v.rate, status: v.displayStatus,
      figures: financeFigures([v]), overdueSince: v.overdue.overdueSince || '', schedule: loanSchedule(v, fin.recs.get(v.id)) })) } : null,
    rows: inOrder([...chitRows(groups), ...(fin ? financeRows(views, fin.recs) : [])]),
    tds: tds.filter(e => has(req, 'tds') && sees[e.business]).map(e => T.shapeEntry(e, t)).map(e => (edits.chit || edits.finance ? e : { ...e, pan: T.maskPan(e.pan) })) });
};

// POST /client-ledger/links { clientId, memberId }: this Finance client is that Chit member; memberId '' : they are different people; memberId null: forget the answer.
exports.setLink = async (req, res) => {
  if (!editsOf(req).link) fail('Linking a client needs both the Chit and the Finance permission', 403);
  const b = req.body || {}, c = await FinClient.findOne({ id: id(b.clientId), mergedInto: '' }).lean() || fail('No such Finance client', 404), was = await LedgerLink.findOne({ finClientId: c.id }).lean();
  let m = null;
  if (b.memberId === null) await LedgerLink.deleteOne({ finClientId: c.id });
  else {
    if (id(b.memberId)) { m = await ChitMember.findOne({ id: id(b.memberId) }).lean(); if (!m || m.kind === 'seat' || m.isCompany) fail('No such Chit member', 404); }
    if (m && m.pan && c.pan && m.pan !== c.pan) fail('These two have different PANs, so they cannot be the same person. Correct the PAN first', 409);
    await LedgerLink.findOneAndUpdate({ finClientId: c.id }, { $set: { memberId: m ? m.id : '', by: req.user.username } }, { upsert: true });
  }
  res.locals.audit = { entityId: c.id, clientNo: c.clientNo, clientName: c.name, previous: { memberId: was ? was.memberId : null }, next: { memberId: m ? m.id : b.memberId === null ? null : '', memberName: m ? m.name : '' } };
  res.json({ ok: true });
};

// POST /client-ledger/pan { memberId?, clientId?, pan, tan? }: the PAN of a client, written on each record of theirs the user may change ('' clears it). tan: a Finance client's own
// TAN, when they cut TDS from the interest they pay; left out, it stays.
exports.setPan = async (req, res) => {
  const b = req.body || {}, edits = editsOf(req), pan = T.code(b.pan), tan = b.tan == null ? null : T.code(b.tan);
  if (tan && !T.TAN.test(tan)) fail('A TAN is 4 letters, 5 digits and 1 letter');
  if (pan && !T.PAN.test(pan)) fail('A PAN is 5 letters, 4 digits and 1 letter');
  const { p, clientIds } = await personOf(seesOf(req), id(b.memberId), id(b.clientId));
  const m = edits.chit ? p.member : null, ids = edits.finance ? clientIds : [];
  if (!m && !ids.length) fail('You do not have permission to change this client', 403);
  if (pan) {
    const other = (m && await ChitMember.findOne({ pan, id: { $ne: m.id } }).lean()) || (ids.length && await FinClient.findOne({ pan, mergedInto: '', id: { $nin: clientIds } }).lean());
    if (other && (nameKey(other.name) !== nameKey(who(p, edits).name))) fail(`This PAN is already on ${other.name}`, 409);
  }
  if (m) await ChitMember.updateOne({ id: m.id }, { $set: { pan } });
  if (ids.length) await FinClient.updateMany({ id: { $in: ids } }, { $set: { pan, ...(tan === null ? {} : { tan }) } });
  res.locals.audit = { entityId: m ? m.id : ids[0], name: who(p, edits).name, next: { pan: pan ? T.maskPan(pan) : '', ...(ids.length && tan !== null ? { tan } : {}) } };
  res.json({ ok: true });
};

const range = req => { const from = id(req.query.from), to = id(req.query.to); if (!isDate(from) || !isDate(to)) fail('Choose valid from and to dates'); if (from > to) fail('The from date is after the to date'); return { from, to }; };
const INVESTOR_INTEREST = 'Interest paid to investors';
// Where an expense goes on the profit and loss, by the words of its category.
const headOf = c => (c === INVESTOR_INTEREST ? 'investor' : /bad ?debt|write|written/i.test(c) ? 'badDebt' : /salar|wage|payroll|staff|சம்பள/i.test(c) ? 'salary' : /bank|cheque|upi charge/i.test(c) ? 'bank' : /commission|incentive/i.test(c) ? 'agent' : 'other');
const byCategory = list => { const m = new Map(); for (const x of list) m.set(x.category, (m.get(x.category) || 0) + x.amountPaise); return [...m].map(([category, amountPaise]) => ({ category, head: headOf(category), amountPaise })).sort((a, b) => a.category.localeCompare(b.category)); };

// GET /client-ledger/pl?from&to: the profit and loss of the Chit (as on Profit & Company Fund), of Finance (as on its Profit and loss report, both earned and received), and the
// common expenses (Expenses menu entries marked Common, Cash Management, and the interest paid to investors), which only the two together can carry. An Expenses menu entry marked Chit or Finance is on that side.
exports.profitLoss = async (req, res) => {
  const { from, to } = range(req), sees = { chit: seesOf(req).chit, finance: has(req, 'financereports'), shared: has(req, 'expenses') }, inDates = d => !!d && d >= from && d <= to, date = { $gte: from, $lte: to };
  let chit = null, finance = null, shared = null;
  if (sees.chit) {
    const [e, auctions, entries] = await Promise.all([chitBook.earnedBetween(from, to), companyStore.companyAuctions(), ChitCompanyEntry.find({ status: 'held', date }).lean()]), mine = new Set(auctions.map(a => a.id));
    const lines = entries.flatMap(x => x.allocations.filter(a => mine.has(a.auctionId)).map(a => ({ ...a, kind: x.kind }))), add = (kind, k) => lines.filter(l => l.kind === kind).reduce((t, l) => t + (l[k] || 0), 0);
    chit = { commissionPaise: e.commissionPaise, lateFeePaise: e.lateFeePaise, companyInterestPaise: add('disbursement', 'interestDeductionPaise') + add('recovery', 'interestPaise'), excessPaise: e.excessPaise,
      otherPaise: e.interestPaise + e.leftoverPaise + e.extraWinnersPaise + e.refundKeptPaise, auctions: e.auctions, expenses: [], writtenOffPaise: add('recovery', 'otherDeductionPaise') };
  }
  if (sees.finance) {
    const { views, recs } = await portfolio({}), f = { interestPaise: { earned: 0, received: 0 }, chargesPaise: { earned: 0, received: 0 }, waivedPaise: 0 };
    for (const v of views) {
      const r = recs.get(v.id), ok = x => B.live(x, to) && inDates(x.date);
      for (const a of r.accruals.filter(ok)) f.interestPaise.earned += a.amountPaise;
      for (const j of r.adjustments.filter(ok)) { f.interestPaise.earned += j.interestPaise; f.chargesPaise.earned += j.chargesPaise; if (j.kind.startsWith('waiver')) f.waivedPaise -= j.interestPaise + j.chargesPaise; }
      for (const p of r.payments.filter(ok)) { f.interestPaise.received += p.interestPaise; f.chargesPaise.received += p.chargesPaise; }
    }
    finance = { ...f, expenses: byCategory(await FinExpense.find({ status: 'posted', date }).lean()) };
  }
  if (sees.shared) {
    const [own, investors, cash] = await Promise.all([Expense.find({ date }).lean(), InvestorPayment.find({ status: 'posted', date, interestPaise: { $gt: 0 } }).select('interestPaise').lean(), has(req, 'cashview') ? CashTxn.find({ kind: 'expense', status: 'confirmed', date }).lean() : []]);
    const of = m => own.filter(x => (x.module || 'common') === m).map(x => ({ category: x.category, amountPaise: Math.round(x.amount * 100) }));
    // Interest paid to investors (Investor Borrowings) is the whole interest, before TDS: the TDS is the investor's tax, paid for them. The principal is never an expense.
    shared = { expenses: byCategory([...of('common'), ...investors.map(x => ({ category: INVESTOR_INTEREST, amountPaise: x.interestPaise })), ...cash.map(x => ({ category: 'Cash Management expenses', amountPaise: x.amountPaise }))]), cashShown: has(req, 'cashview') };
    if (chit) chit.expenses = byCategory(of('chit'));
    if (finance) finance.expenses = byCategory([...finance.expenses, ...of('finance')]);
  }
  res.json({ from, to, today: today(), sees, chit, finance, shared });
};

// GET /client-ledger/records?from&to: what is stored at all, so an empty report explains itself: how many records of each kind, the first and last date, how many in the dates asked,
// and how many have a date nobody can read (services/dateFormat.js). Reversed records are left out, as in the reports.
exports.records = async (req, res) => {
  const { from, to } = range(req), sees = seesOf(req), d = '$_d', iso = { $and: [{ $eq: [{ $type: d }, 'string'] }, { $regexMatch: { input: { $cond: [{ $eq: [{ $type: d }, 'string'] }, d, ''] }, regex: DATE } }] };
  const list = [...(sees.chit ? [['auctions', ChitAuction, { status: 'held' }], ['collections', ChitPayment, { status: 'held', kind: { $in: ['payment', 'advance'] } }]] : []),
    ...(sees.finance ? [['loans', FinLoan, { status: { $in: ['active', 'closed'] } }, '$dateGiven'], ['interest', FinAccrual, { status: 'posted' }], ['receipts', FinPayment, { status: 'posted', kind: 'receipt' }], ['financeExpenses', FinExpense, { status: 'posted' }]] : []),
    ...(has(req, 'expenses') ? [['expenses', Expense, {}], ['investorInterest', InvestorPayment, { status: 'posted', interestPaise: { $gt: 0 } }], ...(has(req, 'cashview') ? [['cashExpenses', CashTxn, { kind: 'expense', status: 'confirmed' }]] : [])] : [])];
  res.json({ from, to, list: await Promise.all(list.map(async ([key, Model, where, field = '$date']) => {
    const [r] = await Model.aggregate([{ $match: where }, { $project: { _d: field } }, { $project: { _d: 1, ok: iso } },
      { $group: { _id: null, count: { $sum: 1 }, unread: { $sum: { $cond: ['$ok', 0, 1] } }, first: { $min: { $cond: ['$ok', d, null] } }, last: { $max: { $cond: ['$ok', d, null] } }, within: { $sum: { $cond: [{ $and: ['$ok', { $gte: [d, from] }, { $lte: [d, to] }] }, 1, 0] } } } }]);
    return { key, count: 0, unread: 0, within: 0, ...(r || {}), _id: undefined, first: (r && r.first) || '', last: (r && r.last) || '' };
  })) });
};

// ---- The TDS register

const entry404 = async (req, side) => {
  const e = await TdsEntry.findOne({ id: id(req.params.id) }).lean() || fail('No such TDS entry', 404);
  if (!editsOf(req)[e.business]) fail('You do not have permission to change this entry', 403);
  if (e.status !== 'posted') fail('This entry is reversed', 409);
  if (side && e.side !== side) fail(side === 'payable' ? 'Only TDS payable is deposited by challan' : 'Only TDS receivable is checked in Form 26AS / Form 168');
  return e;
};
const answer = (e, edits) => { const s = T.shapeEntry(e, today()); return edits.chit || edits.finance ? s : { ...s, pan: T.maskPan(s.pan) }; };

// GET /client-ledger/tds?from&to: the entries of the dates, newest first (reversed ones too, marked), and, for any date, the unpaid ones, the receivable ones and the challans.
exports.listTds = async (req, res) => {
  const { from, to } = range(req), sees = seesOf(req), edits = editsOf(req), business = { $in: Object.keys(sees).filter(k => sees[k]) };
  const inRange = { $gte: from, $lte: to }, live = { business, status: 'posted' };
  const [company, rows, unpaid, toCheck, challans] = await Promise.all([Setting.findOne().select('companyTan companyPan').lean(), TdsEntry.find({ business, date: inRange }).sort({ date: -1, _id: -1 }).lean(), TdsEntry.find({ ...live, side: 'payable', 'challan.date': '' }).sort({ date: 1, _id: 1 }).lean(),
    TdsEntry.find({ ...live, side: 'receivable' }).sort({ date: 1, _id: 1 }).lean(), TdsChallan.find({ status: 'posted' }).lean()]);
  const t = today(), late = unpaid.filter(e => e.date < from || e.date > to), mine = challans.filter(c => c.businesses.every(b => sees[b]));
  res.json({ from, to, today: t, sees, edits, company: { tan: (company || {}).companyTan || '', pan: edits.chit || edits.finance ? (company || {}).companyPan || '' : T.maskPan((company || {}).companyPan) }, rows: rows.map(e => answer(e, edits)), elsewhere: { count: late.length, tdsPaise: late.reduce((s, e) => s + e.tdsPaise, 0), late: late.filter(e => T.dueDateOf(e.date) < t).length },
    unpaid: unpaid.map(e => answer(e, edits)), receivable: toCheck.map(e => answer(e, edits)), challans: mine.map(c => ({ id: c.id, bank: c.bank, count: c.entryIds.length, totalPaise: c.totalPaise, interestPaise: c.interestPaise, feePaise: c.feePaise })) });
};

// PUT /client-ledger/company { tan, pan }: the company's own TAN and PAN, one for the whole register.
exports.setCompany = async (req, res) => {
  if (!editsOf(req).common) fail('Changing the company TAN and PAN needs both the Chit and the Finance permission', 403);
  const tan = T.code((req.body || {}).tan), pan = T.code((req.body || {}).pan);
  if (tan && !T.TAN.test(tan)) fail('A TAN is 4 letters, 5 digits and 1 letter');
  if (pan && !T.PAN.test(pan)) fail('A PAN is 5 letters, 4 digits and 1 letter');
  await Setting.updateOne({}, { $set: { companyTan: tan, companyPan: pan } });
  res.locals.audit = { next: { tan, pan: pan ? T.maskPan(pan) : '' } };
  res.json({ tan, pan });
};

// POST /client-ledger/tds { side, business, kind, date, party, memberId?, clientId?, pan?, tan?, section?, gross, rate, tds?, note?, suggestion?, from?, to? }. suggestion: the key of the suggestion this
// entry was changed from before saving, with the dates it was shown for; its payments are then not suggested again.
exports.createTds = async (req, res) => {
  const b = req.body || {}, edits = editsOf(req), { value: v, errors } = T.readEntry(b, today());
  if (errors.length) fail(errors[0], 400, { errors });
  if (!edits[v.business]) fail({ chit: 'Recording Chit TDS needs the Chit permission', finance: 'Recording Finance TDS needs the Finance permission', common: 'Recording common TDS needs both the Chit and the Finance permission' }[v.business], 403);
  const sees = seesOf(req), memberId = sees.chit ? id(b.memberId) : '', clientId = sees.finance ? id(b.clientId) : '';
  if (memberId && !(await ChitMember.exists({ id: memberId }))) fail('No such Chit member', 404);
  if (clientId && !(await FinClient.exists({ id: clientId }))) fail('No such Finance client', 404);
  const from = b.suggestion ? await suggested(req, b) : null;
  if (from && (from.side !== v.side || from.kind !== v.kind)) fail('This is no longer the suggested payment. Add it as a new entry');
  if (from && T.yearOf(v.date) !== from.year) fail(`The payments are of ${from.year}: choose a date in that year`);
  const e = await post(req, { ...v, memberId, clientId, ...(from ? { sources: from.sources, sourced: true } : {}) });
  res.locals.audit = { entityId: e.id, next: { side: v.side, business: v.business, party: v.party, date: v.date, grossPaise: v.grossPaise, tdsPaise: v.tdsPaise } };
  res.status(201).json(answer(e.toObject(), edits));
};

const post = async (req, doc) => { try { return await TdsEntry.create({ ...doc, by: req.user.username }); } catch (e) { if (e.code === 11000) fail('These payments are already in the register. Load the page again', 409); throw e; } };

// ---- Suggested entries (services/tdsSuggest.js) of the dates chosen. The payments from 1 April of the first year are read, whoever asks, because the limit is the company's; a user gets only the suggestions they
// may save themselves, and those about expenses only with the Expenses permission.
async function suggestions(req, { from, to }) {
  const date = { $gte: G.yearStart(from), $lte: G.yearEnd(to) }, inDates = x => x.date >= from && x.date <= to, posted = { status: 'posted', date };
  const [own, fin, paid, clients, entries, known, off, investor] = await Promise.all([Expense.find({ date }).lean(), FinExpense.find(posted).lean(), FinPayment.find({ ...posted, kind: { $in: ['receipt', 'advance_applied'] }, interestPaise: { $gt: 0 } }).lean(), FinClient.find().select('id name pan tan mergedInto').lean(),
    TdsEntry.find(posted).lean(), TdsEntry.find({ status: 'posted', $or: [{ pan: { $gt: '' } }, { tan: { $gt: '' } }] }).sort({ date: 1, _id: 1 }).select('side party clientId pan tan').lean(), TdsDismissal.find({ year: { $gte: T.yearOf(from), $lte: T.yearOf(to) } }).sort({ _id: -1 }).lean(), investorTxns(date)]);
  const pans = new Map(), tans = new Map(), byId = new Map(clients.map(c => [c.id, c])), txns = [], unnamed = { count: 0, amountPaise: 0 };
  for (const e of known) { if (e.pan) pans.set(e.side + (e.clientId || nameKey(e.party)), e.pan); if (e.tan && e.clientId) tans.set(e.clientId, e.tan); }
  const spent = (key, x, business, amountPaise) => {
    const kind = G.kindOf(x.category, x.payee, x.note), who = nameKey(x.payee);
    if (!kind) return;
    if (!who) { if (inDates(x)) { unnamed.count++; unnamed.amountPaise += amountPaise; } return; }
    txns.push({ key, side: 'payable', kind, business, date: x.date, party: x.payee.trim(), who, amountPaise, ref: x.note ? `${x.category} (${x.note})` : x.category, pan: pans.get('payable' + who) || '' });
  };
  for (const x of own) spent('expense:' + x.id, x, x.module || 'common', Math.round(x.amount * 100));
  for (const x of fin) spent('finexpense:' + x.id, x, 'finance', x.amountPaise);
  for (const x of investor) txns.push({ ...x, pan: x.pan || pans.get('payable' + x.who) || '' });
  for (const p of paid) {
    const c = byId.get(p.clientId);
    if (c) txns.push({ key: 'finpayment:' + p.id, side: 'receivable', kind: 'interest', business: 'finance', date: p.date, party: c.name, who: c.id, clientId: c.id, amountPaise: p.interestPaise + (p.tdsPaise || 0), tdsPaise: p.tdsPaise || 0, ref: p.receiptNo, pan: c.pan || pans.get('receivable' + c.id) || '', tan: c.tan || tans.get(c.id) || '' });
  }
  // Entries whose payment was later deleted or reversed: the register still has them, so they are named.
  const there = new Set([...own.map(x => 'expense:' + x.id), ...fin.map(x => 'finexpense:' + x.id), ...paid.map(x => 'finpayment:' + x.id), ...investor.map(x => x.key)]);
  const may = maySuggest(req);
  return { list: G.suggest({ txns: txns.filter(x => x.date <= to), entries, dismissed: new Set(off.flatMap(d => d.sources)) }).filter(s => inDates(s) && may(s)), dismissed: off.filter(d => inDates(d) && may(d)), unnamed, scanned: txns.filter(inDates).length + unnamed.count, gone: entries.filter(e => (e.sources || []).some(k => !there.has(k)) && inDates(e) && may(e)) };
}
const maySuggest = req => { const edits = editsOf(req), spend = has(req, 'expenses'); return s => edits[s.business] && (s.side === 'receivable' || spend); };
// The dates to scan: as chosen, but not before the first year whose limits are known, and not past today. null: nothing of them is left.
const scanOf = q => { const { from, to } = range({ query: q }), t = today(), s = { from: from < G.FIRST_DATE ? G.FIRST_DATE : from, to: to > t ? t : to }; return s.from <= s.to ? s : null; };
const suggested = async (req, b) => { const scan = scanOf(b); return (scan && (await suggestions(req, scan)).list.find(s => s.key === id(b.suggestion || b.key))) || fail('This suggestion has changed or is already done. Load the page again', 409); };

// GET /client-ledger/tds-suggestions?from&to: what is not in the register yet, what was dismissed, commission or interest paid with no name, and entries whose payment is gone.
exports.listSuggestions = async (req, res) => {
  const scan = scanOf(req.query), edits = editsOf(req);
  if (!scan) return res.json({ scan, firstDate: G.FIRST_DATE, list: [], dismissed: [], unnamed: { count: 0, amountPaise: 0 }, gone: [] });
  const s = await suggestions(req, scan);
  res.json({ scan, firstDate: G.FIRST_DATE, unnamed: edits.common && has(req, 'expenses') ? s.unnamed : { count: 0, amountPaise: 0 }, ...(edits.common && has(req, 'expenses') ? { scanned: s.scanned } : {}), gone: s.gone.map(e => ({ id: e.id, party: e.party, date: e.date, tdsPaise: e.tdsPaise })),
    list: s.list.map(({ sources, totalPaise, ...x }) => ({ ...x, ...(edits.common ? { totalPaise } : {}) })), dismissed: s.dismissed.map(d => ({ id: d.id, year: d.year, side: d.side, kind: d.kind, business: d.business, party: d.party, date: d.date, grossPaise: d.grossPaise, tdsPaise: d.tdsPaise, by: d.by })) });
};

// POST /client-ledger/tds-suggestions/approve { key, from, to }: the suggestion, worked out again here, goes into the register as it was shown.
exports.approveSuggestion = async (req, res) => {
  const s = await suggested(req, req.body || {}), { side, business, kind, date, party, clientId, pan, tan, section, grossPaise, rateBp, tdsPaise, sources } = s;
  const e = await post(req, { side, business, kind, date, party, clientId, pan, tan: side === 'receivable' ? tan : '', section, grossPaise, rateBp, tdsPaise, note: '', sources, sourced: true });
  res.locals.audit = { entityId: e.id, next: { side, business, party, date, grossPaise, tdsPaise, payments: sources.length } };
  res.status(201).json(answer(e.toObject(), editsOf(req)));
};
// POST /client-ledger/tds-suggestions/dismiss { key, from, to }: not needed (exempt). Later payments to the same person are still suggested.
exports.dismissSuggestion = async (req, res) => {
  const { year, side, kind, business, party, date, grossPaise, tdsPaise, sources } = await suggested(req, req.body || {});
  const d = await TdsDismissal.create({ year, side, kind, business, party, date, grossPaise, tdsPaise, sources, by: req.user.username });
  res.locals.audit = { entityId: d.id, next: { side, business, party, date, grossPaise, tdsPaise } };
  res.status(201).json({ id: d.id });
};
exports.restoreSuggestion = async (req, res) => {
  const d = await TdsDismissal.findOne({ id: id(req.params.id) }).lean() || fail('It is already brought back', 404);
  if (!maySuggest(req)(d)) fail('You do not have permission to change this', 403);
  await TdsDismissal.deleteOne({ id: d.id });
  res.locals.audit = { previous: { party: d.party, date: d.date, grossPaise: d.grossPaise, tdsPaise: d.tdsPaise } };
  res.json({ ok: true });
};

// POST /client-ledger/tds-challan { ids, date, bsr, serial, bank?, interest?, fee? }: one deposit for the ticked payable entries.
exports.addChallan = async (req, res) => {
  const b = req.body || {}, edits = editsOf(req), ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).slice(0, 500).map(id))];
  const entries = await TdsEntry.find({ id: { $in: ids } }).lean();
  if (entries.length !== ids.length) fail('One of the entries was not found. Load the page again', 404);
  if (entries.some(e => !edits[e.business])) fail('You do not have permission to change one of these entries', 403);
  if (entries.some(e => e.side !== 'payable')) fail('Only TDS payable is deposited by challan');
  if (entries.some(e => e.status !== 'posted' || e.challan.date)) fail('One of the entries is already paid or reversed. Load the page again', 409);
  const { value: v, errors } = T.readChallan(b, entries, today());
  if (errors.length) fail(errors[0], 400, { errors });
  const twice = () => fail('This challan (BSR code, date and serial number) is already recorded', 409);
  if (await TdsChallan.exists({ bsr: v.bsr, date: v.date, serial: v.serial, status: 'posted' })) twice();
  let c;
  try { c = (await TdsChallan.create({ ...v, entryIds: ids, businesses: [...new Set(entries.map(e => e.business))], by: req.user.username })).toObject(); } catch (e) { if (e.code === 11000) twice(); throw e; }
  // The entries are taken only while still unpaid and unchanged, so two people cannot settle the same one.
  const challan = { date: v.date, no: `${v.bsr} / ${v.serial}`, id: c.id, by: req.user.username };
  let taken = 0;
  for (const e of entries) taken += (await TdsEntry.updateOne({ id: e.id, status: 'posted', 'challan.date': '', tdsPaise: e.tdsPaise }, { $set: { challan } })).modifiedCount;
  if (taken !== entries.length) { await dropChallan(c.id, req.user.username); fail('Someone else changed one of these entries just now. Load the page again', 409); }
  res.locals.audit = { entityId: c.id, next: { challan: challan.no, date: v.date, entries: ids.length, taxPaise: v.taxPaise, interestPaise: v.interestPaise, feePaise: v.feePaise, totalPaise: v.totalPaise } };
  res.status(201).json({ id: c.id, no: challan.no, count: ids.length, totalPaise: v.totalPaise });
};
const NO_CHALLAN = { date: '', no: '', id: '', by: '' };
async function dropChallan(challanId, by) {
  await TdsEntry.updateMany({ 'challan.id': challanId }, { $set: { challan: NO_CHALLAN } });
  await TdsChallan.updateOne({ id: challanId }, { $set: { status: 'reversed', reversedBy: by, reversedDate: today() } });
}

// POST /client-ledger/tds/:id/challan-undo: takes a wrong challan back, for every entry it settled.
exports.undoChallan = async (req, res) => {
  const e = await entry404(req, 'payable'), edits = editsOf(req);
  if (!e.challan.date) fail('This entry has no challan', 409);
  const c = e.challan.id ? await TdsChallan.findOne({ id: e.challan.id }).lean() : null;
  if (c && c.businesses.some(b => !edits[b])) fail('This challan also settled entries you cannot change. Ask someone who can change both', 403);
  if (c) await dropChallan(c.id, req.user.username); else await TdsEntry.updateOne({ id: e.id }, { $set: { challan: NO_CHALLAN } });
  res.locals.audit = { previous: { date: e.challan.date, no: e.challan.no, entries: c ? c.entryIds.length : 1 }, next: { date: '', no: '' } };
  res.json({ count: c ? c.entryIds.length : 1 });
};

// POST /client-ledger/tds/:id/credit { date, amount, book?, tan, quarter, note? }: what Form 26AS / Form 168 shows, and the day it was checked. `book` corrects the TDS in our own
// record. { undo: true } takes the check back.
exports.setCredit = async (req, res) => {
  const e = await entry404(req, 'receivable'), b = req.body || {}, set = { credit: { date: '', amountPaise: 0, quarter: '', note: '', by: '' } };
  if (!b.undo) {
    const date = id(b.date), quarter = id(b.quarter), tan = T.code(b.tan), money = (x, least, what) => { let p; try { p = toPaise(x); } catch (err) { fail(what); } if (p < least) fail(what); return p; };
    if (!isDate(date) || date > today()) fail('Choose the date it was checked (not in the future)');
    if (!T.TAN.test(tan)) fail('A TAN is 4 letters, 5 digits and 1 letter');
    if (!/^Q[1-4]$/.test(quarter)) fail('Choose the quarter');
    const amountPaise = money(b.amount, 0, 'Enter the TDS shown in the form, or 0'), tdsPaise = id(b.book) ? money(b.book, 1, 'Enter the TDS in our books') : e.tdsPaise;
    if (tdsPaise > e.grossPaise) fail('The TDS cannot be more than the gross amount');
    Object.assign(set, { tan, tdsPaise, credit: { date, amountPaise, quarter, note: id(b.note).replace(/[<>]/g, '').slice(0, 200), by: req.user.username } });
  }
  await TdsEntry.updateOne({ id: e.id }, { $set: set });
  res.locals.audit = { previous: { date: e.credit.date, amountPaise: e.credit.amountPaise, tdsPaise: e.tdsPaise, tan: e.tan }, next: { date: set.credit.date, amountPaise: set.credit.amountPaise, tdsPaise: set.tdsPaise || e.tdsPaise, tan: set.tan || e.tan } };
  res.json(answer({ ...e, ...set }, editsOf(req)));
};

exports.reverseTds = async (req, res) => {
  const e = await entry404(req), reason = id((req.body || {}).reason).replace(/[<>]/g, '').slice(0, 200);
  if (e.challan.id) fail('A challan settled this entry. Undo the challan first', 409);
  if (reason.length < 5) fail('Give a reason (at least 5 letters)');
  // TDS deducted when an investor was paid belongs to that payment, which kept the money back: the two are reversed together.
  if ((e.sources || []).length && await InvestorPayment.exists({ tdsEntryId: e.id, status: 'posted' })) fail('This TDS was deducted when the investor was paid. Reverse that payment in Investor Borrowings', 409);
  const set = { status: 'reversed', reverseReason: reason, reversedBy: req.user.username, reversedDate: today() };
  await TdsEntry.updateOne({ id: e.id }, { $set: set });
  res.locals.audit = { reason, previous: { status: 'posted', tdsPaise: e.tdsPaise }, next: { status: 'reversed' } };
  res.json(answer({ ...e, ...set }, editsOf(req)));
};
