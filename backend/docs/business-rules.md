# Auction chit: business rules and decisions

> **The old "Auction chit" business was removed** (October 2026): its screens, API and records are gone, and the **Chit** menu replaced it. The sections below about auction chit groups, contribution schedules, events, advances, transfers, exits, takeovers and payouts describe that removed system and are kept only as history. The Chit menu's rules are under *The simple "Chit" menu*.

> **The Interest ledger, Investors and Outside investment (chit ledger) businesses were removed** (October 2026): their screens, API, permissions and records are gone (their collections are dropped once on start-up; the activity log keeps the history). The interest that stays is the Chit menu's own (the last month's interest kept as company income).

Status of the rules behind the auction chit system. **Decided** items are built on; **Open** items are not built until answered.
Money is held in integer paise (`src/services/money.js`); the core calculations live in `src/services/chitCalc.js`.

## The four numbers that stay separate
| Field | Meaning | Example |
|---|---|---|
| Chit value | Total value of the chit | ₹1,00,000 |
| Duration | Months the group runs (start month to end month) | 10 |
| Registered members | Members enrolled (may exceed the duration) | 13 |
| Calculation divisor | What the chit value is divided by | 10 |

Base monthly contribution = chit value ÷ **divisor** (₹10,000). Expected monthly collection = the sum of each enrolled
member's due (13 × ₹10,000 = ₹1,30,000). Nothing divides by the member count, and nothing assumes divisor = duration.

## Decided (defaults confirmed)
1. **Contribution method** is a per-group setting. Existing groups stay on the current method, `net_installment`
   (each member pays `(value − bid + commission) ÷ divisor`). New groups can use `gross_with_credits` (base = value ÷ divisor,
   the discount credited to members separately). Not built yet.
2. **Commission** is borne by the members by default (as today). Configurable per group: bearer (members or winner),
   type (fixed or percentage) and basis (chit value by default).
3. **Surplus** (collections above what is paid out) goes to a tracked group fund, reported, and settled at the end.
4. **Winner** keeps paying after winning and stays discount-eligible, configurable per group.
5. **Auction methods first:** manual selection (recorded with date, reason and approval) and highest-discount bidding.
   Ties: earliest bid, then an administrator's decision recorded with a reason.
6. **Late fees and penalties:** none unless the group configures them (flat or per day, with a grace period). Waivers need an
   approver and a reason. A late fee is never applied automatically without the group's setting.
   *(Chit menu, built differently at the owner's request: see "Late fee in the Chit menu". The staff member may leave it off one receipt; that is kept in the activity log.)*
7. **Approvals (maker-checker):** the person who creates an auction, payout, adjustment, waiver or settlement can never approve it.
8. **Rounding:** half-up to paise. Leftover paise go one each to members in member-number order, so allocations always add up exactly.
9. **One company only (superseded the earlier SaaS plan).** No tenant registration, subscriptions, plans or Super-Admin organization
   management are built. The tenancy layer merged earlier (`docs/tenancy.md`) stays **dormant**: everything lives in the single
   default organization, nothing exposes it, and **new models do not carry a tenant**.
10. **Deferred:** Member Portal login and payment-gateway billing.
11. **Documents** are stored in MongoDB GridFS behind access checks. Excel export (an Excel library) is added with reports.
12. **Identity data:** only a document reference is stored, never an Aadhaar or PAN number.

## How a calculation is reported
Each core calculation returns `{ calculation, inputs, settings, formula, rounding, result, validation }`. Invalid inputs give
`result: null` and a list of errors; an uneven division is reported as a warning, never hidden.

## Contribution status
`outstanding = max(0, due − valid payments − authorised credits)`; anything paid beyond the due is an advance credit.
Statuses: `unpaid`, `partially_paid`, `paid`, `waived` (only when an authorised waiver is passed in). **Overdue is a separate
flag** (still owed after the due date), so a part-paid contribution can be overdue too; `displayStatus` shows "overdue" then.

## Formulas the calculator uses (reference model; the inputs are the company's to change)
commission = chit amount × commission % ÷ 100; net payable = chit amount − auction discount; after commission = chit amount −
commission; difference = after commission − net payable (= discount − commission); dividend per unit = difference ÷ dividend
distribution divisor. Worked example: ₹10,00,000, 3%, discount ₹1,00,000 → ₹30,000 / ₹9,00,000 / ₹9,70,000 / ₹70,000 / ₹7,000.
With 13 recipients on a divisor of 10 the allocation is ₹91,000 against ₹70,000 available: the calculator flags it as
`dividend_over_allocated` (blocking) and distributes nothing by itself. The calculator only ESTIMATES; actual collection, funds and
payouts are passed in from transactions and shown separately (`result.actual`).

## Still open (nothing is built on these)
- **The 0.97% in the sample calculator.** One candidate reproduces it: (auction discount − commission) ÷ (net payable × months left) × 100
  = 70,000 ÷ (9,00,000 × 8) × 100 = 0.972%. It is **not** implemented as a rule; the engine applies only rates the company configures.
  Please confirm (or give) the real formula, base and period before any rate is derived automatically.
- **Over-allocated dividends:** when recipients × unit exceeds the difference, which rule applies (cap and share the difference, pay
  from group funds, exclude some members, or an approved manual allocation)? Until decided the system only flags and blocks.
- **Opening funds and exceptions:** what counts as "available funds" for approving a payout (contributions received − payouts − expenses,
  plus which other receipts?) and who may approve a payout that exceeds them.
- **Custom interest formulas** need an approved formula before they can be used (the engine refuses `custom`).
- Exact rule for **who is eligible** for a discount share when members have left, been suspended or joined late.
- **Maximum and minimum bid, bid increment** values and whether bids are opened to all members or only eligible ones.
- Whether a **payout can be paid in parts**, and the approval thresholds for payouts and settlement.
- The late-fee **formula** a given group will use (the setting exists in the plan; the number does not).
- Subscription **plans, prices and feature list** per plan.

## Test scenarios and their status
| Scenario | Status |
|---|---|
| A. 10-month chit, 13 members, divisor 10 | Calculation covered (`test/money.test.js`); group and enrolment flow not built |
| B. Part payment | Calculation covered; payment flow exists, persisted contributions not built |
| C. Several payments | Calculation covered |
| D. Auction calculation | Not built (needs the auction model and the contribution method) |
| E. Discount distribution | Rounding and allocation covered; eligibility and duplicate prevention not built |
| F. Duplicate auction | Not built |
| G. Duplicate payout | Not built |
| H. Tenant isolation | Started: auction chit data and users are isolated (`docs/tenancy.md`); roles, settings, audit log, expenses and the other businesses are not yet |
| I. Audit history | Payments and reversals already stay on record; the full audit trail is not built |
| J. Final settlement | Not built |

## Moving excess between groups

A member's excess in a group is the advance held for them there (money paid beyond what was due and not yet used). An approver (`auctionapprove`) can move part or all of it to the same member in another group on contribution schedules: both groups must be running (not archived or closed) and the member must be in both. The source's advance goes down, the destination's goes up, and by default the destination's dues that have fallen due are then paid from it with the ordinary advance application (oldest first). Both groups' entries carry the same transfer id.

It is internal: no cash is received or paid, so it never appears as a collection or in the cash received, and company-wide cash is unchanged. In each group it moves the funds and the actual-collection figure for excess and shortage (shown on its own line, apart from cash received), and appears in the member ledger. A repeated request with the same key moves the money once. A transfer is cancelled by a reversal that writes linked entries in both groups, never by deleting; it is refused while the destination no longer holds the money as excess (reverse the advance application there first). Needs a reason of at least 5 characters.
## One phone number, one member

A member is one person in one central record, enrolled in as many groups as needed. A phone number identifies the person: spaces, signs and the India country code (`+91`, `0091`, a leading `0`) are ignored, so the same number typed differently is the same number. A second member with it is refused ("This member already exists.") and the answer names the existing member. A database index on the cleaned number stops two simultaneous requests from both succeeding. Members saved before this rule are checked by their cleaned number too; two older members that already share a number are left as they are. Members with no phone are not compared.

## The company dashboard

`GET /auction/dashboard?from=&to=&groupId=` adds up every group from the recorded transactions. The date filter applies to money that moves (received, paid, spent, moved between groups); balances are as of today.
- **Received from members**: posted receipts (cash, UPI, bank), and the payments of older monthly-instalment groups. Reversed payments and advance applications are not cash and are left out.
- **Paid to winners**: payouts actually disbursed. **Still payable**: approved results not yet disbursed.
- **Moved between groups**: posted transfers of excess. Internal: not in received, not in paid, and company cash is unchanged by them.
- **Spent**: expenses entered as fund entries.
- **Still receivable**: instalments that have fallen due and are unpaid. It is not cash. **Not yet due** is shown apart.
- **Excess**: advances held for members. **Shortage**: member by member, what they should have paid by today less what they paid; one member's excess never hides another's shortage.
- **Available funds**: opening balances and other receipts, plus contributions, less payouts, expenses and refunds (transfers cancel out across the company). Older groups are counted in collections only, because they track no funds; the dashboard says so.

## Member exit and settlement

A member can leave a chit group. The exit never erases anything: dues, receipts, advances, auction results and payouts stay exactly as they are. Three stages are tracked
separately, each with who did it and when.

1. **The exit and its settlement statement** (`MemberExit`). Prepared by someone with Auction chit access as a *draft* with the exit date, the reason, a proposed refund and
   itemised deductions. The statement is read from the original records and kept with the proposal: what the member paid (cash received and what was applied to dues,
   month by month and payment by payment), what was due by the exit date (*outstanding*), the instalments still to come after it (*remaining obligation*, kept apart),
   the advance held, earlier advance refunds and transfers, auctions won, payouts paid and still owed. It is then *submitted*, and an approver *approves* or *rejects* it
   (a rejected one frees the member for a new settlement). A draft or submitted exit can be withdrawn by whoever prepared it or an approver; an approved one only by an
   approver, and only while no refund has been paid. There is one live exit per member per group.
2. **The approved settlement**: the proposed refund less the deductions is the *net refund*, the most that may be paid back. **The system does not decide what is
   refundable.** The chit agreement does, and it has not been given to the system, so the refund is proposed by a person and every deduction needs a name, an amount and its
   own reason (at least 5 characters). Nothing is assumed refundable and no deduction or penalty is invented.
3. **The refund payments** (`ExitRefund`), possible only after approval, in parts, each with the date, mode (Cash, UPI, Bank transfer, Other), reference, remarks and the
   user. The total can never pass the net refund (one guarded update), a repeated request with the same key pays once, and the group's funds on record must cover the
   payment. Each payment is an *other outflow* in the group's funds, linked to it, so funds and reports agree; that outflow can be reversed only by reversing the refund
   payment (an approver, with a reason). The settlement shows **pending**, **partially paid** or **completed**.

The member's advance and outstanding dues are shown separately and are **not** part of the refund: the advance stays the member's advance until it is applied or
refunded the usual way (Refund advance). After an approved exit (its date reached) the member cannot be collected from, have an advance applied or moved, or win an
auction; other members are unaffected. Cancelling the exit (an approver) makes them a member again. Dividends are not changed by an exit.

Permissions (enforced on the server): preparing, changing, submitting and withdrawing need `auction`; approving, rejecting, cancelling an approved exit and reversing a refund
payment need `auctionapprove`; recording a refund payment needs `auction` or `auctionpayout`. The existing approval policy applies: the same user may prepare and approve.

## Company takeover of a departed member's remaining contributions

When a member's exit is approved, the company may take over the member's remaining monthly contributions and pay them from its own funds. It is a separate record
(`CompanyTakeover`) linked to the member, the group and the exit, and it is an **obligation**: approving it creates the month-by-month schedule, it does not mean any money
has been paid.

- **Submitted, then approved** (an approver; or rejected / cancelled with a reason). Only an approved exit can be taken over; one live takeover per exit. The effective date
  defaults to the exit date and cannot be earlier.
- **The schedule**: each instalment month falling due *after* the effective date, at the member's own scheduled contribution for that month less what the member had already
  paid towards it (so nothing is owed twice). What the member owes up to the effective date stays the member's and is shown apart; the company never takes it over.
- **Company payments** (`TakeoverPayment`), month by month and in parts, with date, mode, reference and remarks; never past what is owed for the month (one guarded update),
  repeated requests with the same key pay once. Each is received into the group's funds once, as an "other receipt" linked to it, marked *Paid by company*. It is **not** a member
  payment: the member's contribution items, receipts, payment history and exit statement are untouched, so the same contribution is never counted as both.
- **Corrections**: an approver may correct one month's amount with a reason, never below what the company has paid for it; old and new amounts are kept. A takeover with company
  payments cannot be cancelled until those are reversed (an approver, with a reason; the receipt in the funds is reversed with it). An exit cannot be cancelled while a takeover
  depends on it. Nothing is deleted.
- **Status** is read from the lines: *submitted*, *active* (something left to pay), *completed* (every month paid), *rejected*, *cancelled*.
- Permissions (server-enforced): starting needs `auction`; approving, rejecting, correcting, cancelling an approved takeover and reversing a payment need `auctionapprove`;
  recording a company payment needs `auction` or `auctionpayout`.

## The simple "Chit" menu

A separate, self-contained menu for plain chit groups and their members. It does not use the Auction chit groups, schedules, ledgers or members.

- **Group** (`ChitGroup`): name, number (unique), chit value (stored in integer paise), starting date, **number of months** (1 to 240) and the **auction day of every month** (1 to 31). All
  are required. The auctions are worked out from them: one in each month, on the auction day (the month's last day when it is shorter), the first on or after the starting date,
  so a group starting 1 Oct 2026 for 10 months with auctions on the 10th has auctions on 10 Oct 2026 … 10 Jul 2027 and **ends on the last auction**. The ending date and the first
  auction date are stored with the group as worked out; a group made before the months were kept has its months and auction day worked out from its dates.
- **Member** (`ChitMember`): a name and a 10-digit phone number, kept as two separate fields. One person, one number: the number is cleaned (spaces, signs, +91 and a leading 0
  removed) and the same number is never added twice; trying to returns the existing person so they can be assigned instead.
- A member can be **added on their own** (`POST /chit/members`, optionally with a group) or from inside a group, and can be **assigned to several groups**; removing them from one group leaves them on the list and in their other groups. Nothing is deleted.
- **Discontinuing** (`ChitExit`): a member who has **not won** can leave a group. Everything they paid in it passes (month by month, `takeover_out` / `takeover_in`) to a **company seat** that takes their place in the group: a seat member named "<company> (for <member>)" held by the group's company member, which pays the remaining months and can win **one** auction apart from the company's own place. The **full amount they paid is refunded** by the company: recorded **pending**, then marked **paid** (date, cash / UPI / bank). A discontinuation can be undone only while the refund is pending and nothing new has happened on the seat. Seats are not listed as people.
  - **Without replacement** (`{ replace: false }`): only while the group has **more members than months** (so every month still has someone to win it). Nobody takes the place: the member simply leaves the group, no seat is made and nothing is moved. Their entries stay on record but are no longer counted for any member (collection, dues, the full report); the money stays in the cash book until the **full amount paid is refunded** (pending, then paid, as above). Undoing it puts the member back in the group with what they paid.
  - **Chit → Discontinued** (`GET /chit/exits?status=pending|paid|all`): every discontinued member across the groups with what they paid (the refund), the group and who took the place (or no replacement). **To hand over** (pending) and **Handed over** (paid) totals; **Hand over** records the refund payout (`POST /chit/exits/:xid/refund`: date, cash / UPI / bank, note), which goes into the cash book as money out.
  - **Handing over less** (`POST /chit/exits/:xid/refund { amount, keptNote }`): the amount handed over can be less than the refund (never more, never nothing); the rest is **kept by the company** (`keptPaise`, with a reason such as commission). Only the money handed over is money out (cash book, cash flow, the group's cash held, the Full report); what is kept is company income (`refundKeptPaise`, in Profit by chit, the profit and loss statement, the cash flow income and the Company fund).
  - **Giving the place to a member** (`POST /chit/exits/:xid/give { memberId }`, undo `POST /chit/exits/:xid/give/undo { reason }`): a person who joins in a discontinued place later takes it over. What the place holds (the company seat's payments, or with no replacement what the member who left paid) moves to them month by month (`takeover_out` / `takeover_in`), so their dues for those months go down by it; they take the place in the group (instead of the company seat, or added if not in it). The refund to the member who left is not changed. Not when the company seat has won an auction. It can be taken back while the person has nothing else of their own in the group (no other payment, no win); the discontinuation itself cannot be undone while the place is given.
  - **Who takes the place:** the company's member (marked "Is company") whether or not it is in the group: only its seat joins, so no extra place of the company's own (with dues of its own) is made just to take over. Any other member of the group can still be chosen. **Removing a member from a group** is refused when they have payments or a standing win in it (they discontinue instead, so their money is refunded or taken over).
  - **Dues & shortage shows a seat on its company member's card:** the seat is the same person, so its groups are listed on the company member's card, each marked with whose place it is (`placeOf`) and with its own Collect (`seatId`); the money stays apart, as the seat is its own account.
- **Rounds**: once a group's last auction date has come (status completed), it can run again as the **next round** (`POST /chit/groups/:id/renew`): a new group with the same name, number `<first number>-R2`, `-R3`…, value, months and auction day copied (each can be changed), and the members chosen from the finished round; new people are added afterwards. One next round per round, starting no earlier than the last month of the one before. Earlier rounds keep their members, auctions and payments; every round's group shows the list of rounds.
- Members can be **imported from an Excel file** (name and phone, `POST /chit/members/import`, checked first with `/import/check`, at most 1,000 rows). A number already on the list, or the same number twice in the file, is skipped and named; one row with a problem stops the whole import. With a group, the new people and those already on the list are assigned to it. The list (or a group's members) can be exported to Excel from the screen.
- Reading needs any auction permission; adding or changing needs the `auction` permission. Every change is audited.

### Auctions in the Chit menu

Each group has one auction screen where, every month, the winner and the auction amount are entered (`ChitAuction`). The figures are worked out on the server with the same sums as the owner's chit calculator, in integer paise:

- commission = chit value × commission %; difference = auction − commission; **dividend = difference ÷ the group's number of months** (the months, not the number of members; the part that does not divide evenly is shown as left over and given to no one);
- net payable to the winner = chit value − auction; each member pays chit value ÷ months − dividend.
- A month's entry has a **type**. *Auction* (the default) as above. *Company chit*: no auction; the company member takes the full chit value, with no commission and no dividend, so every member pays the full share (chit value ÷ months). *Last month* (only the group's last month): no auction; the owner enters the interest %, and the winner gets chit value − commission − interest (₹10,00,000, 3 %, 2 %: 10,00,000 − 30,000 − 20,000 = ₹9,50,000). The interest is kept by the company as income, like the commission: there is no dividend, every member pays the full share, and the profit and loss counts it under income.
- The company is a member of the group: its own place can win once (by auction or as a company chit month), and **each place it took over** from a member who discontinued can also win once, but only by auction (or the last month), never as a company chit month.
- A group may have more members than months, and a month may have **more than one auction** (one entry per winner). A person **cannot win twice** while their auction stands. There is **no auction after the group's last month**.
- A wrong entry is **reversed** (kept, with who, when and why), never deleted; the person can then win again.
- The winner's **payout** (the net payable, chit value − auction) is recorded as paid out (`ChitPayout`: amount, date, cash / UPI / bank), in one go or in parts, never more than what is still to pay. One settlement can be paid in **several payments at once** (for example bank ₹10,00,000 + UPI/GPay ₹3,00,000 + cash ₹1,95,000: `{ splits: [{ amount, mode, note }, …] }`, up to 10): each is its own payout entry with its own mode and note, all are checked before any is saved, a deduction goes with the first, and each can be reversed on its own. A payout is reversed, never deleted. An auction with a payout that stands cannot be reversed. A winner cannot discontinue. Reading needs any auction permission; recording and reversing need `auction`. Both are audited.
- Also shown, as on the calculator: **chit amount** = chit value − commission; **interest rate per month** = difference ÷ net payable ÷ the months still to run after this one (₹10,00,000, 10 months, 3 %, auction ₹1,00,000 in month 2: 70,000 ÷ 9,00,000 ÷ 8 = 0.97 %; none in the last month).

### Collection in the Chit menu

- **Moving a payment** (`POST /chit/payments/:pid/move { toGroupId?, toMonth, amount?, reason }`): a payment entered for the wrong month or group is moved, all of it or part, to another month of the group or to a month of another group the member is in. It is the usual pair of move entries (move_out linked to the payment by `fromPaymentId`, move_in where it goes), so every figure follows and deleting the move puts it back. Unlike moving an excess it may leave the month short. Never more than is left of the payment or than the member has paid for the month; the payment cannot be deleted, or its amount cut below what was moved, while a move from it stands.
- **Correcting an auction** (`PUT /chit/auctions/:aid { amount?, commissionPct?, interestPct?, date?, reason }`): a commission forgotten, a wrong amount or a wrong date is corrected on the auction itself; its figures are worked out again exactly as when it was recorded, and every member's due for the month follows at once on every screen (payments already entered stay, so members show short or excess by the difference). The winner and month stay; a reason is required; the figures before and after are kept on the auction (`edits`) and in the activity log; the net payable can never go below what has already been paid out to the winner.
- Each member owes, every month, **chit value ÷ months less the dividend of that month's first winner** (₹1,00,000 − 7,000 = ₹93,000). A month can have more than one winner (more than one auction and payout), but the dividend comes from **one auction only: the first one recorded in the month that stands**; if it is reversed, the next winner's auction takes its place. The other winners' discount after commission is not shared: the company keeps it as income (**extra winners' discount**). A month with no auction, such as the last month, owes the full ₹1,00,000.
- Money is **collected** one payment at a time (`ChitPayment`: amount, date, cash / UPI / bank); several payments in a month add up. "Everyone not yet paid" enters what is owed for each member with nothing entered. **Excess or shortage = paid − owed**, per member and in total.
- Every payment collected gets a **receipt number** `C-0001`, `C-0002`… from a counter of the organization's own (separate from the daily business's receipts); a payment from before numbering gets its number the first time its receipt is opened. The receipt (`GET /chit/payments/:pid/receipt`) shows the member, group, month, amount, how it was paid and what is still owed for that month.
- An **excess can be moved** to another month of the same group or to a month of another group the same person is in, never more than the excess. It is two entries (out of one month, into the other) that are reversed together.
- A wrong entry is **reversed** (kept, with who, when and why), never deleted.
- **Profit and loss** (in each group report, and `GET /chit/pl` for every group with totals): **money in** = what members paid (payments and old advances; moves and takeovers only shift money inside); **money out** = payouts to winners and refunds paid; **cash held** = in − out; **income** = the commission on every auction, the interest kept in the last month, the part of each dividend that does not divide evenly (given to no one), and the extra winners' discount (a month's winners after the first); **still owed** = to winners, refunds pending, and members' overdue dues. Each auction's monthly interest rate is listed. Group and member reports also list every payout.
- **One calculation for every dues figure** (`src/services/chitDues.js`; Dues & shortage, Group dues, Collect from member, Daily summary, Profit by chit, the payments reports and the member ledger all read it). A month is in one of three states. **Not Due Yet**: its auction date has not come; its share is only an **Estimated Share** (chit value ÷ months, less any dividend already recorded). **Auction Pending**: its auction date has passed but no auction is recorded, so the dividend is unknown; the full share is shown as an estimate and is **not counted** in dues, overdue, pending or outstanding until the auction is recorded. **Finalized**: the date has passed and an auction is recorded; the due is final = chit value ÷ months − the dividend of the month's first winner (more winners in the month do not change it). Recording an auction makes its month finalized and every figure follows.
- **Gross and net**: **Gross due** = the dues of finalized months. **Payments allocated** = what was paid towards those dues (per month, never more than the due). **Gross overdue** (short) = what is unpaid of finalized months, month by month. **Advance balance** = everything paid for a month that is not finalized or above a finalized month's due. **Net outstanding** = gross overdue − advance balance, never below nothing. Allocated + advance = paid, so no payment is counted twice. **Collected after the auction date.** Money goes into the month it is collected on, whatever its date: an earlier month's money is often entered later, dated the day it was collected (a rule that sent money dated after a month's auction to the next month was tried and switched off). Every entry shows the month it is for. A one-time move of every group's payments already entered after their month's auction was tried and then undone everywhere, once (an earlier month's money is often entered later, with the day it was collected): its entries are kept as reversed, and the payments stay in the month they were entered for. **A whole payment moved to another month of its own group is re-filed there**: the payment itself (its receipt, Edit and Delete) is listed in that month and not in the month it left, with each re-file kept on it (`refiles`: from, to, who, when, why). Part of a payment, or a move to another group, is still a pair of move entries. Moves of whole payments made before this were re-filed once, on upgrade (their move entries kept as reversed). **Bulk move** (Collection page, `chitWrite`): many members' payments entered in one month that belong to another (for example next month's collection sitting in the month before) are listed by month and collection dates, to move to another month of the group or to a month of another group (only members who are in that group too; the rest are left out and counted) (member, date, receipt, what is left of each), ticked or unticked, and moved together as ordinary moves sharing one `bulkId`; a payment dated an earlier day still needs that day's approval (skipped and named). **Undo this bulk move** puts the whole lot back; Delete on one move puts back that one. An advance **paid ahead before an earlier month's auction date** is applied **on its own to that month's shortage** in the same group: once the earlier month is finalized and short, it pays that shortage, oldest short month first, taken from the earliest later month (for example money paid for month 4 before month 3's auction was recorded). **Money collected for a later month on or after the earlier month's auction date stays in the month it was collected for**: the earlier month stays short (it can be moved by hand). Each part is a move made by the system (`auto`, note "Applied to month N shortage"), worked out again from the payments every time a group is read, so deleting or changing a payment takes its moves with it; deleting such a move by hand keeps it from being made again for those months. An advance is never moved to another group on its own: that needs the explicit **Move** action (`POST /chit/groups/:id/collection/:month/move`), which can move the whole advance of a month that is not finalized, or the part above a finalized month's due. The **estimated future dues** (Not Due Yet) and the estimated share of Auction Pending months are shown apart and are in no total.
- **Reports** (`GET /chit/groups/:id/report`, `GET /chit/members/:id/report`): for every month and member, owed against paid; only **finalized** months count as due (see above), and the gross due, allocated, gross overdue, advance and net outstanding are shown separately. Moves count in the month they land in. The history lists every entry, reversed ones too (they never count). Someone removed from a group owes nothing more there, but their payments still show.
- Amounts typed in the earlier "Advance paid" box (`ChitAdvance`) are kept as a payment called "Advance", once, the first time the month is opened.
- Reading needs any auction permission; collecting, moving and reversing need `auction`. Every one is audited.

### Collect from a member, dues

- **Collect from member**: one amount received from a person is split over months of **any of their groups** (e.g. ₹15,000 from a member of a ₹10,00,000 and a ₹5,00,000 chit: ₹10,000 to one, ₹4,000 to the other). The screen suggests the split, oldest unpaid month first; the amounts can be changed. One receipt (C-…) covers the whole amount and lists the split.
- **Nothing is held with the member.** All the money received goes to the chits: due months first, oldest first across the groups, then one month ahead in each, then an advance in the running chit whose next month comes first. An amount not put in any chit is refused. A month's excess can be moved only to a month of a group.
- **Old held amounts** (`ChitWallet`, from before this rule) stay on record and in the cash totals. They are shown as "Old amount not in any chit" while there are any, on Dues and on the member's Collect screen, where one button puts them in the chits (used before the new money).
- In a group, an old held amount used there counts as money from the member (`credit_in`), and a month's excess moved out to be held (old entries only) counts against it (`credit_out`). The profit and loss of every group shows the old amounts still not in any chit.
- Reversing any part of a collection reverses all of it. It is refused when an old amount it left outside the chits has already been put in a month: reverse that first. Reversing the use of an old amount puts it back on record as not in any chit.
- Correcting a part of an old receipt that left money outside the chits: raising it takes from that money first; lowering it gives back only what such a correction took, and the rest lowers the total.
- **Dues and shortage**: for each member, every group they are in, month by month: owed, paid, and **short** (the gross overdue: what is unpaid of a finalized month), with the advance, the net outstanding and any old amount not in a chit. A list of every member, the most short first.
- **Day report, Collection sheet** (`GET /chit/day?date=`): the day's collection sheet to submit: one row per member who paid that day, in the order they first paid, with **Cash** and **Account** (UPI and bank together; split in the Excel file), and the totals. Money collected in a group and money collected from a member (including what was kept with them) both count; reversed entries and held excess used do not. Optionally the members of running groups who paid nothing that day are listed with 0.
- **Day report, Collection and payout summary** (`GET /chit/day-book?from=&to=&groupId=`): the money the chits received and paid out on a day or in a period, by group and entry by entry, from the same moves and day ledger as Cash Management (`services/chitDayBook.js`). Collections include bad debt collected and old amounts not in any chit; paid out is the prizes, refunds to members who left, excess paid back and company auction money given out. Dues taken off a payout and payouts kept by the company are listed and never added (no money moved). An entry with no payment mode is shown apart and not counted as cash (the Cash book counts it as cash). Commission and dividend are those of the auctions held in the period; they move no money. A receipt over two groups counts once in the total. The opening and closing office cash is shown only for all groups together, to logins with a Cash Management permission, from the day the opening cash was entered. The time shown is when the entry was saved; an entry saved on another day shows that date.
- **Daily summary** (`GET /chit/summary?date=`): the consolidated sheet of every group as of a day: each group's cash held (collected − paid to winners − refunds) with its next auction month and date; groups with more members than months ("Excess N") and the shares those N extra members have brought in so far; every company chit month taken; what members still owe, by group and auction month (the "balance amount"); what is still to pay to winners. Totals: cash held, balance to collect, less payouts still to make = grand total. Entries dated after the day are left out, so any earlier day prints the same.
- **Money for a date range** (`GET /chit/flow?from=&to=`, used by Reports → Chit, Overall and Cash flow): money in = received from members (payments and old advances) plus money received and kept with them as excess; money out = paid to auction winners plus refunds paid to members who left; moves between months, groups and held excess are neither. Income = commission, last-month interest and undivided amounts on the auctions held in the range. Reversed entries never count.
- **Profit by chit** (`GET /chit/pl`, each row): income (commission + last-month interest + undivided amounts) plus the excess members' money actually collected = profit. Excess members are the members beyond the number of months (13 in a 10-month chit = 3); their share is that count × one member's due so far. Paid above the due (members' advance payments for later months) is shown apart and is not profit.
- **Excess members' money by month** (`excess` in `GET /chit/groups/:id/report`, `excessByMonth` in each `GET /chit/pl` row): for each month, due = extra members × that month's share (once the month is finalized); collected (only for a finalized month; earlier payments stay advances) = what was paid for the month above months × the share, up to the due, so any member's shortage that month comes off it first.
- **When a month is collected:** a month's collection runs from its own auction date (the scheduled date) to the day before the next auction. The Month sheet's days, the Full report's collection & payout rows and the screens that open on "the current month" (Collection, Month sheet) all follow this.
- **Auction taken by the company** (in a member's name when nobody else bids, or by the company's own member and kept, not lent out: then it is not a company auction to settle and leaves the Company auctions register; a company auction with money given out or recovered on it cannot be marked): recorded as an ordinary auction with "taken by the company" (`heldByCompany`). The member's place counts as won. Its payout is kept by the company: one payout entry with mode `company` for the whole net payable, so nothing is still to pay to the winner, but no money leaves (cash book, cash flow, the Full report's paid out and the group's cash held leave it out). It goes with the auction: it cannot be corrected or reversed on its own, and a correction of the auction moves it. Later winners (e.g. a month's extra winners) can be paid from this money (`fromHeldId` on their payout): never more than is left on it, and only from an auction of the same group. While such payouts stand, the auction cannot be reversed or corrected below what was used. An auction already recorded can be marked as taken by the company later (`POST /chit/auctions/:aid/held`, with a reason; any auction, not a company chit month or the last month): payouts already entered for it are reversed (they were money that did not leave) and the kept payout is entered for the whole net payable; a payout with a deduction for the winner's dues, or one paid from other kept money, must be reversed first. It can be unmarked while nothing has been paid from the kept money: the kept payout is reversed and the winner is owed the payout again. Each change is kept with the auction and in the activity log.
- **Excess members ticked in Collection** (`POST /chit/groups/:id/excess-members { memberId, excess }`, `ChitGroup.excessMemberIds`): any member of the group can be ticked. Everything the ticked members paid in the group (up to the day) is the group's **excess total**, money still to pay them: shown on Collection, used as the Final report's Excess line (instead of the worked-out share), and taken off cash in hand as "still to pay excess members" in the Full report summary (shown as "less excess members"), the Daily summary (grand total) and the Company fund (left after paying). Ticking changes no money.
- **Collection carries every figure forward** (`GET /chit/groups/:id/collection/:month`): each member and the month's totals also show what is brought forward from the earlier months (`bf…`: due of finalized months, everything paid, the balance) and the total from the start of the chit up to this month (`to…`); this month's total from the start is the next month's brought forward. Nothing moves between months: the figures only add up. Only months whose auction is done are carried forward: money paid for a month not auctioned yet stays its advance and is not in the total.
- **Group dues filters** (`GET /chit/groups-dues?date=&from=&groupId=`, Chit → Group dues): `date` shows the dues as of that day (only auctions and payments dated up to it count, so an earlier day reads as it was); `from` counts only the months whose auction date is from that day to the as-of day (their due, paid and overdue; advances and estimates stay as of the day, and net outstanding = overdue − advance); `groupId` limits it to one group. With no filters it is today's full view, which is checked against Dues & shortage.
- **Final report** (`GET /chit/final-report?date=`, Chit → Final report, `services/chitFinalReport.js`): the office's daily sheet for any day (everything dated after it is left out). No rule of its own:
  - **Left:** for each group, the month being collected = the first month not auctioned before the day (an auction on the day itself keeps its month on the left that day, for its payout). **Amount** = what members paid towards it and later months, plus what members other than the ticked excess members paid above the due on the months auctioned (`officeCash`, the same figure as the Full report's this month's collection); **received** = what members of the group paid after the last auction day (shown only to cross-check). **Excess:** with members ticked as excess, what they paid for the months auctioned (the same figure as the Full report's excess members paid; their payments for later months are in the amount above); with none ticked, the members beyond the months, their share of every finalized month so far. **Discontinued places:** every member who left by the day, who took the place (a company seat, or nobody), the month and what they had paid in the group. **Company:** every auction taken by the company, with what is still kept on it: the net payable less what was paid from it to later winners before the day (a payment on the day comes off as that day's payout).
  - **Right (balance amount):** what members still owe for finalized months, by group and month (the Daily summary's list), leaving out the members ticked as excess: their line on the left is what they paid, so what they did not pay is never counted there.
  - **Total** = left − dues; **grand total** = total − the money paid to auction winners that day (less any deduction for their dues).
- **Extra auctions: taken from cash in hand** (Chit → Extra auctions, `GET /chit/extra-auctions`, `POST /chit/auctions/:id/cash-draw { amount, date?, note? }`,
  `POST /chit/cash-draws/:id/reverse { reason }`, `ChitCashDraw`). When a group has two or more auctions in the same month, its collection is not enough for every
  payout and the rest is taken from the cash in hand. The menu lists every such group and month (what was collected for the month, each winner's payout and what
  was paid) and the 'auction' permission enters, against an extra winner, how much came from the cash in hand: at most the payout, one standing entry per auction,
  only in a month with two or more auctions; a wrong one is reversed with a reason (kept, logged). The Final report shows it as **Taken from cash in hand** from the
  day after it was taken (that day the payout is already off the grand total) and takes it off the total. Every extra auction leaves one month at the end of the
  chit with no winner (two winners in month 5 of 20: month 20); what members pay towards those months, as the ledger counts it (a member's money first covers
  their own older shortage, as everywhere), pays it back, oldest entry first: the paid-back part comes off the group's Collection line (it would otherwise be
  counted twice) and off the block, which is gone once paid back in full. The Collection report takes the same paid-back part off the group's total.
- **Full report · overall summary:** overall collection − due = cash in hand; less payouts and less the ticked excess members = grand total (as on the paper sheet). Beside it, two figures: **excess members paid** (what the members ticked as excess have paid for the months auctioned; a payment for a month not auctioned yet is advance) and **this month's collection** (every member's advance: what they paid towards the month still being collected, the first month whose auction is not entered yet, or later months, and above the due on the months auctioned; the excess members' payments above the due are already in their total; the months already auctioned have gone to their winners). Their sum is the cash as the office counts it.
- **Full report** (`GET /chit/full-report?date=`, Chit → Full report, `services/chitFullReport.js`): the daily paper report on one sheet for any day (everything dated after it is left out). It adds no rule of its own:
  - **Collection & payout (the day's chain):** one row per group: the month auctioned that day, or on a day with no auction the month being collected (the last month whose auction date is on or before the day: a month is collected from its auction date to the day before the next auction) with no payout. **Total collection** (the month's due, or its estimated share while not final, including the excess members' share, shown apart as *Excess*) − **dues** (what members still owe for it) = **remaining** (what was paid towards the share; money paid above a member's share is not counted twice). **Remaining − payout = balance.** A short balance is covered first by the **group's excess payments** (what earlier months collected above their own payouts, less refunds paid), then by the **common company fund**. Received that day is shown too; only actual receipts are money.
  - **Excess:** the members beyond the months and their share of each finalized month, due and collected (`excessByMonth`, unchanged).
  - **Shortage after auction:** every auction funded by the same chain, in month order: its own month's remaining first (shared by the month's auctions in the order held), then the group's excess payments, then the company fund. Eligible = month + excess part; **shortage = payout − eligible** (what the company fund covers). Payouts above the eligible part came from the company fund (each payout entry is split group / company); what is still to pay above it is unfunded. No group-to-group loan is created.
  - **Company auctions:** the company auction ledger as of the day (lent, recovered, interest, outstanding, realized), kept apart from the shortage and payout.
  - **Common company fund:** only that day's payouts and where they came from: from the month's collection, from excess payments, from the company fund (the three add up to the payout that day), and what was actually paid out that day. No opening or closing balance. (The reserved amounts are still worked out for the check against the Daily summary.)
  - **Checks:** collected that day = Day report; money in = cash book; still to pay to winners = Daily summary.
- **Month sheet** (`GET /chit/groups/:id/sheet/:month`, Chit → Month sheet): the month as kept on paper. One row for each day from this month's auction date (its collection starts once the share is known) to the day before the next auction (the last month: a month on); one column for each member of the group, in the order they joined (numbered 1, 2, 3…; a member who has won shows the month), with what they paid **for this month** on each day; the day's total on the right. Money for the month received before the first day is shown as *Brought forward*, and after the auction as *After the auction*. At the foot: each member's total paid, the amount due (from the one dues calculation; an estimate while the month's auction is not recorded) and the balance, paid − due (below zero short, above zero excess). Reversed entries never count. Print, PDF and Excel.
- **Deduction at payout** (`POST /chit/auctions/:aid/payouts { amount, deduction, mode, date }`): when paying an auction winner, what the winner still owes for due months can be kept back. The deduction settles that much of the payout and is entered as the winner's payments (kind `deduction`), oldest unpaid month first across all their groups; it cannot be more than they owe or than is left to pay. No money changes hands, so cash flow and the day sheet leave it out; reversing the payout reverses its deductions, and a deduction cannot be reversed on its own.

## Cash Management: Actual cash in hand (`services/cashInHand.js`, `controllers/cashController.js`, `CashTxn`, `CashDay`)

A separate menu that tells the physical cash in the office. It does **not** read, start from or change the Final report (whose total carries payouts still owed, dues and other accounting balances).

- **Closing physical cash = opening physical cash + actual cash received − actual cash paid.** Expected closing = opening + cash receipts − cash payments; difference = cash counted − expected (positive: surplus, negative: shortage).
- **What counts, each once, only when in cash:** Chit collections (payments and old advances) and money kept with a member as excess; bad-debt collections; the money part of payouts to winners (never the deduction for the winner's dues, never a payout kept by the company); refunds paid to members who left (less what was kept); excess paid back to excess members; company auction money given out and recovered; the Expenses menu; and Cash Management's own entries (other cash received, cash paid, cash expenses, cash to / from the bank, which move cash and the bank but are not income or expense). Existing records are read, never copied.
- **Never counted:** payouts still to pay, members' unpaid dues, expected collections, company auction money not received, member balances, bad debt not collected, UPI and bank money (listed apart), reversed and pending entries.
- **Mode not known:** a record with no payment mode (or an expense mode that is not plainly cash, UPI or bank) is listed *to verify* and not counted until someone says how it was paid (`POST /cash/verify`). One standing verification per record (a unique index), so it is never counted twice. A collection or payout entered by hand must say why it is not in Chit.
- **Days:** an authorized user enters the first opening physical cash (`POST /cash/opening`); without it nothing is shown as confirmed cash. Each later day opens with the day before's **approved count**; when the day before is not approved, with its expected closing, marked *not verified*. A count is approved with an explanation when there is a surplus or shortage. An approved day keeps the figures it was approved with: an entry made later for it is refused, a Chit record dated that day shows as a change, and the day is put right by reopening it with a reason (the earlier count and figures are kept). Later approved days are reopened first.
- **Consolidated summary** (`GET /cash/summary?from&to` or `?month=YYYY-MM`, `&groupId=`): opening cash balance (first day's opening), chit collections received in cash, commission retained, other cash receipts, payouts actually paid in cash, other cash expenses and payments, expected available cash (last day's expected), cash counted and surplus / shortage (last day's). A chit scheme filter narrows the categories to that group; the opening, expected cash, count and difference stay company-wide (cash is not kept per scheme). Every figure traces to a breakdown line per source (`breakdown`, with `check` = the lines add up to the categories), and each line lists its records (`GET /cash/transactions?source=&dir=&groupId=`).
- **Commission is never added to the cash.** The winner is paid the chit value less the auction amount and the members pay their share less the dividend, so the commission (and the last month's interest and undivided amounts) stays inside what was collected and not paid out. It is shown as *retained* (from the auctions held in the period) beside the cash; adding it would count it twice.
- **Owner's commission held** (`commission.held` in the summary, `services/cashInHand.js commissionHeld`): the commission is the owner's profit and sits inside the cash in hand. Up to the last day of the period it is the commission of every auction held so far (all time, not only the period) less what the owner has taken out of the cash (a Cash Management entry: cash paid, for "Commission taken by the owner"; it is cash out like any payment). Company-wide, the expected available cash is split into that commission and the rest, the chits' own money. Shown on its own, never added. If the commission held is more than the cash, part of it was not collected in cash yet (dues to come, UPI / bank) or was taken out without an entry.
- **The company is never in the members' dues:** the company's own member (Is company) and its seats are left out of Dues & shortage, Pending members, Member standing, Group dues, Cash Management's scheme dues and the Final report's dues list and total (Final report: `reportGroups` passes `isCompany` on the members; `finalReport` leaves them out of `dues`). Collect from member and the Collection screen still show them.
- **Owner's commission by scheme** (`GET /cash/commission?date=`, `schemeCommission`): per group, the commission of every standing auction up to the day with the running total (a company's own month included), the commission per auction going forward (the last auction's, or 3% of the chit value before the first), still to come = months not auctioned × that, full term = earned + still to come, taken out by the owner (cash paid, "Commission taken by the owner", for that scheme), held = earned − taken out, and the extra members' money collected (members beyond the months; profit too, as in Profit by chit), profit so far = commission + extra members' money. Commission taken out with no scheme chosen comes off the total held only. Never added to the cash.
- **Settled without money:** the part of a payout deducted for the winner's dues, and a payout kept by the company, are listed (mode "no money") so a payout can be traced in full, and never counted.
- **Schemes** (`GET /cash/schemes?date=`, records behind a row: `GET /cash/schemes/:id?date=`): cash collected and paid out per group (today, and this **chit month**: from the day after the group's last auction date before the day, e.g. auction on the 20th → the 21st to the next 20th, the auction day closing its month; before the first auction, from the start) are analysis only. Beside them, as of the day and never added to the cash: **unpaid member dues** (the dues engine `services/chitDues groupLedger`, as Group dues: only auctions and payments dated up to the day; a month owes once its auction is recorded; each member's payments allocated to their own months, the rest of a partly paid month overdue; money paid for later months is an advance shown apart, not taken off the arrears; reversed entries never count), **pending payouts** (each standing auction up to the day: net payable − payouts dated up to the day, counting the money paid, the deduction for the winner's dues and a payout kept by the company; recording an auction is not paying it), **refunds pending** (members who left by the day and were not refunded by the day, plus what is still to pay back to the ticked excess members: what they paid for the months auctioned less paybacks, as the Final report's Excess line) and **company auctions**, the two kinds the Final report keeps: *taken by the company* in a member's name (payout kept; given = paid out of it to later winners, nothing to recover) and *won by the company's own member* (given = lent out in cash after interest kept back, plus anything paid out on it; received = principal and interest recovered; pending = principal outstanding + interest due, the company module's rule); still with the company = prize − given. All as of the day; reversed entries never count.
- **Permissions:** `cashview` (see everything, history), `cashentry` (enter; waits for approval unless the user also approves), `cashcount` (count the cash, verify a record's mode), `cashapprove` (first opening, approve entries and counts), `cashcorrect` (correct or reverse an entry, reopen a day; always with a reason).

### Daily, weekly and monthly members in the Chit menu (`services/chitPlan.js`)

- **`paymentPlan`** is kept for each member's place in a group (`memberPlans` on the group; `PUT /chit/groups/:id/plans/:mid`, office staff who may enter the Chit). No entry is monthly, so members from before are monthly. The next round keeps it. The company's own member and the places it took over have none.
- **It changes nothing the member owes.** The month's target is chit value ÷ months − the same month's dividend for everyone; dues, shortage, advances and every report are the same whichever plan is chosen. The plan only says how much should have come in by today.
- **Rate**: daily = target ÷ `collectionDaysInMonth` of the group (30, or 26 without Sundays); weekly = target ÷ 4; rounded up to a whole rupee.
- **The collection month** runs from the day after the auction to the day of the next auction (from the auction date itself when the group's `countFrom` is `same`). Today counts. On its last day the whole target is expected. Until the auction is recorded the target is the full share, marked as an estimate.
- **Catch-up** = rate × days or weeks gone − paid this month, never above the month's balance. Earlier months' shortage is shown apart and is not in it.
- **A receipt of a daily or weekly member** goes to the month being collected, any amount; it pays earlier months first only when *Pay earlier months first* is ticked. Money above the month's due then follows the automatic moves as always. A monthly member's receipt pays the oldest month first, as before. *Everyone not yet paid* leaves daily and weekly members out while their month is being collected.
- **Late fee**: the last day of a daily or weekly member is the last day of the collection month + grace days (or the usual last day when that is later).

### Late fee in the Chit menu (`services/chitLateFee.js`)

- **Off for every group** (`enableLateFee`, default false) until the Super Admin turns it on in Group settings: `cutoffDaysAfterAuction` (5), `groupGraceDays` (0), `lateFeeType` flat or percent, `lateFeeValue`. Off again, no new fee is charged; the settings and the fees already taken stay.
- **Extra days for one member** (`extraGraceDays`, `graceNote`; `PUT /chit/groups/:id/grace/:mid`): given by office staff who may enter the Chit, for every month of that group until changed. The next round of the group starts without them.
- **Last day** = auction date + cutoff + group grace + the member's extra days. A receipt dated on the last day has no fee; one dated after it has. If the auction was held later than its schedule, the later date counts. A month whose auction is not recorded has none.
- **Once for each late month** and member, never again for that month. Flat: the amount. Percent: of what is still unpaid of the month before that receipt. A part payment made late takes the month's whole fee. Months already late when the group's switch is turned on count.
- **On top of the instalment**, kept apart in `lateFeePaise` on the payment; the instalment, dues, advances and the group's money never include it. Staff may leave it off a receipt (**Apply Late Fee**); it is offered again on the next receipt while the month is unpaid. The receipt's server check refuses a fee that is not the one worked out (409 `late_fee_changed`).
- **None** for the company's own places, spare places, amounts taken from a payout, moves between months, old held money, and **Everyone not yet paid**.
- It is the **company's income**: in the Cash book, Day report, Cash Management (other receipts) and agent handover totals, and on its own line in Profit & loss. Reversing the payment takes the fee back with it.

## Chit company auctions (`services/chitCompany.js`, `chitCompanyStore.js`, `controllers/chitCompanyController.js`)

- **Company member.** A member marked **Is company** (`ChitMember.isCompany`, false unless set) is the company's own member. It may win **any number of auctions** in a group, even in one month; ordinary members keep the one-win rule, in the code and in the database (the unique index now covers `soleWin` auctions only; at start-up the older index is dropped and earlier auctions are marked as sole wins). A company member that holds two or more wins in a group cannot be unmarked. Company seats (members who left) are unchanged.
- **Company auction.** An auction won by a company member is a company auction (`companyWin`), with its own reference **CA-0001…**, the terms entered (agreement reference, interest method none / flat / reducing / daily, rate a month or a year, interest from / to, recovery date, notes) and a history of every change (who, when, why, before and after; a reason is needed once entries exist). Its commission, dividend, dues and payout follow the group's usual rules: recording it does not change any other member's dues or dividend beyond what an auction already does (the month's first winner sets the dividend).
- **Lending model (as agreed).** The company takes the prize and lends it out. Nothing is assumed from the auction amount or the net payable: what was lent and what came back are only what the **settlement entries** say. A **disbursement** gives money out (principal lent; interest kept back upfront; cash out = principal − interest kept). A **recovery** brings money back (principal and interest received in cash; interest waived; other approved deductions, i.e. principal written off or a cost, with a reason). One entry is one payment, reference **CE-0001…**; its allocations say which auctions it is for, so a final-month payment can settle several earlier auctions (the screen can split an amount oldest auction first, interest due then principal).
- **Sums.** Outstanding principal = lent − recovered − written off. Interest charged = by the terms on the principal outstanding to the date (the Finance interest engine, prorated by days). Interest due = charged − kept − received − waived. **Realized gain / loss = interest kept + interest received − written off**; principal lent or recovered is never profit or loss. **Expected** = realized + interest still due. **Principal at risk** (expected loss) = the outstanding principal of an auction past its recovery date. When an auction is settled, cash in − cash out equals its realized result. Ordinary chit profit (commission, interest, undivided, extra winners) is separate and unchanged.
- **Status.** Pending (nothing recovered yet), Partially settled, Settled: only when no principal is outstanding and no interest is due, or when an auction with nothing lent is **closed** on purpose with a reason (reopened with a reason).
- **Safety.** Every entry is checked against the balances: no more principal than is outstanding, no more interest than is due (unless the terms give no interest, when interest charged at settlement is entered as agreed), nothing on a closed or reversed auction, the same auction once per entry. Each auction is locked for a moment while an entry is saved, so two people cannot allocate the same balance; the same submission (requestKey) is saved once. Entries are never edited or deleted: they are reversed with a reason (a disbursement only after the recoveries made against it). A company auction with entries that stand cannot be reversed. Every change is in the activity log with who made it.
- **Reports** (`GET /chit/company?from=&to=&groupId=&ref=&status=`): the register, the ledger with running principal balance, outstanding, interest, realized / expected loss and gain, month-wise cash flow (cash that moved, with non-cash items beside it) and history by group, with totals.

## Finance (monthly-interest finance transactions)

A separate business in the side menu: **Finance**. Clients get money (a finance transaction, `FN-0001`…) and pay interest every month and the principal back. Self-contained: it does not use the Chit or Thandal records. Money is integer paise; every calculation is on the server.

### Records and the source of truth
- **Client** (`FinClient`, `CL-0001`…): name, shop number, phone, Active / Inactive. Nothing else is asked. One phone number, one client (cleaned as everywhere else); an approver may add a second client with the same phone, with a reason, and may **merge** two records of one person (everything moves to the one kept; the other stays, inactive, marked merged).
- **Finance transaction** (`FinLoan`): the client, the amount given, the date given, the agreed rate and method, interest start date, monthly due day, duration or maturity date, grace days, rounding, remarks. Its terms are its own: Settings only fill the form.
  Draft → Pending Approval → Active (the money was given: **Confirm disbursement**, by an approver; or by Finance staff when Settings say approval is not required) → Closed; or Cancelled. Only from disbursement does it count as principal outstanding or earn interest. **Overdue** is worked out, never stored.
- **Interest accrual** (`FinAccrual`): the interest of one period, posted on its due date with its working. **Payment** (`FinPayment`, receipt `FR-0001`…): the amount received and its allocation to principal, interest, charges and advance. **Adjustment** (`FinAdjustment`): charges, waivers, corrections and system recalculations. **Expense** (`FinExpense`), **Follow-up** (`FinFollowUp`).
- **Balances are never stored.** Principal outstanding = given − principal allocations; interest pending = accruals + interest adjustments − interest allocations; advance = advance allocations − advance used or refunded. Every screen, report and the ledger read the one calculation (`services/financeBook.js`), so they cannot disagree. The repayment schedule is worked out from the terms (`GET /finance/loans/:id` lists the next periods); it is not stored.

### Interest (`services/financeInterest.js`)
- Periods run from the interest start date to each due date: the first due date is the first monthly due day after the start (the month's last day when shorter), then the same day each month, always counted from the same anchor (31 Jan, 28/29 Feb, 31 Mar…). Interest for a period falls due on its last day.
- **Flat**: original principal × monthly rate, every period while principal is outstanding at its start. **On outstanding principal**: principal outstanding at the start of the period × monthly rate (a repayment counts from the next period). **Daily simple interest**: balance each day × annual rate ÷ 365, 360 or actual (366 in a leap year); a monthly rate counts as 12 × that a year; a daily rate is used as it is.
- A rate can be per month, per year (÷ 12 for the monthly methods) or per day (daily method only). A **part period** (a short first period, the period the principal is repaid in, the period cut at maturity when interest stops at maturity) is a **full month** or **prorated by days** against the month ending on the due date, as the transaction says.
- Rounding once per period, half-up by default (or half-even, down, up), to paise or to whole rupees.
- **Once per period**: a unique index per transaction and period; posting again does nothing. Interest due by today is posted whenever a transaction is read or paid, and by **Post interest** (`POST /finance/accruals/run`).
- **Never rewritten**: if the principal of a period already charged changes later (a backdated repayment, a reversal), the difference is posted as an *interest recalculated* adjustment the day it is found, with the working. A new rate (`POST /finance/loans/:id/terms`, approver, reason) counts only from the next period that has not started; the past is changed only by an approver's correction or waiver, with a reason.
- **Compound interest is not offered** and no penalty is applied automatically. Charges (a late fee, for example) are added by an approver, one at a time with a reason, and only when **Charges** are switched on in Finance settings.

### Payments and allocation
- Types: *Interest and principal* (by the allocation order in Settings: charges → interest → principal by default), *Interest only*, *Principal only* (never more than outstanding), *Choose the split*, *Full settlement*. What is left over after everything due is an **advance**: it is used automatically for interest as it falls due (or, with *Advance treatment: principal*, an automatic split refuses more than everything pending).
- The split and the balances after are shown before saving (`POST /finance/loans/:id/allocate`). A repeated submission with the same request id records the payment once. Payments cannot be dated in the future or before the money was given.
- **Full settlement**: principal + interest pending + charges + the current period's interest up to the settlement date (full month or by days, as agreed) − advance. It must be dated in the current interest period. The transaction closes. **Close** without a payment is allowed only when nothing at all is left and no advance is held (refund it first: `POST /finance/loans/:id/refund`).
- **Reversal** (Finance: reverse, reason required): the payment stays, marked reversed, and stops counting from that day. A reversed settlement reopens the transaction; advance it left that was later used for interest is un-used with it. A disbursement entered by mistake is reversed while no payment stands.

### Dues
Interest is **overdue** when its due date plus the transaction's grace days has passed and it is still unpaid (oldest first); principal is overdue after the maturity date plus grace. Pending Dues groups transactions into upcoming (next due within the days set in Settings), due today or within grace, overdue interest, overdue principal, nearing maturity and closed. A transaction is never overdue just because it is running.

### Reports and accounts
- Reports read the posted records as of the end of the date range. The **cash and bank book** starts from the opening cash and bank balances in Finance settings (with their date) and adds every amount given, received, refunded and spent: cash is cash, UPI, bank transfer and other are bank. The **profit and loss** shows interest and charges actually received (cash basis) beside interest and charges charged (accrual basis), less Finance expenses. **Principal repaid is never income** and **accrued interest is never cash**.

### Permissions (server-enforced)
`finance` (clients, drafts, follow-ups, expenses), `financeview` (read), `financecollect` (record payments, receipts), `financeapprove` (give the money, change terms, charges and waivers, close, refund, merge, a second client on one phone), `financereverse` (reverse payments and adjustments), `financereports` (reports and exports). Finance settings need `settings`. Every change is in the audit trail with who, when, the record, before and after, and the reason.

### Legal (to confirm before live use)
Rates, methods, charges and their limits are the company's to set per agreement. Before production use, confirm with qualified professionals the applicable Indian money-lending / NBFC (RBI) and state licensing rules, the interest and charges permitted, tax and data-protection requirements. The system does not decide any of these.

## Agent cash handover (`services/cashHandover.js`, `controllers/cashHandoverController.js`, `CashHandover`)

- A handover records who gave which cash to whom. It is **not** a cash movement: `cashInHand.js` counts a receipt when it is saved, so posting the handover too would count it twice.
- It covers chit collections in cash only (payments, old held deposits, bad debt). Finance, Vegetables and Property cash of the same person is mentioned and kept out.
- Each cash entry can be in one approved handover (unique index on `lines.key`). A receipt entered after a handover waits for the next one of that day.
- `cashcount` or `cashapprove` approves, with the approver's own password, and never for their own receipts (the Super Admin included). `cashcorrect` reverses, with a reason.
- A count that differs needs a reason. The expected cash is worked out again on the server; if it changed since the screen was opened, nothing is saved.
- If a covered receipt is corrected or reversed later, the handover shows by how much it no longer agrees.

## Field Collector logins (`config/permissions.js` FIELD_COLLECTOR_ROLE_ID, `middleware/collectorGate.js`)

- A **Field Collector** is a user with the fixed role *Field Collector* and a choice of businesses (`User.collectFor`: Chit, Finance, Vegetables; at least one). Users → **Add collector** creates one with their own username and temporary password.
- Their permissions are only the collect permission of each business chosen (`chitcollect`, `financecollect`, `vegcollect`); the role's own list is not used, and the role cannot be edited. An admin can give only the businesses they collect for themselves (the Finance & Chit Admin: Chit and Finance; the Vegetable Admin: Vegetables; the Super Admin: all), and sees only those collectors.
- The login reaches nothing but these, whatever else the permissions would open (everything else answers 403):
  - **Chit:** find the member, every member's dues, one member's dues group by group, one member's passbook (`GET /chit/members/:id/passbook`: months, dividends, receipts, auction taken or not; read only), take the payment (`POST /chit/members/:id/collect`), print its receipt.
  - **Finance:** the client list and one client's running finance, Pending Dues, how a payment would be shared out, record the payment, print its receipt.
  - **Vegetables:** customers only (with what they owe) and the customer dues (what we owe vendors and transport is left out), and only money received from a customer.
- No reports, no editing, no reversing, no other screens: the app shows them only Collect and Dues (and, for Chit, the member passbook) for their businesses and My account.

## Vegetables: the day's sales sheet (`controllers/vegDaySheetController.js`, `VegDaySale`)

As the market works it (the legacy Sales entry → Patti rate fixing → Credit bill):
- **Sales entry** (`/veg/day-sales`, selling permission): one line per sale: vyapari (customer), vegetable (code or name), kg, rate, farmer, credit or cash,
  boxes; amount = kg × rate; lines are numbered per day. Sold on the spot: no load needs to be received first, and no stock is kept (in and out at once).
  A line is changed (kept in its edits) or deleted (kept, with the reason) only while it is in no bill and no Patti. The old load-based screen is "Sales from loads".
  One farmer's lot goes to several customers: after a line is added the farmer, vegetable, rate and type stay for the next customer ("New lot" clears them),
  and the screen shows what the lot has given so far. Under the lines: by farmer and vegetable (total kg, value, boxes, buyers) and by customer (kg, credit,
  cash, billable amount, boxes). **Farmers' trays**: trays received from a farmer and given back to them that day are entered there (the tray ledger's
  "received from vendor" / "sent back to vendor"); per farmer: with us before the day, received today, given back today, with us now.
- **Patti rate fixing** (`/veg/rate-fixing`, purchase permission): for a sale date, every farmer × vegetable not yet in a Patti: kg sold, sale value, average
  rate (value ÷ kg, to the paisa) and boxes. Patti weight / rate 1 (blank: the kg sold at the average rate) and, when entered, weight / rate 2. Confirm makes each
  farmer's Patti (dated the Patti date; commission as in Settings or entered, per farmer; the farmer's load charges), paid like any Patti. The lines are claimed in one
  step, so a line is in one Patti only; cancelling the Patti frees them. The sheet shows what was **sold that day** (bills and Sales entry / Retail bill lines of the
  sale date, whatever day the stock arrived); sales of that day already paid in a Patti made elsewhere (Farmer Patti, Pending Pattis)
  stay on the sheet as fixed, with their Patti. **One line per farmer and vegetable**: its bills and Sales entry / Retail bill lines, good and Mudakku, together (kg
  sold, value, average rate); Confirm makes one Patti per farmer with one line per vegetable (a second line only when weight / rate 2 is entered), less the
  commission and the farmer's load charges.
- **Credit bill** (`/veg/day-bills`, selling permission): Create makes one bill per customer from the day's lines not billed, numbered in the order of the sheet
  (cash lines: a cash bill, received in full); the boxes are the trays given. Each bill keeps the customer's opening balance (before the day's collection) and
  the day's collection: the bill amount = opening + veg value − today's collection, as printed (Old Balance, Cash Received, Net Balance). The lines are claimed in
  one step, so a line is billed once; Bill delete (cancelling the invoice) frees them.
- Any printed bill's Old Balance is worked out from the customer's whole record (opening balance and earlier bills).

## Vegetables: arrival entry at the counter (`controllers/vegArrivalEntryController.js`, `/veg/arrival-entries`)

The counter enters an arrival once; the admin approves, bills and settles the same record (approval, billing and the Patti from it come in later phases).
- **Fields.** Arrival: number, date and time (automatic), the vendor (a farmer). Each line: vegetable, kg, price per kg, the buyer (a customer) and their
  shop number (taken from the customer), trays and returns count for the register, the returned or rejected **vegetable** kg (kept apart from tray
  returns), quality (Good, Average, Poor, Rejected) and a remark. Value = kg × price per kg. Several arrivals from the same vendor on the same day are allowed.
- **Draft.** Needs the vendor, and per line the vegetable and kg; anything else may be filled later. A draft is changed freely, or discarded with a reason
  (kept, marked discarded, never deleted).
- **Submitted.** Every line needs its price, buyer and quality, and the vendor and buyers must be active. Submitted once; after that the counter cannot
  change it (an approver corrects it, with a reason, in the next phase). Quality Rejected with no rejected kg given rejects the whole kg.
- **No stock before approval.** A draft or submitted entry is a load with status `pending` (`entryStatus` draft / submitted): it holds no stock, is not
  listed among the loads, is not closed by "close due loads" or "close finished loads", and is not counted in the farmer Patti status. Loads entered
  through **Receive load** have no `entryStatus` and work as before.
- **Approval** (`POST /:id/approve`, Vegetables approve). A submitted arrival is approved once: one atomic, conditional update marks it approved (a second
  approval, even pressed at the same moment, or the approval of an arrival changed meanwhile, is refused with 409). Then, per line, the kg **less the
  rejected kg** becomes one batch owned by the farmer (cost 0, as a Receive load), with its purchase movement. A line all rejected makes no stock.
  Rejected kg never becomes stock at approval. If a batch cannot be made, those already made are reversed and the arrival is submitted again, so
  stock is never half made. Approval waits while the counter's correction request is open.
- **Held for billing.** An approved arrival's batches are `entryHeld`: they are real stock (stock screen, reports, day-end count, wastage), but the
  **Sales entry** does not offer or sell them, FIFO allocation on invoices and distribution never takes them, and choosing such a batch on an invoice is
  refused. They are billed from the arrival itself (next phase). Close due loads, close finished loads, and Receive load's cancel and close leave an
  approved arrival alone (not written off as unsold).
- **Undo approval** (`POST /:id/unapprove { reason }`, approver). Only while none of its stock has been billed, moved or written off: the purchase
  movements are reversed, the batches cancelled, and the arrival is submitted again.
- **Corrections.** The counter, who cannot change a submitted arrival, asks (`POST /:id/request-correction { reason }`; one open request at a time; the
  counter's own arrivals only). An approver corrects a submitted or approved arrival (`POST /:id/correct { reason, vendorId?, lines, note? }`), checked in
  full like a submission, or answers the request without a change (`POST /:id/dismiss-request { reason }`). On an approved arrival the vendor, the
  vegetables and each line's kg less rejected stay as they are (the stock is made): price, buyer, trays, returns, quality and remarks may change;
  for the rest, undo the approval first (`code: undo_approval_first`). A correction that changes nothing is refused.
- **Billing** (`GET /to-bill`, `POST /bill`, Vegetables all operations, selling or approve). The approved lines not billed yet are billed to their
  buyer: one invoice per buyer (and cash / credit; cash is received in full at once), made by the same invoice code as the Sales entry, each line from its
  own held batch for its kg less rejected, at the arrival's price per kg. **No double billing:** every line is claimed in one atomic, conditional update
  before its invoice is made (`billStatus` '' → claiming → billed); a line already billed or being billed at that moment is refused (409
  `already_billed`), and the batch's own stock guard is a second check. If anything fails, the invoices made are cancelled, their stock and money put
  back and the lines freed. **Approver's decisions, with a reason (`reason`, in the history and the activity log):** a different selling price (the
  arrival keeps its own price; the bill's price is kept on the line as `billedRatePaise`); billing the rejected kg at its own price (it becomes the
  farmer's stock for that moment and is sold on its own invoice line); marking a line all rejected as not billed. Rejected kg is otherwise never billed.
  When every line is billed or not billed, the arrival is **billed**. A billed line cannot be corrected, and the approval of a billed arrival cannot be undone.
- **Bill cancelled.** Cancelling such an invoice (reason, approver or its maker the same day, as any invoice) puts its stock back in the arrival's held
  batches, takes billed rejected kg back out of stock, frees its lines to be billed again and makes the arrival approved again; kept in its history.
- **Farmer Patti (settlement).** What is billed from an arrival is the farmer's sold stock, so the existing **Farmer Patti** (`/veg/farmer-patti`) settles
  it with its existing rules: grouped by vegetable and sale rate; the Patti kg and **Patti rate are the Patti's own** (blank = as sold; the selling rate
  on the bill is kept apart); commission as a percentage (Settings default, changeable); freight, cooly, koni, postage and other deductions; net payable
  = goods − commission − deductions. A sold line is paid in one Patti only (claimed atomically, as before). The Patti lists the arrivals it pays for, and
  the arrival shows, line by line, its bill and its Patti with the Patti's balance and status. When everything of the arrival is sold and paid in a
  Patti, its load closes (as a Receive load does).
- **Quality from the load.** An arrival line taken from a load invoice line graded **Poor** or **Average** is Poor (Mudakku) on the arrival, its bill and
  its Patti, whatever quality was typed (Rejected stays Rejected); Arrival entry shows the load line's grade in the load list and fills the quality in.
- **Split Patti.** One farmer's load may bring other farmers' goods under the first farmer's name. After that farmer's Patti is made, **Split Patti**
  (`POST /veg/farmer-patti/:id/split`, purchase permission, a reason) gives part of it to each other farmer: per farmer, the kg (and boxes, bags) of
  each row they get, at the row's Patti rate unless another is entered, their own commission (the Patti's percentage unless entered) and the part of
  their freight, cooly, koni, postage, other and cotton box (taken off the Patti's same deduction as far as it has it; the rest is their own). Each farmer gets a
  confirmed, closed Patti of their own (`VegPatti.splitOf`), owed and paid like any Patti; the first Patti keeps the rest, its sales and arrivals, its
  commission worked out again, and it may not go below its advance collected and what is paid on it. While a split Patti stands, the first Patti is not
  deleted, a split row is not removed and its kg cannot go above what is left after the split; the split Patti's kg, boxes and bags stay as split
  (its rate, commission and deductions may be edited). Deleting a split Patti gives its kg, boxes, bags and the deductions it took back to the first Patti; it is
  not brought back (split again instead). Both Pattis keep the split in their history and it is in the activity log.
- **Advance collected.** An advance is money paid to the farmer ahead of the Patti: a payment out with **advance** (an approver's), flagged
  `VegPayment.advance` (older ones, saved with the note "Advance" and linked to nothing, count too). It already lowers what the farmer is owed in their
  ledger. A Patti's **Advance collected** (`VegPatti.advancePaise`, prefilled with the outstanding advance up to the Patti amount) recovers it: at most the
  advance outstanding (advances paid − collected on confirmed Pattis) and the Patti's net payable; two Pattis collecting the same advance at once: the
  second is undone. It is not a ledger entry (the advance payment already is), so the farmer's balance is unchanged by it; what is not collected stays
  outstanding for a later Patti.
- **Balance payable and status.** Balance payable = net payable − advance collected − payments against the Patti (posted). Status: **Pending** (nothing
  collected or paid), **Part paid**, **Paid**. Payments against a Patti may be partial, never more than its balance payable (nor than the farmer is owed,
  their outstanding advance aside); each one is kept (number, date, mode, reference, by) and a wrong one is reversed with a reason (logged); the balance
  and status follow. A Patti with money paid against it is not cancelled. The Pattis list filters by payment status.
- **Dashboard** (`GET /veg/arrival-dashboard`, any Vegetables view permission; on the Vegetables dashboard). From the records, never stored: today's
  arrivals (submitted or later); waiting for approval (submitted), to be billed (approved lines not billed), for a Patti (billed lines whose sold kg no
  Patti has paid); in the dates: the arrivals' value (kg × price) and what was billed, money received and paid, and what is owed to vendors. Filters:
  dates, vendor, vegetable, shop, status. Each figure opens the records behind it (register, billing, Farmer Patti, the report).
- **Reports** (Vegetables reports permission; filters, search, totals, Print / PDF / Excel / CSV, 50 rows a page): 1 Daily arrival, 2 Vendor-wise
  arrival, 3 Vegetable-wise weight and value, 4 Shop-wise arrival, 5 Tray and returns (counts, and the rejected / returned vegetable kg kept apart),
  6 Daily billing (the sales invoices), 7 Vendor-wise bill (billed arrival lines), 8 Patti settlement (deductions, advance collected, paid, balance,
  Pending / Part paid / Paid), 9 Vendor outstanding (opening, Pattis, paid, goods sent back, advance to collect, balance), 10 Payment collection
  (received and paid). The arrival reports are dated by the arrival; by default they leave out drafts and discarded arrivals (a status filter shows them).
- **History and audit.** Every approval, correction (with each change in words, e.g. "Brinjal: price ₹32.00 → ₹34.00"), undone approval, request and
  answer is kept on the arrival (`history`, with who, when and the reason) and in the activity log (important).
- **Adding a vendor or customer.** The same mobile number already on another vendor (or customer) warns with that person's name; it is saved only when
  confirmed (`confirmDuplicate`). The same name with no shop number / code was already refused.
- **Who.** Entering, changing, submitting and discarding need Vegetables purchase, all operations or **counter** (`vegcounter`); the register needs
  any Vegetables permission or counter. Each step is in the activity log.
- **The counter role.** The default role **Vegetable Counter** has only `vegcounter`. With it alone (no other Vegetables permission) a user sees just
  Arrival entry and Arrival register, and in them only the arrivals they entered themselves (another user's arrival is "not found"). They read the
  vegetables list and the farmers and customers (name, code / shop no., phone, place: no balances, trays or transport companies), and are refused
  every other Vegetables screen and API. **Counter adds farmers and customers** (`vegcounterparty`) lets them add a farmer or customer (no opening
  balance or trays: those are dropped); never edit, delete, import or add a transport company. Managers, approvers and purchase still see every
  arrival. On upgrade, once, roles that manage users and have all Vegetables operations (the Vegetable Admin) may give both new permissions.

- **Kg with the prices** (`POST /veg/arrival-entries/:id/prices { prices: { lineId: ₹/kg | { rate?, qty? } } }`, approver): while the arrival is submitted (no stock yet) the admin corrects the kg as well as the price of each line, kept in the history ("kg 50 kg → 48 kg"); the rejected kg stays (all of it on a line all rejected) and is never more than the kg; approval makes the stock from the corrected kg. After approval the kg is changed by undoing the approval.
- **A CASH BILL is corrected like any bill** (from Invoices, or from its arrival's Correct…): it is paid in full when it is made, so its kg, price or less may change and the money follows the new total (`resettleCashBill` in `controllers/vegSalesController.js`): its receipts are reversed (kept, with who and why) and one receipt for the new total is made on the same day and by the same mode. The bill, the arrival, the stock and the farmer's Patti follow as for any bill edit. Not when goods were returned on it, nor when it moves to a named customer.
- **A billed arrival's date is corrected from the arrival** (Correct…, `planBilledDate` in `controllers/vegArrivalEntryController.js`): each of its bills dated on the arrival's day (or before the new date) moves to the new date with its stock and tray movements (Invoice edit), the money received on the bill on the bill's own day (a CASH BILL is paid in full when it is made) moves with it, and the arrival's stock is dated again. Everything is checked before anything is saved; the date stays when any of it is paid in a farmer's Patti, sold on Retail bills, returned on a bill, on a bill made from a day's Sales entry or holding a later arrival, when its stock is used on another bill or written off, or when money was received on another day before the new date. Both days must be open, and an earlier day follows the past-date rules. Changing the date on the bill itself is still refused while money is received on it (the message points to the arrival).
