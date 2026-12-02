const { Schema, model } = require('mongoose');
const { tenantPlugin } = require('../services/tenancy');
const { withOptions, DATE } = require('./options');
const { newId } = require('../utils/ids');

// Vegetables wholesale: one consignment brought by a transport company: its LR (consignment) number, the vehicle, when it left and arrived,
// the freight and other charges (what we owe the transport company), and what went wrong on the way. It is linked to the vendor and, once
// the goods are weighed in, to the Patti that received them. dispatched → arrived → received (a Patti confirmed it); or cancelled.
const vegTransportSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('vt') },
  no: { type: String, required: true },
  companyId: { type: String, required: true, index: true },      // a VegParty of kind 'transport'
  vendorId: { type: String, default: '', index: true },
  lrNo: { type: String, default: '', trim: true, maxlength: 40 },
  vehicleNo: { type: String, default: '', trim: true, uppercase: true, maxlength: 20 },
  dispatchDate: { type: String, default: '' },
  arrivalDate: { type: String, default: '' },
  freightPaise: { type: Number, default: 0, min: 0 },
  coolyPaise: { type: Number, default: 0, min: 0 },              // cooly / unloading
  postagePaise: { type: Number, default: 0, min: 0 },
  cottonBoxPaise: { type: Number, default: 0, min: 0 },           // cotton boxes
  otherPaise: { type: Number, default: 0, min: 0 },              // any other charge
  trays: { type: Number, default: 0, min: 0 },
  shortageNote: { type: String, default: '', maxlength: 200 },
  damageNote: { type: String, default: '', maxlength: 200 },
  note: { type: String, default: '', maxlength: 200 },
  status: { type: String, enum: ['dispatched', 'arrived', 'received', 'cancelled'], default: 'dispatched' },
  pattiId: { type: String, default: '' },
  arrivalId: { type: String, default: '', index: true },          // the load (arrival) this consignment belongs to
  cancelReason: { type: String, default: '' }, cancelledBy: { type: String, default: '' },
  createdBy: { type: String, default: '' }
}, withOptions());

vegTransportSchema.index({ tenantId: 1, no: 1 }, { unique: true });
vegTransportSchema.index({ tenantId: 1, arrivalDate: 1 });
vegTransportSchema.plugin(tenantPlugin);
module.exports = model('VegTransport', vegTransportSchema, 'vegtransports');
