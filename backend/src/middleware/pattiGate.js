// A role with the Vegetables restriction 'vegnopatti' (the Vegetable Collector by default) has no Pattis: the Patti screens, Patti rate fixing, the farmers' payouts and the
// Patti reports answer 403 whatever else the role holds, and the menus hide them (the front end reads the same permission).
'use strict';
const { HttpError } = require('../utils/http');

const PATTI_ROUTES = /^\/veg\/(farmer-patti|pattis|pending-pattis|rate-fixing|farmer-payout|payments\/farmer-payout)(\/|$)/;
const PATTI_REPORTS = ['ratefixing', 'ratefixingtotals', 'farmerstatus', 'keptpaidtwice', 'dailysummary', 'ownersales', 'farmerpattis', 'allpattis', 'farmerstatement', 'splitpattis'];
const noPatti = req => !!req.user && (req.user.permissions || []).includes('vegnopatti') && !req.user.isAdmin;

function pattiGate(req, res, next) {
  if (!noPatti(req)) return next();
  const m = /^\/veg\/reports\/([\w-]+)\/?$/.exec(req.path);
  if (PATTI_ROUTES.test(req.path) || (m && PATTI_REPORTS.includes(m[1]))) throw new HttpError('Pattis are not open to this login', 403);
  next();
}

module.exports = { pattiGate, noPatti, PATTI_REPORTS };
