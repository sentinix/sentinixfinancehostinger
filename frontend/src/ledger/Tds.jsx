import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import MemberPicker from '../chit/MemberPicker.jsx';
import { on } from './ledger.js';
import { TDS_KIND, TDS_STATE, dateText, filterText, inr, pct } from './text.js';
import { Fig, Mod } from './bits.jsx';
import TdsForm from './TdsForm.jsx';
import Period, { thisYear } from './Period.jsx';

const KINDS = { payable: ['commission', 'interest', 'other'], receivable: ['interest', 'bank_interest', 'other'] };
// The usual section and rate, to start from (the server's services/tds.js usual()); both can be typed over.
export function usual(kind, date) {
  const now = date >= '2026-04-01';
  if (kind === 'commission') return { section: now ? '393(1) Sl. 1(ii)' : '194H', rate: date >= '2024-10-01' ? '2' : '5' };
  if (kind === 'other') return { section: '', rate: '' };
  return { section: !now ? '194A' : kind === 'interest' ? '393(1) Sl. 5(iii)' : '393(1) Sl. 5(ii)', rate: '10' };
}
const num = v => Number(String(v).replace(/,/g, '')) || 0;
const taxText = f => (num(f.gross) && num(f.rate) ? String(Math.round(num(f.gross) * num(f.rate) / 100)) : '');

// The TDS register: what we deducted and must deposit, and what was deducted from us and must show in Form 26AS / Form 168. A record only: it moves no money.
export default function Tds({ L, f, d, today, toast }) {
  const [range, setRange] = useState(() => thisYear(today)), [side, setSide] = useState('payable'), [r, setR] = useState(null), [error, setError] = useState(''), [form, setForm] = useState(null), [act, setAct] = useState(null), [at, setAt] = useState(null), [busy, setBusy] = useState(false);
  const load = useCallback(() => api(`/client-ledger/tds?from=${range.from}&to=${range.to}`).then(x => { setR(x); setError(''); }).catch(e => setError(e.message)), [range]);
  useEffect(() => { if (range.from <= range.to) load(); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  const edits = d.edits, can = b => edits[b], canAdd = ['chit', 'finance'].filter(b => on(f, b) && can(b)), pay = side === 'payable';
  const mine = r ? r.rows.filter(e => on(f, e.business)) : [], rows = mine.filter(e => e.side === side), live = s => mine.filter(e => e.side === s && e.state !== 'reversed'), sum = (l, k) => l.reduce((t, e) => t + e[k], 0);
  const kinds = TDS_KIND(L), states = TDS_STATE(L), late = live('payable').filter(e => e.state === 'late');
  const mineToo = l => (r ? l.filter(e => on(f, e.business) && can(e.business)) : []), unpaid = mineToo(r ? r.unpaid : []), toCheck = mineToo(r ? r.receivable : []), open = (mode, id) => { setForm(null); setAct(null); setAt({ mode, id }); }, close = useCallback(() => setAt(null), []), deposit = e => (r.challans || []).find(c => c.id === e.challanId);
  const start = () => { const kind = pay ? 'commission' : 'interest', u = usual(kind, today); setAct(null); setForm({ side, business: canAdd.includes('finance') && !pay ? 'finance' : canAdd[0], kind, date: today, who: '', party: '', pan: '', tan: '', gross: '', tds: null, note: '', ...u }); };
  const set = o => setForm(x => { const n = { ...x, ...o }; return o.kind || o.date ? { ...n, ...usual(n.kind, n.date) } : n; });
  const run = async (path, body, done) => { setBusy(true); try { await api(path, 'POST', body); toast(L('Saved', 'சேமிக்கப்பட்டது')); done(); await load(); } catch (e) { toast(e.message); } finally { setBusy(false); } };
  const pick = key => { const p = d.rows.find(x => x.key === key); set(p ? { who: key, party: p.name, pan: p.pan.includes('•') ? '' : p.pan } : { who: '' }); };
  const save = e => { e.preventDefault(); const p = d.rows.find(x => x.key === form.who), { who, ...b } = form; run('/client-ledger/tds', { ...b, tds: form.tds === null ? '' : form.tds, memberId: p ? p.memberId : '', clientId: p && p.clients[0] ? p.clients[0].id : '' }, () => setForm(null)); };
  const table = () => ({ title: `TDS ${side}: ${filterText(x => x, f)}`, subtitle: `${dateText(range.from)} to ${dateText(range.to)}`, columns: [{ label: 'Date' }, { label: 'Module' }, { label: 'Name' }, { label: 'PAN' }, ...(pay ? [] : [{ label: 'TAN' }]), { label: 'Section' }, { label: 'Gross', money: true }, { label: 'Rate' }, { label: 'TDS', money: true }, ...(pay ? [{ label: 'Deposit by' }, { label: 'Challan' }, { label: 'Balance payable', money: true }] : [{ label: 'Quarter' }, { label: 'In 26AS / 168', money: true }, { label: 'Difference', money: true }, { label: 'Status' }])],
    rows: rows.filter(e => e.state !== 'reversed').map(e => [dateText(e.date), e.business === 'chit' ? 'Chit' : 'Finance', e.party, e.pan, ...(pay ? [] : [e.tan]), e.section, e.grossPaise, pct(e.rateBp), e.tdsPaise, ...(pay ? [dateText(e.dueDate), e.challanDate ? `${e.challanNo}, ${dateText(e.challanDate)}` : '', e.balancePaise] : [`${e.quarter} ${e.year}`, e.creditPaise, e.creditDate ? e.tdsPaise - e.creditPaise : e.tdsPaise, TDS_STATE(x => x)[e.state][1]])]) });
  const field = (label, input) => <label>{label}{input}</label>, text = (k, o = {}) => <input value={form[k]} onChange={e => set({ [k]: o.upper ? e.target.value.toUpperCase() : e.target.value })} {...o.p} />;
  return <>
    <Period L={L} today={today} range={range} onRange={setRange} />
    {error && <p className="alert" role="alert">{error}</p>}
    <div className="tiles">
      <Fig label={L('TDS deducted by us', 'நாம் பிடித்த TDS')} value={sum(live('payable'), 'tdsPaise')} />
      <Fig label={L('Still to deposit', 'இன்னும் செலுத்த வேண்டியது')} value={sum(live('payable'), 'balancePaise')} tone={late.length ? 'neg' : ''} sub={late.length ? L(`${late.length} past the last date`, `${late.length} கடைசி தேதி கடந்தது`) : ''} />
      <Fig label={L('TDS deducted from us', 'நம்மிடம் பிடித்த TDS')} value={sum(live('receivable'), 'tdsPaise')} />
      <Fig label={L('Not yet seen in Form 26AS / 168', 'படிவம் 26AS / 168-இல் இன்னும் காணாதது')} value={sum(live('receivable'), 'balancePaise')} />
    </div>
    {r && f === 'all' && r.elsewhere.count > 0 && <p className="cl-ask">{L(`Outside these dates, ${r.elsewhere.count} deductions (${inr(r.elsewhere.tdsPaise)}) are still to deposit, ${r.elsewhere.late} of them past the last date.`, `இந்த தேதிகளுக்கு வெளியே ${r.elsewhere.count} பிடித்தங்கள் (${inr(r.elsewhere.tdsPaise)}) இன்னும் செலுத்தவில்லை; ${r.elsewhere.late} கடைசி தேதி கடந்தவை.`)}</p>}
    <div className="panel"><div className="cl-bar"><div className="filters seg" role="group" aria-label="TDS">{[['payable', L('Payable (we deducted)', 'செலுத்த வேண்டியது (நாம் பிடித்தது)')], ['receivable', L('Receivable (from us)', 'பெற வேண்டியது (நம்மிடம் பிடித்தது)')]].map(([k, t]) => <button type="button" className="btn" key={k} aria-pressed={side === k} onClick={() => { setSide(k); setForm(null); setAct(null); }}>{t}</button>)}</div>
      {canAdd.length > 0 && !form && <button type="button" className="btn pri" onClick={start}>{L('Add TDS entry', 'TDS பதிவு சேர்')}</button>}{canAdd.length > 0 && !form && (pay ? unpaid : toCheck).length > 0 && <button type="button" className="btn" onClick={() => open(pay ? 'challan' : 'check')}>{pay ? L('Record challan', 'சலான் பதிவு') : L('Check Form 26AS / 168', 'படிவம் 26AS / 168 சரிபார்')}</button>}<ExportBar L={L} make={table} /></div>
      {form && <form className="entry-card" onSubmit={save}><h2>{pay ? L('TDS we deducted', 'நாம் பிடித்த TDS') : L('TDS deducted from us', 'நம்மிடம் பிடித்த TDS')}</h2>
        <MemberPicker L={L} label={L('Client, if they are one (optional)', 'வாடிக்கையாளர் என்றால் (விருப்பம்)')} members={d.rows.map(x => ({ id: x.key, name: x.name, phone: x.phone }))} value={form.who} onPick={pick} suggestEmpty={false} />
        <div className="cl-form">{field(pay ? L('Paid to', 'பெற்றவர்') : L('Deducted by', 'பிடித்தவர்'), text('party', { p: { required: true, maxLength: 80 } }))}
          {canAdd.length > 1 && field(L('Business', 'தொழில்'), <select value={form.business} onChange={e => set({ business: e.target.value })}><option value="chit">{L('Chit', 'சீட்டு')}</option><option value="finance">{L('Finance', 'நிதி')}</option></select>)}
          {field(L('Payment for', 'எதற்காக'), <select value={form.kind} onChange={e => set({ kind: e.target.value })}>{KINDS[side].map(k => <option key={k} value={k}>{kinds[k]}</option>)}</select>)}{field(L('Date', 'தேதி'), text('date', { p: { type: 'date', max: today, required: true } }))}
          {field('PAN', text('pan', { upper: true, p: { maxLength: 10, placeholder: 'ABCDE1234F' } }))}{!pay && field(L('Their TAN', 'அவர் TAN'), text('tan', { upper: true, p: { maxLength: 10, placeholder: 'ABCD12345E' } }))}{field(L('Section', 'பிரிவு'), text('section', { p: { maxLength: 60 } }))}
          {field(L('Gross amount (₹)', 'மொத்தத் தொகை (₹)'), text('gross', { p: { inputMode: 'decimal', required: true } }))}{field(L('Rate (%)', 'விகிதம் (%)'), text('rate', { p: { inputMode: 'decimal', required: true } }))}
          {field(L('TDS (₹)', 'TDS (₹)'), <input inputMode="decimal" value={form.tds === null ? taxText(form) : form.tds} onChange={e => set({ tds: e.target.value })} />)}{field(L('Note', 'குறிப்பு'), text('note', { p: { maxLength: 200 } }))}</div>
        <p className="note">{L('The section and rate are the usual ones for the date and can be changed. Yearly limits, a missing PAN and who the payer is can change them: check with your auditor.', 'பிரிவும் விகிதமும் வழக்கமானவை; மாற்றலாம். ஆண்டு வரம்பு, PAN இல்லாமை, செலுத்துபவர் யார் என்பதைப் பொறுத்து மாறும்: தணிக்கையாளரிடம் சரிபார்க்கவும்.')}{pay && !form.pan && ' ' + L('There is no PAN, so a higher rate may apply.', 'PAN இல்லை; அதிக விகிதம் பொருந்தலாம்.')}</p>
        <div className="cl-acts"><button className="btn pri" disabled={busy}>{L('Save entry', 'பதிவைச் சேமி')}</button><button type="button" className="btn" onClick={() => setForm(null)}>{L('Cancel', 'வேண்டாம்')}</button></div></form>}
      {!r ? !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p> : !rows.length ? <p className="note">{L('No entries in these dates.', 'இந்த தேதிகளில் பதிவு இல்லை.')}</p> : <div className="scroll db-cardrows"><table>
        <thead><tr><th>{L('Name', 'பெயர்')}</th><th className="l">{L('Date', 'தேதி')}</th><th className="l">{L('Section', 'பிரிவு')}</th><th>{L('Gross', 'மொத்தம்')}</th><th>TDS</th><th className="l">{pay ? L('Deposit by', 'செலுத்த கடைசி தேதி') : L('In Form 26AS / 168', 'படிவம் 26AS / 168-இல்')}</th><th className="l">{L('Status', 'நிலை')}</th></tr></thead>
        <tbody>{rows.map(e => { const [tone, st] = states[e.state], off = e.state === 'reversed', opened = act && act.id === e.id, may = can(e.business) && !off, dep = e.challanId && deposit(e);
          return <React.Fragment key={e.id}><tr className={off ? 'cl-off' : undefined}><td className="db-name"><b>{e.party}</b> <Mod L={L} m={e.business} /><div className="sub">{kinds[e.kind]} · {e.pan ? 'PAN ' + e.pan : L('no PAN', 'PAN இல்லை')}{e.tan && ` · TAN ${e.tan}`}{e.note && ` · ${e.note}`}</div></td>
            <td className="l" data-label={L('Date', 'தேதி')}>{dateText(e.date)}</td><td className="l cl-wrap" data-label={L('Section', 'பிரிவு')}>{e.section || '—'}</td><td data-label={L('Gross', 'மொத்தம்')}>{inr(e.grossPaise)}</td><td data-label={`TDS ${pct(e.rateBp)}`}><b>{inr(e.tdsPaise)}</b><div className="sub db-skip">{pct(e.rateBp)}</div></td>
            <td className="l" data-label={pay ? L('Deposit by', 'கடைசி தேதி') : L('In Form 26AS / 168', 'படிவத்தில்')}>{pay ? dateText(e.dueDate) : e.creditDate ? <>{inr(e.creditPaise)}<div className="sub">{e.quarter} · {dateText(e.creditDate)}</div></> : '—'}</td>
            <td className="l" data-label={L('Status', 'நிலை')}><span className={'chip ' + tone}>{st}</span>{e.challanDate && <div className="sub">{e.challanNo}, {dateText(e.challanDate)}{dep && dep.bank && `, ${dep.bank}`}{dep && dep.count > 1 && <><br />{L(`${dep.count} entries, ${inr(dep.totalPaise)} in all`, `${dep.count} பதிவுகள், மொத்தம் ${inr(dep.totalPaise)}`)}</>}</div>}{!pay && !off && e.creditDate && e.tdsPaise !== e.creditPaise && <div className="sub">{L('Difference', 'வித்தியாசம்')} {inr(e.tdsPaise - e.creditPaise)}</div>}{e.creditNote && <div className="sub cl-wrap">{e.creditNote}</div>}{off && <div className="sub">{e.reverseReason}</div>}
              {may && !opened && <div className="cl-rowacts no-print">{pay ? e.state !== 'paid' ? <button type="button" className="btn sm" onClick={() => open('challan', e.id)}>{L('Enter challan', 'சலான் பதிவு')}</button>
                  : <button type="button" className="btn sm" disabled={busy} onClick={() => { if (!dep || dep.count < 2 || window.confirm(L(`This challan paid ${dep.count} entries. All of them become unpaid again. Go on?`, `இந்த சலான் ${dep.count} பதிவுகளுக்குச் செலுத்தியது. அனைத்தும் மீண்டும் செலுத்தாததாகும். தொடரவா?`))) run(`/client-ledger/tds/${e.id}/challan-undo`, {}, () => {}); }}>{L('Undo challan', 'சலானை நீக்கு')}</button>
                  : <button type="button" className="btn sm" onClick={() => open('check', e.id)}>{e.state === 'unseen' ? L('Check the form', 'படிவம் சரிபார்') : L('Check again', 'மீண்டும் சரிபார்')}</button>}
                {!e.challanId && <button type="button" className="btn sm" onClick={() => { setForm(null); setAct({ id: e.id, reason: '' }); }}>{L('Reverse', 'ரத்து செய்')}</button>}</div>}</td></tr>
            {opened && <tr className="cl-actrow"><td colSpan="7"><form className="cl-form" onSubmit={x => { x.preventDefault(); run(`/client-ledger/tds/${act.id}/reverse`, { reason: act.reason }, () => setAct(null)); }}>
              <label>{L('Reason', 'காரணம்')}<input autoFocus required minLength={5} value={act.reason} onChange={x => setAct({ ...act, reason: x.target.value })} /></label>
              <div className="cl-acts"><button className="btn pri" disabled={busy}>{L('Reverse entry', 'பதிவை ரத்து செய்')}</button><button type="button" className="btn" onClick={() => setAct(null)}>{L('Cancel', 'வேண்டாம்')}</button></div></form></td></tr>}</React.Fragment>; })}</tbody></table></div>}
      <p className="note">{L('This register is a record. TDS a borrower cut from their interest still shows as unpaid on the loan until it is adjusted in Finance. Chit dividend is not interest, so no TDS is worked out on it.', 'இது ஒரு பதிவேடு மட்டுமே. கடன் வாங்கியவர் வட்டியில் பிடித்த TDS, நிதியில் சரிசெய்யும் வரை கடனில் பாக்கியாகவே இருக்கும். சீட்டு ஈவு வட்டி அல்ல; அதற்கு TDS கணக்கிடவில்லை.')}</p></div>
    {at && r && <TdsForm L={L} at={at} payable={unpaid} receivable={toCheck} today={today} busy={busy} onClose={close} onSave={(path, body) => run(path, body, close)} />}
  </>;
}
