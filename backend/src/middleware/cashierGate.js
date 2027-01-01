// The Cashier's counter: whatever the permissions would otherwise open, a Cashier reaches only these routes, so a screen added later is closed to them until it is listed here.
// Not here on purpose: Profit & Loss, TDS, the internal interest reference, Investor Borrowings, partner accounts, reports, balances, Cash Management, users and settings.
'use strict';
const { HttpError } = require('../utils/http');

const ID = '[A-Za-z0-9_-]+';
const list = {
  GET: ['/auth/me', '/state', '/date-unlocks', '/collection-agents',
    '/chit/groups', '/chit/groups/:id', '/chit/groups/:id/auctions', '/chit/members', '/chit/dues', '/chit/groups-dues', '/chit/groups/:id/collection/:id', '/chit/groups/:id/collection/:id/activity', '/chit/members/:id/dues', '/chit/members/:id/passbook',
    '/chit/payments/:id/receipt', '/chit/wallet/:id/receipt', '/chit/collections/:id/receipt', '/chit/bad-debts',
    '/finance/home', '/finance/dues', '/finance/clients', '/finance/clients/:id', '/finance/clients/:id/ledger', '/finance/loans', '/finance/loans/:id', '/finance/loans/:id/ledger', '/finance/payments', '/finance/payments/:id/receipt', '/finance/followups', '/finance/settings',
    '/cash/handover', '/expenses', '/expenses/daybook'],
  POST: ['/auth/password', '/auth/logout-all', '/chit/groups/:id/collection/:id/payments', '/chit/members/:id/collect', '/chit/members/:id/remarks', '/chit/bad-debts/:id/collect',
    '/finance/loans/:id/allocate', '/finance/loans/:id/payments', '/finance/loans/:id/followups', '/finance/followups/:id/done', '/cash/handover/send', '/cash/transactions', '/expenses'],
  PUT: ['/expenses/:id'], DELETE: ['/expenses/:id']
};
const ROUTES = Object.fromEntries(Object.entries(list).map(([m, paths]) => [m, paths.map(p => new RegExp('^' + p.replace(/:id/g, ID) + '/?$'))]));

function cashierGate(req, res, next) {
  if (!req.user || req.user.role !== 'CASHIER') return next();
  if (!(ROUTES[req.method === 'HEAD' ? 'GET' : req.method] || []).some(re => re.test(req.path))) throw new HttpError('Your role (Cashier) does not open this', 403, { code: 'role' });
  next();
}
module.exports = { cashierGate };
