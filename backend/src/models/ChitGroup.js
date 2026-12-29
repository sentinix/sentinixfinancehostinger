const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// A chit group in the simple "Chit" menu: a name, a number, the chit value, a start, the number of months, the auction day of every month (the end and the auction dates are worked out), and the members assigned to it. Self-contained: it does not use
// the Auction chit groups, schedules or ledgers. A member can be assigned to several groups; the group keeps their ids. When its months are over a group can run again
// as a next round: a new group, with its own members, auctions and payments, linked to the earlier rounds (seriesId, previousId); the earlier rounds stay as they were.
const chitGroupSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('cg') },
  name: { type: String, required: true, maxlength: 80 },
  number: { type: String, required: true, maxlength: 20 },
  valuePaise: { type: Number, required: true, min: 1 },
  startDate: { type: String, required: true, match: DATE },
  months: { type: Number, min: 1, max: 240 },                 // how many months (and auctions) the group runs
  countFrom: { type: String, enum: ['next', 'same'], default: 'next' },   // the Final report counts the collection from the day after the auction date ('next') or from the auction date itself ('same')
  auctionDay: { type: Number, min: 1, max: 31 },             // the auction is on this day of every month
  auctionDateList: { type: [String], default: [] },          // the date of every auction when they do not all follow the auction day (a pause, or a day changed by hand); empty: one a month on the auction day
  auctionTime: { type: String, default: '' },                // the time of day of the auctions ('16:00'), '' when not set: shown with the auction date
  commissionBp: { type: Number, min: 0, max: 10000, default: null },   // the usual commission, filled in for every auction (it can be changed there); null: the last auction's is filled in
  minBidPaise: { type: Number, min: 1, default: null },      // the lowest amount a member can win an auction at; null: the auction's commission (always the least)
  bidStepPaise: { type: Number, min: 1, default: null },     // in the bidding room each bid must be at least this much above the one before; null: any higher bid
  // On: money goes out to a winner only once their guarantor is verified (services/chitGuarantor.js). A new group starts with it on; a group made before this setting has it off until it is turned on.
  requireGuarantorBeforePayout: { type: Boolean, default: false },
  guarantors: { type: [new Schema({ memberId: { type: String, required: true }, name: { type: String, default: '', maxlength: 80 }, phone: { type: String, default: '' }, notes: { type: String, default: '', maxlength: 200 },
    verified: { type: Boolean, default: false }, verifiedBy: { type: String, default: '' }, verifiedAt: { type: String, default: '' } }, { _id: false })], default: [] },   // one for each member's place in this group
  // The optional late fee (services/chitLateFee.js): off until it is turned on in Group settings. lateFeeValue: paise when flat, basis points of the unpaid instalment when percent.
  enableLateFee: { type: Boolean, default: false },
  cutoffDaysAfterAuction: { type: Number, min: 0, max: 365, default: 5 },
  groupGraceDays: { type: Number, min: 0, max: 365, default: 0 },
  lateFeeType: { type: String, enum: ['flat', 'percent'], default: 'flat' },
  lateFeeValue: { type: Number, min: 0, default: 0 },
  memberGrace: { type: [new Schema({ memberId: { type: String, required: true }, extraGraceDays: { type: Number, default: 0, min: 0, max: 365 }, graceNote: { type: String, default: '', maxlength: 200 } }, { _id: false })], default: [] },   // extra days for one member's place in this group
  // How each member pays (services/chitPlan.js): one entry for each member's place that is not monthly. collectionDaysInMonth: what a daily member's month is divided by, 30 days or 26 (no Sundays).
  memberPlans: { type: [new Schema({ memberId: { type: String, required: true }, paymentPlan: { type: String, enum: ['daily', 'weekly', 'monthly'], default: 'monthly' } }, { _id: false })], default: [] },
  collectionDaysInMonth: { type: Number, enum: [30, 26], default: 30 },
  endDate: { type: String, required: true, match: DATE },     // worked out: the last auction
  auctionDate: { type: String, required: true, match: DATE }, // worked out: the first auction
  memberIds: { type: [String], default: [] },
  // Members ticked as excess members in Collection: what they paid in the group is the excess total, money still to pay them (taken off cash in hand).
  excessMemberIds: { type: [String], default: [] },
  // A group that has finished (every month auctioned) and has nothing left open (dues collected, winners paid, excess members paid back) is marked settled: it is left out of the day reports from that day on.
  settledAt: { type: String, default: '' }, settledBy: { type: String, default: '' },
  // Spare places: members the group holds a place for until it is filled (a member who discontinues is continued by the spare). fromMonth 0: not owing anything yet; N: owes from month N
  // on, nothing before. Not counted as shortage while spare. Everyone else owes every month.
  spares: { type: [new Schema({ memberId: { type: String, required: true }, fromMonth: { type: Number, default: 0, min: 0 } }, { _id: false })], default: [] },
  round: { type: Number, default: 1, min: 1 },          // 1 for a new group; each next round of it adds one
  seriesId: { type: String, default: '' },              // the first round's id (empty on the first round itself)
  previousId: { type: String, default: '' },            // the round before this one
  createdBy: { type: String, default: '' }
}, withOptions());

chitGroupSchema.index({ tenantId: 1, number: 1 }, { unique: true });
chitGroupSchema.plugin(tenantPlugin);
module.exports = model('ChitGroup', chitGroupSchema, 'chitgroups');
