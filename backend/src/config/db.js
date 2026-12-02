const mongoose = require('mongoose');
const env = require('./env');

mongoose.set('strictQuery', true);

const safeUri = uri => uri.replace(/\/\/[^@/]*@/, '//***@'); // never print the password

async function connectDB() {
  const opts = { serverSelectionTimeoutMS: 15000, autoIndex: true };
  if (env.MONGODB_DB) opts.dbName = env.MONGODB_DB;
  else if (!/^mongodb(\+srv)?:\/\/[^/]+\/[^/?]+/.test(env.MONGODB_URI)) opts.dbName = 'nellai_fruits';
  await mongoose.connect(env.MONGODB_URI, opts);
  const { host, name } = mongoose.connection;
  console.log(`MongoDB connected: ${host} / ${name}`);
  return mongoose.connection;
}

async function disconnectDB() { await mongoose.disconnect(); }

module.exports = { connectDB, disconnectDB, safeUri };
