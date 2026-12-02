const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Property management: money we spend on a property (repairs, painting, plumbing, electrical, tax…). A wrong entry is reversed, never deleted.
const schema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('pe') },
  no: { type: String, default: '' },
  propertyId: { type: String, required: true, index: true },
  date: { type: String, required: true, match: DATE, index: true },
  category: { type: String, required: true, maxlength: 40 },
  amountPaise: { type: Number, required: true, min: 1 },
  mode: { type: String, enum: ['cash', 'upi', 'bank', 'other'], default: 'cash' },
  paidTo: { type: String, default: '', maxlength: 80 },
  note: { type: String, default: '', maxlength: 200 },
  status: { type: String, enum: ['posted', 'reversed'], default: 'posted' },
  reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' }, reversedAt: { type: String, default: '' },
  by: { type: String, default: '' }
}, withOptions());
schema.plugin(tenantPlugin);
module.exports = model('PropExpense', schema, 'propexpenses');
