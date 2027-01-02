// The simple "Chit" menu: groups (name, number, chit value, starting, ending and auction date) and their members (name and phone, kept apart). A member is one person who can be
// assigned to several groups. Reading needs any auction permission; changing needs the 'auction' permission. Self-contained: nothing here touches the Auction chit groups.
const { ChitGroup, ChitMember, ChitAuction, ChitAdvance, ChitPayment, ChitExit, ChitPayout, ChitExcessPayback, ChitWallet, ChitCompanyEntry, ChitBadDebt, ChitCashDraw, ChitRemark, CashHandover, CashTxn, Setting } = require('../models');
const company = require('../services/chitCompany');
const companyStore = require('../services/chitCompanyStore');
const { nextNo } = require('../services/financeStore');
const { newId } = require('../utils/ids');
const { readGroup, readMember, auctionDates, datesOf, isDate } = require('../services/chitBook');
const { minBidText, figures, extraFigures, monthDue, collection, readAuction, readBids } = require('../services/chitAuction');
const { toPaise } = require('../services/money');
const { collectionPerson, rememberPerson, readRemark, openRemarks, remarkView } = require('../services/collectionPerson');
const { groupPL, dayCollection, dailySummary, chitFlow, excessByMonth, cashBook, correctionRows, fundHistory, excessOwedPaise, excessAuctionedPaise, excessByMember } = require('../services/chitReport');
const badDebtSvc = require('../services/chitBadDebt');
const { planAutoMoves } = require('../services/chitAutoMoves');
const { groupLedger, isSpare, carriedShort, oldestFirst, STATUS } = require('../services/chitDues');
const { readMemberCollect, planCollect, memberDues, walletBalance, planDeduction } = require('../services/chitMemberPay');
const { guarantorOf, guarantorNeeded, guarantorMissing, readGuarantor } = require('../services/chitGuarantor');
const lateFee = require('../services/chitLateFee');
const { collectionDaysOf, planOf, planProgress, readPlan } = require('../services/chitPlan');
const { memberPassbook } = require('../services/chitPassbook');
const interestRef = require('../services/chitInterestRef');
const { bankedOf } = require('../services/chitDayBook');
const { today, addDays } = require('../utils/dates');
const { assertDate } = require('../services/pastDate');
const { monthSheet } = require('../services/chitSheet');
const { memberSheet } = require('../services/chitMemberSheet');
const { fullReport } = require('../services/chitFullReport');
const { finalReport, collectionReport, TRANSFER_KINDS, extraMonths, cashInHand } = require('../services/chitFinalReport');
const { fail } = require('../utils/http');

const isTrue = v => v === true || v === 'true' || v === 1 || v === '1';
const strip = ({ _id, __v, createdAt, updatedAt, tenantId, phoneKey, pan, ...rest }) => rest;   // pan: shown on the Chit + Finance Ledger only
// A group's state today: upcoming (not started), running, or completed (its last auction date has passed).
const statusOf = g => { const t = today(); return g.endDate < t ? 'completed' : g.startDate > t ? 'upcoming' : 'running'; };
// A group as sent to the screen. A group made before the months and the auction day were kept has them worked out from its dates.
function shape(g) {
  const monthsBetween = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7)) + 1;
  const months = g.months || Math.max(1, monthsBetween(g.startDate, g.endDate)), auctionDay = g.auctionDay || Number(g.auctionDate.slice(8)), auctions = datesOf({ ...g, months, auctionDay }), last = auctions[auctions.length - 1] || '';
  return { ...g, auctionTime: g.auctionTime || '', commissionBp: g.commissionBp ?? null, minBidPaise: g.minBidPaise ?? null, bidStepPaise: g.bidStepPaise ?? null, requireGuarantorBeforePayout: !!g.requireGuarantorBeforePayout, collectionDaysInMonth: collectionDaysOf(g), ...lateFee.settingsOf(g), status: statusOf(g), months, auctionDay, round: g.round || 1, seriesId: g.seriesId || g.id, previousId: g.previousId || '', auctions, auctionDateList: g.auctionDateList || [],
    afterLast: ((g.auctionDateList || []).length ? auctionDates(last, 2, Number(last.slice(8)))[1] : auctionDates(g.startDate, months + 1, auctionDay)[months]) || '' };   // where the last month's collection ends (services/chitPlan.js)
}
// Writes one member's plan on its own entry (monthly has none), so two members' plans saved together never undo each other.
async function savePlan(groupId, memberId, paymentPlan) {
  if (paymentPlan === 'monthly') { await ChitGroup.updateOne({ id: groupId }, { $pull: { memberPlans: { memberId } } }); return; }
  const put = () => ChitGroup.updateOne({ id: groupId, 'memberPlans.memberId': memberId }, { $set: { 'memberPlans.$.paymentPlan': paymentPlan } });
  if (!(await put()).matchedCount && !(await ChitGroup.updateOne({ id: groupId, 'memberPlans.memberId': { $ne: memberId } }, { $push: { memberPlans: { memberId, paymentPlan } } })).matchedCount) await put();
}
const paidBackOf = (list, memberId) => list.filter(p => p.status === 'held' && (memberId === undefined || p.memberId === memberId)).reduce((t, p) => t + p.amountPaise, 0);
const group404 = async id => (await ChitGroup.findOne({ id: String(id || '') }).lean()) || fail('No such chit group', 404);
const alreadyThere = m => fail('This number is already a member.', 409, { code: 'member_exists', existing: { id: m.id, name: m.name, phone: m.phone } });

// Members with the groups they are in.
async function withGroups(members) {
  const groups = members.length ? await ChitGroup.find({ memberIds: { $in: members.map(m => m.id) } }).select('id name number memberIds').lean() : [];
  return members.map(m => ({ ...strip(m), groups: groups.filter(g => g.memberIds.includes(m.id)).map(g => ({ id: g.id, name: g.name, number: g.number })) }));
}
async function groupView(g) {
  const members = await ChitMember.find({ id: { $in: g.memberIds } }).lean();
  const byId = Object.fromEntries((await withGroups(members)).map(m => [m.id, m]));
  const series = g.seriesId || g.id, rounds = await ChitGroup.find({ $or: [{ id: series }, { seriesId: series }] }).select('id name number round startDate endDate memberIds').sort({ round: 1 }).lean();
  // Who has taken the auction, and in which month: each member's standing (not reversed) wins in this group, for the members list and its print.
  const wins = await ChitAuction.find({ groupId: g.id, status: 'held' }).select('winnerId month date type auctionPaise dividendPaise netPayablePaise').sort({ month: 1, date: 1 }).lean(), won = {};
  for (const a of wins) (won[a.winnerId] = won[a.winnerId] || []).push({ month: a.month, date: a.date, type: a.type, auctionPaise: a.auctionPaise || 0, dividendPaise: a.dividendPaise || 0, netPayablePaise: a.netPayablePaise || 0 });
  return { ...strip(shape(g)), rounds: rounds.map(r => ({ id: r.id, name: r.name, number: r.number, round: r.round || 1, startDate: r.startDate, endDate: r.endDate, memberCount: r.memberIds.length, status: statusOf(r) })),
    hasNext: rounds.some(r => (r.round || 1) > (g.round || 1)), memberIds: undefined, guarantors: undefined, memberGrace: undefined, memberPlans: undefined, members: g.memberIds.map(id => byId[id]).filter(Boolean).map(m => ({ ...m, otherGroups: m.groups.filter(x => x.id !== g.id), spareFrom: ((g.spares || []).find(x => x.memberId === m.id) || {}).fromMonth ?? null, guarantor: guarantorOf(g, m.id), ...lateFee.graceOf(g, m.id), paymentPlan: planOf(g, m), won: won[m.id] || [] })), memberCount: g.memberIds.length };
}

// GET /api/chit/groups
exports.listGroups = async (req, res) => {
  const rows = await ChitGroup.find().sort({ startDate: -1, _id: -1 }).select('-_id -createdAt -updatedAt -tenantId').lean();
  const followed = new Set(rows.map(g => g.previousId).filter(Boolean));
  // The months that already have an auction (or a company chit) held, so the Monthly auction tab can show which month of each group is next.
  const held = await ChitAuction.aggregate([{ $match: { status: 'held' } }, { $group: { _id: '$groupId', months: { $addToSet: '$month' } } }]);
  const heldBy = new Map(held.map(h => [h._id, h.months.sort((a, b) => a - b)]));
  res.json({ groups: rows.map(g => { const s = shape(g);
    return { ...s, auctions: undefined, guarantors: undefined, memberGrace: undefined, memberPlans: undefined, auctionDates: s.auctions, heldMonths: heldBy.get(g.id) || [], memberCount: g.memberIds.length, memberIds: undefined, hasNext: followed.has(g.id) }; }) });
};

// POST /api/chit/groups { name, number, value (₹), startDate, months, auctionDay, auctionDates?, auctionTime?, commissionPct?, minBid? (₹), bidStep? (₹) }: the ending date and the auction dates are worked out from them.
exports.createGroup = async (req, res) => {
  const { value, errors } = readGroup(req.body);
  if (errors.length) fail(errors[0]);
  if (await ChitGroup.exists({ number: value.number })) fail(`The group number ${value.number} is already used by another group`, 409);
  let g;
  try { g = await ChitGroup.create({ ...value, createdBy: req.user.username }); }
  catch (e) { if (e.code === 11000) fail(`The group number ${value.number} is already used by another group`, 409); throw e; }
  res.locals.audit = { groupId: g.id, name: g.name, number: g.number, valuePaise: g.valuePaise, months: g.months, commissionBp: g.commissionBp, minBidPaise: g.minBidPaise, bidStepPaise: g.bidStepPaise, auctionTime: g.auctionTime, requireGuarantorBeforePayout: g.requireGuarantorBeforePayout, ...(g.enableLateFee ? lateFee.settingsOf(g) : {}) };
  res.status(201).json(await groupView(g.toObject()));
};

// POST /api/chit/groups/:id/renew { startDate, months?, auctionDay?, value?, number?, name?, memberIds: [] }: when a group's months are over (its last auction date has come),
// run it again as the next round: a new group with the members chosen from this round (more can be added later), linked to the earlier rounds. This round is kept as it is.
exports.renewGroup = async (req, res) => {
  const raw = await group404(req.params.id), was = shape(raw), b = req.body || {};
  if (was.endDate > today()) fail(`This round runs until ${was.endDate}; the next round can start after its last month`);
  if (await ChitGroup.exists({ previousId: was.id })) fail(`Round ${was.round + 1} of this group has already been started`, 409);
  const seriesId = was.seriesId, first = seriesId === was.id ? was : (await ChitGroup.findOne({ id: seriesId }).lean()) || was, round = was.round + 1;
  const suffix = `-R${round}`, base = String(first.number).slice(0, 20 - suffix.length);
  // Its own minimum bid goes on to the next round only with the same chit value and commission; else the minimum is the new commission.
  const keepsMin = was.minBidPaise && (b.value == null || b.value === '' || Number(b.value) * 100 === was.valuePaise) && b.commissionPct == null;
  const { value, errors } = readGroup({ name: b.name || was.name, number: b.number || base + suffix, value: b.value == null || b.value === '' ? String(was.valuePaise / 100) : b.value,
    startDate: b.startDate, months: b.months == null || b.months === '' ? was.months : b.months, auctionDay: b.auctionDay == null || b.auctionDay === '' ? was.auctionDay : b.auctionDay, countFrom: b.countFrom || was.countFrom,
    auctionTime: b.auctionTime ?? was.auctionTime, commissionPct: b.commissionPct ?? (was.commissionBp === null ? '' : was.commissionBp / 100), minBid: b.minBid ?? (keepsMin ? was.minBidPaise / 100 : ''), bidStep: b.bidStep ?? (was.bidStepPaise === null ? '' : was.bidStepPaise / 100),
    requireGuarantorBeforePayout: b.requireGuarantorBeforePayout ?? was.requireGuarantorBeforePayout,
    collectionDaysInMonth: b.collectionDaysInMonth ?? was.collectionDaysInMonth, enableLateFee: b.enableLateFee ?? was.enableLateFee, cutoffDaysAfterAuction: b.cutoffDaysAfterAuction ?? was.cutoffDaysAfterAuction, groupGraceDays: b.groupGraceDays ?? was.groupGraceDays,
    lateFeeType: b.lateFeeType ?? was.lateFeeType, lateFeeValue: b.lateFeeValue ?? was.lateFeeValue / 100 });
  if (errors.length) fail(errors[0]);
  if (value.startDate < was.endDate) fail(`The next round cannot start before this round's last month (${was.endDate})`);
  const ids = Array.isArray(b.memberIds) ? [...new Set(b.memberIds.map(String))] : [];
  const bad = ids.find(id => !was.memberIds.includes(id));
  if (bad) fail('Only members of this round can be carried on; add new people to the next round after it is made');
  if (await ChitGroup.exists({ number: value.number })) fail(`The group number ${value.number} is already used by another group`, 409);
  let g;
  try { g = await ChitGroup.create({ ...value, memberIds: ids, memberPlans: (raw.memberPlans || []).filter(p => ids.includes(p.memberId)), round, seriesId, previousId: was.id, createdBy: req.user.username }); }
  catch (e) { if (e.code === 11000) fail(`The group number ${value.number} is already used by another group`, 409); throw e; }
  res.locals.audit = { groupId: g.id, name: g.name, number: g.number, round, previousId: was.id, members: ids.length };
  res.status(201).json(await groupView(g.toObject()));
};

exports.getGroup = async (req, res) => res.json(await groupView(await group404(req.params.id)));

// PUT /api/chit/groups/:id: the same fields as creating.
exports.updateGroup = async (req, res) => {
  const was = await group404(req.params.id), { value, errors } = readGroup(req.body, was);
  if (errors.length) fail(errors[0]);
  if (value.number !== was.number && await ChitGroup.exists({ number: value.number, id: { $ne: was.id } })) fail(`The group number ${value.number} is already used by another group`, 409);
  const same = v => v === false ? '' : String(v ?? '');   // a setting never saved is the same as off; 0 is not the same as blank
  const changed = Object.keys(value).filter(k => same(value[k]) !== same(was[k]));
  let g = was;
  if (changed.length) {
    try { g = await ChitGroup.findOneAndUpdate({ id: was.id }, { $set: value }, { new: true }).lean(); }
    catch (e) { if (e.code === 11000) fail(`The group number ${value.number} is already used by another group`, 409); throw e; }
    res.locals.audit = { groupId: was.id, previous: Object.fromEntries(changed.map(k => [k, was[k]])), next: Object.fromEntries(changed.map(k => [k, value[k]])) };
  }
  res.json(await groupView(g));
};

// POST /api/chit/groups/:id/members { name, phone }  adds a new person to the group and the list;  { memberId }  assigns a person who is already on the list.
// paymentPlan (daily, weekly or monthly; monthly when left out): how they pay in this group.
exports.addMember = async (req, res) => {
  const g = await group404(req.params.id), b = req.body || {}, plan = readPlan(b.paymentPlan);
  if (plan.error) fail(plan.error);
  let m;
  if (b.memberId) {
    m = await ChitMember.findOne({ id: String(b.memberId) }).lean();
    if (!m) fail('No such member', 404);
  } else {
    const { value, errors } = readMember(b);
    if (errors.length) fail(errors[0]);
    const dup = await ChitMember.findOne({ phoneKey: value.phoneKey }).lean();
    if (dup) alreadyThere(dup);
    try { m = (await ChitMember.create({ ...value, isCompany: isTrue((req.body || {}).isCompany), createdBy: req.user.username })).toObject(); }
    catch (e) { if (e.code === 11000) alreadyThere(await ChitMember.findOne({ phoneKey: value.phoneKey }).lean() || { id: '', name: '', phone: value.phone }); throw e; }
  }
  if (g.memberIds.includes(m.id)) fail(`${m.name} is already in ${g.name}`, 409);
  await ChitGroup.updateOne({ id: g.id, memberIds: { $ne: m.id } }, { $addToSet: { memberIds: m.id } });
  await savePlan(g.id, m.id, plan.plan);
  res.locals.audit = { groupId: g.id, groupName: g.name, memberId: m.id, memberName: m.name, paymentPlan: plan.plan, created: !b.memberId };
  res.status(201).json(await groupView(await group404(g.id)));
};

// PUT /api/chit/groups/:id/spares/:mid { spare: true } | { spare: false, fromMonth: N } | { spare: false }: the spare place of a group. A spare owes nothing and is never a shortage
// (a place the group holds until it is filled); with fromMonth N it owes from month N on, nothing before; { spare: false } makes it an ordinary member who owes every month.
exports.setSpare = async (req, res) => {
  const raw = await group404(req.params.id), g = shape(raw), memberId = String(req.params.mid || ''), b = req.body || {};
  if (!raw.memberIds.includes(memberId)) fail('This member is not in the group');
  let entry = null;
  if (isTrue(b.spare)) entry = { memberId, fromMonth: 0 };
  else if (b.fromMonth !== undefined && b.fromMonth !== null && String(b.fromMonth).trim() !== '') {
    const n = Number(b.fromMonth);
    if (!Number.isInteger(n) || n < 1 || n > g.months) fail(`Choose a month from 1 to ${g.months}`);
    entry = { memberId, fromMonth: n };
  }
  if (entry && await ChitAuction.exists({ groupId: g.id, winnerId: memberId, status: 'held' })) fail('This member has won an auction, so it cannot be a spare place');
  const spares = [...(raw.spares || []).filter(x => x.memberId !== memberId), ...(entry ? [entry] : [])];
  await ChitGroup.updateOne({ id: g.id }, { $set: { spares } });
  const m = await ChitMember.findOne({ id: memberId }).select('name').lean();
  res.locals.audit = { groupId: g.id, groupName: g.name, memberId, memberName: m ? m.name : '', spare: !!entry && !entry.fromMonth, fromMonth: entry ? entry.fromMonth : 0 };
  res.json({ spares });
};

// PUT /api/chit/groups/:id/guarantor-check { on }: only whether this group holds payouts back for a verified guarantor (the switch in Group settings, from the payout itself).
exports.setGuarantorCheck = async (req, res) => {
  const g = await group404(req.params.id), on = (req.body || {}).on;
  if (typeof on !== 'boolean') fail('Say whether the guarantor check is on or off');
  await ChitGroup.updateOne({ id: g.id }, { $set: { requireGuarantorBeforePayout: on } });
  res.locals.audit = { groupId: g.id, groupName: g.name, previous: { requireGuarantorBeforePayout: !!g.requireGuarantorBeforePayout }, next: { requireGuarantorBeforePayout: on } };
  res.json({ requireGuarantorBeforePayout: on });
};

// PUT /api/chit/groups/:id/guarantors/:mid { name, phone?, notes?, verified }: the guarantor of a member's place in this group. Verified, the member's payout can be given out.
// Once money has gone out on it, it can be corrected but not taken back.
exports.setGuarantor = async (req, res) => {
  const g = await group404(req.params.id), memberId = String(req.params.mid || '');
  if (!g.memberIds.includes(memberId)) fail('This member is not in the group', 404);
  const m = await ChitMember.findOne({ id: memberId }).lean();
  if (!m) fail('No such member', 404);
  const { value, errors } = readGuarantor(req.body, m), was = guarantorOf(g, memberId);
  if (errors.length) fail(errors[0]);
  if (was.verified && !value.verified && g.requireGuarantorBeforePayout) {
    const out = await ChitPayout.find({ groupId: g.id, memberId, status: 'held', mode: { $nin: ['', 'company'] } }).select('id').limit(1).lean();
    if (out.length) fail('Money has already been paid out on this guarantor, so the verification stays. The details can be corrected.');
  }
  const same = was.verified && value.verified && was.name === value.name && was.phone === value.phone;
  const entry = { memberId, ...value, verifiedBy: !value.verified ? '' : same ? was.verifiedBy : req.user.username, verifiedAt: !value.verified ? '' : same ? was.verifiedAt : today() };
  // Written on its own entry, so two members' guarantors saved together never undo each other.
  const put = () => ChitGroup.updateOne({ id: g.id, 'guarantors.memberId': memberId }, { $set: { 'guarantors.$': entry } });
  if (!(await put()).matchedCount && !(await ChitGroup.updateOne({ id: g.id, 'guarantors.memberId': { $ne: memberId } }, { $push: { guarantors: entry } })).matchedCount) await put();
  const { memberId: _m, ...now } = entry;
  res.locals.audit = { groupId: g.id, groupName: g.name, memberId, memberName: m.name, previous: was, next: now };
  res.json(now);
};

// PUT /api/chit/groups/:id/grace/:mid { extraGraceDays, graceNote? }: extra days for one member's place in this group before a late fee is due (services/chitLateFee.js). Stays for every month until
// it is changed; 0 days takes it away.
exports.setGrace = async (req, res) => {
  const g = await group404(req.params.id), memberId = String(req.params.mid || '');
  if (!g.memberIds.includes(memberId)) fail('This member is not in the group', 404);
  const m = await ChitMember.findOne({ id: memberId }).select('name').lean();
  if (!m) fail('No such member', 404);
  const { value, errors } = lateFee.readGrace(req.body), was = lateFee.graceOf(g, memberId);
  if (errors.length) fail(errors[0]);
  const entry = { memberId, ...value };
  // Written on its own entry, as setGuarantor does.
  const put = () => ChitGroup.updateOne({ id: g.id, 'memberGrace.memberId': memberId }, { $set: { 'memberGrace.$': entry } });
  if (!(await put()).matchedCount && !(await ChitGroup.updateOne({ id: g.id, 'memberGrace.memberId': { $ne: memberId } }, { $push: { memberGrace: entry } })).matchedCount) await put();
  res.locals.audit = { groupId: g.id, groupName: g.name, memberId, memberName: m.name, previous: was, next: value };
  res.json(value);
};

// PUT /api/chit/groups/:id/plans/:mid { paymentPlan: daily | weekly | monthly }: how one member pays in this group (services/chitPlan.js). What they owe and have paid does not change.
exports.setPlan = async (req, res) => {
  const g = await group404(req.params.id), memberId = String(req.params.mid || ''), { plan, error } = readPlan((req.body || {}).paymentPlan || 'none');
  if (!g.memberIds.includes(memberId)) fail('This member is not in the group', 404);
  const m = await ChitMember.findOne({ id: memberId }).lean();
  if (!m) fail('No such member', 404);
  if (error) fail(error);
  if (m.isCompany || m.kind === 'seat') fail('The company\'s own places have no payment plan');
  await savePlan(g.id, memberId, plan);
  res.locals.audit = { groupId: g.id, groupName: g.name, memberId, memberName: m.name, previous: { paymentPlan: planOf(g, m) }, next: { paymentPlan: plan } };
  res.json({ paymentPlan: plan });
};

// POST /api/chit/groups/:id/members/:mid/remove: the person leaves this group only; they stay on the list and in their other groups.
exports.removeMember = async (req, res) => {
  const g = await group404(req.params.id), mid = String(req.params.mid || '');
  if (!g.memberIds.includes(mid)) fail('That member is not in this group', 404);
  // Never when it would hide money: a member with payments or a standing win in the group discontinues instead (their money is refunded or taken over).
  if (await ChitAuction.exists({ groupId: g.id, winnerId: mid, status: 'held' })) fail('This member has won an auction in this group, so cannot be removed');
  if (await ChitPayment.exists({ groupId: g.id, memberId: mid, status: 'held' })) fail('This member has payments in this group: use Discontinue (the money is refunded or taken over), or reverse the payments first');
  await ChitGroup.updateOne({ id: g.id }, { $pull: { memberIds: mid, memberPlans: { memberId: mid } } });
  const m = await ChitMember.findOne({ id: mid }).select('name').lean();
  res.locals.audit = { groupId: g.id, groupName: g.name, memberId: mid, memberName: m ? m.name : '' };
  res.json(await groupView(await group404(g.id)));
};

// POST /api/chit/groups/:id/excess-members { memberId, excess: true | false }: ticks (or unticks) a member of the group as an excess member. What the ticked
// members paid in the group is its excess total, money still to pay them: taken off cash in hand (Full report summary, Daily summary, Company fund).
exports.setExcessMember = async (req, res) => {
  const g = await group404(req.params.id), b = req.body || {}, mid = String(b.memberId || '');
  if (!g.memberIds.includes(mid)) fail('That member is not in this group', 404);
  if (b.excess !== true && b.excess !== false) fail('Say whether the member is an excess member');
  await ChitGroup.updateOne({ id: g.id }, b.excess ? { $addToSet: { excessMemberIds: mid } } : { $pull: { excessMemberIds: mid } });
  const m = await ChitMember.findOne({ id: mid }).select('name').lean();
  res.locals.audit = { groupId: g.id, groupName: g.name, memberId: mid, memberName: m ? m.name : '', excess: b.excess };
  const fresh = await group404(g.id);
  res.json({ excessMemberIds: fresh.excessMemberIds || [] });
};

// GET /api/chit/members?q=: everyone on the list with the groups they are in.
exports.listMembers = async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  let rows = (await ChitMember.find().sort({ name: 1, _id: 1 }).lean()).filter(m => m.kind !== 'seat');   // company seats are not people on the list
  if (q) rows = rows.filter(m => m.name.toLowerCase().includes(q) || m.phone.includes(q.replace(/\D/g, '') || '\u0000'));
  res.json({ members: await withGroups(rows) });
};

// POST /api/chit/members { name, phone, groupId?, isCompany?, paymentPlan? (with a groupId) }: add a person to the list on their own; with a groupId they are also assigned to that group. isCompany marks
// the company's own member, which may win any number of auctions (company auctions).
exports.createMember = async (req, res) => {
  const b = req.body || {}, { value, errors } = readMember(b), plan = readPlan(b.paymentPlan);
  if (errors.length || plan.error) fail(errors[0] || plan.error);
  const g = b.groupId ? await group404(b.groupId) : null;
  const dup = await ChitMember.findOne({ phoneKey: value.phoneKey }).lean();
  if (dup) alreadyThere(dup);
  let m;
  try { m = (await ChitMember.create({ ...value, isCompany: isTrue(b.isCompany), createdBy: req.user.username })).toObject(); }
  catch (e) { if (e.code === 11000) alreadyThere(await ChitMember.findOne({ phoneKey: value.phoneKey }).lean() || { id: '', name: '', phone: value.phone }); throw e; }
  if (g) { await ChitGroup.updateOne({ id: g.id }, { $addToSet: { memberIds: m.id } }); await savePlan(g.id, m.id, plan.plan); }
  res.locals.audit = { memberId: m.id, memberName: m.name, isCompany: !!m.isCompany, ...(g ? { groupId: g.id, groupName: g.name, paymentPlan: plan.plan } : {}) };
  res.status(201).json((await withGroups([m]))[0]);
};

// POST /api/chit/members/import { rows: [{ name, phone }], groupId? } (and /import/check, the same check with nothing saved): many people at once (from an Excel file). Every row is checked first: a row with a
// problem stops the whole import; someone already on the list (same number), or the same number twice in the file, is skipped and named. With a groupId the new people
// and the ones already on the list are assigned to that group.
const MAX_IMPORT = 1000;
async function importMembers(req, res, dryRun) {
  const b = req.body || {}, rows = Array.isArray(b.rows) ? b.rows : fail('Send the rows to import');
  if (!rows.length) fail('There are no rows to import');
  if (rows.length > MAX_IMPORT) fail(`Import at most ${MAX_IMPORT} rows at a time`);
  const g = b.groupId ? await group404(b.groupId) : null;
  const existing = new Map((await ChitMember.find().select('id name phone phoneKey').lean()).map(m => [m.phoneKey, m]));
  const inFile = new Map(), report = [], toCreate = [], toAssign = new Set();
  rows.forEach((raw, i) => {
    const r = raw || {}, { value, errors } = readMember({ name: r.name == null ? '' : String(r.name), phone: r.phone == null ? '' : String(r.phone) });
    const row = { row: i + 1, name: value.name || String(r.name || ''), phone: value.phone || String(r.phone || ''), status: 'new', messages: [] };
    if (errors.length) Object.assign(row, { status: 'error', messages: errors });
    else if (existing.has(value.phoneKey)) {
      const m = existing.get(value.phoneKey);
      Object.assign(row, { status: 'duplicate', messages: [`Already on the list as ${m.name}`] });
      if (g && !g.memberIds.includes(m.id)) { toAssign.add(m.id); row.messages.push(`will be added to ${g.name}`); }
    } else if (inFile.has(value.phoneKey)) Object.assign(row, { status: 'duplicate', messages: [`Same number as row ${inFile.get(value.phoneKey)}`] });
    else { inFile.set(value.phoneKey, i + 1); toCreate.push(value); }
    report.push(row);
  });
  const count = s => report.filter(r => r.status === s).length;
  const summary = { rows: rows.length, new: count('new'), duplicates: count('duplicate'), errors: count('error'), assigned: g ? toCreate.length + toAssign.size : 0 };
  if (dryRun || summary.errors) return res.json({ dryRun: true, summary, report, group: g ? { id: g.id, name: g.name } : null });
  const made = [];
  for (const v of toCreate) {   // one by one: a number added by someone else meanwhile is skipped, not a failure
    try { made.push((await ChitMember.create({ ...v, createdBy: req.user.username })).toObject()); }
    catch (e) { if (e.code !== 11000) throw e; const r = report.find(x => x.phone === v.phone && x.status === 'new'); if (r) Object.assign(r, { status: 'duplicate', messages: ['Added by someone else just now'] }); }
  }
  if (g) await ChitGroup.updateOne({ id: g.id }, { $addToSet: { memberIds: { $each: [...made.map(m => m.id), ...toAssign] } } });
  const done = { ...summary, new: made.length, duplicates: count('duplicate'), assigned: g ? made.length + toAssign.size : 0 };
  res.locals.audit = { added: made.length, skipped: done.duplicates, ...(g ? { groupId: g.id, groupName: g.name, assigned: done.assigned } : {}) };
  res.json({ dryRun: false, summary: done, report, group: g ? { id: g.id, name: g.name } : null });
}
exports.checkImport = (req, res) => importMembers(req, res, true);
exports.importMembers = (req, res) => importMembers(req, res, false);

// PUT /api/chit/members/:id { name, phone, isCompany? }. A company member that holds more than one standing win in a group cannot be unmarked.
exports.updateMember = async (req, res) => {
  const was = await ChitMember.findOne({ id: String(req.params.id || '') }).lean();
  if (!was) fail('No such member', 404);
  if (was.kind === 'seat') fail('A company seat takes its name and phone from the company member');
  const { value, errors } = readMember(req.body);
  if (errors.length) fail(errors[0]);
  if (value.phoneKey !== was.phoneKey) { const dup = await ChitMember.findOne({ phoneKey: value.phoneKey, id: { $ne: was.id } }).lean(); if (dup) alreadyThere(dup); }
  let m = was;
  if ((req.body || {}).isCompany !== undefined) value.isCompany = isTrue(req.body.isCompany);
  const changed = ['name', 'phone', 'isCompany'].filter(k => value[k] !== undefined && value[k] !== (k === 'isCompany' ? !!was[k] : was[k]));
  if (changed.includes('isCompany') && !value.isCompany) {
    const wins = await ChitAuction.aggregate([{ $match: { winnerId: was.id, status: 'held' } }, { $group: { _id: '$groupId', n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }]);
    if (wins.length) fail(`${was.name} has won more than one auction in a group as the company, so cannot be unmarked as company`);
  }
  if (changed.length) {
    try { m = await ChitMember.findOneAndUpdate({ id: was.id }, { $set: value }, { new: true }).lean(); }
    catch (e) { if (e.code === 11000) alreadyThere(await ChitMember.findOne({ phoneKey: value.phoneKey }).lean() || { id: '', name: '', phone: value.phone }); throw e; }
    res.locals.audit = { memberId: was.id, previous: Object.fromEntries(changed.map(k => [k, was[k]])), next: Object.fromEntries(changed.map(k => [k, value[k]])) };
  }
  res.json((await withGroups([m]))[0]);
};

// POST /api/chit/members/:id/company { isCompany }: mark or unmark a member as the company's own member ("Is company?"), by the Chit admin (the name and phone stay with
// the Owner's Edit). A company member is left out of the members' dues and Pending members, and may win any number of auctions. Unmarking is refused while it
// holds more than one standing win in a group (as Edit refuses it); a company seat cannot be marked (it is the company's already).
exports.setCompany = async (req, res) => {
  const was = await ChitMember.findOne({ id: String(req.params.id || '') }).lean();
  if (!was) fail('No such member', 404);
  if (was.kind === 'seat') fail('A company seat is the company\'s already');
  const isCompany = isTrue((req.body || {}).isCompany);
  if (!!was.isCompany === isCompany) return res.json((await withGroups([was]))[0]);
  if (!isCompany) {
    const wins = await ChitAuction.aggregate([{ $match: { winnerId: was.id, status: 'held' } }, { $group: { _id: '$groupId', n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }]);
    if (wins.length) fail(`${was.name} has won more than one auction in a group as the company, so cannot be unmarked as company`, 409);
  }
  const m = await ChitMember.findOneAndUpdate({ id: was.id }, { $set: { isCompany } }, { new: true }).lean();
  res.locals.audit = { memberId: was.id, memberName: was.name, previous: { isCompany: !!was.isCompany }, next: { isCompany } };
  res.json((await withGroups([m]))[0]);
};

// ---- Auctions: one entry per winner per month; a month can have more than one; never after the group's number of months.
// An auction taken by the company in a member's name: its payout is kept by the company (no money out), as one payout entry with mode 'company'.
const keptPayout = (a, by) => ({ id: newId('co'), groupId: a.groupId, auctionId: a.id, month: a.month, memberId: a.winnerId, memberName: a.winnerName, amountPaise: a.netPayablePaise,
  deductionPaise: 0, mode: 'company', date: a.date, note: 'Kept by the company (auction taken in this name)', createdBy: by });
// What has been paid to other winners from the money kept on such an auction.
// (only the money part: a deduction for the winner's dues is no money from it)
const heldUsedPaise = async heldId => (await ChitPayout.find({ fromHeldId: heldId, status: 'held' }).select('amountPaise deductionPaise').lean()).reduce((t, p) => t + p.amountPaise - (p.deductionPaise || 0), 0);
const auctionRow = ({ _id, __v, createdAt, updatedAt, tenantId, company: c, ...a }) => (c ? { ...a, company: { ref: c.ref, terms: c.terms, closed: c.closed } } : a);

// GET /api/chit/groups/:id/auctions: every month with its auctions, and who can still win (members with no standing win).
exports.listAuctions = async (req, res) => {
  const g = shape(await group404(req.params.id));
  const rows = await ChitAuction.find({ groupId: g.id }).sort({ month: 1, createdAt: 1 }).lean();
  const live = rows.filter(a => a.status === 'held'), won = new Set(live.map(a => a.winnerId));
  // The Cashier's collection screen needs only which months have their auction, and what is due for each: no commission, payouts or bids.
  if (req.user.role === 'CASHIER') return res.json({ group: { id: g.id, name: g.name, valuePaise: g.valuePaise, months: g.months }, today: today(),
    months: Array.from({ length: g.months }, (_, i) => { const held = live.filter(a => a.month === i + 1); return { month: i + 1, date: g.auctions[i], duePaise: monthDue(g, held).duePaise, auctions: held.map(a => ({ id: a.id, month: a.month, status: a.status, winnerName: a.winnerName })) }; }) });
  const members = await ChitMember.find({ id: { $in: (await group404(g.id)).memberIds } }).sort({ name: 1 }).lean();
  const memberOf = new Map(members.map(m => [m.id, m]));
  const payouts = await ChitPayout.find({ groupId: g.id }).sort({ date: 1, createdAt: 1 }).lean();
  const usedOf = id => payouts.filter(p => p.fromHeldId === id && p.status === 'held').reduce((t, p) => t + p.amountPaise - (p.deductionPaise || 0), 0);
  const payoutOf = a => { const mine = payouts.filter(p => p.auctionId === a.id), paid = mine.filter(p => p.status === 'held').reduce((t, p) => t + p.amountPaise, 0);
    return { payouts: mine.map(payoutRow), paidOutPaise: paid, toPayPaise: a.status === 'held' ? Math.max(0, a.netPayablePaise - paid) : 0,
      ...(a.heldByCompany ? { heldUsedPaise: usedOf(a.id), heldLeftPaise: a.status === 'held' ? Math.max(0, a.netPayablePaise - usedOf(a.id)) : 0 } : {}) }; };
  // What each owes from a completed chit: such a member can take only the last month (see recordAuction), so the bidding room locks them.
  const debts = await ChitBadDebt.find({ memberId: { $in: members.map(m => m.id) }, status: 'open' }).lean();
  // Money kept on auctions the company took, still free to pay extra winners with.
  const held = live.filter(a => a.heldByCompany).map(a => ({ auctionId: a.id, month: a.month, date: a.date, winnerName: a.winnerName, netPayablePaise: a.netPayablePaise, usedPaise: usedOf(a.id),
    leftPaise: Math.max(0, a.netPayablePaise - usedOf(a.id)) }));
  res.json({
    group: { id: g.id, name: g.name, valuePaise: g.valuePaise, months: g.months, requireGuarantorBeforePayout: g.requireGuarantorBeforePayout },
    months: Array.from({ length: g.months }, (_, i) => {
      const inMonth = rows.filter(a => a.month === i + 1), due = monthDue(g, inMonth);
      // setsDividend: this winner's auction is the month's dividend (the first that stands); an extra winner's discount is kept by the company.
      return { month: i + 1, date: g.auctions[i], ...due, auctions: inMonth.map(a => ({ ...auctionRow(a), ...extraFigures(a, { valuePaise: g.valuePaise, months: g.months, month: a.month }), ...payoutOf(a),
        guarantorNeeded: guarantorNeeded(g, a, memberOf.get(a.winnerId)), guarantor: guarantorOf(g, a.winnerId),
        setsDividend: a.id === due.dividendFromId, extraWinner: a.status === 'held' && a.id !== due.dividendFromId })) };
    }),
    eligible: members.filter(m => m.isCompany || !won.has(m.id)).map(m => ({ id: m.id, name: m.name, phone: m.phone, kind: m.kind || 'person', holderId: m.holderId || '', guarantor: guarantorOf(g, m.id), isCompany: !!m.isCompany, badDebtPaise: Math.max(0, badDebtSvc.owedBy(debts, m.id)) })),
    lastCommissionBp: g.commissionBp ?? (live.length ? live[live.length - 1].commissionBp : null),   // filled in for the next auction: the group's usual commission, else the last auction's
    held,
    today: today()
  });
};

// GET /api/chit/groups/:id/auctions/figures?amount=&commissionPct=&month=: the figures for an amount, worked out here, for the screen to show before saving.
exports.auctionFigures = async (req, res) => {
  const g = shape(await group404(req.params.id));
  const q = req.query, type = ['company', 'last'].includes(q.type) ? q.type : 'auction';
  if (q.was && Number(q.was) === Number(q.amount)) g.minBidPaise = null;   // correcting an auction without changing its amount
  const month = type === 'last' ? g.months : Math.min(g.months, Math.max(1, Number(q.month) || 1));
  const { value, errors } = readAuction({ type, month, memberId: 'x', amount: q.amount, commissionPct: q.commissionPct, interestPct: q.interestPct }, g, q.held === '1');
  if (errors.length) return res.json({ ok: false, error: errors[0] });
  const { memberId, date, ...f } = value;
  res.json({ ok: true, ...f, month, ...extraFigures(f, { valuePaise: g.valuePaise, months: g.months, month }) });
};

// POST /api/chit/groups/:id/auctions { month, memberId, amount (₹), commissionPct, date?, company? }
// A company member (marked "Is company") may win any number of auctions, even in one month: its auction is a company auction with its own reference (CA-0001…) and
// terms (company: { reference, interestMethod, ratePct, ratePeriod, interestFrom, interestTo, dueDate, notes }), and optionally the first disbursement
// (company.disbursement: { principal, interestKept, mode, reference, date }). Its dividend, dues and payout follow the group's usual rules.
exports.recordAuction = async (req, res) => {
  const g = shape(await group404(req.params.id)), { value, errors } = readAuction(req.body, g, (req.body || {}).heldByCompany === true);
  if (errors.length) fail(errors[0]);
  const raw = await group404(g.id);
  if (!raw.memberIds.includes(value.memberId)) fail('The winner must be a member of this group');
  const m = await ChitMember.findOne({ id: value.memberId }).lean();
  if (!m) fail('No such member', 404);
  if (!m.isCompany && await ChitAuction.exists({ groupId: g.id, winnerId: m.id, status: 'held' })) fail(`${m.name} has already won an auction in this group, so cannot win again`, 409);
  // A member who owes bad debt (money left in a completed chit) must settle it first; only the group's last month may be given to them (the debt is then taken from the payout).
  if (m.kind !== 'seat' && !m.isCompany && value.type !== 'last' && value.month !== g.months) {
    const owed = badDebtSvc.owedBy(await ChitBadDebt.find({ memberId: m.id, status: 'open' }).lean(), m.id);
    if (owed > 0) fail(`${m.name} owes ${(owed / 100).toFixed(2)} bad debt from a completed chit, so cannot take this auction. Collect it first (or give the last month).`, 409);
  }
  // Taken by the company and kept (heldByCompany): in a member's name, or by the company's own member; either way nothing is lent out, so no terms are read.
  const heldByCompany = (req.body || {}).heldByCompany === true;
  // Keying in an old group: the first auction of a month whose next auction date has passed too is dated that month's own date, not today (the Owner only, who may enter past dates).
  const next = g.auctions[value.month] || g.afterLast;
  if (!value.date && req.user.isAdmin && next && next <= today() && !await ChitAuction.exists({ groupId: g.id, month: value.month, status: 'held' })) value.date = g.auctions[value.month - 1];
  let terms = null, firstOut = null;
  if (m.isCompany && !heldByCompany) {
    const t = company.readTerms((req.body || {}).company || {});
    if (t.errors.length) fail(t.errors[0]);
    terms = t.value;
    const d = ((req.body || {}).company || {}).disbursement;
    if (d && !(d.principal === '' || d.principal == null)) {
      const r = company.readEntry({ kind: 'disbursement', date: d.date || value.date || today(), mode: d.mode, reference: d.reference, allocations: [{ auctionId: 'new', principal: d.principal, interestDeduction: d.interestKept }] }, today());
      if (r.errors.length) fail(r.errors[0]);
      firstOut = r.value;
    }
  }
  if (heldByCompany && value.type !== 'auction') fail('Only an auction (not a company chit month or the last month) can be marked as taken by the company');
  // A place the company took over from a member who discontinued wins through an auction (or the last month), like any member; a company chit month is for the company's own place.
  if (value.type === 'company' && m.kind === 'seat') fail(`${m.name} is a place taken over from a member who discontinued, so it must win through an auction, not as a company chit`);
  const { memberId, date, ...f } = value;
  // The bids called in the bidding room are kept with the auction.
  let bids;
  if (Array.isArray((req.body || {}).bids) && req.body.bids.length && value.type === 'auction') {
    const names = Object.fromEntries((await ChitMember.find({ id: { $in: raw.memberIds } }).select('id name').lean()).map(x => [x.id, x.name])), r = readBids(req.body.bids, value, names, g.bidStepPaise, g.minBidPaise);
    if (r.error) fail(r.error);
    bids = r.bids;
    if (await ChitAuction.exists({ groupId: g.id, month: value.month, status: 'held' })) fail(`Month ${value.month} already has an auction. Enter another winner on the form`, 409);
  }
  let a;
  try {
    if (m.isCompany && heldByCompany) terms = company.readTerms({}).value;   // nothing lent; kept so that undoing makes it an ordinary company auction
    const extra = m.isCompany ? { companyWin: true, soleWin: false, company: { ref: await nextNo('chitCompanySeq', 'CA'), terms, history: [{ at: new Date(), by: req.user.username, what: 'created', reason: '', before: null, after: terms }] } } : { companyWin: false, soleWin: true };
    a = (await ChitAuction.create({ groupId: g.id, date: date || today(), winnerId: m.id, winnerName: m.name, ...f, ...extra, ...(bids ? { bids } : {}), heldByCompany, createdBy: req.user.username })).toObject();
  } catch (e) { if (e.code === 11000) fail(`${m.name} has already won an auction in this group, so cannot win again`, 409); throw e; }
  if (heldByCompany) await ChitPayout.create(keptPayout(a, req.user.username));
  let entry = null;
  if (firstOut) entry = await companyStore.saveEntry({ ...firstOut, allocations: firstOut.allocations.map(x => ({ ...x, auctionId: a.id })) }, req.user.username);
  res.locals.audit = { groupId: g.id, groupName: g.name, auctionId: a.id, month: a.month, type: a.type, winnerId: m.id, winnerName: m.name, auctionPaise: a.auctionPaise, ...(bids ? { bids: bids.length } : {}),
    ...(m.isCompany && a.company ? { companyAuction: a.company.ref, terms, disbursedPaise: entry ? entry.cashPaise : 0 } : {}), ...(heldByCompany ? { heldByCompany: true, keptPaise: a.netPayablePaise } : {}) };
  await applyAdvancesToShortage(g.id);   // the month is final now: what members paid above its due moves to the next month
  res.status(201).json(auctionRow(a));
};

// PUT /api/chit/auctions/:aid { amount?, commissionPct?, interestPct?, date?, reason }: corrects an auction's figures (a commission forgotten, a wrong amount or date).
// Everything is worked out again from the group, as when it was recorded; the month's dues follow at once on every screen, since they are read from the auction.
// The winner and the month stay. The figures before are kept in edits with who changed them and why. Never below what has already been paid out to the winner.
const AUCTION_FIGURES = ['auctionPaise', 'commissionBp', 'commissionPaise', 'interestBp', 'interestPaise', 'differencePaise', 'dividendPaise', 'leftoverPaise', 'netPayablePaise', 'contributionPaise', 'date'];
exports.editAuction = async (req, res) => {
  const a = await ChitAuction.findOne({ id: String(req.params.aid || '') }).lean();
  if (!a) fail('No such auction', 404);
  if (a.status !== 'held') fail('This auction was reversed');
  const b = req.body || {}, reason = String(b.reason || '').trim();
  if (reason.length < 5) fail('Give the reason for the correction (at least 5 letters)');
  const g = shape(await group404(a.groupId)), pct = bp => ((bp || 0) / 100).toFixed(2), given = v => v !== undefined && v !== null;
  if (!given(b.amount) || Math.round(Number(String(b.amount).replace(/,/g, '')) * 100) === a.auctionPaise) g.minBidPaise = null;   // a minimum bid set later does not stop another correction
  const { value, errors } = readAuction({ type: a.type, month: a.month, memberId: a.winnerId, amount: given(b.amount) ? b.amount : (a.auctionPaise / 100).toFixed(2),
    commissionPct: given(b.commissionPct) ? b.commissionPct : pct(a.commissionBp), interestPct: given(b.interestPct) ? b.interestPct : pct(a.interestBp), date: given(b.date) && b.date ? b.date : a.date }, g, !!a.heldByCompany);
  if (errors.length) fail(errors[0]);
  const pick = x => Object.fromEntries(AUCTION_FIGURES.map(k => [k, x[k] || (k === 'date' ? '' : 0)]));
  const before = pick(a), after = pick({ ...a, ...value });
  const changed = AUCTION_FIGURES.filter(k => before[k] !== after[k]);
  if (!changed.length) fail('Nothing has changed');
  // Taken by the company: its kept payout follows the new figures, but never below what has already been paid from it to other winners.
  const used = a.heldByCompany ? await heldUsedPaise(a.id) : 0;
  if (used > after.netPayablePaise) fail(`${(used / 100).toFixed(2)} of the money kept on this auction has already been paid to other winners, more than the new net payable ${(after.netPayablePaise / 100).toFixed(2)}; reverse those payouts first`);
  const paid = (await ChitPayout.find({ auctionId: a.id, status: 'held', ...(a.heldByCompany ? { mode: { $ne: 'company' } } : {}) }).lean()).reduce((t, p) => t + p.amountPaise, 0);
  if (paid > after.netPayablePaise) fail(`${(paid / 100).toFixed(2)} has already been paid out to ${a.winnerName}, more than the new net payable ${(after.netPayablePaise / 100).toFixed(2)}; reverse those payouts first`);
  const edit = { at: today(), by: req.user.username, reason: reason.slice(0, 200), before: Object.fromEntries(changed.map(k => [k, before[k]])), after: Object.fromEntries(changed.map(k => [k, after[k]])) };
  const done = await ChitAuction.findOneAndUpdate({ id: a.id, status: 'held', updatedAt: a.updatedAt }, { $set: after, $push: { edits: edit } }, { new: true }).lean();
  if (!done) fail('This auction was changed by someone else just now; open it again', 409);
  if (a.heldByCompany) await ChitPayout.updateOne({ auctionId: a.id, mode: 'company', status: 'held' }, { $set: { amountPaise: done.netPayablePaise, date: done.date } });
  res.locals.audit = { groupId: a.groupId, auctionId: a.id, month: a.month, winnerName: a.winnerName, reason: edit.reason, previous: edit.before, next: edit.after };
  await applyAdvancesToShortage(a.groupId);   // the dividend changed: the excess moves again
  res.json(auctionRow(done));
};

// POST /api/chit/auctions/:aid/held { held: true | false, reason }: marks an auction already recorded as taken by the company in the winner's name (or undoes that).
// Marking: only an ordinary auction won by a person. Payouts already entered for it were money paid out, which did not happen, so they are reversed (with this reason)
// and one payout kept by the company is entered for the whole net payable. A payout with a deduction for the winner's dues, or one paid from other kept money, must be
// reversed first. Undoing: only while nothing has been paid from the kept money; the kept payout is reversed and the winner is owed the payout again.
// Each change is kept with the auction (edits: who, when, why).
exports.markHeld = async (req, res) => {
  const a = await ChitAuction.findOne({ id: String(req.params.aid || '') }).lean();
  if (!a) fail('No such auction', 404);
  if (a.status !== 'held') fail('This auction was reversed');
  const b = req.body || {}, held = b.held === true, reason = String(b.reason || '').trim().slice(0, 200), by = req.user.username;
  if (b.held !== true && b.held !== false) fail('Say whether the auction was taken by the company');
  if (reason.length < 5) fail('Give the reason (at least 5 letters)');
  if (held === !!a.heldByCompany) fail(held ? 'This auction is already marked as taken by the company' : 'This auction is not marked as taken by the company');
  const payouts = await ChitPayout.find({ auctionId: a.id, status: 'held' }).lean();
  let reversed = [];
  if (held) {
    if (a.type !== 'auction') fail('Only an auction (not a company chit month or the last month) can be marked as taken by the company');
    // A company auction (won by the company's own member) becomes one the company kept: only while nothing was lent out or recovered on it.
    if (a.companyWin && await ChitCompanyEntry.exists({ 'allocations.auctionId': a.id, status: 'held' })) fail('This company auction has money given out or recovered; reverse those entries first');
    if (payouts.some(p => p.deductionPaise > 0)) fail('A payout of this auction kept back the winner\'s dues; reverse that payout first');
    if (payouts.some(p => p.fromHeldId)) fail('A payout of this auction was paid from money kept on another auction; reverse that payout first');
    reversed = payouts;
  } else {
    if (await heldUsedPaise(a.id)) fail('Money kept on this auction has been paid to other winners; reverse those payouts first');
    const g = shape(await group404(a.groupId));   // a member's own auction cannot be below the commission
    if (figures({ valuePaise: g.valuePaise, months: g.months, auctionPaise: a.auctionPaise, commissionBp: a.commissionBp }).error) fail('The auction amount is less than the commission, which only the company can take. Correct the amount first');
    if (a.auctionPaise < (g.minBidPaise || 0)) fail(minBidText(g.minBidPaise) + '. Correct the amount first');
  }
  const edit = { at: today(), by, reason, before: { heldByCompany: !!a.heldByCompany }, after: { heldByCompany: held } };
  const done = await ChitAuction.findOneAndUpdate({ id: a.id, status: 'held', heldByCompany: a.heldByCompany ? true : { $ne: true } }, { $set: { heldByCompany: held }, $push: { edits: edit } }, { new: true }).lean();
  if (!done) fail('This auction was changed by someone else just now; open it again', 409);
  const why = (held ? 'Marked as taken by the company: ' : 'No longer taken by the company: ') + reason;
  const undo = { status: 'reversed', reverseReason: why.slice(0, 200), reversedBy: by, reversedAt: today() };
  if (held) {
    if (reversed.length) await ChitPayout.updateMany({ id: { $in: reversed.map(p => p.id) }, status: 'held' }, { $set: undo });
    await ChitPayout.create(keptPayout(done, by));
  } else await ChitPayout.updateMany({ auctionId: a.id, mode: 'company', status: 'held' }, { $set: undo });
  res.locals.audit = { groupId: a.groupId, auctionId: a.id, month: a.month, winnerName: a.winnerName, heldByCompany: held, reason,
    ...(reversed.length ? { payoutsReversed: reversed.length, payoutsReversedPaise: reversed.reduce((t, p) => t + p.amountPaise, 0) } : {}) };
  res.json({ ...auctionRow(done), payoutsReversed: reversed.length });
};

// POST /api/chit/auctions/:aid/reverse { reason }: the entry stays on record, marked reversed; the winner can then win again.
exports.reverseAuction = async (req, res) => {
  const a = await ChitAuction.findOne({ id: String(req.params.aid || '') }).lean();
  if (!a) fail('No such auction', 404);
  const reason = String((req.body || {}).reason || '').trim();
  if (reason.length < 5) fail('Give a reason of at least 5 characters');
  if (a.heldByCompany && await heldUsedPaise(a.id)) fail('Money kept on this auction has been paid to other winners; reverse those payouts first');
  if (await ChitPayout.exists({ auctionId: a.id, status: 'held', mode: { $ne: 'company' } })) fail('Money has been paid out for this auction; reverse the payouts first');
  if (await ChitCompanyEntry.exists({ 'allocations.auctionId': a.id, status: 'held' })) fail('This company auction has settlement entries; reverse them first');
  const done = await ChitAuction.findOneAndUpdate({ id: a.id, status: 'held' }, { $set: { status: 'reversed', reverseReason: reason.slice(0, 200), reversedBy: req.user.username, reversedAt: today() } }, { new: true }).lean();
  if (!done) fail('This auction is already reversed', 409);
  if (a.heldByCompany) await ChitPayout.updateMany({ auctionId: a.id, mode: 'company', status: 'held' }, { $set: { status: 'reversed', reverseReason: ('Auction reversed: ' + reason).slice(0, 200), reversedBy: req.user.username, reversedAt: today() } });
  res.locals.audit = { groupId: a.groupId, auctionId: a.id, month: a.month, winnerName: a.winnerName, auctionPaise: a.auctionPaise, reason: done.reverseReason };
  await applyAdvancesToShortage(a.groupId);   // the month is no longer final: what was moved on for it comes back
  res.json(auctionRow(done));
};

// ---- Collection: what each member owes for a month (chit value ÷ months less the month's dividends) against what they have paid (ChitPayment entries), with the excess or
// shortage. Payments are collected one by one; an excess can be moved to another month of the group or to another group the same person is in.
const MODES = ['cash', 'upi', 'bank'];
const monthOf = (g, v) => {
  const month = Number(v);
  if (!Number.isInteger(month) || month < 1 || month > g.months) fail(`Choose a month from 1 to ${g.months}`);
  return month;
};
const entryRow = ({ _id, __v, createdAt, updatedAt, tenantId, ...e }) => e;
const moneyOf = (v, what) => {
  let p;
  try { p = toPaise(v); } catch (e) { fail(`Enter the ${what} as an amount of money`); }
  if (!(p > 0)) fail(`Enter the ${what}`);
  return p;
};

// Amounts typed in the old "Advance paid" box become a payment called "Advance", once (the entry's id comes from the advance's, so doing it again changes nothing).
async function carryOldAdvances(groupId, month) {
  for (const a of await ChitAdvance.find({ groupId, month, amountPaise: { $gt: 0 } }).lean()) {
    try { await ChitPayment.findOneAndUpdate({ id: 'cp-' + a.id }, { $setOnInsert: { id: 'cp-' + a.id, groupId, month, memberId: a.memberId, kind: 'advance', amountPaise: a.amountPaise, date: (a.updatedAt ? new Date(a.updatedAt) : new Date()).toISOString().slice(0, 10), createdBy: a.updatedBy || '' } }, { upsert: true }); }
    catch (e) { if (e.code !== 11000) throw e; }   // two screens opened at once: the other one carried it
  }
}

// What the group collected on a day, from the members, split by the month it went to: earlier months (their shortage), the month on screen, later months (advance).
// byMember: who paid, how much, and the months it filled (most paid first). names: memberId → name.
function collectedOn(entries, day, month, names = {}, shortOf = null) {
  const got = entries.filter(e => e.status === 'held' && e.date === day && (e.kind === 'payment' || e.kind === 'advance'));
  const sum = list => list.reduce((t, e) => t + e.amountPaise, 0), earlier = got.filter(e => e.month < month);
  const people = {};
  for (const e of got) {
    const p = people[e.memberId] || (people[e.memberId] = { memberId: e.memberId, name: names[e.memberId] || '', totalPaise: 0, lateFeePaise: 0, months: {} });
    p.totalPaise += e.amountPaise; p.lateFeePaise += e.lateFeePaise || 0; p.months[e.month] = (p.months[e.month] || 0) + e.amountPaise;
  }
  // moves: where the money of the months they paid went on its own (an advance applied to an earlier month's shortage, an excess moved to the next month), with
  // what that month is still short after it (shortOf), so each payment says how much it took off which month.
  const movesOf = p => entries.filter(e => e.status === 'held' && e.auto && e.kind === 'move_out' && e.memberId === p.memberId && p.months[e.month] != null)
    .map(e => { const to = e.other ? e.other.month : 0, amountPaise = -e.amountPaise, back = to < e.month;
      return { from: e.month, to, amountPaise, kind: back ? 'shortage' : 'excess', ...(back && shortOf ? { stillShortPaise: shortOf(p.memberId, to) } : {}) }; })
    .sort((a, b) => a.from - b.from || a.to - b.to);
  const byMember = Object.values(people).map(p => ({ memberId: p.memberId, name: p.name, totalPaise: p.totalPaise, lateFeePaise: p.lateFeePaise,
    parts: Object.entries(p.months).map(([m, a]) => ({ month: Number(m), amountPaise: a, kind: Number(m) < month ? 'earlier' : Number(m) === month ? 'this' : 'later' })).sort((a, b) => a.month - b.month), moves: movesOf(p) }))
    .sort((a, b) => b.totalPaise - a.totalPaise || a.name.localeCompare(b.name));
  return { date: day, totalPaise: sum(got), lateFeePaise: lateFee.lateFeeOf(got),   // the late fees taken with it, on top
    toEarlierPaise: sum(earlier), toThisMonthPaise: sum(got.filter(e => e.month === month)), toLaterPaise: sum(got.filter(e => e.month > month)),
    earlierMonths: [...new Set(earlier.map(e => e.month))].sort((a, b) => a - b), members: byMember.length, byMember };
}

// The late fee of every member of a group (services/chitLateFee.js), by member id. members: the people's records; ledger: the group's (services/chitDues.js).
const memberLates = (g, members, ledger, auctions, payments) => Object.fromEntries(ledger.members.map(r => [r.memberId, lateFee.memberLateFees({ group: g, member: members.find(m => m.id === r.memberId) || { id: r.memberId }, months: r.months, auctions, payments })]));
// As sent to a screen: the member's extra days, and each month up to this one: { month, dueDate, feePaise, chargedPaise }. The screen adds the fee of the months a receipt pays when its date is after dueDate.
const lateRow = (late, upTo = Infinity) => ({ extraGraceDays: late.extraGraceDays, graceNote: late.graceNote, months: Object.entries(late.months).map(([m, x]) => ({ month: Number(m), ...x })).filter(x => x.month <= upTo) });
// The late fee a screen asks for with a receipt (₹, blank or 0: not applied), checked against the rules: see planFees.
function feesOf(parts, date, sent) {
  const f = lateFee.planFees(parts, date, sent === undefined || sent === null || !String(sent).trim() || Number(sent) === 0 ? 0 : moneyOf(sent, 'late fee'));
  if (f.changed) fail(f.duePaise ? `The late fee for this receipt is ${(f.duePaise / 100).toFixed(2)}. Look again and save.` : 'There is no late fee on this receipt now. Look again and save.', 409, { code: 'late_fee_changed', lateFeePaise: f.duePaise });
  return f;
}

async function collectionView(raw, month) {
  const g = shape(raw);
  await carryAllOldAdvances({ groupId: g.id });   // every month: the earlier months' shortage is carried on to this one
  const [allAuctions, members, allEntries, groups, paybacks, remarks] = await Promise.all([
    ChitAuction.find({ groupId: g.id }).sort({ createdAt: 1 }).lean(),
    ChitMember.find({ id: { $in: raw.memberIds } }).sort({ name: 1 }).lean(),
    ChitPayment.find({ groupId: g.id }).sort({ date: 1, createdAt: 1 }).lean(),
    ChitGroup.find({ id: { $ne: g.id }, memberIds: { $in: raw.memberIds } }).select('id name number months memberIds startDate endDate auctionDate auctionDay auctionDateList').lean(),
    ChitExcessPayback.find({ groupId: g.id }).lean(),
    ChitRemark.find({ memberId: { $in: raw.memberIds }, groupId: { $in: [g.id, ''] } }).lean()
  ]);
  const said = openRemarks(remarks, allEntries);
  const auctions = allAuctions.filter(a => a.month === month && a.status === 'held'), entries = allEntries.filter(e => e.month === month);
  const ledger = groupLedger({ group: g, members: members.map(m => ({ id: m.id, name: m.name, phone: m.phone, inGroup: true })), auctions: allAuctions, payments: allEntries, today: today() });
  const carried = Object.fromEntries(ledger.members.map(r => [r.memberId, carriedShort(r.months, month)]));
  // Carried forward, as in a paper ledger: every earlier month's figures brought forward (due and paid of the months auctioned, the balance), and the total
  // from the start of the chit up to this month. Only months whose auction is done are carried: money paid for a month not auctioned yet stays its advance.
  // Nothing moves between months: the figures only add up.
  const cumOf = r => {
    const before = r.months.filter(x => x.month < month && x.isDue), cell = r.months[month - 1] || { duePaise: 0, paidPaise: 0, isDue: false };
    const bfDuePaise = before.reduce((t, x) => t + x.duePaise, 0), bfPaidPaise = before.reduce((t, x) => t + x.paidPaise, 0);
    const toDuePaise = bfDuePaise + (cell.isDue ? cell.duePaise : 0), toPaidPaise = bfPaidPaise + (cell.isDue ? cell.paidPaise : 0);
    return { bfDuePaise, bfPaidPaise, bfBalancePaise: bfPaidPaise - bfDuePaise, toDuePaise, toPaidPaise, toBalancePaise: toPaidPaise - toDuePaise };
  };
  const cum = Object.fromEntries(ledger.members.map(r => [r.memberId, cumOf(r)]));
  const due = monthDue(g, auctions), mine = entries.filter(e => raw.memberIds.includes(e.memberId)), paid = {};
  for (const e of mine) if (e.status === 'held') paid[e.memberId] = (paid[e.memberId] || 0) + e.amountPaise;
  for (const e of mine) if (!(e.memberId in paid)) paid[e.memberId] = 0;   // only reversed entries: still "entered"
  const c = collection(members.map(m => ({ id: m.id, name: m.name, phone: m.phone, spare: isSpare(g, m.id, month) })), due.duePaise, paid);
  // The month's state: Not Due Yet (date not come), Auction Pending (date passed, no auction recorded: the share is only an estimate) or finalized (see services/chitDues).
  const date = g.auctions[month - 1] || '', status = auctions.length ? STATUS.FINAL : !(date && date <= today()) ? STATUS.FUTURE : STATUS.PENDING;   // final once its auction is recorded (held early too)
  // What can be moved to another month or group: the money above a finalized month's due, or all the money paid for a month that is not finalized (an advance).
  const movable = r => (status === STATUS.FINAL ? Math.max(0, r.balancePaise) : Math.max(0, r.paidPaise));
  // Pending: this group's earlier months' shortage plus this month's balance still to pay, the one figure to collect from the member now. A month not finalized (Not Due Yet,
  // Auction Pending) is only an estimate, so it adds nothing: pending is then just what earlier months are short.
  const excessIds = new Set(raw.excessMemberIds || []), paidAll = Object.fromEntries(ledger.members.map(r => [r.memberId, r.paidPaise]));
  const curMonth = (ledger.months.find(m => !m.isDue) || {}).month, owedBy = excessByMember(ledger, [...excessIds], allEntries, '9999-12-31', curMonth, paybacks);   // what each ticked member is still owed (months auctioned, less paid back)
  // Money held with each member (received, not in any month or group: Collect from member's held excess), shown beside their row and in the totals.
  const heldBy = {}; for (const w of await ChitWallet.find({ memberId: { $in: raw.memberIds }, status: 'held' }).select('memberId amountPaise status').lean()) heldBy[w.memberId] = (heldBy[w.memberId] || 0) + w.amountPaise;
  const latesOf = memberLates(g, members, ledger, allAuctions, allEntries);
  // How each member pays, and where they stand in the month being collected (only on that month's screen).
  const plans = Object.fromEntries(ledger.members.map(r => [r.memberId, planProgress({ group: g, member: members.find(m => m.id === r.memberId), months: r.months, today: today() })]));
  const planOfRow = id => ({ paymentPlan: plans[id].paymentPlan, plan: plans[id].month === month ? plans[id] : null });
  const rows = c.rows.map(r => { const k = carried[r.memberId] || { previousShortPaise: 0, previousMonths: [] }; return { ...r, ...k, ...planOfRow(r.memberId), late: lateRow(latesOf[r.memberId], month), heldPaise: Math.max(0, heldBy[r.memberId] || 0), ...(cum[r.memberId] || {}), excess: excessIds.has(r.memberId), excessOwedPaise: owedBy[r.memberId] || 0, paidBackPaise: paidBackOf(paybacks, r.memberId), paidAllPaise: paidAll[r.memberId] || 0, pendingPaise: k.previousShortPaise + (status === STATUS.FINAL ? Math.max(0, -r.balancePaise) : 0) }; });
  return {
    group: { id: g.id, name: g.name, valuePaise: g.valuePaise, months: g.months, auctions: g.auctions, memberCount: raw.memberIds.length, settledAt: raw.settledAt || '', allAuctioned: !ledger.months.some(m => !m.isDue), ...lateFee.settingsOf(g) },
    month, date: g.auctions[month - 1], status, estimated: status !== STATUS.FINAL, sharePaise: due.basePaise, ...due,
    auctions: auctions.map(a => ({ id: a.id, winnerName: a.winnerName, auctionPaise: a.auctionPaise, dividendPaise: a.dividendPaise, netPayablePaise: a.netPayablePaise, setsDividend: a.id === due.dividendFromId })),
    rows: rows.map(r => ({ ...r, remark: said.get(r.memberId) || null, advancePaise: movable(r), movablePaise: movable(r), entries: mine.filter(e => e.memberId === r.memberId).map(entryRow),
      otherGroups: groups.filter(x => x.memberIds.includes(r.memberId)).map(x => ({ id: x.id, name: x.name, number: x.number, months: shape(x).months })) })),
    totals: { ...c.totals, heldPaise: rows.reduce((t, r) => t + r.heldPaise, 0), previousShortPaise: rows.reduce((t, r) => t + r.previousShortPaise, 0), pendingPaise: rows.reduce((t, r) => t + r.pendingPaise, 0),
      ...Object.fromEntries(['bfDuePaise', 'bfPaidPaise', 'bfBalancePaise', 'toDuePaise', 'toPaidPaise', 'toBalancePaise'].map(k => [k, rows.reduce((t, r) => t + (r[k] || 0), 0)])),
      excessMembers: rows.filter(r => r.excess).length, excessOwedPaise: excessAuctionedPaise(ledger, [...excessIds], allEntries, '9999-12-31', paybacks), excessPaidBackPaise: paidBackOf(paybacks) },   // only the months whose auction is done, less what was paid back
    today: collectedOn(allEntries.filter(e => raw.memberIds.includes(e.memberId)), today(), month, Object.fromEntries(members.map(m => [m.id, m.name])),
      (id, mo) => { const r = ledger.members.find(x => x.memberId === id), c = r && r.months[mo - 1]; return c && c.isDue ? Math.max(0, c.overduePaise || 0) : 0; }),
    modes: MODES
  };
}

// GET /api/chit/groups/:id/collection/:month
// GET /api/chit/groups/:id/collection/:month/activity?memberId=: one member's month, entry by entry and change by change, newest first: each entry added (with who and
// when, the receipt, how paid, where a move went or came from, the payment it came from), every correction of its amount, date or mode (before → after, who, why) and every
// delete (who, why). Automatic moves are by "system". Deleted entries are kept, so the whole story is here.
exports.collectionActivity = async (req, res) => {
  const raw = await group404(req.params.id), g = shape(raw), month = monthOf(g, req.params.month), memberId = String(req.query.memberId || '');
  const m = await ChitMember.findOne({ id: memberId }).select('id name').lean() || fail('No such member', 404);
  const pays = await ChitPayment.find({ groupId: g.id, month, memberId }).lean();
  const froms = await ChitPayment.find({ id: { $in: pays.map(p => p.fromPaymentId).filter(Boolean) } }).select('id receiptNo date amountPaise mode month groupId').lean();
  const iso = d => (d instanceof Date ? d.toISOString() : String(d || ''));
  const entry = p => ({ id: p.id, kind: p.kind, amountPaise: p.amountPaise, lateFeePaise: p.lateFeePaise || 0, date: p.date, mode: p.mode || '', receiptNo: p.receiptNo || '', note: p.note || '', other: p.other || null, auto: !!p.auto, linkId: p.linkId || '', collectedBy: p.collectedBy || '',
    status: p.status, ...(p.fromPaymentId && froms.find(x => x.id === p.fromPaymentId) ? { source: { ...froms.find(x => x.id === p.fromPaymentId), groupName: g.name } } : {}) });
  const events = [];
  for (const p of pays) {
    const e = entry(p), edits = p.edits || [];
    const first = edits.length ? { amountPaise: edits[0].fromAmountPaise, lateFeePaise: edits[0].fromLateFeePaise ?? e.lateFeePaise, date: edits[0].fromDate, mode: edits[0].fromMode || e.mode } : { amountPaise: e.amountPaise, lateFeePaise: e.lateFeePaise, date: e.date, mode: e.mode };
    events.push({ at: iso(p.createdAt), type: 'added', by: p.createdBy || (p.auto ? 'system' : ''), entry: { ...e, ...first, collectedBy: (edits.find(x => x.fromCollectedBy) || {}).fromCollectedBy || e.collectedBy } });
    edits.forEach((x, i) => { const nx = edits[i + 1], to = nx ? { amountPaise: nx.fromAmountPaise, lateFeePaise: nx.fromLateFeePaise ?? e.lateFeePaise, date: nx.fromDate, mode: nx.fromMode || e.mode } : { amountPaise: e.amountPaise, lateFeePaise: e.lateFeePaise, date: e.date, mode: e.mode };
      const later = edits.slice(i + 1).find(y => y.fromCollectedBy); to.collectedBy = later ? later.fromCollectedBy : e.collectedBy;
      events.push({ at: iso(x.at), type: 'edited', by: x.by || '', reason: x.reason || '', entry: e, from: { amountPaise: x.fromAmountPaise, lateFeePaise: x.fromLateFeePaise ?? to.lateFeePaise, date: x.fromDate, mode: x.fromMode || '', collectedBy: x.fromCollectedBy || '' }, to }); });
    if (p.status === 'reversed') events.push({ at: iso(p.reversedAt), type: 'deleted', by: p.reversedBy || '', reason: p.reverseReason || '', entry: e });
  }
  events.sort((a, b) => b.at.localeCompare(a.at) || (a.type === 'added' ? 1 : -1));
  const held = pays.filter(p => p.status === 'held').reduce((t, p) => t + p.amountPaise, 0);
  res.json({ group: { id: g.id, name: g.name }, month, member: { id: m.id, name: m.name }, paidPaise: held, entries: pays.length, events });
};

exports.getCollection = async (req, res) => {
  const raw = await group404(req.params.id);
  res.json(await collectionView(raw, monthOf(shape(raw), req.params.month)));
};

// POST /api/chit/groups/:id/collection/:month/payments { memberId, amount (₹), mode, date?, note?, carry? }: money collected from a member for the month. Several add up.
// With carry: true the amount first pays the member's shortage of earlier months, oldest first, and the rest goes to this month: one receipt for all of it, the parts
// linked so that deleting the payment deletes every part. Or { all: true, mode, date? }: every member with nothing entered for the month pays what they owe.
// lateFee (₹, one member only): the late fee taken on top of the amount, as the screen shows it; checked against the group's rules and kept apart on each late month's part
// (services/chitLateFee.js). Left out or 0: none is taken, and what was due is noted in the activity log.
exports.collect = async (req, res) => {
  const raw = await group404(req.params.id), g = shape(raw), month = monthOf(g, req.params.month), b = req.body || {};
  const mode = String(b.mode || '').toLowerCase();
  if (!MODES.includes(mode)) fail('Choose how it was paid: cash, UPI or bank');
  const date = String(b.date || '').trim() || today();
  if (!isDate(date)) fail('The date is not a valid date');
  if (date > today()) fail('The date cannot be in the future');
  const note = String(b.note || '').trim().slice(0, 200);
  // The money goes into the month it is collected on, whatever its date (an earlier month's money is often entered later). The rule that sent money dated after
  // the month's auction to the next month is switched off; `earlier` is still accepted and ignored.
  const into = month;
  const who = await collectionPerson(req);
  let rows, fee = { fees: [], skippedPaise: 0 }, late = { lateFeePaise: 0, skippedPaise: 0 };
  if (b.all) {
    const v = await collectionView(raw, month);
    // A daily or weekly member's month is still being collected: never marked paid in one go here.
    rows = v.rows.filter(r => !r.entered && r.duePaise > 0 && !(r.plan && r.paymentPlan !== 'monthly')).map(r => ({ memberId: r.memberId, amountPaise: r.duePaise }));
    if (!rows.length) fail('Every monthly member already has a payment entered for this month');
  } else {
    const memberId = String(b.memberId || '');
    if (!raw.memberIds.includes(memberId)) fail('Choose a member of this group');
    const amountPaise = moneyOf(b.amount, 'amount collected');
    if (amountPaise > g.valuePaise) fail('The amount cannot be more than the chit value');
    rows = [{ memberId, amountPaise }];
    const row = b.carry || g.enableLateFee ? (await collectionView(raw, month)).rows.find(r => r.memberId === memberId) : null;
    const lateOf = row ? { months: Object.fromEntries(row.late.months.map(x => [x.month, x])) } : null;
    const auditFee = () => ({ ...(fee.fees.some(Boolean) ? { lateFeePaise: fee.duePaise } : {}), ...(fee.skippedPaise ? { lateFeeSkippedPaise: fee.skippedPaise } : {}) });
    if (b.carry) {
      const parts = oldestFirst(row.previousMonths, month, amountPaise);
      if (parts.length > 1 || parts[0].month !== month) {
        fee = feesOf(parts.map(p => ({ month: p.month, late: lateOf })), date, b.lateFee);
        const linkId = newId('col'), receiptNo = receiptText(await nextReceipts(1));
        await ChitPayment.insertMany(parts.map((p, i) => ({ id: newId('cp'), groupId: g.id, month: p.month, memberId, kind: 'payment', amountPaise: p.amountPaise, lateFeePaise: fee.fees[i], mode, date, note, receiptNo, linkId, ...who, createdBy: req.user.username })));
        await rememberPerson(req, who);
        res.locals.audit = { groupId: g.id, groupName: g.name, month, memberId, memberName: row.name, amountPaise, ...auditFee(), mode, receiptNo, linkId, collectedBy: who.collectedBy, parts };
        return res.status(201).json({ ...(await collectionView(raw, month)), saved: { linkId, receiptNo, parts } });
      }
    }
    fee = feesOf([{ month, late: lateOf }], date, b.lateFee);
    late = auditFee();
  }
  const first = await nextReceipts(rows.length);
  await ChitPayment.insertMany(rows.map((r, i) => ({ id: newId('cp'), groupId: g.id, month: into, memberId: r.memberId, kind: 'payment', amountPaise: r.amountPaise, lateFeePaise: fee.fees[i] || 0, mode, date, note,
    receiptNo: receiptText(first + i), ...who, createdBy: req.user.username })));
  await rememberPerson(req, who);
  res.locals.audit = { groupId: g.id, groupName: g.name, month: into, members: rows.length, amountPaise: rows.reduce((t, r) => t + r.amountPaise, 0), ...late, mode, collectedBy: who.collectedBy, all: !!b.all };
  res.status(201).json(await collectionView(raw, month));
};

// POST /api/chit/groups/:id/collection/:month/move { memberId, amount (₹), toGroupId?, toMonth, toMemberId?, note? }: move (part of) a member's excess for the month to another month of
// this group, or to a month of another group the same person is in. It always goes to a month of a group: nothing is
// held with the member. toMemberId: give it to ANOTHER person instead: it goes to a month of a group that person is in (this group or another). Never more than the excess. The two halves are reversed together.
exports.moveExcess = async (req, res) => {
  const raw = await group404(req.params.id), g = shape(raw), month = monthOf(g, req.params.month), b = req.body || {};
  const memberId = String(b.memberId || '');
  if (!raw.memberIds.includes(memberId)) fail('Choose a member of this group');
  const toMemberId = String(b.toMemberId || '') || memberId, otherPerson = toMemberId !== memberId;
  const toMember = otherPerson ? await ChitMember.findOne({ id: toMemberId }).lean() || fail('Choose the person to move it to', 404) : null;
  if (b.toWallet) fail('Money can no longer be held with a member. Choose a month to move it to');
  const amountPaise = moneyOf(b.amount, 'amount to move');
  const row = (await collectionView(raw, month)).rows.find(r => r.memberId === memberId);
  const linkId = newId('mv'), date = today(), note = String(b.note || '').trim().slice(0, 200), by = req.user.username;
  const guard = () => {
    if (!row || !(row.movablePaise > 0)) fail('There is no advance or excess to move');
    if (amountPaise > row.movablePaise) fail(`Only the advance or excess can be moved: at most ${(row.movablePaise / 100).toFixed(2)}`);
  };
  const toRaw = b.toGroupId && b.toGroupId !== g.id ? await group404(b.toGroupId) : raw, to = shape(toRaw), toMonth = monthOf(to, b.toMonth);
  if (!otherPerson && to.id === g.id && toMonth === month) fail('Choose a different month or group to move it to');
  if (!toRaw.memberIds.includes(toMemberId)) fail(`${otherPerson ? toMember.name : 'This person'} is not a member of ${to.name}`);
  guard();
  const outNote = note || (otherPerson ? `To ${toMember.name}` : ''), inNote = note || (otherPerson ? `From ${row.name}` : '');
  await ChitPayment.insertMany([
    { id: newId('cp'), groupId: g.id, month, memberId, kind: 'move_out', amountPaise: -amountPaise, date, note: outNote, linkId, other: { groupId: to.id, groupName: to.name, month: toMonth, ...(otherPerson ? { memberId: toMember.id, memberName: toMember.name } : {}) }, createdBy: by },
    { id: newId('cp'), groupId: to.id, month: toMonth, memberId: toMemberId, kind: 'move_in', amountPaise, date, note: inNote, linkId, other: { groupId: g.id, groupName: g.name, month, ...(otherPerson ? { memberId, memberName: row.name } : {}) }, createdBy: by }
  ]);
  res.locals.audit = { groupId: g.id, groupName: g.name, month, memberId, memberName: row.name, amountPaise, toGroupId: to.id, toGroupName: to.name, toMonth, ...(otherPerson ? { toMemberId, toMemberName: toMember.name } : {}) };
  res.status(201).json(await collectionView(raw, month));
};

// POST /api/chit/payments/:pid/move { toGroupId?, toMonth, amount? (₹, all of it when blank), reason }: a payment entered for the wrong month or group is moved, all of it
// or part, to another month of this group or to a month of another group the same member is in. Unlike moving an excess, this can leave the month short: that is
// the point. It is the usual pair of move entries (reversed together, which puts it back), linked to the payment, and never more than is left of the payment or
// than the member has paid for the month.
exports.movePayment = async (req, res) => {
  const p = await ChitPayment.findOne({ id: String(req.params.pid || '') }).lean();
  if (!p) fail('No such payment', 404);
  if (p.status !== 'held') fail('This payment was deleted');
  if (!['payment', 'advance'].includes(p.kind)) fail('Only money collected from a member can be moved this way');
  await assertDate(req.user, 'chit', p.date, 'Changes to payments');
  const b = req.body || {}, reason = String(b.reason || '').trim();
  if (reason.length < 5) fail('Give the reason for the move (at least 5 letters)');
  const raw = await group404(p.groupId), g = shape(raw);
  const toRaw = b.toGroupId && b.toGroupId !== g.id ? await group404(b.toGroupId) : raw, to = shape(toRaw), toMonth = monthOf(to, b.toMonth);
  if (to.id === g.id && toMonth === p.month) fail('Choose a different month or group to move it to');
  if (!toRaw.memberIds.includes(p.memberId)) fail(`This person is not a member of ${to.name}`);
  const moved = (await ChitPayment.find({ fromPaymentId: p.id, kind: 'move_out', status: 'held' }).lean()).reduce((t, x) => t - x.amountPaise, 0);
  const row = (await collectionView(raw, p.month)).rows.find(r => r.memberId === p.memberId);
  const most = Math.min(p.amountPaise - moved, row ? row.paidPaise : 0);
  if (most <= 0) fail('Nothing is left of this payment to move');
  const blank = b.amount === undefined || b.amount === null || String(b.amount).trim() === '';
  const amountPaise = blank ? most : moneyOf(b.amount, 'amount to move');
  if (amountPaise > most) fail(`At most ${(most / 100).toFixed(2)} of this payment can be moved`);
  const linkId = newId('mv'), date = today(), note = reason.slice(0, 200), by = req.user.username;
  // All of it, to another month of this group: the payment itself goes to that month (nothing is left behind as a move).
  if (to.id === g.id && amountPaise === p.amountPaise && moved === 0) {
    if (!(await refile(p, toMonth, { by, reason: note }))) fail('This payment changed just now. Open it again.', 409);
    res.locals.audit = { groupId: g.id, groupName: g.name, month: p.month, memberId: p.memberId, paymentId: p.id, receiptNo: p.receiptNo || '', amountPaise, toMonth, refiled: true, reason: note };
    return res.status(201).json(await collectionView(raw, p.month));
  }
  await ChitPayment.insertMany([
    { id: newId('cp'), groupId: g.id, month: p.month, memberId: p.memberId, kind: 'move_out', amountPaise: -amountPaise, date, note, linkId, fromPaymentId: p.id, other: { groupId: to.id, groupName: to.name, month: toMonth }, createdBy: by },
    { id: newId('cp'), groupId: to.id, month: toMonth, memberId: p.memberId, kind: 'move_in', amountPaise, date, note, linkId, other: { groupId: g.id, groupName: g.name, month: p.month }, createdBy: by }
  ]);
  res.locals.audit = { groupId: g.id, groupName: g.name, month: p.month, memberId: p.memberId, paymentId: p.id, receiptNo: p.receiptNo || '', amountPaise, toGroupId: to.id, toGroupName: to.name, toMonth, reason: note };
  res.status(201).json(await collectionView(raw, p.month));
};

// POST /api/chit/payments/:pid/reverse { reason }: the entry stays on record, marked reversed; for a move, both halves.
exports.reversePayment = async (req, res) => {
  const p = await ChitPayment.findOne({ id: String(req.params.pid || '') }).lean();
  if (!p) fail('No such payment', 404);
  // A move only puts money back where it was collected, so deleting one needs no reason (one is recorded for it); any other entry needs the reason.
  const isMove = p.kind === 'move_out' || p.kind === 'move_in';
  const reason = String((req.body || {}).reason || '').trim() || (isMove ? 'Move deleted' : '');
  if (reason.length < 5) fail('Give a reason of at least 5 characters');
  if (p.status !== 'held') fail('This entry is already reversed', 409);
  if (p.kind === 'deduction') fail('This was deducted from an auction payout: reverse that payout instead');
  if (await ChitPayment.exists({ fromPaymentId: p.id, kind: 'move_out', status: 'held' })) fail('Part of this payment was moved to another month or group. Delete that move first.');
  await assertDate(req.user, 'chit', p.date, 'Deleting payments');
  await reverseLinked(p, reason, req.user.username);
  res.locals.audit = { groupId: p.groupId, month: p.month, memberId: p.memberId, kind: p.kind, amountPaise: p.amountPaise, ...(p.lateFeePaise ? { lateFeePaise: p.lateFeePaise } : {}), linkId: p.linkId || '', reason };
  res.json(await collectionView(await group404(p.groupId), p.month));
};

// Re-filing a whole payment into another month of its own group: the payment itself goes there (its receipt, Edit and Delete with it), with the
// change kept on it (refiles). Answers true when it was re-filed (false: it changed meanwhile).
async function refile(p, toMonth, { by, reason, bulkId = '' }) {
  const r = await ChitPayment.updateOne({ id: p.id, status: 'held', month: p.month }, { $set: { month: toMonth, ...(bulkId ? { bulkId } : {}) },
    $push: { refiles: { from: p.month, to: toMonth, by, at: new Date().toISOString(), reason: String(reason || '').slice(0, 200), ...(bulkId ? { bulkId } : {}) } } });
  return r.modifiedCount === 1;
}
const wholeLeft = async p => !(await ChitPayment.exists({ fromPaymentId: p.id, kind: 'move_out', status: 'held' }));

// Bulk move (services/chitBulkMove): many members' payments entered in one month of a group that belong to another month, moved together.
// GET  /api/chit/groups/:id/bulk-move?fromMonth&toMonth&from&to: the payments that would move (member, date, receipt, what is left of each), oldest first.
// POST /api/chit/groups/:id/bulk-move { fromMonth, toMonth, paymentIds, reason? }: each chosen payment (what is left of it) is moved, as Move to another month
//   would, with one bulkId for the lot; a payment dated an earlier day still needs that day's approval (it is skipped and named).
// POST /api/chit/bulk-moves/:bulkId/undo: every move of that lot is put back.
const BM = require('../services/chitBulkMove');
async function bulkList(raw, q) {
  // toGroupId: another group (only members who are in it too are listed; the rest are counted in `left out`).
  const g = shape(raw), fromMonth = monthOf(g, q.fromMonth), toRaw = q.toGroupId && String(q.toGroupId) !== g.id ? await group404(q.toGroupId) : raw, to = shape(toRaw), toMonth = monthOf(to, q.toMonth);
  if (to.id === g.id && toMonth === fromMonth) fail('Choose a different month or group to move to');
  for (const d of [q.from, q.to]) if (d && !isDate(String(d))) fail('The date is not a valid date');
  const [pays, people] = await Promise.all([ChitPayment.find({ groupId: g.id }).lean(), ChitMember.find({ id: { $in: raw.memberIds } }).select('id name').lean()]);
  const names = new Map(people.map(m => [m.id, m.name]));
  const both = to.id === g.id ? raw.memberIds : raw.memberIds.filter(id => toRaw.memberIds.includes(id));
  const all = BM.candidates(pays, { fromMonth, from: String(q.from || ''), to: String(q.to || ''), memberIds: raw.memberIds });
  const leftOut = all.filter(x => !both.includes(x.payment.memberId));
  const rows = all.filter(x => both.includes(x.payment.memberId))
    .map(x => ({ id: x.payment.id, memberId: x.payment.memberId, name: names.get(x.payment.memberId) || '', date: x.payment.date, receiptNo: x.payment.receiptNo || '', mode: x.payment.mode || '', amountPaise: x.payment.amountPaise, leftPaise: x.leftPaise }));
  return { g, to, fromMonth, toMonth, rows, leftOut: { payments: leftOut.length, members: new Set(leftOut.map(x => x.payment.memberId)).size, amountPaise: leftOut.reduce((t, x) => t + x.leftPaise, 0) } };
}
exports.bulkMovePreview = async (req, res) => {
  const { g, to, fromMonth, toMonth, rows, leftOut } = await bulkList(await group404(req.params.id), req.query || {});
  res.json({ group: { id: g.id, name: g.name, months: g.months, auctions: g.auctions }, toGroup: { id: to.id, name: to.name, months: to.months }, fromMonth, toMonth, rows, leftOut, totalPaise: rows.reduce((t, r) => t + r.leftPaise, 0), members: new Set(rows.map(r => r.memberId)).size });
};
exports.bulkMove = async (req, res) => {
  const raw = await group404(req.params.id), b = req.body || {};
  const ids = Array.isArray(b.paymentIds) ? [...new Set(b.paymentIds.map(String))] : [];
  if (!ids.length) fail('Tick the payments to move');
  const { g, to, fromMonth, toMonth, rows } = await bulkList(raw, { fromMonth: b.fromMonth, toMonth: b.toMonth, toGroupId: b.toGroupId });
  const other = to.id !== g.id;
  const byId = new Map(rows.map(r => [r.id, r])), bulkId = newId('bm'), by = req.user.username, date = today();
  const reason = (String(b.reason || '').trim() || `Bulk move: month ${fromMonth} to ${other ? to.name + ' ' : ''}month ${toMonth}`).slice(0, 160);
  const pairs = [], skipped = [], refiled = [];
  for (const id of ids) {
    const r = byId.get(id);
    if (!r) { skipped.push({ id, why: other ? `Not in month ${fromMonth} any more, nothing is left of it, or the member is not in ${to.name}` : 'Not in month ' + fromMonth + ' any more, or nothing is left of it' }); continue; }
    try { await assertDate(req.user, 'chit', r.date, 'Changes to payments'); } catch (e) { skipped.push({ id, name: r.name, date: r.date, amountPaise: r.leftPaise, why: e.message }); continue; }
    const linkId = newId('mv'), note = `${reason} (collected ${r.date.split('-').reverse().join('-')})`.slice(0, 200);
    if (!other && r.leftPaise === r.amountPaise) {   // the whole payment, within this group: it is re-filed into the month itself (to another group it is a move pair)
      if (await refile({ id: r.id, month: fromMonth }, toMonth, { by, reason, bulkId })) refiled.push(r); else skipped.push({ id, name: r.name, date: r.date, amountPaise: r.leftPaise, why: 'It changed just now' });
      continue;
    }
    pairs.push({ id: newId('cp'), groupId: g.id, month: fromMonth, memberId: r.memberId, kind: 'move_out', amountPaise: -r.leftPaise, date, note, linkId, fromPaymentId: r.id, bulkId, other: { groupId: to.id, groupName: to.name, month: toMonth }, createdBy: by },
      { id: newId('cp'), groupId: to.id, month: toMonth, memberId: r.memberId, kind: 'move_in', amountPaise: r.leftPaise, date, note, linkId, bulkId, other: { groupId: g.id, groupName: g.name, month: fromMonth }, createdBy: by });
  }
  if (!pairs.length && !refiled.length) fail(skipped.length ? `Nothing was moved: ${skipped[0].why}` : 'Nothing to move', 409, { skipped });
  if (pairs.length) await ChitPayment.insertMany(pairs);
  const moved = [...pairs.filter(p => p.kind === 'move_in'), ...refiled.map(r => ({ memberId: r.memberId, amountPaise: r.leftPaise }))], total = moved.reduce((t, p) => t + p.amountPaise, 0);
  res.locals.audit = { groupId: g.id, groupName: g.name, bulkId, fromMonth, toGroupId: to.id, toGroupName: to.name, toMonth, payments: moved.length, members: new Set(moved.map(p => p.memberId)).size, amountPaise: total, skipped: skipped.length, reason };
  res.status(201).json({ ...(await collectionView(raw, fromMonth)), bulk: { bulkId, fromMonth, toGroupId: to.id, toGroupName: to.name, toMonth, moved: moved.length, members: new Set(moved.map(p => p.memberId)).size, amountPaise: total, skipped } });
};
exports.undoBulkMove = async (req, res) => {
  const bulkId = String(req.params.bulkId || '');
  const list = await ChitPayment.find({ bulkId, status: 'held' }).lean();
  if (!list.length) fail('This bulk move has nothing left to undo', 409);
  const by = req.user.username, moves = list.filter(p => p.kind === 'move_out' || p.kind === 'move_in'), files = list.filter(p => p.kind === 'payment' || p.kind === 'advance');
  const r = moves.length ? await ChitPayment.updateMany({ bulkId, status: 'held', kind: { $in: ['move_out', 'move_in'] } }, { $set: { status: 'reversed', reverseReason: 'Bulk move undone', reversedBy: by, reversedAt: today() } }) : { modifiedCount: 0 };
  let back = 0, fromMonth = 0;
  for (const p of files) {   // a re-filed payment goes back to the month it came from (still in the month this bulk move put it in)
    const last = (p.refiles || []).filter(x => x.bulkId === bulkId).pop();
    if (!last || p.month !== last.to) continue;
    fromMonth = last.from;
    if (await refile(p, last.from, { by, reason: 'Bulk move undone' })) { back++; await ChitPayment.updateOne({ id: p.id }, { $unset: { bulkId: 1 } }); }
  }
  const src = moves.find(p => p.kind === 'move_out') || list[0], g = await group404(src.groupId);   // the group it was moved out of
  fromMonth = fromMonth || src.month;
  res.locals.audit = { groupId: g.id, groupName: g.name, bulkId, entries: r.modifiedCount, refiledBack: back };
  res.json({ ...(await collectionView(g, fromMonth)), undone: r.modifiedCount / 2 + back });
};

// POST /api/chit/groups/:id/members/:mid/undo-moves { reason?, month? }: every move of this member's money in this group made by a person (both halves of each pair,
// wherever the other half is), newest first, as if each were deleted by hand: the money goes back where it was collected. Automatic moves (worked out again by
// themselves) and the one-time move of payments collected after an auction (by 'system') are left alone. A move dated an earlier day still needs that day's
// approval: it is left as it is and named in `skipped`. month: the month whose collection view is answered.
exports.undoMoves = async (req, res) => {
  const raw = await group404(req.params.id), g = shape(raw), memberId = String(req.params.mid || ''), b = req.body || {};
  if (!raw.memberIds.includes(memberId)) fail('Choose a member of this group');
  const reason = String(b.reason || '').trim() || 'No reason given';   // moves only put money back where it was collected: the reason is optional
  const view = monthOf(g, b.month || 1);
  const mine = await ChitPayment.find({ groupId: g.id, memberId, kind: { $in: ['move_out', 'move_in'] }, status: 'held', auto: { $ne: true }, createdBy: { $ne: 'system' } }).sort({ createdAt: -1, _id: -1 }).lean();
  const seen = new Set(), undone = [], skipped = [], by = req.user.username;
  for (const e of mine) {
    const key = e.linkId || e.id;
    if (seen.has(key)) continue;
    seen.add(key);
    try { await assertDate(req.user, 'chit', e.date, 'Deleting payments'); } catch (err) { skipped.push({ month: e.month, date: e.date, amountPaise: e.amountPaise, why: err.message }); continue; }
    try { await reverseLinked(e, `Undo all moves: ${reason}`, by); undone.push({ month: e.month, amountPaise: e.amountPaise, kind: e.kind, other: e.other || null }); }
    catch (err) { skipped.push({ month: e.month, date: e.date, amountPaise: e.amountPaise, why: err.message }); }
  }
  // Payments re-filed into another month (Move, Bulk move): back to the month they were first entered in.
  for (const p of await ChitPayment.find({ groupId: g.id, memberId, status: 'held', kind: { $in: ['payment', 'advance'] }, 'refiles.0': { $exists: true } }).lean()) {
    const first = p.refiles[0].from;
    if (p.month === first) continue;
    try { await assertDate(req.user, 'chit', p.date, 'Changes to payments'); } catch (err) { skipped.push({ month: p.month, date: p.date, amountPaise: p.amountPaise, why: err.message }); continue; }
    if (await refile(p, first, { by, reason: `Undo all moves: ${reason}` })) { undone.push({ month: p.month, amountPaise: p.amountPaise, kind: 'refile', other: { groupName: g.name, month: first } }); await ChitPayment.updateOne({ id: p.id }, { $unset: { bulkId: 1 } }); }
  }
  if (!undone.length && !skipped.length) fail('This member has no moves to undo in this group', 409);
  res.locals.audit = { groupId: g.id, groupName: g.name, memberId, undone: undone.length, skipped: skipped.length, moves: undone.map(x => `month ${x.month} ${x.kind === 'move_out' ? 'to' : 'from'} ${x.other ? `${x.other.groupName || ''} month ${x.other.month}` : '?'} ${(Math.abs(x.amountPaise) / 100).toFixed(2)}`), reason };
  res.json({ ...(await collectionView(raw, view)), undoneMoves: undone.length, skippedMoves: skipped });
};

// What deleting an entry deletes with it, to show before it is confirmed: a payment collected from the member (one receipt) is deleted whole, every month of every
// group it was split over and the excess it kept with the member or used; a move, both its sides (amountPaise below zero on the side it left). Answers { receiptNo, parts: [{ groupName, month, amountPaise }], keptPaise, usedExcessPaise }.
async function linkedParts(e) {
  const pays = e.linkId ? await ChitPayment.find({ linkId: e.linkId, status: 'held' }).lean() : e.groupId ? [e] : [];
  const held = e.linkId ? await ChitWallet.find({ linkId: e.linkId, status: 'held' }).lean() : [];
  const names = Object.fromEntries((await ChitGroup.find({ id: { $in: [...new Set(pays.map(x => x.groupId))] } }).select('id name').lean()).map(g => [g.id, g.name]));
  const parts = pays.filter(x => ['payment', 'credit_in', 'move_out', 'move_in'].includes(x.kind)).sort((a, b) => (names[a.groupId] || '').localeCompare(names[b.groupId] || '') || a.month - b.month)
    .map(x => ({ id: x.id, groupId: x.groupId, groupName: names[x.groupId] || '', month: x.month, amountPaise: x.amountPaise, lateFeePaise: x.lateFeePaise || 0, kind: x.kind }));
  return { receiptNo: (pays.find(x => x.receiptNo) || held.find(x => x.receiptNo) || e).receiptNo || '', parts,
    keptPaise: held.filter(w => w.kind === 'deposit').reduce((t, w) => t + w.amountPaise, 0), usedExcessPaise: -held.filter(w => w.kind === 'apply').reduce((t, w) => t + w.amountPaise, 0) };
}
// GET /api/chit/payments/:pid/linked and /api/chit/wallet/:wid/linked: what deleting this entry deletes with it (linkedParts).
exports.paymentLinked = async (req, res) => {
  const p = await ChitPayment.findOne({ id: String(req.params.pid || '') }).lean();
  if (!p) fail('No such payment', 404);
  res.json(await linkedParts(p));
};
exports.walletLinked = async (req, res) => {
  const w = await ChitWallet.findOne({ id: String(req.params.wid || '') }).lean();
  if (!w) fail('No such entry', 404);
  res.json(await linkedParts(w));
};

// PUT /api/chit/payments/:pid { amount?, lateFee? (₹, only when one was taken; 0 takes it away), date?, mode?, reason }: corrects the amount and/or date of a payment collected from a member. The old values stay on the entry (edits).
// A payment collected together with other months or groups (one receipt) changes only this part: the receipt's total is the sum of its parts, so it follows; the date changes
// for every part of the receipt. An old receipt that kept money outside the chits: raising the part takes from that money first (keptChangePaise below zero); lowering it
// again gives back only what such a correction took.
exports.editPayment = async (req, res) => {
  const p = await ChitPayment.findOne({ id: String(req.params.pid || '') }).lean();
  if (!p) fail('No such payment', 404);
  const b = req.body || {}, reason = String(b.reason || '').trim();
  if (reason.length < 5) fail('Give a reason of at least 5 characters');
  if (p.status !== 'held') fail('A reversed entry cannot be changed', 409);
  if (p.kind !== 'payment') fail('Only money collected from a member can be changed; reverse other entries instead');
  const g = shape(await group404(p.groupId));
  const amountPaise = b.amount == null || String(b.amount).trim() === '' ? p.amountPaise : moneyOf(b.amount, 'amount collected');
  const date = String(b.date || '').trim() || p.date;
  if (!isDate(date)) fail('The date is not a valid date');
  if (date > today()) fail('The date cannot be in the future');
  if (amountPaise > g.valuePaise) fail('The amount cannot be more than the chit value');
  const mode = b.mode === undefined || b.mode === null || String(b.mode).trim() === '' ? (p.mode || 'cash') : String(b.mode).toLowerCase();
  if (!MODES.includes(mode)) fail('Choose how it was paid: cash, UPI or bank');
  const wasFee = p.lateFeePaise || 0, feeSent = b.lateFee !== undefined && b.lateFee !== null && String(b.lateFee).trim() !== '';
  const lateFeePaise = !feeSent ? wasFee : Number(b.lateFee) === 0 ? 0 : moneyOf(b.lateFee, 'late fee');
  if (lateFeePaise !== wasFee && !wasFee) fail('This payment has no late fee to correct');
  if (lateFeePaise > g.valuePaise) fail('The late fee cannot be more than the chit value');
  const sent = b.collectedBy === undefined ? null : await collectionPerson(req), wasKey = p.collectedKey || p.createdBy, who = sent && sent.collectedKey !== wasKey ? sent : null;
  if (amountPaise === p.amountPaise && lateFeePaise === wasFee && date === p.date && mode === (p.mode || 'cash') && !who) fail('Nothing was changed');
  // Today's payments: the Chit admin may correct them; an earlier day's (or moving one to an earlier day) needs the Owner's approval for that date.
  await assertDate(req.user, 'chit', p.date, 'Changes to payments');
  if (date !== p.date) await assertDate(req.user, 'chit', date, 'Payments');
  if (amountPaise < p.amountPaise) {
    const moved = (await ChitPayment.find({ fromPaymentId: p.id, kind: 'move_out', status: 'held' }).lean()).reduce((t, x) => t - x.amountPaise, 0);
    if (amountPaise < moved) fail(`${(moved / 100).toFixed(2)} of this payment was moved to another month or group; delete that move first or keep the amount at least that`);
  }
  // The cash of a receipt already handed over was signed for under the first person's name.
  const receipt = who && p.linkId ? await ChitPayment.find({ linkId: p.linkId, kind: 'payment' }).select('id').lean() : [p];
  if (who && await CashHandover.exists({ status: 'approved', 'lines.key': { $in: receipt.flatMap(x => [`chit_payment:${x.id}`, `chit_late_fee:${x.id}`]) } })) fail('This cash is already handed over. Reverse the handover first, then change the collection person', 409);
  const edit = { by: req.user.username, at: today(), reason: reason.slice(0, 200), fromAmountPaise: p.amountPaise, fromDate: p.date, fromMode: p.mode || '', fromLateFeePaise: wasFee, ...(who ? { fromCollectedBy: p.collectedBy || p.createdBy } : {}) };
  const done = await ChitPayment.findOneAndUpdate({ id: p.id, status: 'held', amountPaise: p.amountPaise, date: p.date }, { $set: { amountPaise, lateFeePaise, date, mode, ...(who || {}) }, $push: { edits: edit } }, { new: true }).lean();
  if (!done) fail('This entry was changed meanwhile. Look again and retry.', 409);
  // An old receipt that kept money with the member (no new one does): its total is what was received, so raising this part's amount comes out of what was kept, not on top of it.
  // Raising the part takes from the kept money first (never below what is still held for them: if it was used, only the rest is added on top); lowering it
  // gives back only what earlier corrections took from the kept money (never more than was first kept), and the rest lowers the total. A receipt with nothing kept changes its total, as before.
  let keptChangePaise = 0;
  const delta = amountPaise - p.amountPaise;
  if (p.linkId && delta !== 0) {
    // What was kept and then taken into this payment entirely (a deposit set to nothing and reversed by an earlier correction of it; its first amount is in its edits) comes back when the payment is lowered again.
    const dep = (await ChitWallet.findOne({ linkId: p.linkId, kind: 'deposit', status: 'held' }).lean())
      || (delta < 0 ? await ChitWallet.findOne({ linkId: p.linkId, kind: 'deposit', status: 'reversed', reverseReason: /^Taken into the payment/ }).sort({ reversedAt: -1 }).lean() : null);
    if (dep) {
      let change = 0;
      if (delta > 0) {
        const held = walletBalance(await ChitWallet.find({ memberId: dep.memberId, status: 'held' }).select('amountPaise status').lean());
        change = -Math.min(delta, dep.amountPaise, Math.max(0, held));
      } else change = Math.min(-delta, Math.max(0, ((dep.edits || [])[0] || { fromAmountPaise: dep.amountPaise }).fromAmountPaise - (dep.status === 'reversed' ? 0 : dep.amountPaise)));
      if (change) {
        const revived = dep.status === 'reversed', now = (revived ? 0 : dep.amountPaise) + change;
        const edit2 = { by: req.user.username, at: today(), reason: reason.slice(0, 200), fromAmountPaise: revived ? 0 : dep.amountPaise };
        const update = now > 0 ? { $set: revived ? { amountPaise: now, status: 'held', reverseReason: '', reversedBy: '', reversedAt: '' } : { amountPaise: now }, $push: { edits: edit2 } }
          : { $set: { amountPaise: 0, status: 'reversed', reverseReason: ('Taken into the payment: ' + reason).slice(0, 200), reversedBy: req.user.username, reversedAt: today() }, $push: { edits: edit2 } };
        const done2 = await ChitWallet.updateOne({ id: dep.id, status: dep.status, amountPaise: dep.amountPaise }, update);
        if (done2.modifiedCount) keptChangePaise = change;
      }
    }
  }
  if (p.linkId && date !== p.date) await Promise.all([ChitPayment, ChitWallet].map(M => M.updateMany({ linkId: p.linkId, status: 'held' }, { $set: { date } })));
  // One receipt is paid one way: a new mode applies to every part of it (the other months' payments and what was kept with the member).
  if (p.linkId && mode !== (p.mode || 'cash')) await Promise.all([ChitPayment.updateMany({ linkId: p.linkId, status: 'held', kind: 'payment' }, { $set: { mode } }), ChitWallet.updateMany({ linkId: p.linkId, status: 'held', kind: 'deposit' }, { $set: { mode } })]);
  if (who && p.linkId) await ChitPayment.updateMany({ linkId: p.linkId, status: 'held', kind: 'payment' }, { $set: who });   // one receipt, one collection person
  if (who) await rememberPerson(req, who);
  res.locals.audit = { groupId: p.groupId, month: p.month, memberId: p.memberId, receiptNo: p.receiptNo || '', ...(who ? { collectionPerson: { from: p.collectedBy || p.createdBy, to: who.collectedBy } } : {}), previous: { amountPaise: p.amountPaise, ...(wasFee ? { lateFeePaise: wasFee } : {}), date: p.date, mode: p.mode || '' }, next: { amountPaise, ...(wasFee ? { lateFeePaise } : {}), date, mode }, ...(keptChangePaise ? { keptChangePaise } : {}), reason };
  res.json({ ...(await collectionView(await group404(p.groupId), p.month)), ...(keptChangePaise ? { keptChangePaise } : {}) });
};

// Reverses an entry and everything linked to it (both halves of a move; every part of a collection from a member, group months and held excess alike). Refused when it
// would leave the member's held excess below nothing (the excess was already used: reverse that first).
async function reverseLinked(e, reason, by) {
  if (e.linkId) {
    const theirs = await ChitWallet.find({ memberId: e.memberId, status: 'held' }).lean();
    const after = walletBalance(theirs.filter(w => w.linkId !== e.linkId));
    if (after < 0) fail('The old amount this left outside the chits has already been put in a month. Reverse that first.', 409);
  }
  const set = { $set: { status: 'reversed', reverseReason: reason.slice(0, 200), reversedBy: by, reversedAt: today() } };
  const filter = e.linkId ? { linkId: e.linkId, status: 'held' } : { id: e.id, status: 'held' };
  const [a, b] = await Promise.all([ChitPayment.updateMany(filter, set), e.linkId ? ChitWallet.updateMany(filter, set) : { modifiedCount: 0 }]);
  if (!a.modifiedCount && !b.modifiedCount) fail('This entry is already reversed', 409);
}

// ---- Collect from a member: one amount received, all of it split over months of any of their groups. Nothing is held with the member any more; an old amount held from
// before can still be put into any month of any of their groups. One receipt for the whole amount.
async function memberOr404(id) {
  const m = await ChitMember.findOne({ id: String(id || '') }).lean();
  if (!m) fail('No such member', 404);
  return m;
}
const walletRow = ({ _id, __v, createdAt, updatedAt, tenantId, ...w }) => w;
async function walletOf(memberId) {
  const entries = await ChitWallet.find({ memberId }).sort({ date: 1, createdAt: 1 }).lean();
  return { balancePaise: walletBalance(entries), entries: entries.map(walletRow) };
}
// Every group the member is in, with its auctions and the member's own entries.
async function groupsOf(m) {
  const raws = await ChitGroup.find({ memberIds: m.id }).sort({ startDate: 1, name: 1 }).lean();
  const groups = [];
  for (const raw of raws) {
    await carryAllOldAdvances({ groupId: raw.id });
    const [auctions, payments] = await Promise.all([ChitAuction.find({ groupId: raw.id }).lean(), ChitPayment.find({ groupId: raw.id, memberId: m.id }).lean()]);
    groups.push({ group: shape(raw), auctions, payments });
  }
  return groups;
}
const duesOf = async m => memberDues({ groups: await groupsOf(m), member: m, today: today() });
exports.duesOf = duesOf;   // the same dues, for the Today page
// The auctions the member has taken (standing ones), each with its group, month, date, amounts and how much of the payout is paid.
async function auctionsTakenBy(memberId) {
  const auctions = await ChitAuction.find({ winnerId: memberId, status: 'held' }).sort({ date: 1, month: 1 }).lean();
  if (!auctions.length) return [];
  const [groups, payouts] = await Promise.all([ChitGroup.find({ id: { $in: [...new Set(auctions.map(a => a.groupId))] } }).select('id name number').lean(),
    ChitPayout.find({ auctionId: { $in: auctions.map(a => a.id) }, status: 'held' }).select('auctionId amountPaise').lean()]);
  const g = Object.fromEntries(groups.map(x => [x.id, x]));
  return auctions.map(a => { const paid = payouts.filter(p => p.auctionId === a.id).reduce((t, p) => t + p.amountPaise, 0);
    return { auctionId: a.id, groupId: a.groupId, groupName: (g[a.groupId] || {}).name || '', groupNumber: (g[a.groupId] || {}).number || '', month: a.month, date: a.date, type: a.type || '',
      auctionPaise: a.auctionPaise || 0, netPayablePaise: a.netPayablePaise || 0, paidOutPaise: paid, toPayPaise: Math.max(0, (a.netPayablePaise || 0) - paid), heldByCompany: !!a.heldByCompany }; });
}
async function memberCollectView(m) {
  const [d, wallet, taken, remarks] = await Promise.all([duesOf(m), walletOf(m.id), auctionsTakenBy(m.id), ChitRemark.find({ memberId: m.id }).sort({ createdAt: -1 }).limit(5).lean()]);
  return { member: { id: m.id, name: m.name, phone: m.phone, kind: m.kind || 'person' }, today: today(), ...d, wallet, auctionsTaken: taken, remarks: remarks.map(remarkView), modes: MODES };
}

// GET /api/chit/members/:id/dues: every group the member is in, month by month (owed, paid, short), and the excess held with them.
exports.memberDuesView = async (req, res) => res.json(await memberCollectView(await memberOr404(req.params.id)));

// GET /api/chit/members/:id/passbook: the member's passbook for staff, read only: each group's months with the dividend and how they were paid, and their place in its auctions.
exports.memberPassbook = async (req, res) => res.json(await passbookOf(await memberOr404(req.params.id)));
async function passbookOf(m) {
  const [groups, taken, debts] = await Promise.all([groupsOf(m), auctionsTakenBy(m.id), ChitBadDebt.find({ memberId: m.id, status: 'open' }).lean()]);
  return { member: { id: m.id, name: m.name, phone: m.phone, kind: m.kind || 'person', isCompany: !!m.isCompany }, today: today(),
    groups: memberPassbook({ groups, member: m, taken, badDebtPaise: Math.max(0, badDebtSvc.owedBy(debts, m.id)), today: today() }) };
}
exports.passbookOf = passbookOf;   // the same passbook, for the Chit + Finance Ledger

// POST /api/chit/members/:id/collect { amount (₹ received), useExcess (₹ of an old held amount), mode, date?, note?, allocations: [{ groupId, month, amount }], lateFee? (₹, on top of the amount: as in collect), collectedBy?, saveCollector? }
exports.collectFromMember = async (req, res) => {
  const m = await memberOr404(req.params.id), wallet = await walletOf(m.id);
  const { value: v, errors } = readMemberCollect(req.body, { walletPaise: wallet.balancePaise, today: today() });
  if (errors.length) fail(errors[0]);
  const groups = {};
  for (const a of v.allocations) {
    if (!groups[a.groupId]) {
      const raw = await ChitGroup.findOne({ id: a.groupId }).lean();
      if (!raw || !raw.memberIds.includes(m.id)) fail(`${m.name} is not a member of one of the groups chosen`);
      groups[a.groupId] = shape(raw);
    }
    monthOf(groups[a.groupId], a.month);
  }
  const plan = planCollect(v), lates = {};
  if (Object.values(groups).some(g => g.enableLateFee)) for (const d of (await duesOf(m)).groups) lates[d.group.id] = { months: Object.fromEntries(d.months.filter(x => x.late.dueDate).map(x => [x.month, x.late])) };
  const fee = feesOf(plan.parts.map(p => ({ month: p.month, late: p.cashPaise ? lates[p.groupId] : null })), v.date, (req.body || {}).lateFee), lateFeePaise = fee.fees.reduce((t, x) => t + x, 0);
  const linkId = newId('col'), by = req.user.username, who = await collectionPerson(req);
  const receiptNo = v.cashPaise ? receiptText(await nextReceipts(1)) : '';
  const pays = [], held = [];
  for (const [i, part] of plan.parts.entries()) {
    const g = groups[part.groupId];
    if (part.creditPaise) {
      pays.push({ id: newId('cp'), groupId: g.id, month: part.month, memberId: m.id, kind: 'credit_in', amountPaise: part.creditPaise, date: v.date, note: v.note, linkId, createdBy: by });
      held.push({ id: newId('cw'), memberId: m.id, kind: 'apply', amountPaise: -part.creditPaise, date: v.date, note: v.note, linkId, other: { groupId: g.id, groupName: g.name, month: part.month }, createdBy: by });
    }
    if (part.cashPaise) pays.push({ id: newId('cp'), groupId: g.id, month: part.month, memberId: m.id, kind: 'payment', amountPaise: part.cashPaise, lateFeePaise: fee.fees[i], mode: v.mode, date: v.date, note: v.note, receiptNo, linkId, ...who, createdBy: by });
  }
  if (pays.length) await ChitPayment.insertMany(pays);
  if (held.length) await ChitWallet.insertMany(held);
  if (walletBalance(await ChitWallet.find({ memberId: m.id, status: 'held' }).lean()) < 0) {   // the same excess used twice at once: undo this one
    await Promise.all([ChitPayment.deleteMany({ linkId }), ChitWallet.deleteMany({ linkId })]);
    fail('The old amount changed while this was entered. Look again and retry.', 409);
  }
  await rememberPerson(req, who);
  res.locals.audit = { memberId: m.id, memberName: m.name, receiptNo, linkId, collectedBy: who.collectedBy, amountPaise: v.cashPaise, ...(lateFeePaise ? { lateFeePaise } : {}), ...(fee.skippedPaise ? { lateFeeSkippedPaise: fee.skippedPaise } : {}), excessUsedPaise: v.excessPaise,
    parts: plan.parts.map(x => ({ groupId: x.groupId, groupName: groups[x.groupId].name, month: x.month, amountPaise: x.creditPaise + x.cashPaise })) };
  res.status(201).json({ ...(await memberCollectView(m)), saved: { linkId, receiptNo, amountPaise: v.cashPaise, lateFeePaise, excessUsedPaise: v.excessPaise } });
};

// POST /api/chit/members/:id/remarks { note, remindOn?, groupId?, month?, collectedBy?, saveCollector? }: asked, and did not pay. No money and no dues change.
exports.addRemark = async (req, res) => {
  const m = await memberOr404(req.params.id), b = req.body || {}, { note, remindOn } = readRemark(b, isDate), who = await collectionPerson(req);
  const raw = b.groupId ? await group404(b.groupId) : null;
  if (raw && !raw.memberIds.includes(m.id)) fail(`${m.name} is not a member of this group`);
  const r = await ChitRemark.create({ memberId: m.id, groupId: raw ? raw.id : '', month: raw && b.month ? monthOf(shape(raw), b.month) : 0, date: today(), note, remindOn, ...who, by: req.user.username });
  await rememberPerson(req, who);
  res.locals.audit = { entityId: r.id, next: { memberId: m.id, memberName: m.name, groupName: raw ? raw.name : '', note, remindOn, collectedBy: who.collectedBy } };
  res.status(201).json({ remark: remarkView(r) });
};

// POST /api/chit/wallet/:wid/reverse { reason }: a held-excess entry and everything linked to it.
exports.reverseWallet = async (req, res) => {
  const w = await ChitWallet.findOne({ id: String(req.params.wid || '') }).lean();
  if (!w) fail('No such entry', 404);
  const reason = String((req.body || {}).reason || '').trim();
  if (reason.length < 5) fail('Give a reason of at least 5 characters');
  if (w.status !== 'held') fail('This entry is already reversed', 409);
  await assertDate(req.user, 'chit', w.date, 'Deleting payments');
  await reverseLinked(w, reason, req.user.username);
  res.locals.audit = { memberId: w.memberId, kind: w.kind, amountPaise: w.amountPaise, linkId: w.linkId || '', reason };
  res.json(await memberCollectView(await memberOr404(w.memberId)));
};

// The figures every dues screen shows for a member or a group, summed (all from the central calculation in services/chitDues).
const FIGURE_KEYS = ['grossDuePaise', 'allocatedPaise', 'grossOverduePaise', 'advanceBalancePaise', 'advanceFuturePaise', 'advancePendingPaise', 'advanceOverpaidPaise', 'netOutstandingPaise', 'futureEstimatedPaise', 'auctionPendingEstimatedPaise', 'paidPaise'];
const ZERO_FIGURES = { ...Object.fromEntries(FIGURE_KEYS.map(k => [k, 0])), shortPaise: 0, aheadPaise: 0, overdueMonths: 0, auctionPendingMonths: 0, dueSoFarPaise: 0 };

// GET /api/chit/dues: every member of a running or finished group with what they owe (months due and unpaid), what they paid ahead, and the excess held with them.
exports.allDues = async (req, res) => res.json(await duesData());
exports.duesData = duesData;   // the same dues, for the Chit + Finance Ledger
async function duesData() {
  const raws = await ChitGroup.find({}).lean(), people = {}, t = today();
  for (const raw of raws) {
    if (!raw.memberIds.length) continue;
    await carryAllOldAdvances({ groupId: raw.id });
    const g = shape(raw);
    const [auctions, payments, members, payouts] = await Promise.all([ChitAuction.find({ groupId: g.id }).lean(), ChitPayment.find({ groupId: g.id }).lean(), ChitMember.find({ id: { $in: raw.memberIds } }).lean(),
      ChitPayout.find({ groupId: g.id, status: 'held' }).select('auctionId amountPaise').lean()]);
    const l = groupLedger({ group: g, members: members.map(m => ({ id: m.id, name: m.name, phone: m.phone, inGroup: true })), auctions, payments, today: t });
    const latesOf = memberLates(g, members, l, auctions, payments);
    // The auctions each member has taken in this group, with what has been paid out to them.
    const paidOut = a => payouts.filter(p => p.auctionId === a.id).reduce((s2, p) => s2 + p.amountPaise, 0);
    const wonBy = id => auctions.filter(a => a.status === 'held' && a.winnerId === id).sort((a, b) => a.month - b.month)
      .map(a => ({ month: a.month, date: a.date, auctionPaise: a.auctionPaise, netPayablePaise: a.netPayablePaise, paidOutPaise: paidOut(a), toPayPaise: Math.max(0, a.netPayablePaise - paidOut(a)) }));
    for (const r of l.members) {
      const doc = members.find(x => x.id === r.memberId) || {};
      const p = people[r.memberId] || (people[r.memberId] = { memberId: r.memberId, name: r.name, phone: r.phone, kind: doc.kind || 'person', isCompany: !!doc.isCompany, groups: [], ...ZERO_FIGURES, _holderId: doc.holderId || '', _forId: doc.forMemberId || '' });
      p.groups.push({ id: g.id, name: g.name, number: g.number, plan: planProgress({ group: g, member: doc, months: r.months, today: t }), won: wonBy(r.memberId), shortPaise: r.grossOverduePaise, paidPaise: r.paidPaise || 0, dueSoFarPaise: r.grossDuePaise || 0, netOutstandingPaise: r.netOutstandingPaise, advanceBalancePaise: r.advanceBalancePaise, overdueMonths: r.overdueMonths, auctionPendingMonths: l.totals.auctionPendingMonths,
        lateFeePaise: lateFee.feesOn(latesOf[r.memberId], t), extraGraceDays: latesOf[r.memberId].extraGraceDays, graceNote: latesOf[r.memberId].graceNote,   // the late fee if all of it were paid today: shown apart, never in shortPaise
        pending: r.months.filter(x => x.overduePaise > 0).map(x => ({ month: x.month, date: (l.months[x.month - 1] || {}).date || '', duePaise: x.duePaise, paidPaise: x.paidPaise, pendingPaise: x.overduePaise, dueDate: (latesOf[r.memberId].months[x.month] || {}).dueDate || '', lateFeePaise: lateFee.feeOn(latesOf[r.memberId], x.month, t) })) });
      p.lateFeePaise = (p.lateFeePaise || 0) + lateFee.feesOn(latesOf[r.memberId], t);
      for (const k of FIGURE_KEYS) p[k] += r[k] || 0;
      p.shortPaise += r.grossOverduePaise; p.aheadPaise += r.advanceBalancePaise; p.overdueMonths += r.overdueMonths; p.auctionPendingMonths += l.totals.auctionPendingMonths;
    }
  }
  // A place the company took over (a seat) is the same person as the company member: shown on that person's card, each such group marked with the member
  // whose place it is (placeOf) and the seat's own id (seatId) to collect for it. The money stays apart (the seat is its own account).
  const seats = Object.values(people).filter(p => p.kind === 'seat' && p._holderId);
  if (seats.length) {
    const ids = [...new Set(seats.flatMap(x => [x._holderId, x._forId]).filter(Boolean))];
    const docs = Object.fromEntries((await ChitMember.find({ id: { $in: ids } }).select('id name phone isCompany').lean()).map(m => [m.id, m]));
    for (const x of seats) {
      const hd = docs[x._holderId];
      if (!hd) continue;
      const h = people[hd.id] || (people[hd.id] = { memberId: hd.id, name: hd.name, phone: hd.phone, kind: 'person', isCompany: !!hd.isCompany, groups: [], ...ZERO_FIGURES });
      const placeOf = (docs[x._forId] || {}).name || (/\(for (.+)\)$/.exec(x.name) || [])[1] || '';
      for (const g of x.groups) h.groups.push({ ...g, seatId: x.memberId, placeOf });
      for (const k of [...FIGURE_KEYS, 'shortPaise', 'aheadPaise', 'overdueMonths', 'auctionPendingMonths']) h[k] = (h[k] || 0) + (x[k] || 0);
      delete people[x.memberId];
    }
  }
  const held = await ChitWallet.aggregate([{ $match: { status: 'held' } }, { $group: { _id: '$memberId', paise: { $sum: '$amountPaise' } } }]);
  for (const h of held) if (people[h._id]) people[h._id].walletPaise = h.paise;
  // Every old amount not in any chit, whoever holds it: company seats and people in no group too, who have no row of their own above.
  const owners = held.filter(h => h.paise > 0), named = new Map((await ChitMember.find({ id: { $in: owners.map(h => h._id) } }).select('id name').lean()).map(m => [m.id, m.name]));
  const oldAmounts = owners.map(h => ({ memberId: h._id, name: named.get(h._id) || '', paise: h.paise })).sort((a, b) => b.paise - a.paise || a.name.localeCompare(b.name));
  const rows = Object.values(people).map(({ _holderId, _forId, ...p }) => ({ ...p, walletPaise: p.walletPaise || 0 })).sort((a, b) => b.shortPaise - a.shortPaise || a.name.localeCompare(b.name));
  // The company's own member (Is company) and the places the company took over (seats) are the company's: never members' dues. They stay in rows (flagged
  // isCompany, so Collect from member can still take money for them) and are left out of the totals and of the dues lists; their amount is given apart (company).
  const isCo = r => !!r.isCompany || r.kind === 'seat';
  for (const r of rows) r.isCompany = isCo(r);
  const members = rows.filter(r => !r.isCompany), sum = k => members.reduce((s, r) => s + r[k], 0), co = rows.filter(r => r.isCompany);
  return { today: t, rows, oldAmounts, totals: { ...Object.fromEntries(FIGURE_KEYS.map(k => [k, sum(k)])), shortPaise: sum('shortPaise'), aheadPaise: sum('aheadPaise'), walletPaise: sum('walletPaise'), overdueMonths: sum('overdueMonths'), auctionPendingMonths: sum('auctionPendingMonths'), members: members.filter(r => r.shortPaise > 0).length },
    company: { members: co.length, shortPaise: co.reduce((s, r) => s + r.shortPaise, 0), aheadPaise: co.reduce((s, r) => s + r.aheadPaise, 0) } };
}

// GET /api/chit/interest-ref: the internal late interest reference (services/chitInterestRef.js), for managers. It writes nothing: the automatic moves the dues screens would save
// first are only added up here, so the unpaid amounts are the same as on Dues & shortage. The company's own member and places are left out, as there.
exports.interestRef = async (req, res) => {
  const t = today(), rows = [];
  let notLatePaise = 0;
  for (const raw of await ChitGroup.find({}).sort({ name: 1 }).lean()) {
    if (!raw.memberIds.length) continue;
    const g = shape(raw);
    const [auctions, payments, members] = await Promise.all([ChitAuction.find({ groupId: g.id }).lean(), ChitPayment.find({ groupId: g.id }).lean(), ChitMember.find({ id: { $in: raw.memberIds } }).lean()]);
    const { base, want } = wantedMoves(g, auctions, payments, members), entry = (x, month, amountPaise) => ({ memberId: x.memberId, month, amountPaise, status: 'held', kind: amountPaise < 0 ? 'move_out' : 'move_in', date: t });
    const l = groupLedger({ group: g, members: members.map(m => ({ id: m.id, name: m.name, phone: m.phone, inGroup: true })), auctions, payments: [...base, ...want.flatMap(x => [entry(x, x.from, -x.amt), entry(x, x.to, x.amt)])], today: t });
    for (const r of l.members) {
      const member = members.find(m => m.id === r.memberId);
      if (member.isCompany || member.kind === 'seat') continue;
      const x = interestRef.memberInterest({ group: g, member, months: r.months, auctions, today: t });
      notLatePaise += x.notLatePaise;
      rows.push(...x.rows.map(y => ({ memberId: r.memberId, name: r.name, phone: r.phone, groupId: g.id, groupName: g.name, number: g.number, ...y })));
    }
  }
  rows.sort((a, b) => b.days - a.days || b.unpaidPaise - a.unpaidPaise || a.name.localeCompare(b.name));
  res.json({ today: t, rateBp: interestRef.RATE_BP, markDays: interestRef.MARKS, rows, notLatePaise });
};

// How far behind the members who owe are: 1 month, 2 months, 3 or more (months due and unpaid), with how many members and how much is short in each.
const ageBuckets = members => [1, 2, 3].map(n => {
  const mine = members.filter(m => m.shortPaise > 0 && (n === 3 ? m.overdueMonths >= 3 : m.overdueMonths === n));
  return { months: n, plus: n === 3, members: mine.length, shortPaise: mine.reduce((t, m) => t + m.shortPaise, 0) };
});

// GET /api/chit/groups-dues: every group with the money received so far, what is still pending (months already due and unpaid) and which members owe it, the most pending first.
// Filters (all optional): ?date= the day to see the dues as of (default today: only entries dated up to it count); ?from= only the months whose auction date is
// from that day up to the as-of day (their due, paid and overdue; advances and estimates stay as of the day); ?groupId= one group.
exports.groupsDues = async (req, res) => {
  const t = String(req.query.date || '').trim() || today(), from = String(req.query.from || '').trim(), groupId = String(req.query.groupId || '').trim();
  if (!isDate(t)) fail('Choose a valid date');
  if (from && !isDate(from)) fail('Choose a valid from date');
  if (from && from > t) fail('The from date is after the as-of date');
  const raws = await ChitGroup.find(groupId ? { id: groupId } : {}).lean(), groups = [];
  const inRange = mo => !from || (mo.date && mo.date >= from);
  for (const raw of raws) {
    if (!raw.memberIds.length) continue;
    await carryAllOldAdvances({ groupId: raw.id });
    const g = shape(raw);
    const upTo = list => list.filter(x => (x.date || '') <= t);
    const [auctions, payments, people, remarks] = await Promise.all([ChitAuction.find({ groupId: g.id }).lean(), ChitPayment.find({ groupId: g.id }).lean(), ChitMember.find({ id: { $in: raw.memberIds } }).lean(), ChitRemark.find({ memberId: { $in: raw.memberIds }, groupId: { $in: [g.id, ''] } }).lean()]);
    const said = openRemarks(upTo(remarks), upTo(payments));
    const l = groupLedger({ group: g, members: people.map(m => ({ id: m.id, name: m.name, phone: m.phone, inGroup: true })), auctions: upTo(auctions), payments: upTo(payments), today: t });
    if (from) {
      // Only the months in the range count for due, paid and overdue; each member's figures are worked out again from those months.
      const sumOf = (list, k) => list.reduce((x, c) => x + c[k], 0);
      for (const r of l.members) {
        const final = r.months.filter(c => c.isDue && inRange(l.months[c.month - 1])), od = final.filter(c => c.overduePaise > 0);
        Object.assign(r, { grossDuePaise: sumOf(final, 'duePaise'), allocatedPaise: sumOf(final, 'allocatedPaise'), grossOverduePaise: sumOf(final, 'overduePaise'), advanceOverpaidPaise: sumOf(final, 'advancePaise'),
          overdueMonths: od.length, oldestUnpaidDate: od.length ? l.months[od[0].month - 1].date : '',
          auctionPendingEstimatedPaise: sumOf(r.months.filter(c => c.status === 'auction_pending' && inRange(l.months[c.month - 1])), 'estimatedSharePaise') });
        r.netOutstandingPaise = Math.max(0, r.grossOverduePaise - r.advanceBalancePaise);
      }
    }
    const kind = Object.fromEntries(people.map(m => [m.id, m.kind || 'person'])), coIds = new Set(people.filter(m => m.isCompany || m.kind === 'seat').map(m => m.id));
    // For Chit home: the group's latest finalized month (month 1, at its estimate, before the first auction) and each member's part in it. over: the next month's auction
    // date has come too, so what is unpaid is late. won: they have taken an auction here. receipt: their last payment here, to print.
    const standing = upTo(auctions).filter(a => a.status === 'held'), cy = [...l.months].reverse().find(m => m.isDue) || l.months[0], nextOfCy = l.months[cy.month];
    const lastAuction = standing.filter(a => a.type === 'auction').sort((a, b) => b.month - a.month)[0], winners = new Set(standing.map(a => a.winnerId));
    const cycle = { month: cy.month, date: cy.date, isDue: cy.isDue, over: !!(cy.isDue && nextOfCy && nextOfCy.datePassed), basePaise: cy.basePaise, dividendPaise: cy.dividendsPaise, duePaise: cy.duePaise, commissionBp: lastAuction ? lastAuction.commissionBp : null };
    const lastReceipt = new Map();
    for (const p of upTo(payments)) if (p.status === 'held' && p.kind === 'payment' && p.receiptNo) { const o = lastReceipt.get(p.memberId); if (!o || p.receiptNo.localeCompare(o.receiptNo, undefined, { numeric: true }) > 0) lastReceipt.set(p.memberId, p); }
    const latesOf = memberLates(g, people, l, upTo(auctions), upTo(payments));
    // The late fee if everything were paid on that day, and the oldest unpaid month's last day without one (with the member's extra days).
    const lateFigures = r => { const x = latesOf[r.memberId], od = r.months.find(c => c.overduePaise > 0 && x.months[c.month]); return { extraGraceDays: x.extraGraceDays, graceNote: x.graceNote, lateFeePaise: lateFee.feesOn(x, t), lateDueDate: od ? x.months[od.month].dueDate : '' }; };
    const cycleOf = r => { const c = r.months[cy.month - 1], p = lastReceipt.get(r.memberId);
      return { spare: isSpare(g, r.memberId, cy.month), duePaise: c.duePaise, paidPaise: c.paidPaise, shortPaise: c.overduePaise, won: winners.has(r.memberId), receipt: p ? { id: p.id, linkId: p.linkId || '', no: p.receiptNo } : null }; };
    const plansOf = r => { const plan = planProgress({ group: g, member: people.find(m => m.id === r.memberId), months: r.months, today: t }); return { paymentPlan: plan.paymentPlan, plan }; };
    const all = l.members.map(r => ({ memberId: r.memberId, remark: said.get(r.memberId) || null, cycle: cycleOf(r), ...plansOf(r), name: r.name, phone: r.phone, kind: kind[r.memberId], isCompany: coIds.has(r.memberId), dueSoFarPaise: r.grossDuePaise, grossDuePaise: r.grossDuePaise, paidPaise: r.paidPaise, allocatedPaise: r.allocatedPaise,
      shortPaise: r.grossOverduePaise, grossOverduePaise: r.grossOverduePaise, aheadPaise: r.advanceBalancePaise, advanceBalancePaise: r.advanceBalancePaise, advanceFuturePaise: r.advanceFuturePaise, advancePendingPaise: r.advancePendingPaise,
      advanceOverpaidPaise: r.advanceOverpaidPaise, netOutstandingPaise: r.netOutstandingPaise, futureEstimatedPaise: r.futureEstimatedPaise, auctionPendingEstimatedPaise: r.auctionPendingEstimatedPaise,
      overdueMonths: r.overdueMonths, oldestUnpaidDate: r.oldestUnpaidDate, lastPaid: r.lastPaid, ...lateFigures(r) })).sort((a, b) => b.shortPaise - a.shortPaise || a.name.localeCompare(b.name));
    // The company's own member and its seats are the company's, not members' dues: left out of the list and the sums, their shortage given apart.
    const members = all.filter(m => !m.isCompany), company = all.filter(m => m.isCompany);
    const sum = k => members.reduce((s, m) => s + m[k], 0), next = l.months.find(m => !m.datePassed);
    const shownMonths = l.months.filter(inRange);
    groups.push({ id: g.id, cycle, enableLateFee: g.enableLateFee, lateFeePaise: sum('lateFeePaise'), name: g.name, number: g.number, valuePaise: g.valuePaise, status: g.status, months: g.months, monthsDue: shownMonths.filter(m => m.isDue).length, auctionPendingMonths: shownMonths.filter(m => m.status === 'auction_pending').length, notDueMonths: l.totals.notDueMonths,
      nextAuction: next ? next.date : '', memberCount: members.length, dueSoFarPaise: sum('dueSoFarPaise'), receivedPaise: sum('paidPaise'), ...Object.fromEntries(FIGURE_KEYS.filter(k => k !== 'paidPaise').map(k => [k, sum(k)])),
      shortPaise: sum('shortPaise'), aheadPaise: sum('aheadPaise'), membersShort: members.filter(m => m.shortPaise > 0).length, ageBuckets: ageBuckets(members),
      companyShortPaise: company.reduce((t, m) => t + m.shortPaise, 0), companyMembers: company.length, monthRows: shownMonths.map(m => {
        // A month's shortage and unpaid members without the company's own places (their shortage apart), so the months still add up to the pending total.
        const coShort = l.members.filter(r => coIds.has(r.memberId)).map(r => (r.months.find(c => c.month === m.month) || {}).overduePaise || 0);
        const coPaise = coShort.reduce((t, v) => t + v, 0), coUnpaid = coShort.filter(v => v > 0).length;
        return { month: m.month, date: m.date, status: m.status, isDue: m.isDue, owedPaise: m.owedPaise, estimatedSharePaise: m.estimatedSharePaise, paidPaise: m.paidPaise, advancePaise: m.advancePaise,
          shortPaise: Math.max(0, m.shortagePaise - coPaise), unpaidMembers: Math.max(0, m.unpaidMembers - coUnpaid), companyShortPaise: coPaise };
      }), members });
  }
  groups.sort((a, b) => b.shortPaise - a.shortPaise || a.name.localeCompare(b.name));
  const sum = k => groups.reduce((s, g) => s + g[k], 0);
  res.json({ today: t, asOf: t, from, groupId, isToday: t === today(), groups, totals: { dueSoFarPaise: sum('dueSoFarPaise'), receivedPaise: sum('receivedPaise'), ...Object.fromEntries(FIGURE_KEYS.filter(k => k !== 'paidPaise').map(k => [k, sum(k)])), shortPaise: sum('shortPaise'), aheadPaise: sum('aheadPaise'),
    auctionPendingMonths: sum('auctionPendingMonths'), membersShort: sum('membersShort'), groups: groups.length, ageBuckets: ageBuckets(groups.flatMap(g => g.members)) } });
};

// ---- Payments reports: a group (every month and member, totals, history) and a member (every group they are or were in).
async function carryAllOldAdvances(filter) {
  const pairs = new Set((await ChitAdvance.find({ ...filter, amountPaise: { $gt: 0 } }).select('groupId month').lean()).map(a => a.groupId + '|' + a.month));
  for (const k of pairs) { const [g, m] = k.split('|'); await carryOldAdvances(g, Number(m)); }
  if (filter && filter.groupId) await applyAdvancesToShortage(filter.groupId);
}

// Money a member paid ahead into a later month pays that member's shortage of an earlier finalized month, oldest short month first, taken from the earliest later month that
// holds an advance, whenever it was paid. Each part is an
// ordinary move (move_out / move_in, linked, auto, note "Applied to month N shortage"). The moves are worked out again from the payments every time, so a payment
// deleted or changed takes its moves with it; they are rewritten only when the result changes. A move someone deleted is not made again for those months.
// What those moves should be now, from the ordinary payments (base). Reads only.
function wantedMoves(g, auctions, payments, members) {
  const base = payments.filter(p => !(p.auto && p.status === 'held'));
  const undone = new Set(payments.filter(p => p.auto && p.kind === 'move_out' && p.status === 'reversed').map(p => `${p.memberId}|${p.month}|${p.other ? p.other.month : ''}`));
  const l = groupLedger({ group: g, members: members.map(m => ({ id: m.id, name: m.name, phone: m.phone, inGroup: true })), auctions, payments: base, today: today() });
  return { base, want: planAutoMoves({ ledger: l, group: g, excessMemberIds: g.excessMemberIds || [], undone, payments: base }) };
}
async function applyAdvancesToShortage(groupId) {
  const raw = await ChitGroup.findOne({ id: groupId }).lean();
  if (!raw || !raw.memberIds.length) return;
  const g = shape(raw);
  const [auctions, payments, members] = await Promise.all([ChitAuction.find({ groupId }).lean(), ChitPayment.find({ groupId }).lean(), ChitMember.find({ id: { $in: raw.memberIds } }).select('id name phone').lean()]);
  const mine = payments.filter(p => p.auto && p.status === 'held'), { want } = wantedMoves(g, auctions, payments, members);
  const key = x => `${x.memberId}|${x.from}|${x.to}|${x.amt}`;
  const have = mine.filter(p => p.kind === 'move_out').map(p => ({ memberId: p.memberId, from: p.month, to: p.other ? p.other.month : 0, amt: -p.amountPaise }));
  if (have.map(key).sort().join() === want.map(key).sort().join()) return;   // nothing changed
  if (mine.length) await ChitPayment.deleteMany({ id: { $in: mine.map(p => p.id) } });
  const date = today(), moves = want.flatMap(x => { const linkId = newId('mv');
    return [{ id: newId('cp'), groupId, month: x.from, memberId: x.memberId, kind: 'move_out', amountPaise: -x.amt, date, note: x.forward ? `Excess moved to month ${x.to}` : `Applied to month ${x.to} shortage`, linkId, auto: true, other: { groupId, groupName: g.name, month: x.to }, createdBy: 'system' },
      { id: newId('cp'), groupId, month: x.to, memberId: x.memberId, kind: 'move_in', amountPaise: x.amt, date, note: x.forward ? `Excess from month ${x.from}` : `From month ${x.from} advance`, linkId, auto: true, other: { groupId, groupName: g.name, month: x.from }, createdBy: 'system' }]; });
  if (moves.length) await ChitPayment.insertMany(moves);
}
async function groupReport(raw) {
  const g = shape(raw);
  await carryAllOldAdvances({ groupId: g.id });
  const [auctions, payments, payouts, exits, paybacks] = await Promise.all([ChitAuction.find({ groupId: g.id }).lean(), ChitPayment.find({ groupId: g.id }).sort({ date: 1, createdAt: 1 }).lean(),
    ChitPayout.find({ groupId: g.id }).sort({ date: -1, createdAt: -1 }).lean(), ChitExit.find({ groupId: g.id }).sort({ date: -1 }).lean(), ChitExcessPayback.find({ groupId: g.id }).lean()]);
  const ids = [...new Set([...raw.memberIds, ...payments.map(p => p.memberId)])];
  const people = await ChitMember.find({ id: { $in: ids } }).sort({ name: 1 }).lean();
  const members = people.map(m => ({ id: m.id, name: m.name, phone: m.phone, inGroup: raw.memberIds.includes(m.id) }));
  const ledger = groupLedger({ group: g, members, auctions, payments, today: today() });
  return {
    group: { id: g.id, name: g.name, number: g.number, valuePaise: g.valuePaise, months: g.months, startDate: g.startDate, endDate: g.endDate, memberCount: raw.memberIds.length },
    today: today(),
    auctions: auctions.filter(a => a.status === 'held').sort((a, b) => a.month - b.month).map(a => {
      const out = payouts.filter(p => p.auctionId === a.id && p.status === 'held').reduce((t, p) => t + p.amountPaise, 0);
      return { month: a.month, winnerId: a.winnerId, winnerName: a.winnerName, auctionPaise: a.auctionPaise, dividendPaise: a.dividendPaise, netPayablePaise: a.netPayablePaise, paidOutPaise: out, toPayPaise: Math.max(0, a.netPayablePaise - out) };
    }),
    payouts: payouts.map(payoutRow),
    exits: exits.map(exitRow),
    ...ledger,
    excess: excessByMonth({ months: ledger.months, groupMonths: g.months, memberCount: raw.memberIds.length }),
    paybacks,
    pl: { ...groupPL({ auctions, payments, payouts, exits, paybacks, shortagePaise: ledger.totals.grossOverduePaise, netOutstandingPaise: ledger.totals.netOutstandingPaise, advanceBalancePaise: ledger.totals.advanceBalancePaise }),
      interest: auctions.filter(a => a.status === 'held').sort((a, b) => a.month - b.month).map(a => ({ month: a.month, winnerName: a.winnerName, ...extraFigures(a, { valuePaise: g.valuePaise, months: g.months, month: a.month }) })) }
  };
}

// GET /api/chit/groups/:id/fund-history: the group's money month by month (see services/chitReport.fundHistory): what came in, what went out, the month's excess or shortage and the
// running balance, with every entry and the member it belongs to. The last balance is the group's cash held on the Company fund page.
exports.fundHistory = async (req, res) => {
  const raw = await group404(req.params.id), g = shape(raw);
  await carryAllOldAdvances({ groupId: g.id });
  const [payments, payouts, exits, paybacks] = await Promise.all([ChitPayment.find({ groupId: g.id }).sort({ date: 1, createdAt: 1 }).lean(), ChitPayout.find({ groupId: g.id }).lean(), ChitExit.find({ groupId: g.id }).lean(), ChitExcessPayback.find({ groupId: g.id }).lean()]);
  const ids = [...new Set([...raw.memberIds, ...payments.map(p => p.memberId), ...payouts.map(p => p.memberId)])];
  const names = Object.fromEntries((await ChitMember.find({ id: { $in: ids } }).select('id name').lean()).map(m => [m.id, m.name]));
  const months = Array.from({ length: g.months }, (_, i) => ({ month: i + 1, date: g.auctions[i] || '' }));
  // The Collection screen's own figures for each month (what members owe and have paid, with moves and takeovers counted), to put beside the money in and out.
  const auctions = await ChitAuction.find({ groupId: g.id }).lean(), members = ids.map(id => ({ id, name: names[id] || '', phone: '', inGroup: raw.memberIds.includes(id) }));
  const collection = groupLedger({ group: g, members, auctions, payments, today: today() }).months;
  res.json({ group: { id: g.id, name: g.name, number: g.number }, today: today(), ...fundHistory({ months, payments, payouts, exits, paybacks, names, collection, today: today() }) });
};

// GET /api/chit/groups/:id/sheet/:month: the month sheet as kept on paper: each day from the day after the previous auction to this month's auction, each member's
// payments for the month by day, the day totals, and each member's total paid, amount due and balance (see services/chitSheet.js).
exports.monthSheet = async (req, res) => {
  const raw = await group404(req.params.id), g = shape(raw), month = monthOf(g, req.params.month);
  await carryOldAdvances(g.id, month);
  const [auctions, payments] = await Promise.all([ChitAuction.find({ groupId: g.id }).lean(), ChitPayment.find({ groupId: g.id }).sort({ date: 1, createdAt: 1 }).lean()]);
  const ids = [...new Set([...raw.memberIds, ...payments.map(p => p.memberId)])];
  const people = Object.fromEntries((await ChitMember.find({ id: { $in: ids } }).select('id name phone').lean()).map(m => [m.id, m]));
  res.json(monthSheet({ group: g, memberIds: raw.memberIds, people, auctions, payments, month, today: today() }));
};

// GET /api/chit/groups/:id/member-sheet: the Individual Group Report: every member of the group with their joining date and, for each auction cycle, what they are short or ahead
// (see services/chitMemberSheet.js). The auction figures beside them are GET /chit/groups/:id/auctions.
exports.memberSheet = async (req, res) => {
  const raw = await group404(req.params.id), g = shape(raw);
  await carryAllOldAdvances({ groupId: g.id });
  const [auctions, payments, exits, people] = await Promise.all([ChitAuction.find({ groupId: g.id }).lean(), ChitPayment.find({ groupId: g.id }).lean(), ChitExit.find({ groupId: g.id }).lean(),
    ChitMember.find({ id: { $in: raw.memberIds } }).select('id name').lean()]);
  res.json(memberSheet({ group: g, memberIds: raw.memberIds, people: Object.fromEntries(people.map(m => [m.id, m])), auctions, payments, exits, today: today() }));
};

// GET /api/chit/groups/:id/report
exports.groupReport = async (req, res) => res.json(await groupReport(await group404(req.params.id)));
// The group report for one stored group, for Cash Management's scheme figures (dues and payouts still owed, shown apart from the cash).
exports.groupReportOf = raw => groupReport(raw);
// For Cash Management's By chit scheme figures: a stored group as the reports shape it (auction dates, months), and the one-time carry of old advances into payments
// that every dues screen runs first. Read-only uses of the same code; nothing here changes.
exports.shapeGroup = raw => shape(raw);
exports.carryOldAdvancesOf = groupId => carryAllOldAdvances({ groupId });

// GET /api/chit/members/:id/report: the person's months in every group they are in (or have payments in), and all their entries.
exports.memberReport = async (req, res) => {
  const m = await ChitMember.findOne({ id: String(req.params.id || '') }).lean();
  if (!m) fail('No such member', 404);
  const withPay = await ChitPayment.distinct('groupId', { memberId: m.id });
  const groups = await ChitGroup.find({ $or: [{ memberIds: m.id }, { id: { $in: withPay } }] }).sort({ name: 1 }).lean();
  const out = [];
  for (const raw of groups) {
    const r = await groupReport(raw), mine = r.members.find(x => x.memberId === m.id);
    if (!mine) continue;
    const received = r.payouts.filter(p => p.memberId === m.id), exit = r.exits.find(x => x.memberId === m.id && x.status === 'held');
    out.push({ group: r.group, ...mine, months: mine.months.map(x => ({ ...x, date: r.months[x.month - 1].date })), history: r.history.filter(h => h.memberId === m.id),
      payouts: received, receivedPaise: received.filter(p => p.status === 'held').reduce((t, p) => t + p.amountPaise, 0), won: r.auctions.filter(a => a.winnerId === m.id), exit: exit || null });
  }
  const sum = f => out.reduce((t, x) => t + f(x), 0);
  res.json({
    member: { id: m.id, name: m.name, phone: m.phone }, today: today(), groups: out,
    totals: { totalDuePaise: sum(x => x.totalDuePaise), dueSoFarPaise: sum(x => x.dueSoFarPaise), paidPaise: sum(x => x.paidPaise), collectedPaise: sum(x => x.collectedPaise), balancePaise: sum(x => x.balancePaise),
      ...Object.fromEntries(FIGURE_KEYS.filter(k => k !== 'paidPaise').map(k => [k, sum(x => x[k])])),
      receivedPaise: sum(x => x.receivedPaise), refundPaise: sum(x => (x.exit ? x.exit.refundPaise : 0)) }
  });
};

// ---- A member discontinues: what they paid passes to a company seat that takes their place; the full amount is refunded to them (pending, then paid).
const exitRow = ({ _id, __v, createdAt, updatedAt, tenantId, ...x }) => x;
async function exitCheck(raw, memberId) {
  if (!raw.memberIds.includes(memberId)) fail('Choose a member of this group');
  const m = await ChitMember.findOne({ id: memberId }).lean();
  if (!m) fail('No such member', 404);
  const won = await ChitAuction.findOne({ groupId: raw.id, winnerId: memberId, status: 'held' }).lean();
  const pays = await ChitPayment.find({ groupId: raw.id, memberId, status: 'held' }).lean();
  const byMonth = {};
  for (const p of pays) byMonth[p.month] = (byMonth[p.month] || 0) + p.amountPaise;
  const paidPaise = Object.values(byMonth).reduce((t, v) => t + v, 0);
  const reason = m.kind === 'seat' ? 'This is already a company seat' : won ? `${m.name} has won the auction of month ${won.month}, so cannot discontinue` : paidPaise < 0 ? 'What this member has paid is less than nothing; check their entries first' : '';
  return { member: m, paidPaise, byMonth, canLeave: !reason, reason };
}

// GET /api/chit/groups/:id/exits: who has discontinued, with the refunds.
exports.listExits = async (req, res) => {
  const g = await group404(req.params.id);
  res.json({ exits: (await ChitExit.find({ groupId: g.id }).sort({ date: -1, createdAt: -1 }).lean()).map(exitRow) });
};

// GET /api/chit/exits?status=pending|paid|all: every discontinued member across the groups, with what they paid (the refund) and whether it has been handed over.
// Undone discontinuations are left out. Totals: to hand over (pending) and handed over (paid).
exports.allExits = async (req, res) => {
  const want = ['pending', 'paid'].includes(req.query.status) ? req.query.status : 'all';
  const every = await ChitExit.find({ status: 'held' }).sort({ date: -1, createdAt: -1 }).lean(), list = want === 'all' ? every : every.filter(x => x.refundStatus === want);
  const [groups, people] = await Promise.all([
    ChitGroup.find({ id: { $in: [...new Set(list.map(x => x.groupId))] } }).select('id name number').lean(),
    ChitMember.find({ id: { $in: [...new Set(list.map(x => x.memberId))] } }).select('id phone').lean()]);
  const g = Object.fromEntries(groups.map(x => [x.id, x])), ph = Object.fromEntries(people.map(x => [x.id, x.phone]));
  const rows = list.map(x => ({ ...exitRow(x), groupName: (g[x.groupId] || {}).name || '', groupNumber: (g[x.groupId] || {}).number || '', phone: ph[x.memberId] || '', replaced: !!x.seatId }));
  const of = st => every.filter(x => x.refundStatus === st), sum = (st, f = x => x.refundPaise) => of(st).reduce((t, x) => t + f(x), 0);   // the totals cover every discontinuation, whatever is shown
  // Handed over = the money actually paid; kept = what the company kept back (commission, income).
  res.json({ rows, totals: { pendingPaise: sum('pending'), paidPaise: sum('paid', x => x.refundPaise - (x.keptPaise || 0)), keptPaise: sum('paid', x => x.keptPaise || 0), pending: of('pending').length, paid: of('paid').length } });
};

// GET /api/chit/groups/:id/exits/check?memberId=: what they have paid (the refund) and whether they can discontinue.
exports.checkExit = async (req, res) => {
  const raw = await group404(req.params.id), c = await exitCheck(raw, String(req.query.memberId || ''));
  res.json({ memberId: c.member.id, name: c.member.name, paidPaise: c.paidPaise, canLeave: c.canLeave, reason: c.reason, canLeaveWithoutReplacement: raw.memberIds.length > raw.months,
    members: raw.memberIds.length, months: raw.months });
};

// POST /api/chit/groups/:id/exits { memberId, companyId, note? } or { memberId, replace: false, note? }: without replacement (only while the group has more members than
// months) nobody takes the place: the member just leaves the group, their entries stay (no longer counted for any member) and what they paid is refunded.
exports.createExit = async (req, res) => {
  const raw = await group404(req.params.id), b = req.body || {}, memberId = String(b.memberId || ''), companyId = String(b.companyId || '');
  const c = await exitCheck(raw, memberId);
  if (!c.canLeave) fail(c.reason);
  if (b.replace === false) {
    if (raw.memberIds.length <= raw.months) fail(`The group has ${raw.memberIds.length} members for ${raw.months} months: someone must take the place. Choose the company member who does.`);
    const exitId = newId('cx'), by = req.user.username, note = String(b.note || '').trim().slice(0, 200);
    const fresh = await group404(raw.id);
    await ChitGroup.updateOne({ id: raw.id }, { $set: { memberIds: fresh.memberIds.filter(id => id !== c.member.id) } });
    const x = (await ChitExit.create({ id: exitId, groupId: raw.id, memberId: c.member.id, memberName: c.member.name, date: today(), paidPaise: c.paidPaise, refundPaise: c.paidPaise, note, createdBy: by })).toObject();
    res.locals.audit = { groupId: raw.id, groupName: raw.name, memberId: c.member.id, memberName: c.member.name, replaced: false, refundPaise: c.paidPaise };
    return res.status(201).json(exitRow(x));
  }
  // The company's member (marked "Is company") takes the place whether or not it is in this group, so no extra place of its own is made here just to take
  // over; any other member of the group can still be chosen as before.
  if (!companyId || companyId === memberId) fail('Choose the company member who takes the place');
  const company = await ChitMember.findOne({ id: companyId }).lean();
  if (!company || company.kind === 'seat' || !(company.isCompany || raw.memberIds.includes(companyId))) fail('Choose the company member who takes the place');
  const exitId = newId('cx'), by = req.user.username, date = today(), note = String(b.note || '').trim().slice(0, 200);
  const seat = (await ChitMember.create({ name: `${company.name} (for ${c.member.name})`.slice(0, 80), phone: company.phone, phoneKey: `${company.phoneKey}#${exitId}`,
    kind: 'seat', holderId: company.id, forMemberId: c.member.id, createdBy: by })).toObject();
  const months = Object.keys(c.byMonth).map(Number).filter(mo => c.byMonth[mo] !== 0);
  if (months.length) {
    await ChitPayment.insertMany(months.flatMap(mo => [
      { id: newId('cp'), groupId: raw.id, month: mo, memberId: c.member.id, kind: 'takeover_out', amountPaise: -c.byMonth[mo], date, note: `To ${seat.name}`, linkId: exitId, createdBy: by },
      { id: newId('cp'), groupId: raw.id, month: mo, memberId: seat.id, kind: 'takeover_in', amountPaise: c.byMonth[mo], date, note: `From ${c.member.name}`, linkId: exitId, createdBy: by }]));
  }
  const fresh = await group404(raw.id);
  await ChitGroup.updateOne({ id: raw.id }, { $set: { memberIds: fresh.memberIds.map(id => (id === c.member.id ? seat.id : id)) } });
  const x = (await ChitExit.create({ id: exitId, groupId: raw.id, memberId: c.member.id, memberName: c.member.name, companyId: company.id, companyName: company.name, seatId: seat.id,
    date, paidPaise: c.paidPaise, refundPaise: c.paidPaise, note, createdBy: by })).toObject();
  res.locals.audit = { groupId: raw.id, groupName: raw.name, memberId: c.member.id, memberName: c.member.name, companyId: company.id, seatId: seat.id, refundPaise: c.paidPaise };
  res.status(201).json(exitRow(x));
};

// POST /api/chit/exits/:xid/refund { date?, mode, note? }: the refund has been given.
exports.payRefund = async (req, res) => {
  const x = await ChitExit.findOne({ id: String(req.params.xid || '') }).lean();
  if (!x) fail('No such discontinuation', 404);
  if (x.status !== 'held') fail('This discontinuation was undone', 409);
  const b = req.body || {}, mode = String(b.mode || '').toLowerCase(), date = String(b.date || '').trim() || today();
  if (!MODES.includes(mode)) fail('Choose how it was paid: cash, UPI or bank');
  if (!isDate(date)) fail('The date is not a valid date');
  if (date > today()) fail('The date cannot be in the future');
  // The amount handed over (blank: all of it). Less than the refund: the rest is kept by the company (commission), counted as income; a reason is needed.
  const given = !(b.amount === '' || b.amount == null), paid = given ? moneyOf(b.amount, 'amount handed over') : x.refundPaise, keptNote = String(b.keptNote || '').trim().slice(0, 200);
  if (!(paid > 0)) fail('Enter the amount handed over');
  if (paid > x.refundPaise) fail(`At most ${(x.refundPaise / 100).toFixed(2)} can be handed over: that is everything ${x.memberName} paid`);
  const keptPaise = x.refundPaise - paid;
  if (keptPaise && keptNote.length < 3) fail('Say why less is handed over (for example: commission)');
  const done = await ChitExit.findOneAndUpdate({ id: x.id, status: 'held', refundStatus: 'pending' },
    { $set: { refundStatus: 'paid', refundDate: date, refundMode: mode, refundNote: String(b.note || '').trim().slice(0, 200), refundBy: req.user.username, keptPaise, keptNote: keptPaise ? keptNote : '' } }, { new: true }).lean();
  if (!done) fail('This refund is already marked paid', 409);
  res.locals.audit = { groupId: x.groupId, memberId: x.memberId, memberName: x.memberName, refundPaise: x.refundPaise, paidPaise: paid, keptPaise, ...(keptPaise ? { keptNote } : {}), mode, date };
  res.json(exitRow(done));
};

// POST /api/chit/exits/:xid/reverse { reason }: undo a discontinuation entered by mistake, while its refund is pending and nothing new has happened on the seat.
exports.reverseExit = async (req, res) => {
  const x = await ChitExit.findOne({ id: String(req.params.xid || '') }).lean();
  if (!x) fail('No such discontinuation', 404);
  const reason = String((req.body || {}).reason || '').trim();
  if (reason.length < 5) fail('Give a reason of at least 5 characters');
  if (x.status !== 'held') fail('This discontinuation is already undone', 409);
  if (x.refundStatus === 'paid') fail('The refund has been paid, so this cannot be undone');
  if (x.givenTo && x.givenTo.memberId) fail(`The place was given to ${x.givenTo.memberName}; undo that first`);
  if (x.seatId && await ChitAuction.exists({ groupId: x.groupId, winnerId: x.seatId, status: 'held' })) fail('The company seat has won an auction, so this cannot be undone');
  if (x.seatId && await ChitPayment.exists({ groupId: x.groupId, memberId: x.seatId, status: 'held', linkId: { $ne: x.id } })) fail('Payments have been entered for the company seat; reverse them first');
  const g = await group404(x.groupId);
  await ChitPayment.updateMany({ linkId: x.id, status: 'held' }, { $set: { status: 'reversed', reverseReason: reason.slice(0, 200), reversedBy: req.user.username, reversedAt: today() } });
  // Back in the group: in the seat's place, or (left without replacement) added back.
  const ids = x.seatId ? g.memberIds.map(id => (id === x.seatId ? x.memberId : id)) : g.memberIds.includes(x.memberId) ? g.memberIds : [...g.memberIds, x.memberId];
  await ChitGroup.updateOne({ id: g.id }, { $set: { memberIds: ids } });
  const done = await ChitExit.findOneAndUpdate({ id: x.id, status: 'held' }, { $set: { status: 'reversed', reverseReason: reason.slice(0, 200), reversedBy: req.user.username } }, { new: true }).lean();
  res.locals.audit = { groupId: g.id, memberId: x.memberId, memberName: x.memberName, reason };
  res.json(exitRow(done));
};

// POST /api/chit/exits/:xid/give { memberId, reason? }: a member takes the discontinued place later (a new person joining in it). What the place holds (the company
// seat's payments, or, with no replacement, what the member who left paid) moves to them month by month, so their dues for those months go down by it; they take the
// place in the group (instead of the company seat). The refund to the member who left is not touched. Not when the company seat has won an auction.
exports.givePlace = async (req, res) => {
  const x = await ChitExit.findOne({ id: String(req.params.xid || '') }).lean();
  if (!x) fail('No such discontinuation', 404);
  if (x.status !== 'held') fail('This discontinuation was undone', 409);
  if (x.givenTo && x.givenTo.memberId) fail(`This place was already given to ${x.givenTo.memberName}`, 409);
  const b = req.body || {}, memberId = String(b.memberId || ''), reason = String(b.reason || '').trim().slice(0, 200), by = req.user.username;
  const m = await ChitMember.findOne({ id: memberId }).lean();
  if (!m || m.kind === 'seat' || m.isCompany) fail('Choose the person who takes the place');
  if (m.id === x.memberId) fail(`${m.name} is the member who left; to bring them back, undo the discontinuation`);
  const g = await group404(x.groupId), source = x.seatId || x.memberId, wasInGroup = g.memberIds.includes(m.id);
  if (x.seatId && !g.memberIds.includes(x.seatId)) fail('The company seat is no longer in this group');
  if (x.seatId && await ChitAuction.exists({ groupId: g.id, winnerId: x.seatId, status: 'held' })) fail('The company seat has won an auction, so its place cannot be given');
  if (await ChitAuction.exists({ groupId: g.id, winnerId: m.id, status: 'held' }) && wasInGroup) fail(`${m.name} has already won in this group`);
  const byMonth = {};
  for (const p of await ChitPayment.find({ groupId: g.id, memberId: source, status: 'held' }).lean()) byMonth[p.month] = (byMonth[p.month] || 0) + p.amountPaise;
  const months = Object.keys(byMonth).map(Number).filter(mo => byMonth[mo] !== 0), linkId = newId('cg'), date = today(), from = x.seatId ? (x.companyName ? `${x.companyName} (company seat)` : 'the company seat') : x.memberName;
  if (months.length) await ChitPayment.insertMany(months.flatMap(mo => [
    { id: newId('cp'), groupId: g.id, month: mo, memberId: source, kind: 'takeover_out', amountPaise: -byMonth[mo], date, note: `Place given to ${m.name}`.slice(0, 200), linkId, createdBy: by },
    { id: newId('cp'), groupId: g.id, month: mo, memberId: m.id, kind: 'takeover_in', amountPaise: byMonth[mo], date, note: `Took the place of ${x.memberName} (from ${from})`.slice(0, 200), linkId, createdBy: by }]));
  const fresh = await group404(g.id);
  const ids = x.seatId ? (wasInGroup ? fresh.memberIds.filter(id => id !== x.seatId) : fresh.memberIds.map(id => (id === x.seatId ? m.id : id))) : (wasInGroup ? fresh.memberIds : [...fresh.memberIds, m.id]);
  await ChitGroup.updateOne({ id: g.id }, { $set: { memberIds: ids } });
  const movedPaise = months.reduce((t, mo) => t + byMonth[mo], 0);
  const done = await ChitExit.findOneAndUpdate({ id: x.id, status: 'held', 'givenTo.memberId': { $exists: false } }, { $set: { givenTo: { memberId: m.id, memberName: m.name, date, by, linkId, movedPaise, wasInGroup, reason } } }, { new: true }).lean();
  if (!done) fail('This place was changed by someone else just now; open it again', 409);
  res.locals.audit = { groupId: g.id, groupName: g.name, exitId: x.id, leftName: x.memberName, memberId: m.id, memberName: m.name, fromSeat: !!x.seatId, movedPaise, reason };
  res.json(exitRow(done));
};

// POST /api/chit/exits/:xid/give/undo { reason }: the place given by mistake goes back (the moved payments are reversed; the company seat, or nobody, holds it
// again). Only while the member has nothing else of their own in the group (no other payment, no win) when they joined with it.
exports.undoGivePlace = async (req, res) => {
  const x = await ChitExit.findOne({ id: String(req.params.xid || '') }).lean();
  if (!x) fail('No such discontinuation', 404);
  const reason = String((req.body || {}).reason || '').trim();
  if (reason.length < 5) fail('Give a reason of at least 5 characters');
  const t = x.givenTo;
  if (!t || !t.memberId) fail('This place has not been given to anyone');
  const g = await group404(x.groupId);
  if (!t.wasInGroup) {
    if (await ChitAuction.exists({ groupId: g.id, winnerId: t.memberId, status: 'held' })) fail(`${t.memberName} has won an auction in this group, so the place cannot be taken back`);
    if (await ChitPayment.exists({ groupId: g.id, memberId: t.memberId, status: 'held', linkId: { $ne: t.linkId } })) fail(`Payments of ${t.memberName} have been entered in this group; reverse them first`);
  }
  await ChitPayment.updateMany({ linkId: t.linkId, status: 'held' }, { $set: { status: 'reversed', reverseReason: ('Place taken back: ' + reason).slice(0, 200), reversedBy: req.user.username, reversedAt: today() } });
  const ids = x.seatId ? (t.wasInGroup ? [...g.memberIds, x.seatId] : g.memberIds.map(id => (id === t.memberId ? x.seatId : id))) : (t.wasInGroup ? g.memberIds : g.memberIds.filter(id => id !== t.memberId));
  await ChitGroup.updateOne({ id: g.id }, { $set: { memberIds: [...new Set(ids)] } });
  const done = await ChitExit.findOneAndUpdate({ id: x.id, 'givenTo.linkId': t.linkId }, { $unset: { givenTo: '' } }, { new: true }).lean();
  res.locals.audit = { groupId: g.id, exitId: x.id, memberId: t.memberId, memberName: t.memberName, reason };
  res.json(exitRow(done));
};

// ---- Payouts: what is paid to an auction's winner (its net payable), in one go or in parts.
const payoutRow = ({ _id, __v, createdAt, updatedAt, tenantId, ...p }) => p;

// POST /api/chit/auctions/:aid/payouts { amount (₹ paid), deduction (₹ kept back for what the winner owes), mode, date?, note? }
// or, to settle in several payments at once (bank, UPI/GPay and cash): { splits: [{ amount, mode, note? }, …], deduction?, date? }. Each payment is its own payout entry
// (with its own mode, and reversed on its own); all are checked first and saved together, the deduction going with the first.
// A deduction settles part of the payout without money changing hands: it is entered as the winner's payments for their unpaid due months, oldest first across all
// their groups, linked to this payout (reversing the payout reverses them).
async function assertGuarantor(a) {
  const g = await group404(a.groupId);
  if (guarantorMissing(g, a, await ChitMember.findOne({ id: a.winnerId }).select('kind isCompany').lean())) fail(`Guarantor verification required before releasing payout. Record and verify a guarantor for ${a.winnerName} first.`, 409, { code: 'guarantor_required', memberId: a.winnerId });
}
exports.recordPayout = async (req, res) => {
  const a = await ChitAuction.findOne({ id: String(req.params.aid || '') }).lean();
  if (!a) fail('No such auction', 404);
  if (a.status !== 'held') fail('This auction was reversed');
  const b = req.body || {}, mode = String(b.mode || '').toLowerCase(), date = String(b.date || '').trim() || today();
  const blank = v => v === '' || v == null || /^0*(\.0*)?$/.test(String(v).replace(/,/g, '').trim());
  const many = Array.isArray(b.splits) && b.splits.length > 0;
  if (many && b.splits.length > 10) fail('At most 10 payments at a time');
  const lines = (many ? b.splits : [{ amount: b.amount, mode, note: b.note }]).map((x, i) => {
    const cash = blank(x && x.amount) ? 0 : moneyOf(x.amount, 'amount paid out'), m = String((x && x.mode) || '').toLowerCase();
    if (cash < 0) fail('Amounts cannot be negative');
    if (cash && !MODES.includes(m)) fail(`${many ? `Payment ${i + 1}: c` : 'C'}hoose how it was paid: cash, UPI or bank`);
    return { cashPaise: cash, mode: m, note: String((x && x.note) || '').trim().slice(0, 200) };
  }).filter(x => x.cashPaise);
  const cashPaise = lines.reduce((t, x) => t + x.cashPaise, 0), deductionPaise = blank(b.deduction) ? 0 : moneyOf(b.deduction, 'deduction');
  if (deductionPaise < 0) fail('Amounts cannot be negative');
  const amountPaise = cashPaise + deductionPaise;
  if (!amountPaise) fail('Enter the amount paid, or the deduction');
  if (!isDate(date)) fail('The date is not a valid date');
  if (date > today()) fail('The date cannot be in the future');
  const paid = (await ChitPayout.find({ auctionId: a.id, status: 'held' }).lean()).reduce((t, p) => t + p.amountPaise, 0), left = a.netPayablePaise - paid;
  if (left <= 0) fail('The winner has already been paid in full');
  if (amountPaise > left) fail(`Only ${(left / 100).toFixed(2)} is still to pay to ${a.winnerName}`);
  if (cashPaise) await assertGuarantor(a);   // a deduction alone gives no money out
  // Paid from the money kept on an auction the company took (same group, still standing, never more than is left on it).
  const fromHeldId = String(b.fromHeldId || '').trim();
  if (fromHeldId) {
    const h = await ChitAuction.findOne({ id: fromHeldId }).lean();
    if (!h || h.groupId !== a.groupId || !h.heldByCompany || h.status !== 'held' || h.id === a.id) fail('Choose an auction of this group taken by the company');
    const free = h.netPayablePaise - await heldUsedPaise(h.id);
    if (cashPaise > free) fail(`Only ${(free / 100).toFixed(2)} is left of the money kept on the month ${h.month} auction (${h.winnerName})`);
    if (!cashPaise) fail('Enter the amount paid from the money kept by the company');
  }
  let plan = { parts: [] };
  if (deductionPaise) {
    const winner = await ChitMember.findOne({ id: a.winnerId }).lean();
    if (!winner) fail('The winner is no longer on the members list');
    // sameGroup (the bidding room): only what the winner owes in the auction's own group; otherwise the oldest dues over all their groups.
    const dues = await duesOf(winner), sameGroup = b.sameGroup === true;
    plan = planDeduction(sameGroup ? { ...dues, groups: dues.groups.filter(x => x.group.id === a.groupId) } : dues, deductionPaise);
    if (deductionPaise > plan.shortPaise) fail(`${a.winnerName} owes only ${(plan.shortPaise / 100).toFixed(2)} for months already due${sameGroup ? ' in this group' : ''}`);
  }
  const by = req.user.username, group = await ChitGroup.findOne({ id: a.groupId }).select('name').lean();
  // One entry per payment; the deduction rides on the first (a deduction alone is one entry with no mode).
  const entries = (lines.length ? lines : [{ cashPaise: 0, mode: '', note: '' }]).map((x, i) => ({ id: newId('co'), groupId: a.groupId, auctionId: a.id, month: a.month, memberId: a.winnerId,
    memberName: a.winnerName, amountPaise: x.cashPaise + (i === 0 ? deductionPaise : 0), deductionPaise: i === 0 ? deductionPaise : 0, mode: x.cashPaise ? x.mode : '', date, note: x.note,
    ...(fromHeldId && x.cashPaise ? { fromHeldId } : {}), createdBy: by }));
  const saved = (await ChitPayout.insertMany(entries)).map(x => x.toObject()), p = saved[0];
  if (plan.parts.length) await ChitPayment.insertMany(plan.parts.map(x => ({ id: newId('cp'), groupId: x.groupId, month: x.month, memberId: a.winnerId, kind: 'deduction',
    amountPaise: x.amountPaise, mode: '', date, note: `Deducted from the ${group ? group.name : ''} month ${a.month} auction payout`.slice(0, 200), linkId: p.id, createdBy: by })));
  res.locals.audit = { groupId: a.groupId, auctionId: a.id, month: a.month, memberId: a.winnerId, memberName: a.winnerName, amountPaise, cashPaise, deductionPaise,
    mode: lines.map(x => x.mode).join(' + '), payments: lines.length, ...(fromHeldId ? { fromHeldId } : {}) };
  res.status(201).json({ ...payoutRow(p), payouts: saved.map(payoutRow), deductions: plan.parts, paidOutPaise: paid + amountPaise, toPayPaise: left - amountPaise });
};

// PUT /api/chit/payouts/:pid { amount? (₹ paid in money), mode?, date?, note?, reason }: corrects a payout entry (a wrong amount, mode or date). The Chit admin
// (an earlier day's: with the Owner's approval for that date, as payments). A deduction part stays as it was;
// only the money part changes. The figures before are kept in edits with who and why. The winner can never be paid more than the net payable.
exports.editPayout = async (req, res) => {
  const p = await ChitPayout.findOne({ id: String(req.params.pid || '') }).lean();
  if (!p) fail('No such payout', 404);
  if (p.status !== 'held') fail('This payout was reversed');
  if (p.mode === 'company') fail('This payout was kept by the company with the auction; correct or reverse the auction instead');
  const b = req.body || {}, reason = String(b.reason || '').trim(), given = v => v !== undefined && v !== null;
  if (reason.length < 5) fail('Give the reason for the correction (at least 5 letters)');
  const deductionPaise = p.deductionPaise || 0, cashPaise = given(b.amount) && String(b.amount).trim() !== '' ? moneyOf(b.amount, 'amount paid out') : p.amountPaise - deductionPaise;
  if (cashPaise < 0) fail('Amounts cannot be negative');
  const mode = given(b.mode) ? String(b.mode).toLowerCase() : p.mode, date = given(b.date) && String(b.date).trim() ? String(b.date).trim() : p.date, note = given(b.note) ? String(b.note).trim().slice(0, 200) : p.note;
  if (cashPaise && !MODES.includes(mode)) fail('Choose how it was paid: cash, UPI or bank');
  if (!cashPaise && !deductionPaise) fail('Enter the amount paid');
  if (!isDate(date)) fail('The date is not a valid date');
  if (date > today()) fail('The date cannot be in the future');
  // Who: the Chit admin, for a payout of today (and to today); an earlier day's payout, or moving it to an earlier day, needs the Owner's approval for that date.
  await assertDate(req.user, 'chit', p.date, 'Changes to payouts');
  if (date !== p.date) await assertDate(req.user, 'chit', date, 'Changes to payouts');
  const amountPaise = cashPaise + deductionPaise, after = { amountPaise, mode: cashPaise ? mode : '', date, note }, before = { amountPaise: p.amountPaise, mode: p.mode || '', date: p.date, note: p.note || '' };
  const changed = Object.keys(after).filter(k => before[k] !== after[k]);
  if (!changed.length) fail('Nothing has changed');
  const a = await ChitAuction.findOne({ id: p.auctionId }).lean();
  if (!a || a.status !== 'held') fail('The auction of this payout was reversed');
  if (cashPaise > p.amountPaise - deductionPaise) await assertGuarantor(a);   // a correction that gives out more money
  const others = (await ChitPayout.find({ auctionId: a.id, status: 'held', id: { $ne: p.id } }).lean()).reduce((t, x) => t + x.amountPaise, 0);
  if (others + amountPaise > a.netPayablePaise) fail(`Only ${((a.netPayablePaise - others) / 100).toFixed(2)} can be paid on this entry; the net payable is ${(a.netPayablePaise / 100).toFixed(2)}`);
  if (p.fromHeldId) {
    const h = await ChitAuction.findOne({ id: p.fromHeldId }).lean(), free = h ? h.netPayablePaise - await heldUsedPaise(h.id) + (p.amountPaise - deductionPaise) : 0;
    if (cashPaise > free) fail(`Only ${(free / 100).toFixed(2)} is left of the money kept by the company for this payout`);
  }
  const edit = { at: today(), by: req.user.username, reason: reason.slice(0, 200), before: Object.fromEntries(changed.map(k => [k, before[k]])), after: Object.fromEntries(changed.map(k => [k, after[k]])) };
  const done = await ChitPayout.findOneAndUpdate({ id: p.id, status: 'held', updatedAt: p.updatedAt }, { $set: after, $push: { edits: edit } }, { new: true }).lean();
  if (!done) fail('This payout was changed by someone else just now; open it again', 409);
  if (deductionPaise && date !== p.date) await ChitPayment.updateMany({ linkId: p.id, kind: 'deduction', status: 'held' }, { $set: { date } });
  res.locals.audit = { groupId: p.groupId, auctionId: p.auctionId, memberName: p.memberName, reason: edit.reason, previous: edit.before, next: edit.after };
  res.json(payoutRow(done));
};

// POST /api/chit/payouts/:pid/reverse { reason }
exports.reversePayout = async (req, res) => {
  const p = await ChitPayout.findOne({ id: String(req.params.pid || '') }).lean();
  if (!p) fail('No such payout', 404);
  const reason = String((req.body || {}).reason || '').trim();
  if (reason.length < 5) fail('Give a reason of at least 5 characters');
  if (p.mode === 'company' && p.status === 'held') fail('This payout was kept by the company with the auction; reverse the auction instead');
  const done = await ChitPayout.findOneAndUpdate({ id: p.id, status: 'held' }, { $set: { status: 'reversed', reverseReason: reason.slice(0, 200), reversedBy: req.user.username, reversedAt: today() } }, { new: true }).lean();
  if (!done) fail('This payout is already reversed', 409);
  if (p.deductionPaise) await ChitPayment.updateMany({ linkId: p.id, kind: 'deduction', status: 'held' }, { $set: { status: 'reversed', reverseReason: ('Payout reversed: ' + reason).slice(0, 200), reversedBy: req.user.username, reversedAt: today() } });
  res.locals.audit = { groupId: p.groupId, auctionId: p.auctionId, memberName: p.memberName, amountPaise: p.amountPaise, deductionPaise: p.deductionPaise || 0, reason };
  res.json(payoutRow(done));
};

// GET /api/chit/pl: profit and loss of every group (one line each) and the totals, with the excess members' share, what was paid above the due, and the profit.
// Where a group is in its months as of today: months whose date has come (passed), those still to come (left), the next auction, the end date, and past months
// with no auction recorded yet (auction pending).
function scheduleOf(months, endDate) {
  const t = today(), passed = months.filter(m => m.date && m.date <= t), next = months.find(m => m.date && m.date > t);
  return { months: months.length, passed: passed.length, left: months.length - passed.length, nextMonth: next ? next.month : 0, nextDate: next ? next.date : '',
    endDate: endDate || (months.length ? months[months.length - 1].date : ''), auctionPending: months.filter(m => m.status === STATUS.PENDING).length };
}
exports.profitAndLoss = async (req, res) => {
  const groups = await ChitGroup.find().sort({ startDate: -1, _id: -1 }).lean(), rows = [];
  for (const raw of groups) {
    const r = await groupReport(raw), { interest, ...pl } = r.pl;
    // Excess members: members beyond the number of months (13 in a 10-month chit = 3), and the shares they have brought in so far (each member's due so far × 3).
    // Paid above the due: what members paid above each month's due (paid ahead), money that counts for later months. Profit: income + the excess members' money collected.
    const x = r.excess, excessMembers = x.excessMembers, excessMembersPaise = x.duePaise;
    rows.push({ group: { id: r.group.id, name: r.group.name, number: r.group.number, valuePaise: r.group.valuePaise, months: r.group.months, memberCount: r.group.memberCount, round: raw.round || 1, status: shape(raw).status },
      ...pl, monthsDue: r.months.filter(m => m.isDue).length, excessMembers, excessMembersPaise, excessCollectedPaise: x.collectedPaise, excessByMonth: x.months,
      paidAbovePaise: r.totals.excessPaise, profitPaise: pl.incomePaise + x.collectedPaise,   // profit counts the excess members' money actually collected
      excessOwedPaise: excessAuctionedPaise(r, raw.excessMemberIds, (raw.excessMemberIds || []).length ? await ChitPayment.find({ groupId: raw.id, memberId: { $in: raw.excessMemberIds }, status: 'held' }).select('memberId amountPaise status date').lean() : [], '9999-12-31', r.paybacks),
      settledAt: raw.settledAt || '',
      schedule: scheduleOf(r.months, raw.endDate || '') });
  }
  const keys = ['collectedPaise', 'paidOutPaise', 'refundsPaidPaise', 'cashHeldPaise', 'commissionPaise', 'interestPaise', 'leftoverPaise', 'extraWinnersPaise', 'refundKeptPaise', 'lateFeePaise', 'incomePaise', 'toPayWinnersPaise', 'refundsPendingPaise', 'duesOutstandingPaise', 'netDuesOutstandingPaise', 'advanceBalancePaise',
    'excessMembers', 'excessMembersPaise', 'excessCollectedPaise', 'paidAbovePaise', 'profitPaise', 'excessOwedPaise'];
  // Money collected and held with members (Collect from member), not yet used for any group month: cash the business holds outside the groups.
  const heldWithMembersPaise = walletBalance(await ChitWallet.find({ status: 'held' }).select('amountPaise status').lean());
  res.json({ today: today(), rows, totals: Object.fromEntries(keys.map(k => [k, rows.reduce((t, x) => t + x[k], 0)])), heldWithMembersPaise });
};

// What the Chit earned between two dates, for the Chit + Finance Ledger: the income of the Profit report (services/chitReport.chitFlow) and the excess members' money of the months
// auctioned in the dates. Over all dates it comes to the Profit report's total.
// The income of the auctions held in the dates and the late fees and refunds' cuts of those dates, without the excess members' money (earnedBetween adds it).
const incomeBetween = async (from, to) => {
  const held = { status: 'held' }, date = { $gte: from, $lte: to };
  const [payments, exits, auctions] = await Promise.all([ChitPayment.find({ ...held, date, kind: { $in: ['payment', 'advance'] }, lateFeePaise: { $gt: 0 } }).lean(),
    ChitExit.find({ ...held, refundStatus: 'paid', refundDate: date }).lean(), ChitAuction.find({ ...held, date }).lean()]);
  return chitFlow({ payments, exits, auctions }).income;
};
exports.incomeBetween = incomeBetween;
exports.earnedBetween = async (from, to) => {
  const inDates = d => !!d && d >= from && d <= to, [income, auctions, groups] = await Promise.all([incomeBetween(from, to), ChitAuction.find({ status: 'held' }).lean(), ChitGroup.find().lean()]);
  let excessPaise = 0;
  for (const raw of groups) {
    if (raw.memberIds.length <= shape(raw).months) continue;
    const on = Object.fromEntries(auctions.filter(a => a.groupId === raw.id).map(a => [a.month, a.date]));
    for (const m of (await groupReport(raw)).excess.months) if (m.isDue && inDates(on[m.month] || m.date)) excessPaise += m.collectedPaise;
  }
  return { ...income, excessPaise };
};

// ---- Receipts for Chit payments: numbered C-0001, C-0002… from a counter of the organization's own (separate from the daily business's receipts).
const receiptText = n => 'C-' + String(n).padStart(4, '0');
async function nextReceipts(count) {
  const s = await Setting.findOneAndUpdate({}, { $inc: { chitReceiptNo: count } }, { new: true }).lean();
  if (!s) fail('The business settings are missing; set them up first');
  return s.chitReceiptNo - count + 1;
}

// GET /api/chit/payments/:pid/receipt: everything a printed receipt shows. A payment made before receipts were numbered gets its number now, once.
exports.receipt = async (req, res) => {
  let p = await ChitPayment.findOne({ id: String(req.params.pid || '') }).lean();
  if (!p) fail('No such payment', 404);
  if (p.kind !== 'payment' && p.kind !== 'advance') fail('Only money collected from a member has a receipt');
  if (!p.receiptNo) {
    const no = receiptText(await nextReceipts(1));
    p = (await ChitPayment.findOneAndUpdate({ id: p.id, receiptNo: '' }, { $set: { receiptNo: no } }, { new: true }).lean()) || (await ChitPayment.findOne({ id: p.id }).lean());
  }
  if (p.linkId && p.linkId.startsWith('col')) return res.json(await collectionReceipt(p.linkId));
  const raw = await group404(p.groupId), g = shape(raw), m = await ChitMember.findOne({ id: p.memberId }).lean(), s = await Setting.findOne().lean();
  const v = await collectionView(raw, p.month), row = v.rows.find(r => r.memberId === p.memberId);
  res.json({
    business: s ? s.business : '', receiptNo: p.receiptNo, date: p.date, amountPaise: p.amountPaise, lateFeePaise: p.lateFeePaise || 0, mode: p.mode || '', note: p.note || '', kind: p.kind, status: p.status,
    reverseReason: p.reverseReason || '', by: p.collectedBy || p.createdBy || '',
    member: { name: m ? m.name : '', phone: m ? m.phone : '' },
    group: { name: g.name, number: g.number, valuePaise: g.valuePaise, months: g.months }, month: p.month, monthDate: g.auctions[p.month - 1] || '',
    owedPaise: row ? row.duePaise : null, paidPaise: row ? row.paidPaise : null, balancePaise: row ? row.balancePaise : null
  });
};

// The receipt of a collection from a member (Collect from member): the amount received once, and how it was split over group months, with any held excess used and what
// was kept with the member.
async function collectionReceipt(linkId) {
  const [pays, held] = await Promise.all([ChitPayment.find({ linkId }).sort({ createdAt: 1 }).lean(), ChitWallet.find({ linkId }).sort({ createdAt: 1 }).lean()]);
  const first = pays.find(p => p.receiptNo) || held.find(w => w.receiptNo) || pays[0] || held[0];
  if (!first) fail('No such receipt', 404);
  const m = await ChitMember.findOne({ id: first.memberId }).lean(), s = await Setting.findOne().lean();
  const groups = Object.fromEntries((await ChitGroup.find({ id: { $in: [...new Set(pays.map(p => p.groupId))] } }).lean()).map(g => [g.id, shape(g)]));
  const parts = {};
  for (const p of pays) {
    const k = p.groupId + '|' + p.month, g = groups[p.groupId] || { name: '', number: '', auctions: [] };
    const x = parts[k] || (parts[k] = { groupName: g.name, groupNumber: g.number, month: p.month, monthDate: (g.auctions || [])[p.month - 1] || '', cashPaise: 0, excessPaise: 0, lateFeePaise: 0 });
    x.lateFeePaise += p.lateFeePaise || 0;
    if (p.kind === 'credit_in') x.excessPaise += p.amountPaise; else x.cashPaise += p.amountPaise;
  }
  const cash = [...pays.filter(p => p.kind === 'payment'), ...held.filter(w => w.kind === 'deposit')];
  return {
    business: s ? s.business : '', kind: 'collection', receiptNo: first.receiptNo || '', date: first.date, mode: (cash[0] && cash[0].mode) || '', note: first.note || '',
    status: first.status, reverseReason: first.reverseReason || '', by: (pays.find(p => p.collectedBy) || {}).collectedBy || first.createdBy || '',
    member: { name: m ? m.name : '', phone: m ? m.phone : '' },
    amountPaise: cash.reduce((t, x) => t + x.amountPaise, 0), lateFeePaise: pays.reduce((t, p) => t + (p.lateFeePaise || 0), 0),   // the fee is on top of the amount
    excessUsedPaise: -held.filter(w => w.kind === 'apply').reduce((t, w) => t + w.amountPaise, 0),
    keptPaise: held.filter(w => w.kind === 'deposit').reduce((t, w) => t + w.amountPaise, 0),
    parts: Object.values(parts),
    heldNowPaise: walletBalance(await ChitWallet.find({ memberId: first.memberId, status: 'held' }).lean())
  };
}

// GET /api/chit/collections/:linkId/receipt: the receipt of a collection from a member, by the id it was saved with.
exports.collectionReceipt = async (req, res) => {
  const linkId = String(req.params.linkId || '');
  if (!linkId.startsWith('col')) fail('No such receipt', 404);
  res.json(await collectionReceipt(linkId));
};

// GET /api/chit/wallet/:wid/receipt: the receipt of the collection a held-excess entry belongs to.
exports.walletReceipt = async (req, res) => {
  const w = await ChitWallet.findOne({ id: String(req.params.wid || '') }).lean();
  if (!w) fail('No such entry', 404);
  if (!w.linkId || !w.linkId.startsWith('col')) fail('Only money collected from a member has a receipt');
  res.json(await collectionReceipt(w.linkId));
};

// GET /api/chit/day?date=YYYY-MM-DD&all=1: the day's collection sheet (who paid, cash and account, totals). all=1 also lists the members of running groups who paid
// nothing that day, so the sheet shows them with 0.
exports.dayReport = async (req, res) => {
  const date = String(req.query.date || '').trim() || today();
  if (!isDate(date)) fail('Choose a valid date');
  const [payments, deposits] = await Promise.all([ChitPayment.find({ date, status: 'held', kind: { $in: ['payment', 'advance', 'deduction'] } }).lean(), ChitWallet.find({ date, status: 'held', kind: 'deposit' }).lean()]);
  // An entry with no payment mode takes the one Cash Management confirmed for it, if any (as in the day book).
  const bare = [...payments.map(e => ['chit_payment', e]), ...deposits.map(e => ['chit_wallet', e])].filter(([, e]) => !e.mode);
  if (bare.length) {
    const said = Object.fromEntries((await CashTxn.find({ kind: 'verify', status: 'confirmed', sourceKey: { $in: bare.map(([s, e]) => `${s}:${e.id}`) } }).select('sourceKey mode').lean()).map(t => [t.sourceKey, t.mode]));
    for (const [s, e] of bare) e.mode = said[`${s}:${e.id}`] || '';
  }
  const memberIds = [...new Set([...payments, ...deposits].map(e => e.memberId))];
  const groups = await ChitGroup.find(req.query.all ? {} : { id: { $in: [...new Set(payments.map(p => p.groupId))] } }).lean();
  const running = req.query.all ? groups.map(shape).filter(g => g.status === 'running') : [];
  const others = [...new Set(running.flatMap(g => g.memberIds))].filter(id => !memberIds.includes(id));
  const members = await ChitMember.find({ id: { $in: [...memberIds, ...others] } }).lean();
  const people = Object.fromEntries(members.map(m => [m.id, m]));
  const r = dayCollection({ payments, deposits, people, groupNames: Object.fromEntries(groups.map(g => [g.id, g.name])) });
  const notPaid = members.filter(m => others.includes(m.id) && m.kind !== 'seat').sort((a, b) => a.name.localeCompare(b.name))
    .map(m => ({ memberId: m.id, name: m.name, phone: m.phone, groups: running.filter(g => g.memberIds.includes(m.id)).map(g => g.name) }));
  // Bad debt collected that day (money from completed chits): listed apart, so the members' figures above are unchanged.
  const bad = badDebtSvc.collectedOn(await ChitBadDebt.find({}).lean(), date), sum = k => bad.reduce((t, x) => t + x[k], 0);
  res.json({ date, today: today(), ...r, notPaid, badDebt: { rows: bad, totals: { cashPaise: sum('cashPaise'), accountPaise: sum('accountPaise'), totalPaise: sum('totalPaise') } } });
};

// GET /api/chit/cashbook?from=YYYY-MM-DD&to=YYYY-MM-DD: money in and out by day (cash, UPI, bank) with the running cash and account balances (see cashBook).
const loadCashBook = async (from, to) => {
  const held = { status: 'held' }, upTo = { $lte: to };
  const [payments, deposits, payouts, exits, companyEntries] = await Promise.all([
    ChitPayment.find({ ...held, date: upTo, kind: { $in: ['payment', 'advance'] } }).select('kind mode date amountPaise lateFeePaise status').lean(), ChitWallet.find({ ...held, date: upTo, kind: 'deposit' }).select('kind mode date amountPaise status').lean(),
    ChitPayout.find({ ...held, date: upTo }).select('mode date amountPaise deductionPaise status').lean(), ChitExit.find({ ...held, refundStatus: 'paid', refundDate: upTo }).select('refundMode refundDate refundPaise keptPaise refundStatus status').lean(),
    ChitCompanyEntry.find({ ...held, date: upTo }).select('kind mode date cashPaise status').lean()]);
  const paybacks = await ChitExcessPayback.find({ ...held, date: upTo }).select('mode date amountPaise status').lean();
  return cashBook({ from, to, payments, deposits, payouts, exits, companyEntries, paybacks });
};
exports.cashbook = async (req, res) => {
  const from = String(req.query.from || '').trim(), to = String(req.query.to || '').trim();
  if (!isDate(from) || !isDate(to)) fail('Choose valid from and to dates');
  if (from > to) fail('The from date is after the to date');
  res.json(await loadCashBook(from, to));
};

// GET /api/chit/funds?groupId=: what is there to pay a winner from. The group's own collection (collected − paid out − refunds) and the company's overall cash and account
// balance today (the cash book of every group, company auctions included), so staff can see where the money for a payout is. Figures only: nothing is held back or blocked.
exports.funds = async (req, res) => {
  const raw = await group404(String(req.query.groupId || '')), day = today(), [r, book, moved] = await Promise.all([groupReport(raw), loadCashBook(day, day),
    CashTxn.find({ kind: { $in: ['to_bank', 'from_bank'] }, status: 'confirmed', date: { $lte: day } }).select('kind status date amountPaise').lean()]);
  const { collectedPaise, paidOutPaise, refundsPaidPaise, cashHeldPaise } = r.pl, banked = bankedOf(moved).reduce((t, b) => t + b.amountPaise, 0), cashPaise = book.closing.cashPaise - banked, accountPaise = book.closing.accountPaise + banked;   // cash ↔ bank transfers
  res.json({ today: day, group: { id: raw.id, name: raw.name, collectedPaise, paidOutPaise, refundsPaidPaise, availablePaise: cashHeldPaise },
    company: { cashPaise, accountPaise, availablePaise: cashPaise + accountPaise } });
};

// GET /api/chit/corrections?from=YYYY-MM-DD&to=YYYY-MM-DD: payments whose amount or date was changed, and payments, held excess, payouts and auctions that were reversed,
// with who, when and why (see correctionRows). Defaults to the last 30 days.
exports.corrections = async (req, res) => {
  const to = String(req.query.to || '').trim() || today(), from = String(req.query.from || '').trim() || addDays(to, -30);
  if (!isDate(from) || !isDate(to)) fail('Choose valid from and to dates');
  if (from > to) fail('The from date is after the to date');
  const [payments, wallets, payouts, auctions, groups] = await Promise.all([
    ChitPayment.find({ kind: { $in: ['payment', 'advance'] }, $or: [{ 'edits.0': { $exists: true } }, { status: 'reversed' }] }).lean(), ChitWallet.find({ kind: 'deposit', status: 'reversed' }).lean(),
    ChitPayout.find({ status: 'reversed' }).lean(), ChitAuction.find({ status: 'reversed' }).lean(), ChitGroup.find().select('id name').lean()]);
  const ids = [...new Set([...payments, ...wallets, ...payouts].map(x => x.memberId).concat(auctions.map(a => a.winnerId)))];
  const members = await ChitMember.find({ id: { $in: ids } }).select('id name').lean();
  res.json({ from, to, ...correctionRows({ payments, wallets, payouts, auctions, groupNames: Object.fromEntries(groups.map(g => [g.id, g.name])), memberNames: Object.fromEntries(members.map(m => [m.id, m.name])), from, to }) });
};

// GET /api/chit/flow?from=YYYY-MM-DD&to=YYYY-MM-DD: the Chit's money in and out between two dates (both included) and the income on auctions held in them, for Reports.
exports.flow = async (req, res) => {
  const from = String(req.query.from || '').trim(), to = String(req.query.to || '').trim();
  if (!isDate(from) || !isDate(to)) fail('Choose valid from and to dates');
  if (from > to) fail('The from date is after the to date');
  const date = { $gte: from, $lte: to }, held = { status: 'held' };
  const [payments, deposits, payouts, exits, auctions, groups, paybacks] = await Promise.all([
    ChitPayment.find({ ...held, date, kind: { $in: ['payment', 'advance'] } }).lean(), ChitWallet.find({ ...held, date, kind: 'deposit' }).lean(),
    ChitPayout.find({ ...held, date }).lean(), ChitExit.find({ ...held, refundStatus: 'paid', refundDate: date }).lean(), ChitAuction.find({ ...held, date }).lean(),
    ChitGroup.find().select('id name').lean(), ChitExcessPayback.find({ ...held, date }).lean()]);
  res.json({ from, to, ...chitFlow({ payments, deposits, payouts, exits, auctions, paybacks, groupNames: Object.fromEntries(groups.map(g => [g.id, g.name])) }) });
};

// Every group started by the day with members, loaded for the day reports (Full report, Daily summary, Final report).
// withCollected: also a group that starts after the day but already has money collected for it by the day (the first month is collected before its auction and before the
// group's start date): the Final report and the Collection report show that money, so it is never missing from the day's sheet.
async function reportGroups(date, { withCollected = false } = {}) {
  // A group marked Settled leaves the reports from the day it was settled (earlier days still show it).
  let found = await ChitGroup.find({ startDate: { $lte: date } }).lean();
  if (withCollected) {
    const later = await ChitGroup.find({ startDate: { $gt: date } }).lean();
    if (later.length) {
      const paid = new Set((await ChitPayment.find({ groupId: { $in: later.map(g => g.id) }, status: 'held', date: { $lte: date } }).select('groupId').lean()).map(p => p.groupId));
      found = [...found, ...later.filter(g => paid.has(g.id))];
    }
  }
  const raws = found.filter(g => g.memberIds.length && !(g.settledAt && date >= g.settledAt));
  const groups = [];
  for (const raw of raws) {
    await carryAllOldAdvances({ groupId: raw.id });
    const [auctions, payments, payouts, exits, members, paybacks, draws] = await Promise.all([ChitAuction.find({ groupId: raw.id }).lean(), ChitPayment.find({ groupId: raw.id }).lean(),
      ChitPayout.find({ groupId: raw.id }).lean(), ChitExit.find({ groupId: raw.id }).lean(), ChitMember.find({ id: { $in: raw.memberIds } }).sort({ name: 1 }).lean(),
      ChitExcessPayback.find({ groupId: raw.id }).lean(), ChitCashDraw.find({ groupId: raw.id }).lean()]);
    groups.push({ group: shape(raw), members: members.map(m => ({ id: m.id, name: m.name, phone: m.phone, ...(m.isCompany || m.kind === 'seat' ? { isCompany: true } : {}) })), auctions, payments, payouts, exits, paybacks, draws });   // isCompany: the company's own member or its seat (never members' dues on the Final report)
  }
  return { raws, groups };
}

// GET /api/chit/full-report?date=YYYY-MM-DD: the daily paper report on one sheet (services/chitFullReport.js): each group's collection for the month being collected,
// the excess members' share, the shortage after each auction and how it was funded, the company auctions, and the common company fund, with checks that it agrees with
// the Day report, the cash book and the Daily summary.
exports.fullReport = async (req, res) => {
  const date = String(req.query.date || '').trim() || today();
  if (!isDate(date)) fail('Choose a valid date');
  const { raws, groups } = await reportGroups(date);
  const held = { status: 'held' }, upTo = { $lte: date };
  const [bookPayments, deposits, bookPayouts, bookExits, companyEntries, wallets, companyAuctions] = await Promise.all([
    ChitPayment.find({ ...held, date: upTo, kind: { $in: ['payment', 'advance'] } }).select('kind mode date amountPaise lateFeePaise status').lean(), ChitWallet.find({ ...held, date: upTo, kind: 'deposit' }).select('kind mode date amountPaise status').lean(),
    ChitPayout.find({ ...held, date: upTo }).select('mode date amountPaise deductionPaise status').lean(), ChitExit.find({ ...held, refundStatus: 'paid', refundDate: upTo }).select('refundMode refundDate refundPaise keptPaise refundStatus status').lean(),
    ChitCompanyEntry.find({}).lean(), ChitWallet.find({ ...held, date: upTo }).select('amountPaise status date').lean(), companyStore.companyAuctions()]);
  const bookPaybacks = await ChitExcessPayback.find({ ...held, date: upTo }).select('mode date amountPaise status').lean();
  const r = fullReport({ groups, companyAuctions, companyEntries, wallets, date,
    book: { payments: bookPayments, deposits, payouts: bookPayouts, exits: bookExits, paybacks: bookPaybacks, companyEntries: companyEntries.filter(e => e.status === 'held' && e.date <= date) } });
  // Checks against the existing reports (computed on their own).
  const daySum = (list, k) => list.filter(x => x.date === date).reduce((t, x) => t + (x[k] || 0), 0);
  const summary = dailySummary({ groups, date });
  const startedIn = new Set(raws.map(g => g.id)), dayCollected = (await ChitPayment.find({ ...held, date, kind: { $in: ['payment', 'advance'] } }).select('groupId amountPaise').lean()).filter(p => startedIn.has(p.groupId)).reduce((t, p) => t + p.amountPaise, 0);
  r.checks = [
    { what: 'Collected that day = Day report', a: r.totals.collections.receivedTodayPaise, b: dayCollected },
    { what: 'Money in that day = cash book (collections + late fees + kept with members + company recoveries)', a: r.fund.inPaise, b: dayCollected + daySum(bookPayments, 'lateFeePaise') + daySum(deposits, 'amountPaise') + r.fund.companyInTodayPaise },
    { what: 'Still to pay to winners = Daily summary', a: r.fund.reserved.winnersPaise, b: summary.totals.toPayPaise },
    { what: 'Summary: overall collection = Daily summary (gross due, all groups)', a: r.summary.totals.overallPaise, b: summary.groups.reduce((t, g) => t + g.grossDuePaise, 0) },
    { what: 'Summary: due = Daily summary (short, all groups)', a: r.summary.totals.duePaise, b: summary.totals.shortPaise },
    { what: 'Summary: payouts = Daily summary (paid out, all groups)', a: r.summary.totals.payoutsPaise, b: summary.groups.reduce((t, g) => t + g.paidOutPaise, 0) }
  ].map(c => ({ ...c, ok: c.a === c.b }));
  res.json({ ...r, today: today() });
};

// GET /api/chit/collection-report?date=YYYY-MM-DD: the payments behind each group's Collection figure in the Final report (services/chitFinalReport.js collectionReport), for checking.
exports.collectionReport = async (req, res) => {
  const date = String(req.query.date || '').trim() || today();
  if (!isDate(date)) fail('Choose a valid date');
  const { groups } = await reportGroups(date, { withCollected: true });
  // The other half of every transfer, found by its reference (in any group, or the member's held balance), so the report states what the ledger says and never guesses.
  const linkIds = [...new Set(groups.flatMap(x => x.payments).filter(p => p.linkId && TRANSFER_KINDS.includes(p.kind)).map(p => p.linkId))], linked = {};
  if (linkIds.length) {
    const [pairs, wallets] = await Promise.all([ChitPayment.find({ linkId: { $in: linkIds } }).select('id groupId month kind status linkId').lean(), ChitWallet.find({ linkId: { $in: linkIds } }).select('id kind status linkId').lean()]);
    for (const x of pairs) (linked[x.linkId] = linked[x.linkId] || []).push({ id: x.id, groupId: x.groupId, month: x.month, kind: x.kind, status: x.status, source: 'payment' });
    for (const w of wallets) (linked[w.linkId] = linked[w.linkId] || []).push({ id: w.id, groupId: '', month: 0, kind: w.kind, status: w.status, source: 'wallet' });
  }
  // Bad debt collected (money from completed chits) up to that day, shown under the groups' figures; it is not part of the group Collection amount, which ties to the Final report.
  const lines = badDebtSvc.collectedLines(await ChitBadDebt.find({}).lean(), date);
  res.json({ ...collectionReport({ groups, date, linked }), badDebt: { rows: lines, totalPaise: lines.reduce((t, x) => t + x.amountPaise, 0) }, today: today() });
};

// GET /api/chit/final-report?date=YYYY-MM-DD: the office's daily sheet (services/chitFinalReport.js): each group's month being collected since its auction, the
// excess members' share, the discontinued places, what members still owe, and total = left − dues, grand total = total − that day's payouts.
exports.finalReport = async (req, res) => {
  const date = String(req.query.date || '').trim() || today();
  if (!isDate(date)) fail('Choose a valid date');
  res.json(await finalOf(date));
};
// The Final report of a day (also read by the Check report for its grand total).
async function finalOf(date) {
  const { groups } = await reportGroups(date, { withCollected: true });
  // The cash lent out of each company auction by the day (company module disbursements: principal less the interest kept), so the report shows what the company still holds of it.
  const cas = (await companyStore.companyAuctions()).filter(a => a.date <= date), cash = {};
  if (cas.length) for (const e of await ChitCompanyEntry.find({ status: 'held', kind: 'disbursement', date: { $lte: date }, 'allocations.auctionId': { $in: cas.map(a => a.id) } }).lean()) for (const x of e.allocations) cash[x.auctionId] = (cash[x.auctionId] || 0) + (x.principalPaise || 0) - (x.interestDeductionPaise || 0);
  return { ...finalReport({ groups, date, companyCash: cash, badDebts: await ChitBadDebt.find({}).lean() }), today: today() };
}
exports.finalOf = finalOf;

// GET /api/chit/summary?date=YYYY-MM-DD: the consolidated sheet of every group as of that day (cash held, next auction, excess, company chits, what members still owe,
// what is still to pay to winners). Groups that had not started by that day are left out.
exports.dailySummary = async (req, res) => {
  const date = String(req.query.date || '').trim() || today();
  if (!isDate(date)) fail('Choose a valid date');
  const { groups } = await reportGroups(date);
  const r = dailySummary({ groups, date });
  r.groups.sort((a, b) => (a.ended - b.ended) || (b.valuePaise - a.valuePaise) || a.name.localeCompare(b.name));
  res.json({ ...r, today: today() });
};

// GET /api/chit/to-pay?date=YYYY-MM-DD: only the winners still to be paid as of that day, the same list as toPay of the Daily summary (same groups, auctions and payouts), read
// with three light queries and without writing anything. For Chit home and Pay winners, which must not wait for the whole report.
exports.toPay = async (req, res) => {
  const date = String(req.query.date || '').trim() || today();
  if (!isDate(date)) fail('Choose a valid date');
  res.json({ date, toPay: (await winnersToPay(date)).map(({ date: on, company, ...x }) => x) });
};
// date: the auction's; company: it was the company's own auction, so no person waits for the money.
async function winnersToPay(date) {
  const groups = (await ChitGroup.find({ startDate: { $lte: date } }).select('id name memberIds settledAt').lean()).filter(g => g.memberIds.length && !(g.settledAt && date >= g.settledAt));
  const names = new Map(groups.map(g => [g.id, g.name])), upTo = { status: 'held', date: { $lte: date } };
  const auctions = await ChitAuction.find({ ...upTo, groupId: { $in: [...names.keys()] } }).select('id groupId month date winnerName netPayablePaise companyWin heldByCompany').lean();
  const paid = new Map();
  for (const p of await ChitPayout.find({ ...upTo, auctionId: { $in: auctions.map(a => a.id) } }).select('auctionId amountPaise').lean()) paid.set(p.auctionId, (paid.get(p.auctionId) || 0) + p.amountPaise);
  return auctions.map(a => ({ auctionId: a.id, groupId: a.groupId, groupName: names.get(a.groupId), month: a.month, winnerName: a.winnerName, toPayPaise: a.netPayablePaise - (paid.get(a.id) || 0), date: a.date, company: !!(a.companyWin || a.heldByCompany) })).filter(x => x.toPayPaise > 0);
}
exports.winnersToPay = winnersToPay;

// ---- Excess members paid back, and settling a finished group.
const paybackRow = p => ({ id: p.id, groupId: p.groupId, memberId: p.memberId, memberName: p.memberName, amountPaise: p.amountPaise, mode: p.mode, date: p.date, note: p.note || '', status: p.status,
  reverseReason: p.reverseReason || '', reversedBy: p.reversedBy || '', reversedAt: p.reversedAt || '', createdBy: p.createdBy || '' });
// What each ticked member is still owed back on a group (months auctioned, less paid back), as of today.
async function owedNow(raw, r, paybacks) {
  const ids = raw.excessMemberIds || [];
  if (!ids.length) return {};
  const pays = await ChitPayment.find({ groupId: raw.id, memberId: { $in: ids }, status: 'held' }).select('memberId amountPaise status date kind').lean();
  return excessByMember(r, ids, pays, '9999-12-31', (r.months.find(m => !m.isDue) || {}).month, paybacks);
}

// GET /api/chit/groups/:id/excess-paybacks: what each excess member is owed back and the paybacks made.
exports.listExcessPaybacks = async (req, res) => {
  const raw = await group404(req.params.id), r = await groupReport(raw), owed = await owedNow(raw, r, r.paybacks);
  const names = Object.fromEntries((await ChitMember.find({ id: { $in: raw.excessMemberIds || [] } }).select('id name').lean()).map(m => [m.id, m.name]));
  res.json({ groupId: raw.id, members: (raw.excessMemberIds || []).map(id => ({ memberId: id, name: names[id] || '', owedPaise: owed[id] || 0, paidBackPaise: paidBackOf(r.paybacks, id) })),
    paybacks: r.paybacks.sort((a, b) => (b.date > a.date ? 1 : -1)).map(paybackRow), modes: MODES });
};

// POST /api/chit/groups/:id/excess-paybacks { memberId, amount, mode, date?, note? }
exports.addExcessPayback = async (req, res) => {
  const raw = await group404(req.params.id), b = req.body || {}, memberId = String(b.memberId || '');
  if (!(raw.excessMemberIds || []).includes(memberId)) fail('This member is not ticked as an excess member of this group');
  const amountPaise = toPaise(b.amount), mode = String(b.mode || 'cash').toLowerCase(), date = String(b.date || '').trim() || today(), note = String(b.note || '').trim().slice(0, 200);
  if (!(amountPaise > 0)) fail('Enter the amount paid back');
  if (!MODES.includes(mode)) fail('Choose how it was paid: cash, UPI or bank');
  if (!isDate(date)) fail('The date is not a valid date');
  if (date > today()) fail('The date cannot be in the future');
  const r = await groupReport(raw), owed = (await owedNow(raw, r, r.paybacks))[memberId] || 0;
  if (amountPaise > owed) fail(`Only ${(owed / 100).toFixed(2)} is owed back to this member`);
  const m = await ChitMember.findOne({ id: memberId }).select('name').lean();
  const row = await ChitExcessPayback.create({ groupId: raw.id, memberId, memberName: m ? m.name : '', amountPaise, mode, date, note, createdBy: req.user.username });
  res.locals.audit = { groupId: raw.id, memberName: row.memberName, amountPaise, mode, date };
  res.status(201).json(paybackRow(row.toObject()));
};

// POST /api/chit/excess-paybacks/:pid/reverse { reason }
exports.reverseExcessPayback = async (req, res) => {
  const p = await ChitExcessPayback.findOne({ id: String(req.params.pid || '') }).lean();
  if (!p) fail('No such payback', 404);
  const reason = String((req.body || {}).reason || '').trim();
  if (reason.length < 5) fail('Give a reason of at least 5 characters');
  const done = await ChitExcessPayback.findOneAndUpdate({ id: p.id, status: 'held' }, { $set: { status: 'reversed', reverseReason: reason.slice(0, 200), reversedBy: req.user.username, reversedAt: today() } }, { new: true }).lean();
  if (!done) fail('This payback is already reversed', 409);
  res.locals.audit = { groupId: p.groupId, memberName: p.memberName, amountPaise: p.amountPaise, reason };
  res.json(paybackRow(done));
};

// POST /api/chit/groups/:id/settle: close a finished group so it leaves the Final report and the daily sheets from today. Everything must be closed first.
exports.settleGroup = async (req, res) => {
  const raw = await group404(req.params.id);
  if (raw.settledAt) fail('This group is already settled', 409);
  const r = await groupReport(raw), owed = Object.values(await owedNow(raw, r, r.paybacks)).reduce((t, x) => t + x, 0), open = [], rs = x => 'Rs ' + (x / 100).toFixed(2);
  const left = r.months.filter(m => !m.isDue).length;
  if (left) open.push(`${left} month(s) are not auctioned yet`);
  if (r.pl.duesOutstandingPaise > 0) open.push(`members still owe ${rs(r.pl.duesOutstandingPaise)}`);
  if (r.pl.toPayWinnersPaise > 0) open.push(`winners are still to be paid ${rs(r.pl.toPayWinnersPaise)}`);
  if (r.pl.refundsPendingPaise > 0) open.push(`refunds pending ${rs(r.pl.refundsPendingPaise)}`);
  if (owed > 0) open.push(`excess members are still to be paid back ${rs(owed)}`);
  if (open.length) fail('Cannot settle yet: ' + open.join('; '), 409, { code: 'group_open', open });
  const done = await ChitGroup.findOneAndUpdate({ id: raw.id, settledAt: { $in: ['', null] } }, { $set: { settledAt: today(), settledBy: req.user.username } }, { new: true }).lean();
  if (!done) fail('This group is already settled', 409);
  res.locals.audit = { groupId: raw.id, name: raw.name };
  res.json({ id: raw.id, settledAt: done.settledAt });
};

// POST /api/chit/groups/:id/unsettle: bring a settled group back into the reports.
exports.unsettleGroup = async (req, res) => {
  const raw = await group404(req.params.id);
  if (!raw.settledAt) fail('This group is not settled', 409);
  await ChitGroup.updateOne({ id: raw.id }, { $set: { settledAt: '', settledBy: '' } });
  res.locals.audit = { groupId: raw.id, name: raw.name };
  res.json({ id: raw.id, settledAt: '' });
};

// ---------------- Extra auctions: two or more auctions in one month, the rest of the payouts taken from the cash in hand

const drawRow = d => ({ id: d.id, groupId: d.groupId, auctionId: d.auctionId, month: d.month, winnerName: d.winnerName, amountPaise: d.amountPaise, date: d.date, note: d.note, status: d.status,
  reverseReason: d.reverseReason, reversedBy: d.reversedBy, reversedAt: d.reversedAt, createdBy: d.createdBy });

// GET /api/chit/extra-auctions: every group with two or more auctions in the same month: per month, what the members paid towards it, each auction (winner, payout, paid),
// what was taken from the cash in hand for it, and for the group what has been paid back since through the month(s) left with no winner.
exports.extraAuctions = async (req, res) => {
  const t = today(), { groups } = await reportGroups(t, { withCollected: true }), out = [];
  for (const { group: g, members, auctions, payments, payouts, draws } of groups) {
    const months = extraMonths(auctions);
    if (!Object.keys(months).length) continue;
    const l = groupLedger({ group: g, members: members.map(m => ({ ...m, inGroup: true })), auctions: auctions.filter(a => a.status === 'held'), payments, today: t });
    const back = cashInHand(g, l, auctions, draws, addDays(t, 1));   // as the Final report of tomorrow will read (a draw counts from the day after it was taken)
    const paid = id => payouts.filter(p => p.status === 'held' && p.auctionId === id).reduce((s, p) => s + p.amountPaise, 0);
    out.push({ groupId: g.id, groupName: g.name, groupNumber: g.number, months: Object.entries(months).map(([m, list]) => {
      const month = Number(m), collectedPaise = l.members.reduce((s, r) => s + Math.max(0, ((r.months.find(c => c.month === month) || {}).paidPaise) || 0), 0);
      const auc = list.sort((x, y) => x.date.localeCompare(y.date) || String(x.createdAt).localeCompare(String(y.createdAt))).map(a => ({ id: a.id, date: a.date, winnerName: a.winnerName, type: a.type, companyWin: !!a.companyWin,
        heldByCompany: !!a.heldByCompany, netPayablePaise: a.netPayablePaise, paidPaise: paid(a.id), draw: (draws.find(d => d.auctionId === a.id && d.status === 'held') && drawRow(draws.find(d => d.auctionId === a.id && d.status === 'held'))) || null }));
      const payable = auc.reduce((s, a) => s + a.netPayablePaise, 0);
      return { month, date: (l.months[month - 1] || {}).date || '', collectedPaise, payablePaise: payable, shortPaise: Math.max(0, payable - collectedPaise), auctions: auc };
    }).sort((x, y) => x.month - y.month),
      cashInHand: { takenPaise: back.takenPaise, repaidPaise: back.repaidPaise, outstandingPaise: back.outstandingPaise, recoveryMonths: back.recoveryMonths },
      reversed: draws.filter(d => d.status === 'reversed').map(drawRow) });
  }
  out.sort((x, y) => x.groupName.localeCompare(y.groupName, undefined, { numeric: true }));
  res.json({ today: t, groups: out });
};

// POST /api/chit/auctions/:id/cash-draw { amount, date?, note? }: how much of this auction's payout came from the cash in hand. Only for a month with two or more auctions;
// at most the auction's payout; one standing entry per auction (reverse it to enter it again).
exports.addCashDraw = async (req, res) => {
  const a = await ChitAuction.findOne({ id: String(req.params.id || '') }).lean();
  if (!a || a.status !== 'held') fail('No such auction', 404);
  const same = await ChitAuction.countDocuments({ groupId: a.groupId, month: a.month, status: 'held' });
  if (same < 2) fail('This month has only one auction: nothing is taken from the cash in hand', 409);
  const b = req.body || {}, amountPaise = toPaise(b.amount), date = String(b.date || '').trim() || today(), note = String(b.note || '').trim().slice(0, 200);
  if (!(amountPaise > 0)) fail('Enter the amount taken from the cash in hand');
  if (amountPaise > a.netPayablePaise) fail(`That is more than this winner's payout (${(a.netPayablePaise / 100).toFixed(2)})`);
  if (!isDate(date)) fail('The date is not a valid date');
  if (date > today()) fail('The date cannot be in the future');
  if (date < a.date) fail('The date cannot be before the auction');
  let row;
  try { row = await ChitCashDraw.create({ groupId: a.groupId, auctionId: a.id, month: a.month, winnerName: a.winnerName, amountPaise, date, note, createdBy: req.user.username }); }
  catch (e) { if (e.code === 11000) fail('The cash in hand is already entered for this auction. Reverse it to enter it again.', 409); throw e; }
  const g = await ChitGroup.findOne({ id: a.groupId }).select('name').lean();
  res.locals.audit = { entityId: row.id, next: { group: g ? g.name : '', month: a.month, winner: a.winnerName, amountPaise, date } };
  res.status(201).json(drawRow(row.toObject()));
};

// POST /api/chit/cash-draws/:id/reverse { reason }
exports.reverseCashDraw = async (req, res) => {
  const d = await ChitCashDraw.findOne({ id: String(req.params.id || '') }).lean();
  if (!d) fail('No such entry', 404);
  const reason = String((req.body || {}).reason || '').trim();
  if (reason.length < 5) fail('Give a reason of at least 5 characters');
  const done = await ChitCashDraw.findOneAndUpdate({ id: d.id, status: 'held' }, { $set: { status: 'reversed', reverseReason: reason.slice(0, 200), reversedBy: req.user.username, reversedAt: today() } }, { new: true }).lean();
  if (!done) fail('This entry is already reversed', 409);
  res.locals.audit = { entityId: d.id, previous: { status: 'held', amountPaise: d.amountPaise }, next: { status: 'reversed', month: d.month, winner: d.winnerName }, reason };
  res.json(drawRow(done));
};

exports.shape = shape;
