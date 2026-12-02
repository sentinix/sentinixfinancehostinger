const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// A member who discontinued in a simple Chit group. Everything they paid in it passes to a company seat that takes their place (and pays the remaining months, and
// can win one auction); the full amount they paid is refunded to them by the company: recorded as pending, marked paid when the money is given. Only a member with
// no standing win can discontinue. When the group has more members than months, they can also leave with nobody taking their place (no seat: the place simply goes, and
// what they paid stays in the group's entries until it is refunded). Undone (reversed) only while the refund is pending and nothing new has happened on the seat.
const chitExitSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('cx') },
  groupId: { type: String, required: true, index: true },
  memberId: { type: String, required: true },
  memberName: { type: String, default: '' },
  companyId: { type: String, default: '' },        // empty: nobody took the place (the group has more members than months)
  companyName: { type: String, default: '' },
  seatId: { type: String, default: '' },
  date: { type: String, required: true, match: DATE },
  paidPaise: { type: Number, required: true, min: 0 },     // what they had paid in the group when they left
  refundPaise: { type: Number, required: true, min: 0 },   // the full amount paid
  refundStatus: { type: String, enum: ['pending', 'paid'], default: 'pending' },
  keptPaise: { type: Number, default: 0, min: 0 },          // kept back from the refund when it was handed over (commission): company income; refundPaise − keptPaise was paid
  keptNote: { type: String, default: '', maxlength: 200 },
  refundDate: { type: String, default: '' },
  refundMode: { type: String, enum: ['cash', 'upi', 'bank', ''], default: '' },
  refundNote: { type: String, default: '', maxlength: 200 },
  refundBy: { type: String, default: '' },
  note: { type: String, default: '', maxlength: 200 },
  // The place given to a member later (a new person joining in it): what the company seat, or the member who left, had paid moved to them month by month
  // (takeover entries with linkId = givenTo.linkId), so their dues go down by it. wasInGroup: they were already a member when it was given.
  givenTo: { type: new Schema({ memberId: String, memberName: String, date: String, by: String, linkId: String, movedPaise: Number, wasInGroup: Boolean, reason: String }, { _id: false }), default: undefined },
  status: { type: String, enum: ['held', 'reversed'], default: 'held' },
  reverseReason: { type: String, default: '' },
  reversedBy: { type: String, default: '' },
  createdBy: { type: String, default: '' }
}, withOptions());

chitExitSchema.plugin(tenantPlugin);
module.exports = model('ChitExit', chitExitSchema, 'chitexits');
