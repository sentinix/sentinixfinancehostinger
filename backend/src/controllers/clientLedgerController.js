// The Chit + Finance Ledger: a client's Chit account and Finance account read as one, everyone's dues over both, the profit and loss of both, and the TDS register.
// The figures are the Chit's and Finance's own (chitBookController, financeController): nothing is worked out a second way. A user sees only the business their role opens.
'use strict';
const { ChitMember, ChitGroup, ChitWallet, ChitBadDebt, ChitCompanyEntry, FinClient, FinExpense, Expense, CashTxn, LedgerLink, TdsEntry } = require('../models');
const chitBook = require('./chitBookController');
const { portfolio } = require('./financeController');
const companyStore = require('../services/chitCompanyStore');
const badDebt = require('../services/chitBadDebt');
const B = require('../services/financeBook');
const { guarantorOf } = require('../services/chitGuarantor');
const T = require('../services/tds');
const { nameKey, people, financeFigures, chitRows, financeRows, inOrder, loanSchedule } = require('../services/clientLedger');
const { toPaise } = require('../services/money');
const { today, isDate } = require('../utils/dates');
const { fail } = require('../utils/http');

const CHIT = ['auction', 'auctionread', 'auctioncollect', 'auctionpayout', 'chitcollect'], FIN = ['finance', 'financeview', 'financecollect', 'financeapprove', 'financereverse', 'financereports', 'financesettings'];
const has = (req, ...keys) => keys.some(k => req.user.permissions.includes(k));
const seesOf = req => ({ chit: has(req, ...CHIT), finance: has(req, ...FIN) });
const editsOf = req => ({ chit: has(req, 'auction'), finance: has(req, 'finance', 'financeapprove'), link: has(req, 'auction') && has(req, 'finance') });
const id = v => String(v == null ? '' : v).trim();

// Everyone the user may see, as people (services/clientLedger.people). A user of one business sees that business's records alone, with nothing about the other.
async function everyone(sees) {
  const [members, clients, links] = await Promise.all([sees.chit ? ChitMember.find().lean() : [], sees.finance ? FinClient.find().lean() : [], sees.chit && sees.finance ? LedgerLink.find().lean() : []]);
  return { list: people({ members, clients, links }), clients };
}
const who = (p, edits) => { const c = p.clients[0], pans = [...new Set([p.member, ...p.clients].filter(x => x && x.pan).map(x => x.pan))], full = edits.chit || edits.finance;
  return { key: p.key, memberId: p.member ? p.member.id : '', name: p.member ? p.member.name : c.name, phone: p.member ? p.member.phone : c.phone, how: p.how, check: p.check, pan: full ? pans[0] || '' : T.maskPan(pans[0]), panDiffers: pans.length > 1,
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
    tds: tds.filter(e => sees[e.business]).map(e => T.shapeEntry(e, t)).map(e => (edits.chit || edits.finance ? e : { ...e, pan: T.maskPan(e.pan) })) });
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

// POST /client-ledger/pan { memberId?, clientId?, pan }: the PAN of a client, written on each record of theirs the user may change ('' clears it).
exports.setPan = async (req, res) => {
  const b = req.body || {}, edits = editsOf(req), pan = T.code(b.pan);
  if (pan && !T.PAN.test(pan)) fail('A PAN is 5 letters, 4 digits and 1 letter');
  const { p, clientIds } = await personOf(seesOf(req), id(b.memberId), id(b.clientId));
  const m = edits.chit ? p.member : null, ids = edits.finance ? clientIds : [];
  if (!m && !ids.length) fail('You do not have permission to change this client', 403);
  if (pan) {
    const other = (m && await ChitMember.findOne({ pan, id: { $ne: m.id } }).lean()) || (ids.length && await FinClient.findOne({ pan, mergedInto: '', id: { $nin: clientIds } }).lean());
    if (other && (nameKey(other.name) !== nameKey(who(p, edits).name))) fail(`This PAN is already on ${other.name}`, 409);
  }
  if (m) await ChitMember.updateOne({ id: m.id }, { $set: { pan } });
  if (ids.length) await FinClient.updateMany({ id: { $in: ids } }, { $set: { pan } });
  res.locals.audit = { entityId: m ? m.id : ids[0], name: who(p, edits).name, next: { pan: pan ? T.maskPan(pan) : '' } };
  res.json({ ok: true });
};

const range = req => { const from = id(req.query.from), to = id(req.query.to); if (!isDate(from) || !isDate(to)) fail('Choose valid from and to dates'); if (from > to) fail('The from date is after the to date'); return { from, to }; };
// Where an expense goes on the profit and loss, by the words of its category.
const headOf = c => (/bad ?debt|write|written/i.test(c) ? 'badDebt' : /bank|cheque|upi charge/i.test(c) ? 'bank' : /commission|incentive/i.test(c) ? 'agent' : 'other');
const byCategory = list => { const m = new Map(); for (const x of list) m.set(x.category, (m.get(x.category) || 0) + x.amountPaise); return [...m].map(([category, amountPaise]) => ({ category, head: headOf(category), amountPaise })).sort((a, b) => a.category.localeCompare(b.category)); };

// GET /client-ledger/pl?from&to: the profit and loss of the Chit (as on Profit & Company Fund), of Finance (as on its Profit and loss report, both earned and received), and the
// expenses not marked for either business (the Expenses menu and Cash Management), which only the two together can carry.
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
    const [own, cash] = await Promise.all([Expense.find({ date }).lean(), has(req, 'cashview') ? CashTxn.find({ kind: 'expense', status: 'confirmed', date }).lean() : []]);
    shared = { expenses: byCategory([...own.map(x => ({ category: x.category, amountPaise: Math.round(x.amount * 100) })), ...cash.map(x => ({ category: 'Cash Management expenses', amountPaise: x.amountPaise }))]), cashShown: has(req, 'cashview') };
  }
  res.json({ from, to, today: today(), sees, chit, finance, shared });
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

// GET /client-ledger/tds?from&to: the entries of the dates, newest first (reversed ones too, marked), the usual sections and rates, and the unpaid ones of any date.
exports.listTds = async (req, res) => {
  const { from, to } = range(req), sees = seesOf(req), edits = editsOf(req), business = { $in: Object.keys(sees).filter(k => sees[k]) };
  const [rows, late] = await Promise.all([TdsEntry.find({ business, date: { $gte: from, $lte: to } }).sort({ date: -1, _id: -1 }).lean(), TdsEntry.find({ business, side: 'payable', status: 'posted', 'challan.date': '', date: { $not: { $gte: from, $lte: to } } }).lean()]);
  const t = today();
  res.json({ from, to, today: t, sees, edits, rows: rows.map(e => answer(e, edits)), elsewhere: { count: late.length, tdsPaise: late.reduce((s, e) => s + e.tdsPaise, 0), late: late.filter(e => T.dueDateOf(e.date) < t).length } });
};

// POST /client-ledger/tds { side, business, kind, date, party, memberId?, clientId?, pan?, tan?, section?, gross, rate, tds?, note? }
exports.createTds = async (req, res) => {
  const b = req.body || {}, edits = editsOf(req), { value: v, errors } = T.readEntry(b, today());
  if (errors.length) fail(errors[0], 400, { errors });
  if (!edits[v.business]) fail(v.business === 'chit' ? 'Recording Chit TDS needs the Chit permission' : 'Recording Finance TDS needs the Finance permission', 403);
  const sees = seesOf(req), memberId = sees.chit ? id(b.memberId) : '', clientId = sees.finance ? id(b.clientId) : '';
  if (memberId && !(await ChitMember.exists({ id: memberId }))) fail('No such Chit member', 404);
  if (clientId && !(await FinClient.exists({ id: clientId }))) fail('No such Finance client', 404);
  const e = await TdsEntry.create({ ...v, memberId, clientId, by: req.user.username });
  res.locals.audit = { entityId: e.id, next: { side: v.side, business: v.business, party: v.party, date: v.date, grossPaise: v.grossPaise, tdsPaise: v.tdsPaise } };
  res.status(201).json(answer(e.toObject(), edits));
};

// POST /client-ledger/tds/:id/challan { date, no }: the tax was deposited; { undo: true } takes a wrong one back.
exports.setChallan = async (req, res) => {
  const e = await entry404(req, 'payable'), b = req.body || {}, date = b.undo ? '' : id(b.date), no = b.undo ? '' : id(b.no).replace(/[<>]/g, '').slice(0, 40);
  if (!b.undo) { if (!isDate(date) || date > today()) fail('Choose the date it was deposited (not in the future)'); if (date < e.date) fail('It cannot be deposited before it was deducted'); if (no.length < 3) fail('Enter the challan number'); }
  const challan = { date, no, by: req.user.username };
  await TdsEntry.updateOne({ id: e.id }, { $set: { challan } });
  res.locals.audit = { previous: { date: e.challan.date, no: e.challan.no }, next: { date, no } };
  res.json(answer({ ...e, challan }, editsOf(req)));
};

// POST /client-ledger/tds/:id/credit { date, amount }: the credit found in Form 26AS / Form 168 and the day it was checked; { undo: true } takes it back.
exports.setCredit = async (req, res) => {
  const e = await entry404(req, 'receivable'), b = req.body || {}, date = b.undo ? '' : id(b.date);
  let amountPaise = 0;
  if (!b.undo) { if (!isDate(date) || date > today()) fail('Choose the date it was checked (not in the future)'); try { amountPaise = toPaise(b.amount); } catch (x) { fail('Enter the TDS shown in the form'); } if (amountPaise < 0) fail('Enter the TDS shown in the form'); }
  const credit = { date, amountPaise, by: req.user.username };
  await TdsEntry.updateOne({ id: e.id }, { $set: { credit } });
  res.locals.audit = { previous: { date: e.credit.date, amountPaise: e.credit.amountPaise }, next: { date, amountPaise } };
  res.json(answer({ ...e, credit }, editsOf(req)));
};

exports.reverseTds = async (req, res) => {
  const e = await entry404(req), reason = id((req.body || {}).reason).replace(/[<>]/g, '').slice(0, 200);
  if (reason.length < 5) fail('Give a reason (at least 5 letters)');
  const set = { status: 'reversed', reverseReason: reason, reversedBy: req.user.username, reversedDate: today() };
  await TdsEntry.updateOne({ id: e.id }, { $set: set });
  res.locals.audit = { reason, previous: { status: 'posted', tdsPaise: e.tdsPaise }, next: { status: 'reversed' } };
  res.json(answer({ ...e, ...set }, editsOf(req)));
};
