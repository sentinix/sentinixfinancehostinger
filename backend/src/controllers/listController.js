// Simple name lists: collectors and payment modes share the same add/delete/archive rules.
const { Collector, PaymentMode, Block, Payment } = require('../models');
const { str, fail, need, ok } = require('../utils/http');
const { today } = require('../utils/dates');

// canArchive(name) answers an error message, or '' when the entry may be archived.
function listController(Model, label, inUse, canArchive) {
  return {
    add: async (req, res) => {
      const n = need(str(req.body.name), label + ' name is required');
      const old = await Model.findOne({ name: n }).lean();
      if (old) fail('That ' + label.toLowerCase() + (old.archived ? ' already exists and is archived. Restore it instead.' : ' already exists'));
      await Model.create({ name: n });
      ok(res);
    },
    remove: async (req, res) => {
      const n = req.params.name;
      if (!(await Model.exists({ name: n }))) fail(label + ' not found', 404);
      if ((await Model.countDocuments()) < 2) fail('Keep at least one ' + label.toLowerCase());
      if (await inUse(n)) fail('This ' + label.toLowerCase() + ' is in use');
      await Model.deleteOne({ name: n });
      ok(res);
    },
    // PUT /<list>/:name/archived { archived }: an archived entry is not offered for anything new.
    setArchived: async (req, res) => {
      const n = req.params.name;
      if (!(await Model.exists({ name: n }))) fail(label + ' not found', 404);
      if (typeof req.body.archived !== 'boolean') fail('Send archived: true or false');
      if (req.body.archived) { const why = await canArchive(n); if (why) fail(why); }
      await Model.updateOne({ name: n }, { $set: { archived: req.body.archived } });
      ok(res);
    }
  };
}

exports.collectors = listController(Collector, 'Collector', n => Block.exists({ collector: n }), async n => {
  const blocks = await Block.find({ collector: n, archived: { $ne: true } }).lean();
  return blocks.length ? `${n} still collects for ${blocks.map(b => b.name).join(', ')}. Give those blocks another collector first.` : '';
});
exports.modes = listController(PaymentMode, 'Payment mode', n => Payment.exists({ mode: n, date: today() }), async n =>
  ((await PaymentMode.countDocuments({ name: { $ne: n }, archived: { $ne: true } })) ? '' : 'Keep at least one payment mode active'));
