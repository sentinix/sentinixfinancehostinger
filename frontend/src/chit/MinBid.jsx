import React from 'react';
import { paiseINR } from './shared.js';
import { commissionRupees } from './chitBook.js';

const whole = p => paiseINR(p).replace(/\.00$/, '');
// The lowest amount a member can bid in a group: it follows the commission (chit value × commission %) until someone types their own amount (f.minBid: null while it follows).
export default function MinBid({ L, f, put }) {
  const auto = commissionRupees(f), own = f.minBid !== null, pct = String(f.commissionPct).trim();
  return (
    <label>{L('Minimum bid (₹)', 'குறைந்தபட்ச ஏலத் தொகை (₹)')}<input inputMode="decimal" value={own ? f.minBid : auto} onChange={e => put({ minBid: e.target.value })} onBlur={() => { if (own && !f.minBid.trim()) put({ minBid: null }); }} />
      <small>{own ? L('Your own amount. No member can win below it.', 'நீங்கள் உள்ளிட்ட தொகை. இதற்குக் கீழ் யாரும் வெல்ல முடியாது.') : auto ? L(`${pct}% commission. Changes with the commission; type to set your own.`, `${pct}% கமிஷன். கமிஷன் மாறினால் இதுவும் மாறும்; வேண்டுமானால் மாற்றலாம்.`) : L("Blank: the auction's commission is the minimum.", 'காலி: அந்த ஏலத்தின் கமிஷனே குறைந்தபட்சம்.')}</small>
      {own && auto && f.minBid.trim() !== auto && <button type="button" className="btn sm quiet" onClick={e => { e.preventDefault(); put({ minBid: null }); }}>{L(`Use the commission, ${whole(Number(auto) * 100)}`, `கமிஷன் தொகை ${whole(Number(auto) * 100)} பயன்படுத்து`)}</button>}</label>
  );
}
