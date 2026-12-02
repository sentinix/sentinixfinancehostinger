const { Setting, Collector, DayClose, AuditLog } = require('../models');
const { clearData } = require('../services/dataService');
const deletePassword = require('../services/deletePassword');
const { today } = require('../utils/dates');
const { str, fail, need, ok } = require('../utils/http');

// POST /api/dayclose  { collector, received }
exports.dayClose = async (req, res) => {
  const collector = String(req.body.collector || '');
  if (!(await Collector.exists({ name: collector }))) fail('Unknown collector');
  await DayClose.updateOne({ date: today(), collector }, { $set: { received: !!req.body.received } }, { upsert: true });
  ok(res);
};

// PUT /api/settings  { business, lateFee, deductionPct, prefix }
exports.updateSettings = async (req, res) => {
  const b = req.body, set = {};
  if (b.lateFee !== undefined) { const n = Number(b.lateFee); if (!(n >= 0)) fail('Late fee must be 0 or more'); set.lateFee = n; }
  if (b.deductionPct !== undefined) { const n = Number(b.deductionPct); if (!(n >= 0 && n <= 50)) fail('Deduction must be between 0 and 50%'); set.deductionPct = n; }
  if (b.prefix !== undefined) set.prefix = need(str(b.prefix).slice(0, 6), 'Receipt prefix is required');
  if (b.business !== undefined) set.business = need(str(b.business), 'Business name is required');
  if (Object.keys(set).length) await Setting.updateOne({}, { $set: set }, { runValidators: true });
  ok(res);
};

const BACKUP_MINUTES = 30;
const plain = v => String(v == null ? '' : v).trim().replace(/\s+/g, ' ').toLowerCase();

// POST /api/reset  { empty: true, confirm: '<business name>' }: clears Thandal members, chits and payments.
// Two guards against a slip: the business name must be typed, and the same user must have downloaded
// a full backup in the last half hour, so what is cleared can always be put back.
exports.reset = async (req, res) => {
  if (req.body.empty !== true) fail('Send { "empty": true } to clear all data. Sample data is no longer available.');
  const s = await Setting.findOne().lean();
  if (plain(req.body.confirm) !== plain(s && s.business)) fail(`Type the business name, ${s ? s.business : ''}, to confirm`);
  const since = new Date(Date.now() - BACKUP_MINUTES * 60e3);
  if (!(await AuditLog.exists({ route: '/backup', by: req.user.username, at: { $gte: since } })))
    fail(`Download a full backup first. Clear all data is allowed for ${BACKUP_MINUTES} minutes after your backup.`, 409);
  await clearData();
  ok(res);
};

// PUT /api/settings/delete-password  { currentPassword?, newPassword }: set, change or (newPassword: '') remove the delete password.
// Changing or removing one that is set needs the current one. The passwords are never written to the activity log.
exports.setDeletePassword = async (req, res) => {
  const cur = String(req.body.currentPassword || ''), next = String(req.body.newPassword == null ? '' : req.body.newPassword);
  const who = req.user.username, locked = deletePassword.lockedFor(who);
  if (locked) fail(`Too many wrong passwords. Try again in ${locked} minute${locked === 1 ? '' : 's'}.`, 429);
  if (await deletePassword.isSet()) {
    if (!(await deletePassword.verify(cur))) { deletePassword.failed(who); fail('The current delete password is wrong', 403); }
    deletePassword.succeeded(who);
  }
  if (next === '') { await deletePassword.clear(); res.locals.audit = { deletePassword: 'removed' }; return ok(res, { deletePassword: false }); }
  if (next.length < deletePassword.MIN_LENGTH) fail(`The delete password needs at least ${deletePassword.MIN_LENGTH} characters`);
  if (next.length > 72) fail('The delete password can be at most 72 characters'); // bcrypt reads no more
  await deletePassword.set(next);
  res.locals.audit = { deletePassword: 'set' };
  ok(res, { deletePassword: true });
};
