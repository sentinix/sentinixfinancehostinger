const { Schema, model } = require('mongoose');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');
const { tenantPlugin } = require('../services/tenancy');

// A chit plan. Editing a scheme never changes running chits: each chit copies these terms when created.
const schemeSchema = new Schema({
  id: { type: String, required: true, default: () => newId('s') },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  amount: { type: Number, required: true, min: 1 },
  days: { type: Number, required: true, min: 1 },
  deductionPct: { type: Number, required: true, min: 0, max: 50 },
  archived: { type: Boolean, default: false }   // no new chits on it; chits already started carry on
}, withOptions());

schemeSchema.plugin(tenantPlugin);
schemeSchema.index({ tenantId: 1, id: 1 }, { unique: true });
module.exports = model('Scheme', schemeSchema, 'schemes');
