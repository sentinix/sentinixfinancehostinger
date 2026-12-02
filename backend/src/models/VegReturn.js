const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: a return. Customer return: goods a customer brought back, credited to them at the rate they were billed (a credit
// note); each line waits for quality inspection, which sends the saleable weight back into its batch and writes the damaged weight off as
// wastage. Vendor return: goods we send back to a vendor out of a batch, taken off what we owe them (a debit note). Each refers to the
// original invoice or Patti where there is one. A wrong return is cancelled with a reason, which undoes its stock and money.
const line = new Schema({
  lineId: { type: String, required: true }, invoiceLineId: { type: String, default: '' }, itemId: { type: String, required: true }, itemName: String,
  batchId: { type: String, default: '' }, batchNo: { type: String, default: '' },
  boxes: { type: Number, default: 0, min: 0 }, bags: { type: Number, default: 0, min: 0 },   // the boxes / bags that came back (a customer return of a bill's line)
  qtyMilli: { type: Number, required: true, min: 1 }, ratePaise: { type: Number, default: 0, min: 0 }, amountPaise: { type: Number, default: 0 },
  inspected: { type: Boolean, default: false }, saleableMilli: { type: Number, default: 0, min: 0 }, damagedMilli: { type: Number, default: 0, min: 0 },
  inspectedBy: { type: String, default: '' }, inspectedAt: { type: String, default: '' }, inspectionNote: { type: String, default: '' },
  moveId: { type: String, default: '' }, wastageId: { type: String, default: '' },
  // Inspected: the goods went into a stock batch of the shop's own (batchId; toShop) — fromBatchId is the batch the bill line was sold from. The farmer is paid
  // for them on Patti rate fixing (within two days of the bill: its own line, an adjusted rate; later: as billed, the company's loss).
  toShop: { type: Boolean, default: false }, fromBatchId: { type: String, default: '' }
}, { _id: false });
const vegReturnSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vr') },
  no: { type: String, required: true },
  kind: { type: String, enum: ['customer', 'vendor'], required: true },
  date: { type: String, required: true, match: DATE },
  partyId: { type: String, required: true, index: true },
  invoiceId: { type: String, default: '' }, pattiId: { type: String, default: '' }, distributionId: { type: String, default: '' },
  lines: { type: [line], validate: v => v.length > 0 },
  amountPaise: { type: Number, required: true, min: 0 },
  trays: { type: Number, default: 0, min: 0 },
  reason: { type: String, default: '', maxlength: 200 },
  status: { type: String, enum: ['posted', 'cancelled'], default: 'posted' },
  cancelReason: { type: String, default: '' }, cancelledBy: { type: String, default: '' },
  by: { type: String, default: '' }
}, withOptions());

vegReturnSchema.index({ tenantId: 1, no: 1 }, { unique: true });
vegReturnSchema.index({ tenantId: 1, date: 1 });
vegReturnSchema.plugin(tenantPlugin);
module.exports = model('VegReturn', vegReturnSchema, 'vegreturns');
