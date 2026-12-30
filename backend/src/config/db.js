const mongoose = require('mongoose');
const env = require('./env');

mongoose.set('strictQuery', true);

const safeUri = uri => uri.replace(/\/\/[^@/]*@/, '//***@'); // never print the password

async function connectDB() {
  // A link to the database that was dropped without a word (a firewall forgets quiet ones) never answers: quiet links are closed after a minute, and one that stays silent for
  // 30 seconds is given up, so the driver asks again on a new link instead of leaving a screen on "Loading…".
  const opts = { serverSelectionTimeoutMS: 15000, maxIdleTimeMS: 60000, socketTimeoutMS: 30000, autoIndex: true };
  if (env.MONGODB_DB) opts.dbName = env.MONGODB_DB;
  else if (!/^mongodb(\+srv)?:\/\/[^/]+\/[^/?]+/.test(env.MONGODB_URI)) opts.dbName = 'nellai_fruits';
  await mongoose.connect(env.MONGODB_URI, opts);
  const { host, name } = mongoose.connection;
  console.log(`MongoDB connected: ${host} / ${name}`);
  return mongoose.connection;
}

async function disconnectDB() { await mongoose.disconnect(); }

module.exports = { connectDB, disconnectDB, safeUri };
