const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Cash Management (services/cashInHand.js): an entry of the Actual cash in hand menu. Only money that is not already in another record is entered here (other cash
// received, cash paid, cash expenses, cash taken to or brought from the bank); a collection, payout or expense already recorded elsewhere is never entered again.
// kind 'verify' moves no money: it says how an existing record whose mode is not known was paid (sourceKey names it, '<source>:<id>'), so that record is counted (in
// cash) or left out (UPI, bank). One standing verification per record. Only a confirmed entry in cash changes the physical cash. Corrections keep what it was before
// (edits) and a wrong entry is reversed with a reason, never deleted.
const cashTxnSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('ct') },
  kind: { type: String, enum: ['received', 'paid', 'expense', 'to_bank', 'from_bank', 'verify'], required: true },
  date: { type: String, required: true, match: DATE },
  time: { type: String, default: '', match: /^(\d{2}:\d{2})?$/ },
  amountPaise: { type: Number, required: true, min: 0 },
  mode: { type: String, enum: ['cash', 'upi', 'bank'], default: 'cash' },
  category: { type: String, enum: ['collection', 'payout', 'expense', 'other', 'transfer', 'commission', ''], default: 'other' },   // what it was for: a collection or payout not entered in Chit, an expense, the owner taking commission out (paid), other
  code: { type: String, default: '', maxlength: 20 },   // its ledger head on the Varavu & Outward report (services/daybook.js)
  groupId: { type: String, default: '' }, groupName: { type: String, default: '' },
  memberId: { type: String, default: '' }, memberName: { type: String, default: '', maxlength: 100 },
  reference: { type: String, default: '', maxlength: 100 },   // the related collection, payout or expense reference (receipt no., voucher…)
  sourceKey: { type: String, default: '' },                  // 'verify': the record it is about
  note: { type: String, default: '', maxlength: 300 },
  status: { type: String, enum: ['pending', 'confirmed', 'reversed'], default: 'confirmed' },   // pending: waits for approval, not counted
  createdBy: { type: String, default: '' },
  approvedBy: { type: String, default: '' }, approvedAt: { type: String, default: '' },
  reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' }, reversedAt: { type: String, default: '' },
  edits: { type: [new Schema({ at: String, by: String, reason: String, before: Schema.Types.Mixed }, { _id: false })], default: [] }
}, withOptions({ timestamps: true }));

cashTxnSchema.index({ tenantId: 1, date: 1 });
// One standing verification per record: the same collection can never be confirmed (and counted) twice.
cashTxnSchema.index({ tenantId: 1, sourceKey: 1 }, { unique: true, partialFilterExpression: { kind: 'verify', status: { $in: ['pending', 'confirmed'] } } });
cashTxnSchema.plugin(tenantPlugin);
module.exports = model('CashTxn', cashTxnSchema, 'cashtxns');
