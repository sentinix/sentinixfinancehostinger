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
  { key: 'veg', label: 'Vegetables: all operations', hint: 'Everything day to day: purchases and Pattis, distribution and invoices, payments, trays, returns, wastage, transfers, day-end, expenses' },
  { key: 'vegpurchase', label: 'Vegetables: purchase', hint: 'Vendors, transport, Pattis and quality inspection, vendor returns, paying vendors and transport' },
  { key: 'vegsell', label: 'Vegetables: selling', hint: 'Customers, distribution, invoices, customer returns, the day\'s rates, taking payments' },
  { key: 'vegcollect', label: 'Vegetables: receive payments', hint: 'Record money received from customers against what they owe and print receipts (collectors). Nothing else' },
  { key: 'vegview', label: 'Vegetables: view only', hint: 'See Pattis, stock, deliveries, invoices, customers, vendors, trays and dues, but change nothing' },
  { key: 'vegapprove', label: 'Vegetables: approve', hint: 'Cancel confirmed Pattis and any invoice or payment, correct Patti rates, let rejected produce into stock, opening stock and balances, stock below zero (if allowed), change closed days, settings' },
  { key: 'vegarrivalapprove', label: 'Vegetables: check & approve arrivals', hint: 'Check a submitted arrival (prices, kg and any correction before approval) and approve it, which makes its stock. Everyone who could approve before this was split out keeps it' },
  { key: 'vegpastedit', label: 'Vegetables: change bills of earlier days', hint: 'No longer used for bills: every bill can be changed on its own day and the next day; after that only the Super Admin, or with a Past-date approval for that date' },
  { key: 'vegsuperedit', label: 'Vegetables: change like the Super Admin', hint: 'For the head of Vegetables only: change bills and load invoices of any earlier day (prices and the bill date too) without asking, and approve or reject the Vegetables past-date requests of the other admins and staff. Only the Super Admin can give it' },
  { key: 'vegcounter', label: 'Vegetables: counter (arrival entry)', hint: 'Enter arrivals at the counter: save drafts and submit them. Sees only their own arrivals, and the vegetables, farmers and customers (no balances). Nothing else' },
  { key: 'vegdesk', label: 'Vegetables: counter & collection desk', hint: 'The front desk, and nothing else: enter arrivals (drafts and submit; only their own are listed), make retail sales, issue and take back trays (customers and farmers) and collect money from customers, invoice by invoice' },
  { key: 'vegcounterparty', label: 'Vegetables: counter adds farmers and customers', hint: 'With the counter permission: add a new farmer or customer from the arrival entry (name, code or shop no., phone, place; no opening balance or trays)' },
  { key: 'vegdayedit', label: 'Vegetables: edit and delete the day\'s entries', hint: 'Edit and delete any entry dated today in every Vegetables module (bills, load invoices, payments, expenses, arrivals), made by anyone. Earlier days stay with the admin' },
  { key: 'vegnopatti', label: 'Vegetables: no Pattis (restriction)', hint: 'Takes Pattis away: hides the Patti menus and reports and blocks the Patti screens, rate fixing and farmer payouts, whatever else this role holds' },
  { key: 'vegreports', label: 'Vegetables: reports', hint: 'Purchase, stock, sales, tray, wastage, margin and profit reports, with Print / PDF / Excel' },
  { key: 'property', label: 'Property: all operations', hint: 'Properties, renters, agreements (daily or monthly rent and maintenance), rent and deposit collection, move-out settlement, repair expenses and reports' },
  { key: 'propertyview', label: 'Property: view only', hint: 'See properties, renters, agreements, what is pending and the reports, but change nothing' },
  { key: 'expenses', label: 'Expenses', hint: 'Record what the business spends (rent, salaries, electricity…) and see it in reports' },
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
// The businesses, each seen only through its own permissions. They form two separate modules, run by separate people: Finance and Chit
// (one admin, collectors…) and Vegetables (its own admin, collectors…). Common permissions (users, roles, activity log) work inside what
// the user already holds, so the Finance & Chit Admin manages only Finance and Chit staff, and the Vegetable Admin only vegetable staff.
const BUSINESS_KEYS = {
  finance: ['finance', 'financeview', 'financecollect', 'financeapprove', 'financereverse', 'financereports', 'financesettings'],
  veg: ['veg', 'vegview', 'vegapprove', 'vegarrivalapprove', 'vegpastedit', 'vegsuperedit', 'vegdayedit', 'vegnopatti', 'vegreports', 'vegcollect', 'vegpurchase', 'vegsell', 'vegcounter', 'vegdesk', 'vegcounterparty'],
  chit: ['auction', 'auctionread', 'auctioncollect', 'auctionpayout', 'chitcollect', 'cashview', 'cashentry', 'cashcount', 'cashapprove', 'cashcorrect'],
  property: ['property', 'propertyview'],
  investors: ['invborrow', 'invborrowview']   // money borrowed from outside investors: its own menu, never part of Finance
};
const ADMIN_ROLE_ID = 'admin';
// Field collectors: a separate login that only takes payments and sees dues, for the businesses chosen on the user (User.collectFor). Their permissions come
// from that choice, not from the role, and they reach nothing but the collection screens (middleware/collectorGate.js).
const FIELD_COLLECTOR_ROLE_ID = 'fieldcollector';
const COLLECT_FOR = { chit: 'chitcollect', finance: 'financecollect', veg: 'vegcollect' };

// The Vegetable Head holds everything the Super Admin does except Chit: the Chit permissions, and the two that reach Chit data (full backup, clear data); and not the Pattis restriction.
const CHIT_KEYS = ['auction', 'auctionread', 'auctioncollect', 'auctionpayout', 'chitcollect', 'cashview', 'cashentry', 'cashcount', 'cashapprove', 'cashcorrect'];   // Cash Management is the Chit company's cash
const VEG_HEAD_NOT = [...CHIT_KEYS, ...BUSINESS_KEYS.finance, ...BUSINESS_KEYS.property, ...BUSINESS_KEYS.investors, 'backup', 'data', 'vegnopatti'];   // no Chit, Finance, Property or Investor Borrowings
// The Vegetable Collector: every Vegetables menu but Pattis (vegnopatti), with the day's entries editable and deletable (vegdayedit).
const VEG_COLLECTOR_KEYS = ['vegdesk', 'vegsell', 'vegcollect', 'vegcounter', 'vegcounterparty', 'vegpurchase', 'vegview', 'vegreports', 'vegdayedit', 'vegnopatti'];

// Roles created on first start. The Administrator role is locked and always holds every permission.
const DEFAULT_ROLES = [
  { id: ADMIN_ROLE_ID, name: 'Super Admin', description: 'Full access, including users, roles, configuration and final settlement', permissions: KEYS, system: true },
  { id: 'manager', name: 'Manager', description: 'Runs the office: members, handover, day close, masters',
    permissions: ['collect', 'void', 'allshops', 'members', 'handover', 'dayclose', 'auction', 'cashview', 'cashentry', 'cashcount', 'expenses', 'schemes', 'masters', 'reports', 'audit'], system: false },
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
  // Two separate modules, each with its own admin and collectors; neither holds anything of the other.
  // Finance and Chit together:
  { id: 'finadmin', name: 'Finance & Chit Admin', description: 'Everything in Finance and Chit, their settings and expenses, and their staff (users and roles)',
    permissions: [...BUSINESS_KEYS.finance, ...BUSINESS_KEYS.chit, ...BUSINESS_KEYS.property, 'expenses', 'reports', 'users', 'roles', 'audit'], system: false },
  { id: 'fccollector', name: 'Finance & Chit Collector', description: 'Records Finance and Chit collections and prints receipts',
    permissions: ['financeview', 'financecollect', 'auctioncollect', 'chitcollect'], system: false },
  // Vegetables:
  { id: 'vegadmin', name: 'Vegetable Admin', description: 'Everything in Vegetables, approvals, and the vegetable staff (users and roles)',
    permissions: [...BUSINESS_KEYS.veg.filter(k => !['vegsuperedit', 'vegnopatti'].includes(k)), 'users', 'roles', 'audit'], system: false },   // change like the Super Admin: given by the Super Admin to one person
  { id: 'veghead', name: 'Vegetable Head', description: 'Everything the Super Admin can do except Chit (and the full backup and clear-data, which reach Chit): all Vegetables, Finance, Property, expenses, masters, settings, reports, users, roles and the activity log; changes earlier days and answers past-date requests',
    permissions: KEYS.filter(k => !VEG_HEAD_NOT.includes(k)), system: false },
  { id: 'vegmanager', name: 'Vegetable Manager', description: 'Every Vegetables right, approving and billing arrivals too; changes bills of the same day only (no users or roles)',
    permissions: ['veg', 'vegview', 'vegapprove', 'vegarrivalapprove', 'vegreports', 'vegcollect', 'vegpurchase', 'vegsell', 'vegcounter', 'vegdesk', 'vegcounterparty'], system: false },
  { id: 'vegpurchaser', name: 'Vegetable Purchase Staff', description: 'Vendors, transport, Pattis and quality inspection',
    permissions: ['vegview', 'vegpurchase'], system: false },
  { id: 'vegsales', name: 'Vegetable Sales Staff', description: 'Customers, distribution, invoices and collections',
    permissions: ['vegview', 'vegsell', 'vegcollect'], system: false },
  { id: 'vegcounter', name: 'Vegetable Counter', description: 'Enters arrivals at the counter (drafts and submit); sees only their own arrivals',
    permissions: ['vegcounter'], system: false },
  { id: 'vegdesk', name: 'Vegetable Counter & Collection', description: 'Front desk: arrival entry (own), retail sales, tray issue and return, collecting money. Nothing else',
    permissions: ['vegdesk'], system: false },
  { id: 'vegcollector', name: 'Vegetable Collector', description: 'Every Vegetables menu except Pattis; edits and deletes the day\'s entries in every module (today only); earlier days are the admin\'s',
    permissions: [...VEG_COLLECTOR_KEYS], system: false },
  { id: 'collector', name: 'Collector', description: 'Collects payments in the market', permissions: ['collect'], system: false },
  { id: FIELD_COLLECTOR_ROLE_ID, name: 'Field Collector', description: 'Separate login: only takes payments and sees dues, for the businesses chosen on the user (Chit, Finance, Vegetables)',
    permissions: Object.values(COLLECT_FOR), system: false }
];

module.exports = { CHIT_KEYS, VEG_HEAD_NOT, VEG_COLLECTOR_KEYS, PERMISSIONS, KEYS, ADMIN_ROLE_ID, DEFAULT_ROLES, BUSINESS_KEYS, FIELD_COLLECTOR_ROLE_ID, COLLECT_FOR };
