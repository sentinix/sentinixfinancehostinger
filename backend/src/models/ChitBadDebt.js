const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Bad debt: money a member still owes from a chit that is already completed (and was never entered in this application). It is a shortage to collect: it shows in the
// Final report's balance list, and a member who owes it cannot win an auction (except the group's last month) until it is settled. The member is optional (a person
// who is not in the members master is kept by name). Collections are entries; a mistaken one is reversed, never deleted.
const entrySchema = new Schema({
  id: { type: String, default: () => newId('bdc') },
  date: { type: String, required: true, match: DATE },
  amountPaise: { type: Number, required: true, min: 1 },
  mode: { type: String, enum: ['cash', 'upi', 'bank'], default: 'cash' },
  receiptNo: { type: String, default: '' },
  note: { type: String, default: '', maxlength: 200 },
  status: { type: String, enum: ['held', 'reversed'], default: 'held' },
  reverseReason: { type: String, default: '' },
  reversedBy: { type: String, default: '' },
  by: { type: String, default: '' }
}, { _id: false });

const chitBadDebtSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('bd') },
  memberId: { type: String, default: '', index: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  phone: { type: String, default: '', maxlength: 20 },
  shopNo: { type: String, default: '', maxlength: 40 },   // the shop number of the person
  previousChit: { type: String, default: '', maxlength: 100 },   // the completed chit it was left in
  date: { type: String, required: true, match: DATE },
  amountPaise: { type: Number, required: true, min: 1 },
  note: { type: String, default: '', maxlength: 200 },
  entries: { type: [entrySchema], default: [] },
  status: { type: String, enum: ['open', 'cancelled'], default: 'open' },
  cancelReason: { type: String, default: '' },
  createdBy: { type: String, default: '' }
}, withOptions());

chitBadDebtSchema.plugin(tenantPlugin);
module.exports = model('ChitBadDebt', chitBadDebtSchema, 'chitbaddebts');
