// Some actions work on the whole database, not on one organization's records: the full backup. Once a second organization exists it
// would expose another organization's data, so it is refused until a per-organization export exists. ("Clear all data" is now
// limited to the organization that asks, so it needs no guard.)
'use strict';
const { Tenant } = require('../models');
const { fail } = require('../utils/http');

async function requireSingleOrganization(what) {
  if ((await Tenant.countDocuments()) > 1) fail(`${what} covers the whole database, so it is switched off while more than one organization exists. Ask the platform owner.`, 409);
}

module.exports = { requireSingleOrganization };
