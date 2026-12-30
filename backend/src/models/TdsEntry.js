const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// The TDS register (Chit + Finance Ledger): tax deducted at source, written down by hand. side 'payable': tax the business cut from someone it paid (agent commission, interest) and
// must deposit by challan; side 'receivable': tax a borrower or a bank cut from what it paid the business, to be found in Form 26AS / Form 168. It is a register only: it never
// changes a loan, a chit or the cash. A wrong entry is reversed with a reason, never deleted (services/tds.js holds the rules).
const tdsEntrySchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('td') },
  side: { type: String, enum: ['payable', 'receivable'], required: true },
  business: { type: String, enum: ['chit', 'finance', 'common'], required: true },   // common: shared by both, such as the auditor's fee
  kind: { type: String, enum: ['commission', 'interest', 'contractor', 'professional', 'technical', 'bank_interest', 'other'], required: true },
  date: { type: String, required: true, match: DATE },          // paid or credited, whichever came first
  party: { type: String, required: true, maxlength: 80 },
  memberId: { type: String, default: '' }, clientId: { type: String, default: '' },   // the Chit member or Finance client the party is, when they are one
  pan: { type: String, default: '' }, tan: { type: String, default: '' },             // tan: the deductor's, on the receivable side
  section: { type: String, default: '', maxlength: 60 },
  grossPaise: { type: Number, required: true, min: 1 },
  rateBp: { type: Number, required: true, min: 0, max: 10000 },
  tdsPaise: { type: Number, required: true, min: 1 },
  note: { type: String, default: '', maxlength: 200 },
  challan: { date: { type: String, default: '' }, no: { type: String, default: '' }, id: { type: String, default: '' }, by: { type: String, default: '' } },            // payable: the deposit; id: its TdsChallan
  credit: { date: { type: String, default: '' }, amountPaise: { type: Number, default: 0 }, quarter: { type: String, default: '' }, note: { type: String, default: '', maxlength: 200 }, by: { type: String, default: '' } },     // receivable: the credit seen in 26AS / 168 and the quarter the deductor filed it in
  // The payments an approved suggestion came from ('expense:<id>', 'finexpense:<id>', 'finpayment:<id>'); one payment is in one standing entry only.
  sources: { type: [String], default: undefined }, sourced: { type: Boolean, default: false },
  status: { type: String, enum: ['posted', 'reversed'], default: 'posted' },
  reverseReason: { type: String, default: '' }, reversedBy: { type: String, default: '' }, reversedDate: { type: String, default: '' },
  by: { type: String, default: '' }
}, withOptions());

tdsEntrySchema.index({ tenantId: 1, date: 1 });
tdsEntrySchema.index({ tenantId: 1, sources: 1 }, { unique: true, partialFilterExpression: { status: 'posted', sourced: true } });
tdsEntrySchema.plugin(tenantPlugin);
module.exports = model('TdsEntry', tdsEntrySchema, 'tdsentries');
