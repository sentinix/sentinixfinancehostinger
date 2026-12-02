const { Schema, model } = require('mongoose');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');
const { tenantPlugin } = require('../services/tenancy');

// A named set of permissions. Users get exactly one role.
const roleSchema = new Schema({
  id: { type: String, required: true, default: () => newId('r') },
  name: { type: String, required: true, trim: true, maxlength: 40 },
  description: { type: String, default: '', trim: true, maxlength: 500 },
  permissions: { type: [String], default: [] },
  system: { type: Boolean, default: false }   // the Administrator role: cannot be edited or deleted
}, withOptions());

// Every organization has its own roles, with the same fixed ids for the default ones: unique within an organization, not across them.
roleSchema.plugin(tenantPlugin);
roleSchema.index({ tenantId: 1, id: 1 }, { unique: true });
roleSchema.index({ tenantId: 1, name: 1 }, { unique: true });

module.exports = model('Role', roleSchema, 'roles');
