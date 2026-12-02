import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useSticky } from '../utils/sticky.js';
import { api } from '../api/client.js';
import SearchSelect from '../components/SearchSelect.jsx';
import { useLoad, DataTable, FinHead, Tabs, ErrorBox, Loading } from '../finance/ui.jsx';
import { dateText, inr, exportTable } from '../finance/fin.js';
import ExportBar from '../chit/ExportBar.jsx';
import { partyLabel, kg, toMilli, toPaise, MODES, VEG_REPORTS } from './veg.js';
import { Status, Range, ItemPicker, enterNext, askReason, can } from './parts.jsx';
import { addPartySheet, addItemSheet } from './VegMasters.jsx';
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

// Load invoice: before the arrival, the paper of a load: each farmer, the vegetable, the boxes and bags as written ("11+1" is counted as 12) and the selling price, with the totals.
// No stock, price or money: the arrival entry comes later and can be checked against it.

const blank = () => ({ key: Math.random().toString(36).slice(2), vendorId: '', itemId: '', grade: '', boxes: '', bags: '', kg: '', remarks: '' });
// "11+1" → 12, "64 + 1" → 65; anything else → null (shown as a problem on the row).
export const boxesOf = v => { const t = String(v || '').replace(/\s+/g, ''); return /^\d{1,5}(\+\d{1,5})*$/.test(t) ? t.split('+').reduce((s, x) => s + Number(x), 0) : null; };
const typed = r => r.itemId || String(r.boxes || '').trim() || String(r.bags || '').trim() || String(r.kg || '').trim();   // the empty row at the end may already carry the farmer: it counts once a vegetable, boxes or bags are on it
// A line's boxes and bags: each blank or like 11 / 11+1, and at least one of them.
const countOk = v => !String(v || '').trim() || boxesOf(v) != null;
const kgOf = v => { const t = String(v || '').trim(); return !t ? 0 : /^\d+(\.\d{1,3})?$/.test(t) ? Math.round(Number(t) * 1000) : null; };
const lineOk = r => r.vendorId && r.itemId && countOk(r.boxes) && countOk(r.bags) && kgOf(r.kg) != null && ((boxesOf(r.boxes) || 0) + (boxesOf(r.bags) || 0) > 0 || kgOf(r.kg) > 0);

function LoadInvoiceForm({ ctx, edit, onDone }) {
  const { L } = ctx, items = useLoad(() => api('/veg/items'), []), farmers = useLoad(() => api('/veg/parties?kind=supplier'), []), settings = useLoad(() => api('/veg/settings'), []), transports = useLoad(() => api('/veg/parties?kind=transport&all=1').catch(() => ({ parties: [] })), []), lorries = useLoad(() => api(`/veg/transports?from=${addDays(ctx.data.today, -180)}&to=${ctx.data.today}`).catch(() => ({ transports: [] })), []);
  const [f, setF] = useState(() => ({ date: edit ? edit.date : ctx.data.today, loadNo: edit ? edit.loadNo : '', vehicle: edit ? edit.vehicle : '', rent: edit && edit.rentPaise ? String(edit.rentPaise / 100) : '', note: edit ? edit.note : '', reason: '' }));
  const [rows, setRows] = useState(() => [...(edit ? edit.lines.map(l => ({ key: l.lineId, lineId: l.lineId, vendorId: l.vendorId, itemId: l.itemId, grade: l.grade || '', boxSize: l.boxSize || '', packType: l.packType || '', boxes: l.boxesText, bags: l.bagsText || '', kg: l.kgMilli ? String(l.kgMilli / 1000) : '', rent: l.rentPaise ? String(l.rentPaise / 100) : '', remarks: l.remarks || '' })) : []), blank()]);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), andPrint = useRef(false);   // andPrint: Save & print (the saved paper opens and prints)
  // The vehicle rent: for the whole load (one amount, shared by the farmers' boxes and bags) or for each vegetable (a rent on every row; each farmer's Patti takes its own).
  const [rentMode, setRentMode] = useState(edit && edit.rentByLine ? 'line' : 'whole');
  const lineRents = rows => rows.filter(typed).reduce((t, r) => t + (toPaise(r.rent) || 0), 0);
  // Filling the last row opens the next one, with the same farmer (the paper lists a farmer's vegetables one under the other).
  const setRow = (i, k, v) => setRows(rs => { const n = rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)); if (i === n.length - 1 && k === 'itemId' && v) n.push({ ...blank(), vendorId: n[i].vendorId, grade: n[i].grade }); return n; });
  const grades = settings.data ? settings.data.settings.grades || [] : [], packTypes = settings.data ? settings.data.settings.packTypes || [] : [];   // pack types (Settings): each line's, for its cooly
  // Split: a bulk load one farmer brought for several farmers. A new line below, same vegetable and quality, for the other farmer: type its boxes, bags or kg there
  // and take them off this line, so each farmer has a line of their own (and their own Patti). The totals stay as on the paper.
  const splitRow = i => setRows(rs => [...rs.slice(0, i + 1), { ...blank(), itemId: rs[i].itemId, grade: rs[i].grade, remarks: L(`Split from ${(options.find(o => o.value === rs[i].vendorId) || {}).label || 'line ' + (i + 1)}`, `பிரித்தது`) }, ...rs.slice(i + 1)]);
  // A farmer or a vegetable new on the paper: added here (the Field Collector too) and chosen on the row.
  const mayFarmer = can(ctx, 'veg', 'vegpurchase', 'vegcounterparty', 'vegdesk', 'vegcollect'), mayItem = can(ctx, 'veg', 'vegpurchase', 'vegcollect');
  const addFarmer = i => addPartySheet(ctx, 'supplier', p => { farmers.reload(); if (p && p.id) setRow(i, 'vendorId', p.id); });
  const addItem = i => addItemSheet(ctx, x => { items.reload(); if (x && x.id) setRow(i, 'itemId', x.id); });
  const plus = (title, ta, on) => <button type="button" className="btn sm" tabIndex={-1} title={L(title, ta)} aria-label={L(title, ta)} onClick={on} style={{ padding: '0 9px' }}>+</button>;
  const used = rows.filter(typed), total = used.reduce((s, r) => s + (boxesOf(r.boxes) || 0), 0), totalBags = used.reduce((s, r) => s + (boxesOf(r.bags) || 0), 0), totalKg = used.reduce((s, r) => s + (kgOf(r.kg) || 0), 0);
  // The vehicle: chosen from the transport companies' vehicles (Masters → Transport); + adds a transport company with its vehicles here. A vehicle typed earlier stays as it is.
  // Every transport company (a company with no vehicle number saved is offered by its name), their vehicles, and the vehicles on Transport (lorry) entries of the last 6 months.
  const norm = v => String(v || '').trim().toUpperCase().replace(/\s+/g, ' '), seenV = new Set(), vehicles = [], push = (value, label) => { const k = norm(value); if (!k || seenV.has(k)) return; seenV.add(k); vehicles.push({ value, label }); };
  const companies = transports.data ? transports.data.parties : [], nameOf = Object.fromEntries(companies.map(p => [p.id, p.name]));
  for (const p of companies) {
    const off = p.active === false ? ` · ${L('inactive', 'செயலற்றது')}` : '';
    for (const no of p.vehicles || []) push(no, `${no} · ${p.name}${(p.vehicleBrands || {})[no] ? ` (${p.vehicleBrands[no]})` : ''}${off}`);
    if (!(p.vehicles || []).length) push(p.name, `${p.name}${p.shopNo ? ' · ' + p.shopNo : ''} · ${L('no vehicle no. saved', 'வாகன எண் இல்லை')}${off}`);
  }
  const lorryRows = lorries.data ? lorries.data.transports || lorries.data.rows || [] : [];
  for (const t of lorryRows) if (t.vehicleNo) push(norm(t.vehicleNo), `${norm(t.vehicleNo)} · ${t.company || nameOf[t.companyId] || L('Transport entry', 'போக்குவரத்து')}`);
  const vehicleOptions = [{ value: '', label: L('No vehicle', 'வாகனம் இல்லை') }, ...(f.vehicle && !seenV.has(norm(f.vehicle)) ? [{ value: f.vehicle, label: f.vehicle }] : []), ...vehicles];
  const mayTransport = can(ctx, 'veg', 'vegpurchase');
  const addTransport = () => addPartySheet(ctx, 'transport', p => { transports.reload(); if (p && (p.vehicles || []).length) setF(x => ({ ...x, vehicle: p.vehicles[0] })); });
  const options = farmers.data ? farmers.data.parties.filter(p => p.active !== false || rows.some(r => r.vendorId === p.id)).map(p => ({ value: p.id, label: partyLabel(p) })) : [];
  const save = async e => {
    e.preventDefault(); setErr('');
    const bad = used.findIndex(r => !lineOk(r));
    if (!used.length) { setErr(L('Add at least one farmer with the vegetable and boxes', 'குறைந்தது ஒரு விவசாயி, காய்கறி, பெட்டி சேர்க்கவும்')); return; }
    if (bad >= 0) { setErr(L(`Line ${bad + 1}: choose the farmer and the vegetable, and enter the boxes, the bags (like 11 or 11+1) or the kg`, `வரி ${bad + 1}: விவசாயி, காய்கறி, பெட்டிகள் (11 அல்லது 11+1)`)); return; }
    setBusy(true);
    try {
      const body = { date: f.date, loadNo: f.loadNo, vehicle: f.vehicle, ...(rentMode === 'whole' ? { rent: f.rent } : {}), note: f.note, lines: used.map(r => ({ lineId: r.lineId, vendorId: r.vendorId, itemId: r.itemId, grade: r.grade || grades[0] || '', boxSize: r.boxSize || '', packType: r.packType || '', boxes: r.boxes, bags: r.bags, kg: r.kg, remarks: r.remarks })) };
      const x = edit ? await api('/veg/load-invoices/' + edit.id, 'PUT', { ...body, reason: f.reason }) : await api('/veg/load-invoices', 'POST', body);
      // Rent for each vegetable: set on the saved lines (their ids, in the same order); back to one rent for the whole load when that is chosen again.
      const keep = m => (/Nothing was changed/i.test(m) ? null : m);
      try {
        if (rentMode === 'line' && lineRents(rows) > 0) await api(`/veg/load-invoices/${x.id}/rent`, 'POST', { lines: used.map((r, i) => ({ lineId: r.lineId || ((x.lines || [])[i] || {}).lineId, rent: r.rent || '0' })) });
        else if (rentMode === 'whole' && edit && edit.rentByLine) await api(`/veg/load-invoices/${x.id}/rent`, 'POST', { rent: f.rent || '0' });
      } catch (e2) { if (keep(e2.message)) ctx.toast(L(`Saved; the rent was not: ${e2.message}`, `சேமிக்கப்பட்டது; வாடகை இல்லை: ${e2.message}`)); }
      ctx.toast(`${x.no} · ${x.totalBoxes} ${L('boxes', 'பெட்டிகள்')}${x.totalBags ? ` · ${x.totalBags} ${L('bags', 'பைகள்')}` : ''}${x.totalKgMilli ? ` · ${kg(x.totalKgMilli)}` : ''}`); onDone(x, andPrint.current);
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  if (!items.data || !farmers.data || !settings.data) return <Loading />;
  return (
    <form className="panel" onSubmit={save} onKeyDown={enterNext}>
      <h2>{edit ? L(`Change load invoice ${edit.no}`, `சரக்கு பில் ${edit.no} மாற்று`) : L('New load invoice', 'புதிய சரக்கு பில்')}</h2>
      <div className="grid g4">
        <label className="field">{L('Date', 'தேதி')}<input type="date" value={f.date} max={addDays(ctx.data.today, 1)} onChange={e => setF({ ...f, date: e.target.value || ctx.data.today })} required /></label>
        <label className="field">{L('Load no.', 'சரக்கு எண்')}<input value={f.loadNo} maxLength="20" onChange={e => setF({ ...f, loadNo: e.target.value })} placeholder="1" /></label>
        <label className="field">{L('Vehicle (optional)', 'வாகனம்')}<div style={{ display: 'flex', gap: 4, alignItems: 'stretch' }}><div style={{ flex: '1 1 auto', minWidth: 0 }}>
          <SearchSelect value={f.vehicle} options={vehicleOptions} onChange={v => setF(x => ({ ...x, vehicle: v || '' }))} ariaLabel="Vehicle" L={L} placeholder={L('Type the vehicle no. or transport…', 'வாகன எண் அல்லது போக்குவரத்து…')} /></div>
          {mayTransport && plus('Add transport / vehicle', 'போக்குவரத்து / வாகனம் சேர்', addTransport)}</div></label>
        <div className="field">{L('Vehicle rent (optional)', 'வாகன வாடகை')}
          <div className="filters" role="group" aria-label="Rent for" style={{ margin: '2px 0 4px' }}><button type="button" aria-pressed={rentMode === 'whole'} onClick={() => setRentMode('whole')}>{L('Whole load', 'முழு சரக்கு')}</button><button type="button" aria-pressed={rentMode === 'line'} onClick={() => setRentMode('line')}>{L('Each vegetable', 'ஒவ்வொரு காய்கறி')}</button></div>
          {rentMode === 'whole' ? <input aria-label="Vehicle rent" inputMode="decimal" value={f.rent} onChange={e => setF({ ...f, rent: e.target.value })} placeholder="₹ 0" />
            : <small className="sub">{L(`On each row below · total ₹${(lineRents(rows) / 100).toLocaleString('en-IN')}`, `ஒவ்வொரு வரியிலும் · மொத்தம் ₹${(lineRents(rows) / 100).toLocaleString('en-IN')}`)}</small>}</div>
        <label className="field">{L('Remarks (optional)', 'குறிப்பு')}<input value={f.note} maxLength="200" onChange={e => setF({ ...f, note: e.target.value })} /></label>
      </div>
      <div className="scroll"><table className="vli-rows"><thead><tr><th>#</th><th>{L('Farmer', 'விவசாயி')}</th><th>{L('Vegetable', 'காய்கறி')}</th><th>{L('Quality', 'தரம்')}</th><th>{L('Boxes', 'பெட்டிகள்')}</th><th>{L('Bags', 'பைகள்')}</th><th>{L('Kg', 'கிலோ')}</th>{rentMode === 'line' && <th>{L('Rent ₹', 'வாடகை ₹')}</th>}<th>{L('Remarks', 'குறிப்பு')}</th><th /></tr></thead>
        <tbody>{rows.map((r, i) => { const n = boxesOf(r.boxes), nb = boxesOf(r.bags), last = i === rows.length - 1 && !typed(r); return (
          <tr key={r.key} style={last ? { opacity: .75 } : undefined}>
            <td>{i + 1}</td>
            <td style={{ minWidth: 200 }}><div style={{ display: 'flex', gap: 4, alignItems: 'stretch' }}><div style={{ flex: '1 1 auto', minWidth: 0 }}><SearchSelect L={L} value={r.vendorId} options={options} onChange={v => setRow(i, 'vendorId', v)} ariaLabel={`Farmer ${i + 1}`} placeholder={L('Code or name…', 'குறியீடு அல்லது பெயர்…')} tabPicks /></div>
              {mayFarmer && plus('Add Farmer', 'விவசாயி சேர்', () => addFarmer(i))}</div></td>
            <td style={{ minWidth: 200 }}><div style={{ display: 'flex', gap: 4, alignItems: 'stretch' }}><div style={{ flex: '1 1 auto', minWidth: 0 }}><ItemPicker ctx={ctx} items={items.data.items.filter(x => x.active !== false || x.id === r.itemId)} value={r.itemId} onChange={v => setRow(i, 'itemId', v)} ariaLabel={`Vegetable ${i + 1}`} tabPicks /></div>
              {mayItem && plus('Add vegetable', 'காய்கறி சேர்', () => addItem(i))}</div></td>
            <td style={{ width: 110 }}><select aria-label={`Quality ${i + 1}`} value={r.grade || grades[0] || ''} onChange={e => setRow(i, 'grade', e.target.value)}>{(r.grade && !grades.includes(r.grade) ? [r.grade, ...grades] : grades).map(g => <option key={g}>{g}</option>)}</select></td>
            <td style={{ width: 150 }}><div style={{ display: 'flex', gap: 4 }}><input aria-label={`Boxes ${i + 1}`} value={r.boxes} onChange={e => setRow(i, 'boxes', e.target.value)} style={{ minWidth: 0 }} />
              {packTypes.length ? <select aria-label={`Pack type ${i + 1}`} title={L('Box type (its cooly on the Patti; bags at the Bag rate)', 'பெட்டி வகை')} value={packTypes.some(pt => pt.id === r.packType && /^box$/i.test(String(pt.name).trim())) ? '' : r.packType || ''} onChange={e => setRow(i, 'packType', e.target.value)} style={{ width: 110 }}>
                  <option value="">{L('Box', 'பெட்டி')}</option>{packTypes.filter(pt => !/^box$/i.test(String(pt.name).trim())).map(pt => <option key={pt.id} value={pt.id}>{pt.name}</option>)}{r.packType && !packTypes.some(pt => pt.id === r.packType) ? <option value={r.packType}>{r.packType}</option> : null}</select>
                : null}</div>
              {String(r.boxes || '').trim() && (n ? (String(r.boxes).includes('+') ? <small className="sub"> = {n}</small> : null) : <small className="neg"> {L('like 11 or 11+1', '11 அல்லது 11+1')}</small>)}</td>
            <td style={{ width: 110 }}><input aria-label={`Bags ${i + 1}`} value={r.bags} onChange={e => setRow(i, 'bags', e.target.value)} />
              {String(r.bags || '').trim() && (nb ? (String(r.bags).includes('+') ? <small className="sub"> = {nb}</small> : null) : <small className="neg"> {L('like 4 or 4+1', '4 அல்லது 4+1')}</small>)}</td>
            <td style={{ width: 100 }}><input aria-label={`Kg ${i + 1}`} inputMode="decimal" value={r.kg} placeholder="kg" onChange={e => setRow(i, 'kg', e.target.value)} />{kgOf(r.kg) == null && <small className="neg"> {L('like 120.5', '120.5 போல்')}</small>}</td>
            {rentMode === 'line' && <td style={{ width: 100 }}><input aria-label={`Rent ${i + 1}`} inputMode="decimal" value={r.rent || ''} placeholder="₹" onChange={e => setRow(i, 'rent', e.target.value)} /></td>}
            <td><input aria-label={`Remarks ${i + 1}`} value={r.remarks} maxLength="100" onChange={e => setRow(i, 'remarks', e.target.value)} /></td>
            <td style={{ whiteSpace: 'nowrap' }}>{!last && r.itemId && <button type="button" className="btn sm" title={L('Split this line: part of it for another farmer', 'இந்த வரியை பிரி: ஒரு பகுதி வேறு விவசாயிக்கு')} onClick={() => splitRow(i)}>{L('Split', 'பிரி')}</button>}{' '}
              {!last && <button type="button" className="btn sm ghost" aria-label={`Remove line ${i + 1}`} onClick={() => setRows(rs => (rs.length > 1 ? rs.filter((_, j) => j !== i) : [blank()]))}>✕</button>}</td>
          </tr>); })}</tbody>
        <tfoot><tr><td /><td colSpan="3"><b>{L('Total', 'மொத்தம்')}</b> · {used.length} {L('lines', 'வரிகள்')}</td><td><b className="num">{total}</b> {L('boxes', 'பெட்டி')}</td><td><b className="num">{totalBags}</b> {L('bags', 'பை')}</td><td><b className="num">{kg(totalKg)}</b></td>{rentMode === 'line' && <td><b className="num">₹{(lineRents(rows) / 100).toLocaleString('en-IN')}</b></td>}<td colSpan="2" /></tr></tfoot></table></div>
      <p className="note">{L('Type the farmer\'s code, the vegetable, its quality, the boxes or bags (11+1 is counted as 12) as on the paper; Enter moves along the line and on to the next row. Quality Poor is Mudakku on the bill and the Patti. A bulk load one farmer brought for several farmers: Split the line, choose each farmer and their boxes, bags or kg, and take them off the first line.', 'விவசாயி குறியீடு, காய்கறி, பெட்டிகள் (11+1 = 12); Enter அடுத்ததற்கு செல்லும்.')}</p>
      {edit && <label className="field">{L('Why is it changed?', 'ஏன் மாற்றம்?')}<input value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} maxLength="200" placeholder={L('Optional', 'விருப்பம்')} /></label>}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri big" onClick={() => { andPrint.current = false; }} disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : edit ? L('Save changes', 'மாற்றம் சேமி') : L(`Save load invoice (${total} boxes${totalBags ? `, ${totalBags} bags` : ''})`, `சேமி (${total} பெட்டி${totalBags ? `, ${totalBags} பை` : ''})`)}</button>
        <button className="btn big" onClick={() => { andPrint.current = true; }} disabled={busy}>{L('Save & print', 'சேமித்து அச்சிடு')}</button>
        <button type="button" className="btn" onClick={() => onDone(null)}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

// The list: one row per load invoice, newest first, with the total boxes.
export function LoadInvoices({ ctx }) {
  const { L } = ctx, nav = useNavigate(), t = ctx.data.today;
  const [range, setRange] = useSticky('loadinv-range', { from: t, to: t }), [status, setStatus] = useSticky('loadinv-status', ''), [q, setQ] = useState(''), [adding, setAdding] = useState(false);
  const { data, error, reload } = useLoad(() => api(`/veg/load-invoices?from=${range.from}&to=${range.to}&status=${status}&q=${encodeURIComponent(q)}`), [range.from, range.to, status, q]);
  return (
    <>
      <FinHead title={L('Load invoice', 'சரக்கு பில்')} sub={L('Before the arrival: each farmer, the vegetable and the boxes of a load, as on the paper.', 'வரவுக்கு முன்: ஒவ்வொரு விவசாயி, காய்கறி, பெட்டிகள்.')}>
        {can(ctx, ...VEG_REPORTS, 'vegdesk', 'vegcollect') && <button className="btn" onClick={() => nav(`/veg/load-invoice-report?from=${range.from}&to=${range.to}`)}>{L('Report · print, PDF, Excel', 'அறிக்கை · அச்சு, PDF, Excel')}</button>}
        {!adding && <button className="btn pri big" onClick={() => setAdding(true)}>+ {L('New load invoice', 'புதிய சரக்கு பில்')}</button>}
      </FinHead>
      {adding && <LoadInvoiceForm ctx={ctx} onDone={(x, print) => { setAdding(false); if (x && print) nav(`/veg/load-invoices/${x.id}?print=1`); else if (x) { if (x.date < range.from || x.date > range.to) setRange({ from: x.date < range.from ? x.date : range.from, to: x.date > range.to ? x.date : range.to }); else reload(); } }} />}
      <Tabs label="Status" value={status} onChange={setStatus} tabs={[['', L('Saved', 'சேமித்தவை')], ['cancelled', L('Deleted', 'நீக்கியவை')]]} />
      <Range ctx={ctx} value={range} onChange={setRange} max={addDays(t, 1)}><input className="fsearch" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Number, load, farmer, vegetable', 'எண், சரக்கு, விவசாயி, காய்கறி')} /></Range>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <div className="panel"><DataTable rows={data.rows} onRow={x => nav('/veg/load-invoices/' + x.id)} empty={L('No load invoices in these dates.', 'இந்த தேதிகளில் இல்லை.')} totals={{ totalBoxes: data.totals.boxes, totalBags: data.totals.bags || 0, totalKgMilli: kg(data.totals.kgMilli || 0) }} columns={[
        { key: 'act', label: '', nosort: true, render: x => (x.status === 'posted' && (can(ctx, 'vegapprove') || x.by === ctx.user.username || (can(ctx, 'vegdayedit') && x.date === ctx.data.today)) ? <button type="button" className="btn sm" onClick={e => { e.stopPropagation(); nav(`/veg/load-invoices/${x.id}?edit=1`); }}>{L('Edit', 'திருத்து')}</button> : null) },   // Edit first, so it is on screen without scrolling the table
        { key: 'no', label: L('No.', 'எண்'), render: x => <b>{x.no}</b> }, { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'loadNo', label: L('Load', 'சரக்கு') },
        { key: 'lines', label: L('Farmers · vegetables', 'விவசாயி · காய்கறி'), nosort: true, render: x => <small>{x.lines.slice(0, 4).map(l => `${l.farmerCode || l.farmer} ${l.itemName}${l.grade ? ' ' + l.grade : ''} ${[l.boxesText, l.bagsText ? l.bagsText + ' bags' : '', l.kgMilli ? kg(l.kgMilli) : ''].filter(Boolean).join(' + ')}`).join(' · ')}{x.lines.length > 4 ? ` · +${x.lines.length - 4}` : ''}</small> },
        { key: 'farmers', label: L('Farmers', 'விவசாயிகள்'), type: 'num', render: x => new Set(x.lines.map(l => l.vendorId)).size },
        { key: 'totalBoxes', label: L('Boxes', 'பெட்டிகள்'), type: 'num' }, { key: 'totalBags', label: L('Bags', 'பைகள்'), type: 'num', render: x => x.totalBags || 0 }, { key: 'totalKgMilli', label: L('Kg', 'கிலோ'), type: 'num', render: x => (x.totalKgMilli ? kg(x.totalKgMilli) : '–') },
        // The vehicle rent of the load: what is set, paid and due, and Set rent (it is paid from Money → Expenses → Pay vehicle rent).
        { key: 'rent', label: L('Vehicle rent', 'வாகன வாடகை'), nosort: true, render: x => { if (x.status !== 'posted' || !x.rent) return null; const g = x.rent.group, rp = g ? g.rentPaise : x.rent.rentPaise, pp = g ? g.paidPaise : x.rent.paidPaise, dp = g ? g.duePaise : x.rent.duePaise;
          return <span className="facts" onClick={e => e.stopPropagation()}>
            {rp > 0 && <span style={{ marginRight: 6 }}>{inr(rp)}{pp > 0 && <small className={dp ? 'sub' : 'pos'}> · {dp ? `${L('due', 'நிலுவை')} ${inr(dp)}` : L('paid', 'செலுத்தியது')}</small>}{g && <small className="sub" title={g.nos.join(' + ')}> · {L('one rent for', 'ஒரே வாடகை')} {g.nos.length} {L('loads', 'சரக்குகள்')}</small>}{!g && x.rent.own && x.rent.trip && <small className="sub"> · {L('own rent', 'தனி வாடகை')}</small>}</span>}
            {can(ctx, 'veg', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegcollect', 'vegapprove') && <button type="button" className="btn sm pri" style={{ alignSelf: 'center' }} onClick={() => ctx.openSheet(<SetRentSheet ctx={ctx} row={{ id: x.id, no: x.no, loadNo: x.loadNo, date: x.date, vehicle: x.vehicle, rentPaise: rp, paidPaise: pp, group: g, trip: x.rent.trip, rentOwn: x.rent.own }} onDone={reload} />)}>{rp ? L('Change rent', 'மாற்று') : L('Set rent', 'வாடகை பதி')}</button>}</span>; } },
        { key: 'by', label: L('By', 'பதிந்தவர்') }]} /></div>}
    </>
  );
}

// One load invoice: the paper (to print), with Edit and Delete.
// Pay the vehicle rent of a load, by cash, UPI, bank or other (it is saved as an expense, Vehicle rent, linked to the load). Paid in cash it can be taken out of the day's retail cash sales (the day's retail cash goes down by it).
// vehicle: pay the rent due on all the loads of that vehicle in one payment (shared over its loads, oldest first); otherwise the rent of the one load x.
export function RentSheet({ ctx, x, rent, onDone, vehicle = '' }) {
  const { L } = ctx, [date, setDate] = useState(ctx.data.today), [cash, setCash] = useState(rent.retailCash), [mode, setMode] = useState('cash'), [fromRetail, setFromRetail] = useState(true), [amount, setAmount] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const useRetail = mode === 'cash' && fromRetail, hasRent = rent.rentPaise > 0;
  useEffect(() => { let on = true; api(vehicle ? `/veg/vehicle-rent?from=${date}&to=${date}&date=${date}` : `/veg/load-invoices/${x.id}/rent?date=${date}`).then(r => { if (on) setCash(r.retailCash); }).catch(() => {}); return () => { on = false; }; }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (hasRent) setAmount(String(Math.min(rent.duePaise, useRetail ? cash.availablePaise : rent.duePaise) / 100 || '')); }, [cash.availablePaise, useRetail]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async e => { e.preventDefault(); setBusy(true); setErr(''); try { await api(vehicle ? '/veg/vehicle-rent/pay' : `/veg/load-invoices/${x.id}/pay-rent`, 'POST', { ...(vehicle ? { vehicle } : {}), date, amount, mode, fromRetailCash: useRetail }); ctx.toast(L('Rent paid', 'வாடகை செலுத்தப்பட்டது')); ctx.closeSheet(); onDone(); } catch (y) { setErr(y.message); setBusy(false); } };
  const p = toPaise(amount) || 0, ok = p > 0 && (!hasRent || p <= rent.duePaise) && (!useRetail || p <= cash.availablePaise);
  return (
    <form className="fsheet" onSubmit={save}>
      <h2>{L('Pay vehicle rent', 'வாகன வாடகை செலுத்து')}</h2>
      <p className="sub">{vehicle ? `${vehicle}${x.loads ? ` · ${x.loads} ${L('loads', 'சரக்குகள்')}` : ''}` : <>{x.no}{x.vehicle ? ` · ${x.vehicle}` : ''}</>} · {hasRent ? <>{L('rent', 'வாடகை')} {inr(rent.rentPaise)} · {L('paid', 'செலுத்தியது')} {inr(rent.paidPaise)} · <b>{L('due', 'நிலுவை')} {inr(rent.duePaise)}</b></> : L('no rent is set: what you pay becomes its rent', 'வாடகை பதியவில்லை: செலுத்தும் தொகையே வாடகை')}</p>
      <div className="filters" role="group" aria-label="Mode">{MODES.map(([v, en, ta]) => <button type="button" key={v} aria-pressed={mode === v} onClick={() => setMode(v)}>{L(en, ta)}</button>)}</div>
      <label className="field">{L('Date', 'தேதி')}<input type="date" value={date} max={ctx.data.today} onChange={e => setDate(e.target.value)} /></label>
      {mode === 'cash' && <label className="check" style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '6px 0' }}><input type="checkbox" checked={fromRetail} onChange={e => setFromRetail(e.target.checked)} /><b>{L('Take it from the retail cash sales of the day', 'அன்றைய சில்லறை ரொக்கத்திலிருந்து எடு')}</b></label>}
      {useRetail && <p className="sub">{L('Cash received on retail bills', 'சில்லறை பில்களில் பெற்ற ரொக்கம்')} {inr(cash.receivedPaise)} · {L('already used for rent', 'வாடகைக்கு எடுத்தது')} {inr(cash.usedPaise)} · <b>{L('left', 'மீதம்')} {inr(cash.availablePaise)}</b></p>}
      <label className="field">{L('Rent paid now (₹)', 'இப்போது செலுத்தும் வாடகை (₹)')}<input className="big" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} autoFocus /></label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri big" disabled={busy || !ok}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Pay rent', 'வாடகை செலுத்து')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

// Set (or change) the vehicle rent of a load. It is paid later from Money → Expenses → Pay vehicle rent.
// When other loads are on the same vehicle and load no. (one lorry's trip), choose: this load's own rent (paid on its own), or one rent shared by all of the trip's loads.
// Some loads are rented for each vegetable: "Each vegetable" takes a rent for every line; the load's rent is their total and each farmer's Patti takes the rent of their own lines.
export function SetRentSheet({ ctx, row, onDone }) {
  const { L } = ctx, trip = row.trip, many = !!(trip && trip.nos.length > 1), [scope, setScope] = useState(row.rentOwn ? 'load' : many && trip.shareNos.length > 1 ? 'trip' : many && !row.rentPaise ? 'trip' : 'load');
  const [rent, setRent] = useState(row.rentPaise ? String(row.rentPaise / 100) : ''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const cur = useLoad(() => api(`/veg/load-invoices/${row.id}/rent`), [row.id]), lines = cur.data ? cur.data.lines || [] : [];
  const [mode, setMode] = useState(''), [lineRent, setLineRent] = useState({}), byLine = (mode || (cur.data && cur.data.byLine ? 'line' : 'whole')) === 'line';
  useEffect(() => { if (cur.data && cur.data.byLine) setLineRent(Object.fromEntries(cur.data.lines.map(l => [l.lineId, l.rentPaise ? String(l.rentPaise / 100) : '']))); }, [cur.data]);
  const lineTotal = lines.reduce((t, l) => t + (toPaise(lineRent[l.lineId]) || 0), 0);
  const save = async e => { e.preventDefault(); setBusy(true); setErr('');
    try { await api(`/veg/load-invoices/${row.id}/rent`, 'POST', byLine ? { lines: lines.map(l => ({ lineId: l.lineId, rent: lineRent[l.lineId] || '0' })) } : { rent, ...(many ? { scope } : {}) }); ctx.toast(L('Rent saved', 'வாடகை சேமிக்கப்பட்டது')); ctx.closeSheet(); onDone(); } catch (y) { setErr(y.message); setBusy(false); } };
  return (
    <form className="fsheet" onSubmit={save}>
      <h2>{L('Vehicle rent', 'வாகன வாடகை')}</h2>
      <p className="sub">{row.no}{row.loadNo ? ` · ${L('Load', 'சரக்கு')} ${row.loadNo}` : ''} · {dateText(row.date)}{row.vehicle ? ` · ${row.vehicle}` : ''}{row.paidPaise ? ` · ${L('already paid', 'செலுத்தியது')} ${inr(row.paidPaise)}` : ''}</p>
      {lines.length > 1 && <div className="filters" role="group" aria-label="Rent as">
        <button type="button" aria-pressed={!byLine} onClick={() => setMode('whole')}>{L('Whole load', 'முழு சரக்கு')}</button>
        <button type="button" aria-pressed={byLine} onClick={() => setMode('line')}>{L('Each vegetable', 'ஒவ்வொரு காய்கறி')}</button></div>}
      {byLine ? <>
        <p className="sub">{L('A rent for each vegetable. The load\'s rent is their total; each farmer\'s Patti takes the rent of their own vegetables.', 'ஒவ்வொரு காய்கறிக்கும் தனி வாடகை. மொத்தமே சரக்கின் வாடகை; ஒவ்வொரு விவசாயி பட்டியும் தன் காய்கறியின் வாடகையை எடுக்கும்.')}</p>
        <div className="scroll"><table className="vbill"><thead><tr><th className="l">{L('Farmer', 'விவசாயி')}</th><th className="l">{L('Vegetable', 'காய்கறி')}</th><th>{L('Boxes / bags', 'பெட்டி / பை')}</th><th>{L('Rent (₹)', 'வாடகை (₹)')}</th></tr></thead>
          <tbody>{lines.map((l, i) => <tr key={l.lineId}><td className="l">{l.farmerCode ? <b>{l.farmerCode} · </b> : null}{l.farmer}</td><td className="l">{l.itemName}{l.grade ? <small className="sub"> · {l.grade}</small> : null}</td>
            <td className="r num">{[l.boxes ? `${l.boxes} ${L('boxes', 'பெட்டி')}` : '', l.bags ? `${l.bags} ${L('bags', 'பை')}` : ''].filter(Boolean).join(' · ') || '–'}</td>
            <td className="r"><input className="num" style={{ width: 100, textAlign: 'right' }} inputMode="decimal" aria-label={`Rent ${l.itemName}`} value={lineRent[l.lineId] || ''} autoFocus={i === 0} onChange={e => setLineRent(m => ({ ...m, [l.lineId]: e.target.value }))} onKeyDown={enterNext} /></td></tr>)}</tbody>
          <tfoot><tr><td colSpan="3" className="l"><b>{L('Total rent', 'மொத்த வாடகை')}</b></td><td className="r"><b className="num">{inr(lineTotal)}</b></td></tr></tfoot></table></div>
      </> : <>
      {many && <>
        <div className="filters" role="group" aria-label="Rent for">
          <button type="button" aria-pressed={scope === 'load'} onClick={() => setScope('load')}>{L('This load only', 'இந்த சரக்கு மட்டும்')}</button>
          <button type="button" aria-pressed={scope === 'trip'} onClick={() => setScope('trip')}>{L(`All ${trip.shareNos.length} loads of this vehicle`, `இந்த வாகனத்தின் ${trip.shareNos.length} சரக்குகள்`)}</button></div>
        <p className="sub">{scope === 'trip' ? <><b>{trip.shareNos.join(' + ')}</b> · {L('one rent for all of them, paid together (not added again for each).', 'எல்லாவற்றுக்கும் ஒரே வாடகை, சேர்த்து செலுத்தப்படும்.')}</> : L('Only this load has this rent, paid on its own. The other loads of the vehicle are not changed.', 'இந்த சரக்குக்கு மட்டும் இந்த வாடகை, தனியாக செலுத்தப்படும். மற்றவை மாறாது.')}</p></>}
      <label className="field">{L('Rent (₹)', 'வாடகை (₹)')}<input className="big" inputMode="decimal" value={rent} onChange={e => setRent(e.target.value)} autoFocus /></label></>}
      <p className="sub">{L('The rent is paid from Money → Expenses → Pay vehicle rent.', 'வாடகை பணம் → செலவுகள் → வாகன வாடகை செலுத்து என்பதில் செலுத்தப்படும்.')}</p>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri big" disabled={busy || !((byLine ? lineTotal : toPaise(rent)) > 0)}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save rent', 'சேமி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

export function LoadInvoiceDetail({ ctx }) {
  const { L } = ctx, { id } = useParams(), nav = useNavigate(), [sp, setSp] = useSearchParams(), [editing, setEditing] = useState(() => sp.get('edit') === '1');   // ?edit=1: opened from the list's Edit button, straight into the form
  const { data: x, error, reload } = useLoad(() => api('/veg/load-invoices/' + id), [id]), settings = useLoad(() => api('/veg/settings'), []);
  // Opened from Save & print (or Save changes & print): the paper prints as soon as it is shown, once.
  useEffect(() => { if (!x || sp.get('print') !== '1') return undefined; setSp({}, { replace: true }); const t = setTimeout(() => window.print(), 400); return () => clearTimeout(t); }, [x]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (sp.get('edit') === '1') setSp({}, { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!x) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  const live = x.status === 'posted';
  // Selling from load stock: a load invoice is changed or deleted on its own day only (the Super Admin always).
  const locked = !!(settings.data && settings.data.settings.loadStock) && x.date < ctx.data.today && !ctx.user.isAdmin && !can(ctx, 'vegsuperedit');
  const del = () => askReason(ctx, { title: L(`Delete load invoice ${x.no}?`, `${x.no} நீக்கவா?`), confirmLabel: L('Delete', 'நீக்கு'),
    children: <p className="sub">{L('It is kept, marked deleted, with your reason.', 'நீக்கப்பட்டதாக காரணத்துடன் வைக்கப்படும்.')}</p>,
    onConfirm: async reason => { await api(`/veg/load-invoices/${x.id}/cancel`, 'POST', { reason }); ctx.toast(L('Deleted', 'நீக்கப்பட்டது')); nav('/veg/load-invoices', { replace: true }); } });   // the deleted invoice leaves the history
  return (
    <>
      <FinHead title={`${L('Load invoice', 'சரக்கு பில்')} ${x.no}`} sub={`${dateText(x.date)}${x.loadNo ? ' · ' + L('Load', 'சரக்கு') + ' ' + x.loadNo : ''}${x.vehicle ? ' · ' + x.vehicle : ''}`}>
        {live ? <span className="fbadge good">{L('Saved', 'சேமிக்கப்பட்டது')}</span> : <Status s="deleted" />}
        <button className="btn no-print" onClick={() => window.print()}>{L('Print', 'அச்சிடு')}</button>
        {live && locked && <span className="fbadge mute">{L('Its day is over: not changed now', 'அதன் நாள் முடிந்தது')}</span>}
        {live && !locked && !editing && (can(ctx, 'vegapprove') || x.by === ctx.user.username || (can(ctx, 'vegdayedit') && x.date === ctx.data.today)) && <button className="btn pri no-print" onClick={() => setEditing(true)}>{L('Edit', 'திருத்து')}</button>}
        {live && !locked && <button className="btn ghost no-print" onClick={del}>{L('Delete', 'நீக்கு')}</button>}
      </FinHead>
      {editing ? <LoadInvoiceForm ctx={ctx} edit={x} onDone={(r, print) => { setEditing(false); if (r) reload(); if (r && print) setTimeout(() => window.print(), 600); }} />
        : <div className="panel vli-paper">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}><h2 style={{ margin: 0 }}>{dateText(x.date)}</h2><b>{x.loadNo ? L('Load', 'சரக்கு') + ' ' + x.loadNo : ''}</b><span>{x.no}</span></div>
          <table style={{ width: '100%', marginTop: 8 }}><thead><tr><th className="l">#</th><th className="l">{L('Farmer', 'விவசாயி')}</th><th className="l">{L('Vegetable', 'காய்கறி')}</th><th className="l">{L('Quality', 'தரம்')}</th><th className="r">{L('Boxes', 'பெட்டிகள்')}</th><th className="r">{L('Bags', 'பைகள்')}</th><th className="r">{L('Kg', 'கிலோ')}</th></tr></thead>
            <tbody>{x.lines.map((l, i) => <tr key={l.lineId}><td>{i + 1}</td><td><b>{l.farmerCode || ''}</b> {l.farmer}</td><td>{l.itemName}{l.remarks ? <small className="sub"> · {l.remarks}</small> : null}</td><td>{l.grade || '–'}</td><td className="r num">{l.boxesText || '–'}{(l.boxesText || '').includes('+') ? <small className="sub"> = {l.boxes}</small> : null}</td>
              <td className="r num">{l.bagsText || '–'}{(l.bagsText || '').includes('+') ? <small className="sub"> = {l.bags}</small> : null}</td><td className="r num">{l.kgMilli ? kg(l.kgMilli) : '–'}</td></tr>)}</tbody>
            <tfoot><tr><td /><td colSpan="3"><b>{L('Total', 'மொத்தம்')}</b></td><td className="r"><b className="num">{x.totalBoxes}</b></td><td className="r"><b className="num">{x.totalBags || 0}</b></td><td className="r"><b className="num">{x.totalKgMilli ? kg(x.totalKgMilli) : '–'}</b></td></tr></tfoot></table>
          {x.note && <p className="sub">{x.note}</p>}
          {!live && <p className="neg">{L('Deleted', 'நீக்கப்பட்டது')}: {x.cancelReason} · {x.cancelledBy}</p>}
        </div>}
      {live && x.rent && <div className="panel no-print"><h2>{L('Vehicle rent', 'வாகன வாடகை')}</h2>
        <p style={{ margin: '4px 0' }}>{x.rent.rentPaise > 0 || x.rent.paidPaise > 0 ? <>{L('Rent', 'வாடகை')} <b>{inr(x.rent.rentPaise)}</b> · {L('paid', 'செலுத்தியது')} <b className="pos">{inr(x.rent.paidPaise)}</b> · {L('due', 'நிலுவை')} <b className={x.rent.duePaise ? 'neg' : ''}>{inr(x.rent.duePaise)}</b></> : <span className="sub">{L('No rent paid yet.', 'வாடகை செலுத்தவில்லை.')}</span>}</p>
        {x.rent.byLine && <p className="sub" style={{ margin: '2px 0' }}>{L('For each vegetable', 'ஒவ்வொரு காய்கறிக்கும்')}: {x.rent.lines.filter(l => l.rentPaise > 0).map(l => `${l.itemName} (${l.farmer}) ${inr(l.rentPaise)}`).join(' · ')}</p>}
        {x.rent.payments.map(e => <p key={e.id} className="sub" style={{ margin: '2px 0' }}>{e.no} · {dateText(e.date)} · {inr(e.amountPaise)}{e.fromRetailCash ? ` · ${L('from retail cash sales', 'சில்லறை ரொக்கத்திலிருந்து')}` : ''} · {e.by}</p>)}
        {live && can(ctx, 'veg', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegcollect', 'vegapprove') && <div className="acts"><button className="btn pri" onClick={() => ctx.openSheet(<SetRentSheet ctx={ctx} row={{ id: x.id, no: x.no, loadNo: x.loadNo, date: x.date, vehicle: x.vehicle, rentPaise: x.rent.rentPaise, paidPaise: x.rent.paidPaise }} onDone={reload} />)}>{x.rent.rentPaise ? L('Change rent', 'மாற்று') : L('Set rent', 'வாடகை பதி')}</button></div>}</div>}
      {(x.history || []).length > 1 && <div className="panel no-print"><h2>{L('History', 'வரலாறு')}</h2>{[...x.history].reverse().map((h, i) => <p key={i} style={{ margin: '6px 0' }}><b>{h.kind}</b> <small className="sub">· {h.by} · {new Date(h.at).toLocaleString()}</small>{h.reason ? <><br />{L('Reason', 'காரணம்')}: {h.reason}</> : null}{h.changes && h.changes.length ? <><br /><small>{h.changes.join(' · ')}</small></> : null}</p>)}</div>}
    </>
  );
}

// Load stock (selling from load stock): every load invoice line as stock, with what is loaded, sold and left in boxes, bags and kg. Older loads
// still with stock are marked "Yesterday's stock" (or N days old) and shown first.
// Open bag / Open box: bags or boxes of a load line split to sell by the kg. They are weighed now; the kg becomes loose kg of that line, sold by the kg
// to as many buyers as wanted (a 39 kg box: 30 kg to one, 9 kg to another).
function OpenBagSheet({ ctx, r, onDone, box = false }) {
  const { L } = ctx, [n, setN] = useState('1'), [kgs, setKgs] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const one = box ? L('box', 'பெட்டி') : L('bag', 'பை'), many = box ? L('Boxes', 'பெட்டிகள்') : L('Bags', 'பைகள்'), whole = box ? r.leftBoxes : r.leftBags;
  const save = async e => { e.preventDefault(); setBusy(true); setErr('');
    try { await api(`/veg/load-invoices/${r.loadId}/lines/${r.lineId}/${box ? 'open-box' : 'open-bag'}`, 'POST', { [box ? 'boxes' : 'bags']: n, kg: kgs }); ctx.toast(L(`${n} ${box ? 'box(es)' : 'bag(s)'} opened: ${kgs} kg loose`, `${n} ${one} திறக்கப்பட்டது: ${kgs} கிலோ`)); ctx.closeSheet(); onDone(); }
    catch (x) { setErr(x.message); } finally { setBusy(false); } };
  return <form className="fsheet" onSubmit={save}>
    <h2>{box ? L('Open box', 'பெட்டி திற') : L('Open bag', 'பை திற')} · {r.itemName}</h2>
    <p className="sub">{r.farmerCode ? r.farmerCode + ' · ' : ''}{r.farmer} · {r.no}{r.loadNo ? ' (' + r.loadNo + ')' : ''} · {L(`${whole} ${box ? 'box(es)' : 'bag(s)'} left whole`, `${whole} முழு ${one} மீதம்`)}</p>
    <div className="grid g2"><label className="field">{many} {L('opened', 'திறந்தது')}<input inputMode="numeric" value={n} onChange={e => setN(e.target.value)} /></label>
      <label className="field">{L('Their weight (kg), weighed now', 'அவற்றின் எடை (கிலோ)')}<input inputMode="decimal" value={kgs} onChange={e => setKgs(e.target.value)} autoFocus /></label></div>
    <p className="note">{box ? L('The opened boxes are no longer whole boxes: their kg is sold by the kg to one or more buyers (Retail bill and Arrival entry: unit Loose kg), e.g. 30 kg to one and 9 kg to another.', 'திறந்த பெட்டிகள் கிலோவாக விற்கப்படும் (எ.கா. 30 கிலோ ஒருவருக்கு, 9 கிலோ மற்றொருவருக்கு).')
      : L('The opened bags are no longer whole bags: their kg is sold by the kg (Retail bill and Arrival entry: unit Loose kg).', 'திறந்த பைகள் கிலோவாக விற்கப்படும்.')}</p>
    {err && <div className="alert" role="alert">{err}</div>}
    <div className="acts"><button className="btn pri" disabled={busy || !(Number(kgs) > 0)}>{L('Open', 'திற')}</button><button type="button" className="btn" onClick={() => ctx.closeSheet()}>{L('Cancel', 'ரத்து')}</button></div>
  </form>;
}

// Edit open bag / Edit open box: a wrong count or weight corrected. The bags (boxes) opened in all and the loose kg they gave are set again, with a reason
// (kept in the load's history). Never below the loose kg already sold; 0 opened (and 0 kg) undoes the opening while nothing of it is sold.
function EditOpenedSheet({ ctx, r, onDone, box = false }) {
  const { L } = ctx, was = box ? r.openedBoxes || 0 : r.openedBags || 0, other = box ? r.openedBags || 0 : r.openedBoxes || 0;
  const mine = other ? Math.round((r.looseMilli || 0) * was / (was + other)) : r.looseMilli || 0, soldLoose = Math.max(0, (r.looseMilli || 0) - (r.leftLooseMilli || 0));
  const [n, setN] = useState(String(was)), [kgs, setKgs] = useState(String(mine / 1000)), [why, setWhy] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const word = box ? L('box(es)', 'பெட்டி') : L('bag(s)', 'பை');
  const save = async e => { e.preventDefault(); setBusy(true); setErr('');
    try { await api(`/veg/load-invoices/${r.loadId}/lines/${r.lineId}/opened`, 'PUT', { unit: box ? 'box' : 'bag', count: n, kg: kgs, reason: why.trim() }); ctx.toast(L(`Opened ${word} corrected: ${n}, ${kgs || 0} kg loose`, `திருத்தப்பட்டது: ${n}, ${kgs || 0} கிலோ`)); ctx.closeSheet(); onDone(); }
    catch (x) { setErr(x.message); } finally { setBusy(false); } };
  return <form className="fsheet" onSubmit={save}>
    <h2>{box ? L('Edit open box', 'திறந்த பெட்டி திருத்து') : L('Edit open bag', 'திறந்த பை திருத்து')} · {r.itemName}</h2>
    <p className="sub">{r.farmerCode ? r.farmerCode + ' · ' : ''}{r.farmer} · {r.no}{r.loadNo ? ' (' + r.loadNo + ')' : ''} · {L(`${was} ${word} opened, ${kg(mine)} loose; ${box ? r.leftBoxes : r.leftBags} still whole${soldLoose ? `; ${kg(soldLoose)} of the loose kg sold` : ''}`, `${was} திறந்தது, ${kg(mine)} உதிரி`)}</p>
    <div className="grid g2"><label className="field">{box ? L('Boxes opened in all', 'மொத்தம் திறந்த பெட்டிகள்') : L('Bags opened in all', 'மொத்தம் திறந்த பைகள்')}<input inputMode="numeric" value={n} onChange={e => setN(e.target.value)} autoFocus /></label>
      <label className="field">{L('Their weight in all (kg)', 'மொத்த எடை (கிலோ)')}<input inputMode="decimal" value={kgs} onChange={e => setKgs(e.target.value)} /></label></div>
    <label className="field">{L('Reason', 'காரணம்')}<input value={why} onChange={e => setWhy(e.target.value)} maxLength="200" placeholder={L('e.g. weighed wrong', 'எ.கா. எடை தவறு')} /></label>
    <p className="note">{L(`The totals, not what to add. Not below the loose kg already sold. 0 ${word} and 0 kg undoes the opening (they are whole again) while none of it is sold.`, 'மொத்தம் உள்ளிடவும். விற்ற உதிரி கிலோவுக்கு குறைவாக முடியாது. 0 என்றால் திறப்பு நீக்கப்படும்.')}</p>
    {err && <div className="alert" role="alert">{err}</div>}
    <div className="acts"><button className="btn pri" disabled={busy || why.trim().length < 5}>{L('Save', 'சேமி')}</button><button type="button" className="btn" onClick={() => ctx.closeSheet()}>{L('Cancel', 'ரத்து')}</button></div>
  </form>;
}

// Winding up the sale. Boxes and bags left are weighed and their total kg typed, so the farmer's Patti is made on the whole kg (the kg comes on the Patti's load
// leftover row). closing: kept as Closing stock, still in Load stock to sell the next day (nothing written off); otherwise what is left goes to Wastage (unsold).
// Every line with boxes or bags left needs its kg (a closing stock weighed before is filled in); the note is optional. To wastage, the Super Admin and the
// Vegetable Head (change like the Super Admin) may leave the kg out too.
function WastageSheet({ ctx, list, onDone, closing = false }) {
  const { L } = ctx, [note, setNote] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const kgOptional = !closing && (!!ctx.user.isAdmin || can(ctx, 'vegsuperedit'));
  const [kgOf, setKgOf] = useState(() => Object.fromEntries(list.filter(r => r.closingNowMilli > 0).map(r => [r.loadId + '|' + r.lineId, String(r.closingNowMilli / 1000)])));
  const key = r => r.loadId + '|' + r.lineId, packs = r => (r.leftBoxes || 0) > 0 || (r.leftBags || 0) > 0;
  const packText = r => [r.leftBoxes ? `${r.leftBoxes} ${L('boxes', 'பெட்டி')}` : '', r.leftBags ? `${r.leftBags} ${L('bags', 'பை')}` : ''].filter(Boolean).join(' + ');
  const milli = r => (packs(r) ? toMilli(kgOf[key(r)]) || 0 : 0), whole = r => milli(r) + (closing ? 0 : (r.leftMilli || 0) + (r.leftLooseMilli || 0));
  const missing = kgOptional ? [] : list.filter(r => packs(r) && !(milli(r) > 0)), total = list.reduce((t, r) => t + whole(r), 0);
  const go = async e => {
    e.preventDefault(); setErr('');
    if (missing.length) { const r = missing[0]; setErr(L(`${r.itemName} (${r.no}): enter the total kg of the ${packText(r)} left`, `${r.itemName} (${r.no}): மீதமுள்ள ${packText(r)} மொத்த கிலோ உள்ளிடவும்`)); return; }
    setBusy(true);
    try {
      const lines = list.map(r => ({ loadId: r.loadId, lineId: r.lineId, ...(packs(r) && String(kgOf[key(r)] || '').trim() ? { kg: kgOf[key(r)] } : {}) }));
      if (closing) { const x = await api('/veg/load-stock/closing', 'POST', { lines }); ctx.toast(L(`Closing stock saved for ${x.saved.length} line(s)`, `${x.saved.length} வரிகள் இருப்பாக சேமிக்கப்பட்டது`)); }
      else { const x = await api('/veg/load-stock/wastage', 'POST', { lines, note: note.trim() }); ctx.toast(L(`${x.moved.length} moved to wastage`, `${x.moved.length} வீணுக்கு`)); }
      ctx.closeSheet(); onDone(); }
    catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <form className="fsheet" onSubmit={go} style={{ maxWidth: 820 }}>
      <h2>{closing ? L(`Closing stock · ${list.length === 1 ? list[0].itemName + ' of ' + list[0].no : list.length + ' load lines'}`, `இறுதி இருப்பு · ${list.length}`)
        : list.length === 1 ? L(`${list[0].itemName} of ${list[0].no} to wastage`, `${list[0].itemName} வீணுக்கு`) : L(`${list.length} load lines to wastage`, `${list.length} வரிகள் வீணுக்கு`)}</h2>
      {closing ? <p className="sub">{L('Weigh the boxes and bags left and enter their total kg. Nothing is written off: they stay in Load stock and can be sold tomorrow. The farmer\'s Patti takes this kg for the boxes and bags still unsold (shared out per box or bag if some are sold later). Weigh again any evening to replace it.', 'மீதமுள்ள பெட்டி / பைகளை எடைபோட்டு மொத்த கிலோ உள்ளிடவும். வீணாக எழுதப்படாது: நாளை விற்கலாம். விவசாயி பட்டி இந்த கிலோவை எடுக்கும்.')}</p>
      : <p className="sub">{L('Everything left of these lines (boxes, bags, kg, loose kg) is written off as unsold: it can no longer be sold. Weigh the boxes and bags left and enter their total kg: the farmer\'s Patti is made on the whole kg. A Wastage entry is made for each, which the Vegetable admin can reverse from the Wastage page.', 'மீதமுள்ள அனைத்தும் விற்காதது என வீணாக எழுதப்படும். மீதமுள்ள பெட்டி / பைகளின் மொத்த கிலோவை உள்ளிடவும்: விவசாயி பட்டி முழு கிலோவில் போடப்படும்.')}</p>}
      {kgOptional && <p className="note">{L('You may leave the kg and the note empty: the boxes and bags are then written off without their kg.', 'கிலோ, குறிப்பு இல்லாமலும் வீணுக்கு மாற்றலாம்.')}</p>}
      <div className="scroll"><table className="vbill"><thead><tr><th className="l">{L('Load', 'சரக்கு')}</th><th className="l">{L('Farmer', 'விவசாயி')}</th><th className="l">{L('Vegetable', 'காய்கறி')}</th><th>{L('Left', 'மீதம்')}</th><th>{L('Total kg of the boxes / bags', 'பெட்டி / பை மொத்த கிலோ')}</th><th>{L('Whole kg', 'முழு கிலோ')}</th></tr></thead>
        <tbody>{list.map((r, i) => <tr key={key(r)}>
          <td className="l"><b>{r.no}</b>{r.loadNo ? ' · ' + r.loadNo : ''}</td><td className="l">{r.farmerCode ? <b>{r.farmerCode} · </b> : null}{r.farmer}</td><td className="l">{r.itemName}</td>
          <td className="r">{[packText(r), r.leftMilli ? kg(r.leftMilli) : '', r.leftLooseMilli ? `${kg(r.leftLooseMilli)} ${L('loose', 'உதிரி')}` : ''].filter(Boolean).join(' · ') || '–'}</td>
          <td className="r">{packs(r) ? <input className="num" style={{ width: 100, textAlign: 'right', ...(err && !(milli(r) > 0) ? { outline: '2px solid #b42318' } : {}) }} inputMode="decimal" aria-label={`Kg ${r.no} ${r.itemName}`} placeholder={kgOptional ? L('kg (optional)', 'கிலோ (விருப்பம்)') : L('kg', 'கிலோ')} value={kgOf[key(r)] || ''} autoFocus={i === 0}
            onChange={e => setKgOf(m => ({ ...m, [key(r)]: e.target.value }))} onKeyDown={enterNext} /> : '–'}</td>
          <td className="r num">{whole(r) ? kg(whole(r)) : '–'}</td></tr>)}</tbody></table></div>
      <p className="sub">{closing ? L('Total kg kept as closing stock', 'மொத்த இறுதி இருப்பு கிலோ') : L('Total kg written off', 'மொத்தம் வீண் கிலோ')}: <b className="num">{kg(total)}</b></p>
      {!closing && <label className="field">{L('Note', 'குறிப்பு')}<input value={note} onChange={e => setNote(e.target.value)} maxLength="200" placeholder={L('Optional', 'விருப்பம்')} /></label>}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className={'btn pri' + (closing ? '' : ' fdanger')} disabled={busy || missing.length > 0}>{busy ? L('Saving…', 'சேமிக்கிறது…') : closing ? L('Save closing stock', 'இறுதி இருப்பு சேமி') : L('Move to wastage', 'வீணுக்கு மாற்று')}</button>
        <button type="button" className="btn" onClick={ctx.closeSheet}>{L('Back', 'பின்')}</button></div>
    </form>
  );
}

export function LoadStock({ ctx }) {
  const { L } = ctx, t = ctx.data.today, nav = useNavigate(), [q, setQ] = useState(''), [all, setAll] = useState(false), [picked, setPicked] = useState(() => new Set());
  // Date filter: the loads of these dates only (load invoice date); empty: every load that still has stock (as before).
  const [range, setRange] = useSticky('load-stock-range', { from: '', to: '' }), dated = !!(range.from || range.to);
  const setDay = (k, v) => setRange(r => { const n = { ...r, [k]: v }; if (n.from && !n.to) n.to = n.from > t ? n.from : t; if (n.to && !n.from) n.from = n.to; if (n.from && n.to && n.from > n.to) n[k === 'from' ? 'to' : 'from'] = v; return n; });
  const { data, error, reload } = useLoad(() => api(`/veg/load-stock?q=${encodeURIComponent(q)}${all ? '&all=1' : ''}${dated ? `&from=${range.from}&to=${range.to}` : ''}`), [q, all, range.from, range.to]);
  const n = x => (x ? x : '–'), kgs = m => (m == null ? '–' : kg(m));
  const mayWaste = !!ctx.user.isAdmin || can(ctx, 'vegapprove');
  // Moves what is left of the lines to Wastage (unsold), after the admin confirms; reversed from the Wastage page if needed.
  const toWaste = list => ctx.openSheet(<WastageSheet ctx={ctx} list={list} onDone={() => { setPicked(new Set()); reload(); }} />);
  // Closing stock: the boxes and bags left weighed and kept to sell the next day (anyone who sells from load stock).
  // A line paid to the farmer on a Patti already is still sold from Load stock, but has no closing kg to weigh (its kg is on that Patti).
  const packsLeft = r => !r.paid && ((r.leftBoxes || 0) > 0 || (r.leftBags || 0) > 0);
  const toClosing = list => ctx.openSheet(<WastageSheet ctx={ctx} list={list} closing onDone={reload} />);
  const closingText = r => (r.closingNowMilli > 0 ? <><br /><small className="sub" title={L('Closing stock weighed', 'இறுதி இருப்பு எடை')}>{L('Closing', 'இறுதி')} {kg(r.closingNowMilli)}{r.closingDate ? ' · ' + dateText(r.closingDate) : ''}</small></> : null);
  // Several lines at once: tick the ones to write off (any line with stock left, today's too), then Move selected to wastage.
  const key = r => r.loadId + '|' + r.lineId, wasteable = r => mayWaste && r.hasLeft;
  const pickable = data ? data.rows.filter(wasteable) : [], chosen = pickable.filter(r => picked.has(key(r)));
  const flip = r => setPicked(s => { const n = new Set(s); n.has(key(r)) ? n.delete(key(r)) : n.add(key(r)); return n; });
  const allOn = pickable.length > 0 && chosen.length === pickable.length;
  const age = r => (r.ageDays === 1 ? L("Yesterday's stock", 'நேற்றைய இருப்பு') : L(`${r.ageDays} days old`, `${r.ageDays} நாள் பழையது`));
  // Print / PDF / Excel: the lines as shown (dates, search, sold-out too or not), most recent load first, with the boxes, bags and kg added up.
  const report = () => {
    const rows = [...data.rows].sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.no).localeCompare(String(a.no)));
    const kgN = m => (m ? Math.round(m) / 1000 : ''), sum = k => rows.reduce((t, r) => t + (r[k] || 0), 0);
    const sold = r => [r.soldBoxes ? `${r.soldBoxes} ${L('boxes', 'பெட்டி')}` : '', r.soldBags ? `${r.soldBags} ${L('bags', 'பை')}` : '', r.soldMilli ? kg(r.soldMilli) : '', r.soldLooseMilli ? kg(r.soldLooseMilli) + ' ' + L('loose', 'உதிரி') : ''].filter(Boolean).join(' · ');
    const wasted = r => [r.wastedBoxes ? `${r.wastedBoxes} ${L('boxes', 'பெட்டி')}` : '', r.wastedBags ? `${r.wastedBags} ${L('bags', 'பை')}` : '', r.wastedMilli ? kg(r.wastedMilli) : ''].filter(Boolean).join(' · ');
    return { title: L('Load stock', 'சரக்கு இருப்பு'),
      columns: [{ key: 'load', label: L('Load', 'சரக்கு') }, { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'farmer', label: L('Farmer', 'விவசாயி') }, { key: 'itemName', label: L('Vegetable', 'காய்கறி') },
        { key: 'boxes', label: L('Boxes', 'பெட்டி'), type: 'num' }, { key: 'leftBoxes', label: L('Boxes left', 'மீதி பெட்டி'), type: 'num' }, { key: 'bags', label: L('Bags', 'பை'), type: 'num' }, { key: 'leftBags', label: L('Bags left', 'மீதி பை'), type: 'num' },
        { key: 'kgMilli', label: L('Kg', 'கிலோ'), type: 'num' }, { key: 'leftMilli', label: L('Kg left', 'மீதி கிலோ'), type: 'num' }, { key: 'leftLooseMilli', label: L('Loose kg left', 'உதிரி கிலோ'), type: 'num' },
        { key: 'sold', label: L('Sold', 'விற்றது') }, { key: 'wasted', label: L('Wastage', 'வீண்') }],
      rows: rows.map(r => ({ load: r.no + (r.loadNo ? ' · ' + r.loadNo : ''), date: r.date, farmer: [r.farmerCode, r.farmer].filter(Boolean).join(' · '), itemName: r.itemName + (r.grade ? ' · ' + r.grade : ''),
        boxes: r.boxes || '', leftBoxes: r.boxes ? r.leftBoxes : '', bags: r.bags || '', leftBags: r.bags ? r.leftBags : '', kgMilli: kgN(r.kgMilli), leftMilli: r.kgMilli ? kgN(r.leftMilli) : '', leftLooseMilli: kgN(r.leftLooseMilli), sold: sold(r), wasted: wasted(r) })),
      totals: { boxes: sum('boxes') || '', leftBoxes: sum('leftBoxes') || '', bags: sum('bags') || '', leftBags: sum('leftBags') || '', kgMilli: kgN(sum('kgMilli')), leftMilli: kgN(sum('leftMilli')), leftLooseMilli: kgN(sum('leftLooseMilli')) } };
  };
  const reportSub = () => [dated ? `${dateText(range.from)} – ${dateText(range.to)}` : L('Every load with stock left', 'இருப்புள்ள அனைத்து சரக்கும்'), all ? L('sold-out lines too', 'விற்று முடிந்தவையும்') : '', q.trim() ? `"${q.trim()}"` : ''].filter(Boolean).join(' · ');
  return (
    <>
      <FinHead title={L('Load stock', 'சரக்கு இருப்பு')} sub={L('Each load invoice line is stock: what came, what is sold and what is left, in boxes, bags and kg. The most recent load comes first; older loads still with stock are marked.', 'ஒவ்வொரு சரக்கு வரியும் இருப்பு: வந்தது, விற்றது, மீதி.')}>
        <button className="btn" onClick={() => nav('/veg/load-invoices')}>{L('Load invoices', 'சரக்கு பில்கள்')}</button>
      </FinHead>
      <div className="fbar"><label className="field fwide">{L('Search', 'தேடு')}<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Farmer, vegetable, load no.', 'விவசாயி, காய்கறி, சரக்கு எண்')} /></label>
        <div className="filters" role="group" aria-label="Dates">{[['t', L('Today', 'இன்று'), t, t], ['y', L('Yesterday', 'நேற்று'), addDays(t, -1), addDays(t, -1)], ['w', L('Last 7 days', '7 நாட்கள்'), addDays(t, -6), t]].map(([k, txt, a, b]) => <button key={k} type="button" aria-pressed={range.from === a && range.to === b} onClick={() => setRange({ from: a, to: b })}>{txt}</button>)}
          <button type="button" aria-pressed={!dated} onClick={() => setRange({ from: '', to: '' })}>{L('All with stock', 'இருப்புள்ள அனைத்தும்')}</button></div>
        <label className="field">{L('From', 'முதல்')}<input type="date" value={range.from} max={addDays(t, 1)} onChange={e => setDay('from', e.target.value)} /></label>
        <label className="field">{L('To', 'வரை')}<input type="date" value={range.to} max={addDays(t, 1)} onChange={e => setDay('to', e.target.value)} /></label>
        <label className="row" style={{ gap: 8, alignItems: 'center' }}><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />{L('Show sold-out lines too', 'விற்று முடிந்தவையும்')}</label></div>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <>
        {data.rows.length > 0 && <div className="acts no-print"><ExportBar L={L} make={() => exportTable(report(), reportSub(), { big: true })} /></div>}
        {data.totals.dueLines > 0 && <div className="alert" role="status" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}><b>{L(`${data.totals.dueLines} line(s) are ${data.wastageDays} or more days old and still unsold (in red).`, `${data.totals.dueLines} வரிகள் ${data.wastageDays}+ நாள் பழையவை.`)}</b>
          {mayWaste && <button type="button" className="btn sm pri" onClick={() => toWaste(data.rows.filter(r => r.due))}>{L(`Move all ${data.totals.dueLines} to wastage`, `அனைத்தையும் வீணுக்கு`)}</button>}
          {!mayWaste && <span className="sub">{L('The Vegetable admin moves them to wastage.', 'வெஜிடபிள் அட்மின் வீணுக்கு மாற்றுவார்.')}</span>}</div>}
        {data.totals.oldLines > 0 && <div className="alert" role="status">{L(`${data.totals.oldLines} line(s) of earlier days still have stock (highlighted). Sell them first.`, `${data.totals.oldLines} பழைய வரிகளில் இருப்பு உள்ளது.`)}</div>}
        {data.rows.some(packsLeft) && <div className="row no-print" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap', margin: '8px 0' }}>
          <button type="button" className="btn sm" onClick={() => toClosing(data.rows.filter(packsLeft))}>{L(`Closing stock: weigh the boxes / bags left (${data.rows.filter(packsLeft).length} lines)`, `இறுதி இருப்பு (${data.rows.filter(packsLeft).length})`)}</button>
          <span className="sub">{L('Not sold today? Keep it as closing stock to sell tomorrow, instead of wastage.', 'இன்று விற்கவில்லையா? வீணுக்குப் பதில் இறுதி இருப்பாக வைக்கவும்.')}</span></div>}
        {mayWaste && pickable.length > 0 && <div className="row no-print" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap', margin: '8px 0' }}>
          <label className="row" style={{ gap: 8, alignItems: 'center' }}><input type="checkbox" checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(pickable.map(key)))} />{L(`Select all (${pickable.length})`, `அனைத்தும் (${pickable.length})`)}</label>
          <button type="button" className="btn sm pri" disabled={!chosen.length} onClick={() => toWaste(chosen)}>{chosen.length ? L(`Move ${chosen.length} selected to wastage`, `${chosen.length} தேர்ந்தவற்றை வீணுக்கு`) : L('Tick lines to move to wastage', 'வீணுக்கு மாற்ற வரிகளைத் தேர்ந்தெடுக்கவும்')}</button>
          {chosen.length > 0 && <button type="button" className="btn sm ghost" onClick={() => setPicked(new Set())}>{L('Clear', 'அழி')}</button>}</div>}
        <div className="panel"><DataTable rows={[...data.rows].sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.no).localeCompare(String(a.no))).map(r => ({ ...r, id: r.loadId + r.lineId, _className: r.due ? 'vdue' : r.old && r.hasLeft ? 'vold' : '' }))} pageSize={50}
          empty={L('No load stock left.', 'சரக்கு இருப்பு இல்லை.')} onRow={r => nav('/veg/load-invoices/' + r.loadId)} columns={[
          ...(mayWaste && pickable.length ? [{ key: 'pick', label: '', nosort: true, render: r => (wasteable(r) ? <span onClick={e => e.stopPropagation()}><input type="checkbox" aria-label={L('Select for wastage', 'வீணுக்குத் தேர்ந்தெடு')} checked={picked.has(key(r))} onChange={() => flip(r)} style={{ width: 20, height: 20 }} /></span> : null) }] : []),
          { key: 'date', label: L('Load', 'சரக்கு'), render: r => <>{r.no}{r.loadNo ? ' · ' + r.loadNo : ''}<br /><small className="sub">{dateText(r.date)}</small>{r.old && r.hasLeft && <><br /><span className={'fbadge ' + (r.due ? 'bad' : 'gold')}>{age(r)}</span></>}{r.paid && <><br /><span className="fbadge good" title={L('Paid to the farmer on a Patti: still in stock to sell', 'பட்டியில் செலுத்தப்பட்டது: விற்க இருப்பில் உள்ளது')}>{L('Paid on Patti', 'பட்டியில் செலுத்தியது')}</span></>}</> },
          { key: 'farmer', label: L('Farmer', 'விவசாயி'), render: r => <>{r.farmerCode ? <b>{r.farmerCode}</b> : null}{r.farmerCode ? ' · ' : ''}{r.farmer}</> },
          { key: 'itemName', label: L('Vegetable', 'காய்கறி'), render: r => <>{r.itemName}{r.grade ? <small className="sub"> · {r.grade}</small> : null}</> },
          { key: 'leftBoxes', label: L('Boxes left', 'மீதி பெட்டி'), type: 'num', render: r => (r.boxes ? <><b>{r.leftBoxes}</b><small className="sub"> / {r.boxes}</small>{closingText(r)}</> : '–') },
          { key: 'leftBags', label: L('Bags left', 'மீதி பை'), type: 'num', render: r => (r.bags ? <><b>{r.leftBags}</b><small className="sub"> / {r.bags}</small>{r.boxes ? null : closingText(r)}</> : '–') },
          { key: 'leftLooseMilli', label: L('Loose kg left', 'உதிரி கிலோ'), type: 'num', render: r => (r.looseMilli ? <><b>{kg(r.leftLooseMilli)}</b><small className="sub"> / {kg(r.looseMilli)} · {[r.openedBoxes ? `${r.openedBoxes} ${L('box(es)', 'பெட்டி')}` : '', r.openedBags ? `${r.openedBags} ${L('bag(s)', 'பை')}` : ''].filter(Boolean).join(', ')} {L('opened', 'திறந்தது')}</small></> : '–') },
          { key: 'leftMilli', label: L('Kg left', 'மீதி கிலோ'), type: 'num', render: r => (r.kgMilli ? <><b>{kgs(r.leftMilli)}</b><small className="sub"> / {kg(r.kgMilli)}</small></> : '–') },
          { key: 'soldBoxes', label: L('Sold', 'விற்றது'), nosort: true, render: r => { const sb = r.soldBoxes - (r.wastedBoxes || 0), sg = r.soldBags - (r.wastedBags || 0), sk = r.soldMilli - (r.wastedMilli || 0), sl = (r.soldLooseMilli || 0) - (r.wastedLooseMilli || 0), wasted = [r.wastedBoxes ? `${r.wastedBoxes} ${L('boxes', 'பெட்டி')}` : '', r.wastedBags ? `${r.wastedBags} ${L('bags', 'பை')}` : '', r.wastedMilli ? kg(r.wastedMilli) : '', r.wastedLooseMilli ? kg(r.wastedLooseMilli) + ' ' + L('loose', 'உதிரி') : '', r.wastedPackMilli ? `(${kg(r.wastedPackMilli)})` : ''].filter(Boolean).join(' · ');
            return <>{[sb ? `${sb} ${L('boxes', 'பெட்டி')}` : '', sg ? `${sg} ${L('bags', 'பை')}` : '', sk ? kg(sk) : '', sl ? kg(sl) + ' ' + L('loose', 'உதிரி') : ''].filter(Boolean).join(' · ') || '–'}{wasted && <><br /><small className="neg">{L('Wastage', 'வீண்')}: {wasted}</small></>}{r.viaArrival && <><br /><small className="sub" title={L('These arrivals were entered without picking this load line; their boxes are counted as sold from it.', 'இந்த வரவுகள் சரக்கு வரியைத் தேர்வு செய்யாமல் பதியப்பட்டன.')}>{L('on arrival', 'வரவில்')} {r.viaArrival.nos.join(', ')} ({L('load not picked', 'சரக்கு தேர்வு இல்லை')})</small></>}</>; } },
          { key: 'act', label: '', nosort: true, render: r => <span className="facts" style={{ whiteSpace: 'nowrap' }} onClick={e => e.stopPropagation()}>{r.leftBags > 0 && <button type="button" className="btn sm" onClick={() => ctx.openSheet(<OpenBagSheet ctx={ctx} r={r} onDone={reload} />)}>{L('Open bag', 'பை திற')}</button>}
            {r.leftBoxes > 0 && <button type="button" className="btn sm" onClick={() => ctx.openSheet(<OpenBagSheet ctx={ctx} r={r} onDone={reload} box />)}>{L('Open box', 'பெட்டி திற')}</button>}
            {r.openedBags > 0 && <button type="button" className="btn sm" onClick={() => ctx.openSheet(<EditOpenedSheet ctx={ctx} r={r} onDone={reload} />)}>{L('Edit open bag', 'திறந்த பை திருத்து')}</button>}
            {r.openedBoxes > 0 && <button type="button" className="btn sm" onClick={() => ctx.openSheet(<EditOpenedSheet ctx={ctx} r={r} onDone={reload} box />)}>{L('Edit open box', 'திறந்த பெட்டி திருத்து')}</button>}
            {packsLeft(r) && <button type="button" className="btn sm" onClick={() => toClosing([r])}>{L('Closing stock', 'இறுதி இருப்பு')}</button>}
            {wasteable(r) && <button type="button" className="btn sm ghost" style={{ color: 'var(--bad, #b42318)' }} onClick={() => toWaste([r])}>{L('Wastage', 'வீண்')}</button>}</span> }]} /></div>
        <p className="sub">{L(`Left: ${n(data.totals.leftBoxes)} boxes · ${n(data.totals.leftBags)} bags · ${kgs(data.totals.leftMilli)} · ${kg(data.rows.reduce((t, r) => t + (r.leftLooseMilli || 0), 0))} loose`, `மீதி: ${n(data.totals.leftBoxes)} பெட்டி · ${n(data.totals.leftBags)} பை · ${kgs(data.totals.leftMilli)}`)}</p>
      </>}
    </>
  );
}

// Stock balance: for a day, every load invoice line of that day with what came (boxes, bags, kg), what is sold and what is left over (not sold); below it the earlier
// days' loads that still have stock. Totals for each, and Print / PDF / Excel. Sold and left are as they stand now (a later day's sale of an earlier load counts too).
export function StockBalance({ ctx }) {
  const { L } = ctx, t = ctx.data.today, nav = useNavigate(), [day, setDay] = useSticky('stock-balance-day', t), [q, setQ] = useState('');
  const today = useLoad(() => api(`/veg/load-stock?from=${day}&to=${day}&all=1`), [day]), open = useLoad(() => api('/veg/load-stock'), [day]);
  const match = r => !q.trim() || [r.no, r.loadNo, r.farmer, r.farmerCode, r.itemName].join(' ').toLowerCase().includes(q.trim().toLowerCase());
  const dayRows = today.data ? today.data.rows.filter(match) : [], earlier = open.data ? open.data.rows.filter(r => r.date < day && r.hasLeft).filter(match) : [];
  const n = v => (v ? v : ''), kgs = m => (m ? kg(m) : ''), kgNum = m => (m ? Math.round(m) / 1000 : '');
  const cols = [
    { key: 'load', label: L('Load', 'சரக்கு'), render: r => <>{r.no}{r.loadNo ? ' · ' + r.loadNo : ''}<br /><small className="sub">{dateText(r.date)}</small></> },
    { key: 'farmer', label: L('Farmer', 'விவசாயி'), render: r => <>{r.farmerCode ? <b>{r.farmerCode}</b> : null}{r.farmerCode ? ' · ' : ''}{r.farmer}</> },
    { key: 'itemName', label: L('Vegetable', 'காய்கறி'), render: r => <>{r.itemName}{r.grade ? <small className="sub"> · {r.grade}</small> : null}</> },
    { key: 'boxes', label: L('Boxes came', 'வந்த பெட்டி'), type: 'num', render: r => n(r.boxes) }, { key: 'soldBoxes', label: L('Boxes sold', 'விற்ற பெட்டி'), type: 'num', render: r => n(r.soldBoxes) },
    { key: 'leftBoxes', label: L('Boxes left', 'மீத பெட்டி'), type: 'num', render: r => (r.leftBoxes ? <b className="neg">{r.leftBoxes}</b> : '') },
    { key: 'bags', label: L('Bags came', 'வந்த பை'), type: 'num', render: r => n(r.bags) }, { key: 'soldBags', label: L('Bags sold', 'விற்ற பை'), type: 'num', render: r => n(r.soldBags) },
    { key: 'leftBags', label: L('Bags left', 'மீத பை'), type: 'num', render: r => (r.leftBags ? <b className="neg">{r.leftBags}</b> : '') },
    { key: 'kgMilli', label: L('Kg came', 'வந்த கிலோ'), type: 'num', render: r => kgs(r.kgMilli) }, { key: 'soldMilli', label: L('Kg sold', 'விற்ற கிலோ'), type: 'num', render: r => kgs(r.soldMilli) },
    { key: 'leftMilli', label: L('Kg left', 'மீத கிலோ'), type: 'num', render: r => (r.leftMilli ? <b className="neg">{kg(r.leftMilli)}</b> : '') },
    { key: 'leftLooseMilli', label: L('Loose kg left', 'உதிரி கிலோ மீதம்'), type: 'num', render: r => (r.leftLooseMilli ? <b className="neg">{kg(r.leftLooseMilli)}</b> : '') }];
  const NUMS = ['boxes', 'soldBoxes', 'leftBoxes', 'bags', 'soldBags', 'leftBags', 'kgMilli', 'soldMilli', 'leftMilli', 'leftLooseMilli'], KG = ['kgMilli', 'soldMilli', 'leftMilli', 'leftLooseMilli'];
  const sumOf = rows => Object.fromEntries(NUMS.map(k => [k, rows.reduce((s, r) => s + (r[k] || 0), 0)]));
  const shownTotals = s => Object.fromEntries(NUMS.map(k => [k, KG.includes(k) ? (s[k] ? kg(s[k]) : '') : s[k] || '']));
  const report = (rows, title) => ({ title, columns: [{ key: 'load', label: 'Load' }, { key: 'date', label: 'Date', type: 'date' }, { key: 'farmer', label: 'Farmer' }, { key: 'itemName', label: 'Vegetable' },
    ...cols.slice(3).map(c => ({ key: c.key, label: c.label, type: 'num' }))],
    rows: rows.map(r => ({ load: r.no + (r.loadNo ? ' · ' + r.loadNo : ''), date: r.date, farmer: [r.farmerCode, r.farmer].filter(Boolean).join(' · '), itemName: r.itemName + (r.grade ? ' · ' + r.grade : ''),
      ...Object.fromEntries(NUMS.map(k => [k, KG.includes(k) ? kgNum(r[k]) : r[k] || ''])) })),
    totals: Object.fromEntries(NUMS.map(k => [k, KG.includes(k) ? kgNum(sumOf(rows)[k]) : sumOf(rows)[k] || ''])) });
  const block = (rows, title, empty, sub) => <div className="panel">
    <div className="head"><h2>{title}</h2>{rows.length > 0 && <div className="acts no-print"><ExportBar L={L} make={() => exportTable(report(rows, title), sub, { big: true })} /></div>}</div>
    <DataTable rows={rows.map(r => ({ ...r, id: r.loadId + r.lineId, _className: r.hasLeft && r.date < t ? 'vold' : '' }))} pageSize={100} empty={empty} onRow={r => nav('/veg/load-invoices/' + r.loadId)} columns={cols} totals={rows.length ? shownTotals(sumOf(rows)) : null} /></div>;
  const s = sumOf(dayRows);
  return (
    <>
      <FinHead title={L('Stock balance', 'இருப்பு நிலை')} sub={L('The load invoices of a day: what came (boxes, bags, kg), what is sold and what is left over, not sold; then the earlier days\' loads still in stock.', 'ஒரு நாளின் சரக்கு: வந்தது, விற்றது, மீதம்; முந்தைய நாட்களின் மீதமும்.')}>
        <button className="btn" onClick={() => nav('/veg/load-stock')}>{L('Load stock', 'சரக்கு இருப்பு')}</button>
      </FinHead>
      <div className="fbar no-print">
        <div className="filters" role="group" aria-label="Day">{[['t', L('Today', 'இன்று'), t], ['y', L('Yesterday', 'நேற்று'), addDays(t, -1)]].map(([k, txt, d]) => <button key={k} type="button" aria-pressed={day === d} onClick={() => setDay(d)}>{txt}</button>)}</div>
        <label className="field">{L('Date', 'தேதி')}<input type="date" value={day} max={addDays(t, 1)} onChange={e => setDay(e.target.value || t)} /></label>
        <label className="field fwide">{L('Search', 'தேடு')}<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Farmer, vegetable, load no.', 'விவசாயி, காய்கறி, சரக்கு எண்')} /></label>
      </div>
      <ErrorBox error={today.error || open.error} retry={() => { today.reload(); open.reload(); }} />
      {!today.data ? <Loading /> : <>
        <div className="fstats">
          <div className="fstat"><span>{L('Came', 'வந்தது')}</span><b>{[s.boxes ? `${s.boxes} ${L('boxes', 'பெட்டி')}` : '', s.bags ? `${s.bags} ${L('bags', 'பை')}` : '', s.kgMilli ? kg(s.kgMilli) : ''].filter(Boolean).join(' · ') || '–'}</b></div>
          <div className="fstat"><span>{L('Sold', 'விற்றது')}</span><b>{[s.soldBoxes ? `${s.soldBoxes} ${L('boxes', 'பெட்டி')}` : '', s.soldBags ? `${s.soldBags} ${L('bags', 'பை')}` : '', s.soldMilli ? kg(s.soldMilli) : ''].filter(Boolean).join(' · ') || '–'}</b></div>
          <div className="fstat"><span>{L('Left over (not sold)', 'மீதம் (விற்காதது)')}</span><b className="neg">{[s.leftBoxes ? `${s.leftBoxes} ${L('boxes', 'பெட்டி')}` : '', s.leftBags ? `${s.leftBags} ${L('bags', 'பை')}` : '', s.leftMilli ? kg(s.leftMilli) : '', s.leftLooseMilli ? `${kg(s.leftLooseMilli)} ${L('loose', 'உதிரி')}` : ''].filter(Boolean).join(' · ') || '–'}</b></div>
        </div>
        {block(dayRows, `${L('Loads of', 'சரக்கு')} ${dateText(day)}`, L('No load invoice on this day.', 'இந்த நாளில் சரக்கு பில் இல்லை.'), dateText(day))}
        {open.data && block(earlier, L('Earlier days\' loads still in stock', 'முந்தைய நாட்களின் மீதமுள்ள சரக்கு'), L('Nothing left from earlier days.', 'முந்தைய நாட்களின் மீதம் இல்லை.'), `${L('Before', 'முன்')} ${dateText(day)}`)}
        <p className="note no-print">{L('Sold and left are as they stand now: an earlier load sold later counts as sold. Leftover can be moved to wastage from Load stock.', 'விற்றது, மீதம் இப்போதைய நிலை.')}</p>
      </>}
    </>
  );
}
