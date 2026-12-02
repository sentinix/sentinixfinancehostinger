const { Schema, model } = require('mongoose');
const { withOptions } = require('./options');
const { tenantPlugin } = require('../services/tenancy');

const collectorSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  archived: { type: Boolean, default: false }   // no active blocks: not offered for blocks or user links
}, withOptions());

collectorSchema.plugin(tenantPlugin);
collectorSchema.index({ tenantId: 1, name: 1 }, { unique: true });
module.exports = model('Collector', collectorSchema, 'collectors');
