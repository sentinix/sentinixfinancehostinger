import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { inr, dateText, finPath, modeText, rateText } from './fin.js';
import { useLoad, Loading, ErrorBox } from './ui.jsx';
import { T } from './i18n.js';
import { closingLink } from './reminder.js';

// A payment receipt to print (the browser's print window also saves it as PDF).
export default function FinReceipt({ ctx }) {
  const { id } = useParams(), { data, error, reload } = useLoad(() => api(`/finance/payments/${id}/receipt`), [id]);
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (!data) return <Loading />;
  const { payment: p, client: c, loan: l, after, business } = data, refund = p.kind === 'refund', z = p.closing;
  return (
    <>
      <div className="acts no-print"><button type="button" className="btn pri" onClick={() => window.print()}>{T('Print Receipt')}</button>{ctx && ctx.user.collectorOnly ? <Link className="btn" to={finPath.collect()}>{T('‹ Back')}</Link> : <Link className="btn" to={finPath.loan(l.id)}>{T('‹ Back to {0}', [l.loanNo])}</Link>}{z && p.status === 'posted' && <a className="btn" target="_blank" rel="noopener noreferrer" href={closingLink(data)}>{T('Send WhatsApp Confirmation')}</a>}<span className="sub">{T('In the print window choose “Save as PDF” to download it.')}</span></div>
      <div className="freceipt">
        <h2>{business}</h2>
        <p className="sub">{refund ? T('Advance refund voucher') : z ? T(z.foreclosed ? 'Loan settlement receipt (foreclosure)' : 'Loan settlement receipt') : T('Payment receipt')}</p>
        {p.status === 'reversed' && <p className="alert">{T('REVERSED on {0}: {1}', [dateText(p.reversedDate), p.reverseReason])}</p>}
        <table><tbody>
          <tr><td>{T('Receipt number')}</td><td><b>{p.receiptNo}</b></td></tr>
          <tr><td>{T('Date')}</td><td>{dateText(p.date)}</td></tr>
          <tr><td>{T('Borrower')}</td><td>{c.name} ({c.clientNo})</td></tr>
          <tr><td>{T('Shop / Phone')}</td><td>{c.shopNo} · {c.phone}</td></tr>
          <tr><td>{T('Loan')}</td><td>{T('{0} · {1} at {2}', [l.loanNo, inr(l.principalPaise), rateText(l.rate)])}</td></tr>
          <tr className="ftotal"><td>{refund ? T('Amount refunded') : T('Amount received')}</td><td><b>{inr(Math.abs(p.amountPaise))}</b></td></tr>
          {z && <><tr><td>{T('Principal closed')}</td><td>{inr(z.principalPaise)}</td></tr>
            {z.priorInterestPaise > 0 && <tr><td>{T('Unpaid interest from before')}</td><td>{inr(z.priorInterestPaise)}</td></tr>}
            <tr><td>{z.chargedDays > 0 ? <>{T('Interest for {0} days', [z.chargedDays])}<br /><small>{T('{0} to {1}', [dateText(z.from), dateText(p.date)])}{z.chargedDays > z.days ? ` · ${T('at least {0} days', [z.chargedDays])}` : ''}</small></> : T('Interest up to the closing date')}</td><td>{inr(z.currentInterestPaise)}</td></tr>
            {z.rebatePaise > 0 && <tr><td>{T('Rebate')}</td><td>−{inr(z.rebatePaise)}</td></tr>}
            <tr><td>{T('Interest collected')}</td><td>{inr(z.interestPaise)}</td></tr>
            {z.chargesPaise > 0 && <tr><td>{T('Charges')}</td><td>{inr(z.chargesPaise)}</td></tr>}{z.advancePaise > 0 && <tr><td>{T('Less: already paid ahead')}</td><td>−{inr(z.advancePaise)}</td></tr>}</>}
          {!refund && !z && <><tr><td>{T('Towards interest')}</td><td>{inr(p.interestPaise)}</td></tr><tr><td>{T('Towards principal')}</td><td>{inr(p.principalPaise)}</td></tr>
            {p.chargesPaise > 0 && <tr><td>{T('Towards charges')}</td><td>{inr(p.chargesPaise)}</td></tr>}{p.advancePaise > 0 && <tr><td>{T('Kept as advance')}</td><td>{inr(p.advancePaise)}</td></tr>}</>}
          {p.tdsPaise > 0 && <tr><td>{T('TDS you deducted (also cleared from interest)')}</td><td>{inr(p.tdsPaise)}</td></tr>}
          <tr><td>{T('Paid by')}</td><td>{modeText(p.mode)}{p.reference ? ` · ${p.reference}` : ''}</td></tr>
          {p.settlement && <tr><td colSpan="2"><b>{T('Full settlement: the loan is closed.')}</b></td></tr>}
          {after && <><tr><td>{T('Principal still out after this')}</td><td>{inr(after.principalOutPaise)}</td></tr><tr><td>{T('Interest outstanding after this')}</td><td>{inr(after.interestOutPaise)}</td></tr>
            {after.advanceBalPaise > 0 && <tr><td>{T('Advance held after this')}</td><td>{inr(after.advanceBalPaise)}</td></tr>}<tr><td>{T('Total pending after this')}</td><td><b>{inr(after.totalPendingPaise)}</b></td></tr></>}
          {p.remarks && <tr><td>{T('Remarks')}</td><td>{p.remarks}</td></tr>}
          <tr><td>{p.collectedBy ? T('Collected by') : T('Recorded by')}</td><td>{p.collectedBy || p.by}</td></tr>
        </tbody></table>
        <p className="fsign">{T('Signature ____________________')}</p>
      </div>
    </>
  );
}
