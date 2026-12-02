const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: a vendor or farmer we buy from ('supplier'), a customer or shop we sell to ('customer'), or a transport company
// ('transport'). What each owes or is owed is never stored: it is worked out from the opening balance, Pattis, invoices, returns and payments.
// The opening balance is what was owed when the business started using this system: + a customer owes us; + we owe a vendor or transport.
const vegPartySchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vp') },
  partyNo: { type: String, required: true },
  kind: { type: String, enum: ['customer', 'supplier', 'transport'], required: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  shopNo: { type: String, default: '', trim: true, uppercase: true, maxlength: 20 },   // a customer's shop number, a farmer's code, a transport number: unique per kind when given
  phone: { type: String, default: '', trim: true, maxlength: 15 },
  place: { type: String, default: '', trim: true, maxlength: 80 },                     // the place (a farmer's area)
  address: { type: String, default: '', trim: true, maxlength: 200 },                  // a transport company's details
  delivery: { type: String, default: '', trim: true, maxlength: 200 },                  // delivery details for customers
  vehicles: { type: [String], default: [] },                                            // a transport company's vehicle numbers
  vehicleDocs: { type: Schema.Types.Mixed, default: () => ({}) },                       // vehicle number → { model, insurance, fc, pollution, tax, permit } for a vehicle the company owns
  vehicleBrands: { type: Schema.Types.Mixed, default: () => ({}) },                     // vehicle number → its brand (Tata, Ashok Leyland…)
  openingBalancePaise: { type: Number, default: 0 },
  // A farmer's own cooly and postage per box and per bag: no longer used or entered (the rates in Settings are used for every farmer); kept on old records.
  coolyBoxRate: { type: String, default: '' }, coolyBigBoxRate: { type: String, default: '' },   // cooly per box: small (usual) and big coolyBagRate: { type: String, default: '' }, postageBoxRate: { type: String, default: '' }, postageBagRate: { type: String, default: '' },
  // A customer's credit limit (0 = none): no more credit bills past it until they pay down. A premium customer may go premiumGracePct % over it.
  creditLimitPaise: { type: Number, default: 0, min: 0 },
  premium: { type: Boolean, default: false },
  premiumGracePct: { type: Number, default: 0, min: 0, max: 100 },
  active: { type: Boolean, default: true },
  createdBy: { type: String, default: '' }
}, withOptions());

vegPartySchema.index({ tenantId: 1, partyNo: 1 }, { unique: true });
vegPartySchema.index({ tenantId: 1, kind: 1, shopNo: 1 }, { unique: true, partialFilterExpression: { shopNo: { $gt: '' } } });
vegPartySchema.index({ tenantId: 1, kind: 1, name: 1 });
vegPartySchema.plugin(tenantPlugin);
module.exports = model('VegParty', vegPartySchema, 'vegparties');
