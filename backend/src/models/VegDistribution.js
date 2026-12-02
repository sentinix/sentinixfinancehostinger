const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: one delivery to one customer, many vegetables. Dispatching takes the stock out at once ('dispatch' movements). On
// delivery each line records what the customer received and returned there and then; the rest is short (lost on the way, written off as
// wastage). Billing it makes one invoice of the received weight, which takes NO more stock out (the dispatch already did): `invoiceId` is
// set in one atomic step, so a delivery can never be billed twice. dispatched → delivered → invoiced; or cancelled (stock and trays back).
const part = new Schema({ batchId: String, batchNo: String, qtyMilli: Number, moveId: String }, { _id: false });
const line = new Schema({
  lineId: { type: String, required: true }, itemId: { type: String, required: true }, itemName: String, grade: String,
  parts: { type: [part], default: [] }, qtyMilli: { type: Number, required: true, min: 1 },
  receivedMilli: { type: Number, default: 0, min: 0 }, returnedMilli: { type: Number, default: 0, min: 0 }, shortMilli: { type: Number, default: 0, min: 0 },
  trays: { type: Number, default: 0, min: 0 }
}, { _id: false });
const vegDistributionSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vd') },
  no: { type: String, required: true },
  date: { type: String, required: true, match: DATE },
  customerId: { type: String, required: true, index: true },
  lines: { type: [line], validate: v => v.length > 0 },
  trays: { type: Number, default: 0, min: 0 },
  vehicle: { type: String, default: '', maxlength: 40 }, note: { type: String, default: '', maxlength: 200 },
  status: { type: String, enum: ['dispatched', 'delivered', 'invoiced', 'cancelled'], default: 'dispatched' },
  deliveredAt: { type: String, default: '' }, deliveredBy: { type: String, default: '' },
  returnId: { type: String, default: '' }, wastageIds: { type: [String], default: [] },
  invoiceId: { type: String, default: '' },
  cancelReason: { type: String, default: '' }, cancelledBy: { type: String, default: '' },
  requestId: { type: String, default: '' },
  by: { type: String, default: '' }
}, withOptions());

vegDistributionSchema.index({ tenantId: 1, no: 1 }, { unique: true });
vegDistributionSchema.index({ tenantId: 1, date: 1 });
vegDistributionSchema.index({ tenantId: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $gt: '' } } });
vegDistributionSchema.plugin(tenantPlugin);
module.exports = model('VegDistribution', vegDistributionSchema, 'vegdistributions');
