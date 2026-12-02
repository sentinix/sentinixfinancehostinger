const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: the vegetable master. One record per vegetable and variety (Tomato · Hybrid, Tomato · Country). Prices are never kept
// here: a purchase rate belongs to each Patti line and a selling rate to each invoice line, because both change every day.
const vegItemSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vi') },
  code: { type: String, default: '', trim: true, maxlength: 20 },        // the product code (optional; unique when given)
  name: { type: String, required: true, trim: true, maxlength: 60 },
  variety: { type: String, default: '', trim: true, maxlength: 60 },
  localName: { type: String, default: '', trim: true, maxlength: 60 },   // Tamil or market name
  category: { type: String, default: '', trim: true, maxlength: 40 },
  unit: { type: String, enum: ['kg'], default: 'kg' },
  lowStockMilli: { type: Number, default: 0, min: 0 },
  // The basic price a farmer is paid for leftover load stock (unsold or written off) on the Farmer Patti: per box, per bag and per kg.
  basicBoxPaise: { type: Number, default: 0, min: 0 }, basicBagPaise: { type: Number, default: 0, min: 0 }, basicKgPaise: { type: Number, default: 0, min: 0 },
  imageAt: { type: Number, default: 0 },                                  // when its picture was last set (0 = no picture; the picture is a VegItemImage)                    // warn below this on the dashboard (0 = no warning)
  active: { type: Boolean, default: true },
  createdBy: { type: String, default: '' }
}, withOptions());

vegItemSchema.index({ tenantId: 1, name: 1, variety: 1 }, { unique: true });
vegItemSchema.index({ tenantId: 1, code: 1 }, { unique: true, partialFilterExpression: { code: { $gt: '' } } });
vegItemSchema.plugin(tenantPlugin);
module.exports = model('VegItem', vegItemSchema, 'vegitems');
