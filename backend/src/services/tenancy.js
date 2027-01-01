// Tenant isolation, enforced on the server.
//
// The tenant of a request is the signed-in user's own organization, read from the database by middleware/auth.js, never from
// anything the browser sends. It is kept in AsyncLocalStorage for the length of the request, and tenantPlugin() applies it to
// every query on a model that uses it: reads, updates and deletes are limited to the tenant's records, new records are stamped
// with it, and `tenantId` can never be changed. A query made with NO tenant (outside a request) is refused rather than answered
// across tenants. Code that really must see every tenant (migrations, backups, tests) says so with withoutTenant().
'use strict';
const { AsyncLocalStorage } = require('node:async_hooks');

const DEFAULT_TENANT_ID = 'tenant-1'; // the organization that owned the app before tenants existed: all existing data belongs to it
const store = new AsyncLocalStorage();

class TenancyError extends Error { constructor(message) { super(message); this.name = 'TenancyError'; this.status = 500; } }

// A Mongoose query only runs when it is awaited, so a query returned (not awaited) from fn would run after the context ended.
// Awaiting a thenable result here keeps it inside the context.
const inside = (ctx, fn) => store.run(ctx, () => {
  const out = fn();
  return out && typeof out.then === 'function' ? (async () => out)() : out;
});
// actor: the signed-in person, { id, username, name }, kept for the length of the request (services/actor.js writes it on the records they change).
const currentActor = () => (store.getStore() || {}).actor || null;
const runWithTenant = (tenantId, fn, actor) => {
  if (!tenantId || typeof tenantId !== 'string') throw new TenancyError('A tenant id is required');
  return inside({ tenantId, bypass: false, actor: actor || currentActor() }, fn);
};
// Explicitly outside any tenant: for migrations, backups, platform administration and tests. Never call it for a user's request.
const withoutTenant = fn => inside({ tenantId: '', bypass: true, actor: currentActor() }, fn);
const currentTenantId = () => (store.getStore() || {}).tenantId || '';
const hasTenantContext = () => !!currentTenantId() || isBypassed(); // for tests: is anything scoping this code?
const isBypassed = () => !!(store.getStore() || {}).bypass;

const READS = ['find', 'findOne', 'countDocuments', 'distinct', 'findOneAndDelete', 'deleteOne', 'deleteMany'];
const UPDATES = ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace'];
const FIELD = 'tenantId';

function tenantFor(what) {
  if (isBypassed()) return '';
  const tid = currentTenantId();
  if (!tid) throw new TenancyError(`No tenant for ${what}: run it inside a signed-in request, or inside withoutTenant()`);
  return tid;
}

function tenantPlugin(schema) {
  schema.add({ [FIELD]: { type: String, required: true, index: true } });

  // Reads, updates and deletes: add the tenant to the filter. A filter that already names a tenant keeps it AND adds ours,
  // so a record of another tenant can never match.
  const limit = function () {
    const tid = tenantFor(`${this.model.modelName}.${this.op}`);
    if (!tid) return;
    const q = this.getQuery();
    this.setQuery(FIELD in q ? { $and: [q, { [FIELD]: tid }] } : { ...q, [FIELD]: tid });
  };
  for (const op of [...READS, ...UPDATES]) schema.pre(op, limit);

  // Updates may not move a record to another tenant. (An upsert takes its tenantId from the filter above.)
  const keepTenant = function () {
    const u = this.getUpdate();
    if (!u || Array.isArray(u)) return;
    if (this.op === 'replaceOne' || this.op === 'findOneAndReplace') { // a whole new document: it keeps the tenant it is in
      const tid = tenantFor(`${this.model.modelName}.${this.op}`);
      if (tid) u[FIELD] = tid;
      return;
    }
    delete u[FIELD];
    for (const k of ['$set', '$setOnInsert', '$unset', '$inc', '$min', '$max']) if (u[k]) delete u[k][FIELD];
  };
  for (const op of UPDATES) schema.pre(op, keepTenant);

  // New and saved documents are stamped with the tenant; one that names a different tenant is refused.
  schema.pre('validate', function () {
    if (isBypassed()) { if (!this[FIELD]) throw new TenancyError('A tenantId is required when saving outside a tenant'); return; }
    const tid = tenantFor(`${this.constructor.modelName}.save`);
    if (this[FIELD] && this[FIELD] !== tid) throw new TenancyError('A record cannot be saved into another tenant');
    this[FIELD] = tid;
  });
  schema.pre('insertMany', function (next, docs) {
    const tid = isBypassed() ? '' : tenantFor(`${this.modelName}.insertMany`);
    for (const d of Array.isArray(docs) ? docs : [docs]) {
      if (tid) { if (d[FIELD] && d[FIELD] !== tid) throw new TenancyError('A record cannot be saved into another tenant'); d[FIELD] = tid; }
      else if (!d[FIELD]) throw new TenancyError('A tenantId is required when saving outside a tenant');
    }
    next();
  });
  schema.pre('aggregate', function () {
    const tid = tenantFor('aggregate');
    if (tid) this.pipeline().unshift({ $match: { [FIELD]: tid } });
  });
}

module.exports = { DEFAULT_TENANT_ID, TenancyError, runWithTenant, withoutTenant, currentTenantId, currentActor, tenantPlugin, hasTenantContext };
