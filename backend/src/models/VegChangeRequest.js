const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: a request to edit or delete a bill (invoice) or an arrival. Anyone but an approver asks, with a reason; an approver answers.
// Delete approved: it is done at once (an invoice is cancelled, an arrival discarded), kept in the activity log.
// Edit approved: the one who asked may change it once (an invoice's rates, discounts, charges and note), then the request is 'done'.
const schema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vcr') },
  kind: { type: String, enum: ['invoice', 'arrival'], required: true },
  targetId: { type: String, required: true, index: true },
  targetNo: { type: String, default: '' },
  action: { type: String, enum: ['edit', 'delete'], required: true },
  reason: { type: String, required: true, maxlength: 200 },
  status: { type: String, enum: ['open', 'approved', 'rejected', 'done'], default: 'open', index: true },
  by: { type: String, default: '' }, at: { type: String, default: '' },
  answer: { type: String, default: '' }, answeredBy: { type: String, default: '' }, answeredAt: { type: String, default: '' }
}, withOptions());
schema.index({ tenantId: 1, status: 1, createdAt: -1 });
schema.plugin(tenantPlugin);
module.exports = model('VegChangeRequest', schema, 'vegchangerequests');
