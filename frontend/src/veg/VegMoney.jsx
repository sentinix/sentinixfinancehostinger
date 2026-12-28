import React, { useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useLoad, DataTable, FinHead, Tabs, ErrorBox, Loading, Stat } from '../finance/ui.jsx';
import { inr, dateText } from '../finance/fin.js';
import { MODES, vegPath, partyLabel, toPaise, requestId } from './veg.js';
import { PayRentSheet } from './VegVehicleRent.jsx';
import { Status, can, mayDeductOn, Range, PartyPicker, PaySheet, askReason, collectInvoiceWise } from './parts.jsx';
import ExportBar from '../chit/ExportBar.jsx';
import { nextDay } from '../utils/dates.js';

// Vegetables wholesale: money received from customers and paid to vendors and transport, who owes what, and the expenses.

const modeWord = (L, m) => { if (m === 'deduction') return L('Deduction', 'கழிவு'); const x = MODES.find(([k]) => k === m); return x ? L(x[1], x[2]) : m; };
const byModeText = (L, t) => (t ? [...MODES.filter(([k]) => t[k]).map(([k]) => `${modeWord(L, k)} ${inr(t[k])}`), ...(t.deduction ? [`${L('deductions (no money)', 'கழிவு')} ${inr(t.deduction)}`] : [])].join(' · ') : '');
const mayReverse = (ctx, x) => can(ctx, 'vegapprove') || (x.by === ctx.user.username && (x.createdAt || '').slice(0, 10) >= ctx.data.today) || (can(ctx, 'vegdayedit') && x.date === ctx.data.today);


// A payment to a farmer or transport company, or money received from a customer, put right in place (amount, date, mode, reference, note) with a reason. To delete it, Reverse it.
function EditPaymentSheet({ ctx, p, onDone }) {
  const { L } = ctx;
  const [amount, setAmount] = useState(String(p.amountPaise / 100)), [date, setDate] = useState(p.date), [mode, setMode] = useState(p.mode), [reference, setReference] = useState(p.reference || ''), [note, setNote] = useState(p.note || ''), [reason, setReason] = useState('');
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const save = async e => {
    e.preventDefault(); setErr('');
    if (reason.trim().length < 3) { setErr(L('Say why it is changed', 'ஏன் மாற்றுகிறீர்கள் என்று எழுதவும்')); return; }
    setBusy(true);
    try { await api(`/veg/payments/${p.id}`, 'PUT', { amount, date, mode, reference, note, reason }); ctx.toast(L(`${p.no} changed`, `${p.no} மாற்றப்பட்டது`)); ctx.closeSheet(); if (onDone) onDone(); }
    catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <form className="fsheet" onSubmit={save}>
      <h2>{L('Change payment', 'பணம் திருத்து')} {p.no}</h2>
      <p className="sub">{p.party}{p.pattiNo ? ' · ' + p.pattiNo : ''} · {L('was', 'முன்பு')} {inr(p.amountPaise)}. {L('To delete it, use Reverse.', 'நீக்க: திருப்பு.')}</p>
      <div className="grid g2"><label className="field">{L('Amount (₹)', 'தொகை (₹)')}<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} autoFocus required /></label>
        <label className="field">{L('Date', 'தேதி')}<input type="date" value={date} max={ctx.data.today} onChange={e => setDate(e.target.value || p.date)} required /></label></div>
      <div className="filters" role="group" aria-label="Mode">{MODES.map(([k, en, ta]) => <button type="button" key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>{L(en, ta)}</button>)}</div>
      <div className="grid g2"><label className="field">{L('Reference (UPI / cheque)', 'குறிப்பு எண்')}<input value={reference} onChange={e => setReference(e.target.value)} maxLength="80" /></label>
        <label className="field">{L('Note', 'குறிப்பு')}<input value={note} onChange={e => setNote(e.target.value)} maxLength="150" /></label></div>
      <label className="field">{L('Why is it changed?', 'ஏன் மாற்றம்?')}<input value={reason} onChange={e => setReason(e.target.value)} maxLength="200" required /></label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri big" disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save change', 'மாற்றத்தை சேமி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}
// Edit: a payment to a farmer or transport company (not an advance), or money received from a customer that is not against a bill (a receipt against a bill is reversed and entered again).
const canEditPay = p => !p.expense && !!p.partyId && p.status === 'posted' && (p.kind === 'out' ? !p.advance : p.kind === 'in' && !p.invoiceId && p.mode !== 'deduction' && !(p.lineIds || []).length);

// Money received or paid: choose the party first, then the amount (what they owe is the most, unless an approver records an advance).
function NewPayment({ ctx, kind, onDone }) {
  const { L } = ctx, inn = kind === 'in';
  const [who, setWho] = useState('supplier'), [party, setParty] = useState(null);
  const pick = (id, p) => { if (!p) return setParty(null); if (ctx.user.collectorOnly) return setParty(p); api('/veg/parties/' + id).then(r => setParty(r.party)).catch(() => setParty(p)); };
  return (
    <div className="fsheet">
      <h2>{inn ? L('Receive money from a customer', 'வாடிக்கையாளரிடம் வரவு') : L('Pay a vendor or transport company', 'விவசாயி / போக்குவரத்துக்கு செலுத்து')}</h2>
      {!inn && <Tabs label="Who" value={who} onChange={v => { setWho(v); setParty(null); }} tabs={[['supplier', L('Vendor', 'விவசாயி')], ['transport', L('Transport', 'போக்குவரத்து')]]} />}
      <PartyPicker ctx={ctx} kind={inn ? 'customer' : who} value={party ? party.id : ''} onChange={pick} allowAdd={false} />
      {party ? <PaySheet ctx={ctx} party={party} kind={kind} max={Math.max(0, party.duePaise || 0)} onDone={onDone} />
        : <div className="acts"><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>}
    </div>
  );
}

// The day's collection, customer by customer, in one go: every customer with what they owe and what they already paid that day, a box for what they paid
// (typed straight in, Enter goes down), the date and the mode, and one Save. Each amount is a receipt of that date: it comes off what they owe and shows as Cash
// Received on that day's bill.
function DayCollection({ ctx, onDone }) {
  const { L } = ctx, [date, setDate] = useState(ctx.data.today), [mode, setMode] = useState('cash'), [reference, setReference] = useState(''), [q, setQ] = useState(''), [vals, setVals] = useState({});
  // Deductions: the Super Admin and the Vegetable Head any day; the Vegetable Admin and the Vegetable Manager on the day itself only; nobody else.
  const dedOk = mayDeductOn(ctx, date), dedWhy = can(ctx, 'vegapprove') ? L('A deduction is entered on the day itself only (today). For an earlier or later day ask the Super Admin or the Vegetable Head.', 'கழிவு அன்றைய தினமே மட்டும் (இன்று). மற்ற நாளுக்கு சூப்பர் அட்மின் / காய்கறி தலைவரிடம் கேட்கவும்.')
    : L('Deductions are for the Super Admin, the Vegetable Head, the Vegetable Admin and the Vegetable Manager only.', 'கழிவு: சூப்பர் அட்மின், காய்கறி தலைவர், காய்கறி அட்மின், மேலாளர் மட்டும்.');
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [rid, setRid] = useState(requestId);
  const custs = useLoad(() => api('/veg/parties?kind=customer'), []), day = useLoad(() => api(`/veg/payments?from=${date}&to=${date}&kind=in`), [date]);
  const paidToday = new Map(); for (const p of (day.data ? day.data.payments : []).filter(x => x.status === 'posted' && x.partyId && x.mode !== 'deduction')) paidToday.set(p.partyId, (paidToday.get(p.partyId) || 0) + p.amountPaise);
  const needle = q.trim().toLowerCase();
  const people = custs.data ? custs.data.parties.filter(p => p.active !== false || vals[p.id]).filter(p => !needle || ((p.shopNo || '') + ' ' + p.name + ' ' + (p.place || '')).toLowerCase().includes(needle)) : [];
  // vals: { [customer]: { a: collected, d: deduction } }
  const A = id => (vals[id] && vals[id].a) || '', Dd = id => (vals[id] && vals[id].d) || '', setV = (id, k, v) => setVals(x => ({ ...x, [id]: { ...(x[id] || {}), [k]: v } }));
  const typed = Object.keys(vals).filter(id => String(A(id)).trim() !== '' || String(Dd(id)).trim() !== '');
  const total = typed.reduce((t, id) => t + (toPaise(A(id)) || 0), 0), totalDed = typed.reduce((t, id) => t + (toPaise(Dd(id)) || 0), 0);
  const all = custs.data ? custs.data.parties : [], byId = new Map(all.map(p => [p.id, p]));
  const amt = v => (String(v).trim() === '' ? 0 : toPaise(v));
  const over = typed.filter(id => amt(A(id)) == null || amt(Dd(id)) == null || amt(A(id)) + amt(Dd(id)) > Math.max(0, (byId.get(id) || {}).duePaise || 0));
  const down = e => { if (e.key === 'Enter' && e.target.dataset.dc) { e.preventDefault(); const list = [...document.querySelectorAll('input[data-dc]')], i = list.indexOf(e.target); if (list[i + 1]) { list[i + 1].focus(); list[i + 1].select(); } } };
  const save = async e => {
    e.preventDefault(); setErr('');
    if (!typed.length) { setErr(L('Enter what at least one customer paid', 'குறைந்தது ஒருவர் செலுத்தியதை உள்ளிடவும்')); return; }
    if (over.length) { setErr(L(`Check ${over.map(id => (byId.get(id) || {}).name).join(', ')}: more than they owe (collected and deduction together), or not an amount`, `சரிபார்க்கவும்: ${over.map(id => (byId.get(id) || {}).name).join(', ')}`)); return; }
    setBusy(true);
    try {
      const r = await api('/veg/payments/day-collection', 'POST', { date, mode, reference, requestId: rid, rows: typed.map(partyId => ({ partyId, amount: A(partyId), deduction: Dd(partyId) })) });
      ctx.toast(L(`${inr(r.totalPaise)} collected on ${dateText(date)}${r.deductionPaise ? ` · ${inr(r.deductionPaise)} deducted` : ''}`, `${inr(r.totalPaise)} வசூல்${r.deductionPaise ? ` · கழிவு ${inr(r.deductionPaise)}` : ''}`));
      setVals({}); setRid(requestId()); custs.reload(); day.reload(); onDone && onDone();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  return (
    <form className="panel" onSubmit={save} onKeyDown={down}>
      <h2>{L('Day collection', 'நாள் வசூல்')}</h2>
      <p className="sub">{L('Type what each customer paid and any deduction (Enter goes to the next box), then Save. Both come off what they owe; the money shows as Cash Received on that day\'s bill, the deduction as a Deduction line (it is not counted as money received).', 'ஒவ்வொரு வாடிக்கையாளரும் செலுத்தியதை உள்ளிடவும் (Enter அடுத்தது). நிலுவையிலிருந்து குறையும்; அன்றைய பில்லில் வரும்.')}</p>
      {!dedOk && <p className="note">{dedWhy}</p>}
      <div className="grid g4" style={{ alignItems: 'end' }}>
        <label className="field">{L('Date', 'தேதி')}<input type="date" value={date} max={nextDay(ctx.data.today)} onChange={e => setDate(e.target.value || ctx.data.today)} /></label>
        <div className="field">{L('Mode', 'முறை')}<div className="filters" role="group" aria-label="Mode">{MODES.map(([k, en, ta]) => <button type="button" key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>{L(en, ta)}</button>)}</div></div>
        <label className="field">{L('Reference (optional)', 'குறிப்பு எண்')}<input value={reference} maxLength="80" onChange={e => setReference(e.target.value)} /></label>
        <label className="field">{L('Search', 'தேடு')}<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Shop no., name or place', 'கடை எண், பெயர், ஊர்')} /></label>
      </div>
      {!custs.data ? <Loading /> : <div className="scroll" style={{ maxHeight: '60vh' }}><table><thead><tr><th>{L('Shop', 'கடை')}</th><th>{L('Customer', 'வாடிக்கையாளர்')}</th><th className="r">{L('Owes', 'நிலுவை')}</th><th className="r">{L('Paid this day', 'இன்று செலுத்தியது')}</th><th className="r">{L('Collected now ₹', 'இப்போது வசூல் ₹')}</th><th className="r">{L('Deduction ₹', 'கழிவு ₹')}</th><th className="r">{L('Left to pay', 'மீதம்')}</th></tr></thead>
        <tbody>{people.map(p => { const v = A(p.id), dv = Dd(p.id), a = toPaise(v) || 0, dd = toPaise(dv) || 0, owes = Math.max(0, p.duePaise || 0), bad = (v && toPaise(v) == null) || (dv && toPaise(dv) == null) || a + dd > owes; return (
          <tr key={p.id} style={a || dd ? { background: 'var(--sunk)' } : undefined}><td>{p.shopNo || '–'}</td><td>{p.name}</td><td className="r num">{inr(owes)}</td><td className="r num">{paidToday.get(p.id) ? inr(paidToday.get(p.id)) : ''}</td>
            <td className="r"><input data-dc="1" style={{ width: 110, textAlign: 'right' }} inputMode="decimal" aria-label={`Collected from ${p.name}`} value={v} disabled={!owes && !v} onFocus={e => e.target.select()} onChange={e => setV(p.id, 'a', e.target.value)} />{bad && <small className="neg"><br />{L('more than owed', 'நிலுவைக்கு மேல்')}</small>}</td>
            <td className="r"><input data-dc="1" style={{ width: 90, textAlign: 'right' }} inputMode="decimal" aria-label={`Deduction for ${p.name}`} value={dv} disabled={(!owes && !dv) || (!dedOk && !dv)} title={dedOk ? '' : dedWhy} onFocus={e => e.target.select()} onChange={e => setV(p.id, 'd', e.target.value)} /></td>
            <td className="r num">{a || dd ? inr(Math.max(0, owes - a - dd)) : ''}</td></tr>); })}</tbody>
        <tfoot><tr><td colSpan="4"><b>{L('Total collected now', 'மொத்த வசூல்')}</b> · {typed.length} {L('customer(s)', 'வாடிக்கையாளர்')}</td><td className="r"><b className="num">{inr(total)}</b></td><td className="r"><b className="num">{totalDed ? inr(totalDed) : ''}</b></td><td /></tr></tfoot></table></div>}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri big" disabled={busy || !typed.length || over.length > 0}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L(`Save collection (${inr(total)}${totalDed ? ` + ${inr(totalDed)} deduction` : ''})`, `வசூலைச் சேமி (${inr(total)})`)}</button>
        <button type="button" className="btn" onClick={() => onDone && onDone(true)}>{L('Close', 'மூடு')}</button></div>
    </form>
  );
}

// One customer's account for the collection desk, as on a day (today by default): what is outstanding before the day's collection, the money and deduction taken that day, and what is
// pending after them; Print gives the statement: the opening balance, the bills after it up to the day, what was collected on each earlier day, then the day's collection and the pending.
function CustomerAccount({ ctx, customerId: first = '' }) {
  const { L } = ctx, today = ctx.data.today;
  const [customerId, setCustomerId] = useState(first), [date, setDate] = useState(today);
  const { data, error, reload } = useLoad(() => (customerId ? api(`/veg/collect-summary?customerId=${customerId}&date=${date}`) : Promise.resolve(null)), [customerId, date]);
  const statement = () => {
    const c = data.customer, t = data.today, rows = [];
    rows.push(['', L('Opening balance', 'ஆரம்ப நிலுவை'), data.openingPaise]);
    rows.push(['', L('BILLS AFTER THE OPENING BALANCE, UP TO TODAY', 'தொடக்கத்திற்குப் பின் இன்று வரை பில்கள்'), '']);
    data.invoices.forEach(i => rows.push([dateText(i.date), `${i.no}${i.items ? ' · ' + i.items : ''}`, i.amountPaise]));
    data.returns.forEach(r => rows.push([dateText(r.date), `${L('Goods returned', 'திரும்பிய பொருள்')} ${r.no}`, -r.amountPaise]));
    rows.push(['', L('COLLECTED ON EARLIER DAYS', 'முந்தைய நாட்களில் வசூல்'), '']);
    data.collectedByDay.forEach(d => rows.push([dateText(d.date), d.deductionPaise ? `${L('Collected', 'வசூல்')} ${inr(d.receivedPaise)} + ${L('deduction', 'கழிவு')} ${inr(d.deductionPaise)}` : L('Collected', 'வசூல்'), -(d.receivedPaise + d.deductionPaise)]));
    if (!data.collectedByDay.length) rows.push(['', L('Nothing collected before today', 'இன்றுக்கு முன் வசூல் இல்லை'), '']);
    rows.push(['', L('TOTAL OUTSTANDING (before today\'s collection)', 'மொத்த நிலுவை (இன்றைய வசூலுக்கு முன்)'), data.outstandingPaise]);
    rows.push([dateText(data.date), L('Collected today', 'இன்றைய வசூல்'), -t.receivedPaise]);
    rows.push([dateText(data.date), L('Deduction today', 'இன்றைய கழிவு'), -t.deductionPaise]);
    return { title: L('Customer account', 'வாடிக்கையாளர் கணக்கு'), subtitle: `${c.name} · ${dateText(data.date)}`,
      columns: [{ label: L('Date', 'தேதி') }, { label: L('Particulars', 'விவரம்') }, { label: L('Amount', 'தொகை'), money: true }], rows, foot: ['', L('PENDING BALANCE', 'நிலுவை மீதம்'), data.pendingPaise] };
  };
  return (
    <div className="fsheet">
      <h2>{L('Customer account', 'வாடிக்கையாளர் கணக்கு')}</h2>
      <PartyPicker ctx={ctx} kind="customer" value={customerId} onChange={setCustomerId} label={L('Customer', 'வாடிக்கையாளர்')} allowAdd={false} />
      <label className="field">{L('Date', 'தேதி')}<input type="date" value={date} max={nextDay(today)} onChange={e => setDate(e.target.value || today)} /></label>
      {error && <ErrorBox error={error} />}
      {customerId && !data && !error && <Loading />}
      {data && <>
        <div className="fstats">
          <Stat label={L('Outstanding', 'நிலுவை')} value={inr(data.outstandingPaise)} hint={L('before today\'s collection', 'இன்றைய வசூலுக்கு முன்')} />
          <Stat label={L('Paid today', 'இன்று செலுத்தியது')} value={inr(data.today.receivedPaise)} tone="pos" />
          <Stat label={L('Deduction today', 'இன்றைய கழிவு')} value={inr(data.today.deductionPaise)} />
          <Stat label={L('Pending', 'மீதம்')} value={inr(data.pendingPaise)} tone={data.pendingPaise > 0 ? 'neg' : 'pos'} />
        </div>
        <div className="acts">
          <button type="button" className="btn pri collect" onClick={() => collectInvoiceWise(ctx, data.customer, () => ctx.openSheet(<CustomerAccount ctx={ctx} customerId={customerId} />))}>{L('Receive money', 'வரவு')}</button>
          <ExportBar L={L} small={false} make={() => ({ ...statement(), big: true })} />
          <button type="button" className="btn" onClick={reload}>{L('Refresh', 'புதுப்பி')}</button>
        </div>
      </>}
    </div>
  );
}

// The time a payment was keyed in (India time), as "HH:MM", for the times shown with who collected; '' when not known.
const timeOf = p => (p.createdAt ? new Date(p.createdAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }) : '');
export function Payments({ ctx }) {
  const { L } = ctx, nav = useNavigate(), t = ctx.data.today;
  const [range, setRange] = useSticky('money-range-a', { from: t, to: t }), [kind, setKind] = useSticky('money-kind-a', ''), [q, setQ] = useState(''), [who, setWho] = useState(''), [mode, setMode] = useSticky('money-mode-a', '');
  // Received money is split: Day collection (customer receipts) and CASH BILL (paid at the counter). 'collection' / 'cashbill' filter on screen (they are received money).
  const apiKind = kind === 'collection' || kind === 'cashbill' ? 'in' : kind;
  const { data, error, reload } = useLoad(() => api(`/veg/payments?from=${range.from}&to=${range.to}&kind=${apiKind}`), [range.from, range.to, apiKind]);
  const mayIn = can(ctx, 'veg', 'vegsell', 'vegcollect', 'vegdesk'), mayOut = can(ctx, 'veg', 'vegpurchase'), [dayOpen, setDayOpen] = useState(false);
  // A deduction saved with a payment (same customer and date, the receipt right after it) is shown on that payment's row (Deduction column); one alone keeps its own row.
  const rows = React.useMemo(() => {
    if (!data) return [];
    const ps = data.payments.map(p => ({ ...p })), used = new Set(), seq = no => Number(String(no || '').replace(/\D/g, '')) || 0;
    for (const d of ps.filter(x => x.mode === 'deduction')) {
      const host = ps.find(x => x.kind === 'in' && x.mode !== 'deduction' && !x.ded && x.partyId === d.partyId && x.date === d.date && x.status === d.status && seq(d.no) - seq(x.no) === 1);
      if (host) { host.ded = d; used.add(d.id); }
    }
    // Search: name, shop no., receipt no., invoice, reference, mode or amount.
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return ps.filter(p => !used.has(p.id)).filter(p => !who || (p.by || '') === who).filter(p => !mode || p.mode === mode || (mode === 'deduction' && p.ded))   // Mode: cash, UPI / GPay, bank, other, or deductions (a payment carrying one too)
      .filter(p => (kind === 'collection' || kind === 'cashbill' ? (p.source || 'collection') === kind : true)).filter(p => { const t = [p.party, p.shopNo, p.no, p.invoiceNo, p.reference, p.note, modeWord(L, p.mode), String(p.amountPaise / 100), p.by].join(' ').toLowerCase(); return words.every(w => t.includes(w)); });
  }, [data, q, kind, who, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  // Collected by: everyone who keyed in a payment in these dates; one chosen shows only theirs, with what they received by mode.
  const users = data ? [...new Set(data.payments.map(p => p.by).filter(Boolean))].sort((a, b) => a.localeCompare(b)) : [];
  const clock = hm => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
  const span = () => { const ts = rows.map(timeOf).filter(Boolean).sort(); return ts.length ? (ts[0] === ts[ts.length - 1] ? clock(ts[0]) : `${clock(ts[0])} – ${clock(ts[ts.length - 1])}`) : ''; };
  const whoTotals = () => { const m = {}; let total = 0; for (const p of rows) if (p.kind === 'in' && p.status === 'posted' && p.mode !== 'deduction') { m[p.mode] = (m[p.mode] || 0) + p.amountPaise; total += p.amountPaise; } return { total, text: Object.entries(m).map(([k, v]) => `${modeWord(L, k)} ${inr(v)}`).join(' · ') }; };
  // Who keyed the payment in, and when (its time of entry, India time).
  const addedBy = p => [p.by, p.createdAt ? new Date(p.createdAt).toLocaleString('en-IN', { day: '2-digit', month: '2-digit', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).replace(/\//g, '-') : ''].filter(Boolean).join(' · ');
  // Print / PDF / Excel: the payments as shown (dates, Received / Paid, search), with received, paid and deductions added up (reversed ones listed, not counted).
  const printable = () => {
    const live = rows.filter(p => p.status === 'posted'), sum = f => live.reduce((t, p) => t + f(p), 0);
    const inP = p => (p.kind === 'in' && p.mode !== 'deduction' ? p.amountPaise : 0), outP = p => (p.kind === 'out' && p.mode !== 'deduction' ? p.amountPaise : 0), dedP = p => (p.mode === 'deduction' ? p.amountPaise : p.ded && p.ded.status === 'posted' ? p.ded.amountPaise : 0);
    const word = { '': L('All', 'அனைத்தும்'), in: L('Received', 'வரவு'), collection: L('Day collection', 'நாள் வசூல்'), cashbill: 'CASH BILL', out: L('Paid', 'செலுத்தியது') }[kind];
    return { title: L('Payments', 'பணப் பரிமாற்றம்'), subtitle: `${dateText(range.from)} – ${dateText(range.to)} · ${word}${who ? ` · ${L('collected by', 'வசூலித்தவர்')} ${who}` : ''}${mode ? ` · ${modeWord(L, mode)}` : ''}${who && span() ? ` · ${span()}` : ''}${q.trim() ? ` · "${q.trim()}"` : ''}`,
      columns: [{ label: L('Date', 'தேதி') }, { label: L('No.', 'எண்') }, { label: L('From / to', 'யார்') }, { label: L('Invoice', 'பில்') }, { label: L('Mode', 'முறை') }, { label: L('Reference', 'குறிப்பு') },
        { label: L('Received', 'வரவு'), money: true }, { label: L('Paid', 'செலுத்தியது'), money: true }, { label: L('Deduction', 'கழிவு'), money: true }, { label: L('Added by', 'பதிந்தவர்') }, { label: L('Status', 'நிலை') }],
      rows: rows.map(p => [dateText(p.date), p.no, p.party, p.invoiceNo || '', modeWord(L, p.mode), p.reference || '', inP(p) || '', outP(p) || '', dedP(p) || '', addedBy(p), p.status === 'posted' ? L('Posted', 'பதிவு') : L('Reversed', 'திருப்பப்பட்டது')]),
      foot: [L('Total', 'மொத்தம்'), `${live.length}`, '', '', '', '', sum(inP), sum(outP), sum(dedP), '', ''] };
  };
  const reverse = p => askReason(ctx, { title: L(`Reverse ${p.no}?`, `${p.no} திருப்பவா?`), confirmLabel: L('Reverse payment', 'திருப்பு'),
    children: <p className="sub">{p.party} · {inr(p.amountPaise)}{p.ded ? ` + ${L('deduction', 'கழிவு')} ${inr(p.ded.amountPaise)} (${p.ded.no})` : ''} · {L('the amount goes back onto their balance.', 'தொகை மீண்டும் நிலுவையில் சேரும்.')}</p>,
    onConfirm: async reason => { await api(p.expense ? `/veg/expenses/${p.id}/reverse` : `/veg/payments/${p.id}/reverse`, 'POST', { reason }); if (p.ded && p.ded.status === 'posted') await api(`/veg/payments/${p.ded.id}/reverse`, 'POST', { reason }); ctx.toast(L('Reversed', 'திருப்பப்பட்டது')); reload(); } });
  return (
    <>
      <FinHead title={L('Payments', 'பணப் பரிமாற்றம்')} sub={data ? `${L('Received', 'வரவு')} ${inr(data.totals.in.total)} · ${L('Paid', 'செலுத்தியது')} ${inr(data.totals.out.total)}` : ''}>
        {mayIn && !dayOpen && <button className="btn pri collect" onClick={() => setDayOpen(true)}>{L('+ Day collection', '+ நாள் வசூல்')}</button>}
        {mayIn && <button className="btn" onClick={() => ctx.openSheet(<CustomerAccount ctx={ctx} />)}>{L('Customer account', 'வாடிக்கையாளர் கணக்கு')}</button>}
        {mayIn && <button className="btn" onClick={() => collectInvoiceWise(ctx, null, reload)}>{L('+ Receive invoice-wise', '+ பில் வாரியாக வரவு')}</button>}
        {mayIn && <button className="btn" onClick={() => ctx.openSheet(<NewPayment ctx={ctx} kind="in" onDone={reload} />)}>{L('+ Receive money', '+ வரவு')}</button>}
        {mayOut && <button className="btn" onClick={() => ctx.openSheet(<NewPayment ctx={ctx} kind="out" onDone={reload} />)}>{L('+ Pay vendor / transport', '+ செலுத்து')}</button>}
      </FinHead>
      {dayOpen && <DayCollection ctx={ctx} onDone={close => { reload(); if (close === true) setDayOpen(false); }} />}
      <Range ctx={ctx} value={range} onChange={setRange}>
        <div className="filters" role="group" aria-label="Kind">{[['', L('All', 'அனைத்தும்')], ['in', L('Received', 'வரவு')], ['collection', L('Day collection', 'நாள் வசூல்')], ['cashbill', 'CASH BILL'], ['out', L('Paid', 'செலுத்தியது')]].map(([k, w]) => <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{w}</button>)}</div>
        <label className="field">{L('Mode', 'முறை')}<select aria-label="Payment mode" value={mode} onChange={e => setMode(e.target.value)}>
          <option value="">{L('All modes', 'அனைத்து முறைகளும்')}</option>{['cash', 'upi', 'bank', 'other', 'deduction'].map(m => <option key={m} value={m}>{modeWord(L, m)}</option>)}</select></label>
        <label className="field">{L('Collected by', 'வசூலித்தவர்')}<select aria-label="Collected by" value={who} onChange={e => setWho(e.target.value)}>
          <option value="">{L('Everyone', 'அனைவரும்')}</option>{[...new Set([...users, ...(who ? [who] : [])])].map(u => <option key={u} value={u}>{u}</option>)}</select></label>
        <input className="fsearch" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Search name, shop, receipt no., invoice', 'பெயர், கடை, ரசீது எண், பில் தேடு')} aria-label="Search payments" />
      </Range>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <>
        <div className="fstats"><Stat label={L('Day collection', 'நாள் வசூல்')} value={inr((data.totals.collection || data.totals.in).total)} hint={byModeText(L, data.totals.collection || data.totals.in)} tone="pos" />
          <Stat label="CASH BILL" value={inr((data.totals.cashBill || { total: 0 }).total)} hint={data.totals.cashBill ? byModeText(L, data.totals.cashBill) : ''} tone="pos" />
          <Stat label={L('Total received', 'மொத்த வரவு')} value={inr(data.totals.in.total)} hint={byModeText(L, data.totals.in)} tone="pos" /><Stat label={L('Paid out', 'செலுத்தியது')} value={inr(data.totals.out.total)} hint={byModeText(L, data.totals.out)} /></div>
        {rows.length > 0 && <div className="acts no-print"><ExportBar L={L} make={() => ({ ...printable(), big: true })} /></div>}
        {mode && <div className="note" role="status">{L(`${modeWord(L, mode)} only · ${rows.length} entries`, `${modeWord(L, mode)} மட்டும் · ${rows.length} பதிவுகள்`)} · {mode === 'deduction'
          ? <>{L('deductions', 'கழிவுகள்')} <b>{inr(rows.filter(p => p.status === 'posted').reduce((t, p) => t + (p.mode === 'deduction' ? p.amountPaise : p.ded && p.ded.status === 'posted' ? p.ded.amountPaise : 0), 0))}</b></>
          : <>{L('received', 'வரவு')} <b className="pos">{inr(rows.filter(p => p.kind === 'in' && p.status === 'posted').reduce((t, p) => t + p.amountPaise, 0))}</b> · {L('paid', 'செலுத்தியது')} <b>{inr(rows.filter(p => p.kind === 'out' && p.status === 'posted').reduce((t, p) => t + p.amountPaise, 0))}</b></>}
          <span className="sub"> {L('(the cards above are for every mode)', '(மேலுள்ளவை அனைத்து முறைகளுக்கும்)')}</span></div>}
        {who && <div className="note" role="status"><b>{who}</b>{span() ? ` · ${span()}` : ''} · {L(`${rows.length} entries · received`, `${rows.length} பதிவுகள் · வரவு`)} <b className="pos">{inr(whoTotals().total)}</b>{whoTotals().text ? ` (${whoTotals().text})` : ''}</div>}
        {q.trim() && <p className="sub">{L(`${rows.length} found · received ${inr(rows.filter(p => p.kind === 'in' && p.status === 'posted' && p.mode !== 'deduction').reduce((t, p) => t + p.amountPaise, 0))}`, `${rows.length} கிடைத்தது`)}</p>}
        <div className="panel"><DataTable rows={rows} onRow={ctx.user.collectorOnly ? undefined : p => p.partyId && nav(vegPath.party(p.partyId))} empty={L('No payments in these days.', 'இந்த நாட்களில் இல்லை.')} totals={null} columns={[
          { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'no', label: L('No.', 'எண்') }, { key: 'party', label: L('From / to', 'யார்') },
          { key: 'invoiceNo', label: L('Invoice', 'பில்') }, { key: 'mode', label: L('Mode', 'முறை'), render: p => modeWord(L, p.mode) }, { key: 'reference', label: L('Reference', 'குறிப்பு'), render: p => (p.expense ? <small className="sub">{p.fromRetailCash ? L('Vehicle rent · from retail cash', 'வாகன வாடகை · சில்லறை ரொக்கத்திலிருந்து') : L('Vehicle rent', 'வாகன வாடகை')}</small> : p.reference) },
          { key: 'amountPaise', label: L('Amount', 'தொகை'), type: 'money', render: p => (p.mode === 'deduction' ? '–' : <span className={p.kind === 'out' ? 'neg' : 'pos'}>{p.kind === 'out' ? '−' : '+'}{inr(p.amountPaise)}</span>) },
          { key: 'ded', label: L('Deduction', 'கழிவு'), nosort: true, render: p => (p.mode === 'deduction' ? inr(p.amountPaise) : p.ded ? <span title={p.ded.no}>{inr(p.ded.amountPaise)}</span> : '') },
          { key: 'by', label: L('Added by', 'பதிந்தவர்'), render: p => (p.by ? <><b>{p.by}</b>{p.createdAt ? <><br /><small className="sub">{addedBy(p).split(' · ')[1] || ''}</small></> : null}</> : '–') },
          { key: 'status', label: L('Status', 'நிலை'), render: p => <Status s={p.status} /> },
          { key: 'act', label: '', nosort: true, render: p => p.status === 'posted' && mayReverse(ctx, p) ? <span className="facts" onClick={e => e.stopPropagation()}>{canEditPay(p) && <button className="btn sm" onClick={() => ctx.openSheet(<EditPaymentSheet ctx={ctx} p={p} onDone={reload} />)}>{L('Edit', 'திருத்து')}</button>} <button className="btn sm" onClick={() => reverse(p)}>{L('Delete (reverse)', 'நீக்கு (திருப்பு)')}</button></span> : null }]} /></div>
      </>}
    </>
  );
}

// Who owes us, and whom we owe: one tab for each, the most first. Taking or paying the money is one tap from the row.
// Farmer payments: its own screen. Every payment made to a farmer in the dates (newest first), each with Edit (amount, date, mode, reference, note) and Delete (reverse), with a reason.
export function FarmerPayments({ ctx }) {
  const { L } = ctx, t = ctx.data.today;
  const [range, setRange] = useSticky('farmerpay-range', { from: t, to: t }), [q, setQ] = useState(''), [showRev, setShowRev] = useState(false);
  const { data, error, reload } = useLoad(() => api(`/veg/payments?from=${range.from}&to=${range.to}&kind=out`), [range.from, range.to]);
  const rows = React.useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (data ? data.payments : []).filter(p => p.kind === 'out' && !p.expense && p.partyKind === 'supplier' && (showRev || p.status === 'posted'))
      .filter(p => !words.length || words.every(w => [p.party, p.shopNo, p.no, p.pattiNo, p.pattiDate, p.reference, p.note, modeWord(L, p.mode), String((p.amountPaise || 0) / 100)].join(' ').toLowerCase().includes(w)));
  }, [data, q, showRev]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = rows.filter(p => p.status === 'posted'), total = live.reduce((s, p) => s + p.amountPaise, 0);
  // An advance given before it was set against the Pattis on its own: set the farmer's advance against their Pattis still to be paid now (oldest first).
  const isAdv = p => p.kind === 'out' && p.status === 'posted' && (p.advance || (p.note === 'Advance' && !p.pattiId && !p.transportId));
  const applyAdv = async p => { if (!window.confirm(L(`Set ${p.party || 'the farmer'}'s advance against their Pattis still to be paid (oldest first)? What is left stays as advance.`, 'முன்பணத்தை நிலுவை பட்டிகளில் கழிக்கவா?'))) return;
    try { const r = await api(`/veg/parties/${p.partyId}/advances/apply`, 'POST', {});
      ctx.toast(r.appliedPaise > 0 ? L(`₹${r.appliedPaise / 100} set against Patti ${r.pattis.map(x => x.pattiNo).join(', ')} · ₹${r.leftPaise / 100} stays as advance`, `₹${r.appliedPaise / 100} பட்டியில் கழிக்கப்பட்டது · ₹${r.leftPaise / 100} முன்பணம்`) : L('No Patti of this farmer is waiting to be paid (or no advance is left)', 'நிலுவை பட்டி இல்லை'));
      reload(); } catch (e) { ctx.toast(e.message); } };
  const reverse = p => askReason(ctx, { title: L(`Delete ${p.no}?`, `${p.no} நீக்கவா?`), confirmLabel: L('Delete payment', 'நீக்கு'),
    children: <p className="sub">{p.party} · {inr(p.amountPaise)} · {L('the payment is cancelled and the amount goes back onto the farmer\'s balance. It stays in the history, marked reversed.', 'பணம் ரத்தாகி விவசாயியின் நிலுவையில் சேரும்.')}</p>,
    onConfirm: async reason => { await api(`/veg/payments/${p.id}/reverse`, 'POST', { reason }); ctx.toast(L('Deleted', 'நீக்கப்பட்டது')); reload(); } });
  return (
    <>
      <FinHead title={L('Farmer payments', 'விவசாயி பணம்')} sub={L('Every payment made to a farmer. Edit a wrong amount, date or mode, or delete (reverse) it, with a reason.', 'விவசாயிகளுக்கு செலுத்திய பணம். தவறை திருத்தலாம் அல்லது நீக்கலாம்.')} />
      <div className="filters"><Range ctx={ctx} value={range} onChange={setRange} />
        <label className="field">{L('Search', 'தேடு')}<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Farmer, payment no., amount…', 'விவசாயி, எண், தொகை…')} /></label>
        <label className="field" style={{ alignSelf: 'end' }}><span><input type="checkbox" checked={showRev} onChange={e => setShowRev(e.target.checked)} /> {L('Show deleted', 'நீக்கியவற்றையும் காட்டு')}</span></label></div>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <><p style={{ fontSize: 17 }}><b>{live.length}</b> {L('payments', 'பணம்')} · <b>{inr(total)}</b></p>
        <div className="panel"><DataTable rows={rows} rowKey={p => p.id} pageSize={50} empty={L('No farmer payment in these dates.', 'இந்த தேதிகளில் விவசாயி பணம் இல்லை.')} columns={[
          { key: 'date', label: L('Date', 'தேதி'), render: p => dateText(p.date) },
          { key: 'no', label: L('No.', 'எண்') },
          { key: 'party', label: L('Farmer', 'விவசாயி'), render: p => <>{p.shopNo ? <b>{p.shopNo} · </b> : null}{p.party}</> },
          { key: 'pattiNo', label: L('Patti', 'பட்டி'), render: p => (p.pattiNo ? <>{p.pattiNo}<br /><small className="sub">{dateText(p.pattiDate)}</small></> : '–') },
          { key: 'mode', label: L('Mode', 'முறை'), render: p => <>{modeWord(L, p.mode)}{p.reference ? <><br /><small className="sub">{p.reference}</small></> : null}</> },
          { key: 'amountPaise', label: L('Paid', 'செலுத்தியது'), num: true, render: p => <b>{inr(p.amountPaise)}</b> },
          { key: 'note', label: L('Note', 'குறிப்பு') },
          { key: 'by', label: L('Added by', 'பதிந்தவர்') },
          { key: 'status', label: L('Status', 'நிலை'), render: p => <Status s={p.status} /> },
          { key: 'act', label: '', nosort: true, render: p => (p.status === 'posted' && mayReverse(ctx, p) ? <span className="facts" onClick={e => e.stopPropagation()}>{canEditPay(p) && <button className="btn sm" onClick={() => ctx.openSheet(<EditPaymentSheet ctx={ctx} p={p} onDone={reload} />)}>{L('Edit', 'திருத்து')}</button>} {isAdv(p) && can(ctx, 'vegapprove') && <button className="btn sm" onClick={() => applyAdv(p)}>{L('Set against Pattis', 'பட்டியில் கழி')}</button>} <button className="btn sm" onClick={() => reverse(p)}>{L('Delete', 'நீக்கு')}</button></span> : null) }]} /></div></>}
    </>
  );
}

// Farmer dues: its own menu below Dues (what we owe each farmer, or what a farmer owes us), the farmers taken out of Dues.
export const FarmerDues = ({ ctx }) => <Dues ctx={ctx} farmers />;
export function Dues({ ctx, farmers = false }) {
  const { L } = ctx, nav = useNavigate(), [tab0, setTab] = useState('customers'), tab = farmers ? 'vendors' : tab0, collector = !!ctx.user.collectorOnly, [q, setQ] = useState('');   // a collector login: customers only, receive only
  const { data, error, reload } = useLoad(() => api('/veg/dues'), []);
  const mayIn = can(ctx, 'veg', 'vegsell', 'vegcollect'), mayOut = can(ctx, 'veg', 'vegpurchase');
  // Search: name, shop number, place or phone (the list, the total and Print / PDF / Excel follow it).
  const words = q.trim().toLowerCase(), hit = p => !words || [partyLabel(p), p.name, p.shopNo, p.partyNo, p.place, p.phone].filter(Boolean).join(' ').toLowerCase().includes(words) || String(p.phone || '').replace(/\D/g, '').includes(words.replace(/\D/g, '') || '§');
  const rows = data ? data[tab].filter(hit) : [], inn = tab === 'customers', vend = false;   // advance columns removed from Dues
  // Print / PDF / Excel of the list on screen (the tab chosen): name, phone, trays and what is owed, with the total.
  const tabWord = inn ? L('Customers', 'வாடிக்கையாளர்') : tab === 'vendors' ? L('Vendors', 'விவசாயிகள்') : L('Transport', 'போக்குவரத்து');
  const make = () => { const total = rows.reduce((t, p) => t + (p.duePaise || 0), 0), trays = tab !== 'transport';
    return { letterhead: data.shop || null, portrait: true, title: `${L('Dues', 'நிலுவைகள்')} · ${tabWord}`, subtitle: `${dateText(ctx.data.today)} · ${rows.length} · ${inn ? L('owe us', 'நிலுவை') : L('we owe', 'தர வேண்டியது')} ${inr(total)}`,
      columns: [{ label: inn ? L('Customer', 'வாடிக்கையாளர்') : L('Name', 'பெயர்') }, { label: L('Phone', 'தொலைபேசி') }, ...(trays ? [{ label: L('Trays', 'தட்டுகள்'), num: true }] : []), ...(vend ? [{ label: L('Advance given', 'கொடுத்த முன்பணம்'), money: true }, { label: L('Advance collected', 'பட்டியில் பிடித்தது'), money: true }, { label: L('Advance to collect', 'பிடிக்க வேண்டியது'), money: true }] : []), { label: inn ? L('Owes', 'நிலுவை') : L('We owe', 'தர வேண்டியது'), money: true }],
      rows: rows.map(p => [partyLabel(p), p.phone || '', ...(trays ? [p.trays || 0] : []), ...(vend ? [p.advanceGivenPaise || 0, p.advanceCollectedPaise || 0, p.advancePaise || 0] : []), p.duePaise || 0]),
      foot: [L('Total', 'மொத்தம்'), '', ...(trays ? [rows.reduce((t, p) => t + (p.trays || 0), 0)] : []), ...(vend ? ['advanceGivenPaise', 'advanceCollectedPaise', 'advancePaise'].map(k => rows.reduce((t, p) => t + (p[k] || 0), 0)) : []), total] }; };
  const act = p => p.duePaise > 0 && (inn ? mayIn : mayOut) ? <span className="facts" onClick={e => e.stopPropagation()}>
    <button className="btn sm pri" onClick={() => ctx.openSheet(<PaySheet ctx={ctx} party={p} kind={inn ? 'in' : 'out'} max={p.duePaise} onDone={reload} />)}>{inn ? L('Receive', 'வரவு') : L('Pay', 'செலுத்து')}</button></span> : null;
  return (
    <>
      <FinHead title={farmers ? L('Farmer dues', 'விவசாயி நிலுவை') : collector ? L('Customer dues', 'வாடிக்கையாளர் நிலுவை') : L('Dues', 'நிலுவைகள்')} sub={L('Balances are worked out from the invoices, Pattis, returns and payments every time.', 'நிலுவை ஒவ்வொரு முறையும் கணக்கிடப்படுகிறது.')}>
        {collector && mayIn && <button className="btn pri collect" onClick={() => ctx.openSheet(<NewPayment ctx={ctx} kind="in" onDone={reload} />)}>{L('+ Receive money', '+ வரவு')}</button>}
      </FinHead>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <>
        {farmers ? <div className="fstats"><Stat label={L('We owe farmers', 'விவசாயிகளுக்கு')} value={inr(data.totals.vendorsPaise)} /><Stat label={L('Farmers', 'விவசாயிகள்')} value={data.vendors.length} /></div>
          : <div className="fstats"><Stat label={L('Customers owe us', 'வாடிக்கையாளர் நிலுவை')} value={inr(data.totals.receivablePaise)} tone="neg" />{!collector && <Stat label={L('We owe transport', 'போக்குவரத்துக்கு')} value={inr(data.totals.transportPaise)} />}</div>}
        {!collector && !farmers && <Tabs label="Dues" value={tab} onChange={setTab} tabs={[['customers', L(`Customers (${data.customers.length})`, `வாடிக்கையாளர் (${data.customers.length})`)], ['transport', L(`Transport (${data.transport.length})`, `போக்குவரத்து (${data.transport.length})`)]]} />}
        <div className="row no-print" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap', margin: '8px 0' }}>
          <input type="search" aria-label={L('Search', 'தேடு')} value={q} onChange={e => setQ(e.target.value)} placeholder={L('Search name, shop no. or phone', 'பெயர், கடை எண், தொலைபேசி தேடு')} style={{ maxWidth: 320 }} />
          {words && <span className="sub">{L(`${rows.length} found · ${inr(rows.reduce((t, p) => t + (p.duePaise || 0), 0))}`, `${rows.length} · ${inr(rows.reduce((t, p) => t + (p.duePaise || 0), 0))}`)}</span>}
          {rows.length > 0 && <ExportBar L={L} make={make} />}</div>
        <div className="panel"><DataTable rows={rows} onRow={collector ? undefined : p => nav(vegPath.party(p.id))} empty={L('Nothing is due.', 'நிலுவை இல்லை.')} columns={[
          { key: 'name', label: inn ? L('Customer', 'வாடிக்கையாளர்') : L('Name', 'பெயர்'), render: p => partyLabel(p) }, { key: 'phone', label: L('Phone', 'தொலைபேசி') },
          ...(tab === 'transport' ? [] : [{ key: 'trays', label: L('Trays', 'தட்டுகள்'), type: 'num' }]),
          ...(vend ? [{ key: 'advanceGivenPaise', label: L('Advance given', 'கொடுத்த முன்பணம்'), type: 'money', blankZero: true }, { key: 'advanceCollectedPaise', label: L('Advance collected', 'பட்டியில் பிடித்தது'), type: 'money', blankZero: true }, { key: 'advancePaise', label: L('Advance to collect', 'பிடிக்க வேண்டியது'), type: 'money', blankZero: true }] : []),
          { key: 'duePaise', label: inn ? L('Owes', 'நிலுவை') : L('We owe', 'தர வேண்டியது'), type: 'money', render: p => <span className={p.duePaise < 0 ? 'pos' : inn ? 'neg' : ''}>{p.duePaise < 0 ? L('Advance ', 'முன்பணம் ') + inr(-p.duePaise) : inr(p.duePaise)}</span> },
          { key: 'act', label: '', nosort: true, render: act }]} /></div>
      </>}
    </>
  );
}

function ExpenseSheet({ ctx, categories, onDone }) {
  const { L } = ctx;
  const [f, setF] = useState({ date: ctx.data.today, category: categories[0] || '', amount: '', mode: 'cash', payee: '', note: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [rid] = useState(requestId);
  const save = async e => { e.preventDefault(); setBusy(true); setErr(''); try { const x = await api('/veg/expenses', 'POST', { ...f, requestId: rid }); ctx.toast(`${x.no} · ${inr(x.amountPaise)}`); ctx.closeSheet(); onDone(); } catch (y) { setErr(y.message); setBusy(false); } };
  return (
    <form className="fsheet" onSubmit={save}>
      <h2>{L('Add expense', 'செலவு சேர்')}</h2>
      <div className="filters" role="group" aria-label="Category">{categories.map(c => <button type="button" key={c} aria-pressed={f.category === c} onClick={() => setF({ ...f, category: c })}>{c}</button>)}</div>
      <label className="field">{L('Amount (₹)', 'தொகை (₹)')}<input className="big" inputMode="decimal" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} required autoFocus /></label>
      <div className="filters" role="group" aria-label="Mode">{MODES.map(([k, en, ta]) => <button type="button" key={k} aria-pressed={f.mode === k} onClick={() => setF({ ...f, mode: k })}>{L(en, ta)}</button>)}</div>
      <div className="grid g2">
        <label className="field">{L('Date', 'தேதி')}<input type="date" value={f.date} max={ctx.data.today} onChange={e => setF({ ...f, date: e.target.value })} /></label>
        <label className="field">{L('Paid to', 'யாருக்கு')}<input value={f.payee} onChange={e => setF({ ...f, payee: e.target.value })} maxLength="80" /></label>
      </div>
      <label className="field">{L('Note', 'குறிப்பு')}<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} maxLength="200" /></label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri big" disabled={busy || !toPaise(f.amount) || !f.category}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save expense', 'சேமி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

export function Expenses({ ctx }) {
  const { L } = ctx, t = ctx.data.today;
  const [range, setRange] = useSticky('money-range-b', { from: t.slice(0, 8) + '01', to: t }), [category, setCategory] = useSticky('money-cat-b', '');
  const { data, error, reload } = useLoad(() => api(`/veg/expenses?from=${range.from}&to=${range.to}&category=${encodeURIComponent(category)}`), [range.from, range.to, category]);
  const reverse = x => askReason(ctx, { title: L(`Reverse ${x.no}?`, `${x.no} திருப்பவா?`), confirmLabel: L('Reverse expense', 'திருப்பு'), children: <p className="sub">{x.category} · {inr(x.amountPaise)}</p>,
    onConfirm: async reason => { await api(`/veg/expenses/${x.id}/reverse`, 'POST', { reason }); ctx.toast(L('Reversed', 'திருப்பப்பட்டது')); reload(); } });
  return (
    <>
      <FinHead title={L('Expenses', 'செலவுகள்')} sub={data ? `${inr(data.totals.amountPaise)} · ${data.totals.byCategory.map(c => `${c.category} ${inr(c.amountPaise)}`).join(' · ')}` : ''}>
        {can(ctx, 'veg') && data && <button className="btn pri" onClick={() => ctx.openSheet(<ExpenseSheet ctx={ctx} categories={data.categories} onDone={reload} />)}>{L('+ Add expense', '+ செலவு')}</button>}
        {can(ctx, 'veg', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegcollect', 'vegapprove') && <button className="btn" onClick={() => ctx.openSheet(<PayRentSheet ctx={ctx} onDone={reload} />)}>{L('Pay vehicle rent', 'வாகன வாடகை செலுத்து')}</button>}
      </FinHead>
      <Range ctx={ctx} value={range} onChange={setRange}>
        {data && <label className="field">{L('Category', 'வகை')}<select value={category} onChange={e => setCategory(e.target.value)}><option value="">{L('All', 'அனைத்தும்')}</option>{data.categories.map(c => <option key={c}>{c}</option>)}</select></label>}
      </Range>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <div className="panel"><DataTable rows={data.expenses} empty={L('No expenses in these days.', 'செலவுகள் இல்லை.')} totals={{ amountPaise: data.totals.amountPaise }} columns={[
        { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'no', label: L('No.', 'எண்') }, { key: 'category', label: L('Category', 'வகை') }, { key: 'payee', label: L('Paid to', 'யாருக்கு') },
        { key: 'mode', label: L('Mode', 'முறை'), render: x => modeWord(L, x.mode) }, { key: 'note', label: L('Note', 'குறிப்பு') },
        { key: 'amountPaise', label: L('Amount', 'தொகை'), type: 'money', render: x => <span className={x.status !== 'posted' ? 'strike' : ''}>{inr(x.amountPaise)}</span> },
        { key: 'status', label: L('Status', 'நிலை'), render: x => <Status s={x.status} /> },
        { key: 'act', label: '', nosort: true, render: x => x.status === 'posted' && can(ctx, 'veg', 'vegapprove') && mayReverse(ctx, x) ? <button className="btn sm" onClick={() => reverse(x)}>{L('Reverse', 'திருப்பு')}</button> : null }]} /></div>}
    </>
  );
}
