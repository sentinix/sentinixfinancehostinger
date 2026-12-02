const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Finance: the interest charged for one interest period of one loan, posted on the period's due date (or on the settlement date, `early`,
// for the period a loan is settled in). With how it was worked out, so it can be explained and checked. There is only ever one standing
// accrual per loan and period (unique index), so running the accrual again never charges twice. A later change to the principal of a
// period already charged is put right with an `interest_recalc` adjustment, never by changing this record.
const finAccrualSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('fa') },
  loanId: { type: String, required: true, index: true },
  clientId: { type: String, required: true },
  periodNo: { type: Number, required: true, min: 1 },
  from: { type: String, required: true, match: DATE },
  to: { type: String, required: true, match: DATE },
  date: { type: String, required: true, match: DATE },        // when it counts: the due date, or the settlement date
  days: Number, monthDays: Number, coveredDays: Number, basePaise: Number, rateBp: Number, ratePeriod: String, method: String,
  amountPaise: { type: Number, required: true, min: 0 },
  formula: { type: String, default: '' },
  early: { type: Boolean, default: false },
  status: { type: String, enum: ['posted', 'reversed'], default: 'posted' },
  reversedDate: { type: String, default: '' }, reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' },
  postedBy: { type: String, default: 'system' },
  seq: { type: Number, default: () => Date.now() }
}, withOptions());

finAccrualSchema.index({ tenantId: 1, loanId: 1, periodNo: 1 }, { unique: true, partialFilterExpression: { status: 'posted' } });
finAccrualSchema.plugin(tenantPlugin);
module.exports = model('FinAccrual', finAccrualSchema, 'finaccruals');
