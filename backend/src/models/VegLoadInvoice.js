const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: the load invoice, written before the arrival: for one load (a day's lorry), each farmer, the vegetable and the boxes, as on the
// paper sheet ("11+1" kept as written, counted as 12). No stock, price or money: the arrival entry comes later. Changed or deleted with a reason, never
// removed; the history keeps every change.
const line = new Schema({
  lineId: { type: String, required: true },
  vendorId: { type: String, required: true }, itemId: { type: String, required: true }, itemName: { type: String, default: '' },
  grade: { type: String, default: '', maxlength: 20 },        // the quality, from the Vegetables settings
  boxSize: { type: String, enum: ['', 'big'], default: '' },
  packType: { type: String, default: '', maxlength: 20 },     // the pack type (Settings: tray, small box, big box, bag…): its cooly each on the farmer's Patti  // the boxes' size: '' small (usual), 'big' (a bigger cooly per box on the farmer's Patti)
  boxesText: { type: String, default: '', maxlength: 40 },   // as written: "11+1"
  boxes: { type: Number, required: true, min: 0 },            // counted: 12
  bagsText: { type: String, default: '', maxlength: 40 },    // bags, as written: "4+1" (a line has boxes, bags or both)
  bags: { type: Number, default: 0, min: 0 },                // counted: 5
  kgMilli: { type: Number, default: 0, min: 0 },              // the kg loaded, when the paper gives it (a Retail bill then sells up to it)
  soldMilli: { type: Number, default: 0, min: 0 },            // kg of this line sold on Retail bills
  soldBoxes: { type: Number, default: 0, min: 0 },            // boxes of this line sold on Retail bills (a Retail bill may sell up to the boxes loaded)
  soldBags: { type: Number, default: 0, min: 0 },             // bags of this line sold (selling from load stock)
  openedBoxes: { type: Number, default: 0, min: 0 },          // boxes opened (split) to sell by the kg: no longer whole boxes left
  openedBags: { type: Number, default: 0, min: 0 },           // bags opened (split) to sell by the kg: no longer whole bags left
  looseMilli: { type: Number, default: 0, min: 0 },           // the kg of the opened bags, weighed when opened
  soldLooseMilli: { type: Number, default: 0, min: 0 },       // loose kg sold
  // Written off (unsold, moved to Wastage): counted in the sold fields too (so nothing is left to sell), and kept here to tell them apart.
  // Leftover paid to the farmer on a Farmer Patti (what was written off and what was still unsold): the Patti, and the unsold kept by the shop (counted
  // as sold too, so nothing is left to sell or pay twice). Cancelling the Patti gives the kept stock back.
  leftPattiId: { type: String, default: '' }, keptBoxes: { type: Number, default: 0 }, keptBags: { type: Number, default: 0 }, keptMilli: { type: Number, default: 0 }, keptLooseMilli: { type: Number, default: 0 },
  wastedBoxes: { type: Number, default: 0, min: 0 }, wastedBags: { type: Number, default: 0, min: 0 }, wastedMilli: { type: Number, default: 0, min: 0 }, wastedLooseMilli: { type: Number, default: 0, min: 0 },
  // Closing stock: the boxes and bags left at the end of the sale, weighed (their total kg) and kept to sell the next day; the farmer's Patti takes this kg
  // for the boxes and bags still unsold (shared out per box or bag when some are sold later). Entered again, it is replaced.
  closingMilli: { type: Number, default: 0, min: 0 }, closingBoxes: { type: Number, default: 0, min: 0 }, closingBags: { type: Number, default: 0, min: 0 }, closingDate: { type: String, default: '' }, closingBy: { type: String, default: '' },
  wastedPackMilli: { type: Number, default: 0, min: 0 },     // the kg of the boxes and bags written off, weighed when the sale was wound up (the Patti pays the whole kg)
  spPaise: { type: Number, default: 0, min: 0 },             // the selling price (₹) noted on the paper, if any
  rentPaise: { type: Number, default: 0, min: 0 },           // this vegetable's own vehicle rent, when the load's rent is set for each vegetable (rentByLine)
  remarks: { type: String, default: '', maxlength: 100 }
}, { _id: false });
const vegLoadInvoiceSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vl') },
  no: { type: String, required: true },
  date: { type: String, required: true, match: DATE },
  loadNo: { type: String, default: '', maxlength: 20 },       // the load's number on the paper (1, 2…)
  vehicle: { type: String, default: '', maxlength: 40 },
  rentTaken: { type: [new Schema({ vendorId: String, amountPaise: Number, pattiId: String }, { _id: false })], default: [] },   // the farmers' shares of this load's rent already taken in their Pattis' freight
  rentOwn: { type: Boolean, default: false },                  // this load's rent is its own (paid on its own), not shared with the loads of the same trip
  rentByLine: { type: Boolean, default: false },               // the rent is set for each vegetable (line.rentPaise); rentPaise is then their total and is the load's own
  rentPaise: { type: Number, default: 0, min: 0 },            // the vehicle's rent for this load (paid, if wished, from the day's retail cash sales: Expenses, category Vehicle rent)
  note: { type: String, default: '', maxlength: 200 },
  lines: { type: [line], default: [] },
  totalBoxes: { type: Number, default: 0 },
  totalBags: { type: Number, default: 0 },
  totalKgMilli: { type: Number, default: 0 },
  status: { type: String, enum: ['posted', 'cancelled'], default: 'posted' },
  cancelReason: { type: String, default: '' }, cancelledBy: { type: String, default: '' }, cancelledAt: { type: String, default: '' },
  history: [new Schema({ at: String, by: String, kind: String, reason: String, changes: [String] }, { _id: false })],
  by: { type: String, default: '' }
}, withOptions());

vegLoadInvoiceSchema.index({ tenantId: 1, no: 1 }, { unique: true });
vegLoadInvoiceSchema.index({ tenantId: 1, date: 1 });
vegLoadInvoiceSchema.plugin(tenantPlugin);
module.exports = model('VegLoadInvoice', vegLoadInvoiceSchema, 'vegloadinvoices');
