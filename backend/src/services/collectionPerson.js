// The Collection Person of a receipt or a "not paid" remark: who took the money (or went and got none), which is often not the login that enters it.
//   collectedBy   the name, as printed on the receipt;
//   collectedKey  whose cash it is in the Agent cash handover: the login's username when the name is a person with a login, otherwise 'name:' + the name.
// The login that entered it stays beside it, as before (createdBy / by). A record from before this has neither: its collector is the login that entered it.
const { CollectionAgent, User, Role } = require('../models');
const { permissionsOf } = require('./authService');
const { today } = require('../utils/dates');
const { fail } = require('../utils/http');

const MAX = 80, NAME = 'name:';
const cleanName = v => String(v == null ? '' : v).normalize('NFC').replace(/[<>\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim();
const nameKey = v => cleanName(v).toLowerCase();
const isNameKey = k => String(k || '').startsWith(NAME);

const activeLogins = async (tenantId, pick) => User.find({ tenantId, active: true }).select(pick).lean();
// The one login with this name; none when two people share it (the name alone does not say which).
async function loginNamed(tenantId, key) {
  const same = (await activeLogins(tenantId, 'username name')).filter(u => nameKey(u.name) === key);
  return same.length === 1 ? same[0] : null;
}

// Reads { collectedBy } of a request. Left out, or the login's own name: the login itself. A Field Collector's own login always collects as itself.
async function collectionPerson(req) {
  const me = { collectedBy: req.user.name, collectedKey: req.user.username }, name = cleanName((req.body || {}).collectedBy), key = nameKey(name);
  if (!name || req.user.collectorOnly || key === nameKey(req.user.name)) return me;
  if (name.length < 2) fail('Enter the collection person’s name');
  if (name.length > MAX) fail(`The collection person’s name can be at most ${MAX} letters`);
  const u = await loginNamed(req.user.tenantId, key);
  if (u) return { collectedBy: u.name, collectedKey: u.username };
  const a = await CollectionAgent.findOne({ nameKey: key }).select('name').lean();
  return { collectedBy: a ? a.name : name, collectedKey: NAME + key };
}

// "Save to the Collection Agents list" ticked with a new name: added once the receipt or remark is saved. A name already there is left as it is.
async function rememberPerson(req, who) {
  if (!(req.body || {}).saveCollector || !isNameKey(who.collectedKey)) return;
  try { await CollectionAgent.create({ name: who.collectedBy, nameKey: nameKey(who.collectedBy), createdBy: req.user.username }); }
  catch (e) { if (e.code !== 11000) console.error('Could not save the collection agent: ' + e.message); }   // the money is saved already: never answer it with an error
}

// Logins that may take Chit or Finance money, offered beside the agents.
async function collectingLogins(tenantId) {
  const [users, roles] = await Promise.all([activeLogins(tenantId, 'username name roleId collectFor'), Role.find().lean()]), byId = new Map(roles.map(r => [r.id, r]));
  return users.filter(u => { const r = byId.get(u.roleId); return r && permissionsOf(r, u).some(k => ['auction', 'chitcollect', 'financecollect'].includes(k)); });
}

// The "not paid" part of a request: { note, remindOn }.
function readRemark(b, isDate) {
  const note = cleanName((b || {}).note).slice(0, 300), remindOn = String((b || {}).remindOn || '').trim();
  if (note.length < 2) fail('Write why they did not pay');
  if (remindOn && !isDate(remindOn)) fail('Choose a valid date to ask again');
  if (remindOn && remindOn < today()) fail('The date to ask again cannot be in the past');
  return { note, remindOn };
}

// The remark to show beside a member: their latest, unless they have paid since. Map memberId → remark. payments: the group's entries.
function openRemarks(remarks, payments) {
  const paid = new Map(), out = new Map(), at = x => +new Date(x.createdAt || 0);
  for (const p of payments) if (p.status === 'held' && p.kind === 'payment') paid.set(p.memberId, Math.max(paid.get(p.memberId) || 0, at(p)));
  for (const r of [...remarks].sort((a, b) => at(a) - at(b))) if (at(r) > (paid.get(r.memberId) || 0)) out.set(r.memberId, remarkView(r));
  return out;
}
const remarkView = r => ({ id: r.id, date: r.date, note: r.note, remindOn: r.remindOn || '', collectedBy: r.collectedBy || r.by, groupId: r.groupId || '', month: r.month || 0 });

module.exports = { cleanName, nameKey, isNameKey, loginNamed, collectionPerson, rememberPerson, collectingLogins, readRemark, openRemarks, remarkView };
