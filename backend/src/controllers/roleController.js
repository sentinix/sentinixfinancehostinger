const { Role, User } = require('../models');
const { PERMISSIONS, KEYS, mainRoleOf, ADMIN_ROLE_ID, FIELD_COLLECTOR_ROLE_ID, COLLECT_FOR } = require('../config/permissions');
const { permissionsOf } = require('../services/authService');
const { str, fail, need, ok } = require('../utils/http');

function cleanPermissions(actor, list) {
  const perms = [...new Set((Array.isArray(list) ? list : []).filter(k => KEYS.includes(k)))];
  if (!actor.isAdmin && perms.some(k => !actor.permissions.includes(k))) fail('You cannot give permissions you do not have yourself', 403);
  return KEYS.filter(k => perms.includes(k)); // stable order
}
async function editable(actor, id) {
  const role = await Role.findOne({ id: String(id || '') }).lean();
  if (!role) fail('Role not found', 404);
  if (role.system || role.id === ADMIN_ROLE_ID) fail('The Owner role is fixed and always has every permission');
  if (mainRoleOf(role.id)) fail(`The ${role.name} role is fixed. To give someone other permissions, make a new role`);
  if (role.id === FIELD_COLLECTOR_ROLE_ID) fail('The Field Collector role is fixed: choose what each collector collects for on the user (Users)');
  if (!actor.isAdmin && role.id === actor.roleId) fail('You cannot change your own role', 403);
  if (!actor.isAdmin && role.permissions.some(k => !actor.permissions.includes(k))) fail('This role has permissions you do not have', 403);
  return role;
}

// GET /api/roles: roles with how many users hold each, plus the permission list for the checkboxes. Someone who is not the Owner
// sees only the roles inside their own permissions, and only those permissions: a Finance admin never sees a role or checkbox of another business.
exports.list = async (req, res) => {
  const [roles, counts] = await Promise.all([Role.find().sort({ _id: 1 }).lean(), User.aggregate([{ $match: { tenantId: req.user.tenantId } }, { $group: { _id: '$roleId', n: { $sum: 1 } } }])]);
  const n = Object.fromEntries(counts.map(c => [c._id, c.n]));
  const me = req.user, within = r => me.isAdmin || r.id === me.roleId
    || (r.id === FIELD_COLLECTOR_ROLE_ID ? Object.values(COLLECT_FOR).some(k => me.permissions.includes(k)) : r.id !== ADMIN_ROLE_ID && permissionsOf(r).every(k => me.permissions.includes(k)));
  res.json({
    permissions: me.isAdmin ? PERMISSIONS : PERMISSIONS.filter(p => me.permissions.includes(p.key)),
    roles: roles.filter(within).map(r => ({ id: r.id, name: r.name, description: r.description, system: !!r.system, main: mainRoleOf(r.id), permissions: permissionsOf(r), users: n[r.id] || 0 }))
  });
};

// POST /api/roles  { name, description, permissions: [] }
exports.create = async (req, res) => {
  const name = need(str(req.body.name).slice(0, 40), 'Role name is required');
  if (await Role.exists({ name })) fail('A role with that name already exists');
  const role = await Role.create({ name, description: str(req.body.description).slice(0, 120), permissions: cleanPermissions(req.user, req.body.permissions) });
  res.locals.audit = { entityId: role.id, next: { name: role.name, permissions: role.permissions } };
  ok(res, { role: role.toJSON() });
};

// PUT /api/roles/:id  { name, description, permissions }
exports.update = async (req, res) => {
  const role = await editable(req.user, req.params.id), b = req.body, set = {};
  if (b.name !== undefined) {
    set.name = need(str(b.name).slice(0, 40), 'Role name is required');
    if (await Role.exists({ name: set.name, id: { $ne: role.id } })) fail('A role with that name already exists');
  }
  if (b.description !== undefined) set.description = str(b.description).slice(0, 120);
  if (b.permissions !== undefined) set.permissions = cleanPermissions(req.user, b.permissions);
  if (Object.keys(set).length) {
    await Role.updateOne({ id: role.id }, { $set: set }, { runValidators: true });
    res.locals.audit = { role: role.name, previous: Object.fromEntries(Object.keys(set).map(k => [k, role[k]])), next: set };
  }
  ok(res);
};

// DELETE /api/roles/:id: only when nobody holds it.
exports.remove = async (req, res) => {
  const role = await editable(req.user, req.params.id);
  const n = await User.countDocuments({ tenantId: req.user.tenantId, roleId: role.id });
  if (n) fail(`${n} user${n === 1 ? ' has' : 's have'} this role. Move them to another role first.`);
  await Role.deleteOne({ id: role.id });
  res.locals.audit = { role: role.name, previous: { name: role.name, permissions: role.permissions } };
  ok(res);
};
