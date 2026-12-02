# Deployment and operations

One company, one MongoDB database, one backend, one frontend. There is no multi-tenant or subscription layer in use.

## 1. What runs where

| Part | Repository | Needs | Typical host |
|---|---|---|---|
| API | `finance-backend` | Node 18 or newer, MongoDB 6/7 | Render, DigitalOcean App Platform, any Node host |
| Web app | `finance-frontend` | static hosting with a "send every path to index.html" rule (`vercel.json` has it) | Vercel, Netlify |
| Database | – | MongoDB (Atlas or self-hosted) | MongoDB Atlas |

Branches: `main` is where reviewed work lands. `PRODUCTION` is the deploy branch of each repository and is **separate from `main`**: a change reaches users only after `main` is merged into `PRODUCTION` and the host redeploys it. Release order is always **backend first, then frontend**, because the new screens call new API routes.

## 2. Backend settings (environment variables)

Copy `.env.example` to `.env` for local work; on a host set the same names in its dashboard. Never commit `.env`.

| Variable | Required | Meaning |
|---|---|---|
| `MONGODB_URI` | yes | Connection string. May contain the database name. |
| `MONGODB_DB` | no | Database name when it is not in the URI. |
| `JWT_SECRET` | **yes in production** | Long random string that signs sign-in tokens. The server refuses to start in production without it. Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `JWT_EXPIRES_IN` | no | Session length, default `12h`. |
| `PORT` | no | Default `4000`. Hosts usually set it. |
| `CORS_ORIGIN` | recommended | Comma separated list of frontend addresses allowed to call the API. Empty allows any. |
| `TRUST_PROXY` | no | Number of proxies in front of the server (default 1). Needed for correct sign-in rate limits. |
| `ADMIN_USERNAME`, `ADMIN_NAME`, `ADMIN_PASSWORD` | first start only | Used only when the database has no users. Leave `ADMIN_PASSWORD` empty and a random one is printed once in the server log. The first sign-in forces a new password. |

Frontend: `VITE_API_URL` (build time) is the public address of the API. In development leave it empty and set `DEV_API_TARGET` instead.

## 3. First deployment

1. Create the MongoDB database and a user with read/write on it. Allow the API host's address in Atlas network access.
2. Deploy the backend from `PRODUCTION` (`npm install`, start command `npm start`). Set the variables above.
3. Open `https://<api>/api/health`. It must answer `{"ok":true}`.
4. Read the server log once for the first administrator's username and password. Sign in and choose a new password.
5. Deploy the frontend from `PRODUCTION` with `VITE_API_URL` set to the API address; add that frontend address to `CORS_ORIGIN` on the API.
6. Sign in as the administrator (role **Super Admin**). Under **Roles** check the five standard roles; under **Users** create staff accounts.

The default roles are created automatically on start: Super Admin (everything, cannot be edited), Manager, Accountant, Collection Agent, Viewer, and for the Finance and Chit module Finance & Chit Admin, Finance Manager, Finance & Chit Collector, Collection Staff and Read-only Auditor, and for the Vegetables module Vegetable Admin, Vegetable Manager, Vegetable Purchase Staff, Vegetable Sales Staff and Vegetable Collector. A default role is not created when the owner already has a role of the same name. On the first start after the Finance business arrives, the existing Manager, Accountant and Viewer roles are given the matching Finance permissions once (Manager runs Finance; Accountant and Viewer read it and its reports); roles the owner made are left alone. Super Admin can change any other role's permissions on the **Roles** screen. Permissions are enforced by the API; hiding a button in the browser is only a courtesy.

## 4. Releasing a change

1. Work on a branch, open a pull request into `main`, wait for CI (it runs the whole test suite against a real MongoDB 7).
2. Merge into `main`.
3. Open a pull request `main` → `PRODUCTION` in the **backend** and merge it; redeploy the API; check `/api/health`.
4. Do the same for the **frontend**.
5. Sign in and open one screen from each area changed (see the smoke list in `TESTING.md`).

Rollback: redeploy the previous commit of `PRODUCTION` on the host (the host keeps earlier deployments). Data written by newer code stays valid for older code in this project because new features only add records and fields; if in doubt, restore the backup taken before the release (section 5).

## 5. Backups

Everything lives in one database: every collection, users (password hashes), the audit trail. Treat a backup like the database itself.

* **In the app:** Options → Full backup downloads one JSON file (needs the Full backup permission).
* **From the server:** `npm run backup` writes `backups/nellai-fruits-backup-<date-time>.json`. Run it from a scheduler (daily) and copy the file off the server. `npm run backup -- path/to/file.json` writes elsewhere.
* **Restore:** stop the API, then `npm run restore -- path/to/file.json` (only into an empty database) or add `--replace` to replace everything. Before replacing, the current data is saved to `backups/nellai-fruits-before-restore-<date-time>.json`, so a restore can be undone. Start the API again afterwards.
* Take a backup **before every release** and before closing a group.
* Test a restore into a scratch database at least once before relying on it.

MongoDB Atlas continuous/ scheduled snapshots are a good second layer; they do not replace the file backup.

## 6. Operations

| Task | How |
|---|---|
| Forgot the only administrator's password | On the server: `npm run reset-admin -- <username> <new-password>`. It also unlocks the account and asks for a new password at the next sign-in. |
| Someone left | Users → disable the account (their sessions end at once). Never delete a user who has recorded payments if you want the name kept; the audit trail keeps their username either way. |
| Who changed what | Activity → Audit trail (needs the Activity log permission). Audit records are permanent; nothing in the API edits or deletes them. |
| A wrong receipt | Reverse it (reason required). Receipts are never deleted; the reversal is on record. |
| Wrong group settings | Group settings are versioned. Once payments exist, changes to money rules need an approver and a reason. |
| Group finished | Group reports & settlement → review → Close the group. A closed group is read-only; an approver can reopen it with a reason. |
| Logs | Standard output of the Node process on the host. |

## 7. Security checklist

* `JWT_SECRET` set, unique, never shared. Changing it signs everyone out.
* `CORS_ORIGIN` set to the real frontend address.
* HTTPS only (hosts provide it). Do not expose MongoDB to the internet without a password and an address allow-list.
* Give people the narrowest role that works: Collection Agent for collectors, Viewer for read-only staff, Accountant for books; in Finance, Collection Staff for collectors and Read-only Auditor for auditors. Only the owner needs Super Admin.
* Set a **delete password** in Options so that deletions need a second secret.
* Keep backups off the server and access-controlled.
* After staff changes, review Users and the audit trail.

## 8. Known limits (read before relying on the system)

* Database operations are not wrapped in MongoDB transactions (a replica set is not assumed). Money changes use guarded, conditional updates and compensate on failure, and every figure shown is recomputed from the transactions.
* Financial rules still waiting for the owner's decision are listed in `docs/business-rules.md` ("Still open"). The system refuses to guess them.
