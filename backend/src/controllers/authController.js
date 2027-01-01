const { Role, User, Setting } = require('../models');
const { checkPassword, DUMMY_HASH, hashPassword, validatePassword, signTempToken, verifyTempToken, setSession, clearSession, publicUser } = require('../services/authService');
const T = require('../services/twoFactor');
const { findLogin } = require('../services/loginId');
const { fail, ok } = require('../utils/http');
const { DEFAULT_TENANT_ID, runWithTenant } = require('../services/tenancy');

const WRONG = 'Wrong username or password';

// Per-address limit on failed sign-ins. An account itself is never locked for wrong passwords (the business asked for no lock).
const ipFails = new Map(); const IP_MAX = 30, IP_WINDOW = 15 * 60e3;
function ipBlocked(ip) { const e = ipFails.get(ip); if (e && Date.now() - e.at > IP_WINDOW) { ipFails.delete(ip); return false; } return !!e && e.n >= IP_MAX; }
function ipFailed(ip) { const e = ipFails.get(ip); if (!e || Date.now() - e.at > IP_WINDOW) ipFails.set(ip, { n: 1, at: Date.now() }); else e.n++; }
setInterval(() => { const now = Date.now(); for (const [ip, e] of ipFails) if (now - e.at > IP_WINDOW) ipFails.delete(ip); }, IP_WINDOW).unref();

// Signs the person in: the HTTP-only session cookie, and what the browser may know about them.
async function session(req, res, user) {
  const role = await runWithTenant(user.tenantId || DEFAULT_TENANT_ID, () => Role.findOne({ id: user.roleId }).lean()); // roles are per organization; sign-in is before any request tenant exists
  const pu = publicUser(user, role);
  setSession(req, res, user);
  return { user: { ...pu, access: require('../services/officeHours').accessNow(user, { isAdmin: pu.isAdmin }) } };   // office hours and home access, as /auth/me gives them
}
const signedIn = user => User.updateOne({ id: user.id }, { $set: { failedLogins: 0, lockUntil: null, lastLoginAt: new Date() } });

// POST /api/auth/login  { identifier (username, email or phone), password }: the session cookie and { user }, or { requires2FA: true, tempToken } when an authenticator code is still needed.
exports.login = async (req, res) => {
  const ip = req.ip || 'unknown';
  if (ipBlocked(ip)) fail('Too many failed sign-ins from this device. Try again in 15 minutes.', 429);
  const typed = String(req.body.identifier || req.body.username || '').trim().slice(0, 120), password = String(req.body.password || '');
  if (!typed || !password) fail('Enter your username and password');

  const user = await findLogin(typed, '+passwordHash +tokenVersion');
  if (!user) { await checkPassword(password, DUMMY_HASH); ipFailed(ip); fail(WRONG, 401); }
  if (!(await checkPassword(password, user.passwordHash))) {   // wrong password: counted (shown to the admin), never a lock; a lock left from before is ignored
    ipFailed(ip);
    await User.updateOne({ id: user.id }, { $inc: { failedLogins: 1 }, $set: { lockUntil: null } });
    fail(WRONG, 401);
  }
  if (!user.active) fail('This account has been disabled. Ask your administrator.', 403);
  if (user.twoFactorEnabled) return res.json({ requires2FA: true, tempToken: signTempToken(user) });
  await signedIn(user);
  res.json(await session(req, res, user));
};

// Takes a 6-digit code (once: the same code never works twice) or, when allowed, a recovery code (which is then used up).
async function takeCode(user, code, { backup = true } = {}) {
  if (T.blocked(user.id)) fail('Too many wrong codes. Try again in 15 minutes.', 429);
  const step = T.stepOf(code, user.twoFactorSecret);
  if (step && (await User.updateOne({ id: user.id, twoFactorEnabled: true, twoFactorStep: { $lt: step } }, { $set: { twoFactorStep: step } })).modifiedCount) { T.passed(user.id); return { backup: false }; }
  const hash = backup && !step ? await T.matchBackup(code, user.backupCodes) : '';
  if (hash && (await User.updateOne({ id: user.id, twoFactorEnabled: true, backupCodes: hash }, { $pull: { backupCodes: hash } })).modifiedCount) { T.passed(user.id); return { backup: true, left: user.backupCodes.length - 1 }; }
  T.failed(user.id);
  fail(step ? 'This code was already used. Wait for the next one.' : 'Wrong code. Check the app and try again.', 401, { code: 'wrong_2fa' });
}
const SECRETS = '+passwordHash +tokenVersion +twoFactorSecret +twoFactorStep +backupCodes';

// POST /api/auth/2fa/verify-login { tempToken, code }: the second step of signing in. code: 6 digits from the app, or a recovery code.
exports.verifyLogin = async (req, res) => {
  const ip = req.ip || 'unknown', again = () => fail('That took too long. Enter your password again.', 401, { code: 'start_again' });
  if (ipBlocked(ip)) fail('Too many failed sign-ins from this device. Try again in 15 minutes.', 429);
  let claims;
  try { claims = verifyTempToken(req.body.tempToken); } catch (e) { again(); }
  const user = await User.findOne({ id: claims.sub }).select(SECRETS).lean();
  if (!user || !user.active || !user.twoFactorEnabled || (user.tokenVersion || 0) !== claims.v) again();
  let used;
  try { used = await takeCode(user, req.body.code); } catch (e) { ipFailed(ip); throw e; }
  await signedIn(user);
  res.json({ ...(await session(req, res, user)), ...(used.backup ? { backupCodesLeft: used.left } : {}) });
};

const mine = req => User.findOne({ id: req.user.id }).select(SECRETS).lean();
exports.ownerOnly = (req, res, next) => { if (!req.user.isAdmin) fail('Only the Owner can use an authenticator app', 403); next(); };

// POST /api/auth/2fa/setup: a new secret, as a QR code and as text, under the business name of Settings and the Owner's own name. Nothing changes at sign-in until a code from the app is given to /enable.
exports.setup2fa = async (req, res) => {
  const u = await mine(req);
  if (u.twoFactorEnabled) fail('The authenticator app is already on. Turn it off first to set up another phone.', 409);
  const setting = await Setting.findOne().select('business').lean(), names = T.names(setting && setting.business, u), secret = T.newSecret();
  const r = await User.updateOne({ id: u.id, twoFactorEnabled: { $ne: true } }, { $set: { twoFactorSecret: secret, twoFactorStep: 0 } });
  if (!r.matchedCount) fail('The authenticator app is already on', 409);
  res.set('Cache-Control', 'no-store').json({ qrImageUrl: await T.qrImage(names, secret), manualSecret: secret, ...names });
};

// POST /api/auth/2fa/enable { code }: turns it on and gives the 8 recovery codes, this once. Every other device is signed out.
exports.enable2fa = async (req, res) => {
  const u = await mine(req);
  if (u.twoFactorEnabled) fail('The authenticator app is already on', 409);
  if (!u.twoFactorSecret) fail('Scan the QR code first');
  if (T.blocked(u.id)) fail('Too many wrong codes. Try again in 15 minutes.', 429);
  const step = T.stepOf(req.body.code, u.twoFactorSecret);
  if (!step) { T.failed(u.id); fail('Wrong code. Check the app and try again.'); }
  T.passed(u.id);
  const { codes, hashes } = await T.newBackupCodes();
  const r = await User.updateOne({ id: u.id, twoFactorEnabled: { $ne: true }, twoFactorSecret: u.twoFactorSecret }, { $set: { twoFactorEnabled: true, twoFactorStep: step, backupCodes: hashes }, $inc: { tokenVersion: 1 } });
  if (!r.modifiedCount) fail('The QR code changed meanwhile. Start again.', 409);
  res.locals.audit = { entityId: u.id, next: { twoFactorEnabled: true } };
  res.set('Cache-Control', 'no-store').json({ ...(await session(req, res, await User.findOne({ id: u.id }).select('+tokenVersion').lean())), backupCodes: codes });
};

// POST /api/auth/2fa/disable { password, code }: needs both, so a phone or computer left open cannot turn it off.
exports.disable2fa = async (req, res) => {
  const u = await mine(req);
  if (!u.twoFactorEnabled) fail('The authenticator app is not on', 409);
  if (!(await checkPassword(String(req.body.password || ''), u.passwordHash))) fail('Current password is wrong');
  try { await takeCode(u, req.body.code); } catch (e) { if (e.status === 401) e.status = 400; throw e; }   // not a 401: the person stays signed in
  await User.updateOne({ id: u.id }, { $set: { twoFactorEnabled: false, twoFactorSecret: '', twoFactorStep: 0, backupCodes: [] }, $inc: { tokenVersion: 1 } });
  res.locals.audit = { entityId: u.id, previous: { twoFactorEnabled: true }, next: { twoFactorEnabled: false } };
  res.json(await session(req, res, await User.findOne({ id: u.id }).select('+tokenVersion').lean()));
};

// GET /api/auth/me
exports.me = (req, res) => { const { tenantId, ...user } = req.user; res.json({ user }); }; // the tenant is the server's business

// POST /api/auth/password  { currentPassword, newPassword }: signs out other devices, keeps this one signed in.
exports.changePassword = async (req, res) => {
  const user = await User.findOne({ id: req.user.id }).select('+passwordHash +tokenVersion');
  if (!(await checkPassword(String(req.body.currentPassword || ''), user.passwordHash))) fail('Current password is wrong');
  const pw = validatePassword(req.body.newPassword, user.username);
  if (await checkPassword(pw, user.passwordHash)) fail('Choose a password different from the current one');
  await User.updateOne({ id: user.id }, { $set: { passwordHash: await hashPassword(pw), mustChangePassword: false }, $inc: { tokenVersion: 1 } });
  res.json(await session(req, res, await User.findOne({ id: user.id }).select('+tokenVersion').lean()));
};

// POST /api/auth/logout: forgets this browser.
exports.logout = (req, res) => { clearSession(req, res); ok(res); };

// POST /api/auth/logout-all: every session so far stops working, on every device.
exports.logoutAll = async (req, res) => {
  await User.updateOne({ id: req.user.id }, { $inc: { tokenVersion: 1 } });
  clearSession(req, res);
  ok(res);
};
