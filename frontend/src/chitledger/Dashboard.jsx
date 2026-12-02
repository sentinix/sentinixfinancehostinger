import React from "react";
import { dashboard, rupees, monthLabel, dateLabel } from "./utils.js";
import { Stat, TypeTag } from "./Bits.jsx";

const SHOW = 5; // investments listed under "Completing next"

// Outside investment dashboard: where the money is, by type, and what is still to pay month by month.
export default function Dashboard({ chits, types, onOpen, onOpenType, onAdd }) {
  if (!chits.length) {
    return (
      <div className="list">
        <div className="empty">
          <b>No investments yet.</b><br />Add one to see your dashboard.<br /><br />
          <div className="actions" style={{ justifyContent: "center" }}><button className="primary" onClick={onAdd}>Add investment</button></div>
        </div>
      </div>
    );
  }
  const d = dashboard(chits, types);
  const t = d.total;
  const maxPaid = Math.max(1, ...d.byType.map((x) => x.paid));
  const maxAhead = Math.max(1, ...d.ahead.map((x) => x.amount));
  const aheadTotal = d.ahead.reduce((s, x) => s + x.amount, 0);

  return (
    <>
      <div className="stats">
        <Stat label="Invested so far" value={rupees(t.paid)} hint={`${d.running} running, ${d.count} in all`} />
        <Stat label="Received back" value={rupees(t.received)} hint="Prize money and maturity" />
        <Stat label="Net position" value={rupees(t.net)} hint="Received minus invested" tone={t.net >= 0 ? "pos" : "neg"} />
        <Stat label="Dividend earned" value={rupees(t.dividend)} hint="From auction chits" />
        <Stat label="Still to pay" value={rupees(t.pending)} hint="Remaining installments" />
      </div>

      {d.overdue > 0 && (
        <div className="banner-note" role="status">
          <b>Overdue:</b> {rupees(d.overdue)} across {d.overdueCount} installment{d.overdueCount === 1 ? "" : "s"} from past months not recorded yet.
        </div>
      )}

      <section>
        <div className="sec-head"><h2>By type</h2><span className="muted">Open a type to see its investments</span></div>
        <div className="scroll">
          <table className="cl-dash">
            <thead>
              <tr><th>Type</th><th className="r">Investments</th><th>Invested so far</th><th className="r">Received back</th><th className="r">Still to pay</th></tr>
            </thead>
            <tbody>
              {d.byType.map((x) => (
                <tr key={x.key}>
                  <td><button className="link" onClick={() => onOpenType(x.key)}>{x.name}</button></td>
                  <td className="r num">{x.count}{x.running !== x.count ? <span className="muted"> ({x.running} running)</span> : ""}</td>
                  <td>
                    <span className="hbar" title={`${x.name}: ${rupees(x.paid)} invested`}>
                      <span className="trk"><i style={{ width: (x.paid / maxPaid) * 100 + "%" }} /></span>
                      <b className="num">{rupees(x.paid)}</b>
                    </span>
                  </td>
                  <td className="r num">{rupees(x.received)}</td>
                  <td className="r num">{rupees(x.pending)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <div className="sec-head"><h2>Payments ahead</h2><span className="muted">{rupees(aheadTotal)} over the next {d.ahead.length} months</span></div>
        <div className="card">
          <div className="cols" role="list" aria-label="Installments to pay each month">
            {d.ahead.map((x) => (
              <div key={x.month} className="col" role="listitem" tabIndex={0}
                aria-label={`${monthLabel(x.month)}: ${rupees(x.amount)}, ${x.count} installment${x.count === 1 ? "" : "s"}`}>
                <span className="tip">{monthLabel(x.month)}<b className="num">{rupees(x.amount)}</b>{x.count} installment{x.count === 1 ? "" : "s"}</span>
                <span className="track">{x.amount > 0 && <i style={{ height: Math.max(2, (x.amount / maxAhead) * 100) + "%" }} />}</span>
                <span className="mon">{monthLabel(x.month).split(" ")[0]}</span>
              </div>
            ))}
          </div>
          <span className="muted" style={{ fontSize: 13 }}>Installments of running investments by the month they fall due, this month first. Hover a month for the amount.</span>
        </div>
      </section>

      {d.completing.length > 0 && (
        <section>
          <div className="sec-head"><h2>Completing next</h2></div>
          <div className="list">
            {d.completing.slice(0, SHOW).map(({ chit, s, end }) => (
              <button className="row" key={chit.id} onClick={() => onOpen(chit.id)}>
                <span className="cell">
                  <span className="name">{chit.name}</span>
                  <span className="sub"><TypeTag chit={chit} /> {chit.organiser}</span>
                </span>
                <span className="cell">
                  <span className="label">Completes</span>
                  <b className="num">{dateLabel(end)}</b>
                </span>
                <span className="cell hide-s">
                  <span className="label">Still to pay</span>
                  <b className="num">{rupees(s.pending)}</b>
                  <span className="sub">{s.left} installment{s.left === 1 ? "" : "s"} left</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
