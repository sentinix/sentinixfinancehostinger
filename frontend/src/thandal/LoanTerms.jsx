import React, { useState } from 'react';
import { money } from '../utils/format.js';
import { loanPreview } from './loan.js';

// Amount, days and deduction % for a new loan, with the daily amount and the cash handed over worked out as you type.
// The inputs are named (amount, days, deductionPct) so a surrounding <form> can send them as they are.
// `schemes`: optional, offers a quick fill from an existing scheme.
export default function LoanTerms({ defPct = 10, schemes = [] }) {
  const [v, setV] = useState({ amount: '', days: '', deductionPct: String(defPct) });
  const set = k => e => setV({ ...v, [k]: e.target.value });
  const p = loanPreview(v), typed = v.amount !== '' || v.days !== '';
  const fill = id => { const s = schemes.find(x => x.id === id); if (s) setV({ amount: String(s.amount), days: String(s.days), deductionPct: String(s.deductionPct) }); };
  return (
    <>
      {schemes.length > 0 && <label className="field">Quick fill from a scheme
        <select value="" onChange={e => fill(e.target.value)}><option value="">Type the terms myself</option>{schemes.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
      <label className="field">Amount to give (₹)<input type="number" name="amount" min="1" step="1" value={v.amount} onChange={set('amount')} required inputMode="numeric" /></label>
      <label className="field">Days to repay<input type="number" name="days" min="1" max="730" step="1" value={v.days} onChange={set('days')} required inputMode="numeric" placeholder="100" /></label>
      <label className="field">Deduction (%)<input type="number" name="deductionPct" min="0" max="50" step="0.5" value={v.deductionPct} onChange={set('deductionPct')} required /></label>
      {p.ok && <p className="sub" style={{ gridColumn: '1 / -1' }}>Collect <b>{money(p.daily)}</b> a day for {p.days} days · hand over <b>{money(p.handover)}</b> (deduction {money(p.deduction)})</p>}
      {typed && !p.ok && <p className="sub" role="alert" style={{ gridColumn: '1 / -1', color: 'var(--bad)' }}>{p.error}</p>}
    </>
  );
}
