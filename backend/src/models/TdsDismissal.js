const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// A suggested TDS entry someone said no to (exempt, or not needed): the payments it came from (sources) are not suggested again until it is brought back. What was shown is kept to read.
const tdsDismissalSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('tx') },
  year: { type: String, required: true }, side: { type: String, enum: ['payable', 'receivable'], required: true }, kind: { type: String, required: true }, business: { type: String, enum: ['chit', 'finance', 'common'], required: true },
  party: { type: String, required: true, maxlength: 80 }, date: { type: String, required: true, match: DATE },
  grossPaise: { type: Number, required: true }, tdsPaise: { type: Number, required: true }, sources: { type: [String], required: true },
  by: { type: String, default: '' }
}, withOptions());

tdsDismissalSchema.index({ tenantId: 1, year: 1 });
tdsDismissalSchema.plugin(tenantPlugin);
module.exports = model('TdsDismissal', tdsDismissalSchema, 'tdsdismissals');
