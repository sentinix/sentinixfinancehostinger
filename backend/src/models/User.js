const { Schema, model } = require('mongoose');
const { withOptions } = require('./options');
const { newId } = require('../utils/ids');
const { DEFAULT_TENANT_ID } = require('../services/tenancy');

// A person who signs in. Password is stored only as a bcrypt hash and never leaves the server.
const { mainRoleOf } = require('../config/permissions');
const secret = ['passwordHash', 'tokenVersion', 'failedLogins', 'lockUntil', 'tenantId', 'twoFactorSecret', 'twoFactorStep', 'backupCodes'];
// role ('OWNER' | 'MANAGER' | 'CASHIER', or '' for an older role) is read from roleId, so the two can never disagree.
const hide = { transform: (doc, ret) => { delete ret._id; delete ret.updatedAt; secret.forEach(k => delete ret[k]); ret.role = mainRoleOf(ret.roleId); ret.identifier = ret.identifier || ret.username; return ret; } };

const userSchema = new Schema({
  id: { type: String, required: true, unique: true, default: () => newId('u') },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  username: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z0-9._-]{3,32}$/ },
  identifier: { type: String, lowercase: true, trim: true, maxlength: 120, default: undefined },   // what they sign in with when it is not the username: an email or a phone number. The username stays the name on every record.
  passwordHash: { type: String, required: true, select: false },
  // Authenticator app (services/twoFactor.js). The secret and the hashed recovery codes never leave the server; twoFactorStep is the last 30-second step used, so a code works once.
  twoFactorEnabled: { type: Boolean, default: false },
  twoFactorSecret: { type: String, default: '', select: false },
  twoFactorStep: { type: Number, default: 0, select: false },
  backupCodes: { type: [String], default: [], select: false },
  tenantId: { type: String, default: DEFAULT_TENANT_ID, index: true },   // the organization this user belongs to
  roleId: { type: String, required: true, index: true },
  collector: { type: String, default: '', trim: true, maxlength: 80 },   // optional link to a collector name
  collectFor: { type: [{ type: String, enum: ['chit', 'finance'] }], default: [] },   // a Field Collector: the businesses they collect for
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

userSchema.index({ identifier: 1 }, { unique: true, partialFilterExpression: { identifier: { $type: 'string' } } });
module.exports = model('User', userSchema, 'users');
