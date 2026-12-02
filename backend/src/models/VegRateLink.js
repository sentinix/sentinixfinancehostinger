const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Patti rate fixing: a link for the owner to enter the day's Patti weights and rates on the phone, without signing in (controllers/vegRateLinkController).
// One per sale date at a time: making a new one revokes the one before. Only the SHA-256 of the link's secret is kept (the secret itself is shown once, when made).
// The owner's rates wait here (a draft, then submitted); the Patti rate fixing sheet fills them in and the Pattis are made there as before, so no Patti and no
// price is changed by the link itself.
const vegRateLinkSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('rl') },
  tokenHash: { type: String, required: true, unique: true },
  saleDate: { type: String, required: true, match: DATE },
  status: { type: String, enum: ['active', 'submitted', 'revoked'], default: 'active' },
  expiresAt: { type: Date, required: true },
  // The owner's figures, as typed: kind 'row' (sold, waiting for a Patti) or 'left' (stock left unsold), its sheet key, the Patti weight (kg) and rate (₹/kg).
  rates: { type: [new Schema({ kind: { type: String, enum: ['row', 'left'] }, key: String, vendorId: String, itemId: String, itemName: String, mudakku: Boolean, weight: String, rate: String }, { _id: false })], default: [] },
  savedAt: { type: Date, default: null }, submittedAt: { type: Date, default: null },
  createdBy: { type: String, default: '' }, revokedBy: { type: String, default: '' }, revokedAt: { type: Date, default: null },
  reopenedBy: { type: String, default: '' }, reopenedAt: { type: Date, default: null }
}, withOptions());

vegRateLinkSchema.index({ tenantId: 1, saleDate: 1, status: 1 });
vegRateLinkSchema.plugin(tenantPlugin);
module.exports = model('VegRateLink', vegRateLinkSchema, 'vegratelinks');
