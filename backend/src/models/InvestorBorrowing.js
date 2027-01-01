const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Investor Borrowings: money the business borrowed from an outside investor (never a loan given: those are FinLoan). Interest runs on the principal still held, at a rate for every
// 30 days, by the same 30-day cycle as the loans (services/investorBook.js). What is owed is worked out from the payments (InvestorPayment), never stored.
// A wrong entry is reversed with a reason, never deleted. The collection is not called 'investors' or 'investments': an old start-up step drops those names.
const investorBorrowingSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('ib') },
  no: { type: String, required: true },                         // IB-0001…
  name: { type: String, required: true, maxlength: 80 },
  phone: { type: String, default: '', maxlength: 16 },
  pan: { type: String, default: '' },
  senior: { type: Boolean, default: false },
  principalPaise: { type: Number, required: true, min: 1 },     // borrowed
  rateBp: { type: Number, required: true, min: 1 },             // % for 30 days, in hundredths (1.5% = 150)
  // How often the interest is paid: at the end of every 30-day cycle, or every day (rateBp ÷ 30 a day). Borrowings recorded before the choice have none and are monthly.
  payoutFrequency: { type: String, enum: ['DAILY', 'MONTHLY_30D'], default: 'MONTHLY_30D' },
  rateUnit: { type: String, enum: ['month', 'day'], default: 'month' },   // how the rate was typed; day: % a day, kept in rateBp × 30
  // The rate and schedule above count from termsFrom ('': from the start). Changed from a later date, the earlier ones stay here, oldest first, each from its own date, so interest before the change stays as it was.
  termsFrom: { type: String, default: '' },
  pastTerms: { type: [{ _id: false, from: String, rateBp: Number, rateUnit: String, payoutFrequency: String }], default: undefined },
  startDate: { type: String, required: true, match: DATE },
  mode: { type: String, enum: ['cash', 'bank'], required: true },   // how it was received; bank: bank or UPI
  reference: { type: String, default: '', maxlength: 80 },
  security: { kind: { type: String, enum: ['none', 'note', 'cheque', 'both'], default: 'none' }, details: { type: String, default: '', maxlength: 200 } },   // promissory note, cheque or both given to the investor
  note: { type: String, default: '', maxlength: 200 },
  requestId: { type: String, default: '' },
  status: { type: String, enum: ['active', 'reversed'], default: 'active' },
  reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' }, reversedDate: { type: String, default: '' },
  lock: { token: { type: String, default: '' }, at: { type: Number, default: 0 } },
  by: { type: String, default: '' }
}, withOptions());

investorBorrowingSchema.index({ tenantId: 1, no: 1 }, { unique: true });
investorBorrowingSchema.index({ tenantId: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $gt: '' } } });
investorBorrowingSchema.plugin(tenantPlugin);
module.exports = model('InvestorBorrowing', investorBorrowingSchema, 'investorborrowings');
