const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: a selling invoice, one customer, one transaction. Each line keeps the rate this customer was charged for it, so a new
// day's price never changes an old invoice, and the batches it came out of (FIFO by default). The figures are worked out by
// services/vegBook.invoiceFigures and kept as billed. A direct invoice takes its stock out ('sale' movements); one billed from a delivery
// does not (the dispatch already did). A wrong invoice is cancelled with a reason: its stock goes back and its payments are reversed.
const part = new Schema({ batchId: String, batchNo: String, qtyMilli: Number, moveId: String, pattiId: { type: String, default: '' } }, { _id: false });   // pattiId: the farmer's Patti this sale was paid in
const line = new Schema({
  lineId: { type: String, required: true }, itemId: { type: String, required: true }, itemName: String, grade: String,
  parts: { type: [part], default: [] }, qtyMilli: { type: Number, required: true, min: 1 },
  ratePaise: { type: Number, required: true, min: 0 }, discountPaise: { type: Number, default: 0, min: 0 },
  grossPaise: Number, netPaise: Number, revenuePaise: Number,
  saleLineId: { type: String, default: undefined },   // a Retail bill line merged onto this bill: its day-sale line (VegDaySale), sold from a farmer's arrival or load
  unit: { type: String, default: undefined },   // 'bag': a byBox line sold by the bag
  byBox: { type: Boolean, default: undefined }   // sold by the box (Retail bill from a load): qtyMilli is the boxes × 1000, ratePaise the rate per box
}, { _id: false });
const vegInvoiceSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vn') },
  invoiceNo: { type: String, required: true },
  date: { type: String, required: true, match: DATE },
  time: { type: String, default: '' },
  customerId: { type: String, required: true, index: true },
  distributionId: { type: String, default: '' },
  lines: { type: [line], validate: v => v.length > 0 },
  discountPaise: { type: Number, default: 0, min: 0 },
  charges: [new Schema({ label: { type: String, maxlength: 60 }, amountPaise: { type: Number, min: 0 } }, { _id: false })],
  taxBp: { type: Number, default: 0 }, taxLabel: { type: String, default: '' },
  subtotalPaise: Number, taxablePaise: Number, taxPaise: Number, chargesPaise: Number, roundOffPaise: Number,
  totalPaise: { type: Number, required: true, min: 0 },
  trays: { type: Number, default: 0, min: 0 },
  traysReturned: { type: Number, default: 0, min: 0 },   // Retail bill: trays the customer brought back with it (trays: those issued with it)
  note: { type: String, default: '', maxlength: 200 },
  retailBill: { type: Boolean, default: false },   // made on the Retail bill screen (sold from farmers' arrivals)
  orderBill: { type: Boolean, default: false },
  mergedMixed: { type: Boolean, default: false },   // merged from a Retail bill and other bills: edited on the invoice (Edit), not on the Retail bill form   // made on the Order bill screen: no arrival, no farmer, no stock, no Patti
  status: { type: String, enum: ['posted', 'cancelled'], default: 'posted' },
  cancelReason: { type: String, default: '' }, cancelledBy: { type: String, default: '' }, cancelledAt: { type: String, default: '' },
  // Paid in part (an invoice-wise receipt for less than its balance): the rest is carried into the customer's past balance, and the invoice leaves the
  // invoice-wise list. carriedPaise is that rest when it was carried; carriedBy the receipt that did it (reversing that receipt brings it back).
  carriedPaise: { type: Number, default: 0, min: 0 }, carriedOn: { type: String, default: '' }, carriedBy: { type: String, default: '' },
  requestId: { type: String, default: '' },
  legacySaleId: { type: String, default: '' },
  arrivalLines: { type: [{ _id: false, arrivalId: String, lineId: String }], default: [] },
  // A bill made from the day's sales sheet (Credit bill → Create): its lines (VegDaySale ids), and the customer's balance before it and what they paid that day,
  // as printed on the bill (opening + this bill − today's collection = the bill amount).
  saleLineIds: { type: [String], default: [] }, openingPaise: { type: Number, default: 0 }, collectionPaise: { type: Number, default: 0 },   // billed from approved arrival entries (one line each)
  by: { type: String, default: '' },
  editedBy: { type: String, default: '' }, editedAt: { type: String, default: '' }   // changed after it was made (an approver's edit, or one an approver allowed)
}, withOptions());

vegInvoiceSchema.index({ tenantId: 1, invoiceNo: 1 }, { unique: true });
vegInvoiceSchema.index({ tenantId: 1, date: 1 });
vegInvoiceSchema.index({ tenantId: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $gt: '' } } });
vegInvoiceSchema.index({ tenantId: 1, legacySaleId: 1 }, { unique: true, partialFilterExpression: { legacySaleId: { $gt: '' } } });
vegInvoiceSchema.plugin(tenantPlugin);
module.exports = model('VegInvoice', vegInvoiceSchema, 'veginvoices');
