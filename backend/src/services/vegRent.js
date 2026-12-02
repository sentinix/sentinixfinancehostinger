// Vegetables wholesale: a load's vehicle rent as part of the farmers' freight on their Pattis.
// The rent of a load (kept on the load that carries it: a load's own rent, or the one rent of loads of the same trip) is shared among the farmers of the loads it covers,
// in proportion to their boxes and bags (equally when none are counted). Each day's rent goes into that day's Patti: the Patti made for a day takes the farmer's share of the rent
// of the loads of that date, once; a Patti cancelled gives it back.
const { VegLoadInvoice } = require('../models');
const normV = v => String(v || '').trim().toUpperCase().replace(/\s+/g, ' ');
const sameTrip = (a, b) => !!(a.loadNo && normV(a.vehicle)) && a.date === b.date && a.loadNo === b.loadNo && normV(a.vehicle) === normV(b.vehicle);

// Each farmer's share (paise) of one rent R over the lines of the loads it covers: by boxes + bags, the remainder to the biggest share.
function splitRent(rent, lines) {
  const w = new Map();
  for (const l of lines) w.set(l.vendorId, (w.get(l.vendorId) || 0) + Math.max(0, (l.boxes || 0) + (l.bags || 0)));
  let total = [...w.values()].reduce((s, v) => s + v, 0);
  if (!(total > 0)) { for (const l of lines) w.set(l.vendorId, 0); for (const l of lines) w.set(l.vendorId, w.get(l.vendorId) + 1); total = [...w.values()].reduce((s, v) => s + v, 0); }
  const out = new Map(); let given = 0, top = null;
  for (const [id, x] of w) { const s = Math.floor(rent * x / total); out.set(id, s); given += s; if (top == null || x > w.get(top)) top = id; }
  if (top != null) out.set(top, out.get(top) + (rent - given));
  return out;
}

// What the farmer is still to bear of the rents of the loads they sent: [{ loadId, no, date, vehicle, amountPaise }], not yet taken in a Patti. on: only the loads of that date.
async function sharesOf(vendorId, on = '') {
  const carriers = await VegLoadInvoice.find({ status: 'posted', rentPaise: { $gt: 0 }, ...(on ? { date: on } : {}) }).lean();
  if (!carriers.length) return [];
  const all = await VegLoadInvoice.find({ status: 'posted', date: { $in: [...new Set(carriers.map(c => c.date))] } }).lean(), out = [];
  for (const c of carriers) {
    // A load's own rent covers its own farmers only. The one rent of a trip (held by one load, the others carry none) covers every load that shares it. When several loads of the
    // trip each carry a rent of their own (rents typed load by load), each covers just its own load.
    const group = c.rentOwn ? [c] : all.filter(o => o.id === c.id || (sameTrip(c, o) && !o.rentOwn)), holders = group.filter(o => (o.rentPaise || 0) > 0).length;
    const parts = holders > 1 ? [c] : group;
    // Rent set for each vegetable: the farmer bears the rent of their own lines.
    const mine = c.rentByLine ? (c.lines || []).filter(l => l.vendorId === vendorId).reduce((s, l) => s + (l.rentPaise || 0), 0) : splitRent(c.rentPaise, parts.flatMap(p => p.lines || [])).get(vendorId) || 0;
    const taken = (c.rentTaken || []).filter(t => t.vendorId === vendorId).reduce((s, t) => s + t.amountPaise, 0), left = mine - taken;
    if (left > 0) out.push({ loadId: c.id, no: c.no, date: c.date, vehicle: c.vehicle || '', amountPaise: left });
  }
  return out;
}
// A Patti takes those shares (its freight includes them).
async function take(shares, vendorId, pattiId) {
  for (const s of shares) await VegLoadInvoice.updateOne({ id: s.loadId }, { $push: { rentTaken: { vendorId, amountPaise: s.amountPaise, pattiId } } });
}
// A Patti cancelled (or not saved) gives its shares back.
async function free(pattiId) { await VegLoadInvoice.updateMany({ 'rentTaken.pattiId': pattiId }, { $pull: { rentTaken: { pattiId } } }); }
module.exports = { sharesOf, take, free, splitRent };
