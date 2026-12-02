# Finance 100x – web app (frontend)

React 18 + Vite. Talks to the `finance-backend` API. One company; no multi-tenant or subscription features.

## Screens
The side menu switches between businesses. **Finance** (monthly-interest finance) has Dashboard, Clients, Finance Transactions, Collections, Pending Dues, Client Ledger, Reports and Settings (`src/pages/Finance.jsx`, `src/finance/`). Every figure comes from the API; the screens never work out a balance themselves.

## Run locally
```
npm install
cp .env.example .env      # DEV_API_TARGET=http://localhost:4000
npm run dev               # http://localhost:5173, /api is forwarded to the backend
```

## Test and build
```
npm test                  # pure logic tests (node --test), no server needed
npm run build             # production bundle in dist/
```
CI runs both on every pull request.

## Deploy
Static hosting with a "send every path to index.html" rule (`vercel.json`). Set `VITE_API_URL` at build time to the public API address, and add this site's address to `CORS_ORIGIN` on the backend. The deploy branch is `PRODUCTION` (separate from `main`); release the backend first, then this.

Full guides live in the backend repository, `docs/`: `DEPLOYMENT.md` (settings, release, backups, security), `TESTING.md` (automated tests, smoke test, acceptance checklist), `USER-GUIDE.md` (how staff use each screen), `business-rules.md` (decided and still-open financial rules).
