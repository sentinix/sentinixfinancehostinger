'use strict';
// Vegetables wholesale: the Load check of a farmer's Patti. For each vegetable the farmer loaded on the Patti date (load invoice lines of that date), what
// was loaded (boxes, bags, kg), what was sold of it on Arrival entries and on Retail bills (with their numbers), what was written off (wastage), what was
// opened into loose kg and what is still left; and whether it adds up. Every box and bag loaded must be sold, written off, opened or left: a box sold twice
// (an arrival entered without picking its load line on top of a Retail bill from the load, say) or a stock count that does not match the bills shows here.
// Read only: nothing in the database changes.
const { VegLoadInvoice, VegArrival, VegDaySale, VegInvoice } = require('../models');
const { unitOf } = require('./vegLoadStock');

const zero = () => ({ boxes: 0, bags: 0, kgMilli: 0, nos: [] });
const addNo = (o, no) => { if (no && !o.nos.includes(no)) o.nos.push(no); };

// Pure: one vegetable's figures from its load lines and what took from them. Exported for the tests.
// lines: load lines of one vegetable, each { boxes, bags, kgMilli, soldBoxes, soldBags, soldMilli, openedBoxes, openedBags, wastedBoxes, wastedBags, wastedMilli, unit,
// arr: { boxes, bags, kgUnit }, ret: { boxes, bags, kgUnit } } (what linked arrivals and Retail bills took, in the line's own units); unlinked: { boxes, bags } (arrivals of
// the day that named no load line: they took from these lines all the same, though the lines' counts were never reduced).
function sumUp(lines, unlinked = { boxes: 0, bags: 0 }) {
  const t = { loaded: { boxes: 0, bags: 0 }, opened: { boxes: 0, bags: 0 }, wasted: { boxes: 0, bags: 0 }, kept: { boxes: 0, bags: 0 }, leftStored: { boxes: 0, bags: 0 }, drift: { boxes: 0, bags: 0, kgMilli: 0 } };
  for (const l of lines) {
    // kept: the leftover paid to the farmer on a Patti (still in stock, not counted as sold on the line).
    for (const [k, sold, opened, wasted, kept] of [['boxes', 'soldBoxes', 'openedBoxes', 'wastedBoxes', 'keptBoxes'], ['bags', 'soldBags', 'openedBags', 'wastedBags', 'keptBags']]) {
      t.loaded[k] += l[k] || 0; t.opened[k] += l[opened] || 0; t.wasted[k] += l[wasted] || 0; t.kept[k] += l[kept] || 0;
      t.leftStored[k] += Math.max(0, (l[k] || 0) - (l[opened] || 0) - (l[sold] || 0));
      t.drift[k] += (l[sold] || 0) - (l.arr[k] || 0) - (l.ret[k] || 0) - (l[wasted] || 0);   // the line's count against the bills that took from it: 0 when they agree
    }
    if (l.unit === 'kg') t.drift.kgMilli += (l.soldMilli || 0) - (l.arr.kgUnit || 0) - (l.ret.kgUnit || 0) - (l.wastedMilli || 0);
  }
  const left = { boxes: Math.max(0, t.leftStored.boxes - unlinked.boxes), bags: Math.max(0, t.leftStored.bags - unlinked.bags) };
  const over = { boxes: Math.max(0, unlinked.boxes - t.leftStored.boxes), bags: Math.max(0, unlinked.bags - t.leftStored.bags) };   // sold more than was loaded
  const matches = !over.boxes && !over.bags && !t.drift.boxes && !t.drift.bags && !t.drift.kgMilli;
  return { loaded: t.loaded, opened: t.opened, wasted: t.wasted, kept: t.kept, left, over, drift: t.drift, matches };
}

// The Load check of a farmer's loads of one date (on), one row per vegetable (and quality grade).
async function loadCheck(vendorId, on) {
  if (!vendorId || !on) return [];
  const loads = await VegLoadInvoice.find({ status: 'posted', date: on, 'lines.vendorId': vendorId }).sort({ no: 1 }).lean();
  const mine = loads.flatMap(x => x.lines.filter(l => l.vendorId === vendorId).map(l => ({ x, l })));
  if (!mine.length) return [];
  const ids = [...new Set(mine.map(m => m.x.id))], key = (a, b) => a + '|' + b;
  const [arrivals, unl, sales] = await Promise.all([
    VegArrival.find({ status: { $ne: 'cancelled' }, 'lines.loadId': { $in: ids } }).select('no entryStatus lines').lean(),
    VegArrival.find({ status: { $ne: 'cancelled' }, entryStatus: { $in: ['submitted', 'approved', 'billed'] }, date: on, vendorId }).select('no lines').lean(),
    VegDaySale.find({ status: 'open', loadId: { $in: ids } }).select('loadId loadLineId boxes bags qtyMilli unit byBox invoiceId').lean()]);
  const invNo = new Map((await VegInvoice.find({ id: { $in: [...new Set(sales.map(s => s.invoiceId).filter(Boolean))] } }).select('id invoiceNo').lean()).map(i => [i.id, i.invoiceNo]));
  const took = new Map();   // load line → { arr, ret } in the line's units, with the kg sold and the numbers
  const at = k => { if (!took.has(k)) took.set(k, { arr: { ...zero(), kgUnit: 0 }, ret: { ...zero(), kgUnit: 0 } }); return took.get(k); };
  for (const a of arrivals) for (const l of a.lines || []) {
    if (!l.loadId || !ids.includes(l.loadId)) continue;
    const t = at(key(l.loadId, l.loadLineId)).arr, n = l.loadCount || 0;
    if (l.loadUnit === 'box') t.boxes += n; else if (l.loadUnit === 'bag') t.bags += n; else if (l.loadUnit === 'kg') t.kgUnit += n;
    t.kgMilli += l.qtyMilli || 0; addNo(t, a.no);
  }
  for (const s of sales) {
    const t = at(key(s.loadId, s.loadLineId)).ret;
    if (s.unit === 'bag') t.bags += s.bags || 0; else t.boxes += s.boxes || 0;
    if (!s.byBox) { t.kgMilli += s.qtyMilli || 0; if (s.unit === 'kg') t.kgUnit += s.qtyMilli || 0; }
    addNo(t, invNo.get(s.invoiceId) || 'Retail bill');
  }
  // Arrivals of the day that named no load line, by vegetable.
  const loose = new Map();
  for (const a of unl) for (const l of a.lines || []) {
    if (l.loadId) continue;
    const u = loose.get(l.itemId) || { boxes: 0, bags: 0, kgMilli: 0, nos: [] };
    u.boxes += l.trays || 0; u.bags += l.bags || 0; u.kgMilli += l.qtyMilli || 0; addNo(u, a.no); loose.set(l.itemId, u);
  }
  // Arrivals with no load line are shared out as on Load stock (services/vegLoadUnlinked): the day's own loads first, then earlier loads still with stock.
  // A row counts what they took of these lines (an arrival of a later day too) and what of the day's arrivals no load could take (sold more than loaded).
  const takes = await require('./vegLoadUnlinked').unlinkedTakes(loads), placed = new Map();
  for (const { x, l } of mine) { const t = takes.get(key(x.id, l.lineId)); if (!t) continue; const p = placed.get(l.itemId) || { boxes: 0, bags: 0, nos: [] }; p.boxes += t.boxes; p.bags += t.bags; t.later.nos.forEach(n => addNo(p, n)); placed.set(l.itemId, p); }
  for (const u of takes.unplaced.filter(u => u.date === on && u.vendorId === vendorId)) { const p = placed.get(u.itemId) || { boxes: 0, bags: 0, nos: [] }; p.boxes += u.boxes; p.bags += u.bags; placed.set(u.itemId, p); }
  for (const [itemId, p] of placed) { const u = loose.get(itemId) || { boxes: 0, bags: 0, kgMilli: 0, nos: [] }; u.boxes = p.boxes; u.bags = p.bags; p.nos.forEach(n => addNo(u, n)); loose.set(itemId, u); }
  for (const [itemId, u] of loose) if (!placed.has(itemId)) { u.boxes = 0; u.bags = 0; }   // all of them went to earlier loads
  // One row per vegetable.
  const rows = new Map();
  for (const { x, l } of mine) {
    const r = rows.get(l.itemId) || { itemId: l.itemId, itemName: l.itemName, loads: [], lines: [], loadedKgMilli: 0, arrivals: zero(), retail: zero(), wastedKgMilli: 0 };
    const t = took.get(key(x.id, l.lineId)) || { arr: { ...zero(), kgUnit: 0 }, ret: { ...zero(), kgUnit: 0 } };
    r.lines.push({ ...l, unit: unitOf(l), arr: t.arr, ret: t.ret });
    if (!r.loads.includes(x.no)) r.loads.push(x.no);
    r.loadedKgMilli += l.kgMilli || 0; r.wastedKgMilli += (l.wastedMilli || 0) + (l.wastedLooseMilli || 0) + (l.wastedPackMilli || 0);
    for (const [src, dst] of [[t.arr, r.arrivals], [t.ret, r.retail]]) { dst.boxes += src.boxes; dst.bags += src.bags; dst.kgMilli += src.kgMilli; src.nos.forEach(n => addNo(dst, n)); }
    rows.set(l.itemId, r);
  }
  return [...rows.values()].map(r => {
    const u = loose.get(r.itemId) || { boxes: 0, bags: 0, kgMilli: 0, nos: [] }, s = sumUp(r.lines, u);
    const arrivals = { boxes: r.arrivals.boxes + u.boxes, bags: r.arrivals.bags + u.bags, kgMilli: r.arrivals.kgMilli + u.kgMilli, nos: [...r.arrivals.nos, ...u.nos.filter(n => !r.arrivals.nos.includes(n))] };
    return { itemId: r.itemId, itemName: r.itemName, loads: r.loads, loaded: { ...s.loaded, kgMilli: r.loadedKgMilli }, arrivals, retail: r.retail,
      wasted: { ...s.wasted, kgMilli: r.wastedKgMilli }, kept: s.kept, opened: s.opened, left: s.left, over: s.over, drift: s.drift, unlinked: u.boxes + u.bags > 0, matches: s.matches };
  });
}

module.exports = { loadCheck, sumUp };
