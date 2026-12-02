const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');

// What one member has paid in advance for one month of a simple Chit group. One row per member per month; entering it again replaces the amount (the audit trail keeps
// each change). What they owe that month, and so the excess or shortage, is worked out from the month's auctions (services/chitAuction.js).
const chitAdvanceSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('cv') },
  groupId: { type: String, required: true, index: true },
  month: { type: Number, required: true, min: 1 },
  memberId: { type: String, required: true },
  amountPaise: { type: Number, required: true, min: 0 },
  updatedBy: { type: String, default: '' }
}, withOptions());

chitAdvanceSchema.index({ tenantId: 1, groupId: 1, month: 1, memberId: 1 }, { unique: true });
chitAdvanceSchema.plugin(tenantPlugin);
module.exports = model('ChitAdvance', chitAdvanceSchema, 'chitadvances');
