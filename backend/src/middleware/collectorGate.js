// Field Collectors (config/permissions.js FIELD_COLLECTOR_ROLE_ID) have their own login that only takes payments and sees dues. Whatever their permissions would
// otherwise open, they reach only these routes, and only for the businesses chosen on their user (User.collectFor). Everything else answers 403.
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
  ]
};

function collectorGate(req, res, next) {
  if (!req.user || !req.user.collectorOnly) return next();
  const allowed = [...COMMON, ...req.user.collectFor.flatMap(b => BY_BUSINESS[b] || [])];
  const ok = allowed.some(x => x.method === req.method && x.re.test(req.path));
  if (!ok) throw new HttpError('A collector login can only take payments and see dues', 403);
  next();
}

module.exports = { collectorGate, BY_BUSINESS };
