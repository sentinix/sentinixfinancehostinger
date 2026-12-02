const { Schema, model } = require('mongoose');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');

// One client organization. Everything a client owns (groups, members, payments, users…) carries its tenant id.
// A suspended tenant's users can sign in but every other request is refused until it is reactivated.
// This model is not itself tenant-scoped: it is how the app finds out which tenant a user belongs to.
const tenantSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('tn') },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  status: { type: String, enum: ['active', 'suspended'], default: 'active' },
  suspendedReason: { type: String, default: '', maxlength: 200 }
}, withOptions());

module.exports = model('Tenant', tenantSchema, 'tenants');
