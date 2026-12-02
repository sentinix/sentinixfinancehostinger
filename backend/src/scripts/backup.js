// Full backup from the server, for a scheduled job or before maintenance (the Options screen does the same in the browser).
//   npm run backup                      writes backups/nellai-fruits-backup-<date-time>.json
//   npm run backup -- path/to/file.json writes there
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { connectDB, disconnectDB } = require('../config/db');
const { writeBackup } = require('../services/backupService');

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
const defaultFile = name => path.join(__dirname, '..', '..', 'backups', `nellai-fruits-${name}-${stamp()}.json`);

async function backupTo(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.part', out = fs.createWriteStream(tmp, { mode: 0o600 });
  const counts = await writeBackup(out);
  await new Promise((resolve, reject) => { out.on('error', reject); out.end(resolve); });
  fs.renameSync(tmp, file); // only a complete file gets the real name
  return counts;
}

if (require.main === module) {
  (async () => {
    const file = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || defaultFile('backup'));
    await connectDB();
    const counts = await backupTo(file);
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    console.log(`Backed up ${total} records from ${mongoose.connection.name} to ${file}`);
  })()
    .catch(e => { console.error('Backup failed: ' + e.message); process.exitCode = 1; })
    .finally(() => disconnectDB());
}

module.exports = { backupTo, defaultFile };
