// Activity log: who changed what, and when. Needs the 'audit' permission.
const { AuditLog } = require('../models');
const { PUBLIC } = require('../services/dataService');
const { today } = require('../utils/dates');
const { fail } = require('../utils/http');

const MAX_ROWS = 1000;
const { BUSINESS_KEYS } = require('../config/permissions');

// The businesses are kept apart in the activity log too: changes to a business (its routes start /finance or /chit) are shown only
// to someone who holds a permission of that business. The Owner sees everything; common changes (users, roles…) stay visible.
// Vegetables was removed from the app: what was done in it before stays in the log, for the Owner only.
const REMOVED_BUSINESSES = ['veg'];
function hiddenBusinesses(user) {
  if (user.isAdmin) return [];
  return [...Object.entries(BUSINESS_KEYS).filter(([, keys]) => !keys.some(k => user.permissions.includes(k))).map(([b]) => b), ...REMOVED_BUSINESSES];
}
function scoped(user, find) {
  const hide = hiddenBusinesses(user);
  if (!hide.length) return find;
  const keep = { route: { $not: new RegExp(`^/(${hide.join('|')})(/|$)`) } };
  return Object.keys(find).length ? { $and: [find, keep] } : keep;
}

// GET /api/audit?date=YYYY-MM-DD&user=username: one day's changes, newest first.
exports.list = async (req, res) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? String(req.query.date) : today();
  const q = { date };
  if (req.query.user) q.by = String(req.query.user).trim().toLowerCase();
  const rows = await AuditLog.find(scoped(req.user, q)).select(PUBLIC).sort({ at: -1 }).limit(MAX_ROWS + 1).lean();
  res.json({ date, rows: rows.slice(0, MAX_ROWS), more: rows.length > MAX_ROWS });
};

const { listActions, describeLegacy } = require('../services/auditCatalog');
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SEARCH_MAX = 200;

// The same record for old rows (written before actions were recorded) and new ones.
function shape(r) {
  const legacy = r.action ? null : describeLegacy(r);
  return {
    id: String(r._id), at: r.at, date: r.date, by: r.by, userId: r.userId || '', userName: r.userName || '',
    action: r.action || legacy.action, label: legacy ? legacy.label : undefined,
    entityType: r.entityType || legacy.entityType, entityId: r.entityId || (legacy && legacy.entityId) || null,
    previous: r.previous ?? null, next: r.next ?? null, reason: r.reason || (legacy && legacy.reason) || '', approval: r.approval ?? (legacy && legacy.approval) ?? null,
    method: r.method, route: r.route, path: r.path, note: r.note || null
  };
}

// GET /api/audit/search?from&to&user&action&entityType&entityId&q&page&limit: structured, filterable, paged, newest first.
// Read only: there is no route anywhere that edits or removes an audit record.
exports.search = async (req, res) => {
  const { from, to, user, action, entityType, entityId, q } = req.query;
  if (from && !isDate(from)) fail('Choose a valid from date');
  if (to && !isDate(to)) fail('Choose a valid to date');
  const find = {};
  if (from || to) find.date = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  if (user) find.by = String(user).trim().toLowerCase();
  if (action) find.action = String(action).trim();
  if (entityType) find.entityType = String(entityType).trim();
  if (entityId) find.entityId = String(entityId).trim();
  if (q) { const rx = new RegExp(esc(String(q).trim().slice(0, 60)), 'i'); find.$or = [{ reason: rx }, { path: rx }, { entityId: rx }, { by: rx }]; }
  const where = scoped(req.user, find);
  const limit = Math.min(SEARCH_MAX, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const [total, rows] = await Promise.all([
    AuditLog.countDocuments(where),
    AuditLog.find(where).sort({ at: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean()
  ]);
  res.json({ total, page, limit, pages: Math.max(1, Math.ceil(total / limit)), rows: rows.map(shape) });
};

// GET /api/audit/actions: the action codes, for the filter drop-down.
exports.actions = (req, res) => {
  const hide = hiddenBusinesses(req.user);
  res.json({ actions: listActions().filter(a => !hide.some(b => a.action.startsWith(b + '_'))) });
};
