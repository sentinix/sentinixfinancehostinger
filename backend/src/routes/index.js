// All API routes, mounted under /api in app.js.
// Only /health, /brand and the sign-in itself are open. Everything else needs a signed-in user,
// and changes need the permission named next to the route (see config/permissions.js).
const { Router } = require('express');
const { Setting } = require('../models');
const { sameSiteOnly, requireAuth, requirePermission: can, requireDeletePassword } = require('../middleware/auth');
const { collectorGate } = require('../middleware/collectorGate');
const { cashierGate } = require('../middleware/cashierGate');
const { audit } = require('../middleware/audit');
const { DEFAULT_TENANT_ID, runWithTenant } = require('../services/tenancy');
const auth = require('../controllers/authController');
const users = require('../controllers/userController');
const roles = require('../controllers/roleController');
const state = require('../controllers/stateController');
const schemes = require('../controllers/schemeController');
const blocks = require('../controllers/blockController');
const lists = require('../controllers/listController');
const members = require('../controllers/memberController');
const chits = require('../controllers/chitController');
const payments = require('../controllers/paymentController');
const settings = require('../controllers/settingsController');
const chitBook = require('../controllers/chitBookController');
const badDebt = require('../controllers/chitBadDebtController');
const { assertDate, bodyDate, recordDate, superAdmin, correct } = require('../services/pastDate');
const dateUnlock = require('../controllers/dateUnlockController');
const chitCompany = require('../controllers/chitCompanyController');
const activity = require('../controllers/auditController');
const reports = require('../controllers/reportController');
const backup = require('../controllers/backupController');
const expenses = require('../controllers/expenseController');
const fin = require('../controllers/financeController');
const finReports = require('../controllers/financeReportController');

const r = Router();

// ---- Open
r.get('/health', (req, res) => res.json({ ok: true }));
r.use(sameSiteOnly);
r.post('/auth/login', auth.login);
r.post('/auth/2fa/verify-login', auth.verifyLogin);   // the code from the authenticator app, after the password
r.post('/auth/logout', auth.logout);
// Before sign-in there is no organization to ask, so this is the first organization's name (there is only one until tenant sign-up exists).
r.get('/brand', async (req, res) => {
  const s = await runWithTenant(DEFAULT_TENANT_ID, () => Setting.findOne().lean());
  res.json({ business: s ? s.business : 'Nellai Fruits' });
}); // name on the sign-in page

// ---- Signed in from here on. Every successful change below is written to the activity log.
r.use(requireAuth);
r.use(audit);
r.use(requireDeletePassword); // every delete asks for the delete password, once one is set
r.use(collectorGate);         // a Field Collector login reaches only the collection screens
r.use(cashierGate);           // a Cashier reaches only the counter: today's receipts, remarks and daily entries
r.get('/auth/me', auth.me);
r.post('/auth/password', auth.changePassword);
r.post('/auth/logout-all', auth.logoutAll);
r.post('/auth/2fa/setup', auth.ownerOnly, auth.setup2fa);
r.post('/auth/2fa/enable', auth.ownerOnly, auth.enable2fa);
r.post('/auth/2fa/disable', auth.disable2fa);   // whoever has it on

r.get('/state', state.getState);
r.get('/today', require('../controllers/todayController').today);   // the Today page: money, the day's in and out, and what needs attention; each part by the login's own rights (checked inside)
r.get('/chits/:id/ledger', chits.ledger);

r.post('/schemes', can('schemes'), schemes.createScheme);
r.put('/schemes/:id', can('schemes'), schemes.updateScheme);
r.put('/schemes/:id/archived', can('schemes'), schemes.setArchived);
r.delete('/schemes/:id', can('schemes'), schemes.deleteScheme);

r.post('/blocks', can('masters'), blocks.createBlock);
r.put('/blocks/:id', can('masters'), blocks.updateBlock);
r.delete('/blocks/:id', can('masters'), blocks.deleteBlock);
r.put('/blocks/:id/archived', can('masters'), blocks.setArchived);

r.post('/collectors', can('masters'), lists.collectors.add);
r.delete('/collectors/:name', can('masters'), lists.collectors.remove);
r.put('/collectors/:name/archived', can('masters'), lists.collectors.setArchived);
r.post('/modes', can('masters'), lists.modes.add);
r.delete('/modes/:name', can('masters'), lists.modes.remove);
r.put('/modes/:name/archived', can('masters'), lists.modes.setArchived);

r.post('/members', can('members'), members.createMember);
r.post('/members/:id/chits', can('members'), members.addChit);
r.post('/members/:id/loans', can('members'), members.addLoan);
r.put('/members/:id', can('members'), members.updateMember);
r.get('/members/:id/history', can('members'), members.history);
r.put('/members/:id/archived', can('members'), members.setArchived);

r.put('/chits/:id', can('members', 'handover'), chits.updateLoan);
r.get('/chits/:id/history', can('members', 'handover'), chits.history);
r.post('/chits/:id/handover', can('handover'), chits.handover);
r.post('/chits/:id/close', can('handover'), chits.close);
r.post('/chits/:id/payments', can('collect'), payments.collect);
r.get('/payments', can('collect', 'void'), payments.list);
r.get('/payments/:id', can('collect', 'void'), payments.getPayment);
r.put('/payments/:id', can('collect', 'void'), payments.updatePayment);
r.post('/payments/:id/void', can('collect', 'void'), payments.voidPayment); // no delete: wrong receipts are voided

r.post('/dayclose', can('dayclose'), settings.dayClose);
r.put('/settings', can('settings'), settings.updateSettings);
r.put('/settings/delete-password', can('settings'), settings.setDeletePassword);
r.post('/reset', can('data'), settings.reset);
r.get('/backup', can('backup'), backup.download);

// ---- Collection Agents: who collects Chit and Finance money without a login (the list is under Users & Roles).
const agents = require('../controllers/collectionAgentController'), agentsWrite = can('auction', 'finance', 'settings', 'users');
r.get('/collection-agents', can('auction', 'chitcollect', 'finance', 'financecollect', 'settings', 'users'), agents.list);
r.post('/collection-agents', agentsWrite, agents.create);
r.put('/collection-agents/:id', agentsWrite, agents.update);

// ---- Past-date approvals: a Chit admin, or the Manager for the other businesses too, asks to work on an earlier day; the Owner answers (checked inside).
r.get('/date-unlocks', dateUnlock.list);
r.post('/date-unlocks', dateUnlock.create);
r.post('/date-unlocks/:id/approve', superAdmin, dateUnlock.approve);
r.post('/date-unlocks/:id/reject', superAdmin, dateUnlock.reject);

// ---- Chit: reading needs any auction permission, changing needs 'auction'. Changing or reversing a record (group, member, auction, payout…) is the Owner's
// only; payments: the Chit admin corrects today's, an earlier day needs the Owner's approval (services/pastDate.js), as does keying in an earlier date.
const chitRead = can('auction', 'auctionread', 'auctioncollect', 'auctionpayout', 'chitcollect'), chitWrite = can('auction');
const plRead = can('plview');   // profit, commission and the company fund
const chitCollect = can('auction', 'chitcollect'); // collectors record payments; correcting or reversing them stays with 'auction'
r.get('/chit/groups', chitRead, chitBook.listGroups);
r.get('/chit/groups-dues', chitRead, chitBook.groupsDues);
r.get('/chit/cashbook', chitRead, chitBook.cashbook);
r.get('/chit/funds', chitRead, chitBook.funds);
r.get('/chit/groups/:id/fund-history', plRead, chitBook.fundHistory);
r.get('/chit/groups/:id/excess-paybacks', chitRead, chitBook.listExcessPaybacks);
r.post('/chit/groups/:id/excess-paybacks', chitWrite, bodyDate('chit', 'Excess paybacks'), chitBook.addExcessPayback);
r.post('/chit/excess-paybacks/:pid/reverse', chitWrite, correct('ChitExcessPayback', 'pid', 'Reversing excess paybacks'), chitBook.reverseExcessPayback);
r.post('/chit/groups/:id/settle', chitWrite, chitBook.settleGroup);
r.post('/chit/groups/:id/unsettle', chitWrite, superAdmin, chitBook.unsettleGroup);
r.get('/chit/corrections', chitRead, chitBook.corrections);
r.post('/chit/groups', chitWrite, chitBook.createGroup);
r.get('/chit/groups/:id', chitRead, chitBook.getGroup);
r.put('/chit/groups/:id', chitWrite, superAdmin, chitBook.updateGroup);
r.put('/chit/groups/:id/spares/:mid', chitWrite, superAdmin, chitBook.setSpare);
r.put('/chit/groups/:id/grace/:mid', chitWrite, chitBook.setGrace);   // extra days for a member before a late fee
r.put('/chit/groups/:id/plans/:mid', chitWrite, chitBook.setPlan);   // how a member pays in this group: daily, weekly or monthly
r.put('/chit/groups/:id/guarantor-check', chitWrite, superAdmin, chitBook.setGuarantorCheck);   // the group's guarantor check on or off
r.put('/chit/groups/:id/guarantors/:mid', chitWrite, chitBook.setGuarantor);   // a member's guarantor in this group, checked before their payout
r.post('/chit/groups/:id/renew', chitWrite, chitBook.renewGroup);
r.get('/chit/groups/:id/exits', chitRead, chitBook.listExits);
r.get('/chit/groups/:id/exits/check', chitRead, chitBook.checkExit);
r.post('/chit/groups/:id/exits', chitWrite, bodyDate('chit', 'Discontinuing'), chitBook.createExit);
r.get('/chit/bad-debts', chitRead, badDebt.list);
r.post('/chit/bad-debts', chitWrite, badDebt.create);
r.post('/chit/bad-debts/:id/collect', chitCollect, bodyDate('chit', 'Collections'), badDebt.collect);
r.post('/chit/bad-debts/:id/entries/:eid/reverse', chitWrite, correct('ChitBadDebt', 'id', 'Reversing collections', (x, req) => ((x.entries || []).find(e => e.id === req.params.eid) || {}).date), badDebt.reverseEntry);
r.post('/chit/bad-debts/:id/cancel', chitWrite, superAdmin, badDebt.cancel);
r.get('/chit/exits', chitRead, chitBook.allExits);   // every discontinued member and their refund (the Discontinued menu)
r.post('/chit/exits/:xid/refund', chitWrite, bodyDate('chit', 'Refunds'), chitBook.payRefund);
r.post('/chit/exits/:xid/reverse', chitWrite, correct('ChitExit', 'xid', 'Undoing', x => x.refundDate && x.refundDate < x.date ? x.refundDate : x.date), chitBook.reverseExit);
r.post('/chit/exits/:xid/give', chitWrite, chitBook.givePlace);
r.post('/chit/exits/:xid/give/undo', chitWrite, superAdmin, chitBook.undoGivePlace);
r.post('/chit/groups/:id/members', chitWrite, chitBook.addMember);
r.post('/chit/groups/:id/members/:mid/remove', chitWrite, superAdmin, chitBook.removeMember);
r.post('/chit/groups/:id/excess-members', chitWrite, chitBook.setExcessMember);
r.get('/chit/members', chitRead, chitBook.listMembers);
r.post('/chit/members/import/check', chitWrite, chitBook.checkImport);
r.post('/chit/members/import', chitWrite, chitBook.importMembers);
r.post('/chit/members', chitWrite, chitBook.createMember);
r.put('/chit/members/:id', chitWrite, superAdmin, chitBook.updateMember);
r.post('/chit/members/:id/company', chitWrite, chitBook.setCompany);   // "Is company?": the Chit admin marks or unmarks it (name and phone stay with the Owner)
r.get('/chit/groups/:id/auctions', chitRead, chitBook.listAuctions);
r.get('/chit/groups/:id/auctions/figures', chitRead, chitBook.auctionFigures);
r.post('/chit/groups/:id/auctions', chitWrite, bodyDate('chit', 'Auctions'), chitBook.recordAuction);
r.put('/chit/auctions/:aid', chitWrite, correct('ChitAuction', 'aid', 'Changes to auctions'), bodyDate('chit', 'Auctions'), chitBook.editAuction);
r.post('/chit/auctions/:aid/reverse', chitWrite, correct('ChitAuction', 'aid', 'Reversing auctions'), chitBook.reverseAuction);
r.post('/chit/auctions/:aid/held', chitWrite, chitBook.markHeld);
r.post('/chit/auctions/:aid/payouts', chitWrite, bodyDate('chit', 'Payouts'), chitBook.recordPayout);
r.put('/chit/payouts/:pid', chitWrite, chitBook.editPayout);   // the Chit admin corrects a payout of today; an earlier day needs the Owner's approval for that date (as payments)
r.post('/chit/payouts/:pid/reverse', chitWrite, correct('ChitPayout', 'pid', 'Reversing payouts'), chitBook.reversePayout);
r.get('/chit/groups/:id/collection/:month', chitRead, chitBook.getCollection);
r.get('/chit/groups/:id/collection/:month/activity', chitRead, chitBook.collectionActivity);   // one member's month: every entry added, corrected, moved and deleted, with who, when and why
r.post('/chit/groups/:id/collection/:month/payments', chitCollect, bodyDate('chit', 'Collections'), chitBook.collect);
r.post('/chit/groups/:id/collection/:month/move', chitWrite, chitBook.moveExcess);
r.put('/chit/payments/:pid', chitWrite, chitBook.editPayment);
r.post('/chit/payments/:pid/move', chitWrite, chitBook.movePayment);
r.post('/chit/payments/:pid/reverse', chitWrite, chitBook.reversePayment);
r.post('/chit/groups/:id/members/:mid/undo-moves', chitWrite, chitBook.undoMoves);
r.get('/chit/groups/:id/bulk-move', chitWrite, chitBook.bulkMovePreview);   // the payments of a month that would be moved to another month
r.post('/chit/groups/:id/bulk-move', chitWrite, chitBook.bulkMove);          // move the ticked ones together
r.post('/chit/bulk-moves/:bulkId/undo', chitWrite, chitBook.undoBulkMove);   // put a whole bulk move back   // every move of one member's money in a group, put back
r.get('/chit/payments/:pid/linked', chitWrite, chitBook.paymentLinked);   // what a delete takes with it
r.get('/chit/payments/:pid/receipt', chitRead, chitBook.receipt);
r.get('/chit/members/:id/dues', chitRead, chitBook.memberDuesView);
r.get('/chit/members/:id/passbook', chitRead, chitBook.memberPassbook);   // staff lookup: months, dividends, receipts and auction standing
r.post('/chit/members/:id/remarks', chitCollect, chitBook.addRemark);   // asked and did not pay: the reason, and who went
r.post('/chit/members/:id/collect', chitCollect, bodyDate('chit', 'Collections'), chitBook.collectFromMember);
r.post('/chit/wallet/:wid/reverse', chitWrite, chitBook.reverseWallet);
r.get('/chit/wallet/:wid/linked', chitWrite, chitBook.walletLinked);
r.get('/chit/wallet/:wid/receipt', chitRead, chitBook.walletReceipt);
r.get('/chit/collections/:linkId/receipt', chitRead, chitBook.collectionReceipt);
r.get('/chit/dues', chitRead, chitBook.allDues);
r.get('/chit/interest-ref', can('interestref'), chitBook.interestRef);   // internal late interest reference: managers only, never charged
r.get('/chit/day', chitRead, chitBook.dayReport);
r.get('/chit/day-book', chitRead, require('../controllers/cashController').dayBook);   // the day collection and payout summary, group by group and entry by entry
r.get('/chit/flow', chitRead, chitBook.flow);
r.get('/chit/summary', chitRead, chitBook.dailySummary);
r.get('/chit/to-pay', chitRead, chitBook.toPay);
r.get('/chit/full-report', chitRead, chitBook.fullReport);
r.get('/chit/final-report', chitRead, chitBook.finalReport);
r.get('/chit/check-report', chitRead, require('../controllers/cashController').checkReport);   // payouts to give against this chit month's collection: the real cash in hand
r.get('/chit/advance-report', chitRead, require('../controllers/cashController').advanceReport);   // members who paid ahead, group by group
r.get('/chit/collection-report', chitRead, chitBook.collectionReport);
// Two or more auctions in one month: how much of a payout came from the cash in hand (the Final report takes it off until the group pays it back).
r.get('/chit/extra-auctions', chitRead, chitBook.extraAuctions);
r.post('/chit/auctions/:id/cash-draw', chitWrite, bodyDate('chit', 'Entries'), chitBook.addCashDraw);
r.post('/chit/cash-draws/:id/reverse', chitWrite, correct('ChitCashDraw', 'id', 'Reversing entries'), chitBook.reverseCashDraw);
r.get('/chit/groups/:id/report', chitRead, chitBook.groupReport);
r.get('/chit/groups/:id/sheet/:month', chitRead, chitBook.monthSheet);
r.get('/chit/groups/:id/member-sheet', chitRead, chitBook.memberSheet);   // the Individual Group Report
r.get('/chit/members/:id/report', chitRead, chitBook.memberReport);
r.get('/chit/pl', plRead, chitBook.profitAndLoss);
// Company auctions: register, reports, terms and settlement entries (controllers/chitCompanyController.js).
r.get('/chit/company', chitRead, chitCompany.report);
r.get('/chit/company/auctions/:aid', chitRead, chitCompany.auction);
r.put('/chit/company/auctions/:aid/terms', chitWrite, superAdmin, chitCompany.updateTerms);
r.post('/chit/company/auctions/:aid/close', chitWrite, chitCompany.close);
r.post('/chit/company/auctions/:aid/reopen', chitWrite, superAdmin, chitCompany.reopen);
r.post('/chit/company/entries/preview', chitRead, chitCompany.preview);
r.post('/chit/company/entries', chitWrite, bodyDate('chit', 'Entries'), chitCompany.createEntry);
r.post('/chit/company/entries/:eid/reverse', chitWrite, correct('ChitCompanyEntry', 'eid', 'Reversing entries'), chitCompany.reverseEntry);

// ---- Property management: reading needs a Property permission; changing needs 'property'.
// Cash Management: Actual cash in hand, Daily cash transactions, Cash reconciliation history (controllers/cashController.js). Its own permissions; it never changes a Chit record.
const cash = require('../controllers/cashController');
const cashRead = can('cashview', 'cashentry', 'cashcount', 'cashapprove', 'cashcorrect'), cashEntry = can('cashentry', 'cashapprove'), cashCount = can('cashcount', 'cashapprove');
const cashApprove = can('cashapprove'), cashCorrect = can('cashcorrect');
r.get('/cash/overview', cashRead, cash.overview);   // the first screen: cash box, bank / UPI, the two together, and today's money in and out of every business
r.get('/cash/day', cashRead, cash.day);
r.get('/cash/summary', cashRead, cash.summary);
r.get('/cash/transactions', cashRead, cash.transactions);
r.get('/cash/history', cashRead, cash.history);
r.get('/cash/monthly', cashRead, cash.monthly);
r.get('/cash/schemes', cashRead, cash.schemes);
r.get('/cash/schemes-report', cashRead, cash.schemesReport);
r.get('/cash/commission', cashRead, cash.commission);
r.get('/cash/schemes/:id', cashRead, cash.schemeDetail);
r.get('/cash/transfer', cashEntry, cash.transferInfo);   // the balances shown in the Cash ↔ Bank Transfer window
r.post('/cash/transactions', can('cashentry', 'cashapprove', 'varavu'), bodyDate('cash', 'Cash entries'), cash.createTxn);
r.post('/cash/transactions/:id/approve', cashApprove, cash.approveTxn);
r.put('/cash/transactions/:id', cashCorrect, recordDate('cash', 'CashTxn', 'id', 'Changes to cash entries'), bodyDate('cash', 'Cash entries'), cash.correctTxn);
r.post('/cash/transactions/:id/reverse', cashCorrect, recordDate('cash', 'CashTxn', 'id', 'Reversing cash entries'), cash.reverseTxn);
r.post('/cash/verify', cashCount, cash.verify);
r.post('/cash/opening', cashApprove, bodyDate('cash', 'The opening cash'), cash.setOpening);
r.post('/cash/days/:date/count', cashCount, cash.count);
r.post('/cash/days/:date/approve', cashApprove, cash.approveDay);
r.post('/cash/days/:date/reopen', cashCorrect, async (req, res, next) => { await assertDate(req.user, 'cash', req.params.date, 'Reopening the day'); next(); }, cash.reopenDay);

// Agent cash handover (controllers/cashHandoverController.js): an agent sees and sends only their own; the cashier (who may count the office cash) approves, never their own.
const handover = require('../controllers/cashHandoverController');
r.get('/cash/handover', can('cashview', 'cashentry', 'cashcount', 'cashapprove', 'cashcorrect', 'auction', 'chitcollect', 'financecollect'), handover.day);
r.get('/cash/handover/summary', cashRead, handover.summary);
r.post('/cash/handover/send', can('auction', 'chitcollect', 'financecollect'), handover.send);
r.post('/cash/handover/approve', cashCount, handover.approve);
r.post('/cash/handover/:id/reverse', cashCorrect, recordDate('cash', 'CashHandover', 'id', 'Reversing handovers'), handover.reverse);

const prop = require('../controllers/propertyController'), pRead = can('property', 'propertyview'), pWrite = can('property');
r.get('/property/dashboard', pRead, prop.dashboard);
r.get('/property/properties', pRead, prop.listProperties);
r.post('/property/properties', pWrite, prop.createProperty);
r.put('/property/properties/:id', pWrite, prop.updateProperty);
r.get('/property/renters', pRead, prop.listRenters);
r.post('/property/renters', pWrite, prop.createRenter);
r.put('/property/renters/:id', pWrite, prop.updateRenter);
r.get('/property/agreements', pRead, prop.listAgreements);
r.post('/property/agreements', pWrite, prop.createAgreement);
r.get('/property/agreements/:id', pRead, prop.getAgreement);
r.put('/property/agreements/:id', pWrite, prop.updateAgreement);
r.post('/property/agreements/:id/payments', pWrite, prop.collect);
r.get('/property/agreements/:id/settlement', pRead, prop.settlementPreview);
r.post('/property/agreements/:id/close', pWrite, prop.close);
r.post('/property/agreements/:id/reopen', pWrite, superAdmin, prop.reopen);
r.post('/property/payments/:id/reverse', pWrite, prop.reversePayment);
r.put('/property/payments/:id', pWrite, prop.editPayment);
r.get('/property/payments/:id/receipt', pRead, prop.receipt);
r.get('/property/expenses', pRead, prop.listExpenses);
r.post('/property/expenses', pWrite, prop.createExpense);
r.post('/property/expenses/:id/reverse', pWrite, prop.reverseExpense);
r.get('/property/reports/:key', pRead, prop.report);

// ---- Finance: reading needs any Finance permission; each change names its own.
const fRead = can('finance', 'financeview', 'financecollect', 'financeapprove', 'financereverse', 'financereports', 'financesettings'), fWrite = can('finance');
const fCollect = can('financecollect'), fApprove = can('financeapprove'), fReverse = can('financereverse'), fReports = can('financereports');
r.get('/finance/dashboard', fRead, plRead, fin.dashboard);
r.get('/finance/home', fRead, fin.home);
r.get('/finance/clients', fRead, fin.listClients);
r.get('/finance/clients/check', fRead, fin.checkPhone);
r.post('/finance/clients', fWrite, fin.createClient);
r.get('/finance/clients/:id', fRead, fin.getClient);
r.put('/finance/clients/:id', fWrite, fin.updateClient);
r.post('/finance/clients/:id/status', fWrite, fin.setClientStatus);
r.post('/finance/clients/:id/merge', fApprove, fin.mergeClient);
r.get('/finance/clients/:id/ledger', fRead, finReports.clientLedger);
r.post('/finance/loans/preview', fRead, fin.previewLoan);
r.get('/finance/loans', fRead, fin.listLoans);
r.post('/finance/loans', can('finance', 'financeapprove'), bodyDate('finance', 'Loans', 'dateGiven'), fin.createLoan);
r.get('/finance/loans/:id', fRead, fin.getLoan);
r.put('/finance/loans/:id', can('finance', 'financeapprove'), bodyDate('finance', 'Loans', 'dateGiven'), fin.updateLoan);
r.post('/finance/loans/:id/submit', can('finance', 'financeapprove'), fin.submitLoan);
r.post('/finance/loans/:id/disburse', can('finance', 'financeapprove'), recordDate('finance', 'FinLoan', 'id', 'Loans', x => x.dateGiven), fin.disburseLoan);   // the controller checks the approval rule
r.post('/finance/loans/:id/cancel', can('finance', 'financeapprove'), fin.cancelLoan);
r.post('/finance/loans/:id/reverse-disbursement', fApprove, recordDate('finance', 'FinLoan', 'id', 'Reversing loans', x => (x.disbursement || {}).date || x.dateGiven), fin.reverseDisbursement);
r.post('/finance/loans/:id/terms', fApprove, fin.changeTerms);
r.post('/finance/loans/:id/close', fApprove, fin.closeLoan);
r.post('/finance/loans/:id/refund', fApprove, bodyDate('finance', 'Refunds'), fin.refundAdvance);
r.post('/finance/loans/:id/adjustments', fApprove, bodyDate('finance', 'Adjustments'), fin.addAdjustment);
r.post('/finance/adjustments/:id/reverse', fReverse, recordDate('finance', 'FinAdjustment', 'id', 'Reversing adjustments'), fin.reverseAdjustment);
r.get('/finance/loans/:id/ledger', fRead, fin.loanLedger);
r.post('/finance/loans/:id/allocate', fRead, fin.allocatePreview);
r.post('/finance/loans/:id/payments', fCollect, bodyDate('finance', 'Receipts'), fin.recordPayment);
r.get('/finance/payments', fRead, fin.listPayments);
r.get('/finance/payments/:id/receipt', fRead, fin.receipt);
r.post('/finance/payments/:id/reverse', fReverse, recordDate('finance', 'FinPayment', 'id', 'Reversing receipts'), fin.reversePayment);
r.post('/finance/accruals/run', can('finance', 'financeapprove'), fin.runAccruals);
r.get('/finance/dues', fRead, fin.dues);
r.get('/finance/followups', fRead, fin.listFollowUps);
r.post('/finance/loans/:id/followups', can('finance', 'financecollect'), fin.addFollowUp);
r.post('/finance/followups/:id/done', can('finance', 'financecollect'), fin.doneFollowUp);
r.get('/finance/expenses', can('finance', 'financeview', 'financereports', 'expenses'), fin.listExpenses);
r.post('/finance/expenses', can('finance', 'expenses'), bodyDate('finance', 'Expenses'), fin.createExpense);
r.post('/finance/expenses/:id/reverse', can('financereverse', 'expenses'), recordDate('finance', 'FinExpense', 'id', 'Reversing expenses'), fin.reverseExpense);
r.get('/finance/settings', fRead, fin.getSettings);
r.put('/finance/settings', can('settings', 'financesettings'), fin.updateSettings);
r.get('/finance/reports', fReports, finReports.list);
r.get('/finance/reports/:key', fReports, finReports.report);

// ---- Chit + Finance Ledger: one client over both businesses. Every answer holds only the business the user may see (checked inside); joining two records needs both.
const ledger = require('../controllers/clientLedgerController'), CHIT_READ = ['auction', 'auctionread', 'auctioncollect', 'auctionpayout', 'chitcollect'], FIN_READ = ['finance', 'financeview', 'financecollect', 'financeapprove', 'financereverse', 'financereports', 'financesettings'];
const lRead = can(...CHIT_READ, ...FIN_READ), lWrite = can('auction', 'finance', 'financeapprove');
r.get('/client-ledger/clients', lRead, ledger.clients);
r.get('/client-ledger/client', lRead, ledger.client);
r.get('/client-ledger/pl', lRead, plRead, ledger.profitLoss);
r.get('/client-ledger/records', lRead, ledger.records);
r.post('/client-ledger/links', lWrite, ledger.setLink);
r.post('/client-ledger/pan', lWrite, ledger.setPan);
r.get('/client-ledger/tds', lRead, can('tds'), ledger.listTds);
r.put('/client-ledger/company', lWrite, can('tds'), ledger.setCompany);
r.post('/client-ledger/tds', lWrite, can('tds'), ledger.createTds);
r.get('/client-ledger/tds-suggestions', lWrite, can('tds'), ledger.listSuggestions);
r.post('/client-ledger/tds-suggestions/approve', lWrite, can('tds'), ledger.approveSuggestion);
r.post('/client-ledger/tds-suggestions/dismiss', lWrite, can('tds'), ledger.dismissSuggestion);
r.post('/client-ledger/tds-suggestions/:id/restore', lWrite, can('tds'), ledger.restoreSuggestion);
r.post('/client-ledger/tds-challan', lWrite, can('tds'), ledger.addChallan);
r.post('/client-ledger/tds/:id/challan-undo', lWrite, can('tds'), recordDate('finance', 'TdsEntry', 'id', 'Undoing challans', x => (x.challan || {}).date), ledger.undoChallan);
r.post('/client-ledger/tds/:id/credit', lWrite, can('tds'), ledger.setCredit);
r.post('/client-ledger/tds/:id/reverse', lWrite, can('tds'), recordDate('finance', 'TdsEntry', 'id', 'Reversing TDS entries'), ledger.reverseTds);

// ---- Investor Borrowings: money borrowed from outside investors, the interest paid to them and the principal returned. Its own permissions, never part of Finance.
const inv = require('../controllers/investorController'), iRead = can('invborrow', 'invborrowview'), iWrite = can('invborrow');
r.get('/investors', iRead, inv.list);
r.get('/investors/transactions', iRead, inv.transactions);
r.get('/investors/ledger', iRead, inv.ledger);
r.get('/investors/borrowings/:id', iRead, inv.get);
r.get('/investors/borrowings/:id/quote', iWrite, inv.quote);
r.post('/investors/borrowings', iWrite, bodyDate('investors', 'Borrowings', 'startDate'), inv.create);
r.put('/investors/borrowings/:id', iWrite, recordDate('investors', 'InvestorBorrowing', 'id', 'Changes to borrowings', x => x.startDate), inv.update);
r.post('/investors/borrowings/:id/reverse', iWrite, recordDate('investors', 'InvestorBorrowing', 'id', 'Reversing borrowings', x => x.startDate), inv.reverse);
r.post('/investors/borrowings/:id/payments', iWrite, bodyDate('investors', 'Payments'), inv.pay);
r.post('/investors/payments/:id/reverse', iWrite, recordDate('investors', 'InvestorPayment', 'id', 'Reversing payments'), inv.reversePayment);

// ---- Expenses (what the business spends): signed in AND the 'expenses' permission
r.get('/expenses/daybook', can('expenses', 'cashview', 'cashentry', 'cashcount', 'cashapprove', 'cashcorrect'), expenses.daybook);   // Varavu & Outward report: all the money only for a login that may see the cash
r.put('/expenses/daybook/second', can('auction'), expenses.setSecond);
r.use('/expenses', can('expenses'));
r.get('/expenses', expenses.list);
r.post('/expenses', bodyDate('cash', 'Expenses'), expenses.create);
r.put('/expenses/:id', recordDate('cash', 'Expense', 'id', 'Changes to expenses'), bodyDate('cash', 'Expenses'), expenses.update);
r.delete('/expenses/:id', recordDate('cash', 'Expense', 'id', 'Deleting expenses'), expenses.remove);

// ---- Reports (the Thandal's date-range data; the other businesses are reported on from their own state)
r.get('/reports/daily', can('reports'), reports.daily);

// ---- Activity log
r.get('/audit', can('audit'), activity.list);
r.get('/audit/search', can('audit'), activity.search);
r.get('/audit/actions', can('audit'), activity.actions);

// ---- Users and roles
r.get('/users', can('users'), users.list);
r.post('/users', can('users'), users.create);
r.put('/users/:id', can('users'), users.update);
r.put('/users/:id/access', can('users'), users.setAccess);   // office hours and the menus open outside them (home access)
r.post('/users/:id/access/exception', can('users'), users.accessException);   // a temporary exception (hours, reason) or { end: true }
r.post('/users/:id/password', can('users'), users.resetPassword);
r.post('/users/:id/2fa/reset', auth.ownerOnly, users.resetTwoFactor);   // one Owner helps the other who lost their phone
r.delete('/users/:id', can('users'), users.remove);

r.get('/roles', can('roles', 'users'), roles.list);   // the Users screen needs the role list too
r.post('/roles', can('roles'), roles.create);
r.put('/roles/:id', can('roles'), roles.update);
r.delete('/roles/:id', can('roles'), roles.remove);

module.exports = r;

