// Activity log: every change made through the API (any method but GET) that succeeds is recorded
// with who made it, when, the route and what was sent. Passwords and PANs are never stored.
const { AuditLog } = require('../models');
const { today } = require('../utils/dates');
const { runWithTenant } = require('../services/tenancy');
const { describe } = require('../services/auditCatalog');

const MAX_BODY = 8000; // characters; an auction group sends its whole sheet, which is fine, but cap the odd huge one
const hidePasswords = body => JSON.parse(JSON.stringify(body || {}, (k, v) => (/password|^pan$/i.test(k) && v ? '***' : v)));

const route = req => (req.route ? req.route.path : '');

function audit(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  res.on('finish', () => {
    if (res.statusCode >= 400 || !req.user) return;
    let body = route(req).startsWith('/auth/2fa') ? {} : hidePasswords(req.body);   // a sign-in or recovery code is never kept
    if (JSON.stringify(body).length > MAX_BODY) body = { note: 'Too large to keep in full' };
    // 'finish' is not guaranteed to run inside the request's context, so say whose log this is.
    const d = describe({ method: req.method, route: route(req), params: req.params, body: route(req).startsWith('/auth/2fa') ? {} : req.body, user: req.user, locals: res.locals.audit });
    runWithTenant(req.user.tenantId, () => AuditLog.create({
      date: today(), by: req.user.username, userId: req.user.id, userName: req.user.name || '', action: d.action, entityType: d.entityType, entityId: d.entityId,
      previous: d.previous, next: d.next, reason: d.reason, approval: d.approval,
      method: req.method, route: route(req), path: req.originalUrl, body, note: res.locals.audit || null }))
      .catch(e => console.error('Could not write the activity log: ' + e.message));
  });
  next();
}

module.exports = { audit };
