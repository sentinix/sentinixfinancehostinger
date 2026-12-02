// Locked out? Set a new password for an administrator from the server.
//   npm run reset-admin -- <username> <new-password>
// Creates the user if it does not exist, makes it an active Administrator, unlocks it, signs it out everywhere,
// and asks for a fresh password at next sign-in.
const { connectDB, disconnectDB } = require('../config/db');
const { prepareDatabase } = require('../services/dataService');
const { hashPassword, validatePassword } = require('../services/authService');
const { ADMIN_ROLE_ID } = require('../config/permissions');
const { User } = require('../models');

(async () => {
  const [username, password] = process.argv.slice(2);
  if (!username || !password) throw new Error('Usage: npm run reset-admin -- <username> <new-password>');
  const u = username.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(u)) throw new Error('Username: 3 to 32 letters, numbers, dots, dashes or underscores');
  const pw = validatePassword(password, u);
  await connectDB();
  await prepareDatabase();
  const passwordHash = await hashPassword(pw);
  const existing = await User.findOne({ username: u });
  if (existing) {
    await User.updateOne({ username: u }, { $set: { passwordHash, roleId: ADMIN_ROLE_ID, active: true, mustChangePassword: true, failedLogins: 0, lockUntil: null }, $inc: { tokenVersion: 1 } });
    console.log(`Password reset for "${u}". It is now an active Administrator.`);
  } else {
    await User.create({ name: 'Administrator', username: u, passwordHash, roleId: ADMIN_ROLE_ID, mustChangePassword: true });
    console.log(`Administrator "${u}" created.`);
  }
})()
  .catch(e => { console.error('Failed: ' + e.message); process.exitCode = 1; })
  .finally(() => disconnectDB());
