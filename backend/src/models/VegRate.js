const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');

// Vegetables wholesale: the day's selling rate board, per vegetable. It only fills the rate on a new invoice line; each invoice keeps the rate
// it was billed at, so changing today's rate never touches an earlier invoice.
const vegRateSchema = new Schema({
  date: { type: String, required: true, match: DATE },
  itemId: { type: String, required: true },
  ratePaise: { type: Number, required: true, min: 0 },
  by: { type: String, default: '' }
}, withOptions());

vegRateSchema.index({ tenantId: 1, date: 1, itemId: 1 }, { unique: true });
vegRateSchema.plugin(tenantPlugin);
module.exports = model('VegRate', vegRateSchema, 'vegrates');
