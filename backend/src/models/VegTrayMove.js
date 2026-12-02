const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: the tray ledger. Trays are reusable assets, kept apart from vegetables. Each entry moves our physical tray stock and/or
// one party's balance (services/vegBook.TRAY_TYPES). Balances are always worked out from the whole ledger, never stored or overwritten. A
// transfer between two customers is two entries with the same linkId. A wrong entry is reversed with a reason, never deleted.
const vegTrayMoveSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vq') },
  date: { type: String, required: true, match: DATE },
  type: { type: String, required: true },
  partyId: { type: String, default: '', index: true },
  qty: { type: Number, required: true, min: 1 },
  physicalDelta: { type: Number, required: true },
  partyDelta: { type: Number, required: true },
  ref: { kind: { type: String, default: '' }, id: { type: String, default: '' }, no: { type: String, default: '' } },
  linkId: { type: String, default: '' },
  note: { type: String, default: '', maxlength: 200 },
  status: { type: String, enum: ['posted', 'reversed'], default: 'posted' },
  reversedAt: { type: String, default: '' }, reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' },
  by: { type: String, default: '' }
}, withOptions());

vegTrayMoveSchema.index({ tenantId: 1, date: 1 });
vegTrayMoveSchema.index({ tenantId: 1, 'ref.id': 1 });
vegTrayMoveSchema.plugin(tenantPlugin);
module.exports = model('VegTrayMove', vegTrayMoveSchema, 'vegtraymoves');
