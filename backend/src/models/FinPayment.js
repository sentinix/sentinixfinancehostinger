const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Finance: money received from a client for one loan, and how it was shared out (allocation): to principal, to interest, to charges,
// and what was left over held as an advance. Kinds:
//   receipt          money received (cash, UPI, bank transfer, other), with a receipt number FR-0001…;
//   advance_applied  no money moves: an advance already held is used for interest as it falls due (or, at settlement, for the rest);
//   tds              no money moves: tax the borrower cut from the interest (TDS). It clears that interest, and is reversed with its receipt;
//   refund           an advance paid back to the client (money out, amountPaise below zero).
// requestId makes a repeated submission (a double tap, a retry) record the payment once. A wrong payment is reversed with a reason,
// never deleted.
const finPaymentSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('fp') },
  receiptNo: { type: String, default: '' },
  loanId: { type: String, required: true, index: true },
  clientId: { type: String, required: true, index: true },
  kind: { type: String, enum: ['receipt', 'advance_applied', 'tds', 'refund'], required: true },
  date: { type: String, required: true, match: DATE },
  amountPaise: { type: Number, required: true },               // money that moved: + in, − out, 0 for an advance used
  principalPaise: { type: Number, default: 0, min: 0 },
  interestPaise: { type: Number, default: 0, min: 0 },
  chargesPaise: { type: Number, default: 0, min: 0 },
  advancePaise: { type: Number, default: 0 },                  // + held as advance, − advance used or refunded
  tdsPaise: { type: Number, default: 0, min: 0 },              // receipt: the TDS the borrower cut, held by its 'tds' entry (not in amountPaise)
  paymentType: { type: String, enum: ['auto', 'interest', 'principal', 'manual', 'settlement', ''], default: '' },
  settlement: { type: Boolean, default: false },
  sameDay: { type: Boolean, default: false },                  // a part of the principal: a 30-day cycle charges what is left from this date on. Receipts from before this rule keep theirs (from the next day)
  links: { type: [String], default: [] },                      // settlement: the accrual, advance and rebate entries it made, reversed with it
  closing: { type: Schema.Types.Mixed, default: undefined },   // settlement: how the closing amount was worked out, for its receipt (closingOf in financeController.js)
  accrualId: { type: String, default: '' },                    // advance_applied: the interest it paid
  mode: { type: String, enum: ['cash', 'upi', 'bank', 'other', ''], default: '' },
  reference: { type: String, default: '', maxlength: 80 },
  remarks: { type: String, default: '', maxlength: 200 },
  requestId: { type: String, default: '' },
  status: { type: String, enum: ['posted', 'reversed'], default: 'posted' },
  reversedDate: { type: String, default: '' }, reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' },
  collectedBy: { type: String, default: '' }, collectedKey: { type: String, default: '' },   // the collection person: who took the money, when it may not be the login that entered it (services/collectionPerson.js)
  by: { type: String, default: '' },
  approvedBy: { type: String, default: '' },                   // a past date: the Owner who approved it
  seq: { type: Number, default: () => Date.now() }
}, withOptions());

finPaymentSchema.index({ tenantId: 1, receiptNo: 1 }, { unique: true, partialFilterExpression: { receiptNo: { $gt: '' } } });
finPaymentSchema.index({ tenantId: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $gt: '' } } });
finPaymentSchema.index({ tenantId: 1, accrualId: 1 }, { unique: true, partialFilterExpression: { kind: 'advance_applied', status: 'posted', accrualId: { $gt: '' } } });
finPaymentSchema.index({ tenantId: 1, date: 1 });
finPaymentSchema.plugin(tenantPlugin);
module.exports = model('FinPayment', finPaymentSchema, 'finpayments');
