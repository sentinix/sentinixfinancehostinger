const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Finance: a note about chasing a due ("promised to pay on Friday"), optionally with a day to follow up again. Marked done when handled.
const finFollowUpSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('ff') },
  loanId: { type: String, required: true, index: true },
  clientId: { type: String, required: true },
  date: { type: String, required: true, match: DATE },
  note: { type: String, required: true, maxlength: 300 },
  remindOn: { type: String, default: '' },
  done: { type: Boolean, default: false }, doneBy: { type: String, default: '' }, doneDate: { type: String, default: '' },
  by: { type: String, default: '' }
}, withOptions());

finFollowUpSchema.plugin(tenantPlugin);
module.exports = model('FinFollowUp', finFollowUpSchema, 'finfollowups');
