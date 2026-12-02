# Auction Chit Management System: inspection report and plan (single company)

## What exists
- **Backend** (Node ≥18, Express 5, Mongoose 8, one MongoDB DB, JWT + roles/permissions, `node:test`, CI with MongoDB 7): the daily
  collection business (Thandal), expenses, activity log, backup, and the **auction chit**
  (`AuctionClient`, `AuctionGroup` with members/months embedded, `AuctionPayment`, `AuctionPaid`). Money helpers in `services/money.js`
  (paise, BigInt, explicit rounding); `services/chitCalc.js`, `chitCalculator.js`, `interestEngine.js` (pure, tested).
- *October 2026:* the Interest ledger, Investors and Outside investment (chit ledger) businesses were removed, with their API, models and records.
- **Frontend** (React 18 + Vite, no state library): `src/auction/*` (groups, members, bids, collections, ledger, ROI) with the live monthly
  maths in `auction/calc.js`; 62 calculation tests.
- **Roles:** custom roles made of permission keys, enforced in the backend (`requirePermission`). Administrator is fixed.
- **Tenancy** from the earlier SaaS plan is merged but dormant (see `tenancy.md`).

## Live formulas (kept for existing groups)
Per-member monthly payment = (chit value − bid + commission) ÷ divisor; months = start→end month (else the divisor); commission = value
× commission %; dividend = value ÷ divisor − per member. These stay as the `net_installment` method; the new spec's models are added beside them.

## Gaps against the brief
| Area | State |
|---|---|
| Calculator with the brief's formulas, dividend validation, estimate vs actual | **Done in this phase (backend)**; UI next |
| Interest engine (configurable, traceable) | **Done (backend)**, saved with finalized auctions later |
| Chit group configuration (separate months / members / divisors, contribution models, auction rules, extension, late rules) | Partly: months, divisor, members exist; the rest is Phase 1b |
| Contribution schedules, persisted contributions, allocations, advances, reversals | Not built (collections are recorded per payment, not allocated) |
| Multiple auction events and winners, bids, approvals, payouts, funding validation | Not built (today: one result per month) |
| Dividend distribution records, ledger entries, receivables/payables, reconciliation, settlement | Not built |
| Dashboard, 27 reports with Excel/PDF, documents, notifications | Partly (existing reports); the rest not built |
| Roles: Manager / Collection Agent / Accountant / Viewer presets; maker-checker | Not built (role engine exists) |
| Audit: structured before/after, reason, approval | Partly (activity log of requests); entity-level audit not built |

## Security notes
Authorization is enforced in the backend for every route. Open items: structured approvals (maker ≠ checker), idempotency keys on
payments and payouts, MongoDB transactions need a replica set (deployment unknown: design uses unique indexes + idempotency keys and
uses transactions when available).

## Phases (each: tests, regressions, backend + frontend integration, permissions, report)
1. **Group configuration and calculator**: 1a calculator + interest engine API (done); 1b group settings (`ChitGroupSettings`, versioned) ;
   1c calculator and configuration screens.
2. Members and enrolments (more members than months). 3. Contribution schedules and collections (allocations, idempotency, reversals).
4. Advances, excess and shortage. 5. Auction events, multiple winners, bids, rules. 6. Commission, interest and dividend on auctions
(snapshots). 7. Payouts and funding validation. 8. Member ledger and reconciliation. 9. Extended auction period. 10. Reports and final
settlement. 11. Roles and audit. 12. Testing and deployment documentation.
