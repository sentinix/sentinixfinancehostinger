const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions } = require('./options');

// Vegetables wholesale: a vegetable's picture, kept apart from the vegetable master so the vegetable list stays small. One per vegetable: the picture
// (made at most 480 px on the phone or computer that uploads it) and a small thumbnail for lists and pickers, both as image data URLs.
const vegItemImageSchema = new Schema({
  itemId: { type: String, required: true },
  image: { type: String, required: true },
  thumb: { type: String, required: true },
  by: { type: String, default: '' }
}, withOptions());

vegItemImageSchema.index({ tenantId: 1, itemId: 1 }, { unique: true });
vegItemImageSchema.plugin(tenantPlugin);
module.exports = model('VegItemImage', vegItemImageSchema, 'vegitemimages');
