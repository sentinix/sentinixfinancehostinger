# Tenancy (multi-organization isolation)

Status: **slices 1 to 3 of Phase 2.** The foundation is in, and every kind of data in the app is isolated per organization. The rest follows in
small slices (below). **No way to create a second organization exists in the app yet, on purpose**: nothing is exposed until
isolation is complete (see "Not yet isolated").

## How it works
- **Tenant** (`models/Tenant.js`): one client organization, `active` or `suspended`. The organization that owned the app before
  this change is **`tenant-1`**, created at startup and named after the business.
- **The tenant of a request comes from the database, never from the browser.** `middleware/auth.js` reads the signed-in user's
  `tenantId`, checks the tenant is active (suspended: 403 on everything), and runs the rest of the request inside
  `runWithTenant(tenantId, …)` (AsyncLocalStorage). Nothing the browser sends, in a body, header or token, can choose a tenant.
- **`tenantPlugin`** (`services/tenancy.js`) is applied to a model and does four things:
  1. every read, update and delete is limited to the current tenant (a filter that names another tenant can never match);
  2. every new record is stamped with the tenant, and one that names another tenant is refused;
  3. `tenantId` can never be changed by an update, and an upsert takes it from the filter;
  4. **a query with no tenant is refused**, not answered across tenants (fail closed).
- **`withoutTenant(fn)`** is the explicit, greppable way to see every tenant: migrations, backups, tests, platform administration.
- **Migration** (`services/tenancyMigration.js`, run at every start, idempotent): creates `tenant-1` and gives it every user and
  every record in a scoped collection that has no `tenantId` yet. A database from before tenants is brought in without a manual step.
- `tenantId` is stripped from everything sent to the browser (`models/options.js`, `PUBLIC`, `/auth/me`).

## Isolated now
| Data | How |
|---|---|
| Auction clients, groups, payments, running totals (`AuctionClient`, `AuctionGroup`, `AuctionPayment`, `AuctionPaid`) | `tenantPlugin` |
| Users (list, create, update, password reset, delete, "keep one administrator") | explicit `tenantId` in `userController.js` |
| Roles (`Role`): each organization has its own, with the same default ids; unique by id and by name *within* an organization | `tenantPlugin`; per-tenant unique indexes; `ensureDefaultRoles()` gives a new organization the defaults |
| Settings (`Setting`): business name, late fee, receipt prefix and **receipt counter**, **delete password** | `tenantPlugin`; one document per organization (`_id` is `main` for the first, `Setting.idFor(tenantId)` for others); read with `findOne()` |
| Activity log (`AuditLog`) | `tenantPlugin`; the middleware writes it inside the user's tenant |
| Expenses (`Expense`) | `tenantPlugin` |
| Thandal daily collection: shops, chits, payments (receipt numbers unique per organization), day close; masters (collectors, payment modes, blocks, schemes) | `tenantPlugin`; per-organization unique indexes. The starting blocks and schemes have fixed ids (`b1`, `s1`…), so those are unique within an organization |
| "Clear all data" | limited to the organization that asks (every query it makes is scoped) |

Group numbers are unique per organization (the check goes through the scoped query). Usernames stay unique across all
organizations, because sign-in finds the account by username.

## Not yet isolated / switched off
1. **Full backup** covers the whole database, so it is **switched off (409) while more than one organization exists**
   (`services/tenantGuard.js`). "Clear all data" needs a backup first, so it is unavailable then too. Restoring an older backup
   assigns its untagged records to the first organization. A per-organization export comes with reports.
2. Rate limits and sign-in lockouts are per address or account, not per organization. `GET /api/brand` (the sign-in page name)
   shows the first organization's name. Usernames are unique across organizations (sign-in finds the account by username).
3. **Creating a second organization has no screen or endpoint yet.** All the data is isolated, but a new organization also needs its
   starting settings, default roles, masters and first administrator created together (`importData(startingData())` +
   `ensureDefaultRoles()` inside `runWithTenant(newId, …)` is what the tests use). That is the next slice, with the Super Admin.

## Start-up order (`prepareDatabase`)
Indexes are built, the old database-wide role indexes are dropped, **then** `ensureTenancy()` tags every existing record, **then** the
first organization's settings, roles and administrator are set up inside `runWithTenant('tenant-1')`. Setting up roles first would not
find an older database's untagged roles and would create duplicates.

## Rules for new code
- A new model that holds a client's data gets `schema.plugin(tenantPlugin)` and goes in `SCOPED` in `tenancyMigration.js`.
- Controllers never read a tenant id from `req.body`, `req.query`, headers or params. Use `req.user.tenantId` (explicit filters on
  unscoped models such as `User`) or rely on the plugin.
- Anything that calls `withoutTenant` is reviewed as a security change.

## Tests
- `test/tenancy-plugin.test.js`: the plugin's rules, with no database.
- `test/helpers.js`: files other than tenancy ones run their direct model queries as the first organization (a request always sets
  its own tenant); a tenancy test starts with `{ strictTenancy: true }` so nothing is silently scoped.
- `test/tenancy.test.js`: two organizations through the real API and database: records, payments, receipts, reports, group numbers,
  a spoofed `tenantId`, moving a record, fail-closed queries, users, a suspended organization, the migration, and (slice 2) roles,
  settings with the delete password and receipt counter, expenses, the activity log, the switched-off whole-database actions, and
  the migration of roles, settings, activity and expenses.
