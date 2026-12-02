const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: one line of the day's sales sheet (Sales entry), as the market works: the vyapari (customer), the vegetable, the kg and rate, the farmer
// whose vegetables they are, credit or cash, and the boxes. Sold on the spot: no load needs to be received first, and no stock is kept (in and out at once).
// From the lines: the farmers' Patti (Patti rate fixing: average rate per farmer and vegetable for the day) and the customers' bills (Credit bill: one bill per
// customer per day, made by Create). A line is changed or deleted (kept, with who and why) only while it is in no bill and no Patti.
const vegDaySaleSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vd') },
  date: { type: String, required: true, match: DATE },
  lineNo: { type: Number, required: true, min: 1 },
  customerId: { type: String, required: true },
  vendorId: { type: String, required: true },        // the farmer
  itemId: { type: String, required: true }, itemName: { type: String, default: '' },
  qtyMilli: { type: Number, required: true, min: 1 },
  ratePaise: { type: Number, required: true, min: 0 },
  amountPaise: { type: Number, required: true, min: 0 },
  mode: { type: String, enum: ['credit', 'cash'], default: 'credit' },
  boxes: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ['open', 'deleted'], default: 'open' },
  invoiceId: { type: String, default: '' },          // the customer's bill (Credit bill → Create); 'claim:…' for a moment while it is made
  pattiId: { type: String, default: '' },            // the farmer's Patti (Patti rate fixing)
  keptPattiId: { type: String, default: '' },        // sold from a load line whose leftover that Patti paid (kept stock): not the farmer's sale again
  arrivalId: { type: String, default: '' }, arrivalLineId: { type: String, default: '' }, moveId: { type: String, default: '' },   // a Retail bill line: the arrival it was sold from (and the stock move, when approved)
  loadId: { type: String, default: '' }, loadLineId: { type: String, default: '' },   // a Retail bill line sold from a load invoice (no arrival yet): the load and its line
  bags: { type: Number, default: 0, min: 0 },   // bags sold (a Retail bill from load stock, sold by the bag: byBox too, unit 'bag')
  unit: { type: String, default: '' },          // 'bag' when sold by the bag (byBox lines are otherwise boxes)
  byBox: { type: Boolean, default: false },   // sold by the box (Retail bill from a load): qtyMilli is the boxes × 1000 and ratePaise the rate per box
  deleteReason: { type: String, default: '' }, deletedBy: { type: String, default: '' }, deletedAt: { type: String, default: '' },
  edits: { type: [new Schema({ at: String, by: String, reason: String, before: Schema.Types.Mixed, after: Schema.Types.Mixed }, { _id: false })], default: [] },
  createdBy: { type: String, default: '' }
}, withOptions());

vegDaySaleSchema.index({ tenantId: 1, date: 1, lineNo: 1 });
vegDaySaleSchema.index({ tenantId: 1, date: 1, status: 1 });
vegDaySaleSchema.plugin(tenantPlugin);
module.exports = model('VegDaySale', vegDaySaleSchema, 'vegdaysales');
