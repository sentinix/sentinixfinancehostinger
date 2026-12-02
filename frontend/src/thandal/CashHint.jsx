import React from 'react';
import { money } from '../utils/format.js';

// Under a "cash to hand over" field: why the cash typed cannot make a loan of whole rupees a day, and the nearest cash
// amounts that can, each a button that puts it in the field.
export default function CashHint({ p, onPick }) {
  if (p.ok) return null;
  return (
    <div className="alert" role="alert" style={{ gridColumn: '1 / -1' }}>
      {p.error}
      {p.suggestions && p.suggestions.length > 0 && <div className="acts" style={{ marginTop: 6 }}>
        {p.suggestions.map(s => <button type="button" key={s.cash} className="btn sm" onClick={() => onPick(String(s.cash))}>
          Give {money(s.cash)} · collect {money(s.amount)} ({money(s.daily)} a day)</button>)}
      </div>}
    </div>
  );
}
