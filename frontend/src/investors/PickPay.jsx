import React from 'react';
import { inr } from '../finance/fin.js';
import { stateOf } from './text.js';

// Whom to pay: every running borrowing, those with interest waiting first (the server's order). rows: from GET /investors.
export default function PickPay({ L, rows, onPick, onBorrow, onClose }) {
  return <div className="fsheet">
    <div className="fq-head"><div><small>{L('Money Out', 'செலவு')}</small><h2>{L('Whom do you want to pay?', 'யாருக்குப் பணம் தர வேண்டும்?')}</h2></div></div>
    {!rows.length ? <p>{L('There is no investor to pay yet. First record the money you borrowed; then pay its interest or return it here.', 'பணம் தர வேண்டிய முதலீட்டாளர் இன்னும் இல்லை. முதலில் வாங்கிய கடனைப் பதியவும்; பிறகு வட்டி அல்லது அசலை இங்கே தரலாம்.')}</p>
      : <ul className="iv-pick">{rows.map(r => { const [tone, words] = stateOf(L, r); return <li key={r.id}><button type="button" onClick={() => onPick(r)}><span><b>{r.name}</b><small>{r.no} · {L(`Principal ${inr(r.leftPaise)}`, `அசல் ${inr(r.leftPaise)}`)}</small></span><span className="r"><b>{r.duePaise > 0 ? inr(r.duePaise) : ''}</b><em className={'fbadge ' + tone}>{words}</em></span></button></li>; })}</ul>}
    <div className="acts">{!rows.length && <button type="button" className="btn pri" onClick={onBorrow}>{L('+ Record Investor Borrowing', '+ பதிவு செய்')}</button>}<button type="button" className="btn fquiet" onClick={onClose}>{L('Close', 'மூடு')}</button></div>
  </div>;
}
