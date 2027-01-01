# Sign-in, users and roles

## First start
1. Add to `backend/.env` (see `.env.example`):
   - `JWT_SECRET` — a long random string. Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
   - optionally `ADMIN_USERNAME` / `ADMIN_PASSWORD` for the first admin.
2. `npm install` then `npm start`.
3. If the database has no users, the server creates the admin and prints the username and password in the log
   (a random password if `ADMIN_PASSWORD` is empty). Sign in, then choose your own password.

## Roles
Every user has one role. Three are fixed (`MAIN_ROLES` in `config/permissions.js`; they cannot be edited or deleted):

| Role | `user.role` | Opens first | Can do |
|---|---|---|---|
| Owner (role id `admin`, earlier "Super Admin") | `OWNER` | `/today` | Everything, and approves past dates |
| Manager (`manager`) | `MANAGER` | `/cash` | Auctions, payouts, loans, Investor Borrowings, Profit & Loss, TDS, agent handovers, day closing. Not: property, partner account names, the internal interest reference, users, roles, settings, activity log |
| Cashier (`cashier`) | `CASHIER` | `/chit/collection` | Today's Chit and Finance receipts, Not paid remarks, daily Varavu / Outward entries |

- Other roles (Accountant, Finance Manager, Field Collector, roles you made…) still work as before; `user.role` is then empty.
- **Cashier** is checked against a list of allowed routes (`middleware/cashierGate.js`; the screens are in `frontend/src/utils/cashier.js`). A new route is closed to a Cashier until it is added there.
- A Cashier's Varavu entry waits until someone who approves cash approves it. Partner, investor and share capital heads are refused.
- **Past dates:** a Manager's entry, edit or deletion on an earlier date is refused until the Owner approves that date under Approvals (one date, one business, until the end of that day). A Cashier works on today only and cannot ask for a date. **Finance receipts and Not paid remarks** with a past collection date are different: the Manager's or Cashier's entry itself goes to Approvals with a reason, and approving it saves that one entry under its date, recorded as theirs with the Owner as approver; the date stays closed.
- On upgrade (once, migration `main-roles`): Super Admin is renamed Owner; the Manager role gets its fixed permissions (the earlier ones are kept in the migration record); a role of your own already called Owner, Manager or Cashier is renamed "… (older)". Nobody's login is removed.

## Signing in
- The sign-in ID (`identifier`) is a username, email address or phone number. Older usernames keep working.
- `POST /api/auth/login { identifier, password }` sets the session in an HTTP-only, SameSite=Strict cookie (`nf_session`). Tokens in an `Authorization` header are not accepted, so everyone signs in once more after the upgrade.
- With the authenticator app on, it answers `{ requires2FA: true, tempToken }` (5 minutes) and no cookie; `POST /api/auth/2fa/verify-login { tempToken, code }` takes the 6-digit code or a recovery code and sets the cookie.

## Authenticator app (Owner only)
- **My account → Authenticator app**: scan the QR code with Google Authenticator, type the 6-digit code, save the 8 recovery codes. It is optional, and off until the Owner turns it on.
- `POST /api/auth/2fa/setup` gives `{ qrImageUrl, manualSecret, issuer, accountName }`: the phone shows the **Business name** of Settings ("Sentinix Finance" if blank) and the Owner's name. A phone set up before keeps the old label, and its codes keep working; `POST /api/auth/2fa/enable { code }` turns it on and gives the recovery codes once (only their hashes are kept). Turning it off needs the password and a code.
- Each code works once. 10 wrong codes in 15 minutes block that login's code step for a while. Turning it on or off signs out the other devices.
- Every Owner login has its own secret, recovery codes and on/off state, kept on that user. There can be any number of Owners; Users & Roles shows **Authenticator Active** or **Not Enabled** for each.
- **Lost phone, another Owner available:** Users & Roles → **Reset authenticator** (`POST /api/users/:id/2fa/reset { password }`, the asking Owner's own password). The other Owner is signed out, signs in with their password and sets up the new phone.
- Codes and secrets are never written to the activity log.
- Phone and recovery codes both lost: see "Locked out?" below.

## Who did it
Beside every username kept on a record (`by`, `createdBy`, `approvedBy`, `answeredBy`, `reversedBy`…) the server also keeps that person's user id and name at that moment (`approvedById`, `approvedByName`…), and the activity log keeps `userId` and `userName`. It is done in one place for every model and write (`services/actor.js`). Records from before have the username only.

## Field agents (no login)
**Users & Roles → Field Agents** holds name, phone, route and active for people who collect without a login. Active names are offered under "Collected by" in Chit and Finance; the receipt keeps the signed-in user as the one who entered it.

## Who sees which shops
- A role with **See all shops** sees every shop, balance and phone number.
- Without it, a user sees only the blocks of the collector their account is linked to (Users > Linked collector), and can only
  collect, open passbooks and start chits there. Not linked to a collector = no shops at all.
- On upgrade, every existing role was given **See all shops** once, except roles that only collect, so office staff see what they saw before
  and collectors now see only their own blocks. After that the permission is yours to change; the upgrade does not run again.

## Wrong entries are voided, never deleted
- A receipt is never removed. Voiding keeps it on record, marked void with a reason, who voided it and when; it stops counting and the days go back on the chit.
  If the chit was closed it reopens, because it has a balance again.
- Anyone who collects can void a receipt **they entered today**, until that collector's day is closed.
- **Void any receipt** can void any receipt from any day, even after day close. Give it only to people trusted to correct the books.
- Day close lists the receipts voided today, and the day book CSV includes them.
- Auction chit receipts can be reversed the same way, and an approver can also delete one outright (`DELETE /api/auction/payments/:id`, see below); that is the only place a receipt is removed.

## Handover date, collection time, editing a shop
A handover takes the date the money was handed over (`POST /api/chits/:id/handover { date?, startToday }`: today or earlier,
default today); collection starts that day or the day after. A collection may carry the time it was taken (`time: 'HH:MM'`,
not in the future on today); without one the receipt is stamped with the current time. A collection also takes the date it
was received (`date`: today or earlier, not before the collection start; default today): it decides which day the money pays on the
calendar, and the day lock of that date applies. A shop's details can be corrected
(`PUT /api/members/:id { name, owner, phone, shopNo, blockId }`, **Members** permission, only in the user's own blocks
without See all shops). Every edit is kept (who, when, from and to) and listed by `GET /api/members/:id/history`; the
history is not sent with the state.

A loan (Give amount) can be corrected with `PUT /api/chits/:id { amount, days, deductionPct, handoverDate, startDate }`
(only what is sent changes). The amount, days and deduction (Members permission) change only while nothing is collected on
the loan; after that the receipts must be voided first. The handover and first collection dates (Handover permission) can
change after handover: collection cannot start before the handover or after the first receipt. A closed loan cannot change.
Every change is kept (who, when, from and to) and listed by `GET /api/chits/:id/history`; it is not sent with the state.

## Delete password
Options can set one delete password for the whole app (`PUT /api/settings/delete-password { currentPassword, newPassword }`,
**Settings** permission; changing or removing it needs the current one, `newPassword: ''` removes it). Once set, every delete
(any `DELETE` request, and "Clear all data") needs it in the `X-Delete-Password` header, checked on the server whoever asks:
without it the answer is 403 `{ code: 'delete_password', wrong }` and the browser asks and sends the request again. It is stored as
a bcrypt hash on the settings document and never sent to the browser (the state only says `settings.deletePassword: true|false`)
or written to the activity log. Five wrong passwords in a row lock that user out of deleting for 15 minutes (429). "Undo" buttons
that are `DELETE` requests (unmarking interest received, a day, a received chit) ask too. It is kept when a backup is restored.

## Editing a receipt
A wrong receipt can be corrected instead of voided: `PUT /api/payments/:id { mode, date, time, days }` (only what is sent changes; the
receipt number, collector and who entered it stay). Whoever may void a receipt may edit it: the person who entered it, today,
before the collector's day is closed, or anyone with **Void any receipt**. `date` is the day the money was received (today or earlier,
not before the collection start, not before the day a missed-day receipt pays for); `days` changes the amount (days x the daily
amount) and is checked against what the chit still has to collect, in one atomic step with the chit's running total of days paid; a
missed-day receipt always covers one day. Void receipts cannot be edited. Every edit is kept (who, when, from and to) and listed
newest first by `GET /api/payments/:id`; the history is not sent with the state, which only marks a receipt `edited`.
`GET /api/payments?from&to&q` lists the receipts of a date range (default the last 7 days, at most a year, newest first, void ones
marked, at most 500) with their shops, for the receipt history on Collect; it needs **Collect** or **Void any receipt** and, like
every Thandal screen, shows only the shops in the user's own blocks without See all shops.

## Day close locks the day
Once a collector's cash is ticked as received at the office, no more collections can be entered for that collector today, and their receipts
can only be voided with **Void any receipt**. Untick it on Day close to reopen (the untick is in the activity log).

## Reports
The Reports screen needs the **Reports** permission. Each business's report also needs that business's own permission
(Chit, Expenses), and the Thandal report holds only the shops the user may see.
`GET /api/reports/daily?from=&to=` (at most three years) answers the Thandal's receipts, voided receipts and handovers in the range.
On upgrade, every role that has **Day close** was given **Reports** once; the default Manager role has it on a fresh database.

## Backups, restore and "Clear all data"
- **Options > Download full backup** (the **Full backup** permission) saves one file with everything: every business, users (with their
  password hashes), roles, settings and the activity log. Keep it as carefully as the database itself. Each download is in the activity log.
- From the server: `npm run backup` writes `backups/nellai-fruits-backup-<date-time>.json` (or `npm run backup -- path/to/file.json`).
  Run it from a daily scheduled job on the host, and copy the files somewhere other than the database's machine.
- To put a backup back: stop the server, then `npm run restore -- path/to/backup.json`. Into a database that already has data it refuses
  unless you add `--replace`; it then saves the current data to `backups/nellai-fruits-before-restore-<date-time>.json` first, so a
  restore can be undone the same way. Start the server again afterwards. Everyone signs in with the passwords they had at backup time.
- **Clear all data** needs the business name typed exactly, and a full backup downloaded by the same person in the last 30 minutes.
  The Options screen walks through both. On upgrade, every role with **Clear data** was given **Full backup** once.

## Activity log
Every change made through the API is recorded: who, when, which screen action and what was sent (passwords are never stored).
Read it on the Activity screen with the **Activity log** permission. "Clear all data" never deletes it.

## Security rules built in
- Passwords stored as bcrypt hashes; 8–72 characters; must not contain the username.
- New users and reset passwords are temporary: the user must pick their own at next sign-in.
- 5 wrong passwords lock the account for 15 minutes (an admin password reset unlocks it); 30 failures from one address in 15 minutes blocks that address.
- Changing or resetting a password, disabling a user, or changing their role signs them out on every device at once.
- There is always at least one active Administrator; you cannot disable, delete or demote yourself.
- Non-admins with the Users or Roles permission can only grant permissions they hold themselves, and cannot touch admins.
- Every payment records the username that entered it (`by`), shown on the receipt and the day-book CSV. A void records who voided it and why.
- "Clear all data" never deletes users, roles or the activity log, and needs a fresh full backup first.

## Schemes in use, and archiving
A scheme cannot be deleted once any chit has been started on it (awaiting handover, running or closed). It can still be edited:
a chit copies the scheme's terms when it starts, so edits apply to new chits only.
To stop using a scheme, archive it (`PUT /api/schemes/:id/archived { archived: true }`, the Schemes permission): it is no longer
offered for new members or chits, and the server refuses new chits on it. Chits already started on it carry on unchanged, and
it can be restored at any time (`{ archived: false }`).

## Archiving
Records are archived rather than deleted once they are finished. An archived record keeps its history, is listed apart
(usually under an "Archived" heading), is not offered for anything new, and can be restored. Each needs its usual permission.

| Record | Can be archived when | While archived |
|---|---|---|
| Scheme | any time | no new chits on it |
| Shop (Thandal member) | every chit of theirs is closed | no new chit; restoring needs its block active |
| Block | no active shop is in it, and another block stays active | not offered for new shops; restoring needs its collector active |
| Collector | no active block is assigned to them | not offered for blocks or user links |
| Payment mode | another mode stays active | not offered for collections or expenses; old receipts keep the name |
| Auction client | in no running group | cannot join a group |
| Auction group | any time | read-only |

Users are disabled rather than archived (Users screen), and roles can be deleted once nobody holds them.

## No sample data
A new database starts with business settings and masters only (blocks, collectors, payment modes, schemes), all editable.
There are no invented shops, and no way to load them. On upgrade, the server removes once any
sample data an earlier version created (the 40 invented shops with their chits and payments),
and prints what it removed in the log. A sample shop that has since been given a real chit is kept.

## Upgrading
Deploy the backend and the frontend together: the old "Undo" (`DELETE /api/payments/:id`) is replaced by `POST /api/payments/:id/void { reason }`.
On an existing database the Manager role keeps what it had plus **See all shops**; tick **Void any receipt** and **Activity log** for it on the Roles screen if wanted.

## Locked out?
On the server: `npm run reset-admin -- <username, email or phone> NewPassword123` — resets (or creates) that Owner, unlocks it and turns the authenticator app off. Turn it on again under My account.

## Auction chit API
Every `/api/auction/*` route needs a signed-in user whose role has the **Auction chit** permission (reading as well as changing).
The Administrator role gets it automatically. On an existing database the Manager role is not changed: tick **Auction chit** for it on the Roles screen.
Auction clients are kept in their own list, separate from the Thandal members (shops).
A group can be archived when it has finished (or was abandoned): `PUT /api/auction/groups/:id/archived { archived }`. An archived
group keeps its auction sheet and ROI but cannot be edited or deleted, and its clients cannot be removed, until it is restored.

Groups have a number (unique), a status (draft, active, completed, suspended, closed; payments are taken while active or
completed), a start month (month 1, YYYY-MM) and a due day; members have a ticket (unique in the group), joining date,
nominee and guarantor. Once a group has payments, its chit value, divisor and default commission, each paid month's bid
and commission, and the months each paying member pays cannot change (a month's auction may still be entered the first
time), and the group and its paying members cannot be deleted: archive them instead.

Payments (`POST /api/auction/groups/:id/payments { cid, month, date, amount, mode, ref, note, key }`): month is the
installment it is for, date the day it was received. Each gets a receipt number from the same counter as Thandal receipts,
the time, and the collector linked to the user. The server keeps a running total per member and month and refuses more
than the month's balance (once its auction is entered); an advance above it needs the **Auction chit approvals**
permission and `advance: true, advanceReason`. `key` is one per payment form: sending it again returns the first payment
(`duplicate: true`) instead of recording a second. `POST /api/auction/payments/:id/reverse
{ reason }` marks a payment reversed (kept on record, no longer counted). Anyone may reverse their own receipt on the day it
was entered; any other reversal needs Auction chit approvals. `DELETE /api/auction/payments/:id` removes a receipt for
good (reversed or not): it needs Auction chit approvals, gives the amount back to its month, asks for the delete password
like every delete, and the whole receipt is kept in the activity log.

Day close covers auction receipts too: once a collector's cash for a date is marked received (`POST /api/dayclose`), that
collector can no longer add an auction payment dated that day or reverse their receipts of that day (409); a user with
Auction chit approvals can still reverse. `GET /api/auction-collections?from&to` (both optional) lists every auction payment
in the range, reversed ones marked, with the group and member names, for Day close and the reports. It needs **Auction chit**,
**Day close** or **Reports**; without Auction chit or See all shops a user sees only what their own collector took.

## Interest ledger, Investors and Outside investment: removed
These three businesses were removed (October 2026): the `/api/interest/*`, `/api/investors/*` and `/api/chitledger/*` routes are gone (404),
and so are the **Interest ledger**, **Investors** and **Outside investment** permissions. Roles saved with those permissions keep
working; the unknown keys are ignored and dropped the next time the role is saved. On start-up the server drops their collections
once, in every organization (`interestloans`, `interestpaid`, `interestdays`, `investors`, `investments`, `chitledgers`,
`chitledgerplans`, `chitledgertypes`); the activity log keeps the history.

## Expenses API
What the business spends (rent, salaries, electricity…). Every route needs the **Expenses** permission (not given to existing
roles automatically; add it on the Roles screen). `GET /api/expenses?from&to&category&q` lists newest first with the
categories used so far (no dates = all). `POST /api/expenses { date, category, amount, mode?, payee?, note? }` adds one:
the date is a real date, today or earlier; the amount is more than 0; `mode` must be an active payment mode when given.
`PUT /api/expenses/:id` changes it (the old values go to the activity log). `DELETE /api/expenses/:id` removes it for
good, asks for the delete password like every delete, and keeps the whole expense in the activity log.

## Owner, Admins, Managers and Collectors
These roles are created on start when missing:
- Finance and Chit: **Finance & Chit Admin** (every Finance and Chit permission, **Finance: settings**, Expenses, Reports, Users, Roles,
  Activity log), **Finance Manager**, and **Finance & Chit Collector** (`financeview`, `financecollect`, `auctioncollect`, `chitcollect`).
- **Chit: record collections** (`chitcollect`) lets a collector record Chit payments (`POST /api/chit/groups/:id/collection/:month/payments`,
  `POST /api/chit/members/:id/collect`) without the full **Chit** permission; correcting, moving or reversing them still needs **Chit**.
- The version that brought this changes the **Finance Admin** role made by the release before, once: it gets the Chit permissions,
  Expenses and Reports, and is renamed **Finance & Chit Admin** (unless the owner had renamed it). Sign-in is the same page for everyone; what a user sees after it is decided by their role.
- **Users** (`GET /api/users`) lists only the people whose role the signed-in user could give (permissions they hold themselves), plus
  themselves; the Owner sees everyone.
- **Roles** (`GET /api/roles`) lists only the roles inside the user's own permissions, with only those permissions as checkboxes.
- **Activity log** (`/api/audit*`): a change to a business (route `/finance…`, `/chit…`) is shown only to someone holding a
  permission of that business. Common changes stay visible as before.
- **Finance: settings** (`financesettings`) lets a Finance Admin change the Finance defaults (`PUT /api/finance/settings`) without the
  **Business settings** permission, which covers the whole app (business name, delete password).

## Vegetables: removed
The Vegetables business (screens, `/api/veg…`, its permissions and its eight roles) was removed. On the first start of that version
(`removeVegetablesOnce` in `services/dataService.js`), once:
- the Vegetables roles are deleted, and any other role loses only its Vegetables permissions;
- nobody's login is deleted: a person who held a Vegetables role shows **No role** on Users and can open nothing until given another role;
- a Field Collector no longer collects for Vegetables;
- the Vegetables records are **kept** in the database (the `veg…` collections) and in the full backup; no screen shows them;
- the roles and user settings taken away are kept in the `removedvegetables` collection.
Old Vegetables entries in the activity log are shown to the Owner only.
