// The Field Agents list (Users & Roles) and the names offered for "Collection person" (services/collectionPerson.js).
const { CollectionAgent } = require('../models');
const P = require('../services/collectionPerson');
const { normalizePhone } = require('../services/phone');
const { fail } = require('../utils/http');

const MANAGE = ['auction', 'finance', 'settings', 'users'];
const canManage = u => !u.collectorOnly && MANAGE.some(k => u.permissions.includes(k));
const view = a => ({ id: a.id, name: a.name, phone: a.phone, route: a.route || '', active: !a.archived, archived: !!a.archived });

async function read(b, tenantId) {
  const name = P.cleanName(b.name), phone = String(b.phone || '').trim() ? normalizePhone(b.phone) : '';
  if (name.length < 2 || name.length > 80) fail('Enter the agent’s name (2 to 80 letters)');
  if (phone && !/^\d{10}$/.test(phone)) fail('Enter a 10-digit phone number, or leave it empty');
  if (await P.loginNamed(tenantId, P.nameKey(name))) fail(`${name} has a login already, so the name is offered without adding it here`);
  return { name, nameKey: P.nameKey(name), phone, route: P.cleanName(b.route).slice(0, 80) };
}
const twice = e => { if (e.code === 11000) fail('This name is already in the list', 409); throw e; };

// GET /api/collection-agents: { me, locked, canManage, names: [{ name, phone }], agents }. names: who to offer, without the login itself. locked: a Field Collector's login, always itself.
// agents: the list with the archived ones, only for those who may change it.
exports.list = async (req, res) => {
  const me = req.user.name;
  if (req.user.collectorOnly) return res.json({ me, locked: true, canManage: false, names: [], agents: [] });
  const [agents, logins] = await Promise.all([CollectionAgent.find().sort({ nameKey: 1 }).lean(), P.collectingLogins(req.user.tenantId)]);
  const names = new Map();
  for (const x of [...agents.filter(a => !a.archived), ...logins.sort((a, b) => a.name.localeCompare(b.name))]) { const k = P.nameKey(x.name); if (k !== P.nameKey(me) && !names.has(k)) names.set(k, { name: x.name, phone: x.phone || '', route: x.route || '' }); }
  res.json({ me, locked: false, canManage: canManage(req.user), names: [...names.values()], agents: canManage(req.user) ? agents.map(view) : [] });
};

// POST /api/collection-agents { name, phone?, route? }
exports.create = async (req, res) => {
  const v = await read(req.body, req.user.tenantId);
  const a = await CollectionAgent.create({ ...v, createdBy: req.user.username }).catch(twice);
  res.locals.audit = { entityId: a.id, next: { name: a.name, phone: a.phone, route: a.route } };
  res.status(201).json(view(a));
};

// PUT /api/collection-agents/:id { name, phone, route, active }: old receipts keep the name they were saved with.
exports.update = async (req, res) => {
  const was = (await CollectionAgent.findOne({ id: String(req.params.id) }).lean()) || fail('No such agent', 404);
  const v = { ...(await read(req.body, req.user.tenantId)), archived: req.body.active !== undefined ? !req.body.active : !!req.body.archived };
  const a = await CollectionAgent.findOneAndUpdate({ id: was.id }, { $set: v }, { new: true }).lean().catch(twice);
  res.locals.audit = { previous: view(was), next: view(a) };
  res.json(view(a));
};
