// What a person signs in with: their username, or the email or phone number kept as User.identifier. The username never changes: every record names it.
'use strict';
const { User } = require('../models');
const { normalizePhone } = require('./phone');
const { fail } = require('../utils/http');

const USERNAME = /^[a-z0-9._-]{3,32}$/, EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;
const phoneOf = s => (/^[+\d][\d\s()-]{8,}$/.test(s) ? normalizePhone(s) : '');

// The one way each is written down: letters small, a phone number as its 10 digits.
function readLoginId(v) {
  const s = String(v == null ? '' : v).trim().toLowerCase(), phone = phoneOf(s);
  if (/^\d{10}$/.test(phone)) return phone;
  if (s.length <= 120 && EMAIL.test(s)) return s;
  if (USERNAME.test(s)) return s;
  return fail('Sign-in ID: an email, a 10-digit phone number, or a username of 3 to 32 letters, numbers, dots, dashes or underscores');
}
const isTaken = async (loginId, exceptId = '') => !!(await User.exists({ id: { $ne: exceptId }, $or: [{ username: loginId }, { identifier: loginId }] }));
// The username of a new person, which every record names them by: the sign-in ID itself, or for an email or a phone number one made from their name (or the email).
async function usernameFor(loginId, name = '') {
  if (USERNAME.test(loginId) && !/^\d{10}$/.test(loginId)) return loginId;
  const base = (String(name).trim().toLowerCase().split(/\s+/)[0].replace(/[^a-z0-9._-]/g, '') || loginId.split('@')[0].replace(/[^a-z0-9._-]/g, '') || 'user').slice(0, 26).padEnd(3, '0');
  for (let n = 1; ; n++) { const u = n === 1 ? base : base + n; if (!(await isTaken(u))) return u; }
}
// The person behind what was typed at sign-in. The username is tried first, as always.
async function findLogin(typed, pick) {
  const s = typed.toLowerCase(), ids = [...new Set([s, phoneOf(s)].filter(Boolean))], find = q => User.findOne(q).select(pick).lean();
  return (await find({ username: { $in: ids } })) || find({ identifier: { $in: ids } });
}
module.exports = { readLoginId, isTaken, usernameFor, findLogin };
