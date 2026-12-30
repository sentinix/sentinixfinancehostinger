const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');

// Finance: a client. Kept deliberately small: a client number (CL-0001…, given automatically), the name, the shop number, the phone
// number and whether they are active. One phone number, one client (phoneKey is the number without spaces, signs and the country code):
// an authorised person may still add a second client with the same number, with a reason (dupOf names the first), and two records of
// the same person can be merged (mergedInto). Every edit is kept in `history`.
const change = new Schema({ field: String, from: String, to: String }, { _id: false });
const finClientSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('fc') },
  clientNo: { type: String, required: true },
  name: { type: String, required: true, maxlength: 80 },
  shopNo: { type: String, default: '', maxlength: 30 },
  phone: { type: String, required: true, maxlength: 20 },
  phoneKey: { type: String, required: true },
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  dupOf: { type: String, default: '' },          // added on purpose with the same phone as this client
  dupReason: { type: String, default: '' },
  mergedInto: { type: String, default: '' },     // this record was merged into that client: its loans moved there
  history: [new Schema({ at: String, by: String, reason: String, changes: [change] }, { _id: false })],
  pan: { type: String, default: '' },            // Chit + Finance Ledger: the income-tax PAN
  tan: { type: String, default: '' },            // the same: their TAN, when they cut TDS from the interest they pay
  createdBy: { type: String, default: '' }
}, withOptions());

finClientSchema.index({ tenantId: 1, clientNo: 1 }, { unique: true });
finClientSchema.index({ tenantId: 1, phoneKey: 1 }, { unique: true, partialFilterExpression: { dupOf: '', mergedInto: '' } });
finClientSchema.plugin(tenantPlugin);
module.exports = model('FinClient', finClientSchema, 'finclients');
