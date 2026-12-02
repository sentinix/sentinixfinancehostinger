import React from "react";
import { monthLabel, typeName } from "./utils.js";

export function Stat({ label, value, hint, tone }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <b className={"num " + (tone || "")}>{value}</b>
      <small>{hint}</small>
    </div>
  );
}

export function StatusPill({ summary }) {
  if (summary.status === "done") return <span className="pill done">{summary.lump ? "Invested" : "All paid"}</span>;
  if (summary.status === "overdue") return <span className="pill overdue">Overdue · {monthLabel(summary.nextMonth)}</span>;
  if (summary.status === "due") return <span className="pill due">Due · {monthLabel(summary.nextMonth)}</span>;
  return <span className="pill ok">Paid up</span>;
}

export function TypeTag({ chit }) {
  return <span className={"tag " + chit.type}>{typeName(chit)}</span>;
}
