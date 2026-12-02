const { Schema, model } = require('mongoose');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');
const { tenantPlugin } = require('../services/tenancy');

// One collection entry with its own date, receipt number, mode and collector.
const paymentSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('p') },
  chitId: { type: String, required: true },
  date: { type: String, required: true, match: DATE },
  time: { type: String, default: '' },
  days: { type: Number, required: true, min: 1 },
  amount: { type: Number, required: true, min: 0 },
  forDate: { type: String, default: '', match: DATE },  // set when one chosen missed day was collected; empty = an ordinary collection
  mode: { type: String, required: true },
  collector: { type: String, default: '' },
  by: { type: String, default: '' },           // username of the person who entered it
  receiptNo: { type: String, required: true },
  // A wrong entry is voided, never deleted: it stays on record but stops counting.
  voided: { type: Boolean, default: false },
  voidReason: { type: String, default: '' },
  voidedBy: { type: String, default: '' },     // username
  voidDate: { type: String, default: '' },     // India date it was voided on
  voidedAt: { type: Date, default: null },
  // A receipt can be corrected (mode, date, time, days) by whoever may void it. Every edit is kept: who, when, from and to.
  edited: { type: Boolean, default: false },
  history: [new Schema({ at: String, date: String, time: String, by: String, changes: [new Schema({ field: String, from: String, to: String }, { _id: false })] }, { _id: false })]
}, withOptions());

paymentSchema.index({ chitId: 1, date: 1 });
paymentSchema.index({ date: 1 });
// A missed day can be collected only once (a voided receipt frees it again).
paymentSchema.index({ chitId: 1, forDate: 1 }, { unique: true, partialFilterExpression: { forDate: { $gt: '' }, voided: false } });
// Receipts voided on a day (Today, Day close). Only void receipts are in this index, so it stays small.
paymentSchema.index({ voidDate: 1 }, { partialFilterExpression: { voided: true } });

paymentSchema.plugin(tenantPlugin);
paymentSchema.index({ tenantId: 1, receiptNo: 1 }, { unique: true });   // each organization numbers its own receipts
module.exports = model('Payment', paymentSchema, 'payments');
