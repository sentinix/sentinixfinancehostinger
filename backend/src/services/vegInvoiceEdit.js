// Vegetables: changing the kg or the vegetable of a line of a posted invoice. The stock, the arrival the line was billed from and the farmer's Patti that paid for the sale all follow:
//   - each line's stock movements are made again so every part of the bill keeps its own exact sale movement (reversed, then taken again for the new kg);
//   - a line billed from an arrival changes the arrival's line (kg received, vegetable) and its stock in place (only while that stock is used by this bill alone);
//   - a confirmed Patti that paid for the sale is made again (its sale kg, commission and net payable), unless that would take it below what was paid on it.
// Everything that can be refused is checked before anything is changed; the stock is then changed, the bill saved by `commit`, and the arrival and Patti updated.
const { VegArrival, VegBatch, VegItem, VegMove, VegReturn } = require('../models');
const S = require('./vegStore');
const V = require('./vegBook');
const { fail } = require('../utils/http');
const { today } = require('../utils/dates');

const stamp = () => new Date().toISOString();
const nameOf = it => it.name + (it.variety ? ' · ' + it.variety : '');
const live = p => !!p && !String(p).startsWith('claim');
const kgT = V.qtyText;

// edits: [{ line (the invoice's line), newQty (milli), newItemId (or '') }]. commit(partsByLineId) saves the bill and returns it.
async function run(i, edits, { settings, override, by, reason, commit }) {
  if (i.distributionId) fail('This bill was made from a delivery: change its kg or vegetables in the delivery, not here.', 409);
  if (await VegReturn.exists({ invoiceId: i.id, status: 'posted' })) fail('A return is posted against this bill. Cancel the return first to change its kg or vegetables.', 409);
  const FP = require('../controllers/vegFarmerPattiController');
  const ref = { kind: 'invoice', id: i.id, no: i.invoiceNo }, saleDate = i.date;
  const batchIds = [...new Set(edits.flatMap(e => e.line.parts.map(p => p.batchId)))];
  const batches = new Map((await VegBatch.find({ id: { $in: batchIds } }).lean()).map(b => [b.id, b]));
  const arrivals = new Map((await VegArrival.find({ id: { $in: [...new Set((i.arrivalLines || []).map(r => r.arrivalId))] } }).lean()).map(a => [a.id, a]));
  const items = new Map((await VegItem.find({ id: { $in: edits.map(e => e.newItemId).filter(Boolean) } }).lean()).map(x => [x.id, x]));

  // ---- 1. Plan and check
  const plan = [];
  for (const e of edits) {
    const l = e.line, n = l.itemName;
    if (!l.parts.length) fail(`${n}: this line was sold on the Sales entry sheet. Change it there.`, 409);
    if (l.parts.some(p => String(p.pattiId || '').startsWith('claim'))) fail(`${n}: its Patti is being made right now. Try again in a moment.`, 409);
    for (const p of l.parts) {
      const b = batches.get(p.batchId);
      if (!b) fail(`${n}: its stock batch is missing`, 409);
      if (b.source === 'purchase' && b.pattiId) fail(`${n}: this stock was bought on a Patti. Change its kg in that Patti (Patti edit), not here.`, 409);
    }
    if (e.newItemId) { if (!items.has(e.newItemId)) fail(`${n}: the new vegetable is not in the vegetables list`, 400); if (e.newItemId === l.itemId) e.newItemId = ''; }
    let al = null, arrival = null;
    for (const r of i.arrivalLines || []) {
      const a = arrivals.get(r.arrivalId), x = a && a.lines.find(y => y.lineId === r.lineId && y.invoiceId === i.id);
      if (x && l.parts.some(p => p.batchId === x.batchId || p.batchId === x.rejectedBatchId)) { al = x; arrival = a; break; }
    }
    if (al && l.parts.some(p => p.batchId === al.rejectedBatchId)) fail(`${n}: this is the rejected kg of an arrival. Change it from the arrival.`, 409);
    if (al && e.remove && al.rejectedBatchId) fail(`${n}: rejected kg is billed with it. Cancel the bill to take this row out.`, 409);
    if (al) {
      if (l.parts.some(p => p.batchId !== al.batchId)) fail(`${n}: its stock is not the arrival's own. Change it from the arrival.`, 409);
      const b = batches.get(al.batchId), sold = l.parts.reduce((s, p) => s + p.qtyMilli, 0);
      if (!e.remove && (b.status !== 'open' || b.inMilli !== sold)) fail(`${n}: some of this arrival's stock is used by something else, so its kg and vegetable cannot be changed here.`, 409);
    }
    const d = e.newQty - l.qtyMilli, mode = e.remove ? 'remove' : al ? 'arrival' : e.newItemId ? 'replace' : 'adjust';
    // Taking kg off: the parts not paid in a Patti go first, from the last one back.
    const cuts = new Map();
    if (d < 0 && mode !== 'replace' && mode !== 'remove') {
      let c = -d;
      const order = l.parts.map((p, k) => k).sort((a, b) => (live(l.parts[a].pattiId) ? 1 : 0) - (live(l.parts[b].pattiId) ? 1 : 0) || b - a);
      for (const k of order) { if (!c) break; const take = Math.min(c, l.parts[k].qtyMilli); cuts.set(k, take); c -= take; }
    }
    // Adding kg: it is in the Patti only when every part of the line is paid in the same one.
    const pattis = new Set(l.parts.map(p => p.pattiId || ''));
    const addPatti = d > 0 && mode !== 'replace' && mode !== 'remove' && pattis.size === 1 && live([...pattis][0]) ? [...pattis][0] : '';
    plan.push({ e, l, al, arrival, mode, d, cuts, addPatti, item: e.newItemId ? items.get(e.newItemId) : null });
  }
  // The Patti changes, per Patti (checked now, made after the bill is saved).
  const pattiOps = new Map();
  const forPatti = pid => { if (!pattiOps.has(pid)) pattiOps.set(pid, { ops: [], dropMoveIds: [], addRefs: [] }); return pattiOps.get(pid); };
  for (const pl of plan) {
    const { l } = pl, paidBy = new Map();
    l.parts.forEach(p => { if (live(p.pattiId)) paidBy.set(p.pattiId, (paidBy.get(p.pattiId) || 0) + p.qtyMilli); });
    for (const [pid, oldPaid] of paidBy) {
      const t = forPatti(pid);
      let newPaid = 0;
      if (pl.mode !== 'replace' && pl.mode !== 'remove') { newPaid = oldPaid; l.parts.forEach((p, k) => { if (p.pattiId === pid && pl.cuts.has(k)) newPaid -= pl.cuts.get(k); }); if (pl.addPatti === pid) newPaid += pl.d; }
      if (pl.mode === 'arrival' && pl.item) { t.ops.push({ itemId: l.itemId, itemName: l.itemName, ratePaise: l.ratePaise, deltaMilli: -oldPaid }, { itemId: pl.item.id, itemName: nameOf(pl.item), ratePaise: l.ratePaise, deltaMilli: newPaid }); }
      else t.ops.push({ itemId: l.itemId, itemName: l.itemName, ratePaise: l.ratePaise, deltaMilli: newPaid - oldPaid });
    }
  }
  for (const [pid, t] of pattiOps) await FP.adjustSales(pid, { ops: t.ops }, { by, dry: true });

  // ---- 2. Change the stock (undone when the bill cannot be saved)
  const undo = [], parts = new Map(), later = [], date = today();
  let committed = false;
  const take = async (list, why) => { const got = await S.takeAll(list, { type: 'sale', date: saleDate, ref, reason: why, by, override }); got.forEach(g => undo.push(() => S.reverseMove(g.moveId, { reason: 'Bill edit not saved', by }))); return got; };
  try {
    for (const pl of plan) {
      const { l, al, mode, d } = pl, why = `Bill ${i.invoiceNo} edited: ${reason}`.slice(0, 200), nowParts = [];
      if (mode === 'remove') {   // the row goes: all its stock comes back (after the bill is saved)
        parts.set(l.lineId, []);
        later.push(...l.parts.map(p => () => S.reverseMove(p.moveId, { date, reason: why, by })));
        continue;
      }
      if (mode === 'replace') {
        const grade = '', want = await S.planParts({ itemId: pl.item.id, grade, batchId: '', qtyMilli: pl.e.newQty }, settings, { override });
        parts.set(l.lineId, (await take(want, why)).map(x => ({ ...x, pattiId: '' })));
        later.push(...l.parts.map(p => () => S.reverseMove(p.moveId, { date, reason: why, by })));
        continue;
      }
      const batch = al ? batches.get(al.batchId) : null, arrRef = al ? { kind: 'arrival', id: pl.arrival.id, no: pl.arrival.no } : null;
      if (al && pl.item) {   // the arrival's stock becomes the other vegetable
        await VegBatch.updateOne({ id: batch.id }, { $set: { itemId: pl.item.id, itemName: nameOf(pl.item), variety: pl.item.variety || '' } });
        await VegMove.updateMany({ batchId: batch.id }, { $set: { itemId: pl.item.id } });
        undo.push(async () => { await VegBatch.updateOne({ id: batch.id }, { $set: { itemId: batch.itemId, itemName: batch.itemName, variety: batch.variety || '' } }); await VegMove.updateMany({ batchId: batch.id }, { $set: { itemId: batch.itemId } }); });
      }
      l.parts.forEach((p, k) => {
        if (!pl.cuts.has(k)) nowParts.push({ ...p });
      });
      for (const [k, cut] of pl.cuts) {   // this part is reversed and the rest of it sold again (a part sold wholly goes)
        const p = l.parts[k];
        await S.reverseMove(p.moveId, { date, reason: why, by });
        const rest = p.qtyMilli - cut;
        if (rest > 0) { const [np] = await take([{ batchId: p.batchId, qtyMilli: rest }], why); nowParts.push({ ...np, pattiId: p.pattiId || '' }); }
        if (al) {   // the arrival's own kg shrinks with the sale
          await S.moveStock({ batchId: batch.id, qtyMilli: -cut, type: 'adjust_out', date, ref: arrRef, reason: why, by });
          await VegBatch.updateOne({ id: batch.id }, { $inc: { inMilli: -cut } });
        }
      }
      if (d > 0) {
        let got;
        if (al) {
          await VegBatch.updateOne({ id: batch.id }, { $inc: { inMilli: d } });
          undo.push(() => VegBatch.updateOne({ id: batch.id }, { $inc: { inMilli: -d } }));
          const m = await S.moveStock({ batchId: batch.id, qtyMilli: d, type: 'adjust_in', date, ref: arrRef, reason: why, by });
          undo.push(() => S.reverseMove(m.move.id, { reason: 'Bill edit not saved', by }));
          got = await take([{ batchId: batch.id, qtyMilli: d }], why);
        } else got = await take(await S.planParts({ itemId: l.itemId, grade: l.grade || '', batchId: '', qtyMilli: d }, settings, { override }), why);
        nowParts.push(...got.map(g => ({ ...g, pattiId: pl.addPatti })));
      }
      parts.set(l.lineId, nowParts.filter(p => p.qtyMilli > 0));
    }
    // ---- 3. Save the bill
    const done = await commit(parts, { freed: plan.filter(pl => pl.mode === 'remove' && pl.al).map(pl => ({ arrivalId: pl.arrival.id, lineId: pl.al.lineId })) });
    committed = true;
    // ---- 4. The rest: old stock of replaced lines, the arrivals, the Pattis
    for (const f of later) await f();
    const words = [];
    for (const pl of plan) {
      const { l, al } = pl;
      if (pl.mode === 'remove') words.push(`${l.itemName} ${kgT(l.qtyMilli)} kg removed`); else words.push(`${l.itemName} ${kgT(l.qtyMilli)} kg` + (pl.item ? ` → ${nameOf(pl.item)}` : '') + (pl.e.newQty !== l.qtyMilli ? ` → ${kgT(pl.e.newQty)} kg` : ''));
      const nowP = parts.get(l.lineId) || [];
      l.parts.forEach((p, k) => { if (live(p.pattiId) && (pl.mode === 'replace' || pl.mode === 'remove' || pl.cuts.has(k))) forPatti(p.pattiId).dropMoveIds.push(p.moveId); });
      for (const p of nowP) if (live(p.pattiId) && !l.parts.some(o => o.moveId === p.moveId)) forPatti(p.pattiId).addRefs.push({ invoiceId: i.id, moveId: p.moveId });
      if (al && pl.mode === 'remove') await require('../controllers/vegArrivalEntryController').lineFreed(i, pl.arrival.id, al.lineId, by, reason);
      else if (al) {
        const set = { 'lines.$[l].qtyMilli': al.qtyMilli + pl.d, 'lines.$[l].billedMilli': pl.e.newQty };
        if (pl.item) { set['lines.$[l].itemId'] = pl.item.id; set['lines.$[l].itemName'] = nameOf(pl.item); }
        await VegArrival.updateOne({ id: pl.arrival.id }, { $set: set, $push: { history: { kind: 'bill_edited', at: stamp(), by, reason: reason.slice(0, 200),
          changes: [`${l.itemName}: bill ${i.invoiceNo} ${kgT(l.qtyMilli)} kg` + (pl.item ? ` → ${nameOf(pl.item)}` : '') + (pl.e.newQty !== l.qtyMilli ? ` → ${kgT(pl.e.newQty)} kg` : '')] } } }, { arrayFilters: [{ 'l.lineId': al.lineId, 'l.invoiceId': i.id }] });
      }
    }
    const changedPattis = [];
    for (const [pid, t] of pattiOps) { const r = await FP.adjustSales(pid, { ...t, why: `Bill ${i.invoiceNo} edited: ${reason}` }, { by }); if (r) changedPattis.push(r); }
    return { done, words, pattis: changedPattis };
  } catch (e) {
    if (!committed) for (const u of undo.reverse()) { try { await u(); } catch (x) { /* left for an admin to check in the stock history */ } }
    throw e;
  }
}

module.exports = { run };
