const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// LEGACY: read only by the one-time migration to Pattis, batches and invoices (services/vegMigration.js). Nothing writes it any more.
// Vegetables: one bulk lot bought from a supplier (say 1,200 kg of tomato at ₹18 a kg), sold off in parts. Quantities are integer
// thousandths of the unit (1.5 kg = 1500), money is integer paise. What the supplier is owed is qty × rate (`goodsPaise`); the
// charges (transport, labour/coolie, other) are paid to others and only add to what the lot cost us. `soldMilli` is the running
// total of the posted sales from it, kept in step atomically by selling and cancelling, so a lot can never be oversold.
// open → closed (whatever was left is written off as wastage) → reopened by an approver; or cancelled (never sold from).
const change = new Schema({ field: String, from: String, to: String }, { _id: false });
const vegLotSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vl') },
  lotNo: { type: String, required: true },
  date: { type: String, required: true, match: DATE },
  supplierId: { type: String, required: true, index: true },
  item: { type: String, required: true, trim: true, maxlength: 60 },
  unit: { type: String, enum: ['kg', 'box', 'bag', 'crate', 'bunch', 'piece'], required: true },
  qtyMilli: { type: Number, required: true, min: 1 },
  ratePaise: { type: Number, required: true, min: 0 },          // per unit, what the supplier charges
  goodsPaise: { type: Number, required: true, min: 0 },         // qty × rate: owed to the supplier
  transportPaise: { type: Number, default: 0, min: 0 },
  labourPaise: { type: Number, default: 0, min: 0 },
  otherPaise: { type: Number, default: 0, min: 0 },
  soldMilli: { type: Number, default: 0, min: 0 },
  wastageMilli: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ['open', 'closed', 'cancelled'], default: 'open' },
  note: { type: String, default: '', maxlength: 200 },
  closedDate: { type: String, default: '' }, closedBy: { type: String, default: '' },
  cancelReason: { type: String, default: '' }, cancelledBy: { type: String, default: '' },
  history: [new Schema({ at: String, by: String, reason: String, changes: [change] }, { _id: false })],
  createdBy: { type: String, default: '' }
}, withOptions());

vegLotSchema.index({ tenantId: 1, lotNo: 1 }, { unique: true });
vegLotSchema.index({ tenantId: 1, status: 1 });
vegLotSchema.index({ tenantId: 1, date: 1 });
vegLotSchema.plugin(tenantPlugin);
module.exports = model('VegLot', vegLotSchema, 'veglots');
