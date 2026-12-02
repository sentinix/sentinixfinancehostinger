const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Property management: money of an agreement. rent: rent and maintenance received (paid to the oldest dues first); deposit: deposit received; adjust: part of
// the deposit used for unpaid dues at move-out (counts as rent paid, leaves the deposit held); refund: deposit paid back. A wrong entry is reversed, never deleted.
const schema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('px') },
  receiptNo: { type: String, default: '' },
  agreementId: { type: String, required: true, index: true },
  propertyId: { type: String, required: true }, renterId: { type: String, required: true },
  kind: { type: String, enum: ['rent', 'deposit', 'adjust', 'damages', 'refund', 'rentback'], required: true },   // damages: taken from the deposit at move-out; rentback: rent paid ahead, paid back at move-out
  date: { type: String, required: true, match: DATE, index: true },
  amountPaise: { type: Number, required: true, min: 1 },
  mode: { type: String, enum: ['cash', 'upi', 'bank', 'other', ''], default: 'cash' },
  reference: { type: String, default: '', maxlength: 80 },
  note: { type: String, default: '', maxlength: 200 },
  status: { type: String, enum: ['posted', 'reversed'], default: 'posted' },
  reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' }, reversedAt: { type: String, default: '' },
  requestId: { type: String, default: '' },
  edits: { type: [Schema.Types.Mixed], default: [] },   // each correction of a receipt: { at, by, reason, previous }
  by: { type: String, default: '' }
}, withOptions());
schema.index({ tenantId: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $gt: '' } } });
schema.plugin(tenantPlugin);
module.exports = model('PropPayment', schema, 'proppayments');
