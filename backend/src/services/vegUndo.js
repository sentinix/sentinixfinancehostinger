// Vegetables: deleting a wrong record together with what was made from it, in the right order, by an approver.
//   A Patti: the money paid to the farmer on it is reversed, then it is cancelled (its sales and stock are freed).
//   A bill: only the bill is cancelled (its stock goes back, money received on it is reversed, its arrival goes back to Billing). A Patti paying for its
//   sales stays: the arrival line's next bill goes into that Patti again. A bill not made from an arrival whose sales are in a Patti waits for that Patti.
//   An arrival: the Pattis and bills made from it go first (as above), then the arrival is deleted.
// Nothing is removed from the database: each is kept, marked cancelled / reversed / discarded, with the reason, and the audit log lists all of it.
// Each step uses the record's own cancel, so its own checks still apply (a return posted against a bill, a closed day…); what stops a step is reported.
'use strict';
const { VegArrival, VegBatch, VegDaySale, VegInvoice, VegPatti, VegPayment } = require('../models');
const { today } = require('../utils/dates');
const { fail } = require('../utils/http');

const uniq = xs => [...new Set(xs.filter(Boolean))];

// The confirmed Pattis that pay for any of these bills' sales (a farmer's Patti, or Patti rate fixing).
async function pattisOfInvoices(invoiceIds) {
  if (!invoiceIds.length) return [];
  const invs = await VegInvoice.find({ id: { $in: invoiceIds } }).select('lines.parts.pattiId').lean();
  const fromParts = invs.flatMap(i => i.lines.flatMap(l => l.parts.map(p => p.pattiId))).filter(x => x && !x.startsWith('claim'));
  const fromDay = (await VegDaySale.find({ invoiceId: { $in: invoiceIds }, pattiId: { $ne: '' } }).select('pattiId').lean()).map(d => d.pattiId);
  const fromRefs = (await VegPatti.find({ 'saleRefs.invoiceId': { $in: invoiceIds }, status: 'confirmed' }).select('id').lean()).map(p => p.id);
  return VegPatti.find({ id: { $in: uniq([...fromParts, ...fromDay, ...fromRefs]) }, status: 'confirmed' }).lean();
}

// The posted bills made from an arrival: billed from Billing, sold on a Retail bill, or sold out of its stock.
async function invoicesOfArrival(a) {
  const batchIds = (await VegBatch.find({ arrivalId: a.id }).select('id').lean()).map(b => b.id);
  const fromDay = (await VegDaySale.find({ arrivalId: a.id, status: 'open', invoiceId: { $ne: '' } }).select('invoiceId').lean()).map(d => d.invoiceId).filter(x => !x.startsWith('claim'));
  return VegInvoice.find({ status: 'posted', $or: [{ 'arrivalLines.arrivalId': a.id }, { id: { $in: fromDay } }, ...(batchIds.length ? [{ 'lines.parts.batchId': { $in: batchIds } }] : [])] }).sort({ date: 1, _id: 1 }).lean();
}
// The confirmed Pattis that bought this arrival's unsold stock.
// and those kept for a line whose bill was deleted (to be billed again into them).
async function stockPattisOfArrival(a) {
  const batchIds = (await VegBatch.find({ arrivalId: a.id }).select('id').lean()).map(b => b.id), kept = uniq((a.lines || []).map(l => l.paidPattiId));
  const or = [...(batchIds.length ? [{ 'stockRefs.fromBatchId': { $in: batchIds } }] : []), ...(kept.length ? [{ id: { $in: kept } }] : [])];
  return or.length ? VegPatti.find({ status: 'confirmed', $or: or }).lean() : [];
}

const paidOn = async (key, ids) => (ids.length ? (await VegPayment.find({ [key]: { $in: ids }, status: 'posted' }).select('amountPaise').lean()).reduce((s, p) => s + p.amountPaise, 0) : 0);

// What deleting would take with it, for the screen to show before the approver confirms.
async function planFor(kind, rec) {
  let invoices = [], pattis = [];
  if (kind === 'arrival') { invoices = await invoicesOfArrival(rec); pattis = [...await pattisOfInvoices(invoices.map(i => i.id)), ...await stockPattisOfArrival(rec)]; }
  if (kind === 'invoice') invoices = [rec];   // its Pattis stay
  if (kind === 'patti') pattis = [rec];
  pattis = [...new Map(pattis.map(p => [p.id, p])).values()];
  const inv = await Promise.all(invoices.map(async i => ({ id: i.id, invoiceNo: i.invoiceNo, date: i.date, customerId: i.customerId, totalPaise: i.totalPaise, receivedPaise: await paidOn('invoiceId', [i.id]),
    otherArrivals: uniq((i.arrivalLines || []).map(r => r.arrivalId)).filter(x => kind !== 'arrival' || x !== rec.id).length })));
  const pt = await Promise.all(pattis.map(async p => ({ id: p.id, pattiNo: p.pattiNo, date: p.date, vendorId: p.vendorId, netPayablePaise: (p.figures || {}).netPayablePaise || 0, paidPaise: await paidOn('pattiId', [p.id]) })));
  return { invoices: inv, pattis: pt };
}

// Cancels a Patti on purpose (an approver): its payments reversed first. Uses the Patti's own cancel.
async function undoPatti(req, p, reason) {
  const by = req.user.username, why = 'Patti ' + p.pattiNo + ' deleted: ' + reason;
  const reversed = await VegPayment.find({ pattiId: p.id, status: 'posted' }).lean();
  await VegPayment.updateMany({ pattiId: p.id, status: 'posted' }, { $set: { status: 'reversed', reversedDate: today(), reverseReason: why.slice(0, 200), reversedBy: by } });
  try {
    const stub = { locals: {}, status() { return this; }, json() {} };
    await require('../controllers/vegPurchaseController').cancelPatti({ ...req, params: { id: p.id }, body: { reason } }, stub);
  } catch (e) {   // the Patti could not be cancelled: its payments stand again
    if (reversed.length) await VegPayment.updateMany({ id: { $in: reversed.map(x => x.id) }, status: 'reversed', reverseReason: why.slice(0, 200) }, { $set: { status: 'posted', reversedDate: '', reverseReason: '', reversedBy: '' } });
    throw e;
  }
  return { pattiNo: p.pattiNo, paymentsReversed: reversed.length };
}

// An arrival closed by itself when it was all sold and paid in a Patti is open again once its bill or Patti is deleted (to be billed again, or deleted).
const reopen = ids => (ids.length ? VegArrival.updateMany({ id: { $in: ids }, status: 'closed', entryStatus: { $in: ['approved', 'billed'] } }, { $set: { status: 'open', closeReason: '', closedBy: '', closedAt: '' } }) : null);

// Deletes a bill (an approver): only the bill (its stock back, money received reversed); a Patti paying for its sales stays. With withPattis
// (deleting its arrival) the Pattis paying for its sales go first.
async function undoInvoice(req, i, reason, done = { pattis: [], invoices: [] }, withPattis = false) {
  await require('./pastDate').assertBillDay(req.user, i.date);   // a bill is deleted, like changed, on its own day and the next only (the Super Admin / the head of Vegetables, or a past-date approval, after that)
  if (withPattis) for (const p of await pattisOfInvoices([i.id])) if (!done.pattis.some(x => x.pattiNo === p.pattiNo)) done.pattis.push(await undoPatti(req, p, reason));
  const fresh = await VegInvoice.findOne({ id: i.id }).lean();
  if (fresh && fresh.status === 'posted') {
    await reopen(uniq((fresh.arrivalLines || []).map(r => r.arrivalId)));
    await require('../controllers/vegSalesController').cancelCore(req, fresh, reason); done.invoices.push(fresh.invoiceNo);
  }
  return done;
}

// Deletes an arrival (an approver) with everything made from it: its Pattis, its bills, then the arrival itself.
async function undoArrival(req, a, reason, opts = {}) {
  const done = { pattis: [], invoices: [], arrival: a.no };
  try {
    // Bills first: a bill may have taken stock a Patti bought ("Patti now, bill later"), which goes back before that Patti can be cancelled.
    for (const i of await invoicesOfArrival(a)) await undoInvoice(req, i, reason, done, true);
    for (const p of await stockPattisOfArrival(await VegArrival.findOne({ id: a.id }).lean() || a)) if (!done.pattis.some(x => x.pattiNo === p.pattiNo)) done.pattis.push(await undoPatti(req, p, reason));
    await reopen([a.id]);
    await require('../controllers/vegArrivalEntryController').deleteCore(req, a.id, reason, { keepStock: !!opts.keepStock });
  } catch (e) {
    const so = [...done.pattis.map(p => p.pattiNo), ...done.invoices];
    if (so.length) e.message = `${e.message} (Already deleted: ${so.join(', ')}.)`;
    throw e;
  }
  return done;
}

const mustApprove = req => { const { has } = require('./vegInput'); if (!has(req, 'vegapprove')) fail('Only the Super Admin or the Vegetables admin can delete this', 403); };

module.exports = { planFor, undoPatti, undoInvoice, undoArrival, pattisOfInvoices, invoicesOfArrival, stockPattisOfArrival, mustApprove };
