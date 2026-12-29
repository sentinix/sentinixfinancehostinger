const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// One bank deposit of TDS (challan ITNS 281, or 281N from tax year 2026-27) and the payable entries of the register it settled. Bank code, date and serial number name a challan, so
// the same one cannot be recorded twice. A wrong one is undone (status 'reversed', the entries are unpaid again), never deleted.
const tdsChallanSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('tc') },
  year: { type: String, required: true },                       // the year of the deductions, '2026-27'
  date: { type: String, required: true, match: DATE },          // deposited
  bsr: { type: String, required: true, match: /^\d{7}$/ }, serial: { type: String, required: true, match: /^\d{5}$/ },
  bank: { type: String, default: '', maxlength: 60 },
  taxPaise: { type: Number, required: true, min: 1 }, interestPaise: { type: Number, default: 0, min: 0 }, feePaise: { type: Number, default: 0, min: 0 }, totalPaise: { type: Number, required: true, min: 1 },
  entryIds: { type: [String], default: [] }, businesses: { type: [String], default: [] },
  status: { type: String, enum: ['posted', 'reversed'], default: 'posted' }, reversedBy: { type: String, default: '' }, reversedDate: { type: String, default: '' },
  by: { type: String, default: '' }
}, withOptions());

tdsChallanSchema.index({ tenantId: 1, bsr: 1, date: 1, serial: 1 }, { unique: true, partialFilterExpression: { status: 'posted' } });
tdsChallanSchema.plugin(tenantPlugin);
module.exports = model('TdsChallan', tdsChallanSchema, 'tdschallans');
