# Testing

## 1. Automated tests

| Where | Command | Notes |
|---|---|---|
| Backend | `npm test` | Needs a MongoDB. Set `TEST_MONGODB_URI` (default `mongodb://127.0.0.1:27017`). Every test file builds and drops its own throwaway database `nellai_fruits_test_<file>`, so a real database is never touched. |
| Frontend | `npm test` | Pure logic tests (`node --test`), no browser or server needed. `npm run build` must also pass. |
| CI | GitHub Actions on every pull request | Backend CI runs the full suite on MongoDB 7 and posts failing test lines on the pull request. Frontend CI runs tests and the build. |

Run one backend file: `node --test test/chit-book-api.test.js`. Files that need no database run anywhere: `money`, `audit-catalog`, `chit-auction`, `chit-member-pay`, `chit-report`, `chit-dues`, `chit-book`, `tenancy-plugin`, `finance-interest`, `chit-sheet`, `chit-company` and `veg-book`.

### What each area is tested for

| Area | Backend tests | Frontend tests |
|---|---|---|
| Money in paise, rounding | `money.test.js` | `chit-book.test.js` |
| Chit menu: groups, rounds, members, Excel import | `chit-book.test.js`, `chit-book-api.test.js` | `chit-book.test.js` |
| Chit auctions (figures, company chit month, last month, winners, reversal, payouts) | `chit-auction.test.js`, `chit-book-api.test.js` | `chit-book.test.js` |
| Chit month sheet (each day of a month for each member, day totals, due and balance) | `chit-sheet.test.js`, `chit-book-api.test.js` | `chit-sheet.test.js` |
| A reversed (deleted) payment changes no figure on any Chit screen or report | `chit-reverse-everywhere.test.js` | |
| Field Collector logins (only payments and dues, per business) | `collector-login.test.js` | `collector-login.test.js` |
| Chit Discontinued: the company member takes the place without being in the group; removing a member with payments or a win is refused | `chit-book-api.test.js` | |
| Chit Discontinued: giving the place to a member who joins later (from no replacement or from the company seat), and taking it back | `chit-book-api.test.js` | |
| Chit Discontinued: handing over less than the refund (the rest kept by the company as income) | `chit-book-api.test.js` | `chit-analysis.test.js`, `chit-book.test.js` |
| Chit excess members ticked in Collection: their excess total in Collection, the Final report, and taken off cash in hand (Full report, Daily summary, Profit by chit / Company fund) | `chit-final-report.test.js` | `chit-full-report.test.js` |
| Chit Collection: figures brought forward from earlier months and the total from the start of the chit | `chit-book-api.test.js` | |
| Chit Group dues, with the as-of date, the months-from range and one group | `chit-book-api.test.js` | |
| Chit bad debt collections as lines for the Collection report (up to a day) and the Day report (one day, cash and account apart); cancelled debts and reversed entries left out | `chit-bad-debt-lines.test.js` | `chit-bad-debt.test.js` |
| Chit money collected on or after a month's auction date goes to the month being collected (never that month's shortage unless chosen on purpose); the payments already entered that way found for the one-time move | `chit-after-auction.test.js` | – |
| Chit Bulk move (a month's payments collected in the dates chosen, less what was moved already; moved together and undone together) | `chit-bulk-move.test.js`, `chit-book-api.test.js` | – |
| Chit automatic moves (the excess of a finalized month moves to the next month by itself, an advance pays an earlier short month first, never out of the last month, for ticked excess members or what someone undid; the same through the API, reversing the auction brings it back) | `chit-auto-moves.test.js` | `chit-book-api.test.js` |
| Chit bad debt (money owed from completed chits: register, collect, reverse, Final report shortage block and collected line, auction blocked before the last month) | `chit-bad-debt.test.js` | `chit-final-report.test.js` |
| Chit extra auctions (two or more auctions in a month: cash in hand entered for an extra winner, off the Final report from the next day, paid back through the month with no winner, Collection report agreeing, reverse) | `chit-cash-in-hand.test.js` | `chit-final-report.test.js` |
| Cash Management, Actual cash in hand (only confirmed cash: pending payouts, unpaid dues, UPI and bank never add; a record with no payment mode verified once and counted once; opening, daily count, surplus / shortage, approval, reopening with its history, carry from the verified count, cash to and from the bank, pending entries, monthly and scheme figures, permissions; the Final report unchanged) | `cash-in-hand-calc.test.js`, `cash-in-hand-api.test.js` | `cash-in-hand.test.js` |
| Property management (properties, renters, monthly and daily agreements with maintenance, deposit and rent receipts, pending, move-out settlement, repair expenses, reports, permissions) | `prop-api.test.js` | `prop-book.test.js` |
| Past dates and edits (Chit: only the Super Admin changes or reverses groups, members, auctions, payouts; the Chit admin corrects today's payments; an earlier day needs a Super Admin approval for that date, usable that day by the one who asked; collectors today only. Vegetables: the same past-date rule; the counter today only) | `past-date.test.js` | `veg-api.test.js`, `veg-roles.test.js` |
| Vegetables day sheet (Sales entry lines with the farmer, no load first; Patti rate fixing with average rate and Patti weight / rate 1 and 2; Credit bill one per customer per day with opening balance; bill delete and Patti cancel free the lines; never billed or in a Patti twice; arrival sales at two prices come out as one line at the average rate) | `veg-day-sheet.test.js` | `veg-api.test.js` |
| Chit Final report (month collected since the auction, excess, discontinued places, company-taken auctions, dues, total = left − dues, grand total = total − that day's payouts); auctions taken by the company (kept payout, paying later winners from it, safeguards, marking an existing auction and undoing it) | `chit-final-report.test.js` | `chit-final-report.test.js` |
| Chit Full report (day's chain collection − dues − payout, excess payments then company fund, excess, shortage after auction and its funding, company auctions, common fund, checks) | `chit-full-report.test.js` | `chit-full-report.test.js` |
| Chit company auctions ("Is company" member, several wins, settlement entries, allocation, interest, realized / expected loss, reports, upgrade of the one-win index) | `chit-company.test.js`, `chit-company-api.test.js` | `chit-company.test.js` |
| Chit collection, receipts, reports, profit and loss, discontinuing | `chit-report.test.js`, `chit-book-api.test.js` | `chit-book.test.js`, `chit-export.test.js` |
| Collect from a member over several groups, excess held with the member, dues and shortage | `chit-member-pay.test.js`, `chit-book-api.test.js` | `chit-member-pay.test.js` |
| Dues calculation: Auction Pending and Not Due Yet months, gross due, advances, net outstanding, the same figures on every screen | `chit-dues.test.js`, `chit-book-api.test.js` | `chit-insights.test.js` |
| Finance interest engine: flat, outstanding-principal and daily methods, part months, month ends, leap years, rounding, rate changes, maturity; balances, first-in-first-out overdue, payment allocation, ledger running balances | `finance-interest.test.js` | `finance.test.js` |
| Finance through the API: clients (duplicates, merge, status), approval before the money counts, interest charged once per period, interest-only / principal / combined / advance payments, double submission, backdated repayment recalculation, reversal, full settlement and closure, term changes, charges and waivers, dues, dashboard and reports reconciling with the ledger, cash book, profit and loss, permissions | `finance-api.test.js` | `finance.test.js` |
| Vegetables Split Patti (a load under one farmer's name held other farmers' goods: part of the Patti split to their Pattis with their own commission and deductions, each farmer owed their share, the first Patti never below what is paid on it, its split rows kept, deleting a split gives it back) | `veg-split-patti.test.js` | `veg.test.js` |
| Vegetables wholesale figures: quantities in thousandths, Patti shortage / rejection / accepted / charges by who bears them / landed cost shared by amount, invoice discounts, tax, round-off and revenue per line, FIFO, stock as the sum of movements, the tray ledger | `veg-book.test.js` | `veg.test.js` |
| Vegetables wholesale through the API: masters, transport, Patti draft / inspection / confirm / rate correction / cancel / rejected let in, FIFO invoices never oversold (simultaneous too), negative-stock override, distribution billed once without deducting twice, buy & deliver at once (Patti and deliveries in one form), short and returned at delivery, invoice cancellation, customer returns with inspection, vendor returns, wastage, transfers, opening stock, day-end count, carryover and lock, trays, payments and dues, expenses, reports agreeing with the records; every batch's movements add up to its stock | `veg-api.test.js` | `veg.test.js` |
| Vegetables customer follow-up alert levels (HIGH after more than 3 days without money or over the credit limit, WATCH when close to the limit or 2–3 days) | `veg-followup.test.js` | – |
| Vegetables Retail bill sold by the box from a load (boxes counted as the quantity, rate per box) | `veg-retail-box.test.js` | `veg-retail.test.js` |
| Who may do what: Super Admin, the Finance & Chit module and the Vegetables module kept apart (routes, users, roles, activity log), each module's admin, manager, purchase and sales staff and collectors, the Finance Admin role upgrade | `veg-roles.test.js` | – |
| The first Vegetables screens' lots and bills carried over to Pattis, batches and invoices, once, with the same stock and balances | `veg-migration.test.js` | – |
| Roles, permissions, audit | `auth.test.js`, `audit-catalog.test.js` | `audit-trail.test.js` |
| Documentation stays true | `docs.test.js` | – |
| Reports and cash flow | – | `cashflow.test.js` |
| Older businesses and shared services (daily collection, expenses, masters, state, delete password, organisations) | `collect.test.js`, `void.test.js`, `thandal-edit.test.js`, `expenses.test.js`, `masters.test.js`, `state.test.js`, `delete-password.test.js`, `tenancy.test.js`, `tenancy-plugin.test.js` | `thandal-collect-days.test.js`, `thandal-loan.test.js` |
| Backup, restore, data | `backup.test.js`, `data.test.js` | – |

### Rules every new change follows

* Money is integer paise; the server decides every figure, the browser only displays it.
* No financial record is deleted; mistakes are reversed with a reason, and the reversal is audited.
* A feature is finished only with backend, frontend, validation and tests.
* A bug fix starts with a test that fails for the bug.

## 2. Manual smoke test after a release (10 minutes)

Use a test group, not live data, or a copy of the database.

1. `GET /api/health` answers `{"ok":true}`.
2. Sign in as Super Admin. Roles shows Super Admin, Manager, Accountant, Collection Agent, Viewer.
3. Chit → Groups → **+ New group**: create a group in the three steps (3 months, commission 3%, each new bid up by ₹2,500; **Minimum bid** fills in the commission amount, follows it, and can be raised), then add 3 members (or import them from Excel). In the bidding room the commission is filled in and a raise below ₹2,500 or a first bid below the minimum bid is refused. An auction below the commission is refused, except when **Taken by the company** is ticked: it then saves with no dividend, and the commission is only the auction amount. On step 3 (and in Group settings) **Auction dates** can each be changed: a date moved past the next month's takes the later months along, the last one is the group's end, and the first auction of a long past month is dated its own date.
4. Monthly auction: record month 1 as a company chit and month 2 as an auction; the figures match the calculator.
5. Collection: collect a part payment and a full payment; print the receipt; move an excess to the next month.
6. Reverse the part payment with a reason; the member's balance returns.
7. Pay out: the amber guarantor banner shows and the payout is refused until a guarantor is recorded and verified (a group with the check on: it is off for a new group until ticked, a next round keeps its group's choice, and the Super Admin can turn it off in the banner). Then record the winner's payout in two parts; a third over the net payable is refused.
8. Payments report: the group's months, members, history, payouts and profit and loss agree with steps 4–7.
9. Activity → Audit trail: steps 3–7 appear with the right user, action and reason.
10. Sign in as Viewer: the same group is visible, no buttons that change anything, and a direct API write (try `POST /api/chit/groups`) answers 403.

### Finance smoke test (10 minutes, on a copy of the database)

1. Finance → Clients → **Add Client** (name, shop number, phone). Adding the same phone again is refused and names the existing client.
2. **Create Finance Transaction** for the client: ₹1,00,000, 2% a month, flat, given today; check the preview shows ₹2,000 a month. Save as draft, send for approval, then **Confirm disbursement** as an approver.
3. Collections: find the client by shop number, choose the transaction, record ₹2,000 interest only; print the receipt.
4. Record ₹10,000 “Interest and principal”; the preview shows the split; the principal outstanding drops.
5. Reverse the ₹10,000 payment with a reason; the balances return; Activity shows who did it and why.
6. Client Ledger: the running balances end on the client's figures; print the statement.
7. Pending Dues and the Dashboard show the same pending interest and principal as the ledger.
8. Reports → Principal outstanding and Daily collection totals match the Dashboard; export to Excel.
9. Collections → **Full settlement**: the amount is filled in; confirm it; the transaction is Closed.
10. Sign in as Read-only Auditor: every Finance screen opens, nothing can be changed, and `POST /api/finance/clients` answers 403.

## 3. Acceptance checklist by role

| Role | Must be able to | Must not be able to |
|---|---|---|
| Super Admin | everything, including users, roles, configuration, final settlement | edit or remove audit records; edit the Super Admin role |
| Manager | Chit groups, members, auctions, collections, payouts, reports | manage users or roles |
| Accountant | read Chit groups and reports, expenses, reports | create groups, record auctions, collections or payouts |
| Collection Agent | see Chit groups, collections and receipts | change groups or auctions, record collections or payouts, see the audit trail |
| Viewer | read permitted records and reports | any change (the API answers 403) |
| Finance Manager | Finance clients, transactions, approvals, term changes, collections, reversals, reports | users, roles, settings (unless also given) |
| Collection Staff | see Finance records, record payments, print receipts, follow-ups | create or approve transactions, reverse payments, reports |
| Read-only Auditor | read every Finance record and report, the activity log | any change |
