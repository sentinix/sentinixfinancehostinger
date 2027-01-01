const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Finance: a note about chasing a due ("promised to pay on Friday"), optionally with a day to follow up again. Marked done when handled.
const finFollowUpSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('ff') },
  loanId: { type: String, required: true, index: true },
  clientId: { type: String, required: true },
  date: { type: String, required: true, match: DATE },          // not paid: the day of the visit
  note: { type: String, required: true, maxlength: 300 },
  remindOn: { type: String, default: '' },
  done: { type: Boolean, default: false }, doneBy: { type: String, default: '' }, doneDate: { type: String, default: '' },
  notPaid: { type: Boolean, default: false },   // written on Collect, when the borrower was asked and did not pay
  collectedBy: { type: String, default: '' }, collectedKey: { type: String, default: '' },   // the collection person: who took the money, when it may not be the login that entered it (services/collectionPerson.js)
  by: { type: String, default: '' }, approvedBy: { type: String, default: '' }   // approvedBy: a past date, the Owner who approved it
}, withOptions());

finFollowUpSchema.plugin(tenantPlugin);
module.exports = model('FinFollowUp', finFollowUpSchema, 'finfollowups');
