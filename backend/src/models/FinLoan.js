const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Finance: one finance transaction (a loan) to one client, with its own agreed terms: they are copied in when it is made, so changing
// the defaults in Settings never changes a loan. Draft → pending (sent for approval) → active (the money was given: `disbursement`) →
// closed (settled); or cancelled. "Overdue" is worked out, never stored. After the money is given, the terms change only through
// `POST /finance/loans/:id/terms` (with a reason, from a future interest period), and each change is kept in `termHistory`.
// The balances are never stored here: they are worked out from the accruals, adjustments and payments (services/financeBook.js).
const change = new Schema({ field: String, from: String, to: String }, { _id: false });
const finLoanSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('fl') },
  loanNo: { type: String, required: true },
  clientId: { type: String, required: true, index: true },
  principalPaise: { type: Number, required: true, min: 1 },
  dateGiven: { type: String, required: true, match: DATE },
  interestStartDate: { type: String, required: true, match: DATE },
  dueDay: { type: Number, default: 0, min: 0, max: 31 },          // 0: the interest start date's own day
  method: { type: String, enum: ['cycle30', 'flat', 'reducing', 'daily'], required: true },
  rates: [new Schema({ fromPeriod: { type: Number, min: 1 }, rateBp: { type: Number, min: 0 }, ratePeriod: { type: String, enum: ['month', 'year', 'day'] } }, { _id: false })],
  dayCount: { type: String, enum: ['act_365', 'act_360', 'act_act'], default: 'act_365' },
  partialMonth: { type: String, enum: ['full', 'prorate'], default: 'prorate' },
  rounding: { type: String, enum: ['half_up', 'half_even', 'floor', 'ceil'], default: 'half_up' },
  precision: { type: String, enum: ['paise', 'rupee'], default: 'paise' },
  tenureMonths: { type: Number, default: 0, min: 0, max: 600 },
  maturityDate: { type: String, default: '' },                     // '' = no fixed maturity
  accrueAfterMaturity: { type: Boolean, default: true },           // false: no interest after the maturity date
  graceDays: { type: Number, default: 0, min: 0, max: 365 },
  remarks: { type: String, default: '', maxlength: 300 },
  security: { type: String, default: '', maxlength: 200 },         // what stands behind the loan, as words: a cheque, a document, a guarantor, a chit
  status: { type: String, enum: ['draft', 'pending', 'active', 'closed', 'cancelled'], default: 'draft' },
  submittedBy: { type: String, default: '' },
  disbursement: {
    date: { type: String, default: '' }, mode: { type: String, default: '' }, reference: { type: String, default: '' },
    by: { type: String, default: '' }, at: { type: String, default: '' },
    reversedDate: { type: String, default: '' }, reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' }
  },
  closedDate: { type: String, default: '' }, closedBy: { type: String, default: '' }, closeNote: { type: String, default: '' },
  closeKind: { type: String, enum: ['', 'foreclosed'], default: '' },   // foreclosed: paid off in full before its maturity date (or with none)
  cancelReason: { type: String, default: '' }, cancelledBy: { type: String, default: '' },
  termHistory: [new Schema({ at: String, by: String, reason: String, changes: [change] }, { _id: false })],
  lock: { token: { type: String, default: '' }, at: { type: Number, default: 0 } },   // one change at a time per loan (services/financeStore.js)
  createdBy: { type: String, default: '' }
}, withOptions());

finLoanSchema.index({ tenantId: 1, loanNo: 1 }, { unique: true });
finLoanSchema.index({ tenantId: 1, status: 1 });
finLoanSchema.plugin(tenantPlugin);
module.exports = model('FinLoan', finLoanSchema, 'finloans');
