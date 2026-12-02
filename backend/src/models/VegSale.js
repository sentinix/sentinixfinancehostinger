const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// LEGACY: read only by the one-time migration to Pattis, batches and invoices (services/vegMigration.js). Nothing writes it any more.
// Vegetables: one bill. Each line sells a quantity out of one lot at a rate. A walk-in sale (no customer) is paid in full at once;
// a customer's sale may be partly or wholly on credit. Money received with the bill is a VegPayment that names the sale.
// A wrong bill is cancelled with a reason (its quantities go back to their lots, its payments are reversed), never deleted.
const line = new Schema({
  lotId: { type: String, required: true }, lotNo: String, item: String, unit: String,
  qtyMilli: { type: Number, required: true, min: 1 }, ratePaise: { type: Number, required: true, min: 0 }, amountPaise: { type: Number, required: true, min: 0 }
}, { _id: false });
const vegSaleSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vs') },
  billNo: { type: String, required: true },
  date: { type: String, required: true, match: DATE },
  time: { type: String, default: '' },
  customerId: { type: String, default: '', index: true },       // '' = walk-in
  lines: { type: [line], validate: v => v.length > 0 },
  totalPaise: { type: Number, required: true, min: 0 },
  note: { type: String, default: '', maxlength: 200 },
  requestId: { type: String, default: '' },
  status: { type: String, enum: ['posted', 'cancelled'], default: 'posted' },
  cancelledDate: { type: String, default: '' }, cancelReason: { type: String, default: '' }, cancelledBy: { type: String, default: '' },
  by: { type: String, default: '' }
}, withOptions());

vegSaleSchema.index({ tenantId: 1, billNo: 1 }, { unique: true });
vegSaleSchema.index({ tenantId: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $gt: '' } } });
vegSaleSchema.index({ tenantId: 1, date: 1 });
vegSaleSchema.index({ tenantId: 1, 'lines.lotId': 1 });
vegSaleSchema.plugin(tenantPlugin);
module.exports = model('VegSale', vegSaleSchema, 'vegsales');
