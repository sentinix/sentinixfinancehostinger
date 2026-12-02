const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: the day-end count. For each batch with stock, what the system says and what was counted; a shortfall is written off
// (wastage, reason 'count'), an excess is taken in (an approver only). What is left is carried to the next day as it is: same batch, same
// purchase date and cost. Once a day is closed, stock dated that day or earlier changes only through an approver.
const vegDayCloseSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vc') },
  date: { type: String, required: true, match: DATE },
  lines: [new Schema({ batchId: String, batchNo: String, itemId: String, itemName: String, systemMilli: Number, physicalMilli: Number, diffMilli: Number, moveId: String, wastageId: String }, { _id: false })],
  note: { type: String, default: '', maxlength: 300 },
  by: { type: String, default: '' }
}, withOptions());

vegDayCloseSchema.index({ tenantId: 1, date: 1 }, { unique: true });
vegDayCloseSchema.plugin(tenantPlugin);
module.exports = model('VegDayClose', vegDayCloseSchema, 'vegdaycloses');
