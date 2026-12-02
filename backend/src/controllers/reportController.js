// Reports. The other businesses send their whole state to the browser and are reported on there; the Thandal
// has years of payments, so this answers just one date range. Needs the 'reports' permission, and like every
// Thandal screen it holds only the shops the user may see.
const { Block, Member, Chit, Payment } = require('../models');
const { visibleBlockIds } = require('../services/scope');
const { fail } = require('../utils/http');

const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(Date.parse(s));
const MAX_DAYS = 3 * 366;

// GET /api/reports/daily?from=YYYY-MM-DD&to=YYYY-MM-DD (both days included)
exports.daily = async (req, res) => {
  const { from, to } = req.query;
  if (!isDate(from) || !isDate(to)) fail('Choose a from and to date');
  if (from > to) fail('The from date is after the to date');
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > MAX_DAYS) fail('Choose at most three years');

  const ids = await visibleBlockIds(req.user);
  const [blocks, members] = await Promise.all([
    Block.find(ids ? { id: { $in: ids } } : {}).lean(),
    Member.find(ids ? { blockId: { $in: ids } } : {}).lean()
  ]);
  const chits = await Chit.find(ids ? { memberId: { $in: members.map(m => m.id) } } : {}).lean();
  const mine = ids ? { chitId: { $in: chits.map(c => c.id) } } : {};
  const [paid, voided] = await Promise.all([
    Payment.find({ date: { $gte: from, $lte: to }, voided: { $ne: true }, ...mine }).sort({ date: 1, receiptNo: 1 }).lean(),
    Payment.find({ date: { $gte: from, $lte: to }, voided: true, ...mine }).sort({ date: 1, receiptNo: 1 }).lean()
  ]);

  const memberOf = Object.fromEntries(members.map(m => [m.id, m])), blockOf = Object.fromEntries(blocks.map(b => [b.id, b]));
  const chitOf = Object.fromEntries(chits.map(c => [c.id, c]));
  const who = chitId => { const c = chitOf[chitId] || {}, m = memberOf[c.memberId] || {};
    return { shopNo: m.shopNo || '', member: m.name || '', owner: m.owner || '', block: (blockOf[m.blockId] || {}).name || '', scheme: c.schemeName || '' }; };
  const row = p => ({ receiptNo: p.receiptNo, date: p.date, time: p.time, days: p.days, amount: p.amount, mode: p.mode, collector: p.collector, by: p.by || '', ...who(p.chitId) });

  res.json({
    from, to,
    payments: paid.map(row),
    voided: voided.map(p => ({ ...row(p), voidReason: p.voidReason, voidedBy: p.voidedBy, voidDate: p.voidDate })),
    handovers: chits.filter(c => c.handoverDate && c.handoverDate >= from && c.handoverDate <= to)
      .sort((a, b) => a.handoverDate.localeCompare(b.handoverDate))
      .map(c => ({ date: c.handoverDate, amount: c.amount, deductionPct: c.deductionPct, deduction: c.deduction, handover: c.handover, ...who(c.id) }))
  });
};
