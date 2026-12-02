// Vegetables wholesale: the figures, worked out from the records only. Nothing in here reads or writes the database, so every rule here is
// tested on its own (test/veg-book.test.js).
//
// Quantities are integer thousandths of a kilogram (12.5 kg = 12500 "milli"); money is integer paise. A product of the two is rounded once,
// half up, to the paise on BigInt, so a Patti or an invoice always adds up to the sum of its lines. Nothing here uses floating point on money.
'use strict';
const { roundDiv, allocateProportional } = require('./money');

class QtyError extends Error { constructor(message) { super(message); this.name = 'QtyError'; } }
const MAX_MILLI = 1e12; // a billion kg: far more than any lot, small enough to stay exact

// "1,200", "12.5", 12.125 -> thousandths. At most three decimal places; anything else is refused, never rounded.
function toMilli(v) {
  const m = /^(\d+)(?:\.(\d{1,3}))?$/.exec(String(v ?? '').trim().replace(/,/g, ''));
  if (!m) throw new QtyError('Quantity must be a number with at most 3 decimal places');
  const milli = Number(m[1]) * 1000 + Number((m[2] || '').padEnd(3, '0'));
  if (!Number.isSafeInteger(milli) || milli > MAX_MILLI) throw new QtyError('Quantity is too large');
  return milli;
}
// 1500 -> "1.5", 1000 -> "1", 1234 -> "1.234".
const qtyText = milli => {
  const neg = milli < 0, a = Math.abs(milli), w = Math.floor(a / 1000), f = a % 1000;
  return (neg ? '-' : '') + (f ? `${w}.${String(f).padStart(3, '0').replace(/0+$/, '')}` : String(w));
};

// qty × rate per kg, to the paise.
const lineAmount = (qtyMilli, ratePaise) => roundDiv(BigInt(qtyMilli) * BigInt(ratePaise), 1000n, 'half_up');
// The part `partMilli` of `wholePaise` that belongs to `ofMilli`: the cost of some kilograms out of a batch.
const share = (wholePaise, partMilli, ofMilli) => (ofMilli ? roundDiv(BigInt(wholePaise) * BigInt(partMilli), BigInt(ofMilli), 'half_up') : 0);
// A batch's cost per kg, and the cost of some of it.
const unitCost = b => share(b.costPaise || 0, 1000, b.inMilli || 0);
const valueOf = (b, milli) => share(b.costPaise || 0, milli, b.inMilli || 0);

// ---- Purchase Patti
//
// Each line: what the vendor billed (billedMilli; blank = what was received), what was received on the scale, and what failed inspection
// (rejectedMilli). Shortage = billed − received; accepted = received − rejected. The vendor is paid on the accepted quantity (or on the
// received quantity, when the business settles that way: amountOn), at the rate agreed for this Patti only.
//
// Charges, each of one kind:
//   our_expense     we pay it and bear it (unloading, our share of freight): adds to what the stock cost us;
//   vendor_expense  we pay it on the vendor's account (freight, coolie charged to the farmer): taken off what the vendor is paid;
//   commission      our commission on the vendor's goods: taken off what the vendor is paid, and off what the stock cost us.
// Net payable to the vendor = goods − commission − vendor expenses. Landed cost of the stock = goods − commission + our expenses.
// The landed cost is shared over the lines in proportion to their amounts (so a costly vegetable carries more of the freight); each line's
// cost belongs to its accepted quantity.
const CHARGE_TYPES = ['our_expense', 'vendor_expense', 'commission'];
function pattiFigures({ lines = [], charges = [] }, { amountOn = 'accepted' } = {}) {
  const out = lines.map(l => {
    const received = l.receivedMilli || 0, rejected = l.rejectedMilli || 0, billed = l.billedMilli || received;
    const accepted = received - rejected, payable = amountOn === 'received' ? received : accepted;
    return { ...l, billedMilli: billed, shortageMilli: Math.max(0, billed - received), acceptedMilli: accepted, payableMilli: payable, amountPaise: lineAmount(Math.max(0, payable), l.ratePaise || 0) };
  });
  const of = t => charges.filter(c => c.type === t).reduce((s, c) => s + c.amountPaise, 0);
  const goods = out.reduce((s, l) => s + l.amountPaise, 0), commission = of('commission'), vendorExp = of('vendor_expense'), ourExp = of('our_expense');
  const landed = goods - commission + ourExp;
  let weights = out.map(l => l.amountPaise);
  if (!weights.some(w => w > 0)) weights = out.map(l => Math.max(0, l.acceptedMilli));
  const costs = landed > 0 && weights.some(w => w > 0) ? allocateProportional(landed, weights) : out.map(() => 0);
  out.forEach((l, i) => { l.costPaise = costs[i]; });
  const t = k => out.reduce((s, l) => s + l[k], 0);
  // The Patti amount is a whole number of rupees (the paise are rounded off, half up): roundOffPaise is what was added or taken off to get there.
  const rawNet = goods - commission - vendorExp, net = rawNet > 0 ? Math.floor((rawNet + 50) / 100) * 100 : rawNet;
  return {
    lines: out, goodsPaise: goods, commissionPaise: commission, vendorExpensePaise: vendorExp, ourExpensePaise: ourExp,
    chargesPaise: commission + vendorExp + ourExp, netPayablePaise: net, roundOffPaise: net - rawNet, landedCostPaise: landed,
    billedMilli: t('billedMilli'), receivedMilli: t('receivedMilli'), shortageMilli: t('shortageMilli'), rejectedMilli: out.reduce((s, l) => s + (l.rejectedMilli || 0), 0), acceptedMilli: t('acceptedMilli')
  };
}
// What is wrong with a Patti's lines and charges, for the person entering it; [] when it can be saved.
function pattiProblems({ lines = [], charges = [] }, figures) {
  const errors = [];
  if (!lines.length) errors.push('Add at least one vegetable');
  lines.forEach((l, i) => {
    const n = `Line ${i + 1}`;
    if (!l.itemId) errors.push(`${n}: choose the vegetable`);
    if (!(l.receivedMilli > 0) && !(l.splitMilli > 0)) errors.push(`${n}: enter the weight received`);   // a line all given to split Pattis keeps 0 kg
    if ((l.rejectedMilli || 0) > (l.receivedMilli || 0)) errors.push(`${n}: rejected is more than received`);
    if (l.billedMilli && l.billedMilli < l.receivedMilli) errors.push(`${n}: received is more than the vendor's weight; correct the vendor's weight`);
  });
  charges.forEach((c, i) => { if (!CHARGE_TYPES.includes(c.type)) errors.push(`Charge ${i + 1}: choose who bears it`); });
  if (figures && figures.netPayablePaise < 0) errors.push('The charges taken off are more than the goods are worth');
  return errors;
}

// ---- Selling invoice
//
// Each line: qty × the rate for this customer today, less a line discount. Subtotal = the lines. An invoice discount comes off the subtotal;
// tax (when switched on in settings) is worked on what is left; charges billed to the customer (coolie, delivery) are added untaxed. With
// round-off on, the total is rounded half up to the rupee and the difference is shown as its own line. Each line's revenue (its share of the
// invoice discount taken off, no tax or charges) is what the margin reports read.
function invoiceFigures({ lines = [], discountPaise = 0, charges = [] }, { taxBp = 0, roundOff = false } = {}) {
  const out = lines.map(l => { const gross = lineAmount(l.qtyMilli, l.ratePaise); return { ...l, grossPaise: gross, netPaise: gross - (l.discountPaise || 0) }; });
  const subtotal = out.reduce((s, l) => s + l.netPaise, 0), taxable = subtotal - discountPaise;
  const tax = taxBp > 0 && taxable > 0 ? roundDiv(BigInt(taxable) * BigInt(taxBp), 10000n, 'half_up') : 0;
  const chargesTotal = charges.reduce((s, c) => s + c.amountPaise, 0);
  const before = taxable + tax + chargesTotal, total = roundOff ? roundDiv(BigInt(before), 100n, 'half_up') * 100 : before;
  const share = discountPaise > 0 && subtotal > 0 ? allocateProportional(discountPaise, out.map(l => Math.max(0, l.netPaise))) : out.map(() => 0);
  out.forEach((l, i) => { l.revenuePaise = l.netPaise - share[i]; });
  return { lines: out, subtotalPaise: subtotal, discountPaise, taxablePaise: taxable, taxBp, taxPaise: tax, chargesPaise: chargesTotal, roundOffPaise: total - before, totalPaise: total };
}
function invoiceProblems({ lines = [], discountPaise = 0 }, figures) {
  const errors = [];
  if (!lines.length) errors.push('Add at least one vegetable');
  figures.lines.forEach((l, i) => {
    if (!(l.qtyMilli > 0)) errors.push(`Line ${i + 1}: enter the quantity`);
    if ((l.discountPaise || 0) > l.grossPaise) errors.push(`Line ${i + 1}: the discount is more than the line`);
  });
  if (discountPaise > figures.subtotalPaise) errors.push('The discount is more than the invoice');
  return errors;
}

// ---- Stock

// First in, first out: the oldest batches first (by date, then batch number). Returns the parts and how much could not be found.
function fifoPlan(batches, wantMilli) {
  const parts = [];
  let left = wantMilli;
  const sorted = [...batches].filter(b => b.availableMilli > 0).sort((a, b) => (a.date === b.date ? (a.seq || 0) - (b.seq || 0) : a.date < b.date ? -1 : 1));
  for (const b of sorted) {
    if (left <= 0) break;
    const take = Math.min(left, b.availableMilli);
    parts.push({ batchId: b.id, qtyMilli: take });
    left -= take;
  }
  return { parts, shortMilli: Math.max(0, left) };
}

// Available stock of one batch from its movements: opening + accepted purchases + accepted saleable returns + transfers in − sales −
// vendor returns − wastage − transfers out (every movement is signed). Reversed movements are themselves movements, so nothing is skipped.
const MOVE_TYPES = ['opening', 'purchase', 'return_in', 'transfer_in', 'adjust_in', 'dispatch', 'sale', 'vendor_return', 'wastage', 'transfer_out', 'adjust_out', 'reversal'];
const stockOf = moves => moves.reduce((s, m) => s + m.qtyMilli, 0);

// ---- Trays: reusable assets, kept apart from vegetables. Every entry moves our physical stock and/or one party's balance (trays they hold
// of ours: + for a customer who took trays, + for a vendor whose trays we hold). Balances are always the sum of the ledger, never stored.
const TRAY_TYPES = {
  opening: { label: 'Opening stock', physical: +1, party: 0 },
  party_opening: { label: 'Opening balance with a party', physical: 0, party: +1 },
  purchased: { label: 'Trays bought', physical: +1, party: 0 },
  from_vendor: { label: 'Received from vendor / transport', physical: +1, party: +1 },
  to_vendor: { label: 'Sent back to vendor', physical: -1, party: -1 },
  to_customer: { label: 'Issued to customer', physical: -1, party: +1 },
  from_customer: { label: 'Returned by customer', physical: +1, party: -1 },
  transfer_out: { label: 'Transferred to another customer', physical: 0, party: -1 },
  transfer_in: { label: 'Transferred from another customer', physical: 0, party: +1 },
  count_in: { label: 'Office count corrected: more trays than the book', physical: +1, party: 0 },
  count_out: { label: 'Office count corrected: fewer trays than the book', physical: -1, party: 0 },
  damaged: { label: 'Damaged', physical: -1, party: 0 },
  missing: { label: 'Missing', physical: -1, party: 0 },
  written_off: { label: 'Written off (a party\'s trays)', physical: 0, party: -1 }
};
function trayTotals(entries) {
  const live = entries.filter(e => e.status !== 'reversed'), byParty = {};
  let physical = 0;
  for (const e of live) {
    physical += e.physicalDelta;
    if (e.partyId && e.partyDelta) byParty[e.partyId] = (byParty[e.partyId] || 0) + e.partyDelta;
  }
  return { physical, byParty };
}

// Money in by mode, for the day book and dashboard.
function byMode(payments) {
  const t = { cash: 0, upi: 0, bank: 0, other: 0, deduction: 0, total: 0 };   // total: money only (a deduction is no money)
  for (const p of payments) if (p.status === 'posted') { t[p.mode] = (t[p.mode] || 0) + p.amountPaise; if (p.mode !== 'deduction') t.total += p.amountPaise; }
  return t;
}

module.exports = { QtyError, toMilli, qtyText, lineAmount, share, unitCost, valueOf, CHARGE_TYPES, pattiFigures, pattiProblems, invoiceFigures, invoiceProblems,
  fifoPlan, MOVE_TYPES, stockOf, TRAY_TYPES, trayTotals, byMode };
