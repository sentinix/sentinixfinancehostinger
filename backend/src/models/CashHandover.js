const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Agent cash handover: the chit and Finance cash one person collected on a day (chit only before 2026-12-30), counted note by note and given to the office cashier (services/cashHandover.js). It says who holds
// the money; it moves no money of its own. Cash Management counts a receipt when it is saved, so a handover is never added to the office cash.
// status: 'sent' (the agent counted and sent it) → 'approved' (the cashier counted and signed) → 'reversed' (approved wrongly; kept, with who and why).
// lines: the cash entries it covers, each as it was when approved. An entry is in one approved handover only (the unique index), so cash is never handed over twice.
const cashHandoverSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('ho') },
  no: { type: String, default: '' },                                   // H-20261228-01, given when approved
  date: { type: String, required: true, match: DATE },                 // the collection day
  agent: { type: String, required: true }, agentName: { type: String, default: '' },   // whose collection it is: a login, or 'name:…' for a person without one (services/collectionPerson.js)
  status: { type: String, enum: ['sent', 'approved', 'reversed'], required: true },
  lines: { type: [new Schema({ key: String, amountPaise: Number }, { _id: false })], default: [] },
  expectedPaise: { type: Number, required: true, min: 0 },
  counts: { type: Schema.Types.Mixed, default: {} }, coinsPaise: { type: Number, default: 0, min: 0 },   // notes: { '500': 12, … }
  countedPaise: { type: Number, required: true, min: 0 },
  note: { type: String, default: '', maxlength: 300 },                 // why it is short or extra
  sentPaise: { type: Number, default: undefined }, sentNote: { type: String, default: '' }, sentAt: { type: String, default: '' },   // what the agent counted, kept beside the cashier's count
  approvedBy: { type: String, default: '' }, approvedByName: { type: String, default: '' }, approvedAt: { type: String, default: '' },
  reversedBy: { type: String, default: '' }, reversedAt: { type: String, default: '' }, reverseReason: { type: String, default: '' }
}, withOptions({ timestamps: true, minimize: false }));

cashHandoverSchema.index({ tenantId: 1, date: 1, agent: 1 });
cashHandoverSchema.index({ tenantId: 1, 'lines.key': 1 }, { unique: true, partialFilterExpression: { status: 'approved' } });
cashHandoverSchema.index({ tenantId: 1, agent: 1, date: 1, status: 1 }, { unique: true, partialFilterExpression: { status: 'sent' } });
cashHandoverSchema.index({ tenantId: 1, no: 1 }, { unique: true, partialFilterExpression: { no: { $gt: '' } } });
cashHandoverSchema.plugin(tenantPlugin);
module.exports = model('CashHandover', cashHandoverSchema, 'cashhandovers');
