import React, { useState } from "react";
import { today, startDateOf } from "./utils.js";

const blank = { name: "", type: "auction", organiser: "", startDate: today(), months: "", installment: "", chitValue: "",
  downAmount: "", downDate: today(), downNote: "", lender: "", loanAmount: "" };

const ADD = "+add"; // the "+ Add new type" choice in the Type list
const CHIT = { gold: true, auction: true, other: true }; // the built-in chit types: paid monthly unless chosen otherwise
// Gold and auction chits are always monthly. Land, a building or any added type may instead be one cash amount
// ("once") or a down payment followed by loan EMIs ("loan").
const canChoose = (type) => type !== "gold" && type !== "auction";
const PLANS = [["once", "One-time amount (full cash)"], ["loan", "Down payment + loan EMI"], ["monthly", "Monthly installments"]];
const planOf = (chit) => chit.plan || (chit.lumpSum ? "once" : chit.loan ? "loan" : "monthly");
const ADD_PLAN = "+plan"; // the "+ Add new way" choice in the How is it paid? list

// types: [{ key, name }] to choose from; onAddType(name) saves a new one and returns it (or null).
// plans: ways of paying the owner added, [{ key, name, kind }]; onAddPlan(name, kind) saves one and returns it (or null).
export default function ChitForm({ chit, type, types, plans = [], onAddType, onAddPlan, onSave, onCancel }) {
  const [form, setForm] = useState(() =>
    chit
      ? { ...blank, name: chit.name, type: chit.type, organiser: chit.organiser || "", startDate: startDateOf(chit.startMonth, chit.dueDay),
          months: chit.months, installment: chit.installment, chitValue: chit.chitValue || "", plan: planOf(chit),
          downAmount: chit.downPayment?.amount ?? "", downDate: chit.downPayment?.date || today(), downNote: chit.downPayment?.note || "",
          lender: chit.lender || "", loanAmount: chit.loanAmount || "" }
      : { ...blank, type: type || blank.type, plan: type && !CHIT[type] ? "once" : "monthly" }
  );
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const [newType, setNewType] = useState(null); // the name being typed for a new type, or null
  // Choosing a type also picks how it is paid, as long as this is a new investment.
  const withType = (t) => ({ ...form, type: t, plan: !canChoose(t) ? "monthly" : chit ? form.plan : CHIT[t] ? "monthly" : "once" });
  const pickType = (e) => (e.target.value === ADD ? setNewType("") : setForm(withType(e.target.value)));
  const plan = canChoose(form.type) ? form.plan : "monthly";
  const added = plans.find((p) => p.key === plan); // an added way of paying works like the form its kind names
  const kind = added ? added.kind : plan;
  const lump = kind === "once", loan = kind === "loan";
  const [newPlan, setNewPlan] = useState(null); // { name, kind } being typed for a new way of paying, or null
  const pickPlan = (e) => (e.target.value === ADD_PLAN ? setNewPlan({ name: "", kind: kind === "monthly" || kind === "loan" ? kind : "once" }) : setForm({ ...form, plan: e.target.value }));
  async function addPlan() {
    const name = newPlan.name.trim();
    if (!name) return;
    const made = await onAddPlan(name, newPlan.kind);
    if (made) { setForm({ ...form, plan: made.key }); setNewPlan(null); }
  }
  async function addType() {
    const name = newType.trim();
    if (!name) return;
    const made = await onAddType(name);
    if (made) { setForm(withType(made.key)); setNewType(null); }
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    const { startDate, plan: _plan, downAmount, downDate, downNote, lender, loanAmount, ...rest } = form;
    await onSave({
      ...rest, lumpSum: lump, loan, plan: added ? added.key : "",
      ...(lump ? { months: 1, chitValue: "" } : {}),
      ...(loan ? { chitValue: "", lender, loanAmount, downPayment: { amount: downAmount, date: downDate, note: downNote } } : {}),
      startMonth: startDate.slice(0, 7), dueDay: Number(startDate.slice(8, 10))
    });
    setBusy(false);
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>{chit ? "Edit investment" : "Add investment"}</h2>
      <div className="fields">
        <label className="wide">Name
          <input value={form.name} onChange={set("name")} placeholder={lump || loan ? "Plot at Palayamkottai, shop building" : "5 lakh auction chit, Group B"} required />
        </label>
        {newType === null ? (
          <label>Type
            <select value={form.type} onChange={pickType}>
              {types.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
              <option value={ADD}>+ Add new type…</option>
            </select>
          </label>
        ) : (
          <label>New type
            <span style={{ display: "flex", gap: 6 }}>
              <input value={newType} onChange={(e) => setNewType(e.target.value)} maxLength={40} placeholder="Fixed deposit, Shares, Land" autoFocus
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addType(); } if (e.key === "Escape") setNewType(null); }} />
              <button type="button" className="primary" onClick={addType} disabled={!newType.trim()}>Add</button>
              <button type="button" onClick={() => setNewType(null)}>Cancel</button>
            </span>
          </label>
        )}
        {canChoose(form.type) && (newPlan === null ? (
          <label>How is it paid?
            <select value={plan} onChange={pickPlan}>
              {PLANS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              {plans.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
              <option value={ADD_PLAN}>+ Add new way…</option>
            </select>
          </label>
        ) : (
          <div className="wide new-plan">
            <label>New way of paying
              <input value={newPlan.name} onChange={(e) => setNewPlan({ ...newPlan, name: e.target.value })} maxLength={40} autoFocus
                placeholder="Cash + bank transfer, Gold exchange"
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addPlan(); } if (e.key === "Escape") setNewPlan(null); }} />
            </label>
            <label>Works like
              <select value={newPlan.kind} onChange={(e) => setNewPlan({ ...newPlan, kind: e.target.value })}>
                {PLANS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </label>
            <span className="actions">
              <button type="button" className="primary" onClick={addPlan} disabled={!newPlan.name.trim()}>Add</button>
              <button type="button" onClick={() => setNewPlan(null)}>Cancel</button>
            </span>
          </div>
        ))}
        <label>{lump || loan ? "Bought from / where" : "Organiser / company"}
          <input value={form.organiser} onChange={set("organiser")} />
        </label>
        {lump ? <>
          <label>Date invested
            <input type="date" value={form.startDate} onChange={set("startDate")} required />
          </label>
          <label>Amount invested (₹)
            <input type="number" min="1" step="1" value={form.installment} onChange={set("installment")} required />
          </label>
        </> : loan ? <>
          <span className="wide fields-head">Down payment (cash paid upfront)</span>
          <label>Down payment (₹)
            <input type="number" min="0" step="1" value={form.downAmount} onChange={set("downAmount")} placeholder="0 if none" />
          </label>
          <label>Date paid
            <input type="date" value={form.downDate} onChange={set("downDate")} required={Number(form.downAmount) > 0} />
          </label>
          <label>Note
            <input value={form.downNote} onChange={set("downNote")} placeholder="Cash, cheque no." />
          </label>
          <span className="wide fields-head">Loan</span>
          <label>Lender / bank
            <input value={form.lender} onChange={set("lender")} placeholder="SBI home loan" />
          </label>
          <label>Loan amount (₹)
            <input type="number" min="0" step="1" value={form.loanAmount} onChange={set("loanAmount")} />
          </label>
          <label>EMI amount (₹)
            <input type="number" min="1" step="1" value={form.installment} onChange={set("installment")} required />
          </label>
          <label>Number of EMIs
            <input type="number" min="1" max="240" step="1" value={form.months} onChange={set("months")} required />
          </label>
          <label>First EMI date
            <input type="date" value={form.startDate} onChange={set("startDate")} required />
          </label>
        </> : <>
          <label>First installment date
            <input type="date" value={form.startDate} onChange={set("startDate")} required />
          </label>
          <label>Number of months
            <input type="number" min="1" max="240" step="1" value={form.months} onChange={set("months")} required />
          </label>
          <label>Monthly installment (₹)
            <input type="number" min="1" step="1" value={form.installment} onChange={set("installment")} required />
          </label>
          <label>Chit value (₹, auction chits)
            <input type="number" min="0" step="1" value={form.chitValue} onChange={set("chitValue")} />
          </label>
        </>}
      </div>
      <div className="actions">
        <button className="primary" type="submit" disabled={busy}>{chit ? "Save changes" : "Add investment"}</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
