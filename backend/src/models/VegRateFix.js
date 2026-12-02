const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Patti rate fixing: the Patti weights and rates fixed for a farmer's vegetable of one sale date (Save rates). No Patti is made here: the Farmer Patti fills
// them in (its Patti kg and rate, and a line more for each further weight and rate) and the Patti is made there. One per sale date, farmer and sheet row
// (key: vendorId|itemId|mud|part, part '' loose / whole / box); saving again replaces it, saving it empty takes it away.
const vegRateFixSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('rf') },
  saleDate: { type: String, required: true, match: DATE },
  key: { type: String, required: true },
  vendorId: { type: String, required: true, index: true },
  itemId: { type: String, required: true },
  itemName: { type: String, default: '' },
  mudakku: { type: Boolean, default: false },
  byBox: { type: Boolean, default: false },
  whole: { type: Boolean, default: false },
  // Each weight and rate, in order: kg (or boxes, sold by the box) and ₹ per kg (per box), and its boxes when known.
  pairs: { type: [new Schema({ qtyMilli: Number, ratePaise: Number, boxes: { type: Number, default: 0 } }, { _id: false })], default: [] },
  by: { type: String, default: '' }
}, withOptions());

vegRateFixSchema.index({ tenantId: 1, saleDate: 1, key: 1 }, { unique: true });
vegRateFixSchema.plugin(tenantPlugin);
module.exports = model('VegRateFix', vegRateFixSchema, 'vegratefixes');
