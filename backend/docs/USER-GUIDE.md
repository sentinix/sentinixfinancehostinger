# User guide (Chit)

For the owner and staff. Screens are under **Chit** in the side menu: Groups, Monthly auction, Collection and Payments report. What you see depends on your role; if a button is missing, your role does not allow it.

## Roles in one line each

* **Owner:** everything, including users, roles and configuration.
* **Manager:** starts at Cash Management; runs auctions, payouts, loans, Investor Borrowings, Profit & Loss, TDS, agent handovers and day closing. An earlier date needs the Owner's approval.
* **Cashier:** starts at Chit Collection; enters today's Chit and Finance receipts, Not paid remarks and Varavu / Outward. Cannot see profit, TDS, investors or partner accounts, and cannot change an earlier day.
* **Accountant:** reads Chit groups and reports; expenses and reports.
* **Collection Agent:** sees Chit groups, collections and receipts.
* **Viewer:** looks, never changes.
* **Finance & Chit Admin:** everything in Finance and Chit, their settings and expenses, and their staff's users and roles.
* **Finance Manager:** runs Finance day to day.
* **Finance & Chit Collector:** records Finance and Chit collections and prints receipts; corrections go to the admin.

Each admin sees, adds and changes only the people and roles whose permissions they hold themselves.

Owner, Manager and Cashier are fixed. The Owner gives people logins under **Users & Roles → Users**, and can make or change other roles on the **Roles** tab. A person signs in with a username, email or phone number.

## Field agents without a login

**Users & Roles → Field Agents**: add the name, phone and route. The name is then offered under "Collected by" in Chit and Finance. Make a person inactive when they leave; old receipts keep their name.

## Authenticator app for the Owner

1. Install Google Authenticator on your phone.
2. Open **My account → Enable Authenticator 2FA** and scan the QR code.
3. Type the 6-digit code and choose **Turn on**.
4. Save the 8 recovery codes on paper, away from the phone. Each one works once if the phone is lost.

From then on, signing in asks for the password and then the code.

Each Owner does this in their own login with their own phone. If one Owner loses the phone and the recovery codes, the other opens **Users & Roles → Reset authenticator** beside their name. Always use your own login: approvals, payouts and partner entries show the name of the Owner who made them.

## Light and dark colours

The round moon / sun button beside the business name changes between light and dark on that phone or computer. **My account → Colours** (also on the sign-in page) has **Auto / Light / Dark**. Auto keeps a phone light from 6 am to 6 pm so it can be read in bright sun; at other times, and on a computer, it follows the device's own setting. Printing, PDFs and receipts always use the light colours.

Each business has its own colour for its dot, its open menu item, its chosen tab and its buttons: **Chit** emerald, **Finance** gold, **Property** blue, **Cash Management** teal, **Expenses** rose. In the Chit screens the buttons that take money are gold.

## Everyday chit work

No group has to be opened first. The row at the top of every Chit screen (the bottom bar on a phone) opens each job:

* **Chit home:** the pool value, today's collection and what is pending; the next auction with the days left; the auctions to record and the winners to pay, each with a button that opens its form; the active groups; and every member's base due, dividend, net payable and status for the latest auctioned month, with Collect or Receipt. Tap a group to see only its members.
* **Collect money:** **By member** takes one payment and shares it over the member's groups (**Fill the full dues** enters everything owed); **By group** lists every group with what is pending.
* **Passbook:** search a member by name or phone and see, group by group, what they paid, their dividends and receipts. **WhatsApp** and **SMS** open a statement ready to send to their number; **Log receipt** opens Collect for them. The **Auction** tab shows whether they can bid and what they would receive at a bid, less what they owe in that group. Field Collectors see it too.
* **Auction:** **Record auction** opens the entry form on the right group and month.
* **Bidding room:** **Enter auction room** on Chit home (or **Open bidding room** on a group's auction screen). Choose the member, enter each bid as it is called, and the dividend and payout show at once by the group's usual rules. The first bid is at least the commission, and each next one must be higher. Members who already won, or owe bad debt, cannot bid. **Declare the winner** records the auction with its bids; what the winner already owes in that group can be taken off the payout. Then pay the rest in **Pay winners**. An unfinished room's bids stay on that device only.
* **Pay winners:** every payout still to make, in all groups; **Pay** opens the payout form in the list.
* **Reports & Cash Tally:** every Chit report on one page, in four tabs (old bookmarks still open the right part).
  * **Day Summary & Cash Tally:** cash in hand, the bank / UPI balance, collections and payouts of a day (tick **Several days** for a period), the balances day by day and every entry in order. Type the cash counted to check it at once. **Print / PDF** gives a register with three signature lines. **Agent EOD Cash Handover** opens the note count. The Collection sheet, Daily summary, Collection report and Payments report are beside it.
  * **Group & Advance Statements:** Advance Report (choose Daily, Weekly or Monthly payers), Auction Report and Individual Group Report.
    **Individual Group Report** (also a tab inside every group) is the office's 13-column sheet: choose the group and the auction cycle to see every member's payable, profit, shortage (**Pending**) and money paid ahead (**Excess**), with a TOTAL row, **Export Excel (.csv)** and **Print / PDF**.
  * **Profit & Company Fund:** the money available, then what each group earned: commission, late fees, company auctions, other income. Tap a group for its months.
  * **Approvals & Corrections:** past-date requests (the Owner approves or rejects), and the entries already edited or reversed.
* **All screens** lists every other Chit screen and report. Inside a group, the tabs switch between its auction, collection, members, month sheet and payments.
* **Late fee (optional):** off until the Owner turns it on under **Group settings** of a group (days to pay after the auction, grace days, a fixed amount or a percentage). A receipt after the member's last day then shows **Apply Late Fee**, already ticked; untick it to skip the fee on that receipt. To give one member more time, press **Extra days** beside their name in the group, or in their passbook; **+5d Grace** then shows beside their due date.
* **Daily, weekly or monthly payment:** choose it beside the member's name in the group (or while adding them). **Collection** then lists everyone to collect from, with tabs for All Members, Daily, Weekly and Monthly. **+ Collect 2 Days (₹760)** opens the receipt with everything missed filled in; choose Cash, UPI or Bank and save. Any other amount can be typed. 30 or 26 collection days are set under **Group settings**.

## The life of a chit group

1. **Create the group.** Groups → **+ New group**: name, number, chit value, starting date, number of months and the auction day of the month. The auction dates and the ending date are worked out.
2. **Members.** Add people by name and phone, or import them from Excel (duplicates by phone are caught). One person can be in several groups. The company is a member too.
3. **Monthly auction.** Each month choose the type:
   * **Auction:** the winner and the auction amount; commission, dividend, net payable and each member's share are worked out.
   * **Company chit:** no auction; the company's own place takes the full chit value and every member pays the full share.
   * **Last month:** no auction; the commission % and interest % are taken off what the winner gets, and both are company income.
   Each place wins once. The company's own place wins once, and each place it took over from a member who left wins once more, by auction only.
4. **Collect.** Collection → choose the month → **Collect**. Several payments add up. A shortage left in an earlier month is shown on the month being collected ("Earlier short ₹2,600 (month 3) · total pending ₹51,600"), and **Collect** starts at the whole pending amount: it pays the oldest month's shortage first, then this month, on one receipt. Deleting that payment takes off every part. An excess can be moved to the next month or to another group of the same person. All money collected goes to a chit; anything extra is an advance there. Nothing is held with the member. Print a receipt for each payment.
5. **Mistakes.** Never delete. Reverse a payment, an auction or a payout with a reason; the original stays on record marked reversed.
6. **Pay the winner.** Monthly auction → **Pay out**, in one go or in parts, never more than the net payable.
7. **A member leaves.** Discontinue: everything they paid passes to a company seat in their place and is refunded to them (pending, then paid). Winners cannot leave.
8. **Next round.** When the months are over, the group can run again as the next round with the members chosen.

## Reports

**Month sheet** shows one group's month the way it is written on paper: a row for each day since the last auction, a column for each member, the day totals, and at the foot each member's total, the amount due and the balance (short or excess). Print it or save it as PDF or Excel.

Payments report shows each group's months, members, grid, history, payouts and profit and loss, each member's statement, and the profit and loss of every group. Every list can be printed or saved as PDF or Excel.

## Cash Management (actual cash in hand)

**Cash Management → Actual cash in hand** shows the cash physically in the office for a day, worked out only from money that really moved in cash.

1. The first time, someone who approves cash counts the drawer and enters the **opening physical cash** for that day.
2. Collections, payouts, refunds, company auction money and expenses already entered in the app are counted from there when they were in cash. Do not enter them again. Enter here only cash that is in no other screen: other cash received, cash paid, cash expenses, cash taken to or brought from the bank.
3. A record saved without a payment mode appears under **To verify**: say whether it was cash, UPI or bank. It is counted once.
4. At the end of the day, count the cash and enter it. The screen shows the surplus or shortage. An approver explains any difference and approves the day; the next day opens with that count.
5. An approved day never changes by itself. If something was missed, reopen the day with a reason, then count and approve again. The earlier count stays in the history.

**Agent cash handover** is for the evening counter. It lists everyone who collected chit money on the day. Choose the agent, enter how many notes of each kind there are, and approve with your own sign-in password. A shortage or extra needs a reason. An agent can count and send their own cash from their phone (**Hand over cash**), but nobody can approve their own. Approving does not add to the office cash: each cash receipt is counted there when it is saved.

**Daily cash transactions** lists every move (filter cash, UPI, bank, to verify); **Cash reconciliation history** shows each day with opening, receipts, payments, expected, counted, difference, who counted and who approved, and a month-by-month summary with each scheme's cash.

## Finance (monthly interest)

Choose **Finance** in the side menu. Its screens: **Dashboard, Borrowers, Loans, Collections, Pending Dues, Borrower Ledger, Reports, Settings**.

The **Dashboard** has four figures (Principal Still Out, Monthly Interest Expected, Overdue Interest, Collected Today) and every borrower, the latest payer first. **Collect** opens with the interest filled in; add the principal returned, if any, and save. **WhatsApp** opens the reminder ready to send. **+ Give New Loan** asks for the borrower, the amount and rate, and the security. The other figures are under **More figures and charts**. **Collections** opens on the borrowers who have to pay now, with the same Collect and WhatsApp buttons, and lists what was received today.

1. **Add a borrower.** Borrowers → **Add Borrower**: name, shop number, phone. The client number (CL-0001…) is given automatically. The same phone cannot be added twice; the screen shows who already has it. An approver can still add a second client with that phone, with a reason, and can merge two records of the same person.
2. **Give a finance amount.** Loans → **Give New Loan**: choose the client (search by name, shop or phone), the amount, the date, the rate and the interest method. The preview shows the interest for each month before you save. Save it as a draft, send it for approval, and an approver presses **Confirm disbursement**. Until then it is not counted as outstanding.
3. **Interest** is charged automatically on each due date, once. Each charge shows how it was worked out (principal × rate × period).
4. **Collect.** Collections → press **Collect** beside the borrower → check the amount → save. For another date, a full settlement or a split by hand, open the full form from that window. Choose *Interest and principal* (interest first), *Interest only* (anything extra is kept as an advance and used for the next interest), *Principal only*, *Choose the split* or *Full settlement* (the amount is filled in and the transaction closes). The split and the new balance are shown before you confirm. Print the receipt.
5. **Mistakes** are reversed with a reason, never deleted: a payment (Finance: reverse), an adjustment, or a disbursement entered by mistake (while nothing is paid). A draft is cancelled.
6. **Pending Dues** lists upcoming dues, dues today, overdue interest, overdue principal, transactions nearing maturity and closed ones, with quick links to the ledger and to record a payment. Add a follow-up note with a date to call again.
7. **Borrower Ledger** shows every entry in date order with the running principal, interest, advance and total pending; filter by transaction and dates; print or download the statement.
8. **Reports** has 26 reports in six groups; each has date, client, transaction, status and payment-method filters where they apply, totals, Excel, PDF and print.
9. **Settings** holds the defaults for new transactions (rate, method, due day, grace days, rounding), the payment allocation order, numbering prefixes and the cash book's opening balances. Changing a default never changes an existing transaction.

Finance roles: **Finance Manager** (everything in Finance), **Collection Staff** (records payments and receipts), **Read-only Auditor** (sees everything, changes nothing). Accountant and Viewer can read Finance and its reports.

## Investor Borrowings

Choose **Investor Borrowings**, just below Finance, for money your business borrowed from outside investors.

1. **+ Record Investor Borrowing (Money In).** Name, phone, PAN, payout schedule (**Monthly (Every 30 Days)** or **Daily**), amount, rate, start date, cash or bank, and the note or cheque you gave. The money is added to Cash Management.
2. **Pay Interest / Return Principal** on the investor's row. The interest due and the TDS are filled in; change them if needed. Type an amount under **Principal returned** to give back part of the money, or tap **Return all**.
3. The interest goes to Profit & Loss and the TDS to TDS Payable by themselves. Do not enter the same interest in Expenses.
4. **Transactions** lists every rupee in and out with the investors. Choose the investor, type, mode or dates, then **Print** or **Export Excel (.csv)**.
5. **Investor Ledger** (or **Ledger** on a row) is one investor's passbook: interest due and paid for each 30 days, principal returned, TDS. **Print A4 Statement** prints it or saves a PDF; **Send Statement (WhatsApp)** shows the message first, and you press send in WhatsApp.
6. **Edit** and **Delete** are on every row of Transactions and the Ledger. Edit opens the payment as it was entered; the balances, cash or bank, TDS and Varavu & Outward follow. Delete asks for a reason and keeps the entry under **Show reversed**.
7. **Edit Details** changes the name, PAN, phone, amount, rate, schedule or security. For a new rate, choose the day it counts from.
8. The Owner's changes are made at once. For an earlier date, anyone else gives a reason and the change waits in **Approvals (Past dates) → Investor Borrowings**.

Only the Owner sees this menu until you give the permission to a role on the Roles screen.

## Chit + Finance Ledger

Menu → Common to all → **Chit + Finance Ledger**. The buttons at the top (**All, Chit only, Finance only**) apply to every tab and to what is printed.

1. **Client Details & Print.** Choose a client to see their chits, loans, total exposure and every due and receipt in date order. Look at the total exposure before releasing prize money. **Print for Customer** gives one A4 statement: chit passbook, loan schedule and TDS.
2. **Client Directory.** Everyone's totals. **Open & print** goes to the client. A yellow box asks when a chit member and a Finance client share a phone number under different names: choose **Same person, join** or **Different people**.
3. **Dues & Shortages.** Who is overdue in chits and loans. Members who took the auction and are not paying come first, in red, with their guarantor.
4. **Profit & Loss.** For any dates. **Total company income** is chit foreman commission, finance loan interest and fees, and late fees. Other chit income stands below it, then the expenses, then the net profit: combined under All, one business's own under Chit only or Finance only. In **Expenses**, choose **For**: Chit, Finance or Common (shared). Common ones count only under All. Use the categories agent commission, salary and bank charges so they land on the right line. Also opened from Chit → Reports & Cash Tally and Finance → Total Income & P&L.
5. **TDS.** One register for the company. Record TDS you deducted (agent commission, interest, contractor, professional) and TDS others deducted from you, each marked Chit, Finance or Common. Common ones show under All. Under All, one challan can settle entries of both businesses. **Add** or **Change** beside the company TAN and PAN puts them on the page and its prints. It is a register: the loan itself is not changed. Also opened from Chit → Reports & Cash Tally and Finance → TDS (26AS).
   - **Auto-Suggested TDS** (above the list) looks through the Expenses, Finance expenses and Finance receipts between **From** and **To** for TDS not in the register yet, one financial year at a time (**All Years** is 2019 to today): commission over ₹20,000 or interest over ₹10,000 paid to one person in the year (₹15,000 and ₹5,000 up to FY 2024-25), and interest over the same limit received from a company, firm or borrower with a TAN. **Approve & Add to Register** saves it as shown, **Change first** opens it in the form (to add the PAN, for example), **Dismiss** takes it off the list (it can be brought back under Dismissed). Always fill **Paid to** in Expenses: a payment with no name cannot be counted.
   - **Records in the app** (here and under Profit & Loss) shows how many auctions, collections, loans, receipts and expenses are entered, their first and last date, and how many fall in the chosen dates. Look here when a figure is ₹0. It also warns about records whose date cannot be read.
   - The TDS is worked out as you type the gross amount or the rate. When the PAN is blank a warning offers 20%.
   - When a borrower cuts TDS from their interest, type it under **TDS deducted by borrower** while collecting in Finance. Type only the money you got as the amount received: the TDS clears the rest of that interest and comes up here to approve.
   - To mark a borrower as one who cuts TDS, add their TAN with **PAN and TAN** on Client Details & Print.
   - **Record challan**: tick everything one bank deposit paid, type the BSR code, serial number and date, add any late interest or fee, and save. All ticked entries become Paid. **Undo challan** takes the whole deposit back.
   - **Check Form 26AS / 168**: choose who deducted, type their TAN and what the form shows (0 if it is not there yet). The app shows Matched, Mismatch or Pending filing, with the difference.

## Audit trail

Activity → **Audit trail** shows who did what, to which record, when and why. Filter by user, action, record, dates, or text. Click a row for the before/after values. Download a CSV of the latest matches. Nobody, including Owner, can edit or delete these records.

## Things the system will not do for you

It does not guess financial rules that have not been decided (see `docs/business-rules.md`, "Still open"). It does not delete financial records. It does not allow a change your role has no permission for, even if you call the API directly.
