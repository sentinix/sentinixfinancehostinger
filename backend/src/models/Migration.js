const { Schema, model } = require('mongoose');

// One-time data upgrades that have already run (_id is the upgrade's name). Kept apart from the
// settings so that "Clear all data" or a re-import does not run them again.
const migrationSchema = new Schema({
  _id: { type: String, required: true },
  note: { type: Schema.Types.Mixed, default: undefined }   // what it changed, when that is worth keeping
}, { versionKey: false, timestamps: true });

module.exports = model('Migration', migrationSchema, 'migrations');
