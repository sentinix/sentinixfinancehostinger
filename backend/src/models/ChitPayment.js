const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Money in or out of one member's account for one month of a simple Chit group. What they have paid for the month is the sum of the entries that stand:
// - payment: collected from the member (cash, UPI or bank);
// - advance: an amount typed in the old "Advance paid" box, kept as a payment;
// - move_out / move_in: excess moved to another month of this group, or to a group the same person is in. The two halves share linkId and are reversed together.
// - takeover_out / takeover_in: when a member discontinues, what they paid passes to the company seat that takes their place (see ChitExit).
// - credit_in / credit_out: excess held with the member (ChitWallet) used for this month, or this month's excess moved to be held with the member. linkId pairs the halves.
// A wrong entry is reversed (kept, with who and why), never deleted.
const chitPaymentSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('cp') },
  groupId: { type: String, required: true, index: true },
  month: { type: Number, required: true, min: 1 },
  memberId: { type: String, required: true },
  kind: { type: String, enum: ['payment', 'advance', 'move_out', 'move_in', 'takeover_out', 'takeover_in', 'credit_in', 'credit_out', 'deduction'], required: true },   // deduction: taken off the member's auction payout for what they owed
  amountPaise: { type: Number, required: true },   // + in, − out
  lateFeePaise: { type: Number, default: 0, min: 0 },   // a payment only: the late fee taken with it, on top of amountPaise (the instalment) and never counted towards the month (services/chitLateFee.js)
  mode: { type: String, enum: ['cash', 'upi', 'bank', ''], default: '' },
  date: { type: String, required: true, match: DATE },
  note: { type: String, default: '', maxlength: 200 },
  receiptNo: { type: String, default: '' },   // payments and old advances: C-0001…, given when collected (or when its receipt is first printed)
  linkId: { type: String, default: '' },
  other: { groupId: String, groupName: String, month: Number, memberId: String, memberName: String },   // a move: where it went or came from (memberId: the other person, when it was moved between two people)
  fromPaymentId: { type: String, default: '' },
  bulkId: { type: String, default: undefined },   // a move made by Bulk move: every entry of one bulk move shares it (undone together)
  earlier: { type: Boolean, default: undefined },   // collected on or after its month's auction date ON PURPOSE (to clear that month's shortage): not moved to the next month
  auto: { type: Boolean, default: false },         // a move made by the system: an advance applied to an earlier month's shortage (see applyAdvancesToShortage)   // a move_out made from one payment (Move on a payment entry): the payment it was taken from
  status: { type: String, enum: ['held', 'reversed'], default: 'held' },
  reverseReason: { type: String, default: '' },
  reversedBy: { type: String, default: '' },
  reversedAt: { type: String, default: '' },
  edits: [{ _id: false, by: String, at: String, reason: String, fromAmountPaise: Number, fromDate: String, fromMode: String, fromLateFeePaise: Number, fromCollectedBy: String }],
  // The whole payment re-filed into another month of its group (Move, Bulk move): each time, the month it left and the one it went to, who, when and why.
  refiles: { type: [{ _id: false, from: Number, to: Number, by: String, at: String, reason: String, bulkId: String }], default: undefined },   // each correction of the amount, date or mode: what it was before, who changed it and why
  collectedBy: { type: String, default: '' }, collectedKey: { type: String, default: '' },   // the collection person: who took the money, when it may not be the login that entered it (services/collectionPerson.js)
  createdBy: { type: String, default: '' }
}, withOptions());

chitPaymentSchema.index({ tenantId: 1, groupId: 1, month: 1, memberId: 1 });
chitPaymentSchema.plugin(tenantPlugin);
module.exports = model('ChitPayment', chitPaymentSchema, 'chitpayments');
