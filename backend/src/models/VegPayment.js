const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: money that moved. `in`: received from a customer (receipt VR-…), against one invoice or what they owe overall.
// `out`: paid to a vendor (for a Patti or overall) or a transport company (for a consignment or overall) (VS-…). A wrong one is reversed
// with a reason, never deleted. saleId and lotId are kept on payments made before Pattis and invoices replaced lots and bills.
const vegPaymentSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vy') },
  no: { type: String, required: true },
  kind: { type: String, enum: ['in', 'out'], required: true },
  partyId: { type: String, default: '', index: true },          // '' only for a walk-in bill's payment
  invoiceId: { type: String, default: '', index: true },
  pattiId: { type: String, default: '', index: true },
  transportId: { type: String, default: '' },
  saleId: { type: String, default: '' },     // legacy (bills before invoices)
  lotId: { type: String, default: '' },      // legacy (lots before Pattis)
  date: { type: String, required: true, match: DATE },
  amountPaise: { type: Number, required: true, min: 1 },
  mode: { type: String, enum: ['cash', 'upi', 'bank', 'other', 'deduction'], required: true },   // deduction: taken off what a customer owes, no money (not in the money totals)
  reference: { type: String, default: '', maxlength: 80 },
  note: { type: String, default: '', maxlength: 200 },
  lineIds: { type: [String], default: [] },     // money received for these vegetables (lines) of the invoice: paid in cash now, the rest of the bill stays on credit
  // A vegetable-wise less (mode 'deduction', on one invoice): for each vegetable (bill line), the ₹ per kg taken off and what it came to (kg × ₹ per kg).
  lessLines: { type: [{ _id: false, lineId: String, itemName: String, qtyMilli: Number, perKgPaise: Number, amountPaise: Number }], default: [] },
  advance: { type: Boolean, default: false },   // money paid to a vendor ahead of their Patti (an approver's); collected later on a Patti (VegPatti.advancePaise)
  requestId: { type: String, default: '' },
  status: { type: String, enum: ['posted', 'reversed'], default: 'posted' },
  reversedDate: { type: String, default: '' }, reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' },
  editedBy: { type: String, default: '' }, editedAt: { type: String, default: '' }, editReason: { type: String, default: '', maxlength: 200 },   // an advance put right in place
  by: { type: String, default: '' }
}, withOptions());

vegPaymentSchema.index({ tenantId: 1, no: 1 }, { unique: true });
vegPaymentSchema.index({ tenantId: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $gt: '' } } });
vegPaymentSchema.index({ tenantId: 1, date: 1 });
vegPaymentSchema.plugin(tenantPlugin);
module.exports = model('VegPayment', vegPaymentSchema, 'vegpayments');
