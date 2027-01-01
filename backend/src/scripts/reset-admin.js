// Locked out? Set a new password for an administrator from the server.
//   npm run reset-admin -- <username, email or phone> <new-password>
// Also turns off the authenticator app, for an Owner who lost the phone and the recovery codes.
// Creates the user if it does not exist, makes it an active Administrator, unlocks it, signs it out everywhere,
// and asks for a fresh password at next sign-in.
const { connectDB, disconnectDB } = require('../config/db');
const { prepareDatabase } = require('../services/dataService');
const { hashPassword, validatePassword } = require('../services/authService');
const { ADMIN_ROLE_ID } = require('../config/permissions');
const { findLogin } = require('../services/loginId');
const { User } = require('../models');

(async () => {
  const [username, password] = process.argv.slice(2);
  if (!username || !password) throw new Error('Usage: npm run reset-admin -- <username> <new-password>');
  const u = username.trim().toLowerCase();
  await connectDB();
  await prepareDatabase();
  const existing = await findLogin(u, '');   // by username, email or phone
  if (!existing && !/^[a-z0-9._-]{3,32}$/.test(u)) throw new Error('Username: 3 to 32 letters, numbers, dots, dashes or underscores');
  const pw = validatePassword(password, u);
  const passwordHash = await hashPassword(pw);
  if (existing) {
    await User.updateOne({ id: existing.id }, { $set: { passwordHash, roleId: ADMIN_ROLE_ID, active: true, mustChangePassword: true, failedLogins: 0, lockUntil: null, twoFactorEnabled: false, twoFactorSecret: '', twoFactorStep: 0, backupCodes: [] }, $inc: { tokenVersion: 1 } });
    console.log(`Password reset for "${u}". It is now an active Owner, and its authenticator app is off.`);
  } else {
    await User.create({ name: 'Administrator', username: u, passwordHash, roleId: ADMIN_ROLE_ID, mustChangePassword: true });
    console.log(`Owner "${u}" created.`);
  }
})()
  .catch(e => { console.error('Failed: ' + e.message); process.exitCode = 1; })
  .finally(() => disconnectDB());
