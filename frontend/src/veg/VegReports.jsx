import React, { useEffect, useMemo, useState } from 'react';
import { kept, keep, useSticky } from '../utils/sticky.js';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { useLoad, DataTable, FinHead, ErrorBox, Loading, Stat, Empty } from '../finance/ui.jsx';
import { inr, dateText, exportTable, reportCsv } from '../finance/fin.js';
import { download } from '../utils/format.js';
import { presets } from '../reports/common.jsx';
import { kg, qtyText, MODES, vegPath, VEG_REPORTS } from './veg.js';
import { can, PartyPicker, ItemPicker, askReason } from './parts.jsx';
import { isVegAdmin } from '../utils/superAdmin.js';
import { nextDay } from '../utils/dates.js';

// Vegetables wholesale: the dashboard and the reports. Every report comes from the server as { title, columns, rows, totals }, so one screen
// shows, prints and exports them all.

const PAID = ['unpaid', 'part', 'paid'], SETTLE = ['pending', 'partial', 'paid'], ENTRY = ['submitted', 'approved', 'billed', 'draft', 'discarded'];
const STATUS_WORD = { unpaid: 'Unpaid', part: 'Part paid', paid: 'Paid', pending: 'Pending', partial: 'Part paid', submitted: 'Submitted', approved: 'Approved (not billed)', billed: 'Billed', draft: 'Draft', discarded: 'Discarded', open: 'Open', cancelled: 'Cancelled', fixed: 'Fixed (in a Patti)', waiting: 'Waiting for Patti' };
const ARR = ['arrivals', 'vendorarrivals', 'itemarrivals', 'shoparrivals', 'arrivaltrays', 'vendorbills'];
// The load invoice report, day by day or combined over the days: one screen, two views.
const LI = ['loadinvoices', 'loadinvoicetotals'], FI = ['arrivalorder', 'farmeritemdaily', 'farmeritemtotals'], RF = ['ratefixing', 'ratefixingtotals'];   // FI: the Arrival report: in entry order (one by one), farmer-wise day by day, combined
// Reports shown as a pair of views (day by day, combined over the days) with a switch.
const OB = ['orderbillsdaily', 'orderbills'], RB = ['retailbillsdaily', 'retailbilllist', 'retailbills', 'retailcashbills', 'retailsalesmode'];   // Order bills: by date or each bill. Retail bills: by date, each bill to a customer, and the CASH BILL bills (no customer name) on their own.
const VR = ['vehiclerent', 'vehiclerentdaily'];   // Vehicle rent: each load, or by date
const PAIRS = [LI, FI, RF, OB, RB, VR];
// Printed upright (portrait), as a statement is read: a customer's and a farmer's statement of accounts.
const PORTRAIT = ['customerstatement', 'farmerstatement', 'vyaparidaily', 'stoppedbuying'];   // printed upright: front-and-back pages come out the same way up
// Many columns with long text: printed sideways and the text columns given less room (they wrap), so the page is not shrunk and the letters stay full size.
const NARROW_TEXT = { stoppedbuying: 18 };
// Columns left off the paper of a report printed upright, so the rest keep a readable size (the screen and Excel keep them all).
const PRINT_SKIP = { stoppedbuying: ['lastBillNo', 'daysSincePaid'] };
// Day-by-day reports with a total line under each day (then the grand total at the foot).
const DAY_TOTALS = ['farmeritemdaily'];
// Reports of one day: a single Date (no From and To).
const ONE_DAY = ['farmeritemdaily'];
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
function withDayTotals(r, L) {
  const keys = Object.keys(r.totals || {}), out = [], qtyKeys = new Set(r.columns.filter(c => c.qty).map(c => c.key)), label = r.columns.find(c => !['date', 'code'].includes(c.key) && c.type === 'text');
  const add = rows => {
    const d = rows[0].date, t = { date: d, _className: 'vday-total', _dayTotal: true };
    for (const k of keys) { const v = rows.reduce((s, x) => s + (Number(x[k]) || 0), 0); t[k] = qtyKeys.has(k) ? Math.round(v * 1000) / 1000 : v; }
    if (r.columns.some(c => c.key === 'avgRatePaise') && t.valuePaise != null) { const q = t.qtyMilli; t.avgRatePaise = q ? Math.round(t.valuePaise / q) : null; }   // as each row: the value over the kg (kg shown in kg here)
    if (label) t[label.key] = L(`Total of ${dateText(d)} (${rows.length})`, `${dateText(d)} மொத்தம் (${rows.length})`);
    out.push(...rows, t);
  };
  let day = [];
  for (const x of r.rows) { if (day.length && x.date !== day[0].date) { add(day); day = []; } day.push(x); }
  if (day.length) add(day);
  return { ...r, rows: out };
}
const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const pairOf = k => PAIRS.find(p => p.includes(k));
// Which filters each report takes, and the statuses it can be narrowed to.
const F = {
  item: [...ARR, ...LI, ...FI, ...RF, 'purchases', 'quality', 'stock', 'allbatches', 'valuation', 'carryover', 'wastage', 'distribution', 'sales', 'margin'],
  vendor: [...ARR, ...LI, ...FI, ...RF, 'arrivalcheck', 'pattisettlement', 'vendoroutstanding', 'purchases', 'vendors', 'transport', 'quality', 'stock', 'allbatches', 'collections', 'trayledger', 'traystatement', 'farmerstatus', 'farmerpattis', 'allpattis', 'splitpattis', 'ownersales', 'farmerstatement', 'farmersummary'],
  customer: [...ARR, ...FI, 'distribution', 'sales', 'collections', 'outstanding', 'followup', 'stoppedbuying', 'orderbills', 'orderbillsdaily', 'retailbills', 'retailbilllist', 'retailsalesmode', 'retailbillsdaily', 'trays', 'trayledger', 'traystatement', 'vyaparistatus', 'vyaparidaily', 'vyaparibills', 'customerstatement'],
  shop: [...ARR, ...FI, 'distribution', 'sales', 'outstanding', 'followup', 'stoppedbuying'],
  area: [...ARR, ...FI],   // the farmer's area (place), as in the arrival register's By area
  grade: [...LI, 'purchases', 'quality', 'stock', 'allbatches'],
  letters: ['vyaparidaily'],   // the vyaparis whose names start from one letter to another (A to H, say)
  noDates: ['stock', 'valuation', 'outstanding', 'followup', 'stoppedbuying', 'trays', 'vendoroutstanding'],
  status: { purchases: ['confirmed', 'draft', 'cancelled'], transport: ['dispatched', 'arrived', 'received', 'cancelled'], distribution: ['dispatched', 'delivered', 'invoiced', 'cancelled'],
    sales: ['posted', 'cancelled'], allbatches: ['open', 'cancelled'], ...Object.fromEntries(RF.map(k => [k, ['fixed', 'waiting']])), collections: ['posted', 'reversed'], farmerpattis: PAID, allpattis: PAID, vyaparibills: PAID, orderbills: PAID, retailbills: PAID, retailbilllist: PAID, retailsalesmode: PAID, pattisettlement: SETTLE,
    ...Object.fromEntries(['arrivals', 'vendorarrivals', 'itemarrivals', 'shoparrivals', 'arrivaltrays', ...FI].map(k => [k, ENTRY])) },
  // A status line opens its party's Pattis or bills.
  drill: { stoppedbuying: ['customerstatement', 'customer', 'customerId'], farmerstatus: ['farmerpattis', 'vendor', 'vendorId'], vyaparistatus: ['vyaparibills', 'customer', 'customerId'], vyaparidaily: ['customerstatement', 'customer', 'customerId'], vendorarrivals: ['arrivals', 'vendor', 'vendorId'],
    shoparrivals: ['arrivals', 'customer', 'customerId'], vendoroutstanding: ['pattisettlement', 'vendor', 'vendorId'] }
};

// The server's report as the table and the exports show it: kg columns in kg (3 decimals), percentages with %, modes in words.
function shown(r) {
  const cols = r.columns.map(c => (c.type === 'qty' ? { ...c, type: 'num', qty: true } : c.type === 'pct' ? { ...c, type: 'text', pct: true } : c));
  const val = (c, v) => (v == null ? v : c.qty ? Number(qtyText(v)) : c.pct ? `${v}%` : c.key === 'mode' ? ((MODES.find(([k]) => k === v) || [])[1] || v) : v);
  return { ...r, columns: cols, rows: r.rows.map(x => ({ ...Object.fromEntries(cols.map(c => [c.key, val(c, x[c.key])])), _vendorId: x.vendorId, _customerId: x.customerId, ...(x.invoiceNo && x.id ? { _invoiceId: x.id } : {}), ...(x._className ? { _className: x._className } : {}) })), totals: Object.fromEntries(Object.entries(r.totals || {}).map(([k, v]) => [k, val(cols.find(c => c.key === k) || {}, v)])) };
}

// fixed: a report of its own menu item (Farmer Patti status, Vyapari status, All Pattis); a status line opens the party's Pattis or bills under it.
// Every Vegetables report prints and goes to PDF sideways and bigger (exportTable { big }): the rows at 14px and the headings at 12px.
export function VegReports({ ctx, fixed = '' }) {
  const { L } = ctx, t = ctx.data.today, [sp, setSp] = useSearchParams(), key = sp.get('r') || fixed;
  const maxDay = key === 'loadinvoices' ? addDays(t, 1) : t;   // a Load invoice may be of tomorrow's load
  const f = { from: sp.get('from') || (OB.includes(key) || RB.includes(key) || VR.includes(key) ? t.slice(0, 8) + '01' : t), to: sp.get('to') || t, itemId: sp.get('item') || '', vendorId: sp.get('vendor') || '', customerId: sp.get('customer') || '', shopNo: sp.get('shop') || '', area: sp.get('area') || '', grade: sp.get('grade') || '', status: sp.get('status') || '', nameFrom: sp.get('nfrom') || '', nameTo: sp.get('nto') || '' };
  if (ONE_DAY.includes(key)) f.from = f.to;   // one day: the Date chosen (a kept From–To range opens on its last day)
  // The filters of a report are kept for the day: leaving it and opening it again from the menu brings back the dates and choices last used (a link with its own filters wins).
  const FKEYS = ['from', 'to', 'item', 'vendor', 'customer', 'shop', 'area', 'grade', 'status', 'company', 'days', 'nfrom', 'nto'];
  useEffect(() => {
    if (!key || FKEYS.some(k => sp.get(k))) return;
    const k = kept('veg-report:' + key); if (!k) return;
    const n = new URLSearchParams(sp); Object.entries(k).forEach(([a, b]) => { if (b) n.set(a, b); }); setSp(n, { replace: true });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k, v) => { const n = new URLSearchParams(sp); if (v === '') n.delete(k); else n.set(k, v); setSp(n, { replace: true }); if (key) keep('veg-report:' + key, Object.fromEntries(FKEYS.map(a => [a, n.get(a) || '']))); };
  // Another view of the same report: a customer or status chosen for one view is dropped when the other view has no such filter (it would be hidden yet still narrow the rows).
  const switchView = k => { const n = new URLSearchParams(sp); n.set('r', k); if (!F.customer.includes(k)) n.delete('customer'); if (!F.status[k]) n.delete('status'); setSp(n, { replace: true }); };
  // The farmers' areas (their place), A to Z, for the Area filter of the arrival reports.
  const farmersList = useLoad(() => (F.area.includes(key) ? api('/veg/parties?kind=supplier') : Promise.resolve(null)), [F.area.includes(key)]);
  const areas = farmersList.data ? [...new Map(farmersList.data.parties.map(p => String(p.place || '').trim()).filter(Boolean).map(a => [a.toUpperCase(), a])).values()].sort((a, b) => a.localeCompare(b)) : [];
  const list = useLoad(() => api('/veg/reports'), []), items = useLoad(() => api('/veg/items'), []), settings = useLoad(() => api('/veg/settings'), []);
  const qs = `from=${f.from}&to=${f.to}&itemId=${f.itemId}&vendorId=${f.vendorId}&customerId=${f.customerId}&shopNo=${encodeURIComponent(f.shopNo)}&area=${encodeURIComponent(f.area)}&grade=${encodeURIComponent(f.grade)}&status=${f.status}&companyId=${sp.get('company') || ''}${key === 'stoppedbuying' ? '&days=' + (sp.get('days') || '3') : ''}${F.letters.includes(key) ? `&nameFrom=${f.nameFrom}&nameTo=${f.nameTo}` : ''}`;
  const rep = useLoad(() => (key ? api(`/veg/reports/${key}?${qs}`) : Promise.resolve(null)), [key, qs]);
  const [q, setQ] = useState(''), nav = useNavigate();
  const all = useMemo(() => rep.data && shown(rep.data), [rep.data]);
  // Search: the rows with the words in any column (the totals then add up what is shown).
  const r = useMemo(() => { if (!all || !q.trim()) return all; const w = q.trim().toLowerCase(), rows = all.rows.filter(x => all.columns.some(c => String(x[c.key] ?? '').toLowerCase().includes(w)));
    return { ...all, rows, totals: Object.fromEntries(Object.keys(all.totals).map(k => [k, rows.reduce((s, x) => s + (Number(x[k]) || 0), 0)])) }; }, [all, q]);
  // A total line under each day (the day's kg, value, trays…); the grand total stays at the foot. The rows keep the day order (no sorting by column).
  const rd = useMemo(() => (r && DAY_TOTALS.includes(key) && r.rows.length ? withDayTotals(r, L) : r), [r, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const cats = list.data ? list.data.categories : [], title = cats.flatMap(c => c.reports).find(x => x.key === key);
  const dated = !F.noDates.includes(key), subtitle = ONE_DAY.includes(key) ? dateText(f.to) : dated ? (key === 'ownersales' ? `Patti details during the period from ${dateText(f.from)} to ${dateText(f.to)}` : `${dateText(f.from)} to ${dateText(f.to)}`) : `As of ${dateText(t)}`;
  const subtitleArea = subtitle + (F.area.includes(key) && f.area ? ` · ${L('Area', 'பகுதி')}: ${f.area}` : '') + (F.letters.includes(key) && (f.nameFrom || f.nameTo) ? ` · ${L('Names', 'பெயர்கள்')} ${f.nameFrom || 'A'}–${f.nameTo || 'Z'}` : '');   // the area chosen, on the screen and the printed report
  if (!key) return (
    <>
      <FinHead title={L('Reports', 'அறிக்கைகள்')} sub={L('Choose a report. Each one has its filters, totals, and Print, PDF and Excel.', 'அறிக்கையைத் தேர்வு செய்யவும்.')} />
      <ErrorBox error={list.error} retry={list.reload} />
      {!list.data ? <Loading /> : <div className="frepcats">{cats.map(c => <div key={c.name} className="panel"><h2>{c.name}</h2><ul>{c.reports.map(x => <li key={x.key}><button type="button" className="flink" onClick={() => set('r', x.key)}>{x.title}</button></li>)}</ul></div>)}</div>}
    </>
  );
  // A farmer's balance: green when the farmer owes us (money of ours pending with them: Debit, or below zero on "to pay"), red when we have to pay them (Credit, or above zero).
  const FARMER_BAL = { farmerstatement: ['closingPaise', 'side'], farmerstatus: ['balancePaise'], farmersummary: ['pendingPaise'] }[key] || [];
  const balTone = (c, x) => (key === 'farmerstatement' ? (/^debit/i.test(String(x.side || '')) ? 'pos' : /^credit/i.test(String(x.side || '')) ? 'neg' : '') : x[c.key] < 0 ? 'pos' : x[c.key] > 0 ? 'neg' : '');
  const balCell = (c, x, text) => { const t = balTone(c, x);
    return <b style={{ padding: '2px 6px', borderRadius: 6, ...(t === 'pos' ? { color: '#14713d', background: 'rgba(31, 138, 76, .14)' } : t === 'neg' ? { color: '#b42318', background: 'rgba(214, 69, 69, .12)' } : {}) }}>{text}</b>; };
  const columns = r ? r.columns.map(c => ({ ...c, render: FARMER_BAL.includes(c.key) ? (x => (x[c.key] == null || x[c.key] === '' ? '' : balCell(c, x, c.type === 'money' ? inr(x[c.key]) : x[c.key]))) : c.type === 'money' ? (x => (x[c.key] == null ? '' : <span className={x[c.key] < 0 ? 'neg' : ''}>{inr(x[c.key])}</span>)) : c.qty ? (x => (x[c.key] == null ? '' : kg(Math.round(x[c.key] * 1000)))) : undefined, ...(DAY_TOTALS.includes(key) ? { nosort: true } : {}) })) : [];
  // All stock batches: the Super Admin brings back a deleted arrival from here, as a draft, and goes straight to it to key in and correct, then submit.
  const restoreAndEdit = x => askReason(ctx, { title: L(`Restore ${x.arrival} and edit`, `${x.arrival} மீட்டு திருத்து`), confirmLabel: L('Restore & edit', 'மீட்டு திருத்து'), safe: true, field: L('Why bring it back?', 'ஏன் மீட்க வேண்டும்?'),
    children: <p className="sub">{L('It comes back as a draft with its vegetables, ready to key in and correct. Then Submit; it is approved and billed again as usual. Bills and Pattis deleted with it stay deleted.', 'வரைவாக திரும்பும்; திருத்தி அனுப்பவும்.')}</p>,
    onConfirm: async reason => {
      try { await api(`/veg/arrival-entries/${x.arrivalId}/restore`, 'POST', { reason, asDraft: true }); ctx.toast(L(`${x.arrival} restored as a draft`, `${x.arrival} வரைவாக மீட்கப்பட்டது`)); }
      catch (e) { if (!/not deleted/i.test(e.message)) throw e; }   // already brought back (another row of the same arrival): just open it
      nav('/veg/arrival-entry?id=' + x.arrivalId);
    } });
  // One Restore & edit per deleted arrival (on its first row), and one button for all of them together.
  const deletedArrivals = key === 'allbatches' && r ? [...new Map(r.rows.filter(x => x.arrivalState === 'Deleted' && x.arrivalId).map(x => [x.arrivalId, x])).values()] : [];
  const firstOf = new Set(deletedArrivals.map(x => x.batchNo));
  const restoreAll = () => askReason(ctx, { title: L(`Restore ${deletedArrivals.length} deleted arrival(s)`, `${deletedArrivals.length} நீக்கிய வரவுகளை மீட்டெடு`), confirmLabel: L('Restore all & edit', 'அனைத்தையும் மீட்டு திருத்து'), safe: true, field: L('Why bring them back?', 'ஏன் மீட்க வேண்டும்?'),
    children: <div className="sub"><p style={{ margin: '4px 0' }}><b>{deletedArrivals.map(x => `${x.arrival} (${x.vendor})`).join(', ')}</b></p>
      <p style={{ margin: '4px 0' }}>{L('They come back as drafts with their vegetables, ready to key in and correct; then Submit each. Bills and Pattis deleted with them stay deleted.', 'வரைவுகளாக திரும்பும்; திருத்தி அனுப்பவும்.')}</p></div>,
    onConfirm: async reason => {
      const ok = [], bad = [];
      for (const x of deletedArrivals) { try { await api(`/veg/arrival-entries/${x.arrivalId}/restore`, 'POST', { reason, asDraft: true }); ok.push(x.arrival); } catch (e) { if (/not deleted/i.test(e.message)) ok.push(x.arrival); else bad.push(`${x.arrival}: ${e.message}`); } }
      ctx.toast((ok.length ? L(`Restored as drafts: ${ok.join(', ')}`, `மீட்கப்பட்டது: ${ok.join(', ')}`) : '') + (bad.length ? ` · ${L('Not restored', 'மீட்கப்படவில்லை')}: ${bad.join('; ')}` : ''));
      if (ok.length === 1) nav('/veg/arrival-entry?id=' + deletedArrivals.find(x => x.arrival === ok[0]).arrivalId);
      else if (ok.length) nav('/veg/arrival-register?status=draft');
      else rep.reload();
    } });
  if (columns && key === 'allbatches' && isVegAdmin()) columns.unshift({ key: '_restore', label: '', nosort: true, render: x => (x.arrivalState === 'Deleted' && x.arrivalId && firstOf.has(x.batchNo)
    ? <button type="button" className="btn sm pri no-print" onClick={e => { e.stopPropagation(); restoreAndEdit(x); }}>{L(`Restore & edit ${x.arrival}`, `${x.arrival} மீட்டு திருத்து`)}</button>
    : x.arrivalState === 'Deleted' ? null
    : x.arrivalId ? <button type="button" className="btn sm ghost no-print" onClick={e => { e.stopPropagation(); nav('/veg/arrival-entry?id=' + x.arrivalId); }}>{L('Open', 'திற')}</button> : null) });
  return (
    <>
      <FinHead title={title ? title.title : L('Report', 'அறிக்கை')} sub={subtitleArea}>
        {(!fixed || key !== fixed) && !(pairOf(key) && pairOf(key) === pairOf(fixed)) && <button type="button" className="btn" onClick={() => setSp(fixed ? { from: f.from, to: f.to } : {}, { replace: true })}>‹ {fixed ? (cats.flatMap(c => c.reports).find(x => x.key === fixed) || {}).title || L('Back', 'பின்') : L('All reports', 'அனைத்து அறிக்கைகள்')}</button>}
      </FinHead>
      {pairOf(key) && <div className="filters no-print" role="group" aria-label="View">{pairOf(key).map((k, i) => [k, pairOf(key) === RB ? [L('By date', 'தேதி வாரியாக'), L('Each bill (all)', 'ஒவ்வொரு பில் (அனைத்தும்)'), L('Each bill to customers', 'வாடிக்கையாளர் பில்கள்'), L('No-name sales', 'பெயர் இல்லா விற்பனை'), L('By payment mode', 'செலுத்தும் முறை வாரியாக')][i] : pairOf(key) === OB ? (i ? L('Each bill', 'ஒவ்வொரு பில்') : L('By date', 'தேதி வாரியாக')) : pairOf(key) === VR ? (i ? L('By date', 'தேதி வாரியாக') : L('Each load', 'ஒவ்வொரு சரக்கு')) : pairOf(key) === FI ? [L('In entry order (one by one)', 'பதிவு வரிசையில்'), L('Farmer-wise day by day', 'விவசாயி வாரியாக நாள்தோறும்'), L('Combined over the days', 'நாட்கள் சேர்த்து')][i] : i ? L('Combined over the days', 'நாட்கள் சேர்த்து') : L('Day by day', 'நாள் வாரியாக')]).map(([k, txt]) =>
        <button key={k} type="button" aria-pressed={key === k} onClick={() => switchView(k)}>{txt}</button>)}</div>}
      <div className="fbar ffilters no-print">
        {dated && ONE_DAY.includes(key) && <>
          <div className="filters" role="group" aria-label="Day">{[['today', L('Today', 'இன்று'), t], ['yday', L('Yesterday', 'நேற்று'), addDays(t, -1)]].map(([k, txt, d]) => <button key={k} type="button" aria-pressed={f.to === d} onClick={() => { const n = new URLSearchParams(sp); n.set('from', d); n.set('to', d); setSp(n, { replace: true }); }}>{txt}</button>)}</div>
          <label className="field">{L('Date', 'தேதி')}<input type="date" value={f.to} max={maxDay} onChange={e => { const d = e.target.value || t, n = new URLSearchParams(sp); n.set('from', d); n.set('to', d); setSp(n, { replace: true }); keep('veg-report:' + key, { ...Object.fromEntries(FKEYS.map(a => [a, n.get(a) || ''])) }); }} /></label>
        </>}
        {dated && !ONE_DAY.includes(key) && <>
          <div className="filters" role="group" aria-label="Range">{[['today', L('Today', 'இன்று'), [t, t]], ...presets(t).slice(0, 2)].map(([k, txt, [a, b]]) => <button key={k} type="button" aria-pressed={f.from === a && f.to === b} onClick={() => { const n = new URLSearchParams(sp); n.set('from', a); n.set('to', b > t ? t : b); setSp(n, { replace: true }); }}>{txt}</button>)}</div>
          <label className="field">{L('From', 'முதல்')}<input type="date" value={f.from} max={f.to} onChange={e => set('from', e.target.value)} /></label>
          <label className="field">{L('To', 'வரை')}<input type="date" value={f.to} min={f.from} max={maxDay} onChange={e => set('to', e.target.value)} /></label>
        </>}
        {F.item.includes(key) && items.data && <div className="fwide"><ItemPicker ctx={ctx} items={[{ id: '', name: L('All vegetables', 'அனைத்தும்'), variety: '' }, ...items.data.items]} value={f.itemId} onChange={v => set('item', v)} label={L('Vegetable', 'காய்கறி')} /></div>}
        {F.vendor.includes(key) && <div className="fwide"><PartyPicker ctx={ctx} kind={key === 'transport' ? 'transport' : 'supplier'} value={key === 'transport' ? sp.get('company') || '' : f.vendorId} allowAdd={false} onChange={v => set(key === 'transport' ? 'company' : 'vendor', v || '')} /></div>}
        {F.customer.includes(key) && <div className="fwide"><PartyPicker ctx={ctx} kind="customer" value={f.customerId} allowAdd={false} onChange={v => set('customer', v || '')} /></div>}
        {F.area.includes(key) && <label className="field">{L('Area', 'பகுதி')}<select value={f.area} onChange={e => set('area', e.target.value)}><option value="">{L('All areas', 'அனைத்து பகுதிகள்')}</option>
          {f.area && !areas.some(a => a.toUpperCase() === f.area.toUpperCase()) && <option value={f.area}>{f.area}</option>}{areas.map(a => <option key={a} value={a}>{a}</option>)}</select></label>}
        {key === 'stoppedbuying' && <label className="field">{L('Days without buying (more than)', 'வாங்காத நாட்கள் (இதற்கு மேல்)')}<input type="number" min="0" max="365" inputMode="numeric" style={{ width: 90 }} value={sp.get('days') || '3'}
          onChange={e => { const v = e.target.value.replace(/\D/g, '').slice(0, 3); set('days', v === '' ? '' : String(Math.min(365, Number(v)))); }} /></label>}
        {F.letters.includes(key) && <div className="filters" role="group" aria-label="Names">
          <label className="field">{L('Names from', 'பெயர் முதல்')}<select value={f.nameFrom} onChange={e => set('nfrom', e.target.value)}><option value="">A</option>{AZ.slice(1).map(c => <option key={c} value={c}>{c}</option>)}</select></label>
          <label className="field">{L('to', 'வரை')}<select value={f.nameTo} onChange={e => set('nto', e.target.value)}><option value="">Z</option>{AZ.slice(0, -1).map(c => <option key={c} value={c}>{c}</option>)}</select></label></div>}
        {F.shop.includes(key) && <label className="field">{L('Shop no.', 'கடை எண்')}<input value={f.shopNo} onChange={e => set('shop', e.target.value.trim())} maxLength="20" /></label>}
        {F.grade.includes(key) && settings.data && <label className="field">{L('Quality', 'தரம்')}<select value={f.grade} onChange={e => set('grade', e.target.value)}><option value="">{L('All', 'அனைத்தும்')}</option>{settings.data.settings.grades.map(g => <option key={g}>{g}</option>)}</select></label>}
        {F.status[key] && <label className="field">{L('Status', 'நிலை')}<select value={f.status} onChange={e => set('status', e.target.value)}><option value="">{F.status[key] === PAID || key === 'allbatches' || RF.includes(key) ? L('All', 'அனைத்தும்') : L('Default', 'இயல்பு')}</option>{F.status[key].map(s => <option key={s} value={s}>{STATUS_WORD[s] || s}</option>)}</select></label>}
        <input className="fsearch" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Search these rows', 'தேடு')} aria-label="Search the report" />
        {(f.itemId || f.vendorId || f.customerId || f.shopNo || f.area || f.grade || f.status || f.nameFrom || f.nameTo || sp.get('company')) && <button type="button" className="btn sm" onClick={() => { const n = new URLSearchParams({ r: key, from: f.from, to: f.to }); setSp(n, { replace: true }); }}>{L('Clear filters', 'வடிகட்டி நீக்கு')}</button>}
      </div>
      <ErrorBox error={rep.error} retry={rep.reload} />
      {!r ? <Loading /> : <>
        {deletedArrivals.length > 0 && isVegAdmin() && <div className="panel no-print" style={{ borderColor: 'var(--bad, #b42318)', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <b>{L(`${deletedArrivals.length} deleted arrival(s) in this list`, `இந்த பட்டியலில் ${deletedArrivals.length} நீக்கிய வரவுகள்`)}: {deletedArrivals.map(x => x.arrival).join(', ')}</b>
          <button type="button" className="btn pri" onClick={restoreAll}>{L(`Restore all & edit (${deletedArrivals.length})`, `அனைத்தையும் மீட்டு திருத்து (${deletedArrivals.length})`)}</button></div>}
        {r.rows.length > 0 && <div className="acts no-print"><ExportBar L={L} make={() => exportTable(PRINT_SKIP[key] ? { ...rd, columns: rd.columns.filter(c => !PRINT_SKIP[key].includes(c.key)) } : rd, subtitleArea, { big: true, portrait: PORTRAIT.includes(key), dropEmpty: true, letterhead: (rep.data && rep.data.shop) || null, ...(NARROW_TEXT[key] ? { wideMm: NARROW_TEXT[key] } : {}) })} /><button type="button" className="btn sm" onClick={() => download(`veg-${key}-${t}.csv`, reportCsv(rd))}>CSV</button>{rep.loading && <span className="sub">{L('Updating…', 'புதுப்பிக்கிறது…')}</span>}</div>}
        <DataTable rows={rd.rows.map((x, i) => ({ ...x, _i: i }))} rowKey={x => x._i} onRow={F.drill[key] ? (x => { const [to, param, id] = F.drill[key]; const v = x['_' + id]; if (v) setSp({ r: to, [param]: v, from: f.from, to: f.to }, { replace: false }); }) : rd.rows.some(x => x._invoiceId) ? (x => { if (x._invoiceId) nav(vegPath.invoice(x._invoiceId)); }) : undefined}   /* a row of bills opens that bill: its items, payments and print */ columns={columns} totals={Object.keys(r.totals).length ? r.totals : null} pageSize={50} empty={key === 'arrivalcheck' ? L('No faults: every arrival in these dates agrees with its bills, stock and Pattis.', 'தவறு இல்லை: இந்த தேதிகளின் வரவுகள் பில், இருப்பு, பட்டியுடன் சரியாக உள்ளன.') : L('No records for these filters.', 'இந்த வடிகட்டிகளுக்கு பதிவுகள் இல்லை.')} />
      </>}
    </>
  );
}

// Today at a glance: what came in and went out, stock, dues, trays, and what is waiting for someone.
// The admin's figures for the counter's arrivals, from the records, with filters; each figure opens the records behind it.
export function ArrivalDashboard({ ctx }) {
  const { L } = ctx, t = ctx.data.today;
  const [f, setF] = useSticky('dash-filters', { from: t, to: t, vendorId: '', itemId: '', shopNo: '', status: '' });
  const items = useLoad(() => api('/veg/items'), []);
  const qs = `from=${f.from}&to=${f.to}&vendorId=${f.vendorId}&itemId=${f.itemId}&shopNo=${encodeURIComponent(f.shopNo)}&status=${f.status}`;
  const { data: d, error, reload } = useLoad(() => api('/veg/arrival-dashboard?' + qs), [qs]);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const reports = can(ctx, ...VEG_REPORTS), rq = `from=${f.from}&to=${f.to}${f.vendorId ? '&vendor=' + f.vendorId : ''}${f.itemId ? '&item=' + f.itemId : ''}${f.shopNo ? '&shop=' + encodeURIComponent(f.shopNo) : ''}`;
  const reg = extra => `/veg/arrival-register?${new URLSearchParams({ from: f.from, to: f.to, ...(f.vendorId ? { vendorId: f.vendorId } : {}), ...(f.itemId ? { itemId: f.itemId } : {}), ...(f.shopNo ? { shop: f.shopNo } : {}), ...extra })}`;
  return (
    <div className="panel">
      <div className="head"><h2>{L('Arrivals from the counter', 'கவுண்டர் வரவுகள்')}</h2></div>
      <div className="fbar ffilters">
        <label className="field">{L('From', 'முதல்')}<input type="date" value={f.from} max={f.to} onChange={e => set('from', e.target.value || t)} /></label>
        <label className="field">{L('To', 'வரை')}<input type="date" value={f.to} min={f.from} max={nextDay(t)} onChange={e => set('to', e.target.value || t)} /></label>
        <div className="fwide"><PartyPicker ctx={ctx} kind="supplier" value={f.vendorId} allowAdd={false} onChange={v => set('vendorId', v || '')} label={L('Vendor', 'விவசாயி')} /></div>
        {items.data && <div className="fwide"><ItemPicker ctx={ctx} items={[{ id: '', name: L('All vegetables', 'அனைத்தும்'), variety: '' }, ...items.data.items]} value={f.itemId} onChange={v => set('itemId', v || '')} label={L('Vegetable', 'காய்கறி')} /></div>}
        <label className="field">{L('Shop no.', 'கடை எண்')}<input value={f.shopNo} onChange={e => set('shopNo', e.target.value.trim())} maxLength="20" /></label>
        <label className="field">{L('Status', 'நிலை')}<select value={f.status} onChange={e => set('status', e.target.value)}><option value="">{L('All but drafts', 'வரைவு தவிர')}</option>{ENTRY.map(s => <option key={s} value={s}>{STATUS_WORD[s]}</option>)}</select></label>
      </div>
      <ErrorBox error={error} retry={reload} />
      {!d ? <Loading /> : <><div className="fstats">
        <Stat label={L("Today's arrivals", 'இன்றைய வரவுகள்')} value={d.todayArrivals.arrivals} hint={`${kg(d.todayArrivals.qtyMilli)} · ${inr(d.todayArrivals.valuePaise)}`} to={reg({ from: t, to: t })} />
        <Stat label={L('Waiting for approval', 'ஒப்புதலுக்கு காத்திருப்பவை')} value={d.pendingApprovals.arrivals} hint={d.pendingApprovals.oldest ? L(`oldest ${dateText(d.pendingApprovals.oldest)}`, dateText(d.pendingApprovals.oldest)) : ''} tone={d.pendingApprovals.arrivals ? 'neg' : ''}
          to={`/veg/arrival-register?status=submitted&from=${d.pendingApprovals.oldest || t}&to=${t}${f.vendorId ? '&vendorId=' + f.vendorId : ''}`} />
        <Stat label={L('Waiting to be billed', 'பில் செய்ய வேண்டியவை')} value={d.pendingBills.lines} hint={L(`lines of ${d.pendingBills.arrivals} arrivals · ${inr(d.pendingBills.valuePaise)}`, `${inr(d.pendingBills.valuePaise)}`)} tone={d.pendingBills.lines ? 'neg' : ''}
          to={'/veg/arrival-billing' + (f.vendorId ? '?vendorId=' + f.vendorId : '')} />
        <Stat label={L('Waiting for a Patti', 'பட்டிக்கு காத்திருப்பவை')} value={d.pendingPatti.lines} hint={L(`billed lines of ${d.pendingPatti.vendors} farmers · ${inr(d.pendingPatti.billedPaise)}`, inr(d.pendingPatti.billedPaise))} tone={d.pendingPatti.lines ? 'neg' : ''}
          to={'/veg/farmer-patti' + (f.vendorId ? '?vendorId=' + f.vendorId : '')} />
      </div><div className="fstats">
        <Stat label={L('Vegetable value', 'காய்கறி மதிப்பு')} value={inr(d.value.valuePaise)} hint={L(`${d.value.arrivals} arrivals · ${kg(d.value.qtyMilli)} · billed ${inr(d.value.billedValuePaise)}`, `${kg(d.value.qtyMilli)}`)}
          to={reports ? `/veg/reports?r=arrivals&${rq}${f.status ? '&status=' + f.status : ''}` : reg(f.status ? { status: f.status } : {})} />
        <Stat label={L('Payments', 'பணம்')} value={inr(d.payments.receivedPaise + d.payments.paidPaise)} hint={L(`received ${inr(d.payments.receivedPaise)} · paid ${inr(d.payments.paidPaise)}`, `${inr(d.payments.receivedPaise)} · ${inr(d.payments.paidPaise)}`)}
          to={reports ? `/veg/reports?r=collections&from=${f.from}&to=${f.to}${f.vendorId ? '&vendor=' + f.vendorId : ''}` : '/veg/payments'} />
        <Stat label={L('Owed to vendors', 'விவசாயிகளுக்கு நிலுவை')} value={inr(d.vendorsOutstanding.duePaise)} hint={L(`${d.vendorsOutstanding.vendors} vendors`, `${d.vendorsOutstanding.vendors} விவசாயிகள்`)}
          to={reports ? '/veg/reports?r=vendoroutstanding' + (f.vendorId ? '&vendor=' + f.vendorId : '') : '/veg/dues'} />
      </div></>}
    </div>
  );
}

// Earlier days' sales not yet in a Patti: a red banner at the top of the Dashboard, the farmers with the oldest day waiting first; each opens the Farmer Patti.
function PattiOverdue({ ctx }) {
  const { L } = ctx, { data } = useLoad(() => api('/veg/farmer-patti/overdue').catch(() => null), []), [open, setOpen] = useState(false);
  if (!data || !data.farmers.length) return null;
  const f = data.farmers, value = f.reduce((t, x) => t + x.valuePaise, 0), shown = open ? f : f.slice(0, 5);
  return (
    <div className="alert" role="alert" style={{ marginBottom: 14 }}>
      <b>{L(`Patti not done for earlier days: ${f.length} farmer(s), ${inr(value)} of sales up to ${dateText(data.upTo)}.`, `முந்தைய நாட்களுக்கு பட்டி போடவில்லை: ${f.length} விவசாயிகள், ${inr(value)}.`)}</b>{' '}
      <Link to="/veg/farmer-patti">{L('Open Farmer Patti', 'விவசாயி பட்டி திற')}</Link>
      <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>{shown.map(x => <li key={x.vendorId}>{x.farmerCode ? x.farmerCode + ' · ' : ''}<b>{x.farmer}</b>{x.place ? ` (${x.place})` : ''} — {L('from', 'முதல்')} <b>{dateText(x.oldestDate)}</b>{x.days > 1 ? ` · ${x.days} ${L('days', 'நாட்கள்')}` : ''} · {kg(x.qtyMilli)} · {inr(x.valuePaise)}</li>)}</ul>
      {f.length > 5 && <button type="button" className="btn sm ghost" style={{ marginTop: 6 }} onClick={() => setOpen(!open)}>{open ? L('Show fewer', 'குறைவாக') : L(`Show all ${f.length}`, `அனைத்தும் ${f.length}`)}</button>}
    </div>
  );
}
export function VegDashboard({ ctx }) {
  const { L } = ctx, { data, error, reload } = useLoad(() => api('/veg/dashboard'), []);
  if (!data) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  const d = data.today, s = data.stock, w = data.waiting, buy = can(ctx, 'veg', 'vegpurchase'), sell = can(ctx, 'veg', 'vegsell');
  const todo = [
    [w.draftPattis, L(`${w.draftPattis} Patti drafts to confirm`, `${w.draftPattis} பட்டி வரைவுகள்`), '/veg/pattis'],
    [w.dispatched, L(`${w.dispatched} deliveries on the way`, `${w.dispatched} அனுப்பியவை`), '/veg/distribution'],
    [w.toInvoice, L(`${w.toInvoice} deliveries to bill`, `${w.toInvoice} பில் போட வேண்டியவை`), '/veg/distribution'],
    [w.returnsToInspect, L(`${w.returnsToInspect} returns to inspect`, `${w.returnsToInspect} திரும்பியவை`), '/veg/returns']].filter(x => x[0]);
  return (
    <>
      <FinHead title={L('Vegetables', 'காய்கறிகள்')} sub={dateText(data.date)}>
        {buy && <Link className="btn" to="/veg/pattis/new">{L('+ New Patti', '+ புதிய பட்டி')}</Link>}
        {sell && <Link className="btn" to="/veg/distribution/new">{L('+ Delivery', '+ விநியோகம்')}</Link>}
        {sell && <Link className="btn pri" to="/veg/invoices/new">{L('+ New invoice', '+ புதிய பில்')}</Link>}
      </FinHead>
      <PattiOverdue ctx={ctx} />
      <ArrivalDashboard ctx={ctx} />
      <div className="fstats">
        <Stat label={L('Sold today', 'இன்று விற்பனை')} value={inr(d.salesPaise)} hint={L(`${d.invoices} invoices · ${kg(d.soldMilli)}`, `${d.invoices} பில் · ${kg(d.soldMilli)}`)} to="/veg/invoices" />
        <Stat label={L('Received today', 'இன்று வரவு')} value={inr(d.collected.total)} hint={MODES.filter(([k]) => d.collected[k]).map(([k, en]) => `${en} ${inr(d.collected[k])}`).join(' · ')} to="/veg/payments" tone="pos" />
        <Stat label={L('Bought today', 'இன்று வாங்கியது')} value={inr(d.purchasePaise)} hint={L(`${d.pattis} Pattis · ${kg(d.acceptedMilli)} · vendors ${inr(d.payablePaise)}`, `${d.pattis} பட்டி · ${kg(d.acceptedMilli)}`)} to="/veg/pattis" />
        <Stat label={L('Paid out · expenses', 'செலுத்தியது · செலவு')} value={inr(d.paidOutPaise + d.expensesPaise)} hint={L(`paid ${inr(d.paidOutPaise)} · expenses ${inr(d.expensesPaise)}`, `${inr(d.paidOutPaise)} · ${inr(d.expensesPaise)}`)} to="/veg/expenses" />
        <Stat label={L('Wastage today', 'இன்று வீண்')} value={kg(d.wastageMilli)} hint={inr(d.wastagePaise) + L(' at cost', ' அடக்கம்')} to="/veg/wastage" tone={d.wastageMilli ? 'neg' : ''} />
      </div>
      <div className="fstats">
        <Stat label={L('Stock on hand', 'கையிருப்பு')} value={kg(s.availableMilli)} hint={L(`${s.batches} batches · ${inr(s.valuePaise)} at cost`, `${s.batches} பேட்ச் · ${inr(s.valuePaise)}`)} to="/veg/stock" />
        <Stat label={L('Carried from earlier days', 'முந்தைய நாள் இருப்பு')} value={kg(s.carriedMilli)} to="/veg/dayend" tone={s.carriedMilli ? 'neg' : ''} />
        <Stat label={L('Customers owe us', 'வாடிக்கையாளர் நிலுவை')} value={inr(data.dues.receivablePaise)} to="/veg/dues" tone="neg" />
        <Stat label={L('We owe vendors · transport', 'விவசாயி · போக்குவரத்து நிலுவை')} value={inr(data.dues.vendorsPaise + data.dues.transportPaise)} hint={`${inr(data.dues.vendorsPaise)} · ${inr(data.dues.transportPaise)}`} to="/veg/dues" />
        <Stat label={L('Trays', 'தட்டுகள்')} value={L(`${data.trays.physical} in hand`, `${data.trays.physical} கையில்`)} hint={L(`${data.trays.withCustomers} with customers`, `${data.trays.withCustomers} வாடிக்கையாளரிடம்`)} to="/veg/trays" />
      </div>
      {data.followUp && data.followUp.high > 0 && <div className="alert" role="alert" style={{ borderLeft: '6px solid #b42318' }}>
        <b>{L(`HIGH ALERT · ${data.followUp.high} customer${data.followUp.high === 1 ? '' : 's'} to follow up for money`, `அவசரம் · ${data.followUp.high} வாடிக்கையாளரிடம் பணம் வசூலிக்கவும்`)}</b> · {L('owing', 'நிலுவை')} {inr(data.followUp.highDuePaise)}
        <ul className="vtodo" style={{ margin: '6px 0' }}>{data.followUp.top.map(x => <li key={x.customerId}><Link to={vegPath.party(x.customerId)}><b>{x.customer}</b></Link>{x.phone ? ' · ' + x.phone : ''} — {inr(x.duePaise)} · {x.why}</li>)}</ul>
        <Link to="/veg/reports?r=followup">{L('Open the full follow-up list ›', 'முழு பட்டியல் ›')}</Link></div>}
      {data.stopped && data.stopped.high > 0 && <div className="alert" role="alert" style={{ borderLeft: '6px solid #b42318' }}>
        <b>{L(`HIGH ALERT · ${data.stopped.high} credit customer${data.stopped.high === 1 ? '' : 's'} stopped buying: no bill for over ${data.stopped.days} days and nothing paid since`, `அவசரம் · ${data.stopped.high} கடன் வாடிக்கையாளர்கள் ${data.stopped.days} நாட்களுக்கு மேல் வாங்கவில்லை, பணமும் தரவில்லை`)}</b> · {L('owing', 'நிலுவை')} {inr(data.stopped.highDuePaise)}
        {data.stopped.stopOn && <div><b className="neg">{L('Credit billing is stopped for them until they pay.', 'பணம் செலுத்தும் வரை கடன் பில் நிறுத்தப்பட்டுள்ளது.')}</b></div>}
        <ul className="vtodo" style={{ margin: '6px 0' }}>{data.stopped.top.map(x => <li key={x.customerId}><Link to={vegPath.party(x.customerId)}><b>{x.customer}</b></Link>{x.phone ? ' · ' + x.phone : ''} — {inr(x.duePaise)} · {L(`last bill ${dateText(x.lastBill)} (${x.daysSinceBill} days)`, `கடைசி பில் ${dateText(x.lastBill)} (${x.daysSinceBill} நாள்)`)}</li>)}</ul>
        <Link to="/veg/credit-stopped">{L('Open Credit stopped buying ›', 'முழு பட்டியல் ›')}</Link></div>}
      {todo.length > 0 && <div className="panel"><h2>{L('Waiting for you', 'செய்ய வேண்டியவை')}</h2><ul className="vtodo">{todo.map(([, txt, to]) => <li key={txt}><Link to={to}>{txt} ›</Link></li>)}</ul></div>}
      <div className="grid g2">
        {/* Load stock: what is left on the load invoices, by vegetable (Mudakku apart), oldest load first; older than today in red. */}
        <div className="panel"><h2>{L('Stock by vegetable (Load stock)', 'காய்கறி வாரி இருப்பு (சரக்கு)')}</h2>
          {data.loadStock && data.loadStock.items.length ? <>
            <p className="sub">{L(`Left: ${data.loadStock.boxes} boxes · ${data.loadStock.bags} bags · ${kg(data.loadStock.kgMilli)}`, `மீதம்: ${data.loadStock.boxes} பெட்டி · ${data.loadStock.bags} பை · ${kg(data.loadStock.kgMilli)}`)}{data.loadStock.valuePaise ? ` · ${L('at basic price', 'அடிப்படை விலையில்')} ${inr(data.loadStock.valuePaise)}` : ''}</p>
            <DataTable rows={data.loadStock.items.map(x => ({ ...x, id: x.key }))} pageSize={10} footer={false} columns={[
              { key: 'itemName', label: L('Vegetable', 'காய்கறி'), render: x => <>{x.itemName}{x.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''}</> },
              { key: 'boxes', label: L('Boxes', 'பெட்டி'), type: 'num', render: x => x.boxes || '' }, { key: 'bags', label: L('Bags', 'பை'), type: 'num', render: x => x.bags || '' },
              { key: 'kgMilli', label: L('Kg', 'கிலோ'), type: 'num', render: x => (x.kgMilli + x.looseMilli ? kg(x.kgMilli + x.looseMilli) : '') },
              { key: 'oldest', label: L('Oldest load', 'பழைய சரக்கு'), type: 'date', render: x => <span className={x.ageDays > 0 ? 'neg' : ''}>{dateText(x.oldest)}{x.ageDays > 0 ? ` (${x.ageDays}d)` : ''}</span> },
              { key: 'valuePaise', label: L('At basic price', 'அடிப்படை விலை'), type: 'money' }]} />
            <Link to="/veg/load-stock">{L('Open Load stock ›', 'சரக்கு இருப்பு ›')}</Link></>
            : <Empty title={L('Nothing left in Load stock.', 'சரக்கு இருப்பு இல்லை.')}><Link to="/veg/load-invoices">{L('Load invoice', 'சரக்கு பில்')}</Link></Empty>}
        </div>
        <div className="panel"><h2>{L('Needs attention', 'கவனிக்க வேண்டியவை')}</h2>
          {!s.low.length && !s.old.length ? <p className="sub">{L('No low or old stock.', 'குறைவான / பழைய இருப்பு இல்லை.')}</p> : <ul className="vtodo">
            {s.low.map(x => <li key={'l' + x.itemId}><span className="fbadge bad">{L('Low', 'குறைவு')}</span> {x.itemName}: {kg(x.availableMilli)} ({L('minimum', 'குறைந்தபட்சம்')} {kg(x.lowStockMilli)})</li>)}
            {s.old.map(x => <li key={'o' + x.id}><Link to={'/veg/stock/' + x.id}><span className="fbadge gold">{L(`${x.ageDays} days`, `${x.ageDays} நாள்`)}</span> {x.batchNo} · {x.itemName}: {kg(x.availableMilli)}</Link></li>)}
          </ul>}
        </div>
      </div>
    </>
  );
}
