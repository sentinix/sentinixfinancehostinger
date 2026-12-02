import React, { useEffect, useRef, useState } from 'react';
import { whenDeletePasswordNeeded } from '../api/client.js';

// Asks for the delete password whenever the server says a delete needs it (see api() in api/client.js), then lets the delete go on.
// Mounted once, inside the signed-in app, so every delete button in every screen is covered without each one asking itself.
export default function DeletePasswordHost() {
  const [ask, setAsk] = useState(null); // { wrong, resolve, n } while the box is open
  const [pw, setPw] = useState('');
  const count = useRef(0);
  useEffect(() => {
    whenDeletePasswordNeeded(({ wrong }) => new Promise(resolve => { setPw(''); setAsk({ wrong, resolve, n: ++count.current }); }));
    return () => whenDeletePasswordNeeded(null);
  }, []);
  const done = value => { const a = ask; setAsk(null); setPw(''); if (a) a.resolve(value); };
  useEffect(() => {
    if (!ask) return undefined;
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ask) return null;
  return (
    <div className="ov dp-ov" onMouseDown={e => { if (e.target === e.currentTarget) done(null); }}>
      <form className="sheet" role="dialog" aria-modal="true" aria-label="Delete password" key={ask.n} onSubmit={e => { e.preventDefault(); if (pw) done(pw); }}>
        <div><h2>Enter the delete password</h2><p className="sub">This delete needs the delete password set in Options.</p></div>
        <label className="field">Delete password<input type="password" value={pw} onChange={e => setPw(e.target.value)} autoFocus autoComplete="off" required /></label>
        {ask.wrong && <div className="alert" role="alert">That password is wrong. Try again.</div>}
        <div className="acts"><button className="btn pri" style={{ flex: 1 }} disabled={!pw}>Delete</button><button type="button" className="btn" onClick={() => done(null)}>Cancel</button></div>
      </form>
    </div>
  );
}
