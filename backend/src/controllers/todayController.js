// GET /api/today: the owner's Today page. The money (Cash Management's own balances), the day's in and out of four businesses (the Varavu & Outward report's lines) and the exceptions:
// promises to pay that were not kept, agents' cash not verified yet, and deadlines of the next days. A login gets only the parts it may already open on their own screens; `parts` names them.
// It writes nothing of its own.
'use strict';
const { Setting, ChitMember, ChitAuction, ChitPayment, ChitRemark, FinFollowUp, FinPayment, InvestorBorrowing, InvestorPayment, TdsEntry } = require('../models');
const cash = require('./cashController');
const handover = require('./cashHandoverController');
const chitBook = require('./chitBookController');
const finance = require('./financeController');
const D = require('../services/daybook');
const V = require('../services/investorBook');
const Y = require('../services/todayBoard');
const OH = require('../services/officeHours');
const { BUSINESS_KEYS } = require('../config/permissions');
const { today } = require('../utils/dates');

const CASH = ['cashview', 'cashentry', 'cashcount', 'cashapprove', 'cashcorrect'], CHIT = BUSINESS_KEYS.chit.filter(k => !CASH.includes(k));
const has = (req, ...keys) => keys.some(k => req.user.permissions.includes(k));
// Each part is open when its own screen is: the right permission and, outside office hours, the menu enabled for home access.
const opens = (req, path, ...keys) => has(req, ...keys) && OH.allowed(req.user.access, 'GET', path).ok;
const at = x => +new Date(x.createdAt || 0), keep = (map, key, x) => map.set(key, [...(map.get(key) || []), x]);
// A receipt answers a promise when it was entered after it and is not for a day before it (an old receipt typed in late answers nothing).
const answered = paid => r => (paid.get(r.ref) || []).some(p => at(p) > at(r) && p.date >= r.date);

// Chit members who took their chit (prized), promised a day, and paid nothing since. notWon: how many more such promises are of members who have not taken a chit yet.
async function chitPromises(t) {
  const memberIds = await ChitRemark.distinct('memberId', { remindOn: { $gt: '', $lte: t } });
  if (!memberIds.length) return { list: [], notWon: 0 };
  const [remarks, pays, members, won] = await Promise.all([ChitRemark.find({ memberId: { $in: memberIds }, remindOn: { $gt: '' } }).lean(), ChitPayment.find({ memberId: { $in: memberIds }, status: 'held', kind: 'payment' }).select('memberId groupId date createdAt').lean(),
    ChitMember.find({ id: { $in: memberIds } }).lean(), ChitAuction.distinct('winnerId', { status: 'held', winnerId: { $in: memberIds } })]), paid = new Map();
  for (const p of pays) { keep(paid, p.memberId + '|' + p.groupId, p); keep(paid, p.memberId + '|', p); }   // a remark about all their chits is answered by a receipt for any of them
  // A newer promise about all their chits takes the place of the older ones about one chit.
  const whole = new Map(); for (const r of remarks) if (!r.groupId) whole.set(r.memberId, Math.max(whole.get(r.memberId) || 0, at(r)));
  const said = remarks.filter(r => !r.groupId || at(r) > (whole.get(r.memberId) || 0)).map(r => ({ ...r, ref: r.memberId + '|' + (r.groupId || '') }));
  const broken = Y.brokenPromises(said, answered(paid), t), byId = new Map(members.map(m => [m.id, m])), dues = new Map(), rows = new Map(), late = new Set();
  for (const id of new Set(broken.map(r => r.memberId))) if (byId.has(id)) dues.set(id, await chitBook.duesOf(byId.get(id)));
  for (const r of broken) {
    const m = byId.get(r.memberId), groups = m ? dues.get(m.id).groups.filter(g => g.shortPaise > 0 && (!r.groupId || g.group.id === r.groupId)) : [];
    if (!groups.length) continue;   // nothing is owed any more (settled another way)
    if (!won.includes(m.id)) { late.add(m.id); continue; }
    const mine = groups.map(g => ({ id: g.group.id, name: g.group.name, number: g.group.number, shortPaise: g.shortPaise })), row = rows.get(m.id);
    // One line for a person, with their oldest promise.
    if (row) row.groups.push(...mine.filter(g => !row.groups.some(x => x.id === g.id)));
    else rows.set(m.id, { id: r.id, module: 'chit', memberId: m.id, name: m.name, phone: m.phone, groups: mine, promisedOn: r.remindOn, note: r.note, askedOn: r.date, askedBy: r.collectedBy || r.by });
  }
  return { list: [...rows.values()].map(x => ({ ...x, amountPaise: x.groups.reduce((s, g) => s + g.shortPaise, 0) })), notWon: late.size };
}

// Borrowers of running loans who promised a day and paid nothing since.
async function financePromises(t) {
  const loanIds = await FinFollowUp.distinct('loanId', { done: false, remindOn: { $gt: '', $lte: t } });
  if (!loanIds.length) return [];
  const [notes, pays, { views }] = await Promise.all([FinFollowUp.find({ loanId: { $in: loanIds }, remindOn: { $gt: '' } }).lean(), FinPayment.find({ loanId: { $in: loanIds }, status: 'posted', kind: 'receipt' }).select('loanId date createdAt').lean(), finance.portfolio({ id: { $in: loanIds }, status: 'active' })]), paid = new Map();
  for (const p of pays) keep(paid, p.loanId, p);
  const rows = new Map(finance.homeRows(views, t).map(r => [r.loanId, r]));
  return Y.brokenPromises(notes.map(f => ({ ...f, ref: f.loanId })), answered(paid), t).filter(f => rows.has(f.loanId)).map(f => { const r = rows.get(f.loanId), c = r.client || {};
    return { id: f.id, module: 'finance', loanId: r.loanId, loanNo: r.loanNo, name: c.name || '', phone: c.phone || '', promisedOn: f.remindOn, note: f.note, askedOn: f.date, askedBy: f.collectedBy || f.by, amountPaise: r.duePaise, principalOutPaise: r.principalOutPaise }; });
}

async function investorDeadlines(t) {
  const [all, pays] = await Promise.all([InvestorBorrowing.find({ status: 'active' }).lean(), InvestorPayment.find({ status: 'posted' }).lean()]), by = new Map();
  for (const p of pays) by.set(p.borrowingId, [...(by.get(p.borrowingId) || []), p]);
  return all.flatMap(b => { const d = Y.investorDue(V.standing(b, by.get(b.id) || [], t), t, V.isDaily(V.termsAt(b, t))); return d ? [{ kind: 'investor', ...d, borrowing: { id: b.id, no: b.no, name: b.name, startDate: b.startDate, payoutFrequency: V.termsAt(b, t).payoutFrequency || 'MONTHLY_30D', senior: b.senior, pan: b.pan ? 'yes' : '' } }] : []; });   // pan: only whether there is one
}

exports.today = async (req, res) => {
  const t = today(), see = { money: opens(req, '/cash/overview', ...CASH), chit: opens(req, '/chit/dues', ...CHIT), finance: opens(req, '/finance/home', ...BUSINESS_KEYS.finance), investors: opens(req, '/investors', ...BUSINESS_KEYS.investors) };
  see.tds = has(req, 'tds') && opens(req, '/client-ledger/tds', ...CHIT, ...BUSINESS_KEYS.finance);
  const sees = { chit: has(req, ...CHIT), finance: has(req, ...BUSINESS_KEYS.finance) }, edits = { chit: has(req, 'auction'), finance: has(req, 'finance', 'financeapprove') }, common = o => ({ ...o, common: o.chit && o.finance }), keys = o => Object.keys(o).filter(k => o[k]);   // as the TDS register itself
  const money = see.money ? await cash.loadMoves(t, req.user) : null, none = { list: [], notWon: 0 };
  const [setting, chit, fin, handovers, winners, investors, tds] = await Promise.all([see.money ? Setting.findOne().select('daybookSecond').lean() : null, see.chit ? chitPromises(t) : none, see.finance ? financePromises(t) : [], see.money ? handover.unverified(req.user, t, money) : [],
    see.chit ? chitBook.winnersToPay(t) : [], see.investors ? investorDeadlines(t) : [], see.tds ? TdsEntry.find({ side: 'payable', status: 'posted', 'challan.date': '', business: { $in: keys(common(sees)) } }).select('date tdsPaise business').lean() : []]);
  const lines = money ? D.lines(money.moves.filter(m => m.date === t), new Set((setting && setting.daybookSecond) || [])) : [], may = keys(common(edits));
  res.json({
    today: t, parts: { money: see.money, promises: see.chit || see.finance, handovers: see.money, investors: see.investors, winners: see.chit, tds: see.tds },
    money: money && cash.balances(money, t), boxes: money && Y.boxes(lines), noModePaise: lines.filter(l => l.counts && !['cash', 'upi', 'bank'].includes(l.mode)).reduce((s, l) => s + l.amountPaise, 0),
    promises: [...chit.list, ...fin].sort((a, b) => a.promisedOn.localeCompare(b.promisedOn) || b.amountPaise - a.amountPaise), promisesNotWon: chit.notWon,
    handovers: handovers.sort((a, b) => b.earlier.length - a.earlier.length || b.todayPaise - a.todayPaise),
    deadlines: Y.inOrder([...investors, ...winners.filter(w => !w.company).map(w => ({ kind: 'winner', dueDate: w.date, amountPaise: w.toPayPaise, auctionId: w.auctionId, name: w.winnerName, groupName: w.groupName, month: w.month })),
      ...Y.tdsToDeposit(tds, t).map(({ businesses, ...x }) => ({ ...x, may: businesses.every(b => may.includes(b)) }))], t),
    can: { verify: has(req, 'cashcount', 'cashapprove'), collectChit: has(req, 'auction', 'chitcollect'), collectFinance: has(req, 'financecollect'), payWinner: has(req, 'auction'), payInvestor: has(req, 'invborrow') }
  });
};
