const { Schema, model } = require('mongoose');
const { withOptions } = require('./options');
const { tenantPlugin } = require('../services/tenancy');

const paymentModeSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  archived: { type: Boolean, default: false }   // not offered for new payments; old receipts keep the name
}, withOptions());

paymentModeSchema.plugin(tenantPlugin);
paymentModeSchema.index({ tenantId: 1, name: 1 }, { unique: true });
module.exports = model('PaymentMode', paymentModeSchema, 'modes');
