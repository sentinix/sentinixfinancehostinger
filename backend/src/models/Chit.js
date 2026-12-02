const { Schema, model } = require('mongoose');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');
const { tenantPlugin } = require('../services/tenancy');

// One chit for one member. Scheme terms are copied in so later scheme edits don't affect it.
const chitSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('c') },
  memberId: { type: String, required: true, index: true },
  schemeId: { type: String, required: true },
  schemeName: { type: String, required: true },
  amount: { type: Number, required: true, min: 1 },
  days: { type: Number, required: true, min: 1 },
  daily: { type: Number, required: true, min: 0 },
  deductionPct: { type: Number, required: true, min: 0, max: 50 },
  deduction: { type: Number, required: true, min: 0 },
  handover: { type: Number, required: true, min: 0 },
  handoverDate: { type: String, default: null, match: DATE },
  startDate: { type: String, default: null, match: DATE },
  closed: { type: Boolean, default: false },
  // Running total of instalment-days paid. Checked and increased in one atomic step on every
  // collection, so two collectors entering the same shop at once can never overpay it.
  paidDays: { type: Number, default: 0, min: 0 },
  // Every edit of the loan's terms or dates, oldest first: who changed what and when. Not sent with the state (GET /chits/:id/history).
  history: [new Schema({ at: String, date: String, time: String, by: String, changes: [new Schema({ field: String, from: String, to: String }, { _id: false })] }, { _id: false })]
}, withOptions());

chitSchema.plugin(tenantPlugin);
module.exports = model('Chit', chitSchema, 'chits');
