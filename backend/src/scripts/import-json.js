// One-time move from the old JSON version (backend/data/db.json) into MongoDB.
//   npm run import-json                      reads backend/data/db.json
//   npm run import-json -- path/to/db.json   reads another file
//   add --force to replace a database that already has real members
const fs = require('fs');
const path = require('path');
const { connectDB, disconnectDB } = require('../config/db');
const { importData, prepareDatabase } = require('../services/dataService');
const { Member } = require('../models');

(async () => {
  const args = process.argv.slice(2), force = args.includes('--force');
  const file = path.resolve(args.find(a => !a.startsWith('--')) || path.join(__dirname, '..', '..', 'data', 'db.json'));
  if (!fs.existsSync(file)) throw new Error('File not found: ' + file);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const k of ['settings', 'collectors', 'modes', 'blocks', 'schemes', 'members', 'chits', 'payments'])
    if (!data[k]) throw new Error(`${file} does not look like a Nellai Fruits db.json (missing "${k}")`);

  await connectDB();
  await prepareDatabase();
  const { runWithTenant, DEFAULT_TENANT_ID } = require('../services/tenancy'); // an old db.json belongs to the first organization
  const count = await runWithTenant(DEFAULT_TENANT_ID, () => Member.countDocuments());
  if (count && !force) throw new Error(`The database already has ${count} members. Run again with --force to replace them.`);

  await runWithTenant(DEFAULT_TENANT_ID, () => importData(data));
  console.log(`Imported ${data.members.length} members, ${data.chits.length} chits, ${data.payments.length} payments. ` +
    `Next receipt: ${data.settings.prefix}-${data.settings.receiptNo + 1}`);
})()
  .catch(e => { console.error('Import failed: ' + e.message); process.exitCode = 1; })
  .finally(() => disconnectDB());
