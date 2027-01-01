// What each change to the API means, for the audit trail: a stable action code, the kind of record it touches and which
// URL parameter names that record. Rules are matched on "METHOD route" exactly as routes/index.js writes the route.
// `important` marks the actions the owner asked to see on the audit screen first (money, approvals, configuration, users).
const R = (key, action, entityType, param, extra = {}) => ({ key, action, entityType, param, ...extra });

const RULES = [
  R('POST /chit/groups', 'chit_group_created', 'chit_group', null, { important: true, label: 'Chit group created' }),
  R('PUT /chit/groups/:id', 'chit_group_changed', 'chit_group', 'id', { important: true, label: 'Chit group changed' }),
  R('PUT /chit/groups/:id/grace/:mid', 'chit_grace_changed', 'chit_group', 'id', { important: true, label: 'Chit extra grace days changed' }),
  R('PUT /chit/groups/:id/plans/:mid', 'chit_plan_changed', 'chit_group', 'id', { important: true, label: 'Chit payment plan changed' }),
  R('PUT /chit/groups/:id/guarantor-check', 'chit_guarantor_check_changed', 'chit_group', 'id', { important: true, label: 'Chit guarantor check turned on or off' }),
  R('PUT /chit/groups/:id/guarantors/:mid', 'chit_guarantor_changed', 'chit_group', 'id', { important: true, label: 'Chit guarantor recorded' }),
  R('PUT /chit/groups/:id/spares/:mid', 'chit_group_spare_changed', 'chit_group', 'id', { important: true, label: 'Chit spare place changed' }),
  R('POST /chit/groups/:id/renew', 'chit_group_renewed', 'chit_group', 'id', { important: true, label: 'Chit group next round started' }),
  R('POST /chit/groups/:id/exits', 'chit_member_discontinued', 'chit_group', 'id', { important: true, label: 'Chit member discontinued' }),
  R('POST /chit/auctions/:id/cash-draw', 'chit_cash_in_hand_taken', 'chit_cash_draw', null, { important: true, label: 'Chit payout taken from cash in hand (two or more auctions in a month)' }),
  R('POST /chit/cash-draws/:id/reverse', 'chit_cash_in_hand_reversed', 'chit_cash_draw', 'id', { important: true, label: 'Chit cash in hand entry reversed' }),
  R('PUT /expenses/daybook/second', 'daybook_second_chit_set', 'setting', null, { label: 'Chit groups under 02ND Chit chosen (Varavu & Outward report)' }),
  R('POST /cash/transactions', 'cash_entry_added', 'cash_txn', null, { important: true, label: 'Cash entry added (Cash Management)' }),
  R('POST /cash/transactions/:id/approve', 'cash_entry_approved', 'cash_txn', 'id', { important: true, label: 'Cash entry approved' }),
  R('PUT /cash/transactions/:id', 'cash_entry_corrected', 'cash_txn', 'id', { important: true, label: 'Cash entry corrected' }),
  R('POST /cash/transactions/:id/reverse', 'cash_entry_reversed', 'cash_txn', 'id', { important: true, label: 'Cash entry reversed' }),
  R('POST /cash/verify', 'cash_record_verified', 'cash_txn', null, { important: true, label: 'Payment mode of a record verified for cash in hand' }),
  R('POST /cash/opening', 'cash_opening_set', 'cash_day', null, { important: true, label: 'Opening physical cash entered' }),
  R('POST /cash/days/:date/count', 'cash_day_counted', 'cash_day', 'date', { important: true, label: 'Physical cash counted' }),
  R('POST /cash/days/:date/approve', 'cash_day_approved', 'cash_day', 'date', { important: true, label: 'Day\'s cash count approved' }),
  R('POST /cash/days/:date/reopen', 'cash_day_reopened', 'cash_day', 'date', { important: true, label: 'Approved cash day reopened' }),
  R('POST /cash/handover/send', 'cash_handover_sent', 'cash_handover', null, { label: 'Agent sent a cash count for handover' }),
  R('POST /cash/handover/approve', 'cash_handover_approved', 'cash_handover', null, { important: true, label: 'Agent cash handover approved' }),
  R('POST /cash/handover/:id/reverse', 'cash_handover_reversed', 'cash_handover', 'id', { important: true, label: 'Agent cash handover reversed' }),
  R('POST /chit/bad-debts', 'chit_bad_debt_added', 'chit_bad_debt', null, { important: true, label: 'Chit bad debt added' }),
  R('POST /chit/bad-debts/:id/collect', 'chit_bad_debt_collected', 'chit_bad_debt', 'id', { important: true, label: 'Chit bad debt collected' }),
  R('POST /chit/bad-debts/:id/entries/:eid/reverse', 'chit_bad_debt_reversed', 'chit_bad_debt', 'id', { important: true, label: 'Chit bad debt collection reversed' }),
  R('POST /chit/bad-debts/:id/cancel', 'chit_bad_debt_cancelled', 'chit_bad_debt', 'id', { important: true, label: 'Chit bad debt cancelled' }),
  R('POST /chit/exits/:xid/refund', 'chit_refund_paid', 'chit_exit', 'xid', { important: true, label: 'Chit refund paid' }),
  R('POST /chit/exits/:xid/reverse', 'chit_exit_reversed', 'chit_exit', 'xid', { important: true, label: 'Chit discontinuation undone' }),
  R('POST /chit/exits/:xid/give', 'chit_place_given', 'chit_exit', 'xid', { important: true, label: 'Chit discontinued place given to a member' }),
  R('POST /chit/exits/:xid/give/undo', 'chit_place_taken_back', 'chit_exit', 'xid', { important: true, label: 'Chit discontinued place taken back' }),
  R('POST /chit/groups/:id/members', 'chit_member_assigned', 'chit_group', 'id', { label: 'Member added to a chit group' }),
  R('POST /chit/groups/:id/members/:mid/remove', 'chit_member_removed', 'chit_group', 'id', { label: 'Member removed from a chit group' }),
  R('POST /chit/groups/:id/excess-members', 'chit_excess_member_set', 'chit_group', 'id', { important: true, label: 'Chit excess member ticked or unticked' }),
  R('POST /chit/members/:id/company', 'chit_member_company_set', 'chit_member', 'id', { important: true, label: 'Chit member marked or unmarked as the company' }),
  R('POST /chit/members', 'chit_member_created', 'chit_member', null, { label: 'Chit member added' }),
  R('POST /chit/members/import', 'chit_members_imported', 'chit_member', null, { important: true, label: 'Chit members imported' }),
  R('POST /chit/groups/:id/auctions', 'chit_auction_recorded', 'chit_group', 'id', { important: true, label: 'Chit auction recorded' }),
  R('PUT /chit/auctions/:aid', 'chit_auction_corrected', 'chit_auction', 'aid', { important: true, label: 'Chit auction figures corrected' }),
  R('POST /chit/auctions/:aid/reverse', 'chit_auction_reversed', 'chit_auction', 'aid', { important: true, label: 'Chit auction reversed' }),
  R('POST /chit/auctions/:aid/held', 'chit_auction_held_changed', 'chit_auction', 'aid', { important: true, label: 'Chit auction marked / unmarked as taken by the company' }),
  R('POST /chit/auctions/:aid/payouts', 'chit_payout_recorded', 'chit_auction', 'aid', { important: true, label: 'Chit payout to winner' }),
  R('PUT /chit/payouts/:pid', 'chit_payout_corrected', 'chit_payout', 'pid', { important: true, label: 'Chit payout corrected' }),
  R('POST /chit/payouts/:pid/reverse', 'chit_payout_reversed', 'chit_payout', 'pid', { important: true, label: 'Chit payout reversed' }),
  R('POST /chit/groups/:id/collection/:month/payments', 'chit_payment_collected', 'chit_group', 'id', { important: true, label: 'Chit payment collected' }),
  R('POST /chit/groups/:id/collection/:month/move', 'chit_excess_moved', 'chit_group', 'id', { important: true, label: 'Chit excess moved' }),
  R('POST /chit/members/:id/collect', 'chit_member_collected', 'chit_member', 'id', { important: true, label: 'Chit payment collected from a member (split over groups)' }),
  R('POST /chit/members/:id/remarks', 'chit_not_paid_remark', 'chit_member', 'id', { label: 'Chit member did not pay: remark' }),
  R('POST /collection-agents', 'collection_agent_added', 'collection_agent', null, { label: 'Collection agent added' }),
  R('PUT /collection-agents/:id', 'collection_agent_changed', 'collection_agent', 'id', { label: 'Collection agent changed' }),
  R('POST /chit/wallet/:wid/reverse', 'chit_held_excess_reversed', 'chit_wallet', 'wid', { important: true, label: 'Chit held excess reversed' }),
  R('PUT /chit/payments/:pid', 'chit_payment_edited', 'chit_payment', 'pid', { important: true, label: 'Chit payment amount or date corrected' }),
  R('POST /chit/payments/:pid/move', 'chit_payment_moved', 'chit_payment', 'pid', { important: true, label: 'Chit payment moved to another month or group' }),
  R('POST /chit/maintenance/auto-excess/undo', 'chit_auto_excess_undone', 'chit_payment', '', { important: true, label: 'Automatic held-excess uses undone' }),
  R('POST /chit/groups/:id/bulk-move', 'chit_bulk_moved', 'chit_group', 'id', { important: true, label: 'Chit: payments of one month moved to another in bulk' }),
  R('POST /chit/bulk-moves/:bulkId/undo', 'chit_bulk_move_undone', 'chit_group', 'bulkId', { important: true, label: 'Chit: a bulk move undone' }),
  R('POST /chit/groups/:id/members/:mid/undo-moves', 'chit_moves_undone', 'chit_group', 'id', { important: true, label: 'Chit: every move of a member\'s money in a group undone' }),
  R('POST /chit/payments/:pid/reverse', 'chit_payment_reversed', 'chit_payment', 'pid', { important: true, label: 'Chit payment reversed' }),
  R('PUT /chit/members/:id', 'chit_member_changed', 'chit_member', 'id', { label: 'Chit member changed' }),
  R('PUT /chit/company/auctions/:aid/terms', 'chit_company_terms_changed', 'chit_auction', 'aid', { important: true, label: 'Company auction terms changed' }),
  R('POST /chit/company/auctions/:aid/close', 'chit_company_auction_closed', 'chit_auction', 'aid', { important: true, label: 'Company auction closed (nothing to recover)' }),
  R('POST /chit/company/auctions/:aid/reopen', 'chit_company_auction_reopened', 'chit_auction', 'aid', { important: true, label: 'Company auction reopened' }),
  R('POST /chit/company/entries', 'chit_company_entry_recorded', 'chit_company_entry', null, { important: true, label: 'Company auction settlement entry' }),
  R('POST /chit/company/entries/:eid/reverse', 'chit_company_entry_reversed', 'chit_company_entry', 'eid', { important: true, label: 'Company auction settlement entry reversed' }),
  R('POST /finance/clients', 'finance_client_created', 'finance_client', null, { label: 'Finance client added' }),
  R('PUT /finance/clients/:id', 'finance_client_changed', 'finance_client', 'id', { label: 'Finance client changed' }),
  R('POST /finance/clients/:id/status', 'finance_client_status', 'finance_client', 'id', { label: 'Finance client made active / inactive' }),
  R('POST /finance/clients/:id/merge', 'finance_client_merged', 'finance_client', 'id', { important: true, label: 'Finance duplicate clients merged' }),
  R('POST /finance/loans', 'finance_loan_created', 'finance_loan', null, { important: true, label: 'Finance transaction created' }),
  R('PUT /finance/loans/:id', 'finance_loan_changed', 'finance_loan', 'id', { important: true, label: 'Finance transaction draft changed' }),
  R('POST /finance/loans/:id/submit', 'finance_loan_submitted', 'finance_loan', 'id', { label: 'Finance transaction sent for approval' }),
  R('POST /finance/loans/:id/disburse', 'finance_loan_disbursed', 'finance_loan', 'id', { important: true, label: 'Finance amount given (disbursement approved)' }),
  R('POST /finance/loans/:id/cancel', 'finance_loan_cancelled', 'finance_loan', 'id', { important: true, label: 'Finance transaction cancelled' }),
  R('POST /finance/loans/:id/reverse-disbursement', 'finance_disbursement_reversed', 'finance_loan', 'id', { important: true, label: 'Finance disbursement reversed' }),
  R('POST /finance/loans/:id/terms', 'finance_terms_changed', 'finance_loan', 'id', { important: true, label: 'Finance interest terms changed' }),
  R('POST /finance/loans/:id/close', 'finance_loan_closed', 'finance_loan', 'id', { important: true, label: 'Finance transaction closed' }),
  R('POST /finance/loans/:id/refund', 'finance_advance_refunded', 'finance_loan', 'id', { important: true, label: 'Finance advance refunded' }),
  R('POST /finance/loans/:id/adjustments', 'finance_adjustment_added', 'finance_loan', 'id', { important: true, label: 'Finance charge, waiver or correction' }),
  R('POST /finance/adjustments/:id/reverse', 'finance_adjustment_reversed', 'finance_adjustment', 'id', { important: true, label: 'Finance adjustment reversed' }),
  R('POST /finance/loans/:id/payments', 'finance_payment_recorded', 'finance_loan', 'id', { important: true, label: 'Finance payment received' }),
  R('POST /finance/payments/:id/reverse', 'finance_payment_reversed', 'finance_payment', 'id', { important: true, label: 'Finance payment reversed' }),
  R('POST /finance/accruals/run', 'finance_interest_posted', 'finance_loan', null, { label: 'Finance interest posted up to a date' }),
  R('POST /finance/loans/:id/followups', 'finance_followup_added', 'finance_loan', 'id', { label: 'Finance follow-up note' }),
  R('POST /finance/followups/:id/done', 'finance_followup_done', 'finance_followup', 'id', { label: 'Finance follow-up done' }),
  R('POST /finance/expenses', 'finance_expense_added', 'finance_expense', null, { label: 'Finance expense recorded' }),
  R('POST /finance/expenses/:id/reverse', 'finance_expense_reversed', 'finance_expense', 'id', { important: true, label: 'Finance expense reversed' }),
  R('POST /investors/borrowings', 'investor_borrowing_added', 'investor_borrowing', null, { important: true, label: 'Money borrowed from an investor' }),
  R('PUT /investors/borrowings/:id', 'investor_borrowing_changed', 'investor_borrowing', 'id', { important: true, label: 'Investor details changed' }),
  R('POST /investors/borrowings/:id/reverse', 'investor_borrowing_reversed', 'investor_borrowing', 'id', { important: true, label: 'Investor borrowing reversed' }),
  R('POST /investors/borrowings/:id/payments', 'investor_paid', 'investor_borrowing', 'id', { important: true, label: 'Interest or principal paid to an investor' }),
  R('PUT /investors/payments/:id', 'investor_payment_changed', 'investor_payment', 'id', { important: true, label: 'Payment to an investor corrected' }),
  R('POST /investors/payments/:id/reverse', 'investor_payment_reversed', 'investor_payment', 'id', { important: true, label: 'Payment to an investor reversed' }),
  R('POST /client-ledger/links', 'ledger_link_changed', 'finance_client', null, { important: true, label: 'Finance client linked to / kept apart from a Chit member' }),
  R('POST /client-ledger/pan', 'ledger_pan_changed', 'client', null, { important: true, label: 'Client PAN changed' }),
  R('PUT /client-ledger/company', 'company_tax_numbers_changed', 'settings', null, { important: true, label: 'Company TAN / PAN changed' }),
  R('POST /client-ledger/tds', 'tds_entry_added', 'tds', null, { important: true, label: 'TDS entry recorded' }),
  R('POST /client-ledger/tds-suggestions/approve', 'tds_suggestion_approved', 'tds', null, { important: true, label: 'Suggested TDS entry approved' }),
  R('POST /client-ledger/tds-suggestions/dismiss', 'tds_suggestion_dismissed', 'tds', null, { important: true, label: 'Suggested TDS entry dismissed' }),
  R('POST /client-ledger/tds-suggestions/:id/restore', 'tds_suggestion_restored', 'tds', 'id', { important: true, label: 'Dismissed TDS suggestion brought back' }),
  R('POST /client-ledger/tds-challan', 'tds_challan_recorded', 'tds', null, { important: true, label: 'TDS deposited (challan)' }),
  R('POST /client-ledger/tds/:id/challan-undo', 'tds_challan_undone', 'tds', 'id', { important: true, label: 'TDS challan undone' }),
  R('POST /client-ledger/tds/:id/credit', 'tds_credit_recorded', 'tds', 'id', { important: true, label: 'TDS credit checked in 26AS / Form 168' }),
  R('POST /client-ledger/tds/:id/reverse', 'tds_entry_reversed', 'tds', 'id', { important: true, label: 'TDS entry reversed' }),
  R('PUT /finance/settings', 'finance_settings_changed', 'finance_settings', null, { important: true, label: 'Finance settings changed' }),
  R('POST /property/properties', 'prop_property_added', 'prop_property', null, { label: 'Property added' }),
  R('PUT /property/properties/:id', 'prop_property_changed', 'prop_property', 'id', { label: 'Property changed' }),
  R('POST /property/renters', 'prop_renter_added', 'prop_renter', null, { label: 'Renter added' }),
  R('PUT /property/renters/:id', 'prop_renter_changed', 'prop_renter', 'id', { label: 'Renter changed' }),
  R('POST /property/agreements', 'prop_agreement_made', 'prop_agreement', null, { important: true, label: 'Rent agreement made' }),
  R('PUT /property/agreements/:id', 'prop_agreement_changed', 'prop_agreement', 'id', { important: true, label: 'Rent agreement changed' }),
  R('POST /property/agreements/:id/payments', 'prop_payment', 'prop_agreement', 'id', { important: true, label: 'Rent or deposit received' }),
  R('POST /property/agreements/:id/close', 'prop_moved_out', 'prop_agreement', 'id', { important: true, label: 'Renter moved out (deposit settled)' }),
  R('POST /property/agreements/:id/reopen', 'prop_move_out_undone', 'prop_agreement', 'id', { important: true, label: 'Move-out undone' }),
  R('PUT /property/payments/:id', 'prop_payment_edited', 'prop_payment', 'id', { important: true, label: 'Rent or deposit receipt corrected' }),
  R('POST /property/payments/:id/reverse', 'prop_payment_reversed', 'prop_payment', 'id', { important: true, label: 'Rent or deposit receipt reversed' }),
  R('POST /property/expenses', 'prop_expense', 'prop_expense', null, { important: true, label: 'Property expense' }),
  R('POST /property/expenses/:id/reverse', 'prop_expense_reversed', 'prop_expense', 'id', { important: true, label: 'Property expense reversed' }),
  R('POST /date-unlocks', 'past_date_asked', 'date_unlock', null, { important: true, label: 'Past date asked for (key in or correct an earlier day)' }),
  R('POST /date-unlocks/:id/approve', 'past_date_approved', 'date_unlock', 'id', { important: true, label: 'Past date approved by the Owner' }),
  R('POST /date-unlocks/:id/reject', 'past_date_rejected', 'date_unlock', 'id', { important: true, label: 'Past date refused by the Owner' }),
  R('POST /auth/2fa/enable', 'two_factor_on', 'user', null, { important: true, label: 'Authenticator app turned on for sign-in' }),
  R('POST /auth/2fa/disable', 'two_factor_off', 'user', null, { important: true, label: 'Authenticator app turned off for sign-in' }),
  R('POST /users', 'user_created', 'user', null, { important: true, label: 'User created' }),
  R('PUT /users/:id', 'user_changed', 'user', 'id', { important: true, label: 'User changed' }),
  R('PUT /users/:id/access', 'user_access_changed', 'user', 'id', { important: true, label: 'Office hours / home access changed' }),
  R('POST /users/:id/access/exception', 'user_access_exception', 'user', 'id', { important: true, label: 'Access exception given or ended' }),
  R('POST /users/:id/password', 'user_password_reset', 'user', 'id', { important: true, label: 'User password reset' }),
  R('POST /users/:id/2fa/reset', 'two_factor_reset', 'user', 'id', { important: true, label: 'Another Owner\'s authenticator app reset' }),
  R('DELETE /users/:id', 'user_deleted', 'user', 'id', { important: true, label: 'User deleted' }),
  R('POST /roles', 'role_created', 'role', null, { important: true, label: 'Role created' }),
  R('PUT /roles/:id', 'role_changed', 'role', 'id', { important: true, label: 'Role / permissions changed' }),
  R('DELETE /roles/:id', 'role_deleted', 'role', 'id', { important: true, label: 'Role deleted' }),
  R('POST /payments/:id/void', 'receipt_voided', 'payment', 'id', { important: true, label: 'Receipt voided' }),
  R('PUT /settings', 'settings_changed', 'settings', null, { label: 'Business settings changed' }),
  R('GET /backup', 'backup_downloaded', 'backup', null, { important: true, label: 'Full backup downloaded' }),
  R('POST /reset', 'data_cleared', 'data', null, { important: true, label: 'All Thandal data cleared' })
];
const BY_KEY = new Map(RULES.map(r => [r.key, r]));

// Fallback for a route with no rule: still searchable, as "post_chit_x" style text from the route itself.
function fallbackAction(method, route) {
  const slug = String(route || '').replace(/^\//, '').replace(/\/:[a-zA-Z]+/g, '').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '').toLowerCase();
  return `${method.toLowerCase()}_${slug || 'root'}`;
}
const firstSegment = route => (String(route || '').split('/').filter(Boolean)[0] || 'other').replace(/[^a-z0-9]/gi, '_').toLowerCase();

// The facts about a request that the audit record needs. `locals` is res.locals.audit (what a controller chose to add).
function describe({ method, route, params = {}, body = {}, user = {}, locals = null }) {
  const l = locals && typeof locals === 'object' ? locals : {};
  const rule = BY_KEY.get(l.as || `${method} ${route}`);   // as: the change a request turned out to be, when that is not its own route's (an approval that makes the change)
  const action = rule ? rule.action : fallbackAction(method, route);
  const entityType = rule ? rule.entityType : firstSegment(route);
  let entityId = (rule && rule.param && !l.as && params[rule.param]) || l.entityId || null;
  if (!entityId && l.auctionEvent) entityId = l.auctionEvent;
  const reason = String(l.reason || (body && (body.reason || body.exceptionReason)) || '').slice(0, 300);
  let approval = null;
  if (l.approval && typeof l.approval === 'object') approval = l.approval;
  else if (l.approvedBy) approval = { by: String(l.approvedBy) };
  return {
    action, entityType, entityId: entityId ? String(entityId) : null,
    previous: l.previous === undefined ? null : l.previous, next: l.next === undefined ? null : l.next,
    reason, approval, important: !!(rule && rule.important), label: rule ? rule.label : ''
  };
}

const listActions = () => {
  const seen = new Map();
  for (const r of RULES) if (!seen.has(r.action)) seen.set(r.action, { action: r.action, label: r.label, entityType: r.entityType, important: !!r.important });
  return [...seen.values()];
};
// Rows written before structured records existed carry only method + route: give them the same action text when displayed.
const describeLegacy = row => describe({ method: row.method, route: row.route, params: {}, body: row.body, user: { username: row.by }, locals: row.note });

module.exports = { RULES, describe, describeLegacy, listActions, fallbackAction };
