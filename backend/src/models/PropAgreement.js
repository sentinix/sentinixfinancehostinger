const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Property management: a property let to a renter. Rent and maintenance are due every day (daily) or every month (monthly, on the due day); what falls due is
// worked out from these terms (services/propBook.js), never stored. The deposit agreed is collected (in parts if need be), held, and settled at move-out:
// unpaid dues and damages are taken off and the rest refunded. One active agreement per property at a time.
const schema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('pa') },
  agreementNo: { type: String, default: '' },
  propertyId: { type: String, required: true, index: true },
  renterId: { type: String, required: true, index: true },
  cycle: { type: String, enum: ['daily', 'monthly'], required: true },
  rentPaise: { type: Number, required: true, min: 0 },
  maintenancePaise: { type: Number, default: 0, min: 0 },
  dueDay: { type: Number, default: 1, min: 1, max: 31 },      // monthly: the day of the month rent falls due
  startDate: { type: String, required: true, match: DATE },
  endDate: { type: String, default: '' },                       // the last day let (moved out), when closed
  depositPaise: { type: Number, default: 0, min: 0 },           // agreed
  openingPaise: { type: Number, default: 0, min: 0 },           // rent already pending before the system was used (an opening balance, due on openingDate)
  openingDate: { type: String, default: '' },                   // when that balance has been pending since (blank: the start date)
  status: { type: String, enum: ['active', 'closed'], default: 'active' },
  settlement: { type: Schema.Types.Mixed, default: null },      // at move-out: { date, heldPaise, pendingPaise, damagesPaise, adjustedPaise, refundPaise, owesPaise, note, by }
  note: { type: String, default: '', maxlength: 200 },
  createdBy: { type: String, default: '' }
}, withOptions());
schema.index({ tenantId: 1, propertyId: 1 }, { unique: true, partialFilterExpression: { status: 'active' } });
schema.plugin(tenantPlugin);
module.exports = model('PropAgreement', schema, 'propagreements');
