import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import MemberPicker from '../chit/MemberPicker.jsx';
import { phoneText } from '../chit/chitBook.js';
import { asksOf, clientQuery, clientView } from './ledger.js';
import { countText, TDS_KIND, TDS_STATE, dateText, filterText, inr, loanStatus, mode, moduleText, particulars, rateText } from './text.js';
import { Fig, Mod, Split } from './bits.jsx';
import { LinkBox, PanBox, SamePhone } from './LinkClient.jsx';
import CustomerPrint from './CustomerPrint.jsx';

// One client in full, under the filter: what they were billed, paid and owe over both businesses, each ticket and loan, everything they could still owe (to look at before prize money
// goes out), and every entry of both ledgers by date. Print for Customer puts the same on A4.
export default function ClientView({ L, f, d, list, who, business, reload, toast, onPick }) {
  const [c, setC] = useState(null), [error, setError] = useState(''), [print, setPrint] = useState(false);
  const load = useCallback(() => (who ? api('/client-ledger/client?' + clientQuery(who)).then(r => { setC(r); setError(''); }).catch(e => setError(e.message)) : Promise.resolve()), [who]);
  useEffect(() => { load(); }, [load]);
  const again = async () => { await Promise.all([reload(), load()]); };
  const people = list.map(r => ({ id: r.key, name: r.name, phone: r.phone }));
  const picker = <div className="panel cl-pick no-print"><MemberPicker L={L} label={L('Client', 'வாடிக்கையாளர்')} members={people.some(p => p.id === who) || !c ? people : [{ id: who, name: c.person.name, phone: c.person.phone }, ...people]} value={who} onPick={onPick} />
    {!who && <p className="note">{L('Choose a client to see their chits and loans together, and to print their statement.', 'சீட்டுகளையும் கடன்களையும் சேர்த்துப் பார்க்கவும் அறிக்கை அச்சிடவும் வாடிக்கையாளரைத் தேர்ந்தெடுக்கவும்.')}</p>}</div>;
  if (!who) return picker;
  if (!c) return <>{picker}<div className="panel">{error ? <p className="neg" role="alert">{error}</p> : <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}</div></>;
  const p = c.person, v = clientView(c, f), edits = c.edits, chitBilled = v.tickets.reduce((t, g) => t + g.billedPaise, 0), chitPaid = v.tickets.reduce((t, g) => t + g.paidPaise, 0), pill = loanStatus(L), none = !v.tickets.length && !v.loans.length;
  const table = () => ({ title: `${p.name}: ${filterText((en) => en, f)}`, subtitle: `Combined ledger · as of ${dateText(c.today)}`, columns: [{ label: 'Date' }, { label: 'Module' }, { label: 'Account' }, { label: 'Particulars' }, { label: 'Receipt / mode' }, { label: 'Due (Dr)', money: true }, { label: 'Paid (Cr)', money: true }, { label: 'Balance owed', money: true }],
    rows: v.rows.map(r => [dateText(r.date), moduleText(L, r.module), r.ref, particulars(L, r), [r.receiptNo, mode(L, r.mode)].filter(Boolean).join(' · '), r.duePaise || null, r.paidPaise || null, r.balancePaise]), foot: ['Total', '', '', '', '', v.ledger.duePaise, v.ledger.paidPaise, v.ledger.balancePaise] });
  return <>
    {picker}
    <div className="panel cl-who">
      <div><h2>{p.name}</h2><p className="sub">{phoneText(p.phone)}{p.pan ? ` · PAN ${p.pan}` : ''}{p.clients.length > 0 && c.sees.finance ? ` · ${L('Finance', 'நிதி')} ${p.clients.map(x => x.clientNo).join(', ')}` : ''}</p>
        {p.panDiffers && <p className="neg">{L('The Chit and Finance records have different PANs. Correct one of them.', 'சீட்டு, நிதி பதிவுகளில் வெவ்வேறு PAN உள்ளது. ஒன்றைத் திருத்தவும்.')}</p>}</div>
      <div className="cl-acts no-print">{(edits.chit || edits.finance) && <PanBox L={L} person={p} reload={again} toast={toast} />}<button type="button" className="btn pri" disabled={none} onClick={() => setPrint(true)}>{L('Print for Customer', 'வாடிக்கையாளருக்கு அச்சிடு')}</button></div>
      {edits.link && <LinkBox L={L} person={p} rows={d.rows} reload={again} toast={toast} />}
    </div>
    {edits.link && asksOf([p]).map(a => <SamePhone key={a.client.id} L={L} client={a.client} member={a.member} reload={again} toast={toast} />)}
    {none ? <div className="panel"><p className="note">{L(`Nothing under “${filterText(L, f)}” for this client.`, `இவருக்கு “${filterText(L, f)}” கணக்கு இல்லை.`)}</p></div> : <>
    <div className="tiles cl-four">
      <Fig label={L('Total chit value / loan', 'சீட்டு மதிப்பு / கடன்')} value={v.valuePaise} sub={countText(L, v.tickets.length, v.loans.length)} />
      <Fig label={L('Net billed to date', 'இதுவரை நிகரத் தொகை')} value={v.billedPaise} sub={[v.dividendPaise > 0 && L(`after ${inr(v.dividendPaise)} dividend`, `ஈவு ${inr(v.dividendPaise)} கழித்து`), v.waivedPaise > 0 && L(`${inr(v.waivedPaise)} discount`, `${inr(v.waivedPaise)} தள்ளுபடி`)].filter(Boolean).join(' · ')} />
      <Fig label={L('Overall payments received', 'மொத்தம் பெற்றது')} value={v.paidPaise} tone="pos" sub={<Split L={L} f={f} chit={chitPaid} finance={v.paidPaise - chitPaid} />} />
      <Fig label={L('Net shortage / overdue', 'நிகர பாக்கி / தாமதம்')} value={v.overduePaise} tone={v.overduePaise > 0 ? 'neg' : 'pos'} sub={<Split L={L} f={f} chit={v.chitShortPaise} finance={v.overduePaise - v.chitShortPaise} />} />
    </div>
    <div className="panel cl-expose"><h2>{L('Total exposure', 'மொத்தப் பொறுப்பு')}</h2><p className="note">{L('Everything this client could still owe. Look at it before releasing prize money.', 'இவர் இன்னும் தர வேண்டியிருக்கக்கூடிய அனைத்தும். ஏலத் தொகை வழங்கும் முன் பார்க்கவும்.')}</p>
      <dl>{[[L('Chit shortage now', 'இப்போதைய சீட்டு பாக்கி'), v.chitShortPaise, f !== 'finance'], [L('Loan balance with interest', 'வட்டியுடன் கடன் பாக்கி'), v.loanLeftPaise, f !== 'chit'], [L('Chit months to come, full share', 'வரும் சீட்டு மாதங்கள், முழுப் பங்கு'), v.comingPaise, f !== 'finance'],
        [L('Old bad debt', 'பழைய வராக்கடன்'), v.badDebtPaise, v.badDebtPaise > 0]].filter(x => x[2]).map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{inr(x)}</dd></div>)}<div className="sum"><dt>{L('Total', 'மொத்தம்')}</dt><dd>{inr(v.exposurePaise)}</dd></div></dl>
      {(v.prizeLeftPaise > 0 || v.heldPaise > 0 || v.lateFeePaise > 0) && <p className="cl-notes">{v.prizeLeftPaise > 0 && <span><b>{L(`Prize money still to pay them: ${inr(v.prizeLeftPaise)}.`, `இவருக்கு வழங்க வேண்டிய ஏலத் தொகை: ${inr(v.prizeLeftPaise)}.`)}</b></span>}
        {v.heldPaise > 0 && <span>{L(`Held for them: ${inr(v.heldPaise)}.`, `இவர் பணம் நம்மிடம்: ${inr(v.heldPaise)}.`)}</span>}{v.lateFeePaise > 0 && <span>{L(`Late fee if all is paid today: ${inr(v.lateFeePaise)}, not in the shortage.`, `இன்று முழுதும் செலுத்தினால் தாமதக் கட்டணம்: ${inr(v.lateFeePaise)}, பாக்கியில் சேரவில்லை.`)}</span>}</p>}
    </div>
    <div className="panel"><h2>{L('Accounts', 'கணக்குகள்')}</h2><div className="scroll db-cardrows"><table>
      <thead><tr><th>{L('Account', 'கணக்கு')}</th><th className="l">{L('Plan', 'திட்டம்')}</th><th>{L('Net billed', 'நிகரத் தொகை')}</th><th>{L('Paid', 'செலுத்தியது')}</th><th>{L('Overdue', 'பாக்கி')}</th><th>{L('Last receipt', 'கடைசி ரசீது')}</th><th className="l">{L('Status', 'நிலை')}</th></tr></thead>
      <tbody>{v.tickets.map(g => { const last = v.rows.filter(r => r.groupId === g.group.id && r.paidPaise > 0).slice(-1)[0], late = g.months.filter(m => m.shortPaise > 0), w = g.won;
        return <tr key={g.group.id} className={w.length && g.shortPaise > 0 ? 'cl-red' : undefined}><td className="db-name"><Mod L={L} m="chit" /> <b>{g.group.name}</b> · {g.group.number}<div className="sub">{L('Guarantor', 'ஜாமீன்தாரர்')}: {g.guarantor.name ? `${g.guarantor.name}${g.guarantor.verified ? ' ✓' : L(', not verified', ', சரிபார்க்கவில்லை')}` : L('not recorded', 'பதிவாகவில்லை')}</div></td>
          <td className="l" data-label={L('Plan', 'திட்டம்')}>{inr(g.group.valuePaise)} ÷ {g.group.months}<div className="sub">{L(`${inr(g.basePaise)} less dividend`, `${inr(g.basePaise)}, ஈவு கழித்து`)}</div></td><td data-label={L('Net billed', 'நிகரத் தொகை')}>{inr(g.billedPaise)}</td><td data-label={L('Paid', 'செலுத்தியது')}>{inr(g.paidPaise)}</td>
          <td data-label={L('Overdue', 'பாக்கி')} className={g.shortPaise > 0 ? 'neg' : undefined}>{inr(g.shortPaise)}{late.length > 0 && <div className="sub">{L(`Month ${late.map(m => m.month).join(', ')}`, `மாதம் ${late.map(m => m.month).join(', ')}`)}</div>}</td><td data-label={L('Last receipt', 'கடைசி ரசீது')}>{last ? dateText(last.date) : '—'}</td>
          <td className="l" data-label={L('Status', 'நிலை')}>{w.length ? <><span className={'chip ' + (g.shortPaise > 0 ? 'bad' : 'gold')}>{L(`Prized, month ${w.map(x => x.month).join(', ')}`, `ஏலம் எடுத்தார், மாதம் ${w.map(x => x.month).join(', ')}`)}</span>{w.some(x => x.toPayPaise > 0 && !x.heldByCompany) && <div className="sub">{L(`${inr(w.reduce((t, x) => t + x.toPayPaise, 0))} to pay them`, `${inr(w.reduce((t, x) => t + x.toPayPaise, 0))} வழங்க வேண்டும்`)}</div>}</> : <span className="chip">{L('Not prized', 'ஏலம் எடுக்கவில்லை')}</span>}</td></tr>; })}
        {v.loans.map(l => { const x = l.figures, [tone, text] = pill[l.status] || ['', l.status];
          return <tr key={l.id}><td className="db-name"><Mod L={L} m="finance" /> <b>{l.loanNo}</b><div className="sub">{L(`${inr(l.principalPaise)} given ${dateText(l.dateGiven)}`, `${dateText(l.dateGiven)} அன்று ${inr(l.principalPaise)} வழங்கியது`)}</div></td>
            <td className="l" data-label={L('Plan', 'திட்டம்')}>{rateText(L, l.rate)}<div className="sub">{l.maturityDate ? L(`until ${dateText(l.maturityDate)}`, `${dateText(l.maturityDate)} வரை`) : L('no last date', 'கடைசி தேதி இல்லை')}</div></td><td data-label={L('Net billed', 'நிகரத் தொகை')}>{inr(x.billedPaise)}</td><td data-label={L('Paid', 'செலுத்தியது')}>{inr(x.paidPaise)}</td>
            <td data-label={L('Overdue', 'பாக்கி')} className={x.overduePaise > 0 ? 'neg' : undefined}>{inr(x.overduePaise)}{x.daysOverdue > 0 && <div className="sub">{L(`${x.daysOverdue} days`, `${x.daysOverdue} நாட்கள்`)}</div>}</td><td data-label={L('Last receipt', 'கடைசி ரசீது')}>{dateText(x.lastPaymentDate) || '—'}</td>
            <td className="l" data-label={L('Status', 'நிலை')}><span className={'chip ' + tone}>{text}</span>{x.outstandingPaise > 0 && <div className="sub">{L(`${inr(x.outstandingPaise)} balance`, `${inr(x.outstandingPaise)} பாக்கி`)}</div>}</td></tr>; })}</tbody></table></div></div>
    <div className="panel"><div className="cl-bar"><h2>{L('Combined ledger', 'ஒருங்கிணைந்த லெட்ஜர்')}</h2><ExportBar L={L} make={table} /></div><p className="note">{L('Newest first. The loan amount given is on the due side, so the balance is everything owed that day.', 'புதியது முதலில். வழங்கிய கடன் தொகை நிலுவை பக்கத்தில் உள்ளதால், பாக்கி என்பது அன்று தர வேண்டிய மொத்தம்.')}</p>
      <div className="scroll db-cardrows cl-rows"><table><thead><tr><th>{L('Date', 'தேதி')}</th><th className="l">{L('Module', 'பிரிவு')}</th><th className="l">{L('Particulars', 'விவரம்')}</th><th>{L('Due (Dr)', 'நிலுவை (Dr)')}</th><th>{L('Paid (Cr)', 'செலுத்தியது (Cr)')}</th><th className="l">{L('Receipt / mode', 'ரசீது / முறை')}</th><th>{L('Balance owed', 'பாக்கி')}</th></tr></thead>
        <tbody>{[...v.rows].reverse().map((r, i) => <tr key={i}><td data-label={L('Date', 'தேதி')}>{dateText(r.date)}</td><td className="l" data-label={L('Module', 'பிரிவு')}><Mod L={L} m={r.module} /></td><td className="l cl-what">{particulars(L, r)}<div className="sub">{r.ref}</div></td><td data-label={L('Due (Dr)', 'நிலுவை (Dr)')} className={r.duePaise ? undefined : 'cl-none'}>{r.duePaise ? inr(r.duePaise) : '—'}</td><td data-label={L('Paid (Cr)', 'செலுத்தியது (Cr)')} className={r.paidPaise > 0 ? 'pos' : 'cl-none'}>{r.paidPaise ? inr(r.paidPaise) : '—'}</td>
          <td className={'l' + (r.receiptNo || r.mode ? '' : ' cl-none')} data-label={L('Receipt / mode', 'ரசீது / முறை')}>{[r.receiptNo, mode(L, r.mode)].filter(Boolean).join(' · ') || '—'}</td><td data-label={L('Balance owed', 'பாக்கி')}>{r.balancePaise < 0 ? L(`${inr(-r.balancePaise)} advance`, `${inr(-r.balancePaise)} முன்பணம்`) : inr(r.balancePaise)}</td></tr>)}</tbody></table></div></div>
    {v.tds.length > 0 && <div className="panel"><h2>TDS</h2><ul className="cl-tdslist">{v.tds.map(e => <li key={e.id}><span>{dateText(e.date)} · <Mod L={L} m={e.business} /> {TDS_KIND(L)[e.kind]} · {e.side === 'payable' ? L('we deducted', 'நாம் பிடித்தது') : L('they deducted', 'அவர் பிடித்தது')}</span><b>{inr(e.tdsPaise)}</b><span className={'chip ' + TDS_STATE(L)[e.state][0]}>{TDS_STATE(L)[e.state][1]}</span></li>)}</ul></div>}
    </>}
    {print && <CustomerPrint L={L} f={f} c={c} v={v} business={business} onClose={() => setPrint(false)} />}
  </>;
}
