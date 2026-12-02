const { Role, User } = require('../models');
const { checkPassword, DUMMY_HASH, hashPassword, validatePassword, signToken, publicUser } = require('../services/authService');
const { fail, ok } = require('../utils/http');
const { DEFAULT_TENANT_ID, runWithTenant } = require('../services/tenancy');

const WRONG = 'Wrong username or password';

// Per-address limit on failed sign-ins. An account itself is never locked for wrong passwords (the business asked for no lock).
const ipFails = new Map(); const IP_MAX = 30, IP_WINDOW = 15 * 60e3;
function ipBlocked(ip) { const e = ipFails.get(ip); if (e && Date.now() - e.at > IP_WINDOW) { ipFails.delete(ip); return false; } return !!e && e.n >= IP_MAX; }
function ipFailed(ip) { const e = ipFails.get(ip); if (!e || Date.now() - e.at > IP_WINDOW) ipFails.set(ip, { n: 1, at: Date.now() }); else e.n++; }
setInterval(() => { const now = Date.now(); for (const [ip, e] of ipFails) if (now - e.at > IP_WINDOW) ipFails.delete(ip); }, IP_WINDOW).unref();

async function session(user) {
  const role = await runWithTenant(user.tenantId || DEFAULT_TENANT_ID, () => Role.findOne({ id: user.roleId }).lean()); // roles are per organization; sign-in is before any request tenant exists
  const pu = publicUser(user, role);
  return { token: signToken(user), user: { ...pu, access: require('../services/officeHours').accessNow(user, { isAdmin: pu.isAdmin }) } };   // office hours and home access, as /auth/me gives them
}

// POST /api/auth/login  { username, password }
exports.login = async (req, res) => {
  const ip = req.ip || 'unknown';
  if (ipBlocked(ip)) fail('Too many failed sign-ins from this device. Try again in 15 minutes.', 429);
  const username = String(req.body.username || '').trim().toLowerCase().slice(0, 32);
  const password = String(req.body.password || '');
  if (!username || !password) fail('Enter your username and password');

  const user = await User.findOne({ username }).select('+passwordHash +tokenVersion +failedLogins +lockUntil');
  if (!user) { await checkPassword(password, DUMMY_HASH); ipFailed(ip); fail(WRONG, 401); }
  if (!(await checkPassword(password, user.passwordHash))) {   // wrong password: counted (shown to the admin), never a lock; a lock left from before is ignored
    ipFailed(ip);
    await User.updateOne({ id: user.id }, { $inc: { failedLogins: 1 }, $set: { lockUntil: null } });
    fail(WRONG, 401);
  }
  if (!user.active) fail('This account has been disabled. Ask your administrator.', 403);
  await User.updateOne({ id: user.id }, { $set: { failedLogins: 0, lockUntil: null, lastLoginAt: new Date() } });
  res.json(await session(user.toObject({ transform: false })));
};

// GET /api/auth/me
exports.me = (req, res) => { const { tenantId, ...user } = req.user; res.json({ user }); }; // the tenant is the server's business

// POST /api/auth/password  { currentPassword, newPassword }: signs out other devices, returns a fresh token.
exports.changePassword = async (req, res) => {
  const user = await User.findOne({ id: req.user.id }).select('+passwordHash +tokenVersion');
  if (!(await checkPassword(String(req.body.currentPassword || ''), user.passwordHash))) fail('Current password is wrong');
  const pw = validatePassword(req.body.newPassword, user.username);
  if (await checkPassword(pw, user.passwordHash)) fail('Choose a password different from the current one');
  await User.updateOne({ id: user.id }, { $set: { passwordHash: await hashPassword(pw), mustChangePassword: false }, $inc: { tokenVersion: 1 } });
  res.json(await session(await User.findOne({ id: user.id }).lean()));
};

// POST /api/auth/logout-all: every token issued so far stops working, on every device.
exports.logoutAll = async (req, res) => {
  await User.updateOne({ id: req.user.id }, { $inc: { tokenVersion: 1 } });
  ok(res);
};
