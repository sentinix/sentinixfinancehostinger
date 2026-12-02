import PattiSalesTools from './VegPattiSales.jsx';
import { useSticky } from '../utils/sticky.js';
import { BillHeading } from './BillSheet.jsx';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import SearchSelect from '../components/SearchSelect.jsx';
import { useLoad, DataTable, FinHead, Tabs, ErrorBox, Loading, Figures, Stat } from '../finance/ui.jsx';
import { inr, dateText } from '../finance/fin.js';
import { kg, toMilli, toPaise, lineAmount, roundRupee, pattiPreview, deliveryCheck, CHARGE_TYPES, INSPECTION, vegPath, qtyField, rupeeField, buyDeliverRowsFromTable, buyDeliverTemplate, pattiPrintLines, splitPreview, splitGroups, spreadSplit } from './veg.js';
import { Status, PayStatus, can, Range, PartyPicker, ItemPicker, PaySheet, askReason, enterNext, focusInRow, RoughWork, usePrintPage, PATTI_PAGE, WhatsAppPdf } from './parts.jsx';
import { deleteWithLinks } from './VegChanges.jsx';
import pattiLogo from '../assets/patti-logo-right.jpg';   // the KK logo at the top right of the Farmer Patti
import BackLink, { useBackTo } from '../components/BackLink.jsx';

// Vegetables wholesale: transport consignments, purchase Pattis (fast entry, inspection, confirm, corrections) and the quality history.

const BUYER = ctx => can(ctx, 'veg', 'vegpurchase');

// ---------------- Transport

function TransportSheet({ ctx, t, onDone, preset }) {
  const { L } = ctx, isNew = !t;
  const [f, setF] = useState(() => ({ companyId: t ? t.companyId : '', vendorId: t ? t.vendorId : (preset && preset.vendorId) || '', lrNo: t ? t.lrNo : '', vehicleNo: t ? t.vehicleNo : '', dispatchDate: t ? t.dispatchDate : ctx.data.today,
    arrivalDate: t ? t.arrivalDate : '', freight: t ? rupeeField(t.freightPaise) : '', cooly: t ? rupeeField(t.coolyPaise || 0) : '', postage: t ? rupeeField(t.postagePaise || 0) : '', cottonBox: t ? rupeeField(t.cottonBoxPaise || 0) : '', other: t ? rupeeField(t.otherPaise) : '', trays: t ? String(t.trays || '') : '', shortageNote: t ? t.shortageNote : '', damageNote: t ? t.damageNote : '', note: t ? t.note : '' }));
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), set = k => e => setF({ ...f, [k]: e.target.value });
  const submit = async e => {
    e.preventDefault(); setBusy(true); setErr('');
    try { const r = await (isNew ? api('/veg/transports', 'POST', f) : api('/veg/transports/' + t.id, 'PUT', f)); ctx.toast(L('Saved', 'சேமிக்கப்பட்டது')); ctx.closeSheet(); onDone(r); } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <form className="fsheet" onSubmit={submit}>
      <h2>{isNew ? L('New consignment', 'புதிய சரக்கு') : `${t.no} · ${t.company || ''}`}</h2>
      {isNew ? <PartyPicker ctx={ctx} kind="transport" value={f.companyId} onChange={v => setF(x => ({ ...x, companyId: v }))} label={L('Transport company', 'போக்குவரத்து நிறுவனம்')} /> : null}
      <PartyPicker ctx={ctx} kind="supplier" value={f.vendorId} onChange={v => setF(x => ({ ...x, vendorId: v }))} label={L('Vendor (optional)', 'விவசாயி (விருப்பம்)')} />
      <div className="grid g2">
        <label className="field">{L('LR / consignment no.', 'LR எண்')}<input value={f.lrNo} onChange={set('lrNo')} maxLength="40" /></label>
        <label className="field">{L('Vehicle no. (optional)', 'வாகன எண்')}<input value={f.vehicleNo} onChange={set('vehicleNo')} maxLength="20" placeholder="TN 59 AB 1234" /></label>
        <label className="field">{L('Dispatched', 'அனுப்பிய தேதி')}<input type="date" value={f.dispatchDate} onChange={set('dispatchDate')} /></label>
        <label className="field">{L('Arrived', 'வந்த தேதி')}<input type="date" value={f.arrivalDate} onChange={set('arrivalDate')} /></label>
        <label className="field">{L('Freight (₹)', 'வாடகை (₹)')}<input inputMode="decimal" value={f.freight} onChange={set('freight')} /></label>
        <label className="field">{L('Cooly / unloading (₹)', 'கூலி (₹)')}<input inputMode="decimal" value={f.cooly} onChange={set('cooly')} /></label>
        <label className="field">{L('Postage (₹)', 'தபால் கட்டணம் (₹)')}<input inputMode="decimal" value={f.postage} onChange={set('postage')} /></label>
        <label className="field">{L('Cotton box (₹)', 'காட்டன் பாக்ஸ் (₹)')}<input inputMode="decimal" value={f.cottonBox} onChange={set('cottonBox')} /></label>
        <label className="field">{L('Other charges (₹)', 'மற்ற கட்டணம் (₹)')}<input inputMode="decimal" value={f.other} onChange={set('other')} /></label>
        <label className="field">{L('Trays', 'தட்டுகள்')}<input inputMode="numeric" value={f.trays} onChange={set('trays')} /></label>
        <label className="field">{L('Shortage noted', 'குறைவு')}<input value={f.shortageNote} onChange={set('shortageNote')} maxLength="200" /></label>
        <label className="field">{L('Damage noted', 'சேதம்')}<input value={f.damageNote} onChange={set('damageNote')} maxLength="200" /></label>
        <label className="field">{L('Note', 'குறிப்பு')}<input value={f.note} onChange={set('note')} maxLength="200" /></label>
      </div>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy || (isNew && !f.companyId)}>{L('Save', 'சேமி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

export function TransportList({ ctx }) {
  const { L } = ctx, nav = useNavigate(), t = ctx.data.today;
  const [range, setRange] = useSticky('purchase-range-a', { from: t.slice(0, 8) + '01', to: t }), [q, setQ] = useState('');
  const { data, error, reload } = useLoad(() => api(`/veg/transports?from=${range.from}&to=${range.to}&q=${encodeURIComponent(q)}`), [range.from, range.to, q]);
  const pay = async tr => { const c = (await api('/veg/parties/' + tr.companyId)).party; ctx.openSheet(<PaySheet ctx={ctx} party={c} kind="out" max={c.duePaise} transportId={tr.id} onDone={reload} />); };
  return (
    <>
      <FinHead title={L('Transport', 'போக்குவரத்து')} sub={L('Each consignment: LR number, vehicle, dates, freight, cooly, postage; linked to its vendor and Patti.', 'ஒவ்வொரு சரக்கும்: LR, வாகனம், தேதி, வாடகை.')}>
        {BUYER(ctx) && <button className="btn pri" onClick={() => ctx.openSheet(<TransportSheet ctx={ctx} onDone={reload} />)}>+ {L('New consignment', 'புதிய சரக்கு')}</button>}
      </FinHead>
      <Range ctx={ctx} value={range} onChange={setRange}><input className="fsearch" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('LR, vehicle, company, vendor', 'LR, வாகனம், நிறுவனம்')} /></Range>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <div className="panel"><DataTable rows={data.transports} onRow={x => (x.pattiId ? nav(vegPath.patti(x.pattiId)) : BUYER(ctx) && x.status !== 'cancelled' && ctx.openSheet(<TransportSheet ctx={ctx} t={x} onDone={reload} />))}
        empty={L('No consignments in these dates.', 'இந்த தேதிகளில் சரக்கு இல்லை.')} columns={[
          { key: 'no', label: L('No.', 'எண்') }, { key: 'company', label: L('Transport', 'போக்குவரத்து') }, { key: 'lrNo', label: L('LR no.', 'LR எண்') }, { key: 'vehicleNo', label: L('Vehicle', 'வாகனம்') },
          { key: 'vendor', label: L('Vendor', 'விவசாயி') }, { key: 'dispatchDate', label: L('Dispatched', 'அனுப்பியது'), type: 'date' }, { key: 'arrivalDate', label: L('Arrived', 'வந்தது'), type: 'date' },
          { key: 'chargesPaise', label: L('Charges', 'கட்டணம்'), type: 'money' }, { key: 'status', label: L('Status', 'நிலை'), render: x => <Status s={x.status} /> },
          ...(BUYER(ctx) ? [{ key: 'act', label: '', nosort: true, render: x => x.status === 'cancelled' ? null : <span className="facts" onClick={e => e.stopPropagation()}>
            {!x.pattiId && <button className="btn sm" onClick={() => nav(`/veg/pattis/new?vendor=${x.vendorId}&transport=${x.id}`)}>{L('Make Patti', 'பட்டி போடு')}</button>}
            <button className="btn sm" onClick={() => pay(x)}>{L('Pay', 'செலுத்து')}</button>
            {x.status !== 'received' && <button className="btn sm ghost" onClick={() => askReason(ctx, { title: L('Cancel ', 'ரத்து ') + x.no, confirmLabel: L('Cancel consignment', 'ரத்து செய்'), onConfirm: why => api(`/veg/transports/${x.id}/cancel`, 'POST', { reason: why }).then(reload) })}>{L('Cancel', 'ரத்து')}</button>}
          </span> }] : [])]} /></div>}
    </>
  );
}

// ---------------- Pattis

export function PattiList({ ctx }) {
  const { L } = ctx, nav = useNavigate(), t = ctx.data.today;
  const [range, setRange] = useSticky('purchase-range-b', { from: t, to: t }), [status, setStatus] = useSticky('purchase-status-b', ''), [q, setQ] = useState(''), [sp] = useSearchParams();
  useEffect(() => { const st = sp.get('status'); if (st) { setStatus(st); if (sp.get('from')) setRange({ from: sp.get('from'), to: sp.get('to') || sp.get('from') }); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pay = ['pending', 'partial', 'paid'].includes(status) ? status : '', st = pay ? 'confirmed' : status;
  const { data, error, reload } = useLoad(() => api(`/veg/pattis?from=${range.from}&to=${range.to}&status=${st}&payStatus=${pay}&q=${encodeURIComponent(q)}`), [range.from, range.to, status, q]);
  const [sel, setSel] = useState(() => new Set()), [bulk, setBulk] = useState(false);
  const printable = data ? data.pattis.filter(p => p.status !== 'cancelled') : [], chosen = printable.filter(p => sel.has(p.id)).map(p => p.id);
  const flip = id => setSel(x => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  if (bulk) return <BulkPattiSheet ctx={ctx} ids={chosen} onBack={() => setBulk(false)} />;
  return (
    <>
      <FinHead title={L('Purchase · Patti', 'கொள்முதல் · பட்டி')} sub={L('Drafts stay at the top until they are confirmed into stock.', 'உறுதி செய்யும் வரை வரைவுகள் மேலே.')}>
        {BUYER(ctx) && <button className="btn pri big" onClick={() => nav('/veg/pattis/new')}>+ {L('New Patti', 'புதிய பட்டி')}</button>}
        {can(ctx, 'veg') || (can(ctx, 'vegpurchase') && can(ctx, 'vegsell')) ? <button className="btn big" onClick={() => nav('/veg/buy-deliver')}>+ {L('Buy & deliver', 'வாங்கி டெலிவரி')}</button> : null}
      </FinHead>
      <Tabs label="Status" value={status} onChange={setStatus} tabs={[['', L('All', 'அனைத்தும்')], ['draft', L('Drafts', 'வரைவு')], ['confirmed', L('Confirmed', 'உறுதி')], ['cancelled', L('Cancelled', 'ரத்து')], ['pending', L('Payment pending', 'செலுத்த நிலுவை')], ['partial', L('Part paid', 'பகுதி')], ['paid', L('Paid', 'செலுத்தியது')]]} />
      <Range ctx={ctx} value={range} onChange={setRange}><input className="fsearch" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Patti, vendor, vegetable', 'பட்டி, விவசாயி, காய்கறி')} /></Range>
      <ErrorBox error={error} retry={reload} />
      {data && data.pattis.length > 0 && <div className="fbar no-print"><span className="sub">{L('Print many Pattis at once:', 'பல பட்டிகளை ஒரே நேரத்தில் அச்சிட:')}</span>
        <button className="btn sm" onClick={() => setSel(new Set(printable.map(p => p.id)))}>{L(`Select all (${printable.length})`, `அனைத்தும் (${printable.length})`)}</button>
        <button className="btn sm" disabled={!chosen.length} onClick={() => setSel(new Set())}>{L('Clear', 'அழி')}</button>
        <button className="btn sm pri" disabled={!chosen.length} onClick={() => setBulk(true)}>{L(`Print selected (${chosen.length})`, `தேர்ந்தவற்றை அச்சிடு (${chosen.length})`)}</button></div>}
      {!data ? <Loading /> : <div className="panel"><DataTable rows={data.pattis.map(p => ({ ...p, _className: p.status === 'draft' ? 's1' : '' }))} onRow={p => nav(vegPath.patti(p.id))} totals={(() => { const live = data.pattis.filter(p => p.status !== 'cancelled'), sum = k => live.reduce((t, p) => t + (p[k] || 0), 0); return { receivedMilli: kg(sum('receivedMilli')), acceptedMilli: kg(sum('acceptedMilli')), bags: sum('bags') || '', boxes: sum('boxes') || '', netPayablePaise: sum('netPayablePaise'), balancePaise: sum('balancePaise') }; })()} empty={L('No Pattis in these dates.', 'பட்டி இல்லை.')} columns={[
        { key: 'sel', label: L('Print', 'அச்சு'), nosort: true, render: p => (p.status === 'cancelled' ? null : <input type="checkbox" aria-label={`Select ${p.pattiNo}`} checked={sel.has(p.id)} onClick={e => e.stopPropagation()} onChange={() => flip(p.id)} />) },
        { key: 'pattiNo', label: L('Patti', 'பட்டி') }, { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'vendor', label: L('Vendor', 'விவசாயி') }, { key: 'items', label: L('Vegetables', 'காய்கறிகள்'), nosort: true },
        { key: 'receivedMilli', label: L('Received', 'பெற்றது'), type: 'num', render: p => kg(p.receivedMilli) }, { key: 'acceptedMilli', label: L('Accepted', 'ஏற்றது'), type: 'num', render: p => kg(p.acceptedMilli) },
        { key: 'bags', label: L('Bags', 'பைகள்'), type: 'num', render: p => p.bags || '' }, { key: 'boxes', label: L('Boxes', 'பெட்டிகள்'), type: 'num', render: p => p.boxes || '' },
        { key: 'netPayablePaise', label: L('Net payable', 'நிகர தொகை'), type: 'money' }, { key: 'balancePaise', label: L('Balance payable', 'மீதி'), type: 'money' },
        ...(BUYER(ctx) ? [{ key: 'act', label: '', nosort: true, render: p => (p.wasteOf ? null : p.status === 'cancelled' ? <span className="facts" style={{ whiteSpace: 'nowrap' }} onClick={e => e.stopPropagation()}>
          <button className="btn sm" onClick={() => askReason(ctx, { title: L('Bring back ', 'மீண்டும் கொண்டு வா ') + p.pattiNo, confirmLabel: L('Bring back and edit', 'மீட்டு திருத்து'),
            children: <p className="sub">{L('A cancelled Patti is brought back so its date and figures can be corrected. A draft goes back to draft; a Farmer\'s Patti is confirmed again with its sales (not possible if one of them is in another Patti now). The reason is kept.', 'ரத்து செய்த பட்டி மீண்டும் வரும்; தேதி, தொகையை திருத்தலாம்.')}</p>,
            onConfirm: async why => { const r = await api(`/veg/pattis/${p.id}/restore`, 'POST', { reason: why }); reload(); if (r.status === 'draft') nav(`/veg/pattis/${p.id}/edit`); else setTimeout(() => ctx.openSheet(<EditFarmerPattiSheet ctx={ctx} p={r} onDone={reload} />), 50); } })}>{L('Edit', 'திருத்து')}</button>
          <button className="btn sm ghost" style={{ color: 'var(--bad, #b42318)' }} onClick={() => askReason(ctx, { title: L('Delete ', 'நீக்கு ') + p.pattiNo + L(' for good', ' முழுமையாக'), confirmLabel: L('Delete for good', 'முழுமையாக நீக்கு'),
            children: <p className="sub">{L('The cancelled Patti is removed from the list for good. It holds nothing now. Not possible if a payment was ever linked to it. The reason is kept in the activity log.', 'ரத்து செய்த பட்டி பட்டியலிலிருந்து முழுமையாக நீக்கப்படும்.')}</p>,
            onConfirm: why => api(`/veg/pattis/${p.id}?reason=${encodeURIComponent(why)}`, 'DELETE').then(() => { ctx.toast(L('Patti deleted', 'பட்டி நீக்கப்பட்டது')); reload(); }) })}>{L('Delete', 'நீக்கு')}</button>
        </span> : <span className="facts" style={{ whiteSpace: 'nowrap' }} onClick={e => e.stopPropagation()}>
          {p.status === 'draft' && <button className="btn sm" onClick={() => nav(`/veg/pattis/${p.id}/edit`)}>{L('Edit', 'திருத்து')}</button>}
          {p.status === 'confirmed' && p.source === 'sales' && <button className="btn sm" onClick={async () => { try { ctx.openSheet(<EditFarmerPattiSheet ctx={ctx} p={await api('/veg/pattis/' + p.id)} onDone={reload} />); } catch (x) { ctx.toast(x.message); } }}>{L('Edit', 'திருத்து')}</button>}
          {p.status === 'confirmed' && p.source !== 'sales' && <button className="btn sm" onClick={() => nav(vegPath.patti(p.id))}>{L('Open', 'திற')}</button>}
          {(p.status === 'draft' || (p.status === 'confirmed' && p.source === 'sales')) && <button className="btn sm ghost" style={{ color: 'var(--bad, #b42318)' }} onClick={() => askReason(ctx, { title: L('Delete ', 'நீக்கு ') + p.pattiNo, confirmLabel: L('Delete Patti', 'பட்டியை நீக்கு'),
            children: <p className="sub">{p.status === 'draft' ? L('The draft is kept, marked cancelled.', 'வரைவு ரத்து என குறிக்கப்படும்.') : L('The Patti is deleted: its sales and unsold stock are freed to go in a new Patti. Not possible while money is paid on it: reverse that payment first.', 'பட்டி நீக்கப்படும்; அதன் விற்பனை புதிய பட்டிக்கு காத்திருக்கும்.')}</p>,
            onConfirm: why => api(`/veg/pattis/${p.id}/cancel`, 'POST', { reason: why }).then(() => { ctx.toast(L('Patti deleted', 'பட்டி நீக்கப்பட்டது')); reload(); }) })}>{L('Delete', 'நீக்கு')}</button>}
        </span>) }] : []),
        { key: 'status', label: L('Status', 'நிலை'), render: p => <>{<Status s={p.status} />}{p.payStatus && <> <PayStatus s={p.payStatus} L={L} /></>}{p.pendingInspection > 0 && p.status === 'draft' && <span className="fbadge gold" style={{ marginLeft: 4 }}>{p.pendingInspection} {L('to inspect', 'ஆய்வு')}</span>}</> }]} /></div>}
    </>
  );
}

const blankRow = () => ({ key: Math.random().toString(36).slice(2), itemId: '', grade: '', billed: '', received: '', rejected: '', rate: '', trays: '', inspection: { status: 'passed', reason: '', condition: '' } });
const toRow = l => ({ key: l.lineId, lineId: l.lineId, itemId: l.itemId, grade: l.grade, billed: qtyField(l.billedMilli), received: qtyField(l.receivedMilli), rejected: qtyField(l.rejectedMilli), rate: rupeeField(l.ratePaise), trays: l.trays ? String(l.trays) : '',
  inspection: { status: l.inspection.status === 'pending' ? 'passed' : l.inspection.status, reason: l.inspection.reason, condition: l.inspection.condition } });

// The Patti form: a vendor, a consignment, and one row per vegetable. Every figure is worked out as it is typed; Enter on a row's rate adds
// the next row. Save keeps a draft; Save & confirm turns it into stock.
export function PattiForm({ ctx }) {
  const { L } = ctx, nav = useNavigate(), { id } = useParams(), params = new URLSearchParams(window.location.search), isNew = !id;
  const items = useLoad(() => api('/veg/items'), []), settings = useLoad(() => api('/veg/settings'), []);
  const [f, setF] = useState(null), [rows, setRows] = useState([blankRow(), blankRow()]), [charges, setCharges] = useState([]);
  // The vehicle's details and charges are typed here, in the Patti (no separate consignment step): saved with the Patti as its consignment.
  const [tx, setTx] = useState({ companyId: '', vehicleNo: '', lrNo: '', freight: '', cooly: '', postage: '', cottonBox: '', other: '', deduct: true }), [txLoaded, setTxLoaded] = useState(null), [vehicles, setVehicles] = useState([]);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [tried, setTried] = useState(false), firstRef = useRef(null);
  useEffect(() => {
    if (isNew) { setF({ vendorId: params.get('vendor') || '', transportId: params.get('transport') || '', date: ctx.data.today, traysIn: '', traysBack: '', note: '' }); return; }
    api('/veg/pattis/' + id).then(p => {
      if (p.status !== 'draft') { nav(vegPath.patti(p.id), { replace: true }); return; }
      setF({ vendorId: p.vendorId, transportId: p.transportId, date: p.date, traysIn: p.traysIn ? String(p.traysIn) : '', traysBack: p.traysBack ? String(p.traysBack) : '', note: p.note, pattiNo: p.pattiNo });
      setRows([...p.lines.map(toRow), blankRow()]); setCharges(p.charges.map(c => ({ ...c, key: Math.random(), amount: rupeeField(c.amountPaise) })));
    }, e => setErr(e.message));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  // A Patti that already has a consignment (a draft being edited, or one opened from the Transport page) shows its details here.
  useEffect(() => {
    if (!f || !f.transportId || txLoaded) return;
    api('/veg/transports/' + f.transportId).then(t => {
      setTxLoaded({ id: t.id, companyId: t.companyId });
      setTx(x => ({ ...x, companyId: t.companyId, vehicleNo: t.vehicleNo || '', lrNo: t.lrNo || '', freight: rupeeField(t.freightPaise), cooly: rupeeField(t.coolyPaise || 0), postage: rupeeField(t.postagePaise || 0), cottonBox: rupeeField(t.cottonBoxPaise || 0), other: rupeeField(t.otherPaise) }));
      setCharges(cs => cs.filter(c => c.transportId !== t.id));
    }, () => {});
  }, [f && f.transportId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!tx.companyId) { setVehicles([]); return; }
    api('/veg/parties/' + tx.companyId).then(r => setVehicles(r.party.vehicles || []), () => setVehicles([]));
  }, [tx.companyId]);
  if (!f || !items.data || !settings.data) return err ? <ErrorBox error={err} /> : <Loading />;
  const txCharges = [['freight', 'Freight'], ['cooly', 'Cooly'], ['postage', 'Postage'], ['cottonBox', 'Cotton box'], ['other', 'Others']].filter(([k]) => Number(tx[k]) > 0)
    .map(([k, label]) => ({ key: 'tx-' + k, label, type: tx.deduct ? 'vendor_expense' : 'our_expense', amount: tx[k] }));
  const txOn = !!(tx.companyId || tx.vehicleNo.trim() || tx.lrNo.trim() || txCharges.length);
  const s = settings.data.settings, grades = s.grades, pv = pattiPreview(rows, [...charges, ...txCharges], s.pattiAmountOn);
  const setRow = (i, k, v) => setRows(rs => { const n = rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)); return i === n.length - 1 && (k === 'itemId' ? v : true) && n[i].itemId ? [...n, blankRow()] : n; });
  const setIns = (i, k, v) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, inspection: { ...r.inspection, [k]: v }, ...(k === 'status' && v === 'passed' ? { rejected: '' } : {}), ...(k === 'status' && v === 'rejected' ? { rejected: r.received } : {}) } : r)));
  const body = tid => ({ ...f, transportId: tid, lines: rows.filter(r => r.itemId || r.received || r.billed || r.rate).map(r => ({ lineId: r.lineId, itemId: r.itemId, grade: r.grade || grades[0], billed: r.billed, received: String(r.received).trim() ? r.received : r.billed, rejected: r.rejected, rate: r.rate, trays: r.trays, inspection: r.inspection })),
    charges: [...charges, ...txCharges.map(c => ({ ...c, transportId: tid }))].filter(c => c.amount !== '').map(c => ({ label: c.label, type: c.type, amount: c.amount, transportId: c.transportId || '' })) });
  const save = async confirmToo => {
    setTried(true);
    if (!f.vendorId) { setErr(L('Choose the vendor (or + Add Vendor)', 'விவசாயியைத் தேர்வு செய்யவும்')); return; }
    if (pv.errors.length) { setErr(''); return; }
    if (txOn && !tx.companyId) { setErr(L('Choose the transport company (or clear the transport details)', 'போக்குவரத்து நிறுவனத்தைத் தேர்வு செய்யவும்')); return; }
    setBusy(true); setErr('');
    try {
      // The consignment is saved first (created, updated, or cancelled when the transport was removed), then the Patti is saved with it.
      let tid = f.transportId || '';
      if (txOn) {
        const payload = { companyId: tx.companyId, vendorId: f.vendorId, vehicleNo: tx.vehicleNo, lrNo: tx.lrNo, freight: tx.freight, cooly: tx.cooly, postage: tx.postage, cottonBox: tx.cottonBox, other: tx.other, dispatchDate: f.date, arrivalDate: f.date };
        if (tid && txLoaded && txLoaded.companyId !== tx.companyId) { await api(`/veg/transports/${tid}/cancel`, 'POST', { reason: 'Transport company changed on the Patti' }); tid = ''; }
        const t = tid ? await api('/veg/transports/' + tid, 'PUT', payload) : await api('/veg/transports', 'POST', payload);
        tid = t.id; setTxLoaded({ id: t.id, companyId: tx.companyId }); setF(x => ({ ...x, transportId: t.id }));
      } else if (tid) {
        await api(`/veg/transports/${tid}/cancel`, 'POST', { reason: 'Transport removed from the Patti' }); tid = ''; setTxLoaded(null); setF(x => ({ ...x, transportId: '' }));
      }
      let p = await (isNew ? api('/veg/pattis', 'POST', body(tid)) : api('/veg/pattis/' + id, 'PUT', body(tid)));
      if (confirmToo) p = await api(`/veg/pattis/${p.id}/confirm`, 'POST', {});
      ctx.toast(confirmToo ? L(`${p.pattiNo} confirmed into stock`, `${p.pattiNo} இருப்பில் சேர்க்கப்பட்டது`) : L(`${p.pattiNo} saved as draft`, `${p.pattiNo} வரைவாக சேமிக்கப்பட்டது`));
      nav(vegPath.patti(p.id), { replace: true });   // the saved Patti takes the form's place: Back goes where the form was opened from
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  const nextRow = i => e => { if (e.key === 'Enter') { e.preventDefault(); if (i === rows.length - 1) setRows(rs => [...rs, blankRow()]); setTimeout(() => { const el = document.querySelectorAll('.vpatti .vrow:not(.vhead)')[i + 1]; if (el) { const inp = el.querySelector('input'); if (inp) inp.focus(); } }, 30); } };
  return (
    <form className="vpatti" onSubmit={e => { e.preventDefault(); save(false); }} onKeyDown={enterNext}>
      <BackLink backLabel={L('‹ Back', '‹ பின்செல்')} className="fback" to="/veg/pattis">‹ {L('Purchase · Patti', 'கொள்முதல் · பட்டி')}</BackLink>
      <FinHead title={isNew ? L('New Patti', 'புதிய பட்டி') : L('Edit draft ', 'வரைவைத் திருத்து ') + (f.pattiNo || '')} sub={L('The Patti number is given when it is saved. Rates are this Patti\'s own.', 'சேமிக்கும்போது பட்டி எண் கிடைக்கும்.')} />
      <div className="panel">
        <div className="grid g2">
          <PartyPicker ctx={ctx} kind="supplier" value={f.vendorId} onChange={v => setF(x => ({ ...x, vendorId: v }))} label={L('Vendor / farmer', 'விவசாயி / வியாபாரி')} />
          <label className="field">{L('Purchase date', 'கொள்முதல் தேதி')}<input type="date" value={f.date} max={ctx.data.today} onChange={e => setF({ ...f, date: e.target.value })} required /></label>
          <label className="field">{L('Trays received', 'பெற்ற தட்டுகள்')}<input inputMode="numeric" value={f.traysIn} placeholder="0" onChange={e => setF({ ...f, traysIn: e.target.value })} /></label>
          <label className="field">{L('Trays sent back now', 'உடனே திருப்பிய தட்டுகள்')}<input inputMode="numeric" value={f.traysBack} placeholder="0" onChange={e => setF({ ...f, traysBack: e.target.value })} /></label>
        </div>
      </div>
      <div className="panel">
        <h2>{L('Transport (if a vehicle brought this load)', 'போக்குவரத்து (வண்டியில் வந்தால்)')}</h2>
        <div className="grid g2">
          <PartyPicker ctx={ctx} kind="transport" value={tx.companyId} onChange={v => setTx(x => ({ ...x, companyId: v }))} label={L('Transport company', 'போக்குவரத்து நிறுவனம்')} />
          <label className="field">{L('Vehicle no.', 'வண்டி எண்')}<input list="veh-list" value={tx.vehicleNo} maxLength="20" placeholder="TN 58 AB 1234" onChange={e => setTx(x => ({ ...x, vehicleNo: e.target.value.toUpperCase() }))} /><datalist id="veh-list">{vehicles.map(v => <option key={v} value={v} />)}</datalist></label>
          <label className="field">{L('LR no.', 'LR எண்')}<input value={tx.lrNo} maxLength="40" onChange={e => setTx(x => ({ ...x, lrNo: e.target.value }))} /></label>
          <label className="field">{L('Freight (₹)', 'வாடகை (₹)')}<input inputMode="decimal" value={tx.freight} onChange={e => setTx(x => ({ ...x, freight: e.target.value }))} /></label>
          <label className="field">{L('Cooly / unloading (₹)', 'கூலி (₹)')}<input inputMode="decimal" value={tx.cooly} onChange={e => setTx(x => ({ ...x, cooly: e.target.value }))} /></label>
          <label className="field">{L('Postage (₹)', 'தபால் (₹)')}<input inputMode="decimal" value={tx.postage} onChange={e => setTx(x => ({ ...x, postage: e.target.value }))} /></label>
          <label className="field">{L('Cotton box (₹)', 'காட்டன் பாக்ஸ் (₹)')}<input inputMode="decimal" value={tx.cottonBox} onChange={e => setTx(x => ({ ...x, cottonBox: e.target.value }))} /></label>
          <label className="field">{L('Others (₹)', 'மற்றவை (₹)')}<input inputMode="decimal" value={tx.other} onChange={e => setTx(x => ({ ...x, other: e.target.value }))} /></label>
        </div>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 8 }}><input type="checkbox" checked={tx.deduct} onChange={e => setTx(x => ({ ...x, deduct: e.target.checked }))} />{L("Take these charges off this farmer's payment", 'இந்தக் கட்டணங்களை விவசாயியின் தொகையில் பிடித்தம் செய்')}</label>
        <p className="sub">{L('We pay the transport company the whole; the farmer is charged his share on this Patti. Freight, cooly, postage, cotton box and others are saved with the Patti.', 'போக்குவரத்து நிறுவனத்திற்கு முழுத் தொகையையும் நாம் செலுத்துகிறோம்; விவசாயியின் பங்கு இந்த பட்டியில் பிடிக்கப்படும்.')}</p>
      </div>
      <div className="panel">
        <div className="head"><h2>{L('Vegetables', 'காய்கறிகள்')}</h2>
</div>
        <div className="vrows">
          <div className="vrow vp2 vhead" aria-hidden="true"><span>{L('Vegetable', 'காய்கறி')}</span><span>{L('Quality', 'தரம்')}</span><span>{L("Vendor's kg", 'விவசாயி கிலோ')}</span><span>{L('Received kg', 'பெற்ற கிலோ')}</span><span>{L('Rate ₹/kg', 'விலை ₹/கிலோ')}</span><span>{L('Amount', 'தொகை')}</span><span /></div>
          {rows.map((r, i) => { const l = pv.lines.find(x => x.key === r.key); return (
            <div className="vrow vp2" key={r.key}>
              <ItemPicker ctx={ctx} items={items.data.items} value={r.itemId} onChange={v => { setRow(i, 'itemId', v); if (v) focusInRow('.vpatti .vrow:not(.vhead)', i, 'input[aria-label="Vendor\'s kg"]'); }} ariaLabel={`Vegetable ${i + 1}`} />
              <select aria-label="Quality" value={r.grade || grades[0]} onChange={e => setRow(i, 'grade', e.target.value)}>{grades.map(g => <option key={g}>{g}</option>)}</select>
              <input aria-label="Vendor's kg" inputMode="decimal" placeholder={L('Vendor kg', 'விவசாயி கிலோ')} value={r.billed} onChange={e => setRow(i, 'billed', e.target.value)} ref={i === 0 ? firstRef : undefined} />
              <input aria-label="Received kg" placeholder={r.billed ? `${r.billed} (same)` : L('Recd kg', 'பெற்ற கிலோ')} title={L("Leave blank if it is the same as the vendor's kg", 'விவசாயி கிலோ அதே என்றால் காலியாக விடவும்')} inputMode="decimal" value={r.received} onChange={e => setRow(i, 'received', e.target.value)} />
              <input aria-label="Rate" placeholder="₹/kg" inputMode="decimal" value={r.rate} onChange={e => setRow(i, 'rate', e.target.value)} onKeyDown={nextRow(i)} />
              <div className="vamt">{l ? <><b className="num">{inr(l.amountPaise)}</b><small>{l.shortageMilli ? L(`short ${kg(l.shortageMilli)}`, `குறைவு ${kg(l.shortageMilli)}`) : ''}{l.acceptedMilli !== l.receivedMilli ? ` · ${L('accepted', 'ஏற்றது')} ${kg(l.acceptedMilli)}` : ''}</small></> : '–'}</div>
              <button type="button" className="btn sm ghost" aria-label={`Remove row ${i + 1}`} onClick={() => setRows(rs => (rs.length > 1 ? rs.filter((_, j) => j !== i) : [blankRow()]))}>✕</button>
            </div>); })}
        </div>
        <button type="button" className="btn sm" onClick={() => setRows(rs => [...rs, blankRow()])}>+ {L('Add row', 'வரி சேர்')}</button>
        <p className="sub">{L('Tips: Enter moves to the next box (Enter in the rate box starts the next row). Leave Received kg blank when it is the same as the vendor\'s kg.', 'குறிப்பு: Enter அடுத்த பெட்டிக்குச் செல்லும். பெற்ற கிலோ அதே என்றால் காலியாக விடவும்.')}</p>
      </div>
      <div className="panel">
        <h2>{L('Charges', 'கட்டணங்கள்')}</h2>
        {charges.map((c, i) => (
          <div className="vcharge" key={c.key}>
            <input aria-label="Charge" list="vcharge-labels" placeholder={L('Freight, coolie, advance, cotton box…', 'வாடகை, கூலி, முன்பணம், காட்டன் பாக்ஸ்…')} value={c.label} onChange={e => setCharges(cs => cs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
            <select aria-label="Who bears it" value={c.type} onChange={e => setCharges(cs => cs.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)))}>{CHARGE_TYPES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
            <input aria-label="Amount" inputMode="decimal" placeholder="₹" value={c.amount} onChange={e => setCharges(cs => cs.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
            <button type="button" className="btn sm ghost" onClick={() => setCharges(cs => cs.filter((_, j) => j !== i))} aria-label="Remove charge">✕</button>
          </div>))}
        <datalist id="vcharge-labels">{['Freight', 'Cooly', 'Koni', 'Postage', 'Advance', 'Cotton box'].map(x => <option key={x} value={x} />)}</datalist>
        <div className="acts"><button type="button" className="btn sm" onClick={() => setCharges(cs => [...cs, { key: Math.random(), label: '', type: 'our_expense', amount: '' }])}>+ {L('Add charge', 'கட்டணம் சேர்')}</button>
          <button type="button" className="btn sm" onClick={() => setCharges(cs => [...cs, { key: Math.random(), label: 'Advance', type: 'vendor_expense', amount: '' }])}>+ {L('Advance', 'முன்பணம்')}</button>
          <button type="button" className="btn sm" onClick={() => setCharges(cs => [...cs, { key: Math.random(), label: 'Cotton box', type: 'vendor_expense', amount: '' }])}>+ {L('Cotton box', 'காட்டன் பாக்ஸ்')}</button></div>
      </div>
      <div className="panel">
        <Figures items={[[L('Received', 'பெற்றது'), kg(pv.receivedMilli)], [L('Short', 'குறைவு'), kg(pv.shortageMilli)], [L('Rejected', 'நிராகரிப்பு'), kg(pv.rejectedMilli)], [L('Accepted', 'ஏற்றது'), kg(pv.acceptedMilli)],
          [L('Goods', 'பொருள் மதிப்பு'), inr(pv.goodsPaise)], [L('Commission', 'கமிஷன்'), inr(pv.commissionPaise)], [L("Vendor's expenses", 'விவசாயி செலவு'), inr(pv.vendorExpensePaise)], [L('Our expenses', 'நம் செலவு'), inr(pv.ourExpensePaise)],
          [L('Net payable to vendor', 'விவசாயிக்கு நிகர தொகை'), inr(pv.netPayablePaise)], [L('Landed cost of the stock', 'இருப்பின் அடக்க விலை'), inr(pv.landedCostPaise)]]} />
        <label className="field">{L('Note', 'குறிப்பு')}<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} maxLength="300" /></label>
        {(err || (tried && pv.errors.length > 0)) && <div className="alert" role="alert">{err || pv.errors[0]}</div>}
      </div>
      <div className="vstick">
        <span className="sub">{L('Net payable', 'நிகர தொகை')} <b className="num">{inr(pv.netPayablePaise)}</b> · {L('accepted', 'ஏற்றது')} {kg(pv.acceptedMilli)}</span>
        <div className="acts">
          <button className="btn big" disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save draft', 'வரைவு சேமி')}</button>
          <button type="button" className="btn pri big" disabled={busy} onClick={() => save(true)}>{L('Save & confirm into stock', 'சேமித்து இருப்பில் சேர்')}</button>
        </div>
      </div>
    </form>
  );
}

const blankDrop = () => ({ key: Math.random().toString(36).slice(2), customerId: '', qty: '', trays: '' });
const blankBuy = () => ({ key: Math.random().toString(36).slice(2), itemId: '', grade: '', billed: '', received: '', rate: '', trays: '', inspection: { status: 'passed' }, deliveries: [blankDrop()] });

// Buy & deliver: the load is taken from the farmer and delivered to the customers there and then. One row per vegetable (farmer's kg, received,
// rate) and under it who got how many kg. Saving makes the Patti (every row passed, into stock) and one delivered delivery per customer;
// what is not delivered stays in stock. The deliveries are billed later from Distribution.
// Buy & deliver loads from an Excel sheet, one row per delivery. The server checks every row and every load first (nothing is saved); Save makes each
// load's Patti and deliveries. Rows of the same farmer and date are one load; of the same vegetable and rate, one vegetable.
function BuyDeliverUpload({ ctx, onDone }) {
  const { L } = ctx;
  const [rows, setRows] = useState(null), [file, setFile] = useState(''), [date, setDate] = useState(ctx.data.today), [check, setCheck] = useState(null), [done, setDone] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const run = async (list, d, save) => { setBusy(true); setErr(''); try { const r = await api('/veg/buy-deliver/import', 'POST', { rows: list, date: d, ...(save ? { save: true } : {}) }); if (save) { setDone(r); setCheck(null); ctx.toast(L(`${r.saved.length} loads bought and delivered`, `${r.saved.length} சுமைகள் சேமிக்கப்பட்டன`)); } else setCheck(r); } catch (x) { setErr(x.message); } setBusy(false); };
  const choose = async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    setRows(null); setCheck(null); setDone(null); setErr(''); setFile(f.name);
    if (!/\.xlsx$/i.test(f.name)) { setErr(L('Choose an Excel .xlsx file. An older .xls file: open it in Excel and save it as .xlsx.', 'Excel .xlsx கோப்பைத் தேர்ந்தெடுங்கள்.')); return; }
    try { const { readSheet } = await import('read-excel-file/browser'); const r = buyDeliverRowsFromTable(await readSheet(f)); if (r.error) { setErr(r.error); return; } setRows(r.rows); await run(r.rows, date, false); }
    catch (x) { setErr(x.message); }
  };
  const template = async () => { const { default: writeExcelFile } = await import('write-excel-file/browser'); await writeExcelFile(buyDeliverTemplate(), { sheet: 'Buy & deliver', columns: Array(12).fill({ width: 13 }) }).toFile('buy-deliver-template.xlsx'); };
  const s = check && check.summary, shown = done || check;
  return (
    <div className="fsheet">
      <h2>{L('Upload Buy & deliver from Excel', 'Excel-இல் இருந்து வாங்கி டெலிவரி')}</h2>
      <p className="sub">{L('One row per delivery: Date, Farmer, Vegetable, Farmer kg, Received kg, Rate, Customer, Kg, Trays, Transport, Vehicle, Freight. Farmer, customer and transport by code or name; vegetable by product code or name. Rows of the same farmer and date make one Patti; farmer kg once per vegetable (blank = what was delivered); transport, vehicle and freight once per farmer. Every row is checked before anything is saved.',
        'ஒரு டெலிவரிக்கு ஒரு வரிசை. ஒரே விவசாயி, தேதி வரிசைகள் ஒரு பட்டி. சேமிக்கும் முன் ஒவ்வொரு வரிசையும் சரிபார்க்கப்படும்.')}</p>
      <div className="acts"><button type="button" className="btn sm" onClick={() => template().catch(x => setErr(x.message))}>{L('Download a blank sheet', 'வெற்று தாளைப் பதிவிறக்கு')}</button></div>
      <div className="grid g2">
        <label className="field">{L('Date (for rows without one)', 'தேதி (தேதி இல்லாத வரிசைகளுக்கு)')}<input type="date" value={date} max={ctx.data.today} onChange={e => { setDate(e.target.value); if (rows) run(rows, e.target.value, false); }} /></label>
        <label className="field">{L('Excel file', 'Excel கோப்பு')}<input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={choose} /></label>
      </div>
      {busy && !shown && <p className="note">{L('Checking…', 'சரிபார்க்கிறது…')}</p>}
      {s && <p role="status"><b>{file}</b>: {L(`${rows.length} rows · ${s.loads} loads · ${s.errors} with problems`, `${rows.length} வரிசை · ${s.loads} சுமைகள் · ${s.errors} சிக்கல்`)}</p>}
      {shown && shown.rowErrors.length > 0 && <div className="alert" role="alert">{shown.rowErrors.slice(0, 20).map(x => <div key={x.row}>{L('Row', 'வரிசை')} {x.row}: {x.reason}</div>)}</div>}
      {s && s.errors > 0 && <p className="neg">{L('Correct the sheet and choose it again. Nothing has been saved.', 'தாளைத் திருத்தி மீண்டும் தேர்ந்தெடுங்கள். எதுவும் சேமிக்கப்படவில்லை.')}</p>}
      {done && <p className="pos" role="status">{L(`Saved: ${done.saved.map(x => `${x.pattiNo} (${x.farmer}, ${x.deliveries} deliveries)`).join(', ')}.`, `சேமிக்கப்பட்டது: ${done.saved.map(x => x.pattiNo).join(', ')}.`)}</p>}
      {shown && shown.loads.length > 0 && <div className="scroll" style={{ maxHeight: 300, overflowY: 'auto' }}><table style={{ width: '100%', minWidth: 0 }}><thead><tr>
        <th className="l">{L('Farmer', 'விவசாயி')}</th><th className="l">{L('Date', 'தேதி')}</th><th>{L('Veg.', 'காய்')}</th><th>{L('Customers', 'வாடிக்கையாளர்')}</th><th>{L('Kg', 'கிலோ')}</th><th className="l">{L('Result', 'முடிவு')}</th></tr></thead>
        <tbody>{shown.loads.map((l, i) => <tr key={i}><td className="l" style={{ whiteSpace: 'normal' }}>{l.farmer}{l.transport ? <small className="sub"> · {l.transport}</small> : null}</td><td className="l">{dateText(l.date)}</td><td>{l.lines}</td><td>{l.customers}</td><td>{kg(l.kgMilli)}</td>
          <td className="l" style={{ whiteSpace: 'normal', minWidth: 120 }}>{l.status === 'error' ? <span className="neg">{L('Problem', 'சிக்கல்')} · {l.reason}</span> : <span className="pos">{done ? L('Saved', 'சேமிக்கப்பட்டது') : L('Ready', 'தயார்')}</span>} <small className="sub">({L('rows', 'வரிசை')} {l.rows.join(', ')})</small></td></tr>)}</tbody></table></div>}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts">
        {s && <button type="button" className="btn pri" disabled={busy || s.errors > 0 || !s.loads} onClick={() => run(rows, date, true)}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L(`Save ${s.loads} loads`, `${s.loads} சுமைகளைச் சேமி`)}</button>}
        <button type="button" className="btn" onClick={() => { ctx.closeSheet(); if (done) onDone(); }}>{done ? L('Close', 'மூடு') : L('Cancel', 'ரத்து')}</button>
      </div>
    </div>
  );
}

export function BuyDeliverForm({ ctx }) {
  const { L } = ctx, nav = useNavigate();
  const items = useLoad(() => api('/veg/items'), []), settings = useLoad(() => api('/veg/settings'), []), custs = useLoad(() => api('/veg/parties?kind=customer'), []);
  const [f, setF] = useState(() => ({ vendorId: '', date: ctx.data.today, traysIn: '', note: '', transportCompanyId: '', freight: '', vehicleNo: '' })), [rows, setRows] = useState([blankBuy()]), [charges, setCharges] = useState([]);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [tried, setTried] = useState(false), [vehicles, setVehicles] = useState([]);
  if (!items.data || !settings.data || !custs.data) return <Loading />;
  const s = settings.data.settings, grades = s.grades, pv = pattiPreview(rows, [...charges, ...(f.freight ? [{ type: 'our_expense', amount: f.freight }] : [])], s.pattiAmountOn), dc = deliveryCheck(rows.filter(r => r.itemId || r.billed || r.rate));
  const customers = custs.data.parties.filter(c => c.active !== false).map(c => ({ value: c.id, label: c.name }));
  const setRow = (i, k, v) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const setDrop = (i, d, k, v) => setRows(rs => rs.map((r, j) => {
    if (j !== i) return r;
    const ds = r.deliveries.map((x, n) => (n === d ? { ...x, [k]: v } : x));
    return { ...r, deliveries: d === ds.length - 1 && ds[d].customerId ? [...ds, blankDrop()] : ds };
  }));
  const used = rows.filter(r => r.itemId || r.billed || r.rate);
  const save = async () => {
    setTried(true);
    if (!f.vendorId) { setErr(L('Choose the farmer (or + Add Farmer)', 'விவசாயியைத் தேர்வு செய்யவும்')); return; }
    if (f.freight && !f.transportCompanyId) { setErr(L('Choose the transport company the freight is for', 'வாடகை எந்த போக்குவரத்துக்கு என்று தேர்வு செய்யவும்')); return; }
    const problems = [...pv.errors, ...dc.errors];
    if (problems.length) { setErr(problems[0]); return; }
    setBusy(true); setErr('');
    try {
      const r = await api('/veg/buy-deliver', 'POST', { ...f, lines: used.map(r => ({ itemId: r.itemId, grade: r.grade || grades[0], billed: r.billed, received: r.received, rate: r.rate, trays: r.trays,
        deliveries: r.deliveries.filter(d => d.customerId || d.qty).map(d => ({ customerId: d.customerId, qty: d.qty, trays: d.trays })) })),
        charges: charges.filter(c => c.amount !== '').map(c => ({ label: c.label, type: c.type, amount: c.amount })) });
      ctx.toast(L(`${r.patti.pattiNo} bought and ${r.deliveries.length} deliveries made`, `${r.patti.pattiNo} வாங்கி ${r.deliveries.length} டெலிவரி`));
      nav(vegPath.patti(r.patti.id), { replace: true });
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <form className="vpatti" onSubmit={e => { e.preventDefault(); save(); }} onKeyDown={enterNext}>
      <BackLink backLabel={L('‹ Back', '‹ பின்செல்')} className="fback" to="/veg/pattis">‹ {L('Purchase · Patti', 'கொள்முதல் · பட்டி')}</BackLink>
      <FinHead title={L('Buy & deliver', 'வாங்கி டெலிவரி')} sub={L('Taken from the farmer and delivered at once: the Patti and the deliveries are made together. Bill the deliveries later from Distribution.', 'விவசாயியிடம் வாங்கி உடனே டெலிவரி: பட்டியும் டெலிவரியும் ஒன்றாக. பில் பின்னர் டெலிவரியில்.')}>
        <button type="button" className="btn" onClick={() => ctx.openSheet(<BuyDeliverUpload ctx={ctx} onDone={() => nav('/veg/pattis')} />)}>{L('Upload Excel', 'Excel பதிவேற்று')}</button>
      </FinHead>
      <div className="panel">
        <div className="grid g2">
          <PartyPicker ctx={ctx} kind="supplier" value={f.vendorId} onChange={v => setF(x => ({ ...x, vendorId: v }))} label={L('Farmer / vendor', 'விவசாயி / வியாபாரி')} />
          <label className="field">{L('Date', 'தேதி')}<input type="date" value={f.date} max={ctx.data.today} onChange={e => setF({ ...f, date: e.target.value })} required /></label>
          <label className="field">{L('Trays received from the farmer', 'விவசாயியிடம் பெற்ற தட்டுகள்')}<input inputMode="numeric" value={f.traysIn} placeholder="0" onChange={e => setF({ ...f, traysIn: e.target.value })} /></label>
          <PartyPicker ctx={ctx} kind="transport" value={f.transportCompanyId} onChange={(v, t) => { setF(x => ({ ...x, transportCompanyId: v, vehicleNo: '' })); setVehicles(((t && t.vehicles) || []).map(no => ({ no, brand: (t.vehicleBrands || {})[no] || '' }))); }} label={L('Transport company (optional)', 'போக்குவரத்து நிறுவனம் (விருப்பம்)')} />
          <label className="field">{L('Freight ₹ (our expense)', 'வாடகை ₹ (நம் செலவு)')}<input inputMode="decimal" value={f.freight} placeholder="0" onChange={e => setF({ ...f, freight: e.target.value })} /></label>
          <label className="field">{L('Vehicle no. (optional)', 'வண்டி எண் (விருப்பம்)')}<input list="bd-vehicles" value={f.vehicleNo} placeholder={vehicles.length ? L('Choose or type a new one', 'தேர்வு செய்யவும் அல்லது புதியது') : 'TN 59 AB 1234'} maxLength="20" onChange={e => setF({ ...f, vehicleNo: e.target.value.toUpperCase() })} />
            <datalist id="bd-vehicles">{vehicles.map(v => <option key={v.no} value={v.no} label={v.brand} />)}</datalist></label>
        </div>
      </div>
      {rows.map((r, i) => { const l = pv.lines.find(x => x.key === r.key), d = dc.lines[used.indexOf(r)]; return (
        <div className="panel" key={r.key}>
          <div className="head"><h2>{L(`Vegetable ${i + 1}`, `காய்கறி ${i + 1}`)}</h2>
            <button type="button" className="btn sm ghost" aria-label={`Remove vegetable ${i + 1}`} onClick={() => setRows(rs => (rs.length > 1 ? rs.filter((_, j) => j !== i) : [blankBuy()]))}>✕</button></div>
          <div className="grid g2">
            <ItemPicker ctx={ctx} items={items.data.items} value={r.itemId} onChange={v => setRow(i, 'itemId', v)} label={L('Vegetable', 'காய்கறி')} ariaLabel={`Vegetable ${i + 1}`} />
            <label className="field">{L('Quality', 'தரம்')}<select value={r.grade || grades[0]} onChange={e => setRow(i, 'grade', e.target.value)}>{grades.map(g => <option key={g}>{g}</option>)}</select></label>
            <label className="field">{L("Farmer's kg", 'விவசாயி கிலோ')}<input inputMode="decimal" value={r.billed} onChange={e => setRow(i, 'billed', e.target.value)} /></label>
            <label className="field">{L('Received kg', 'பெற்ற கிலோ')}<input inputMode="decimal" placeholder={r.billed ? `${r.billed} (same)` : ''} value={r.received} onChange={e => setRow(i, 'received', e.target.value)} /></label>
            <label className="field">{L('Rate ₹/kg', 'விலை ₹/கிலோ')}<input inputMode="decimal" value={r.rate} onChange={e => setRow(i, 'rate', e.target.value)} /></label>
            <div className="field">{L('Amount', 'தொகை')}<b className="num">{l ? inr(l.amountPaise) : '–'}</b></div>
          </div>
          <h3>{L('Delivered to', 'டெலிவரி')}</h3>
          {r.deliveries.map((x, n) => (
            <div className="vcharge" key={x.key}>
              <SearchSelect L={L} value={x.customerId} options={customers} onChange={v => setDrop(i, n, 'customerId', v)} ariaLabel={`Customer ${n + 1}`} placeholder={L('Customer…', 'வாடிக்கையாளர்…')} />
              <input aria-label="kg delivered" inputMode="decimal" placeholder={L('kg', 'கிலோ')} value={x.qty} onChange={e => setDrop(i, n, 'qty', e.target.value)} />
              <input aria-label="Trays" inputMode="numeric" placeholder={L('Trays', 'தட்டு')} value={x.trays} onChange={e => setDrop(i, n, 'trays', e.target.value)} />
              <button type="button" className="btn sm ghost" aria-label="Remove delivery" onClick={() => setRows(rs => rs.map((y, j) => (j === i ? { ...y, deliveries: y.deliveries.length > 1 ? y.deliveries.filter((_, m) => m !== n) : [blankDrop()] } : y)))}>✕</button>
            </div>))}
          <div className="acts">
            <button type="button" className="btn sm" onClick={() => setRows(rs => rs.map((y, j) => (j === i ? { ...y, deliveries: [...y.deliveries, blankDrop()] } : y)))}>+ {L('Customer', 'வாடிக்கையாளர்')}</button>
            {d && <span className={'sub' + (d.leftMilli < 0 ? ' neg' : '')}>{L(`Received ${kg(d.receivedMilli)} · delivered ${kg(d.deliveredMilli)} · ${d.leftMilli >= 0 ? 'left in stock ' + kg(d.leftMilli) : 'too much by ' + kg(-d.leftMilli)}`,
              `பெற்றது ${kg(d.receivedMilli)} · டெலிவரி ${kg(d.deliveredMilli)} · மீதம் ${kg(d.leftMilli)}`)}</span>}
          </div>
        </div>); })}
      <button type="button" className="btn" onClick={() => setRows(rs => [...rs, blankBuy()])}>+ {L('Another vegetable', 'இன்னொரு காய்கறி')}</button>
      <div className="panel">
        <h2>{L('Charges', 'கட்டணங்கள்')}</h2>
        {charges.map((c, i) => (
          <div className="vcharge" key={c.key}>
            <input aria-label="Charge" placeholder={L('Coolie, commission…', 'கூலி, கமிஷன்…')} value={c.label} onChange={e => setCharges(cs => cs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
            <select aria-label="Who bears it" value={c.type} onChange={e => setCharges(cs => cs.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)))}>{CHARGE_TYPES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
            <input aria-label="Amount" inputMode="decimal" placeholder="₹" value={c.amount} onChange={e => setCharges(cs => cs.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
            <button type="button" className="btn sm ghost" onClick={() => setCharges(cs => cs.filter((_, j) => j !== i))} aria-label="Remove charge">✕</button>
          </div>))}
        <div className="acts"><button type="button" className="btn sm" onClick={() => setCharges(cs => [...cs, { key: Math.random(), label: '', type: 'commission', amount: '' }])}>+ {L('Add charge', 'கட்டணம் சேர்')}</button></div>
        <Figures items={[[L('Received', 'பெற்றது'), kg(pv.receivedMilli)], [L('Delivered', 'டெலிவரி'), kg(dc.deliveredMilli)], [L('Left in stock', 'இருப்பில் மீதம்'), kg(dc.leftMilli)],
          [L('Goods', 'பொருள் மதிப்பு'), inr(pv.goodsPaise)], [L('Net payable to farmer', 'விவசாயிக்கு நிகர தொகை'), inr(pv.netPayablePaise)]]} />
        <label className="field">{L('Note', 'குறிப்பு')}<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} maxLength="300" /></label>
        {(err || (tried && (pv.errors.length > 0 || dc.errors.length > 0))) && <div className="alert" role="alert">{err || pv.errors[0] || dc.errors[0]}</div>}
      </div>
      <div className="vstick">
        <span className="sub">{L('Farmer', 'விவசாயி')} <b className="num">{inr(pv.netPayablePaise)}</b> · {L('delivered', 'டெலிவரி')} {kg(dc.deliveredMilli)}</span>
        <div className="acts"><button className="btn pri big" disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save: buy & deliver', 'சேமி: வாங்கி டெலிவரி')}</button></div>
      </div>
    </form>
  );
}

function InspectSheet({ ctx, p, onDone }) {
  const { L } = ctx;
  const [rows, setRows] = useState(() => p.lines.map(l => ({ lineId: l.lineId, name: l.itemName, received: l.receivedMilli, status: l.inspection.status === 'pending' ? 'passed' : l.inspection.status, rejected: qtyField(l.rejectedMilli), reason: l.inspection.reason, condition: l.inspection.condition })));
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const set = (i, k, v) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const save = async e => { e.preventDefault(); setBusy(true); setErr(''); try { await api(`/veg/pattis/${p.id}/inspect`, 'POST', { lines: rows }); ctx.toast(L('Inspection saved', 'ஆய்வு சேமிக்கப்பட்டது')); ctx.closeSheet(); onDone(); } catch (x) { setErr(x.message); setBusy(false); } };
  return (
    <form className="fsheet" onSubmit={save}>
      <h2>{L('Quality inspection · ', 'தர ஆய்வு · ')}{p.pattiNo}</h2>
      {rows.map((r, i) => (
        <div key={r.lineId} className="vinspect">
          <b>{r.name}</b> <span className="sub">{kg(r.received)}</span>
          <div className="filters" role="group">{INSPECTION.filter(([k]) => k !== 'pending').map(([k, t]) => <button type="button" key={k} aria-pressed={r.status === k} onClick={() => set(i, 'status', k)}>{t}</button>)}</div>
          <div className="grid g2">
            {r.status === 'partial' && <label className="field">{L('Rejected kg', 'நிராகரித்த கிலோ')}<input inputMode="decimal" value={r.rejected} onChange={e => set(i, 'rejected', e.target.value)} /></label>}
            {r.status !== 'passed' && <label className="field">{L('Reason', 'காரணம்')}<input value={r.reason} onChange={e => set(i, 'reason', e.target.value)} maxLength="200" /></label>}
            <label className="field">{L('Condition (optional)', 'நிலை')}<input value={r.condition} onChange={e => set(i, 'condition', e.target.value)} maxLength="80" placeholder={L('Fresh, ripe, wet…', 'புதிது, பழுத்தது…')} /></label>
          </div>
        </div>))}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy}>{L('Save inspection', 'ஆய்வு சேமி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

// Edit a saved Farmer's Patti (made from sales): the date, each row's Patti kg and rate, the commission and the deductions, the advance collected and the remarks. The sales it holds stay.
const EDIT_DEDUCTIONS = [['freight', 'Freight', 'Freight', 'சரக்கு கூலி'], ['cooly', 'Cooly', 'Cooly', 'கூலி'], ['koni', 'Koni', 'Koni', 'கோணி'], ['postage', 'Postage', 'Postage', 'தபால்'], ['other', 'Advance', 'Others', 'மற்றவை'], ['cottonBox', 'Cotton box', 'Cotton box', 'காட்டன் பெட்டி']];
function EditFarmerPattiSheet({ ctx, p, onDone }) {
  const { L } = ctx, money = v => toPaise(v) || 0;
  const taken = label => { const c = (p.charges || []).find(x => x.type === 'vendor_expense' && x.label === label); return c ? rupeeField(c.amountPaise) : ''; };
  const [f, setF] = useState(() => ({ date: p.date, vendorId: p.vendorId, pct: p.commissionPct || '10', advance: rupeeField(p.advancePaise), note: p.note || '', why: '',
    ...Object.fromEntries(EDIT_DEDUCTIONS.map(([k, label]) => [k, taken(label)])) }));
  const [rows, setRows] = useState(() => Object.fromEntries(p.lines.map(l => [l.lineId, { qty: qtyField(l.receivedMilli), rate: rupeeField(l.ratePaise), bags: l.trays ? String(l.trays) : '', boxes: l.boxes ? String(l.boxes) : '' }])));
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [gone, setGone] = useState({});   // rows taken out of the Patti: { [lineId]: true }
  const setRow = (id, k, v) => setRows(r => ({ ...r, [id]: { ...r[id], [k]: v } }));
  const kept = p.lines.filter(l => !gone[l.lineId]);
  const goods = kept.reduce((t, l) => t + lineAmount(toMilli(rows[l.lineId].qty) || 0, toPaise(rows[l.lineId].rate) || 0), 0);
  const pctNum = Number(f.pct), bp = Number.isFinite(pctNum) && pctNum >= 0 && pctNum <= 100 ? Math.round(pctNum * 100) : 0;
  const commission = Math.floor((goods * bp + 5000) / 10000), other = (p.charges || []).filter(c => c.type !== 'commission' && !EDIT_DEDUCTIONS.some(d => d[1] === c.label)).reduce((t, c) => t + c.amountPaise, 0);
  const net = roundRupee(goods - commission - other - EDIT_DEDUCTIONS.reduce((t, d) => t + money(f[d[0]]), 0)), paid = (p.paidPaise || 0);
  // Never more than came in: the kg no more than was sold or received (not for unsold stock bought or a load leftover), the boxes and bags no more than the arrivals brought.
  const approver = can(ctx, 'vegapprove');   // an approver may change a split Patti's kg, boxes and bags: the Patti it was split from gives or takes the difference
  const vegHead = !!ctx.user.isAdmin || can(ctx, 'vegsuperedit');   // the Super Admin / Vegetable Head may put more kg on the Patti than was sold
  const overOf = l => { if ((l.splitLineId && approver) || vegHead) return {}; const r = rows[l.lineId] || {}, o = {}, maxMilli = l.fromStock || l.fromLeftover ? 0 : Math.max(0, (l.saleQtyMilli || 0) - (l.splitMilli || 0)) || (l.splitMilli ? -1 : 0);   // -1: all of it split to others
    if (maxMilli < 0 && (toMilli(r.qty) || 0) !== l.receivedMilli) o.qty = L('All of it is split to other farmers', 'முழுவதும் மற்ற விவசாயிகளுக்கு பிரிக்கப்பட்டது');
    if (maxMilli > 0 && (toMilli(r.qty) || 0) > maxMilli && (toMilli(r.qty) || 0) !== l.receivedMilli) o.qty = L(`Only ${kg(maxMilli)} came in`, `${kg(maxMilli)} மட்டுமே வந்தது`);
    // Boxes and bags (counted for the cooly) are not held to the arrivals when a saved Patti is edited: the office corrects them any day.
    return o; };
  const overNote = (l, k) => { const o = overOf(l); return o[k] ? <small className="neg" role="alert" style={{ display: 'block', fontSize: 11.5 }}>{o[k]}</small> : null; };
  const save = async e => {
    e.preventDefault(); setErr('');
    { const l = kept.find(x => Object.keys(overOf(x)).length); if (l) { setErr(`${l.itemName}: ${Object.values(overOf(l))[0]}`); return; } }
    setBusy(true);
    try {
      await api('/veg/farmer-patti/' + p.id, 'PUT', { reason: f.why, date: f.date, ...(f.vendorId && f.vendorId !== p.vendorId ? { vendorId: f.vendorId } : {}), commissionPct: f.pct, advance: f.advance, note: f.note, ...Object.fromEntries(EDIT_DEDUCTIONS.map(([k]) => [k, f[k]])),
        remove: p.lines.filter(l => gone[l.lineId]).map(l => l.lineId),
        rows: kept.map(l => ({ lineId: l.lineId, qty: rows[l.lineId].qty, rate: rows[l.lineId].rate, bags: rows[l.lineId].bags, boxes: rows[l.lineId].boxes })) });
      ctx.toast(L('Patti saved', 'பட்டி சேமிக்கப்பட்டது')); ctx.closeSheet(); onDone();
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <form className="fsheet vpatti-edit" onSubmit={save}>
      <h2>{L('Edit Patti ', 'பட்டி திருத்து ')}{p.pattiNo}</h2>
      <p className="sub">{L('Change the kg and rate of a row, or remove a vegetable that is wrong (its sales then wait for the next Patti). What the farmer is owed is worked out again. The kg and rate of unsold stock bought on this Patti can change too (the stock moves between the farmer and the shop; not once some of it is sold). Every change is kept with your name and the reason.', 'இந்த பட்டியின் விற்பனை மாறாது. விவசாயிக்கு தர வேண்டிய தொகை மீண்டும் கணக்கிடப்படும்.')}</p>
      <label className="field">{L('Patti date', 'பட்டி தேதி')}<input type="date" value={f.date} max={ctx.data.today} onChange={e => setF({ ...f, date: e.target.value })} required /></label>
      <PartyPicker ctx={ctx} kind="supplier" value={f.vendorId} onChange={v => setF(x => ({ ...x, vendorId: v || p.vendorId, ...(v && v !== p.vendorId ? { advance: '' } : {}) }))} label={L('Farmer', 'விவசாயி')} allowAdd={false} />
      {f.vendorId !== p.vendorId && <p className="note">{L('The farmer changes on this Patti and on every arrival it paid for (all their vegetables), with their stock, Retail bill lines, load invoice lines and load charges. The advance collected must be 0, and nothing may be paid on this Patti yet.', 'இந்த பட்டியிலும், அது செலுத்திய எல்லா வரவுகளிலும் விவசாயி மாறும். வசூலித்த முன்பணம் 0 ஆக இருக்க வேண்டும்; இந்த பட்டிக்கு இன்னும் எதுவும் செலுத்தியிருக்கக் கூடாது.')}</p>}
      {/* The rows like the Farmer Patti: Kg, Rate ₹/kg, Bags, Boxes and Value (kg × rate), one row per vegetable, arrival or load leftover. */}
      <div className="scroll"><table className="vbill"><thead><tr><th>{L('Vegetable', 'காய்கறி')}</th><th className="r">{L('Kg', 'கிலோ')}</th><th className="r">{L('Rate ₹/kg', 'விலை ₹/கிலோ')}</th><th className="r">{L('Bags', 'பைகள்')}</th><th className="r">{L('Boxes', 'பெட்டிகள்')}</th><th className="r">{L('Value', 'மதிப்பு')}</th><th></th></tr></thead>
        <tbody>{p.lines.map(l => { const r = rows[l.lineId], o = overOf(l), fixed = k => !!l.splitLineId && k !== 'rate' && !approver, box = (k, width, mode, label) => <input className="num" style={{ width, textAlign: 'right', ...(o[k] ? { outline: '2px solid #b42318', color: '#b42318' } : {}) }} inputMode={mode} value={r[k]} disabled={fixed(k)} title={fixed(k) ? L('As split: delete this Patti and split again to change it', 'பிரித்தபடி; மாற்ற இந்த பட்டியை நீக்கி மீண்டும் பிரிக்கவும்') : undefined} onChange={e => setRow(l.lineId, k, e.target.value)} aria-label={`${l.itemName} ${label}`} />;
          if (gone[l.lineId]) return <tr key={l.lineId} style={{ opacity: .7 }}><td colSpan="6"><s>{l.itemName} · {kg(l.receivedMilli)}</s> · {L('will be taken out of this Patti; its sales wait for the next Patti', 'இந்த பட்டியிலிருந்து நீக்கப்படும்; விற்பனை அடுத்த பட்டிக்கு')}</td>
            <td><button type="button" className="btn sm" onClick={() => setGone(g => ({ ...g, [l.lineId]: false }))}>{L('Keep it', 'வை')}</button></td></tr>;
          return <tr key={l.lineId}>
            <td>{l.itemName}{l.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''}{l.fromStock ? ' · ' + L('unsold stock', 'விற்கப்படாதது') : ''}{l.saleQtyMilli ? <><br /><small className="sub">{L('sold', 'விற்றது')} {kg(l.saleQtyMilli)} @ {inr(l.saleRatePaise)}</small></> : null}{l.splitMilli > 0 ? <><br /><small className="sub">{L('split to others', 'பிரித்தது')} {kg(l.splitMilli)}</small></> : null}</td>
            <td className="r">{box('qty', 90, 'decimal', 'kg')}{overNote(l, 'qty')}</td><td className="r">{box('rate', 80, 'decimal', 'rate')}</td>
            <td className="r">{box('bags', 60, 'numeric', 'bags')}{overNote(l, 'bags')}</td><td className="r">{box('boxes', 60, 'numeric', 'boxes')}{overNote(l, 'boxes')}</td>
            <td className="r num">{inr(lineAmount(toMilli(r.qty) || 0, toPaise(r.rate) || 0))}</td>
            <td>{!l.fromStock && !(l.splitMilli > 0) && kept.length > 1 && <button type="button" className="btn sm ghost" aria-label={`Remove ${l.itemName}`} title={L('Remove this vegetable', 'இந்த காய்கறியை நீக்கு')} onClick={() => setGone(g => ({ ...g, [l.lineId]: true }))}>✕</button>}</td></tr>; })}</tbody>
        <tfoot><tr><td><b>{L('Total', 'மொத்தம்')}</b></td><td className="r num"><b>{kg(kept.reduce((t, l) => t + (toMilli(rows[l.lineId].qty) || 0), 0))}</b></td><td /><td className="r num">{kept.reduce((t, l) => t + (Number(rows[l.lineId].bags) || 0), 0) || ''}</td><td className="r num">{kept.reduce((t, l) => t + (Number(rows[l.lineId].boxes) || 0), 0) || ''}</td><td className="r num"><b>{inr(goods)}</b></td><td /></tr></tfoot></table></div>
      <div className="grid g2">
        <label className="field">{L('Commission %', 'கமிஷன் %')}<input inputMode="decimal" value={f.pct} onChange={e => setF({ ...f, pct: e.target.value })} /></label>
        {EDIT_DEDUCTIONS.map(([k, , en, ta]) => <label key={k} className="field">{L(en, ta)} (₹)<input inputMode="decimal" value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>)}
        <label className="field">{L('Advance collected (₹)', 'வசூலித்த முன்பணம் (₹)')}<input inputMode="decimal" value={f.advance} onChange={e => setF({ ...f, advance: e.target.value })} /></label>
      </div>
      <label className="field">{L('Remarks', 'குறிப்பு')}<input value={f.note} maxLength="300" onChange={e => setF({ ...f, note: e.target.value })} /></label>
      <p className="note">{L('Patti amount', 'பட்டி தொகை')}: <b className="num">{inr(net)}</b> · {L('commission', 'கமிஷன்')} {inr(commission)}{paid ? ` · ${L('already paid', 'ஏற்கனவே செலுத்தியது')} ${inr(paid)}` : ''}</p>
      <label className="field">{L('Why is it changed?', 'ஏன் மாற்றப்படுகிறது?')}<input value={f.why} onChange={e => setF({ ...f, why: e.target.value })} maxLength="200" placeholder={L('Optional', 'விருப்பம்')} /></label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save changes', 'மாற்றங்களை சேமி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

// Split Patti: one farmer's load brought other farmers' goods too. Each farmer chosen gets a Patti of their own with the kg (boxes, bags) of each row that is theirs,
// at the row's rate unless another is typed, their commission and their part of the deductions; this Patti keeps the rest. The server checks and decides every figure.
const newPart = () => ({ key: Math.random().toString(36).slice(2), vendorId: '', pct: '', groups: {}, ded: {}, note: '' });
function SplitPattiSheet({ ctx, p, onDone }) {
  const { L } = ctx, [parts, setParts] = useState(() => [newPart()]), [why, setWhy] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  // One row per vegetable (its daily rows together, Mudakku apart): each farmer's total kg, bags and boxes are spread over the daily rows when saved.
  const groups = splitGroups(p.lines), hasDed = label => ((p.charges || []).find(c => c.type === 'vendor_expense' && c.label === label) || {}).amountPaise || 0;
  // + Another farmer (at the top and the bottom): the new farmer goes last and is scrolled into view.
  const addPart = () => { const n = newPart(); setParts(ps => [...ps, n]); setTimeout(() => { const el = document.getElementById('split-' + n.key); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60); };
  const setPart = (i, fn) => setParts(ps => ps.map((x, j) => (j === i ? fn(x) : x)));
  const setG = (i, key, k, v) => setPart(i, x => ({ ...x, groups: { ...x.groups, [key]: { ...(x.groups[key] || {}), [k]: v } } }));
  const spread = spreadSplit(groups, parts);
  const pv = splitPreview(p, parts.map((x, i) => ({ pct: x.pct, rows: spread[i], ded: Object.fromEntries(EDIT_DEDUCTIONS.map(([k, label]) => [label, x.ded[k]])) })));
  const typed = (key, k) => parts.reduce((t, x) => t + (k === 'qty' ? toMilli((x.groups[key] || {}).qty) || 0 : Number((x.groups[key] || {})[k]) || 0), 0);
  const overOf = g => ({ qty: typed(g.key, 'qty') > g.milli, boxes: typed(g.key, 'boxes') > g.boxes, bags: typed(g.key, 'bags') > g.bags });
  const valueOf = i => g => g.lines.reduce((t, l) => { const r = spread[i][l.lineId]; return t + (r ? lineAmount(toMilli(r.qty) || 0, r.rate ? toPaise(r.rate) || 0 : l.ratePaise) : 0); }, 0);
  const save = async e => {
    e.preventDefault(); setErr('');
    if (parts.some(x => !x.vendorId)) { setErr(L('Choose the farmer of each split', 'ஒவ்வொரு பிரிவுக்கும் விவசாயியைத் தேர்வு செய்யவும்')); return; }
    { const g = groups.find(x => Object.values(overOf(x)).some(Boolean)); if (g) { setErr(L(`${g.itemName}: more than this Patti has (${kg(g.milli)}${g.boxes ? ` · ${g.boxes} boxes` : ''}${g.bags ? ` · ${g.bags} bags` : ''})`, `${g.itemName}: இந்த பட்டியில் உள்ளதை விட அதிகம்`)); return; } }
    { const i = parts.findIndex((x, j) => !Object.keys(spread[j]).length); if (i >= 0) { setErr(L(`Farmer ${i + 1}: enter the kg of their vegetables`, `விவசாயி ${i + 1}: கிலோ உள்ளிடவும்`)); return; } }
    setBusy(true);
    try {
      const r = await api(`/veg/farmer-patti/${p.id}/split`, 'POST', { reason: why, parts: parts.map((x, i) => ({ vendorId: x.vendorId, commissionPct: x.pct, note: x.note, ...Object.fromEntries(EDIT_DEDUCTIONS.map(([k]) => [k, x.ded[k] || ''])),
        rows: Object.entries(spread[i]).map(([lineId, r]) => ({ lineId, ...r })) })) });
      ctx.toast(L(`Split into ${r.made.map(m => m.pattiNo).join(', ')}`, `${r.made.map(m => m.pattiNo).join(', ')} ஆக பிரிக்கப்பட்டது`)); ctx.closeSheet(); onDone();
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  // Each vegetable: the total that came on this Patti, what is split already (earlier split Pattis and the farmers typed here) and what is still pending (this Patti keeps).
  const three = (g, total, before, k, unit) => { const now = typed(g.key, k), done = before + now, left = total - done, show = v => (unit ? `${v} ${unit}` : kg(v));
    return <>{L('Total', 'மொத்தம்')} <b>{show(total)}</b> · {L('split', 'பிரித்தது')} <b>{show(done)}</b>{now && before ? <small> ({L('before', 'முன்பு')} {show(before)})</small> : null} · <span className={left < 0 ? 'neg' : ''}>{L('pending', 'மீதி')} <b>{show(left)}</b></span></>; };
  const status = g => <small className="sub" style={{ display: 'block', lineHeight: 1.5 }}>{three(g, g.totalMilli, g.splitMilli, 'qty', '')}
    {g.totalBags ? <><br />{three(g, g.totalBags, g.splitBags, 'bags', L('bags', 'பை'))}</> : null}{g.totalBoxes ? <><br />{three(g, g.totalBoxes, g.splitBoxes, 'boxes', L('boxes', 'பெட்டி'))}</> : null}</small>;
  return (
    <form className="fsheet vpatti-edit" onSubmit={save}>
      <h2>{L('Split Patti ', 'பட்டியை பிரி ')}{p.pattiNo}</h2>
      <p className="sub">{L(`The load came under ${p.vendor ? p.vendor.name : 'this farmer'}'s name but some of it is other farmers'. For each farmer, enter the total kg (and bags, boxes) of each vegetable that is theirs, their commission and their freight, cooly and other deductions. Each gets a Patti of their own; this Patti keeps the rest. Deleting a split Patti later gives it back here.`, 'ஒரே வண்டியில் பல விவசாயிகளின் சரக்கு. ஒவ்வொரு விவசாயிக்கும் ஒவ்வொரு காய்கறியின் மொத்த கிலோ, பை, பெட்டி, கமிஷன், சரக்கு கூலி உள்ளிடவும்; அவருக்கு தனி பட்டி வரும். மீதி இந்த பட்டியில் இருக்கும்.')}</p>
      {(p.splits || []).length > 0 && <div className="note" style={{ marginBottom: 10 }}><b>{L('Split already', 'ஏற்கனவே பிரித்தது')}:</b> {p.splits.map(x => `${x.pattiNo} ${x.vendorName}: ${x.lines.map(l => `${l.itemName} ${kg(l.receivedMilli)}${l.boxes ? ` · ${l.boxes} ${L('boxes', 'பெட்டி')}` : ''}${l.bags ? ` · ${l.bags} ${L('bags', 'பை')}` : ''}`).join(', ')}`).join('; ')}</div>}
      <div className="acts" style={{ marginBottom: 10 }}><button type="button" className="btn pri" onClick={addPart}>+ {L('Another farmer', 'இன்னொரு விவசாயி')}</button>
        <span className="sub">{L(`${parts.length} farmer(s) in this split. Use this button for each farmer whose goods came on this load (the "+ Add Farmer" under the farmer box only adds a new name to the farmers list).`, `இந்த பிரிவில் ${parts.length} விவசாயி. இந்த வண்டியில் சரக்கு வந்த ஒவ்வொரு விவசாயிக்கும் இந்த பொத்தானை அழுத்தவும் ("+ Add Farmer" புதிய பெயரை மட்டும் சேர்க்கும்).`)}</span></div>
      {parts.map((x, i) => { const f = pv.parts[i], val = valueOf(i);
        return <div key={x.key} id={'split-' + x.key} className="panel" style={{ padding: 10, marginBottom: 10 }}>
          <div className="head"><h3 style={{ margin: 0 }}>{L('Farmer', 'விவசாயி')} {i + 1}</h3>{parts.length > 1 && <button type="button" className="btn sm ghost" onClick={() => setParts(ps => ps.filter((_, j) => j !== i))} aria-label={`Remove split ${i + 1}`}>✕</button>}</div>
          <PartyPicker ctx={ctx} kind="supplier" value={x.vendorId} onChange={v => setPart(i, y => ({ ...y, vendorId: v }))} label={L('Farmer', 'விவசாயி')} />
          <div className="scroll"><table className="vbill"><thead><tr><th>{L('Vegetable', 'காய்கறி')}</th><th className="r">{L('Kg', 'கிலோ')}</th><th className="r">{L('Rate ₹/kg', 'விலை ₹/கிலோ')}</th><th className="r">{L('Bags', 'பைகள்')}</th><th className="r">{L('Boxes', 'பெட்டிகள்')}</th><th className="r">{L('Value', 'மதிப்பு')}</th></tr></thead>
            <tbody>{groups.map(g => { if (!g.lines.length) return <tr key={g.key}><td>{g.itemName}{g.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''}{status(g)}</td><td colSpan="5" className="sub">{L('All split already', 'முழுவதும் பிரிக்கப்பட்டது')}</td></tr>;
              const e = x.groups[g.key] || {}, o = overOf(g), box = (k, width, mode, label, ph) => <input className="num" style={{ width, textAlign: 'right', ...(o[k] && e[k] ? { outline: '2px solid #b42318' } : {}) }} inputMode={mode} value={e[k] || ''} placeholder={ph} onChange={ev => setG(i, g.key, k, ev.target.value)} aria-label={`${g.itemName} ${label} for farmer ${i + 1}`} />;
              return <tr key={g.key}><td>{g.itemName}{g.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''}{status(g)}</td>
                <td className="r">{box('qty', 80, 'decimal', 'kg', '')}</td><td className="r">{box('rate', 70, 'decimal', 'rate', g.ratePaise != null ? rupeeField(g.ratePaise) : L('as on Patti', 'பட்டி விலை'))}</td>
                <td className="r">{g.bags ? box('bags', 55, 'numeric', 'bags', '') : '–'}</td><td className="r">{g.boxes ? box('boxes', 55, 'numeric', 'boxes', '') : '–'}</td>
                <td className="r num">{e.qty ? inr(val(g)) : ''}</td></tr>; })}</tbody></table></div>
          <div className="grid g2">
            <label className="field">{L('Commission %', 'கமிஷன் %')}<input inputMode="decimal" value={x.pct} placeholder={p.commissionPct || '10'} onChange={ev => setPart(i, y => ({ ...y, pct: ev.target.value }))} /></label>
            {EDIT_DEDUCTIONS.map(([k, label, en, ta]) => <label key={k} className="field">{L(en, ta)} (₹){hasDed(label) ? <small className="sub"> {L('this Patti has', 'இந்த பட்டியில்')} {inr(hasDed(label))}</small> : null}
              <input inputMode="decimal" value={x.ded[k] || ''} onChange={ev => setPart(i, y => ({ ...y, ded: { ...y.ded, [k]: ev.target.value } }))} /></label>)}
          </div>
          <p className="note">{L('Their Patti', 'அவரது பட்டி')}: <b className="num">{inr(f.netPaise)}</b> · {L('goods', 'மதிப்பு')} {inr(f.goodsPaise)} · {L('commission', 'கமிஷன்')} {inr(f.commissionPaise)}{f.deductionsPaise ? ` · ${L('deductions', 'பிடித்தம்')} ${inr(f.deductionsPaise)}` : ''}</p>
        </div>; })}
      <button type="button" className="btn" onClick={addPart}>+ {L('Another farmer', 'இன்னொரு விவசாயி')}</button>
      <div className="panel" style={{ padding: 10, marginTop: 10 }}><h3 style={{ marginTop: 0 }}>{L('This Patti keeps', 'இந்த பட்டியில் மீதி')} ({p.vendor ? p.vendor.name : ''})</h3>
        <p className="sub">{groups.map(g => `${g.itemName}${g.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''} ${kg(g.milli - typed(g.key, 'qty'))} ${L('of', 'இல்')} ${kg(g.totalMilli)}${g.bags ? ` · ${g.bags - typed(g.key, 'bags')} ${L('bags', 'பை')}` : ''}${g.boxes ? ` · ${g.boxes - typed(g.key, 'boxes')} ${L('boxes', 'பெட்டி')}` : ''}`).join('; ')}</p>
        <p className="note">{L('Patti amount', 'பட்டி தொகை')}: <b className="num">{inr(pv.left.netPaise)}</b> ({L('was', 'முன்பு')} {inr(p.figures.netPayablePaise)}){p.paidPaise || p.advancePaise ? ` · ${L('paid and advance collected', 'செலுத்தியது, முன்பணம்')} ${inr((p.paidPaise || 0) + (p.advancePaise || 0))}` : ''}</p></div>
      <label className="field">{L('Why is it split?', 'ஏன் பிரிக்கப்படுகிறது?')}<input value={why} onChange={e => setWhy(e.target.value)} maxLength="200" required placeholder={L('e.g. Neighbours sent their goods on this load', 'எ.கா. அண்டை விவசாயிகளின் சரக்கும் இந்த வண்டியில்')} /></label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy}>{busy ? L('Splitting…', 'பிரிக்கிறது…') : L('Split Patti', 'பட்டியை பிரி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

function CorrectSheet({ ctx, p, onDone }) {
  const { L } = ctx;
  const [rates, setRates] = useState(() => Object.fromEntries(p.lines.map(l => [l.lineId, rupeeField(l.ratePaise)]))), [why, setWhy] = useState(''), [err, setErr] = useState('');
  const save = async e => {
    e.preventDefault(); setErr('');
    try { await api(`/veg/pattis/${p.id}/correct`, 'POST', { lines: p.lines.map(l => ({ lineId: l.lineId, rate: rates[l.lineId] })), reason: why }); ctx.toast(L('Patti corrected', 'பட்டி திருத்தப்பட்டது')); ctx.closeSheet(); onDone(); }
    catch (x) { setErr(x.message); }
  };
  return (
    <form className="fsheet" onSubmit={save}>
      <h2>{L('Correct rates · ', 'விலை திருத்தம் · ')}{p.pattiNo}</h2>
      <p className="sub">{L("What the vendor is owed and the stock's cost follow. Sales keep their prices. The change is kept in the Patti's history.", 'விவசாயி தொகையும் அடக்க விலையும் மாறும். விற்பனை விலை மாறாது.')}</p>
      {p.lines.map(l => <label key={l.lineId} className="field">{l.itemName} · {kg(l.acceptedMilli)} · ₹/kg<input inputMode="decimal" value={rates[l.lineId]} onChange={e => setRates({ ...rates, [l.lineId]: e.target.value })} /></label>)}
      <label className="field">{L('Reason (optional)', 'காரணம் (விருப்பம்)')}<input value={why} onChange={e => setWhy(e.target.value)} maxLength="200" /></label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri">{L('Save correction', 'திருத்தம் சேமி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

function LetInSheet({ ctx, p, onDone }) {
  const { L } = ctx, lines = p.lines.filter(l => l.rejectedMilli - (l.rejectApprovedMilli || 0) > 0);
  const [f, setF] = useState({ lineId: lines[0] ? lines[0].lineId : '', qty: '', reason: '' }), [err, setErr] = useState('');
  const save = async e => { e.preventDefault(); setErr(''); try { await api(`/veg/pattis/${p.id}/approve-rejected`, 'POST', f); ctx.toast(L('Let into stock', 'இருப்பில் சேர்க்கப்பட்டது')); ctx.closeSheet(); onDone(); } catch (x) { setErr(x.message); } };
  return (
    <form className="fsheet" onSubmit={save}>
      <h2>{L('Let rejected produce into stock', 'நிராகரித்ததை இருப்பில் சேர்')}</h2>
      <p className="sub">{L('It becomes its own batch, grade "Rejected", at no cost.', 'தனி பேட்ச், தரம் "Rejected", விலை இல்லை.')}</p>
      <label className="field">{L('Row', 'வரி')}<select value={f.lineId} onChange={e => setF({ ...f, lineId: e.target.value })}>{lines.map(l => <option key={l.lineId} value={l.lineId}>{l.itemName} · {L('rejected', 'நிராகரிப்பு')} {kg(l.rejectedMilli - (l.rejectApprovedMilli || 0))}</option>)}</select></label>
      <label className="field">{L('kg to let in', 'சேர்க்கும் கிலோ')}<input inputMode="decimal" value={f.qty} onChange={e => setF({ ...f, qty: e.target.value })} required /></label>
      <label className="field">{L('Reason', 'காரணம்')}<input value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} required minLength="5" /></label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri">{L('Let in', 'சேர்')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

// The Patti given to the farmer with the payment: the goods, then every deduction (commission, freight, cooly, koni, postage, advance, cotton box), the Patti amount, what was paid and the balance.
const deductionKind = c => (c.type === 'commission' ? 'commission' : /freight|வாடகை/i.test(c.label) ? 'freight' : /cool|hamali|கூலி/i.test(c.label) ? 'cooly' : /koni|gunny|கோணி/i.test(c.label) ? 'koni' : /postage|தபால்/i.test(c.label) ? 'postage' : /cotton|காட்டன்/i.test(c.label) ? 'cottonBox' : 'advance');
// Portrait or landscape, as chosen last time on this computer (landscape at first).
function useOrient() {
  const [orient, setOrientState] = useState(() => { try { return localStorage.getItem('pattiOrient') === 'port' ? 'port' : 'land'; } catch (e) { return 'land'; } });
  return [orient, o => { setOrientState(o); try { localStorage.setItem('pattiOrient', o); } catch (e) { /* not kept */ } }];
}
// The printed Patti is a fixed sheet (portrait 5.57 × 8.03 in, landscape turned) at the top centre of an A4 page, where the 147.5 × 210 mm paper sits in the tray.
// Its letters are made as large as possible while everything (heading, every vegetable, the TOTAL, the deductions and the "for" line) still fits on the sheet: a long
// list gets smaller letters, never a second page. The size found on screen is kept as a share of the sheet's height and width (--fh, --fw), so on paper the letters
// grow or shrink with the room the page really has.
const PATTI_FONT = { port: 11, land: 10.5 }, PATTI_MIN_FONT = 4;
function fitPatti(el, orient) {
  if (!el || !el.offsetHeight) return;
  const room = el.offsetHeight, wide = el.offsetWidth, base = PATTI_FONT[orient] || 11;
  el.classList.add('vp-measure');   // the sheet at its natural height, with no blank space before the TOTAL
  const fits = px => { el.style.fontSize = px + 'px'; return el.scrollHeight <= room; };
  const largest = () => { if (fits(base)) return base; let lo = PATTI_MIN_FONT, hi = base; for (let k = 0; k < 9; k++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; } return Math.floor(lo * 10) / 10; };
  el.classList.remove('vp-inline');
  let best = largest();
  if (best < 8) {   // a long list: the Tamil name beside the vegetable name (one line a row) when that gives bigger letters
    el.classList.add('vp-inline');
    const side = largest();
    if (side > best) best = side; else el.classList.remove('vp-inline');
  }
  el.style.fontSize = '';
  el.style.setProperty('--fh', String(best * 100 / room));
  el.style.setProperty('--fw', String(best * 100 / wide));
  el.classList.remove('vp-measure');
}
function usePattiFit(orient, deps) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current, run = () => fitPatti(ref.current, orient);
    run();
    const imgs = el ? [...el.querySelectorAll('img')] : [];
    imgs.forEach(i => i.addEventListener('load', run));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(run).catch(() => {});
    window.addEventListener('beforeprint', run);
    return () => { imgs.forEach(i => i.removeEventListener('load', run)); window.removeEventListener('beforeprint', run); };
  }, deps);   // eslint-disable-line react-hooks/exhaustive-deps
  return ref;
}
export function PattiPaper({ ctx, p, orient }) {
  const { L } = ctx, f = p.figures, shop = p.shop || {}, sum = { commission: 0, freight: 0, cooly: 0, koni: 0, postage: 0, advance: 0, cottonBox: 0 };
  for (const c of p.charges) if (c.type !== 'our_expense') sum[deductionKind(c)] += c.amountPaise;
  const bags = p.lines.reduce((s, l) => s + (l.trays || 0), 0), boxes = p.lines.reduce((s, l) => s + (l.boxes || 0), 0), totalKg = p.lines.reduce((s, l) => s + (l.payableMilli != null ? l.payableMilli : l.acceptedMilli), 0);
  const deduction = f.goodsPaise - f.netPayablePaise, paid = p.paidPaise || 0, d = p.date.split('-').reverse().join('/');
  const money = x => (x / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const ref = usePattiFit(orient, [p, orient, ctx.lang]), adv = p.advance;   // the farmer's advance for this Patti: before it, taken, pending after (server)
  return (
    <div className={'vp-holder ' + orient}><div className={'vp-view ' + orient}>
      <div ref={ref} className={'panel vpatti paper ' + orient}>
        <BillHeading shop={shop} L={L} right={pattiLogo} />
        <div className="vp-meta"><div>{L('Party', 'பெயர்')} <b className="vp-party">{p.vendor ? p.vendor.name : ''}</b>{p.vendor && p.vendor.place && <> <b className="vp-area">{p.vendor.place}</b></>}
          {/* The farmer's advance in one line: what was pending before this Patti, less what this Patti collects, = what is still pending; nothing collected: just what is pending */}
          {adv && adv.beforePaise > 0 && <div className="vp-advline">{adv.takenPaise > 0 ? <>{L('Advance', 'முன்பணம்')} <b>{money(adv.beforePaise)}</b> − {L('Collected', 'வசூல்')} <b>{money(adv.takenPaise)}</b> = {L('Pending', 'நிலுவை')} <b>{money(adv.afterPaise)}</b></>
            : <>{L('Pending Advance', 'நிலுவை முன்பணம்')} <b>{money(adv.afterPaise)}</b></>}</div>}</div><div>{L('Patti No', 'பட்டி எண்')} <b>{p.pattiNo}</b><br />{L('Patti Date', 'தேதி')} <b>{d}</b></div></div>
        <div className="vp-tw"><table className="vp-table"><thead><tr><th>{L('No.', 'எண்')}</th><th>{L('Vegetable Name', 'காய்கறி')}</th><th>{L('Bags', 'பைகள்')}</th><th>{L('Boxes', 'பெட்டி')}</th><th>{L('Kgs.', 'கிலோ')}</th><th>{L('Rate', 'விலை')}</th><th>{L('Amount', 'தொகை')}</th></tr></thead>
          <tbody>{pattiPrintLines(p.lines).map((l, i) => <tr key={l.lineId}><td>{i + 1}</td><td><b>{l.itemName}{l.mudakku ? ' Mudakku' : ''}</b>{(l.localName || l.mudakku) && <div className="vp-ta">{[l.localName, l.mudakku ? 'முடக்கு' : ''].filter(Boolean).join(' ')}</div>}</td><td className="r">{l.trays || ''}</td><td className="r">{l.boxes || ''}</td><td className="r">{kg(l.payableMilli != null ? l.payableMilli : l.acceptedMilli)}</td><td className="r">{money(l.ratePaise)}</td><td className="r">{money(l.amountPaise)}</td></tr>)}
            <tr className="vp-fill"><td colSpan="7" /></tr></tbody>
          <tfoot><tr><td colSpan="2"><b>{L('TOTAL', 'மொத்தம்')}</b></td><td className="r">{bags || ''}</td><td className="r">{boxes || ''}</td><td className="r">{kg(totalKg)}</td><td>{L('Value', 'மதிப்பு')}</td><td className="r"><b>{money(f.goodsPaise)}</b></td></tr></tfoot></table></div>
        <div className="vp-sum">
          <div className="vp-ded">{[['commission', 'Commission', 'கமிஷன்'], ['freight', 'Freight', 'வாடகை'], ['cooly', 'Cooly', 'கூலி'], ['koni', 'Koni', 'கோணி'], ['postage', 'Postage', 'தபால்'], ['advance', 'Others', 'மற்றவை'], ['cottonBox', 'Cotton box', 'காட்டன் பாக்ஸ்']].map(([k, en, ta]) => <div key={k}><span>{L(en, ta)}</span><span>{money(sum[k])}</span></div>)}
            <div className="vp-tot"><span>{L('Total Deduction', 'மொத்த பிடித்தம்')}</span><span>{money(deduction)}</span></div></div>
          <div className="vp-net"><div><span>{L('Total Deduction', 'மொத்த பிடித்தம்')}</span><span>{money(deduction)}</span></div><div><span>{L('Patti Amount', 'பட்டி தொகை')}</span><b>{money(f.netPayablePaise)}</b></div>
            {p.advancePaise > 0 && <><div><span>{L('Less Advance', 'முன்பணம் கழிவு')}</span><span>{money(p.advancePaise)}</span></div>
              <div><span>{L('Amount to Pay', 'கொடுக்க வேண்டிய தொகை')}</span><b>{money(f.netPayablePaise - p.advancePaise)}</b></div></>}
            <div><span>{L('Paid Amount', 'கொடுத்த தொகை')}</span><span>{money(paid)}</span></div>
            <div className="vp-rem"><span>{L('Remaining Balance', 'மீதி தொகை')}</span><b>{money(p.status === 'confirmed' ? p.balancePaise : f.netPayablePaise - (p.advancePaise || 0) - paid)}</b></div>
</div></div>
        <p className="vp-for">{L('for', 'for')} <b>{shop.name}</b></p>
      </div>
    </div></div>
  );
}


function PattiSheet({ ctx, p, onBack }) {
  const { L } = ctx, [orient, setOrient] = useOrient(), paper = React.useRef(null);
  usePrintPage(PATTI_PAGE);   // the Patti prints on its own paper
  return (
    <>
      <div className="acts no-print"><button className="btn" onClick={onBack}>‹ {L('Back', 'பின்')}</button>
        {[['port', L('Portrait', 'நேர்')], ['land', L('Landscape', 'அகலம்')]].map(([k, t]) => <button key={k} type="button" className="btn choice" aria-pressed={orient === k} onClick={() => setOrient(k)}>{t}</button>)}
        <button className="btn pri" onClick={() => window.print()}>{L('Print', 'அச்சிடு')}</button>
        <WhatsAppPdf ctx={ctx} paper={paper} className="btn" landscape={orient === 'land'} fileName={`Patti-${p.pattiNo}.pdf`} phone={p.vendor && p.vendor.phone}
          text={`${(p.shop && p.shop.name) || ''} · ${L('Patti', 'பட்டி')} ${p.pattiNo} · ${dateText(p.date)}${p.vendor ? ' · ' + p.vendor.name : ''}`} /></div>
      <div ref={paper}><PattiPaper ctx={ctx} p={p} orient={orient} /></div>
    </>
  );
}

// The WhatsApp button for a Patti not on screen (the Farmer Patti page after saving, the Patti page): loads the Patti and draws its
// Farmer's Patti off-screen (not printed with the page), in the orientation last chosen, for the PDF.
export function PattiWhatsApp({ ctx, id, className = 'btn sm' }) {
  const { L } = ctx, [orient] = useOrient(), paper = useRef(null), [p, setP] = useState(null);
  useEffect(() => { let live = true; setP(null); api('/veg/pattis/' + id).then(x => { if (live) setP(x); }, () => {}); return () => { live = false; }; }, [id]);
  if (!p) return <button type="button" className={className} disabled>WhatsApp…</button>;
  return <>
    <WhatsAppPdf ctx={ctx} paper={paper} className={className} landscape={orient === 'land'} fileName={`Patti-${p.pattiNo}.pdf`} phone={p.vendor && p.vendor.phone}
      text={`${(p.shop && p.shop.name) || ''} · ${L('Patti', 'பட்டி')} ${p.pattiNo} · ${dateText(p.date)}${p.vendor ? ' · ' + p.vendor.name : ''}`} />
    <div className="no-print" aria-hidden="true" style={{ position: 'fixed', left: -10000, top: 0, width: orient === 'land' ? 1100 : 820 }}><div ref={paper}><PattiPaper ctx={ctx} p={p} orient={orient} /></div></div>
  </>;
}

// Many Farmer's Pattis one after the other, each on its own page, printed in one go.
function BulkPattiSheet({ ctx, ids, onBack }) {
  const { L } = ctx, [orient, setOrient] = useOrient(), [list, setList] = useState(null), [err, setErr] = useState('');
  usePrintPage(PATTI_PAGE);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const out = [];
        for (let i = 0; i < ids.length; i += 5) out.push(...await Promise.all(ids.slice(i, i + 5).map(id => api('/veg/pattis/' + id))));   // five at a time
        if (live) setList(out.filter(x => x.status !== 'cancelled'));
      } catch (x) { if (live) setErr(x.message); }
    })();
    return () => { live = false; };
  }, [ids]);
  return (
    <>
      <div className="acts no-print"><button className="btn" onClick={onBack}>‹ {L('Back', 'பின்')}</button>
        {[['port', L('Portrait', 'நேர்')], ['land', L('Landscape', 'அகலம்')]].map(([k, t]) => <button key={k} type="button" className="btn choice" aria-pressed={orient === k} onClick={() => setOrient(k)}>{t}</button>)}
        <button className="btn pri" disabled={!list || !list.length} onClick={() => window.print()}>{L('Print', 'அச்சிடு')}{list ? ` (${list.length})` : ''}</button></div>
      {err ? <div className="alert" role="alert">{err}</div> : !list ? <Loading /> : !list.length ? <p className="note">{L('Nothing to print: the chosen Pattis are cancelled.', 'அச்சிட எதுவும் இல்லை.')}</p>
        : <div className="vp-bulk">{list.map(p => <PattiPaper key={p.id} ctx={ctx} p={p} orient={orient} />)}</div>}
    </>
  );
}

// Where a Patti's vegetables came from (a deleted one too): each arrival with its farmer now (flagged when it is not the Patti's farmer, with any
// change of the arrival's farmer from its history), the bills and the Retail bill / Sales entry lines it paid.
const HOW = { 'paid whole': 'Paid whole', 'unsold stock bought': 'Unsold stock bought', 'sold on a bill': 'Sold on a bill', 'sold on a Retail bill': 'Sold on a Retail bill' };
function PattiTrace({ ctx, id }) {
  const { L } = ctx, { data, error } = useLoad(() => api(`/veg/pattis/${id}/trace`), [id]);
  if (error) return <div className="panel no-print"><p className="note">{error.message}</p></div>;
  if (!data || (!data.arrivals.length && !data.bills.length && !data.daySales.length)) return null;
  const odd = data.arrivals.filter(a => a.otherFarmer).length + data.daySales.filter(d => d.otherFarmer).length;
  const who = f => (f.code ? f.code + ' · ' : '') + f.name;
  return <div className="panel no-print"><h2>{L('Where it came from', 'எங்கிருந்து வந்தது')}</h2>
    {odd > 0 && <div className="alert" role="alert">{L(`${odd} of these are not ${who(data.farmer)}'s now (marked below). Check the arrival's farmer.`, `${odd} வேறு விவசாயியுடையவை. வரவின் விவசாயியைச் சரிபார்க்கவும்.`)}</div>}
    {data.arrivals.length > 0 && <div className="scroll"><table><thead><tr><th>{L('Arrival', 'வரவு')}</th><th>{L('Date', 'தேதி')}</th><th>{L('Farmer now', 'இப்போதைய விவசாயி')}</th><th>{L('Vegetable', 'காய்கறி')}</th><th className="r">{L('Kg', 'கிலோ')}</th><th>{L('How', 'எப்படி')}</th><th>{L('Entered by', 'பதிந்தவர்')}</th></tr></thead>
      <tbody>{data.arrivals.map(a => <tr key={a.arrivalId + a.itemName}><td><Link to={'/veg/arrival-entry?id=' + a.arrivalId}>{a.no || '?'}</Link>{a.status === 'discarded' && <small className="neg"> · {L('deleted', 'நீக்கப்பட்டது')}</small>}</td><td>{dateText(a.date)}</td>
        <td>{a.otherFarmer ? <span className="fbadge bad">{who(a.farmer)}</span> : who(a.farmer)}{a.vendorChanges.map((h, i) => <div key={i}><small className="sub">{h.changes.join(', ')} · {h.by} · {new Date(h.at).toLocaleString()}{h.reason ? ' · ' + h.reason : ''}</small></div>)}</td>
        <td>{a.itemName}</td><td className="r num">{kg(a.qtyMilli || a.kgMilli)}</td><td>{a.how.map(x => L(HOW[x] || x, HOW[x] || x)).join(', ')}</td><td>{a.createdBy}</td></tr>)}</tbody></table></div>}
    {data.bills.length > 0 && <p className="sub">{L('Bills', 'பில்கள்')}: {data.bills.map((b, i) => <React.Fragment key={b.id}>{i ? ', ' : ''}<Link to={vegPath.invoice(b.id)}>{b.invoiceNo}</Link> ({b.customer}{b.status !== 'posted' ? ' · ' + b.status : ''})</React.Fragment>)}</p>}
    {data.daySales.length > 0 && <p className="sub">{L('Retail bill / Sales entry lines', 'சில்லறை பில் / விற்பனை வரிகள்')}: {data.daySales.map(d => `${dateText(d.date)} ${d.itemName} ${kg(d.qtyMilli)} → ${d.customer}${d.otherFarmer ? ' (' + who(d.farmer) + '!)' : ''}`).join('; ')}</p>}
  </div>;
}

export function PattiDetail({ ctx }) {
  const { L } = ctx, { id } = useParams(), nav = useNavigate();
  const [sp] = useSearchParams(), { data: p, error, reload } = useLoad(() => api('/veg/pattis/' + id), [id]), [sheet, setSheet] = useState(sp.get('print') === '1');   // ?print=1: open on the Farmer's Patti to print
  // Back from the Patti paper: opened straight on it (?print=1, from Farmer Patti or a list), back to where it was opened from; opened with this page's
  // own button, back to this page.
  const backTo = useBackTo('/veg/pattis'), printedFirst = sp.get('print') === '1';
  if (!p) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  if (sheet) return <PattiSheet ctx={ctx} p={p} onBack={() => (printedFirst && backTo !== '/veg/pattis' ? nav(backTo) : setSheet(false))} />;
  const sales = p.source === 'sales', f = p.figures, draft = p.status === 'draft', confirmed = p.status === 'confirmed', ap = can(ctx, 'vegapprove'), buy = BUYER(ctx);
  const confirm = async () => { try { if (p.pendingInspection > 0) await api(`/veg/pattis/${p.id}/inspect`, 'POST', { lines: p.lines.filter(l => l.inspection.status === 'pending').map(l => ({ lineId: l.lineId, status: 'passed' })) }); await api(`/veg/pattis/${p.id}/confirm`, 'POST', {}); ctx.toast(L('Confirmed into stock', 'இருப்பில் சேர்க்கப்பட்டது')); reload(); } catch (e) { ctx.toast(e.message); } };
  const letIn = p.lines.some(l => l.rejectedMilli - (l.rejectApprovedMilli || 0) > 0);
  return (
    <>
      <BackLink backLabel={L('‹ Back', '‹ பின்செல்')} className="fback no-print" to="/veg/pattis">‹ {L('Purchase · Patti', 'கொள்முதல் · பட்டி')}</BackLink>
      <FinHead title={`${L('Patti', 'பட்டி')} ${p.pattiNo}`} sub={`${dateText(p.date)} · ${p.vendor ? p.vendor.name : ''}${p.transport ? ` · ${p.transport.no}${p.transport.lrNo ? ' LR ' + p.transport.lrNo : ''}` : ''}${p.confirmedBy ? ' · ' + L('confirmed by ', 'உறுதி: ') + p.confirmedBy : ''}`}>
        <Status s={p.status} />
        <button className="btn no-print" onClick={() => window.print()}>{L('Print', 'அச்சிடு')}</button>
        <button className="btn no-print" onClick={() => setSheet(true)}>{L("Farmer's Patti", 'விவசாயி பட்டி')}</button>
        <PattiWhatsApp ctx={ctx} id={p.id} className="btn no-print" />
        {draft && buy && <button className="btn no-print" onClick={() => nav(`/veg/pattis/${p.id}/edit`)}>{L('Edit', 'திருத்து')}</button>}
        {draft && buy && <button className="btn pri no-print" onClick={confirm}>{L('Confirm into stock', 'இருப்பில் சேர்')}</button>}
        {confirmed && buy && p.balancePaise > 0 && <button className="btn pri no-print" onClick={() => ctx.openSheet(<PaySheet ctx={ctx} party={p.vendor} kind="out" max={p.balancePaise} pattiId={p.id} onDone={reload} />)}>{L('Pay vendor', 'விவசாயிக்கு செலுத்து')}</button>}
        {confirmed && ap && !sales && <button className="btn no-print" onClick={() => ctx.openSheet(<CorrectSheet ctx={ctx} p={p} onDone={reload} />)}>{L('Correct rates', 'விலை திருத்து')}</button>}
        {confirmed && ap && !sales && letIn && <button className="btn no-print" onClick={() => ctx.openSheet(<LetInSheet ctx={ctx} p={p} onDone={reload} />)}>{L('Let rejected in', 'நிராகரித்ததை சேர்')}</button>}
        {confirmed && sales && !p.wasteOf && buy && <button className="btn no-print" onClick={() => ctx.openSheet(<EditFarmerPattiSheet ctx={ctx} p={p} onDone={reload} />)}>{L('Edit', 'திருத்து')}</button>}
        {confirmed && sales && !p.wasteOf && buy && p.lines.some(l => !l.fromStock && l.receivedMilli > 0) && <button className="btn no-print" onClick={() => ctx.openSheet(<SplitPattiSheet ctx={ctx} p={p} onDone={reload} />)}>{L('Split Patti', 'பட்டியை பிரி')}</button>}
        {confirmed && sales && !p.wasteOf && buy && <button className="btn ghost no-print" style={{ color: 'var(--bad, #b42318)' }} onClick={() => askReason(ctx, { title: L('Delete ', 'நீக்கு ') + p.pattiNo, confirmLabel: L('Delete Patti', 'பட்டியை நீக்கு'),
          children: <p className="sub">{L('The Patti is deleted: its sales and unsold stock are freed to go in a new Patti. Not possible while money is paid on it: reverse that payment first. The reason is kept.', 'பட்டி நீக்கப்படும்; அதன் விற்பனை புதிய பட்டிக்கு காத்திருக்கும். பணம் செலுத்தியிருந்தால் முதலில் அதை திருப்பவும்.')}</p>,
          onConfirm: why => api(`/veg/pattis/${p.id}/cancel`, 'POST', { reason: why }).then(() => { ctx.toast(L('Patti deleted', 'பட்டி நீக்கப்பட்டது')); reload(); }) })}>{L('Delete', 'நீக்கு')}</button>}
        {confirmed && ap && <button className="btn ghost no-print" onClick={() => deleteWithLinks(ctx, { kind: 'patti', id: p.id, no: p.pattiNo, onDone: reload })}>{sales ? L('Delete (payments reversed)', 'நீக்கு (செலுத்தியது ரத்து)') : L('Delete', 'நீக்கு')}</button>}
        {draft && buy && <button className="btn ghost no-print" onClick={() => askReason(ctx, { title: L('Cancel ', 'ரத்து ') + p.pattiNo, confirmLabel: L('Cancel Patti', 'பட்டி ரத்து'),
          children: <p className="sub">{confirmed ? L('Its stock is taken back out and the vendor is no longer owed. Only while none of it has moved.', 'இருப்பு திரும்ப எடுக்கப்படும்.') : L('The draft is kept, marked cancelled.', 'வரைவு ரத்து என குறிக்கப்படும்.')}</p>,
          onConfirm: why => api(`/veg/pattis/${p.id}/cancel`, 'POST', { reason: why }).then(reload) })}>{L('Cancel', 'ரத்து')}</button>}
      </FinHead>
      <div className="fstats">
        <Stat label={L('Accepted', 'ஏற்றது')} value={kg(f.acceptedMilli)} hint={`${L('received', 'பெற்றது')} ${kg(f.receivedMilli)} · ${L('short', 'குறைவு')} ${kg(f.shortageMilli)} · ${L('rejected', 'நிராகரிப்பு')} ${kg(f.rejectedMilli)}`} />
        {(() => { const bg = p.lines.reduce((t, l) => t + (l.trays || 0), 0), bx = p.lines.reduce((t, l) => t + (l.boxes || 0), 0);
          return <Stat label={L('Total kg · bags', 'மொத்த கிலோ · பைகள்')} value={`${kg(f.receivedMilli)}${bg ? ` · ${bg} ${L('bags', 'பை')}` : ''}`} hint={bx ? `${bx} ${L('boxes', 'பெட்டிகள்')}` : ''} />; })()}
        <Stat label={L('Goods', 'பொருள் மதிப்பு')} value={inr(f.goodsPaise)} />
        <Stat label={L('Net payable to vendor', 'விவசாயிக்கு நிகர தொகை')} value={inr(f.netPayablePaise)} hint={confirmed ? `${p.advancePaise ? L('advance collected', 'முன்பணம்') + ' ' + inr(p.advancePaise) + ' · ' : ''}${L('paid', 'செலுத்தியது')} ${inr(p.paidPaise)}` : ''} />
        {confirmed && <Stat label={L('Balance payable', 'செலுத்த வேண்டிய மீதி')} value={<>{inr(p.balancePaise)} <PayStatus s={p.payStatus} L={L} /></>} />}
        {!sales && <Stat label={L('Landed cost', 'அடக்க விலை')} value={inr(f.landedCostPaise)} />}
      </div>
      {p.splitFrom && <div className="note no-print">{L('Split from Patti', 'இதிலிருந்து பிரிக்கப்பட்டது')} <Link to={vegPath.patti(p.splitFrom.id)}>{p.splitFrom.pattiNo}</Link> ({p.splitFrom.vendorName}). {L('Its kg, boxes and bags stay as split: delete this Patti to give them back.', 'கிலோ மாறாது: திருப்பித் தர இந்த பட்டியை நீக்கவும்.')}</div>}
      {p.splits && p.splits.length > 0 && <div className="panel no-print"><h2>{L('Split to other farmers', 'மற்ற விவசாயிகளுக்கு பிரித்தது')}</h2>
        <DataTable rows={p.splits} onRow={x => nav(vegPath.patti(x.id))} columns={[{ key: 'pattiNo', label: L('Patti', 'பட்டி') }, { key: 'vendorName', label: L('Farmer', 'விவசாயி') },
          { key: 'lines', label: L('Vegetables', 'காய்கறிகள்'), render: x => x.lines.map(l => `${l.itemName} ${kg(l.receivedMilli)} @ ${inr(l.ratePaise)}`).join(', ') }, { key: 'netPayablePaise', label: L('Patti amount', 'பட்டி தொகை'), type: 'money' }]} /></div>}
      {sales && !p.wasteOf && p.status !== 'cancelled' && <PattiSalesTools ctx={ctx} p={p} reload={reload} />}
      <div className="panel"><DataTable rows={p.lines.map(l => ({ ...l, id: l.lineId }))} footer columns={[
        { key: 'itemName', label: L('Vegetable', 'காய்கறி'), render: l => <>{l.itemName}{l.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''}{l.fromStock ? <small className="sub"> · {L('paid before billing', 'பில்லுக்கு முன் பட்டி')}</small> : null}{l.splitMilli > 0 ? <small className="sub"> · {L('split to others', 'பிரித்தது')} {kg(l.splitMilli)}</small> : null}</> }, { key: 'grade', label: L('Quality', 'தரம்') },
        { key: 'billedMilli', label: L("Vendor's kg", 'விவசாயி கிலோ'), type: 'num', render: l => kg(l.billedMilli || l.receivedMilli) }, { key: 'receivedMilli', label: L('Received', 'பெற்றது'), type: 'num', render: l => kg(l.receivedMilli) },
        { key: 'shortageMilli', label: L('Short', 'குறைவு'), type: 'num', render: l => (l.shortageMilli ? kg(l.shortageMilli) : '–') }, { key: 'rejectedMilli', label: L('Rejected', 'நிராகரிப்பு'), type: 'num', render: l => (l.rejectedMilli ? kg(l.rejectedMilli) : '–') },
        { key: 'acceptedMilli', label: L('Accepted', 'ஏற்றது'), type: 'num', render: l => kg(l.acceptedMilli) }, { key: 'ratePaise', label: L('Rate ₹/kg', 'விலை'), type: 'money', total: false },
        { key: 'amountPaise', label: L('Amount', 'தொகை'), type: 'money' }, { key: 'costPaise', label: L('Landed cost', 'அடக்கம்'), type: 'money' }]} /></div>
      {p.arrivals && p.arrivals.length > 0 && <div className="panel no-print"><h2>{L('From the arrivals', 'வரவுகளிலிருந்து')}</h2><div className="acts">{p.arrivals.map(a => <Link key={a.id} className="btn sm" to={'/veg/arrival-entry?id=' + a.id}>{a.no} · {dateText(a.date)}</Link>)}</div></div>}
      {p.charges.length > 0 && <div className="panel"><h2>{L('Charges', 'கட்டணங்கள்')}</h2><DataTable rows={p.charges.map((c, i) => ({ ...c, id: i }))} columns={[{ key: 'label', label: L('Charge', 'கட்டணம்') },
        { key: 'type', label: L('Who bears it', 'யார் செலுத்துவது'), render: c => (CHARGE_TYPES.find(x => x[0] === c.type) || [0, c.type])[1] }, { key: 'amountPaise', label: L('Amount', 'தொகை'), type: 'money' }]} /></div>}
      {p.batches.length > 0 && <div className="panel no-print"><h2>{L('Stock from this Patti', 'இந்த பட்டியின் இருப்பு')}</h2><DataTable rows={p.batches} onRow={b => nav(vegPath.batch(b.id))} columns={[
        { key: 'batchNo', label: L('Batch', 'பேட்ச்') }, { key: 'itemName', label: L('Vegetable', 'காய்கறி') }, { key: 'grade', label: L('Quality', 'தரம்') }, { key: 'inMilli', label: L('In', 'வந்தது'), type: 'num', render: b => kg(b.inMilli) },
        { key: 'availableMilli', label: L('In stock', 'இருப்பு'), type: 'num', render: b => kg(b.availableMilli) }, { key: 'unitCostPaise', label: L('Cost ₹/kg', 'அடக்கம் ₹/கிலோ'), type: 'money', total: false }, { key: 'status', label: L('Status', 'நிலை'), render: b => <Status s={b.status} /> }]} /></div>}
      {p.payments.length > 0 && <div className="panel no-print"><h2>{L('Paid against this Patti', 'செலுத்தியவை')}</h2><DataTable rows={p.payments.map(x => ({ ...x, amountPaise: x.status === 'posted' ? x.amountPaise : 0 }))} columns={[
        { key: 'no', label: L('No.', 'எண்') }, { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'mode', label: L('Mode', 'முறை') }, { key: 'reference', label: L('Reference', 'குறிப்பு'), render: x => [x.reference, x.note].filter(Boolean).join(' · ') || '–' },
        { key: 'amountPaise', label: L('Amount', 'தொகை'), type: 'money' }, { key: 'by', label: L('By', 'யார்') }, { key: 'status', label: L('Status', 'நிலை'), render: x => <><Status s={x.status} />{x.reverseReason ? <small className="sub"> · {x.reverseReason}</small> : null}</> }]} /></div>}
      {p.history.length > 0 && <div className="panel"><h2>{L('Corrections', 'திருத்தங்கள்')}</h2>{p.history.map((h, i) => <p key={i} className="sub">{new Date(h.at).toLocaleString('en-IN')} · {h.by} · {h.reason}: {h.changes.map(c => `${c.field} ${c.from} → ${c.to}`).join('; ')}</p>)}</div>}
      {p.status === 'cancelled' && <div className="note no-print" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}><span>{L('Deleted by ', 'நீக்கியவர் ')}<b>{p.cancelledBy}</b>{p.cancelledAt ? ' · ' + new Date(p.cancelledAt).toLocaleString() : ''}: {p.cancelReason}</span>
        {buy && !p.wasteOf && <button className="btn sm pri" onClick={() => askReason(ctx, { title: L('Bring back ', 'மீண்டும் கொண்டு வா ') + p.pattiNo, confirmLabel: L('Bring back', 'மீட்டு எடு'),
          children: <p className="sub">{L('The Patti is confirmed again with what it had: its bills and Retail bill lines, the arrivals it paid, and the unsold stock it bought (bought again from the same farmer). Not possible if any of it is in another Patti now, was billed or changed, or is another farmer\'s now. The reason is kept.', 'பட்டி மீண்டும் உறுதி செய்யப்படும். வேறு பட்டியில் இருந்தால் முடியாது.')}</p>,
          onConfirm: async why => { await api(`/veg/pattis/${p.id}/restore`, 'POST', { reason: why }); ctx.toast(L(`${p.pattiNo} brought back`, `${p.pattiNo} மீட்கப்பட்டது`)); reload(); } })}>{L('Bring back', 'மீட்டு எடு')}</button>}</div>}
      {sales && <PattiTrace ctx={ctx} id={p.id} />}
      {p.note && <p className="sub">{p.note}</p>}
      <RoughWork L={L} storeKey={'patti-' + p.id} />
    </>
  );
}

// ---------------- Quality

export function Quality({ ctx }) {
  const { L } = ctx, nav = useNavigate(), t = ctx.data.today;
  const [range, setRange] = useSticky('purchase-range-c', { from: t.slice(0, 8) + '01', to: t }), [tab, setTab] = useSticky('purchase-tab-c', 'pending');
  const { data, error, reload } = useLoad(() => api(`/veg/quality?from=${range.from}&to=${range.to}`), [range.from, range.to]);
  const cols = [{ key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'pattiNo', label: L('Patti', 'பட்டி') }, { key: 'vendor', label: L('Vendor', 'விவசாயி') }, { key: 'itemName', label: L('Vegetable', 'காய்கறி') },
    { key: 'receivedMilli', label: L('Received', 'பெற்றது'), type: 'num', render: r => kg(r.receivedMilli) }, { key: 'rejectedMilli', label: L('Rejected', 'நிராகரிப்பு'), type: 'num', render: r => (r.rejectedMilli ? kg(r.rejectedMilli) : '–') },
    { key: 'shortageMilli', label: L('Short', 'குறைவு'), type: 'num', render: r => (r.shortageMilli ? kg(r.shortageMilli) : '–') }, { key: 'status', label: L('Inspection', 'ஆய்வு'), render: r => <Status s={r.status} /> },
    { key: 'reason', label: L('Reason', 'காரணம்') }, { key: 'by', label: L('By', 'யார்') }];
  return (
    <>
      <FinHead title={L('Quality', 'தர ஆய்வு')} sub={L('Inspect before stock is accepted. Rejected produce stays out of stock unless an approver lets it in.', 'இருப்பில் சேர்க்கும் முன் ஆய்வு.')} />
      <Tabs label="Quality" value={tab} onChange={setTab} tabs={[['pending', L('To inspect', 'ஆய்வுக்கு'), data ? data.pending.length : null], ['history', L('History', 'வரலாறு')], ['vendors', L('By vendor & vegetable', 'விவசாயி வாரி')]]} />
      {tab !== 'pending' && <Range ctx={ctx} value={range} onChange={setRange} />}
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <div className="panel">
        {tab === 'pending' && <DataTable rows={data.pending.map(r => ({ ...r, id: r.lineId }))} onRow={r => nav(vegPath.patti(r.pattiId))} empty={L('Nothing waiting for inspection.', 'ஆய்வுக்கு எதுவும் இல்லை.')} columns={cols.slice(0, 5)} />}
        {tab === 'history' && <DataTable rows={data.rows.filter(r => r.status !== 'pending').map(r => ({ ...r, id: r.lineId }))} onRow={r => nav(vegPath.patti(r.pattiId))} columns={cols} />}
        {tab === 'vendors' && <DataTable rows={data.summary.map((x, i) => ({ ...x, id: i }))} columns={[{ key: 'vendor', label: L('Vendor', 'விவசாயி') }, { key: 'itemName', label: L('Vegetable', 'காய்கறி') }, { key: 'lines', label: L('Lots', 'முறை'), type: 'num' },
          { key: 'receivedMilli', label: L('Received', 'பெற்றது'), type: 'num', render: x => kg(x.receivedMilli) }, { key: 'rejectedMilli', label: L('Rejected', 'நிராகரிப்பு'), type: 'num', render: x => kg(x.rejectedMilli) },
          { key: 'rejectedPct', label: L('Rejected %', 'நிராகரிப்பு %'), type: 'num', render: x => x.rejectedPct + '%' }, { key: 'shortageMilli', label: L('Short', 'குறைவு'), type: 'num', render: x => kg(x.shortageMilli) }]} />}
      </div>}
    </>
  );
}

