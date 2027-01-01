const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');

// Collection Agents: the people who go out and collect Chit and Finance money but have no login (services/collectionPerson.js). Only a list of names to pick from:
// a receipt keeps the name it was saved with, so changing or archiving an agent here never changes an old receipt.
const collectionAgentSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('ca') },
  name: { type: String, required: true, maxlength: 80 },
  nameKey: { type: String, required: true },   // the name in small letters, so the same person is not added twice
  phone: { type: String, default: '', maxlength: 20 },
  route: { type: String, default: '', maxlength: 80 },   // the area or line they collect on
  archived: { type: Boolean, default: false },
  createdBy: { type: String, default: '' }
}, withOptions());

collectionAgentSchema.index({ tenantId: 1, nameKey: 1 }, { unique: true });
collectionAgentSchema.plugin(tenantPlugin);
module.exports = model('CollectionAgent', collectionAgentSchema, 'collectionagents');
