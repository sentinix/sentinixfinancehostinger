const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Money paid out to the winner of an auction in a simple Chit group (the net payable: chit value − auction amount). It can be paid in parts; never more than what
// is still to pay. A wrong entry is reversed (kept, with who and why), never deleted.
const chitPayoutSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('co') },
  groupId: { type: String, required: true, index: true },
  auctionId: { type: String, required: true, index: true },
  month: { type: Number, required: true, min: 1 },
  memberId: { type: String, required: true },
  memberName: { type: String, default: '' },
  amountPaise: { type: Number, required: true, min: 1 },   // what this settles of the winner's payout: money paid + the deduction
  deductionPaise: { type: Number, default: 0, min: 0 },     // kept back for what the winner owed (entered as their payments, linkId = this payout)
  mode: { type: String, enum: ['cash', 'upi', 'bank', 'company', ''], default: '' },   // how the money part was paid ('' when all of it was a deduction; 'company': kept by the company, no money out)
  fromHeldId: { type: String, default: '' },   // paid from the money kept on an auction taken by the company (that auction's id)
  date: { type: String, required: true, match: DATE },
  note: { type: String, default: '', maxlength: 200 },
  status: { type: String, enum: ['held', 'reversed'], default: 'held' },
  reverseReason: { type: String, default: '' },
  reversedBy: { type: String, default: '' },
  reversedAt: { type: String, default: '' },
  createdBy: { type: String, default: '' },
  edits: { type: [new Schema({ at: String, by: String, reason: String, before: Schema.Types.Mixed, after: Schema.Types.Mixed }, { _id: false })], default: [] }   // corrections: the figures before and after, who and why
}, withOptions());

chitPayoutSchema.plugin(tenantPlugin);
module.exports = model('ChitPayout', chitPayoutSchema, 'chitpayouts');
