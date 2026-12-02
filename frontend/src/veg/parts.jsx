import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import SearchSelect from '../components/SearchSelect.jsx';
import { may } from '../finance/ui.jsx';
import { inr, dateText } from '../finance/fin.js';
import { MODES, KIND, partyLabel, kg, toPaise, requestId, sortItemsByCode, wholeDate, moveRange, withUsualFirst } from './veg.js';

// The pieces every Vegetables screen is built from (the table, headings and figures come from the Finance screens: finance/ui.jsx).

const TONE = { patti: 'info', load: 'info', sales: 'info', partbilled: 'gold', draft: 'mute', confirmed: 'good', cancelled: 'bad', deleted: 'bad', posted: 'good', reversed: 'bad', dispatched: 'gold', arrived: 'gold', received: 'good', delivered: 'info', invoiced: 'good',
  pending: 'gold', passed: 'good', partial: 'gold', rejected: 'bad', paid: 'good', unpaid: 'bad', open: 'good',
  submitted: 'gold', approved: 'info', billed: 'good', discarded: 'bad' };
const WORD = { patti: 'Purchase & Patti', load: 'Receive load', sales: 'Sales entry', partbilled: 'Part billed', draft: 'Draft', confirmed: 'Confirmed', cancelled: 'Cancelled', deleted: 'Deleted', posted: 'Posted', reversed: 'Reversed', dispatched: 'Dispatched', arrived: 'Arrived', received: 'Received', delivered: 'Delivered',
  invoiced: 'Billed', pending: 'Not inspected', passed: 'Passed', partial: 'Partly rejected', rejected: 'Rejected', paid: 'Paid', unpaid: 'Unpaid', open: 'Open',
  submitted: 'Submitted', approved: 'Approved', billed: 'Billed', discarded: 'Discarded' };
// Adds a customer, farmer or transport company. The same mobile number already on another of the same kind is asked about first: saved only when confirmed.
export async function addParty(body) {
  try { return await api('/veg/parties', 'POST', body); }
  catch (e) { if (e.data && e.data.code === 'duplicate_phone' && window.confirm(e.message)) return api('/veg/parties', 'POST', { ...body, confirmDuplicate: true }); throw e; }
}
export const statusWord = s => WORD[s] || s || '';
export const Status = ({ s }) => <span className={'fbadge ' + (TONE[s] || 'mute')}>{WORD[s] || s}</span>;
// A Patti's settlement: Pending (nothing paid or collected), Part paid, Paid.
const PAY = { pending: ['Pending', 'நிலுவை', 'bad'], partial: ['Part paid', 'பகுதி', 'gold'], paid: ['Paid', 'செலுத்தியது', 'good'] };
export const PayStatus = ({ s, L }) => (PAY[s] ? <span className={'fbadge ' + PAY[s][2]}>{L(PAY[s][0], PAY[s][1])}</span> : null);

export const can = (ctx, ...keys) => may(ctx, ...keys);
// A deduction (taken off what a customer owes with no money): the Super Admin and the Vegetable Head (change like the Super Admin) on any day; the Vegetable
// Admin and the Vegetable Manager (approve right) on the day itself only (the server checks the same).
export const mayDeductOn = (ctx, date) => !!ctx.user.isAdmin || can(ctx, 'vegsuperedit') || (can(ctx, 'vegapprove') && date === ctx.data.today);
// The page the bill and the Patti print on: A4, the size the printer feeds (the small paper sits at the top centre of its tray; the bill and Patti are drawn there).
export const BILL_PAGE = 'A4 portrait', PATTI_PAGE = 'A4 portrait';
// While a bill or Patti screen is open, the whole page prints on A4 with no margin: Chrome takes the paper size from it (nothing to choose in Chrome's print
// window) and, with no margin, has no room for its own page title and date at the top. Taken off again when the screen closes, so other prints are as before.
// margin: the page's own margin (a full-page report such as Patti rate fixing keeps 10 mm all round, so no printer cuts its edges).
export function usePrintPage(size, margin = '0') {
  useEffect(() => {
    const s = document.createElement('style');
    s.setAttribute('data-print-page', size); s.textContent = `@page{size:${size};margin:${margin}}`;
    document.head.appendChild(s);
    return () => s.remove();
  }, [size, margin]);
}
// On the long entry forms (Patti, invoice, delivery) Enter moves to the next box instead of saving half an entry; only the buttons save.
// A box that already used Enter (a list choosing an option, a rate box adding a row) has called preventDefault, so it is left alone.
export function enterNext(e) {
  const t = e.target;
  if (e.key !== 'Enter' || e.defaultPrevented || !t || !['INPUT', 'SELECT'].includes(t.tagName) || ['checkbox', 'radio', 'submit', 'button'].includes(t.type)) return;
  e.preventDefault();
  const boxes = [...e.currentTarget.querySelectorAll('input, select')].filter(x => !x.disabled && x.type !== 'hidden' && x.type !== 'checkbox' && x.type !== 'radio' && x.offsetParent !== null);
  const next = boxes[boxes.indexOf(t) + 1];
  if (next) next.focus();
}
// After a vegetable is chosen in a row, the cursor goes to that row's first quantity box.
export const focusInRow = (rowSelector, i, boxSelector) => setTimeout(() => { const row = document.querySelectorAll(rowSelector)[i], box = row && row.querySelector(boxSelector); if (box) box.focus(); }, 30);
export const Kg = ({ m }) => <span className="num">{kg(m || 0)}</span>;

// A date range for a list: from and to, both today or earlier.
// A date box that can be typed into: while a date is half typed (or the year is still 0002…) it is kept in the box and not passed on, so the box never
// jumps back to today under the fingers; only a whole date (year 2000 or later, within min/max) is passed on. Leaving it half typed puts back the last date.
export function DateBox({ value, onChange, min, max, ...rest }) {
  const [v, setV] = useState(value);
  useEffect(() => { setV(value); }, [value]);
  return <input type="date" {...rest} value={v} min={min} max={max} onChange={e => { const x = e.target.value; setV(x); if (wholeDate(x, min, max)) onChange(x); }} onBlur={() => { if (!wholeDate(v, min, max)) setV(value); }} />;
}

// From and To: either can be moved freely (up to today). While the From is after the To (the other date is still to be changed) the list stays as it was
// and a note says so; nothing is moved behind the user's back.
export function Range({ ctx, value, onChange, children, max }) {   // max: the last day that can be chosen (today unless given)
  const t = max || nextDay(ctx.data.today), [r, setR] = useState(value);
  useEffect(() => { setR(value); }, [value.from, value.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const move = (k, x) => { const n = moveRange(r, k, x); setR(n); if (n.from <= n.to) onChange({ ...value, from: n.from, to: n.to }); };
  return (
    <div className="fbar">
      <label className="field">{ctx.L('From', 'முதல்')}<DateBox value={r.from} max={t} onChange={x => move('from', x)} /></label>
      <label className="field">{ctx.L('To', 'வரை')}<DateBox value={r.to} max={t} onChange={x => move('to', x)} /></label>
      {r.from > r.to && <span className="neg" role="status">{ctx.L('From is after To: change one of them', 'முதல் தேதி வரை தேதிக்கு பின்: ஒன்றை மாற்றவும்')}</span>}
      {children}
    </div>
  );
}

// Choose a customer, vendor or transport company by typing; "+ Add Customer" (or vendor / transport) adds one right here, without leaving
// the form, and chooses them.
export function PartyPicker({ ctx, kind, value, onChange, label, allowAdd = true, all = false }) {   // all: a filter, with an "All" choice at the top
  const { L } = ctx;
  const [list, setList] = useState(null), [adding, setAdding] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const load = () => api(`/veg/parties?kind=${kind}`).then(r => setList(r.parties)).catch(e => setErr(e.message));
  useEffect(() => { load(); }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const word = kind === 'customer' ? L('Customer', 'வாடிக்கையாளர்') : kind === 'supplier' ? L('Farmer', 'விவசாயி') : L('Transport', 'போக்குவரத்து');
  const mayAdd = allowAdd && can(ctx, 'veg', kind === 'customer' ? 'vegsell' : 'vegpurchase', ...(kind === 'transport' ? [] : ['vegcounterparty', 'vegdesk']));
  const add = async () => {
    setBusy(true); setErr('');
    try { const p = await addParty({ kind, ...adding }); await load(); onChange(p.id, p); setAdding(null); ctx.toast(L(`${p.name} added`, `${p.name} சேர்க்கப்பட்டார்`)); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const options = (list || []).map(p => ({ value: p.id, label: partyLabel(p) + (p.duePaise ? ` · ${p.kind === 'customer' ? 'owes' : 'due'} ${inr(p.duePaise)}` : '') }));
  const allLabel = kind === 'customer' ? L('All shops / customers', 'அனைத்து கடைகளும்') : kind === 'supplier' ? L('All farmers / vendors', 'அனைத்து விவசாயிகளும்') : L('All', 'அனைத்தும்');
  if (all) options.unshift({ value: '', label: allLabel });
  return (
    <div className="vparty">
      <label className="field">{label || word}
        <SearchSelect value={value} options={options} onChange={v => onChange(v, (list || []).find(p => p.id === v))} ariaLabel={word} L={L} placeholder={all && list ? allLabel : list ? (kind === 'supplier' ? L('Type name, code or area…', 'பெயர், குறியீடு அல்லது பகுதி…') : L('Type name, shop no. or phone…', 'பெயர், கடை எண் அல்லது தொலைபேசி…')) : L('Loading…', 'ஏற்றுகிறது…')} />
      </label>
      {mayAdd && !adding && <button type="button" className="btn sm vadd" onClick={() => setAdding({ name: '', shopNo: '', phone: '' })}>+ {L(`Add ${word}`, `${word} சேர்`)}</button>}
      {adding && <div className="vinline">
        <label className="field">{L('Name', 'பெயர்')}<input autoFocus value={adding.name} onChange={e => setAdding({ ...adding, name: e.target.value })} maxLength="80" /></label>
        {kind === 'customer' && <label className="field">{L('Shop no.', 'கடை எண்')}<input value={adding.shopNo} onChange={e => setAdding({ ...adding, shopNo: e.target.value })} maxLength="20" /></label>}
        {kind === 'transport' && <label className="field">{L('Transport no.', 'போக்குவரத்து எண்')}<input value={adding.shopNo} onChange={e => setAdding({ ...adding, shopNo: e.target.value })} maxLength="20" /></label>}
        {kind === 'supplier' && <><label className="field">{L('Code', 'குறியீடு')}<input value={adding.shopNo} onChange={e => setAdding({ ...adding, shopNo: e.target.value })} maxLength="20" /></label>
          <label className="field">{L('Area', 'பகுதி')}<input value={adding.place || ''} onChange={e => setAdding({ ...adding, place: e.target.value })} maxLength="80" /></label></>}
        <label className="field">{L('Phone', 'தொலைபேசி')}<input type="tel" inputMode="tel" value={adding.phone} onChange={e => setAdding({ ...adding, phone: e.target.value })} maxLength="15" /></label>
        <div className="acts"><button type="button" className="btn sm pri" disabled={busy || !adding.name.trim()} onClick={add}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Add', 'சேர்')}</button>
          <button type="button" className="btn sm" onClick={() => { setAdding(null); setErr(''); }}>{L('Cancel', 'ரத்து')}</button></div>
      </div>}
      {err && <p className="neg" role="alert">{err}</p>}
    </div>
  );
}

// Choose a vegetable from the master. stock: itemId → kg in stock, shown beside each.
// The usual vegetables (most arrived and sold in the last 30 days), fetched once and kept for ten minutes for every vegetable choice on the screen.
let usualCache = null, usualAt = 0, usualWait = null;
function useUsual() {
  const [score, setScore] = useState(usualCache || {});
  useEffect(() => {
    if (usualCache && Date.now() - usualAt < 600000) return;
    usualWait = usualWait || api('/veg/items/frequent').then(r => { usualCache = r.score || {}; usualAt = Date.now(); return usualCache; }).catch(() => ({})).finally(() => { usualWait = null; });
    let live = true; usualWait.then(x => { if (live) setScore(x); }); return () => { live = false; };
  }, []);
  return score;
}
// Every vegetable's thumbnail (itemId → picture) for the vegetable list, fetched once and kept for ten minutes; a picture added or removed refreshes it (refreshThumbs).
let thumbCache = null, thumbAt = 0, thumbWait = null;
const thumbSubs = new Set();
const fetchThumbs = () => (thumbWait = thumbWait || api('/veg/items/images').then(r => { thumbCache = r.images || {}; thumbAt = Date.now(); thumbSubs.forEach(f => f(thumbCache)); return thumbCache; }).catch(() => thumbCache || {}).finally(() => { thumbWait = null; }));
export function refreshThumbs() { thumbAt = 0; return fetchThumbs(); }
export function useThumbs() {
  const [m, setM] = useState(thumbCache || {});
  useEffect(() => {
    thumbSubs.add(setM);
    if (!(thumbCache && Date.now() - thumbAt < 600000)) fetchThumbs();
    return () => { thumbSubs.delete(setM); };
  }, []);
  return m;
}
export function ItemPicker({ ctx, items, value, onChange, stock, label, ariaLabel, disabled = false, tabPicks = false }) {
  const usual = useUsual();
  const options = withUsualFirst(sortItemsByCode(items), usual).map(i => ({ value: i.id, label: (i.usual ? '★ ' : '') + (i.code ? i.code + ' · ' : '') + i.name + (i.variety ? ' · ' + i.variety : '') + (i.localName ? ' · ' + i.localName : '') + (stock ? ` · ${kg(stock[i.id] || 0)}` : '') }));
  const pick = <SearchSelect value={value} options={options} onChange={onChange} ariaLabel={ariaLabel || 'Vegetable'} L={ctx.L} placeholder={ctx.L('Vegetable…', 'காய்கறி…')} disabled={disabled} tabPicks={tabPicks} />;
  return label ? <label className="field">{label}{pick}</label> : pick;
}

// Money received from a customer or paid to a vendor / transport company. invoiceId / pattiId / transportId tie it to one record.
export function PaySheet({ ctx, party, kind, max, invoiceId, pattiId, transportId, title, onDone }) {
  const { L } = ctx, inn = kind === 'in';
  const [f, setF] = useState({ amount: max > 0 ? String(max / 100) : '', mode: 'cash', date: ctx.data.today, reference: '', note: '', advance: false, deduction: '' });
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [rid] = useState(requestId);
  // A customer's receipt (not against one bill) may carry a deduction too (kept as its own entry right after the money, as on Day collection): both come off what they owe.
  const mayDeduct = inn && party.kind === 'customer' && !invoiceId && !pattiId && !transportId && mayDeductOn(ctx, f.date);
  const d = mayDeduct && String(f.deduction).trim() ? toPaise(f.deduction) : 0, badD = d == null;
  const p = String(f.amount).trim() ? toPaise(f.amount) : (d ? 0 : null), over = p != null && (p + (d || 0)) > max;
  const submit = async e => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      if (d) {
        const r = await api('/veg/payments/day-collection', 'POST', { date: f.date, mode: f.mode, reference: f.reference, note: f.note || 'Receipt', requestId: rid, rows: [{ partyId: party.id, amount: p ? String(p / 100) : '', deduction: String(d / 100) }] });
        ctx.toast(`${inr(r.totalPaise)}${r.deductionPaise ? ` · ${L('deduction', 'கழிவு')} ${inr(r.deductionPaise)}` : ''}`); ctx.closeSheet(); onDone && onDone(r);
      } else {
        const r = await api('/veg/payments', 'POST', { kind, partyId: party.id, invoiceId, pattiId, transportId, ...f, requestId: rid });
        ctx.toast(`${r.no} · ${inr(r.amountPaise)}`); ctx.closeSheet(); onDone && onDone(r);
      }
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <form className="fsheet" onSubmit={submit}>
      <h2>{title || (inn ? L('Receive from ', 'வரவு – ') : L('Pay ', 'செலுத்து – ')) + party.name}</h2>
      <p className="sub">{inn ? L('Still to pay: ', 'நிலுவை: ') : L('We owe: ', 'தர வேண்டியது: ')}<b>{inr(max)}</b></p>
      <label className="field">{L('Amount (₹)', 'தொகை (₹)')}<input className="big" inputMode="decimal" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} required={!d} autoFocus /></label>
      {mayDeduct && <label className="field">{L('Deduction (₹, optional)', 'கழிவு (₹, விருப்பம்)')}<input inputMode="decimal" value={f.deduction} placeholder="0" onChange={e => { const v = e.target.value, dd = toPaise(v) || 0; setF(x => ({ ...x, deduction: v, ...(max > 0 && toPaise(x.amount) === max - (toPaise(x.deduction) || 0) && dd <= max ? { amount: String((max - dd) / 100) } : {}) })); }} />
        {d > 0 && <small className="sub">{L(`Comes off what they owe too (no money). Left to pay after this: ${inr(Math.max(0, max - (p || 0) - d))}`, `நிலுவையிலிருந்து கழிக்கப்படும். மீதி: ${inr(Math.max(0, max - (p || 0) - d))}`)}</small>}
        {badD && <small className="neg">{L('Type the deduction like 50', '50 போல் உள்ளிடவும்')}</small>}</label>}
      <div className="filters" role="group" aria-label="Mode">{MODES.map(([k, en, ta]) => <button type="button" key={k} aria-pressed={f.mode === k} onClick={() => setF({ ...f, mode: k })}>{L(en, ta)}</button>)}</div>
      <div className="grid g2">
        <label className="field">{L('Date', 'தேதி')}<input type="date" value={f.date} max={ctx.data.today} onChange={e => setF({ ...f, date: e.target.value })} required /></label>
        <label className="field">{L('Reference (UPI / cheque)', 'குறிப்பு எண்')}<input value={f.reference} onChange={e => setF({ ...f, reference: e.target.value })} maxLength="80" /></label>
      </div>
      {over && d > 0 ? <p className="note">{L('Money and deduction together are more than is owed.', 'தொகையும் கழிவும் சேர்ந்து நிலுவையை விட அதிகம்.')}</p> : over && (can(ctx, 'vegapprove') ? <label className="check"><input type="checkbox" checked={f.advance} onChange={e => setF({ ...f, advance: e.target.checked })} /><span><b>{L('Record the extra as an advance', 'கூடுதலை முன்பணமாக பதிவு செய்')}</b><small>{L('Approvers only', 'அனுமதியாளர் மட்டும்')}</small></span></label>
        : <p className="note">{L('That is more than is owed.', 'நிலுவையை விட அதிகம்.')}</p>)}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri big" disabled={busy || badD || (!p && !d) || (over && (d > 0 || !f.advance))}>{busy ? L('Saving…', 'சேமிக்கிறது…') : inn ? L('Save receipt', 'வரவு சேமி') : L('Save payment', 'செலுத்தியதை சேமி')}</button>
        <button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

// Money received from a customer, invoice by invoice: every unpaid invoice with what it still owes and a box for what is paid on it (a part is fine), and the past balance
// (the opening balance and old entries no invoice explains). "Fill" spreads one amount over the past balance first, then the oldest invoice onwards. One receipt is made over
// the lot. An invoice paid in part is closed off: what is left on it is carried into the past balance (and is the Old Balance of the customer's next bill).
export function CollectSheet({ ctx, party: given, onDone }) {
  const { L } = ctx;
  const [party, setParty] = useState(given || null), [plan, setPlan] = useState(null), [alloc, setAlloc] = useState({}), [fill, setFill] = useState(''), [less, setLess] = useState({});   // less: { invoiceId: { lineId: ₹ per kg } }
  const [f, setF] = useState({ mode: 'cash', date: ctx.data.today, reference: '', note: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [rid] = useState(requestId), [done, setDone] = useState(null);
  useEffect(() => { setPlan(null); setAlloc({}); setLess({}); if (party) api('/veg/collect-plan?customerId=' + party.id).then(setPlan, x => setErr(x.message)); }, [party && party.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // The vegetable-wise less: ₹ per kg off each vegetable of an invoice, kg × ₹ per kg (to the paisa); it is taken off what the invoice owes with no money.
  const mayLess = mayDeductOn(ctx, f.date), lineLess = (i, l) => Math.round(l.qtyMilli * (toPaise((less[i.id] || {})[l.lineId]) || 0) / 1000);
  const lessOf = i => (i.lines || []).reduce((n, l) => n + lineLess(i, l), 0), owesAfter = i => i.balancePaise - lessOf(i);
  const setL = (i, l, v) => setLess(x => ({ ...x, [i.id]: { ...(x[i.id] || {}), [l.lineId]: v } }));
  const paise = k => toPaise(alloc[k]) || 0, total = plan ? paise('past') + plan.invoices.reduce((n, i) => n + paise(i.id), 0) : 0, lessTotal = plan ? plan.invoices.reduce((n, i) => n + lessOf(i), 0) : 0;
  const spread = () => {
    let left = toPaise(fill) || 0; const n = {};
    if (plan.pastPaise > 0 && left > 0) { const x = Math.min(left, plan.pastPaise); n.past = String(x / 100); left -= x; }
    for (const i of plan.invoices) { if (left <= 0) break; const x = Math.min(left, Math.max(0, owesAfter(i))); n[i.id] = String(x / 100); left -= x; }
    setAlloc(n); if (left > 0) setErr(L(`₹${left / 100} is more than what is owed`, `₹${left / 100} நிலுவையை விட அதிகம்`)); else setErr('');
  };
  const save = async e => {
    e.preventDefault(); setErr('');
    if (total <= 0 && lessTotal <= 0) { setErr(L('Enter what is paid (or a less) on at least one invoice or the past balance', 'குறைந்தது ஒரு பில் / பழைய பாக்கிக்கு தொகை உள்ளிடவும்')); return; }
    { const bad = plan.invoices.find(i => paise(i.id) + lessOf(i) > i.balancePaise); if (bad) { setErr(L(`${bad.invoiceNo} owes only ${inr(bad.balancePaise)} (paid and less together)`, `${bad.invoiceNo}: நிலுவை ${inr(bad.balancePaise)} மட்டுமே`)); return; } }
    setBusy(true);
    try {
      const r = await api('/veg/payments/collect', 'POST', { partyId: party.id, ...f, requestId: rid, past: alloc.past || '', invoices: plan.invoices.filter(i => alloc[i.id] || lessOf(i) > 0).map(i => ({ invoiceId: i.id, amount: alloc[i.id] || '', less: (i.lines || []).filter(l => lineLess(i, l) > 0).map(l => ({ lineId: l.lineId, perKg: less[i.id][l.lineId] })) })) });
      ctx.toast(`${inr(r.totalPaise)}${r.lessPaise ? ` · ${L('less', 'கழிவு')} ${inr(r.lessPaise)}` : ''} · ${r.payments.map(p => p.no).join(', ')}`); setDone(r); onDone && onDone(r);
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  if (done) return (
    <div className="fsheet"><h2>{L('Received', 'பெற்றது')} {inr(done.totalPaise)}{done.lessPaise ? ` · ${L('less', 'கழிவு')} ${inr(done.lessPaise)}` : ''} · {plan ? plan.customer.name : party.name}</h2>
      <p className="sub">{done.payments.map(p => p.no).join(', ')}</p>
      <p>{L('Still owing on invoices', 'பில்களில் நிலுவை')}: <b>{inr(done.left.invoicesPaise)}</b> · {L('Past balance now', 'பழைய பாக்கி')}: <b>{inr(done.left.pastPaise)}</b></p>
      {done.left.carriedPaise > 0 && <p className="sub">{L(`${inr(done.left.carriedPaise)} left on invoices paid in part was carried into the past balance.`, `பகுதி செலுத்திய பில்களின் மீதம் ${inr(done.left.carriedPaise)} பழைய பாக்கியில் சேர்ந்தது.`)}</p>}
      <p className="sub">{L('The past balance shows as the Old Balance on the next bill.', 'பழைய பாக்கி அடுத்த பில்லில் வரும்.')}</p>
      <div className="acts"><button className="btn pri" onClick={ctx.closeSheet}>{L('Done', 'முடிந்தது')}</button></div></div>);
  return (
    <form className="fsheet" onSubmit={save}>
      <h2>{L('Receive invoice-wise', 'பில் வாரியாக வரவு')}{plan ? ' – ' + plan.customer.name : party && party.name ? ' – ' + party.name : ''}</h2>
      {!given && <PartyPicker ctx={ctx} kind="customer" value={party ? party.id : ''} allowAdd={false} onChange={id => setParty(id ? { id, name: '' } : null)} />}
      {party && !plan && !err && <p className="sub">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {plan && <>
        <p className="sub">{L('Owes in all', 'மொத்த நிலுவை')}: <b>{inr(plan.totalDuePaise)}</b></p>
        <div className="grid g2"><label className="field">{L('Amount received (₹): spread it', 'பெற்ற தொகை: பிரிக்க')}<input inputMode="decimal" value={fill} onChange={e => setFill(e.target.value)} /></label>
          <div className="field"><span>&nbsp;</span><button type="button" className="btn" onClick={spread} disabled={!(toPaise(fill) > 0)}>{L('Fill: past balance, then oldest invoice first', 'நிரப்பு')}</button></div></div>
        <div className="scroll"><table className="vbill"><thead><tr><th className="l">{L('Invoice', 'பில்')}</th><th>{L('Total', 'மொத்தம்')}</th><th>{L('Owes', 'நிலுவை')}</th><th>{L('Pay now (₹)', 'இப்போது செலுத்த')}</th></tr></thead><tbody>
          {plan.pastPaise > 0 && <tr><td className="l"><b>{L('Past balance', 'பழைய பாக்கி')}</b></td><td /><td className="r">{inr(plan.pastPaise)}</td>
            <td><input aria-label="Past balance" inputMode="decimal" value={alloc.past || ''} onChange={e => setAlloc({ ...alloc, past: e.target.value })} /> <button type="button" className="btn sm ghost" onClick={() => setAlloc({ ...alloc, past: String(plan.pastPaise / 100) })}>{L('Full', 'முழு')}</button></td></tr>}
          {plan.invoices.map(i => <React.Fragment key={i.id}><tr><td className="l"><b>{i.invoiceNo}</b> <small className="sub">{dateText(i.date)}</small></td><td className="r">{inr(i.totalPaise)}</td><td className="r">{inr(i.balancePaise)}</td>
            <td><input aria-label={i.invoiceNo} inputMode="decimal" value={alloc[i.id] || ''} onChange={e => setAlloc({ ...alloc, [i.id]: e.target.value })} /> <button type="button" className="btn sm ghost" onClick={() => setAlloc({ ...alloc, [i.id]: String(Math.max(0, owesAfter(i)) / 100) })}>{L('Full', 'முழு')}</button>
              {paise(i.id) > 0 && paise(i.id) + lessOf(i) < i.balancePaise && <><br /><small className="sub">{L(`${inr(i.balancePaise - paise(i.id) - lessOf(i))} → past balance`, `${inr(i.balancePaise - paise(i.id) - lessOf(i))} → பழைய பாக்கி`)}</small></>}</td></tr>
            {mayLess && (i.lines || []).length > 0 && <tr className="vless"><td colSpan="4" style={{ paddingTop: 0 }}><table className="vbill vless-t" style={{ margin: '0 0 6px 14px', width: 'auto', minWidth: 0 }}><thead><tr><th className="l">{L('Vegetable', 'காய்கறி')}</th><th>{L('Kg @ rate', 'கிலோ @ விலை')}</th><th>{L('Less ₹/kg', 'கழிவு ₹/கிலோ')}</th></tr></thead><tbody>
              {i.lines.map(l => <tr key={l.lineId}><td className="l">{l.itemName}</td><td className="r" style={{ whiteSpace: 'nowrap' }}>{kg(l.qtyMilli)} @ {inr(l.ratePaise)}</td>
                <td><input aria-label={`Less per kg ${i.invoiceNo} ${l.itemName}`} inputMode="decimal" style={{ width: 64, textAlign: 'right' }} value={(less[i.id] || {})[l.lineId] || ''} onChange={e => setL(i, l, e.target.value)} />{lineLess(i, l) ? <><br /><b className="neg">− {inr(lineLess(i, l))}</b></> : null}</td></tr>)}
              {lessOf(i) > 0 && <tr><td className="l" colSpan="3"><b>{L('Less on', 'கழிவு')} {i.invoiceNo}: <span className="neg">− {inr(lessOf(i))}</span></b> · {L('owes after less', 'கழிவுக்குப் பின் நிலுவை')} {inr(Math.max(0, owesAfter(i)))}</td></tr>}</tbody></table></td></tr>}</React.Fragment>)}
          {!plan.pastPaise && !plan.invoices.length && <tr><td colSpan="4" className="sub">{L('Nothing is owed.', 'நிலுவை இல்லை.')}</td></tr>}</tbody></table></div>
        {!mayLess && plan.invoices.some(i => (i.lines || []).length) && can(ctx, 'vegapprove') && <p className="sub">{L('A less per vegetable is entered on the day itself only (today): set the date to today, or ask the Super Admin or the Vegetable Head.', 'கழிவு இன்றைய தேதியில் மட்டும்.')}</p>}
        <p><b>{L('Total received', 'மொத்தம் பெற்றது')}: {inr(total)}</b>{lessTotal > 0 && <> · <b className="neg">{L('Less', 'கழிவு')}: {inr(lessTotal)}</b></>}</p>
        <div className="filters" role="group" aria-label="Mode">{MODES.map(([k, en, ta]) => <button type="button" key={k} aria-pressed={f.mode === k} onClick={() => setF({ ...f, mode: k })}>{L(en, ta)}</button>)}</div>
        <div className="grid g2"><label className="field">{L('Date', 'தேதி')}<input type="date" value={f.date} max={ctx.data.today} onChange={e => setF({ ...f, date: e.target.value || ctx.data.today })} required /></label>
          <label className="field">{L('Reference (UPI / cheque)', 'குறிப்பு எண்')}<input value={f.reference} onChange={e => setF({ ...f, reference: e.target.value })} maxLength="80" /></label></div>
        <label className="field">{L('Note', 'குறிப்பு')}<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} maxLength="150" /></label></>}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri big" disabled={busy || !plan || total + lessTotal <= 0}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save receipt', 'வரவு சேமி')}</button>
        <button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}
export const collectInvoiceWise = (ctx, party, onDone) => ctx.openSheet(<CollectSheet ctx={ctx} party={party} onDone={onDone} />);

// A short reason sheet for cancelling or reversing; onConfirm(reason) throws on failure (its message is shown).
// optional: the reason may be left empty (an edit); deletes and cancels keep it required.
export function ReasonSheet({ ctx, title, children, confirmLabel, onConfirm, safe = false, field, optional = false }) {
  const [why, setWhy] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const go = async e => { e.preventDefault(); setBusy(true); setErr(''); try { await onConfirm(why.trim()); ctx.closeSheet(); } catch (x) { setErr(x.message); setBusy(false); } };
  return (
    <form className="fsheet" onSubmit={go}>
      <h2>{title}</h2>
      {children}
      <label className="field">{field || ctx.L('Reason', 'காரணம்')}<input value={why} onChange={e => setWhy(e.target.value)} required={!optional} minLength={optional ? undefined : 5} maxLength="200" autoFocus placeholder={optional ? ctx.L('Optional', 'விருப்பம்') : ctx.L('Why? (at least 5 letters)', 'ஏன்? (குறைந்தது 5 எழுத்துகள்)')} /></label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className={'btn pri' + (safe ? '' : ' fdanger')} disabled={busy || (!optional && why.trim().length < 5)}>{busy ? ctx.L('Saving…', 'சேமிக்கிறது…') : confirmLabel}</button>
        <button type="button" className="btn" onClick={ctx.closeSheet}>{ctx.L('Back', 'பின்')}</button></div>
    </form>
  );
}
export const askReason = (ctx, props) => ctx.openSheet(<ReasonSheet ctx={ctx} {...props} />);

// Empty trays sent back to the farmer after his lot is received: how many (the trays that came with the lot are suggested), and the day. It is a "Sent back to
// vendor" tray entry against the farmer, with the arrival's number in the note, like the Trays given back on the Sales entry and the Trays page.
export function TraysToFarmerSheet({ ctx, a, onDone }) {
  const { L } = ctx, came = (a.lines || []).reduce((n, l) => n + (l.trays || 0), 0) || a.trays || 0;
  const [qty, setQty] = useState(came ? String(came) : ''), [date, setDate] = useState(ctx.data.today), [note, setNote] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const go = async e => {
    e.preventDefault(); setErr('');
    if (!(Number(qty) > 0)) { setErr(L('Enter the number of trays', 'தட்டுகளின் எண்ணிக்கை')); return; }
    setBusy(true);
    try { await api('/veg/trays', 'POST', { type: 'to_vendor', partyId: a.vendorId, qty, date, note: ('Sent with ' + a.no + (note ? ' · ' + note : '')).slice(0, 200) }); ctx.toast(L(`${qty} trays sent to ${a.vendor || 'the farmer'}`, `${qty} தட்டுகள் விவசாயிக்கு அனுப்பப்பட்டன`)); ctx.closeSheet(); if (onDone) onDone(); }
    catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <form className="fsheet" onSubmit={go}>
      <h2>{L(`Send trays to the farmer · ${a.no}`, `விவசாயிக்கு தட்டுகள் · ${a.no}`)}</h2>
      <p className="sub">{[a.vendor, came ? L(`${came} trays came with this lot`, `இந்த வரவுடன் ${came} தட்டுகள் வந்தன`) : ''].filter(Boolean).join(' · ')}</p>
      <label className="field">{L('Trays sent', 'அனுப்பிய தட்டுகள்')}<input inputMode="numeric" value={qty} onChange={e => setQty(e.target.value)} autoFocus required /></label>
      <label className="field">{L('Date', 'தேதி')}<input type="date" value={date} max={ctx.data.today} onChange={e => setDate(e.target.value || ctx.data.today)} /></label>
      <label className="field">{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={note} maxLength="120" onChange={e => setNote(e.target.value)} /></label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Send trays', 'தட்டுகளை அனுப்பு')}</button>
        <button type="button" className="btn" onClick={ctx.closeSheet}>{L('Back', 'பின்')}</button></div>
    </form>
  );
}
export const sendTraysToFarmer = (ctx, a, onDone) => ctx.openSheet(<TraysToFarmerSheet ctx={ctx} a={a} onDone={onDone} />);

export const kindWord = (L, k) => ({ customer: L('Customer', 'வாடிக்கையாளர்'), supplier: L('Farmer', 'விவசாயி'), transport: L('Transport', 'போக்குவரத்து') })[k] || KIND[k] || k;

import { roughValue } from './veg.js';
import { nextDay } from '../utils/dates.js';
// Rough work on the screen (never printed): type one sum per line, like on paper (120*2.5 + 40, or 50 x 3); the answer shows beside each line and the answers are
// added up at the bottom. Kept in this browser only (per screen, by key), until cleared.
export function RoughWork({ L, storeKey = 'rough' }) {
  const key = 'roughwork:' + storeKey;
  const [text, setText] = React.useState(() => { try { return localStorage.getItem(key) || ''; } catch (e) { return ''; } });
  const save = v => { setText(v); try { localStorage.setItem(key, v); } catch (e) { /* not kept */ } };
  const lines = text.split('\n'), vals = lines.map(roughValue), total = vals.reduce((s, v) => s + (v || 0), 0);
  const fmt = v => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return (
    <div className="panel no-print vrough">
      <div className="head" style={{ alignItems: 'center' }}><h3 style={{ margin: 0 }}>{L('Rough work', 'கணக்கு போட')}</h3>{text && <button type="button" className="btn sm ghost" onClick={() => save('')}>{L('Clear', 'அழி')}</button>}</div>
      <p className="sub" style={{ margin: '4px 0' }}>{L('One sum per line, e.g. 120*2.5 + 40 or 50 x 3. The answer shows beside it. Not saved on the Patti.', 'ஒரு வரிக்கு ஒரு கணக்கு, எ.கா. 50 x 3. விடை அருகில் வரும்.')}</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 8 }}>
        <textarea aria-label="Rough work" value={text} onChange={e => save(e.target.value)} rows={Math.max(6, lines.length + 1)} style={{ width: '100%', fontFamily: 'inherit', fontSize: 16, lineHeight: '24px', padding: '6px 10px', resize: 'vertical' }} />
        <div aria-label="Answers" style={{ padding: '7px 4px', fontSize: 16, lineHeight: '24px', textAlign: 'right', minWidth: 110 }}>{lines.map((l, i) => <div key={i} style={{ height: 24, fontWeight: 700 }}>{vals[i] != null ? '= ' + fmt(vals[i]) : ''}</div>)}</div>
      </div>
      {vals.filter(v => v != null).length > 1 && <p style={{ margin: '6px 0 0', fontSize: 17 }}>{L('Total of the answers', 'விடைகளின் மொத்தம்')}: <b className="num">{fmt(total)}</b></p>}
    </div>
  );
}

// Give a farmer an advance (an approver's): money paid ahead of their Pattis. Each Patti then takes some or all of it back ("Advance collected" on the Patti);
// what is not taken yet stays pending and shows on the Farmer Patti and the printed Patti.
export function AdvanceSheet({ ctx, farmer, onDone }) {
  const { L } = ctx, [f, setF] = useState({ amount: '', mode: 'cash', date: ctx.data.today, reference: '', note: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [rid] = useState(requestId);
  // The advances already given: each can be put right (amount, date, mode) or deleted, with a reason; never below what the Pattis already took back.
  const [list, setList] = useState(null), [edit, setEdit] = useState(null), [tick, setTick] = useState(0);
  useEffect(() => { api(`/veg/parties/${farmer.id}/advances`).then(setList, x => setErr(x.message)); }, [farmer.id, tick]);
  const again = () => { setTick(t => t + 1); onDone && onDone(); };
  const submit = async e => {
    e.preventDefault(); setErr('');
    if (!(toPaise(f.amount) > 0)) { setErr(L('Enter the advance amount', 'முன்பணத் தொகையை உள்ளிடவும்')); return; }
    setBusy(true);
    try {
      const p = await api('/veg/payments', 'POST', { kind: 'out', partyId: farmer.id, amount: f.amount, mode: f.mode, date: f.date, reference: f.reference, note: f.note || 'Advance', advance: true, requestId: rid });
      const ap = p.applied && p.applied.appliedPaise > 0 ? p.applied : null;   // set against the farmer's Pattis still to be paid (oldest first); the rest stays as advance
      ctx.toast(L(`Advance ${p.no} · ₹${f.amount} to ${farmer.name}`, `முன்பணம் ${p.no} · ₹${f.amount}`) + (ap ? L(` · ₹${ap.appliedPaise / 100} set against Patti ${ap.pattis.map(x => x.pattiNo).join(', ')}; ₹${ap.leftPaise / 100} stays as advance`, ` · ₹${ap.appliedPaise / 100} பட்டியில் கழிக்கப்பட்டது; ₹${ap.leftPaise / 100} முன்பணம்`) : ''));
      ctx.closeSheet(); onDone && onDone(p);
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const saveEdit = async del => {
    setErr('');
    if (String(edit.reason || '').trim().length < 5) { setErr(L('Give the reason (at least 5 letters)', 'காரணம் (குறைந்தது 5 எழுத்துகள்)')); return; }
    setBusy(true);
    try {
      if (del) { await api(`/veg/payments/${edit.id}/reverse`, 'POST', { reason: edit.reason }); ctx.toast(L(`Advance ${edit.no} deleted`, `முன்பணம் ${edit.no} நீக்கப்பட்டது`)); }
      else { await api(`/veg/payments/${edit.id}/advance`, 'PUT', { amount: edit.amount, date: edit.date, mode: edit.mode, reference: edit.reference, note: edit.note, reason: edit.reason }); ctx.toast(L(`Advance ${edit.no} changed: ₹${edit.amount}`, `முன்பணம் ${edit.no} மாற்றப்பட்டது`)); }
      setEdit(null); again();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const mode = m => { const x = MODES.find(([v]) => v === m); return x ? L(x[1], x[2]) : m; };
  return (
    <form className="fsheet" onSubmit={submit} style={{ maxWidth: 820 }}>
      <h2>{L('Advance', 'முன்பணம்')} · {farmer.name}</h2>
      {list && list.advances.length > 0 && <div className="panel" style={{ margin: '0 0 12px' }}>
        <p className="sub" style={{ marginTop: 0 }}>{L('Given', 'கொடுத்தது')} <b>{inr(list.givenPaise)}</b> · {L('taken back on Pattis', 'பட்டிகளில் பிடித்தது')} <b>{inr(list.collectedPaise)}</b> · {L('pending', 'நிலுவை')} <b>{inr(list.pendingPaise)}</b></p>
        {/* Edit first on each row, so it is never pushed out of sight: date and number, amount, how paid; the reference and note under them */}
        <table className="vbill" style={{ width: '100%' }}><thead><tr><th style={{ width: 1 }} /><th className="l">{L('Date · No.', 'தேதி · எண்')}</th><th>{L('Amount', 'தொகை')}</th><th className="l">{L('Paid by', 'முறை')}</th></tr></thead>
          <tbody>{list.advances.map(a => <tr key={a.id} style={edit && edit.id === a.id ? { background: 'var(--gold-soft, #fdf1d6)' } : undefined}>
            <td><button type="button" className="btn sm pri" onClick={() => { setErr(''); setEdit({ id: a.id, no: a.no, amount: String(a.amountPaise / 100), date: a.date, mode: a.mode, reference: a.reference || '', note: a.note === 'Advance' ? '' : a.note || '', reason: '' }); }}>{L('Edit', 'திருத்து')}</button></td>
            <td className="l">{dateText(a.date)} · <b>{a.no}</b>{(a.reference || (a.note && a.note !== 'Advance')) && <><br /><small className="sub">{[a.reference, a.note && a.note !== 'Advance' ? a.note : ''].filter(Boolean).join(' · ')}</small></>}{a.editedBy && <><br /><small className="sub">{L('changed by', 'மாற்றியது')} {a.editedBy}</small></>}</td>
            <td className="r num"><b>{inr(a.amountPaise)}</b></td><td className="l">{mode(a.mode)}</td></tr>)}</tbody></table>
        {edit && <div className="panel" style={{ marginTop: 10 }}>
          <h3 style={{ marginTop: 0 }}>{L('Change advance', 'முன்பணம் மாற்று')} {edit.no}</h3>
          <div className="grid g2">
            <label className="field">{L('Advance (₹)', 'முன்பணம் (₹)')}<input inputMode="decimal" value={edit.amount} onChange={e => setEdit({ ...edit, amount: e.target.value })} /></label>
            <label className="field">{L('Date', 'தேதி')}<input type="date" value={edit.date} max={ctx.data.today} onChange={e => setEdit({ ...edit, date: e.target.value || edit.date })} /></label>
            <label className="field">{L('Paid by', 'செலுத்தும் முறை')}<select value={edit.mode} onChange={e => setEdit({ ...edit, mode: e.target.value })}>{MODES.map(([v, en, ta]) => <option key={v} value={v}>{L(en, ta)}</option>)}</select></label>
            <label className="field">{L('Reference (optional)', 'குறிப்பு எண் (விருப்பம்)')}<input value={edit.reference} maxLength="60" onChange={e => setEdit({ ...edit, reference: e.target.value })} /></label>
          </div>
          <label className="field">{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={edit.note} maxLength="120" onChange={e => setEdit({ ...edit, note: e.target.value })} /></label>
          <label className="field">{L('Reason', 'காரணம்')}<input value={edit.reason} maxLength="200" placeholder={L('Why? (at least 5 letters)', 'ஏன்? (குறைந்தது 5 எழுத்துகள்)')} onChange={e => setEdit({ ...edit, reason: e.target.value })} /></label>
          <div className="acts"><button type="button" className="btn pri" disabled={busy} onClick={() => saveEdit(false)}>{L('Save change', 'மாற்றத்தைச் சேமி')}</button>
            <button type="button" className="btn fdanger" disabled={busy} onClick={() => { if (window.confirm(L(`Delete advance ${edit.no}?`, `${edit.no} நீக்கவா?`))) saveEdit(true); }}>{L('Delete advance', 'முன்பணத்தை நீக்கு')}</button>
            <button type="button" className="btn" onClick={() => setEdit(null)}>{L('Back', 'பின்')}</button></div>
        </div>}
      </div>}
      <h3 style={{ margin: '4px 0' }}>{L('Give advance', 'முன்பணம் கொடு')}</h3>
      <p className="sub">{L('Paid to the farmer ahead of their Pattis. Each Patti can take some or all of it back; what is left stays pending.', 'பட்டிக்கு முன் கொடுக்கும் பணம். ஒவ்வொரு பட்டியிலும் பகுதி அல்லது முழுவதும் பிடிக்கலாம்.')}</p>
      <div className="grid g2">
        <label className="field">{L('Advance (₹)', 'முன்பணம் (₹)')}<input inputMode="decimal" value={f.amount} autoFocus={!(list && list.advances.length)} onChange={e => setF({ ...f, amount: e.target.value })} /></label>
        <label className="field">{L('Date', 'தேதி')}<input type="date" value={f.date} max={ctx.data.today} onChange={e => setF({ ...f, date: e.target.value || ctx.data.today })} /></label>
        <label className="field">{L('Paid by', 'செலுத்தும் முறை')}<select value={f.mode} onChange={e => setF({ ...f, mode: e.target.value })}>{MODES.map(([v, en, ta]) => <option key={v} value={v}>{L(en, ta)}</option>)}</select></label>
        <label className="field">{L('Reference (optional)', 'குறிப்பு எண் (விருப்பம்)')}<input value={f.reference} maxLength="60" onChange={e => setF({ ...f, reference: e.target.value })} /></label>
      </div>
      <label className="field">{L('Note (optional)', 'குறிப்பு (விருப்பம்)')}<input value={f.note} maxLength="120" onChange={e => setF({ ...f, note: e.target.value })} /></label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Give advance', 'முன்பணம் கொடு')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Close', 'மூடு')}</button></div>
    </form>
  );
}

// Send the paper on screen (a bill or a Patti) as a PDF on WhatsApp: `paper` is a ref to it. See utils/sharePdf.js.
export function WhatsAppPdf({ ctx, paper, fileName, text, phone, landscape = false, className = 'btn no-print' }) {
  const { L } = ctx, [busy, setBusy] = useState(false);
  const go = async () => {
    if (!paper.current) return;
    setBusy(true);
    try {
      const { sharePdf } = await import('../utils/sharePdf.js');
      const r = await sharePdf({ el: paper.current, fileName, text, phone, landscape });
      if (r === 'saved') ctx.toast(L(`${fileName} saved. Attach it in the WhatsApp chat that opened.`, `${fileName} சேமிக்கப்பட்டது. திறந்த WhatsApp-ல் இணைக்கவும்.`));
    } catch (e) { ctx.toast(L('Could not make the PDF: ', 'PDF உருவாக்க முடியவில்லை: ') + (e.message || e)); }
    finally { setBusy(false); }
  };
  return <button type="button" className={className + ' wa-btn'} disabled={busy} onClick={go} title={L('Send as PDF on WhatsApp', 'WhatsApp-ல் PDF ஆக அனுப்பு')}>
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#25D366" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2z" /><path fill="#fff" d="M17.2 14.4c-.3-.1-1.7-.8-1.9-.9-.3-.1-.5-.1-.7.1l-.9 1.1c-.2.2-.3.2-.6.1a7.6 7.6 0 0 1-3.8-3.3c-.3-.5.3-.4.8-1.4.1-.2 0-.3 0-.5l-.9-2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3 1.8.8 2.5.8 3.4.7.6-.1 1.7-.7 1.9-1.4.2-.7.2-1.2.2-1.4-.1-.1-.3-.2-.5-.3z" /></svg>
    {busy ? L('Making PDF…', 'PDF உருவாக்குகிறது…') : 'WhatsApp'}</button>;
}
