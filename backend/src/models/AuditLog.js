const { Schema, model } = require('mongoose');
const { withOptions, DATE } = require('./options');
const { tenantPlugin } = require('../services/tenancy');

// One change made through the API: who, when, what happened to which record, why, and who approved it. Written by middleware/audit.js
// (and a few controllers for non-API events). Records are APPEND-ONLY: the hooks below refuse every update and delete, whoever asks.
// "Clear all data" never touches it. The one exception is the one-time tenant-id migration, which writes straight to the collection.
const auditLogSchema = new Schema({
  at: { type: Date, default: Date.now },
  date: { type: String, required: true, match: DATE },  // India date, for the day filter
  by: { type: String, required: true },                 // username
  userId: { type: String, default: '' },                // the user's id (usernames can be reused after a delete, ids cannot)
  userName: { type: String, default: '' },              // their name at that moment
  action: { type: String, default: '', index: true },   // stable code, e.g. payment_reversed (see services/auditCatalog.js)
  entityType: { type: String, default: '' },            // group, member, payment, auction_event, payout, user, role…
  entityId: { type: String, default: null },
  previous: { type: Schema.Types.Mixed, default: null },// values before the change, where the controller knew them
  next: { type: Schema.Types.Mixed, default: null },    // values after
  reason: { type: String, default: '' },
  approval: { type: Schema.Types.Mixed, default: null },// { by, permission } when an approver completed the action
  method: { type: String, required: true },
  route: { type: String, default: '' },                 // e.g. /chits/:id/payments
  path: { type: String, default: '' },                  // e.g. /api/chits/c12/payments
  body: { type: Schema.Types.Mixed, default: () => ({}) },
  note: { type: Schema.Types.Mixed, default: null }      // extra facts a controller adds (res.locals.audit), e.g. which receipt was voided
}, withOptions({ minimize: false }));

auditLogSchema.index({ date: 1, at: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1, at: -1 });
auditLogSchema.index({ by: 1, at: -1 });

const refuse = () => { throw new Error('Audit records cannot be changed or deleted'); };
for (const op of ['updateOne', 'updateMany', 'replaceOne', 'findOneAndUpdate', 'findOneAndReplace', 'findOneAndDelete', 'deleteOne', 'deleteMany', 'findOneAndRemove'])
  auditLogSchema.pre(op, refuse);
auditLogSchema.pre('save', function () { if (!this.isNew) refuse(); });
auditLogSchema.pre('deleteOne', { document: true, query: false }, refuse);
auditLogSchema.pre('bulkWrite', function () { refuse(); });

auditLogSchema.plugin(tenantPlugin);

module.exports = model('AuditLog', auditLogSchema, 'auditlog');
