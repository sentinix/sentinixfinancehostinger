const { Schema, model } = require('mongoose');
const { withOptions } = require('./options');
const { tenantPlugin, DEFAULT_TENANT_ID } = require('../services/tenancy');

// One document per organization holds its business settings and receipt counter. The first organization's is _id 'main' (as it
// always was); another's is Setting.idFor(tenantId). Read it with findOne(): the tenant plugin limits that to the current organization.
const settingSchema = new Schema({
  _id: { type: String, default: 'main' },
  business: { type: String, required: true, trim: true, maxlength: 80 },
  lateFee: { type: Number, required: true, min: 0 },
  deductionPct: { type: Number, default: 10, min: 0, max: 50 },   // pre-filled on new Thandal loans
  prefix: { type: String, required: true, trim: true, maxlength: 6 },
  memberSeq: { type: Number, default: 0, min: 0 },      // last auction member number issued (M-0001, M-0002, …)
  receiptNo: { type: Number, required: true, min: 0 },  // last receipt number issued
  chitReceiptNo: { type: Number, default: 0, min: 0 },  // last receipt number issued for a Chit menu payment (C-0001, C-0002…)
  companyTan: { type: String, default: '' }, companyPan: { type: String, default: '' },   // the company's own TAN and PAN, on the TDS register
  finClientSeq: { type: Number, default: 0, min: 0 },  // Finance: last client number (CL-0001…), finance transaction number (FN-0001…) and receipt number (FR-0001…)
  finLoanSeq: { type: Number, default: 0, min: 0 },
  finReceiptSeq: { type: Number, default: 0, min: 0 },
  invBorrowSeq: { type: Number, default: 0, min: 0 },   // Investor Borrowings: last borrowing (IB-0001…) and payment voucher (IP-0001…) numbers
  invPaymentSeq: { type: Number, default: 0, min: 0 },
  chitCompanySeq: { type: Number, default: 0, min: 0 },       // Chit company auctions: last auction reference (CA-0001…) and settlement entry reference (CE-0001…)
  chitCompanyEntrySeq: { type: Number, default: 0, min: 0 },
  propRenterSeq: { type: Number, default: 0, min: 0 },   // Property: last renter (RT-0001…), agreement (AG-0001…), receipt (PR-0001…) and expense (PE-0001…) numbers
  propAgreementSeq: { type: Number, default: 0, min: 0 },
  propReceiptSeq: { type: Number, default: 0, min: 0 },
  propExpenseSeq: { type: Number, default: 0, min: 0 },
  vegPartySeq: { type: Number, default: 0, min: 0 },   // Vegetables: last customer / supplier number (VP-0001…), lot (LOT-0001…), bill (VB-0001…), receipt (VR-0001…), supplier payment (VS-0001…)
  vegLotSeq: { type: Number, default: 0, min: 0 },
  vegBillSeq: { type: Number, default: 0, min: 0 },
  vegReceiptSeq: { type: Number, default: 0, min: 0 },
  vegPaySeq: { type: Number, default: 0, min: 0 },
  vegSeq: { type: Schema.Types.Mixed, default: () => ({}) },     // Vegetables wholesale: the last number of each kind (Patti, batch, invoice…): services/vegStore.nextVegNo
  veg: { type: Schema.Types.Mixed, default: () => ({}) },        // Vegetables wholesale settings: services/vegStore.vegSettings
  finance: { type: Schema.Types.Mixed, default: () => ({}) },   // Finance settings (defaults for new loans, grace days, allocation…): services/financeStore.js
  daybookSecond: { type: [String], default: [] },       // the chit groups kept under 02ND Chit on the Varavu & Outward report
  deletePwHash: { type: String, default: '' }           // bcrypt hash of the delete password ('' = none set); never sent to the browser
}, withOptions());

settingSchema.plugin(tenantPlugin);
// One per organization is kept by the _id: it is derived from the tenant, so a second one for the same tenant cannot be inserted.
settingSchema.statics.idFor = tenantId => (tenantId === DEFAULT_TENANT_ID ? 'main' : 'main-' + tenantId);

module.exports = model('Setting', settingSchema, 'settings');
