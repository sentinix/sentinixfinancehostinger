const { Block, Scheme, Member, Chit } = require('../models');
const { findOr404 } = require('../services/dataService');
const { makeChit } = require('../services/defaults');
const { visibleBlockIds } = require('../services/scope');
const { newId } = require('../utils/ids');
const { today, addDays, nowTime } = require('../utils/dates');
const { str, fail, need, ok } = require('../utils/http');

// The scheme for a new chit: it must exist and not be archived.
async function openScheme(id) {
  const s = await findOr404(Scheme, id, 'Scheme');
  if (s.archived) fail(`${s.name} is archived, so no new chits can start on it. Choose another scheme, or restore it on the Schemes screen.`);
  return s;
}

// The terms typed in for a loan: amount, days and deduction %. The amount repays in equal daily instalments, so it must divide evenly.
function loanTerms(b) {
  const amount = Number(b.amount), days = Math.round(Number(b.days)), deductionPct = Number(b.deductionPct);
  if (!(amount > 0)) fail('Enter the amount to give');
  if (!(days >= 1 && days <= 730)) fail('Days must be between 1 and 730');
  if (!(deductionPct >= 0 && deductionPct <= 50)) fail('Deduction must be between 0 and 50%');
  if (amount % days !== 0) fail(`The amount must divide evenly by ${days} days. Try ₹${Math.max(days, Math.round(amount / days) * days).toLocaleString('en-IN')}.`);
  // Named by its terms, so a shop with several chits can tell them apart in lists, receipts and reports.
  return { id: 'custom', name: `₹${amount.toLocaleString('en-IN')} · ${days} days`, amount, days, deductionPct };
}

// POST /api/members: new member. With a schemeId, or with amount + days + deductionPct typed in, they also get their
// first chit (awaiting handover); with neither they are only added as a customer, and a loan is given later (POST /members/:id/loans).
exports.createMember = async (req, res) => {
  const b = req.body;
  const withChit = !!b.schemeId || (b.amount !== undefined && b.amount !== '');
  const name = str(b.name), owner = str(b.owner), shopNo = str(b.shopNo).toUpperCase(), phone = str(b.phone);
  if (withChit) { // a chit needs the shop's details; a customer added on its own needs nothing
    need(name, 'Shop name is required'); need(owner, 'Owner name is required'); need(shopNo, 'Shop number is required');
  }
  const ids = await visibleBlockIds(req.user);
  let blockId = '';
  if (b.blockId || withChit || ids) {
    const block = await findOr404(Block, b.blockId, 'Block');
    if (block.archived) fail('That block is archived. Choose another block.');
    if (ids && !ids.includes(block.id)) fail('This block is not one of yours', 403);
    blockId = block.id;
  }
  const member = {
    id: newId('m'),
    name: name || owner || shopNo || phone || 'Customer', // so a customer is never nameless in a list
    owner, phone: phone || 'Not given', shopNo, blockId
  };
  const scheme = b.schemeId ? await openScheme(b.schemeId) : (b.amount !== undefined && b.amount !== '') ? loanTerms(b) : null; // checked before the member is saved
  await Member.create(member);
  if (scheme) await Chit.create(makeChit(newId('c'), member.id, scheme));
  ok(res, { memberId: member.id });
};

// POST /api/members/:id/chits: another chit for the same member.
exports.addChit = async (req, res) => {
  const m = await findOr404(Member, req.params.id, 'Member');
  if (m.archived) fail(`${m.name} is archived. Restore the shop to start a new chit.`);
  const ids = await visibleBlockIds(req.user);
  if (ids && !ids.includes(m.blockId)) fail('This shop is not in your blocks', 403);
  const s = await openScheme(req.body.schemeId);
  await Chit.create(makeChit(newId('c'), m.id, s));
  ok(res);
};

// POST /api/members/:id/loans  { amount, days, deductionPct, handoverNow, startDate }
// A loan on terms typed in (no scheme): the member repays `amount` as amount / days a day for `days` days, and receives
// the amount less the deduction. handoverNow also hands the cash over today (needs the Handover permission); collection
// starts on startDate, tomorrow by default.
exports.addLoan = async (req, res) => {
  const m = await findOr404(Member, req.params.id, 'Member');
  if (m.archived) fail(`${m.name} is archived. Restore the shop to give a new loan.`);
  const ids = await visibleBlockIds(req.user);
  if (ids && !ids.includes(m.blockId)) fail('This shop is not in your blocks', 403);
  const b = req.body, terms = loanTerms(b);
  const chit = makeChit(newId('c'), m.id, terms);
  if (b.handoverNow) {
    if (!req.user.permissions.includes('handover')) fail('You do not have permission to hand over cash. Save the loan without handing over, and ask someone with Handover.', 403);
    const t = today(), start = b.startDate ? String(b.startDate) : addDays(t, 1);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || start < t) fail('The first collection date cannot be in the past');
    chit.handoverDate = t;
    chit.startDate = start;
  }
  await Chit.create(chit);
  ok(res, { chitId: chit.id });
};

// PUT /members/:id/archived { archived }: archive a shop once every chit of theirs is closed. Restoring needs its block active.
exports.setArchived = async (req, res) => {
  const m = await findOr404(Member, req.params.id, 'Member');
  if (typeof req.body.archived !== 'boolean') fail('Send archived: true or false');
  const ids = await visibleBlockIds(req.user);
  if (ids && !ids.includes(m.blockId)) fail('This shop is not in your blocks', 403);
  if (req.body.archived) {
    const open = await Chit.countDocuments({ memberId: m.id, closed: { $ne: true } });
    if (open) fail(`${open} chit${open === 1 ? ' is' : 's are'} not closed yet (awaiting handover or still collecting), so ${m.name} cannot be archived.`);
  } else {
    const b = await Block.findOne({ id: m.blockId }).lean();
    if (b && b.archived) fail(`${m.name}'s block ${b.name} is archived. Restore the block first.`);
  }
  await Member.updateOne({ id: m.id }, { $set: { archived: req.body.archived } });
  ok(res);
};

// PUT /api/members/:id { name, owner, phone, shopNo, blockId }: correct a shop's details. Only what is sent is changed; every
// change is kept in the shop's history (who, when, from and to). A shop with chits keeps an owner and a shop number.
exports.updateMember = async (req, res) => {
  const m = await findOr404(Member, req.params.id, 'Member');
  const ids = await visibleBlockIds(req.user);
  if (ids && !ids.includes(m.blockId)) fail('This shop is not in your blocks', 403);
  const b = req.body, next = {};
  if (b.name !== undefined) next.name = need(str(b.name), 'Shop name is required');
  if (b.owner !== undefined) next.owner = str(b.owner);
  if (b.phone !== undefined) next.phone = str(b.phone) || 'Not given';
  if (b.shopNo !== undefined) next.shopNo = str(b.shopNo).toUpperCase();
  const blocks = Object.fromEntries((await Block.find().select('id name').lean()).map(x => [x.id, x.name]));
  if (b.blockId !== undefined && b.blockId !== m.blockId) {
    const block = await findOr404(Block, b.blockId, 'Block');
    if (block.archived) fail('That block is archived. Choose another block.');
    if (ids && !ids.includes(block.id)) fail('This block is not one of yours', 403);
    next.blockId = block.id;
  }
  if (await Chit.exists({ memberId: m.id })) {
    if (!(next.owner ?? m.owner)) fail('Owner name is required');
    if (!(next.shopNo ?? m.shopNo)) fail('Shop number is required');
  }
  const LABEL = { name: 'Shop name', owner: 'Owner', phone: 'Mobile', shopNo: 'Shop number', blockId: 'Block' };
  const show = (k, v) => (k === 'blockId' ? (blocks[v] || 'No block') : String(v ?? ''));
  const changed = Object.keys(next).filter(k => next[k] !== (m[k] ?? ''));
  if (!changed.length) fail('Nothing was changed');
  const changes = changed.map(k => ({ field: LABEL[k], from: show(k, m[k]), to: show(k, next[k]) }));
  const set = Object.fromEntries(changed.map(k => [k, next[k]]));
  await Member.updateOne({ id: m.id }, { $set: set, $push: { history: { at: new Date().toISOString(), date: today(), time: nowTime(), by: req.user.username, changes } } });
  res.locals.audit = { shop: m.shopNo || m.name, changes: changes.map(c => `${c.field}: ${c.from} → ${c.to}`) };
  ok(res);
};

// GET /api/members/:id/history: the edits made to a shop's details, newest first.
exports.history = async (req, res) => {
  const m = await findOr404(Member, req.params.id, 'Member');
  const ids = await visibleBlockIds(req.user);
  if (ids && !ids.includes(m.blockId)) fail('This shop is not in your blocks', 403);
  res.json({ history: [...(m.history || [])].reverse() });
};

exports.loanTerms = loanTerms;
