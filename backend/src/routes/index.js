// All API routes, mounted under /api in app.js.
// Only /health and /auth/login are open. Everything else needs a signed-in user,
// and changes need the permission named next to the route (see config/permissions.js).
const { Router } = require('express');
const { Setting } = require('../models');
const { requireAuth, requirePermission: can, requireDeletePassword } = require('../middleware/auth');
const { collectorGate } = require('../middleware/collectorGate');
const { pattiGate } = require('../middleware/pattiGate');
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
const { bodyDate, superAdmin, superOf } = require('../services/pastDate');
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
r.post('/auth/login', auth.login);
// Before sign-in there is no organization to ask, so this is the first organization's name (there is only one until tenant sign-up exists).
r.get('/brand', async (req, res) => {
  const s = await runWithTenant(DEFAULT_TENANT_ID, () => Setting.findOne().lean());
  // The shop's name, address and logo as on the bills (Vegetables settings), for the sign-in page. Only what is printed on every bill: nothing private.
  let shop = null; try { shop = await runWithTenant(DEFAULT_TENANT_ID, () => require('../services/vegStore').shopHeading()); } catch (e) { shop = null; }
  res.json({ business: s ? s.business : 'Nellai Fruits', shop: shop && { name: shop.name, nameTa: shop.nameTa, shopNo: shop.shopNo, address: shop.address, phone: shop.phone, logo: shop.logo } });
}); // name on the sign-in page

// The owner's Patti rate link (no sign-in: the link's secret opens one sale date's rows only). controllers/vegRateLinkController.
const rateLink = require('../controllers/vegRateLinkController');
r.get('/public/owner-rates/:token', rateLink.ownerGet);
r.get('/public/owner-rates/:token/detail', rateLink.ownerDetail);   // one row's arrivals and sales, for the owner's link
r.put('/public/owner-rates/:token', rateLink.ownerSave);

// ---- Signed in from here on. Every successful change below is written to the activity log.
r.use(requireAuth);
r.use(audit);
r.use(requireDeletePassword); // every delete asks for the delete password, once one is set
r.use(collectorGate);         // a Field Collector login reaches only the collection screens
r.use(pattiGate);             // a role with the Vegetables restriction 'no Pattis' reaches no Patti screen or report
r.get('/auth/me', auth.me);
r.post('/auth/password', auth.changePassword);
r.post('/auth/logout-all', auth.logoutAll);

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

// ---- Collection Agents: who collects Chit and Finance money without a login (the list is under Options).
const agents = require('../controllers/collectionAgentController'), agentsWrite = can('auction', 'finance', 'settings');
r.get('/collection-agents', can('auction', 'chitcollect', 'finance', 'financecollect', 'settings'), agents.list);
r.post('/collection-agents', agentsWrite, agents.create);
r.put('/collection-agents/:id', agentsWrite, agents.update);

// ---- Past-date approvals (Chit and Vegetables): an admin asks to work on an earlier day, the Super Admin answers (checked inside).
r.get('/date-unlocks', dateUnlock.list);
r.post('/date-unlocks', dateUnlock.create);
r.post('/date-unlocks/:id/approve', superAdmin, dateUnlock.approve);
r.post('/date-unlocks/:id/reject', superAdmin, dateUnlock.reject);

// ---- Chit: reading needs any auction permission, changing needs 'auction'. Changing or reversing a record (group, member, auction, payout…) is the Super Admin's
// only; payments: the Chit admin corrects today's, an earlier day needs the Super Admin's approval (services/pastDate.js), as does keying in an earlier date.
const chitRead = can('auction', 'auctionread', 'auctioncollect', 'auctionpayout', 'chitcollect'), chitWrite = can('auction');
const chitCollect = can('auction', 'chitcollect'); // collectors record payments; correcting or reversing them stays with 'auction'
r.get('/chit/groups', chitRead, chitBook.listGroups);
r.get('/chit/groups-dues', chitRead, chitBook.groupsDues);
r.get('/chit/cashbook', chitRead, chitBook.cashbook);
r.get('/chit/funds', chitRead, chitBook.funds);
r.get('/chit/groups/:id/fund-history', chitRead, chitBook.fundHistory);
r.get('/chit/groups/:id/excess-paybacks', chitRead, chitBook.listExcessPaybacks);
r.post('/chit/groups/:id/excess-paybacks', chitWrite, bodyDate('chit', 'Excess paybacks'), chitBook.addExcessPayback);
r.post('/chit/excess-paybacks/:pid/reverse', chitWrite, superAdmin, chitBook.reverseExcessPayback);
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
r.post('/chit/bad-debts/:id/entries/:eid/reverse', chitWrite, superAdmin, badDebt.reverseEntry);
r.post('/chit/bad-debts/:id/cancel', chitWrite, superAdmin, badDebt.cancel);
r.get('/chit/exits', chitRead, chitBook.allExits);   // every discontinued member and their refund (the Discontinued menu)
r.post('/chit/exits/:xid/refund', chitWrite, bodyDate('chit', 'Refunds'), chitBook.payRefund);
r.post('/chit/exits/:xid/reverse', chitWrite, superAdmin, chitBook.reverseExit);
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
r.post('/chit/members/:id/company', chitWrite, chitBook.setCompany);   // "Is company?": the Chit admin marks or unmarks it (name and phone stay with the Super Admin)
r.get('/chit/groups/:id/auctions', chitRead, chitBook.listAuctions);
r.get('/chit/groups/:id/auctions/figures', chitRead, chitBook.auctionFigures);
r.post('/chit/groups/:id/auctions', chitWrite, bodyDate('chit', 'Auctions'), chitBook.recordAuction);
r.put('/chit/auctions/:aid', chitWrite, superAdmin, chitBook.editAuction);
r.post('/chit/auctions/:aid/reverse', chitWrite, superAdmin, chitBook.reverseAuction);
r.post('/chit/auctions/:aid/held', chitWrite, chitBook.markHeld);
r.post('/chit/auctions/:aid/payouts', chitWrite, bodyDate('chit', 'Payouts'), chitBook.recordPayout);
r.put('/chit/payouts/:pid', chitWrite, chitBook.editPayout);   // the Chit admin corrects a payout of today; an earlier day needs the Super Admin's approval for that date (as payments)
r.post('/chit/payouts/:pid/reverse', chitWrite, superAdmin, chitBook.reversePayout);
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
r.get('/chit/interest-ref', chitWrite, chitBook.interestRef);   // internal late interest reference: managers only, never charged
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
r.post('/chit/cash-draws/:id/reverse', chitWrite, superAdmin, chitBook.reverseCashDraw);
r.get('/chit/groups/:id/report', chitRead, chitBook.groupReport);
r.get('/chit/groups/:id/sheet/:month', chitRead, chitBook.monthSheet);
r.get('/chit/groups/:id/member-sheet', chitRead, chitBook.memberSheet);   // the Individual Group Report
r.get('/chit/members/:id/report', chitRead, chitBook.memberReport);
r.get('/chit/pl', chitRead, chitBook.profitAndLoss);
// Company auctions: register, reports, terms and settlement entries (controllers/chitCompanyController.js).
r.get('/chit/company', chitRead, chitCompany.report);
r.get('/chit/company/auctions/:aid', chitRead, chitCompany.auction);
r.put('/chit/company/auctions/:aid/terms', chitWrite, superAdmin, chitCompany.updateTerms);
r.post('/chit/company/auctions/:aid/close', chitWrite, chitCompany.close);
r.post('/chit/company/auctions/:aid/reopen', chitWrite, superAdmin, chitCompany.reopen);
r.post('/chit/company/entries/preview', chitRead, chitCompany.preview);
r.post('/chit/company/entries', chitWrite, bodyDate('chit', 'Entries'), chitCompany.createEntry);
r.post('/chit/company/entries/:eid/reverse', chitWrite, superAdmin, chitCompany.reverseEntry);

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
r.post('/cash/transactions', cashEntry, cash.createTxn);
r.post('/cash/transactions/:id/approve', cashApprove, cash.approveTxn);
r.put('/cash/transactions/:id', cashCorrect, cash.correctTxn);
r.post('/cash/transactions/:id/reverse', cashCorrect, cash.reverseTxn);
r.post('/cash/verify', cashCount, cash.verify);
r.post('/cash/opening', cashApprove, cash.setOpening);
r.post('/cash/days/:date/count', cashCount, cash.count);
r.post('/cash/days/:date/approve', cashApprove, cash.approveDay);
r.post('/cash/days/:date/reopen', cashCorrect, cash.reopenDay);

// Agent cash handover (controllers/cashHandoverController.js): an agent sees and sends only their own; the cashier (who may count the office cash) approves, never their own.
const handover = require('../controllers/cashHandoverController');
r.get('/cash/handover', can('cashview', 'cashentry', 'cashcount', 'cashapprove', 'cashcorrect', 'auction', 'chitcollect', 'financecollect'), handover.day);
r.get('/cash/handover/summary', cashRead, handover.summary);
r.post('/cash/handover/send', can('auction', 'chitcollect', 'financecollect'), handover.send);
r.post('/cash/handover/approve', cashCount, handover.approve);
r.post('/cash/handover/:id/reverse', cashCorrect, handover.reverse);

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
r.get('/finance/dashboard', fRead, fin.dashboard);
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
r.post('/finance/loans', can('finance', 'financeapprove'), fin.createLoan);
r.get('/finance/loans/:id', fRead, fin.getLoan);
r.put('/finance/loans/:id', can('finance', 'financeapprove'), fin.updateLoan);
r.post('/finance/loans/:id/submit', can('finance', 'financeapprove'), fin.submitLoan);
r.post('/finance/loans/:id/disburse', can('finance', 'financeapprove'), fin.disburseLoan);   // the controller checks the approval rule
r.post('/finance/loans/:id/cancel', can('finance', 'financeapprove'), fin.cancelLoan);
r.post('/finance/loans/:id/reverse-disbursement', fApprove, fin.reverseDisbursement);
r.post('/finance/loans/:id/terms', fApprove, fin.changeTerms);
r.post('/finance/loans/:id/close', fApprove, fin.closeLoan);
r.post('/finance/loans/:id/refund', fApprove, fin.refundAdvance);
r.post('/finance/loans/:id/adjustments', fApprove, fin.addAdjustment);
r.post('/finance/adjustments/:id/reverse', fReverse, fin.reverseAdjustment);
r.get('/finance/loans/:id/ledger', fRead, fin.loanLedger);
r.post('/finance/loans/:id/allocate', fRead, fin.allocatePreview);
r.post('/finance/loans/:id/payments', fCollect, fin.recordPayment);
r.get('/finance/payments', fRead, fin.listPayments);
r.get('/finance/payments/:id/receipt', fRead, fin.receipt);
r.post('/finance/payments/:id/reverse', fReverse, fin.reversePayment);
r.post('/finance/accruals/run', can('finance', 'financeapprove'), fin.runAccruals);
r.get('/finance/dues', fRead, fin.dues);
r.get('/finance/followups', fRead, fin.listFollowUps);
r.post('/finance/loans/:id/followups', can('finance', 'financecollect'), fin.addFollowUp);
r.post('/finance/followups/:id/done', can('finance', 'financecollect'), fin.doneFollowUp);
r.get('/finance/expenses', can('finance', 'financeview', 'financereports', 'expenses'), fin.listExpenses);
r.post('/finance/expenses', can('finance', 'expenses'), fin.createExpense);
r.post('/finance/expenses/:id/reverse', can('financereverse', 'expenses'), fin.reverseExpense);
r.get('/finance/settings', fRead, fin.getSettings);
r.put('/finance/settings', can('settings', 'financesettings'), fin.updateSettings);
r.get('/finance/reports', fReports, finReports.list);
r.get('/finance/reports/:key', fReports, finReports.report);

// ---- Vegetables wholesale (controllers/veg*.js). A business of its own: nothing here needs, or gives, a Finance or Chit permission.
// Reading needs any Vegetables permission. 'veg' runs everything day to day; 'vegpurchase' and 'vegsell' are the purchase and selling halves;
// 'vegcollect' only takes money from customers; 'vegapprove' cancels, corrects and overrides; 'vegreports' sees the reports.
const vegMaster = require('../controllers/vegMasterController'), vegBuy = require('../controllers/vegPurchaseController'), vegStock = require('../controllers/vegStockController');
const vegSell = require('../controllers/vegSalesController'), vegMoney = require('../controllers/vegMoneyController'), vegRep = require('../controllers/vegReportController');
const vegEntry = require('../controllers/vegEntryController'), vegFarmerPatti = require('../controllers/vegFarmerPattiController');
const vRead = can('veg', 'vegview', 'vegapprove', 'vegreports', 'vegcollect', 'vegpurchase', 'vegsell'), vBuy = can('veg', 'vegpurchase'), vSell = can('veg', 'vegsell');
const vOps = can('veg'), vApprove = can('vegapprove'), vAny = can('veg', 'vegpurchase', 'vegsell');
// The counter enters arrivals; it reads only the vegetables, farmers and customers it needs for that (the parties without balances).
const vEntry = can('veg', 'vegpurchase', 'vegcounter', 'vegdesk'), vEntryRead = can('veg', 'vegview', 'vegapprove', 'vegreports', 'vegcollect', 'vegpurchase', 'vegsell', 'vegcounter', 'vegdesk');
const vDeskRead = can('veg', 'vegview', 'vegapprove', 'vegreports', 'vegcollect', 'vegpurchase', 'vegsell', 'vegdesk'), vRetail = can('veg', 'vegsell', 'vegdesk'), vCollect = can('veg', 'vegsell', 'vegcollect', 'vegdesk');   // the front desk (vegdesk) reaches only what its four jobs need
r.get('/veg/dashboard', vRead, vegRep.dashboard);
r.get('/veg/arrival-dashboard', vRead, vegRep.arrivalDashboard);   // the admin's figures for the counter's arrivals
r.get('/veg/items/frequent', vEntryRead, vegMaster.frequentItems);
r.get('/veg/items/farmers', vEntryRead, vegMaster.itemFarmers);
r.get('/veg/items/images', vEntryRead, vegMaster.itemThumbs);   // every vegetable's thumbnail (before /veg/items/:id)
r.get('/veg/items/:id/image', vEntryRead, vegMaster.itemImage);
r.put('/veg/items/:id/image', vBuy, vegMaster.setItemImage);   // { image, thumb } as data URLs
r.delete('/veg/items/:id/image', vBuy, vegMaster.removeItemImage);   // the farmers who brought each vegetable lately, for the Farmer choice on an arrival line   // the usual vegetables (most arrived and sold lately), for the vegetable choice (before /veg/items/:id)
r.get('/veg/items', vEntryRead, vegMaster.listItems);
r.post('/veg/items', can('veg', 'vegpurchase', 'vegcollect'), vegMaster.createItem);   // the Field Collector too (a vegetable new on a Load invoice)
r.post('/veg/items/import', vBuy, vegMaster.importItems);   // from an Excel sheet: { rows, save? }
r.put('/veg/items/:id', vBuy, vegMaster.updateItem);
r.delete('/veg/items/:id', vBuy, vegMaster.deleteItem);   // only one never used
r.get('/veg/parties', vEntryRead, vegMaster.listParties);
r.get('/veg/stopped-customers', vEntryRead, vegRep.stoppedCustomers);   // customers who stopped buying, for the entry screens' warning
r.post('/veg/parties', can('veg', 'vegpurchase', 'vegsell', 'vegcounterparty', 'vegdesk', 'vegcollect'), vegMaster.createParty);          // customers: selling; vendors and transport: purchase (checked inside)
r.post('/veg/parties/import', vAny, vegMaster.importParties);   // customers or farmers from an Excel sheet: { kind, rows, save? }
r.post('/veg/parties/opening-balances', vApprove, vegMaster.openingBalances);   // many opening balances at once (an approver)
r.post('/veg/parties/credit-limits', vApprove, vegMaster.creditLimits);   // many customers' credit limits at once (the Vegetable admin)
r.get('/veg/parties/:id', vDeskRead, vegMaster.getParty);
r.put('/veg/parties/:id', vAny, vegMaster.updateParty);
r.delete('/veg/parties/:id', vAny, vegMaster.deleteParty);   // only one with no history; the kind's own permission is checked inside
r.get('/veg/rates', vDeskRead, vegMaster.getRates);
r.put('/veg/rates', can('veg', 'vegsell', 'vegapprove'), vegMaster.setRates);
r.get('/veg/settings', vDeskRead, vegMaster.getSettings);
r.put('/veg/settings', vApprove, vegMaster.updateSettings);
r.get('/veg/transports', vRead, vegBuy.listTransports);
r.post('/veg/transports', vBuy, vegBuy.createTransport);
r.get('/veg/transports/:id', vRead, vegBuy.getTransport);
r.put('/veg/transports/:id', vBuy, vegBuy.updateTransport);
r.post('/veg/transports/:id/cancel', vBuy, vegBuy.cancelTransport);
// Arrival entry at the counter: drafts and submitted arrivals (no stock until approved).
const vegArrive = require('../controllers/vegArrivalEntryController');
const vegLoadInv = require('../controllers/vegLoadInvoiceController');   // the load invoice: farmer, vegetable and boxes, before the arrival
r.get('/veg/load-invoices', vEntryRead, vegLoadInv.list);
r.get('/veg/load-invoices/:id', vEntryRead, vegLoadInv.get);
r.get('/veg/vehicle-rent', vEntryRead, vegLoadInv.vehicleRent);   // the Vehicle rent page: loads with their rent, paid and due, and the retail cash of a day
r.post('/veg/vehicle-rent/pay', can('veg', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegcollect', 'vegapprove'), vegLoadInv.payVehicleRent);   // a vehicle's rent due on all its loads, paid in one payment
r.post('/veg/load-invoices/:id/rent', can('veg', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegcollect', 'vegapprove'), vegLoadInv.setRent);   // the rent of a load set on its own
r.get('/veg/load-invoices/:id/rent', vEntryRead, vegLoadInv.rent);   // the vehicle rent of a load, what is paid, and the retail cash sales of the day that can pay it
r.post('/veg/load-invoices/:id/pay-rent', can('veg', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegcollect', 'vegapprove'), vegLoadInv.payRent);   // the rent paid in cash out of the day's retail cash sales (an expense, Vehicle rent)
r.get('/veg/load-stock', vEntryRead, vegLoadInv.stock);
r.post('/veg/load-stock/wastage', vApprove, vegLoadInv.toWastage);
r.post('/veg/load-stock/closing', can('veg', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegsell', 'vegapprove'), vegLoadInv.closingStock);   // boxes / bags left weighed and kept as closing stock (sold the next day)   // unsold load stock moved to Wastage (the Vegetable admin)
r.post('/veg/load-invoices/:id/lines/:lineId/open-bag', can('veg', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegsell', 'vegapprove'), vegLoadInv.openBag);   // a bag split to sell by the kg
r.post('/veg/load-invoices/:id/lines/:lineId/open-box', can('veg', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegsell', 'vegapprove'), vegLoadInv.openBox);   // a box split to sell by the kg
r.put('/veg/load-invoices/:id/lines/:lineId/opened', can('veg', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegsell', 'vegapprove'), vegLoadInv.editOpened);   // correct the bags / boxes opened and their loose kg (with a reason)
// Selling more of a load line than is left: the Vegetable admin asks, the Super Admin answers (used once, on the day approved).
// (the Super Admin's oversell approval is gone: a load line is never sold beyond what is left)
r.post('/veg/load-invoices', can('veg', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegcollect', 'vegapprove'), vegLoadInv.create);
r.put('/veg/load-invoices/:id', can('veg', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegcollect', 'vegapprove'), vegLoadInv.update);
r.post('/veg/load-invoices/:id/cancel', can('veg', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegcollect', 'vegapprove'), vegLoadInv.cancel);
r.get('/veg/box-statement', vEntryRead, vegArrive.boxStatement);   // the Box statement for a date and time window: boxes received, issued, sold, remaining (boxes only, no prices)
r.get('/veg/arrival-entries', vEntryRead, vegArrive.list);   // the counter sees only its own (checked inside)
// Billing approved arrivals (before /:id): one invoice per buyer; the price changed or rejected kg billed only by an approver (checked inside).
const vBill = can('veg', 'vegsell', 'vegapprove');
r.get('/veg/arrival-entries/to-bill', vBill, vegArrive.toBill);
r.post('/veg/arrival-entries/bill', vBill, vegArrive.bill);
r.post('/veg/arrival-entries/check-customer', can('vegarrivalapprove'), vegArrive.checkCustomer);   // Check & approve by customer (before /:id routes)
r.post('/veg/arrival-entries', vEntry, vegArrive.create);
r.get('/veg/arrival-entries/:id', vEntryRead, vegArrive.get);
r.put('/veg/arrival-entries/:id', vEntry, vegArrive.update);
r.post('/veg/arrival-entries/:id/submit', vEntry, vegArrive.submit);
r.post('/veg/arrival-entries/:id/discard', vEntry, vegArrive.discard);
r.post('/veg/arrival-entries/:id/restore', vApprove, vegArrive.restore);   // the Vegetable Admin (or Super Admin) brings back a deleted arrival
r.post('/veg/arrival-entries/:id/request-correction', vEntry, vegArrive.requestCorrection);   // the counter's own (checked inside)
r.post('/veg/arrival-entries/:id/prices', can('vegarrivalapprove'), vegArrive.setPrices);                       // the admin enters the price of each vegetable on the counter's list
r.post('/veg/arrival-entries/:id/approve', can('vegarrivalapprove'), vegArrive.approve);                        // makes the stock, once
r.post('/veg/arrival-entries/:id/unapprove', vApprove, vegArrive.unapprove);                    // only while that stock is untouched
r.post('/veg/arrival-entries/:id/correct', can('vegapprove', 'vegsuperedit', 'vegarrivalapprove', 'vegcounter', 'vegdesk'), vegArrive.correct);   // who may correct which arrival: checked inside
r.post('/veg/arrival-entries/:id/dismiss-request', vApprove, vegArrive.dismissRequest);
r.get('/veg/arrivals', vRead, vegEntry.listArrivals);
r.post('/veg/arrivals', vBuy, vegEntry.createArrival);
r.post('/veg/arrivals/close-due', vBuy, vegEntry.closeDue);
r.get('/veg/arrivals/:id', vRead, vegEntry.getArrival);
r.post('/veg/arrivals/:id/close', vBuy, vegEntry.closeArrival);
r.post('/veg/arrivals/:id/cancel', vBuy, vegEntry.cancelArrival);
// The day's sales sheet (Sales entry), Patti rate fixing and Credit bill (vegDaySheetController).
const vegDay = require('../controllers/vegDaySheetController');
r.get('/veg/day-sales', vRead, vegDay.list);
r.post('/veg/day-sales', vSell, vegDay.create);
r.put('/veg/day-sales/:id', vSell, vegDay.update);
r.post('/veg/day-sales/:id/delete', vSell, vegDay.remove);
r.get('/veg/rate-fixing', vRead, vegDay.rateFixing);
r.get('/veg/rate-fixing/detail', vRead, vegDay.rateFixingDetail);   // one row's arrivals and sales of the day: every kg and price behind it
r.post('/veg/rate-fixing', vBuy, vegDay.fixRates);
r.post('/veg/rate-fixing/save', vBuy, vegDay.saveRates);   // Save rates: the weights and rates for the Farmer Patti, no Patti made
r.get('/veg/rate-fixing/link', vBuy, rateLink.get);   // the owner's link of the sale date
r.post('/veg/rate-fixing/link', vBuy, rateLink.create);
r.post('/veg/rate-fixing/link/:id/revoke', vBuy, rateLink.revoke);
r.post('/veg/rate-fixing/link/:id/reopen', vBuy, rateLink.reopen);
r.get('/veg/day-bills', vRead, vegDay.dayBills);
r.post('/veg/day-bills', vSell, vegDay.createBills);
r.get('/veg/retail-bills/arrivals', vRetail, vegDay.retailArrivals);   // arrival lines with kg left to sell
r.post('/veg/retail-bills', vRetail, vegDay.retailBill);   // one customer's sale with the farmer on each line, billed at once
r.post('/veg/order-bills', vRetail, vegDay.orderBill);
r.get('/veg/retail-bills/:id/lines', vRetail, vegDay.billLines);   // a Retail bill's lines, to change it
r.put('/veg/retail-bills/:id', vRetail, vegDay.editRetailBill);   // change a Retail bill (same number; kg and boxes go back and are taken again)
r.get('/veg/order-bills/:id/lines', vRetail, vegDay.billLines);
r.put('/veg/order-bills/:id', vRetail, vegDay.editOrderBill);   // change an Order bill (same number)   // an order bill: vegetable, kg and price for a customer, with no arrival, no farmer, no boxes and no Patti
r.get('/veg/farmer-stock', vRead, vegEntry.farmerStock);
r.get('/veg/farmer-patti/queue', vBuy, vegFarmerPatti.queue);
r.get('/veg/farmer-patti/overdue', vRead, vegFarmerPatti.overdue);   // earlier days' sales not yet in a Patti (the Dashboard banner)
r.get('/veg/farmer-patti/prepare', vBuy, vegFarmerPatti.prepare);
r.post('/veg/farmer-patti', vBuy, vegFarmerPatti.create);
r.post('/veg/farmer-patti/cash-sale', vBuy, vegFarmerPatti.cashSale);
r.get('/veg/farmer-patti/cash-sales', vBuy, vegFarmerPatti.cashSales);   // the farmer's cash sales not yet in a Patti
r.put('/veg/farmer-patti/cash-sales/:id', vBuy, vegFarmerPatti.cashSaleEdit);   // correct the vegetable, kg or price of one
r.post('/veg/farmer-patti/cash-sales/:id/delete', vBuy, vegFarmerPatti.cashSaleRemove);   // remove a wrong one   // a cash sale typed on the Patti page: made as a Sales entry line of the farmer
r.get('/veg/pattis/:id/trace', vRead, vegFarmerPatti.trace);   // where a Patti's vegetables came from (a deleted one too)
r.get('/veg/farmer-patti/:id/more', vBuy, vegFarmerPatti.more);               // the farmer's eligible sales and stock
r.put('/veg/farmer-patti/:id', vBuy, vegFarmerPatti.update);                   // edit a saved Patti (date, kg, rates, commission, deductions, advance, note)
r.post('/veg/farmer-patti/:id/add-sales', vBuy, vegFarmerPatti.addSales);
r.post('/veg/farmer-patti/:id/add-leftover', vBuy, vegFarmerPatti.addLeftover);   // the farmer's load leftover paid on the open Patti      // add chosen sales to the open Patti
r.post('/veg/farmer-patti/:id/split', vBuy, vegFarmerPatti.split);             // part of the Patti goes to other farmers' Pattis (one load, many farmers)
r.post('/veg/farmer-patti/:id/close', vBuy, vegFarmerPatti.close);             // the user closes it, on purpose
r.post('/veg/farmer-patti/:id/reopen', vApprove, vegFarmerPatti.reopen);       // an approver, with a reason
r.post('/veg/sales-entry', vSell, vegEntry.salesEntry);
r.get('/veg/pending-pattis/not-made', vRead, async (req, res) => res.json({ farmers: await require('../services/vegPendingPattis').notMade({ vendorId: String(req.query.vendorId || '') }) }));   // arrivals with no Patti made yet (billed or in stock)
r.get('/veg/pending-pattis/double-entries', vRead, async (req, res) => res.json({ rows: await require('../services/vegPendingPattis').doubleEntries() }));   // arrival lines marked a double entry
r.post('/veg/arrival-entries/:id/lines/:lineId/double-entry', can('veg', 'vegpurchase', 'vegapprove'), vegArrive.doubleEntry);   // mark / unmark a line entered twice
r.get('/veg/pending-pattis', vRead, async (req, res) => res.json({ rows: await require('../services/vegPendingPattis').pendingPattis({ vendorId: String(req.query.vendorId || '') }) }));   // confirmed Pattis not fully paid, with the arrivals each pays for
r.get('/veg/pattis', vRead, vegBuy.listPattis);
r.post('/veg/pattis', vBuy, vegBuy.createPatti);
r.get('/veg/pattis/:id', vRead, vegBuy.getPatti);
r.put('/veg/pattis/:id', vBuy, vegBuy.updatePatti);
r.post('/veg/pattis/:id/inspect', vBuy, vegBuy.inspectPatti);
r.post('/veg/pattis/:id/confirm', vBuy, vegBuy.confirmPatti);
r.post('/veg/pattis/:id/cancel', vBuy, vegBuy.cancelPatti);         // a confirmed Patti needs 'vegapprove' (checked inside)
r.post('/veg/pattis/:id/restore', vBuy, vegBuy.restorePatti);       // bring a cancelled Patti back (draft, or a Patti made from sales)
r.delete('/veg/pattis/:id', vBuy, vegBuy.removePatti);              // delete a cancelled Patti for good (asks for the delete password)
r.post('/veg/pattis/:id/correct', vApprove, vegBuy.correctPatti);
r.post('/veg/pattis/:id/approve-rejected', vApprove, vegBuy.approveRejected);
r.get('/veg/quality', vRead, vegBuy.quality);
r.get('/veg/stock', vRead, vegStock.stock);
r.get('/veg/batches/:id', vRead, vegStock.getBatch);
r.get('/veg/moves', vRead, vegStock.moves);
r.post('/veg/opening', vApprove, vegStock.opening);
r.post('/veg/transfers', vOps, vegStock.transfer);
r.get('/veg/wastage', vRead, vegStock.listWastage);
r.post('/veg/wastage', vOps, vegStock.createWastage);
r.post('/veg/wastage/:id/reverse', vApprove, vegStock.reverseWastage);
r.get('/veg/dayend', vRead, vegStock.dayEnd);
r.post('/veg/dayend', can('veg', 'vegapprove'), vegStock.closeDay);
r.get('/veg/carryover', vRead, vegStock.carryover);
r.get('/veg/trays', vDeskRead, vegStock.trays);
r.post('/veg/trays', can('veg', 'vegpurchase', 'vegsell', 'vegdesk'), vegStock.postTray);
r.post('/veg/trays/office-count', vApprove, vegStock.officeCount);   // the office's own tray count set to what was counted (an approver)
r.post('/veg/trays/opening-import', vApprove, vegStock.importOpeningTrays);
r.get('/veg/trays/openings', vApprove, vegStock.openingTrays);   // each one's opening trays now, for the bulk entry
r.post('/veg/trays/opening-bulk', vApprove, vegStock.openingTraysBulk);   // many opening trays at once (an approver)   // opening trays from an Excel sheet: { kind, rows, date?, save? }
r.post('/veg/trays/:id/reverse', vApprove, vegStock.reverseTray);
r.post('/veg/buy-deliver', vAny, require('../controllers/vegDirectController').buyDeliver);   // needs both halves (checked inside)
r.post('/veg/buy-deliver/import', vAny, require('../controllers/vegDirectController').importBuyDeliver);   // loads from an Excel sheet: { date, rows, save? }
r.get('/veg/distributions', vRead, vegSell.listDistributions);
r.post('/veg/distributions', vSell, vegSell.createDistribution);
r.get('/veg/distributions/:id', vRead, vegSell.getDistribution);
r.post('/veg/distributions/:id/deliver', vSell, vegSell.deliver);
r.post('/veg/distributions/:id/cancel', vSell, vegSell.cancelDistribution);
r.post('/veg/distributions/:id/invoice', vSell, vegSell.invoiceDistribution);
r.get('/veg/invoices', vDeskRead, vegSell.listInvoices);
r.post('/veg/invoices', vSell, vegSell.createInvoice);
r.post('/veg/invoices/merge', vApprove, vegSell.mergeInvoices);
r.post('/veg/invoices/:id/split', vApprove, vegSell.splitInvoice);   // the vegetables chosen go to a new bill of the same customer and day   // a customer's bills of one day made into one (before /:id)
r.get('/veg/invoices/:id', vDeskRead, vegSell.getInvoice);
r.put('/veg/invoices/:id', can('veg', 'vegsell', 'vegapprove'), vegSell.editInvoice);   // an approver, or the one an approver allowed (checked inside)
r.post('/veg/invoices/:id/date', superOf('veg'), vegSell.changeInvoiceDate);   // the Super Admin (or the head of Vegetables) corrects the date of any bill, of any day
r.post('/veg/invoices/:id/cancel', can('veg', 'vegsell', 'vegapprove'), vegSell.cancelInvoice);
r.get('/veg/returns', vRead, vegSell.listReturns);
r.post('/veg/returns', vAny, vegSell.createReturn);                // customer: selling; vendor: purchase (checked inside)
r.get('/veg/returns/:id', vRead, vegSell.getReturn);
r.post('/veg/returns/:id/inspect', can('veg', 'vegsell'), vegSell.inspectReturn);
r.post('/veg/returns/:id/cancel', vApprove, vegSell.cancelReturn);
r.get('/veg/payments', vDeskRead, vegMoney.listPayments);
r.get('/veg/collect-plan', vCollect, vegMoney.collectPlan);   // a customer's unpaid invoices and past balance, to collect against
r.get('/veg/collect-summary', vCollect, vegMoney.collectSummary);   // one customer's account for the day: outstanding, collected today, deduction, pending, and the statement to print
r.post('/veg/payments/collect', vCollect, vegMoney.collect);
r.post('/veg/payments/day-collection', vCollect, vegMoney.dayCollection);   // the day's collection, customer by customer, in one go (before /:id routes)   // one receipt over several invoices and the past balance (before /:id routes)
r.post('/veg/payments', can('veg', 'vegpurchase', 'vegsell', 'vegcollect', 'vegdesk'), vegMoney.createPayment);
r.get('/veg/farmer-payout', can('veg', 'vegpurchase'), vegMoney.farmerPayoutPlan);   // farmers with Pattis to pay, oldest first
r.post('/veg/payments/farmer-payout', can('veg', 'vegpurchase'), vegMoney.farmerPayout);   // one or many farmers paid over their Pattis in one save   // in / out checked inside
r.get('/veg/parties/:id/advances', can('veg', 'vegpurchase', 'vegapprove'), vegMoney.advances);   // a farmer's advances: given, taken back by Pattis, pending
r.post('/veg/parties/:id/advances/apply', vApprove, vegMoney.applyAdvanceNow);   // the farmer's advance set against their Pattis still to be paid (oldest first)
r.put('/veg/payments/:id/advance', vApprove, vegMoney.editAdvance);   // an advance put right (amount, date, mode), with a reason
r.put('/veg/payments/:id', can('veg', 'vegpurchase', 'vegsell', 'vegcollect', 'vegdesk', 'vegapprove'), vegMoney.editPayment);   // a payment to a farmer / transport put right in place, with a reason
r.post('/veg/payments/:id/reverse', can('veg', 'vegpurchase', 'vegsell', 'vegcollect', 'vegdesk', 'vegapprove'), vegMoney.reversePayment);
r.get('/veg/dues', vRead, vegMoney.dues);
r.get('/veg/expenses', vRead, vegMoney.listExpenses);
r.post('/veg/expenses', vOps, vegMoney.createExpense);
r.post('/veg/expenses/:id/reverse', can('veg', 'vegapprove'), vegMoney.reverseExpense);
// The front desk and the Field Collector (vegcollect) get the Load invoice reports only (no prices or money in them); everything else needs Vegetables: reports.
const DESK_REPORTS = ['loadinvoices', 'loadinvoicetotals'];
const vRep = (req, res, next) => { const p = req.user.permissions || [];
  if (p.includes('vegreports') || ((p.includes('vegdesk') || p.includes('vegcollect')) && (!req.params.key || DESK_REPORTS.includes(req.params.key)))) return next();
  return can('vegreports')(req, res, next); };
r.get('/veg/reports', vRep, (req, res) => ((req.user.permissions || []).includes('vegreports') ? vegRep.list(req, res) : vegRep.list(req, res, DESK_REPORTS)));
r.get('/veg/daily-statement', vRep, vegRep.dailyStatement);   // the owner's profit and loss of the dates, as a statement
r.get('/veg/reports/:key', vRep, vegRep.report);

// ---- Chit + Finance Ledger: one client over both businesses. Every answer holds only the business the user may see (checked inside); joining two records needs both.
const ledger = require('../controllers/clientLedgerController'), CHIT_READ = ['auction', 'auctionread', 'auctioncollect', 'auctionpayout', 'chitcollect'], FIN_READ = ['finance', 'financeview', 'financecollect', 'financeapprove', 'financereverse', 'financereports', 'financesettings'];
const lRead = can(...CHIT_READ, ...FIN_READ), lWrite = can('auction', 'finance', 'financeapprove');
r.get('/client-ledger/clients', lRead, ledger.clients);
r.get('/client-ledger/client', lRead, ledger.client);
r.get('/client-ledger/pl', lRead, ledger.profitLoss);
r.get('/client-ledger/records', lRead, ledger.records);
r.post('/client-ledger/links', lWrite, ledger.setLink);
r.post('/client-ledger/pan', lWrite, ledger.setPan);
r.get('/client-ledger/tds', lRead, ledger.listTds);
r.put('/client-ledger/company', lWrite, ledger.setCompany);
r.post('/client-ledger/tds', lWrite, ledger.createTds);
r.get('/client-ledger/tds-suggestions', lWrite, ledger.listSuggestions);
r.post('/client-ledger/tds-suggestions/approve', lWrite, ledger.approveSuggestion);
r.post('/client-ledger/tds-suggestions/dismiss', lWrite, ledger.dismissSuggestion);
r.post('/client-ledger/tds-suggestions/:id/restore', lWrite, ledger.restoreSuggestion);
r.post('/client-ledger/tds-challan', lWrite, ledger.addChallan);
r.post('/client-ledger/tds/:id/challan-undo', lWrite, ledger.undoChallan);
r.post('/client-ledger/tds/:id/credit', lWrite, ledger.setCredit);
r.post('/client-ledger/tds/:id/reverse', lWrite, ledger.reverseTds);

// ---- Investor Borrowings: money borrowed from outside investors, the interest paid to them and the principal returned. Its own permissions, never part of Finance.
const inv = require('../controllers/investorController'), iRead = can('invborrow', 'invborrowview'), iWrite = can('invborrow');
r.get('/investors', iRead, inv.list);
r.get('/investors/transactions', iRead, inv.transactions);
r.get('/investors/ledger', iRead, inv.ledger);
r.get('/investors/borrowings/:id', iRead, inv.get);
r.get('/investors/borrowings/:id/quote', iWrite, inv.quote);
r.post('/investors/borrowings', iWrite, inv.create);
r.put('/investors/borrowings/:id', iWrite, inv.update);
r.post('/investors/borrowings/:id/reverse', iWrite, inv.reverse);
r.post('/investors/borrowings/:id/payments', iWrite, inv.pay);
r.post('/investors/payments/:id/reverse', iWrite, inv.reversePayment);

// ---- Expenses (what the business spends): signed in AND the 'expenses' permission
r.get('/expenses/daybook', can('expenses', 'cashview', 'cashentry', 'cashcount', 'cashapprove', 'cashcorrect'), expenses.daybook);   // Varavu & Outward report: all the money only for a login that may see the cash
r.put('/expenses/daybook/second', can('auction'), expenses.setSecond);
r.use('/expenses', can('expenses'));
r.get('/expenses', expenses.list);
r.post('/expenses', expenses.create);
r.put('/expenses/:id', expenses.update);
r.delete('/expenses/:id', expenses.remove);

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
r.delete('/users/:id', can('users'), users.remove);

r.get('/roles', can('roles', 'users'), roles.list);   // the Users screen needs the role list too
r.post('/roles', can('roles'), roles.create);
r.put('/roles/:id', can('roles'), roles.update);
r.delete('/roles/:id', can('roles'), roles.remove);

// Requests to edit or delete a bill or an arrival: anyone who works on them asks (the collector at the desk, vegdesk, too: about their own); an approver answers.
const vegChange = require('../controllers/vegChangeController'), vAsk = can('veg', 'vegsell', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegapprove');
r.get('/veg/change-requests', vAsk, vegChange.list);
r.post('/veg/change-requests', vAsk, vegChange.create);
r.post('/veg/change-requests/:id/approve', vApprove, vegChange.approve);
r.post('/veg/change-requests/:id/reject', vApprove, vegChange.reject);
r.get('/veg/delete-plan', vApprove, vegChange.deletePlan);   // what deleting an arrival, bill or Patti takes with it
r.post('/veg/delete', vApprove, vegChange.deleteAll);        // a bill or a Patti alone; an arrival with its bills and Pattis (payments reversed)

module.exports = r;

