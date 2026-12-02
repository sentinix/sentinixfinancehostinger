const { Schema, model } = require('mongoose');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');
const { tenantPlugin } = require('../services/tenancy');

// A market block (Vegetable A, Fruit, …) with its shop-number prefix and assigned collector.
const blockSchema = new Schema({
  id: { type: String, required: true, default: () => newId('b') },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  code: { type: String, required: true, uppercase: true, trim: true, maxlength: 4 },
  collector: { type: String, required: true },
  archived: { type: Boolean, default: false }   // no active shops: not offered for new members
}, withOptions());

blockSchema.plugin(tenantPlugin);
blockSchema.index({ tenantId: 1, id: 1 }, { unique: true });
blockSchema.index({ tenantId: 1, name: 1 }, { unique: true });
module.exports = model('Block', blockSchema, 'blocks');
