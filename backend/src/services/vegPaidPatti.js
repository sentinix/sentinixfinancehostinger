// An arrival line's paidPattiId names the farmer's Patti that pays for it. A Patti that is cancelled or deleted no longer pays for anything, so a
// link left to one (from before a fix, or a step that did not finish) is cleared, on the record and in the arrivals passed in: the line is then
// free to go in a Patti again and is no longer shown as "In Patti". Returns the ids of the confirmed Pattis among the links.
const { VegArrival, VegPatti } = require('../models');

async function healPaidPatti(arrivals) {
  const list = (arrivals || []).filter(Boolean), ids = [...new Set(list.flatMap(a => (a.lines || []).map(l => l.paidPattiId)).filter(Boolean))];
  if (!ids.length) return new Set();
  const live = new Set((await VegPatti.find({ id: { $in: ids }, status: 'confirmed' }).select('id').lean()).map(p => p.id));
  const stale = ids.filter(id => !live.has(id));
  if (stale.length) {
    await VegArrival.updateMany({ id: { $in: list.map(a => a.id) }, 'lines.paidPattiId': { $in: stale } }, { $set: { 'lines.$[l].paidPattiId': '' } }, { arrayFilters: [{ 'l.paidPattiId': { $in: stale } }] });
    for (const a of list) for (const l of a.lines || []) if (l.paidPattiId && !live.has(l.paidPattiId)) l.paidPattiId = '';
  }
  return live;
}

module.exports = { healPaidPatti };
