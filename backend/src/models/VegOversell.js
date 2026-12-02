const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');

// Selling from load stock: nobody sells more of a load line than is left. The Vegetable admin may ask the Super Admin to let them sell more of one
// line (by so many boxes, bags or kg), with a reason; once approved it is used by the next bill of that admin that needs it (once), and expires at the
// end of the day it was approved. Kept for the record, never deleted.
const schema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vo') },
  loadId: { type: String, required: true }, loadNo: { type: String, default: '' }, lineId: { type: String, required: true },
  vendorId: { type: String, default: '' }, itemId: { type: String, default: '' }, itemName: { type: String, default: '' },
  unit: { type: String, enum: ['box', 'bag', 'kg', 'loose'], required: true },   // loose: kg of opened bags
  extra: { type: Number, required: true, min: 1 },                // more than is left: boxes or bags, or kg × 1000
  reason: { type: String, required: true, maxlength: 200 },
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'used'], default: 'pending', index: true },
  requestedBy: { type: String, required: true }, requestedName: { type: String, default: '' }, requestedOn: { type: String, default: '' },
  answeredBy: { type: String, default: '' }, answeredOn: { type: String, default: '' }, answer: { type: String, default: '', maxlength: 200 },
  validOn: { type: String, default: '' },                         // approved: the day it can be used
  usedOn: { type: String, default: '' }, usedFor: { type: String, default: '' }
}, withOptions());
schema.index({ tenantId: 1, loadId: 1, lineId: 1, status: 1 });
schema.plugin(tenantPlugin);
module.exports = model('VegOversell', schema, 'vegoversells');
