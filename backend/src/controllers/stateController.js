const { Block, Scheme, Member, Chit, Payment, DayClose } = require('../models');
const { PUBLIC, getSettings, collectorNames, modeNames } = require('../services/dataService');
const { visibleBlockIds } = require('../services/scope');
const { stateView } = require('../services/calc');
const { today, addDays } = require('../utils/dates');

const LIVE = { voided: { $ne: true } }; // void receipts stay on record but never count

// GET /api/state: everything the screens need, with dues calculated for today.
// Without the 'allshops' permission it holds only the shops in the user's own blocks.
exports.getState = async (req, res) => {
  const t = today(), from = addDays(t, -13), sorted = q => q.select(PUBLIC).sort({ _id: 1 }).lean();
  const ids = await visibleBlockIds(req.user);
  const [allBlocks, members] = await Promise.all([sorted(Block.find()), sorted(Member.find(ids ? { blockId: { $in: ids } } : {}).select('-history'))]);
  // Each chit carries its running total of days paid (kept in step by collect and void), so no payment is recounted here.
  const chits = await Chit.find(ids ? { memberId: { $in: members.map(m => m.id) } } : {}).select(PUBLIC + ' -history').sort({ _id: 1 }).lean();
  const mine = ids ? { chitId: { $in: chits.map(c => c.id) } } : {};
  const [settings, collectors, modes, archivedCollectors, archivedModes, schemes, todayPayments, voidedToday, trend, dc] = await Promise.all([
    getSettings(), collectorNames(), modeNames(), collectorNames(true), modeNames(true), sorted(Scheme.find()),
    sorted(Payment.find({ date: t, ...LIVE, ...mine }).select('-history')),
    sorted(Payment.find({ voided: true, voidDate: t, ...mine }).select('-history')),
    Payment.aggregate([{ $match: { date: { $gte: from }, ...LIVE, ...mine } }, { $group: { _id: '$date', amount: { $sum: '$amount' } } }]),
    DayClose.find({ date: t }).lean()
  ]);
  const paidByChit = {};
  for (const c of chits) { paidByChit[c.id] = c.paidDays || 0; delete c.paidDays; }
  res.json(stateView({
    t, settings, collectors, modes, archivedCollectors, archivedModes, schemes, members, chits, todayPayments, voidedToday, paidByChit,
    blocks: ids ? allBlocks.filter(b => ids.includes(b.id)) : allBlocks,
    scope: ids ? 'mine' : 'all',
    trendSums: Object.fromEntries(trend.map(x => [x._id, x.amount])),
    dayClose: Object.fromEntries(dc.map(x => [x.collector, x.received]))
  }));
};
