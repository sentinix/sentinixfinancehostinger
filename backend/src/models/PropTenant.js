const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');

// Property management: a person or business renting one of our properties (named "renter" in the code, as "tenant" means the organization).
const schema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('pr') },
  renterNo: { type: String, default: '' },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  phone: { type: String, default: '', maxlength: 15 },
  address: { type: String, default: '', maxlength: 200 },
  idProof: { type: String, default: '', maxlength: 80 },
  note: { type: String, default: '', maxlength: 200 },
  active: { type: Boolean, default: true },
  createdBy: { type: String, default: '' }
}, withOptions());
schema.plugin(tenantPlugin);
module.exports = model('PropTenant', schema, 'proptenants');
