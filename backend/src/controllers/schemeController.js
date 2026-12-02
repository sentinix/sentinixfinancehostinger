const { Scheme, Chit } = require('../models');
const { findOr404 } = require('../services/dataService');
const { str, fail, need, ok } = require('../utils/http');

// Edits apply to new chits only; running chits keep the terms they started with.
function schemeBody(b) {
  const name = need(str(b.name), 'Scheme name is required'), amount = Number(b.amount), days = Math.round(Number(b.days)), deductionPct = Number(b.deductionPct);
  if (!(amount > 0) || !(days > 0)) fail('Enter a chit amount and number of days');
  if (amount % days !== 0) fail(`Chit amount must divide evenly by ${days} days`);
  if (!(deductionPct >= 0 && deductionPct <= 50)) fail('Deduction must be between 0 and 50%');
  return { name, amount, days, deductionPct };
}

exports.createScheme = async (req, res) => { await Scheme.create(schemeBody(req.body)); ok(res); };

exports.updateScheme = async (req, res) => {
  const body = schemeBody(req.body);
  await findOr404(Scheme, req.params.id, 'Scheme');
  await Scheme.updateOne({ id: req.params.id }, { $set: body }, { runValidators: true });
  ok(res);
};

// PUT /api/schemes/:id/archived  { archived }: an archived scheme is not offered for new chits (and the server
// refuses them); chits already started on it carry on unchanged. Restoring makes it available again.
exports.setArchived = async (req, res) => {
  const s = await findOr404(Scheme, req.params.id, 'Scheme');
  if (typeof req.body.archived !== 'boolean') fail('Send archived: true or false');
  await Scheme.updateOne({ id: s.id }, { $set: { archived: req.body.archived } });
  ok(res);
};

// A scheme that any chit was started on stays, so every member's chit can always be traced to its scheme.
exports.deleteScheme = async (req, res) => {
  const s = await findOr404(Scheme, req.params.id, 'Scheme');
  const n = await Chit.countDocuments({ schemeId: s.id });
  if (n) fail(`${n} chit${n === 1 ? ' was' : 's were'} started on this scheme, so it cannot be deleted. Archive it instead to stop new chits on it, or edit it: changes apply to new chits only.`);
  await Scheme.deleteOne({ id: s.id });
  ok(res);
};
