// Vegetables wholesale: what each party owes or is owed, always worked out from the records (never stored), so a cancelled invoice or a
// reversed payment simply stops counting and nothing is entered twice.
//   customer:  opening + invoices − money received − returns credited          (+ = they owe us)
//   vendor:    opening + Pattis' net payable − money paid − goods sent back     (+ = we owe them)
//   transport: opening + consignments' freight and other charges − money paid   (+ = we owe them)
'use strict';
const { VegParty, VegInvoice, VegPayment, VegReturn, VegPatti, VegTransport } = require('../models');
const V = require('./vegBook');

const sumBy = (rows, key, val) => { const m = new Map(); for (const r of rows) m.set(r[key], (m.get(r[key]) || 0) + val(r)); return m; };

async function balancesOf(parties) {
  const ids = parties.map(p => p.id);
  const [invoices, payments, returns, pattis, transports] = await Promise.all([
    VegInvoice.find({ customerId: { $in: ids }, status: 'posted' }).select('customerId totalPaise').lean(),
    VegPayment.find({ partyId: { $in: ids }, status: 'posted' }).select('partyId kind amountPaise').lean(),
    VegReturn.find({ partyId: { $in: ids }, status: 'posted' }).select('partyId kind amountPaise').lean(),
    VegPatti.find({ vendorId: { $in: ids }, status: 'confirmed' }).select('vendorId figures').lean(),
    VegTransport.find({ companyId: { $in: ids }, status: { $ne: 'cancelled' } }).select('companyId freightPaise otherPaise coolyPaise postagePaise cottonBoxPaise').lean()
  ]);
  const billed = sumBy(invoices, 'customerId', i => i.totalPaise);
  const paidIn = sumBy(payments.filter(p => p.kind === 'in'), 'partyId', p => p.amountPaise), paidOut = sumBy(payments.filter(p => p.kind === 'out'), 'partyId', p => p.amountPaise);
  const credited = sumBy(returns.filter(r => r.kind === 'customer'), 'partyId', r => r.amountPaise), debited = sumBy(returns.filter(r => r.kind === 'vendor'), 'partyId', r => r.amountPaise);
  const bought = sumBy(pattis, 'vendorId', p => (p.figures ? p.figures.netPayablePaise : 0)), freight = sumBy(transports, 'companyId', t => t.freightPaise + t.otherPaise + (t.coolyPaise || 0) + (t.postagePaise || 0) + (t.cottonBoxPaise || 0));
  const out = new Map();
  for (const p of parties) {
    const o = p.openingBalancePaise || 0, g = (m) => m.get(p.id) || 0;
    if (p.kind === 'customer') out.set(p.id, { openingPaise: o, billedPaise: g(billed), receivedPaise: g(paidIn), returnsPaise: g(credited), duePaise: o + g(billed) - g(paidIn) - g(credited) });
    else if (p.kind === 'supplier') out.set(p.id, { openingPaise: o, purchasedPaise: g(bought), paidPaise: g(paidOut), returnsPaise: g(debited), duePaise: o + g(bought) - g(paidOut) - g(debited) });
    else out.set(p.id, { openingPaise: o, chargesPaise: g(freight), paidPaise: g(paidOut), duePaise: o + g(freight) - g(paidOut) });
  }
  return out;
}
async function balanceOf(party) { return (await balancesOf([party])).get(party.id); }

// A party's statement, oldest first, with the running balance. Cancelled and reversed records are listed (marked) but do not count.
async function ledgerOf(p) {
  const rows = [{ date: '', type: 'opening', ref: 'Opening balance', id: '', debitPaise: Math.max(0, p.openingBalancePaise || 0), creditPaise: Math.max(0, -(p.openingBalancePaise || 0)), live: true, note: '' }];
  const add = r => rows.push(r);
  const pays = await VegPayment.find({ partyId: p.id }).lean();
  if (p.kind === 'customer') {
    for (const i of await VegInvoice.find({ customerId: p.id }).lean()) add({ date: i.date, at: i.createdAt, type: 'invoice', ref: i.invoiceNo, id: i.id, debitPaise: i.totalPaise, creditPaise: 0, live: i.status === 'posted', note: i.lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)} kg`).join(', ') });
    for (const r of await VegReturn.find({ partyId: p.id, kind: 'customer' }).lean()) add({ date: r.date, at: r.createdAt, type: 'return', ref: r.no, id: r.id, debitPaise: 0, creditPaise: r.amountPaise, live: r.status === 'posted', note: 'Returned: ' + r.lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)} kg`).join(', ') });
    for (const x of pays.filter(x => x.kind === 'in')) add({ date: x.date, at: x.createdAt, type: x.mode === 'deduction' ? 'deduction' : 'receipt', ref: x.no, id: x.id, debitPaise: 0, creditPaise: x.amountPaise, live: x.status === 'posted', note: [x.mode, x.reference, x.note].filter(Boolean).join(' · ') });
  } else if (p.kind === 'supplier') {
    for (const t of await VegPatti.find({ vendorId: p.id, status: { $ne: 'draft' } }).lean()) add({ date: t.date, at: t.createdAt, type: 'patti', ref: t.pattiNo, id: t.id, debitPaise: t.figures ? t.figures.netPayablePaise : 0, creditPaise: 0, live: t.status === 'confirmed', note: t.lines.map(l => `${l.itemName} ${V.qtyText(l.receivedMilli - l.rejectedMilli)} kg @ ${l.ratePaise / 100}`).join(', ') });
    for (const r of await VegReturn.find({ partyId: p.id, kind: 'vendor' }).lean()) add({ date: r.date, at: r.createdAt, type: 'return', ref: r.no, id: r.id, debitPaise: 0, creditPaise: r.amountPaise, live: r.status === 'posted', note: 'Sent back: ' + r.lines.map(l => `${l.itemName} ${V.qtyText(l.qtyMilli)} kg`).join(', ') });
    for (const x of pays.filter(x => x.kind === 'out')) add({ date: x.date, at: x.createdAt, type: 'payment', ref: x.no, id: x.id, debitPaise: 0, creditPaise: x.amountPaise, live: x.status === 'posted', note: [x.mode, x.reference, x.note].filter(Boolean).join(' · ') });
  } else {
    for (const t of await VegTransport.find({ companyId: p.id }).lean()) add({ date: t.arrivalDate || t.dispatchDate || String(t.createdAt).slice(0, 10), at: t.createdAt, type: 'consignment', ref: t.no, id: t.id, debitPaise: t.freightPaise + t.otherPaise + (t.coolyPaise || 0) + (t.postagePaise || 0) + (t.cottonBoxPaise || 0), creditPaise: 0, live: t.status !== 'cancelled', note: [t.lrNo && 'LR ' + t.lrNo, t.vehicleNo].filter(Boolean).join(' · ') });
    for (const x of pays.filter(x => x.kind === 'out')) add({ date: x.date, at: x.createdAt, type: 'payment', ref: x.no, id: x.id, debitPaise: 0, creditPaise: x.amountPaise, live: x.status === 'posted', note: [x.mode, x.reference, x.note].filter(Boolean).join(' · ') });
  }
  const [open, ...rest] = rows;
  rest.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : new Date(a.at || 0) - new Date(b.at || 0)));
  let bal = 0;
  const out = [open, ...rest].map(({ at, ...r }) => { if (r.live) bal += r.debitPaise - r.creditPaise; return { ...r, balancePaise: bal }; });
  // A bill paid when it was made (its receipt "With INV-…" is the next line) shows the balance after that payment, so a cash sale never looks pending between the two lines.
  for (let k = 0; k + 1 < out.length; k++) {
    const i = out[k], r = out[k + 1];
    if (i.type === 'invoice' && i.live && r.type === 'receipt' && r.live && i.ref && String(r.note || '').includes('With ' + i.ref)) i.balancePaise = r.balancePaise;
  }
  return out;
}

// A vendor's advance still to be collected: advances paid to them (posted) less what confirmed Pattis collected. Payments saved as an advance
// before the advance flag existed (out, to the vendor, linked to nothing, note "Advance") count too.
async function advanceOutstanding(vendorId, { raw = false } = {}) {   // raw: not floored at zero (to catch two Pattis collecting it at once)
  const [pays, pattis] = await Promise.all([
    VegPayment.find({ partyId: vendorId, kind: 'out', status: 'posted', $or: [{ advance: true }, { note: 'Advance', pattiId: { $in: ['', null] }, transportId: { $in: ['', null] } }] }).select('amountPaise').lean(),
    VegPatti.find({ vendorId, status: 'confirmed', advancePaise: { $gt: 0 } }).select('advancePaise').lean()]);
  const left = pays.reduce((s, p) => s + p.amountPaise, 0) - pattis.reduce((s, p) => s + p.advancePaise, 0);
  return raw ? left : Math.max(0, left);
}
// A farmer's advance as it stood for one confirmed Patti (for its print): before it (advances given until the Patti, less what earlier Pattis
// collected), taken on it, and still pending after it. null when the farmer never had an advance. An advance is "until the Patti" when it was
// entered before the Patti was saved or is dated on or before the Patti date (an advance entered later for an earlier day). The farmer's newest
// Patti counts every advance, so its print always shows what is pending now (an advance given after the Patti, before its next one).
const ADVANCE_PAY = { kind: 'out', status: 'posted', $or: [{ advance: true }, { note: 'Advance', pattiId: { $in: ['', null] }, transportId: { $in: ['', null] } }] };
async function advanceAtPatti(p) {
  if (!p || p.status !== 'confirmed' || !p.createdAt) return null;
  const newest = !(await VegPatti.exists({ vendorId: p.vendorId, status: 'confirmed', createdAt: { $gt: p.createdAt }, id: { $ne: p.id } }));
  const until = newest ? {} : { $and: [{ $or: [{ createdAt: { $lte: p.createdAt } }, { date: { $lte: p.date } }] }] };
  const [pays, pattis] = await Promise.all([
    VegPayment.find({ partyId: p.vendorId, ...ADVANCE_PAY, ...until }).select('amountPaise').lean(),
    VegPatti.find({ vendorId: p.vendorId, status: 'confirmed', advancePaise: { $gt: 0 }, createdAt: { $lt: p.createdAt }, id: { $ne: p.id } }).select('advancePaise').lean()]);
  const given = pays.reduce((s, x) => s + x.amountPaise, 0), taken = p.advancePaise || 0;
  if (!given && !taken) return null;
  const before = Math.max(0, given - pattis.reduce((s, x) => s + x.advancePaise, 0));
  return { beforePaise: before, takenPaise: taken, afterPaise: Math.max(0, before - taken) };
}
// A confirmed Patti's settlement: net payable less the advance collected less what was paid against it, and its status.
function pattiSettlement(p, payments) {
  const net = p.figures ? p.figures.netPayablePaise : 0, advance = p.advancePaise || 0, paid = payments.filter(x => x.status === 'posted' && x.pattiId === p.id).reduce((s, x) => s + x.amountPaise, 0);
  const balance = p.status === 'confirmed' ? net - advance - paid : 0;
  return { advancePaise: advance, paidPaise: paid, balancePaise: balance, payStatus: p.status !== 'confirmed' ? '' : balance <= 0 ? 'paid' : paid > 0 || advance > 0 ? 'partial' : 'pending' };
}

async function partiesWithBalances(filter) {
  const parties = await VegParty.find(filter).sort({ name: 1, _id: 1 }).lean();
  const b = await balancesOf(parties);
  return parties.map(p => ({ ...p, ...b.get(p.id) }));
}

module.exports = { balancesOf, balanceOf, ledgerOf, partiesWithBalances, advanceOutstanding, advanceAtPatti, pattiSettlement };
