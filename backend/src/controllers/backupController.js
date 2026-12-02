// GET /api/backup: the whole database as one file. Needs the 'backup' permission.
const { AuditLog } = require('../models');
const { writeBackup } = require('../services/backupService');
const { today } = require('../utils/dates');
const env = require('../config/env');
const { requireSingleOrganization } = require('../services/tenantGuard');

exports.download = async (req, res) => {
  await requireSingleOrganization('A full backup');
  const stamp = new Intl.DateTimeFormat('en-CA', { timeZone: env.TZ_NAME, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date()).replace(', ', '-').replace(':', '');
  res.set({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Disposition': `attachment; filename="nellai-fruits-backup-${stamp}.json"`,
    'Cache-Control': 'no-store'
  });
  let counts;
  try { counts = await writeBackup(res); } catch (e) {
    console.error('Backup failed: ' + e.message);
    return res.destroy(e); // cut the download short so a broken file is never mistaken for a backup
  }
  res.end();
  // Reads are not in the activity log, but a backup is: it carries everything, and "Clear all data" checks for it.
  await AuditLog.create({ date: today(), by: req.user.username, userId: req.user.id, action: 'backup_downloaded', entityType: 'backup', method: 'GET', route: '/backup', path: req.originalUrl, body: {}, note: { counts } })
    .catch(e => console.error('Could not write the activity log: ' + e.message));
};
