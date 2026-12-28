const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// One auction in a simple Chit group: the month, the winner, the auction amount and the figures worked out from it (kept as they were at the time). A month can have more than one
// auction. A winner does not win again while their auction stands; a wrong entry is reversed (kept, with who and why), never deleted.
// A company auction's own record: its reference (CA-0001…), the terms entered (interest method, rate, period, from / to, recovery date, notes), a close note when
// there was nothing to recover, every change to the terms (who, when, why, before and after), and a short lock that stops two settlement entries racing.
const companySchema = new Schema({
  ref: { type: String, default: '' },
  terms: {
    reference: { type: String, default: '' }, interestMethod: { type: String, enum: ['none', 'flat', 'reducing', 'daily'], default: 'none' },
    rateBp: { type: Number, default: 0, min: 0, max: 10000 }, ratePeriod: { type: String, enum: ['month', 'year'], default: 'month' },
    interestFrom: { type: String, default: '' }, interestTo: { type: String, default: '' }, dueDate: { type: String, default: '' }, notes: { type: String, default: '' }
  },
  closed: { at: { type: String, default: '' }, by: { type: String, default: '' }, reason: { type: String, default: '' } },
  history: [{ _id: false, at: Date, by: String, what: String, reason: String, before: Schema.Types.Mixed, after: Schema.Types.Mixed }],
  lockUntil: { type: Date, default: null }
}, { _id: false });

const chitAuctionSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('ca') },
  groupId: { type: String, required: true, index: true },
  month: { type: Number, required: true, min: 1 },
  date: { type: String, required: true, match: DATE },
  winnerId: { type: String, required: true },
  winnerName: { type: String, default: '' },
  type: { type: String, enum: ['auction', 'company', 'last'], default: 'auction' },   // auction; company chit (no auction, the company takes the full chit); last month (no auction, interest % taken off)
  auctionPaise: { type: Number, required: true, min: 0 },   // a company month: 0; the last month: commission + interest
  interestBp: { type: Number, default: 0, min: 0, max: 10000 },   // the last month: the interest % entered
  interestPaise: { type: Number, default: 0, min: 0 },
  commissionBp: { type: Number, required: true, min: 0, max: 10000 },
  commissionPaise: { type: Number, required: true },
  differencePaise: { type: Number, required: true },
  dividendPaise: { type: Number, required: true },
  leftoverPaise: { type: Number, required: true },
  netPayablePaise: { type: Number, required: true },
  contributionPaise: { type: Number, required: true },
  // A company auction (won by a member marked "Is company"): the company may win any number in a group, even in one month, so it is left out of the one-win rule.
  companyWin: { type: Boolean, default: false },
  soleWin: { type: Boolean, default: true },   // false for a company win: only sole wins are held to one standing win per person per group
  company: { type: companySchema, default: undefined },
  // Taken by the company in this member's name (nobody else bid): the payout is kept by the company (a ChitPayout with mode 'company', no money out), and is used
  // later to pay extra winners (their payouts carry fromHeldId). The member's place counts as won.
  heldByCompany: { type: Boolean, default: false },
  status: { type: String, enum: ['held', 'reversed'], default: 'held' },
  reverseReason: { type: String, default: '' },
  // The bids called in the bidding room, in order; the last one is the auction amount. Empty for an auction typed into the form.
  bids: { type: [{ _id: false, memberId: String, name: String, amountPaise: Number, at: Date }], default: undefined },
  // Each correction of the figures (auction amount, commission %, last-month interest %, date): who, when, why, and the figures before and after.
  edits: [{ _id: false, at: String, by: String, reason: String, before: Schema.Types.Mixed, after: Schema.Types.Mixed }],
  reversedBy: { type: String, default: '' },
  reversedAt: { type: String, default: '' },
  createdBy: { type: String, default: '' }
}, withOptions());

// One standing win per person per group (the database refuses a second one even if two entries arrive together), except a company member's wins.
// Replaces the older { tenantId, groupId, winnerId } index, which is dropped at start-up (services/dataService.js, companyWinsOnce).
chitAuctionSchema.index({ tenantId: 1, groupId: 1, winnerId: 1, soleWin: 1 }, { unique: true, partialFilterExpression: { status: 'held', soleWin: true } });
chitAuctionSchema.plugin(tenantPlugin);
module.exports = model('ChitAuction', chitAuctionSchema, 'chitauctions');
