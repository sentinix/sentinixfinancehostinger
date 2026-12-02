const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// One money movement of the company's auctions (services/chitCompany.js): a disbursement (the company gives the prize out) or a recovery (money comes back). One entry is
// one payment: its allocations say which company auctions it belongs to and how it splits (principal, interest, interest kept or waived, other deductions with a reason),
// so a final-month settlement can cover several earlier auctions and each part stays traceable. Never edited or deleted: a wrong entry is reversed with a reason.
const allocationSchema = new Schema({
  auctionId: { type: String, required: true },
  groupId: { type: String, default: '' },
  auctionRef: { type: String, default: '' },
  principalPaise: { type: Number, default: 0, min: 0 },          // disbursement: principal lent (gross); recovery: principal received
  interestPaise: { type: Number, default: 0, min: 0 },           // recovery: interest received
  interestDeductionPaise: { type: Number, default: 0, min: 0 },  // disbursement: interest kept back upfront; recovery: interest waived
  otherDeductionPaise: { type: Number, default: 0, min: 0 },     // recovery: principal written off or an approved cost (no cash)
  otherReason: { type: String, default: '' },
  balancePaise: { type: Number, default: 0 }                     // the auction's principal outstanding after this entry, when it was saved
}, { _id: false });

const chitCompanyEntrySchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('ce') },
  ref: { type: String, default: '' },                            // CE-0001…
  kind: { type: String, enum: ['disbursement', 'recovery'], required: true },
  date: { type: String, required: true, match: DATE },
  chitMonth: { type: Number, default: 0, min: 0 },               // the chit month it settles (the final month, for one), when given
  cashPaise: { type: Number, required: true, min: 0 },           // the cash that moved: out for a disbursement, in for a recovery
  mode: { type: String, enum: ['cash', 'upi', 'bank', ''], default: '' },
  reference: { type: String, default: '' },
  supportingRef: { type: String, default: '' },
  note: { type: String, default: '' },
  allocations: { type: [allocationSchema], default: [] },
  requestKey: { type: String },                                  // the screen's key for one submission: a double click saves once
  status: { type: String, enum: ['held', 'reversed'], default: 'held' },
  reverseReason: { type: String, default: '' },
  reversedBy: { type: String, default: '' },
  reversedAt: { type: String, default: '' },
  createdBy: { type: String, default: '' }
}, withOptions());

chitCompanyEntrySchema.index({ tenantId: 1, requestKey: 1 }, { unique: true, partialFilterExpression: { requestKey: { $type: 'string' } } });
chitCompanyEntrySchema.index({ tenantId: 1, 'allocations.auctionId': 1 });
chitCompanyEntrySchema.plugin(tenantPlugin);
module.exports = model('ChitCompanyEntry', chitCompanyEntrySchema, 'chitcompanyentries');
