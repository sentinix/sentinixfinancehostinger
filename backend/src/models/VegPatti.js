const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: a purchase Patti: what one vendor sent on one day, line by line, at the rates agreed for this Patti only.
// draft (freely edited) → confirmed (the accepted weight becomes stock, one batch per line, and the vendor is owed the net payable) → or
// cancelled (with a reason, only while none of its stock has moved). A confirmed Patti is never edited quietly: an approver can correct a
// rate, with a reason, and every change is kept in `history` and the activity log. The figures (services/vegBook.pattiFigures) are kept on
// confirm so reports read what was agreed.
const inspection = new Schema({
  status: { type: String, enum: ['pending', 'passed', 'partial', 'rejected'], default: 'pending' },
  condition: { type: String, default: '', maxlength: 80 }, reason: { type: String, default: '', maxlength: 200 },
  by: { type: String, default: '' }, at: { type: String, default: '' }
}, { _id: false });
const line = new Schema({
  lineId: { type: String, required: true },
  itemId: { type: String, required: true }, itemName: String, variety: String,
  grade: { type: String, default: 'A', maxlength: 20 },
  billedMilli: { type: Number, default: 0, min: 0 },       // the vendor's weight (0 = same as received)
  receivedMilli: { type: Number, default: 0, min: 0 },
  rejectedMilli: { type: Number, default: 0, min: 0 },
  ratePaise: { type: Number, default: 0, min: 0 },
  trays: { type: Number, default: 0, min: 0 },   // bags (the Patti's "Bags" column)
  boxes: { type: Number, default: 0, min: 0 },
  maxBoxes: { type: Number, default: 0, min: 0 }, maxBags: { type: Number, default: 0, min: 0 }, limits: { type: Boolean, default: undefined }, mudakku: { type: Boolean, default: undefined },   // Mudakku (முடக்கு): its arrival quality was average
   // true: maxBoxes and maxBags are known (0 = none came in)   // a Patti made from sales: the boxes and bags its arrivals brought (never more on the Patti; 0: not known)
  inspection: { type: inspection, default: () => ({}) },
  rejectApprovedMilli: { type: Number, default: 0, min: 0 },  // rejected weight an approver let into stock (its own batch)
  batchId: { type: String, default: '' }, rejectBatchId: { type: String, default: '' },
  saleQtyMilli: { type: Number, default: 0, min: 0 }, saleRatePaise: { type: Number, default: 0, min: 0 },   // a Patti made from sales: what the customers took and paid; billed/received/rate are the Patti's own
  // A Patti made from sales: a whole arrival line of the farmer paid on this Patti (Farmer Patti → Arrivals), at its kg and price; no stock moves. The line's
  // sales (its bill, Retail bills) are paid in this Patti, and a bill made of it later goes into this Patti too (VegArrival line paidPattiId).
  fromArrival: { type: Boolean, default: false }, arrivalId: { type: String, default: '' }, arrivalLineId: { type: String, default: '' },
  fromLeftover: { type: Boolean, default: false },   // load leftover (written off or unsold) paid at the basic price per box, bag or kg
  // Split Patti: the kg, boxes and bags of this line given to other farmers' Pattis (split from this one), and on such a split Patti the line of the Patti it came from.
  splitMilli: { type: Number, default: 0, min: 0 }, splitBoxes: { type: Number, default: 0, min: 0 }, splitBags: { type: Number, default: 0, min: 0 }, splitLineId: { type: String, default: '' },
  fromStock: { type: Boolean, default: false }   // a Patti made from sales: unsold kg of the farmer's arrivals bought into the shop's own stock (saleRatePaise: the average it sold at)
}, { _id: false });
const charge = new Schema({ label: { type: String, maxlength: 60 }, type: { type: String, enum: ['our_expense', 'vendor_expense', 'commission'] }, amountPaise: { type: Number, min: 0 }, transportId: { type: String, default: '' } }, { _id: false });
const change = new Schema({ field: String, from: String, to: String }, { _id: false });
const vegPattiSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('pt') },
  pattiNo: { type: String, required: true },
  date: { type: String, required: true, match: DATE },
  vendorId: { type: String, required: true, index: true },
  transportId: { type: String, default: '' },
  source: { type: String, enum: ['purchase', 'sales'], default: 'purchase' },   // 'sales': made from what was sold of a farmer's loads (no stock of its own)
  commissionPct: { type: String, default: '' },
  wasteOf: { type: String, default: '' },
  // A load that came under one farmer's name held other farmers' goods: part of this farmer's Patti is split off into a Patti of another farmer (POST /veg/farmer-patti/:id/split).
  // splitOf: on the split Patti, the Patti it was split from (its lines' splitLineId name that Patti's lines). Deleting the split Patti gives its kg and deductions back.
  splitOf: { type: String, default: '', index: true },
  // On a split Patti: the part of its deductions taken from the Patti it was split from (given back when it is deleted); the rest is its own. Older ones: all of them.
  splitTaken: { type: [new Schema({ label: String, amountPaise: Number }, { _id: false })], default: undefined },          // a Patti for the unsold rest of a load, written off at the minimum rate: the load it closed
  daySaleIds: { type: [String], default: [] },   // the Sales entry / Retail bill lines (VegDaySale) this Patti pays for, made from the Farmer Patti
  saleRefs: { type: [new Schema({ invoiceId: String, moveId: String }, { _id: false })], default: [] },   // the sold lines this Patti pays for
  transportIds: { type: [String], default: [] },
  rentTakes: { type: [new Schema({ loadId: String, amountPaise: Number }, { _id: false })], default: [] },   // the vehicle rent shares of loads taken in this Patti's freight
  // Unsold arrival stock bought on this Patti: moved out of the farmer's batch (outMoveId) into a batch of the shop's own (batchId, source 'purchase', pattiId = this Patti).
  leftRefs: { type: [new Schema({ loadId: String, lineId: String, keptBoxes: Number, keptBags: Number, keptMilli: Number, keptLooseMilli: Number }, { _id: false })], default: [] },   // load lines whose leftover this Patti paid
  arrivalRefs: { type: [new Schema({ arrivalId: String, lineId: String, batchIds: [String], billed: Boolean }, { _id: false })], default: [] },   // the arrival lines paid whole on this Patti (Farmer Patti → Arrivals)
  stockRefs: { type: [new Schema({ fromBatchId: String, outMoveId: String, batchId: String, arrivalId: String, lineId: String, claimed: Boolean, swapped: Boolean, qtyMilli: Number }, { _id: false })], default: [] },   // the loads' consignments whose charges it took
  advancePaise: { type: Number, default: 0, min: 0 },
  saleDate: { type: String, default: '' },        // made by Patti rate fixing from the sales sheet of this day (its lines are VegDaySale.pattiId = this Patti)   // Advance collected: the vendor's earlier advance recovered from this Patti (balance payable = net − this − paid)
  lines: { type: [line], default: [] },
  charges: { type: [charge], default: [] },
  traysIn: { type: Number, default: 0, min: 0 },          // trays received with the goods (the vendor's)
  traysBack: { type: Number, default: 0, min: 0 },        // sent back to the vendor at once
  note: { type: String, default: '', maxlength: 300 },
  status: { type: String, enum: ['draft', 'confirmed', 'cancelled'], default: 'draft' },
  amountOn: { type: String, enum: ['accepted', 'received'], default: 'accepted' },
  figures: { type: Schema.Types.Mixed, default: null },
  confirmedBy: { type: String, default: '' }, confirmedAt: { type: String, default: '' },
  cancelReason: { type: String, default: '' }, cancelledBy: { type: String, default: '' }, cancelledAt: { type: String, default: '' },
  // A Patti made from sales stays 'open' (more of the farmer's later sales, to other customers, may be added) until a user closes it. Older ones have no phase: they count as closed.
  phase: { type: String, enum: ['', 'open', 'closed'], default: '' },
  closedBy: { type: String, default: '' }, closedAt: { type: String, default: '' },
  history: [new Schema({ at: String, by: String, reason: String, changes: [change] }, { _id: false })],
  createdBy: { type: String, default: '' }
}, withOptions());

vegPattiSchema.index({ tenantId: 1, pattiNo: 1 }, { unique: true });
vegPattiSchema.index({ tenantId: 1, date: 1 });
vegPattiSchema.index({ tenantId: 1, status: 1 });
vegPattiSchema.plugin(tenantPlugin);
module.exports = model('VegPatti', vegPattiSchema, 'vegpattis');
