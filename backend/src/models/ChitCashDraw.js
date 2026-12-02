const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Money taken from the cash in hand to pay an extra winner: when a Chit group has two or more auctions in the same month, its collection is not enough for every
// payout, and the rest comes from the cash in hand. The Final report shows it (Taken from cash in hand) from the day after `date`, less what the group's members have
// paid back since through the month(s) left with no winner (services/chitFinalReport.js cashInHand). One standing entry per auction; a wrong one is reversed (kept,
// with who and why), never deleted.
const chitCashDrawSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('cd') },
  groupId: { type: String, required: true, index: true },
  auctionId: { type: String, required: true },
  month: { type: Number, required: true, min: 1 },
  winnerName: { type: String, default: '' },
  amountPaise: { type: Number, required: true, min: 1 },
  date: { type: String, required: true, match: DATE },   // the day it was taken (the extra winner was paid)
  note: { type: String, default: '', maxlength: 200 },
  status: { type: String, enum: ['held', 'reversed'], default: 'held' },
  reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' }, reversedAt: { type: String, default: '' },
  createdBy: { type: String, default: '' }
}, withOptions());

chitCashDrawSchema.index({ tenantId: 1, auctionId: 1 }, { unique: true, partialFilterExpression: { status: 'held' } });
chitCashDrawSchema.plugin(tenantPlugin);
module.exports = model('ChitCashDraw', chitCashDrawSchema, 'chitcashdraws');
