// Full backup and restore: every collection in the database, every business, users and the activity log.
// The file is Extended JSON (dates and ids keep their types), one collection after another:
//   { "app": "nellai-fruits", "format": 1, "createdAt": "...", "database": "...", "counts": {...}, "collections": { "<name>": [ ... ] } }
// It holds password hashes, phone numbers and every amount, so it must be kept as carefully as the database itself.
const mongoose = require('mongoose');
const { EJSON } = mongoose.mongo.BSON;

const APP = 'nellai-fruits', FORMAT = 1;

async function collectionNames() {
  const list = await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray();
  return list.map(c => c.name).filter(n => !n.startsWith('system.')).sort();
}

// Writes the backup to `out` (an HTTP response or a file stream) a document at a time, so a large
// database never has to fit in memory. Resolves with the number of documents in each collection.
async function writeBackup(out) {
  const db = mongoose.connection.db, names = await collectionNames(), counts = {};
  const write = s => (out.write(s) ? null : new Promise(r => out.once('drain', r)));
  await write(`{"app":"${APP}","format":${FORMAT},"createdAt":${JSON.stringify(new Date().toISOString())},"database":${JSON.stringify(db.databaseName)},"collections":{`);
  for (const [i, name] of names.entries()) {
    await write((i ? ',' : '') + JSON.stringify(name) + ':[');
    let n = 0;
    for await (const doc of db.collection(name).find({}).sort({ _id: 1 })) {
      const wait = write((n ? ',' : '') + EJSON.stringify(doc, { relaxed: false }));
      if (wait) await wait;
      n++;
    }
    await write(']');
    counts[name] = n;
  }
  await write(`},"counts":${JSON.stringify(counts)}}`);
  return counts;
}

// Reads a backup file's text and checks it is one of ours before anything is touched.
function readBackup(text) {
  let data;
  try { data = EJSON.parse(text, { relaxed: false }); } catch (e) { throw new Error('This is not a backup file (it is not valid JSON)'); }
  if (!data || data.app !== APP || !data.collections || typeof data.collections !== 'object') throw new Error('This is not a Nellai Fruits backup file');
  // Strict parsing keeps each record's number types; the header's plain numbers come back wrapped, so unwrap them.
  data.format = Number(data.format);
  if (data.counts) data.counts = Object.fromEntries(Object.entries(data.counts).map(([k, v]) => [k, Number(v)]));
  if (data.format !== FORMAT) throw new Error(`This backup is format ${data.format}; this version restores format ${FORMAT}`);
  for (const [name, docs] of Object.entries(data.collections)) {
    if (!Array.isArray(docs)) throw new Error(`Collection ${name} in the backup is damaged`);
    if (data.counts && data.counts[name] !== docs.length) throw new Error(`Collection ${name} in the backup is incomplete (${docs.length} of ${data.counts[name]})`);
  }
  if (!data.counts) throw new Error('The backup file is incomplete (it ends early)');
  return data;
}

// Replaces the whole database with the backup: collections not in the backup are emptied too, so the
// result is exactly what was saved. Indexes are rebuilt by the app on its next start.
async function restoreBackup(data) {
  const db = mongoose.connection.db, existing = await collectionNames();
  for (const name of existing) await db.collection(name).deleteMany({});
  for (const [name, docs] of Object.entries(data.collections)) {
    if (docs.length) await db.collection(name).insertMany(docs, { ordered: true });
  }
  await require('./tenancyMigration').ensureTenancy(); // a backup from before tenants has records with none: they belong to the first organization
  await require('./dateFormat').fixDates();
}

module.exports = { writeBackup, readBackup, restoreBackup, collectionNames };
