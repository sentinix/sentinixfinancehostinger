const { Block, Collector, Member } = require('../models');
const { findOr404, isActive } = require('../services/dataService');
const { str, fail, need, ok } = require('../utils/http');

exports.createBlock = async (req, res) => {
  const name = need(str(req.body.name), 'Block name is required');
  const code = need(str(req.body.code).toUpperCase().slice(0, 4), 'Shop prefix is required');
  if (await Block.exists({ name })) fail('That block already exists');
  if (!(await isActive(Collector, req.body.collector))) fail('Choose an active collector');
  await Block.create({ name, code, collector: req.body.collector });
  ok(res);
};

exports.updateBlock = async (req, res) => {
  const b = await findOr404(Block, req.params.id, 'Block'), x = req.body, set = {};
  if (x.name !== undefined) {
    const n = need(str(x.name), 'Block name is required');
    if (await Block.exists({ name: n, id: { $ne: b.id } })) fail('That block already exists');
    set.name = n;
  }
  if (x.code !== undefined) set.code = need(str(x.code).toUpperCase().slice(0, 4), 'Shop prefix is required');
  if (x.collector !== undefined) {
    if (x.collector !== b.collector && !(await isActive(Collector, x.collector))) fail('Choose an active collector');
    set.collector = x.collector;
  }
  if (Object.keys(set).length) await Block.updateOne({ id: b.id }, { $set: set }, { runValidators: true });
  ok(res);
};

exports.deleteBlock = async (req, res) => {
  await findOr404(Block, req.params.id, 'Block');
  if (await Member.exists({ blockId: req.params.id })) fail('This block has members');
  if ((await Block.countDocuments()) < 2) fail('Keep at least one block');
  await Block.deleteOne({ id: req.params.id });
  ok(res);
};

// PUT /blocks/:id/archived { archived }: archive a block once no active shop is in it; restore needs its collector active.
exports.setArchived = async (req, res) => {
  const b = await findOr404(Block, req.params.id, 'Block');
  if (typeof req.body.archived !== 'boolean') fail('Send archived: true or false');
  if (req.body.archived) {
    const n = await Member.countDocuments({ blockId: b.id, archived: { $ne: true } });
    if (n) fail(`${n} shop${n === 1 ? ' is' : 's are'} still in ${b.name}. Archive them first.`);
    if (!(await Block.exists({ id: { $ne: b.id }, archived: { $ne: true } }))) fail('Keep at least one block active');
  } else if (!(await isActive(Collector, b.collector))) fail(`${b.name}'s collector ${b.collector} is archived. Restore the collector first.`);
  await Block.updateOne({ id: b.id }, { $set: { archived: req.body.archived } });
  ok(res);
};
