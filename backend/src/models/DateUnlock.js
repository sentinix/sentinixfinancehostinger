const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// A request to key in or correct entries of a past date (Chit; for a Manager also Finance, Investor Borrowings, and Cash & Expenses). Only the Owner keys in or changes a past date freely; a business admin asks here,
// with a reason, and the Owner approves or rejects it from their screen. An approval lets the one who asked work on that one date of that business until the
// end of the day it was approved (validOn); after that it has expired and they ask again. Kept for the record, never deleted.
const schema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('du') },
  business: { type: String, enum: ['chit', 'finance', 'investors', 'cash'], required: true },
  date: { type: String, required: true, match: DATE },          // the past date asked for
  reason: { type: String, required: true, maxlength: 200 },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
  requestedBy: { type: String, required: true },
  requestedName: { type: String, default: '' },
  requestedOn: { type: String, default: '' },                     // the day it was asked
  answeredBy: { type: String, default: '' }, answeredOn: { type: String, default: '' }, answer: { type: String, default: '', maxlength: 200 },
  // Asked for one change only (an Investor Borrowings correction, a Finance receipt or Not paid remark): what it is, before and after. Approving it makes the change; the date itself is not opened. body: what was typed, never sent to the screen.
  change: { type: Schema.Types.Mixed, default: undefined },       // { action, id, ref, name, previous, next, body, who (Finance: the collection person) }
  validOn: { type: String, default: '' }                          // approved: the one day it can be used (the day of approval)
}, withOptions());
schema.index({ tenantId: 1, requestedBy: 1, business: 1, date: 1, status: 1 });
schema.plugin(tenantPlugin);
module.exports = model('DateUnlock', schema, 'dateunlocks');
