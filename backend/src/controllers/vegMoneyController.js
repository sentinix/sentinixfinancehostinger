// Vegetables wholesale: money received from customers, paid to vendors and transport companies, the dues lists, and the expenses.
const { VegParty, VegPayment, VegInvoice, VegReturn, VegPatti, VegTransport, VegExpense } = require('../models');
const A = require('../services/vegAccounts');
const V = require('../services/vegBook');
const S = require('../services/vegStore');
const { nextNo } = require('../services/financeStore');
const { rupees } = require('../services/money');
const { text, strip, has, deskOnly, money, dateOf, modeOf, reasonOf, rangeOf } = require('../services/vegInput');
const { today } = require('../utils/dates');
const { assertDate, assertPayDate } = require('../services/pastDate');
const { TZ_NAME } = require('../config/env');
const { fail } = require('../utils/http');

// A Patti paid in full closes by itself; if that payment is reversed and money is due again, one closed this way opens again.
const AUTO = 'Closed automatically: paid in full', stampNow = () => new Date().toISOString();
async function settlePhase(pattiIds, by) {
  for (const id of [...new Set((pattiIds || []).filter(Boolean))]) {
    try {
      const p = await VegPatti.findOne({ id, status: 'confirmed' }).lean();
      if (!p) continue;
      const bal = A.pattiSettlement(p, await VegPayment.find({ pattiId: id }).lean()).balancePaise;
      if (p.phase === 'open' && bal <= 0) await VegPatti.updateOne({ id, status: 'confirmed', phase: 'open' }, { $set: { phase: 'closed', closedBy: by, closedAt: stampNow() }, $push: { history: { at: stampNow(), by, reason: AUTO, changes: [] } } });
      else if (p.phase === 'closed' && bal > 0 && (p.history || []).slice(-1)[0] && p.history.slice(-1)[0].reason === AUTO) await VegPatti.updateOne({ id, status: 'confirmed', phase: 'closed' }, { $set: { phase: 'open', closedBy: '', closedAt: '' }, $push: { history: { at: stampNow(), by, reason: 'Opened again: a payment was reversed', changes: [] } } });
    } catch (e) { /* the payment is saved; the Patti can still be closed by hand */ }
  }
}

exports.settlePhase = settlePhase;

// A farmer's advance set against their Pattis still to be paid: oldest Patti first, each takes what it still owes (net payable − advance it collected − paid on it)
// as "advance collected", until the advance runs out; what is left stays as the farmer's advance for later Pattis. Each Patti changed keeps it in its history.
async function applyAdvance(vendorId, by, why = 'Advance set against the Patti') {
  let left = await A.advanceOutstanding(vendorId);
  if (left <= 0) return { appliedPaise: 0, pattis: [], leftPaise: 0 };
  const pattis = await VegPatti.find({ vendorId, status: 'confirmed', 'figures.netPayablePaise': { $gt: 0 } }).sort({ date: 1, createdAt: 1, _id: 1 }).lean(), done = [];
  const paidBy = new Map();
  for (const x of await VegPayment.find({ pattiId: { $in: pattis.map(p => p.id) }, status: 'posted' }).select('pattiId amountPaise').lean()) paidBy.set(x.pattiId, (paidBy.get(x.pattiId) || 0) + x.amountPaise);
  for (const p of pattis) {
    if (left <= 0) break;
    const owed = (p.figures.netPayablePaise || 0) - (p.advancePaise || 0) - (paidBy.get(p.id) || 0);
    if (owed <= 0) continue;
    const take = Math.min(owed, left), from = p.advancePaise || 0;
    const r = await VegPatti.updateOne({ id: p.id, status: 'confirmed', advancePaise: p.advancePaise }, { $inc: { advancePaise: take },
      $push: { history: { at: stampNow(), by, reason: why, changes: [{ field: 'advance', from: String(from / 100), to: String((from + take) / 100) }] } } });
    if (!r.modifiedCount) continue;   // changed a moment ago: left for the next run
    left -= take; done.push({ id: p.id, pattiNo: p.pattiNo, date: p.date, takenPaise: take });
  }
  await settlePhase(done.map(d => d.id), by);
  return { appliedPaise: done.reduce((t, d) => t + d.takenPaise, 0), pattis: done, leftPaise: Math.max(0, left) };
}
exports.applyAdvance = applyAdvance;
// POST /veg/parties/:id/advances/apply: the farmer's advance set against their Pattis still to be paid now (an approver).
exports.applyAdvanceNow = async (req, res) => {
  const party = await VegParty.findOne({ id: String(req.params.id), kind: 'supplier' }).lean() || fail('No such farmer', 404);
  const r = await applyAdvance(party.id, req.user.username);
  res.locals.audit = { entityId: party.id, next: { farmer: party.name, appliedPaise: r.appliedPaise, pattis: r.pattis.map(p => `${p.pattiNo} ₹${p.takenPaise / 100}`), leftPaise: r.leftPaise } };
  res.json(r);
};

const dayOf = at => new Intl.DateTimeFormat('en-CA', { timeZone: TZ_NAME, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));

// An invoice paid in part leaves the invoice-wise list: what is left on it is carried into the past balance (once; the receipt that did it is kept).
const carry = (invoiceId, leftPaise, date, paymentId) => VegInvoice.updateOne({ id: invoiceId, status: 'posted', carriedPaise: { $in: [0, null] } }, { $set: { carriedPaise: leftPaise, carriedOn: date, carriedBy: paymentId } });
const uncarry = paymentId => VegInvoice.updateOne({ carriedBy: paymentId }, { $set: { carriedPaise: 0, carriedOn: '', carriedBy: '' } });

// POST /veg/payments/day-collection { date, mode, reference?, note?, requestId?, rows: [{ partyId, amount?, deduction? }] }: (a deduction is taken off what they owe with
// no money: its own entry, mode 'deduction', kept out of the money totals) the day's collection, customer by customer,
// in one go: each amount is a receipt (VR-…) of that date on what the customer owes (it comes off their total pending and shows as Cash Received on that day's
// bill). Never more than a customer owes. Every row is checked first; if one cannot be saved, the ones saved are reversed (all or nothing).
exports.dayCollection = async (req, res) => {
  const b = req.body || {};
  if (!has(req, 'veg', 'vegsell', 'vegcollect', 'vegdesk')) fail('Taking money from customers needs the Vegetables selling or collection permission', 403);
  const date = dateOf(b.date, 'The date', { ahead: 1 }), mode = modeOf(b.mode), requestId = text(b.requestId, 50).replace(/[^\w-]/g, '');
  await assertPayDate(req.user, date, mode);
  if (requestId) { const dup = await VegPayment.find({ requestId: { $regex: '^' + requestId + '\\.' } }).lean(); if (dup.length) return res.json({ duplicate: true, payments: dup.map(strip), totalPaise: dup.filter(x => x.mode !== 'deduction').reduce((t, x) => t + x.amountPaise, 0), deductionPaise: dup.filter(x => x.mode === 'deduction').reduce((t, x) => t + x.amountPaise, 0) }); }
  const given = v => v != null && String(v).trim() !== '' && Number(v) !== 0;
  const rows = (Array.isArray(b.rows) ? b.rows : []).filter(r => r && (given(r.amount) || given(r.deduction)));
  if (!rows.length) fail('Enter what at least one customer paid (or a deduction)');
  // A deduction (taken off what a customer owes with no money): the Super Admin and the Vegetable Head (change like the Super Admin) on any day; the
  // Vegetable Admin and the Vegetable Manager (approve right) on the day itself only; nobody else.
  if (rows.some(r => given(r.deduction))) {
    if (require('../services/pastDate').superFor(req.user, 'veg')) { /* any day */ }
    else if (!has(req, 'vegapprove')) fail('Only the Super Admin, the Vegetable Head, the Vegetable Admin and the Vegetable Manager can enter a deduction', 403, { code: 'deduction_not_allowed' });
    else if (date !== today()) fail(`A deduction is entered on the day itself only (today, ${today().split('-').reverse().join('/')}): ask the Super Admin or the Vegetable Head for ${date.split('-').reverse().join('/')}`, 403, { code: 'deduction_day_only' });
  }
  if (rows.length > 2000) fail('Too many rows at once');
  const parties = await VegParty.find({ id: { $in: rows.map(r => String(r.partyId || '')) }, kind: 'customer' }).lean(), byId = new Map(parties.map(p => [p.id, p]));
  const dues = await A.balancesOf(parties), seen = new Set(), plan = [];
  for (const r of rows) {
    const p = byId.get(String(r.partyId || '')) || fail('A row is not a customer. Open the list again.', 409);
    if (seen.has(p.id)) fail(`${p.name} is entered twice`); seen.add(p.id);
    const amountPaise = given(r.amount) ? money(r.amount, `the amount of ${p.name}`) : 0, deductionPaise = given(r.deduction) ? money(r.deduction, `the deduction of ${p.name}`) : 0, owes = (dues.get(p.id) || {}).duePaise || 0;
    if (amountPaise + deductionPaise > owes) fail(owes > 0 ? `${p.name} owes only ₹${rupees(owes)}${deductionPaise ? ' (collected and deduction together)' : ''}` : `${p.name} owes nothing`);
    plan.push({ p, amountPaise, deductionPaise });
  }
  const made = [];
  try {
    let k = 0;
    for (const x of plan) {
      if (x.amountPaise) made.push((await VegPayment.create({ no: await nextNo('vegReceiptSeq', 'VR'), kind: 'in', partyId: x.p.id, invoiceId: '', date, amountPaise: x.amountPaise, mode,
        reference: text(b.reference), note: text(b.note, 200) || 'Day collection', requestId: requestId ? requestId + '.' + k++ : '', by: req.user.username })).toObject());
      if (x.deductionPaise) made.push((await VegPayment.create({ no: await nextNo('vegReceiptSeq', 'VR'), kind: 'in', partyId: x.p.id, invoiceId: '', date, amountPaise: x.deductionPaise, mode: 'deduction',
        reference: '', note: 'Deduction', requestId: requestId ? requestId + '.' + k++ : '', by: req.user.username })).toObject());
    }
  } catch (e) {
    for (const p of made) await VegPayment.updateOne({ id: p.id }, { $set: { status: 'reversed', reversedDate: today(), reverseReason: 'Collection not saved', reversedBy: req.user.username } });
    throw e;
  }
  const totalPaise = made.filter(p => p.mode !== 'deduction').reduce((t, p) => t + p.amountPaise, 0), deductionPaise = made.filter(p => p.mode === 'deduction').reduce((t, p) => t + p.amountPaise, 0);
  res.locals.audit = { next: { date, mode, customers: plan.length, totalPaise, deductionPaise, receipts: made.map(p => p.no), lines: plan.map(x => `${x.p.shopNo ? x.p.shopNo + ' · ' : ''}${x.p.name} ₹${rupees(x.amountPaise)}${x.deductionPaise ? ` + deduction ₹${rupees(x.deductionPaise)}` : ''}`) } };
  res.status(201).json({ payments: made.map(strip), totalPaise, deductionPaise });
};

// ---- Paying farmers in bulk: one amount spread over a farmer's unpaid Pattis (oldest first), or many farmers in one go. Each Patti gets its own payment
// (VS-…, linked to the Patti), so every Patti shows Paid or Part paid; the payments of one save share the date, the mode and the reference.

// The farmers' confirmed Pattis with a balance to pay, oldest first: { vendorId: [{ id, pattiNo, date, netPaise, advancePaise, paidPaise, balancePaise }] }.
async function unpaidPattis(vendorIds) {
  const pattis = await VegPatti.find({ status: 'confirmed', ...(vendorIds ? { vendorId: { $in: vendorIds } } : {}) }).select('id pattiNo date vendorId figures advancePaise status').lean();
  const pays = pattis.length ? await VegPayment.find({ pattiId: { $in: pattis.map(p => p.id) }, status: 'posted' }).select('pattiId amountPaise status').lean() : [];
  const out = new Map();
  for (const p of pattis) {
    const s = A.pattiSettlement(p, pays);
    if (s.balancePaise <= 0) continue;
    if (!out.has(p.vendorId)) out.set(p.vendorId, []);
    out.get(p.vendorId).push({ id: p.id, pattiNo: p.pattiNo, date: p.date, netPaise: (p.figures || {}).netPayablePaise || 0, advancePaise: s.advancePaise, paidPaise: s.paidPaise, balancePaise: s.balancePaise });
  }
  for (const list of out.values()) list.sort((a, b) => a.date.localeCompare(b.date) || String(a.pattiNo).localeCompare(String(b.pattiNo), 'en', { numeric: true }));
  return out;
}
// The most a farmer may be paid now: what they are owed, plus their advance not yet collected (as a payment on a Patti allows).
const farmerCap = async party => (await A.balanceOf(party)).duePaise + await A.advanceOutstanding(party.id);

// GET /veg/farmer-payout?vendorId=: every farmer (or one) with Pattis to pay: the Pattis, oldest first, their balance in all, and the most that can be paid now.
exports.unpaidPattisMap = () => unpaidPattis(null);   // every farmer's Pattis not fully paid (for the All farmers report)
exports.farmerPayoutPlan = async (req, res) => {
  const one = req.query.vendorId ? [String(req.query.vendorId)] : null, unpaid = await unpaidPattis(one);
  // A farmer with an opening balance (owed from before this system) is listed too, even with no Patti to pay.
  const withOpening = (await VegParty.find({ kind: 'supplier', openingBalancePaise: { $gt: 0 }, ...(one ? { id: { $in: one } } : {}) }).select('id').lean()).map(x => x.id);
  const parties = await VegParty.find({ id: { $in: [...new Set([...unpaid.keys(), ...withOpening])] } }).select('id name shopNo place kind active openingBalancePaise').lean();
  const farmers = [];
  for (const p of parties) {
    const pattis = unpaid.get(p.id) || [], balancePaise = pattis.reduce((t, x) => t + x.balancePaise, 0), cap = Math.max(0, await farmerCap(p));
    // What is owed beyond the Pattis still to pay: the opening balance (less anything paid on it).
    const openingPaise = p.openingBalancePaise > 0 ? Math.max(0, cap - balancePaise) : 0;
    if (!pattis.length && !openingPaise) continue;
    farmers.push({ id: p.id, name: p.name, shopNo: p.shopNo || '', place: p.place || '', pattis, balancePaise, openingPaise, openingBalancePaise: p.openingBalancePaise || 0, maxPaise: Math.min(balancePaise, cap) });
  }
  farmers.sort((a, b) => String(a.shopNo || a.name).localeCompare(String(b.shopNo || b.name), 'en', { numeric: true }));
  res.json({ farmers });
};

// POST /veg/payments/farmer-payout { date, mode, reference?, note?, requestId?, rows: [{ partyId, amount? | pattis: [{ pattiId, amount }] }] }
// Each row: an amount spread over the farmer's unpaid Pattis, oldest first, or the amount for each Patti. Never more than a Patti's balance, nor than the farmer
// can be paid. Every row is checked first; if one payment cannot be saved, the ones saved are reversed (all or nothing).
exports.farmerPayout = async (req, res) => {
  const b = req.body || {};
  if (!has(req, 'veg', 'vegpurchase')) fail('Paying farmers needs the Vegetables purchase permission', 403);
  const date = dateOf(b.date, 'The date'), mode = modeOf(b.mode), requestId = text(b.requestId, 50).replace(/[^\w-]/g, ''), by = req.user.username;
  await assertDate(req.user, 'veg', date, 'Payments');
  if (requestId) { const dup = await VegPayment.find({ requestId: { $regex: '^' + requestId + '\\.' } }).lean(); if (dup.length) return res.json({ duplicate: true, payments: dup.map(strip), totalPaise: dup.reduce((t, x) => t + x.amountPaise, 0), farmers: [] }); }
  const given = v => v != null && String(v).trim() !== '' && Number(v) !== 0;
  const rows = (Array.isArray(b.rows) ? b.rows : []).filter(r => r && (given(r.amount) || given(r.openingAmount) || (Array.isArray(r.pattis) && r.pattis.some(x => x && given(x.amount)))));
  if (!rows.length) fail('Enter what is paid to at least one farmer');
  if (rows.length > 500) fail('Too many farmers at once');
  const parties = await VegParty.find({ id: { $in: rows.map(r => String(r.partyId || '')) }, kind: 'supplier' }).lean(), byId = new Map(parties.map(p => [p.id, p]));
  const unpaid = await unpaidPattis(parties.map(p => p.id)), seen = new Set(), plan = [];
  for (const r of rows) {
    const p = byId.get(String(r.partyId || '')) || fail('A row is not a farmer. Open the list again.', 409);
    if (seen.has(p.id)) fail(`${p.name} is entered twice`); seen.add(p.id);
    const pattis = unpaid.get(p.id) || [], parts = [];
    // openingAmount: money on the farmer's opening balance (owed from before this system), paid with no Patti.
    let openingPaise = 0;
    if (given(r.openingAmount)) {
      openingPaise = money(r.openingAmount, `the opening balance amount for ${p.name}`);
      const owed = p.openingBalancePaise > 0 ? Math.max(0, Math.max(0, await farmerCap(p)) - pattis.reduce((t, x) => t + x.balancePaise, 0)) : 0;
      if (openingPaise > owed) fail(`${p.name}: only ₹${rupees(owed)} of the opening balance is left to pay`, 409);
    }
    if (!pattis.length && !openingPaise) fail(`${p.name} has no Patti to pay`, 409);
    if (!given(r.amount) && !(Array.isArray(r.pattis) && r.pattis.some(x => x && given(x.amount)))) { /* only the opening balance */ }
    else if (given(r.amount)) {   // spread oldest first
      let left = money(r.amount, `the amount for ${p.name}`);
      const total = pattis.reduce((t, x) => t + x.balancePaise, 0);
      if (left > total) fail(`${p.name}: only ₹${rupees(total)} is to be paid on their Pattis`);
      for (const x of pattis) { if (!left) break; const a = Math.min(left, x.balancePaise); parts.push({ x, amountPaise: a }); left -= a; }
    } else {
      const want = new Set();
      for (const w of r.pattis.filter(w => w && given(w.amount))) {
        const x = pattis.find(y => y.id === String(w.pattiId || '')) || fail(`${p.name}: a Patti chosen is paid already or is not theirs. Open the list again.`, 409);
        if (want.has(x.id)) fail(`${x.pattiNo} is entered twice`); want.add(x.id);
        const a = money(w.amount, `the amount for ${x.pattiNo}`);
        if (a > x.balancePaise) fail(`${x.pattiNo}: only ₹${rupees(x.balancePaise)} is to be paid`);
        parts.push({ x, amountPaise: a });
      }
    }
    const sum = parts.reduce((t, y) => t + y.amountPaise, 0) + openingPaise, cap = await farmerCap(p);
    if (sum > cap) fail(cap > 0 ? `${p.name} can be paid only ₹${rupees(cap)} now (what they are owed, less what was paid outside their Pattis)` : `Nothing is owed to ${p.name}`, 409);
    plan.push({ p, parts, sum, openingPaise });
  }
  const made = [];
  try {
    let k = 0;
    for (const f of plan) for (const y of f.parts) {
      made.push((await VegPayment.create({ no: await nextNo('vegPaySeq', 'VS'), kind: 'out', partyId: f.p.id, pattiId: y.x.id, date, amountPaise: y.amountPaise, mode,
        reference: text(b.reference), note: text(b.note, 200) || 'Farmer payment', requestId: requestId ? requestId + '.' + k++ : '', by })).toObject());
    }
    for (const f of plan.filter(x => x.openingPaise > 0)) made.push((await VegPayment.create({ no: await nextNo('vegPaySeq', 'VS'), kind: 'out', partyId: f.p.id, date, amountPaise: f.openingPaise, mode,
      reference: text(b.reference), note: text(b.note, 200) || 'Opening balance payment', requestId: requestId ? requestId + '.' + k++ : '', by })).toObject());
    // Two saves at the same moment: a Patti paid past its balance undoes this one.
    const check = await VegPatti.find({ id: { $in: plan.flatMap(f => f.parts.map(y => y.x.id)) } }).lean();
    const pays = await VegPayment.find({ pattiId: { $in: check.map(p => p.id) }, status: 'posted' }).lean();
    for (const p of check) if (A.pattiSettlement(p, pays).balancePaise < 0) fail(`${p.pattiNo} was paid a moment ago. Open the list again.`, 409);
    await settlePhase(check.map(p => p.id), by);
  } catch (e) {
    for (const p of made) await VegPayment.updateOne({ id: p.id }, { $set: { status: 'reversed', reversedDate: today(), reverseReason: 'Farmer payment not saved', reversedBy: by } });
    throw e;
  }
  const farmers = plan.map(f => ({ partyId: f.p.id, name: f.p.name, shopNo: f.p.shopNo || '', place: f.p.place || '', totalPaise: f.sum, openingPaidPaise: f.openingPaise,
    pattis: f.parts.map(y => ({ pattiId: y.x.id, pattiNo: y.x.pattiNo, date: y.x.date, netPaise: y.x.netPaise, amountPaise: y.amountPaise, balanceBeforePaise: y.x.balancePaise, balanceAfterPaise: y.x.balancePaise - y.amountPaise })) }));
  const totalPaise = made.reduce((t, p) => t + p.amountPaise, 0);
  res.locals.audit = { next: { date, mode, farmers: plan.length, totalPaise, payments: made.map(p => p.no), lines: farmers.map(f => `${f.shopNo ? f.shopNo + ' · ' : ''}${f.name} ₹${rupees(f.totalPaise)}: ${f.pattis.map(x => `${x.pattiNo} ₹${rupees(x.amountPaise)}`).join(', ')}`) } };
  res.status(201).json({ payments: made.map(strip), totalPaise, date, mode, reference: text(b.reference), farmers });
};

// POST /veg/payments { kind: in|out, partyId, invoiceId? | pattiId? | transportId?, lineIds? (with invoiceId), amount, mode, date?, reference?, note?, requestId?, advance? }
// lineIds: the vegetables of the invoice this money is for (a customer pays some vegetables in cash and keeps the rest on credit); each line is paid once.
// in: from a customer (against one invoice, or what they owe overall); out: to a vendor (a Patti, or overall) or a transport company (a
// consignment, or overall). Never more than is owed (or than the invoice's balance), unless an approver records an advance on purpose.
exports.createPayment = async (req, res) => {
  const b = req.body, kind = ['in', 'out'].includes(b.kind) ? b.kind : fail('Choose money received or money paid'), requestId = text(b.requestId, 60);
  if (kind === 'out' && !has(req, 'veg', 'vegpurchase')) fail('Paying vendors and transport needs the Vegetables purchase permission', 403);
  if (kind === 'in' && !has(req, 'veg', 'vegsell', 'vegcollect', 'vegdesk')) fail('Taking money from customers needs the Vegetables selling or collection permission', 403);
  if (requestId) { const dup = await VegPayment.findOne({ requestId }).lean(); if (dup) return res.json({ ...strip(dup), duplicate: true }); }
  const party = await VegParty.findOne({ id: String(b.partyId || '') }).lean();
  if (!party || (kind === 'in' ? party.kind !== 'customer' : party.kind === 'customer')) fail(kind === 'in' ? 'Choose the customer' : 'Choose the vendor or transport company');
  const date = dateOf(b.date), amountPaise = money(b.amount, 'the amount'), mode = modeOf(b.mode), link = {};
  if (kind === 'in') await assertPayDate(req.user, date, mode); else await assertDate(req.user, 'veg', date, 'Payments');
  let cap = (await A.balanceOf(party)).duePaise, what = kind === 'in' ? 'the customer owes' : 'is owed', invLeft = 0;
  if (b.invoiceId) {
    const inv = await VegInvoice.findOne({ id: String(b.invoiceId) }).lean();
    if (!inv || inv.customerId !== party.id || inv.status !== 'posted' || kind !== 'in') fail('That is not a posted invoice of this customer');
    const [paid, cred] = await Promise.all([VegPayment.find({ invoiceId: inv.id, status: 'posted' }).lean(), VegReturn.find({ invoiceId: inv.id, status: 'posted' }).lean()]);
    invLeft = inv.totalPaise - paid.reduce((s, p) => s + p.amountPaise, 0) - cred.reduce((s, r) => s + r.amountPaise, 0);
    cap = Math.min(cap, invLeft); what = `${inv.invoiceNo} still owes`;
    link.invoiceId = inv.id;
    const want = [...new Set((Array.isArray(b.lineIds) ? b.lineIds : []).map(String).filter(Boolean))];
    if (want.length) {
      const lines = want.map(id => inv.lines.find(l => l.lineId === id) || fail('That vegetable is not on this bill. Open the bill again.', 400));
      const taken = new Set(paid.flatMap(p => p.lineIds || [])), again = lines.find(l => taken.has(l.lineId));
      if (again) fail(`${again.itemName} on ${inv.invoiceNo} is already paid`, 409, { code: 'line_paid' });
      link.lineIds = want; link.forText = 'For ' + lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)} kg`).join(', ');
    }
  }
  if (b.pattiId) {
    const p = await VegPatti.findOne({ id: String(b.pattiId) }).lean();
    if (!p || p.vendorId !== party.id || p.status !== 'confirmed' || kind !== 'out') fail('That is not a confirmed Patti of this vendor');
    // Against a Patti: at most its balance payable (net − advance collected − paid on it), and what the vendor is owed leaving their uncollected advance aside.
    const s = A.pattiSettlement(p, await VegPayment.find({ pattiId: p.id }).lean());
    cap = Math.min(cap + await A.advanceOutstanding(party.id), s.balancePaise); what = `${p.pattiNo} still has to be paid`;
    link.pattiId = p.id;
  }
  if (b.transportId) {
    const t = await VegTransport.findOne({ id: String(b.transportId) }).lean();
    if (!t || t.companyId !== party.id || t.status === 'cancelled' || kind !== 'out') fail('That is not a consignment of this transport company');
    link.transportId = t.id;
  }
  const advance = !!b.advance;
  if (advance && !has(req, 'vegapprove')) fail('Only an approver can record an advance', 403);
  if (amountPaise > cap && !advance) fail(cap > 0 ? `That is more than ${what} (₹${rupees(cap)})` : `Nothing ${kind === 'in' ? 'is owed by this customer' + (link.invoiceId ? ' on this invoice' : '') : 'is owed to them'}`);
  let p;
  try {
    const { forText, ...keep } = link;   // forText: the note only
    p = await VegPayment.create({ no: await nextNo(kind === 'in' ? 'vegReceiptSeq' : 'vegPaySeq', kind === 'in' ? 'VR' : 'VS'), kind, partyId: party.id, ...keep, date, amountPaise, mode,
      reference: text(b.reference), note: (text(b.note, 200) || (advance ? 'Advance' : link.forText || '')).slice(0, 200), advance: advance && kind === 'out' && party.kind === 'supplier' && !link.pattiId, requestId, by: req.user.username });
  } catch (e) { if (e.code === 11000 && requestId) return res.json({ ...strip(await VegPayment.findOne({ requestId }).lean()), duplicate: true }); throw e; }
  if (link.pattiId) await settlePhase([link.pattiId], req.user.username);
  // An advance to a farmer: set against their Pattis still to be paid at once (oldest first); the rest stays as their advance.
  let applied = null;
  if (p.advance) applied = await applyAdvance(party.id, req.user.username, `Advance ${p.no} set against the Patti`);
  // An invoice paid in part: the rest is carried into the customer's past balance.
  if (link.invoiceId && !advance && amountPaise < invLeft) await carry(link.invoiceId, invLeft - amountPaise, date, p.id);
  res.locals.audit = { entityId: p.id, next: { no: p.no, kind, party: party.name, amountPaise, mode, date, ...link, advance, ...(link.invoiceId && amountPaise < invLeft ? { carriedPaise: invLeft - amountPaise } : {}) } };
  res.status(201).json({ ...strip(p.toObject()), ...(applied ? { applied } : {}) });
};

// GET /veg/payments?from&to&kind&partyId: money in and out, newest first, with totals by mode.
exports.listPayments = async (req, res) => {
  const { from, to } = rangeOf(req.query, 7), f = { date: { $gte: from, $lte: to } };
  if (['in', 'out'].includes(req.query.kind)) f.kind = req.query.kind;
  if (req.query.partyId) f.partyId = String(req.query.partyId);
  if (deskOnly(req) || req.user.collectorOnly) { f.by = req.user.username; f.kind = 'in'; }   // the front desk and a collector login see only the money they took themselves
  const pays = await VegPayment.find(f).sort({ date: -1, _id: -1 }).limit(2000).lean();
  const [names, invs] = await Promise.all([VegParty.find({ id: { $in: [...new Set(pays.map(p => p.partyId).filter(Boolean))] } }).select('id name kind shopNo').lean(),
    VegInvoice.find({ id: { $in: pays.map(p => p.invoiceId).filter(Boolean) } }).select('id invoiceNo').lean()]);
  const by = new Map(names.map(p => [p.id, p])), inv = new Map(invs.map(i => [i.id, i.invoiceNo]));
  const pattis = new Map((await VegPatti.find({ id: { $in: [...new Set(pays.map(p => p.pattiId).filter(Boolean))] } }).select('id pattiNo date').lean()).map(x => [x.id, x]));   // the Patti a payment was made on: its number and date
  // Money in is either a CASH BILL (paid at the counter, on the shop's "CASH BILL" customer) or a collection from a customer (day collection, receipts).
  const isCash = p => p.kind === 'in' && ((by.get(p.partyId) || {}).shopNo === 'CASH' && (by.get(p.partyId) || {}).name === 'CASH BILL');
  const ins = pays.filter(p => p.kind === 'in');
  // Vehicle rent paid (an expense, Vehicle rent, in cash from the retail cash sales or by any mode) is money paid out too: listed here with its mode, and counted in Paid out.
  const rents = req.query.kind === 'in' || req.query.partyId || deskOnly(req) || req.user.collectorOnly ? [] : (await VegExpense.find({ date: f.date, $or: [{ loadInvoiceId: { $ne: '' } }, { 'rentLoads.0': { $exists: true } }] }).sort({ date: -1, _id: -1 }).lean())
    .map(e => ({ ...strip(e), kind: 'out', partyId: '', party: e.payee || 'Vehicle rent', partyKind: 'rent', invoiceNo: '', mode: e.mode, reference: '', note: e.note, source: '', expense: true, status: e.status === 'posted' ? 'posted' : 'reversed' }));
  const rows = [...pays.map(p => ({ ...strip(p), party: (by.get(p.partyId) || {}).name || 'Walk-in', partyKind: (by.get(p.partyId) || {}).kind || '', invoiceNo: inv.get(p.invoiceId) || '', pattiNo: (pattis.get(p.pattiId) || {}).pattiNo || '', pattiDate: (pattis.get(p.pattiId) || {}).date || '', source: p.kind === 'in' ? (isCash(p) ? 'cashbill' : 'collection') : '' })), ...rents]
    .sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : String(y.createdAt || '') < String(x.createdAt || '') ? -1 : 1));
  res.json({ from, to, payments: rows,
    totals: { in: V.byMode(ins), out: V.byMode([...pays.filter(p => p.kind === 'out'), ...rents]), collection: V.byMode(ins.filter(p => !isCash(p))), cashBill: V.byMode(ins.filter(isCash)), rent: V.byMode(rents) } });
};

// POST /veg/payments/:id/reverse { reason }: a payment entered wrongly: by its maker the same day, or an approver.
exports.reversePayment = async (req, res) => {
  const p = await VegPayment.findOne({ id: String(req.params.id) }).lean() || fail('No such payment', 404), reason = reasonOf(req.body.reason);
  if (p.status !== 'posted') fail('This payment is already reversed', 409);
  if (p.kind === 'in' && !p.partyId) fail('This is the payment of a walk-in bill. Cancel the bill instead', 409);
  const mine = p.by === req.user.username && p.createdAt && dayOf(p.createdAt) === today();
  // Collection and sales staff only take money: correcting it is the admin's (an approver, or a manager their own of today); an earlier day needs the Super Admin's approval.
  if (!has(req, 'vegapprove') && !(mine && (has(req, 'veg') || (p.kind === 'in' && has(req, 'vegsell', 'vegcollect', 'vegdesk')))) && !require('../services/vegInput').dayEdit(req, p.date)) fail('Only the Vegetable admin can reverse this payment', 403);
  await assertDate(req.user, 'veg', p.date, 'Reversing payments');
  if (isAdvance(p)) { const pending = await A.advanceOutstanding(p.partyId, { raw: true }); if (p.amountPaise > pending) fail(`The Pattis already took back part of this farmer's advances: only ₹${rupees(Math.max(0, pending))} is pending, so this advance of ₹${rupees(p.amountPaise)} cannot be deleted. Change its amount instead.`, 409, { code: 'advance_collected' }); }
  const done = await VegPayment.findOneAndUpdate({ id: p.id, status: 'posted' }, { $set: { status: 'reversed', reversedDate: today(), reverseReason: reason, reversedBy: req.user.username } }, { new: true }).lean();
  if (!done) fail('This payment is already reversed', 409);
  if (p.invoiceId) await uncarry(p.id);   // the invoice it paid in part is back in the invoice-wise list
  if (p.pattiId) await settlePhase([p.pattiId], req.user.username);
  res.locals.audit = { previous: { status: 'posted', amountPaise: p.amountPaise }, next: { status: 'reversed' }, reason };
  res.json(strip(done));
};

// PUT /veg/payments/:id { amount, date, mode, reference?, note?, reason }: a payment made to a farmer or transport company, or money received from a customer (not against a bill), put right in place (same number), with a reason:
// by its maker the same day, or an approver (the same people who may reverse it). Against a Patti it is never more than the Patti's balance (without this payment).
// To delete it, reverse it. An advance is changed on the farmer's advances list; money received from customers is reversed and entered again.
exports.editPayment = async (req, res) => {
  const b = req.body || {}, p = await VegPayment.findOne({ id: String(req.params.id) }).lean() || fail('No such payment', 404), reason = reasonOf(b.reason);
  if (p.status !== 'posted') fail('This payment is reversed already', 409);
  if (!p.partyId) fail('This is the payment of a walk-in bill. Cancel the bill instead', 409);
  const receipt = p.kind === 'in';
  if (receipt && (p.invoiceId || (p.lineIds || []).length || p.mode === 'deduction')) fail('A receipt against a bill, or a deduction, is reversed and entered again', 409);
  if (!receipt && isAdvance(p)) fail('An advance is changed on the farmer\'s advances list', 409);
  const mine = p.by === req.user.username && p.createdAt && dayOf(p.createdAt) === today();
  if (!has(req, 'vegapprove') && !(mine && (receipt ? has(req, 'veg', 'vegsell', 'vegcollect', 'vegdesk') : has(req, 'veg', 'vegpurchase'))) && !require('../services/vegInput').dayEdit(req, p.date)) fail('Only the Vegetable admin can change this payment', 403);
  const amountPaise = money(b.amount, 'the amount'), date = dateOf(b.date || p.date, 'The date', { ahead: 1 }), mode = modeOf(b.mode || p.mode);
  if (mode === 'deduction') fail('Choose how the money was paid');
  await assertDate(req.user, 'veg', p.date, 'Changing payments'); if (date !== p.date) await assertDate(req.user, 'veg', date, 'Changing payments');
  if (receipt) {
    // Money received from a customer: never more than they owed (what they owe now, with this receipt not counted).
    const party = await VegParty.findOne({ id: p.partyId }).lean() || fail('No such customer', 404), owes = (await A.balanceOf(party)).duePaise + p.amountPaise;
    if (amountPaise > owes) fail(`The customer owes only ₹${rupees(Math.max(0, owes))} (with this receipt)`, 409);
  } else if (p.pattiId) {
    const patti = await VegPatti.findOne({ id: p.pattiId }).lean();
    if (!patti || patti.status !== 'confirmed') fail('That Patti is not confirmed any more', 409);
    const without = A.pattiSettlement(patti, (await VegPayment.find({ pattiId: patti.id }).lean()).filter(x => x.id !== p.id));
    if (amountPaise > without.balancePaise) fail(`${patti.pattiNo}: at most ₹${rupees(without.balancePaise)} can be paid on it`, 409);
  } else if (amountPaise > p.amountPaise) fail('A payment not made against a Patti can only be made less here. Enter the rest as a new payment', 409);
  const next = { amountPaise, date, mode, reference: b.reference === undefined ? p.reference : text(b.reference), note: b.note === undefined ? p.note : text(b.note, 200), editedBy: req.user.username, editedAt: new Date().toISOString(), editReason: reason };
  const done = await VegPayment.findOneAndUpdate({ id: p.id, status: 'posted', amountPaise: p.amountPaise }, { $set: next }, { new: true }).lean();
  if (!done) fail('This payment was changed a moment ago. Open it again.', 409);
  if (p.pattiId) await settlePhase([p.pattiId], req.user.username);
  res.locals.audit = { entityId: p.id, previous: { no: p.no, amountPaise: p.amountPaise, date: p.date, mode: p.mode, reference: p.reference, note: p.note }, next: { no: p.no, amountPaise, date, mode, reference: next.reference, note: next.note }, reason };
  res.json(strip(done));
};

// ---- A farmer's advances: listed, changed and deleted (an approver). What Pattis already took back of them is never undone: an advance is not made less
// than that, nor deleted while the farmer would then owe it back.
const isAdvance = p => p && p.kind === 'out' && (p.advance || (p.note === 'Advance' && !p.pattiId && !p.transportId));
// GET /veg/parties/:id/advances: the farmer's advances (newest first), what is given, what the Pattis took back and what is pending.
exports.advances = async (req, res) => {
  const party = await VegParty.findOne({ id: String(req.params.id), kind: 'supplier' }).lean() || fail('No such farmer', 404);
  const list = (await VegPayment.find({ partyId: party.id, kind: 'out', status: 'posted' }).sort({ date: -1, _id: -1 }).lean()).filter(isAdvance);
  const given = list.reduce((t, p) => t + p.amountPaise, 0), pending = await A.advanceOutstanding(party.id, { raw: true });
  res.json({ farmer: { id: party.id, name: party.name }, advances: list.map(strip), givenPaise: given, collectedPaise: given - pending, pendingPaise: pending });
};
// PUT /veg/payments/:id/advance { amount, date, mode, reference?, note?, reason }: an advance given wrongly is put right in place (same number), with a reason.
exports.editAdvance = async (req, res) => {
  const b = req.body || {}, p = await VegPayment.findOne({ id: String(req.params.id) }).lean() || fail('No such payment', 404);
  if (!isAdvance(p) || p.status !== 'posted') fail('Only an advance not reversed is changed here', 409);
  const reason = reasonOf(b.reason), amountPaise = money(b.amount, 'the advance'), date = dateOf(b.date || p.date), mode = modeOf(b.mode || p.mode);
  await assertDate(req.user, 'veg', p.date, 'Changing payments'); if (date !== p.date) await assertDate(req.user, 'veg', date, 'Changing payments');
  const pending = await A.advanceOutstanding(p.partyId, { raw: true });
  if (amountPaise < p.amountPaise - pending) fail(`The Pattis already took back ₹${rupees(p.amountPaise - pending)} of this farmer's advances: the advance cannot be less than that`, 409, { code: 'advance_collected' });
  const next = { amountPaise, date, mode, reference: b.reference === undefined ? p.reference : text(b.reference), note: b.note === undefined ? p.note : text(b.note, 200) || 'Advance', editedBy: req.user.username, editedAt: new Date().toISOString(), editReason: reason };
  const done = await VegPayment.findOneAndUpdate({ id: p.id, status: 'posted', amountPaise: p.amountPaise }, { $set: next }, { new: true }).lean();
  if (!done) fail('This advance was changed a moment ago. Open it again.', 409);
  res.locals.audit = { entityId: p.id, previous: { no: p.no, amountPaise: p.amountPaise, date: p.date, mode: p.mode, reference: p.reference, note: p.note }, next: { no: p.no, amountPaise, date, mode: next.mode, reference: next.reference, note: next.note }, reason };
  res.json(strip(done));
};

// GET /veg/dues: every customer who owes us, every vendor and transport company we owe, the most first.
exports.dues = async (req, res) => {
  const all = await A.partiesWithBalances({});
  const trays = await S.trayTotals({});
  // A vendor's advance: what was given ahead of Pattis, what their confirmed Pattis took back, and what is still to be taken back.
  const adv = new Map();
  if (!req.user.collectorOnly) {
    const [advPays, advPattis] = await Promise.all([VegPayment.find({ kind: 'out', status: 'posted', $or: [{ advance: true }, { note: 'Advance', pattiId: { $in: ['', null] }, transportId: { $in: ['', null] } }] }).select('partyId amountPaise').lean(),
      VegPatti.find({ status: 'confirmed', advancePaise: { $gt: 0 } }).select('vendorId advancePaise').lean()]);
    for (const x of advPays) { const a = adv.get(x.partyId) || { given: 0, collected: 0 }; a.given += x.amountPaise; adv.set(x.partyId, a); }
    for (const x of advPattis) { const a = adv.get(x.vendorId) || { given: 0, collected: 0 }; a.collected += x.advancePaise; adv.set(x.vendorId, a); }
  }
  const advOf = id => { const a = adv.get(id) || { given: 0, collected: 0 }; return { advanceGivenPaise: a.given, advanceCollectedPaise: a.collected, advancePaise: Math.max(0, a.given - a.collected) }; };
  // Dues leaves farmer advances out completely: an advance paid is not taken off what we owe here (it is settled on the Patti).
  const pick = k => all.map(p => (k === 'supplier' && p.kind === k ? { ...p, duePaise: p.duePaise + advOf(p.id).advanceGivenPaise } : p)).filter(p => p.kind === k && p.duePaise !== 0).map(p => ({ ...strip(p), trays: trays.byParty[p.id] || 0 })).sort((a, b) => b.duePaise - a.duePaise);
  const only = req.user.collectorOnly;   // a collector login sees only what customers owe
  const customers = pick('customer'), vendors = only ? [] : pick('supplier'), transport = only ? [] : pick('transport'), sum = xs => xs.filter(p => p.duePaise > 0).reduce((s, p) => s + p.duePaise, 0);
  res.json({ customers, vendors, transport, totals: { receivablePaise: sum(customers), vendorsPaise: sum(vendors), transportPaise: sum(transport) }, shop: await S.shopHeading() });   // shop: the printed list's heading, as on the bill
};

// ---------------- Expenses

// GET /veg/expenses?from&to&category
exports.listExpenses = async (req, res) => {
  const { from, to } = rangeOf(req.query, 31), f = { date: { $gte: from, $lte: to } };
  if (req.query.category) f.category = String(req.query.category);
  const rows = await VegExpense.find(f).sort({ date: -1, _id: -1 }).limit(2000).lean(), live = rows.filter(x => x.status === 'posted');
  const byCat = new Map(); for (const x of live) byCat.set(x.category, (byCat.get(x.category) || 0) + x.amountPaise);
  res.json({ from, to, expenses: rows.map(strip), totals: { amountPaise: live.reduce((s, x) => s + x.amountPaise, 0), byCategory: [...byCat.entries()].map(([category, amountPaise]) => ({ category, amountPaise })) },
    categories: (await S.vegSettings()).expenseCategories });
};
// POST /veg/expenses { date?, category, amount, mode, payee?, note? }
exports.createExpense = async (req, res) => {
  const b = req.body, settings = await S.vegSettings(), category = text(b.category, 40);
  if (!settings.expenseCategories.includes(category)) fail('Choose a category (Settings lists them)');
  const x = await VegExpense.create({ no: (await S.nextVegNo('expense')).no, date: dateOf(b.date), category, amountPaise: money(b.amount, 'the amount'), mode: modeOf(b.mode), payee: text(b.payee), note: text(b.note, 200), by: req.user.username });
  res.locals.audit = { entityId: x.id, next: { no: x.no, category, amountPaise: x.amountPaise, mode: x.mode } };
  res.status(201).json(strip(x.toObject()));
};
// POST /veg/expenses/:id/reverse { reason }: by its maker the same day, or an approver.
exports.reverseExpense = async (req, res) => {
  const x = await VegExpense.findOne({ id: String(req.params.id) }).lean() || fail('No such expense', 404), reason = reasonOf(req.body.reason);
  if (x.status !== 'posted') fail('Already reversed', 409);
  if (!has(req, 'vegapprove') && !(x.by === req.user.username && dayOf(x.createdAt) === today()) && !require('../services/vegInput').dayEdit(req, x.date)) fail('Only an approver can reverse this expense', 403);
  const done = await VegExpense.findOneAndUpdate({ id: x.id, status: 'posted' }, { $set: { status: 'reversed', reversedAt: today(), reverseReason: reason, reversedBy: req.user.username } }, { new: true }).lean();
  if (!done) fail('Already reversed', 409);
  res.locals.audit = { previous: { status: 'posted', amountPaise: x.amountPaise }, next: { status: 'reversed' }, reason };
  res.json(strip(done));
};

// ---- Invoice-wise collection from a customer: what each unpaid invoice still owes, and the past balance (what the customer owes that no invoice of theirs explains:
// their opening balance, old entries). One receipt can pay part of several invoices and part of the past balance; whatever is not paid stays owing and is the
// "Old Balance" of their next bill (balances are always worked out from the records, never typed over).
async function duesOf(party) {
  // An invoice paid in part was carried into the past balance (carriedPaise): it is not listed again, what is left on it is in the past balance.
  const [invs, pays, rets, bal] = await Promise.all([VegInvoice.find({ customerId: party.id, status: 'posted', carriedPaise: { $in: [0, null] } }).sort({ date: 1, _id: 1 }).lean(),
    VegPayment.find({ partyId: party.id, kind: 'in', status: 'posted', invoiceId: { $ne: '' } }).select('invoiceId amountPaise').lean(),
    VegReturn.find({ partyId: party.id, kind: 'customer', status: 'posted', invoiceId: { $ne: '' } }).select('invoiceId amountPaise').lean(), A.balanceOf(party)]);
  const paid = new Map(), cred = new Map();
  for (const p of pays) paid.set(p.invoiceId, (paid.get(p.invoiceId) || 0) + p.amountPaise);
  for (const r of rets) cred.set(r.invoiceId, (cred.get(r.invoiceId) || 0) + r.amountPaise);
  // lines: the bill's vegetables sold by the kg (a vegetable-wise less is ₹ per kg off them), one per vegetable and rate, as printed.
  const kgLines = i => { const m = new Map(); for (const l of i.lines || []) { if (l.byBox || !(l.qtyMilli > 0)) continue; const k = l.itemId + '|' + (l.ratePaise || 0), g = m.get(k);
    if (g) { g.qtyMilli += l.qtyMilli; g.lineIds.push(l.lineId); } else m.set(k, { lineId: l.lineId, lineIds: [l.lineId], itemName: l.itemName, qtyMilli: l.qtyMilli, ratePaise: l.ratePaise || 0 }); } return [...m.values()]; };
  const invoices = invs.map(i => ({ id: i.id, invoiceNo: i.invoiceNo, date: i.date, lines: kgLines(i), totalPaise: i.totalPaise, paidPaise: (paid.get(i.id) || 0) + (cred.get(i.id) || 0), balancePaise: Math.max(0, i.totalPaise - (paid.get(i.id) || 0) - (cred.get(i.id) || 0)) }))
    .filter(i => i.balancePaise > 0);
  const totalDuePaise = Math.max(0, bal.duePaise || 0), onInvoices = invoices.reduce((s, i) => s + i.balancePaise, 0);
  return { invoices, totalDuePaise, onInvoices, pastPaise: Math.max(0, totalDuePaise - onInvoices) };
}
// GET /veg/collect-plan?customerId
exports.collectPlan = async (req, res) => {
  const party = await VegParty.findOne({ id: String(req.query.customerId || ''), kind: 'customer' }).lean() || fail('Choose the customer');
  const d = await duesOf(party);
  res.json({ customer: { id: party.id, name: party.name, shopNo: party.shopNo }, ...d });
};
// GET /veg/collect-summary?customerId&date: one customer's account for the collection desk, as on the day (default today): the opening balance, the bills after it up to that day,
// what was collected (and deducted) on each earlier day, the total outstanding before that day's collection, that day's collection and deduction, and what is pending after it.
// Cancelled and reversed records are left out. Money or bills dated after the day are not counted.
exports.collectSummary = async (req, res) => {
  const party = await VegParty.findOne({ id: String(req.query.customerId || ''), kind: 'customer' }).lean() || fail('Choose the customer');
  const date = req.query.date ? dateOf(req.query.date, 'The date', { ahead: 1 }) : today();
  const rows = (await A.ledgerOf(party)).filter(r => r.live && r.type !== 'opening' && r.date <= date);
  const openingPaise = party.openingBalancePaise || 0;
  const invoices = rows.filter(r => r.type === 'invoice').map(r => ({ date: r.date, no: r.ref, amountPaise: r.debitPaise, items: r.note }));
  const returns = rows.filter(r => r.type === 'return').map(r => ({ date: r.date, no: r.ref, amountPaise: r.creditPaise }));
  const cash = rows.filter(r => r.type === 'receipt' || r.type === 'deduction');
  const byDay = new Map();
  for (const r of cash.filter(x => x.date < date)) { const d = byDay.get(r.date) || { date: r.date, receivedPaise: 0, deductionPaise: 0 }; d[r.type === 'deduction' ? 'deductionPaise' : 'receivedPaise'] += r.creditPaise; byDay.set(r.date, d); }
  const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
  const todays = cash.filter(x => x.date === date);
  const earlier = sum([...byDay.values()], d => d.receivedPaise + d.deductionPaise);
  const outstandingPaise = openingPaise + sum(invoices, i => i.amountPaise) - sum(returns, r => r.amountPaise) - earlier;
  const todayReceivedPaise = sum(todays.filter(x => x.type === 'receipt'), x => x.creditPaise), todayDeductionPaise = sum(todays.filter(x => x.type === 'deduction'), x => x.creditPaise);
  res.json({ customer: { id: party.id, name: party.name, shopNo: party.shopNo, phone: party.phone || '' }, date, openingPaise, invoices, returns, collectedByDay: [...byDay.values()].sort((a, b) => (a.date < b.date ? -1 : 1)),
    outstandingPaise, today: { receivedPaise: todayReceivedPaise, deductionPaise: todayDeductionPaise, receipts: todays.map(x => ({ no: x.ref, type: x.type, amountPaise: x.creditPaise, note: x.note })) },
    pendingPaise: outstandingPaise - todayReceivedPaise - todayDeductionPaise });
};
// POST /veg/payments/collect { partyId, date?, mode, reference?, note?, requestId?, invoices: [{ invoiceId, amount?, less?: [{ lineId, perKg }] }], past?: amount }
// One receipt: a payment against each invoice named (never more than that invoice still owes) and one against the past balance (never more than it is). Everything is checked
// before anything is saved.
exports.collect = async (req, res) => {
  const b = req.body;
  if (!has(req, 'veg', 'vegsell', 'vegcollect', 'vegdesk')) fail('Taking money from customers needs the Vegetables selling or collection permission', 403);
  const party = await VegParty.findOne({ id: String(b.partyId || ''), kind: 'customer' }).lean() || fail('Choose the customer');
  const date = dateOf(b.date), mode = modeOf(b.mode), requestId = text(b.requestId, 60);
  await assertPayDate(req.user, date, mode);
  if (requestId) { const dup = await VegPayment.find({ requestId: { $regex: '^' + requestId.replace(/[^\w-]/g, '') + '(\\.|$)' } }).lean(); if (dup.length) return res.json({ payments: dup.map(strip), duplicate: true }); }
  const d = await duesOf(party), byId = new Map(d.invoices.map(i => [i.id, i]));
  const parts = [], given = v => v !== '' && v != null && Number(v) !== 0;
  for (const x of Array.isArray(b.invoices) ? b.invoices : []) {
    // less: [{ lineId, perKg }]: a vegetable-wise less, ₹ per kg off a vegetable of the bill (kg × ₹ per kg, to the paisa), taken off what the invoice owes with no money.
    const lessIn = (Array.isArray(x.less) ? x.less : []).filter(y => y && given(y.perKg));
    if (!given(x.amount) && !lessIn.length) continue;
    const inv = byId.get(String(x.invoiceId)) || fail('That invoice has nothing left to pay');
    if (parts.some(p => p.invoiceId === inv.id)) fail(`${inv.invoiceNo} is listed twice`);
    const amountPaise = given(x.amount) ? money(x.amount, `the amount for ${inv.invoiceNo}`) : 0, lessLines = [];
    for (const y of lessIn) {
      const l = inv.lines.find(z => z.lineId === String(y.lineId)) || fail(`${inv.invoiceNo}: that vegetable is not on the bill (or is sold by the box). Open the list again.`, 409);
      if (lessLines.some(z => z.lineId === l.lineId)) fail(`${inv.invoiceNo}: ${l.itemName} is listed twice`);
      const perKgPaise = money(y.perKg, `the less per kg for ${l.itemName}`);
      if (l.ratePaise && perKgPaise > l.ratePaise) fail(`${inv.invoiceNo}: the less for ${l.itemName} is more than its rate (₹${rupees(l.ratePaise)} per kg)`);
      lessLines.push({ lineId: l.lineId, itemName: l.itemName, qtyMilli: l.qtyMilli, perKgPaise, amountPaise: Math.round(l.qtyMilli * perKgPaise / 1000) });
    }
    const lessPaise = lessLines.reduce((t, z) => t + z.amountPaise, 0);
    if (!amountPaise && !lessPaise) continue;   // a less too small to come to a paisa
    if (amountPaise + lessPaise > inv.balancePaise) fail(`${inv.invoiceNo} still owes only ₹${rupees(inv.balancePaise)}${lessPaise ? ` (paid and less together; less ₹${rupees(lessPaise)})` : ''}`);
    // Paid in part (money): the rest is carried into the past balance. A less alone (no money) leaves the invoice in the list, owing the rest.
    const leftPaise = amountPaise ? inv.balancePaise - amountPaise - lessPaise : 0;
    parts.push({ invoiceId: inv.id, amountPaise, lessPaise, lessLines, label: inv.invoiceNo + (leftPaise > 0 ? ' (part; the rest carried to the past balance)' : ''), leftPaise });
  }
  // A less (deduction): the same people and days as the Day collection's deduction.
  if (parts.some(p => p.lessPaise)) {
    if (require('../services/pastDate').superFor(req.user, 'veg')) { /* any day */ }
    else if (!has(req, 'vegapprove')) fail('Only the Super Admin, the Vegetable Head, the Vegetable Admin and the Vegetable Manager can enter a less', 403, { code: 'deduction_not_allowed' });
    else if (date !== today()) fail(`A less is entered on the day itself only (today, ${today().split('-').reverse().join('/')}): ask the Super Admin or the Vegetable Head for ${date.split('-').reverse().join('/')}`, 403, { code: 'deduction_day_only' });
  }
  if (b.past !== '' && b.past != null && Number(b.past) !== 0) {
    const amountPaise = money(b.past, 'the amount for the past balance');
    if (amountPaise > d.pastPaise) fail(d.pastPaise > 0 ? `The past balance is only ₹${rupees(d.pastPaise)}` : 'There is no past balance to pay');
    parts.push({ invoiceId: '', amountPaise, label: 'Past balance' });
  }
  if (!parts.length) fail('Enter what is paid (or a less) on at least one invoice or the past balance');
  const total = parts.reduce((s, p) => s + p.amountPaise, 0), lessTotal = parts.reduce((s, p) => s + (p.lessPaise || 0), 0);
  if (total + lessTotal > d.totalDuePaise) fail(`That is more than the customer owes (₹${rupees(d.totalDuePaise)})`);
  const made = [];
  try {
    let k = 0;
    const rid = () => (requestId ? requestId.replace(/[^\w-]/g, '') + (k++ ? '.' + (k - 1) : '') : '');
    for (const p of parts) {
      let last = null;
      if (p.amountPaise) made.push(last = (await VegPayment.create({ no: await nextNo('vegReceiptSeq', 'VR'), kind: 'in', partyId: party.id, invoiceId: p.invoiceId, date, amountPaise: p.amountPaise, mode, reference: text(b.reference),
        note: (text(b.note, 150) ? text(b.note, 150) + ' · ' : '') + p.label, requestId: rid(), by: req.user.username })).toObject());
      // The vegetable-wise less: its own entry on the invoice (mode deduction, no money), with each vegetable's ₹ per kg.
      if (p.lessPaise) made.push(last = (await VegPayment.create({ no: await nextNo('vegReceiptSeq', 'VR'), kind: 'in', partyId: party.id, invoiceId: p.invoiceId, date, amountPaise: p.lessPaise, mode: 'deduction', reference: '',
        note: ('Less · ' + p.lessLines.map(z => `${z.itemName} ₹${rupees(z.perKgPaise)}/kg`).join(', ')).slice(0, 200), lessLines: p.lessLines, requestId: rid(), by: req.user.username })).toObject());
      if (p.invoiceId && p.leftPaise > 0) await carry(p.invoiceId, p.leftPaise, date, last.id);   // paid in part: the rest goes into the past balance
    }
  } catch (e) {
    for (const p of made) { await VegPayment.updateOne({ id: p.id }, { $set: { status: 'reversed', reversedDate: today(), reverseReason: 'Receipt not saved', reversedBy: req.user.username } }); await uncarry(p.id); }
    throw e;
  }
  res.locals.audit = { next: { customer: party.name, totalPaise: total, lessPaise: lessTotal, mode, date, receipts: made.map(p => p.no), lines: parts.map(p => `${p.label} ${p.amountPaise}${p.lessPaise ? ` + less ${p.lessPaise} (${p.lessLines.map(z => `${z.itemName} ${z.perKgPaise}/kg`).join(', ')})` : ''}`) } };
  const carried = parts.reduce((s, p) => s + (p.leftPaise > 0 ? p.leftPaise : 0), 0);
  res.status(201).json({ payments: made.map(strip), totalPaise: total, lessPaise: lessTotal, left: { invoicesPaise: d.onInvoices - parts.filter(p => p.invoiceId).reduce((s, p) => s + p.amountPaise + (p.lessPaise || 0), 0) - carried, pastPaise: d.pastPaise - parts.filter(p => !p.invoiceId).reduce((s, p) => s + p.amountPaise, 0) + carried, carriedPaise: carried } });
};
