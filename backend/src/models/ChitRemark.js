const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// A visit to a chit member that brought no money: what they said, when to ask again and who went. It moves no money and changes no dues.
const chitRemarkSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('cr') },
  memberId: { type: String, required: true, index: true },
  groupId: { type: String, default: '' }, month: { type: Number, default: 0 },   // '' and 0: about all their chits (Collect by member)
  date: { type: String, required: true, match: DATE },
  note: { type: String, required: true, maxlength: 300 },
  remindOn: { type: String, default: '' },
  collectedBy: { type: String, default: '' }, collectedKey: { type: String, default: '' },   // who went (services/collectionPerson.js)
  by: { type: String, default: '' }   // the login that entered it
}, withOptions());

chitRemarkSchema.plugin(tenantPlugin);
module.exports = model('ChitRemark', chitRemarkSchema, 'chitremarks');
