const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: one batch of stock: the accepted weight of one Patti line (or opening stock, a location transfer, or rejected weight an
// approver let in), with its own purchase date, cost and grade. It keeps its cost when carried over to the next day: carryover never makes a
// new purchase. `availableMilli` is a running total kept in step, in the same atomic step, with the batch's movements (VegMove), so stock can
// never go below zero unless an approver overrides it where settings allow; the movements are the record and always add up to it.
const vegBatchSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vb') },
  batchNo: { type: String, required: true },
  seq: { type: Number, default: 0 },
  itemId: { type: String, required: true, index: true }, itemName: String, variety: String,
  grade: { type: String, default: 'A' },
  date: { type: String, required: true, match: DATE },       // purchase date
  // customer_return: goods a customer brought back (inspected): the shop's own stock (its resale is not the farmer's)
  source: { type: String, enum: ['purchase', 'arrival', 'opening', 'transfer', 'rejected_approved', 'customer_return'], default: 'purchase' },
  arrivalId: { type: String, default: '', index: true },
  pattiId: { type: String, default: '', index: true }, lineId: { type: String, default: '' }, vendorId: { type: String, default: '' },
  parentBatchId: { type: String, default: '' },
  location: { type: String, default: 'Main', maxlength: 40 },
  inMilli: { type: Number, required: true, min: 0 },          // what came in; cost is for this weight
  costPaise: { type: Number, required: true, min: 0 },
  availableMilli: { type: Number, required: true },
  status: { type: String, enum: ['open', 'cancelled'], default: 'open' },
  entryHeld: { type: Boolean, default: false },               // an approved arrival entry's stock: billed from that arrival only, never by the Sales entry or FIFO
  createdBy: { type: String, default: '' }
}, withOptions());

vegBatchSchema.index({ tenantId: 1, batchNo: 1 }, { unique: true });
vegBatchSchema.index({ tenantId: 1, itemId: 1, availableMilli: 1 });
vegBatchSchema.plugin(tenantPlugin);
module.exports = model('VegBatch', vegBatchSchema, 'vegbatches');
