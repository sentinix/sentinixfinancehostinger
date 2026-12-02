const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: what the vegetable business spends (rent, salaries, electricity, market fees…), kept apart from the other businesses'
// expenses. Charges on a Patti are not entered here again: they are already in that stock's cost. Reversed with a reason, never deleted.
const vegExpenseSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vx') },
  no: { type: String, required: true },
  date: { type: String, required: true, match: DATE },
  category: { type: String, required: true, trim: true, maxlength: 40 },
  amountPaise: { type: Number, required: true, min: 1 },
  mode: { type: String, enum: ['cash', 'upi', 'bank', 'other'], required: true },
  payee: { type: String, default: '', maxlength: 80 },
  loadInvoiceId: { type: String, default: '' },               // a vehicle rent paid for this load invoice
  rentLoads: { type: [new Schema({ loadInvoiceId: String, amountPaise: Number }, { _id: false })], default: [] },   // one payment of a vehicle's rent shared over its loads (oldest first)
  fromRetailCash: { type: Boolean, default: false },           // paid out of the day's retail cash sales (they go down by it)
  note: { type: String, default: '', maxlength: 200 },
  status: { type: String, enum: ['posted', 'reversed'], default: 'posted' },
  reversedAt: { type: String, default: '' }, reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' },
  by: { type: String, default: '' }
}, withOptions());

vegExpenseSchema.index({ tenantId: 1, no: 1 }, { unique: true });
vegExpenseSchema.index({ tenantId: 1, date: 1 });
vegExpenseSchema.plugin(tenantPlugin);
module.exports = model('VegExpense', vegExpenseSchema, 'vegexpenses');
