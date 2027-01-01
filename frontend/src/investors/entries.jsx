import React from 'react';
import { api } from '../api/client.js';
import { inr } from '../finance/fin.js';
import { ErrorBox, Loading, confirm, useLoad } from '../finance/ui.jsx';
import BorrowForm from './BorrowForm.jsx';
import PayInvestor from './PayInvestor.jsx';

// Correcting what is recorded: the Edit and Delete buttons of the Transactions, the Ledger and an investor's details. The Owner's changes are made at once; for an entry of an earlier day
// anyone else's go to Approvals (the server answers { asked: true }).
export function toldOwner(ctx) {
  const { L } = ctx;
  window.dispatchEvent(new Event('approvals-changed'));
  ctx.toast(L('Sent to the Owner. The change is made when they approve it.', 'உரிமையாளருக்கு அனுப்பப்பட்டது. அனுமதித்ததும் மாற்றம் நடக்கும்.'));
}
const reverse = (ctx, path, done, onSaved) => async reason => { const r = await api(path, 'POST', { reason }); if (r.asked) toldOwner(ctx); else ctx.toast(r.alsoIn ? `${done} ${alsoInText(ctx.L, r.alsoIn)}` : done); onSaved(); };
export const alsoInText = (L, note) => L(`TDS taken later (${note}) was worked out on this interest too. Please check it.`, `பின்னர் பிடித்த TDS (${note}) இந்த வட்டியையும் சேர்த்துக் கணக்கிடப்பட்டது. சரிபார்க்கவும்.`);

// p: a payment { id, voucherNo, interestPaise, tdsPaise, principalPaise }.
export function dropPayment(ctx, p, onSaved) {
  const { L } = ctx, parts = [p.interestPaise > 0 && L(`interest ${inr(p.interestPaise)}`, `வட்டி ${inr(p.interestPaise)}`), p.tdsPaise > 0 && `TDS ${inr(p.tdsPaise)}`, p.principalPaise > 0 && L(`principal ${inr(p.principalPaise)}`, `அசல் ${inr(p.principalPaise)}`)].filter(Boolean).join(', ');
  confirm(ctx, { title: L(`Delete payment ${p.voucherNo}?`, `${p.voucherNo} பதிவை நீக்கவா?`), reason: true, danger: true, confirmLabel: L('Delete', 'நீக்கு'),
    children: <p>{L(`The whole voucher goes: ${parts}. It stops counting in the balances, cash or bank, TDS Payable, Varavu & Outward and profit and loss. It stays under “Show reversed” with your reason.`, `முழு வவுச்சரும் நீங்கும்: ${parts}. இருப்பு, ரொக்கம் / வங்கி, TDS, வரவு & செலவு, லாப நஷ்டம் எதிலும் இனி சேராது. காரணத்துடன் “ரத்து” பட்டியலில் இருக்கும்.`)}</p>,
    onConfirm: reverse(ctx, `/investors/payments/${p.id}/reverse`, L('Payment deleted.', 'பதிவு நீக்கப்பட்டது.'), onSaved) });
}
export function dropBorrowing(ctx, b, onSaved) {
  const { L } = ctx;
  confirm(ctx, { title: L(`Delete borrowing ${b.no}?`, `${b.no} கடனை நீக்கவா?`), reason: true, danger: true, confirmLabel: L('Delete', 'நீக்கு'), children: <p>{L(`${inr(b.principalPaise)} from ${b.name} is taken out of the cash or bank again. Payments made on it must be deleted first.`, `${b.name} தந்த ${inr(b.principalPaise)} இருப்பிலிருந்து நீக்கப்படும். அதற்குக் கொடுத்த தொகைகளை முதலில் நீக்க வேண்டும்.`)}</p>,
    onConfirm: reverse(ctx, `/investors/borrowings/${b.id}/reverse`, L('Borrowing deleted.', 'கடன் நீக்கப்பட்டது.'), onSaved) });
}

// Loads the entry as it is now, then opens its form. paymentId '': the borrowing itself.
function Entry({ ctx, borrowingId, paymentId, onSaved }) {
  const { data, error, reload } = useLoad(() => api(`/investors/borrowings/${borrowingId}`), [borrowingId]);
  if (!data) return <div className="fsheet"><ErrorBox error={error} retry={reload} />{!error && <Loading />}</div>;
  return paymentId ? <PayInvestor ctx={ctx} b={data.borrowing} edit={data.payments.find(p => p.id === paymentId)} onSaved={onSaved} /> : <BorrowForm ctx={ctx} edit={data.borrowing} starts={data.termStarts} onSaved={onSaved} />;
}
export const editEntry = (ctx, borrowingId, paymentId, onSaved) => ctx.openSheet(<Entry ctx={ctx} borrowingId={borrowingId} paymentId={paymentId} onSaved={onSaved} />);

// Edit and Delete on a row. A payment can be two or three rows (interest, TDS, principal): each opens, or deletes, the whole voucher.
export function RowActions({ ctx, r, onSaved }) {
  const { L } = ctx;
  const drop = async () => { try { const d = await api(`/investors/borrowings/${r.borrowingId}`); if (r.paymentId) dropPayment(ctx, d.payments.find(p => p.id === r.paymentId), onSaved); else dropBorrowing(ctx, d.borrowing, onSaved); } catch (e) { ctx.toast(e.message); } };
  return <span className="iv-row"><button type="button" className="btn sm fquiet" onClick={() => editEntry(ctx, r.borrowingId, r.paymentId, onSaved)}>{L('Edit', 'திருத்து')}</button><button type="button" className="btn sm fquiet" onClick={drop}>{L('Delete', 'நீக்கு')}</button></span>;
}

// Asked of anyone but the Owner when the entry is of an earlier day.
export const WhyField = ({ L, value, onChange }) => <label className="field iv-why"><b>{L('This is a past date: the Owner must approve it', 'இது பழைய தேதி: உரிமையாளர் அனுமதி தேவை')}</b>{L('Reason for the change', 'மாற்றத்துக்கான காரணம்')}<input type="text" value={value} onChange={onChange} maxLength={200} required minLength={3} autoFocus /></label>;
