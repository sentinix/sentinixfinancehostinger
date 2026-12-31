// Brings an existing database into the tenant model, safely and any number of times:
//   1. the first organization (tenant-1) exists, named after the business;
//   2. every user and every record in a tenant-scoped collection that has no tenantId yet belongs to it.
// It writes through the collection driver, which the tenant plugin does not intercept, so it can see records that have no tenant yet.
'use strict';
const M_ = require('../models');
const { Tenant, User, Role, Setting, AuditLog, Expense } = M_;
const { DEFAULT_TENANT_ID } = require('./tenancy');

// Every model that uses tenantPlugin. Add a model here when it joins.
const SCOPED = [
  Role, Setting, AuditLog, Expense,
  // Thandal daily collection and its masters
  M_.Collector, M_.PaymentMode, M_.Block, M_.Scheme, M_.Member, M_.Chit, M_.Payment, M_.DayClose,
  // Finance
  M_.FinClient, M_.FinLoan, M_.FinAccrual, M_.FinAdjustment, M_.FinPayment, M_.FinExpense, M_.FinFollowUp,
  // Investor Borrowings
  M_.InvestorBorrowing, M_.InvestorPayment,
  // Vegetables
  M_.VegParty, M_.VegLot, M_.VegSale, M_.VegPayment, M_.VegItem, M_.VegTransport, M_.VegArrival, M_.VegPatti, M_.VegBatch, M_.VegMove, M_.VegTrayMove,
  M_.VegDistribution, M_.VegInvoice, M_.VegReturn, M_.VegWastage, M_.VegDayClose, M_.VegRate, M_.VegExpense
];

// These were unique across the whole database; now they are unique within an organization (the schemas declare the new indexes).
// The old ones would stop a second organization having an 'admin' role, a block called 'Fruit', receipt NF-1001, and so on.
const LEGACY_INDEXES = [
  [Role, ['id_1', 'name_1']], [M_.Collector, ['name_1']], [M_.PaymentMode, ['name_1']], [M_.Block, ['id_1', 'name_1']],
  [M_.Scheme, ['id_1']], [M_.Payment, ['receiptNo_1']], [M_.DayClose, ['date_1_collector_1']]
];
async function dropLegacyIndexes() {
  for (const [M, names] of LEGACY_INDEXES) for (const name of names) {
    try { await M.collection.dropIndex(name); } catch (e) { if (!['IndexNotFound', 'NamespaceNotFound'].includes(e.codeName)) throw e; }
  }
}

async function ensureTenancy() {
  if (!(await Tenant.exists({ id: DEFAULT_TENANT_ID }))) {
    const s = await Setting.collection.findOne({ _id: 'main' }, { projection: { business: 1 } }); // through the driver: it may not have a tenant yet
    await Tenant.create({ id: DEFAULT_TENANT_ID, name: (s && s.business) || 'Main organization' });
  }
  const missing = { tenantId: { $exists: false } }, set = { $set: { tenantId: DEFAULT_TENANT_ID } };
  const counts = { users: (await User.collection.updateMany(missing, set)).modifiedCount };
  for (const M of SCOPED) counts[M.modelName] = (await M.collection.updateMany(missing, set)).modifiedCount;
  const moved = Object.values(counts).reduce((t, n) => t + n, 0);
  if (moved) console.log(`Tenancy: ${moved} existing record(s) assigned to ${DEFAULT_TENANT_ID}`);
  return counts;
}

module.exports = { ensureTenancy, dropLegacyIndexes, SCOPED };
