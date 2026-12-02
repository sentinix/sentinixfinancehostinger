const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');

// Property management: a place we let out (a shop, a house…), with its code (unique when given), the building it is in and its address.
const schema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('pp') },
  code: { type: String, default: '', trim: true, maxlength: 20 },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  kind: { type: String, enum: ['shop', 'house', 'other'], default: 'shop' },
  building: { type: String, default: '', maxlength: 80 },
  address: { type: String, default: '', maxlength: 200 },
  note: { type: String, default: '', maxlength: 200 },
  active: { type: Boolean, default: true },
  createdBy: { type: String, default: '' }
}, withOptions());
schema.index({ tenantId: 1, code: 1 }, { unique: true, partialFilterExpression: { code: { $gt: '' } } });
schema.plugin(tenantPlugin);
module.exports = model('PropProperty', schema, 'propproperties');
