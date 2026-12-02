const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: stock written off: spoiled, damaged, lost on a delivery, a day-end count short, or damaged goods a customer returned.
// It is taken out of its batch ('wastage' movement) and its cost (the batch's cost for that weight, kept as it was that day) goes into the
// profit reports. Reversed with a reason, never deleted.
const vegWastageSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vw') },
  no: { type: String, required: true },
  date: { type: String, required: true, match: DATE },
  batchId: { type: String, default: '', index: true }, batchNo: String,   // '' for load stock written off (source.kind 'load')
  itemId: { type: String, required: true }, itemName: String,
  qtyMilli: { type: Number, required: true, min: 0 },   // load stock: its kg (kg, loose kg and the kg of its boxes and bags, packMilli); boxes and bags are counted below
  boxes: { type: Number, default: 0 }, bags: { type: Number, default: 0 }, looseMilli: { type: Number, default: 0 }, packMilli: { type: Number, default: 0 }, vendorId: { type: String, default: '' },
  loadId: { type: String, default: '' }, loadLineId: { type: String, default: '' },
  costPaise: { type: Number, required: true, min: 0 },
  reason: { type: String, enum: ['spoilage', 'damage', 'transit', 'count', 'customer_return', 'unsold', 'other'], required: true },
  note: { type: String, default: '', maxlength: 200 },
  source: { kind: { type: String, default: '' }, id: { type: String, default: '' }, no: { type: String, default: '' } },
  moveId: { type: String, default: '' },
  status: { type: String, enum: ['posted', 'reversed'], default: 'posted' },
  reversedAt: { type: String, default: '' }, reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' },
  by: { type: String, default: '' }
}, withOptions());

vegWastageSchema.index({ tenantId: 1, no: 1 }, { unique: true });
vegWastageSchema.index({ tenantId: 1, date: 1 });
vegWastageSchema.plugin(tenantPlugin);
module.exports = model('VegWastage', vegWastageSchema, 'vegwastages');
