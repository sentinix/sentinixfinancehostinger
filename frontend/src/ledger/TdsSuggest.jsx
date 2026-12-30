import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { on } from './ledger.js';
import { TDS_KIND, dateText, inr, moduleText, pct } from './text.js';
import { Mod } from './bits.jsx';

const yearOf = d => { const y = Number(d.slice(0, 4)) - (d.slice(5, 7) < '04' ? 1 : 0); return `${y}-${String((y + 1) % 100).padStart(2, '0')}`; };

// TDS worked out from the expenses and Finance receipts of the year and not in the register yet (the server's services/tdsSuggest.js). Nothing is saved until it is approved.
// turn: changes when the register was loaded again, so the list is too.
export default function TdsSuggest({ L, f, to, today, turn, busy, onRun, onEdit }) {
  const year = yearOf(to > today ? today : to), [s, setS] = useState(null), [error, setError] = useState(''), [open, setOpen] = useState(true), [off, setOff] = useState(false), kinds = TDS_KIND(L);
  useEffect(() => { let on1 = true; api(`/client-ledger/tds-suggestions?year=${year}`).then(x => on1 && (setS(x), setError('')), e => on1 && setError(e.message)); return () => { on1 = false; }; }, [year, turn]);
  if (error) return <p className="alert" role="alert">{error}</p>;
  if (!s || s.year !== year) return <div className="panel"><p className="note">{L('Looking for TDS in Chit and Finance…', 'சீட்டு, நிதியில் TDS தேடுகிறது…')}</p></div>;
  if (s.tooOld) return null;
  const mine = s.list.filter(x => on(f, x.business)), gone = s.dismissed.filter(x => on(f, x.business)), elsewhere = s.list.length - mine.length, send = (what, x) => onRun(`/client-ledger/tds-suggestions/${what}`, { key: x.key, year }, () => {});
  const why = x => (x.why === 'typed' ? L('Typed in when the payment was collected.', 'வசூலின்போது பதிவு செய்தது.')
    : (x.side === 'payable' ? L(`Paid ${x.totalPaise ? inr(x.totalPaise) + ' ' : ''}in ${year}: over the ${inr(x.limitPaise)} limit since ${dateText(x.crossed)}.`, `${year}-இல் ${x.totalPaise ? inr(x.totalPaise) + ' ' : ''}செலுத்தியது; ${dateText(x.crossed)} முதல் ${inr(x.limitPaise)} வரம்பைத் தாண்டியது.`)
      : L(`Interest received ${x.totalPaise ? inr(x.totalPaise) + ' ' : ''}in ${year}, over ${inr(x.limitPaise)}. ${x.why === 'tan' ? 'They have a TAN.' : 'They look like a company or firm.'} Check that they really cut this.`, `${year}-இல் பெற்ற வட்டி ${x.totalPaise ? inr(x.totalPaise) + ' ' : ''}(${inr(x.limitPaise)}-க்கு மேல்). ${x.why === 'tan' ? 'இவருக்கு TAN உள்ளது.' : 'நிறுவனம் போல் தெரிகிறது.'} உண்மையில் பிடித்தார்களா எனச் சரிபார்க்கவும்.`)));
  const card = x => <li key={x.key} className="cl-sug"><div className="cl-sug-who"><b>{x.party}</b> <Mod L={L} m={x.business} /><div className="sub">{kinds[x.kind]} · {x.section} · {x.side === 'payable' ? L(`deposit by ${dateText(x.dueDate)}`, `${dateText(x.dueDate)}-க்குள் செலுத்தவும்`) : `${x.quarter} ${year}`}{x.tan && ` · TAN ${x.tan}`}</div><div className="sub">{why(x)}</div>
      {x.side === 'payable' && !x.pan && <div className="cl-sug-warn">{L('No PAN: the law asks for 20%. Use “Change first” to add the PAN or the rate.', 'PAN இல்லை: சட்டப்படி 20%. “முதலில் மாற்று” மூலம் PAN அல்லது விகிதம் சேர்க்கவும்.')}</div>}
      <details><summary>{L(`${x.from.length} payment${x.from.length === 1 ? '' : 's'}`, `${x.from.length} பணம் செலுத்தல்`)}</summary><ul>{x.from.map((p, i) => <li key={i}>{dateText(p.date)} · {p.ref} · {moduleText(L, p.business)} · <b>{inr(p.amountPaise)}</b></li>)}</ul></details></div>
    <div className="cl-sug-sum"><span>{inr(x.grossPaise)} × {pct(x.rateBp)}</span><b>{inr(x.tdsPaise)}</b></div>
    <div className="cl-sug-acts"><button type="button" className="btn pri sm" disabled={busy} onClick={() => send('approve', x)}>{L('Approve & Add to Register', 'ஒப்புதல், பதிவேட்டில் சேர்')}</button><button type="button" className="btn sm" disabled={busy} onClick={() => onEdit({ ...x, year })}>{L('Change first', 'முதலில் மாற்று')}</button><button type="button" className="btn sm" disabled={busy} onClick={() => send('dismiss', x)}>{L('Dismiss', 'வேண்டாம்')}</button></div></li>;
  return <div className="panel cl-sugs no-print">
    <div className="cl-bar"><h2>{L('Auto-Suggested TDS from Chit & Finance (Review & Approve)', 'சீட்டு & நிதியிலிருந்து பரிந்துரைத்த TDS (சரிபார்த்து ஒப்புதல்)')}{mine.length > 0 && <span className="chip gold">{mine.length}</span>}</h2>{mine.length > 0 && <button type="button" className="btn sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? L('Hide', 'மறை') : L('Show', 'காட்டு')}</button>}</div>
    {s.gone.length > 0 && <p className="cl-ask">{L(`The payment behind these entries was deleted, reversed or changed later: ${s.gone.map(e => `${e.party} (${dateText(e.date)}, ${inr(e.tdsPaise)})`).join('; ')}. Reverse the entry if it is wrong.`, `இந்தப் பதிவுகளின் பணம் செலுத்தல் பின்னர் நீக்கப்பட்டது அல்லது ரத்தானது: ${s.gone.map(e => `${e.party} (${dateText(e.date)}, ${inr(e.tdsPaise)})`).join('; ')}. தவறானால் பதிவை ரத்து செய்யவும்.`)}</p>}
    {!mine.length ? <p className="note">{elsewhere ? L(`Nothing here. ${elsewhere} more under All.`, `இங்கு எதுவும் இல்லை. “அனைத்தும்”-இல் ${elsewhere} உள்ளன.`) : L(`Nothing waiting for ${year}. Commission over ${inr(s.limits.commission)} and interest over ${inr(s.limits.interest)} to one person in the year will show here.`, `${year}-க்கு எதுவும் நிலுவையில் இல்லை. ஒருவருக்கு ஆண்டில் ${inr(s.limits.commission)}-க்கு மேல் கமிஷன், ${inr(s.limits.interest)}-க்கு மேல் வட்டி இருந்தால் இங்கே வரும்.`)}</p>
      : open && [['payable', L('To pay (we should have deducted)', 'செலுத்த வேண்டியது (நாம் பிடிக்க வேண்டியது)')], ['receivable', L('To receive (cut from our interest)', 'பெற வேண்டியது (நம் வட்டியில் பிடித்தது)')]].map(([k, t]) => { const l = mine.filter(x => x.side === k); return l.length > 0 && <section key={k}><h3>{t}</h3><ul className="cl-sug-list">{l.map(card)}</ul></section>; })}
    {s.unnamed.count > 0 && <p className="note">{L(`${s.unnamed.count} commission or interest expenses (${inr(s.unnamed.amountPaise)}) have no name under “Paid to”, so they are not counted. Add the name in Expenses.`, `${s.unnamed.count} கமிஷன்/வட்டி செலவுகளில் (${inr(s.unnamed.amountPaise)}) “Paid to” பெயர் இல்லை; கணக்கில் சேரவில்லை. செலவுகளில் பெயரைச் சேர்க்கவும்.`)}</p>}
    {gone.length > 0 && <><button type="button" className="btn sm" aria-expanded={off} onClick={() => setOff(!off)}>{L(`Dismissed (${gone.length})`, `வேண்டாம் என்றவை (${gone.length})`)}</button>
      {off && <ul className="cl-sug-list">{gone.map(x => <li key={x.id} className="cl-sug"><div className="cl-sug-who"><b>{x.party}</b> <Mod L={L} m={x.business} /><div className="sub">{kinds[x.kind]} · {dateText(x.date)} · {x.by}</div></div><div className="cl-sug-sum"><span>{inr(x.grossPaise)}</span><b>{inr(x.tdsPaise)}</b></div><div className="cl-sug-acts"><button type="button" className="btn sm" disabled={busy} onClick={() => onRun(`/client-ledger/tds-suggestions/${x.id}/restore`, {}, () => {})}>{L('Bring back', 'திரும்பக் கொண்டுவா')}</button></div></li>)}</ul>}</>}
  </div>;
}
