import React, { useEffect, useRef, useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import SearchSelect from '../components/SearchSelect.jsx';
import { useLoad, DataTable, FinHead, ErrorBox, Loading } from '../finance/ui.jsx';
import { inr, dateText } from '../finance/fin.js';
import { kg, toMilli, toPaise, lineAmount, qtyField, rupeeField, vegPath, partyLabel, roundRupee } from './veg.js';
import { can, PartyPicker, ItemPicker, enterNext, askReason, Status, RoughWork, AdvanceSheet } from './parts.jsx';
import { PattiWhatsApp } from './VegPurchase.jsx';
import { nextDay } from '../utils/dates.js';
import BackLink from '../components/BackLink.jsx';

// Vegetables wholesale: receive a farmer's load, then sell it to customers line by line.
//   Receive load: the farmer's vegetables as they come off the vehicle (bags, bag weight, kg) and the vehicle's freight, cooly, postage and others.
//   Sales entry: one line per customer / vegetable / farmer / kg / rate / cash or credit. It makes each customer's invoice out of that farmer's stock.
// The farmer's Patti (made from the lines sold) comes in the next step.

const blankLoadRow = () => ({ key: Math.random().toString(36).slice(2), itemId: '', grade: '', bags: '', bagWeight: '', qty: '' });
// The kg of a row: the kg typed, or bags × the weight of a bag.
const rowMilli = r => { const q = toMilli(r.qty); if (q) return q; const b = Number(r.bags), w = toMilli(r.bagWeight); return b > 0 && w ? b * w : 0; };

// ---------------- Loads received

export function LoadList({ ctx }) {
  const { L } = ctx, nav = useNavigate(), mayBuy = can(ctx, 'veg', 'vegpurchase');
  const { data, error, reload } = useLoad(() => api('/veg/arrivals'), []);
  const open = a => api('/veg/arrivals/' + a.id).then(v => ctx.openSheet(<LoadSheet ctx={ctx} load={v} row={a} days={data.wastageDays} onDone={reload} />), e => ctx.toast(e.message));
  const due = data ? data.arrivals.filter(a => a.due) : [];
  const closeDue = () => window.confirm(L(`Write off what is unsold of ${due.length} load(s) that are more than ${data.wastageDays} days old, and pay the farmers the minimum amount?`, `${due.length} சரக்குகளின் மீதியை வீணாக்கவா?`)) &&
    api('/veg/arrivals/close-due', 'POST', {}).then(r => { ctx.toast(L(`${r.done.length} load(s) closed${r.failed.length ? `, ${r.failed.length} failed: ${r.failed[0].message}` : ''}`, `${r.done.length} மூடப்பட்டன`)); reload(); }, e => ctx.toast(e.message));
  return (
    <>
      <FinHead title={L('Loads received', 'வந்த சரக்குகள்')} sub={L("A farmer's load as it comes off the vehicle. Sell it from Sales entry.", 'விவசாயியின் சரக்கு. விற்பனை பதிவில் விற்கவும்.')}>
        {mayBuy && due.length > 0 && <button className="btn" onClick={closeDue}>{L(`Write off ${due.length} due load(s)`, `${due.length} சரக்கு வீணாக்கு`)}</button>}
        {mayBuy && <button className="btn pri" onClick={() => nav('/veg/loads/new')}>+ {L('Receive load', 'சரக்கு பெறு')}</button>}
      </FinHead>
      {error ? <ErrorBox error={error} retry={reload} /> : !data ? <Loading /> : <div className="panel"><DataTable rows={data.arrivals} onRow={open} empty={L('No loads yet.', 'சரக்கு இல்லை.')} columns={[
        { key: 'no', label: L('Load', 'எண்') }, { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'farmer', label: L('Farmer', 'விவசாயி') }, { key: 'items', label: L('Vegetables', 'காய்கறிகள்'), nosort: true },
        { key: 'totalMilli', label: L('Received', 'பெற்றது'), type: 'num', render: a => kg(a.totalMilli) }, { key: 'leftMilli', label: L('Left', 'மீதி'), type: 'num', render: a => kg(a.leftMilli) }, { key: 'ageDays', label: L('Days', 'நாட்கள்'), type: 'num', render: a => (a.status === 'open' ? a.ageDays : '–') },
        { key: 'status', label: L('Status', 'நிலை'), render: a => <><Status s={a.status} />{a.due && <span className="fbadge gold" style={{ marginLeft: 4 }}>{L('Write off', 'வீணாக்கு')}</span>}</> }]} /></div>}
    </>
  );
}

function LoadSheet({ ctx, load, row, days, onDone }) {
  const { L } = ctx, t = load.transport, approver = can(ctx, 'vegapprove'), early = !(row && row.due);
  const close = reason => api(`/veg/arrivals/${load.id}/close`, 'POST', reason ? { reason } : {}).then(r => { ctx.toast(r.patti ? L(`Closed: ${kg(r.wastedMilli)} written off, ${r.patti.pattiNo} for ${inr(r.patti.netPayablePaise)}`, `மூடப்பட்டது ${r.patti.pattiNo}`) : L('Closed', 'மூடப்பட்டது')); onDone(); ctx.closeSheet(); });
  const writeOff = () => (early
    ? askReason(ctx, { title: L('Close ', 'மூடு ') + load.no + L(' early', ''), confirmLabel: L('Write off & close', 'வீணாக்கி மூடு'), children: <p className="sub">{L(`Less than ${days} days old. The ${kg(load.leftMilli)} that is left is written off and the farmer is paid the minimum amount for it.`, 'மீதி வீணாக்கப்படும்.')}</p>, onConfirm: why => close(why) })
    : window.confirm(L(`Write off ${kg(load.leftMilli)} and pay the farmer the minimum amount for it?`, `${kg(load.leftMilli)} வீணாக்கவா?`)) && close('').catch(e => ctx.toast(e.message)));
  const cancel = () => askReason(ctx, { title: L('Cancel ', 'ரத்து ') + load.no, confirmLabel: L('Cancel load', 'சரக்கை ரத்து செய்'),
    children: <p className="sub">{L('Only while none of it has been sold. Its stock is taken back out.', 'எதுவும் விற்கப்படாதபோது மட்டும்.')}</p>,
    onConfirm: why => api(`/veg/arrivals/${load.id}/cancel`, 'POST', { reason: why }).then(() => { ctx.toast(L('Cancelled', 'ரத்து செய்யப்பட்டது')); onDone(); }) });
  return (
    <div className="fsheet">
      <h2>{load.no} · {load.farmer ? load.farmer.name : ''}</h2>
      <p className="sub">{dateText(load.date)}{load.vehicleNo ? ' · ' + load.vehicleNo : ''} · <Status s={load.status} /></p>
      <DataTable rows={load.lines.map(l => ({ ...l, id: l.lineId }))} columns={[
        { key: 'itemName', label: L('Vegetable', 'காய்கறி') }, { key: 'grade', label: L('Quality', 'தரம்') }, { key: 'bags', label: L('Bags', 'பைகள்'), type: 'num', render: l => l.bags || '–' },
        { key: 'qtyMilli', label: L('Received', 'பெற்றது'), type: 'num', render: l => kg(l.qtyMilli) }, { key: 'soldMilli', label: L('Sold', 'விற்றது'), type: 'num', render: l => kg(l.soldMilli) },
        { key: 'leftMilli', label: L('Left', 'மீதி'), type: 'num', render: l => kg(l.leftMilli) }]} />
      {t && <p className="sub">{L('Vehicle charges', 'வண்டி கட்டணம்')} · {t.company}: {L('Freight', 'வாடகை')} {inr(t.freightPaise)} · {L('Cooly', 'கூலி')} {inr(t.coolyPaise || 0)} · {L('Postage', 'தபால்')} {inr(t.postagePaise || 0)} · {L('Cotton box', 'காட்டன் பாக்ஸ்')} {inr(t.cottonBoxPaise || 0)} · {L('Others', 'மற்றவை')} {inr(t.otherPaise)} = <b>{inr(t.chargesPaise)}</b></p>}
      {load.entryStatus && <p className="note">{L('Entered at the counter: it is corrected, or its approval undone, from the arrival itself. ', 'கவுண்டரில் பதிந்தது. ')}<button type="button" className="btn sm" onClick={() => { ctx.closeSheet(); ctx.navigate('/veg/arrival-entry?id=' + load.id); }}>{L('Open the arrival', 'வரவைத் திற')}</button></p>}
      <div className="acts">{!load.entryStatus && load.status === 'open' && load.leftMilli > 0 && can(ctx, 'veg', 'vegpurchase') && (!early || approver) && <button className="btn" onClick={writeOff}>{L('Write off the rest & close', 'மீதியை வீணாக்கி மூடு')}</button>}
        {!load.entryStatus && load.status === 'open' && can(ctx, 'veg', 'vegpurchase') && load.soldMilli === 0 && <button className="btn ghost" onClick={cancel}>{L('Cancel load', 'சரக்கை ரத்து செய்')}</button>}
        <button className="btn" onClick={ctx.closeSheet}>{L('Close', 'மூடு')}</button></div>
    </div>
  );
}

export function LoadForm({ ctx }) {
  const { L } = ctx, nav = useNavigate();
  const items = useLoad(() => api('/veg/items'), []), settings = useLoad(() => api('/veg/settings'), []);
  const [f, setF] = useState({ vendorId: '', date: ctx.data.today, note: '' }), [rows, setRows] = useState([blankLoadRow(), blankLoadRow()]);
  const [tx, setTx] = useState({ companyId: '', vehicleNo: '', lrNo: '', freight: '', cooly: '', postage: '', cottonBox: '', other: '' }), [vehicles, setVehicles] = useState([]);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { if (!tx.companyId) { setVehicles([]); return; } api('/veg/parties/' + tx.companyId).then(r => setVehicles(r.party.vehicles || []), () => setVehicles([])); }, [tx.companyId]);
  if (!items.data || !settings.data) return items.error || settings.error ? <ErrorBox error={items.error || settings.error} /> : <Loading />;
  const grades = settings.data.settings.grades, setRow = (i, k, v) => setRows(rs => { const n = rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)); return i === n.length - 1 && n[i].itemId ? [...n, blankLoadRow()] : n; });
  const used = rows.filter(r => r.itemId), totalMilli = used.reduce((s, r) => s + rowMilli(r), 0);
  const charges = ['freight', 'cooly', 'postage', 'cottonBox', 'other'].reduce((s, k) => s + (toPaise(tx[k]) || 0), 0);
  const save = async () => {
    setErr('');
    if (!f.vendorId) { setErr(L('Choose the farmer', 'விவசாயியைத் தேர்வு செய்யவும்')); return; }
    if (!used.length) { setErr(L('Add at least one vegetable', 'குறைந்தது ஒரு காய்கறி சேர்க்கவும்')); return; }
    if (used.some(r => !rowMilli(r))) { setErr(L('Enter the kg (or the bags and the weight of a bag) on every row', 'ஒவ்வொரு வரிசையிலும் கிலோ அல்லது பைகள் & எடை')); return; }
    const anyTx = tx.companyId || tx.vehicleNo.trim() || tx.lrNo.trim() || charges > 0;
    if (anyTx && !tx.companyId) { setErr(L('Choose the transport company (or clear the vehicle details)', 'போக்குவரத்து நிறுவனத்தைத் தேர்வு செய்யவும்')); return; }
    setBusy(true);
    try {
      const a = await api('/veg/arrivals', 'POST', { vendorId: f.vendorId, date: f.date, note: f.note, ...(anyTx ? { vehicle: tx } : {}),
        lines: used.map(r => ({ itemId: r.itemId, grade: r.grade || grades[0], bags: r.bags, bagWeight: r.bagWeight, qty: r.qty })) });
      ctx.toast(L(`${a.no} received`, `${a.no} பெறப்பட்டது`)); nav('/veg/loads');
    } catch (e) { setErr(e.message); setBusy(false); }
  };
  return (
    <form className="vpatti" onSubmit={e => { e.preventDefault(); save(); }} onKeyDown={enterNext}>
      <BackLink backLabel={L('‹ Back', '‹ பின்செல்')} className="fback" to="/veg/loads">‹ {L('Loads received', 'வந்த சரக்குகள்')}</BackLink>
      <FinHead title={L('Receive load', 'சரக்கு பெறு')} sub={L("What the farmer sent, as it comes off the vehicle. Nothing is paid yet: the Patti is made after it is sold.", 'விவசாயி அனுப்பியது. பட்டி விற்ற பிறகு.')} />
      <div className="panel"><div className="grid g2">
        <PartyPicker ctx={ctx} kind="supplier" value={f.vendorId} onChange={v => setF(x => ({ ...x, vendorId: v }))} label={L('Farmer', 'விவசாயி')} />
        <label className="field">{L('Date', 'தேதி')}<input type="date" value={f.date} max={ctx.data.today} onChange={e => setF({ ...f, date: e.target.value })} required /></label>
      </div></div>
      <div className="panel">
        <h2>{L('Vegetables', 'காய்கறிகள்')}</h2>
        <div className="vrows">
          <div className="vrow vload vhead" aria-hidden="true"><span>{L('Vegetable', 'காய்கறி')}</span><span>{L('Quality', 'தரம்')}</span><span>{L('Bags', 'பைகள்')}</span><span>{L('Bag weight kg', 'பை எடை கிலோ')}</span><span>{L('Total kg', 'மொத்த கிலோ')}</span><span /></div>
          {rows.map((r, i) => (
            <div className="vrow vload" key={r.key}>
              <ItemPicker ctx={ctx} items={items.data.items} value={r.itemId} onChange={v => setRow(i, 'itemId', v)} ariaLabel={`Vegetable ${i + 1}`} />
              <select aria-label="Quality" value={r.grade || grades[0]} onChange={e => setRow(i, 'grade', e.target.value)}>{grades.map(g => <option key={g}>{g}</option>)}</select>
              <input aria-label="Bags" inputMode="numeric" placeholder={L('Bags', 'பைகள்')} value={r.bags} onChange={e => setRow(i, 'bags', e.target.value)} />
              <input aria-label="Bag weight" inputMode="decimal" placeholder={L('kg per bag', 'கிலோ/பை')} value={r.bagWeight} onChange={e => setRow(i, 'bagWeight', e.target.value)} />
              <input aria-label="Total kg" inputMode="decimal" placeholder={rowMilli(r) && !r.qty ? qtyField(rowMilli(r)) : L('Total kg', 'மொத்த கிலோ')} value={r.qty} onChange={e => setRow(i, 'qty', e.target.value)} />
              <button type="button" className="btn sm ghost" aria-label={`Remove row ${i + 1}`} onClick={() => setRows(rs => (rs.length > 1 ? rs.filter((_, j) => j !== i) : [blankLoadRow()]))}>✕</button>
            </div>))}
        </div>
        <button type="button" className="btn sm" onClick={() => setRows(rs => [...rs, blankLoadRow()])}>+ {L('Add row', 'வரிசை சேர்')}</button>
        <p className="sub">{L('Total', 'மொத்தம்')}: <b>{kg(totalMilli)}</b> · {L('Leave Total kg blank to use bags × weight of a bag.', 'மொத்த கிலோ காலியாக இருந்தால் பைகள் × எடை.')}</p>
      </div>
      <div className="panel">
        <h2>{L('Vehicle (if a vehicle brought this load)', 'வண்டி (வண்டியில் வந்தால்)')}</h2>
        <div className="grid g2">
          <PartyPicker ctx={ctx} kind="transport" value={tx.companyId} onChange={v => setTx(x => ({ ...x, companyId: v }))} label={L('Transport company', 'போக்குவரத்து நிறுவனம்')} />
          <label className="field">{L('Vehicle no.', 'வண்டி எண்')}<input list="load-veh" value={tx.vehicleNo} maxLength="20" placeholder="TN 58 AB 1234" onChange={e => setTx(x => ({ ...x, vehicleNo: e.target.value.toUpperCase() }))} /><datalist id="load-veh">{vehicles.map(v => <option key={v} value={v} />)}</datalist></label>
          <label className="field">{L('LR no.', 'LR எண்')}<input value={tx.lrNo} maxLength="40" onChange={e => setTx(x => ({ ...x, lrNo: e.target.value }))} /></label>
          <label className="field">{L('Freight (₹)', 'வாடகை (₹)')}<input inputMode="decimal" value={tx.freight} onChange={e => setTx(x => ({ ...x, freight: e.target.value }))} /></label>
          <label className="field">{L('Cooly / unloading (₹)', 'கூலி (₹)')}<input inputMode="decimal" value={tx.cooly} onChange={e => setTx(x => ({ ...x, cooly: e.target.value }))} /></label>
          <label className="field">{L('Postage (₹)', 'தபால் (₹)')}<input inputMode="decimal" value={tx.postage} onChange={e => setTx(x => ({ ...x, postage: e.target.value }))} /></label>
          <label className="field">{L('Cotton box (₹)', 'காட்டன் பாக்ஸ் (₹)')}<input inputMode="decimal" value={tx.cottonBox} onChange={e => setTx(x => ({ ...x, cottonBox: e.target.value }))} /></label>
          <label className="field">{L('Others (₹)', 'மற்றவை (₹)')}<input inputMode="decimal" value={tx.other} onChange={e => setTx(x => ({ ...x, other: e.target.value }))} /></label>
        </div>
        <p className="sub">{L('We pay the transport company the whole', 'போக்குவரத்து நிறுவனத்திற்கு முழுத் தொகை')}: <b>{inr(charges)}</b>. {L("The farmers' share is taken in their Pattis.", 'விவசாயிகளின் பங்கு பட்டியில்.')}</p>
      </div>
      <div className="panel">
        <label className="field">{L('Note', 'குறிப்பு')}<input value={f.note} maxLength="200" onChange={e => setF({ ...f, note: e.target.value })} /></label>
        {err && <div className="alert" role="alert">{err}</div>}
      </div>
      <div className="vstick"><span className="sub">{L('Total', 'மொத்தம்')} <b className="num">{kg(totalMilli)}</b></span>
        <div className="acts"><button className="btn pri big" disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save load', 'சரக்கைச் சேமி')}</button></div></div>
    </form>
  );
}

// ---------------- Sales entry

const blankSale = () => ({ key: Math.random().toString(36).slice(2), customerId: '', stockKey: '', qty: '', rate: '', mode: 'credit', boxes: '' });

export function SalesEntry({ ctx }) {
  const { L } = ctx;
  const stock = useLoad(() => api('/veg/farmer-stock'), []), customers = useLoad(() => api('/veg/parties?kind=customer'), []);
  const [date, setDate] = useSticky('loads-date', ctx.data.today), [rows, setRows] = useState([blankSale(), blankSale(), blankSale()]), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(null);
  if (!stock.data || !customers.data) return stock.error || customers.error ? <ErrorBox error={stock.error || customers.error} retry={() => { stock.reload(); customers.reload(); }} /> : <Loading />;
  // One choice for each farmer + vegetable, with the kg that farmer still has.
  const groups = new Map();
  for (const s of stock.data.stock) { const k = s.vendorId + '|' + s.itemId, g = groups.get(k) || { key: k, vendorId: s.vendorId, itemId: s.itemId, farmer: s.farmer, code: s.farmerCode, itemName: s.itemName, left: 0 }; g.left += s.availableMilli; groups.set(k, g); }
  const stockOptions = [...groups.values()].map(g => ({ value: g.key, label: `${g.code ? g.code + ' · ' : ''}${g.farmer} · ${g.itemName} · ${kg(g.left)}` }));
  const custOptions = customers.data.parties.map(p => ({ value: p.id, label: partyLabel(p) }));
  const setRow = (i, k, v) => setRows(rs => { const n = rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)); return i === n.length - 1 && (n[i].customerId || n[i].stockKey) ? [...n, blankSale()] : n; });
  // What each row leaves of its farmer's vegetable, counting the rows above it.
  const taken = new Map(), info = rows.map(r => {
    const g = groups.get(r.stockKey), q = toMilli(r.qty) || 0, p = toPaise(r.rate) || 0, before = taken.get(r.stockKey) || 0;
    taken.set(r.stockKey, before + q);
    return { g, q, p, amount: q && p ? lineAmount(q, p) : 0, over: g && q ? Math.max(0, before + q - g.left) : 0 };
  });
  const filled = rows.map((r, i) => i).filter(i => rows[i].customerId || rows[i].stockKey || rows[i].qty || rows[i].rate);
  const total = filled.reduce((s, i) => s + info[i].amount, 0), kgs = filled.reduce((s, i) => s + info[i].q, 0);
  const save = async () => {
    setErr('');
    if (!filled.length) { setErr(L('Add at least one line', 'குறைந்தது ஒரு வரி சேர்க்கவும்')); return; }
    for (const i of filled) {
      const r = rows[i], n = i + 1;
      if (!r.customerId) { setErr(L(`Line ${n}: choose the customer`, `வரி ${n}: வாடிக்கையாளர்`)); return; }
      if (!r.stockKey) { setErr(L(`Line ${n}: choose the farmer's vegetable`, `வரி ${n}: விவசாயி காய்கறி`)); return; }
      if (!info[i].q) { setErr(L(`Line ${n}: enter the kg`, `வரி ${n}: கிலோ`)); return; }
      if (!info[i].p) { setErr(L(`Line ${n}: enter the rate`, `வரி ${n}: விலை`)); return; }
      if (info[i].over) { setErr(L(`Line ${n}: only ${kg(info[i].g.left)} of ${info[i].g.itemName} from ${info[i].g.farmer} is left`, `வரி ${n}: மீதம் ${kg(info[i].g.left)}`)); return; }
    }
    setBusy(true);
    try {
      const r = await api('/veg/sales-entry', 'POST', { date, lines: filled.map(i => ({ customerId: rows[i].customerId, vendorId: info[i].g.vendorId, itemId: info[i].g.itemId, qty: rows[i].qty, rate: rows[i].rate, mode: rows[i].mode, boxes: rows[i].boxes })) });
      setDone(r); setRows([blankSale(), blankSale(), blankSale()]); stock.reload(); ctx.toast(L(`${r.invoices.length} invoice(s) made`, `${r.invoices.length} பில்கள்`));
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <form className="vpatti" onSubmit={e => { e.preventDefault(); save(); }} onKeyDown={enterNext}>
      <FinHead title={L('Sales entry', 'விற்பனை பதிவு')} sub={L("One line for each customer, vegetable and farmer. Each customer's invoice is made, and the kg come out of that farmer's stock.", 'ஒவ்வொரு வரிக்கும் வாடிக்கையாளர், காய்கறி, விவசாயி.')}>
        <label className="field" style={{ margin: 0 }}>{L('Date', 'தேதி')}<input type="date" value={date} max={nextDay(ctx.data.today)} onChange={e => setDate(e.target.value || ctx.data.today)} /></label>
      </FinHead>
      {done && <div className="panel"><h2>{L('Saved', 'சேமிக்கப்பட்டது')} · {inr(done.totalPaise)}</h2>
        {done.invoices.map(i => <p key={i.id} className="sub"><Link to={vegPath.invoice(i.id)}>{i.invoiceNo}</Link> · {i.customer ? i.customer.name : ''} · {inr(i.totalPaise)}</p>)}</div>}
      <div className="panel">
        {stockOptions.length === 0 && <p className="note">{L('No farmer has stock yet. Receive a load first.', 'இருப்பு இல்லை. முதலில் சரக்கு பெறவும்.')} <Link to="/veg/loads/new">{L('Receive load', 'சரக்கு பெறு')}</Link></p>}
        <div className="vrows">
          <div className="vrow vsale vhead" aria-hidden="true"><span>{L('Customer', 'வாடிக்கையாளர்')}</span><span>{L('Farmer · vegetable', 'விவசாயி · காய்கறி')}</span><span>{L('kg', 'கிலோ')}</span><span>{L('Rate ₹/kg', 'விலை')}</span><span>{L('Type', 'வகை')}</span><span>{L('Boxes', 'பெட்டி')}</span><span>{L('Amount', 'தொகை')}</span><span /></div>
          {rows.map((r, i) => (
            <div className="vrow vsale" key={r.key}>
              <SearchSelect value={r.customerId} options={custOptions} onChange={v => setRow(i, 'customerId', v)} ariaLabel={`Customer ${i + 1}`} L={L} placeholder={L('Customer…', 'வாடிக்கையாளர்…')} />
              <div><SearchSelect value={r.stockKey} options={stockOptions} onChange={v => setRow(i, 'stockKey', v)} ariaLabel={`Farmer and vegetable ${i + 1}`} L={L} placeholder={L('Farmer · vegetable…', 'விவசாயி · காய்கறி…')} />
                {info[i].over > 0 && <small className="neg">{L(`${kg(info[i].over)} more than is left`, `${kg(info[i].over)} அதிகம்`)}</small>}</div>
              <input aria-label="kg" inputMode="decimal" placeholder={L('kg', 'கிலோ')} value={r.qty} onChange={e => setRow(i, 'qty', e.target.value)} />
              <input aria-label="Rate" inputMode="decimal" placeholder="₹/kg" value={r.rate} onChange={e => setRow(i, 'rate', e.target.value)} />
              <select aria-label="Type" value={r.mode} onChange={e => setRow(i, 'mode', e.target.value)}><option value="credit">{L('Credit', 'கடன்')}</option><option value="cash">{L('Cash', 'ரொக்கம்')}</option></select>
              <input aria-label="Boxes" inputMode="numeric" placeholder={L('Boxes', 'பெட்டி')} value={r.boxes} onChange={e => setRow(i, 'boxes', e.target.value)} />
              <div className="vamt">{info[i].amount ? <b className="num">{inr(info[i].amount)}</b> : '–'}</div>
              <button type="button" className="btn sm ghost" aria-label={`Remove row ${i + 1}`} onClick={() => setRows(rs => (rs.length > 1 ? rs.filter((_, j) => j !== i) : [blankSale()]))}>✕</button>
            </div>))}
        </div>
        <button type="button" className="btn sm" onClick={() => setRows(rs => [...rs, blankSale()])}>+ {L('Add row', 'வரிசை சேர்')}</button>
        {err && <div className="alert" role="alert">{err}</div>}
      </div>
      <div className="vstick"><span className="sub">{L('Total', 'மொத்தம்')} <b className="num">{inr(total)}</b> · {kg(kgs)}</span>
        <div className="acts"><button className="btn pri big" disabled={busy || !stockOptions.length}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save sales', 'விற்பனையைச் சேமி')}</button></div></div>
    </form>
  );
}

// ---------------- The farmer's Patti, made from what was sold

// Like the Patti on paper: the vegetables sold (kg, rate, value) beside the Patti's own kg and rate (entered; the same unless they differ), then the
// commission (a percentage) and the deductions, the Patti amount, and what the farmer is owed in all.
// "+ Add cash sale": a cash sale of this farmer's vegetable typed on the Patti page. It is saved as a real Sales entry line (cash) of the Patti date, so it is on the day's sheet and the customer's
// records, and the Patti list shows it at once.
function CashSaleAdd({ ctx, vendorId, date, tick, onAdded }) {
  const { L } = ctx, items = useLoad(() => api('/veg/items'), []), mine = useLoad(() => api('/veg/farmer-patti/cash-sales?vendorId=' + vendorId), [vendorId, tick]);
  const [fix, setFix] = useState(null);   // the cash sale being corrected: { id, itemId, qty, rate }
  const saveFix = async () => {
    setErr(''); setBusy(true);
    try { await api('/veg/farmer-patti/cash-sales/' + fix.id, 'PUT', { itemId: fix.itemId, qty: fix.qty, rate: fix.rate }); ctx.toast(L('Cash sale corrected', 'ரொக்க விற்பனை திருத்தப்பட்டது')); setFix(null); setBusy(false); onAdded(); } catch (x) { setErr(x.message); setBusy(false); }
  };
  const removeSale = async r => {
    if (!window.confirm(L(`Remove this cash sale: ${r.itemName} ${kg(r.qtyMilli)}, ${inr(r.amountPaise)}?`, `${r.itemName} ${kg(r.qtyMilli)} ரொக்க விற்பனையை நீக்கவா?`))) return;
    setErr(''); setBusy(true);
    try { await api(`/veg/farmer-patti/cash-sales/${r.id}/delete`, 'POST', {}); ctx.toast(L('Cash sale removed', 'ரொக்க விற்பனை நீக்கப்பட்டது')); setBusy(false); onAdded(); } catch (x) { setErr(x.message); setBusy(false); }
  };
  const [open, setOpen] = useState(false), [f, setF] = useState({ customerId: '', itemId: '', qty: '', rate: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const add = async e => {
    e.preventDefault(); setErr('');
    if (!f.itemId || !toMilli(f.qty) || toPaise(f.rate) == null) { setErr(L('Choose the vegetable and enter the kg and the rate', 'காய்கறி, கிலோ, விலை உள்ளிடவும்')); return; }
    setBusy(true);
    try {
      await api('/veg/farmer-patti/cash-sale', 'POST', { vendorId, date, customerId: f.customerId, itemId: f.itemId, qty: f.qty, rate: f.rate });
      ctx.toast(L('Cash sale added', 'ரொக்க விற்பனை சேர்க்கப்பட்டது')); setF(x => ({ ...x, itemId: '', qty: '', rate: '' })); setBusy(false); onAdded();
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <div className="panel no-print" onKeyDown={e => { if (e.key === 'Enter' && open && e.target.getAttribute && e.target.getAttribute('aria-label') === 'Rate of the cash sale') { e.preventDefault(); e.stopPropagation(); add(e); } }}>   {/* Enter on the rate adds the sale; Enter elsewhere picks / moves to the next box (the form's own Enter handling), never saves the Patti */}
      <button type="button" className="btn sm pri" onClick={() => setOpen(o => !o)}>{open ? '− ' : '+ '}{L('Add cash sale', 'ரொக்க விற்பனை சேர்')}</button>
      {mine.data && mine.data.rows.length > 0 && <div className="scroll" style={{ marginTop: 10 }}><table><thead><tr><th>{L('Date', 'தேதி')}</th><th>{L('Customer', 'வாடிக்கையாளர்')}</th><th>{L('Vegetable', 'காய்கறி')}</th><th className="r">{L('kg', 'கிலோ')}</th><th className="r">{L('Rate', 'விலை')}</th><th className="r">{L('Amount', 'தொகை')}</th><th /></tr></thead>
        <tbody>{mine.data.rows.map(r => fix && fix.id === r.id
          ? <tr key={r.id}><td>{dateText(r.date)}</td><td>{r.customer}</td>
              <td>{items.data ? <ItemPicker ctx={ctx} items={items.data.items.filter(x => x.active !== false)} value={fix.itemId} onChange={v => setFix(x => ({ ...x, itemId: v }))} ariaLabel="Vegetable of the corrected cash sale" /> : <Loading />}</td>
              <td className="r"><input style={{ width: 80 }} inputMode="decimal" aria-label="Kg of the corrected cash sale" value={fix.qty} onChange={e => setFix(x => ({ ...x, qty: e.target.value }))} /></td>
              <td className="r"><input style={{ width: 80 }} inputMode="decimal" aria-label="Rate of the corrected cash sale" value={fix.rate} onChange={e => setFix(x => ({ ...x, rate: e.target.value }))} /></td><td />
              <td className="r"><button type="button" className="btn sm pri" disabled={busy} onClick={saveFix}>{L('Save', 'சேமி')}</button> <button type="button" className="btn sm" onClick={() => setFix(null)}>{L('Cancel', 'ரத்து')}</button></td></tr>
          : <tr key={r.id}><td>{dateText(r.date)}</td><td>{r.customer}</td><td>{r.itemName}</td><td className="r num">{kg(r.qtyMilli)}</td><td className="r num">{inr(r.ratePaise)}</td><td className="r num">{inr(r.amountPaise)}</td>
              <td className="r"><button type="button" className="btn sm" onClick={() => setFix({ id: r.id, itemId: r.itemId, qty: qtyField(r.qtyMilli), rate: rupeeField(r.ratePaise) })}>{L('Edit', 'திருத்து')}</button> <button type="button" className="btn sm" onClick={() => removeSale(r)}>{L('Remove', 'நீக்கு')}</button></td></tr>)}</tbody></table></div>}
      {!open && err && <div className="alert" role="alert">{err}</div>}
      {open && <div style={{ marginTop: 10 }}>
        <p className="sub">{L(`A cash sale of this farmer's vegetable, dated ${dateText(date)}. No customer name is needed. It is saved as a Sales entry line and added to this Patti.`, `இந்த விவசாயியின் காய்கறி ரொக்க விற்பனை, ${dateText(date)} தேதி. பட்டியில் சேரும்.`)}</p>
        <div className="grid g4" style={{ alignItems: 'end' }}>
          <PartyPicker ctx={ctx} kind="customer" value={f.customerId} onChange={v => setF(x => ({ ...x, customerId: v }))} label={L('Customer (blank = cash bill)', 'வாடிக்கையாளர் (காலி = ரொக்க பில்)')} allowAdd={false} />
          <label className="field">{L('Vegetable', 'காய்கறி')}{items.data ? <ItemPicker ctx={ctx} items={items.data.items} value={f.itemId} onChange={v => setF(x => ({ ...x, itemId: v }))} ariaLabel="Vegetable of the cash sale" /> : <Loading />}</label>
          <label className="field">{L('Kg', 'கிலோ')}<input inputMode="decimal" aria-label="Kg of the cash sale" value={f.qty} onChange={e => setF(x => ({ ...x, qty: e.target.value }))} /></label>
          <label className="field">{L('Rate ₹/kg', 'விலை ₹/கிலோ')}<input inputMode="decimal" aria-label="Rate of the cash sale" value={f.rate} onChange={e => setF(x => ({ ...x, rate: e.target.value }))} /></label></div>
        {err && <div className="alert" role="alert">{err}</div>}
        <div className="acts"><button type="button" className="btn pri" disabled={busy} onClick={add}>{busy ? L('Adding…', 'சேர்க்கிறது…') : L('Add to this Patti', 'இந்த பட்டியில் சேர்')}</button></div>
      </div>}
    </div>
  );
}

// The Patti's Load check: for each vegetable the farmer loaded on the Patti date, the boxes / bags / kg loaded, sold on Arrival entries and on Retail bills
// (their numbers), written off, opened into loose kg and left. Every box and bag loaded must be one of these: a row that does not add up is marked, with why.
function LoadCheck({ L, rows, date }) {
  const q = o => [o.boxes ? `${o.boxes} ${L('boxes', 'பெட்டி')}` : '', o.bags ? `${o.bags} ${L('bags', 'பை')}` : '', o.kgMilli ? kg(o.kgMilli) : ''].filter(Boolean).join(' · ') || '–';
  const why = r => [r.over.boxes || r.over.bags ? L(`${q({ boxes: r.over.boxes, bags: r.over.bags })} more sold than loaded${r.unlinked ? ' (an arrival did not pick its load)' : ''}`, `ஏற்றியதை விட ${q({ boxes: r.over.boxes, bags: r.over.bags })} அதிகம் விற்றது`) : '',
    r.drift.boxes || r.drift.bags || r.drift.kgMilli ? L(`the load's stock count differs from its bills by ${q({ boxes: Math.abs(r.drift.boxes), bags: Math.abs(r.drift.bags), kgMilli: Math.abs(r.drift.kgMilli) })} (a bill or arrival deleted or changed?)`, `சரக்கு எண்ணிக்கை பில்களுடன் ${q({ boxes: Math.abs(r.drift.boxes), bags: Math.abs(r.drift.bags), kgMilli: Math.abs(r.drift.kgMilli) })} வேறுபடுகிறது`) : ''].filter(Boolean).join('; ');
  const bad = rows.filter(r => !r.matches);
  return <div className="panel">
    <h3 style={{ marginTop: 0 }}>{L(`Load check · loads of ${dateText(date)}`, `சரக்கு சரிபார்ப்பு · ${dateText(date)}`)} {bad.length ? <span className="fbadge bad">✗ {L(`${bad.length} do not match`, `${bad.length} பொருந்தவில்லை`)}</span> : <span className="fbadge good">✓ {L('All match the load', 'அனைத்தும் பொருந்துகிறது')}</span>}</h3>
    <div className="scroll"><table className="vbill"><thead><tr><th className="l">{L('Vegetable', 'காய்கறி')}</th><th className="l">{L('Load', 'சரக்கு')}</th><th>{L('Loaded', 'ஏற்றியது')}</th><th>{L('Sold on arrivals', 'வரவில் விற்றது')}</th><th>{L('Sold on Retail bills', 'சில்லறை பில்லில் விற்றது')}</th><th>{L('Wastage', 'வீண்')}</th><th>{L('Opened (loose kg)', 'திறந்தது')}</th><th>{L('Left', 'மீதம்')}</th><th className="l">{L('Check', 'சரிபார்ப்பு')}</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.itemId} style={r.matches ? undefined : { background: 'var(--bad-bg, #fdecea)' }}>
        <td className="l"><b>{r.itemName}</b></td><td className="l">{r.loads.join(', ')}</td><td className="r">{q(r.loaded)}</td>
        <td className="r">{q(r.arrivals)}{r.arrivals.nos.length > 0 && <><br /><small className="sub">{r.arrivals.nos.join(', ')}</small></>}</td>
        <td className="r">{q(r.retail)}{r.retail.nos.length > 0 && <><br /><small className="sub">{r.retail.nos.join(', ')}</small></>}</td>
        <td className="r">{q(r.wasted)}</td><td className="r">{q(r.opened)}</td><td className="r">{q(r.left)}{r.kept && (r.kept.boxes || r.kept.bags) ? <><br /><small className="sub">{L(`${q(r.kept)} kept by the shop (Patti)`, `${q(r.kept)} கடை வைத்தது (பட்டி)`)}</small></> : null}</td>
        <td className="l">{r.matches ? <span className="pos">✓ {L('Matches', 'பொருந்துகிறது')}</span> : <span className="neg">✗ {why(r)}</span>}</td></tr>)}</tbody></table></div>
    {bad.length > 0 && <p className="note">{L('The Patti cannot be saved until every row matches: open the arrivals and Retail bills listed, and Load stock, and correct the one that is wrong.', 'எல்லா வரிகளும் பொருந்தும் வரை பட்டியைச் சேமிக்க முடியாது: பட்டியலிட்ட வரவுகள், சில்லறை பில்கள், சரக்கு இருப்பைச் சரிபார்த்து திருத்தவும்.')}</p>}
  </div>;
}

export function FarmerPatti({ ctx }) {
  const { L } = ctx, nav = useNavigate(), [sp, setSp] = useSearchParams();
  // The farmer chosen is in the address (?vendorId=): each farmer opened is a step in the history, so Back (the browser's or the page's) comes back to
  // the farmers waiting, a refresh keeps the farmer, and a Patti opened from here comes back to it. ?arrivals= (Patti now from an arrival) stays only with its farmer.
  const vendorId = sp.get('vendorId') || '';
  const setVendorId = (v, replace = false) => { const n = new URLSearchParams(); if (v) { n.set('vendorId', v); if (v === sp.get('vendorId') && sp.get('arrivals')) n.set('arrivals', sp.get('arrivals')); } setSp(n, { replace }); };
  const [advance, setAdvance] = useState(''), [date, setDate] = useSticky('patti-date', ctx.data.today, sp.get('date') || undefined), [only, setOnly] = useState(true),   // the Patti date's sales only, each vegetable at that day's average (Add more sales: the other days too, each at its own day's average)
    [tick, setTick] = useState(0), [d, setD] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  // The farmers waiting for a Patti up to the Patti date, listed to work through one after another; after a Patti is saved the list comes back for the next farmer.
  // Opened from arrivals (Patti now): the Patti date is today (not an earlier one last used here), and those arrivals are ticked.
  useEffect(() => { if (sp.get('arrivals')) setDate(ctx.data.today); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const queue = useLoad(() => api('/veg/farmer-patti/queue?date=' + date + (only ? '&only=1' : '')), [date, only]), [made, setMade] = useSticky('patti-made', null);   // the Patti just saved: still shown after Open & print and Back
  // The farmer's arrivals not paid in a Patti yet, each paid whole on this Patti when ticked (its kg and the arrival's price; no stock moves): { "arrivalId|lineId": { on, qty, rate, bags, boxes } }.
  const [arr, setArr] = useState({}), loaded = useRef('');
  const [lo, setLo] = useState({});   // load leftover paid on this Patti, like an arrival row: { "loadId|lineId": { on, qty, rate, bags, boxes } }
  const typedDed = useRef(new Set());   // cooly / postage typed over on this Patti (not worked out from the rates per box and bag)
  const advTyped = useRef(false);   // the Advance box typed over on this Patti (otherwise it takes back the advance outstanding by itself)
  const [rows, setRows] = useState([]), [ded, setDed] = useState({ freight: '', cooly: '', koni: '', postage: '', other: '', cottonBox: '' }), [pct, setPct] = useState('10'), [note, setNote] = useState(''), [rentNote, setRentNote] = useState(null);
  const keyOf = a => a.arrivalId + '|' + a.lineId, ticked = Object.keys(arr).filter(k => arr[k].on).sort().join(',');
  useEffect(() => {
    if (!vendorId) { setD(null); loaded.current = ''; return; }
    setErr('');
    const at = `${vendorId}|${date}|${only}|${tick}`, again = loaded.current === at;   // again: only the arrivals ticked changed (their sales leave the rows); the typed figures stay
    api(`/veg/farmer-patti/prepare?vendorId=${vendorId}&date=${date}${only ? '&only=1' : ''}${again && ticked ? '&arrivals=' + encodeURIComponent(ticked) : ''}`).then(r => {
      setD(r); loaded.current = at;
      // x.fixed: the weights and rates saved on Patti rate fixing (Save rates): the first is this row's Patti kg and rate, each further one a line more (more).
      setRows(prev => { const old = again ? new Map(prev.map(x => [x.key, x])) : new Map(); return r.rows.map(x => { if (old.get(x.key)) return old.get(x.key); const fx = x.fixed || [], split = fx.length > 1 && fx.every(y => y.boxes > 0);
        return { key: x.key, qty: qtyField(fx[0] ? fx[0].qtyMilli : x.saleQtyMilli), rate: rupeeField(fx[0] ? fx[0].ratePaise : x.saleRatePaise), bags: x.bags ? String(x.bags) : '', boxes: split ? String(fx[0].boxes) : x.boxes ? String(x.boxes) : '',
          more: fx.slice(1).map(y => ({ qty: qtyField(y.qtyMilli), rate: rupeeField(y.ratePaise), boxes: split ? String(y.boxes) : '' })) }; }); });
      if (again) return;
      setLo({});
      setPct(String(r.commissionPct));
      const want = (sp.get('arrivals') || '').split(',').filter(Boolean), mine = String(sp.get('vendorId') || '') === String(vendorId);   // opened from the arrival register or an arrival (Patti now): those ticked
      setArr(Object.fromEntries((r.arrivals || []).map(a => [keyOf(a), { on: mine && (want.includes(keyOf(a)) || want.includes(a.arrivalId)), qty: qtyField(a.qtyMilli), rate: a.ratePaise ? rupeeField(a.ratePaise) : '', bags: a.bags ? String(a.bags) : '', boxes: a.trays ? String(a.trays) : '' }])));   // the arrival's bags and boxes to start
      setRentNote(r.charges.rentPaise > 0 ? r.charges : null);   // the freight includes the farmer's share of the vehicle rent of the loads
      typedDed.current = new Set();
      setDed({ freight: rupeeField(r.charges.freightPaise), cooly: rupeeField(r.charges.coolyPaise), koni: '', postage: rupeeField(r.charges.postagePaise), other: rupeeField(r.charges.otherPaise), cottonBox: rupeeField(r.charges.cottonBoxPaise) });
      setAdvance(''); advTyped.current = false;   // the advance taken back on this Patti: filled with what is outstanding (up to the Patti amount) until typed over
    }, e => { setErr(e.message); setD(null); });
  }, [vendorId, date, only, tick, ticked]); // eslint-disable-line react-hooks/exhaustive-deps
  const farmers = queue.data ? queue.data.farmers : [];
  const loadBad = d ? (d.loadCheck || []).filter(r => !r.matches).map(r => r.itemName) : [];   // Save Patti waits until every vegetable of the Patti date's loads adds up
  const set = (i, k, v) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const money = v => toPaise(v) || 0;
  const moreOf = i => ((rows[i] && rows[i].more) || []).map(m => ({ q: toMilli(m.qty) || 0, p: toPaise(m.rate) || 0, b: Number(m.boxes) || 0 }));
  const setMore = (i, k, f, v) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, more: (r.more || []).map((m, n) => (n === k ? { ...m, [f]: v } : m)) } : r)));
  const lines = d ? d.rows.map((x, i) => { const q = toMilli(rows[i] && rows[i].qty) || 0, p = toPaise(rows[i] && rows[i].rate) || 0, mo = moreOf(i), mq = mo.reduce((t, m) => t + m.q, 0);
    return { ...x, idx: i, q: q + mq, q1: q, p, amount: (q && p ? lineAmount(q, p) : 0) + mo.reduce((t, m) => t + (m.q && m.p ? lineAmount(m.q, m.p) : 0), 0) }; }) : [];
  // The arrivals ticked: paid whole on this Patti at the kg and rate shown (the arrival's kg less rejected, and its price).
  const arrLines = d ? (d.arrivals || []).map(a => { const k = keyOf(a), e = arr[k] || {}, q = toMilli(e.qty) || 0, p = toPaise(e.rate) || 0; return { ...a, k, on: !!e.on, q, p, amount: e.on && q && p ? lineAmount(q, p) : 0 }; }) : [];
  const chosenArr = arrLines.filter(a => a.on);
  // Arrivals asked for (Patti now) that this farmer has no longer waiting: already paid in a Patti, or not approved.
  const wanted = String(sp.get('vendorId') || '') === String(vendorId) ? (sp.get('arrivals') || '').split(',').filter(Boolean) : [], missing = d ? wanted.filter(w => !arrLines.some(a => a.k === w || a.arrivalId === w)) : [];
  const setA = (k, f, v) => setArr(x => ({ ...x, [k]: { ...(x[k] || {}), [f]: v } }));
  const setAllA = on => setArr(x => { const y = { ...x }; arrLines.forEach(a => { y[a.k] = { ...(y[a.k] || {}), on }; }); return y; });   // the header box ticks or clears every arrival
  // Total kg on the Patti (the Patti kg of the sold lines and the arrivals ticked), to work out the cooly and the other charges.
  // Never more on the Patti than came in: the kg no more than was sold (or received, less rejected), the boxes and bags no more than the arrivals brought.
  // Each over box shows why under it as it is typed; the Patti is not saved while one is over.
  const kgFree = !!ctx.user.isAdmin || can(ctx, 'vegsuperedit');   // the Super Admin / Vegetable Head may put more kg on the Patti than was sold
  const overs = (q, maxMilli, bags, maxBags, boxes, maxBoxes, byBox) => ({ ...(!kgFree && maxMilli > 0 && (toMilli(q) || 0) > maxMilli ? { qty: byBox ? L(`Only ${Math.round(maxMilli / 1000)} box(es) sold`, `${Math.round(maxMilli / 1000)} பெட்டி மட்டுமே விற்றது`) : L(`Only ${kg(maxMilli)} came in`, `${kg(maxMilli)} மட்டுமே வந்தது`) } : {}),
    ...(maxBags != null && (Number(bags) || 0) > maxBags ? { bags: maxBags ? L(`Only ${maxBags} bags came in`, `${maxBags} பை மட்டுமே வந்தது`) : L('No bags came in', 'பை எதுவும் வரவில்லை') } : {}),
    ...(maxBoxes != null && (Number(boxes) || 0) > maxBoxes ? { boxes: maxBoxes ? L(`Only ${maxBoxes} boxes came in`, `${maxBoxes} பெட்டி மட்டுமே வந்தது`) : L('No boxes came in', 'பெட்டி எதுவும் வரவில்லை') } : {}) });
  const rowOver = l => { const r = rows[l.idx] || {}, mo = moreOf(l.idx); return overs(mo.length ? String(l.q / 1000) : r.qty, l.saleQtyMilli, r.bags, l.bags || 0, mo.length ? String((Number(r.boxes) || 0) + mo.reduce((t, m) => t + m.b, 0)) : r.boxes, l.boxes || 0, l.byBox); };   // with the lines more (rates from Patti rate fixing): all of them together
  const arrOver = a => { const e = arr[a.k] || {}; return a.on ? overs(e.qty, a.qtyMilli, e.bags, a.bags || 0, e.boxes, a.trays || 0) : {}; };
  const overNote = (o, k) => (o[k] ? <small className="neg" role="alert" style={{ display: 'block', fontSize: 11.5, lineHeight: 1.25, whiteSpace: 'nowrap' }}>{o[k]}</small> : null);
  const overStyle = (o, k, st) => (o[k] ? { ...st, outline: '2px solid #b42318', color: '#b42318' } : st);
  // Each line like an arrival row: kg, rate per kg, bags, boxes (its unsold boxes and bags filled in; the whole kg: the kg left, loose kg and the kg of the boxes and bags
  // weighed when they were moved to wastage); value = kg × rate.
  const loKg = x => (x.kgMilli || 0) + (x.packMilli || 0);
  const loVal = (x, k) => { const e = lo[x.key] || {}; return e[k] !== undefined ? e[k] : k === 'boxes' ? (x.boxes ? String(x.boxes) : '') : k === 'bags' ? (x.bags ? String(x.bags) : '') : k === 'qty' ? (loKg(x) ? String(loKg(x) / 1000) : '') : ''; };
  const loLines = d ? (d.leftover || []).map(x => { const e = lo[x.key] || {}, q = toMilli(loVal(x, 'qty')) || 0, rt = toPaise(loVal(x, 'rate')) || 0;
    return { ...x, on: !!e.on, q, rt, amount: e.on ? lineAmount(q, rt) : 0, priced: q > 0 && rt > 0, over: overs(loVal(x, 'qty'), x.boxes || x.bags ? 0 : x.kgMilli || 0, loVal(x, 'bags'), x.bags || 0, loVal(x, 'boxes'), x.boxes || 0) }; }) : [];
  const chosenLo = loLines.filter(x => x.on), setLoV = (k, f, v) => setLo(o => ({ ...o, [k]: { ...(o[k] || {}), [f]: v } }));
  const soldMilli = lines.reduce((s, l) => s + l.q, 0), totalMilli = soldMilli + chosenArr.reduce((s, a) => s + (a.q || 0), 0) + chosenLo.reduce((s, x) => s + x.q, 0);
  const whole = v => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : 0; };
  const totalBags = rows.reduce((s, r) => s + whole(r.bags), 0) + chosenArr.reduce((s, a) => s + whole((arr[a.k] || {}).bags), 0) + chosenLo.reduce((s, x) => s + whole(loVal(x, 'bags')), 0);
  const totalBoxes = rows.reduce((s, r) => s + whole(r.boxes) + (r.more || []).reduce((t, m) => t + whole(m.boxes), 0), 0) + chosenArr.reduce((s, a) => s + whole((arr[a.k] || {}).boxes), 0) + chosenLo.reduce((s, x) => s + whole(loVal(x, 'boxes')), 0);
  const goods = lines.reduce((s, l) => s + l.amount, 0) + chosenArr.reduce((s, a) => s + a.amount, 0) + chosenLo.reduce((s, x) => s + x.amount, 0), pctNum = Number(pct), bp = Number.isFinite(pctNum) && pctNum >= 0 && pctNum <= 100 ? Math.round(pctNum * 100) : 0;
  // Cooly and postage per box and bag (Settings): worked out from the Patti's boxes and bags as they change, until typed over (typed: the Patti's own figure).
  const pr = (d && d.packRates) || {}, rateOf = v => toPaise(v) || 0;
  // Cooly: the big boxes (Load invoice: box size Big) at the cooly per big box (blank: as a small box), the rest at the cooly per small box.
  const big = Math.min(totalBoxes, (d && d.bigBoxes) || 0), bigRate = String(pr.coolyBigBox || '').trim() ? pr.coolyBigBox : pr.coolyBox;
  const coolyAuto = String(pr.coolyBox || '').trim() || String(pr.coolyBag || '').trim() || String(pr.coolyBigBox || '').trim() ? (totalBoxes - big) * rateOf(pr.coolyBox) + big * rateOf(bigRate) + totalBags * rateOf(pr.coolyBag) : null;
  // Cooly by pack type: each of the farmer's load lines of the Patti date at its pack type's cooly (Settings: pack types); a line with no pack type (or none priced)
  // at the cooly per small box / big box / bag. Used when the farmer has load lines that day and some rate is set; otherwise the Patti's boxes and bags as above.
  const pts = (d && d.packTypes) || [], plines = (d && d.packLines) || [], ptOf = id => pts.find(x => x.id === id), has$ = v => String(v || '').trim() !== '';
  const packs = new Map(), addPack = (label, n, rate) => { if (!(n > 0)) return; const x = packs.get(label + '|' + rate) || { label, n: 0, rate }; x.n += n; packs.set(label + '|' + rate, x); };
  // Boxes at the line's pack type (Tray, Box, Big box…; none chosen: Box), bags at the Bag pack type: the farmer sends boxes, bags and trays, so the cooly is their total.
  const isBag = x => /bag/i.test(x.name), bagPt = pts.find(isBag), boxPt = pts.find(x => /^box$/i.test(String(x.name).trim())) || pts.find(x => !isBag(x));
  for (const l of plines) {
    const pt = (l.packType && ptOf(l.packType)) || boxPt;
    if (pt) { if (isBag(pt)) addPack(pt.name, (l.boxes || 0) + (l.bags || 0), pt.cooly); else { addPack(pt.name, l.boxes || 0, pt.cooly); if (bagPt) addPack(bagPt.name, l.bags || 0, bagPt.cooly); } continue; }
    addPack(l.boxSize === 'big' ? L('big box', 'பெரிய பெட்டி') : L('box', 'பெட்டி'), l.boxes || 0, l.boxSize === 'big' ? bigRate : pr.coolyBox); addPack(L('bag', 'பை'), l.bags || 0, pr.coolyBag);   // no pack types set: the older rates
  }
  const packList = [...packs.values()].filter(x => x.n > 0), byPacks = plines.length && (pts.some(x => has$(x.cooly)) || has$(pr.coolyBox) || has$(pr.coolyBag) || has$(pr.coolyBigBox)) ? packList.reduce((t, x) => t + x.n * rateOf(x.rate), 0) : null;
  // Postage: the amount in Settings, once per Patti (not per box or bag).
  const postageFlat = String(pr.postageBox || '').trim() ? rateOf(pr.postageBox) : null;
  const autoDed = { cooly: byPacks != null ? byPacks : coolyAuto, postage: postageFlat };
  const dedEff = { ...ded, ...Object.fromEntries(['cooly', 'postage'].filter(k => autoDed[k] != null && !typedDed.current.has(k)).map(k => [k, rupeeField(autoDed[k])])) };
  const commission = Math.floor((goods * bp + 5000) / 10000), taken = commission + ['freight', 'cooly', 'koni', 'postage', 'other', 'cottonBox'].reduce((s, k) => s + money(dedEff[k]), 0), net = roundRupee(goods - taken), deduction = goods - net;   // the amount is whole rupees: the paise are rounded off, so the deductions add up to it
  const outstanding = d ? d.advanceOutstandingPaise || 0 : 0;
  // The farmer's advance still outstanding is taken back on the Patti by itself (as much as the Patti amount allows), until the Advance box is typed over.
  const advEff = advTyped.current ? advance : outstanding > 0 && net > 0 ? rupeeField(Math.min(outstanding, net)) : '', adv = money(advEff);
  const save = async () => {
    setErr('');
    { const l = lines.find(x => Object.keys(rowOver(x)).length), a = chosenArr.find(x => Object.keys(arrOver(x)).length);
      if (l) { const o = rowOver(l); setErr(`${l.itemName}: ${Object.values(o)[0]}`); return; }
      if (a) { const o = arrOver(a); setErr(`${a.itemName} (${a.no}): ${Object.values(o)[0]}`); return; } }
    const bad = chosenArr.find(a => !a.q || !a.p);
    if (bad) { setErr(!bad.p ? L(`Enter the rate for ${bad.itemName} (${bad.no})`, `${bad.itemName}: விலையை உள்ளிடவும்`) : L(`${bad.itemName} (${bad.no}): enter the kg`, `${bad.itemName}: கிலோ உள்ளிடவும்`)); return; }
    { const x = chosenLo.find(y => !y.priced); if (x) { setErr(L(`${x.itemName} leftover (${x.no}): enter the kg and the rate per kg`, `${x.itemName}: கிலோ, விலை உள்ளிடவும்`)); return; } }
    { const x = chosenLo.find(y => Object.keys(y.over).length); if (x) { setErr(`${x.itemName} (${x.no}): ${Object.values(x.over)[0]}`); return; } }
    if (!lines.length && !chosenArr.length && !chosenLo.length) { setErr(L('Nothing to put in the Patti: tick an arrival to pay', 'பட்டியில் சேர்க்க எதுவும் இல்லை')); return; }
    if (lines.some(l => !l.q1)) { setErr(L('Enter the Patti kg on every row', 'ஒவ்வொரு வரிசையிலும் பட்டி கிலோ')); return; }
    if (net < 0) { setErr(L('The deductions are more than the goods are worth', 'பிடித்தம் அதிகம்')); return; }
    if (adv > outstanding) { setErr(L('The advance collected is more than the advance outstanding', 'முன்பணம் அதிகம்')); return; }
    if (adv > net) { setErr(L('The advance collected is more than the Patti amount', 'முன்பணம் பட்டி தொகையை விட அதிகம்')); return; }
    setBusy(true);
    try {
      const p = await api('/veg/farmer-patti', 'POST', { vendorId, date, ...(only ? { only: true } : {}), commissionPct: pct, note, ...dedEff, advance: advEff, rows: rows.map(r => ({ key: r.key, qty: r.qty, rate: r.rate, bags: r.bags, boxes: r.boxes, ...((r.more || []).length ? { more: r.more } : {}) })), arrivals: chosenArr.map(a => ({ arrivalId: a.arrivalId, lineId: a.lineId, qty: arr[a.k].qty, rate: arr[a.k].rate, bags: arr[a.k].bags, boxes: arr[a.k].boxes })), leftover: chosenLo.map(x => ({ loadId: x.loadId, lineId: x.lineId, qty: loVal(x, 'qty'), rate: loVal(x, 'rate'), bags: loVal(x, 'bags'), boxes: loVal(x, 'boxes') })) });
      ctx.toast(L(`${p.pattiNo} made`, `${p.pattiNo} உருவாக்கப்பட்டது`));
      setMade({ id: p.id, pattiNo: p.pattiNo, farmer: (d && d.farmer && d.farmer.name) || '', netPaise: p.figures ? p.figures.netPayablePaise : 0 });
      setVendorId('', true); setD(null); setBusy(false); queue.reload(); window.scrollTo(0, 0);   // the saved farmer's form leaves the history: Back does not reopen it
    } catch (e) { setErr(e.message); setBusy(false); }
  };
  // The lines more of a row (a further weight and rate from Patti rate fixing): their boxes under the row's own, one under the other; both emptied: the line is left out.
  const moreCells = (l, f, w) => ((rows[l.idx] && rows[l.idx].more) || []).map((m, k) => <div key={k} style={{ marginTop: 4 }}><input aria-label={`Patti ${f === 'qty' ? 'kg' : f} ${k + 2} ${l.itemName}`} inputMode={f === 'boxes' ? 'numeric' : 'decimal'} style={{ width: w }} value={m[f] || ''} onChange={e => setMore(l.idx, k, f, e.target.value)} /></div>);
  const field = (k, en, ta) => <label className="field vded">{L(en, ta)}<input inputMode="decimal" value={dedEff[k]} onChange={e => { typedDed.current.add(k); setDed(x => ({ ...x, [k]: e.target.value })); }} />
    {autoDed[k] != null && !typedDed.current.has(k) && <small className="sub">{k === 'cooly' && byPacks != null
      ? L(`${packList.map(x => `${x.n} ${x.label} × ₹${x.rate || 0}`).join(' + ')} (loads of the day)`, `${packList.map(x => `${x.n} ${x.label} × ₹${x.rate || 0}`).join(' + ')} (அன்றைய சரக்கு)`)
      : k === 'cooly' && big > 0
      ? L(`${totalBoxes - big} small box × ₹${pr.coolyBox || 0} + ${big} big box × ₹${bigRate || 0} + ${totalBags} bag × ₹${pr.coolyBag || 0}`, `${totalBoxes - big} சிறிய × ₹${pr.coolyBox || 0} + ${big} பெரிய × ₹${bigRate || 0} + ${totalBags} பை × ₹${pr.coolyBag || 0}`)
      : k === 'postage'
      ? L(`₹${pr.postageBox || 0} per Patti (Settings)`, `ஒரு பட்டிக்கு ₹${pr.postageBox || 0} (அமைப்பு)`)
      : L(`${totalBoxes} box × ₹${pr[k + 'Box'] || 0} + ${totalBags} bag × ₹${pr[k + 'Bag'] || 0}`, `${totalBoxes} பெட்டி × ₹${pr[k + 'Box'] || 0} + ${totalBags} பை × ₹${pr[k + 'Bag'] || 0}`)}</small>}</label>;
  return (
    <form className="vpatti" onSubmit={e => { e.preventDefault(); save(); }} onKeyDown={enterNext}>
      <FinHead title={L("Farmer's Patti", 'விவசாயி பட்டி')} sub={L('Made from what was sold of the farmer\'s loads. Change the Patti kg or rate only where it differs from the sale.', 'விற்றதிலிருந்து பட்டி. வேறுபட்டால் மட்டும் மாற்றவும்.')}>
        <Link className="btn" to={`/veg/pattis?status=cancelled&from=${date}&to=${date}`}>{L('Deleted Pattis', 'நீக்கிய பட்டிகள்')}</Link></FinHead>
      <div className="panel"><div className="grid g2">
        <label className="field">{L('Farmer', 'விவசாயி')}<SearchSelect value={vendorId} onChange={v => { setMade(null); setVendorId(v); }} L={L} ariaLabel="Farmer" placeholder={queue.data ? L('Farmers with sales waiting…', 'விற்பனை காத்திருக்கும் விவசாயிகள்…') : '…'}
          options={farmers.map(f => ({ value: f.vendorId, label: `${f.farmerCode ? f.farmerCode + ' · ' : ''}${f.farmer} · ${kg(f.qtyMilli)} · ${inr(f.valuePaise)}${f.arrivalsMilli ? ` · ${L('arrivals', 'வரவுகள்')} ${kg(f.arrivalsMilli)}` : ''}` }))} /></label>
        <label className="field">{L('Patti date', 'பட்டி தேதி')}<input type="date" value={date} max={ctx.data.today} onChange={e => setDate(e.target.value || ctx.data.today)} /></label>
        <label className="row" style={{ gap: 8, alignItems: 'center', gridColumn: '1 / -1' }}><input type="checkbox" checked={!only} onChange={e => setOnly(!e.target.checked)} />{L("Add more sales: include this farmer's unpaid sales, arrivals and unsold stock of the other days too, each day at its own average (by default only the Patti date's sales, Retail bills, arrivals and stock)", 'மேலும் விற்பனை சேர்: விவசாயியின் எல்லா நாள் விற்பனை, வரவு, இருப்பு (இயல்பாக பட்டி தேதியினது மட்டும்)')}</label>
      </div>
      {made && <div className="panel" role="status" style={{ borderColor: 'var(--good, #1f7a4d)', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <b className="pos">✓ {L(`${made.pattiNo} saved`, `${made.pattiNo} சேமிக்கப்பட்டது`)}</b><span className="sub">{made.farmer} · {inr(made.netPaise)}</span>
        <Link className="btn sm pri" to={vegPath.patti(made.id) + '?print=1'}>{L('Open & print', 'திற / அச்சிடு')}</Link><PattiWhatsApp ctx={ctx} id={made.id} /><button type="button" className="btn sm ghost" onClick={() => setMade(null)}>{L('Close', 'மூடு')}</button></div>}
      {!vendorId && farmers.length > 0 && <div className="panel"><h3 style={{ marginTop: 0 }}>{only ? L(`Sales of ${dateText(date)} waiting for a Patti (${farmers.length})`, `${dateText(date)} விற்பனை, பட்டிக்கு காத்திருப்பவர்கள் (${farmers.length})`) : L(`Waiting for a Patti up to ${dateText(date)} (${farmers.length})`, `${dateText(date)} வரை பட்டிக்கு காத்திருப்பவர்கள் (${farmers.length})`)}</h3>
        <div className="scroll"><table className="vbill"><thead><tr><th>{L('Code', 'குறி')}</th><th>{L('Farmer', 'விவசாயி')}</th><th>{L('Place', 'ஊர்')}</th><th className="r">{L('Sold kg', 'விற்ற கிலோ')}</th><th className="r">{L('Sold value', 'விற்ற மதிப்பு')}</th><th className="r">{L('Arrivals not in a Patti (kg)', 'பட்டியில் சேராத வரவு (கிலோ)')}</th><th>{L('Load check', 'சரக்கு சரிபார்ப்பு')}</th><th>{L('Last sale', 'கடைசி விற்பனை')}</th><th /></tr></thead>
          <tbody>{farmers.map(f => <tr key={f.vendorId} style={{ cursor: 'pointer' }} onClick={() => { setMade(null); setVendorId(f.vendorId); }}>
            <td>{f.farmerCode}</td><td><b>{f.farmer}</b></td><td>{f.place}</td><td className="r num">{f.qtyMilli ? kg(f.qtyMilli) : ''}</td><td className="r num">{f.valuePaise ? inr(f.valuePaise) : ''}</td>
            <td className="r num">{f.arrivalsMilli ? kg(f.arrivalsMilli) : ''}{(f.arrivals || []).map((x, i) => <small key={i} className="sub" style={{ display: 'block', whiteSpace: 'nowrap' }}>{x.no} · {x.itemName} {kg(x.qtyMilli)}{x.trays ? ` · ${x.trays} ${L('boxes', 'பெட்டி')}` : ''}{x.bags ? ` · ${x.bags} ${L('bags', 'பை')}` : ''} · {x.loadInvoiceNo ? <b>{L('from', 'இருந்து')} <Link to={'/veg/load-invoices/' + x.loadId} onClick={e => e.stopPropagation()}>{x.loadInvoiceNo}</Link>{x.loadNo ? ` (${L('Load', 'சரக்கு')} ${x.loadNo})` : ''}</b> : <span className="neg">{L('no load invoice picked', 'சரக்கு பில் தேர்வு இல்லை')}</span>}{!x.billStatus ? ` · ${L('not billed', 'பில் இல்லை')}` : x.invoiceNo ? ` · ${x.invoiceNo}` : ''}</small>)}</td>
            <td>{!f.loadCheck || !f.loadCheck.vegetables ? <span className="sub">{L('No load that day', 'அன்று சரக்கு இல்லை')}</span> : f.loadCheck.problems.length ? <span className="fbadge bad" title={f.loadCheck.problems.join(', ')}>✗ {L(`Does not match: ${f.loadCheck.problems.join(', ')}`, `பொருந்தவில்லை: ${f.loadCheck.problems.join(', ')}`)}</span> : <span className="fbadge good">✓ {L('Matches the load', 'சரக்குடன் பொருந்துகிறது')}</span>}</td>
            <td>{f.lastDate ? dateText(f.lastDate) : ''}</td>
            <td><button type="button" className="btn sm pri" onClick={e => { e.stopPropagation(); setMade(null); setVendorId(f.vendorId); }}>{L('Make Patti', 'பட்டி செய்')}</button></td></tr>)}</tbody></table></div></div>}
      {vendorId && <button type="button" className="btn sm" style={{ margin: '4px 0' }} onClick={() => { setVendorId(''); setD(null); }}>‹ {L('All farmers waiting', 'காத்திருக்கும் அனைவரும்')}</button>}
      {queue.data && !farmers.length && <p className="note">{L('No sales are waiting for a Patti. Sell a farmer\'s load from Sales from loads first (Sales entry lines are put in a Patti from Patti rate fixing).', 'பட்டிக்கு விற்பனை இல்லை.')} <Link to="/veg/sales-from-load">{L('Sales entry', 'விற்பனை பதிவு')}</Link></p>}</div>
      {d && <>
        {(d.loadCheck || []).length > 0 && <LoadCheck L={L} rows={d.loadCheck} date={date} />}
        <CashSaleAdd ctx={ctx} vendorId={vendorId} date={date} tick={tick} onAdded={() => { setTick(t => t + 1); queue.reload(); }} />
        <div className="panel"><DataTable rows={lines.map(l => ({ ...l, id: l.key }))} empty={L('Nothing waiting for a Patti.', 'காத்திருப்பது இல்லை.')} columns={[
          { key: 'itemName', label: L('Veg. name', 'காய்கறி'), render: l => <>{l.itemName}{l.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''}{l.saleDate && <span className="muted"> · {dateText(l.saleDate)}</span>}{l.source === 'daysale' && <span className="muted"> · {l.byBox ? L('Retail bill, by the box', 'சில்லறை பில், பெட்டி வாரியாக') : L('Sales entry / Cash', 'விற்பனை பதிவு / ரொக்கம்')}</span>}{(l.fixed || []).length > 0 && <><br /><small className="sub">{L('Rates from Patti rate fixing', 'பட்டி விலை நிர்ணயத்திலிருந்து')}{(l.fixed || []).length > 1 ? ' · ' + L(`${l.fixed.length} lines on the Patti`, `பட்டியில் ${l.fixed.length} வரிகள்`) : ''}</small></>}</> }, { key: 'saleQtyMilli', label: L('Sale qty', 'விற்ற கிலோ'), type: 'num', render: l => (l.byBox ? `${Math.round(l.saleQtyMilli / 1000)} ${L('box', 'பெட்டி')}` : kg(l.saleQtyMilli)) },
          { key: 'saleRatePaise', label: L("Day's average rate", 'நாள் சராசரி விலை'), type: 'money', total: false }, { key: 'saleValuePaise', label: L('Sale value', 'விற்ற மதிப்பு'), type: 'money' },
          { key: 'pq', label: L('Patti qty', 'பட்டி கிலோ'), nosort: true, render: l => <><input aria-label={`Patti kg ${l.itemName}`} inputMode="decimal" style={overStyle(rowOver(l), 'qty', { width: 90 })} value={rows[l.idx] ? rows[l.idx].qty : ''} onChange={e => set(l.idx, 'qty', e.target.value)} />{moreCells(l, 'qty', 90)}{overNote(rowOver(l), 'qty')}</> },
          { key: 'pr', label: L('Patti rate', 'பட்டி விலை'), nosort: true, render: l => <><input aria-label={`Patti rate ${l.itemName}`} inputMode="decimal" style={{ width: 80 }} value={rows[l.idx] ? rows[l.idx].rate : ''} onChange={e => set(l.idx, 'rate', e.target.value)} />{moreCells(l, 'rate', 80)}</> },
          { key: 'bg', label: L('Bags', 'பைகள்'), nosort: true, render: l => <><input aria-label={`Bags ${l.itemName}`} inputMode="numeric" style={overStyle(rowOver(l), 'bags', { width: 64 })} value={rows[l.idx] ? rows[l.idx].bags : ''} onChange={e => set(l.idx, 'bags', e.target.value)} />{overNote(rowOver(l), 'bags')}</> },
          { key: 'bx', label: L('Boxes', 'பெட்டிகள்'), nosort: true, render: l => <><input aria-label={`Boxes ${l.itemName}`} inputMode="numeric" style={overStyle(rowOver(l), 'boxes', { width: 64 })} value={rows[l.idx] ? rows[l.idx].boxes : ''} onChange={e => set(l.idx, 'boxes', e.target.value)} />{moreCells(l, 'boxes', 64)}{overNote(rowOver(l), 'boxes')}</> },
          { key: 'amount', label: L('Patti value', 'பட்டி மதிப்பு'), type: 'money' }]} /></div>
        {missing.length > 0 && <div className="alert" role="alert">{L(`${missing.length} of the arrivals chosen are not waiting for a Patti: already paid in a Patti (or their sales are), or not approved.`, `தேர்ந்த ${missing.length} வரவுகள் பட்டிக்கு காத்திருக்கவில்லை.`)}</div>}
        {arrLines.length > 0 && <div className="panel"><h3 style={{ marginTop: 0 }}>{L('Arrivals of this farmer not in a Patti yet', 'பட்டியில் சேராத இந்த விவசாயியின் வரவுகள்')}</h3>
          <p className="sub">{L('Tick an arrival to pay the farmer for it whole on this Patti: its kg (less rejected) at the arrival price; change them if needed. Billed or not, whatever is left in stock: its bill and Retail bill sales are paid with it (they leave the rows above), and a bill made of it later goes into this Patti, not paid to the farmer again.', 'டிக் செய்த வரவு முழுவதும் இந்த பட்டியில்: அதன் கிலோ, வரவு விலையில். அதன் பில்கள் மீண்டும் செலுத்தப்படாது.')}</p>
          <div className="scroll"><table className="vbill"><thead><tr><th><input type="checkbox" aria-label={L('Select all arrivals', 'அனைத்து வரவுகளையும் தேர்வு செய்')} title={L('Select all', 'அனைத்தும்')} checked={chosenArr.length === arrLines.length} ref={el => { if (el) el.indeterminate = chosenArr.length > 0 && chosenArr.length < arrLines.length; }} onChange={e => setAllA(e.target.checked)} /></th><th>{L('Arrival', 'வரவு')}</th><th>{L('Vegetable', 'காய்கறி')}</th><th>{L('Bill', 'பில்')}</th><th className="r">{L('Kg', 'கிலோ')}</th><th className="r">{L('Rate ₹/kg', 'விலை ₹/கிலோ')}</th><th className="r">{L('Bags', 'பைகள்')}</th><th className="r">{L('Boxes', 'பெட்டிகள்')}</th><th className="r">{L('Value', 'மதிப்பு')}</th></tr></thead>
            <tbody>{arrLines.map(a => <tr key={a.k} className={a.on ? '' : 'off'}>
              <td><input type="checkbox" aria-label={`Pay arrival ${a.no} ${a.itemName}`} checked={a.on} onChange={e => setA(a.k, 'on', e.target.checked)} /></td>
              <td><b>{a.no}</b><br /><small className="sub">{dateText(a.date)}</small></td><td>{a.itemName}{a.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''}</td><td>{a.invoiceNo ? a.invoiceNo : a.billStatus ? a.billStatus : <small className="sub">{L('to bill', 'பில்லுக்கு')}</small>}</td>
              <td className="r"><input className="num" style={overStyle(arrOver(a), 'qty', { width: 90, textAlign: 'right' })} inputMode="decimal" aria-label={`Kg ${a.no} ${a.itemName}`} disabled={!a.on} value={(arr[a.k] || {}).qty || ''} onChange={e => setA(a.k, 'qty', e.target.value)} />{overNote(arrOver(a), 'qty')}</td>
              <td className="r"><input className="num" style={{ width: 80, textAlign: 'right' }} inputMode="decimal" aria-label={`Rate ${a.no} ${a.itemName}`} disabled={!a.on} placeholder={L('rate', 'விலை')} value={(arr[a.k] || {}).rate || ''} onChange={e => setA(a.k, 'rate', e.target.value)} /></td>
              <td className="r"><input className="num" style={overStyle(arrOver(a), 'bags', { width: 60, textAlign: 'right' })} inputMode="numeric" aria-label={`Bags ${a.no} ${a.itemName}`} disabled={!a.on} value={(arr[a.k] || {}).bags || ''} onChange={e => setA(a.k, 'bags', e.target.value)} />{overNote(arrOver(a), 'bags')}</td>
              <td className="r"><input className="num" style={overStyle(arrOver(a), 'boxes', { width: 60, textAlign: 'right' })} inputMode="numeric" aria-label={`Boxes ${a.no} ${a.itemName}`} disabled={!a.on} value={(arr[a.k] || {}).boxes || ''} onChange={e => setA(a.k, 'boxes', e.target.value)} />{overNote(arrOver(a), 'boxes')}</td>
              <td className="r num">{a.on ? inr(a.amount) : ''}</td></tr>)}</tbody></table></div></div>}
        {loLines.length > 0 && <div className="panel vleftover"><h3 style={{ marginTop: 0 }}>{L('Load leftover of this farmer', 'இந்த விவசாயியின் மீதச் சரக்கு')}</h3>
          <p className="sub">{L('What was written off to wastage and what is still unsold of his loads. Tick a line to pay it on this Patti, like an arrival: its kg, the rate per kg, the bags and boxes (no more than are left): the line is then closed, the unsold stock is the shop\'s (sell it on an Order bill) and nothing is paid twice. Deleting the Patti gives it back.', 'டிக் செய்த மீதச் சரக்கு: கிலோ, விலை, பை, பெட்டி.')}</p>
          <div className="scroll"><table className="vbill"><thead><tr><th></th><th>{L('Load', 'சரக்கு')}</th><th>{L('Vegetable', 'காய்கறி')}</th><th>{L('Leftover', 'மீதம்')}</th><th className="r">{L('Kg', 'கிலோ')}</th><th className="r">{L('Rate ₹/kg', 'விலை ₹/கிலோ')}</th><th className="r">{L('Bags', 'பைகள்')}</th><th className="r">{L('Boxes', 'பெட்டிகள்')}</th><th className="r">{L('Value', 'மதிப்பு')}</th></tr></thead>
            <tbody>{loLines.map(x => { const w = x.wasted, u = x.unsold, part = (o, txt) => { const t = [o.boxes ? `${o.boxes} ${L('boxes', 'பெட்டி')}` : '', o.bags ? `${o.bags} ${L('bags', 'பை')}` : '', o.kgMilli + o.looseMilli + (o.packMilli || 0) ? kg(o.kgMilli + o.looseMilli + (o.packMilli || 0)) : ''].filter(Boolean).join(' · '); return t && `${txt}: ${t}`; };
              const box = (k, width, mode) => <input className="num" style={overStyle(x.over, k, { width, textAlign: 'right', ...(k === 'rate' ? {} : { color: '#c62828', fontWeight: 700 }) })} inputMode={mode} aria-label={`Leftover ${k} ${x.no} ${x.itemName}`} disabled={!x.on} value={loVal(x, k)} placeholder={k === 'rate' ? L('rate', 'விலை') : ''} onChange={e => setLoV(x.key, k, e.target.value)} />;
              return <tr key={x.key} className={x.on ? '' : 'off'}>
                <td><input type="checkbox" aria-label={`Pay leftover ${x.no} ${x.itemName}`} checked={x.on} onChange={e => setLoV(x.key, 'on', e.target.checked)} /></td>
                <td><b>{x.no}</b>{x.loadNo ? ' · ' + x.loadNo : ''}<br /><small className="sub">{dateText(x.date)}</small></td><td>{x.itemName}{x.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''}</td>
                <td className="vfix-left">{[part({ ...u, packMilli: x.closingMilli || 0 }, L('unsold', 'விற்காதது')), part(w, L('wasted', 'வீண்'))].filter(Boolean).map((t, i) => <div key={i}><small>{t}</small></div>)}</td>
                <td className="r">{box('qty', 90, 'decimal')}{overNote(x.over, 'qty')}</td><td className="r">{box('rate', 80, 'decimal')}</td>
                <td className="r">{box('bags', 60, 'numeric')}{overNote(x.over, 'bags')}</td><td className="r">{box('boxes', 60, 'numeric')}{overNote(x.over, 'boxes')}</td>
                <td className="r num">{x.on ? inr(x.amount) : ''}</td></tr>; })}</tbody></table></div></div>}
        <div className="panel vpsum">
          <div className="grid g2">
            <div>
              <p style={{ fontSize: 17, margin: '0 0 4px' }}>{L('Total kg', 'மொத்த கிலோ')}: <b className="num">{kg(totalMilli)}</b>{chosenArr.length > 0 && lines.length > 0 && <small className="sub"> ({L('sold', 'விற்றது')} {kg(soldMilli)} + {L('arrivals', 'வரவுகள்')} {kg(totalMilli - soldMilli)})</small>}{totalBags > 0 && <> · {L('Bags', 'பைகள்')} <b className="num">{totalBags}</b></>}{totalBoxes > 0 && <> · {L('Boxes', 'பெட்டிகள்')} <b className="num">{totalBoxes}</b></>}</p>
              <p className="sub">{L('Total vegetable value', 'மொத்த காய்கறி மதிப்பு')}: <b className="num">{inr(goods)}</b></p>
              <label className="field vded">{L('Commission %', 'கமிஷன் %')}<input inputMode="decimal" value={pct} onChange={e => setPct(e.target.value)} /></label>
              <p className="sub">{L('Commission', 'கமிஷன்')}: <b className="num">{inr(commission)}</b></p>
              {rentNote && <p className="sub" style={{ gridColumn: '1 / -1', margin: 0 }}>{L('Freight includes the vehicle rent of the farmer\'s loads', 'வாடகையில் வாகன வாடகை சேர்ந்துள்ளது')} {inr(rentNote.rentPaise)} ({rentNote.rentShares.map(x => `${x.no} ${inr(x.amountPaise)}`).join(', ')})</p>}
              {field('freight', 'Freight (₹)', 'வாடகை (₹)')}{field('cooly', 'Cooly (₹)', 'கூலி (₹)')}{field('koni', 'Koni (₹)', 'கோணி (₹)')}{field('postage', 'Postage (₹)', 'தபால் (₹)')}<label className="field vded">{L('Advance (₹)', 'முன்பணம் (₹)')}<input inputMode="decimal" value={advEff} disabled={!(outstanding > 0)} placeholder={outstanding > 0 ? L(`up to ${inr(Math.min(outstanding, Math.max(0, net)))}`, `${inr(Math.min(outstanding, Math.max(0, net)))} வரை`) : L('no advance outstanding', 'முன்பணம் இல்லை')} onChange={e => { advTyped.current = true; setAdvance(e.target.value); }} />{outstanding > 0 && !advTyped.current && <small className="sub">{L('advance outstanding, taken back here', 'நிலுவை முன்பணம், இங்கு பிடிக்கப்படுகிறது')}</small>}</label>{field('cottonBox', 'Cotton box (₹)', 'காட்டன் பாக்ஸ் (₹)')}{field('other', 'Others (₹)', 'மற்றவை (₹)')}
              {d.charges.count > 0 && <p className="sub">{L(`Freight, cooly, postage, cotton box and others are from ${d.charges.count} load(s) of this farmer; change them if the vehicle's charges are shared with other farmers.`, 'இந்த விவசாயியின் சரக்கு கட்டணங்கள்.')}</p>}
            </div>
            <div>
              <p className="sub">{L('Deduction total', 'மொத்த பிடித்தம்')}: <b className="num">{inr(deduction)}</b></p>
              <p style={{ fontSize: 18 }}>{L('Patti amount', 'பட்டி தொகை')}: <b className="num">{inr(net)}</b></p>
              <p className="sub">{L('Advance outstanding (paid to the farmer earlier)', 'நிலுவை முன்பணம்')}: <b className="num">{inr(outstanding)}</b>
                {can(ctx, 'vegapprove') && d.farmer && <> <button type="button" className="btn sm" onClick={() => ctx.openSheet(<AdvanceSheet ctx={ctx} farmer={d.farmer} onDone={() => setTick(t => t + 1)} />)}>+ {L('Give advance', 'முன்பணம் கொடு')}</button></>}</p>
              <p style={{ fontSize: 18 }}>{L('Balance payable on this Patti', 'இந்த பட்டிக்கு செலுத்த வேண்டியது')}: <b className="num">{inr(net - adv)}</b></p>
              <p className="sub">{L('Opening balance (owed to the farmer, advance aside)', 'தொடக்க நிலுவை (முன்பணம் தவிர)')}: <b className="num">{inr(d.balancePaise + outstanding)}</b></p>
              <p style={{ fontSize: 18 }}>{L('Amount to be paid', 'செலுத்த வேண்டியது')}: <b className="num">{inr(d.balancePaise + outstanding + net - adv)}</b></p>
              {outstanding - adv > 0 && <p className="sub">{L(`${inr(outstanding - adv)} of the advance stays outstanding, for a later Patti.`, `${inr(outstanding - adv)} முன்பணம் நிலுவையில்.`)}</p>}
              <label className="field">{L('Remarks', 'குறிப்பு')}<input value={note} maxLength="300" onChange={e => setNote(e.target.value)} /></label>
            </div>
          </div>
          {err && <div className="alert" role="alert">{err}</div>}
        </div>
        <div className="vstick"><span className="sub">{kg(totalMilli)}{totalBags ? ` · ${totalBags} ${L('bags', 'பைகள்')}` : ''}{totalBoxes ? ` · ${totalBoxes} ${L('boxes', 'பெட்டிகள்')}` : ''} · {L('Patti amount', 'பட்டி தொகை')} <b className="num">{inr(net)}</b></span>
          <div className="acts"><button className="btn pri big" disabled={busy || loadBad.length > 0 || (!lines.length && !chosenArr.length && !chosenLo.length)} title={loadBad.length ? L('The Load check does not match', 'சரக்கு சரிபார்ப்பு பொருந்தவில்லை') : undefined}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save Patti', 'பட்டியைச் சேமி')}</button>
            {loadBad.length > 0 && <span className="neg" role="alert">✗ {L(`Not saved until the Load check matches: ${loadBad.join(', ')}`, `சரக்கு சரிபார்ப்பு பொருந்தும் வரை சேமிக்க முடியாது: ${loadBad.join(', ')}`)}</span>}</div></div>
      </>}
      {vendorId && <RoughWork L={L} storeKey="farmer-patti" />}
      {!d && err && <div className="alert" role="alert">{err}</div>}
    </form>
  );
}
