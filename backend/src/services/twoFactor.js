// Authenticator app codes (TOTP: Google Authenticator, Microsoft Authenticator, Authy…) and the single-use recovery codes.
'use strict';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const QRCode = require('qrcode');
const { authenticator } = require('otplib');

const ISSUER = 'Nellai Fruits Finance', STEP = 30, CODES = 8;
authenticator.options = { window: 1, step: STEP };   // one step early or late: a phone clock up to 30 seconds off still works

const newSecret = () => authenticator.generateSecret(20);
const qrImage = (account, secret) => QRCode.toDataURL(authenticator.keyuri(account, ISSUER, secret), { margin: 1, width: 240 });
const digits = v => String(v == null ? '' : v).replace(/\s/g, '');

// The time step a 6-digit code belongs to, or 0 when it is wrong. The caller keeps the step, so the same code is never taken twice.
function stepOf(code, secret) {
  const c = digits(code);
  if (!/^\d{6}$/.test(c) || !secret) return 0;
  const now = Math.floor(Date.now() / 1000 / STEP), delta = authenticator.checkDelta(c, secret);
  return delta == null ? 0 : now + delta;
}

// Recovery codes: 8 of 50 random bits each, e.g. K7QM2-XW9TB, shown once and kept only as hashes.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const plain = v => String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '');
async function newBackupCodes() {
  const codes = Array.from({ length: CODES }, () => { const s = Array.from(crypto.randomBytes(10), b => LETTERS[b % 32]).join(''); return s.slice(0, 5) + '-' + s.slice(5); });
  return { codes, hashes: await Promise.all(codes.map(c => bcrypt.hash(plain(c), 8))) };
}
// The stored hash a recovery code matches, or ''.
async function matchBackup(code, hashes) {
  const c = plain(code);
  if (c.length !== 10) return '';
  for (const h of hashes || []) if (await bcrypt.compare(c, h)) return h;
  return '';
}

// Wrong codes in a row, per person: 10 in 15 minutes, then a wait. Someone here has already given the right password.
const MAX = 10, WINDOW = 15 * 60e3, wrong = new Map();
const entry = id => { const e = wrong.get(id); if (e && Date.now() - e.at > WINDOW) { wrong.delete(id); return null; } return e || null; };
const blocked = id => { const e = entry(id); return !!e && e.n >= MAX; };
const failed = id => { const e = entry(id); if (e) e.n++; else wrong.set(id, { n: 1, at: Date.now() }); };
const passed = id => wrong.delete(id);

module.exports = { ISSUER, newSecret, qrImage, stepOf, newBackupCodes, matchBackup, blocked, failed, passed };
