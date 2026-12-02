// Company auctions: reading and saving (the sums are in ./chitCompany.js). An entry is saved only after every auction it touches is locked for a moment, so two people
// saving at once can never allocate the same balance twice; a repeated submission (same requestKey) returns the first save instead of saving again.
'use strict';
const { ChitAuction, ChitCompanyEntry, ChitGroup } = require('../models');
const C = require('./chitCompany');
const { nextNo } = require('./financeStore');
const { today } = require('../utils/dates');
const { fail } = require('../utils/http');

const LOCK_MS = 15000;
const entryRow = ({ _id, __v, createdAt, updatedAt, tenantId, requestKey, ...e }) => e;

// The company auctions with their group's name, number and dates. An auction the company took and kept (heldByCompany: its payout is not lent out) is not one.
async function companyAuctions(filter = {}) {
  const list = await ChitAuction.find({ companyWin: true, heldByCompany: { $ne: true }, ...filter }).sort({ date: 1, createdAt: 1 }).lean();
  const groups = await ChitGroup.find({ id: { $in: [...new Set(list.map(a => a.groupId))] } }).select('id name number endDate valuePaise').lean();
  const g = Object.fromEntries(groups.map(x => [x.id, x]));
  return list.map(a => ({ ...a, groupName: (g[a.groupId] || {}).name || '', groupNumber: (g[a.groupId] || {}).number || '', groupEndDate: (g[a.groupId] || {}).endDate || '', valuePaise: (g[a.groupId] || {}).valuePaise || 0 }));
}

// Where each of these auctions stands on `asOf`, from every entry that stands.
async function statesFor(auctions, asOf) {
  const ids = auctions.map(a => a.id);
  const entries = await ChitCompanyEntry.find({ 'allocations.auctionId': { $in: ids }, status: 'held' }).lean();
  return Object.fromEntries(auctions.map(a => [a.id, C.auctionState(a, entries.flatMap(e => e.allocations.filter(x => x.auctionId === a.id).map(x => ({ ...x, kind: e.kind, date: e.date }))), asOf)]));
}

async function lock(ids) {
  const got = [], until = () => new Date(Date.now() + LOCK_MS);
  for (const id of [...ids].sort()) {
    const ok = await ChitAuction.findOneAndUpdate({ id, companyWin: true, $or: [{ 'company.lockUntil': null }, { 'company.lockUntil': { $lt: new Date() } }] }, { $set: { 'company.lockUntil': until() } }).lean();
    if (!ok) {
      await unlock(got);
      if (!(await ChitAuction.exists({ id, companyWin: true }))) fail('No such company auction', 404);
      fail('Another entry for this company auction is being saved. Try again in a moment.', 409);
    }
    got.push(id);
  }
  return got;
}
const unlock = ids => (ids.length ? ChitAuction.updateMany({ id: { $in: ids } }, { $set: { 'company.lockUntil': null } }) : null);

// Checks an entry (already read by C.readEntry) against the auctions it touches. Returns { auctions, states (before), after (states after it) }.
async function check(v) {
  const ids = v.allocations.map(x => x.auctionId);
  const list = await companyAuctions({ id: { $in: ids } }), byId = Object.fromEntries(list.map(a => [a.id, a]));
  const asOf = v.date > today() ? v.date : today();
  const states = await statesFor(list, v.date < asOf ? v.date : asOf);
  const problems = C.entryProblems(v, byId, states);
  if (problems.length) fail(problems[0]);
  const after = Object.fromEntries(v.allocations.map(x => { const s = states[x.auctionId];
    return [x.auctionId, v.kind === 'disbursement' ? s.outstandingPaise + x.principalPaise : s.outstandingPaise - x.principalPaise - x.otherDeductionPaise]; }));
  return { byId, states, after };
}

// Saves one entry. The same requestKey twice saves once (the first entry is returned).
async function saveEntry(v, by) {
  if (v.requestKey) { const again = await ChitCompanyEntry.findOne({ requestKey: v.requestKey }).lean(); if (again) return { ...entryRow(again), repeated: true }; }
  const held = await lock(v.allocations.map(x => x.auctionId));
  try {
    const { byId, after } = await check(v);
    const doc = { ...v, ref: await nextNo('chitCompanyEntrySeq', 'CE'), createdBy: by,
      allocations: v.allocations.map(x => ({ ...x, groupId: byId[x.auctionId].groupId, auctionRef: byId[x.auctionId].company.ref, balancePaise: after[x.auctionId] })) };
    if (!doc.requestKey) delete doc.requestKey;
    try { return entryRow((await ChitCompanyEntry.create(doc)).toObject()); }
    catch (e) { if (e.code === 11000 && v.requestKey) return { ...entryRow(await ChitCompanyEntry.findOne({ requestKey: v.requestKey }).lean()), repeated: true }; throw e; }
  } finally { await unlock(held); }
}

// What an entry would do, without saving it: the lines checked and each auction's balance before and after.
async function previewEntry(v) {
  const { byId, states, after } = await check(v);
  return { ...v, allocations: v.allocations.map(x => ({ ...x, auctionRef: byId[x.auctionId].company.ref, groupName: byId[x.auctionId].groupName,
    outstandingBeforePaise: states[x.auctionId].outstandingPaise, interestDueBeforePaise: states[x.auctionId].interestDuePaise, outstandingAfterPaise: after[x.auctionId] })) };
}

// Reverses an entry, with a reason. A disbursement whose principal has since been recovered or written off cannot be reversed until those recoveries are.
async function reverseEntry(id, reason, by) {
  const e = await ChitCompanyEntry.findOne({ id: String(id || '') }).lean();
  if (!e) fail('No such entry', 404);
  if (e.status !== 'held') fail('This entry is already reversed', 409);
  if (String(reason || '').trim().length < 5) fail('Give a reason of at least 5 characters');
  const held = await lock(e.allocations.map(x => x.auctionId));
  try {
    if (e.kind === 'disbursement') {
      const list = await companyAuctions({ id: { $in: e.allocations.map(x => x.auctionId) } }), states = await statesFor(list, today());
      for (const x of e.allocations) if (states[x.auctionId].outstandingPaise < x.principalPaise) fail(`Money has been recovered against ${x.auctionRef} since; reverse those recoveries first`);
    }
    const done = await ChitCompanyEntry.findOneAndUpdate({ id: e.id, status: 'held' }, { $set: { status: 'reversed', reverseReason: String(reason).trim().slice(0, 200), reversedBy: by, reversedAt: today() } }, { new: true }).lean();
    if (!done) fail('This entry is already reversed', 409);
    return entryRow(done);
  } finally { await unlock(held); }
}

// Everything the company screens show (C.companyReport), with the filters given.
async function report(filters = {}) {
  const auctions = await companyAuctions();
  const entries = await ChitCompanyEntry.find({ 'allocations.auctionId': { $in: auctions.map(a => a.id) } }).lean();
  return C.companyReport({ auctions, entries: entries.map(entryRow), asOf: today(), filters });
}

module.exports = { companyAuctions, statesFor, saveEntry, previewEntry, reverseEntry, report, entryRow };
