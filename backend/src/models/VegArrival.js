const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: a load received from one farmer. Each line is stock (a batch) owned by that farmer: bags, weight per bag and the
// total kg. The vehicle's freight, cooly and postage are kept on the load's consignment (VegTransport.arrivalId). The farmer's Patti is made
// later, from what was sold of the load. open → closed (all sold or written off) or cancelled (before anything was sold).
// Arrival entry at the counter (entryStatus): draft → submitted → approved → billed. Until it is approved such an entry is 'pending': it is not a
// load yet and holds no stock, so the load screens, the closing of loads and the farmer's Patti leave it alone. Approval makes it an open load with
// its stock (once): one batch per line for the kg less the rejected kg, held for billing that arrival (VegBatch.entryHeld), so the Sales entry,
// other invoices and the closing of loads leave it alone. A load entered through "Receive load" has no entryStatus ('').
const line = new Schema({
  lineId: { type: String, required: true }, itemId: { type: String, required: true }, itemName: String, grade: { type: String, default: 'A' },
  bags: { type: Number, default: 0, min: 0 }, bagWeightMilli: { type: Number, default: 0, min: 0 },
  qtyMilli: { type: Number, required: true, min: 1 }, batchId: { type: String, default: '' },
  // Selling from load stock: the load invoice line it was given from, the unit taken (box, bag or kg) and how much (boxes or bags, or kg × 1000). See services/vegLoadStock.js.
  loadId: { type: String, default: '' }, loadLineId: { type: String, default: '' }, loadUnit: { type: String, default: '' }, loadCount: { type: Number, default: 0 },
  // Entered at the counter: the price per kg, the buyer (customer) and their shop number, trays and returns for the register, the returned or
  // rejected vegetable kg (kept apart from tray returns), the quality and a remark.
  ratePaise: { type: Number, default: 0, min: 0 }, customerId: { type: String, default: '' }, shopNo: { type: String, default: '', maxlength: 20 },
  retailSoldBoxes: { type: Number, default: 0, min: 0 },   // boxes of this line sold on Retail bills (the boxes received are `trays`; Retail bills may not go over them)
  retailSoldMilli: { type: Number, default: 0, min: 0 },   // kg of this line sold on Retail bills (left = kg − rejected − this; the rest stays in the arrival for later days)
  perBoxMilli: { type: Number, default: 0, min: 0 },   // kg per box as entered at the counter (kg per box × boxes gave the kg; the kg may be changed later)
  trays: { type: Number, default: 0, min: 0 }, returnsCount: { type: Number, default: 0, min: 0 },
  traysIssued: { type: Number, default: 0, min: 0 },   // trays issued to the buyer with this vegetable (beside the trays returned)
  rejectedMilli: { type: Number, default: 0, min: 0 },   // the rejected (returned) vegetable kg of the line
  quality: { type: String, enum: ['', 'good', 'average', 'poor', 'rejected'], default: '' }, remarks: { type: String, default: '', maxlength: 200 },
  // Billing (an approved arrival): billed once, on one invoice; claiming is the moment between the claim and the invoice. not_billed: an approver decided
  // a line all rejected is not billed. The rejected kg is billed only on an approver's decision (its own batch, rejectedBatchId).
  billStatus: { type: String, enum: ['', 'claiming', 'billed', 'not_billed', 'in_patti'], default: '' }, invoiceId: { type: String, default: '' }, invoiceNo: { type: String, default: '' },
  billedMilli: { type: Number, default: 0 }, billedRatePaise: { type: Number, default: 0 }, rejectedBilledMilli: { type: Number, default: 0 }, rejectedRatePaise: { type: Number, default: 0 },
  rejectedBatchId: { type: String, default: '' }, billedBy: { type: String, default: '' }, billedAt: { type: String, default: '' }, billNote: { type: String, default: '', maxlength: 200 },
  // Marked a double entry (the same goods entered twice) from Pending Pattis: left out of Farmer Patti and Billing, listed under "Double entries"; unmarked with a reason.
  doubleEntry: { at: { type: String, default: '' }, by: { type: String, default: '' }, reason: { type: String, default: '', maxlength: 200 } },
  // A bill of this line was deleted while a farmer's Patti paid for its sale: the Patti stays, and the line's next bill is counted as paid in it (not paid twice).
  paidPattiId: { type: String, default: '' },
  keptPattiId: { type: String, default: '' },   // taken from a load line whose leftover that Patti paid (kept stock): its sale is not the farmer's again
  // Entered at the counter for a line with no buyer: a CASH BILL (no customer name, paid in full now) and how it is paid. Billing starts with it ticked.
  cashPayMode: { type: String, enum: ['', 'cash', 'upi', 'bank', 'other'], default: '' },
  // Check & approve by customer: this line was checked (its customer's lines looked at, kg and price right) before approval; the arrival is approved once all are.
  checkedBy: { type: String, default: '' }, checkedAt: { type: String, default: '' }
}, { _id: false });
const vegArrivalSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('va') },
  no: { type: String, required: true },
  date: { type: String, required: true, match: DATE },
  vendorId: { type: String, required: true, index: true },        // the farmer
  transportId: { type: String, default: '' },                     // the load's consignment (freight, cooly, postage…)
  vehicleNo: { type: String, default: '', maxlength: 20 },
  lines: { type: [line], validate: v => v.length > 0 },
  note: { type: String, default: '', maxlength: 200 },
  status: { type: String, enum: ['pending', 'open', 'closed', 'cancelled'], default: 'open' },
  entryStatus: { type: String, enum: ['', 'draft', 'submitted', 'approved', 'billed'], default: '' },
  time: { type: String, default: '' },                            // the time it was entered (an arrival entry)
  submittedBy: { type: String, default: '' }, submittedAt: { type: String, default: '' }, updatedBy: { type: String, default: '' },
  approvedBy: { type: String, default: '' }, approvedAt: { type: String, default: '' },
  // The counter asks for a correction of a submitted or approved arrival; an approver corrects it (or dismisses the request), with a reason.
  correctionRequest: { status: { type: String, enum: ['', 'open', 'done', 'dismissed'], default: '' }, reason: { type: String, default: '', maxlength: 200 },
    by: { type: String, default: '' }, at: { type: String, default: '' }, answer: { type: String, default: '', maxlength: 200 }, answeredBy: { type: String, default: '' }, answeredAt: { type: String, default: '' } },
  // Every approval, correction and undone approval, with who, when, why and what changed (also in the activity log).
  history: { type: [{ _id: false, kind: { type: String, enum: ['approved', 'priced', 'corrected', 'approval_undone', 'correction_asked', 'request_dismissed', 'billed', 'bill_cancelled', 'discarded', 'restored', 'checked', 'unchecked'] }, at: String, by: String,
    reason: { type: String, default: '' }, changes: { type: [String], default: [] } }], default: [] },
  closeReason: { type: String, default: '' }, closedBy: { type: String, default: '' }, closedAt: { type: String, default: '' },   // closed: 'sold' (all sold and paid) or 'unsold' (the rest written off)
  cancelReason: { type: String, default: '' }, cancelledBy: { type: String, default: '' },
  createdBy: { type: String, default: '' }
}, withOptions());

vegArrivalSchema.index({ tenantId: 1, no: 1 }, { unique: true });
vegArrivalSchema.index({ tenantId: 1, date: 1 });
vegArrivalSchema.index({ tenantId: 1, entryStatus: 1, date: -1 });
vegArrivalSchema.plugin(tenantPlugin);
module.exports = model('VegArrival', vegArrivalSchema, 'vegarrivals');
