// The delete password: one password for the whole app that must be given for every delete (any DELETE request, and "Clear all data"),
// so a stray click cannot remove anything. Only a bcrypt hash is stored, on the settings document, and it is never sent to the browser.
const { Setting } = require('../models');
const { hashPassword, checkPassword } = require('./authService');

const MIN_LENGTH = 4;
const MAX_TRIES = 5, LOCK_MS = 15 * 60e3;
const tries = new Map(); // username -> { n, until }: wrong passwords in a row, so the password cannot be guessed by trying

const hashOf = async () => ((await Setting.findOne().select('deletePwHash').lean()) || {}).deletePwHash || '';
const isSet = async () => !!(await hashOf());
const verify = async pw => { const h = await hashOf(); return !h || (typeof pw === 'string' && pw.length > 0 && (await checkPassword(pw, h))); };

// Records a wrong attempt for `who`; answers how many minutes they are locked out for, or 0.
function failed(who) {
  const t = tries.get(who) || { n: 0, until: 0 };
  if (t.until && t.until <= Date.now()) { t.n = 0; t.until = 0; }
  t.n++;
  if (t.n >= MAX_TRIES) { t.until = Date.now() + LOCK_MS; t.n = 0; }
  tries.set(who, t);
  return t.until ? Math.ceil((t.until - Date.now()) / 60e3) : 0;
}
const lockedFor = who => { const t = tries.get(who); return t && t.until > Date.now() ? Math.ceil((t.until - Date.now()) / 60e3) : 0; };
const succeeded = who => tries.delete(who);

async function set(pw) { await Setting.updateOne({}, { $set: { deletePwHash: await hashPassword(pw) } }); }
async function clear() { await Setting.updateOne({}, { $set: { deletePwHash: '' } }); }

module.exports = { MIN_LENGTH, isSet, verify, set, clear, failed, lockedFor, succeeded };
