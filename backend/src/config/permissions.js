// Every permission a role can hold. The frontend shows these as checkboxes on the Roles screen,
// and each API route names the permission it needs (see routes/index.js).
const PERMISSIONS = [
  { key: 'collect', label: 'Collect payments', hint: 'Take daily payments and void receipts they entered today' },
  { key: 'void', label: 'Void any receipt', hint: 'Void a receipt from any day or any user, even after day close. Always needs a reason' },
  { key: 'allshops', label: 'See all shops', hint: 'Every shop, balance and phone number. Without it, a user sees only the blocks of their linked collector' },
  { key: 'members', label: 'Members and chits', hint: 'Add members and start new chits' },
  { key: 'handover', label: 'Handover', hint: 'Hand over chit amounts and close finished chits' },
  { key: 'dayclose', label: 'Day close', hint: 'Tally collectors and mark cash received' },
  { key: 'auction', label: 'Chit', hint: 'See and edit Chit groups, members, auctions, collections, payouts and reports' },
  { key: 'auctionread', label: 'Chit: view only', hint: 'See Chit groups, members, auctions, collections and reports, but change nothing' },
  { key: 'auctioncollect', label: 'Chit: view (collection staff)', hint: 'See Chit groups, collections and receipts. Recording needs the Chit permission' },
  { key: 'chitcollect', label: 'Chit: record collections', hint: 'Record Chit payments from members and print receipts (collectors). Correcting or reversing them needs the Chit permission' },
  { key: 'auctionpayout', label: 'Chit: view (payouts staff)', hint: 'See Chit groups, payouts and reports. Recording needs the Chit permission' },
  { key: 'cashview', label: 'Cash: view actual cash in hand', hint: 'See Actual cash in hand, the daily cash transactions, the monthly summary and the reconciliation history' },
  { key: 'cashentry', label: 'Cash: enter cash transactions', hint: 'Enter cash received, cash paid, cash expenses and cash taken to or brought from the bank' },
  { key: 'cashcount', label: 'Cash: count and reconcile', hint: 'Enter the physical cash counted at the end of the day, and say how a record with no payment mode was paid' },
  { key: 'cashapprove', label: 'Cash: approve', hint: 'Enter the first opening cash, approve cash entries and each day\'s count with its surplus or shortage' },
  { key: 'cashcorrect', label: 'Cash: correct', hint: 'Correct or reverse a cash entry and reopen an approved day. Always needs a reason; what it was before is kept' },
  { key: 'finance', label: 'Finance: clients and transactions', hint: 'Add and edit Finance clients, prepare finance transactions (drafts), follow-ups and finance expenses' },
  { key: 'financeview', label: 'Finance: view only', hint: 'See Finance clients, transactions, collections, dues, ledgers and the dashboard, but change nothing' },
  { key: 'financecollect', label: 'Finance: record payments', hint: 'Record payments received from clients and print receipts' },
  { key: 'financeapprove', label: 'Finance: approve', hint: 'Give the money (approve disbursements), change interest terms, waivers and charges, close transactions, refund advances, merge duplicate clients' },
  { key: 'financereverse', label: 'Finance: reverse', hint: 'Reverse a payment or an adjustment entered wrongly. Always needs a reason' },
  { key: 'financereports', label: 'Finance: reports and exports', hint: 'Finance reports, Excel/CSV and PDF downloads' },
  { key: 'financesettings', label: 'Finance: settings', hint: 'Finance defaults for new transactions (rates, grace days, numbering). Does not touch the other businesses' },
  { key: 'invborrow', label: 'Investor Borrowings: all operations', hint: 'Record money borrowed from investors, pay their interest (with TDS), return principal, and reverse a wrong entry with a reason' },
  { key: 'invborrowview', label: 'Investor Borrowings: view only', hint: 'See the investors, what is owed to each and what was paid, but change nothing' },
  { key: 'property', label: 'Property: all operations', hint: 'Properties, renters, agreements (daily or monthly rent and maintenance), rent and deposit collection, move-out settlement, repair expenses and reports' },
  { key: 'propertyview', label: 'Property: view only', hint: 'See properties, renters, agreements, what is pending and the reports, but change nothing' },
  { key: 'expenses', label: 'Expenses', hint: 'Record what the business spends (rent, salaries, electricity…) and see it in reports' },
  { key: 'varavu', label: 'Varavu & Outward: enter today\'s money', hint: 'Type money in and out of today under its ledger head (never a partner or investor head). Someone who approves cash approves it' },
  { key: 'plview', label: 'Profit & Loss', hint: 'See the profit and loss of Chit and Finance, commission, interest earned and the company fund' },
  { key: 'tds', label: 'TDS', hint: 'See the TDS register. Changing it also needs the Chit or Finance permission' },
  { key: 'interestref', label: 'Internal Interest Ref. (1.5%)', hint: 'See the internal late interest reference report' },
  { key: 'partners', label: 'Partner Accounts', hint: 'See and enter the partner accounts (EX-ANNA, EX-ANNI…) by name. Without it, whoever sees the cash sees only the amounts' },
  { key: 'correct', label: 'Correct auctions and payouts', hint: 'Correct or reverse auctions, payouts and other dated Chit entries of today; an earlier day needs the Owner\'s approval' },
  { key: 'schemes', label: 'Schemes', hint: 'Create, edit and delete schemes' },
  { key: 'masters', label: 'Masters', hint: 'Blocks, collectors and payment modes' },
  { key: 'settings', label: 'Business settings', hint: 'Business name, late fee, receipt prefix' },
  { key: 'backup', label: 'Full backup', hint: 'Download a backup of everything: every business, users and the activity log' },
  { key: 'data', label: 'Clear data', hint: 'Delete every Thandal member, chit and payment. Needs a full backup taken first' },
  { key: 'users', label: 'Users', hint: 'Add users, reset passwords, disable accounts' },
  { key: 'roles', label: 'Roles', hint: 'Create roles and choose their permissions' },
  { key: 'reports', label: 'Reports', hint: 'Date-range reports and CSV downloads, for each business the user can already see' },
  { key: 'audit', label: 'Activity log', hint: 'See who changed what, and when' }
];
const KEYS = PERMISSIONS.map(p => p.key);
// The businesses, each seen only through its own permissions. Common permissions (users, roles, activity log) work inside what the user already
// holds, so the Finance & Chit Admin manages only the staff whose permissions they hold.
const BUSINESS_KEYS = {
  finance: ['finance', 'financeview', 'financecollect', 'financeapprove', 'financereverse', 'financereports', 'financesettings'],
  chit: ['auction', 'auctionread', 'auctioncollect', 'auctionpayout', 'chitcollect', 'cashview', 'cashentry', 'cashcount', 'cashapprove', 'cashcorrect'],
  property: ['property', 'propertyview'],
  investors: ['invborrow', 'invborrowview']   // money borrowed from outside investors: its own menu, never part of Finance
};
const ADMIN_ROLE_ID = 'admin';
// Field collectors: a separate login that only takes payments and sees dues, for the businesses chosen on the user (User.collectFor). Their permissions come
// from that choice, not from the role, and they reach nothing but the collection screens (middleware/collectorGate.js).
const FIELD_COLLECTOR_ROLE_ID = 'fieldcollector';
const COLLECT_FOR = { chit: 'chitcollect', finance: 'financecollect' };

// The three main roles. Each is fixed: its name and permissions are these on every start, whatever was saved before (services/authService.js mainRoles).
// landing: the screen that opens after sign-in. Every other role (older ones and those made on the Roles screen) opens Today.
const MANAGER_ROLE_ID = 'manager', CASHIER_ROLE_ID = 'cashier';
const MAIN_ROLES = { OWNER: { id: ADMIN_ROLE_ID, landing: '/today' }, MANAGER: { id: MANAGER_ROLE_ID, landing: '/cash' }, CASHIER: { id: CASHIER_ROLE_ID, landing: '/chit/collection' } };
const mainRoleOf = roleId => Object.keys(MAIN_ROLES).find(k => MAIN_ROLES[k].id === roleId) || '';
const landingOf = roleId => (MAIN_ROLES[mainRoleOf(roleId)] || { landing: '/today' }).landing;
// Profit & Loss, TDS, the internal interest reference and the partner accounts used to come with the wider permissions. A role that could see them keeps them.
function withViews(perms) {
  const any = list => list.some(k => perms.includes(k)), cash = BUSINESS_KEYS.chit.filter(k => k.startsWith('cash')), money = any([...BUSINESS_KEYS.finance, ...BUSINESS_KEYS.chit.filter(k => !k.startsWith('cash'))]);
  return [...new Set([...perms, ...(money ? ['plview', 'tds'] : []), ...(perms.includes('auction') ? ['interestref'] : []), ...(any(cash) ? ['partners'] : []), ...(any(['cashentry', 'cashapprove']) ? ['varavu'] : [])])];
}

// Roles created on first start. The Owner role is locked and always holds every permission.
const DEFAULT_ROLES = [
  { id: ADMIN_ROLE_ID, name: 'Owner', description: 'Full access, including users, roles, configuration and final settlement', permissions: KEYS, system: true },
  { id: MANAGER_ROLE_ID, name: 'Manager', description: 'Runs the office: auctions, payouts, loans, investor borrowings, profit and loss, TDS, agent handovers and day closing. Earlier days need the Owner\'s approval',
    permissions: ['collect', 'void', 'allshops', 'members', 'handover', 'dayclose', 'auction', 'chitcollect', 'cashview', 'cashentry', 'cashcount', 'cashapprove', 'cashcorrect', 'finance', 'financeview', 'financecollect', 'financeapprove', 'financereverse', 'financereports',
      'invborrow', 'invborrowview', 'expenses', 'varavu', 'plview', 'tds', 'correct', 'schemes', 'masters', 'reports'], system: false },
  { id: CASHIER_ROLE_ID, name: 'Cashier', description: 'Today\'s counter work: Chit and Finance receipts, not paid remarks, and daily Varavu / Outward entries',
    permissions: ['chitcollect', 'financecollect', 'expenses', 'varavu'], system: false },
  { id: 'accountant', name: 'Accountant', description: 'Reviews ledgers, reconciles collections and payouts, manages expenses',
    permissions: ['auctionread', 'auctionpayout', 'cashview', 'expenses', 'reports', 'audit', 'allshops'], system: false },
  { id: 'agent', name: 'Collection Agent', description: 'Sees Chit collections and receipts',
    permissions: ['auctioncollect'], system: false },
  { id: 'viewer', name: 'Viewer', description: 'Can view permitted records and reports, but cannot change anything',
    permissions: ['auctionread', 'reports', 'allshops'], system: false },
  { id: 'finmanager', name: 'Finance Manager', description: 'Runs the Finance business: clients, finance transactions, approvals, collections and reports',
    permissions: ['finance', 'financeview', 'financecollect', 'financeapprove', 'financereverse', 'financereports'], system: false },
  { id: 'fincollector', name: 'Collection Staff', description: 'Records Finance collections and prints receipts',
    permissions: ['financeview', 'financecollect'], system: false },
  { id: 'auditor', name: 'Read-only Auditor', description: 'Sees every Finance record, report and the activity log; changes nothing',
    permissions: ['financeview', 'financereports', 'audit'], system: false },
  // Finance and Chit together:
  { id: 'finadmin', name: 'Finance & Chit Admin', description: 'Everything in Finance and Chit, their settings and expenses, and their staff (users and roles)',
    permissions: [...BUSINESS_KEYS.finance, ...BUSINESS_KEYS.chit, ...BUSINESS_KEYS.property, 'expenses', 'reports', 'users', 'roles', 'audit'], system: false },
  { id: 'fccollector', name: 'Finance & Chit Collector', description: 'Records Finance and Chit collections and prints receipts',
    permissions: ['financeview', 'financecollect', 'auctioncollect', 'chitcollect'], system: false },
  { id: 'collector', name: 'Collector', description: 'Collects payments in the market', permissions: ['collect'], system: false },
  { id: FIELD_COLLECTOR_ROLE_ID, name: 'Field Collector', description: 'Separate login: only takes payments and sees dues, for the businesses chosen on the user (Chit, Finance)',
    permissions: Object.values(COLLECT_FOR), system: false }
].map(r => (mainRoleOf(r.id) || r.id === FIELD_COLLECTOR_ROLE_ID ? r : { ...r, permissions: withViews(r.permissions) }));

module.exports = { PERMISSIONS, KEYS, ADMIN_ROLE_ID, DEFAULT_ROLES, BUSINESS_KEYS, FIELD_COLLECTOR_ROLE_ID, COLLECT_FOR, MANAGER_ROLE_ID, CASHIER_ROLE_ID, MAIN_ROLES, mainRoleOf, landingOf, withViews };
