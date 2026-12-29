const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions } = require('./options');

// Chit + Finance Ledger: what a person answered to "is this Finance client this Chit member?". One answer for each Finance client: memberId is the Chit member they are, or ''
// when they were said to be different people (so the same phone number is not asked about again). Without an answer services/clientLedger.js works it out, never by the name alone.
const ledgerLinkSchema = new Schema({
  finClientId: { type: String, required: true },
  memberId: { type: String, default: '' },
  by: { type: String, default: '' }
}, withOptions());

ledgerLinkSchema.index({ tenantId: 1, finClientId: 1 }, { unique: true });
ledgerLinkSchema.plugin(tenantPlugin);
module.exports = model('LedgerLink', ledgerLinkSchema, 'ledgerlinks');
