const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: one stock movement of one batch, signed (+ in, − out). Every change to stock is one of these, written with the change
// to the batch's running total, and none is ever deleted or edited: a mistake is undone by a 'reversal' movement that names the one it undoes.
// `ref` names the record that caused it (a Patti, distribution, invoice, return, wastage, transfer, day-end count).
const vegMoveSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vm') },
  batchId: { type: String, required: true, index: true },
  itemId: { type: String, required: true },
  date: { type: String, required: true, match: DATE },
  type: { type: String, enum: ['opening', 'purchase', 'return_in', 'transfer_in', 'adjust_in', 'dispatch', 'sale', 'vendor_return', 'wastage', 'transfer_out', 'adjust_out', 'reversal'], required: true },
  qtyMilli: { type: Number, required: true },
  ref: { kind: { type: String, default: '' }, id: { type: String, default: '' }, no: { type: String, default: '' } },
  reason: { type: String, default: '', maxlength: 200 },
  override: { type: Boolean, default: false },              // allowed below zero by an approver
  reversalOf: { type: String, default: '' },
  reversedBy: { type: String, default: '' },                // the reversal movement, once undone
  by: { type: String, default: '' }
}, withOptions());

vegMoveSchema.index({ tenantId: 1, date: 1 });
vegMoveSchema.index({ tenantId: 1, 'ref.id': 1 });
vegMoveSchema.index({ tenantId: 1, reversalOf: 1 }, { unique: true, partialFilterExpression: { reversalOf: { $gt: '' } } });
vegMoveSchema.plugin(tenantPlugin);
module.exports = model('VegMove', vegMoveSchema, 'vegmoves');
