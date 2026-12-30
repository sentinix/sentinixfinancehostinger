// Field Collectors (config/permissions.js FIELD_COLLECTOR_ROLE_ID) have their own login that only takes payments and sees dues. Whatever their permissions would
// otherwise open, they reach only these routes (and Load invoices for Vegetables), and only for the businesses chosen on their user (User.collectFor). Everything else answers 403.
'use strict';
const { HttpError } = require('../utils/http');

const ID = '[A-Za-z0-9_-]+';
const route = (method, path) => ({ method, re: new RegExp('^' + path.replace(/:id/g, ID) + '/?$') });
const COMMON = [route('GET', '/auth/me'), route('POST', '/auth/password'), route('POST', '/auth/logout-all'), route('GET', '/state'), route('GET', '/collection-agents')];
const BY_BUSINESS = {
  chit: [
    route('GET', '/chit/members'),                  // find the member
    route('GET', '/chit/dues'),                     // every member's dues
    route('GET', '/chit/members/:id/dues'),         // one member's dues, group by group
    route('GET', '/chit/members/:id/passbook'),     // one member's passbook: months, dividends, receipts, auction taken or not
    route('POST', '/chit/members/:id/collect'),     // take the payment
    route('POST', '/chit/members/:id/remarks'),     // or say why there was none
    route('GET', '/chit/collections/:id/receipt'), route('GET', '/chit/wallet/:id/receipt'),
    route('GET', '/cash/handover'), route('POST', '/cash/handover/send')   // their own cash for the day, and sending its count to the cashier
  ],
  finance: [
    route('GET', '/finance/clients'), route('GET', '/finance/clients/:id'), route('GET', '/finance/dues'),
    route('POST', '/finance/loans/:id/allocate'),   // how a payment would be shared out, before saving it
    route('POST', '/finance/loans/:id/payments'), route('POST', '/finance/loans/:id/followups'), route('GET', '/finance/payments/:id/receipt'),
    route('GET', '/cash/handover'), route('POST', '/cash/handover/send')   // as for Chit: one count for both
  ],
  veg: [
    route('GET', '/veg/parties'),                   // customers only (checked below)
    route('GET', '/veg/dues'),                      // customers only (the controller leaves out vendors and transport)
    route('POST', '/veg/payments'),                 // money received only (the controller checks the permission for money paid out)
    route('GET', '/veg/payments'), route('PUT', '/veg/payments/:id'), route('POST', '/veg/payments/:id/reverse'),   // their own receipts (listed, changed or reversed; the controller keeps it to money they received themselves)
    // Load invoices (written at the gate): list, add, see, change and cancel one, and the Load invoice reports; the vegetables, farmers and settings they need,
    // and adding a farmer or a vegetable that is new.
    route('GET', '/veg/load-invoices'), route('GET', '/veg/load-invoices/:id'), route('POST', '/veg/load-invoices'), route('PUT', '/veg/load-invoices/:id'), route('POST', '/veg/load-invoices/:id/cancel'),
    route('GET', '/veg/vehicle-rent'), route('GET', '/veg/load-invoices/:id/rent'), route('POST', '/veg/load-invoices/:id/rent'),   // the Vehicle rent page: set a load's rent (paying it is Expenses, not for a collector)
    route('GET', '/veg/items'), route('POST', '/veg/items'), route('POST', '/veg/parties'), route('GET', '/veg/settings'), route('GET', '/veg/reports'), route('GET', '/veg/reports/loadinvoices'), route('GET', '/veg/reports/loadinvoicetotals')
  ]
};

function collectorGate(req, res, next) {
  if (!req.user || !req.user.collectorOnly) return next();
  const allowed = [...COMMON, ...req.user.collectFor.flatMap(b => BY_BUSINESS[b] || [])];
  const ok = allowed.some(x => x.method === req.method && x.re.test(req.path));
  if (!ok) throw new HttpError('A collector login can only take payments and see dues', 403);
  if (req.path.startsWith('/veg/parties') && !['customer', 'supplier'].includes(req.query.kind)) throw new HttpError('A collector login can only see customers and farmers', 403);   // farmers: for the Load invoice
  if (req.path === '/veg/parties' && req.method === 'POST' && !(req.body && req.body.kind === 'supplier')) throw new HttpError('A collector login can only add a farmer', 403);
  if (req.path === '/veg/payments' && req.body && req.body.kind !== 'in') throw new HttpError('A collector login can only receive money from customers', 403);
  next();
}

module.exports = { collectorGate, BY_BUSINESS };
