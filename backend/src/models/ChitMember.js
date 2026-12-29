const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');

// A person in the simple "Chit" menu: a name and a phone number, kept as two separate fields. One person, one number (phoneKey is the number without spaces, signs and the
// country code), so the same person is never added twice; assigning them to a group only lists their id on the group. A seat (kind 'seat') is the company's
// place for a member who discontinued: it shows the company's phone and its phoneKey is the company's with '#<exit>' added, so it never clashes with a person.
const chitMemberSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('cm') },
  name: { type: String, required: true, maxlength: 80 },
  phone: { type: String, required: true, maxlength: 20 },
  phoneKey: { type: String, required: true },
  kind: { type: String, enum: ['person', 'seat'], default: 'person' },   // a seat: the company holding a discontinued member's place in one group
  isCompany: { type: Boolean, default: false },   // "Is company?": the company's own member; it may win any number of auctions (services/chitCompany.js)
  holderId: { type: String, default: '' },        // seat: the company member who holds it
  forMemberId: { type: String, default: '' },     // seat: the member whose place it is
  pan: { type: String, default: '' },             // Chit + Finance Ledger: the income-tax PAN, for TDS and to know the same person in Finance
  createdBy: { type: String, default: '' }
}, withOptions());

chitMemberSchema.index({ tenantId: 1, phoneKey: 1 }, { unique: true });
chitMemberSchema.plugin(tenantPlugin);
module.exports = model('ChitMember', chitMemberSchema, 'chitmembers');
