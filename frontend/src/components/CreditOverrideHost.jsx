import React, { useEffect, useRef, useState } from 'react';
import { whenCreditOverrideNeeded } from '../api/client.js';

const rs = p => '₹' + ((p || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });

// The credit limit: when a bill would take a customer past it, the Vegetable admin is asked here whether to allow this one bill, with a reason
// (kept in the activity log); then the bill goes on. Mounted once in the signed-in app, so every bill screen is covered.
export default function CreditOverrideHost() {
  const [ask, setAsk] = useState(null); // { info, resolve, n } while the box is open
  const [why, setWhy] = useState('');
  const count = useRef(0);
  useEffect(() => {
    whenCreditOverrideNeeded(info => new Promise(resolve => { setWhy(''); setAsk({ info, resolve, n: ++count.current }); }));
    return () => whenCreditOverrideNeeded(null);
  }, []);
  const done = value => { const a = ask; setAsk(null); setWhy(''); if (a) a.resolve(value); };
  useEffect(() => {
    if (!ask) return undefined;
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ask) return null;
  const x = ask.info, many = Array.isArray(x.held) && x.held.length > 1;
  return (
    <div className="ov dp-ov" onMouseDown={e => { if (e.target === e.currentTarget) done(null); }}>
      <form className="sheet" role="dialog" aria-modal="true" aria-label="Over the credit limit" key={ask.n} onSubmit={e => { e.preventDefault(); if (why.trim().length >= 5) done(why.trim()); }}>
        <div><h2>Over the credit limit</h2>
          {many ? <p className="sub">{x.held.map(h => h.customer).join(', ')} would go over their credit limit.</p>
            : <p className="sub"><b>{x.customer}</b> owes {rs(x.duePaise)}; with this bill ({rs(x.billPaise)}) {rs(x.afterPaise)}. The limit is {rs(x.limitPaise)}{x.allowedPaise > x.limitPaise ? `, ${rs(x.allowedPaise)} with the premium allowance` : ''}.</p>}
          <p className="sub">Collect a payment first, or allow {many ? 'these bills' : 'this one bill'} over the limit. The reason is kept in the activity log.</p></div>
        <label className="field">Why allow it?<input value={why} onChange={e => setWhy(e.target.value)} autoFocus minLength="5" maxLength="200" placeholder="At least 5 letters" required /></label>
        <div className="acts"><button className="btn pri" style={{ flex: 1 }} disabled={why.trim().length < 5}>Allow over the limit</button><button type="button" className="btn" onClick={() => done(null)}>Cancel</button></div>
      </form>
    </div>
  );
}
