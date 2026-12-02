import React, { useState } from "react";
import { rupees, summarise, dividendOf, monthLabel, monthIndexOf, dateLabel, today, startDateOf } from "./utils.js";
import { Stat, StatusPill, TypeTag } from "./Bits.jsx";

export default function ChitDetail({ chit, planName, onBack, onEdit, onDelete, onAddEntry, onUpdateEntry, onDeleteEntry, onSetReceived, onClearReceived, onArchive }) {
  const s = summarise(chit);
  const auction = chit.type === "auction";
  const lump = !!chit.lumpSum; // one-time investment: one amount on one date, no installments
  const loan = !!chit.loan;     // down payment in cash, then loan EMIs (the installments)
  const term = loan ? "EMI" : "installment";
  const receiptLabel = auction ? "Prize money" : chit.type === "gold" ? "Maturity value" : "Amount received";
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editReceived, setEditReceived] = useState(false);
  const archived = !!chit.archived; // read-only until restored

  return (
    <>
      <div><button className="link" onClick={onBack}>← All chits</button></div>

      <div className="detail-head">
        <div>
          <h1 style={{ fontSize: 24 }}>{chit.name}{archived && <span className="tag" style={{ marginLeft: 8, verticalAlign: "middle" }}>Archived</span>}</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            <TypeTag chit={chit} /> {chit.organiser} · {lump
              ? <>{rupees(chit.installment)} invested on {dateLabel(startDateOf(chit.startMonth, chit.dueDay))}</>
              : <>{loan && s.down > 0 ? `${rupees(s.down)} down payment, then ` : ""}{rupees(chit.installment)} {loan ? "EMI" : "a month"} for {chit.months} months
                from {chit.dueDay ? dateLabel(startDateOf(chit.startMonth, chit.dueDay)) : monthLabel(monthIndexOf(chit.startMonth))}
                {loan && (chit.lender || chit.loanAmount > 0) ? ` · Loan${chit.loanAmount > 0 ? " " + rupees(chit.loanAmount) : ""}${chit.lender ? " from " + chit.lender : ""}` : ""}</>}
            {auction && chit.chitValue > 0 ? ` · Chit value ${rupees(chit.chitValue)}` : ""}
            {planName ? ` · Paid by ${planName}` : ""}
          </p>
        </div>
        <div className="actions">
          {archived ? <button className="primary" onClick={() => onArchive(false)}>Restore</button> : <>
          <button onClick={onEdit}>Edit</button>
          <button onClick={() => onArchive(true)} disabled={!s.done}
            title={s.done ? "Move to Archived" : `${s.left} ${term}${s.left === 1 ? "" : "s"} still to record`}>Archive</button>
          {confirmDelete ? (
            <>
              <button className="danger" onClick={onDelete}>Yes, delete it</button>
              <button onClick={() => setConfirmDelete(false)}>Keep</button>
            </>
          ) : (
            <button className="danger" onClick={() => setConfirmDelete(true)}>Delete</button>
          )}
          </>}
        </div>
      </div>

      {lump ? (
      <div className="stats">
        <Stat label="Amount invested" value={rupees(s.paid)} hint={`On ${dateLabel(startDateOf(chit.startMonth, chit.dueDay))}`} />
        <Stat label="Received back" value={rupees(s.received)} hint={s.received > 0 ? "Sale or return" : "Nothing received yet"} />
        {s.received > 0 && <Stat label="Net position" value={rupees(s.net)} hint="Received minus invested" tone={s.net >= 0 ? "pos" : "neg"} />}
      </div>
      ) : (
      <div className="stats">
        <Stat label="Paid so far" value={rupees(s.paid)} hint={`${s.down > 0 ? rupees(s.down) + " down + " : ""}${s.count} of ${chit.months} ${term}s`} />
        {auction && <Stat label="Dividend earned" value={rupees(s.dividend)} hint="Reduced from your installments" />}
        <Stat label={loan ? "Loan still to repay" : "Still to pay"} value={rupees(s.pending)} hint={`${s.left} ${term}s left`} />
        {s.received > 0 ? (
          <Stat label="Net position" value={rupees(s.net)} hint="Received minus paid" tone={s.net >= 0 ? "pos" : "neg"} />
        ) : (
          <Stat label="Invested so far" value={rupees(s.paid)} hint="Nothing received yet" />
        )}
      </div>
      )}
      <div><StatusPill summary={s} /></div>
      {archived && <div className="banner-note">Archived: kept for the record and read-only. Restore it to change its payments or the amount received.</div>}

      {!s.done && !archived && <PaymentForm key={s.count} chit={chit} summary={s} auction={auction} term={term} onSave={onAddEntry} />}

      {!lump && <section>
        <h2>{loan ? "EMI ledger" : "Payment ledger"}</h2>
        {loan && s.down > 0 && (
          <p className="muted" style={{ margin: 0 }}>
            Down payment <b className="num">{rupees(s.down)}</b> paid on {dateLabel(chit.downPayment.date)}{chit.downPayment.note ? ` · ${chit.downPayment.note}` : ""}. Change it with Edit.
          </p>
        )}
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>No.</th><th>Date</th><th className="r">Paid</th>
                {auction && <th className="r">Dividend</th>}
                <th>Note</th><th></th>
              </tr>
            </thead>
            <tbody>
              {chit.entries.length === 0 && (
                <tr><td colSpan={6} className="muted">No {loan ? "EMIs" : "payments"} recorded yet.</td></tr>
              )}
              {chit.entries.map((entry, i) => (
                <EntryRow key={entry.id} chit={chit} entry={entry} number={i + 1} auction={auction}
                  onSave={archived ? null : (values) => onUpdateEntry(entry.id, values)} onDelete={archived ? null : () => onDeleteEntry(entry.id)} />
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}>Total{s.down > 0 ? " with down payment" : ""}</td>
                <td className="r num">{rupees(s.paid)}</td>
                {auction && <td className="r num">{rupees(s.dividend)}</td>}
                <td colSpan={2}></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>}

      {chit.received && editReceived && !archived ? (
        <ReceiptForm label={receiptLabel} auction={auction} lump={lump || loan} initial={chit.received}
          onSave={async (r) => { if (await onSetReceived(r)) setEditReceived(false); }} onCancel={() => setEditReceived(false)} />
      ) : chit.received ? (
        <div className="card">
          <div className="sec-head">
            <h2>{/received$/i.test(receiptLabel) ? receiptLabel : receiptLabel + " received"}</h2>
            {!archived && <span className="actions">
              <button className="link" onClick={() => setEditReceived(true)}>Edit</button>
              <button className="link" onClick={onClearReceived}>Remove</button>
            </span>}
          </div>
          <div>
            <b className="num" style={{ fontSize: 20 }}>{rupees(chit.received.amount)}</b> on {dateLabel(chit.received.date)}
            {chit.received.note ? ` · ${chit.received.note}` : ""}
          </div>
        </div>
      ) : archived ? (
        <p className="muted">No {receiptLabel.toLowerCase()} was recorded.</p>
      ) : (
        <ReceiptForm label={receiptLabel} auction={auction} lump={lump || loan} onSave={onSetReceived} />
      )}
    </>
  );
}

function EntryRow({ chit, entry, number, auction, onSave, onDelete }) {
  const [confirm, setConfirm] = useState(false);
  const [form, setForm] = useState(null); // the payment being corrected, or null
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  if (form) {
    // Same rule as recording: on an auction chit, paying less than the monthly amount is that month's dividend.
    const dividend = auction ? dividendOf(chit, { paid: form.paid }) : 0;
    const save = async (e) => { e.preventDefault(); if (await onSave({ ...form, paid: Number(form.paid), dividend })) setForm(null); };
    return (
      <tr className="editing">
        <td className="num">{number}</td>
        <td><input type="date" value={form.date} onChange={set("date")} required aria-label="Date paid" form={"e-" + entry.id} /></td>
        <td className="r"><input type="number" min="0" step="1" value={form.paid} onChange={set("paid")} required aria-label="Amount paid" form={"e-" + entry.id} style={{ width: 110 }} /></td>
        {auction && <td className="r num" title="Monthly amount minus the amount paid">{rupees(dividend)}</td>}
        <td><input value={form.note} onChange={set("note")} placeholder="UPI, cash, receipt no." aria-label="Note" form={"e-" + entry.id} /></td>
        <td className="r">
          <form id={"e-" + entry.id} onSubmit={save} style={{ display: "inline" }}>
            <button className="small primary" type="submit">Save</button>{" "}
            <button className="small" type="button" onClick={() => setForm(null)}>Cancel</button>
          </form>
        </td>
      </tr>
    );
  }
  return (
    <tr>
      <td className="num">{number}</td>
      <td>{dateLabel(entry.date)}</td>
      <td className="r num">{rupees(entry.paid)}</td>
      {auction && <td className="r num">{rupees(dividendOf(chit, entry))}</td>}
      <td>{entry.note}</td>
      <td className="r">
        {!onDelete ? null : confirm ? (
          <>
            <button className="small danger" onClick={onDelete}>Delete</button>{" "}
            <button className="small" onClick={() => setConfirm(false)}>Keep</button>
          </>
        ) : (
          <span className="row-acts">
            {onSave && <button className="link" onClick={() => setForm({ date: entry.date, paid: entry.paid, note: entry.note || "" })}>Edit</button>}
            <button className="link" onClick={() => setConfirm(true)}>Remove</button>
          </span>
        )}
      </td>
    </tr>
  );
}

function PaymentForm({ chit, summary, auction, term, onSave }) {
  const [form, setForm] = useState({ date: today(), paid: chit.installment, note: "" });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const dividend = dividendOf(chit, form); // paying less than the monthly amount: the difference is the dividend
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); onSave({ ...form, dividend: auction ? dividend : 0 }); }}>
      <h2>
        Record {term} {summary.count + 1}{" "}
        <span className="muted" style={{ fontWeight: 500 }}>for {monthLabel(summary.nextMonth)}</span>
      </h2>
      <div className="fields">
        <label>Date paid<input type="date" value={form.date} onChange={set("date")} required /></label>
        <label>Amount paid (₹)<input type="number" min="0" step="1" value={form.paid} onChange={set("paid")} required /></label>
        {auction && (
          <label>Dividend this month (₹)<input type="number" value={dividend} readOnly tabIndex={-1} title="Monthly amount minus the amount paid" /></label>
        )}
        <label>Note<input value={form.note} onChange={set("note")} placeholder="UPI, cash, receipt no." /></label>
      </div>
      {auction && (
        <span className="muted" style={{ fontSize: 13 }}>
          Enter the amount you actually paid after the dividend was deducted. Anything less than the monthly {rupees(chit.installment)} is counted as that month's dividend.
        </span>
      )}
      <div className="actions"><button className="primary" type="submit">Save payment</button></div>
    </form>
  );
}

function ReceiptForm({ label, auction, lump, initial, onSave, onCancel }) {
  const [form, setForm] = useState(initial ? { date: initial.date, amount: initial.amount, note: initial.note || "" } : { date: today(), amount: "", note: "" });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); onSave(form); }}>
      <h2>{initial ? "Edit" : "Record"} {label.toLowerCase()}</h2>
      <div className="fields">
        <label>Date received<input type="date" value={form.date} onChange={set("date")} required /></label>
        <label>Amount received (₹)<input type="number" min="1" step="1" value={form.amount} onChange={set("amount")} required /></label>
        <label>Note
          <input value={form.note} onChange={set("note")} placeholder={auction ? "Won in month 9, bid discount" : lump ? "Sold to, rent, sale deed no." : "Gold weight, bonus month"} />
        </label>
      </div>
      <div className="actions">
        <button type="submit" className={initial ? "primary" : ""}>Save receipt</button>
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}
