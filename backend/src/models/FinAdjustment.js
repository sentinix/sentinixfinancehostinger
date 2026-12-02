const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Finance: an authorised change to what a client owes, other than interest accrued and payments:
//   charge               a permitted charge (a late fee, for example) added by an approver, only when Settings allow charges;
//   waiver_interest      interest let off (−);       waiver_charge   a charge let off (−);
//   interest_correction  interest corrected up or down by an approver, with a reason;
//   interest_recalc      posted by the system when a backdated repayment or a reversal changes the principal of a period already charged.
// Every one carries its reason; a wrong one is reversed, never deleted.
const finAdjustmentSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('fj') },
  loanId: { type: String, required: true, index: true },
  clientId: { type: String, required: true },
  kind: { type: String, enum: ['charge', 'waiver_interest', 'waiver_charge', 'interest_correction', 'interest_recalc'], required: true },
  date: { type: String, required: true, match: DATE },
  periodNo: { type: Number, default: 0 },
  interestPaise: { type: Number, default: 0 },     // + adds interest owed, − takes it off
  chargesPaise: { type: Number, default: 0 },
  reason: { type: String, default: '', maxlength: 300 },
  status: { type: String, enum: ['posted', 'reversed'], default: 'posted' },
  reversedDate: { type: String, default: '' }, reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' },
  by: { type: String, default: '' },
  seq: { type: Number, default: () => Date.now() }
}, withOptions());

finAdjustmentSchema.plugin(tenantPlugin);
module.exports = model('FinAdjustment', finAdjustmentSchema, 'finadjustments');
