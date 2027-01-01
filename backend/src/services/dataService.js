// Loading, importing and resetting data. Controllers use these helpers so they stay short.
const { Setting, Collector, PaymentMode, Block, Scheme, Member, Chit, Payment, DayClose, Role, User, AuditLog, Expense, Migration, Tenant, ChitAuction } = require('../models');
const { fail } = require('../utils/http');
const { startingData } = require('./defaults');
const { ensureTenancy, dropLegacyIndexes, SCOPED } = require('./tenancyMigration');
const { DEFAULT_TENANT_ID, runWithTenant, withoutTenant, currentTenantId } = require('./tenancy');
const { ensureAuthSetup } = require('./authService');
const { FIELD_COLLECTOR_ROLE_ID, DEFAULT_ROLES } = require('../config/permissions');

const PUBLIC = '-_id -createdAt -updatedAt -tenantId'; // fields never sent to the browser
const ALL_MODELS = [Setting, Collector, PaymentMode, Block, Scheme, Member, Chit, Payment, DayClose];

async function getSettings() {
  const s = await Setting.findOne().select(PUBLIC).lean();
  if (!s) fail('Settings are missing. Restart the server to set up the database.', 500);
  const { deletePwHash, companyTan, companyPan, ...rest } = s; // the hash stays on the server; the screens only learn whether a delete password is set. The company TAN and PAN go only to the TDS register
  return { ...rest, deletePassword: !!deletePwHash };
}
// Names in a master list: the active ones by default, the archived ones with archived = true.
const names = async (M, archived) => (await M.find({ archived: archived ? true : { $ne: true } }).sort({ _id: 1 }).lean()).map(x => x.name);
const collectorNames = archived => names(Collector, archived);
const modeNames = archived => names(PaymentMode, archived);
// True when `name` is an active (not archived) entry of the list.
const isActive = (M, name) => M.exists({ name: String(name || ''), archived: { $ne: true } });

// Find one record by its string id, or answer 404 with a friendly name.
async function findOr404(Model, id, label) {
  const doc = await Model.findOne({ id: String(id || '') }).select(PUBLIC).lean();
  return doc || fail(label + ' not found', 404);
}

// Replace everything with a plain data object (the shape of the old db.json and of startingData()).
async function importData(data) {
  const paid = {};
  for (const p of data.payments || []) paid[p.chitId] = (paid[p.chitId] || 0) + p.days;
  const keep = (await Setting.findOne().select('deletePwHash').lean()) || {}; // the delete password belongs to this installation
  await Promise.all(ALL_MODELS.map(M => M.deleteMany({})));
  await Setting.create({ _id: Setting.idFor(currentTenantId()), ...data.settings, ...(keep.deletePwHash ? { deletePwHash: keep.deletePwHash } : {}) });
  const ins = (M, docs) => (docs.length ? M.insertMany(docs, { ordered: true }) : null);
  await ins(Collector, (data.collectors || []).map(name => ({ name })));
  await ins(PaymentMode, (data.modes || []).map(name => ({ name })));
  await ins(Block, data.blocks || []);
  await ins(Scheme, data.schemes || []);
  await ins(Member, data.members || []);
  await ins(Chit, (data.chits || []).map(c => ({ ...c, paidDays: paid[c.id] || 0 })));
  await ins(Payment, data.payments || []);
  const dc = [];
  for (const [date, byCollector] of Object.entries(data.dayClose || {}))
    for (const [collector, received] of Object.entries(byCollector)) dc.push({ date, collector, received: !!received });
  await ins(DayClose, dc);
}

// Options > "Clear all data": delete every Thandal member, chit and payment. Masters, settings, users,
// the other businesses and the activity log are kept. Receipt numbers restart at PREFIX-1001.
async function clearData() { // the current organization's only: every query below is limited to it
  await Promise.all([Member, Chit, Payment, DayClose].map(M => M.deleteMany({})));
  await Setting.updateOne({}, { $set: { receiptNo: 1000 } });
}

// Earlier versions started with 40 invented shops (members m0–m39, each with chit c0–c39 and its payments). Once, on upgrade: remove them. Payments on those invented chits go
// with them; a sample shop that has since been given a real chit is kept, with that chit. Real records never have
// these ids (new ids carry a timestamp), so nothing real is touched.
const SAMPLE_MEMBER = /^m([0-9]|[1-3][0-9])$/, SAMPLE_CHIT = /^c([0-9]|[1-3][0-9])$/;
async function removeSampleDataOnce() {
  if (await Migration.exists({ _id: 'remove-sample-data' })) return;
  const chits = (await Chit.find({ id: SAMPLE_CHIT, memberId: SAMPLE_MEMBER }).select('id').lean()).map(c => c.id);
  const payments = chits.length ? (await Payment.deleteMany({ chitId: { $in: chits } })).deletedCount : 0;
  if (chits.length) await Chit.deleteMany({ id: { $in: chits } });
  const members = (await Member.find({ id: SAMPLE_MEMBER }).select('id').lean()).map(m => m.id);
  const kept = new Set((await Chit.find({ memberId: { $in: members } }).select('memberId').lean()).map(c => c.memberId));
  const gone = members.filter(id => !kept.has(id));
  if (gone.length) await Member.deleteMany({ id: { $in: gone } });
  // (Earlier versions could also load made-up outside chits; the Outside investment business and its records are now removed whole.)
  await Migration.create({ _id: 'remove-sample-data' });
  if (chits.length || gone.length)
    console.log(`Removed sample data: ${gone.length} shops, ${chits.length} chits, ${payments} payments` +
      (kept.size ? `; kept ${kept.size} sample shop(s) that have real chits` : ''));
}

// Screens read each chit's stored running total of days paid instead of adding up every payment on each load.
// Once, on upgrade: set every total from the payments themselves (void receipts left out), so a total written by an
// older version, or never written, cannot show a wrong balance.
async function recountPaidDaysOnce() {
  if (await Migration.exists({ _id: 'recount-paid-days' })) return;
  const sums = await Payment.aggregate([{ $match: { voided: { $ne: true } } }, { $group: { _id: '$chitId', days: { $sum: '$days' } } }]);
  const paid = Object.fromEntries(sums.map(x => [x._id, x.days]));
  const fixes = (await Chit.find().select('id paidDays').lean()).filter(c => (c.paidDays || 0) !== (paid[c.id] || 0))
    .map(c => ({ updateOne: { filter: { id: c.id }, update: { $set: { paidDays: paid[c.id] || 0 } } } }));
  if (fixes.length) await Chit.bulkWrite(fixes);
  await Migration.create({ _id: 'recount-paid-days' });
  if (fixes.length) console.log(`Recounted days paid on ${fixes.length} chit${fixes.length === 1 ? '' : 's'} from their payments`);
}

// The old "Auction chit" business was removed (the "Chit" menu replaced it). Once, on upgrade: delete its records, in every organization, by
// dropping its collections. The activity log keeps its history of who did what.
const AUCTION_CHIT_COLLECTIONS = ['auctionclients', 'auctiongroups', 'auctionpayments', 'auctionpaid', 'groupconfigchanges', 'contributionitems', 'contributionpayments',
  'paymentallocations', 'contributionadjustments', 'advanceentries', 'grouptransfers', 'advancebalances', 'auctionevents', 'auctionresults', 'auctionpayouts',
  'fundentries', 'memberexits', 'exitrefunds', 'companytakeovers', 'takeoverpayments'];
async function removeAuctionChitOnce() {
  if (await Migration.exists({ _id: 'remove-auction-chit' })) return;
  const db = Setting.db.db, there = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name));
  const gone = [];
  for (const name of AUCTION_CHIT_COLLECTIONS) if (there.has(name)) { await db.dropCollection(name); gone.push(name); }
  await Migration.create({ _id: 'remove-auction-chit' });
  if (gone.length) console.log(`Removed the old Auction chit data: ${gone.join(', ')}`);
}

// The Interest ledger (loans to clients), Investors (money from investors and the interest paid to them) and Outside investment
// (the owner's own outside chits, called chitledger inside) businesses were removed. Once, on upgrade: delete their records, in every
// organization, by dropping their collections. The activity log keeps its history of who did what.
const INTEREST_INVESTORS_OUTSIDE_COLLECTIONS = ['interestloans', 'interestpaid', 'interestdays', 'investors', 'investments',
  'chitledgers', 'chitledgerplans', 'chitledgertypes'];
async function removeInterestInvestorsOutsideOnce() {
  if (await Migration.exists({ _id: 'remove-interest-investors-outside' })) return;
  const db = Setting.db.db, there = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name));
  const gone = [];
  for (const name of INTEREST_INVESTORS_OUTSIDE_COLLECTIONS) if (there.has(name)) { await db.dropCollection(name); gone.push(name); }
  await Migration.create({ _id: 'remove-interest-investors-outside' });
  if (gone.length) console.log(`Removed the Interest ledger, Investors and Outside investment data: ${gone.join(', ')}`);
}

// Start-up: build indexes, bring an older database into the tenant model, then set up the first organization's settings, roles and
// administrator. The order matters: records from before tenants must belong to tenant-1 BEFORE anything looks for them there.
// Chit company auctions: a company member may win any number of auctions, so the one-win-per-group index now covers sole wins only. Every start (it is safe to repeat):
// the older index on (tenantId, groupId, winnerId) is dropped, auctions saved before are marked as sole wins, and the new index is built.
async function companyWinsOnce() {
  const c = ChitAuction.collection;
  try { await c.dropIndex('tenantId_1_groupId_1_winnerId_1'); } catch (e) { if (!['IndexNotFound', 'NamespaceNotFound'].includes(e.codeName)) throw e; }
  await c.updateMany({ soleWin: { $exists: false } }, { $set: { soleWin: true, companyWin: false } });
  await ChitAuction.createIndexes();
}

// The Vegetables business was removed from the app. Once, on upgrade, in every organization: its roles go, and every other role, Field Collector and
// home-access setting loses only its Vegetables part. Nobody's login is deleted: a person whose only role was a Vegetables one keeps the login with
// 'No role' (it opens nothing) until the Super Admin gives another role on Users. The Vegetables records (veg… collections) are NOT deleted: they stay in
// the database and in the full backup. What was taken away is kept in the 'removedvegetables' collection, so it can be put back by hand.
const VEG_ROLE_IDS = ['vegadmin', 'veghead', 'vegmanager', 'vegpurchaser', 'vegsales', 'vegcounter', 'vegdesk', 'vegcollector'];
async function removeVegetablesOnce() {
  if (await Migration.exists({ _id: 'remove-vegetables' })) return;
  const roles = Role.collection, users = User.collection, at = new Date();   // through the driver: every organization, and values the schemas no longer allow
  const isVeg = /^veg/, vegArea = /^(veg\.|page:\/veg)/;
  // A role the owner made for Vegetables alone goes as well; one with other permissions too keeps those.
  const touched = await roles.find({ system: { $ne: true }, $or: [{ id: { $in: VEG_ROLE_IDS } }, { permissions: isVeg }] }).toArray();
  const gone = touched.filter(r => VEG_ROLE_IDS.includes(r.id) || (r.id !== FIELD_COLLECTOR_ROLE_ID && r.permissions.every(k => isVeg.test(k))));
  const people = await users.find({ $or: [...gone.map(r => ({ tenantId: r.tenantId, roleId: r.id })), { collectFor: 'veg' }, { 'access.homeAreas': vegArea }] })
    .project({ id: 1, tenantId: 1, username: 1, roleId: 1, collectFor: 1, 'access.homeAreas': 1 }).toArray();
  if (touched.length || people.length) await Setting.db.db.collection('removedvegetables').insertOne({ at, roles: touched, users: people });
  if (gone.length) await roles.deleteMany({ _id: { $in: gone.map(r => r._id) } });
  await roles.updateMany({ permissions: isVeg }, { $pull: { permissions: isVeg } });
  await roles.updateMany({ id: FIELD_COLLECTOR_ROLE_ID, description: /Chit, Finance, Vegetables/ }, { $set: { description: DEFAULT_ROLES.find(r => r.id === FIELD_COLLECTOR_ROLE_ID).description } });
  await users.updateMany({ collectFor: 'veg' }, { $pull: { collectFor: 'veg' } });
  await users.updateMany({ 'access.homeAreas': vegArea }, { $pull: { 'access.homeAreas': vegArea } });
  await Migration.create({ _id: 'remove-vegetables' });
  const left = people.filter(u => gone.some(r => r.tenantId === u.tenantId && r.id === u.roleId)).map(u => u.username);
  if (gone.length) console.log(`Removed the Vegetables roles: ${gone.map(r => r.name).join(', ')}` + (left.length ? `. Logins now without a role: ${left.join(', ')}` : ''));
}

async function prepareDatabase() {
  await Promise.all([...new Set([...ALL_MODELS, ...SCOPED, Tenant, User, Migration])].map(M => M.init()));
  await dropLegacyIndexes();
  await ensureTenancy();   // the first organization, and every existing user and record belongs to it
  await companyWinsOnce();
  await require('./dateFormat').fixDates();   // dates put into the database another way (DD-MM-YYYY), so every report finds them
  await runWithTenant(DEFAULT_TENANT_ID, async () => {
    if (!(await Setting.exists({}))) {
      console.log('Empty database: setting up business settings and masters');
      await importData(startingData());
    }
    await ensureAuthSetup(); // default roles, and the first admin on a database with no users
  });
  const first = await Setting.collection.findOne({ tenantId: DEFAULT_TENANT_ID }, { projection: { business: 1 } });
  if (first && first.business) await Tenant.updateOne({ id: DEFAULT_TENANT_ID, name: 'Main organization' }, { $set: { name: first.business } }); // named after the business once it exists
  await runWithTenant(DEFAULT_TENANT_ID, removeSampleDataOnce); // the sample data of earlier versions was only ever in the first organization
  await withoutTenant(recountPaidDaysOnce);                     // every chit's total, whichever organization it is in
  await removeAuctionChitOnce();                                // the old Auction chit's records, every organization's
  await removeVegetablesOnce();                                 // the Vegetables roles and permissions, every organization's (its records are kept)
  await removeInterestInvestorsOutsideOnce();                   // the Interest ledger's, Investors' and Outside investment's records, every organization's
  await require('./chitAfterAuction').undoAfterAuctionMovesOnce();
  await require('./chitBulkMove').refileMovesOnce();           // whole Chit payments moved to another month of their group: the payment itself put in that month  // the one-time after-auction move of Chit payments, undone everywhere (it never runs again)
  await require('./chitEarlyBack').undoEarlyBackOnce();         // the one-time 'early payments' fix undone (it moved payments the wrong way for how months are collected); it no longer runs
}

module.exports = { removeVegetablesOnce, VEG_ROLE_IDS, companyWinsOnce, AUCTION_CHIT_COLLECTIONS, INTEREST_INVESTORS_OUTSIDE_COLLECTIONS, PUBLIC, getSettings, collectorNames, modeNames, isActive, findOr404, importData, clearData, prepareDatabase };
