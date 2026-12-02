const { Schema, model } = require('mongoose');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');
const { tenantPlugin } = require('../services/tenancy');

// A shop in the market.
const memberSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('m') },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  owner: { type: String, default: '', trim: true, maxlength: 80 },      // optional for a customer added on its own
  phone: { type: String, default: 'Not given', trim: true, maxlength: 80 },
  shopNo: { type: String, default: '', uppercase: true, trim: true, maxlength: 80 },
  blockId: { type: String, default: '', index: true },                   // '' = no block yet
  archived: { type: Boolean, default: false },  // every chit closed: kept for the record, no new chits
  // Every edit of the shop's details, oldest first: who changed what and when. Not sent with the state (GET /members/:id/history).
  history: [new Schema({ at: String, date: String, time: String, by: String, changes: [new Schema({ field: String, from: String, to: String }, { _id: false })] }, { _id: false })]
}, withOptions());

memberSchema.plugin(tenantPlugin);
module.exports = model('Member', memberSchema, 'members');
