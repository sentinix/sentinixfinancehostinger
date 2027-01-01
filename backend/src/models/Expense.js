const { Schema, model } = require('mongoose');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');
const { tenantPlugin } = require('../services/tenancy');

// Money the business spent (rent, salaries, electricity…): not a chit payout, which has its own screens.
const expenseSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('x') },
  date: { type: String, required: true, match: DATE, index: true },
  category: { type: String, required: true, trim: true, maxlength: 40 },
  amount: { type: Number, required: true, min: 0.01 },
  module: { type: String, enum: ['chit', 'finance', 'common'], default: 'common' },   // the business it was for; common: shared (and every expense from before this was asked)
  code: { type: String, default: '', maxlength: 20 },   // its ledger head on the Varavu & Outward report; '': by its category (services/daybook.js expenseCode)
  mode: { type: String, default: '', trim: true, maxlength: 40 },
  payee: { type: String, default: '', trim: true, maxlength: 80 },     // who was paid
  note: { type: String, default: '', trim: true, maxlength: 200 },
  by: { type: String, default: '' },                                   // username that recorded it
  updatedBy: { type: String }                                          // username of the last one who corrected it
}, withOptions());

expenseSchema.plugin(tenantPlugin);

module.exports = model('Expense', expenseSchema, 'expenses');
