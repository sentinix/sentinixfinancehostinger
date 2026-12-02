import React, { useEffect, useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import SearchSelect from '../components/SearchSelect.jsx';
import { useLoad, DataTable, FinHead, Tabs, ErrorBox, Loading, Figures, Stat } from '../finance/ui.jsx';
import { inr, dateText } from '../finance/fin.js';
import { kg, invoicePreview, MODES, vegPath, batchLabel, qtyField, rupeeField, toMilli, toPaise, requestId, partyLabel, lineAmount, doubleBillGroups } from './veg.js';
import BillSheet from './BillSheet.jsx';
import { requestChange, deleteWithLinks, useRequestsFor, deleteOwnOrAsk, ownToday } from './VegChanges.jsx';
import { Status, can, Range, PartyPicker, ItemPicker, PaySheet, askReason, ReasonSheet, enterNext, focusInRow, usePrintPage, BILL_PAGE, WhatsAppPdf } from './parts.jsx';
import BackLink from '../components/BackLink.jsx';

// Vegetables wholesale: invoices, deliveries (distribution) and returns.

const SELLER = ctx => can(ctx, 'veg', 'vegsell');
const blankRow = () => ({ key: Math.random().toString(36).slice(2), itemId: '', batchId: '', qty: '', rate: '', discount: '', trays: '' });

// What the forms need: vegetables, stock by vegetable and batch, settings, today's rates and this customer's last rates.
function useSellData(ctx, customerId) {
  const items = useLoad(() => api('/veg/items'), []), stock = useLoad(() => api('/veg/stock'), []), settings = useLoad(() => api('/veg/settings'), []);
  const rates = useLoad(() => api('/veg/rates' + (customerId ? '?customerId=' + customerId : '')), [customerId]);
  const ready = items.data && stock.data && settings.data && rates.data;
  const left = ready ? Object.fromEntries(stock.data.items.map(x => [x.itemId, x.availableMilli])) : {};
  const rateFor = itemId => { const r = rates.data; if (!r) return ''; if (r.lastForCustomer[itemId] && r.lastForCustomer[itemId].date === ctx.data.today) return rupeeField(r.lastForCustomer[itemId].ratePaise); if (r.rates[itemId] != null) return rupeeField(r.rates[itemId]); return r.lastForCustomer[itemId] ? rupeeField(r.lastForCustomer[itemId].ratePaise) : ''; };
  return { ready, items, stock, settings, rates, left, rateFor, error: items.error || stock.error || settings.error || rates.error };
}

// Rows of vegetables with an optional batch (oldest first otherwise), quantity and, for an invoice, rate and discount. Enter on the last box adds a row.
function Rows({ ctx, d, rows, setRows, priced, trays }) {
  const { L } = ctx, s = d.settings.data.settings;
  const set = (i, k, v) => setRows(rs => {
    const n = rs.map((r, j) => (j === i ? { ...r, [k]: v, ...(k === 'itemId' ? { batchId: '', rate: priced && !r.rate ? d.rateFor(v) : r.rate } : {}) } : r));
    return i === n.length - 1 && n[i].itemId ? [...n, blankRow()] : n;
  });
  const next = i => e => { if (e.key === 'Enter') { e.preventDefault(); if (i === rows.length - 1) setRows(rs => [...rs, blankRow()]); setTimeout(() => { const el = document.querySelectorAll('.vsell .vrow:not(.vhead)')[i + 1]; if (el) { const inp = el.querySelector('input'); if (inp) inp.focus(); } }, 30); } };
  const batchesOf = itemId => d.stock.data.batches.filter(b => b.itemId === itemId && b.availableMilli > 0);
  return (
    <div className="vrows">
      <div className={'vrow vhead' + (priced ? '' : ' vplain')} aria-hidden="true"><span>{L('Vegetable', 'காய்கறி')}</span><span>{L('Batch', 'பேட்ச்')}</span><span>{L('kg', 'கிலோ')}</span>
        {priced ? <><span>{L('Rate ₹/kg', 'விலை ₹/கிலோ')}</span><span>{L('Discount ₹', 'தள்ளுபடி ₹')}</span><span>{L('Amount', 'தொகை')}</span></> : trays ? <span>{L('Trays', 'தட்டுகள்')}</span> : null}<span /></div>
      {rows.map((r, i) => {
        const q = toMilli(r.qty), rate = toPaise(r.rate), gross = q && rate != null ? Math.floor((q * rate + 500) / 1000) : null;
        return (
          <div className={'vrow' + (priced ? '' : ' vplain')} key={r.key}>
            <ItemPicker ctx={ctx} items={d.items.data.items} value={r.itemId} onChange={v => { set(i, 'itemId', v); if (v) focusInRow('.vsell .vrow:not(.vhead)', i, 'input[aria-label="kg"]'); }} stock={d.left} ariaLabel={`Vegetable ${i + 1}`} />
            <SearchSelect L={L} ariaLabel={`Batch ${i + 1}`} value={r.batchId} onChange={v => set(i, 'batchId', v)} emptyLabel={s.batchAllocation === 'manual' ? L('Choose a batch', 'பேட்ச் தேர்வு') : L('Oldest first (FIFO)', 'பழையது முதலில்')}
              options={batchesOf(r.itemId).map(b => ({ value: b.id, label: batchLabel(b, inr) }))} />
            <input aria-label="kg" placeholder={L('kg', 'கிலோ')} inputMode="decimal" value={r.qty} onChange={e => set(i, 'qty', e.target.value)} onKeyDown={priced || trays ? undefined : next(i)} />
            {priced ? <>
              <input aria-label="Rate" placeholder={L('Rate ₹/kg', 'விலை ₹/கிலோ')} inputMode="decimal" value={r.rate} onChange={e => set(i, 'rate', e.target.value)} onKeyDown={next(i)} />
              <input aria-label="Discount" placeholder={L('Discount ₹', 'தள்ளுபடி ₹')} inputMode="decimal" value={r.discount} onChange={e => set(i, 'discount', e.target.value)} />
              <div className="vamt"><b className="num">{gross == null ? '–' : inr(gross - (toPaise(r.discount) || 0))}</b>{r.itemId && <small>{L('in stock', 'இருப்பு')} {kg(d.left[r.itemId] || 0)}</small>}</div>
            </> : trays ? <input aria-label="Trays" placeholder={L('Trays', 'தட்டுகள்')} inputMode="numeric" value={r.trays} onChange={e => set(i, 'trays', e.target.value)} onKeyDown={next(i)} /> : null}
            <button type="button" className="btn sm ghost" aria-label={`Remove row ${i + 1}`} onClick={() => setRows(rs => (rs.length > 1 ? rs.filter((_, j) => j !== i) : [blankRow()]))}>✕</button>
          </div>);
      })}
      <button type="button" className="btn sm" onClick={() => setRows(rs => [...rs, blankRow()])}>+ {L('Add row', 'வரி சேர்')}</button>
    </div>
  );
}

// Payment taken with an invoice: amount, mode and reference. Credit = nothing taken now.
function PayNow({ ctx, pay, setPay, total }) {
  const { L } = ctx;
  return (
    <div className="grid g2">
      <label className="field">{L('Received now (₹)', 'இப்போது வரவு (₹)')}<input className="big" inputMode="decimal" value={pay.paid} onChange={e => setPay({ ...pay, paid: e.target.value })} placeholder={L('0 = on credit', '0 = கடன்')} />
        <button type="button" className="btn sm" style={{ marginTop: 6, alignSelf: 'flex-start' }} onClick={() => setPay({ ...pay, paid: String(total / 100) })}>{L('Paid in full', 'முழுத் தொகை')}</button></label>
      <div className="field"><span>{L('How', 'எப்படி')}</span><div className="filters" role="group" aria-label="Mode">{MODES.map(([k, en, ta]) => <button type="button" key={k} aria-pressed={pay.mode === k} onClick={() => setPay({ ...pay, mode: k })}>{L(en, ta)}</button>)}</div>
        <input aria-label="Reference" placeholder={L('UPI / cheque ref', 'குறிப்பு எண்')} value={pay.reference} onChange={e => setPay({ ...pay, reference: e.target.value })} maxLength="80" /></div>
    </div>
  );
}

// Extra charges billed to the customer (coolie, delivery).
function Charges({ ctx, charges, setCharges }) {
  const { L } = ctx;
  return (<>
    {charges.map((c, i) => <div className="vcharge vcharge2" key={c.key}><input aria-label="Charge" placeholder={L('Coolie, delivery…', 'கூலி, டெலிவரி…')} value={c.label} onChange={e => setCharges(cs => cs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
      <input aria-label="Amount" inputMode="decimal" placeholder="₹" value={c.amount} onChange={e => setCharges(cs => cs.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
      <button type="button" className="btn sm ghost" onClick={() => setCharges(cs => cs.filter((_, j) => j !== i))} aria-label="Remove charge">✕</button></div>)}
    <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setCharges(cs => [...cs, { key: Math.random(), label: '', amount: '' }])}>+ {L('Add charge', 'கட்டணம் சேர்')}</button>
  </>);
}

// Taking more than is in stock: only an approver, only when Settings allow, always with a reason.
function Override({ ctx, settings, value, setValue }) {
  const { L } = ctx;
  if (!settings.allowNegativeStock || !can(ctx, 'vegapprove')) return null;
  return (<>
    <label className="check"><input type="checkbox" checked={value.override} onChange={e => setValue({ ...value, override: e.target.checked })} /><span><b>{L('Allow below zero stock', 'பூஜ்ஜியத்திற்கு கீழ் அனுமதி')}</b><small>{L('Approver only; the movement is marked.', 'அனுமதியாளர் மட்டும்.')}</small></span></label>
    {value.override && <label className="field">{L('Reason', 'காரணம்')}<input value={value.overrideReason} onChange={e => setValue({ ...value, overrideReason: e.target.value })} minLength="5" /></label>}
  </>);
}

// ---------------- Invoices

export function InvoiceForm({ ctx }) {
  const { L } = ctx, nav = useNavigate(), params = new URLSearchParams(window.location.search);
  const [customerId, setCustomerId] = useState(params.get('customer') || ''), [date, setDate] = useState(ctx.data.today);
  const d = useSellData(ctx, customerId);
  const [rows, setRows] = useState([blankRow(), blankRow()]), [discount, setDiscount] = useState(''), [charges, setCharges] = useState([]), [trays, setTrays] = useState(''), [note, setNote] = useState('');
  const [pay, setPay] = useState({ paid: '', mode: 'cash', reference: '' }), [ov, setOv] = useState({ override: false, overrideReason: '' }), [rid, setRid] = useState(requestId), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  if (!SELLER(ctx)) return <p className="note">{L('Invoicing needs the Vegetables selling permission.', 'பில்லுக்கு அனுமதி தேவை.')}</p>;
  if (!d.ready) return d.error ? <ErrorBox error={d.error} /> : <Loading />;
  const s = d.settings.data.settings, f = invoicePreview(rows, { discount, charges, taxPct: s.taxEnabled ? s.taxRatePct : 0, roundOff: s.roundOff, left: ov.override ? null : d.left });
  const submit = async e => {
    e.preventDefault(); setErr('');
    if (!customerId) { setErr(L('Choose the customer (or + Add Customer)', 'வாடிக்கையாளரைத் தேர்வு செய்யவும்')); return; }
    if (f.errors.length) { setErr(f.errors[0]); return; }
    setBusy(true);
    try {
      const inv = await api('/veg/invoices', 'POST', { customerId, date, lines: f.lines.map(l => ({ itemId: l.itemId, batchId: l.batchId || undefined, qty: l.qty, rate: l.rate, discount: l.discount })), discount, charges: charges.filter(c => c.amount !== ''),
        trays, note, ...pay, ...ov, requestId: rid });
      ctx.toast(inv.mergedFrom ? L(`${inv.mergedFrom} added to ${inv.invoiceNo} (one bill per customer per day) · ${inr(inv.totalPaise)}`, `${inv.mergedFrom} → ${inv.invoiceNo} (ஒரு நாளுக்கு ஒரு பில்)`) : `${inv.invoiceNo} · ${inr(inv.totalPaise)}`); setRid(requestId()); nav(vegPath.invoice(inv.id));
    } catch (x) { setErr(x.message); setBusy(false); d.stock.reload(); }
  };
  return (
    <form className="vsell" onSubmit={submit} onKeyDown={enterNext}>
      <BackLink backLabel={L('‹ Back', '‹ பின்செல்')} className="fback" to="/veg/invoices">‹ {L('Invoices', 'பில்கள்')}</BackLink>
      <FinHead title={L('New invoice', 'புதிய பில்')} sub={L('Stock comes out of the oldest batch first unless you choose one. The rate is this customer\'s rate today.', 'பேட்ச் தேர்வு இல்லையெனில் பழையது முதலில்.')} />
      <div className="panel"><div className="grid g2">
        <PartyPicker ctx={ctx} kind="customer" value={customerId} onChange={setCustomerId} />
        <label className="field">{L('Date', 'தேதி')}<input type="date" value={date} max={ctx.data.today} onChange={e => setDate(e.target.value)} /></label>
      </div></div>
      <div className="panel"><h2>{L('Vegetables', 'காய்கறிகள்')}</h2><Rows ctx={ctx} d={d} rows={rows} setRows={setRows} priced /></div>
      <div className="panel">
        <div className="grid g2">
          <label className="field">{L('Invoice discount (₹)', 'பில் தள்ளுபடி (₹)')}<input inputMode="decimal" value={discount} onChange={e => setDiscount(e.target.value)} /></label>
          <label className="field">{L('Trays given', 'கொடுத்த தட்டுகள்')}<input inputMode="numeric" value={trays} onChange={e => setTrays(e.target.value)} /></label>
        </div>
        <Charges ctx={ctx} charges={charges} setCharges={setCharges} />
        <Figures items={[[L('Subtotal', 'கூட்டுத்தொகை'), inr(f.subtotalPaise)], [L('Discount', 'தள்ளுபடி'), inr(f.discountPaise)], ...(f.taxPaise ? [[`${s.taxLabel} ${s.taxRatePct}%`, inr(f.taxPaise)]] : []), [L('Charges', 'கட்டணம்'), inr(f.chargesPaise)],
          ...(f.roundOffPaise ? [[L('Round-off', 'முழுமையாக்கல்'), inr(f.roundOffPaise)]] : []), [L('Total', 'மொத்தம்'), inr(f.totalPaise)], [L('On credit', 'கடன்'), inr(Math.max(0, f.totalPaise - (toPaise(pay.paid) || 0))), 'neg']]} />
        <PayNow ctx={ctx} pay={pay} setPay={setPay} total={f.totalPaise} />
        <label className="field">{L('Note', 'குறிப்பு')}<input value={note} onChange={e => setNote(e.target.value)} maxLength="200" /></label>
        <Override ctx={ctx} settings={s} value={ov} setValue={setOv} />
        {err && <div className="alert" role="alert">{f.errors.length ? f.errors[0] : err}</div>}
        <div className="acts"><button className="btn pri big" disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save invoice', 'பில் சேமி') + ' ' + inr(f.totalPaise)}</button></div>
      </div>
    </form>
  );
}

// Many customer bills printed in one go, each on its own page, in the order of the list.
function BulkInvoiceSheet({ ctx, ids, onBack }) {
  const { L } = ctx, [list, setList] = useState(null), [err, setErr] = useState('');
  usePrintPage(BILL_PAGE);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const out = [];
        for (let n = 0; n < ids.length; n += 5) out.push(...await Promise.all(ids.slice(n, n + 5).map(id => api('/veg/invoices/' + id))));   // five at a time
        if (live) setList(out.filter(x => x.status === 'posted'));
      } catch (x) { if (live) setErr(x.message); }
    })();
    return () => { live = false; };
  }, [ids]);
  // Printed like the bulk Patti: one print job, each bill in its own page holder (the page break and the page on the holder, the bill drawn inside it).
  return (
    <>
      <div className="acts no-print"><button className="btn" onClick={onBack}>‹ {L('Back', 'பின்')}</button>
        <button className="btn pri" disabled={!list || !list.length} onClick={() => window.print()}>{L('Print', 'அச்சிடு')}{list ? ` (${list.length})` : ''}</button></div>
      {err ? <div className="alert" role="alert">{err}</div> : !list ? <Loading /> : !list.length ? <p className="note">{L('Nothing to print: the chosen bills are cancelled.', 'அச்சிட எதுவும் இல்லை.')}</p>
        : <div className="vi-bulk">{list.map(i => <div key={i.id} className="vi-holder"><div className="panel vinvoice"><BillSheet i={i} L={L} /></div></div>)}</div>}
    </>
  );
}

export function InvoiceList({ ctx }) {
  const { L } = ctx, nav = useNavigate(), t = ctx.data.today;
  const [range, setRange] = useSticky('selling-range-a', { from: t, to: t }), [q, setQ] = useState('');
  const { data, error, reload } = useLoad(() => api(`/veg/invoices?from=${range.from}&to=${range.to}&q=${encodeURIComponent(q)}`), [range.from, range.to, q]);
  const [sel, setSel] = useState(() => new Set()), [bulk, setBulk] = useState(false);
  const printable = data ? data.invoices.filter(i => i.status === 'posted') : [], chosen = printable.filter(i => sel.has(i.id)).map(i => i.id);
  // Deleted bills are not listed (kept in the records for the activity log); Show deleted lists them for a look back.
  const [showDel, setShowDel] = useState(false), deletedCount = data ? data.invoices.length - printable.length : 0, shown = data ? (showDel ? data.invoices : printable) : [];
  const flip = id => setSel(x => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  // Double bills: more than one live bill of the same customer on the same date (CASH BILL aside). They are highlighted, each customer's with a Merge button.
  const dupGroups = React.useMemo(() => doubleBillGroups(printable), [printable]), dupIds = React.useMemo(() => new Set(dupGroups.flatMap(g => g.ids)), [dupGroups]);
  // An approver deletes the ticked bills together (each as its own Delete: its stock back, money received reversed, a Patti paying for its sales stays). The
  // arrivals stay: their vegetables go back to Billing, to be billed again.
  const [deleting, setDeleting] = useState(false);
  // Merge: the chosen bills of one customer and one day made into one (the lowest number keeps them all; the others are marked merged).
  const mergeMany = async (ids = sel) => {
    const list = printable.filter(i => ids.has(i.id));
    if (new Set(list.map(i => i.customerId)).size > 1 || new Set(list.map(i => i.date)).size > 1) { ctx.toast(L('Choose bills of one customer and one day to merge', 'ஒரே வாடிக்கையாளர், ஒரே நாள் பில்களைத் தேர்வு செய்யவும்')); return; }
    if (!window.confirm(L(`Merge ${list.map(i => i.invoiceNo).join(', ')} (${inr(list.reduce((t, i) => t + i.totalPaise, 0))}) into one bill?`, `${list.length} பில்களை ஒரே பில்லாக இணைக்கவா?`))) return;
    setDeleting(true);
    try { const m = await api('/veg/invoices/merge', 'POST', { ids: list.map(i => i.id) }); ctx.toast(L(`Merged into ${m.invoiceNo} · ${inr(m.totalPaise)}`, `${m.invoiceNo} ஆக இணைக்கப்பட்டது`)); setSel(new Set()); reload(); }
    catch (x) { ctx.toast(x.message); }
    setDeleting(false);
  };
  const deleteMany = () => {
    const list = printable.filter(i => sel.has(i.id));
    askReason(ctx, { title: L(`Delete ${list.length} bill(s)`, `${list.length} பில்களை நீக்கு`), confirmLabel: L('Delete', 'நீக்கு'), field: L('Why are they wrong?', 'ஏன் தவறு?'),
      children: <div className="sub"><p style={{ margin: '4px 0' }}><b>{list.map(i => i.invoiceNo).join(', ')}</b> · {inr(list.reduce((t, i) => t + i.totalPaise, 0))}</p>
        <p style={{ margin: '4px 0' }}>{L('Their stock goes back and money received on them is reversed. Only the bills are deleted. The arrivals are NOT deleted: their vegetables go back to Billing. A farmer\'s Patti that pays for their sales stays, and the next bill goes into the same Patti.', 'பில்கள் மட்டும் நீக்கப்படும்; இருப்பு திரும்பும்; பெற்ற தொகை ரத்தாகும். வரவுகள் நீக்கப்படாது: மீண்டும் பில்லிங்கிற்கு. விவசாயி பட்டி அப்படியே இருக்கும்.')}</p></div>,
      onConfirm: async reason => {
        setDeleting(true);
        const ok = [], bad = [];
        for (const i of list) { try { await api('/veg/delete', 'POST', { kind: 'invoice', id: i.id, reason }); ok.push(i.invoiceNo); } catch (x) { bad.push(`${i.invoiceNo}: ${x.message}`); } }
        setDeleting(false); setSel(new Set()); reload();
        ctx.toast((ok.length ? L(`Deleted ${ok.join(', ')}`, `நீக்கப்பட்டது: ${ok.join(', ')}`) : '') + (bad.length ? ` · ${L('Not deleted', 'நீக்கப்படவில்லை')}: ${bad.join('; ')}` : ''));
      } });
  };
  if (bulk) return <BulkInvoiceSheet ctx={ctx} ids={chosen} onBack={() => setBulk(false)} />;
  return (
    <>
      <FinHead title={L('Invoices', 'பில்கள்')} sub={data ? `${data.totals.invoices} · ${inr(data.totals.totalPaise)} · ${L('received', 'வரவு')} ${inr(data.totals.paidPaise)} · ${L('outstanding', 'நிலுவை')} ${inr(data.totals.balancePaise)}` : ''}>
        {SELLER(ctx) && <button className="btn pri big" onClick={() => nav('/veg/invoices/new')}>+ {L('New invoice', 'புதிய பில்')}</button>}
      </FinHead>
      <Range ctx={ctx} value={range} onChange={setRange}><input className="fsearch" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Invoice, customer, shop, vegetable', 'பில், வாடிக்கையாளர், கடை')} /></Range>
      <ErrorBox error={error} retry={reload} />
      {deletedCount > 0 && <div className="fbar no-print"><button className="btn sm ghost" onClick={() => setShowDel(v => !v)}>{showDel ? L('Hide deleted bills', 'நீக்கிய பில்களை மறை') : L(`Show deleted bills (${deletedCount})`, `நீக்கிய பில்கள் (${deletedCount})`)}</button></div>}
      {dupIds.size > 0 && <div className="fbar no-print dup-note"><span>⚠ {L(`${dupIds.size} bills are double (same customer, same date). They are highlighted.`, `${dupIds.size} பில்கள் இரட்டிப்பு (ஒரே வாடிக்கையாளர், ஒரே தேதி). மஞ்சளில் காட்டப்பட்டுள்ளன.`)}</span>
        <button className="btn sm" onClick={() => setSel(new Set(dupIds))}>{L('Select double bills', 'இரட்டை பில்களைத் தேர்வு செய்')}</button>
        <div style={{ flexBasis: '100%', display: 'grid', gap: 6 }}>{dupGroups.map(g => <div key={g.key} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <span><b>{g.customer}</b> · {dateText(g.date)} · {g.nos.join(', ')}</span>
          {can(ctx, 'vegapprove') && <button className="btn sm pri" disabled={deleting} onClick={() => mergeMany(new Set(g.ids))}>{L(`Merge ${g.ids.length} into one bill`, `${g.ids.length} பில்களை இணை`)}</button>}</div>)}</div></div>}
      {data && printable.length > 0 && <div className="fbar no-print"><span className="sub">{L('Print many bills at once:', 'பல பில்களை ஒரே நேரத்தில் அச்சிட:')}</span>
        <button className="btn sm" onClick={() => setSel(new Set(printable.map(i => i.id)))}>{L(`Select all (${printable.length})`, `அனைத்தும் (${printable.length})`)}</button>
        <button className="btn sm" disabled={!chosen.length} onClick={() => setSel(new Set())}>{L('Clear', 'அழி')}</button>
        <button className="btn sm pri" disabled={!chosen.length} onClick={() => setBulk(true)}>{L(`Print selected (${chosen.length})`, `தேர்ந்தவற்றை அச்சிடு (${chosen.length})`)}</button>
        {can(ctx, 'vegapprove') && <button className="btn sm" disabled={chosen.length < 2 || deleting} title={L('Bills of one customer and one day (arrival, Retail and Order bills) become one bill', 'ஒரே வாடிக்கையாளர், ஒரே நாள் பில்கள் (வரவு, சில்லறை, ஆர்டர்) ஒரே பில்லாகும்')} onClick={() => mergeMany()}>{L(`Merge selected (${chosen.length})`, `இணை (${chosen.length})`)}</button>}
        {can(ctx, 'vegapprove') && <button className="btn sm ghost" style={{ color: 'var(--bad, #b42318)' }} disabled={!chosen.length || deleting} onClick={deleteMany}>{deleting ? L('Deleting…', 'நீக்குகிறது…') : L(`Delete selected (${chosen.length})`, `தேர்ந்தவற்றை நீக்கு (${chosen.length})`)}</button>}</div>}
      {!data ? <Loading /> : <div className="panel"><DataTable rows={shown.map(i => (dupIds.has(i.id) ? { ...i, _className: 'dup-bill' } : i))} onRow={i => nav(vegPath.invoice(i.id))} empty={L('No invoices in these dates.', 'பில் இல்லை.')} columns={[
        { key: 'sel', label: L('Print', 'அச்சு'), nosort: true, render: i => (i.status !== 'posted' ? null : <input type="checkbox" aria-label={`Select ${i.invoiceNo}`} checked={sel.has(i.id)} onClick={e => e.stopPropagation()} onChange={() => flip(i.id)} />) },
        { key: 'invoiceNo', label: L('Invoice', 'பில்'), render: i => (dupIds.has(i.id) ? <>{i.invoiceNo} <span className="chip gold" title={L('Same customer, same date: merge', 'ஒரே வாடிக்கையாளர், ஒரே தேதி: இணைக்கவும்')}>{L('Double', 'இரட்டை')}</span></> : i.invoiceNo) }, { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'shopNo', label: L('Shop', 'கடை') }, { key: 'customer', label: L('Customer', 'வாடிக்கையாளர்') },
        { key: 'items', label: L('Vegetables', 'காய்கறிகள்'), nosort: true }, { key: 'totalPaise', label: L('Total', 'மொத்தம்'), type: 'money' }, { key: 'paidPaise', label: L('Received', 'வரவு'), type: 'money' },
        { key: 'balancePaise', label: L('Balance', 'மீதி'), type: 'money' }, { key: 'status', label: L('Status', 'நிலை'), render: i => <Status s={i.status !== 'posted' ? 'deleted' : i.balancePaise <= 0 ? 'paid' : i.paidPaise ? 'partial' : 'unpaid'} /> }]} /></div>}
    </>
  );
}

// An approver, or the one an approver allowed, changes the rates, discounts, charges and note of a bill. The kg and vegetables stay (their stock is taken); no reason is asked.
// Edit a posted bill, laid out like the Patti page: the bill's rows in a table, each with Edit (vegetable, kg, price, discount in place) and Remove (with Keep it),
// and "+ Add vegetable" (Enter on the price adds the row). Nothing is saved until Save changes: one change of the bill, in the activity log.
// The stock, the arrival it was billed from and the farmer's Patti follow (on the server).
// A Retail bill or an Order bill is changed on its own form (its farmer, arrival or load and boxes on each line), keeping its number.
// A bill merged from a Retail bill and other bills is changed on the invoice (Edit), not on the Retail bill form.
// Split a bill (an approver): the vegetables ticked go to a new bill of the same customer and day, with their stock and arrival lines; the money received, the less and trays stay.
function SplitSheet({ ctx, i, onDone }) {
  const { L } = ctx, [pick, setPick] = useState({}), n = i.lines.filter(l => pick[l.lineId]).length;
  return <ReasonSheet ctx={ctx} safe optional title={L('Split ', 'பிரி ') + i.invoiceNo} confirmLabel={L(`Make a new bill of ${n} row(s)`, `${n} வரிகளுக்கு புதிய பில்`)} field={L('Reason', 'காரணம்')}
    onConfirm={async why => {
      if (!n) throw new Error(L('Tick the vegetables for the new bill', 'புதிய பில்லுக்கான காய்கறிகளைத் தேர்வு செய்யவும்'));
      if (n === i.lines.length) throw new Error(L('Leave at least one vegetable on this bill', 'இந்த பில்லில் குறைந்தது ஒன்றை விடவும்'));
      const r = await api(`/veg/invoices/${i.id}/split`, 'POST', { lineIds: Object.keys(pick).filter(k => pick[k]), reason: why });
      ctx.toast(L(`${r.made.invoiceNo} made · ${i.invoiceNo} now ${inr(r.kept.totalPaise)}`, `${r.made.invoiceNo} உருவானது`)); onDone(r.made);
    }}>
    <p className="sub">{L('Tick the vegetables that go to a new bill (same customer and date). The money received, the less amount and the trays stay on this bill.', 'புதிய பில்லுக்குச் செல்லும் காய்கறிகளைத் தேர்வு செய்யவும்.')}</p>
    <div style={{ display: 'grid', gap: 6, margin: '8px 0' }}>{i.lines.map(l => <label key={l.lineId} className="check" style={{ display: 'flex', gap: 8, alignItems: 'center', margin: 0 }}>
      <input type="checkbox" checked={!!pick[l.lineId]} onChange={e => setPick(p => ({ ...p, [l.lineId]: e.target.checked }))} />
      <span>{l.itemName} · {kg(l.qtyMilli)} · {inr(l.netPaise != null ? l.netPaise : lineAmount(l.qtyMilli, l.ratePaise))}</span></label>)}</div>
  </ReasonSheet>;
}
// Pay for vegetables: the customer pays some vegetables of the bill now (cash, usually) and keeps the rest on credit. Tick the vegetables: the amount is theirs;
// the receipt names them and the bill marks them paid. Each vegetable is paid once; the rest of the bill stays in the customer's balance.
function LinePaySheet({ ctx, i, onDone }) {
  const { L } = ctx, open = i.lines.filter(l => !l.paidBy), [pick, setPick] = useState({}), [mode, setMode] = useState('cash'), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [rid] = useState(requestId);
  const amt = l => (l.netPaise != null ? l.netPaise : lineAmount(l.qtyMilli, l.ratePaise)), chosen = open.filter(l => pick[l.lineId]), sum = chosen.reduce((t, l) => t + amt(l), 0);
  const [typed, setTyped] = useState(''), p = String(typed).trim() ? toPaise(typed) : sum, over = p > i.balancePaise;
  const save = async e => { e.preventDefault(); setErr('');
    if (!chosen.length) return setErr(L('Tick the vegetables paid now', 'இப்போது செலுத்திய காய்கறிகளைத் தேர்வு செய்யவும்'));
    if (!(p > 0) || over) return setErr(over ? L(`That is more than the bill still owes (${inr(i.balancePaise)})`, `பில் நிலுவையை விட அதிகம் (${inr(i.balancePaise)})`) : L('Enter the amount', 'தொகையை உள்ளிடவும்'));
    setBusy(true);
    try { const r = await api('/veg/payments', 'POST', { kind: 'in', partyId: i.customerId, invoiceId: i.id, lineIds: chosen.map(l => l.lineId), amount: String(p / 100), mode, date: ctx.data.today, requestId: rid });
      ctx.toast(`${r.no} · ${inr(r.amountPaise)} · ${chosen.map(l => l.itemName).join(', ')}`); ctx.closeSheet(); onDone(); }
    catch (x) { setErr(x.message); setBusy(false); } };
  return <form className="fsheet" onSubmit={save}>
    <h2>{L('Pay for vegetables', 'காய்கறிக்கு பணம்')} · {i.invoiceNo}</h2>
    <p className="sub">{L('Tick the vegetables the customer pays for now. The rest of the bill stays on credit.', 'இப்போது பணம் தரும் காய்கறிகளைத் தேர்வு செய்யவும். மீதி கடனாக இருக்கும்.')} {L('Bill still owes', 'பில் நிலுவை')} <b>{inr(i.balancePaise)}</b></p>
    <div style={{ display: 'grid', gap: 6, margin: '8px 0' }}>{i.lines.map(l => <label key={l.lineId} className="check" style={{ display: 'flex', gap: 8, alignItems: 'center', margin: 0, opacity: l.paidBy ? 0.55 : 1 }}>
      <input type="checkbox" disabled={!!l.paidBy} checked={!!l.paidBy || !!pick[l.lineId]} onChange={e => { setPick(x => ({ ...x, [l.lineId]: e.target.checked })); setTyped(''); }} />
      <span>{l.itemName} · {kg(l.qtyMilli)} · <b>{inr(amt(l))}</b>{l.paidBy ? ` · ${L('paid', 'செலுத்தியது')} (${l.paidBy})` : ''}</span></label>)}</div>
    <label className="field">{L('Amount (₹)', 'தொகை (₹)')}<input className="big" inputMode="decimal" value={typed !== '' ? typed : sum ? String(sum / 100) : ''} onChange={e => setTyped(e.target.value)} /></label>
    <div className="filters" role="group" aria-label="Mode">{MODES.filter(([k]) => k !== 'deduction').map(([k, en, ta]) => <button type="button" key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>{L(en, ta)}</button>)}</div>
    {err && <div className="alert" role="alert">{err}</div>}
    <div className="acts"><button className="btn pri" disabled={busy || !chosen.length}>{L(`Receive ${inr(p || 0)}`, `${inr(p || 0)} வரவு`)}</button><button type="button" className="btn" onClick={() => ctx.closeSheet()}>{L('Cancel', 'ரத்து')}</button></div>
  </form>;
}
// The Super Admin corrects the date of any bill (an earlier day, paid, Retail or Order): its stock, trays and the money received with it on its day move too.
function BillDateSheet({ ctx, i, onDone }) {
  const { L } = ctx, [date, setDate] = useState(i.date);
  return <ReasonSheet ctx={ctx} safe title={L('Change the date of ', 'தேதி மாற்று ') + i.invoiceNo} confirmLabel={L('Change date', 'தேதி மாற்று')} field={L('Why is the date wrong?', 'ஏன் தேதி தவறு?')}
    onConfirm={async why => { if (date === i.date) throw new Error(L('Choose another date', 'வேறு தேதியைத் தேர்வு செய்யவும்')); await api(`/veg/invoices/${i.id}/date`, 'POST', { date, reason: why }); ctx.toast(L('Bill date changed', 'பில் தேதி மாற்றப்பட்டது')); onDone(); }}>
    <p className="sub">{L('Now', 'இப்போது')}: <b>{dateText(i.date)}</b>. {L('The stock, trays and the money received with the bill on its day move with it. Not after money received on a later day or a goods return, nor before the arrival came.', 'இருப்பு, தட்டு, அன்றே பெற்ற பணம் கூட மாறும்.')}</p>
    <label className="field">{L('New bill date', 'புதிய பில் தேதி')}<input type="date" value={date} max={ctx.data.today} onChange={e => setDate(e.target.value || i.date)} required /></label>
  </ReasonSheet>;
}
const ownForm = i => (i.mergedMixed ? '' : i.note === 'Retail bill' ? '/veg/retail-bill?edit=' + i.id : i.note === 'Order bill' ? '/veg/order-bill?edit=' + i.id : '');
function InvoiceEdit({ ctx, i, onDone }) {
  const { L } = ctx, items = useLoad(() => api('/veg/items'), []);
  const nameOf = id => { const x = items.data && items.data.items.find(y => y.id === id); return x ? x.name + (x.variety ? ' · ' + x.variety : '') : ''; };
  const orig = l => ({ lineId: l.lineId, itemId: l.itemId, qty: qtyField(l.qtyMilli), rate: rupeeField(l.ratePaise), discount: l.discountPaise ? rupeeField(l.discountPaise) : '' });
  const [rows, setRows] = useState(() => i.lines.map(orig)), [gone, setGone] = useState({}), [adds, setAdds] = useState([]), [fix, setFix] = useState(null);   // fix: the row open for Edit ('l:'+lineId or 'a:'+index)
  const [open, setOpen] = useState(false), [nf, setNf] = useState({ itemId: '', qty: '', rate: '' });
  const [cashBill, setCashBill] = useState(false), [payMode, setPayMode] = useState('cash'), isCash = !!(i.customer && i.customer.shopNo === 'CASH');   // make it a CASH BILL, paid in full now
  const [billDate, setBillDate] = useState(i.date), [buyer, setBuyer] = useState(i.customerId || ''), [discount, setDiscount] = useState(i.discountPaise ? rupeeField(i.discountPaise) : ''), [note, setNote] = useState(i.note || ''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const setRow = (k, v) => setRows(r => r.map((x, j) => (j === k ? { ...x, ...v } : x))), setAdd = (k, v) => setAdds(r => r.map((x, j) => (j === k ? { ...x, ...v } : x)));
  const amt = r => Math.max(0, lineAmount(toMilli(r.qty) || 0, toPaise(r.rate) || 0) - (toPaise(r.discount) || 0));
  const changed = (r, l) => r.itemId !== l.itemId || r.qty !== orig(l).qty || r.rate !== orig(l).rate || (r.discount || '') !== orig(l).discount;
  const left = i.lines.filter(l => !gone[l.lineId]).length + adds.length;
  const total = rows.reduce((t, r) => t + (gone[r.lineId] ? 0 : amt(r)), 0) + adds.reduce((t, a) => t + amt(a), 0) - (toPaise(discount) || 0);
  const addOne = () => {
    setErr('');
    if (!nf.itemId || !toMilli(nf.qty) || toPaise(nf.rate) == null) { setErr(L('Choose the vegetable and enter the kg and the price', 'காய்கறி, கிலோ, விலை உள்ளிடவும்')); return; }
    setAdds(r => [...r, { ...nf, discount: '' }]); setNf({ itemId: '', qty: '', rate: '' });
    setTimeout(() => { const el = document.querySelector('[aria-label="Vegetable to add"]'); if (el) el.focus(); }, 0);
  };
  const save = async e => {
    e.preventDefault(); setErr('');
    if (left < 1) { setErr(L('A bill keeps at least one vegetable. To take all of it away, delete the bill.', 'பில்லில் குறைந்தது ஒரு காய்கறி இருக்க வேண்டும்.')); return; }
    setBusy(true);
    try {
      const r = await api('/veg/invoices/' + i.id, 'PUT', { lines: rows.filter(x => !gone[x.lineId]), remove: i.lines.filter(l => gone[l.lineId]).map(l => l.lineId), add: adds, discount: discount || '0', note, ...(billDate && billDate !== i.date ? { date: billDate } : {}), ...(cashBill ? { cashBill: true, payMode } : buyer && buyer !== i.customerId ? { customerId: buyer } : {}) });
      const pt = (r.pattisChanged || []).map(x => x.pattiNo).join(', ');
      ctx.toast(L('Bill changed', 'பில் மாற்றப்பட்டது') + (pt ? ` · ${L('Patti updated', 'பட்டி மாற்றப்பட்டது')}: ${pt}` : '')); onDone();
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  const editCells = (r, set, label) => <>
    <td>{items.data ? <ItemPicker ctx={ctx} items={items.data.items.filter(x => x.active !== false || x.id === r.itemId)} value={r.itemId} onChange={v => set({ itemId: v })} ariaLabel={`Vegetable ${label}`} /> : <Loading />}</td>
    <td className="r"><input style={{ width: 80 }} inputMode="decimal" aria-label={`Kg ${label}`} value={r.qty} onChange={e => set({ qty: e.target.value })} /></td>
    <td className="r"><input style={{ width: 80 }} inputMode="decimal" aria-label={`Rate ${label}`} value={r.rate} onChange={e => set({ rate: e.target.value })} /></td>
    <td className="r"><input style={{ width: 70 }} inputMode="decimal" aria-label={`Discount ${label}`} value={r.discount} onChange={e => set({ discount: e.target.value })} /></td>
    <td className="r num">{inr(amt(r))}</td></>;
  const showCells = (r, name) => <><td>{name}</td><td className="r num">{kg(toMilli(r.qty) || 0)}</td><td className="r num">{inr(toPaise(r.rate) || 0)}</td><td className="r num">{r.discount ? inr(toPaise(r.discount) || 0) : ''}</td><td className="r num">{inr(amt(r))}</td></>;
  return (
    <form className="panel no-print" onSubmit={save} onKeyDown={e => { if (e.key === 'Enter' && e.target.getAttribute && e.target.getAttribute('aria-label') === 'Rate to add') { e.preventDefault(); addOne(); } else if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'submit') e.preventDefault(); }}>
      <h2>{L('Edit bill', 'பில் திருத்து')} {i.invoiceNo}</h2>
      <p className="sub">{L('Edit a row (vegetable, kg, price, discount), remove a wrong row, or add a vegetable, then Save changes. The stock, the arrival and the farmer\'s Patti change with it.', 'வரியைத் திருத்தலாம், நீக்கலாம், காய்கறி சேர்க்கலாம்; சேமிக்கவும். இருப்பு, வரவு, விவசாயி பட்டி தானாக மாறும்.')}</p>
      <div className="fbar" style={{ alignItems: 'end' }}><label className="field" style={{ margin: 0 }}>{L('Bill date', 'பில் தேதி')}<input type="date" value={billDate} max={ctx.data.today} onChange={e => setBillDate(e.target.value || i.date)} />
        {billDate !== i.date && <small className="sub">{L('The bill moves to this date: its stock and trays follow. Not possible while money was received or goods returned on it, or before the arrival came.', 'பில் இந்த தேதிக்கு மாறும்; இருப்பு, தட்டு கூட மாறும்.')}</small>}</label></div>
      <div className="fbar" style={{ alignItems: 'end' }}><div className="fwide"><PartyPicker ctx={ctx} kind="customer" value={buyer} onChange={v => setBuyer(v || i.customerId || '')} label={L('Buyer (customer)', 'வாடிக்கையாளர்')} />
        {buyer && buyer !== i.customerId && <small className="sub">{L('The whole bill goes to this customer: their balance, trays and the arrival lines follow. Not possible while money was received on the bill.', 'முழு பில்லும் இந்த வாடிக்கையாளருக்கு மாறும்.')}</small>}</div></div>
      {!isCash && <div className="fbar" style={{ alignItems: 'center', gap: 12 }}><label className="check" style={{ margin: 0 }}><input type="checkbox" checked={cashBill} onChange={e => setCashBill(e.target.checked)} />
        <span><b>{L('Make it a CASH BILL (paid in full now)', 'CASH BILL ஆக மாற்று (இப்போதே முழுதாக செலுத்தியது)')}</b><small>{L('The bill leaves this customer\'s account: no customer name, paid in full on the bill\'s date. Not possible while money was received or goods returned on it.', 'இந்த வாடிக்கையாளர் கணக்கிலிருந்து நீங்கும்; பில் தேதியில் முழுதாக செலுத்தியதாகும்.')}</small></span></label>
        {cashBill && <label className="field" style={{ margin: 0 }}>{L('Paid by', 'செலுத்தும் முறை')}<select value={payMode} onChange={e => setPayMode(e.target.value)}>{MODES.map(([v, en, ta]) => <option key={v} value={v}>{L(en, ta)}</option>)}</select></label>}</div>}
      <div className="scroll"><table><thead><tr><th>#</th><th>{L('Vegetable', 'காய்கறி')}</th><th className="r">{L('Kg', 'கிலோ')}</th><th className="r">{L('Price ₹/kg', 'விலை')}</th><th className="r">{L('Discount ₹', 'தள்ளுபடி')}</th><th className="r">{L('Amount', 'தொகை')}</th><th /></tr></thead>
        <tbody>
          {i.lines.map((l, k) => { const r = rows[k], key = 'l:' + l.lineId;
            if (gone[l.lineId]) return <tr key={l.lineId} style={{ opacity: .6 }}><td>{k + 1}</td><td colSpan="5"><s>{l.itemName} · {kg(l.qtyMilli)} · {inr(l.amountPaise || lineAmount(l.qtyMilli, l.ratePaise))}</s> <small className="sub">{L('will be taken off this bill: its stock comes back and the farmer\'s Patti follows', 'இந்த பில்லிலிருந்து நீக்கப்படும்')}</small></td>
              <td className="r"><button type="button" className="btn sm" onClick={() => setGone(g => ({ ...g, [l.lineId]: false }))}>{L('Keep it', 'வை')}</button></td></tr>;
            if (fix === key) return <tr key={l.lineId}><td>{k + 1}</td>{editCells(r, v => setRow(k, v), l.itemName)}
              <td className="r"><button type="button" className="btn sm pri" onClick={() => setFix(null)}>{L('Done', 'சரி')}</button> <button type="button" className="btn sm" onClick={() => { setRow(k, orig(l)); setFix(null); }}>{L('Undo', 'பழையபடி')}</button></td></tr>;
            return <tr key={l.lineId}><td>{k + 1}</td>{showCells(r, <>{nameOf(r.itemId) || l.itemName}{changed(r, l) && <small className="fbadge gold" style={{ marginLeft: 6 }}>{L('changed', 'மாற்றம்')}</small>}</>)}
              <td className="r"><button type="button" className="btn sm" onClick={() => setFix(key)}>{L('Edit', 'திருத்து')}</button> {left > 1 && <button type="button" className="btn sm" aria-label={`Remove ${l.itemName}`} onClick={() => { setGone(g => ({ ...g, [l.lineId]: true })); if (fix === key) setFix(null); }}>{L('Remove', 'நீக்கு')}</button>}</td></tr>; })}
          {adds.map((a, k) => { const key = 'a:' + k, n = i.lines.length + k + 1;
            if (fix === key) return <tr key={key}><td>{n}</td>{editCells(a, v => setAdd(k, v), 'added ' + (k + 1))}<td className="r"><button type="button" className="btn sm pri" onClick={() => setFix(null)}>{L('Done', 'சரி')}</button></td></tr>;
            return <tr key={key}><td>{n}</td>{showCells(a, <>{nameOf(a.itemId)}<small className="fbadge good" style={{ marginLeft: 6 }}>{L('new', 'புதிது')}</small></>)}
              <td className="r"><button type="button" className="btn sm" onClick={() => setFix(key)}>{L('Edit', 'திருத்து')}</button> <button type="button" className="btn sm" onClick={() => { setAdds(r => r.filter((_, j) => j !== k)); setFix(null); }}>{L('Remove', 'நீக்கு')}</button></td></tr>; })}
        </tbody></table></div>
      <div style={{ marginTop: 10 }}>
        <button type="button" className="btn sm pri" onClick={() => setOpen(o => !o)}>{open ? '− ' : '+ '}{L('Add vegetable', 'காய்கறி சேர்')}</button>
        {open && <div style={{ marginTop: 10 }}>
          <p className="sub">{L('Choose the vegetable, the kg and the price; Enter on the price adds it to the bill (it is saved with Save changes).', 'காய்கறி, கிலோ, விலை; விலையில் Enter அழுத்தினால் பில்லில் சேரும்.')}</p>
          <div className="grid g4" style={{ alignItems: 'end' }}>
            <label className="field">{L('Vegetable', 'காய்கறி')}{items.data ? <ItemPicker ctx={ctx} items={items.data.items.filter(x => x.active !== false)} value={nf.itemId} onChange={v => setNf(x => ({ ...x, itemId: v }))} ariaLabel="Vegetable to add" /> : <Loading />}</label>
            <label className="field">{L('Kg', 'கிலோ')}<input inputMode="decimal" aria-label="Kg to add" value={nf.qty} onChange={e => setNf(x => ({ ...x, qty: e.target.value }))} /></label>
            <label className="field">{L('Price ₹/kg', 'விலை ₹/கிலோ')}<input inputMode="decimal" aria-label="Rate to add" value={nf.rate} onChange={e => setNf(x => ({ ...x, rate: e.target.value }))} /></label>
            <div className="field"><button type="button" className="btn pri" onClick={addOne}>{L('Add to this bill', 'இந்த பில்லில் சேர்')}</button></div></div>
        </div>}
      </div>
      <div className="grid g2" style={{ marginTop: 10 }}>
        <label className="field">{L('Bill discount ₹', 'பில் தள்ளுபடி ₹')}<input inputMode="decimal" value={discount} onChange={e => setDiscount(e.target.value)} /></label>
        <label className="field">{L('Note', 'குறிப்பு')}<input value={note} maxLength="200" onChange={e => setNote(e.target.value)} /></label></div>
      <p className="note">{L('Bill total after the changes', 'மாற்றத்திற்குப் பின் பில் தொகை')}: <b className="num">{inr(Math.max(0, total))}</b> <small className="sub">({L('before charges and round-off', 'கட்டணம், சுற்றுக்கு முன்')}; {L('now', 'இப்போது')} {inr(i.totalPaise)})</small></p>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save changes', 'மாற்றம் சேமி')}</button><button type="button" className="btn" onClick={onDone}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

export function InvoiceDetail({ ctx }) {
  const { L } = ctx, { id } = useParams(), nav = useNavigate();
  const { data: i, error, reload } = useLoad(() => api('/veg/invoices/' + id), [id]);
  const req = useRequestsFor('invoice', id), billRef = React.useRef(null);
  // A bill older than the next day is changed only by the Super Admin, or with their approval for its date (Past-date approvals): the admin's own requests.
  const vegHead = !!ctx.user.isAdmin || can(ctx, 'vegsuperedit');   // the Super Admin, or the head of Vegetables (change like the Super Admin)
  const askable = !vegHead && can(ctx, 'veg', 'vegapprove'), unlocks = useLoad(() => (askable ? api('/date-unlocks?business=veg') : Promise.resolve({ rows: [] })), [askable]);
  usePrintPage(BILL_PAGE);   // the bill prints on its own paper
  // Opened from "Save changes & Print": the bill prints as soon as it is shown, once.
  React.useEffect(() => { if (!i || new URLSearchParams(window.location.search).get('print') !== '1') return undefined; nav('/veg/invoices/' + i.id, { replace: true }); const t = setTimeout(() => window.print(), 400); return () => clearTimeout(t); }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!i) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  // A bill is changed on its own day and the next day; after that only by the Super Admin, or with their approval for the bill's date (asked from here).
  const yday = new Date(Date.parse(ctx.data.today + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10), old = i.date < yday;
  const mine = ((unlocks.data && unlocks.data.rows) || []).filter(x => x.date === i.date), allowed = mine.some(x => x.usable), waiting = mine.find(x => x.state === 'pending');
  const pastOk = !old || vegHead || allowed;
  const askEdit = () => askReason(ctx, { title: L(`Ask the Super Admin to edit ${i.invoiceNo}`, `${i.invoiceNo} திருத்த சூப்பர் அட்மினிடம் கேள்`), confirmLabel: L('Ask', 'கேள்'),
    children: <p className="sub">{L(`This bill is of ${dateText(i.date)}: bills are changed on their own day and the next day only. Once the Super Admin allows ${dateText(i.date)} (Approvals · Vegetables), you can edit its bills today.`, `${dateText(i.date)} பில்: சூப்பர் அட்மின் அனுமதித்ததும் இன்று திருத்தலாம்.`)}</p>,
    onConfirm: async why => { await api('/date-unlocks', 'POST', { business: 'veg', date: i.date, reason: `Edit ${i.invoiceNo}: ${why}`.slice(0, 200) }); ctx.toast(L('Asked the Super Admin', 'சூப்பர் அட்மினிடம் கேட்கப்பட்டது')); unlocks.reload(); } });
  const live = i.status === 'posted', c = i.customer || {}, approver = can(ctx, 'vegapprove'), editing = new URLSearchParams(window.location.search).get('edit') === '1' && live && pastOk;
  return (
    <>
      <BackLink backLabel={L('‹ Back', '‹ பின்செல்')} className="fback no-print" to="/veg/invoices">‹ {L('Invoices', 'பில்கள்')}</BackLink>
      <div className="head fhead no-print"><div><h1>{L('Invoice', 'பில்')} {i.invoiceNo}</h1><p className="sub">{dateText(i.date)} {i.time} · {L('by', '–')} {i.by}{i.distributionId ? ' · ' + L('from a delivery', 'டெலிவரியிலிருந்து') : ''}</p></div>
        <div className="acts"><Status s={live ? i.payStatus : 'cancelled'} />
          <button className="btn" onClick={() => window.print()}>{L('Print', 'அச்சிடு')}</button>
          <WhatsAppPdf ctx={ctx} paper={billRef} fileName={`Bill-${i.invoiceNo}.pdf`} phone={c.phone} text={`${(i.shop && i.shop.name) || ''} · ${L('Bill', 'பில்')} ${i.invoiceNo} · ${dateText(i.date)}${c.name ? ' · ' + c.name : ''} · ${inr(i.totalPaise)}`} />
          {live && i.balancePaise > 0 && can(ctx, 'veg', 'vegsell', 'vegcollect', 'vegdesk') && <button className="btn pri" onClick={() => ctx.openSheet(<PaySheet ctx={ctx} party={c} kind="in" max={i.balancePaise} invoiceId={i.id} onDone={reload} />)}>{L('Receive money', 'வரவு வை')}</button>}
          {live && i.balancePaise > 0 && i.lines.length > 1 && i.lines.some(l => !l.paidBy) && can(ctx, 'veg', 'vegsell', 'vegcollect', 'vegdesk') && <button className="btn" onClick={() => ctx.openSheet(<LinePaySheet ctx={ctx} i={i} onDone={reload} />)}>{L('Pay for vegetables', 'காய்கறிக்கு பணம்')}</button>}
          {live && SELLER(ctx) && <button className="btn" onClick={() => nav(`/veg/returns/new?invoice=${i.id}`)}>{L('Goods returned', 'திரும்பிய பொருள்')}</button>}
          {live && approver && !editing && pastOk && <button className="btn" onClick={() => nav(ownForm(i) || `/veg/invoices/${i.id}?edit=1`)}>{L('Edit', 'திருத்து')}</button>}
          {live && approver && !pastOk && askable && !waiting && <button className="btn" onClick={askEdit}>{L('Ask Super Admin to edit', 'திருத்த சூப்பர் அட்மினிடம் கேள்')}</button>}
          {live && !approver && ownForm(i) && (i.by === ctx.user.username || can(ctx, 'vegdayedit')) && i.date === ctx.data.today && <button className="btn" onClick={() => nav(ownForm(i))}>{L('Edit', 'திருத்து')}</button>}
          {live && approver && i.lines.length > 1 && <button className="btn" onClick={() => ctx.openSheet(<SplitSheet ctx={ctx} i={i} onDone={made => nav('/veg/invoices/' + made.id)} />)}>{L('Split', 'பிரி')}</button>}
          {live && vegHead && <button className="btn" onClick={() => ctx.openSheet(<BillDateSheet ctx={ctx} i={i} onDone={reload} />)}>{L('Change date', 'தேதி மாற்று')}</button>}
          {live && approver && <button className="btn ghost" onClick={() => deleteWithLinks(ctx, { kind: 'invoice', id: i.id, no: i.invoiceNo, onDone: reload })}>{L('Delete', 'நீக்கு')}</button>}
          {live && !approver && (SELLER(ctx) || can(ctx, 'vegdesk')) && ownToday(ctx, i.by, i.date) && <button className="btn ghost" onClick={() => deleteOwnOrAsk(ctx, { kind: 'invoice', id: i.id, no: i.invoiceNo, own: true, onDone: reload })}>{L('Delete', 'நீக்கு')}</button>}
          {live && !approver && (SELLER(ctx) || can(ctx, 'vegdesk')) && !ownToday(ctx, i.by, i.date) && !req.open && !req.allowedEdit && <><button className="btn" onClick={() => requestChange(ctx, { kind: 'invoice', id: i.id, no: i.invoiceNo, action: 'edit', onDone: req.reload })}>{L('Request edit', 'திருத்த கேள்')}</button>
            <button className="btn ghost" onClick={() => requestChange(ctx, { kind: 'invoice', id: i.id, no: i.invoiceNo, action: 'delete', onDone: req.reload })}>{L('Request delete', 'நீக்கக் கேள்')}</button></>}
          {live && !approver && req.allowedEdit && !editing && <button className="btn pri" onClick={() => nav(ownForm(i) || `/veg/invoices/${i.id}?edit=1`)}>{L('Edit now (allowed)', 'இப்போது திருத்து')}</button>}
        </div></div>
      {live && old && askable && waiting && <p className="note no-print">{L(`Waiting for the Super Admin to allow bills of ${dateText(i.date)} to be edited`, `${dateText(i.date)} பில்களைத் திருத்த சூப்பர் அட்மின் அனுமதிக்காக காத்திருக்கிறது`)} · “{waiting.reason}”</p>}
      {live && old && askable && allowed && !editing && <p className="note no-print">{L(`The Super Admin allowed bills of ${dateText(i.date)} to be edited today.`, `${dateText(i.date)} பில்களை இன்று திருத்த சூப்பர் அட்மின் அனுமதித்தார்.`)}</p>}
      {live && req.open && <p className="note no-print">{L('Waiting for the admin: you asked to ', 'அட்மினுக்காக காத்திருக்கிறது: ')}{req.open.action === 'delete' ? L('delete', 'நீக்க') : L('edit', 'திருத்த')} · “{req.open.reason}”</p>}
      {editing && <InvoiceEdit ctx={ctx} i={i} onDone={() => { nav('/veg/invoices/' + i.id, { replace: true }); reload(); req.reload(); }} />}
      <div className="panel vinvoice">
        <div ref={billRef}><BillSheet i={i} L={L} /></div>
        {i.status === 'cancelled' && <p className="note">{L('Cancelled by ', 'ரத்து: ')}{i.cancelledBy}: {i.cancelReason}</p>}
      </div>
      {(i.returns || []).length > 0 && <div className="panel no-print"><h2>{L('Goods returned on this bill', 'இந்த பில்லில் திரும்பியவை')}</h2><DataTable rows={i.returns.map(r => ({ ...r, items: (r.lines || []).map(l => `${l.itemName} ${[l.boxes ? l.boxes + ' box' : '', l.bags ? l.bags + ' bag' : '', kg(l.qtyMilli)].filter(Boolean).join(' · ')}`).join(', '), amountPaise: r.status === 'posted' ? r.amountPaise : 0 }))} onRow={r => nav(vegPath.ret(r.id))} columns={[
        { key: 'no', label: L('Return', 'திரும்பல்') }, { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'items', label: L('What came back', 'திரும்பியது'), nosort: true },
        { key: 'amountPaise', label: L('Credited', 'வரவு'), type: 'money' }, { key: 'status', label: L('Status', 'நிலை'), render: r => <Status s={r.status} /> }]} />
        <p className="sub" style={{ margin: '6px 0 0' }}>{L(`Bill ${inr(i.totalPaise)} − goods returned ${inr(i.returnsPaise || 0)} = ${inr(i.totalPaise - (i.returnsPaise || 0))}`, `பில் ${inr(i.totalPaise)} − திரும்பியது ${inr(i.returnsPaise || 0)}`)}</p></div>}
      {i.payments.length > 0 && <div className="panel no-print"><h2>{L('Money received', 'பெற்ற தொகை')}</h2><DataTable rows={i.payments.map(p => ({ ...p, amountPaise: p.status === 'posted' ? p.amountPaise : 0 }))} columns={[
        { key: 'no', label: L('Receipt', 'ரசீது') }, { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'mode', label: L('Mode', 'முறை') }, { key: 'reference', label: L('Ref', 'குறிப்பு') },
        { key: 'amountPaise', label: L('Amount', 'தொகை'), type: 'money' }, { key: 'status', label: L('Status', 'நிலை'), render: p => <Status s={p.status} /> },
        { key: 'act', label: '', nosort: true, render: p => p.status === 'posted' && <button className="btn sm ghost" onClick={() => askReason(ctx, { title: L('Reverse ', 'திருப்பு ') + p.no, confirmLabel: L('Reverse', 'திருப்பு'), onConfirm: why => api(`/veg/payments/${p.id}/reverse`, 'POST', { reason: why }).then(reload) })}>{L('Reverse', 'திருப்பு')}</button> }]} /></div>}
    </>
  );
}

// ---------------- Distribution

export function DistributionForm({ ctx }) {
  const { L } = ctx, nav = useNavigate(), params = new URLSearchParams(window.location.search);
  const [customerId, setCustomerId] = useState(params.get('customer') || ''), [date, setDate] = useState(ctx.data.today), [vehicle, setVehicle] = useState(''), [note, setNote] = useState('');
  const d = useSellData(ctx, customerId);
  const [rows, setRows] = useState([blankRow(), blankRow()]), [ov, setOv] = useState({ override: false, overrideReason: '' }), [rid, setRid] = useState(requestId), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  if (!SELLER(ctx)) return <p className="note">{L('Deliveries need the Vegetables selling permission.', 'அனுமதி தேவை.')}</p>;
  if (!d.ready) return d.error ? <ErrorBox error={d.error} /> : <Loading />;
  const lines = rows.filter(r => r.itemId || r.qty);
  const want = {}; const problems = [];
  lines.forEach((r, i) => { const q = toMilli(r.qty); if (!r.itemId) problems.push(`Row ${i + 1}: choose the vegetable`); else if (!q) problems.push(`Row ${i + 1}: enter the kg`); else { want[r.itemId] = (want[r.itemId] || 0) + q; if (!ov.override && want[r.itemId] > (d.left[r.itemId] || 0)) problems.push(`Row ${i + 1}: only ${kg(d.left[r.itemId] || 0)} in stock`); } });
  if (!lines.length) problems.push(L('Add at least one vegetable', 'குறைந்தது ஒரு காய்கறி'));
  const submit = async e => {
    e.preventDefault(); setErr('');
    if (!customerId) { setErr(L('Choose the customer (or + Add Customer)', 'வாடிக்கையாளரைத் தேர்வு செய்யவும்')); return; }
    if (problems.length) { setErr(problems[0]); return; }
    setBusy(true);
    try { const r = await api('/veg/distributions', 'POST', { customerId, date, vehicle, note, lines: lines.map(l => ({ itemId: l.itemId, batchId: l.batchId || undefined, qty: l.qty, trays: l.trays })), ...ov, requestId: rid });
      ctx.toast(`${r.no} ${L('dispatched', 'அனுப்பப்பட்டது')}`); setRid(requestId()); nav(vegPath.distribution(r.id)); }
    catch (x) { setErr(x.message); setBusy(false); d.stock.reload(); }
  };
  return (
    <form className="vsell" onSubmit={submit} onKeyDown={enterNext}>
      <BackLink backLabel={L('‹ Back', '‹ பின்செல்')} className="fback" to="/veg/distribution">‹ {L('Distribution', 'விநியோகம்')}</BackLink>
      <FinHead title={L('New delivery', 'புதிய டெலிவரி')} sub={L('Stock leaves when dispatched. Bill it after delivery, for what the customer received.', 'அனுப்பும்போது இருப்பு குறையும். டெலிவரிக்குப் பின் பில்.')} />
      <div className="panel"><div className="grid g2">
        <PartyPicker ctx={ctx} kind="customer" value={customerId} onChange={setCustomerId} />
        <label className="field">{L('Dispatch date', 'அனுப்பும் தேதி')}<input type="date" value={date} max={ctx.data.today} onChange={e => setDate(e.target.value)} /></label>
        <label className="field">{L('Vehicle / driver', 'வாகனம் / ஓட்டுநர்')}<input value={vehicle} onChange={e => setVehicle(e.target.value)} maxLength="40" /></label>
        <label className="field">{L('Note', 'குறிப்பு')}<input value={note} onChange={e => setNote(e.target.value)} maxLength="200" /></label>
      </div></div>
      <div className="panel"><h2>{L('Vegetables', 'காய்கறிகள்')}</h2><Rows ctx={ctx} d={d} rows={rows} setRows={setRows} trays /></div>
      <div className="panel">
        <Figures items={[[L('Total kg', 'மொத்த கிலோ'), kg(Object.values(want).reduce((s, x) => s + x, 0))], [L('Trays', 'தட்டுகள்'), rows.reduce((s, r) => s + (Number(r.trays) || 0), 0)]]} />
        <Override ctx={ctx} settings={d.settings.data.settings} value={ov} setValue={setOv} />
        {err && <div className="alert" role="alert">{problems.length ? problems[0] : err}</div>}
        <div className="acts"><button className="btn pri big" disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Dispatch', 'அனுப்பு')}</button></div>
      </div>
    </form>
  );
}

export function DistributionList({ ctx }) {
  const { L } = ctx, nav = useNavigate(), t = ctx.data.today;
  const [range, setRange] = useSticky('selling-range-b', { from: t, to: t }), [status, setStatus] = useSticky('selling-status-b', '');
  const { data, error, reload } = useLoad(() => api(`/veg/distributions?from=${range.from}&to=${range.to}&status=${status}`), [range.from, range.to, status]);
  return (
    <>
      <FinHead title={L('Distribution', 'விநியோகம்')} sub={L('Deliveries waiting to be confirmed stay at the top.', 'உறுதிப்படுத்த வேண்டியவை மேலே.')}>
        {SELLER(ctx) && <button className="btn pri big" onClick={() => nav('/veg/distribution/new')}>+ {L('New delivery', 'புதிய டெலிவரி')}</button>}
      </FinHead>
      <Tabs label="Status" value={status} onChange={setStatus} tabs={[['', L('All', 'அனைத்தும்')], ['dispatched', L('On the way', 'வழியில்')], ['delivered', L('To bill', 'பில் செய்ய')], ['invoiced', L('Billed', 'பில் ஆனது')], ['cancelled', L('Cancelled', 'ரத்து')]]} />
      <Range ctx={ctx} value={range} onChange={setRange} />
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <div className="panel"><DataTable rows={data.distributions} onRow={x => nav(vegPath.distribution(x.id))} empty={L('No deliveries.', 'டெலிவரி இல்லை.')} columns={[
        { key: 'no', label: L('Delivery', 'டெலிவரி') }, { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'shopNo', label: L('Shop', 'கடை') }, { key: 'customer', label: L('Customer', 'வாடிக்கையாளர்') },
        { key: 'items', label: L('Vegetables', 'காய்கறிகள்'), nosort: true }, { key: 'qtyMilli', label: L('Sent', 'அனுப்பியது'), type: 'num', render: x => kg(x.qtyMilli) },
        { key: 'receivedMilli', label: L('Delivered', 'சேர்ந்தது'), type: 'num', render: x => (x.status === 'dispatched' ? '–' : kg(x.receivedMilli)) }, { key: 'trays', label: L('Trays', 'தட்டுகள்'), type: 'num' },
        { key: 'status', label: L('Status', 'நிலை'), render: x => <Status s={x.status} /> }]} /></div>}
    </>
  );
}

export function DistributionDetail({ ctx }) {
  const { L } = ctx, { id } = useParams(), nav = useNavigate();
  const { data: d, error, reload } = useLoad(() => api('/veg/distributions/' + id), [id]);
  const sd = useSellData(ctx, d ? d.customerId : '');
  const [got, setGot] = useState({}), [traysBack, setTraysBack] = useState(''), [rates, setRates] = useState({}), [discount, setDiscount] = useState(''), [charges, setCharges] = useState([]);
  const [pay, setPay] = useState({ paid: '', mode: 'cash', reference: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { if (d && sd.ready) setRates(r => Object.fromEntries(d.lines.map(l => [l.lineId, r[l.lineId] !== undefined ? r[l.lineId] : sd.rateFor(l.itemId)]))); }, [d, sd.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  const seller = SELLER(ctx);
  const deliver = async () => {
    setBusy(true); setErr('');
    try { await api(`/veg/distributions/${d.id}/deliver`, 'POST', { lines: d.lines.map(l => ({ lineId: l.lineId, received: (got[l.lineId] || {}).received ?? qtyField(l.qtyMilli), returned: (got[l.lineId] || {}).returned || '' })), trays: traysBack });
      ctx.toast(L('Delivery confirmed', 'டெலிவரி உறுதி')); reload(); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const billable = d.lines.filter(l => l.receivedMilli > 0), s = sd.ready ? sd.settings.data.settings : null;
  const f = s ? invoicePreview(billable.map(l => ({ itemId: l.itemId, qty: qtyField(l.receivedMilli), rate: rates[l.lineId] || '' })), { discount, charges, taxPct: s.taxEnabled ? s.taxRatePct : 0, roundOff: s.roundOff }) : null;
  const bill = async () => {
    setBusy(true); setErr('');
    try { const inv = await api(`/veg/distributions/${d.id}/invoice`, 'POST', { lines: billable.map(l => ({ lineId: l.lineId, rate: rates[l.lineId] })), discount, charges: charges.filter(c => c.amount !== ''), ...pay });
      ctx.toast(`${inv.invoiceNo} · ${inr(inv.totalPaise)}`); nav(vegPath.invoice(inv.id)); } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <>
      <BackLink backLabel={L('‹ Back', '‹ பின்செல்')} className="fback" to="/veg/distribution">‹ {L('Distribution', 'விநியோகம்')}</BackLink>
      <FinHead title={`${L('Delivery', 'டெலிவரி')} ${d.no}`} sub={`${dateText(d.date)} · ${d.customer ? partyLabel(d.customer) : ''}${d.vehicle ? ' · ' + d.vehicle : ''} · ${L('by', '–')} ${d.by}`}>
        <Status s={d.status} />
        {d.invoice && <Link className="btn" to={vegPath.invoice(d.invoice.id)}>{d.invoice.invoiceNo}</Link>}
        {d.returnId && <Link className="btn" to={vegPath.ret(d.returnId)}>{L('Returned goods', 'திரும்பியவை')}</Link>}
        {d.status === 'dispatched' && seller && <button className="btn ghost" onClick={() => askReason(ctx, { title: L('Cancel ', 'ரத்து ') + d.no, confirmLabel: L('Cancel delivery', 'டெலிவரி ரத்து'),
          children: <p className="sub">{L('Its stock and trays come back.', 'இருப்பும் தட்டுகளும் திரும்பும்.')}</p>, onConfirm: why => api(`/veg/distributions/${d.id}/cancel`, 'POST', { reason: why }).then(reload) })}>{L('Cancel', 'ரத்து')}</button>}
      </FinHead>
      <div className="fstats"><Stat label={L('Sent', 'அனுப்பியது')} value={kg(d.totals.qtyMilli)} /><Stat label={L('Delivered', 'சேர்ந்தது')} value={kg(d.totals.receivedMilli)} />
        <Stat label={L('Returned', 'திரும்பியது')} value={kg(d.totals.returnedMilli)} /><Stat label={L('Short', 'குறைவு')} value={kg(d.totals.shortMilli)} tone={d.totals.shortMilli ? 'neg' : ''} /><Stat label={L('Trays', 'தட்டுகள்')} value={d.trays} /></div>
      {d.status === 'dispatched' && seller ? <div className="panel">
        <h2>{L('Confirm what was delivered', 'சேர்ந்ததை உறுதிசெய்')}</h2>
        <p className="sub">{L('Received is filled in as sent. Returned goes back for inspection; whatever is neither received nor returned is short and written off.', 'திரும்பியது ஆய்வுக்கு; மீதி குறைவு.')}</p>
        {d.lines.map(l => <div key={l.lineId} className="vcharge vdeliver"><span><b>{l.itemName}</b><br /><small className="sub">{L('sent', 'அனுப்பியது')} {kg(l.qtyMilli)} · {l.parts.map(p => p.batchNo).join(', ')}</small></span>
          <label className="field">{L('Received kg', 'சேர்ந்த கிலோ')}<input inputMode="decimal" value={(got[l.lineId] || {}).received ?? qtyField(l.qtyMilli)} onChange={e => setGot({ ...got, [l.lineId]: { ...(got[l.lineId] || {}), received: e.target.value } })} /></label>
          <label className="field">{L('Returned kg', 'திரும்பிய கிலோ')}<input inputMode="decimal" value={(got[l.lineId] || {}).returned || ''} onChange={e => setGot({ ...got, [l.lineId]: { ...(got[l.lineId] || {}), returned: e.target.value } })} /></label></div>)}
        <label className="field">{L('Trays brought back', 'திரும்பிய தட்டுகள்')}<input inputMode="numeric" value={traysBack} onChange={e => setTraysBack(e.target.value)} /></label>
        {err && <div className="alert" role="alert">{err}</div>}
        <div className="acts"><button className="btn pri big" disabled={busy} onClick={deliver}>{L('Confirm delivery', 'டெலிவரி உறுதி')}</button></div>
      </div> : <div className="panel"><DataTable rows={d.lines.map(l => ({ ...l, id: l.lineId }))} columns={[{ key: 'itemName', label: L('Vegetable', 'காய்கறி') }, { key: 'batches', label: L('Batches', 'பேட்ச்'), nosort: true, render: l => l.parts.map(p => p.batchNo).join(', ') },
        { key: 'qtyMilli', label: L('Sent', 'அனுப்பியது'), type: 'num', render: l => kg(l.qtyMilli) }, { key: 'receivedMilli', label: L('Delivered', 'சேர்ந்தது'), type: 'num', render: l => kg(l.receivedMilli) },
        { key: 'returnedMilli', label: L('Returned', 'திரும்பியது'), type: 'num', render: l => kg(l.returnedMilli) }, { key: 'shortMilli', label: L('Short', 'குறைவு'), type: 'num', render: l => kg(l.shortMilli) }, { key: 'trays', label: L('Trays', 'தட்டுகள்'), type: 'num' }]} /></div>}
      {d.status === 'delivered' && seller && f && <div className="panel">
        <h2>{L('Bill this delivery', 'இந்த டெலிவரிக்கு பில்')}</h2>
        {billable.map(l => <div key={l.lineId} className="vcharge vdeliver"><span><b>{l.itemName}</b><br /><small className="sub">{kg(l.receivedMilli)}</small></span>
          <label className="field">{L('Rate ₹/kg', 'விலை ₹/கிலோ')}<input inputMode="decimal" value={rates[l.lineId] || ''} onChange={e => setRates({ ...rates, [l.lineId]: e.target.value })} /></label>
          <span className="num">{toPaise(rates[l.lineId]) != null ? inr(Math.floor((l.receivedMilli * toPaise(rates[l.lineId]) + 500) / 1000)) : '–'}</span></div>)}
        <label className="field">{L('Discount (₹)', 'தள்ளுபடி (₹)')}<input inputMode="decimal" value={discount} onChange={e => setDiscount(e.target.value)} /></label>
        <Charges ctx={ctx} charges={charges} setCharges={setCharges} />
        <Figures items={[[L('Subtotal', 'கூட்டுத்தொகை'), inr(f.subtotalPaise)], ...(f.taxPaise ? [[s.taxLabel, inr(f.taxPaise)]] : []), ...(f.roundOffPaise ? [[L('Round-off', 'முழுமையாக்கல்'), inr(f.roundOffPaise)]] : []), [L('Total', 'மொத்தம்'), inr(f.totalPaise)]]} />
        <PayNow ctx={ctx} pay={pay} setPay={setPay} total={f.totalPaise} />
        {(err || f.errors.length > 0) && <div className="alert" role="alert">{err || f.errors[0]}</div>}
        <div className="acts"><button className="btn pri big" disabled={busy || f.errors.length > 0} onClick={bill}>{L('Make invoice', 'பில் போடு')} {inr(f.totalPaise)}</button></div>
      </div>}
    </>
  );
}

// ---------------- Returns

// A bill's lines on Goods returned: what was billed (boxes / bags, kg, price per kg, amount) and what already came back, the boxes / bags and kg coming back now,
// and the credit worked out as it is typed (kg × the price billed per kg, after the line's discount: as the server credits it), with the totals.
const billedRate = l => Math.floor((l.netPaise != null ? l.netPaise : l.qtyMilli * l.ratePaise / 1000) * 1000 / l.qtyMilli);
const packText = (L, x) => [x.boxes ? `${x.boxes} ${L('box', 'பெட்டி')}` : '', x.bags ? `${x.bags} ${L('bag', 'பை')}` : ''].filter(Boolean).join(' · ');
function InvoiceReturnLines({ L, invoice, rows, setRows }) {
  const back = l => (invoice.returns || []).filter(r => r.status === 'posted').flatMap(r => r.lines || []).filter(x => x.invoiceLineId === l.lineId || (!x.invoiceLineId && x.itemId === l.itemId)).reduce((t, x) => t + x.qtyMilli, 0);
  const set = (id, f, v) => setRows(x => ({ ...x, [id]: { ...(x[id] || {}), [f]: v.replace(f === 'qty' ? /[^\d.]/g : /\D/g, '') } }));
  const credit = l => { const q = Number((rows[l.lineId] || {}).qty) || 0; return q > 0 ? Math.round(q * billedRate(l)) : 0; };
  const totKg = invoice.lines.reduce((t, l) => t + (Number((rows[l.lineId] || {}).qty) || 0), 0), totCredit = invoice.lines.reduce((t, l) => t + credit(l), 0);
  const counted = l => l.byBox;   // a line sold by the box / bag (its qty is a count): returned as kg is not offered
  return <div className="scroll"><table className="vbill vret">
    <thead><tr><th className="l">{L('Vegetable', 'காய்கறி')}</th><th>{L('Billed', 'பில்')}</th><th>{L('Price / kg', 'விலை / கிலோ')}</th><th>{L('Amount', 'தொகை')}</th>
      <th>{L('Boxes back', 'திரும்பிய பெட்டி')}</th><th>{L('Bags back', 'திரும்பிய பை')}</th><th>{L('Kg back', 'திரும்பிய கிலோ')}</th><th>{L('Credit', 'வரவு')}</th></tr></thead>
    <tbody>{invoice.lines.map(l => { const b = back(l), left = l.qtyMilli - b, r = rows[l.lineId] || {}; return <tr key={l.lineId}>
      <td className="l"><b>{l.itemName}</b>{l.grade === 'Mudakku' ? <small className="sub"> · {L('Mudakku', 'முடக்கு')}</small> : null}{l.vendor ? <small className="sub" style={{ display: 'block' }}>{l.vendor}</small> : null}
        {b > 0 ? <small className="sub" style={{ display: 'block', color: '#a1281b' }}>{L('already returned', 'முன்பே திரும்பியது')} {kg(b)} · {L('can return', 'திருப்பலாம்')} {kg(left)}</small> : null}</td>
      <td className="num">{[packText(L, l), counted(l) ? '' : kg(l.qtyMilli)].filter(Boolean).join(' · ') || kg(l.qtyMilli)}</td>
      <td className="num">{counted(l) ? '' : inr(billedRate(l))}</td><td className="num">{inr(l.netPaise != null ? l.netPaise : l.grossPaise || 0)}</td>
      {counted(l) ? <td colSpan="4" className="sub">{L('Sold by the box: return it on its Retail bill', 'பெட்டி விற்பனை')}</td> : <>
        <td><input className="num" style={{ width: 70, textAlign: 'right' }} inputMode="numeric" aria-label={`Boxes back ${l.itemName}`} value={r.boxes || ''} disabled={left <= 0} onChange={e => set(l.lineId, 'boxes', e.target.value)} /></td>
        <td><input className="num" style={{ width: 70, textAlign: 'right' }} inputMode="numeric" aria-label={`Bags back ${l.itemName}`} value={r.bags || ''} disabled={left <= 0} onChange={e => set(l.lineId, 'bags', e.target.value)} /></td>
        <td><input className="num" style={{ width: 90, textAlign: 'right' }} inputMode="decimal" aria-label={`Kg back ${l.itemName}`} placeholder={left > 0 ? L('max ', 'அதிகம் ') + (left / 1000) : ''} value={r.qty || ''} disabled={left <= 0} onChange={e => set(l.lineId, 'qty', e.target.value)} /></td>
        <td className="num"><b>{credit(l) ? inr(credit(l)) : ''}</b></td></>}
    </tr>; })}</tbody>
    <tfoot><tr><th className="l" colSpan="6">{L('Total coming back', 'மொத்தம் திரும்புவது')}</th><th className="num">{totKg ? kg(Math.round(totKg * 1000)) : ''}</th><th className="num">{inr(totCredit)}</th></tr>
      <tr><th className="l" colSpan="7">{L(`Bill ${invoice.invoiceNo}: ${inr(invoice.totalPaise)}${invoice.returnsPaise ? ` − returned before ${inr(invoice.returnsPaise)}` : ''} − this return ${inr(totCredit)} = bill after the return`, 'பில் − திரும்பியது')}</th>
        <th className="num">{inr(invoice.totalPaise - (invoice.returnsPaise || 0) - totCredit)}</th></tr></tfoot>
  </table></div>;
}

export function ReturnForm({ ctx }) {
  const { L } = ctx, nav = useNavigate(), params = new URLSearchParams(window.location.search);
  const [kind, setKind] = useState(params.get('vendor') ? 'vendor' : 'customer'), [partyId, setPartyId] = useState(''), [invoice, setInvoice] = useState(null), [reason, setReason] = useState(''), [trays, setTrays] = useState('');
  const [rows, setRows] = useState({}), [free, setFree] = useState([{ key: 1, batchId: '', qty: '', rate: '' }]), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const stock = useLoad(() => api('/veg/stock?all=1'), []);
  const invoices = useLoad(() => (partyId && kind === 'customer' ? api(`/veg/invoices?customerId=${partyId}&from=${ctx.data.today.slice(0, 4) - 1}${ctx.data.today.slice(4)}`) : Promise.resolve({ invoices: [] })), [partyId, kind]);
  useEffect(() => { const inv = params.get('invoice'); if (inv) api('/veg/invoices/' + inv).then(i => { setKind('customer'); setPartyId(i.customerId); setInvoice(i); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pickInvoice = id => (id ? api('/veg/invoices/' + id).then(setInvoice) : setInvoice(null));
  const batches = stock.data ? stock.data.batches.filter(b => kind === 'vendor' ? b.vendorId === partyId && b.availableMilli > 0 : true) : [];
  const save = async e => {
    e.preventDefault(); setBusy(true); setErr('');
    const lines = invoice ? invoice.lines.filter(l => (rows[l.lineId] || {}).qty).map(l => ({ invoiceLineId: l.lineId, itemId: l.itemId, qty: rows[l.lineId].qty, boxes: rows[l.lineId].boxes || '', bags: rows[l.lineId].bags || '' }))
      : free.filter(r => r.batchId && r.qty).map(r => { const b = batches.find(x => x.id === r.batchId) || {}; return { batchId: r.batchId, itemId: b.itemId, qty: r.qty, rate: r.rate }; });
    try { const r = await api('/veg/returns', 'POST', { kind, partyId, invoiceId: invoice ? invoice.id : undefined, lines, reason, trays }); ctx.toast(`${r.no} ${L('saved', 'சேமிக்கப்பட்டது')}`); nav(vegPath.ret(r.id), { replace: true }); }
    catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <form onSubmit={save}>
      <BackLink backLabel={L('‹ Back', '‹ பின்செல்')} className="fback" to="/veg/returns">‹ {L('Returns', 'திரும்பியவை')}</BackLink>
      <FinHead title={L('Goods returned', 'திரும்பிய பொருள்')} sub={kind === 'customer' ? L('Credited at the billed rate; inspected before anything goes back into stock.', 'பில் விலையில் வரவு; ஆய்வுக்குப் பின் இருப்பு.') : L('Sent back to the vendor out of a batch; taken off what we owe at the Patti rate.', 'விவசாயிக்கு திருப்பியது.')} />
      <Tabs label="Kind" value={kind} onChange={k => { setKind(k); setPartyId(''); setInvoice(null); }} tabs={[['customer', L('From a customer', 'வாடிக்கையாளரிடமிருந்து')], ['vendor', L('To a vendor', 'விவசாயிக்கு')]]} />
      <div className="panel">
        <PartyPicker ctx={ctx} kind={kind === 'customer' ? 'customer' : 'supplier'} value={partyId} onChange={v => { setPartyId(v); setInvoice(null); }} allowAdd={false} />
        {kind === 'customer' && partyId && invoices.data && <label className="field">{L('Invoice', 'பில்')}<SearchSelect L={L} value={invoice ? invoice.id : ''} onChange={pickInvoice} emptyLabel={L('No invoice (choose the batch below)', 'பில் இல்லை')}
          options={invoices.data.invoices.filter(i => i.status === 'posted').map(i => ({ value: i.id, label: `${i.invoiceNo} · ${dateText(i.date)} · ${i.items} · ${inr(i.totalPaise)}` }))} /></label>}
        {invoice ? <InvoiceReturnLines L={L} invoice={invoice} rows={rows} setRows={setRows} />
          : free.map((r, i) => <div key={r.key} className="vcharge">
            <SearchSelect L={L} ariaLabel="Batch" value={r.batchId} onChange={v => setFree(fs => fs.map((x, j) => (j === i ? { ...x, batchId: v } : x)))} placeholder={L('Batch…', 'பேட்ச்…')} options={batches.map(b => ({ value: b.id, label: batchLabel(b, inr) }))} />
            <input aria-label="kg" inputMode="decimal" placeholder="kg" value={r.qty} onChange={e => setFree(fs => fs.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
            <input aria-label="Rate" inputMode="decimal" placeholder={kind === 'vendor' ? L('₹/kg (Patti rate)', '₹/கிலோ') : L('Credit ₹/kg', 'வரவு ₹/கிலோ')} value={r.rate} onChange={e => setFree(fs => fs.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))} />
            <button type="button" className="btn sm ghost" onClick={() => setFree(fs => (fs.length > 1 ? fs.filter((_, j) => j !== i) : fs))}>✕</button></div>)}
        {!invoice && <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setFree(fs => [...fs, { key: Math.random(), batchId: '', qty: '', rate: '' }])}>+ {L('Add row', 'வரி சேர்')}</button>}
        <div className="grid g2">
          <label className="field">{L('Why', 'ஏன்')}<input value={reason} onChange={e => setReason(e.target.value)} required minLength="3" maxLength="200" /></label>
          <label className="field">{kind === 'customer' ? L('Trays brought back', 'திரும்பிய தட்டுகள்') : L('Trays sent back', 'திருப்பிய தட்டுகள்')}<input inputMode="numeric" value={trays} onChange={e => setTrays(e.target.value)} /></label>
        </div>
        {err && <div className="alert" role="alert">{err}</div>}
        <div className="acts"><button className="btn pri big" disabled={busy || !partyId}>{L('Save return', 'சேமி')}</button></div>
      </div>
    </form>
  );
}

function InspectReturnSheet({ ctx, r, onDone }) {
  const { L } = ctx, todo = r.lines.filter(l => !l.inspected);
  const [v, setV] = useState(() => Object.fromEntries(todo.map(l => [l.lineId, { saleable: qtyField(l.qtyMilli), damaged: '' }]))), [err, setErr] = useState('');
  const save = async e => { e.preventDefault(); setErr(''); try { await api(`/veg/returns/${r.id}/inspect`, 'POST', { lines: todo.map(l => ({ lineId: l.lineId, ...v[l.lineId] })) }); ctx.toast(L('Inspected', 'ஆய்வு முடிந்தது')); ctx.closeSheet(); onDone(); } catch (x) { setErr(x.message); } };
  return (
    <form className="fsheet" onSubmit={save}>
      <h2>{L('Inspect returned goods · ', 'திரும்பியதை ஆய்வு · ')}{r.no}</h2>
      <p className="sub">{L("The goods go into the shop's own stock (sell them again from Invoices; for a cash sale choose CASH). Damaged is written off. The farmer is paid on Patti rate fixing: a return within two days of the bill is its own line there, with the Patti weight and an adjusted rate; after two days the farmer is paid as billed (the company's loss).", 'பொருள் கடையின் இருப்புக்கு. இரண்டு நாட்களுக்குள்: பட்டி விலை நிர்ணயத்தில் தனி வரி; பிறகு நிறுவன நஷ்டம்.')}</p>
      {todo.map(l => <div key={l.lineId} className="grid g2"><b style={{ gridColumn: '1 / -1' }}>{l.itemName} · {kg(l.qtyMilli)}</b>
        <label className="field">{L('Saleable kg', 'விற்கக்கூடியது')}<input inputMode="decimal" value={v[l.lineId].saleable} onChange={e => setV({ ...v, [l.lineId]: { ...v[l.lineId], saleable: e.target.value } })} /></label>
        <label className="field">{L('Damaged kg', 'சேதம்')}<input inputMode="decimal" value={v[l.lineId].damaged} onChange={e => setV({ ...v, [l.lineId]: { ...v[l.lineId], damaged: e.target.value } })} /></label></div>)}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri">{L('Save inspection', 'ஆய்வு சேமி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

export function ReturnList({ ctx }) {
  const { L } = ctx, nav = useNavigate(), t = ctx.data.today;
  const [range, setRange] = useSticky('selling-range-c', { from: t.slice(0, 8) + '01', to: t }), [kind, setKind] = useSticky('selling-kind-c', '');
  const { data, error, reload } = useLoad(() => api(`/veg/returns?from=${range.from}&to=${range.to}&kind=${kind}`), [range.from, range.to, kind]);
  return (
    <>
      <FinHead title={L('Returns', 'திரும்பியவை')} sub={L('Customer returns wait for inspection; vendor returns leave stock at once.', 'வாடிக்கையாளர் திரும்பியவை ஆய்வுக்கு காத்திருக்கும்.')}>
        {can(ctx, 'veg', 'vegsell', 'vegpurchase') && <button className="btn pri" onClick={() => nav('/veg/returns/new')}>+ {L('Goods returned', 'திரும்பிய பொருள்')}</button>}
      </FinHead>
      <Tabs label="Kind" value={kind} onChange={setKind} tabs={[['', L('All', 'அனைத்தும்')], ['customer', L('Customer', 'வாடிக்கையாளர்')], ['vendor', L('Vendor', 'விவசாயி')]]} />
      <Range ctx={ctx} value={range} onChange={setRange} />
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <div className="panel"><DataTable rows={data.returns.map(r => ({ ...r, amountPaise: r.status === 'posted' ? r.amountPaise : 0 }))} onRow={r => nav(vegPath.ret(r.id))} empty={L('No returns.', 'இல்லை.')} columns={[
        { key: 'no', label: L('No.', 'எண்') }, { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'kind', label: L('Kind', 'வகை'), render: r => (r.kind === 'customer' ? L('Customer', 'வாடிக்கையாளர்') : L('Vendor', 'விவசாயி')) },
        { key: 'party', label: L('Who', 'யார்') }, { key: 'items', label: L('Vegetables', 'காய்கறிகள்'), nosort: true }, { key: 'amountPaise', label: L('Credit / debit', 'வரவு / பற்று'), type: 'money' },
        { key: 'status', label: L('Status', 'நிலை'), render: r => <>{<Status s={r.status} />}{r.pendingInspection > 0 && <span className="fbadge gold" style={{ marginLeft: 4 }}>{L('to inspect', 'ஆய்வுக்கு')}</span>}</> }]} /></div>}
    </>
  );
}

export function ReturnDetail({ ctx }) {
  const { L } = ctx, { id } = useParams();
  const { data: r, error, reload } = useLoad(() => api('/veg/returns/' + id), [id]);
  if (!r) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  return (
    <>
      <BackLink backLabel={L('‹ Back', '‹ பின்செல்')} className="fback" to="/veg/returns">‹ {L('Returns', 'திரும்பியவை')}</BackLink>
      <FinHead title={`${L('Return', 'திரும்பல்')} ${r.no}`} sub={`${dateText(r.date)} · ${r.party ? r.party.name : ''}${r.invoice ? ' · ' + r.invoice.invoiceNo : ''}${r.patti ? ' · ' + r.patti.pattiNo : ''} · ${r.reason}`}>
        <Status s={r.status} />
        {r.pendingInspection > 0 && can(ctx, 'veg', 'vegsell') && <button className="btn pri" onClick={() => ctx.openSheet(<InspectReturnSheet ctx={ctx} r={r} onDone={reload} />)}>{L('Inspect', 'ஆய்வு')}</button>}
        {r.status === 'posted' && can(ctx, 'vegapprove') && <button className="btn ghost" onClick={() => askReason(ctx, { title: L('Cancel ', 'ரத்து ') + r.no, confirmLabel: L('Cancel return', 'ரத்து'), onConfirm: why => api(`/veg/returns/${r.id}/cancel`, 'POST', { reason: why }).then(reload) })}>{L('Cancel', 'ரத்து')}</button>}
      </FinHead>
      <div className="fstats"><Stat label={r.kind === 'customer' ? L('Credited to customer', 'வாடிக்கையாளருக்கு வரவு') : L('Taken off what we owe', 'நிலுவையிலிருந்து கழிவு')} value={inr(r.amountPaise)} /><Stat label={L('Trays', 'தட்டுகள்')} value={r.trays} /></div>
      <div className="panel"><DataTable rows={r.lines.map(l => ({ ...l, id: l.lineId }))} columns={[{ key: 'itemName', label: L('Vegetable', 'காய்கறி') }, { key: 'batchNo', label: L('Batch', 'பேட்ச்') },
        { key: 'qtyMilli', label: L('kg', 'கிலோ'), type: 'num', render: l => kg(l.qtyMilli) }, { key: 'ratePaise', label: L('Rate', 'விலை'), type: 'money', total: false }, { key: 'amountPaise', label: L('Amount', 'தொகை'), type: 'money' },
        ...(r.kind === 'customer' ? [{ key: 'inspected', label: L('Inspection', 'ஆய்வு'), render: l => (l.inspected ? <>{`${L('saleable', 'விற்கக்கூடியது')} ${kg(l.saleableMilli)} · ${L('damaged', 'சேதம்')} ${kg(l.damagedMilli)}`}
          <small className="sub" style={{ display: 'block' }}>{L("In the shop's own stock; the farmer is paid on Patti rate fixing (within two days of the bill: adjusted there; later: as billed, the company's loss)", 'கடையின் இருப்பு')}{l.damagedMilli > 0 ? L(' · damaged: the shop\'s loss', ' · சேதம்: கடையின் நஷ்டம்') : ''}</small></> : <Status s="pending" />) }] : [])]} /></div>
    </>
  );
}
