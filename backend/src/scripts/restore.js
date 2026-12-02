// Put a full backup (from Options > Download full backup, or npm run backup) back into the database.
//   npm run restore -- path/to/backup.json             only into an empty database
//   npm run restore -- path/to/backup.json --replace   replaces everything in the database
// Before replacing, the current data is saved to backups/nellai-fruits-before-restore-<date-time>.json, so a
// restore can itself be undone. Stop the server first, and start it again afterwards.
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { connectDB, disconnectDB } = require('../config/db');
const { readBackup, restoreBackup, collectionNames } = require('../services/backupService');
const { prepareDatabase } = require('../services/dataService');
const { backupTo, defaultFile } = require('./backup');

(async () => {
  const args = process.argv.slice(2), replace = args.includes('--replace');
  const given = args.find(a => !a.startsWith('--'));
  if (!given) throw new Error('Usage: npm run restore -- path/to/backup.json [--replace]');
  const file = path.resolve(given);
  if (!fs.existsSync(file)) throw new Error('File not found: ' + file);
  const data = readBackup(fs.readFileSync(file, 'utf8'));
  const total = Object.values(data.counts).reduce((a, b) => a + b, 0);
  console.log(`Backup of ${data.database}, taken ${data.createdAt}: ${total} records`);

  await connectDB();
  const db = mongoose.connection.db;
  let existing = 0;
  for (const name of await collectionNames()) existing += await db.collection(name).countDocuments();
  if (existing && !replace)
    throw new Error(`Database ${db.databaseName} already has ${existing} records. Run again with --replace to replace all of them with the backup.`);
  if (existing) {
    const saved = await backupTo(defaultFile('before-restore'));
    console.log(`Current data saved first (${Object.values(saved).reduce((a, b) => a + b, 0)} records) to backups/`);
  }

  await restoreBackup(data);
  const log = console.log; console.log = () => {};
  try { await prepareDatabase(); } finally { console.log = log; } // rebuild indexes, run any upgrades the backup predates
  for (const [name, n] of Object.entries(data.counts)) if (n) console.log(`  ${name}: ${n}`);
  console.log(`Restored into ${db.databaseName}. Start the server again; everyone signs in with the passwords they had when the backup was taken.`);
})()
  .catch(e => { console.error('Restore failed: ' + e.message); process.exitCode = 1; })
  .finally(() => disconnectDB());
