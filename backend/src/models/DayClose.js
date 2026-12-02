const { Schema, model } = require('mongoose');
const { withOptions, DATE } = require('./options');
const { tenantPlugin } = require('../services/tenancy');

// Whether a collector's cash for a date has been received at the office.
const dayCloseSchema = new Schema({
  date: { type: String, required: true, match: DATE },
  collector: { type: String, required: true },
  received: { type: Boolean, default: false }
}, withOptions());

dayCloseSchema.index({ tenantId: 1, date: 1, collector: 1 }, { unique: true });

dayCloseSchema.plugin(tenantPlugin);
module.exports = model('DayClose', dayCloseSchema, 'dayclose');
