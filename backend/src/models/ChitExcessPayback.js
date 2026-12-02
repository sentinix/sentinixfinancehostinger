const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Money paid back to a member ticked as an excess member of a Chit group: what they paid for the months auctioned is still to be paid back to them (the Excess line
// of the reports); each payback takes that much off what is owed and off the group's cash held, and is money out in the cash book. A wrong entry is reversed (kept,
// with who and why), never deleted.
const chitExcessPaybackSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('cx') },
  groupId: { type: String, required: true, index: true },
  memberId: { type: String, required: true },
  memberName: { type: String, default: '' },
  amountPaise: { type: Number, required: true, min: 1 },
  mode: { type: String, enum: ['cash', 'upi', 'bank'], default: 'cash' },
  date: { type: String, required: true, match: DATE },
  note: { type: String, default: '', maxlength: 200 },
  status: { type: String, enum: ['held', 'reversed'], default: 'held' },
  reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' }, reversedAt: { type: String, default: '' },
  createdBy: { type: String, default: '' }
}, withOptions());

chitExcessPaybackSchema.plugin(tenantPlugin);
module.exports = model('ChitExcessPayback', chitExcessPaybackSchema, 'chitexcesspaybacks');
