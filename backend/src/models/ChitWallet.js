const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Excess held with a member of the Chit menu: money that belongs to no group yet and can be used later for any month of any group the person is in. The balance is the
// sum of the entries that stand:
// - deposit: the part of money collected from the member (Collect from member) that was not split to any group month (+, carries the collection's receipt number);
// - move_in: a month's excess in a group moved to the member (+; the group's half is a ChitPayment 'credit_out');
// - apply: held excess used for a group month (−; the group's half is a ChitPayment 'credit_in').
// The halves of a collection or a move share linkId and are reversed together. A wrong entry is reversed (kept, with who and why), never deleted.
const chitWalletSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('cw') },
  memberId: { type: String, required: true, index: true },
  kind: { type: String, enum: ['deposit', 'move_in', 'apply'], required: true },
  amountPaise: { type: Number, required: true },   // + in, − out
  mode: { type: String, enum: ['cash', 'upi', 'bank', ''], default: '' },
  date: { type: String, required: true, match: DATE },
  note: { type: String, default: '', maxlength: 200 },
  receiptNo: { type: String, default: '' },
  linkId: { type: String, default: '' },
  other: { groupId: String, groupName: String, month: Number, memberId: String, memberName: String },   // move_in / apply: the group month it came from or went to
  edits: [{ _id: false, by: String, at: String, reason: String, fromAmountPaise: Number }],   // a deposit changed with its payment's correction: what it was before, who and why
  status: { type: String, enum: ['held', 'reversed'], default: 'held' },
  reverseReason: { type: String, default: '' },
  reversedBy: { type: String, default: '' },
  reversedAt: { type: String, default: '' },
  createdBy: { type: String, default: '' }
}, withOptions());

chitWalletSchema.index({ tenantId: 1, memberId: 1, date: 1 });
chitWalletSchema.plugin(tenantPlugin);
module.exports = model('ChitWallet', chitWalletSchema, 'chitwallets');
