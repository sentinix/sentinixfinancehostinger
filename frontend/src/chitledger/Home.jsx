import React, { useState } from "react";
import { TYPES, typeName, rupees, summarise, monthLabel, dateLabel, startDateOf, endDateOf } from "./utils.js";
import { Stat, StatusPill, TypeTag } from "./Bits.jsx";

// How the All chits list is ordered. Finished chits always go below the running ones.
const SORTS = {
  end: ["Completes soonest", (a, b) => endDateOf(a.chit).localeCompare(endDateOf(b.chit))],
  start: ["Started earliest", (a, b) => startDateOf(a.chit.startMonth, a.chit.dueDay).localeCompare(startDateOf(b.chit.startMonth, b.chit.dueDay))],
  name: ["Name", (a, b) => a.chit.name.localeCompare(b.chit.name)],
};

export default function Home({ chits, types, category, title, onOpen, onAdd }) {
  const [sort, setSort] = useState("end");
  if (!chits.length) {
    return (
      <div className="list">
        <div className="empty">
          <b>{category ? `No ${TYPES[category] ? TYPES[category].toLowerCase() + "s" : title || "investments"} yet.` : "No chits yet."}</b>
          <br />
          Add your first investment to start tracking payments, dividends and what you get back.
          <br />
          <br />
          <div className="actions" style={{ justifyContent: "center" }}>
            <button className="primary" onClick={onAdd}>Add investment</button>
          </div>
        </div>
      </div>
    );
  }

  const rows = chits
    .map((chit) => ({ chit, s: summarise(chit) }))
    .sort((a, b) => a.s.done - b.s.done || SORTS[sort][1](a, b) || a.chit.name.localeCompare(b.chit.name));
  const dues = rows.filter((r) => r.s.status === "due" || r.s.status === "overdue");
  const total = rows.reduce(
    (t, { chit, s }) => ({
      paid: t.paid + s.paid, dividend: t.dividend + s.dividend, received: t.received + s.received,
      pending: t.pending + s.pending, running: t.running + (s.done ? 0 : 1),
    }),
    { paid: 0, dividend: 0, received: 0, pending: 0, running: 0 }
  );
  const dueAmount = dues.reduce((t, r) => t + r.chit.installment, 0);
  const current = rows.filter((r) => !r.chit.archived), archived = rows.filter((r) => r.chit.archived);
  const row = ({ chit, s }) => (
    <button className="row wide" key={chit.id} onClick={() => onOpen(chit.id)}>
      <span className="cell">
        <span className="name">{chit.name}</span>
        <span className="sub"><TypeTag chit={chit} /> {chit.organiser}</span>
      </span>
      {s.lump ? (
        <span className="cell hide-s">
          <span className="label">Paid</span>
          <b className="num">One-time</b>
        </span>
      ) : (
        <span className="cell hide-s">
          <span className="label">{s.loan ? "EMIs" : "Installments"}</span>
          <b className="num">{s.count} of {chit.months}</b>
          <span className="bar"><i style={{ width: Math.min(100, (s.count / chit.months) * 100) + "%" }} /></span>
        </span>
      )}
      <span className="cell hide-s">
        <span className="label">Paid so far</span>
        <b className="num">{rupees(s.paid)}</b>
        {s.received > 0 && <span className="sub num">Got back {rupees(s.received)}</span>}
      </span>
      <span className="cell hide-s">
        <span className="label">{s.lump ? "Invested on" : s.done ? "Completed" : "Completes"}</span>
        <b className="num">{dateLabel(endDateOf(chit))}</b>
        {!s.done && <span className="sub">{s.left} {s.left === 1 ? "installment" : "installments"} left</span>}
      </span>
      <span>{chit.archived ? <span className="pill done">Archived</span> : <StatusPill summary={s} />}</span>
    </button>
  );

  return (
    <>
      <div className="stats">
        <Stat label="Paid so far" value={rupees(total.paid)} hint={`${total.running} running ${total.running === 1 ? "chit" : "chits"}`} />
        {(!category || category === "auction") && <Stat label="Dividend earned" value={rupees(total.dividend)} hint="From auction chits" />}
        <Stat label="Received back" value={rupees(total.received)} hint="Prize money and maturity" />
        <Stat label="Still to pay" value={rupees(total.pending)} hint="Remaining installments" />
        <Stat label="Due now" value={rupees(dueAmount)} hint={`${dues.length} ${dues.length === 1 ? "installment" : "installments"}`} />
      </div>

      {dues.length > 0 && (
        <section>
          <div className="sec-head"><h2>To pay now</h2></div>
          <div className="list">
            {dues.map(({ chit, s }) => (
              <div className="row" key={chit.id}>
                <span className="cell">
                  <span className="name">{chit.name}</span>
                  <span className="sub">
                    Installment {s.count + 1} for {monthLabel(s.nextMonth)}
                    {chit.dueDay ? `, due on day ${chit.dueDay}` : ""}
                  </span>
                </span>
                <span className="cell hide-s">
                  <span className="label">Installment</span>
                  <b className="num">{rupees(chit.installment)}</b>
                </span>
                <span className="hide-s"><StatusPill summary={s} /></span>
                <button className="small" onClick={() => onOpen(chit.id)}>Record payment</button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="sec-head"><h2>{category ? title : "All chits"}</h2>
          <label className="muted" style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>Sort by
            <select value={sort} onChange={(e) => setSort(e.target.value)} style={{ width: "auto" }} aria-label="Sort chits">
              {Object.entries(SORTS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </label>
        </div>
        {!current.length ? (
          <div className="list"><div className="empty">Every chit is archived. Use "Add investment" for a new one.</div></div>
        ) : category ? (
          <div className="list">{current.map(row)}</div>
        ) : (
          // Every category: one list per category, so gold, auction and other chits sit apart.
          // Types in list order; a type missing from the list (not loaded) still gets its own group.
          [...new Set([...types.map((t) => t.key), ...current.map((r) => r.chit.type)])].map((type) => {
            const list = current.filter((r) => r.chit.type === type);
            const name = types.find((t) => t.key === type)?.name || typeName(list[0]?.chit || { type });
            return list.length > 0 && (
              <div key={type} className="cl-cat">
                <h3>{name}{TYPES[type] ? "s" : ""} <span className="muted">· {list.length}</span></h3>
                <div className="list">{list.map(row)}</div>
              </div>
            );
          })
        )}
      </section>

      {archived.length > 0 && (
        <section>
          <div className="sec-head"><h2>Archived chits</h2><span className="muted">Finished and kept for the record. Open one to see it or restore it.</span></div>
          <div className="list">{archived.map(row)}</div>
        </section>
      )}
    </>
  );
}
