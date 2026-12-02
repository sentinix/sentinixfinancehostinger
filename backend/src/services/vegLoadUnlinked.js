// Arrivals entered without picking their load line (Sell from load stock off, or the load not chosen): the vegetable came and was sold through the
// arrival, but its load line was never reduced, so the load looked unsold (offered for Wastage, and as leftover on the Farmer Patti: paid twice).
// Read only: for load lines, what arrivals of the same farmer and vegetable took WITHOUT naming a load line, shared out over that farmer's load lines of
// that vegetable (boxes, bags, kg): first the loads of the arrival's own day, then (what is still over) the earlier loads still with stock, oldest first
// (yesterday's box sold today comes off yesterday's load: stock is sold oldest first). Nothing in the database changes.
'use strict';
const { VegArrival, VegLoadInvoice } = require('../models');
const { addDays } = require('../utils/dates');

// How many days back an arrival with no load line may take from an earlier load still with stock.
const SPILL_DAYS = 7;
// Loads this many days before the ones asked about are read too, as they take the same arrivals first (oldest first).
const BACK_DAYS = 30;

const lotOfGrade = g => (['poor', 'average'].includes(String(g || '').trim().toLowerCase()) ? 'mud' : 'good');
const lotOfArrival = q => (['poor', 'average'].includes(q) ? 'mud' : 'good');

// loads: VegLoadInvoice documents (lean), their lines as the caller has them. Returns Map "loadId|lineId" → { boxes, bags, kgMilli, nos: [arrival nos],
// later: { boxes, bags, kgMilli, nos } (the part taken by arrivals of later days) }.
async function unlinkedTakes(loads) {
  const out = new Map();
  out.unplaced = [];
  if (!loads.length) return out;
  const vendors = [...new Set(loads.flatMap(x => x.lines.map(l => l.vendorId)))], items = [...new Set(loads.flatMap(x => x.lines.map(l => l.itemId)))];
  const dates = loads.map(x => x.date).sort(), from = addDays(dates[0], -BACK_DAYS), to = addDays(dates[dates.length - 1], SPILL_DAYS);
  // Every load line of these farmers and vegetables that may share the same arrivals: the lines asked about as given, the others as stored.
  const asked = new Map(loads.flatMap(x => x.lines.map(l => [x.id + '|' + l.lineId, { x, l }])));
  const others = await VegLoadInvoice.find({ status: 'posted', date: { $gte: from, $lte: to }, 'lines.vendorId': { $in: vendors } }).sort({ date: 1, _id: 1 }).lean();
  const all = new Map();
  for (const x of others) for (const l of x.lines) if (vendors.includes(l.vendorId) && items.includes(l.itemId)) all.set(x.id + '|' + l.lineId, { x, l });
  for (const [k, v] of asked) all.set(k, v);
  const lines = [...all.values()].sort((a, b) => String(a.x.date).localeCompare(String(b.x.date)) || String(a.x._id || '').localeCompare(String(b.x._id || '')));
  const arrivals = await VegArrival.find({ status: { $ne: 'cancelled' }, entryStatus: { $in: ['submitted', 'approved', 'billed'] }, date: { $gte: from, $lte: to }, vendorId: { $in: vendors } })
    .select('no date vendorId lines.itemId lines.loadId lines.trays lines.bags lines.qtyMilli lines.quality').lean();
  // What arrived unlinked, per day + farmer + vegetable + lot (Mudakku or Good, each comes off the load lines of its own quality first).
  const pool = new Map();
  for (const a of arrivals) for (const l of a.lines || []) {
    if (l.loadId || !items.includes(l.itemId)) continue;   // taken from its load line already
    const k = `${a.date}|${a.vendorId}|${l.itemId}|${lotOfArrival(l.quality)}`, p = pool.get(k) || { date: a.date, vendorId: a.vendorId, itemId: l.itemId, q: lotOfArrival(l.quality), boxes: 0, bags: 0, kgMilli: 0, nos: new Set() };
    p.boxes += l.trays || 0; p.bags += l.bags || 0; p.kgMilli += l.qtyMilli || 0; p.nos.add(a.no); pool.set(k, p);
  }
  if (!pool.size) { out.unplaced = []; return out; }
  const took = new Map(), zero = () => ({ boxes: 0, bags: 0, kgMilli: 0, nos: [] });
  const add = (o, t) => ({ boxes: o.boxes + t.boxes, bags: o.bags + t.bags, kgMilli: o.kgMilli + t.kgMilli, nos: [...new Set([...o.nos, ...t.nos])] });
  // One pool over one load line, up to what it has left (after what earlier pools took of it).
  const give = (p, { x, l }, sameDay) => {
    if (!(p.boxes || p.bags || p.kgMilli)) return;
    const k = x.id + '|' + l.lineId, prev = took.get(k) || { ...zero(), later: zero() };
    const now = { ...l, soldBoxes: (l.soldBoxes || 0) + prev.boxes, soldBags: (l.soldBags || 0) + prev.bags, soldMilli: (l.soldMilli || 0) + prev.kgMilli };
    const leftBoxes = Math.max(0, (now.boxes || 0) - (now.openedBoxes || 0) - now.soldBoxes), leftBags = Math.max(0, (now.bags || 0) - (now.openedBags || 0) - now.soldBags);
    const leftKg = require('./vegLoadStock').kgLeftOf(now) || 0;
    const t = { boxes: Math.min(leftBoxes, p.boxes), bags: Math.min(leftBags, p.bags), kgMilli: Math.min(leftKg, p.kgMilli), nos: [...p.nos] };
    // An arrival typed with only kg (no boxes or bags): the whole line of its own day went with it (an earlier day's line gives its kg only).
    if (sameDay && !p.boxes && !p.bags && p.kgMilli > 0) { t.boxes = leftBoxes; t.bags = leftBags; }
    p.boxes -= t.boxes; p.bags -= t.bags; p.kgMilli -= t.kgMilli;
    if (!(t.boxes || t.bags || t.kgMilli)) return;
    const sum = { ...add(prev, t), later: sameDay ? prev.later : add(prev.later, t) };
    took.set(k, sum); if (asked.has(k)) out.set(k, sum);
  };
  const mine = (p, y) => y.l.vendorId === p.vendorId && y.l.itemId === p.itemId;
  // Day by day: an earlier day's arrivals take first. Each: its own day's lines (same lot, then the other), then earlier loads, oldest first (same lot, then the other).
  for (const p of [...pool.values()].sort((a, b) => a.date.localeCompare(b.date))) {
    const day = lines.filter(y => mine(p, y) && y.x.date === p.date), back = lines.filter(y => mine(p, y) && y.x.date < p.date && y.x.date >= addDays(p.date, -SPILL_DAYS));
    for (const y of day.filter(y => lotOfGrade(y.l.grade) === p.q)) give(p, y, true);
    for (const y of day.filter(y => lotOfGrade(y.l.grade) !== p.q)) give(p, y, true);
    for (const y of back.filter(y => lotOfGrade(y.l.grade) === p.q)) give(p, y, false);
    for (const y of back.filter(y => lotOfGrade(y.l.grade) !== p.q)) give(p, y, false);
  }
  // What arrivals could not be placed on any load line (sold more than was loaded): per day + farmer + vegetable.
  out.unplaced = [...pool.values()].filter(p => p.boxes > 0 || p.bags > 0).map(p => ({ date: p.date, vendorId: p.vendorId, itemId: p.itemId, boxes: p.boxes, bags: p.bags }));
  return out;
}

module.exports = { unlinkedTakes, SPILL_DAYS };
