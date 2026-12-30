const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');

// Cash Management: one day's physical cash count and its reconciliation (services/cashInHand.js ledger). The first day (start: true) carries the opening physical cash
// entered and verified by an authorized user; every later day opens with the day before's verified count. status: 'counted' (cash counted, waiting for approval) →
// 'verified' (approved: the figures it was approved with are kept in snapshot, so an entry made later for the day never changes it silently) → 'reopened' (put right:
// the earlier count and snapshot are kept in corrections, then it is counted and approved again).
const snapshotSchema = new Schema({ openingPaise: Number, collectionsPaise: Number, otherReceiptsPaise: Number, payoutsPaise: Number, expensesPaise: Number, otherPaymentsPaise: Number,
  receiptsPaise: Number, paymentsPaise: Number, expectedPaise: Number, countedPaise: Number, differencePaise: Number,
  allBusinesses: Boolean }, { _id: false });   // allBusinesses: approved with the Finance and Property cash counted too (days approved before that do not have it)
const cashDaySchema = new Schema({
  date: { type: String, required: true, match: DATE },
  start: { type: Boolean, default: undefined },
  startOpeningPaise: { type: Number, default: undefined },   // start day only: the opening physical cash entered
  startBy: { type: String, default: '' }, startVerifiedBy: { type: String, default: '' }, startNote: { type: String, default: '' },
  countedPaise: { type: Number, default: undefined },
  status: { type: String, enum: ['open', 'counted', 'verified', 'reopened'], default: 'open' },
  remarks: { type: String, default: '', maxlength: 300 },     // what the counter says
  reason: { type: String, default: '', maxlength: 300 },      // the approver's explanation of a surplus or shortage
  countedBy: { type: String, default: '' }, countedAt: { type: String, default: '' },
  approvedBy: { type: String, default: '' }, approvedAt: { type: String, default: '' },
  snapshot: { type: snapshotSchema, default: undefined },
  corrections: { type: [new Schema({ at: String, by: String, reason: String, what: String, before: Schema.Types.Mixed }, { _id: false })], default: [] }
}, withOptions({ timestamps: true }));

cashDaySchema.index({ tenantId: 1, date: 1 }, { unique: true });
cashDaySchema.index({ tenantId: 1, start: 1 }, { unique: true, partialFilterExpression: { start: true } });
cashDaySchema.plugin(tenantPlugin);
module.exports = model('CashDay', cashDaySchema, 'cashdays');
