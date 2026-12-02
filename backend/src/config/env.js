// All settings come from environment variables (backend/.env in development).
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });

const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: Number(process.env.PORT) || 4000,
  MONGODB_URI: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/nellai_fruits',
  // Database name: MONGODB_DB if set, otherwise the name inside MONGODB_URI (…/nellaifruits?…), otherwise nellai_fruits.
  MONGODB_DB: process.env.MONGODB_DB || '',
  // Comma-separated list of allowed frontend origins, e.g. https://nellai.vercel.app. Empty = allow any origin.
  CORS_ORIGIN: (process.env.CORS_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean),
  // How many proxies sit in front of this server (Render, DigitalOcean, Nginx = 1). Used for sign-in limits.
  TRUST_PROXY: (v => v === undefined || v === '' ? 1 : /^\d+$/.test(v) ? Number(v) : v === 'true' ? true : v === 'false' ? false : v)(process.env.TRUST_PROXY),
  TZ_NAME: process.env.TZ_NAME || 'Asia/Kolkata',

  // Sign-in tokens. JWT_SECRET must be a long random string in production (see .env.example).
  JWT_SECRET: process.env.JWT_SECRET || process.env.JWT_ACCESS_SECRET || '',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '12h',
  // First administrator, created only when the database has no users yet.
  ADMIN_NAME: process.env.ADMIN_NAME || 'Administrator',
  ADMIN_USERNAME: (process.env.ADMIN_USERNAME || 'admin').toLowerCase(),
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || ''
};

if (!env.JWT_SECRET) {
  if (env.NODE_ENV === 'production') throw new Error('JWT_SECRET is not set. Add a long random value to backend/.env');
  env.JWT_SECRET = require('crypto').randomBytes(48).toString('hex');
  console.warn('JWT_SECRET is not set: using a temporary one, so everyone is signed out when the server restarts.');
}

module.exports = env;
