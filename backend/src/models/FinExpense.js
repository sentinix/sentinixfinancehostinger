const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Finance: money the finance business spent (rent, salary, stationery…), paid in cash or from the bank. It goes into the Finance cash and
// bank book and the profit and loss. A wrong entry is reversed, never deleted.
const finExpenseSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('fx') },
  date: { type: String, required: true, match: DATE, index: true },
  category: { type: String, required: true, maxlength: 40 },
  amountPaise: { type: Number, required: true, min: 1 },
  mode: { type: String, enum: ['cash', 'bank'], default: 'cash' },
  payee: { type: String, default: '', maxlength: 80 },
  note: { type: String, default: '', maxlength: 200 },
  status: { type: String, enum: ['posted', 'reversed'], default: 'posted' },
  reversedDate: { type: String, default: '' }, reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' },
  by: { type: String, default: '' }
}, withOptions());

finExpenseSchema.plugin(tenantPlugin);
module.exports = model('FinExpense', finExpenseSchema, 'finexpenses');
