// Passwords, tokens and the first-start setup of roles and the admin account.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { KEYS, ADMIN_ROLE_ID, MANAGER_ROLE_ID, DEFAULT_ROLES, FIELD_COLLECTOR_ROLE_ID, COLLECT_FOR, MAIN_ROLES, mainRoleOf, landingOf, withViews } = require('../config/permissions');
const { Role, User, Migration } = require('../models');
const { fail } = require('../utils/http');

const ROUNDS = 11;
const hashPassword = pw => bcrypt.hash(pw, ROUNDS);
const checkPassword = (pw, hash) => bcrypt.compare(pw, hash);
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', ROUNDS); // keeps "no such user" as slow as "wrong password"

// bcrypt only reads the first 72 bytes, so cap the length rather than silently ignore the rest.
function validatePassword(pw, username) {
  pw = String(pw == null ? '' : pw);
  if (pw.length < 8) fail('Password must be at least 8 characters');
  if (Buffer.byteLength(pw) > 72) fail('Password is too long (72 characters at most)');
  if (username && pw.toLowerCase().includes(String(username).toLowerCase())) fail('Password must not contain the username');
  return pw;
}

const signToken = user => jwt.sign({ sub: user.id, v: user.tokenVersion || 0 }, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN });
// A token with a purpose (the 5-minute one between the password and the authenticator code) is never a session.
const verifyToken = token => { const c = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }); if (c.purpose) throw new Error('Not a session'); return c; };
const signTempToken = user => jwt.sign({ sub: user.id, v: user.tokenVersion || 0, purpose: '2fa' }, env.JWT_SECRET, { expiresIn: '5m' });
const verifyTempToken = token => { const c = jwt.verify(String(token || ''), env.JWT_SECRET, { algorithms: ['HS256'] }); if (c.purpose !== '2fa') throw new Error('Not a sign-in in progress'); return c; };

// The session lives in an HTTP-only cookie: page scripts can never read it, and the browser never sends it with a request from another site.
const COOKIE = 'nf_session';
const cookieOptions = req => ({ httpOnly: true, sameSite: 'strict', path: '/api', secure: req.secure || env.NODE_ENV === 'production' || /^https:/i.test(req.get('origin') || '') });
const setSession = (req, res, user) => { const token = signToken(user); res.cookie(COOKIE, token, { ...cookieOptions(req), expires: new Date(jwt.decode(token).exp * 1000) }); };
const clearSession = (req, res) => res.clearCookie(COOKIE, cookieOptions(req));
function sessionOf(req) {
  for (const part of String(req.headers.cookie || '').split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim(); }
  return '';
}

// The Administrator role always has every permission, including ones added in later versions.
// A Field Collector holds only the collect permission of each business chosen on the user (when the user is given).
const isFieldCollector = role => !!role && role.id === FIELD_COLLECTOR_ROLE_ID;
const collectKeys = collectFor => Object.keys(COLLECT_FOR).filter(b => (collectFor || []).includes(b)).map(b => COLLECT_FOR[b]);
const permissionsOf = (role, user) => (!role ? [] : role.id === ADMIN_ROLE_ID ? KEYS.slice() : isFieldCollector(role) && user ? collectKeys(user.collectFor) : role.permissions.filter(k => KEYS.includes(k)));

// What the browser is told about the signed-in user.
function publicUser(user, role) {
  return {
    id: user.id, name: user.name, username: user.username, identifier: user.identifier || user.username, role: mainRoleOf(user.roleId), landing: landingOf(user.roleId), twoFactorEnabled: !!user.twoFactorEnabled, collector: user.collector || '',
    roleId: user.roleId, roleName: role ? role.name : 'No role', isAdmin: user.roleId === ADMIN_ROLE_ID,
    permissions: permissionsOf(role, user), mustChangePassword: !!user.mustChangePassword,
    collectorOnly: isFieldCollector(role), collectFor: isFieldCollector(role) ? Object.keys(COLLECT_FOR).filter(b => (user.collectFor || []).includes(b)) : []
  };
}

const randomPassword = () => crypto.randomBytes(9).toString('base64').replace(/[+/=]/g, '').slice(0, 12);

// Default roles and, on an empty users collection, the first administrator.
// The default roles of the current organization (call inside a tenant: a request, or runWithTenant). A new organization starts with these.
async function ensureDefaultRoles() {
  await mainRoles();
  for (const r of DEFAULT_ROLES) {
    // A role the owner already made under the same name is left alone (names are unique), rather than stopping the server.
    if (!(await Role.exists({ id: r.id })) && !(await Role.exists({ name: r.name }))) await Role.create(r);
  }
}

// Owner, Manager and Cashier are the same in every organization and on every start. The Owner is the role that was called Super Admin (same people, same id); a Manager role
// the owner had changed goes to these permissions, and what it had is kept in the 'main-roles' migration. Another role already using one of the names is renamed, not touched otherwise.
async function mainRoles() {
  for (const { id } of Object.values(MAIN_ROLES)) {
    const def = DEFAULT_ROLES.find(r => r.id === id), other = await Role.findOne({ name: def.name, id: { $ne: id } }).lean();
    if (other) {
      let name = `${def.name} (older)`;
      for (let n = 2; await Role.exists({ name }); n++) name = `${def.name} (older ${n})`;
      await Role.updateOne({ id: other.id }, { $set: { name } });
    }
    await Role.updateOne({ id }, { $set: { name: def.name, description: def.description, permissions: def.permissions, system: id === ADMIN_ROLE_ID } }, { upsert: true });
  }
}
// Profit & Loss, TDS, the internal interest reference and the partner accounts got their own permissions. Once, in every organization: a role that could see them before still can.
async function splitViewsOnce() {
  if (await Migration.exists({ _id: 'main-roles' })) return;
  const was = await Role.findOne({ id: MANAGER_ROLE_ID }).lean();
  for (const r of await Role.find({ id: { $nin: [...Object.values(MAIN_ROLES).map(x => x.id), FIELD_COLLECTOR_ROLE_ID] } }).lean()) await Role.updateOne({ id: r.id }, { $set: { permissions: withViews(r.permissions) } });
  await Migration.create({ _id: 'main-roles', note: { managerBefore: was ? { name: was.name, permissions: was.permissions } : null } });
}

// Default roles and, on an empty users collection, the first administrator. Runs for the first organization (see prepareDatabase).
async function ensureAuthSetup() {
  await splitViewsOnce();
  await ensureDefaultRoles();
  await grantAllShopsOnce();
  await grantReportsOnce();
  await grantBackupOnce();
  await grantFinanceOnce();
  await financeAndChitAdminOnce();
  await grantPropertyOnce();
  await cashModuleOnce();
  await mainRoles();   // after the one-time grants above: they add to the Manager role
  if (await User.exists({})) return;
  const generated = !env.ADMIN_PASSWORD;
  const password = generated ? randomPassword() : validatePassword(env.ADMIN_PASSWORD);
  await User.create({ name: env.ADMIN_NAME, username: env.ADMIN_USERNAME, passwordHash: await hashPassword(password), roleId: ADMIN_ROLE_ID, mustChangePassword: true });
  console.log('------------------------------------------------------------');
  console.log(' First administrator account created');
  console.log('   username: ' + env.ADMIN_USERNAME);
  console.log('   password: ' + (generated ? password : '(the ADMIN_PASSWORD from .env)'));
  console.log(' You will be asked to choose a new password after signing in.');
  console.log('------------------------------------------------------------');
}

// 'See all shops' arrived after roles already existed. Once, on upgrade: every role keeps seeing every shop
// as before, except roles that only collect, which from now on see just their linked collector's blocks.
async function grantAllShopsOnce() {
  if (await Migration.exists({ _id: 'allshops' })) return;
  for (const r of await Role.find({ id: { $ne: ADMIN_ROLE_ID } }).lean()) {
    const onlyCollects = r.permissions.length > 0 && r.permissions.every(k => k === 'collect');
    if (!onlyCollects && !r.permissions.includes('allshops')) await Role.updateOne({ id: r.id }, { $push: { permissions: 'allshops' } });
  }
  await Migration.create({ _id: 'allshops' });
}

// 'Reports' arrived after roles already existed. Once, on upgrade: roles that close the day (the office) get it.
async function grantReportsOnce() {
  if (await Migration.exists({ _id: 'reports' })) return;
  await Role.updateMany({ id: { $ne: ADMIN_ROLE_ID }, permissions: 'dayclose' }, { $addToSet: { permissions: 'reports' } });
  await Migration.create({ _id: 'reports' });
}

// Property management arrived after roles already existed. Once, on upgrade: the Finance (& Chit) admin roles get it (the Owner has everything).
async function grantPropertyOnce() {
  if (await Migration.exists({ _id: 'property' })) return;
  await Role.updateMany({ id: { $ne: ADMIN_ROLE_ID }, permissions: { $all: ['finance', 'financeapprove', 'users'] } }, { $addToSet: { permissions: { $each: ['property', 'propertyview'] } } });
  await Migration.create({ _id: 'property' });
}

// 'Full backup' arrived after roles already existed, and "Clear all data" now needs a backup first.
// Once, on upgrade: roles that can clear data get it.
async function grantBackupOnce() {
  if (await Migration.exists({ _id: 'backup' })) return;
  await Role.updateMany({ id: { $ne: ADMIN_ROLE_ID }, permissions: 'data' }, { $addToSet: { permissions: 'backup' } });
  await Migration.create({ _id: 'backup' });
}

// The Finance business arrived after roles already existed. Once, on upgrade: the standard roles get the Finance permissions that match
// what they already do (Manager runs it, Accountant and Viewer read it and its reports). A role the owner made is left as it is.
const FINANCE_GRANTS = { manager: ['finance', 'financeview', 'financecollect', 'financeapprove', 'financereverse', 'financereports'],
  accountant: ['financeview', 'financereports'], viewer: ['financeview', 'financereports'] };
async function grantFinanceOnce() {
  if (await Migration.exists({ _id: 'finance' })) return;
  for (const [id, keys] of Object.entries(FINANCE_GRANTS)) await Role.updateOne({ id }, { $addToSet: { permissions: { $each: keys } } });
  await Migration.create({ _id: 'finance' });
}

// Finance and Chit became one module with one admin. Once, on upgrade: the Finance Admin role made by the version before gets the Chit
// permissions, expenses and reports, and its new name (unless the owner renamed it, or that name is taken).
async function financeAndChitAdminOnce() {
  if (await Migration.exists({ _id: 'finchitadmin' })) return;
  const r = await Role.findOne({ id: 'finadmin' }).lean();
  const def = DEFAULT_ROLES.find(x => x.id === 'finadmin');
  if (r) {
    await Role.updateOne({ id: 'finadmin' }, { $addToSet: { permissions: { $each: def.permissions } } });
    if (r.name === 'Finance Admin' && !(await Role.exists({ name: def.name }))) await Role.updateOne({ id: 'finadmin' }, { $set: { name: def.name, description: def.description } });
  }
  await Migration.create({ _id: 'finchitadmin' });
}

// Cash Management (Actual cash in hand) was added after the roles existed. Once, on upgrade: the Finance & Chit Admin gets all of it, the Manager can view, enter and
// count cash, and the Accountant can view it (nothing taken away; the Owner always holds every permission).
async function cashModuleOnce() {
  if (await Migration.exists({ _id: 'cash-module' })) return;
  for (const id of ['finadmin', 'manager', 'accountant']) {
    const def = DEFAULT_ROLES.find(x => x.id === id);
    if (def) await Role.updateOne({ id }, { $addToSet: { permissions: { $each: def.permissions.filter(k => k.startsWith('cash')) } } });
  }
  await Migration.create({ _id: 'cash-module' });
}

module.exports = { signTempToken, verifyTempToken, setSession, clearSession, sessionOf, hashPassword, checkPassword, DUMMY_HASH, validatePassword, signToken, verifyToken, permissionsOf, publicUser, randomPassword, ensureAuthSetup, ensureDefaultRoles };
