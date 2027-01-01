const { Role, User, Collector } = require('../models');
const { ADMIN_ROLE_ID, FIELD_COLLECTOR_ROLE_ID, COLLECT_FOR } = require('../config/permissions');
const { checkPassword, hashPassword, validatePassword, permissionsOf } = require('../services/authService');
const { str, fail, need, ok } = require('../utils/http');
const T = require('../services/twoFactor');

const { MAIN_ROLES } = require('../config/permissions');
const { readLoginId, isTaken, usernameFor } = require('../services/loginId');

// role: 'OWNER' | 'MANAGER' | 'CASHIER' names the same thing as roleId.
const roleIdOf = b => { if (b.role === undefined || b.role === '') return b.roleId; const r = MAIN_ROLES[String(b.role).toUpperCase()]; return r ? r.id : fail('The role is OWNER, MANAGER or CASHIER'); };

// Someone who is not an administrator can only hand out roles whose permissions they hold themselves,
// so a user manager cannot make themselves (or a friend) more powerful than they are.
function assertCanGrant(actor, role) {
  if (actor.isAdmin) return;
  if (role.id === ADMIN_ROLE_ID) fail('Only the Owner can give the Owner role', 403);
  const missing = permissionsOf(role).filter(k => !actor.permissions.includes(k));
  if (missing.length) fail('You cannot give a role with permissions you do not have yourself', 403);
}
// A Field Collector's permissions are the collect permission of each business chosen on the user, so it is checked with those.
const asGranted = (role, collectFor) => (role && role.id === FIELD_COLLECTOR_ROLE_ID ? { ...role, permissions: permissionsOf(role, { collectFor }) } : role);
function readCollectFor(list) {
  const v = Object.keys(COLLECT_FOR).filter(b => (Array.isArray(list) ? list : []).includes(b));
  if (!v.length) fail('Choose what this collector collects for: Chit or Finance');
  return v;
}
async function roleOr400(roleId) {
  const role = await Role.findOne({ id: String(roleId || '') }).lean();
  return role || fail('Choose a role');
}
// A collector to link: an active one, or the one the user already has (it may since have been archived).
async function collectorOrEmpty(name, current) {
  const n = str(name);
  if (n && n !== current && !(await Collector.exists({ name: n, archived: { $ne: true } }))) fail('Choose an active collector');
  return n;
}
// Users belong to an organization (tenant). Every lookup here is limited to the signed-in user's own, so one organization's
// administrator can never see, change or delete another's users. (Usernames stay unique across all organizations, since
// sign-in finds the account by username.)
async function otherActiveAdmins(tenantId, userId) {
  return User.countDocuments({ tenantId, roleId: ADMIN_ROLE_ID, active: true, id: { $ne: userId } });
}
async function targetFor(actor, id) {
  const user = await User.findOne({ tenantId: actor.tenantId, id: String(id || '') }).lean();
  if (!user) fail('User not found', 404);
  assertCanGrant(actor, asGranted(await Role.findOne({ id: user.roleId }).lean(), user.collectFor) || { id: '', permissions: [] }); // cannot touch someone more powerful
  return user;
}

// Whether the actor could hand out this role (and so manage the people who hold it). Only the Owner sees everyone; a Finance Admin
// sees only the staff whose permissions they hold themselves.
const canGrant = (actor, role) => { try { assertCanGrant(actor, role); return true; } catch (e) { return false; } };

// GET /api/users: the users the signed-in user may manage.
exports.list = async (req, res) => {
  const [users, roles] = await Promise.all([User.find({ tenantId: req.user.tenantId }).sort({ _id: 1 }), Role.find().lean()]);
  const byId = new Map(roles.map(r => [r.id, r]));
  const now = new Date();
  const mine = users.filter(u => u.id === req.user.id || canGrant(req.user, asGranted(byId.get(u.roleId), u.collectFor) || { id: '', permissions: [] }));
  const OH = require('../services/officeHours');
  res.json({ users: mine.map(u => ({ ...u.toJSON(), roleName: (byId.get(u.roleId) || {}).name || 'No role', locked: !!(u.lockUntil && u.lockUntil > now),
    accessNow: OH.accessNow(u, { isAdmin: u.roleId === ADMIN_ROLE_ID }, now) })), areas: OH.AREAS.map(([key, label]) => ({ key, label })), accessDefaults: OH.DEFAULTS });
};

// ---------------- Employee access control: office hours and home access (services/officeHours). The rules are kept on the user and checked on the server
// for every request; nothing here looks at the network or the employee's place.

// PUT /api/users/:id/access { enforce, days: [0..6], start: 'HH:MM', end: 'HH:MM', tz, homeAreas: [area] }: the employee's office hours and the menus open outside them.
exports.setAccess = async (req, res) => {
  const OH = require('../services/officeHours'), u = await targetFor(req.user, req.params.id);
  const next = OH.cleanSettings(req.body || {}, fail), at = new Date().toISOString(), prev = u.access || {};
  await User.updateOne({ tenantId: req.user.tenantId, id: u.id }, { $set: { access: { ...prev, ...next, updatedBy: req.user.username, updatedAt: at } } });
  res.locals.audit = { entityId: u.id, previous: { username: u.username, access: { enforce: !!prev.enforce, days: prev.days, start: prev.start, end: prev.end, tz: prev.tz, homeAreas: prev.homeAreas } },
    next: { username: u.username, access: next } };
  const fresh = await User.findOne({ tenantId: req.user.tenantId, id: u.id }).lean();
  res.json({ ok: true, access: fresh.access, accessNow: OH.accessNow(fresh, { isAdmin: fresh.roleId === ADMIN_ROLE_ID }) });
};
// POST /api/users/:id/access/exception { hours (1–72), reason }: everything the role allows, outside office hours too, until the time it runs out. { end: true } ends it now.
exports.accessException = async (req, res) => {
  const OH = require('../services/officeHours'), u = await targetFor(req.user, req.params.id), b = req.body || {}, prev = u.access || {};
  let set;
  if (b.end) set = { exceptionUntil: '', exceptionReason: '', exceptionBy: '' };
  else {
    const hours = Number(b.hours), reason = str(b.reason).slice(0, 200);
    if (!(hours >= 1 && hours <= 72)) fail('Give the exception for 1 to 72 hours');
    if (reason.length < 5) fail('Give the reason for the exception (at least 5 letters)');
    set = { exceptionUntil: new Date(Date.now() + Math.round(hours * 3600e3)).toISOString(), exceptionReason: reason, exceptionBy: req.user.username };
  }
  await User.updateOne({ tenantId: req.user.tenantId, id: u.id }, { $set: { access: { ...OH.DEFAULTS, ...prev, ...set } } });
  res.locals.audit = { entityId: u.id, previous: { username: u.username, exceptionUntil: prev.exceptionUntil || '' }, next: { username: u.username, ...set } };
  const fresh = await User.findOne({ tenantId: req.user.tenantId, id: u.id }).lean();
  res.json({ ok: true, access: fresh.access, accessNow: OH.accessNow(fresh, { isAdmin: fresh.roleId === ADMIN_ROLE_ID }) });
};

// POST /api/users  { name, identifier (or username), password, role or roleId, collector, collectFor (a Field Collector: ['chit', 'finance']) }
exports.create = async (req, res) => {
  const b = req.body;
  const loginId = readLoginId(b.identifier || b.username);
  if (await isTaken(loginId)) fail('That sign-in ID is taken');
  const username = await usernameFor(loginId, b.name), role = await roleOr400(roleIdOf(b)), collectFor = role.id === FIELD_COLLECTOR_ROLE_ID ? readCollectFor(b.collectFor) : [];
  assertCanGrant(req.user, asGranted(role, collectFor));
  const user = await User.create({
    collectFor,
    name: str(b.name) || username, username, ...(loginId === username ? {} : { identifier: loginId }), roleId: role.id, tenantId: req.user.tenantId,
    passwordHash: await hashPassword(validatePassword(b.password, username)),
    collector: await collectorOrEmpty(b.collector),
    mustChangePassword: b.mustChangePassword !== false   // the new user picks their own password on first sign-in
  });
  res.locals.audit = { entityId: user.id, next: { username, name: user.name, roleId: user.roleId, collector: user.collector, collectFor } };
  ok(res, { user: user.toJSON() });
};

// PUT /api/users/:id  { name, identifier, role or roleId, collector, collectFor, active }
exports.update = async (req, res) => {
  const u = await targetFor(req.user, req.params.id), b = req.body, set = {}, self = u.id === req.user.id;
  if (b.name !== undefined) set.name = need(str(b.name), 'Name is required');
  if (b.role !== undefined) b.roleId = roleIdOf(b);
  let unset = null;
  if (b.identifier !== undefined) {
    const loginId = readLoginId(b.identifier);
    if (loginId !== (u.identifier || u.username)) {
      if (await isTaken(loginId, u.id)) fail('That sign-in ID is taken');
      if (loginId === u.username) unset = { identifier: 1 }; else set.identifier = loginId;
    }
  }
  if (b.collector !== undefined) set.collector = await collectorOrEmpty(b.collector, u.collector);
  const roleId = b.roleId !== undefined ? String(b.roleId) : u.roleId;
  if (roleId === FIELD_COLLECTOR_ROLE_ID && (b.collectFor !== undefined || roleId !== u.roleId)) {
    set.collectFor = readCollectFor(b.collectFor !== undefined ? b.collectFor : u.collectFor);
    if (self) fail('You cannot change what you collect for');
    assertCanGrant(req.user, asGranted(await roleOr400(roleId), set.collectFor));
  } else if (roleId !== FIELD_COLLECTOR_ROLE_ID && u.roleId === FIELD_COLLECTOR_ROLE_ID) set.collectFor = [];
  if (b.roleId !== undefined && b.roleId !== u.roleId) {
    if (self) fail('You cannot change your own role');
    const role = await roleOr400(b.roleId);
    assertCanGrant(req.user, asGranted(role, set.collectFor || u.collectFor));
    if (u.roleId === ADMIN_ROLE_ID && u.active && !(await otherActiveAdmins(req.user.tenantId, u.id))) fail('Keep at least one active administrator');
    set.roleId = role.id;
  }
  if (b.active !== undefined && !!b.active !== u.active) {
    if (self) fail('You cannot disable your own account');
    if (!b.active && u.roleId === ADMIN_ROLE_ID && !(await otherActiveAdmins(req.user.tenantId, u.id))) fail('Keep at least one active administrator');
    set.active = !!b.active;
  }
  const update = { $set: set, ...(unset ? { $unset: unset } : {}) };
  if (set.active === false || set.roleId) update.$inc = { tokenVersion: 1 }; // sign them out now
  if (Object.keys(set).length || unset) {
    await User.updateOne({ id: u.id }, update, { runValidators: true });
    res.locals.audit = { username: u.username, previous: Object.fromEntries(Object.keys(set).map(k => [k, u[k]])), next: set };
  }
  ok(res);
};

// POST /api/users/:id/password  { password }: set a temporary password, unlock, sign out everywhere.
exports.resetPassword = async (req, res) => {
  const u = await targetFor(req.user, req.params.id);
  if (u.id === req.user.id) fail('Use My account to change your own password');
  const pw = validatePassword(req.body.password, u.username);
  await User.updateOne({ id: u.id }, {
    $set: { passwordHash: await hashPassword(pw), mustChangePassword: true, failedLogins: 0, lockUntil: null },
    $inc: { tokenVersion: 1 }
  });
  res.locals.audit = { username: u.username };
  ok(res);
};

// POST /api/users/:id/2fa/reset { password }: an Owner turns off the authenticator app of the other Owner who lost their phone. It takes the asking Owner's own password.
// The other Owner is signed out, signs in with their password, and sets up their new phone under My account. Nobody can do this for themselves: that is /auth/2fa/disable.
exports.resetTwoFactor = async (req, res) => {
  const u = await targetFor(req.user, req.params.id), key = 'reset:' + req.user.id;
  if (u.id === req.user.id) fail('Use My account to change your own authenticator app');
  if (!u.twoFactorEnabled) fail('Their authenticator app is not on', 409);
  if (T.blocked(key)) fail('Too many wrong passwords. Try again in 15 minutes.', 429);
  const me = await User.findOne({ id: req.user.id }).select('+passwordHash').lean();
  if (!(await checkPassword(String(req.body.password || ''), me.passwordHash))) { T.failed(key); fail('Your password is wrong'); }
  T.passed(key);
  await User.updateOne({ tenantId: req.user.tenantId, id: u.id }, { $set: { twoFactorEnabled: false, twoFactorSecret: '', twoFactorStep: 0, backupCodes: [] }, $inc: { tokenVersion: 1 } });
  T.passed(u.id);
  res.locals.audit = { entityId: u.id, username: u.username, previous: { name: u.name, twoFactorEnabled: true }, next: { name: u.name, twoFactorEnabled: false } };
  ok(res);
};

// DELETE /api/users/:id
exports.remove = async (req, res) => {
  const u = await targetFor(req.user, req.params.id);
  if (u.id === req.user.id) fail('You cannot delete your own account');
  if (u.roleId === ADMIN_ROLE_ID && u.active && !(await otherActiveAdmins(req.user.tenantId, u.id))) fail('Keep at least one active administrator');
  await User.deleteOne({ id: u.id });
  res.locals.audit = { username: u.username, previous: { name: u.name, roleId: u.roleId, active: u.active } };
  ok(res);
};
