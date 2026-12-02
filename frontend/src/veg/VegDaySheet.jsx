import React, { useEffect, useMemo, useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import SearchSelect from '../components/SearchSelect.jsx';
import { useLoad, FinHead, ErrorBox, Loading } from '../finance/ui.jsx';
import { inr, dateText } from '../finance/fin.js';
import { kg, toMilli, toPaise, lineAmount, partyLabel, rupeeField, qtyField, fixPreview, VEG_REPORTS } from './veg.js';
import { can, ItemPicker, askReason, enterNext, usePrintPage } from './parts.jsx';

// Vegetables: the day's sales sheet, as the market works it. Sales entry (one line per sale, with the farmer's name; no load first) → Patti rate fixing (the
// average rate of each farmer's vegetable for the day, Patti weight / rate 1 and 2, each farmer's Patti) → Credit bill (one bill per customer for the day).

const BLANK = { customerId: '', itemId: '', qty: '', rate: '', vendorId: '', mode: 'credit', boxes: '' };
const SELL = ['veg', 'vegsell'], BUY = ['veg', 'vegpurchase'];
const DayPicker = ({ L, value, onChange, max, label }) => <label className="field" style={{ maxWidth: 200 }}>{label || L('Date', 'தேதி')}<input type="date" value={value} max={max} onChange={e => e.target.value && onChange(e.target.value)} /></label>;

// ---------------- Sales entry

export function DaySalesEntry({ ctx }) {
  const { L } = ctx, t = ctx.data.today;
  const [date, setDate] = useSticky('sales-date', t, new URLSearchParams(window.location.search).get('date') || undefined), [f, setF] = useState(BLANK), [edit, setEdit] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [tray, setTray] = useState(null);
  const items = useLoad(() => api('/veg/items'), []), custs = useLoad(() => api('/veg/parties?kind=customer'), []), farmers = useLoad(() => api('/veg/parties?kind=supplier'), []);
  const day = useLoad(() => api('/veg/day-sales?date=' + date), [date]);
  const mayEdit = can(ctx, ...SELL);
  const opts = list => (list ? list.parties.filter(p => p.active !== false).map(p => ({ value: p.id, label: partyLabel(p) })) : []);
  const cOpts = useMemo(() => opts(custs.data), [custs.data]), fOpts = useMemo(() => opts(farmers.data), [farmers.data]);
  if (!items.data || !custs.data || !farmers.data) return <Loading />;
  const amount = toMilli(f.qty) && toPaise(f.rate) ? lineAmount(toMilli(f.qty), toPaise(f.rate)) : 0;
  const save = async e => {
    e && e.preventDefault(); setErr('');
    if (!f.customerId && f.mode !== 'cash') { setErr(L('Choose the vyapari: a credit bill needs the customer (leave it blank only for a cash bill)', 'கடன் பில்லுக்கு வியாபாரி கட்டாயம் (ரொக்கத்திற்கு மட்டும் காலி)')); return; }
    if (!f.itemId) { setErr(L('Choose the vegetable', 'காய்கறியைத் தேர்வு செய்யவும்')); return; }
    if (!toMilli(f.qty) || !toPaise(f.rate)) { setErr(L('Enter the weight and the rate', 'எடை, விலை')); return; }
    if (!f.vendorId) { setErr(L('Choose the farmer', 'விவசாயியைத் தேர்வு செய்யவும்')); return; }
    setBusy(true);
    try {
      if (edit) await api('/veg/day-sales/' + edit.id, 'PUT', { ...f, reason: 'Edited in Sales entry' });
      else await api('/veg/day-sales', 'POST', { ...f, date });
      ctx.toast(edit ? L(`Line ${edit.lineNo} changed`, `வரி ${edit.lineNo} மாற்றப்பட்டது`) : L('Line added', 'வரி சேர்க்கப்பட்டது'));
      // The same farmer's lot goes on to the next customer: the farmer, vegetable, rate and type stay; the customer, kg and boxes are entered again.
      setF(x => (edit ? BLANK : { ...BLANK, vendorId: x.vendorId, itemId: x.itemId, rate: x.rate, mode: x.mode })); setEdit(null); day.reload();
      setTimeout(() => { const el = document.querySelector('.vday-entry input'); if (el) el.focus(); }, 30);
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const startEdit = r => { setEdit(r); setF({ customerId: r.customerId, itemId: r.itemId, qty: qtyField(r.qtyMilli), rate: rupeeField(r.ratePaise), vendorId: r.vendorId, mode: r.mode, boxes: r.boxes ? String(r.boxes) : '' }); window.scrollTo(0, 0); };
  const del = r => askReason(ctx, { title: L(`Delete line ${r.lineNo}`, `வரி ${r.lineNo} நீக்கு`), confirmLabel: L('Delete', 'நீக்கு'),
    onConfirm: async reason => { await api(`/veg/day-sales/${r.id}/delete`, 'POST', { reason }); ctx.toast(L('Line deleted', 'வரி நீக்கப்பட்டது')); day.reload(); } });
  const T = day.data && day.data.totals;
  const lot = day.data && f.vendorId && f.itemId ? (day.data.farmers || []).find(x => x.vendorId === f.vendorId && x.itemId === f.itemId) : null;
  const trayForm = tray;
  const saveTray = async () => {
    setErr('');
    if (!trayForm.vendorId || !(Number(trayForm.qty) > 0)) { setErr(L('Choose the farmer and enter the trays', 'விவசாயி, தட்டுகள்')); return; }
    try { await api('/veg/trays', 'POST', { type: trayForm.type, partyId: trayForm.vendorId, qty: trayForm.qty, date, note: trayForm.note }); ctx.toast(trayForm.type === 'from_vendor' ? L('Trays received noted', 'தட்டுகள் வரவு') : L('Trays given back noted', 'தட்டுகள் திருப்பியது')); setTray(null); day.reload(); }
    catch (x) { setErr(x.message); }
  };
  return (
    <>
      <FinHead title={L('Sales entry', 'விற்பனை பதிவு')} sub={L('One line per sale: vyapari, vegetable, weight, rate, farmer, credit or cash, boxes. No load needs to be received first. Bills are made once for the day in Credit bill; the farmers\' Pattis in Patti rate fixing.', 'ஒவ்வொரு விற்பனைக்கும் ஒரு வரி.')}>
        <Link className="btn" to={'/veg/rate-fixing?date=' + date}>{L('Patti rate fixing', 'பட்டி விலை நிர்ணயம்')}</Link>
        <Link className="btn" to={'/veg/credit-bill?date=' + date}>{L('Credit bill', 'கடன் பில்')}</Link>
      </FinHead>
      <div className="fbar"><DayPicker L={L} value={date} max={t} onChange={d => { setDate(d); setEdit(null); setF(BLANK); }} /></div>
      {mayEdit && <form className="panel vday-entry" onSubmit={save} onKeyDown={enterNext}>
        <div className="head"><h2>{edit ? L(`Change line ${edit.lineNo}`, `வரி ${edit.lineNo} மாற்று`) : L('New line', 'புதிய வரி')}</h2>
          {edit && <button type="button" className="btn sm" onClick={() => { setEdit(null); setF(BLANK); }}>{L('Cancel change', 'மாற்றம் ரத்து')}</button>}
          {!edit && (f.vendorId || f.itemId) && <button type="button" className="btn sm" onClick={() => setF(BLANK)}>{L('New lot', 'புதிய சரக்கு')}</button>}</div>
        <div className="grid g4">
          <div className="field" style={{ gridColumn: 'span 2' }}>{L(f.mode === 'cash' ? 'Vyapari (blank = cash bill)' : 'Vyapari (customer, required for credit)', f.mode === 'cash' ? 'வியாபாரி (காலி = ரொக்க பில்)' : 'வியாபாரி (கடனுக்கு கட்டாயம்)')}<SearchSelect L={L} value={f.customerId} options={cOpts} onChange={v => setF(x => ({ ...x, customerId: v }))} ariaLabel="Vyapari" placeholder={L('Shop no. or name…', 'கடை எண் / பெயர்…')} /></div>
          <div style={{ gridColumn: 'span 2' }}><ItemPicker ctx={ctx} items={items.data.items} value={f.itemId} onChange={v => setF(x => ({ ...x, itemId: v }))} label={L('Vegetable (code or name)', 'காய்கறி (குறியீடு / பெயர்)')} ariaLabel="Vegetable" /></div>
          <label className="field">{L('Weight (kg)', 'எடை')}<input className="big" inputMode="decimal" aria-label="Weight" value={f.qty} onChange={e => setF(x => ({ ...x, qty: e.target.value }))} /></label>
          <label className="field">{L('Rate ₹/kg', 'விலை')}<input className="big" inputMode="decimal" aria-label="Rate" value={f.rate} onChange={e => setF(x => ({ ...x, rate: e.target.value }))} /></label>
          <div className="field" style={{ gridColumn: 'span 2' }}>{L('Farmer', 'விவசாயி பெயர்')}<SearchSelect L={L} value={f.vendorId} options={fOpts} onChange={v => setF(x => ({ ...x, vendorId: v }))} ariaLabel="Farmer" placeholder={L('Code or name…', 'குறியீடு / பெயர்…')} /></div>
          <label className="field">{L('Type', 'வகை')}<select aria-label="Type" value={f.mode} onChange={e => setF(x => ({ ...x, mode: e.target.value }))}><option value="credit">{L('1 · Credit', '1 · கடன்')}</option><option value="cash">{L('2 · Cash', '2 · ரொக்கம்')}</option></select></label>
          <label className="field">{L('Boxes', 'பெட்டி')}<input inputMode="numeric" aria-label="Boxes" value={f.boxes} onChange={e => setF(x => ({ ...x, boxes: e.target.value }))} /></label>
          <div className="field">{L('Amount', 'தொகை')}<b className="num" style={{ fontSize: 20 }}>{amount ? inr(amount) : '–'}</b></div>
          <div className="field" style={{ justifyContent: 'end' }}><button className="btn pri big" disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : edit ? L('Save change', 'மாற்றத்தைச் சேமி') : L('Add line', 'வரி சேர்')}</button></div>
        </div>
        {lot && !edit && <p className="note" style={{ margin: '8px 0 0' }}>{L(`This lot so far today: ${kg(lot.qtyMilli)} to ${lot.customers} customer(s) · ${inr(lot.amountPaise)} · ${lot.boxes} boxes. Add the next customer: the farmer, vegetable and rate stay.`, `இந்த சரக்கு இன்று: ${kg(lot.qtyMilli)} · ${lot.customers} வாடிக்கையாளர்`)}</p>}
        {err && <div className="alert" role="alert">{err}</div>}
      </form>}
      <ErrorBox error={day.error} retry={day.reload} />
      {!day.data ? <Loading /> : <div className="panel"><div className="scroll"><table className="vbill">
        <thead><tr><th>{L('Line', 'வரி')}</th><th className="l">{L('Vyapari', 'வியாபாரி')}</th><th className="l">{L('Vegetable', 'காய்கறி')}</th><th>{L('Weight', 'எடை')}</th><th>{L('Rate', 'விலை')}</th>
          <th className="l">{L('Farmer', 'விவசாயி')}</th><th>{L('Type', 'வகை')}</th><th>{L('Amount', 'தொகை')}</th><th>{L('Boxes', 'பெட்டி')}</th><th className="l">{L('Bill · Patti', 'பில் · பட்டி')}</th><th /></tr></thead>
        <tbody>{day.data.rows.map(r => <tr key={r.id} style={edit && edit.id === r.id ? { background: 'var(--gold-soft)' } : undefined}>
          <td>{r.lineNo}</td><td className="l">{r.customer}</td><td className="l">{r.itemName}</td><td className="num">{kg(r.qtyMilli)}</td><td className="num">{inr(r.ratePaise)}</td>
          <td className="l">{r.farmer}</td><td>{r.mode === 'cash' ? L('2 Cash', '2 ரொக்கம்') : L('1 Credit', '1 கடன்')}</td><td className="num">{inr(r.amountPaise)}</td><td className="num">{r.boxes || ''}</td>
          <td className="l">{r.invoiceNo ? <Link to={'/veg/invoices/' + r.invoiceId}>{r.invoiceNo}</Link> : ''}{r.invoiceNo && r.pattiNo ? ' · ' : ''}{r.pattiNo ? <Link to={'/veg/pattis/' + r.pattiId}>{r.pattiNo}</Link> : ''}</td>
          <td className="r">{mayEdit && !r.invoiceId && !r.pattiId && <div className="acts" style={{ flexWrap: 'nowrap' }}><button className="btn sm" onClick={() => startEdit(r)}>{L('Edit', 'திருத்து')}</button>
            <button className="btn sm ghost" style={{ color: 'var(--bad, #b42318)' }} onClick={() => del(r)}>{L('Delete', 'நீக்கு')}</button></div>}</td></tr>)}
          {!day.data.rows.length && <tr><td colSpan="11" className="l"><span className="sub">{L('No sales entered for this day.', 'இந்த நாளில் விற்பனை இல்லை.')}</span></td></tr>}</tbody>
        {T.lines > 0 && <tfoot><tr><th colSpan="3" className="l">{L('Total', 'மொத்தம்')} ({T.lines})</th><th className="num">{kg(T.qtyMilli)}</th><th /><th /><th className="l">{L('credit', 'கடன்')} {inr(T.creditPaise)} · {L('cash', 'ரொக்கம்')} {inr(T.cashPaise)}</th>
          <th className="num">{inr(T.amountPaise)}</th><th className="num">{T.boxes}</th><th colSpan="2" /></tr></tfoot>}
      </table></div></div>}
      {day.data && day.data.rows.length > 0 && <div className="grid g2">
        <div className="panel"><h2>{L('By farmer (total kg)', 'விவசாயி வாரியாக (மொத்த கிலோ)')}</h2><div className="scroll"><table className="vbill">
          <thead><tr><th className="l">{L('Farmer', 'விவசாயி')}</th><th className="l">{L('Vegetable', 'காய்கறி')}</th><th>{L('Total kg', 'மொத்த கிலோ')}</th><th>{L('Value', 'மதிப்பு')}</th><th>{L('Boxes', 'பெட்டி')}</th><th>{L('Buyers', 'வாங்குபவர்')}</th></tr></thead>
          <tbody>{day.data.farmers.map(x => <tr key={x.vendorId + x.itemId}><td className="l">{x.farmerCode ? x.farmerCode + ' · ' : ''}{x.farmer}</td><td className="l">{x.itemName}</td><td className="num">{kg(x.qtyMilli)}</td><td className="num">{inr(x.amountPaise)}</td><td className="num">{x.boxes || ''}</td><td className="num">{x.customers}</td></tr>)}</tbody>
          <tfoot><tr><th colSpan="2" className="l">{L('Total', 'மொத்தம்')}</th><th className="num">{kg(T.qtyMilli)}</th><th className="num">{inr(T.amountPaise)}</th><th className="num">{T.boxes || ''}</th><th /></tr></tfoot></table></div></div>
        <div className="panel"><h2>{L('By customer (billable)', 'வாடிக்கையாளர் வாரியாக (பில் தொகை)')}</h2><div className="scroll"><table className="vbill">
          <thead><tr><th className="l">{L('Customer', 'வாடிக்கையாளர்')}</th><th>{L('Kg', 'கிலோ')}</th><th>{L('Credit', 'கடன்')}</th><th>{L('Cash', 'ரொக்கம்')}</th><th>{L('Billable', 'பில் தொகை')}</th><th>{L('Boxes', 'பெட்டி')}</th></tr></thead>
          <tbody>{day.data.customers.map(x => <tr key={x.customerId}><td className="l">{x.customer}</td><td className="num">{kg(x.qtyMilli)}</td><td className="num">{x.creditPaise ? inr(x.creditPaise) : ''}</td><td className="num">{x.cashPaise ? inr(x.cashPaise) : ''}</td><td className="num"><b>{inr(x.amountPaise)}</b></td><td className="num">{x.boxes || ''}</td></tr>)}</tbody>
          <tfoot><tr><th className="l">{L('Total', 'மொத்தம்')}</th><th className="num">{kg(T.qtyMilli)}</th><th className="num">{inr(T.creditPaise)}</th><th className="num">{inr(T.cashPaise)}</th><th className="num">{inr(T.amountPaise)}</th><th className="num">{T.boxes || ''}</th></tr></tfoot></table></div></div>
      </div>}
      {day.data && <div className="panel"><div className="head"><h2>{L("Farmers' trays", 'விவசாயி தட்டுகள்')}</h2>
        {can(ctx, 'veg', 'vegpurchase', 'vegsell') && <div className="acts"><button className="btn" onClick={() => setTray({ type: 'from_vendor', vendorId: f.vendorId || '', qty: '', note: '' })}>{L('+ Trays received', '+ தட்டுகள் வரவு')}</button>
          <button className="btn" onClick={() => setTray({ type: 'to_vendor', vendorId: f.vendorId || '', qty: '', note: '' })}>{L('+ Trays given back', '+ தட்டுகள் திருப்பியது')}</button></div>}</div>
        {trayForm && <div className="box" style={{ display: 'grid', gap: 8, maxWidth: 520, margin: '8px 0' }}>
          <b>{trayForm.type === 'from_vendor' ? L('Trays received from the farmer today', 'இன்று விவசாயியிடம் வந்த தட்டுகள்') : L('Trays given back to the farmer today', 'இன்று விவசாயிக்கு கொடுத்த தட்டுகள்')}</b>
          <div className="field">{L('Farmer', 'விவசாயி')}<SearchSelect L={L} value={trayForm.vendorId} options={fOpts} onChange={v => setTray(x => ({ ...x, vendorId: v }))} ariaLabel="Tray farmer" placeholder={L('Code or name…', 'குறியீடு / பெயர்…')} /></div>
          <label className="field">{L('Trays', 'தட்டுகள்')}<input inputMode="numeric" aria-label="Tray count" value={trayForm.qty} onChange={e => setTray(x => ({ ...x, qty: e.target.value }))} /></label>
          <label className="field">{L('Note', 'குறிப்பு')}<input value={trayForm.note} maxLength="200" onChange={e => setTray(x => ({ ...x, note: e.target.value }))} /></label>
          <div className="acts"><button className="btn pri" onClick={saveTray}>{L('Save', 'சேமி')}</button><button className="btn" onClick={() => setTray(null)}>{L('Cancel', 'ரத்து')}</button></div></div>}
        {!day.data.farmerTrays.length ? <p className="sub">{L('No farmer trays for this day.', 'இந்த நாளில் விவசாயி தட்டுகள் இல்லை.')}</p> : <div className="scroll"><table className="vbill">
          <thead><tr><th className="l">{L('Farmer', 'விவசாயி')}</th><th>{L('With us before', 'முன் இருப்பு')}</th><th>{L('Received today', 'இன்று வந்தது')}</th><th>{L('Given back today', 'இன்று கொடுத்தது')}</th><th>{L('With us now', 'இப்போது இருப்பு')}</th></tr></thead>
          <tbody>{day.data.farmerTrays.map(x => <tr key={x.vendorId}><td className="l">{x.farmerCode ? x.farmerCode + ' · ' : ''}{x.farmer}</td><td className="num">{x.before}</td><td className="num pos">{x.received || ''}</td><td className="num">{x.given || ''}</td>
            <td className={'num' + (x.after < 0 ? ' neg' : '')}><b>{x.after}</b></td></tr>)}</tbody></table></div>}
        <p className="note">{L("'With us' is the farmer's trays we hold: received from them less given back (Trays ledger).", "நம்மிடம் உள்ள விவசாயி தட்டுகள்.")}</p>
      </div>}
    </>
  );
}

// ---------------- Patti rate fixing

// A fixed row's Patti value with the weight and rate typed (blank: as saved).
const fxValue = (r, e) => {
  const v = (s, d, f) => (s !== undefined && String(s).trim() !== '' ? f(s) : d), amt = (q, p) => (q > 0 && p >= 0 ? Math.floor((q * p + 500) / 1000) : 0);
  return amt(v(e.qty1, r.qty1Milli, toMilli), v(e.rate1, r.rate1Paise, toPaise)) + amt(v(e.qty2, r.qty2Milli, toMilli), v(e.rate2, r.rate2Paise, toPaise));
};
// Patti rate fixing → the owner's link: made for the sale date, sent by WhatsApp; the owner enters the rates on the phone (pages/OwnerRates.jsx) and submits.
// Submitted rates fill the sheet's Patti weight and rate boxes (each row once per load of the sheet); the Pattis are then made here as always.
// The link's secret is shown only when it is made (the server keeps its hash): to send it again, regenerate (the rates typed so far carry over).
function OwnerLink({ ctx, saleDate, data, onFill, current = () => [] }) {
  const { L } = ctx, [link, setLink] = useState(null), [url, setUrl] = useState(''), [hours, setHours] = useState('24'), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [open, setOpen] = useState(false);
  const get = () => api('/veg/rate-fixing/link?date=' + saleDate).then(r => setLink(r.link)).catch(e => setErr(e.message));
  useEffect(() => { setLink(null); setUrl(''); setErr(''); get(); }, [saleDate]);   // eslint-disable-line react-hooks/exhaustive-deps
  // While the link is open, look every 30 seconds for the owner's submission.
  useEffect(() => { if (!link || link.status !== 'active' || link.expired) return undefined; const t = setInterval(get, 30000); return () => clearInterval(t); }, [link && link.id, link && link.status]);   // eslint-disable-line react-hooks/exhaustive-deps
  // The owner's submitted figures fill the sheet (weight, rate or both: the office fills the rest and can change them). Again after the sheet reloads;
  // after the sheet's own reset of its boxes, hence the timeout. The owner has no draft: only Submit sends.
  useEffect(() => { if (link && link.status === 'submitted' && link.rates.length) { const t = setTimeout(() => onFill(link.rates), 0); setOpen(true); return () => clearTimeout(t); } return undefined; }, [link && link.id, link && link.submittedAt, data]);   // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (path, body) => { setBusy(true); setErr(''); try { const r = await api(path, 'POST', body); setLink(r.link); if (r.token) setUrl(`${window.location.origin}/owner/rates/${r.token}`); return r; } catch (e) { setErr(e.message); return null; } finally { setBusy(false); } };
  const make = async () => { if (link && ['active', 'submitted'].includes(link.status) && !window.confirm(L('Make a new link? The link sent before stops working (the rates typed so far carry over).', 'புதிய இணைப்பு? பழையது வேலை செய்யாது.'))) return; await act('/veg/rate-fixing/link', { date: saleDate, hours }); setOpen(true); };
  // Send again to owner (after the owner submitted and the office changed some figures): a fresh link starting from the figures now on the sheet, the one before stops.
  const [resent, setResent] = useState(false);
  const resend = async () => {
    if (!window.confirm(L('Send the sheet again to the owner? A new link is made with the figures now on the sheet (your changes included); the link sent before stops working.', 'மீண்டும் உரிமையாளருக்கு அனுப்பவா? தற்போதைய எண்களுடன் புதிய இணைப்பு.'))) return;
    const r = await act('/veg/rate-fixing/link', { date: saleDate, hours, rates: current() });
    if (r) { setResent(true); ctx.toast(L('New link made: send it to the owner', 'புதிய இணைப்பு: உரிமையாளருக்கு அனுப்பவும்')); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(url); ctx.toast(L('Link copied', 'நகலெடுக்கப்பட்டது')); } catch (e) { window.prompt(L('Copy the link', 'இணைப்பை நகலெடுக்கவும்'), url); } };
  const wa = `https://wa.me/?text=${encodeURIComponent(resent ? `Patti rates for ${dateText(saleDate)} were updated by the office: please check, fill the rest and submit again here ${url}` : `Patti rates for ${dateText(saleDate)}: please enter and submit the rates here ${url}`)}`;
  const when = x => (x ? new Date(x).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
  const st = !link ? '' : link.status === 'revoked' ? L('Revoked', 'ரத்து') : link.status === 'submitted' ? L('Submitted by the owner', 'உரிமையாளர் சமர்ப்பித்தார்') : link.expired ? L('Run out', 'காலாவதி') : L('Open: waiting for the owner', 'திறந்துள்ளது');
  const tone = !link ? '' : link.status === 'submitted' ? ' good' : link.status === 'active' && !link.expired ? ' gold' : '';
  return <div className="panel no-print" style={{ padding: 12 }}>
    <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      <b style={{ flex: 1, minWidth: 160 }}>{L('Owner link', 'உரிமையாளர் இணைப்பு')}{link && <span className={'chip' + tone} style={{ marginLeft: 8 }}>{st}</span>}</b>
      <label className="sub" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>{L('Lasts', 'காலம்')}<select value={hours} onChange={e => setHours(e.target.value)}>{['6', '12', '24', '48', '72'].map(h => <option key={h} value={h}>{h} {L('hours', 'மணி')}</option>)}</select></label>
      <button className="btn pri" disabled={busy} onClick={make}>{link && link.status !== 'revoked' ? L('Regenerate Owner Link', 'புதிய இணைப்பு') : L('Generate Owner Link', 'உரிமையாளர் இணைப்பு உருவாக்கு')}</button>
      {link && link.status === 'submitted' && <button className="btn" disabled={busy} onClick={resend} title={L('After you changed some figures: a new link for the owner with the sheet as it is now', 'மாற்றிய பின் உரிமையாளருக்கு மீண்டும்')}>{L('Send again to owner', 'மீண்டும் அனுப்பு')}</button>}
      {link && <button className="btn sm ghost" onClick={() => setOpen(!open)}>{open ? L('Hide', 'மறை') : L('Details', 'விவரம்')}</button>}
    </div>
    {err && <div className="alert" role="alert" style={{ marginTop: 8 }}>{err}</div>}
    {url && link && link.status === 'active' && <div style={{ marginTop: 10 }}>
      <input readOnly value={url} onFocus={e => e.target.select()} style={{ width: '100%' }} aria-label={L('Owner link', 'இணைப்பு')} />
      <div className="row" style={{ gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
        <button className="btn" onClick={copy}>{L('Copy Link', 'நகலெடு')}</button>
        <a className="btn" href={wa} target="_blank" rel="noopener noreferrer">{L('Share on WhatsApp', 'வாட்ஸ்அப்பில் பகிர்')}</a>
      </div>
      <p className="sub" style={{ margin: '6px 0 0' }}>{L('This link is shown only now. To send it again later, regenerate it (the rates typed so far carry over).', 'இந்த இணைப்பு இப்போது மட்டும் காட்டப்படும்.')}</p>
    </div>}
    {open && link && <div className="sub" style={{ marginTop: 10, display: 'grid', gap: 4 }}>
      <span>{L('Made', 'உருவாக்கியது')} {when(link.createdAt)} {L('by', '')} {link.createdBy} · {L('open until', 'வரை')} {when(link.expiresAt)}</span>
      {link.savedAt && <span>{L('Owner\'s draft saved', 'வரைவு')} {when(link.savedAt)}</span>}
      {link.submittedAt && <span>{L('Submitted', 'சமர்ப்பித்தது')} {when(link.submittedAt)} · {link.rates.length} {L('row(s): filled in the sheet below. Edit them as needed and press Make Pattis.', 'வரிகள் கீழே நிரப்பப்பட்டன.')}</span>}
      {link.status === 'revoked' && <span>{L('Revoked', 'ரத்து')} {when(link.revokedAt)} {link.revokedBy}</span>}
      {link.reopenedAt && <span>{L('Reopened', 'மீண்டும் திறந்தது')} {when(link.reopenedAt)} {link.reopenedBy}</span>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {link.rates.length > 0 && <button className="btn sm" onClick={() => { onFill(link.rates); ctx.toast(L('The owner\'s rates are filled in', 'நிரப்பப்பட்டது')); }}>{L('Fill in the owner\'s rates', 'உரிமையாளர் ரேட் நிரப்பு')}</button>}
        {link.status === 'submitted' && <button className="btn sm" disabled={busy} onClick={() => window.confirm(L('Reopen the link so the owner can change the rates?', 'மீண்டும் திறக்கவா?')) && act(`/veg/rate-fixing/link/${link.id}/reopen`, { hours })}>{L('Reopen for changes', 'மீண்டும் திற')}</button>}
        {['active', 'submitted'].includes(link.status) && <button className="btn sm danger" disabled={busy} onClick={() => window.confirm(L('Revoke the link? It stops working at once.', 'இணைப்பை ரத்து செய்யவா?')) && act(`/veg/rate-fixing/link/${link.id}/revoke`).then(() => setUrl(''))}>{L('Revoke', 'ரத்து')}</button>}
      </div>
    </div>}
  </div>;
}

// Under a Patti rate fixing row, while its Patti weight or rate is typed: every arrival of that farmer and vegetable on the sale date, and the Sales entry / Retail
// bill lines of it, each with its buyer, kg, price, amount and bill, so the weight and price can be set from what was really sold.
function RowDetail({ L, date, r, onClose, onTotal }) {
  const { data, error } = useLoad(() => api(`/veg/rate-fixing/detail?date=${date}&vendorId=${r.vendorId}&itemId=${r.itemId}${r.mudakku ? '&mud=1' : ''}`), [date, r.vendorId, r.itemId, r.mudakku]);
  useEffect(() => { if (data && onTotal) onTotal(data.totals.kgMilli || 0); }, [data]);   // what came in that day: the most the Super Admin may put on the Patti
  if (error) return <div className="alert" role="alert">{error.message || String(error)}</div>;
  if (!data) return <p className="sub">{L('Loading the arrivals and sales…', 'வரவுகள் ஏற்றுகிறது…')}</p>;
  const T = data.totals, KIND = { arrival: L('Arrival', 'வரவு'), sale: L('Sales entry', 'விற்பனை பதிவு'), 'retail-box': L('Retail (by box)', 'சில்லறை (பெட்டி)') };
  return (
    <div style={{ background: 'var(--gold-soft, #fdf1d6)', borderRadius: 8, padding: '8px 10px' }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <b>{L(`${r.farmer} · ${r.itemName}${r.mudakku ? ' (Mudakku)' : ''} · ${dateText(date)}: every arrival and sale`, `${r.farmer} · ${r.itemName} · ${dateText(date)}: அனைத்து வரவுகளும் விற்பனைகளும்`)}</b>
        <button type="button" className="btn sm" onClick={onClose}>{L('Close', 'மூடு')}</button>
      </div>
      {!data.rows.length ? <p className="sub">{L('No arrival or sale of it entered on this date (it may be from a load: see the load stock line).', 'இந்த தேதியில் வரவு / விற்பனை இல்லை.')}</p> : <table className="vbill" style={{ marginTop: 6 }}>
        <thead><tr><th className="l">{L('From', 'எங்கிருந்து')}</th><th className="l">{L('No. · time', 'எண் · நேரம்')}</th><th className="l">{L('Buyer', 'வாங்கியவர்')}</th><th>{L('Kg', 'கிலோ')}</th><th>{L('Rejected', 'நிராகரிப்பு')}</th><th>{L('Boxes / bags', 'பெட்டி / பை')}</th><th>{L('Price', 'விலை')}</th><th>{L('Amount', 'தொகை')}</th><th className="l">{L('Bill', 'பில்')}</th></tr></thead>
        <tbody>{data.rows.map((x, i) => <tr key={i}><td className="l">{KIND[x.kind] || x.kind}</td><td className="l">{x.ref}{x.time ? ' · ' + x.time : ''}{x.soldOn && x.soldOn !== date ? ` · ${L('sold', 'விற்றது')} ${dateText(x.soldOn)}` : ''}</td>
          <td className="l">{x.buyer}{x.shopNo ? ` (${x.shopNo})` : ''}</td><td className="num">{x.byBox ? '' : kg(x.kgMilli)}</td><td className="num">{x.rejectedMilli ? kg(x.rejectedMilli) : ''}</td>
          <td className="num">{[x.boxes ? `${x.boxes} ${L('box', 'பெட்டி')}` : '', x.bags ? `${x.bags} ${L('bag', 'பை')}` : ''].filter(Boolean).join(' · ')}</td><td className="num">{inr(x.ratePaise)}{x.byBox ? <small className="sub">/{L('box', 'பெட்டி')}</small> : null}</td>
          <td className="num"><b>{inr(x.amountPaise)}</b></td><td className="l">{x.invoiceNo || <span className="sub">{x.billStatus === 'not_billed' ? L('not billed', 'பில் இல்லை') : '—'}</span>}</td></tr>)}</tbody>
        <tfoot><tr><th colSpan="3" className="l">{L(`Total · ${data.rows.length} entries`, `மொத்தம் · ${data.rows.length}`)}</th><th className="num">{kg(T.kgMilli)}</th><th className="num">{T.rejectedMilli ? kg(T.rejectedMilli) : ''}</th><th className="num">{[T.boxes ? `${T.boxes} ${L('box', 'பெட்டி')}` : '', T.bags ? `${T.bags} ${L('bag', 'பை')}` : ''].filter(Boolean).join(' · ')}</th>
          <th className="num">{L('avg', 'சராசரி')} {inr(T.avgRatePaise)}</th><th className="num">{inr(T.amountPaise)}</th><th /></tr></tfoot>
      </table>}
    </div>
  );
}

export function RateFixing({ ctx }) {
  const { L } = ctx, t = ctx.data.today, q = new URLSearchParams(window.location.search);
  const [came, setCame] = useState({});   // each row's kg that came in that day (from its arrivals panel, once opened)
  const [peek, setPeek] = useState('');   // the row whose Patti weight / rate box is in use: its arrivals and sales of the day are listed under it
  const [saleDate, setSaleDate] = useSticky('fix-date', t, q.get('date')), [pattiDate, setPattiDate] = useState(saleDate), [pct, setPct] = useState(''), [ed, setEd] = useState({}), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [made, setMade] = useState(null);
  const { data, error, reload } = useLoad(() => api('/veg/rate-fixing?date=' + saleDate), [saleDate]);
  usePrintPage('A4 landscape', '8mm');   // the sheet prints the list as on screen (all its columns): A4 landscape, 8 mm all round, whatever the print window was last set to
  // Each unsold line's Patti weight starts filled from its closing stock weighed on Load stock and the loose kg left in opened bags (auto: so a weight alone
  // does not count as typed).
  useEffect(() => { if (data) { setPct(String(data.commissionPct)); setEd(Object.fromEntries((data.left || []).filter(x => (x.weighedMilli || 0) + (x.looseLeftMilli || 0) > 0).map(x => { const w = qtyField((x.weighedMilli || 0) + (x.looseLeftMilli || 0)); return [`lf:${x.key}`, { qty1: w, auto: w }]; }),
    // the weights and rates saved before (Save rates) are in the boxes again
    ...(data.saved || []).map(x => { const [p1, p2] = x.pairs || []; return [x.key, { ...(p1 ? { qty1: qtyField(p1.qtyMilli), rate1: rupeeField(p1.ratePaise), ...(p1.boxes ? { boxes1: String(p1.boxes) } : {}) } : {}), ...(p2 ? { qty2: qtyField(p2.qtyMilli), rate2: rupeeField(p2.ratePaise), ...(p2.boxes ? { boxes2: String(p2.boxes) } : {}) } : {}) }]; }))); } }, [data]);
  if (!data) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  const set = (k, field, v) => setEd(x => ({ ...x, [k]: { ...(x[k] || {}), [field]: v } }));
  // The Patti amount typed (rate 1 left blank, no second pair): rate 1 is worked out from it, amount ÷ weight 1 (blank weight: the kg sold).
  const has = v => v !== undefined && String(v).trim() !== '';
  const eff = (e = {}, kgMilli = 0) => { const q = has(e.qty1) ? toMilli(e.qty1) : kgMilli, a = toPaise(e.amount);
    return has(e.amount) && !has(e.rate1) && !has(e.qty2) && !has(e.rate2) && q > 0 && a > 0 ? { ...e, rate1: (a * 10 / q).toFixed(2) } : e; };
  // Goods returned within two days of the bill (data.returned, one per farmer and vegetable): split off the sale. The sale keeps the rest (Patti weight 1: the kg
  // sold less the returned kg, at the average of the rest) and the returned kg is the row's second pair (Patti weight 2 and rate 2: the returned kg at the
  // billed rate unless the office adjusts it). All of it returned: the returned line is the only pair.
  const rtOf = r => (data.returned || []).find(x => x.key === r.key);
  const withRet = (r, e = {}) => {
    const rt = rtOf(r); if (!rt) return e;
    const n = { ...e }, net = r.qtyMilli - rt.kgMilli, billed = lineAmount(rt.kgMilli, rt.billedRatePaise);
    if (net > 0) {
      if (!has(n.qty1)) n.qty1 = qtyField(net);
      if (!has(n.rate1) && !has(n.amount)) n.rate1 = rupeeField(Math.max(0, Math.round((r.valuePaise - billed) * 1000 / net)));
      if (!has(n.qty2)) n.qty2 = qtyField(rt.kgMilli); if (!has(n.rate2)) n.rate2 = rupeeField(rt.billedRatePaise);
    } else {
      if (!has(n.qty1)) n.qty1 = has(n.qty2) ? n.qty2 : qtyField(rt.kgMilli); if (!has(n.rate1)) n.rate1 = has(n.rate2) ? n.rate2 : rupeeField(rt.billedRatePaise);
      delete n.qty2; delete n.rate2;
    }
    return n;
  };
  // A vegetable sold at two rates (30 boxes at ₹80, 20 boxes at ₹85): weight / rate 1 and 2 start as the kg sold at each rate (a box typed is kept;
  // an amount typed pays the whole row). More than two rates: the average, as before, with the rates shown under the vegetable.
  const twoRates = r => (!r.byBox && (r.rates || []).length === 2 ? r.rates : null);
  const withRates = (r, e = {}) => {
    const t = twoRates(r); if (!t || has(e.amount)) return e;
    if (e.own && !has(e.qty2) && !has(e.rate2)) return e;   // the owner's weight / rate (from the link) are for the whole row
    // A weight 1 typed (or the owner's, for the whole row) with nothing in pair 2: the weights are as typed, pair 2 is not filled in (no kg paid twice).
    const second = !has(e.qty1) || has(e.qty2) || has(e.rate2);
    return { ...e, qty1: has(e.qty1) ? e.qty1 : qtyField(t[0].qtyMilli), rate1: has(e.rate1) ? e.rate1 : rupeeField(t[0].ratePaise),
      ...(second ? { qty2: has(e.qty2) ? e.qty2 : qtyField(t[1].qtyMilli), rate2: has(e.rate2) ? e.rate2 : rupeeField(t[1].ratePaise) } : {}),
      // each rate's boxes, for its own Patti line (30 box @ ₹80, 20 box @ ₹85), while the weights are the ones sold at each rate
      ...(second && !has(e.qty1) && !has(e.qty2) && t[0].boxes + t[1].boxes === (r.boxes || 0) ? { boxes1: String(t[0].boxes || 0), boxes2: String(t[1].boxes || 0) } : {}) };
  };
  const filled = (r, e) => (rtOf(r) ? withRet(r, e) : withRates(r, e));
  const edEff = Object.fromEntries(data.rows.map(r => [r.key, eff(filled(r, ed[r.key]), r.qtyMilli)]));
  const prev = fixPreview(data.rows, edEff, pct, data.deductions);
  // Each vegetable sold that day, all farmers together: total kg, value, average rate per kg and boxes.
  // The farmers' goods of the day still in stock (unsold arrival stock and load leftover), by farmer and vegetable: shown beside its sales, so its Patti weight and rate are fixed too.
  // Stock left is split like the sales: Good apart from Mudakku (the arrival line's quality, the load invoice line's grade); each shown on its own lot's row.
  // The farmers' stock of the day not sold yet: each its own row (boxes, bags, kg left), with the Patti weight and the rate or amount to pay it on the Patti.
  const lfKey = x => 'lf:' + x.key, lfVal = x => { const e = eff(ed[lfKey(x)], 0), q = toMilli(e.qty1), p0 = toPaise(e.rate1); return q > 0 && p0 > 0 ? lineAmount(q, p0) : 0; };
  const lfTyped = (data.left || []).filter(x => { const e = ed[lfKey(x)] || {}; return (has(e.qty1) && e.qty1 !== e.auto) || has(e.rate1) || has(e.amount); });
  const leftOf = r => (data.left || []).find(x => x.vendorId === r.vendorId && x.itemId === r.itemId && !!x.mudakku === !!r.mudakku), leftText = x => (x ? (x.boxes || x.bags   // boxes / bags left: only the count until their weight is put in the closing stock, then the count and that weight
    ? [x.boxes ? `${x.boxes} ${L('boxes', 'பெட்டி')}` : '', x.bags ? `${x.bags} ${L('bags', 'பை')}` : '', x.weighedMilli ? `${kg(x.weighedMilli)} ${L('closing stock', 'இருப்பு எடை')}` : '']
    : [x.kgMilli ? kg(x.kgMilli) : '']).filter(Boolean).join(' · ') : '');   // weighed: the boxes / bags left, weighed as closing stock
  const soldKeys = new Set([...data.rows, ...(data.fixed || [])].map(r => r.vendorId + '|' + r.itemId + (r.mudakku ? '|mud' : '')));
  const byVeg = (() => { const m = new Map(); for (const r of [...data.rows, ...(data.fixed || [])]) { const k = r.itemName + (r.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''); const x = m.get(k) || { name: k, qtyMilli: 0, valuePaise: 0, boxes: 0 }; x.qtyMilli += r.byBox ? 0 : r.qtyMilli || 0; x.valuePaise += r.valuePaise || 0; x.kgValue = (x.kgValue || 0) + (r.byBox ? 0 : r.valuePaise || 0); x.boxes += r.boxes || 0; m.set(k, x); }
    // the stock left of each vegetable (all farmers) on its line; a vegetable with stock but no sale gets a line of its own
    for (const lt of data.left || []) { const k = lt.itemName + (lt.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''), x = m.get(k) || { name: k, qtyMilli: 0, valuePaise: 0, boxes: 0 }; x.left = x.left || { boxes: 0, bags: 0, kgMilli: 0, weighedMilli: 0 }; for (const f of ['boxes', 'bags', 'kgMilli', 'weighedMilli']) x.left[f] += lt[f] || 0; m.set(k, x); }
    return [...m.values()].map(x => ({ ...x, avgPaise: x.qtyMilli ? Math.round((x.kgValue || 0) * 1000 / x.qtyMilli) : 0 })).sort((a, b) => a.name.localeCompare(b.name)); })();
  // An unsold line (boxes / bags left of a farmer's vegetable): its own row, right under that farmer's sale of the vegetable, with its own Patti weight and rate.
  const leftRow = x => <tr key={lfKey(x)} style={{ background: 'rgba(180,35,24,.05)' }}><td className="l" style={{ paddingLeft: 22, whiteSpace: 'nowrap' }}>↳ {x.farmerCode ? x.farmerCode + ' · ' : ''}{x.farmer}</td>
              <td className="l">{x.itemName}{x.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''} <span className="fbadge gold">{L('Unsold', 'விற்காதது')}</span>{x.loads.length ? <><br /><small className="sub">{x.loads.join(', ')}</small></> : null}{(x.arrivalNos || []).length ? <><br /><small className="sub">{L('in arrival', 'வரவு')} {x.arrivalNos.join(', ')}</small></> : null}</td>
              <td /><td /><td className="num">{x.avgRatePaise ? inr(x.avgRatePaise) : ''}</td><td className="num">{x.boxes || ''}</td><td className="num vfix-left"><b>{leftText(x)}</b></td>
              {can(ctx, ...BUY) ? <><td>{inp(lfKey(x), 'qty1', x.boxes || x.bags ? (x.weighedMilli ? qtyField(x.weighedMilli) : '') : qtyField(x.kgMilli || 0))}</td><td>{inp(lfKey(x), 'rate1', has((ed[lfKey(x)] || {}).amount) ? eff(ed[lfKey(x)], 0).rate1 || '' : '')}</td><td /><td />
                <td>{inp(lfKey(x), 'amount', '', 90)}</td><td className="num">{lfVal(x) ? inr(lfVal(x)) : ''}</td></> : <><td /><td /><td /><td /><td /><td /></>}</tr>;
  // A return within two days of the bill: its own line under the sale (the returned kg off the sale), its Patti weight and rate in the row's second pair.
  const returnedRow = (r, rt) => { const e = edEff[r.key] || {}, two = r.qtyMilli - rt.kgMilli > 0, q = toMilli(two ? e.qty2 : e.qty1), p0 = toPaise(two ? e.rate2 : e.rate1);
    return <tr key={'rt:' + r.key} style={{ background: 'rgba(200,138,0,.09)' }}><td className="l" style={{ paddingLeft: 22, whiteSpace: 'nowrap' }}>↳ {r.farmerCode ? r.farmerCode + ' · ' : ''}{r.farmer}</td>
      <td className="l">{r.itemName}{r.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''} <span className="fbadge gold">{L('Returned', 'திரும்பியது')}</span><br /><small className="sub">{rt.nos.join(', ')} · {rt.invoices.join(', ')}</small></td>
      <td className="num neg">− {kg(rt.kgMilli)}</td><td className="num neg">− {inr(rt.creditPaise)}</td><td className="num">{inr(rt.billedRatePaise)}</td><td className="num">{[rt.boxes ? rt.boxes + ' ' + L('box', 'பெட்டி') : '', rt.bags ? rt.bags + ' ' + L('bag', 'பை') : ''].filter(Boolean).join(' · ')}</td><td />
      {two ? <><td /><td /><td>{inp(r.key, 'qty2', qtyField(rt.kgMilli))}</td><td>{inp(r.key, 'rate2', rupeeField(rt.billedRatePaise))}</td></>
        : <><td colSpan="2" className="sub" style={{ fontSize: 12.5 }}>{L('all of it came back: enter its Patti weight and adjusted rate on the line above (weight 1, rate 1)', 'முழுவதும் திரும்பியது: மேலே எடை 1, ரேட் 1')}</td><td /><td /></>}
      <td /><td className="num">{q > 0 && p0 >= 0 ? inr(lineAmount(q, p0)) : ''}</td></tr>; };
  // A vegetable sold both by the box and loose: the box row first, then the loose kg, then the unsold line (under the loose kg row).
  const same = (r, w) => w.vendorId === r.vendorId && w.itemId === r.itemId && !!w.mudakku === !!r.mudakku;
  // A vegetable's rows: sold by the box, whole sold by weight, the loose kg (in that order); the unsold and load stock lines go under the last of them.
  const firstOfGroup = r => data.rows.find(w => same(r, w)) === r, lastOfGroup = r => [...data.rows].reverse().find(w => same(r, w)) === r;
  const kgRowToo = r => !lastOfGroup(r), boxRowToo = r => !firstOfGroup(r);
  // The day's load stock of the farmer's vegetable, under its rows: whole packs sold (and their kg), packs opened (their kg, loose kg sold), whole packs left
  // (the closing stock's kg) and the loose kg left.
  const lsOf = k => (data.loadStock || []).find(g => g.key === k);
  const pk = (b, g) => [b ? `${b} ${L('box', 'பெட்டி')}` : '', g ? `${g} ${L('bag', 'பை')}` : ''].filter(Boolean).join(' + ');
  const loadRow = g => <tr key={'ls:' + g.key} className="vfix-ls"><td /><td colSpan="12" style={{ fontSize: 13.5, paddingTop: 6, paddingBottom: 8 }}>
    <b>{L('Load stock', 'சரக்கு இருப்பு')} {g.loads.join(', ')}:</b>{' '}
    <span className="vls">1. {L('Sold whole', 'முழுதாக விற்றது')} <b>{pk(g.soldBoxes, g.soldBags) || '0'}</b>{g.soldBoxes + g.soldBags ? <> = <b>{kg(g.soldPackMilli)}</b>{g.estimated ? <small className="sub"> ({L('kg per pack, estimated', 'மதிப்பீடு')})</small> : null}</> : null}</span>
    <span className="vls">2. {L('Opened', 'திறந்தது')} <b>{pk(g.openedBoxes, g.openedBags) || '0'}</b>{g.looseMilli ? <> · {L('total', 'மொத்தம்')} <b>{kg(g.looseMilli)}</b> · {L('sold', 'விற்றது')} <b>{kg(g.soldLooseMilli)}</b></> : null}</span>
    <span className="vls">3. {L('Pending whole', 'மீதம் முழு')} <b>{pk(g.leftBoxes, g.leftBags) || '0'}</b>{g.leftBoxes + g.leftBags ? <> = <b>{kg(g.leftPackMilli)}</b> <small className="sub">({g.weighed ? L('closing stock weighed', 'இருப்பு எடை') : L('estimated: enter the closing stock on Load stock', 'மதிப்பீடு')})</small></> : null}</span>
    <span className="vls">4. {L('Opened, pending', 'திறந்தது மீதம்')} <b>{kg(g.looseLeftMilli)}</b></span></td></tr>;
  const leftAt = r => (kgRowToo(r) ? [] : (data.left || []).filter(x => x.key === r.vendorId + '|' + r.itemId + (r.mudakku ? '|mud' : '')));
  const confirm = async () => {
    setErr(''); setMade(null);
    if (data.rows.length && prev.errors.length) { setErr(prev.errors[0]); return; }
    const badLeft = lfTyped.find(x => { const e = eff(ed[lfKey(x)], 0); return !(toMilli(e.qty1) > 0) || !(toPaise(e.rate1) > 0); });
    if (badLeft) { setErr(L(`${badLeft.farmer} · ${badLeft.itemName} (unsold): enter the Patti weight and the rate or amount`, `${badLeft.itemName}: பட்டி எடை, ரேட் அல்லது தொகை உள்ளிடவும்`)); return; }
    const nF = new Set([...(data.rows.length ? prev.farmers : []), ...lfTyped.map(x => x.vendorId)]).size;
    if (!window.confirm(L(`Make the Patti of ${nF} farmer(s) for ${dateText(saleDate)}?`, `${nF} பட்டி செய்யவா?`))) return;
    setBusy(true);
    try {
      const r = await api('/veg/rate-fixing', 'POST', { saleDate, pattiDate, commissionPct: pct, rows: data.rows.map(x => { const { amount, ...e } = edEff[x.key] || {}; return { vendorId: x.vendorId, itemId: x.itemId, source: x.source, ...(x.mudakku ? { mudakku: true } : {}), ...(x.byBox ? { byBox: true } : {}), ...(x.whole ? { whole: true } : {}), ...e }; }),
        left: lfTyped.map(x => { const e = eff(ed[lfKey(x)], 0); return { vendorId: x.vendorId, itemId: x.itemId, ...(x.mudakku ? { mudakku: true } : {}), weight: e.qty1 || '', rate: e.rate1 || '' }; }) });   // the unsold rows with a Patti weight: paid on the farmer's Patti
      setMade(r.pattis); ctx.toast(L(`${r.pattis.length} Patti(s) made`, `${r.pattis.length} பட்டி`)); reload();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  // Rows already in a Patti: the Patti weight and rate typed here are saved on that Patti (its line of the vegetable; a second line for weight / rate 2).
  const fxKey = r => 'fx:' + r.key, fxEdited = (data.fixed || []).filter(r => (r.pattiLines || []).length && Object.values(ed[fxKey(r)] || {}).some(v => String(v).trim() !== ''));
  const saveFixed = async () => {
    setErr(''); setBusy(true);
    try {
      const byPatti = new Map();
      for (const r of fxEdited) {
        const e = eff(ed[fxKey(r)], r.qty1Milli), rows = byPatti.get(r.pattiId) || [];
        [[r.pattiLines[0], e.qty1, e.rate1], [r.pattiLines[1], e.qty2, e.rate2]].forEach(([l, q, rt]) => { if (l && ((q || '').trim() || (rt || '').trim())) rows.push({ lineId: l.lineId, qty: (q || '').trim(), rate: (rt || '').trim() }); });
        byPatti.set(r.pattiId, rows);
      }
      for (const [id, rows] of byPatti) if (rows.length) await api('/veg/farmer-patti/' + id, 'PUT', { reason: `Patti rate fixing ${dateText(saleDate)}`, rows });
      ctx.toast(L(`${byPatti.size} Patti(s) saved`, `${byPatti.size} பட்டி சேமிக்கப்பட்டது`)); reload();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  // Save rates: the weights and rates of the rows waiting for a Patti are kept for the day; no Patti is made here. Each farmer's Farmer Patti fills them in (its
  // Patti kg and rate, a line more for weight / rate 2) and the Patti is made there. A row with nothing in it (and no rates from its sales) has its saved rates taken away.
  // The Patti weights typed for a row: never more than was sold; the Super Admin / Vegetable Head up to what came in that day (as the server checks it).
  const kgHead = !!ctx.user.isAdmin || can(ctx, 'vegsuperedit');
  const kgOver = r => { if (r.byBox) return ''; const e = edEff[r.key] || {}, t = (has(e.qty1) ? toMilli(e.qty1) || 0 : 0) + (has(e.qty2) ? toMilli(e.qty2) || 0 : 0);
    if (!t || t <= r.qtyMilli) return '';
    if (!kgHead) return L(`More than was sold (${kg(r.qtyMilli)})`, `விற்றதை விட அதிகம் (${kg(r.qtyMilli)})`);
    const cap = came[r.key] == null ? null : Math.max(r.qtyMilli, came[r.key]);
    return cap != null && t > cap ? L(`More than came in that day (${kg(cap)})`, `அன்று வந்ததை விட அதிகம் (${kg(cap)})`) : ''; };
  const saveRates = async () => {
    setErr(''); setMade(null);
    if (prev.errors.length) { setErr(prev.errors[0]); return; }
    { const r = data.rows.find(x => kgOver(x)); if (r) { setErr(`${r.farmer} · ${r.itemName}: ${kgOver(r)}`); setPeek(r.key); return; } }
    const rows = data.rows.map(r => { const e = edEff[r.key] || {}, pairs = [];
      if (has(e.qty1) || has(e.rate1)) pairs.push({ qty: has(e.qty1) ? e.qty1 : qtyField(r.qtyMilli), rate: has(e.rate1) ? e.rate1 : rupeeField(r.avgRatePaise), boxes: e.boxes1 || '' });
      if (has(e.qty2) || has(e.rate2)) pairs.push({ qty: e.qty2 || '', rate: e.rate2 || '', boxes: e.boxes2 || '' });
      return { key: r.key, pairs }; });
    setBusy(true);
    try {
      const out = await api('/veg/rate-fixing/save', 'POST', { saleDate, rows });
      ctx.toast(L(`Rates saved for ${out.farmers} farmer(s). Open Farmer Patti to make each Patti: the rates are filled in there.`, `${out.farmers} விவசாயிகளுக்கு விலை சேமிக்கப்பட்டது. விவசாயி பட்டியில் பட்டி செய்யவும்.`));
      if (lfTyped.length) setErr(L('The unsold stock rows are not saved here: pay them on the Farmer Patti (Load leftover).', 'விற்காத சரக்கு: விவசாயி பட்டியில் செலுத்தவும்.'));
      reload();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const submit = async () => { if (fxEdited.length) await saveFixed(); if (data.rows.length) await saveRates(); };
  // Typed figures stand out (white, bold, green edge); the owner's figures from the link in gold, until the office changes them; blank boxes show the kg sold / average.
  const look = (k, field) => { const e = ed[k] || {}, v = e[field]; return !has(v) ? '' : e.own && e.own[field] === v ? ' vfx-own' : ' vfx-set'; };
  const inp = (k, field, ph, w = 80, off = false) => <input onFocus={() => { if (data.rows.some(x => x.key === k)) setPeek(k); }} className={'num vfx-in' + look(k, field)} style={{ width: w, textAlign: 'right' }} inputMode="decimal" aria-label={field} placeholder={ph} disabled={off} title={off ? L('Its Patti has one line of this vegetable: change weight / rate 1', 'பட்டியில் ஒரு வரி மட்டும்: எடை / ரேட் 1 மாற்றவும்') : ''} value={(ed[k] || {})[field] || ''} onChange={e => set(k, field, e.target.value)} />;
  return (
    <>
      <FinHead title={L('Patti rate fixing', 'பட்டி விலை நிர்ணயம்')} sub={L('One line per farmer and vegetable sold that day: the kg sold, the sale value and the average rate. Enter the Patti weight and rate (left blank: the kg sold at the average rate; a second pair when part is at another rate), then Confirm: each farmer\'s Patti is made.', 'ஒவ்வொரு விவசாயியின் சராசரி விலை.')}>
        <button className="btn" onClick={() => window.print()}>{L('Print', 'அச்சிடு')}</button>
        {can(ctx, ...VEG_REPORTS) && <Link className="btn" to={`/veg/rate-fixing-report?from=${saleDate}&to=${saleDate}`}>{L('Report · every day', 'அறிக்கை · தினசரி')}</Link>}
      </FinHead>
      <div className="fbar no-print">
        <DayPicker L={L} label={L('Sale date', 'விற்பனை தேதி')} value={saleDate} max={t} onChange={d => { setSaleDate(d); setPattiDate(d); setMade(null); }} />
        <DayPicker L={L} label={L('Patti date', 'பட்டி தேதி')} value={pattiDate} max={t} onChange={setPattiDate} />
        <label className="field" style={{ maxWidth: 140 }}>{L('Commission %', 'கமிஷன் %')}<input inputMode="decimal" value={pct} onChange={e => setPct(e.target.value)} /></label>
      </div>
      {can(ctx, ...BUY) && <OwnerLink ctx={ctx} saleDate={saleDate} data={data} current={() => [
        // The figures now on the sheet (Patti weight / rate 1 as the office left them), for Send again to owner.
        ...data.rows.map(r => { const e = ed[r.key] || {}; return { kind: 'row', key: r.key, weight: e.qty1 || '', rate: e.rate1 || '' }; }),
        ...(data.left || []).map(x => { const e = ed['lf:' + x.key] || {}; return { kind: 'left', key: x.key, weight: e.qty1 && e.qty1 !== e.auto ? e.qty1 : '', rate: e.rate1 || '' }; })].filter(x => String(x.weight).trim() || String(x.rate).trim())} onFill={rates => setEd(x => { const n = { ...x }; for (const r of rates) { const k = (r.kind === 'left' ? 'lf:' : '') + r.key; n[k] = { ...(n[k] || {}), ...(r.weight ? { qty1: r.weight } : {}), ...(r.rate ? { rate1: r.rate, amount: '' } : {}), own: { qty1: r.weight || '', rate1: r.rate || '' } }; } return n; })} />}
      {made && <div className="panel no-print" role="status" style={{ borderColor: 'var(--good, #1f7a4d)' }}><b className="pos">✓ {L('Pattis made', 'பட்டிகள்')}</b>
        <div className="acts" style={{ marginTop: 8 }}>{made.map(p => <Link key={p.id} className="btn sm" to={'/veg/pattis/' + p.id}>{p.pattiNo} · {p.farmer} · {inr(p.netPayablePaise)}</Link>)}</div></div>}
      <div className="panel vfix">
        {data.shop && <div className="print-only vfix-head"><div className="vfix-name">{data.shop.nameTa || data.shop.name}</div>{data.shop.nameTa && data.shop.name && <div>{data.shop.name}</div>}
          {(data.shop.shopNo || data.shop.address) && <div>{data.shop.shopNo ? `${data.shop.shopNo}${data.shop.address ? ', ' : ''}` : ''}{data.shop.address}</div>}{data.shop.phone && <div>{data.shop.phone}</div>}</div>}
        <h2 className="print-only vfix-title">PATTI RATE FIXING FOR THE DATE OF {dateText(saleDate)}</h2>
        {!data.rows.length && !(data.fixed || []).length && !(data.left || []).length ? <p className="sub">{L('Nothing sold that day is waiting for a Patti.', 'பட்டிக்கு காத்திருப்பது இல்லை.')}</p> : <div className="scroll vfix-list"><table className="vbill">
          <thead><tr><th className="l">{L('Farmer', 'விவசாயி')}</th><th className="l">{L('Vegetable', 'காய்கறி')}</th><th>{L('Sale kg', 'விற்பனை கிலோ')}</th><th>{L('Sale value', 'விற்ற தொகை')}</th><th>{L('Average', 'சராசரி')}</th><th>{L('Boxes', 'பெட்டி')}</th><th className="vfix-left">{L('Left in stock', 'இருப்பில் மீதம்')}</th>
            <th>{L('Patti wt 1', 'பட்டி எடை 1')}</th><th>{L('Patti rate 1', 'பட்டி ரேட் 1')}</th><th>{L('Patti wt 2', 'பட்டி எடை 2')}</th><th>{L('Patti rate 2', 'பட்டி ரேட் 2')}</th><th>{L('Patti amount', 'பட்டி தொகை')}</th><th>{L('Patti value', 'பட்டி மதிப்பு')}</th></tr></thead>
          <tbody>{data.rows.map(r => <React.Fragment key={r.key}><tr style={r.byBox || r.whole ? { background: 'rgba(31,111,209,.06)' } : undefined}><td className="l" style={boxRowToo(r) ? { paddingLeft: 22, whiteSpace: 'nowrap' } : undefined}>{boxRowToo(r) ? '↳ ' : ''}{r.farmerCode ? r.farmerCode + ' · ' : ''}{r.farmer}</td><td className="l">{r.itemName}{r.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''}{r.byBox ? <> <span className="fbadge">{L('By the box', 'பெட்டியாக')}</span><br /><small className="sub">{L('Patti wt: boxes · rate: ₹ per box', 'பெட்டி · ₹/பெட்டி')}</small></> : null}
              {r.whole ? <> <span className="fbadge">{L('Sold whole', 'முழுதாக விற்றது')}</span><br /><small className="sub">{L('whole boxes / bags sold by their weight', 'முழு பெட்டி / பை எடையில்')}</small></> : null}
              {!r.byBox && !r.whole && !firstOfGroup(r) ? <> <span className="fbadge">{L('Loose kg', 'சில்லறை கிலோ')}</span></> : null}
              {!r.byBox && (r.rates || []).length > 1 ? <><br /><small className="sub vfix-rates">{L('Sold at', 'விற்ற விலை')}: {r.rates.map(x => `${x.boxes ? x.boxes + ' ' + L('box', 'பெட்டி') + ' · ' : ''}${kg(x.qtyMilli)} @ ${inr(x.ratePaise)}`).join('; ')}{r.rates.length > 2 ? ' · ' + L('more than 2 rates: blank boxes pay the average', '2 விலைக்கு மேல்: சராசரி') : ''}</small></> : null}</td>
            <td className="num"><span className="vfix-sold">{r.byBox ? `${r.boxes} ${L('box', 'பெட்டி')}` : kg(r.qtyMilli)}</span></td><td className="num"><span className="vfix-sold">{inr(r.valuePaise)}</span></td>
            <td className="num">{inr(r.avgRatePaise)}{r.byBox ? <small className="sub">/{L('box', 'பெட்டி')}</small> : null}</td><td className="num">{r.boxes || ''}</td><td className="num vfix-left">{kgRowToo(r) ? '' : leftText(leftOf(r))}</td><td>{inp(r.key, 'qty1', filled(r).qty1 || qtyField(r.qtyMilli))}{kgOver(r) && <small className="neg" role="alert" style={{ display: 'block', fontSize: 11.5, lineHeight: 1.25, whiteSpace: 'normal', maxWidth: 110 }}>{kgOver(r)}</small>}</td><td>{inp(r.key, 'rate1', has((ed[r.key] || {}).amount) ? (edEff[r.key] || {}).rate1 || '' : filled(r).rate1 || rupeeField(r.avgRatePaise))}</td>
            {rtOf(r) ? <td colSpan="2" className="sub" style={{ fontSize: 12.5 }}>{r.qtyMilli - rtOf(r).kgMilli > 0 ? L('returned goods: on the line below', 'திரும்பியது: கீழே') : ''}</td> : <><td>{inp(r.key, 'qty2', has((ed[r.key] || {}).amount) ? '' : filled(r).qty2 || '')}</td><td>{inp(r.key, 'rate2', has((ed[r.key] || {}).amount) ? '' : filled(r).rate2 || '')}</td></>}<td>{inp(r.key, 'amount', '', 90)}</td><td className="num">{inr((prev.byKey[r.key] || {}).valuePaise || 0)}</td></tr>{peek === r.key && <tr className="no-print vfix-peek"><td /><td colSpan="12"><RowDetail L={L} date={saleDate} r={r} onClose={() => setPeek('')} onTotal={t => setCame(c => (c[r.key] === t ? c : { ...c, [r.key]: t }))} /></td></tr>}{rtOf(r) && returnedRow(r, rtOf(r))}{leftAt(r).map(leftRow)}{lastOfGroup(r) && lsOf(r.vendorId + '|' + r.itemId + (r.mudakku ? '|mud' : '')) && loadRow(lsOf(r.vendorId + '|' + r.itemId + (r.mudakku ? '|mud' : '')))}</React.Fragment>)}
            {(data.fixed || []).map(r => <React.Fragment key={r.key}><tr style={{ background: 'rgba(0,0,0,.035)' }}><td className="l">{r.farmerCode ? r.farmerCode + ' · ' : ''}{r.farmer}<br /><Link className="sub" to={'/veg/pattis/' + r.pattiId}>{L('Patti', 'பட்டி')} {r.pattiNo} ✓</Link></td><td className="l">{r.itemName}{r.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''}</td>
              <td className="num"><span className="vfix-sold">{kg(r.qtyMilli)}</span></td><td className="num"><span className="vfix-sold">{inr(r.valuePaise)}</span></td><td className="num">{inr(r.avgRatePaise)}</td><td className="num">{r.boxes || ''}</td><td className="num vfix-left">{leftText(leftOf(r))}</td>
              {/* Already in a Patti: read-only here (its weight, rate and value as made); changed on the Patti itself. */}
              {<>
                <td className="num">{r.qty1Milli ? kg(r.qty1Milli) : ''}{r.pattiId && can(ctx, ...BUY) ? <><br /><Link className="sub no-print" to={'/veg/pattis/' + r.pattiId} title={L('This is in a Patti already: change its weight and rate on the Patti', 'இது பட்டியில் உள்ளது: பட்டியில் மாற்றவும்')}>{L('Change on the Patti', 'பட்டியில் மாற்று')}</Link></> : null}</td><td className="num">{r.qty1Milli ? inr(r.rate1Paise) : ''}</td><td className="num">{r.qty2Milli ? kg(r.qty2Milli) : ''}</td><td className="num">{r.qty2Milli ? inr(r.rate2Paise) : ''}</td><td />
                <td className="num">{r.qty1Milli ? inr(Math.floor((r.qty1Milli * r.rate1Paise + 500) / 1000) + Math.floor((r.qty2Milli * r.rate2Paise + 500) / 1000)) : ''}</td></>}</tr>{!data.rows.some(w => w.key === r.vendorId + '|' + r.itemId + (r.mudakku ? '|mud' : '')) && leftAt(r).map(leftRow)}</React.Fragment>)}
            {(data.left || []).filter(x => !soldKeys.has(x.key)).map(x => <React.Fragment key={'lo:' + x.key}>{leftRow(x)}{lsOf(x.key) && loadRow(lsOf(x.key))}</React.Fragment>)}</tbody>
          <tfoot><tr><th colSpan="2" className="l">{L('Total sales amount', 'மொத்த விற்பனை')}</th><th className="num">{kg((data.day || data.totals).qtyMilli)}</th><th className="num">{inr((data.day || data.totals).valuePaise)}</th><th /><th className="num">{(data.day || data.totals).boxes || ''}</th><th colSpan="5" /><th className="num">{inr((data.rows.length ? prev.goodsPaise : 0) + (data.left || []).reduce((t, x) => t + lfVal(x), 0))}</th></tr></tfoot>
        </table></div>}
        {byVeg.length > 0 && <div className="scroll vfix-list"><h3 style={{ margin: '14px 0 6px' }}>{L('By vegetable (all farmers)', 'காய்கறி வாரியாக (அனைத்து விவசாயிகள்)')}</h3><table className="vbill">
          <thead><tr><th className="l">{L('Vegetable', 'காய்கறி')}</th><th>{L('Total kg sold', 'மொத்த கிலோ')}</th><th>{L('Sale value', 'விற்ற தொகை')}</th><th>{L('Average price / kg', 'சராசரி விலை / கிலோ')}</th><th>{L('Boxes', 'பெட்டி')}</th><th>{L('Left in stock', 'இருப்பில் மீதம்')}</th></tr></thead>
          <tbody>{byVeg.map(v => <tr key={v.name}><td className="l">{v.name}</td><td className="num">{v.qtyMilli ? kg(v.qtyMilli) : ''}</td><td className="num">{v.qtyMilli ? inr(v.valuePaise) : ''}</td><td className="num">{v.qtyMilli ? inr(v.avgPaise) : ''}</td><td className="num">{v.boxes || ''}</td><td className="num vfix-left">{leftText(v.left)}</td></tr>)}</tbody>
        </table></div>}
        {data.rows.length > 0 && <p className="sub no-print">{L(`Commission ${pct}%: ${inr(prev.commissionPaise)}${prev.deductionsPaise ? ` · load charges (freight, cooly, postage…): ${inr(prev.deductionsPaise)}` : ''} · the farmers are paid ${inr(prev.netPaise)}`, `கமிஷன் ${inr(prev.commissionPaise)}${prev.deductionsPaise ? ` · சரக்கு செலவுகள் ${inr(prev.deductionsPaise)}` : ''} · ${inr(prev.netPaise)}`)}</p>}
        {err && <div className="alert no-print" role="alert">{err}</div>}
        {/* Submit: the weights, rates and amounts typed go to the Pattis: the Pattis already made are changed, and the farmers waiting (sold or unsold rows typed) get their Patti. */}
        {(fxEdited.length > 0 || data.rows.length > 0 || lfTyped.length > 0) && can(ctx, ...BUY) && <div className="acts no-print"><button className="btn pri big" disabled={busy} onClick={submit}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save rates (for Farmer Patti)', 'விலை சேமி (விவசாயி பட்டிக்கு)')}</button>
          <span className="sub">{L('No Patti is made here: open Farmer Patti for each farmer, the weights and rates are filled in there.', 'இங்கு பட்டி செய்யப்படாது: விவசாயி பட்டியில் நிரப்பப்படும்.')}</span></div>}
      </div>
      {data.pattis.length > 0 && <div className="panel no-print"><h2>{L('Pattis made from this day', 'இந்த நாளின் பட்டிகள்')}</h2><div className="acts">{data.pattis.map(p => <Link key={p.id} className="btn sm" to={'/veg/pattis/' + p.id}>{p.pattiNo} · {p.farmer} · {inr(p.netPayablePaise)}</Link>)}</div></div>}
    </>
  );
}

// ---------------- Credit bill

export function CreditBill({ ctx }) {
  const { L } = ctx, t = ctx.data.today, nav = useNavigate(), q = new URLSearchParams(window.location.search);
  const [date, setDate] = useSticky('bills-date', t, q.get('date')), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const { data, error, reload } = useLoad(() => api('/veg/day-bills?date=' + date), [date]);
  if (!data) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  const create = async () => {
    setErr('');
    if (!window.confirm(L(`Create the bills of ${dateText(date)}: one per customer?`, `${dateText(date)} பில்கள் செய்யவா?`))) return;
    setBusy(true);
    try { const r = await api('/veg/day-bills', 'POST', { date }), held = r.held || []; ctx.toast(L(`${r.bills.length} bill(s) created`, `${r.bills.length} பில்கள்`) + (held.length ? L(` · not billed, over the credit limit: ${held.map(h => h.customer).join(', ')}`, ` · கடன் வரம்பு மீறல், பில் இல்லை: ${held.map(h => h.customer).join(', ')}`) : '')); reload(); }
    catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const del = b => askReason(ctx, { title: L(`Delete bill ${b.invoiceNo}`, `பில் ${b.invoiceNo} நீக்கு`), confirmLabel: L('Delete bill', 'பில் நீக்கு'),
    children: <p className="sub">{L('The bill is cancelled (kept, with the reason); its lines can be billed again. Money received with it is reversed.', 'பில் ரத்து; வரிகள் மீண்டும் பில் செய்யலாம்.')}</p>,
    onConfirm: async reason => { await api(`/veg/invoices/${b.id}/cancel`, 'POST', { reason }); ctx.toast(L('Bill deleted', 'பில் நீக்கப்பட்டது')); reload(); } });
  const row = (x, i) => [x.customer, x.valuePaise, x.openingPaise, x.collectionPaise, x.billPaise];
  return (
    <>
      <FinHead title={L('Credit bill', 'கடன் பில்')} sub={L('One bill per customer for the day, from the Sales entry lines: veg value + opening balance − today\'s collection = bill amount. Cash lines get a cash bill, received in full.', 'ஒவ்வொரு வாடிக்கையாளருக்கும் நாளுக்கு ஒரு பில்.')} />
      <div className="fbar"><DayPicker L={L} label={L('Enter the date', 'தேதி')} value={date} max={t} onChange={setDate} /></div>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="panel"><div className="head"><h2>{L('To bill', 'பில் செய்ய வேண்டியவை')}</h2>
        {data.waiting.length > 0 && can(ctx, ...SELL) && <button className="btn pri big" disabled={busy} onClick={create}>{busy ? L('Creating…', 'செய்கிறது…') : L('Create bills', 'பில்கள் செய்')}</button>}</div>
        {!data.waiting.length ? <p className="sub">{L('Every line of this day is billed.', 'இந்த நாளின் அனைத்தும் பில் ஆனது.')}</p> : <div className="scroll"><table className="vbill">
          <thead><tr><th className="l">{L('Customer', 'வாடிக்கையாளர்')}</th><th>{L('Type', 'வகை')}</th><th>{L('Veg. value', 'காய் மதிப்பு')}</th><th>{L('Ope. balance', 'தொடக்க பாக்கி')}</th><th>{L("Today's collection", 'இன்றைய வசூல்')}</th><th>{L('Bill amount', 'பில் தொகை')}</th></tr></thead>
          <tbody>{data.waiting.map(w => { const [n, v, o, c, b] = row(w); return <tr key={w.customerId + w.mode}><td className="l">{n}</td><td>{w.mode === 'cash' ? L('Cash', 'ரொக்கம்') : L('Credit', 'கடன்')}</td>
            <td className="num">{inr(v)}</td><td className="num">{w.mode === 'cash' ? '–' : inr(o)}</td><td className="num">{w.mode === 'cash' ? '–' : inr(c)}</td><td className="num"><b>{inr(b)}</b></td></tr>; })}</tbody>
        </table></div>}
      </div>
      <div className="panel"><h2>{L('Bills of the day', 'இந்த நாளின் பில்கள்')}</h2>
        {!data.bills.length ? <p className="sub">{L('No bills yet for this day.', 'இன்னும் பில் இல்லை.')}</p> : <div className="scroll"><table className="vbill">
          <thead><tr><th className="l">{L('Bill no.', 'பில் எண்')}</th><th className="l">{L('Customer', 'வாடிக்கையாளர்')}</th><th>{L('Veg. value', 'காய் மதிப்பு')}</th><th>{L('Ope. balance', 'தொடக்க பாக்கி')}</th><th>{L("Today's collection", 'இன்றைய வசூல்')}</th><th>{L('Bill amount', 'பில் தொகை')}</th><th /></tr></thead>
          <tbody>{data.bills.map(b => <tr key={b.id} className={b.status === 'cancelled' ? 'off' : ''}><td className="l"><Link to={'/veg/invoices/' + b.id}>{b.invoiceNo}</Link>{b.status === 'cancelled' ? <span className="sub"> · {L('deleted', 'நீக்கப்பட்டது')}</span> : b.cash ? <span className="sub"> · {L('cash', 'ரொக்கம்')}</span> : null}</td>
            <td className="l">{b.customer}</td><td className="num">{inr(b.valuePaise)}</td><td className="num">{b.cash ? '–' : inr(b.openingPaise)}</td><td className="num">{b.cash ? '–' : inr(b.collectionPaise)}</td>
            <td className="num"><b>{b.cash ? inr(b.valuePaise) : inr(b.billPaise)}</b></td>
            <td className="r">{b.status === 'posted' && <div className="acts" style={{ flexWrap: 'nowrap' }}><button className="btn sm" onClick={() => nav('/veg/invoices/' + b.id)}>{L('Print', 'அச்சிடு')}</button>
              {can(ctx, 'veg', 'vegsell', 'vegapprove') && <button className="btn sm ghost" style={{ color: 'var(--bad, #b42318)' }} onClick={() => del(b)}>{L('Bill delete', 'பில் நீக்கு')}</button>}</div>}</td></tr>)}</tbody>
        </table></div>}
      </div>
    </>
  );
}
