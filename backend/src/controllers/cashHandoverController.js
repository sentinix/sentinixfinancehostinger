// Agent cash handover (Cash Management): the chit cash each person collected on a day, counted and given to the office cashier (services/cashHandover.js).
// It records who gave what to whom. It adds nothing to the office cash and changes no receipt: Cash Management, the Day report and the Cash book already count each
// cash receipt when it is saved, and read the same after a handover as before it.
const { CashHandover, User, Role, FinPayment, VegPayment, PropPayment } = require('../models');
const H = require('../services/cashHandover');
const { loadMoves, aboutEntries } = require('./cashController');
const { isNameKey, nameKey } = require('../services/collectionPerson');
const { checkPassword } = require('../services/authService');
const tries = require('../services/deletePassword');   // its count of wrong passwords in a row
const { BUSINESS_KEYS } = require('../config/permissions');
const { today, isDate, addDays } = require('../utils/dates');
const { fail } = require('../utils/http');

const text = (v, max = 300) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, max);
const nowIso = () => new Date().toISOString();
const holds = (user, ...keys) => !!user && (user.isAdmin || keys.some(k => (user.permissions || []).includes(k)));
const seesAll = user => !user.collectorOnly && holds(user, 'cashview', 'cashentry', 'cashcount', 'cashapprove', 'cashcorrect');
const EARLIER_DAYS = 30;
const dateOf = v => { const d = text(v, 10) || today(); if (!isDate(d)) fail('Choose a valid date'); if (d > today()) fail('The date cannot be in the future'); return d; };
// An agent is a login, or 'name:…' for someone who collects without one.
const loginOf = v => { const u = text(v, 90).toLowerCase(); if (u && !isNameKey(u) && !/^[a-z0-9._-]{3,32}$/.test(u)) fail('Choose the agent'); return u; };

// The collections dated from..to, person by person, and which of their cash is already in an approved handover.
async function collections(from, to) {
  const [data, about] = await Promise.all([loadMoves(today()), aboutEntries(from, to)]);
  const moves = data.moves.filter(m => m.date >= from && m.date <= to && H.isCollection(m)), userOf = m => (about[m.key] || {}).user || '';
  const done = await CashHandover.find({ status: 'approved', 'lines.key': { $in: moves.filter(m => m.counts).map(m => m.key) } }).lean(), covered = new Map();
  for (const h of done) for (const l of h.lines) covered.set(l.key, h);
  const nameOf = user => { const m = moves.find(x => userOf(x) === user); return m ? about[m.key].by : ''; };
  const person = (user, day) => H.personDay(moves.filter(m => m.date === day && userOf(m) === user), about, covered);
  return { moves, userOf, nameOf, person, moveByKey: new Map(data.moves.map(m => [m.key, m])) };
}

// Cash the same person took on the day for the other businesses. It is not chit cash, so it must not be in this count. The amount is given only to someone who may
// see that business (or to the person themselves); anyone else is told only that there is some.
async function otherCash(viewer, agent, date) {
  const q = { date, by: agent, mode: 'cash', status: 'posted' }, { by, ...rest } = q, sum = list => list.reduce((t, x) => t + x.amountPaise, 0), pick = 'amountPaise';
  const [finance, veg, property] = await Promise.all([FinPayment.find({ ...rest, kind: 'receipt', $or: [{ collectedKey: agent }, { collectedKey: { $in: ['', null] }, by }] }).select(pick).lean(), VegPayment.find({ ...q, kind: 'in' }).select(pick).lean(), PropPayment.find({ ...q, kind: { $in: ['rent', 'deposit'] } }).select(pick).lean()]);
  return [['finance', finance], ['veg', veg], ['property', property]].filter(([, list]) => list.length)
    .map(([business, list]) => ({ business, amountPaise: viewer.username === agent || holds(viewer, ...BUSINESS_KEYS[business]) ? sum(list) : null }));
}

const publicHandover = (h, moveByKey) => ({ id: h.id, no: h.no, date: h.date, status: h.status, agent: h.agent, agentName: h.agentName, expectedPaise: h.expectedPaise, counts: h.counts || {}, coinsPaise: h.coinsPaise, countedPaise: h.countedPaise,
  differencePaise: h.countedPaise - h.expectedPaise, note: h.note, sentPaise: h.sentPaise == null ? null : h.sentPaise, sentNote: h.sentNote, sentAt: h.sentAt, approvedByName: h.approvedByName || h.approvedBy, approvedAt: h.approvedAt,
  reversedBy: h.reversedBy, reversedAt: h.reversedAt, reverseReason: h.reverseReason, changedPaise: h.status === 'approved' ? H.changedPaise(h, moveByKey) : 0 });

// GET /api/cash/handover?date=&agent=: everyone who collected chit money on the day (someone without a Cash Management permission: only themselves), and one
// person's receipts, handovers and the earlier days they still hold cash of.
exports.day = async (req, res) => { res.json(await dayView(req.user, dateOf(req.query.date), loginOf(req.query.agent))); };
async function dayView(viewer, date, asked) {
  const all = seesAll(viewer), first = await CashHandover.findOne({ status: { $ne: 'reversed' } }).sort({ date: 1 }).select('date').lean();
  const oldest = addDays(date, -EARLIER_DAYS), from = first && first.date < date ? (first.date > oldest ? first.date : oldest) : date;   // days before handovers were first used are not chased
  const [c, records] = await Promise.all([collections(from, date), CashHandover.find({ date }).sort({ createdAt: 1 }).lean()]);
  const sent = new Set(records.filter(h => h.status === 'sent').map(h => h.agent));
  const logins = all ? [...new Set([...c.moves.filter(m => m.date === date).map(c.userOf), ...records.map(h => h.agent), asked])].filter(Boolean) : [viewer.username];
  const users = await User.find({ tenantId: viewer.tenantId, username: { $in: logins } }).select('username name roleId').lean(), roles = await Role.find({ id: { $in: users.map(u => u.roleId) } }).select('id name').lean();
  const agents = logins.map(username => { const u = users.find(x => x.username === username), d = c.person(username, date), role = u && roles.find(r => r.id === u.roleId);
    return { username, noLogin: isNameKey(username), name: u ? u.name : c.nameOf(username) || (records.find(h => h.agent === username) || {}).agentName || username.replace(/^name:/, ''), role: role ? role.name : '', waitingPaise: d.waitingPaise, cashPaise: d.cashPaise, totalPaise: d.totalPaise, sent: sent.has(username), handed: d.cashPaise > 0 && d.waitingPaise === 0 }; })
    .sort((a, b) => !!b.waitingPaise - !!a.waitingPaise || a.name.localeCompare(b.name));
  const agent = all ? (logins.includes(asked) ? asked : (agents[0] || {}).username || '') : viewer.username;
  let detail = null;
  if (agent) {
    const mine = records.filter(h => h.agent === agent), { waiting, ...d } = c.person(agent, date), earlier = [];
    for (const day of [...new Set(c.moves.filter(m => m.date < date && c.userOf(m) === agent).map(m => m.date))].sort()) { const p = c.person(agent, day).waitingPaise; if (p) earlier.push({ date: day, waitingPaise: p }); }
    detail = { ...agents.find(a => a.username === agent), ...d, own: agent === viewer.username, earlier, otherCash: await otherCash(viewer, agent, date), handovers: mine.map(h => publicHandover(h, c.moveByKey)) };
  }
  const noName = c.moves.filter(m => m.date === date && m.counts && !c.userOf(m)).reduce((t, m) => t + m.amountPaise, 0);
  return { date, today: today(), notes: H.NOTES, seesAll: all, agents, agent: detail, noNamePaise: all ? noName : 0,
    can: { send: !!detail && detail.own && holds(viewer, 'auction', 'chitcollect'), approve: !!detail && !detail.own && holds(viewer, 'cashcount', 'cashapprove'), reverse: !!detail && !detail.own && holds(viewer, 'cashcorrect') } };
}

// A count for one person's day: the notes, and the cash it must match, worked out again here. The screen says what it was matched against, so a receipt entered (or
// corrected) in between is never signed for unseen.
async function readCount(body, agent) {
  const date = dateOf(body.date), v = H.readCount(body);
  if (v.error) fail(v.error);
  const d = (await collections(date, date)).person(agent, date);
  if (!d.waitingPaise) fail('There is no cash of this day left to hand over', 409);
  if (Number(body.expectedPaise) !== d.waitingPaise) fail('The receipts of this day have changed. Check the new total and try again', 409, { code: 'changed' });
  const note = text(body.note);
  if (v.countedPaise !== d.waitingPaise && note.length < 5) fail('Write why the cash is short or extra (at least 5 characters)');
  return { date, lines: d.waiting, expectedPaise: d.waitingPaise, counts: v.counts, coinsPaise: v.coinsPaise, countedPaise: v.countedPaise, note };
}
const forLog = v => ({ date: v.date, expectedPaise: v.expectedPaise, countedPaise: v.countedPaise, differencePaise: v.countedPaise - v.expectedPaise });

// POST /api/cash/handover/send { date, counts, coins, note?, expectedPaise }: the agent's own count, for the cashier to check. Sending again replaces it.
exports.send = async (req, res) => {
  const agent = req.user.username, v = await readCount(req.body, agent);
  const set = { ...v, agentName: req.user.name, sentPaise: v.countedPaise, sentNote: v.note, sentAt: nowIso() };
  const h = await CashHandover.findOneAndUpdate({ date: v.date, agent, status: 'sent' }, { $set: set }, { new: true, upsert: true }).lean();
  res.locals.audit = { entityId: h.id, next: forLog(v) };
  res.status(201).json(await dayView(req.user, v.date, agent));
};

// The approver gives their own sign-in password with each approval, so a screen left open cannot be used to sign for cash. Five wrong ones in a row lock it for a while.
async function checkCashier(user, password) {
  const who = 'handover:' + user.username, locked = tries.lockedFor(who);
  if (locked) fail(`Too many wrong passwords. Try again in ${locked} minute${locked === 1 ? '' : 's'}.`, 429);
  if (!password) fail('Enter your password to approve');
  const u = await User.findOne({ id: user.id }).select('+passwordHash').lean();
  if (!u || !(await checkPassword(String(password), u.passwordHash))) { tries.failed(who); fail('Wrong password. Enter the password you sign in with', 403, { code: 'password' }); }
  tries.succeeded(who);
}
// H-20261228-01: the day of the collection and the next number of that day.
async function nextNo(date) {
  const head = `H-${date.replace(/-/g, '')}-`, used = await CashHandover.find({ date, no: { $gt: '' } }).select('no').lean();
  return head + String(used.reduce((n, h) => Math.max(n, Number(h.no.slice(head.length)) || 0), 0) + 1).padStart(2, '0');
}

// POST /api/cash/handover/approve { date, agent, counts, coins, note?, expectedPaise, password }: the cashier counted the cash and signs for it. Never for one's own
// receipts, the Super Admin's included. What the agent sent, if anything, becomes this handover, with the agent's count kept beside the cashier's.
exports.approve = async (req, res) => {
  const agent = loginOf(req.body.agent), day = dateOf(req.body.date);
  const u = isNameKey(agent) ? { name: (await collections(day, day)).nameOf(agent) } : agent && await User.findOne({ tenantId: req.user.tenantId, username: agent }).select('username name').lean();
  if (!u || !u.name) fail('Choose the agent', 404);
  if (agent === req.user.username || agent === 'name:' + nameKey(req.user.name)) fail('You collected this cash, so someone else has to approve it', 403, { code: 'own' });
  await checkCashier(req.user, req.body.password);
  const v = await readCount(req.body, agent), set = { ...v, agent, agentName: u.name, status: 'approved', approvedBy: req.user.username, approvedByName: req.user.name, approvedAt: nowIso() };
  let h = null;
  for (let i = 0; !h; i++) {
    try { h = await CashHandover.findOneAndUpdate({ date: v.date, agent, status: 'sent' }, { $set: { ...set, no: await nextNo(v.date) } }, { new: true }).lean() || (await CashHandover.create({ ...set, no: await nextNo(v.date) })).toObject(); }
    catch (e) {
      if (e.code !== 11000) throw e;
      if (!(e.keyPattern && e.keyPattern.no) || i >= 5) fail('This cash has just been handed over. Open the page again', 409);   // the number alone was taken: try the next one
    }
  }
  res.locals.audit = { entityId: h.id, next: { no: h.no, agent, ...forLog(v) }, reason: v.note };
  res.status(201).json({ no: h.no, ...(await dayView(req.user, v.date, agent)) });
};

// POST /api/cash/handover/:id/reverse { reason }: an approval made wrongly. It stays on record and its receipts wait to be handed over again.
exports.reverse = async (req, res) => {
  const reason = text(req.body.reason), h = await CashHandover.findOne({ id: text(req.params.id, 40) }).lean();
  if (!h) fail('No such handover', 404);
  if (reason.length < 5) fail('Give a reason of at least 5 characters');
  if (h.agent === req.user.username) fail('This is your own cash, so someone else has to reverse it', 403, { code: 'own' });
  const done = await CashHandover.findOneAndUpdate({ id: h.id, status: 'approved' }, { $set: { status: 'reversed', reversedBy: req.user.name, reversedAt: nowIso(), reverseReason: reason } }, { new: true }).lean();
  if (!done) fail('Only an approved handover can be reversed', 409);
  res.locals.audit = { previous: { no: h.no, agent: h.agent, ...forLog(h) }, reason };
  res.json(await dayView(req.user, h.date, h.agent));
};
