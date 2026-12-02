// Passwords, tokens and the first-start setup of roles and the admin account.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { KEYS, ADMIN_ROLE_ID, DEFAULT_ROLES, FIELD_COLLECTOR_ROLE_ID, COLLECT_FOR, VEG_HEAD_NOT, VEG_COLLECTOR_KEYS, BUSINESS_KEYS } = require('../config/permissions');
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
const verifyToken = token => jwt.verify(token, env.JWT_SECRET);

// The Administrator role always has every permission, including ones added in later versions.
// A Field Collector holds only the collect permission of each business chosen on the user (when the user is given).
const isFieldCollector = role => !!role && role.id === FIELD_COLLECTOR_ROLE_ID;
const collectKeys = collectFor => Object.keys(COLLECT_FOR).filter(b => (collectFor || []).includes(b)).map(b => COLLECT_FOR[b]);
const permissionsOf = (role, user) => (!role ? [] : role.id === ADMIN_ROLE_ID ? KEYS.slice() : isFieldCollector(role) && user ? collectKeys(user.collectFor) : role.permissions.filter(k => KEYS.includes(k)));

// What the browser is told about the signed-in user.
function publicUser(user, role) {
  return {
    id: user.id, name: user.name, username: user.username, collector: user.collector || '',
    roleId: user.roleId, roleName: role ? role.name : 'No role', isAdmin: user.roleId === ADMIN_ROLE_ID,
    permissions: permissionsOf(role, user), mustChangePassword: !!user.mustChangePassword,
    collectorOnly: isFieldCollector(role), collectFor: isFieldCollector(role) ? Object.keys(COLLECT_FOR).filter(b => (user.collectFor || []).includes(b)) : []
  };
}

const randomPassword = () => crypto.randomBytes(9).toString('base64').replace(/[+/=]/g, '').slice(0, 12);

// Default roles and, on an empty users collection, the first administrator.
// The default roles of the current organization (call inside a tenant: a request, or runWithTenant). A new organization starts with these.
async function ensureDefaultRoles() {
  for (const r of DEFAULT_ROLES) {
    // A role the owner already made under the same name is left alone (names are unique), rather than stopping the server.
    if (!(await Role.exists({ id: r.id })) && !(await Role.exists({ name: r.name }))) await Role.create(r);
  }
  await Role.updateOne({ id: ADMIN_ROLE_ID }, { $set: { permissions: KEYS, system: true } }); // keep the admin role complete
  await Role.updateOne({ id: ADMIN_ROLE_ID, name: 'Administrator' }, { $set: { name: 'Super Admin' } }); // renamed in Phase 11
}

// Default roles and, on an empty users collection, the first administrator. Runs for the first organization (see prepareDatabase).
async function ensureAuthSetup() {
  await ensureDefaultRoles();
  await grantAllShopsOnce();
  await grantReportsOnce();
  await grantBackupOnce();
  await grantCounterOnce();
  await grantDeskOnce();
  await grantFinanceOnce();
  await financeAndChitAdminOnce();
  await grantPropertyOnce();
  await grantCollectorArrivalsOnce();
  await collectorToDeskOnce();
  await arrivalApproveSplitOnce();
  await managerApproveOnce();
  await vegHeadAndCollectorOnce();
  await vegHeadNoFinanceOnce();
  await cashModuleOnce();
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

// The counter permissions arrived after the Vegetable Admin role already existed, and an admin gives only the permissions they hold. Once, on
// upgrade: roles with all Vegetables operations and the users permission (the Vegetable Admin) get them, so they can make counter staff.
// Property management arrived after roles already existed. Once, on upgrade: the Finance (& Chit) admin roles get it (the Super Admin has everything).
async function grantPropertyOnce() {
  if (await Migration.exists({ _id: 'property' })) return;
  await Role.updateMany({ id: { $ne: ADMIN_ROLE_ID }, permissions: { $all: ['finance', 'financeapprove', 'users'] } }, { $addToSet: { permissions: { $each: ['property', 'propertyview'] } } });
  await Migration.create({ _id: 'property' });
}

// Arrival entry for the Vegetable Collector role (asked for after the role existed). Once, on upgrade: enter arrivals, save drafts and submit, like the counter.
async function grantCollectorArrivalsOnce() {
  if (await Migration.exists({ _id: 'vegcollector-arrivals' })) return;
  await Role.updateMany({ id: 'vegcollector' }, { $addToSet: { permissions: 'vegcounter' } });
  await Migration.create({ _id: 'vegcollector-arrivals' });
}

// The front-desk permission (arrival entry, retail sales, trays, collection) arrived after the Vegetable Admin role: once, on upgrade, those roles get it so the admin can give it.
async function grantDeskOnce() {
  if (await Migration.exists({ _id: 'vegdesk' })) return;
  await Role.updateMany({ id: { $ne: ADMIN_ROLE_ID }, permissions: { $all: ['veg', 'users'] } }, { $addToSet: { permissions: 'vegdesk' } });
  await Migration.create({ _id: 'vegdesk' });
}

// The Vegetable Collector is the market-floor login: arrivals, retail and order bills, collecting money and trays, seeing only its own entries and no reports.
// Once, on upgrade: that role becomes the front-desk permission alone (it had view-all access, which showed everything).
async function collectorToDeskOnce() {
  if (await Migration.exists({ _id: 'vegcollector-desk' })) return;
  await Role.updateMany({ id: 'vegcollector' }, { $set: { permissions: ['vegdesk'], description: 'Arrival entry, retail and order bills, collecting money, trays; sees only their own entries, no reports' } });
  await Migration.create({ _id: 'vegcollector-desk' });
}

async function grantCounterOnce() {
  if (await Migration.exists({ _id: 'vegcounter' })) return;
  await Role.updateMany({ id: { $ne: ADMIN_ROLE_ID }, permissions: { $all: ['veg', 'users'] } }, { $addToSet: { permissions: { $each: ['vegcounter', 'vegcounterparty'] } } });
  await Migration.create({ _id: 'vegcounter' });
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

// 'Check & approve arrivals' was split out of 'Vegetables: approve'. Once, on upgrade: every role that could approve keeps approving arrivals, except the
// Vegetable Manager, which gets every other Vegetables right instead (it runs the business but does not check and approve arrivals).
async function arrivalApproveSplitOnce() {
  if (await Migration.exists({ _id: 'arrivalapprove' })) return;
  await Role.updateMany({ permissions: 'vegapprove', id: { $ne: 'vegmanager' } }, { $addToSet: { permissions: 'vegarrivalapprove' } });
  const def = DEFAULT_ROLES.find(x => x.id === 'vegmanager');
  if (def) { await Role.updateOne({ id: 'vegmanager' }, { $addToSet: { permissions: { $each: def.permissions } } }); await Role.updateOne({ id: 'vegmanager' }, { $pull: { permissions: 'vegarrivalapprove' } }); }
  if (def) await Role.updateOne({ id: 'vegmanager', description: 'Runs the vegetable business day to day: purchases, stock, selling, money and reports' }, { $set: { description: def.description } });
  await Migration.create({ _id: 'arrivalapprove' });
}

// The Vegetable Manager checks, approves and bills arrivals, but changes bills of its own day only (asked for after the roles existed). Once, on upgrade:
// the manager gets 'check & approve arrivals'; every other role that could approve keeps changing bills of earlier days ('vegpastedit').
async function managerApproveOnce() {
  if (await Migration.exists({ _id: 'vegmanager-approve' })) return;
  const def = DEFAULT_ROLES.find(x => x.id === 'vegmanager');
  await Role.updateOne({ id: 'vegmanager' }, { $addToSet: { permissions: 'vegarrivalapprove' }, ...(def ? { $set: { description: def.description } } : {}) });
  await Role.updateOne({ id: 'vegmanager' }, { $pull: { permissions: 'vegpastedit' } });
  await Role.updateMany({ permissions: 'vegapprove', id: { $nin: ['vegmanager', ADMIN_ROLE_ID] } }, { $addToSet: { permissions: 'vegpastedit' } });
  await Migration.create({ _id: 'vegmanager-approve' });
}

// The Vegetable Head holds everything the Super Admin does except Chit, and the Vegetable Collector every Vegetables menu but Pattis with the day's entries editable. Once, on upgrade:
// those two roles get the new permissions (added, nothing taken away).
async function vegHeadAndCollectorOnce() {
  if (await Migration.exists({ _id: 'veghead-collector-all' })) return;
  await Role.updateOne({ id: 'veghead' }, { $addToSet: { permissions: { $each: KEYS.filter(k => !VEG_HEAD_NOT.includes(k)) } } });
  await Role.updateOne({ id: 'vegcollector' }, { $addToSet: { permissions: { $each: VEG_COLLECTOR_KEYS } } });
  const hd = DEFAULT_ROLES.find(x => x.id === 'veghead'), cd = DEFAULT_ROLES.find(x => x.id === 'vegcollector');
  if (hd) await Role.updateOne({ id: 'veghead', name: 'Vegetable Head' }, { $set: { description: hd.description } });
  if (cd) await Role.updateOne({ id: 'vegcollector', name: 'Vegetable Collector' }, { $set: { description: cd.description } });
  await Migration.create({ _id: 'veghead-collector-all' });
}

// The Vegetable Head does not see Finance or Property: once, those permissions are taken off the role.
async function vegHeadNoFinanceOnce() {
  if (await Migration.exists({ _id: 'veghead-no-finance-property' })) return;
  await Role.updateOne({ id: 'veghead' }, { $pull: { permissions: { $in: [...BUSINESS_KEYS.finance, ...BUSINESS_KEYS.property] } } });
  await Migration.create({ _id: 'veghead-no-finance-property' });
}

// Cash Management (Actual cash in hand) was added after the roles existed. Once, on upgrade: the Finance & Chit Admin gets all of it, the Manager can view, enter and
// count cash, and the Accountant can view it (nothing taken away; the Super Admin always holds every permission).
async function cashModuleOnce() {
  if (await Migration.exists({ _id: 'cash-module' })) return;
  for (const id of ['finadmin', 'manager', 'accountant']) {
    const def = DEFAULT_ROLES.find(x => x.id === id);
    if (def) await Role.updateOne({ id }, { $addToSet: { permissions: { $each: def.permissions.filter(k => k.startsWith('cash')) } } });
  }
  await Migration.create({ _id: 'cash-module' });
}

module.exports = { hashPassword, checkPassword, DUMMY_HASH, validatePassword, signToken, verifyToken, permissionsOf, publicUser, randomPassword, ensureAuthSetup, ensureDefaultRoles };
