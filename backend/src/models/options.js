// Shared schema options. Records carry their own string `id` (used by the frontend), so Mongoose's
// automatic `id` virtual is switched off; `_id` and timestamps stay in the database only.
const DATE = /^\d{4}-\d{2}-\d{2}$/; // dates are stored as 'YYYY-MM-DD' in India time
const base = { id: false, versionKey: false, timestamps: true };
const hide = { transform: (doc, ret) => { delete ret._id; delete ret.createdAt; delete ret.updatedAt; delete ret.tenantId; return ret; } }; // tenantId is the server's business, never sent to the browser
const withOptions = extra => ({ ...base, toJSON: hide, toObject: hide, ...extra });
module.exports = { DATE, withOptions };
