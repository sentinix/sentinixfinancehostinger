const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Investor Borrowings: money paid to an investor. interestPaise is the whole interest; tdsPaise is the part of it kept back for the government (its TdsEntry is tdsEntryId), so the
// investor gets interest − TDS + principal. Can be corrected (the activity log keeps what it was) or reversed with a reason, never deleted; its TDS entry follows.
const investorPaymentSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('ip') },
  voucherNo: { type: String, required: true },                  // IP-0001…
  borrowingId: { type: String, required: true, index: true }, borrowingNo: { type: String, required: true }, name: { type: String, required: true },   // no and name as they were when paid
  date: { type: String, required: true, match: DATE },
  interestPaise: { type: Number, default: 0, min: 0 },
  tdsPaise: { type: Number, default: 0, min: 0 },
  principalPaise: { type: Number, default: 0, min: 0 },
  mode: { type: String, enum: ['cash', 'bank'], required: true },
  reference: { type: String, default: '', maxlength: 80 },
  note: { type: String, default: '', maxlength: 200 },
  tdsEntryId: { type: String, default: '' },
  requestId: { type: String, default: '' },
  status: { type: String, enum: ['posted', 'reversed'], default: 'posted' },
  reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' }, reversedDate: { type: String, default: '' },
  editedBy: { type: String, default: '' }, editedDate: { type: String, default: '' },
  by: { type: String, default: '' }
}, withOptions());

investorPaymentSchema.index({ tenantId: 1, date: 1 });
investorPaymentSchema.index({ tenantId: 1, voucherNo: 1 }, { unique: true });
investorPaymentSchema.index({ tenantId: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $gt: '' } } });
investorPaymentSchema.plugin(tenantPlugin);
module.exports = model('InvestorPayment', investorPaymentSchema, 'investorpayments');
