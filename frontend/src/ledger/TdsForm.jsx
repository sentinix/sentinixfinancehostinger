import React, { useEffect, useRef, useState } from 'react';
import { TDS_KIND, TDS_STATE, challanName, dateText, inr, quarterText, yearText } from './text.js';
import { Mod } from './bits.jsx';

const num = v => Number(String(v).replace(/,/g, '')) || 0, paise = v => Math.round(num(v) * 100);
const months = (from, to) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;
// 1.5% for each month or part of one, from the deduction to the deposit, on what is deposited after its last date (section 398 of the 2025 Act, 201(1A) before it).
const lateInterest = (list, date) => list.filter(e => date > e.dueDate).reduce((t, e) => t + Math.round(e.tdsPaise * 0.015 * months(e.date, date) / 100) * 100, 0);
// Entries that can share a challan: the same tax year, and before 1 April 2026 the same section too (the server's readChallan).
const together = (a, b) => a.year === b.year && (a.date >= '2026-04-01' || a.section === b.section);

// One box, two jobs: a challan for many payable entries at once, and the check of a receivable entry against Form 26AS / 168. `at` is { mode, id? }: where it opens.
export default function TdsForm({ L, at, payable, receivable, today, busy, onSave, onClose }) {
  const [mode, setMode] = useState(at.mode), box = useRef(null), kinds = TDS_KIND(L);
  const [ids, setIds] = useState(() => { const l = at.mode !== 'challan' ? [] : at.month ? payable.filter(e => e.date.startsWith(at.month)) : payable.filter(e => e.id === at.id); return l.filter(e => together(l[0], e)).map(e => e.id); }), [c, setC] = useState({ date: today, bsr: '', serial: '', bank: '', interest: '', fee: '' });
  const startCheck = id => { const e = receivable.find(x => x.id === id); return e ? { id, date: today, tan: e.tan, quarter: e.quarter, book: String(e.tdsPaise / 100), amount: e.creditDate ? String(e.creditPaise / 100) : '', note: e.creditNote } : { id: '' }; };
  const [k, setK] = useState(() => startCheck(at.mode === 'check' && at.id ? at.id : (receivable.find(e => e.state !== 'matched') || receivable[0] || {}).id));
  useEffect(() => { const key = e => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [onClose]);
  useEffect(() => { const was = document.activeElement; box.current.focus(); return () => was && was.focus && was.focus(); }, []);
  const picked = payable.filter(e => ids.includes(e.id)), first = picked[0], tax = picked.reduce((t, e) => t + e.tdsPaise, 0), total = tax + paise(c.interest) + paise(c.fee), usual = c.date ? lateInterest(picked, c.date) : 0;
  const company = e => e.pan[3] === 'C', mixed = picked.some(e => e.pan && company(e)) && picked.some(e => e.pan && !company(e)), fits = payable.filter(e => !first || together(first, e));
  const rec = receivable.find(e => e.id === k.id), checked = String(k.amount || '').trim() !== '', gap = rec ? paise(k.book) - paise(k.amount) : 0, state = !checked ? 'unseen' : gap === 0 ? 'matched' : paise(k.amount) === 0 ? 'pending' : 'differs', [tone, stateText] = TDS_STATE(L)[state];
  const lastDay = picked.reduce((m, e) => (e.date > m ? e.date : m), ''), digits = n => e => e.target.value.replace(/\D/g, '').slice(0, n);
  const save = e => { e.preventDefault(); if (mode === 'challan') onSave('/client-ledger/tds-challan', { ...c, ids: picked.map(x => x.id) }); else { const { id, ...b } = k; onSave(`/client-ledger/tds/${id}/credit`, b); } };
  const field = (label, input, hint) => <label>{label}{input}{hint}</label>, inC = (key, p = {}, clean) => <input value={c[key]} onChange={e => setC({ ...c, [key]: clean ? clean(e) : e.target.value })} {...p} />, inK = (key, p = {}) => <input value={k[key]} onChange={e => setK({ ...k, [key]: p.className === 'cl-code' ? e.target.value.toUpperCase() : e.target.value })} {...p} />;
  const tabs = [['challan', L('Challan entry (payable)', 'சலான் பதிவு (செலுத்த வேண்டியது)')], ['check', L('Form 26AS / 168 check (receivable)', 'படிவம் 26AS / 168 சரிபார்ப்பு (பெற வேண்டியது)')]];
  return <div className="ov no-print" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><div className="sheet cl-tds" role="dialog" aria-modal="true" aria-label={L('TDS challan and Form 26AS check', 'TDS சலான் மற்றும் படிவம் 26AS சரிபார்ப்பு')} tabIndex={-1} ref={box}>
    <div className="cl-head"><h2>{mode === 'challan' ? `${L('Record a TDS deposit', 'TDS செலுத்தியதைப் பதிவு செய்')}: ${challanName(L, first ? first.year : '2026-27')}` : L('Check TDS against Form 26AS / 168', 'படிவம் 26AS / 168 உடன் TDS சரிபார்')}</h2><button type="button" className="btn sm" onClick={onClose} aria-label={L('Close', 'மூடு')}>✕</button></div>
    <div className="filters seg" role="group" aria-label={L('What to record', 'எதைப் பதிவு செய்ய')}>{tabs.map(([m, t]) => <button type="button" className="btn" key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{t}</button>)}</div>
    <form onSubmit={save}>
      {mode === 'challan' ? (!payable.length ? <p className="note">{L('No TDS is waiting to be deposited.', 'செலுத்த வேண்டிய TDS எதுவும் இல்லை.')}</p> : <>
        <div className="cl-bar"><b>{L('Tick what this challan paid', 'இந்த சலான் செலுத்தியவற்றைத் தேர்ந்தெடு')}</b><button type="button" className="btn sm" onClick={() => setIds(picked.length && fits.every(e => ids.includes(e.id)) ? [] : (first ? fits : payable.filter(e => together(payable[0], e))).map(e => e.id))}>{picked.length && fits.every(e => ids.includes(e.id)) ? L('Clear all', 'அனைத்தையும் நீக்கு') : L('Tick all', 'அனைத்தையும் தேர்ந்தெடு')}</button></div>
        <ul className="cl-ticks">{payable.map(e => { const no = first && !together(first, e); return <li key={e.id}><label className={no ? 'off' : undefined}><input type="checkbox" checked={ids.includes(e.id)} disabled={no} onChange={x => setIds(x.target.checked ? [...ids, e.id] : ids.filter(i => i !== e.id))} />
          <span className="who"><b>{e.party}</b> <Mod L={L} m={e.business} /><small>{kinds[e.kind]} · {dateText(e.date)} · {e.section || L('no section', 'பிரிவு இல்லை')} · {e.pan ? 'PAN ' + e.pan : L('no PAN', 'PAN இல்லை')}</small>{no && <small>{L('Needs its own challan', 'தனி சலான் தேவை')}</small>}</span>
          <span className="amt"><b>{inr(e.tdsPaise)}</b><small>{L(`of ${inr(e.grossPaise)}`, `மொத்தம் ${inr(e.grossPaise)}`)}</small><small className={e.state === 'late' ? 'neg' : undefined}>{L(`by ${dateText(e.dueDate)}`, `${dateText(e.dueDate)}-க்குள்`)}</small></span></label></li>; })}</ul>
        {mixed && <p className="cl-ask">{L('Companies and others are ticked together. The tax site asks for a separate challan for each kind.', 'நிறுவனங்களும் மற்றவர்களும் சேர்ந்து உள்ளன. வரித் தளம் ஒவ்வொரு வகைக்கும் தனி சலான் கேட்கும்.')}</p>}
        <div className="cl-form">
          {field(L('BSR code (7 digits)', 'BSR குறியீடு (7 இலக்கம்)'), inC('bsr', { className: 'cl-code', inputMode: 'numeric', required: true, pattern: '\\d{7}', title: L('7 digits', '7 இலக்கம்'), placeholder: '0000000' }, digits(7)))}
          {field(L('Challan serial no. (5 digits)', 'சலான் வரிசை எண் (5 இலக்கம்)'), inC('serial', { className: 'cl-code', inputMode: 'numeric', required: true, pattern: '\\d{5}', title: L('5 digits', '5 இலக்கம்'), placeholder: '00000' }, digits(5)))}
          {field(L('Deposited on', 'செலுத்திய தேதி'), inC('date', { type: 'date', required: true, min: lastDay || undefined, max: today }))}
          {field(L('Bank / how it was paid', 'வங்கி / செலுத்திய முறை'), inC('bank', { maxLength: 60 }))}
          {field(L('Late interest (₹)', 'தாமத வட்டி (₹)'), inC('interest', { inputMode: 'decimal', placeholder: '0' }))}
          {field(first && first.date < '2026-04-01' ? L('Late filing fee, 234E (₹)', 'தாமதத் தாக்கல் கட்டணம், 234E (₹)') : L('Late filing fee, sec. 427 (₹)', 'தாமதத் தாக்கல் கட்டணம், பிரிவு 427 (₹)'), inC('fee', { inputMode: 'decimal', placeholder: '0' }))}</div>
        {usual > 0 && paise(c.interest) !== usual && <p className="cl-ask">{L(`Some of this was deposited late. Usual interest at 1.5% a month: about ${inr(usual)}.`, `இதில் சில தாமதமாகச் செலுத்தப்பட்டன. மாதம் 1.5% வழக்கமான வட்டி: சுமார் ${inr(usual)}.`)} <button type="button" className="btn sm" onClick={() => setC({ ...c, interest: String(usual / 100) })}>{L('Use this', 'இதைப் பயன்படுத்து')}</button></p>}
        <div className="cl-total"><span>{L(`${picked.length} ticked`, `${picked.length} தேர்வு`)}{first && ` · ${yearText(L, first.year)}`} · TDS {inr(tax)}</span><b>{L('Total deposit', 'மொத்தம் செலுத்தியது')} {inr(total)}</b></div></>)
        : !rec ? <p className="note">{L('No TDS deducted from us is recorded yet.', 'நம்மிடம் பிடித்த TDS இன்னும் பதிவாகவில்லை.')}</p> : <>
        <div className="cl-form">
          <label className="wide">{L('Deducted by', 'பிடித்தவர்')}<select value={k.id} onChange={e => setK(startCheck(e.target.value))}>{receivable.map(e => <option key={e.id} value={e.id}>{`${e.party} · ${dateText(e.date)} · ${inr(e.tdsPaise)} · ${TDS_STATE(L)[e.state][1]}`}</option>)}</select></label>
          {field(L('Their TAN', 'அவர் TAN'), inK('tan', { className: 'cl-code', required: true, maxLength: 10, pattern: '[A-Z]{4}\\d{5}[A-Z]', title: L('4 letters, 5 digits and 1 letter', '4 எழுத்து, 5 இலக்கம், 1 எழுத்து'), placeholder: 'ABCD12345E' }))}
          {field(`${L('Quarter', 'காலாண்டு')}, ${yearText(L, rec.year)}`, <select value={k.quarter} onChange={e => setK({ ...k, quarter: e.target.value })}>{['Q1', 'Q2', 'Q3', 'Q4'].map(q => <option key={q} value={q}>{quarterText(L, q, rec.year)}</option>)}</select>)}
          {field(L('TDS in our books (₹)', 'நம் கணக்கில் TDS (₹)'), inK('book', { inputMode: 'decimal', required: true }))}
          {field(L('TDS shown in the form (₹)', 'படிவத்தில் உள்ள TDS (₹)'), inK('amount', { inputMode: 'decimal', required: true, placeholder: L('0 if not there yet', 'இல்லை என்றால் 0') }))}
          {field(L('Checked on', 'சரிபார்த்த தேதி'), inK('date', { type: 'date', required: true, max: today }))}
          {field(L('Follow-up note', 'தொடர் குறிப்பு'), inK('note', { maxLength: 200 }))}</div>
        <div className={'cl-total ' + tone}><span><span className={'chip ' + tone}>{stateText}</span> {!checked ? L('Enter what the form shows.', 'படிவத்தில் உள்ளதை உள்ளிடவும்.') : state === 'matched' ? L('The full credit is there.', 'முழு வரவும் உள்ளது.') : state === 'pending' ? L('They have not filed it yet. Ask them to file their TDS return.', 'அவர் இன்னும் தாக்கல் செய்யவில்லை. TDS அறிக்கை தாக்கல் செய்யச் சொல்லவும்.') : gap > 0 ? L('The form shows less than our books. Ask them for a correction.', 'படிவத்தில் நம் கணக்கை விடக் குறைவு. திருத்தம் கேட்கவும்.') : L('The form shows more than our books. Check our entry.', 'படிவத்தில் நம் கணக்கை விட அதிகம். நம் பதிவைச் சரிபார்க்கவும்.')}</span>{checked && <b>{L('Difference', 'வித்தியாசம்')} {inr(gap)}</b>}</div></>}
      <div className="cl-acts end">{mode === 'check' && rec && rec.creditDate && <button type="button" className="btn" disabled={busy} onClick={() => onSave(`/client-ledger/tds/${rec.id}/credit`, { undo: true })}>{L('Clear this check', 'இந்த சரிபார்ப்பை நீக்கு')}</button>}<button type="button" className="btn" onClick={onClose}>{L('Cancel', 'வேண்டாம்')}</button>
        <button className="btn pri" disabled={busy || (mode === 'challan' ? !picked.length : !rec)}>{mode === 'challan' ? L('Save challan & mark paid', 'சலானைச் சேமி, செலுத்தியதாகக் குறி') : L('Save the check', 'சரிபார்ப்பைச் சேமி')}</button></div>
    </form></div></div>;
}
