// Every route after /auth/login needs a valid token. requirePermission() then checks the role.
const { Role, User, Tenant } = require('../models');
const { DEFAULT_TENANT_ID, runWithTenant } = require('../services/tenancy');
const { verifyToken, publicUser, sessionOf } = require('../services/authService');
const { HttpError } = require('../utils/http');
const OH = require('../services/officeHours');
const env = require('../config/env');

// Routes a user may still call while they are being made to change a temporary password.
// A change is taken only from this app's own pages: the browser says where a request comes from, and a page on any other site cannot change that.
function sameSiteOnly(req, res, next) {
  const from = req.get('sec-fetch-site');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && from && !['same-origin', 'none'].includes(from) && !env.CORS_ORIGIN.includes(req.get('origin') || '')) throw new HttpError('This request came from another website', 403);
  next();
}
const ALLOWED_BEFORE_PASSWORD_CHANGE = ['/auth/me', '/auth/password', '/auth/logout-all'];

async function requireAuth(req, res, next) {
  const token = sessionOf(req);   // the HTTP-only cookie, and nothing else
  if (!token) throw new HttpError('Please sign in', 401);
  let claims;
  try { claims = verifyToken(token); } catch (e) {
    throw new HttpError(e.name === 'TokenExpiredError' ? 'Your session has ended. Please sign in again.' : 'Please sign in', 401);
  }
  const user = await User.findOne({ id: claims.sub }).lean();
  // tokenVersion changes when the password is changed or reset, or on "sign out everywhere".
  if (!user || !user.active || (user.tokenVersion || 0) !== claims.v) throw new HttpError('Your session has ended. Please sign in again.', 401);
  // The user's own organization decides which records they can reach. It comes from the database, never from the request.
  const tenantId = user.tenantId || DEFAULT_TENANT_ID;
  const role = await runWithTenant(tenantId, () => Role.findOne({ id: user.roleId }).lean()); // roles belong to an organization too
  const tenant = await Tenant.findOne({ id: tenantId }).select('status').lean();
  if (!tenant) throw new HttpError('Your organization was not found. Contact support.', 403);
  if (tenant.status !== 'active') throw new HttpError('Your organization is suspended. Contact support.', 403);
  req.user = { ...publicUser(user, role), tenantId }; // tenantId stays on the server: /auth/me does not send it
  if (req.user.mustChangePassword && !ALLOWED_BEFORE_PASSWORD_CHANGE.includes(req.path)) throw new HttpError('Choose a new password to continue', 403);
  // Office hours and home access, read fresh on every request (never from the token or the browser): outside office hours only the home menus are open.
  const access = OH.accessNow(user, { isAdmin: req.user.isAdmin });
  req.user.access = access;
  const ok = OH.allowed(access, req.method, req.path);
  if (!ok.ok) throw new HttpError(`Access denied: outside your office hours (${access.start}–${access.end}, ${access.tz}) only the menus enabled for home access are open. Ask your administrator.`, 403, { code: 'out_of_hours', area: ok.area || '' });
  runWithTenant(tenantId, next, { id: req.user.id, username: req.user.username, name: req.user.name || req.user.username }); // everything after this, including the controllers, runs for this tenant only
}

// requirePermission('masters') or requirePermission('settings', 'data'): any one of them is enough.
const requirePermission = (...keys) => (req, res, next) => {
  if (!req.user) throw new HttpError('Please sign in', 401);
  if (!keys.some(k => req.user.permissions.includes(k))) throw new HttpError('You do not have permission to do this', 403);
  next();
};

// Every delete (any DELETE request, and "Clear all data") needs the delete password once one is set in Options: sent as the
// X-Delete-Password header. The browser asks for it when the server answers { code: 'delete_password' } and sends the request again.
const deletePassword = require('../services/deletePassword');
async function requireDeletePassword(req, res, next) {
  const guarded = req.method === 'DELETE' || (req.method === 'POST' && req.path === '/reset');
  if (!guarded || !(await deletePassword.isSet())) return next();
  const who = req.user.username, locked = deletePassword.lockedFor(who);
  if (locked) return res.status(429).json({ error: `Too many wrong delete passwords. Try again in ${locked} minute${locked === 1 ? '' : 's'}.`, code: 'delete_password_locked' });
  const given = req.get('x-delete-password');
  if (given && (await deletePassword.verify(given))) { deletePassword.succeeded(who); return next(); }
  if (given) { const wait = deletePassword.failed(who); if (wait) return res.status(429).json({ error: `Too many wrong delete passwords. Try again in ${wait} minutes.`, code: 'delete_password_locked' }); }
  res.status(403).json({ error: given ? 'Wrong delete password' : 'Enter the delete password to delete this', code: 'delete_password', wrong: !!given });
}

module.exports = { sameSiteOnly, requireAuth, requirePermission, requireDeletePassword };
