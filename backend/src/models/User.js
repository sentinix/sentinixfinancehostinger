const { Schema, model } = require('mongoose');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');
const { DEFAULT_TENANT_ID } = require('../services/tenancy');

// A person who signs in. Password is stored only as a bcrypt hash and never leaves the server.
const secret = ['passwordHash', 'tokenVersion', 'failedLogins', 'lockUntil', 'tenantId'];
const hide = { transform: (doc, ret) => { delete ret._id; delete ret.updatedAt; secret.forEach(k => delete ret[k]); return ret; } };

const userSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('u') },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  username: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z0-9._-]{3,32}$/ },
  passwordHash: { type: String, required: true, select: false },
  tenantId: { type: String, default: DEFAULT_TENANT_ID, index: true },   // the organization this user belongs to
  roleId: { type: String, required: true, index: true },
  collector: { type: String, default: '', trim: true, maxlength: 80 },   // optional link to a collector name
  collectFor: { type: [{ type: String, enum: ['chit', 'finance', 'veg'] }], default: [] },   // a Field Collector: the businesses they collect for
  active: { type: Boolean, default: true },
  mustChangePassword: { type: Boolean, default: true },
  tokenVersion: { type: Number, default: 0 },    // bump to sign the user out everywhere
  failedLogins: { type: Number, default: 0 },
  lockUntil: { type: Date, default: null },
  lastLoginAt: { type: Date, default: null },
  // Office hours and home access (services/officeHours): with enforce on, outside the working days and hours only the home areas (menus) are open.
  // An exception (until a time, with its reason) opens everything the role allows meanwhile. Off by default: nothing changes until an administrator sets it.
  access: { type: new Schema({
    enforce: { type: Boolean, default: false }, days: { type: [Number], default: [1, 2, 3, 4, 5, 6] }, start: { type: String, default: '09:00' }, end: { type: String, default: '18:00' },
    tz: { type: String, default: 'Asia/Kolkata' }, homeAreas: { type: [String], default: [] }, exceptionUntil: { type: String, default: '' }, exceptionReason: { type: String, default: '' },
    exceptionBy: { type: String, default: '' }, updatedBy: { type: String, default: '' }, updatedAt: { type: String, default: '' }
  }, { _id: false }), default: undefined }
}, withOptions({ toJSON: hide, toObject: hide }));

module.exports = model('User', userSchema, 'users');
