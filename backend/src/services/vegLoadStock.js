// Selling from load stock: an Arrival entry line is given from one load invoice line (the farmer's boxes, bags or kg of that load) to a buyer. The arrival
// line keeps where it came from (loadId, loadLineId), the unit taken (box, bag or kg: the first the load line was loaded with) and how much (loadCount:
// boxes or bags, or kg × 1000). Whenever an arrival's lines change, sync() gives back what its old lines took and takes what its new lines take (the
// difference per load line only, so a save that changes nothing takes nothing), never more than is left unless the Super Admin approved selling more.
const { VegLoadInvoice } = require('../models');
const { fail, HttpError } = require('../utils/http');

const SOLD = { box: 'soldBoxes', bag: 'soldBags', kg: 'soldMilli', loose: 'soldLooseMilli' };
// Opened bags and boxes are no longer whole bags or boxes: they are loose kg (weighed when opened), sold by the kg.
const loaded = (l, u) => (u === 'box' ? Math.max(0, (l.boxes || 0) - (l.openedBoxes || 0)) : u === 'bag' ? Math.max(0, (l.bags || 0) - (l.openedBags || 0)) : u === 'loose' ? l.looseMilli || 0 : l.kgMilli || 0);
const leftIn = (l, u) => Math.max(0, loaded(l, u) - (l[SOLD[u]] || 0));
// The kg left of a load line that has its kg on the paper. A line of boxes or bags is sold by the box or bag (its kg is not taken then), so its kg left is
// the kg of the whole boxes and bags still left (shared out per box or bag), never more than its kg less what was sold or opened by the kg. null: no kg on the paper.
const kgLeftOf = l => {
  if (!(l.kgMilli > 0)) return null;
  const byKg = Math.max(0, l.kgMilli - (l.soldMilli || 0)), packs = (l.boxes || 0) + (l.bags || 0);
  if (!packs) return byKg;
  const whole = Math.max(0, (l.boxes || 0) - (l.openedBoxes || 0) - (l.soldBoxes || 0)) + Math.max(0, (l.bags || 0) - (l.openedBags || 0) - (l.soldBags || 0));
  return Math.min(byKg, Math.round(l.kgMilli * whole / packs));
};
const unitOf = l => ((l.boxes || 0) > 0 ? 'box' : (l.bags || 0) > 0 ? 'bag' : 'kg');
const word = (u, n) => (u === 'kg' || u === 'loose' ? `${n / 1000} kg${u === 'loose' ? ' loose' : ''}` : `${n} ${u === 'box' ? 'box(es)' : 'bag(s)'}`);

// The arrival quality a load invoice line's grade means: Poor or Average is Mudakku ('poor'), Good is 'good'; any other grade ('A', 'B', blank): '' (the arrival's own).
const gradeQuality = g => { const t = String(g || '').trim().toLowerCase(); return t === 'poor' || t === 'average' ? 'poor' : t === 'good' ? 'good' : ''; };
// Fills each line's unit and count from its load line, checking the farmer and the vegetable are that load line's. required: every line must name one.
// on: the arrival's date, for a line submitted without its load: when the farmer's load of that vegetable that day came in boxes or bags, the line must give
// its boxes or bags too (kg alone would leave the load's boxes looking unsold: the Load check and the Patti could not see what was sold).
async function plan(vendorId, lines, { required = false, on = '' } = {}) {
  const ids = [...new Set(lines.map(l => l.loadId).filter(Boolean))];
  const loads = new Map((await VegLoadInvoice.find({ id: { $in: ids } }).lean()).map(x => [x.id, x]));
  // The day's loads, and earlier loads (up to a week) still with stock: an arrival with no load line takes from them too (services/vegLoadUnlinked).
  const back = require('../utils/dates').addDays(on || '2000-01-01', -require('./vegLoadUnlinked').SPILL_DAYS);
  const dayLines = on && lines.some(l => !l.loadId) ? (await VegLoadInvoice.find({ status: 'posted', date: { $gte: back, $lte: on }, 'lines.vendorId': vendorId }).lean())
    .flatMap(x => x.lines.filter(y => y.vendorId === vendorId && (x.date === on || leftIn(y, unitOf(y)) > 0)).map(y => ({ ...y, no: x.no }))) : [];
  lines.forEach((l, i) => {
    const n = `Line ${i + 1}`;
    if (!l.loadId) {
      if (required) fail(`${n}: choose the load (load invoice) ${l.itemName || 'it'} came in`, 400, { code: 'load_needed' });
      const packs = dayLines.filter(y => y.itemId === l.itemId && ['box', 'bag'].includes(unitOf(y)));
      if (packs.length && !((l.trays || 0) > 0) && !((l.bags || 0) > 0)) {
        const what = packs.some(y => unitOf(y) === 'box') ? (packs.some(y => unitOf(y) === 'bag') ? 'boxes or bags' : 'boxes') : 'bags';
        fail(`${n}: ${l.itemName} came in load ${[...new Set(packs.map(y => y.no))].join(', ')} in ${what}: enter the ${what} (not the kg alone), or choose the load`, 400, { code: 'load_count_needed' });
      }
      l.loadLineId = ''; l.loadUnit = ''; l.loadCount = 0; return;
    }
    const ld = loads.get(l.loadId), ll = ld && ld.lines.find(x => x.lineId === l.loadLineId);
    if (!ld || ld.status !== 'posted' || !ll) fail(`${n}: that load line was not found (deleted?). Choose the load again.`, 409);
    if (ll.vendorId !== vendorId) fail(`${n}: load ${ld.no} line is another farmer's. Choose this farmer's load.`, 409);
    if (ll.itemId !== l.itemId) fail(`${n}: load ${ld.no} line is ${ll.itemName}, not ${l.itemName}`, 409);
    if (gradeQuality(ll.grade) === 'poor' && l.quality !== 'rejected') l.quality = 'poor';   // keyed Poor or Average on the load invoice: Mudakku on its bill and Patti
    // Keyed Good on the load invoice: its stock is the Good lot, never sold as Mudakku (that is the Average / Poor lot of the load, sold from its own line).
    if (gradeQuality(ll.grade) === 'good' && ['poor', 'average'].includes(l.quality)) fail(`${n}: load ${ld.no} line is the Good ${ll.itemName}; this line is Mudakku: choose the Mudakku (Average / Poor) lot of the load`, 409, { code: 'load_quality' });
    // Loose kg (from opened bags) when the line asks for it (loadUnit 'loose'); otherwise the load line's own unit.
    const u = l.loadUnit === 'loose' ? ((ll.looseMilli || 0) > 0 ? 'loose' : fail(`${n}: no bag or box of ${ll.itemName} in load ${ld.no} is opened: open a bag or box first (Load stock)`, 409)) : unitOf(ll);
    const c = u === 'box' ? l.trays || 0 : u === 'bag' ? l.bags || 0 : l.qtyMilli || 0;
    if (!(c > 0)) fail(`${n}: enter the ${u === 'box' ? 'boxes' : u === 'bag' ? 'bags' : 'kg'} of ${l.itemName} (load ${ld.no} was loaded in ${u === 'kg' ? 'kg' : u === 'box' ? 'boxes' : 'bags'})`, 400, { code: 'load_count_needed' });
    l.loadUnit = u; l.loadCount = c;
  });
  return lines;
}

const takes = lines => (lines || []).filter(l => l && l.loadId && l.loadCount > 0).map(l => ({ loadId: l.loadId, lineId: l.loadLineId, unit: l.loadUnit, n: l.loadCount, itemName: l.itemName }));
async function move(t, n) {   // n > 0 takes, n < 0 gives back; a take is guarded so two saves never take the same stock
  const ld = await VegLoadInvoice.findOne({ id: t.loadId }).lean(), l = ld && ld.lines.find(x => x.lineId === t.lineId);
  if (!l) { if (n < 0) return; fail(`${t.itemName}: that load line was not found`, 409); }
  const f = SOLD[t.unit], had = l[f] || 0;
  const r = await VegLoadInvoice.updateOne({ id: ld.id, lines: { $elemMatch: { lineId: l.lineId, [f]: had ? had : { $in: [0, null] } } } }, { $inc: { [`lines.$[l].${f}`]: n } }, { arrayFilters: [{ 'l.lineId': l.lineId }] });
  if (!r.matchedCount) fail(`${l.itemName} of load ${ld.no} was sold or changed just now. Try again.`, 409);
  return { ld, l };
}

// Gives back what `before` took and takes what `after` takes, never more than is left (no approval lets more).
async function sync(before, after, { by = '', what = '' } = {}) {
  const net = new Map();
  for (const t of takes(before)) { const k = `${t.loadId}|${t.lineId}|${t.unit}`; const x = net.get(k) || { ...t, n: 0 }; x.n -= t.n; net.set(k, x); }
  for (const t of takes(after)) { const k = `${t.loadId}|${t.lineId}|${t.unit}`; const x = net.get(k) || { ...t, n: 0 }; x.n += t.n; x.itemName = t.itemName; net.set(k, x); }
  const done = [];
  try {
    for (const t of [...net.values()].filter(x => x.n < 0)) { await move(t, t.n); done.push(t); }   // give back first: a line moved within the same load is never short
    for (const t of [...net.values()].filter(x => x.n > 0)) {
      const ld = await VegLoadInvoice.findOne({ id: t.loadId, status: 'posted' }).lean(), l = ld && ld.lines.find(x => x.lineId === t.lineId);
      if (!l) fail(`${t.itemName}: that load line was not found (deleted?)`, 409);
      const left = leftIn(l, t.unit);
      if (t.n > left) {   // never more than is left: no approval lets it
        throw new HttpError(`Only ${word(t.unit, left)} of ${l.itemName} are left in load ${ld.no} (${word(t.unit, loaded(l, t.unit))} loaded); this arrival has ${word(t.unit, t.n)}`, 409,
          { code: `short_${t.unit === 'box' ? 'boxes' : t.unit === 'bag' ? 'bags' : t.unit === 'loose' ? 'loose' : 'kg'}`, unit: t.unit, over: t.n - left, loadId: ld.id, loadNo: ld.no, lineId: l.lineId, itemName: l.itemName });
      }
      await move(t, t.n); done.push(t);
    }
  } catch (e) { for (const t of done.reverse()) await move(t, -t.n).catch(() => {}); throw e; }
  // A line taking now from a load line whose leftover a farmer's Patti already paid sells the shop's kept stock: marked, so no Patti pays its sale to the
  // farmer again. A line no longer on such a load line loses the mark; a line that took before the Patti keeps what it had.
  const ids = [...new Set((after || []).filter(l => l && l.loadId).map(l => l.loadId))];
  const lds = ids.length ? new Map((await VegLoadInvoice.find({ id: { $in: ids } }).select('id lines.lineId lines.leftPattiId').lean()).map(x => [x.id, x])) : new Map();
  const was = new Map((before || []).filter(l => l && l.lineId).map(l => [l.lineId, l]));
  for (const l of after || []) {
    if (!l) continue;
    const ll = l.loadId && ((lds.get(l.loadId) || { lines: [] }).lines.find(y => y.lineId === l.loadLineId));
    if (!ll || !ll.leftPattiId) { if (l.keptPattiId) l.keptPattiId = ''; continue; }
    const o = l.lineId && was.get(l.lineId), same = o && o.loadId === l.loadId && o.loadLineId === l.loadLineId && o.loadUnit === l.loadUnit;
    if (!same || (l.loadCount || 0) > (o.loadCount || 0)) l.keptPattiId = ll.leftPattiId;   // this line takes (more) of it now
  }
}

// Opens bags or boxes of a load line to sell by the kg (unit 'bag' or 'box'): n of them (never more than are whole and left) weighing `milli` in all
// become loose kg, sold by the kg to as many buyers as wanted (a 39 kg box: 30 kg to one, 9 kg to another). A box line that also has its kg on the
// load invoice gives that kg to the loose kg (taken off its kg left), so it is never counted twice. In one step, so two people never open the same one.
async function openPacks({ loadId, lineId, n, milli, by, unit = 'bag' }) {
  const box = unit === 'box', word = box ? 'box(es)' : 'bag(s)', has = box ? 'boxes' : 'bags', opened = box ? 'openedBoxes' : 'openedBags', soldF = box ? 'soldBoxes' : 'soldBags';
  const ld = await VegLoadInvoice.findOne({ id: String(loadId || ''), status: 'posted' }).lean() || fail('That load invoice was not found', 404);
  const l = ld.lines.find(x => x.lineId === String(lineId || '')) || fail('That load line was not found', 404);
  const left = leftIn(l, unit);   // a line paid on a Patti may be opened too: its boxes stay in stock to sell
  if (!((l[has] || 0) > 0)) fail(`${l.itemName} of load ${ld.no} has no ${has}`, 409);
  if (n > left) fail(`Only ${left} ${word} of ${l.itemName} are left whole in load ${ld.no}`, 409, { code: box ? 'short_boxes' : 'short_bags' });
  const kgOff = box && l.kgMilli > 0 ? Math.min(milli, Math.max(0, l.kgMilli - (l.soldMilli || 0))) : 0;   // its kg moves to the loose kg
  const at = v => (v ? v : { $in: [0, null] });
  const r = await VegLoadInvoice.updateOne({ id: ld.id, lines: { $elemMatch: { lineId: l.lineId, [opened]: at(l[opened] || 0), [soldF]: at(l[soldF] || 0), soldMilli: at(l.soldMilli || 0) } } },
    { $inc: { [`lines.$[l].${opened}`]: n, 'lines.$[l].looseMilli': milli, ...(kgOff ? { 'lines.$[l].soldMilli': kgOff } : {}) },
      $push: { history: { at: new Date().toISOString(), by, kind: box ? 'box_opened' : 'bag_opened', reason: '', changes: [`${l.itemName}: ${n} ${word} opened, ${milli / 1000} kg loose`] } } },
    { arrayFilters: [{ 'l.lineId': l.lineId }] });
  if (!r.matchedCount) fail(`${l.itemName} of this load was sold or changed just now. Try again.`, 409);
  return VegLoadInvoice.findOne({ id: ld.id }).lean();
}
const openBags = a => openPacks({ ...a, unit: 'bag' });
// Edit what was opened of a load line (a wrong count or weight): the bags (or boxes) opened in all and the loose kg they gave, set to n and milli. Never more
// opened than the line had whole, never less loose kg than is sold of it already, nothing loose with none opened; a box line with kg moves its kg with it.
// One guarded step; kept in the load's history with the reason.
async function editOpened({ loadId, lineId, n, milli, by, reason, unit = 'bag' }) {
  const box = unit === 'box', word = box ? 'box(es)' : 'bag(s)', has = box ? 'boxes' : 'bags', opened = box ? 'openedBoxes' : 'openedBags', soldF = box ? 'soldBoxes' : 'soldBags';
  const ld = await VegLoadInvoice.findOne({ id: String(loadId || ''), status: 'posted' }).lean() || fail('That load invoice was not found', 404);
  const l = ld.lines.find(x => x.lineId === String(lineId || '')) || fail('That load line was not found', 404);
  const was = l[opened] || 0, wasMilli = l.looseMilli || 0, soldLoose = l.soldLooseMilli || 0;
  if (!(was > 0)) fail(`No ${word} of ${l.itemName} in load ${ld.no} were opened`, 409);
  const whole = Math.max(0, (l[has] || 0) - was - (l[soldF] || 0));   // still whole now
  if (n > was + whole) fail(`Only ${was + whole} ${word} of ${l.itemName} could be opened in load ${ld.no} (${was} opened, ${whole} still whole)`, 409, { code: box ? 'short_boxes' : 'short_bags' });
  if (!n && milli) fail(`With no ${word} opened there is no loose kg: enter 0 kg too`, 400);
  if (n && !(milli > 0)) fail(`Enter the kg of the ${n} opened ${word}`, 400);
  // The other kind opened on the same line (a line with boxes and bags) keeps its loose kg: only this kind's share changes.
  const other = box ? l.openedBags || 0 : l.openedBoxes || 0, mineMilli = other ? Math.round(wasMilli * was / (was + other)) : wasMilli, newLoose = wasMilli - mineMilli + milli;
  if (newLoose < soldLoose) fail(`${soldLoose / 1000} kg of the loose ${l.itemName} is sold already: the loose kg cannot go below that`, 409, { code: 'loose_sold' });
  const kgMove = box && l.kgMilli > 0 ? Math.max(-(l.soldMilli || 0), Math.min(milli - mineMilli, Math.max(0, l.kgMilli - (l.soldMilli || 0)))) : 0;   // its kg follows to the loose kg
  const at = v => (v ? v : { $in: [0, null] });
  const r = await VegLoadInvoice.updateOne({ id: ld.id, lines: { $elemMatch: { lineId: l.lineId, [opened]: was, [soldF]: at(l[soldF] || 0), soldMilli: at(l.soldMilli || 0), looseMilli: at(wasMilli), soldLooseMilli: at(soldLoose) } } },
    { $set: { [`lines.$[l].${opened}`]: n, 'lines.$[l].looseMilli': newLoose }, ...(kgMove ? { $inc: { 'lines.$[l].soldMilli': kgMove } } : {}),
      $push: { history: { at: new Date().toISOString(), by, kind: box ? 'box_opened_edited' : 'bag_opened_edited', reason, changes: [`${l.itemName}: ${word} opened ${was} → ${n}, loose kg ${mineMilli / 1000} → ${milli / 1000}`] } } },
    { arrayFilters: [{ 'l.lineId': l.lineId }] });
  if (!r.matchedCount) fail(`${l.itemName} of this load was sold or changed just now. Try again.`, 409);
  return VegLoadInvoice.findOne({ id: ld.id }).lean();
}

module.exports = { plan, sync, unitOf, leftIn, openBags, openPacks, editOpened, gradeQuality, kgLeftOf };
