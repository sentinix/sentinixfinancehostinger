import React, { useEffect, useState, useRef } from 'react';
import { useSticky } from '../utils/sticky.js';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { useLoad, DataTable, FinHead, Tabs, ErrorBox, Loading, Stat } from '../finance/ui.jsx';
import { inr, dateText } from '../finance/fin.js';
import { kg, dueText, vegPath, toPaise, rupeeField, itemRowsFromTable, itemTemplate, partyRowsFromTable, partyTemplate, openingTraysFromTable, openingTraysTemplate, counterOnly, creditAllowed, doubleBillGroups } from './veg.js';
import { Status, can, PaySheet, kindWord, addParty, collectInvoiceWise, useThumbs, refreshThumbs, AdvanceSheet } from './parts.jsx';
import { makePicture } from './vegImage.js';
import { toTamil, TAMIL_HINT } from './tamil.js';
import BackLink from '../components/BackLink.jsx';

// Vegetables wholesale: the vegetable master, customers / vendors / transport companies and their statements, the day's rate board, settings.

// ---------------- Vegetables

// ---------------- Tamil typing: the English letters typed become Tamil while this is on (the choice is kept on this device).

export function useTamilKeys() {
  const [on, set] = useState(() => { try { return localStorage.getItem('vegTamilKeys') === '1'; } catch (e) { return false; } });
  return [on, v => { set(v); try { localStorage.setItem('vegTamilKeys', v ? '1' : '0'); } catch (e) { /* not kept */ } }];
}

export function TamilSwitch({ L, on, setOn }) {
  return (
    <div className="note" style={{ margin: '4px 0' }}>
      <label className="check"><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} /><span><b>{L('Tamil keyboard', 'தமிழ் விசைப்பலகை')}</b> {L('(type English letters, get Tamil)', '(ஆங்கில எழுத்தில் தட்டச்சு செய்தால் தமிழ் வரும்)')}</span></label>
      {on && <small style={{ display: 'block', opacity: 0.8 }} title={TAMIL_HINT}>{TAMIL_HINT}</small>}
    </div>
  );
}

// A text box that turns English letters into Tamil when `ta` is on. It keeps the letters typed, so Backspace takes back the last letter.
export function TamilInput({ ta, value, onChange, ...rest }) {
  const raw = useRef(value || '');
  if (!ta) raw.current = value || '';
  else if (toTamil(raw.current) !== (value || '')) raw.current = value || '';
  const change = e => {
    const next = e.target.value, prev = value || '';
    if (!ta) return onChange(next);
    if (next.length > prev.length && next.startsWith(prev)) raw.current += next.slice(prev.length);
    else if (next.length < prev.length && prev.startsWith(next)) raw.current = raw.current.slice(0, -1);
    else raw.current = next;
    onChange(toTamil(raw.current));
  };
  return <input {...rest} value={value || ''} onChange={change} />;
}


function ItemSheet({ ctx, item, onDone }) {
  const { L } = ctx, isNew = !item;
  const [f, setF] = useState(() => ({ code: item ? item.code || '' : '', name: item ? item.name : '', variety: item ? item.variety : '', localName: item ? item.localName : '', category: item ? item.category : '', lowStock: item && item.lowStockMilli ? String(item.lowStockMilli / 1000) : '',
    basicBox: item && item.basicBoxPaise ? String(item.basicBoxPaise / 100) : '', basicBag: item && item.basicBagPaise ? String(item.basicBagPaise / 100) : '', basicKg: item && item.basicKgPaise ? String(item.basicKgPaise / 100) : '' }));
  const [err, setErr] = useState(''), set = k => e => setF({ ...f, [k]: e.target.value }), [ta, setTa] = useTamilKeys(), [busy, setBusy] = useState(false);
  // The picture: the one saved (shown when the sheet opens), a new one chosen (sent with Save), or taken off (removed with Save).
  const [pic, setPic] = useState({ shown: '', next: null, gone: false, making: false }), file = useRef(null);
  useEffect(() => { if (item && item.imageAt) api(`/veg/items/${item.id}/image`).then(r => setPic(p => (p.next || p.gone ? p : { ...p, shown: r.image })), () => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = async e => {
    const fl = e.target.files && e.target.files[0]; e.target.value = ''; if (!fl) return;
    setErr(''); setPic(p => ({ ...p, making: true }));
    try { const made = await makePicture(fl); setPic({ shown: made.image, next: made, gone: false, making: false }); } catch (x) { setErr(x.message); setPic(p => ({ ...p, making: false })); }
  };
  const submit = async e => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const saved = await (isNew ? api('/veg/items', 'POST', f) : api('/veg/items/' + item.id, 'PUT', f)), id = isNew ? saved.id : item.id;
      try {
        if (pic.next) await api(`/veg/items/${id}/image`, 'PUT', pic.next);
        else if (pic.gone && item && item.imageAt) await api(`/veg/items/${id}/image`, 'DELETE');
        if (pic.next || pic.gone) refreshThumbs();
      } catch (x) { ctx.toast(L(`Saved, but the picture was not: ${x.message}`, `சேமிக்கப்பட்டது; படம் இல்லை: ${x.message}`)); ctx.closeSheet(); onDone(saved); return; }
      ctx.toast(L('Saved', 'சேமிக்கப்பட்டது')); ctx.closeSheet(); onDone(saved);
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  return (
    <form className="fsheet" onSubmit={submit}>
      <h2>{isNew ? L('Add vegetable', 'காய்கறி சேர்') : L('Edit ', 'திருத்து ') + item.name}</h2>
      <TamilSwitch L={L} on={ta} setOn={setTa} />
      <div className="grid g2">
        <label className="field">{L('Product code', 'பொருள் குறியீடு')}<input value={f.code} onChange={e => setF({ ...f, code: e.target.value.toUpperCase() })} maxLength="20" autoFocus placeholder="VEG-101" /></label>
        <label className="field">{L('Name', 'பெயர்')}<TamilInput ta={ta} value={f.name} onChange={v => setF(x => ({ ...x, name: v }))} required maxLength="60" placeholder="Tomato" /></label>
        <label className="field">{L('Variety', 'வகை')}<TamilInput ta={ta} value={f.variety} onChange={v => setF(x => ({ ...x, variety: v }))} maxLength="60" placeholder="Hybrid" /></label>
        <label className="field">{L('Local name', 'உள்ளூர் பெயர்')}<TamilInput ta={ta} value={f.localName} onChange={v => setF(x => ({ ...x, localName: v }))} maxLength="60" placeholder="தக்காளி" /></label>
      </div>
      <div className="field">{L('Basic price for leftover load stock (Farmer Patti)', 'மீதமுள்ள சரக்கின் அடிப்படை விலை (விவசாயி பட்டி)')}
        <div className="grid g3">{[['basicBox', 'per box', 'பெட்டிக்கு'], ['basicBag', 'per bag', 'பைக்கு'], ['basicKg', 'per kg', 'கிலோவுக்கு']].map(([k, en, ta]) => <label key={k} className="field">{L(`₹ ${en}`, `₹ ${ta}`)}<input inputMode="decimal" value={f[k]} onChange={e => setF(x => ({ ...x, [k]: e.target.value }))} placeholder="0" /></label>)}</div>
        <small className="sub">{L('What the farmer is paid for this vegetable left unsold or written off from his load.', 'விற்காத அல்லது வீணான சரக்குக்கு விவசாயிக்கு செலுத்துவது.')}</small></div>
      <div className="field">{L('Picture (optional)', 'படம் (விருப்பம்)')}
        <div className="vpic">{pic.shown ? <img src={pic.shown} alt={f.name} /> : <div className="vpic-empty">{pic.making ? L('Preparing…', 'தயாராகிறது…') : L('No picture', 'படம் இல்லை')}</div>}
          <span className="acts">
            <input ref={file} type="file" accept="image/*" hidden aria-label={L('Vegetable picture file', 'காய்கறி படக் கோப்பு')} onChange={choose} />
            <button type="button" className="btn" disabled={pic.making} onClick={() => file.current && file.current.click()}>{pic.shown ? L('Change picture', 'படத்தை மாற்று') : L('Upload picture', 'படம் பதிவேற்று')}</button>
            {pic.shown && <button type="button" className="btn ghost" onClick={() => setPic({ shown: '', next: null, gone: true, making: false })}>{L('Remove picture', 'படத்தை நீக்கு')}</button>}
          </span></div>
        <small className="sub">{L('A photo from the phone camera or the computer; it is made small before it is sent. Saved with Save.', 'கைபேசி கேமரா அல்லது கணினியிலிருந்து; சிறிதாக்கி அனுப்பப்படும். சேமி அழுத்தும்போது சேமிக்கப்படும்.')}</small></div>
      <p className="sub">{L('Sale prices are not kept here: every Patti and invoice has its own rate (the basic price is for leftover load stock only).', 'விலை இங்கு இல்லை: ஒவ்வொரு பட்டி, பில்லுக்கும் தனி விலை.')}</p>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy || pic.making}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save', 'சேமி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}
// A vegetable's picture, large.
function PictureSheet({ ctx, item }) {
  const { L } = ctx, [img, setImg] = useState(''), [err, setErr] = useState('');
  useEffect(() => { api(`/veg/items/${item.id}/image`).then(r => setImg(r.image), x => setErr(x.message)); }, [item.id]);
  return (
    <div className="fsheet">
      <h2>{item.name}{item.variety ? ' · ' + item.variety : ''}</h2>
      {err ? <div className="alert" role="alert">{err}</div> : img ? <img className="vpic-big" src={img} alt={item.name} /> : <Loading />}
      <div className="acts"><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Close', 'மூடு')}</button></div>
    </div>
  );
}

// A master list as an Excel file, as shown on the screen (the search and Show inactive apply). cols: [[heading, row => value, kind?]]: true = paise as ₹, 'n' = a number.
async function downloadList(file, cols, rows, today) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const data = [cols.map(([h]) => ({ value: h, fontWeight: 'bold' })), ...rows.map(r => cols.map(([, f, m]) => { const v = f(r); return m === 'n' ? { value: Number(v) || 0, type: Number } : m ? { value: (v || 0) / 100, type: Number, format: '#,##0.00' } : { value: v == null ? '' : String(v) }; }))];
  await writeExcelFile(data, { columns: cols.map(([h]) => ({ width: Math.max(12, h.length + 4) })) }).toFile(`${file}-${today}.xlsx`);
}
const RESULT = { new: ['New', 'புதியது', 'pos'], skip: ['Skipped', 'தவிர்க்கப்பட்டது', 'sub'], error: ['Problem', 'சிக்கல்', 'neg'] };
// An upload from an Excel (.xlsx) sheet: vegetables, customers or farmers. The server checks every row first (nothing is saved); Add saves the new ones.
// One already in the list, or repeated in the file, is skipped; a row with a mistake stops the upload until the sheet is corrected.
// what: { title, note, url, body (extra fields sent), parse (table → { rows } | { error }), template (sheet rows), file (its name), cols: [[key, label]], noun }
function ExcelUploadSheet({ ctx, what, onDone }) {
  const { L } = ctx;
  const [rows, setRows] = useState(null), [file, setFile] = useState(''), [check, setCheck] = useState(null), [done, setDone] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const choose = async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    setRows(null); setCheck(null); setDone(null); setErr(''); setFile(f.name);
    if (!/\.xlsx$/i.test(f.name)) { setErr(L('Choose an Excel .xlsx file. An older .xls file: open it in Excel and save it as .xlsx.', 'Excel .xlsx கோப்பைத் தேர்ந்தெடுங்கள்.')); return; }
    try {
      const { readSheet } = await import('read-excel-file/browser');
      const r = what.parse(await readSheet(f));
      if (r.error) { setErr(r.error); return; }
      setRows(r.rows); setBusy(true);
      setCheck(await api(what.url, 'POST', { ...what.body, rows: r.rows }));
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const run = async () => {
    setBusy(true); setErr('');
    try { const r = await api(what.url, 'POST', { ...what.body, rows, save: true }); setDone(r); setCheck(null); ctx.toast(L(`${r.summary.new} ${what.noun} added`, `${r.summary.new} சேர்க்கப்பட்டன`)); onDone(); }
    catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const template = async () => { const { default: writeExcelFile } = await import('write-excel-file/browser'); await writeExcelFile(what.template, { sheet: 'Sheet1', columns: what.template[0].map(() => ({ width: 20 })) }).toFile(what.file); };
  const shown = done || check, s = check && check.summary;
  return (
    <div className="fsheet">
      <h2>{what.title}</h2>
      <p className="sub">{what.note} {L('Every row is checked before anything is saved: one already in the list, or repeated in the file, is skipped.', 'சேமிக்கும் முன் ஒவ்வொரு வரிசையும் சரிபார்க்கப்படும்.')}</p>
      <div className="acts"><button type="button" className="btn sm" onClick={() => template().catch(x => setErr(x.message))}>{L('Download a blank sheet', 'வெற்று தாளைப் பதிவிறக்கு')}</button></div>
      <label className="field">{L('Excel file', 'Excel கோப்பு')}<input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={choose} /></label>
      {busy && !s && !done && <p className="note">{L('Checking…', 'சரிபார்க்கிறது…')}</p>}
      {s && <p role="status"><b>{file}</b>: {L(`${rows.length} rows · ${s.new} new · ${s.skipped} skipped · ${s.errors} with problems`, `${rows.length} வரிசை · ${s.new} புதியது · ${s.skipped} தவிர்க்கப்பட்டது · ${s.errors} சிக்கல்`)}</p>}
      {s && s.errors > 0 && <p className="neg">{L('Correct the rows marked Problem in the sheet and choose it again. Nothing has been saved.', 'சிக்கல் உள்ள வரிசைகளைத் திருத்தி மீண்டும் தேர்ந்தெடுங்கள். எதுவும் சேமிக்கப்படவில்லை.')}</p>}
      {done && <p className="pos" role="status">{L(`Added ${done.summary.new} ${what.noun}${done.summary.skipped ? `, ${done.summary.skipped} skipped` : ''}.`, `${done.summary.new} சேர்க்கப்பட்டன.`)}</p>}
      {shown && <div className="scroll" style={{ maxHeight: 300, overflowY: 'auto' }}><table style={{ width: '100%', minWidth: 0 }}><thead><tr><th>{L('Row', 'வரிசை')}</th>{what.cols.map(([k, t]) => <th key={k} className="l">{t}</th>)}<th className="l">{L('Result', 'முடிவு')}</th></tr></thead>
        <tbody>{shown.rows.map(r => <tr key={r.row}><td>{r.row}</td>{what.cols.map(([k, , type]) => <td key={k} className="l" style={{ whiteSpace: 'normal' }}>{type === 'money' ? (r[k] ? inr(r[k]) : '') : r[k]}</td>)}
          <td className="l" style={{ whiteSpace: 'normal', minWidth: 120 }}><span className={RESULT[r.status][2]}>{done && r.status === 'new' ? L('Added', 'சேர்க்கப்பட்டது') : L(RESULT[r.status][0], RESULT[r.status][1])}</span>{r.reason ? ' · ' + r.reason : ''}</td></tr>)}</tbody></table></div>}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts">
        {s && <button type="button" className="btn pri" disabled={busy || s.errors > 0 || !s.new} onClick={run}>{busy ? L('Adding…', 'சேர்க்கிறது…') : L(`Add ${s.new} ${what.noun}`, `${s.new} சேர்`)}</button>}
        <button type="button" className="btn" onClick={ctx.closeSheet}>{done ? L('Close', 'மூடு') : L('Cancel', 'ரத்து')}</button>
      </div>
    </div>
  );
}
const itemUpload = L => ({ title: L('Upload vegetables from Excel', 'Excel-இல் இருந்து காய்கறிகள்'), url: '/veg/items/import', body: {}, parse: itemRowsFromTable, template: itemTemplate(), file: 'vegetables-template.xlsx', noun: L('vegetables', 'காய்கறிகள்'),
  note: L('An Excel sheet with the headings Code, Name, Variety, Local name in the first row (only Name is needed).', 'முதல் வரிசையில் Code, Name, Variety, Local name தலைப்புகள் (Name மட்டும் தேவை).'),
  cols: [['code', L('Code', 'குறியீடு')], ['name', L('Name', 'பெயர்')], ['variety', L('Variety', 'வகை')]] });
const partyUpload = (L, kind) => (kind === 'transport'
  ? { title: L('Upload transport companies from Excel', 'Excel-இல் இருந்து போக்குவரத்து நிறுவனங்கள்'), file: 'transport-template.xlsx', noun: L('transport companies', 'நிறுவனங்கள்'),
    note: L('An Excel sheet with the headings Transport no, Name, Phone, Place, Vehicles, Details in the first row (only Name is needed). Vehicles: separated by commas, each with its brand in brackets if you like, e.g. TN 58 AB 1234 (Tata), TN 59 CD 5678 (Eicher).', 'முதல் வரிசையில் Transport no, Name, Phone, Place, Vehicles, Details தலைப்புகள் (Name மட்டும் தேவை).'),
    cols: [['code', L('Transport no.', 'எண்')], ['name', L('Name', 'பெயர்')], ['vehicles', L('Vehicles', 'வண்டிகள்')], ['address', L('Details', 'விவரம்')]] }
  : kind === 'supplier'
  ? { title: L('Upload farmers from Excel', 'Excel-இல் இருந்து விவசாயிகள்'), file: 'farmers-template.xlsx', noun: L('farmers', 'விவசாயிகள்'),
    note: L('An Excel sheet with the headings Code, Name, Area, Phone, Opening balance in the first row (only Name is needed). Opening balance: what we owe the farmer (₹; blank or 0 for none).', 'முதல் வரிசையில் Code, Name, Area, Phone, Opening balance தலைப்புகள் (Name மட்டும் தேவை).'),
    cols: [['code', L('Code', 'குறியீடு')], ['name', L('Name', 'பெயர்')], ['place', L('Area', 'பகுதி')], ['phone', L('Phone', 'தொலைபேசி')], ['openingBalancePaise', L('Opening balance', 'தொடக்க பாக்கி'), 'money']] }
  : { title: L('Upload customers from Excel', 'Excel-இல் இருந்து வாடிக்கையாளர்கள்'), file: 'customers-template.xlsx', noun: L('customers', 'வாடிக்கையாளர்கள்'),
    note: L('An Excel sheet with the headings Shop no, Name, Place, Phone, Address, Opening balance in the first row (only Name is needed). Opening balance: what the customer owes us (₹; blank or 0 for none).', 'முதல் வரிசையில் Shop no, Name, Place, Phone, Address, Opening balance தலைப்புகள் (Name மட்டும் தேவை).'),
    cols: [['code', L('Shop', 'கடை')], ['name', L('Name', 'பெயர்')], ['place', L('Place', 'ஊர்')], ['phone', L('Phone', 'தொலைபேசி')], ['openingBalancePaise', L('Opening balance', 'தொடக்க பாக்கி'), 'money']] });
const traysUploadOf = (L, kind) => ({ title: kind === 'supplier' ? L("Upload farmers' opening trays", 'விவசாயிகளின் தொடக்க தட்டுகள்') : L("Upload customers' opening trays", 'வாடிக்கையாளர்களின் தொடக்க தட்டுகள்'),
  note: L(`An Excel sheet with the headings ${kind === 'supplier' ? 'Code' : 'Shop no'}, Name, Trays. Each row is found by its ${kind === 'supplier' ? 'code' : 'shop number'}, or by the name when it has none. Someone who already has opening trays is skipped, so the same sheet never counts twice.`, 'Code, Name, Trays தலைப்புகள் உள்ள Excel தாள். ஏற்கனவே தொடக்க தட்டுகள் உள்ளவர்கள் தவிர்க்கப்படுவார்கள்.'),
  url: '/veg/trays/opening-import', body: { kind }, parse: openingTraysFromTable, template: openingTraysTemplate(kind), file: `${kind === 'supplier' ? 'farmers' : 'customers'}-opening-trays.xlsx`,
  noun: L('opening tray entries', 'தொடக்க தட்டு பதிவுகள்'), cols: [['code', kind === 'supplier' ? L('Code', 'குறியீடு') : L('Shop', 'கடை')], ['name', L('Name', 'பெயர்')], ['trays', L('Trays', 'தட்டுகள்')]] });
// A transport company's vehicles as text: "TN 58 AB 1234 (Tata), TN 59 CD 5678" (the same form the Excel upload reads).
const vehicleText = p => (p.vehicles || []).map(n => n + ((p.vehicleBrands || {})[n] ? ` (${p.vehicleBrands[n]})` : '')).join(', ');
// The columns of a customers / farmers / transport companies download.
const partyCols = kind => [
  [kind === 'customer' ? 'Shop no' : kind === 'supplier' ? 'Code' : 'Transport no', p => p.shopNo], ['Name', p => p.name], [kind === 'supplier' ? 'Area' : 'Place', p => p.place], ['Phone', p => p.phone],
  ...(kind === 'transport' ? [['Vehicles', vehicleText]] : []), [kind === 'transport' ? 'Details' : 'Address', p => p.address], ...(kind === 'customer' ? [['Delivery details', p => p.delivery]] : []), ...(kind !== 'transport' ? [['Trays', p => p.trays || 0, 'n']] : []),
  [kind === 'customer' ? 'Outstanding (₹)' : 'We owe (₹)', p => p.duePaise, true], ['No.', p => p.partyNo], ['Status', p => (p.active ? 'Active' : 'Inactive')]];
const partyUploadOf = (L, kind) => ({ ...partyUpload(L, kind), url: '/veg/parties/import', body: { kind }, parse: partyRowsFromTable, template: partyTemplate(kind) });

// A chosen picture, shrunk to fit the bill heading (at most 220 px high) and saved as a small JPEG, so it travels with the settings.
const logoOf = file => new Promise((resolve, reject) => {
  if (!file) return resolve('');
  const img = new Image(), url = URL.createObjectURL(file);
  img.onload = () => {
    const k = Math.min(1, 220 / img.height, 320 / img.width), cv = document.createElement('canvas');
    cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
    for (const q of [0.85, 0.7, 0.55, 0.4]) { const d = cv.toDataURL('image/jpeg', q); if (d.length <= 65000) return resolve(d); }
    reject(new Error('The picture is too detailed: use a smaller one'));
  };
  img.onerror = () => reject(new Error('That file is not a picture'));
  img.src = url;
});

export function ItemList({ ctx }) {
  const { L } = ctx;
  const { data, error, reload } = useLoad(() => api('/veg/items?all=1'), []);
  const [q, setQ] = useState(''), [ta, setTa] = useTamilKeys();
  // Every word typed must be in the code, name, variety or local name.
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const items = data ? data.items.filter(i => { const t = [i.code, i.name, i.variety, i.localName].join(' ').toLowerCase(); return words.every(w => t.includes(w)); }) : [];
  const edit = can(ctx, 'veg', 'vegpurchase'), thumbs = useThumbs();
  // Only a vegetable never bought or sold can be deleted; the server says so otherwise (make it inactive instead).
  const remove = i => { if (window.confirm(L(`Delete ${i.name}${i.variety ? ' · ' + i.variety : ''}? This cannot be undone.`, `${i.name} நீக்கவா?`))) api('/veg/items/' + i.id, 'DELETE').then(() => { ctx.toast(L('Deleted', 'நீக்கப்பட்டது')); reload(); }, x => ctx.toast(x.message)); };
  return (
    <>
      <FinHead title={L('Vegetables', 'காய்கறிகள்')} sub={L('Each vegetable and variety once. Rates are entered on each Patti and invoice.', 'ஒவ்வொரு காய்கறியும் வகையும் ஒருமுறை.')}>
        {data && <button className="btn" onClick={() => downloadList('vegetables', [['Code', i => i.code], ['Name', i => i.name], ['Variety', i => i.variety], ['Local name', i => i.localName], ['Status', i => (i.active ? 'Active' : 'Inactive')]], items, ctx.data.today).catch(x => ctx.toast(x.message))}>{L('Download Excel', 'Excel பதிவிறக்கு')}</button>}
        {edit && <button className="btn" onClick={() => ctx.openSheet(<ExcelUploadSheet ctx={ctx} what={itemUpload(L)} onDone={reload} />)}>{L('Upload Excel', 'Excel பதிவேற்று')}</button>}
        {edit && <button className="btn pri" onClick={() => ctx.openSheet(<ItemSheet ctx={ctx} onDone={reload} />)}>+ {L('Add vegetable', 'காய்கறி சேர்')}</button>}
      </FinHead>
      <div className="fbar"><TamilInput ta={ta} className="fsearch" type="search" value={q} onChange={setQ} aria-label={L('Search vegetables', 'காய்கறி தேடு')} placeholder={L('Search by code, name, variety or local name', 'குறியீடு, பெயர், வகை, உள்ளூர் பெயர் மூலம் தேடு')} />
        <span className="sub">{data ? L(`${items.length} of ${data.items.length}`, `${items.length} / ${data.items.length}`) : ''}</span></div>
      <TamilSwitch L={L} on={ta} setOn={setTa} />
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <div className="panel"><DataTable rows={items} onRow={edit ? i => ctx.openSheet(<ItemSheet ctx={ctx} item={i} onDone={reload} />) : undefined} empty={words.length ? L('No vegetable matches.', 'பொருந்தும் காய்கறி இல்லை.') : L('No vegetables yet. Add the ones you buy and sell.', 'இன்னும் காய்கறி இல்லை.')} columns={[
        { key: 'pic', label: L('Picture', 'படம்'), nosort: true, render: i => (thumbs[i.id] ? <button type="button" className="btn ghost sm" style={{ padding: 0 }} title={L('See the picture', 'படத்தைப் பார்')} aria-label={L(`Picture of ${i.name}`, `${i.name} படம்`)}
          onClick={e => { e.stopPropagation(); ctx.openSheet(<PictureSheet ctx={ctx} item={i} />); }}><img className="vthumb" src={thumbs[i.id]} alt="" /></button> : <span className="vthumb none" aria-hidden="true">–</span>) },
        { key: 'code', label: L('Code', 'குறியீடு'), render: i => i.code || '–' }, { key: 'name', label: L('Vegetable', 'காய்கறி') }, { key: 'variety', label: L('Variety', 'வகை') }, { key: 'localName', label: L('Local name', 'உள்ளூர் பெயர்') },
        { key: 'active', label: L('Status', 'நிலை'), render: i => <span className={'fbadge ' + (i.active ? 'good' : 'mute')}>{i.active ? L('Active', 'செயலில்') : L('Inactive', 'செயலற்றது')}</span> },
        ...(edit ? [{ key: 'act', label: '', nosort: true, render: i => <div className="acts" style={{ flexWrap: 'nowrap' }}>
          <button className="btn sm" onClick={e => { e.stopPropagation(); ctx.openSheet(<ItemSheet ctx={ctx} item={i} onDone={reload} />); }}>{L('Edit', 'திருத்து')}</button>
          <button className="btn sm" onClick={e => { e.stopPropagation(); api('/veg/items/' + i.id, 'PUT', { active: !i.active }).then(reload, x => ctx.toast(x.message)); }}>{i.active ? L('Make inactive', 'செயலற்றதாக்கு') : L('Make active', 'செயல்படுத்து')}</button>
          <button className="btn sm ghost" style={{ color: 'var(--bad, #b42318)' }} onClick={e => { e.stopPropagation(); remove(i); }}>{L('Delete', 'நீக்கு')}</button></div> }] : [])]} /></div>}
    </>
  );
}

// ---------------- Customers, vendors, transport companies

// A vehicle the company owns also keeps its model and the dates its papers run out.
const NEW_VEHICLE = { no: '', brand: '', owned: false, model: '', insurance: '', fc: '', pollution: '', tax: '', permit: '' };
const VEHICLE_DATES = [['insurance', 'Insurance expiry', 'காப்பீடு முடிவு'], ['fc', 'FC expiry', 'FC முடிவு'], ['pollution', 'Pollution expiry', 'புகை சான்று முடிவு'], ['tax', 'Tax expiry', 'வரி முடிவு'], ['permit', 'Permit expiry', 'பர்மிட் முடிவு']];

function PartySheet({ ctx, kind, party, onDone }) {
  const { L } = ctx, isNew = !party, k = party ? party.kind : kind, counter = counterOnly(ctx.user.permissions);
  const [f, setF] = useState(() => ({ name: party ? party.name : '', shopNo: party ? party.shopNo : '', phone: party ? party.phone : '', place: party ? party.place : '', address: party ? party.address : '',
    delivery: party ? party.delivery : '', vehicles: party && party.vehicles && party.vehicles.length ? party.vehicles.map(no => ({ ...NEW_VEHICLE, no, brand: (party.vehicleBrands || {})[no] || '', ...((party.vehicleDocs || {})[no] ? { owned: true, ...party.vehicleDocs[no] } : {}) })) : [{ ...NEW_VEHICLE }], openingBalance: party ? rupeeField(party.openingBalancePaise) : '', openingTrays: '',
    creditLimit: party && party.creditLimitPaise ? rupeeField(party.creditLimitPaise) : '', premium: !!(party && party.premium), premiumGracePct: party && party.premiumGracePct ? String(party.premiumGracePct) : '' }));
  const [err, setErr] = useState(''), set = x => e => setF({ ...f, [x]: e.target.value }), upd = (i, patch) => setF(x => ({ ...x, vehicles: x.vehicles.map((y, j) => (j === i ? { ...y, ...patch } : y)) }));
  const submit = async e => {
    e.preventDefault(); setErr('');
    const body = { ...f, vehicles: f.vehicles.map(v => ({ ...v, no: v.no.trim(), brand: v.brand.trim() })).filter(v => v.no) }; if (counter) { delete body.openingBalance; delete body.openingTrays; }
    if (k !== 'customer' || !can(ctx, 'vegapprove')) { delete body.creditLimit; delete body.premium; delete body.premiumGracePct; }   // the credit limit: the Vegetable admin's
    if (!isNew) { delete body.openingTrays; if (String(toPaise(body.openingBalance) || 0) === String(party.openingBalancePaise || 0)) delete body.openingBalance; }
    try { const r = await (isNew ? addParty({ kind: k, ...body }) : api('/veg/parties/' + party.id, 'PUT', body)); ctx.toast(L('Saved', 'சேமிக்கப்பட்டது')); ctx.closeSheet(); onDone(r); } catch (x) { setErr(x.message); }
  };
  return (
    <form className="fsheet" onSubmit={submit}>
      <h2>{isNew ? `+ ${L('Add', 'சேர்')} ${kindWord(L, k)}` : L('Edit ', 'திருத்து ') + party.name}</h2>
      <div className="grid g2">
        <label className="field">{L('Name', 'பெயர்')}<input value={f.name} onChange={set('name')} required maxLength="80" autoFocus /></label>
        {k === 'customer' && <label className="field">{L('Shop number', 'கடை எண்')}<input value={f.shopNo} onChange={set('shopNo')} maxLength="20" placeholder="A-12" /></label>}
        {k === 'supplier' && <label className="field">{L('Farmer code', 'விவசாயி குறியீடு')}<input value={f.shopNo} onChange={e => setF({ ...f, shopNo: e.target.value.toUpperCase() })} maxLength="20" placeholder="F-01" /></label>}
        {k === 'supplier' && <label className="field">{L('Area', 'பகுதி')}<input value={f.place} onChange={set('place')} maxLength="80" placeholder={L('Village / area', 'கிராமம் / பகுதி')} /></label>}
        <label className="field">{L('Phone', 'தொலைபேசி')}<input type="tel" value={f.phone} onChange={set('phone')} maxLength="15" /></label>
        {k !== 'supplier' && <label className="field">{L('Place', 'ஊர்')}<input value={f.place} onChange={set('place')} maxLength="80" /></label>}
        {k === 'transport' && <label className="field">{L('Transport no.', 'போக்குவரத்து எண்')}<input value={f.shopNo} onChange={e => setF({ ...f, shopNo: e.target.value.toUpperCase() })} maxLength="20" placeholder="T-01" /></label>}
        <label className="field">{k === 'transport' ? L('Details (route, contact…)', 'விவரம் (வழி, தொடர்பு…)') : L('Address', 'முகவரி')}<input value={f.address} onChange={set('address')} maxLength="200" /></label>
        {k === 'customer' && <label className="field">{L('Delivery details', 'டெலிவரி விவரம்')}<input value={f.delivery} onChange={set('delivery')} maxLength="200" placeholder={L('Back gate, before 6 am…', 'பின் வாசல், காலை 6க்கு முன்…')} /></label>}
        {!counter && <label className="field">{k === 'customer' ? L('Opening balance (they owe us, ₹)', 'தொடக்க நிலுவை (நமக்கு தர வேண்டியது)') : L('Opening balance (we owe them, ₹)', 'தொடக்க நிலுவை (நாம் தர வேண்டியது)')}
          <input inputMode="decimal" value={f.openingBalance} onChange={set('openingBalance')} disabled={!isNew && !can(ctx, 'vegapprove')} /></label>}
        {k === 'customer' && !counter && <label className="field">{L('Credit limit (₹, empty = no limit)', 'கடன் வரம்பு (₹, காலி = வரம்பு இல்லை)')}
          <input inputMode="decimal" value={f.creditLimit} onChange={set('creditLimit')} disabled={!can(ctx, 'vegapprove')} placeholder={L('No limit', 'வரம்பு இல்லை')} /></label>}
        {k === 'customer' && !counter && <div className="field"><label className="check"><input type="checkbox" checked={f.premium} disabled={!can(ctx, 'vegapprove')} onChange={e => setF({ ...f, premium: e.target.checked })} /><span>{L('Premium customer (an allowance over the limit)', 'முன்னுரிமை வாடிக்கையாளர் (வரம்புக்கு மேல் அனுமதி)')}</span></label>
          {f.premium && <label className="field">{L('Allowance over the limit (%)', 'வரம்புக்கு மேல் அனுமதி (%)')}<input inputMode="decimal" value={f.premiumGracePct} onChange={set('premiumGracePct')} disabled={!can(ctx, 'vegapprove')} placeholder="20" /></label>}
          {toPaise(f.creditLimit) > 0 && <small className="sub">{L(`No credit bills once they owe more than ${inr(creditAllowed({ creditLimitPaise: toPaise(f.creditLimit), premium: f.premium, premiumGracePct: f.premiumGracePct }))}, until they pay down. Cash bills are always allowed; the Vegetable admin can allow one bill over it with a reason.`, `${inr(creditAllowed({ creditLimitPaise: toPaise(f.creditLimit), premium: f.premium, premiumGracePct: f.premiumGracePct }))}க்கு மேல் கடன் பில் இல்லை.`)}</small>}</div>}
        {isNew && !counter && k !== 'transport' && <label className="field">{L('Opening trays with them', 'அவர்களிடம் உள்ள தட்டுகள்')}<input inputMode="numeric" value={f.openingTrays} onChange={set('openingTrays')} /></label>}
      </div>
      {k === 'transport' && <div className="field">{L('Vehicles', 'வண்டிகள்')}
        {f.vehicles.map((v, i) => <div key={i} style={{ marginTop: 10 }}><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input aria-label={`Vehicle ${i + 1}`} style={{ flex: 3 }} value={v.no} maxLength="20" placeholder="TN 58 AB 1234" onChange={e => setF(x => ({ ...x, vehicles: x.vehicles.map((y, j) => (j === i ? { ...y, no: e.target.value.toUpperCase() } : y)) }))} />
          <input aria-label={`Brand ${i + 1}`} style={{ flex: 2 }} value={v.brand} maxLength="40" placeholder={L('Brand (Tata, Eicher…)', 'நிறுவனம் (Tata, Eicher…)')} onChange={e => setF(x => ({ ...x, vehicles: x.vehicles.map((y, j) => (j === i ? { ...y, brand: e.target.value } : y)) }))} />
          <button type="button" className="btn sm ghost" aria-label={`Remove vehicle ${i + 1}`} onClick={() => setF(x => ({ ...x, vehicles: x.vehicles.length > 1 ? x.vehicles.filter((_, j) => j !== i) : [{ ...NEW_VEHICLE }] }))}>✕</button></div>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6 }}><input type="checkbox" checked={!!v.owned} onChange={e => upd(i, { owned: e.target.checked })} />{L('Owned by the company', 'நிறுவனத்திற்குச் சொந்தமான வண்டி')}</label>
          {v.owned && <div className="grid g2" style={{ marginTop: 6 }}>
            <label className="field">{L('Model', 'மாடல்')}<input value={v.model} maxLength="40" placeholder="2023 BS VI" onChange={e => upd(i, { model: e.target.value })} /></label>
            {VEHICLE_DATES.map(([k, en, ta]) => <label key={k} className="field">{L(en, ta)}<input type="date" value={v[k]} onChange={e => upd(i, { [k]: e.target.value })} /></label>)}</div>}</div>)}
        <div className="acts"><button type="button" className="btn sm" onClick={() => setF(x => ({ ...x, vehicles: [...x.vehicles, { ...NEW_VEHICLE }] }))}>+ {L('Add vehicle', 'வண்டி சேர்')}</button></div></div>}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri">{L('Save', 'சேமி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}
// A new vegetable from an entry screen (the Load invoice): onDone(the saved vegetable).
export const addItemSheet = (ctx, onDone) => ctx.openSheet(<ItemSheet ctx={ctx} onDone={onDone} />);
export const addPartySheet = (ctx, kind, onDone) => ctx.openSheet(<PartySheet ctx={ctx} kind={kind} onDone={onDone} />);

// Opening balances of everyone in the list at once (an approver): a box for each, typed straight in (Enter goes down to the next), then one Save with one reason.
// Only the changed ones are saved; each change is in the activity log.
// Credit limits of all the customers shown, in one go (the Vegetable admin): each customer's limit, Premium and allowance typed straight into the table,
// or one limit put in for every customer shown; only the changed ones are saved, with one reason.
function CreditLimitsEdit({ ctx, rows, onDone }) {
  const { L } = ctx, [vals, setVals] = useState({}), [reason, setReason] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [all, setAll] = useState(''), [onlyEmpty, setOnlyEmpty] = useState(true);
  const was = p => ({ creditLimit: p.creditLimitPaise ? rupeeField(p.creditLimitPaise) : '', premium: !!p.premium, premiumGracePct: p.premium && p.premiumGracePct ? String(p.premiumGracePct) : '' });
  const now = p => ({ ...was(p), ...(vals[p.id] || {}) }), set = (p, k, v) => setVals(x => ({ ...x, [p.id]: { ...now(p), ...(x[p.id] || {}), [k]: v } }));
  const limitOf = v => { const t = String(v.creditLimit ?? '').trim(); return t === '' ? 0 : toPaise(t); };
  const pctOf = v => { const t = String(v.premiumGracePct ?? '').trim(), n = t === '' ? 0 : Number(t); return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null; };
  const bad = rows.filter(p => vals[p.id] && (limitOf(now(p)) == null || pctOf(now(p)) == null));
  const changed = rows.filter(p => { if (!vals[p.id] || bad.includes(p)) return false; const v = now(p); return limitOf(v) !== (p.creditLimitPaise || 0) || v.premium !== !!p.premium || (v.premium ? pctOf(v) : 0) !== (p.premium ? p.premiumGracePct || 0 : 0); });
  const fill = () => { if (toPaise(all) == null && String(all).trim() !== '') { setErr(L('Type the limit like 5000', '5000 போல் உள்ளிடவும்')); return; } setErr('');
    setVals(x => { const n = { ...x }; for (const p of rows) if (!onlyEmpty || !limitOf(now(p))) n[p.id] = { ...now(p), creditLimit: String(all).trim() }; return n; }); };
  const save = async e => {
    e.preventDefault(); setErr('');
    if (!changed.length) { setErr(L('Nothing was changed', 'எதுவும் மாற்றப்படவில்லை')); return; }
    setBusy(true);
    try { const r = await api('/veg/parties/credit-limits', 'POST', { reason, rows: changed.map(p => { const v = now(p); return { id: p.id, creditLimit: String(limitOf(v) / 100), premium: !!v.premium, premiumGracePct: v.premium ? String(pctOf(v)) : '0' }; }) });
      ctx.toast(L(`${r.changed} credit limit(s) saved`, `${r.changed} கடன் வரம்பு சேமிக்கப்பட்டது`)); onDone(true); }
    catch (x) { setErr(x.message); setBusy(false); }
  };
  const down = e => { if (e.key === 'Enter' && e.target.dataset.cl) { e.preventDefault(); const list = [...document.querySelectorAll('input[data-cl]')], i = list.indexOf(e.target); if (list[i + 1]) { list[i + 1].focus(); list[i + 1].select(); } } };
  return (
    <form className="panel" onSubmit={save} onKeyDown={down}>
      <h2>{L('Edit credit limits', 'கடன் வரம்பு திருத்து')}</h2>
      <p className="sub">{L('Type each customer\'s credit limit straight into the table (Enter goes to the next; empty = no limit). Tick Premium and give the % they may go over it. Then Save all with the reason: only the changed ones are saved.', 'ஒவ்வொரு வாடிக்கையாளரின் கடன் வரம்பை உள்ளிடவும் (காலி = வரம்பு இல்லை), பின் காரணத்துடன் சேமிக்கவும்.')}</p>
      <div className="fbar"><label className="field">{L('One limit for every customer shown (₹)', 'அனைவருக்கும் ஒரே வரம்பு (₹)')}<input inputMode="decimal" value={all} onChange={e => setAll(e.target.value)} placeholder="5000" style={{ width: 140 }} /></label>
        <label className="check"><input type="checkbox" checked={onlyEmpty} onChange={e => setOnlyEmpty(e.target.checked)} /><span>{L('Only those with no limit yet', 'வரம்பு இல்லாதவர்களுக்கு மட்டும்')}</span></label>
        <button type="button" className="btn" onClick={fill}>{L('Put it in', 'நிரப்பு')}</button></div>
      <div className="scroll" style={{ maxHeight: '60vh' }}><table><thead><tr><th>{L('Shop', 'கடை')}</th><th>{L('Name', 'பெயர்')}</th><th className="r">{L('Outstanding now', 'இப்போதைய நிலுவை')}</th><th className="r">{L('Credit limit ₹', 'கடன் வரம்பு ₹')}</th>
        <th>{L('Premium', 'முன்னுரிமை')}</th><th className="r">{L('Allowance %', 'அனுமதி %')}</th><th className="r">{L('May owe up to', 'அதிகபட்ச நிலுவை')}</th></tr></thead>
        <tbody>{rows.map(p => { const v = now(p), ch = changed.includes(p), lim = limitOf(v), cap = lim ? creditAllowed({ creditLimitPaise: lim, premium: v.premium, premiumGracePct: pctOf(v) || 0 }) : Infinity; return <tr key={p.id} style={ch ? { background: 'var(--sunk)' } : undefined}>
          <td>{p.shopNo || '–'}</td><td>{p.name}{!p.active && <small className="sub"> · {L('inactive', 'செயலற்ற')}</small>}</td>
          <td className="r num">{inr(p.duePaise || 0)}</td>
          <td className="r"><input data-cl="1" style={{ width: 120, textAlign: 'right' }} inputMode="decimal" aria-label={`Credit limit ${p.name}`} value={v.creditLimit} placeholder={L('No limit', 'இல்லை')} onFocus={e => e.target.select()} onChange={e => set(p, 'creditLimit', e.target.value)} />
            {ch && <small className="sub"><br />{L('was', 'முன்பு')} {p.creditLimitPaise ? inr(p.creditLimitPaise) : L('no limit', 'இல்லை')}{p.premium ? ` +${p.premiumGracePct || 0}%` : ''}</small>}</td>
          <td><input type="checkbox" aria-label={`Premium ${p.name}`} checked={v.premium} onChange={e => set(p, 'premium', e.target.checked)} /></td>
          <td className="r"><input style={{ width: 70, textAlign: 'right' }} inputMode="decimal" aria-label={`Allowance ${p.name}`} value={v.premium ? v.premiumGracePct : ''} disabled={!v.premium} placeholder={v.premium ? '0' : '–'} onChange={e => set(p, 'premiumGracePct', e.target.value)} /></td>
          <td className="r num">{cap === Infinity ? '–' : <>{inr(cap)}{(p.duePaise || 0) > cap && <><br /><span className="fbadge bad">{L('Over limit', 'வரம்பு மீறல்')}</span></>}</>}</td></tr>; })}</tbody></table></div>
      <label className="field">{L('Reason', 'காரணம்')}<input value={reason} onChange={e => setReason(e.target.value)} required minLength="5" maxLength="200" placeholder={L('e.g. Limits agreed this month', 'எ.கா. இந்த மாத வரம்புகள்')} /></label>
      {bad.length > 0 && <p className="neg">{L(`Check the limit or % of ${bad.map(p => p.name).join(', ')} (% from 0 to 100)`, `சரிபார்க்கவும்: ${bad.map(p => p.name).join(', ')}`)}</p>}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri big" disabled={busy || !changed.length || bad.length > 0 || reason.trim().length < 5}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L(`Save all (${changed.length} changed)`, `அனைத்தையும் சேமி (${changed.length})`)}</button>
        <button type="button" className="btn" onClick={() => onDone(false)}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

function OpeningBalancesEdit({ ctx, kind, rows, onDone }) {
  const { L } = ctx, [vals, setVals] = useState({}), [reason, setReason] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  // "" → 0; "1,500" → 150000; "-200" → −20000 (we owe them); anything else → null.
  const signed = v => { const t = String(v ?? '').trim(); if (!t) return 0; const neg = t.startsWith('-'), x = toPaise(neg ? t.slice(1) : t); return x == null ? null : neg ? -x : x; };
  const was = p => ((p.openingBalancePaise || 0) < 0 ? '-' + rupeeField(-p.openingBalancePaise) : rupeeField(p.openingBalancePaise || 0) || '0'), now = p => (vals[p.id] !== undefined ? vals[p.id] : was(p));
  const bad = rows.filter(p => vals[p.id] !== undefined && signed(vals[p.id]) == null);
  const changed = rows.filter(p => vals[p.id] !== undefined && signed(vals[p.id]) != null && signed(vals[p.id]) !== (p.openingBalancePaise || 0));
  const save = async e => {
    e.preventDefault(); setErr('');
    if (!changed.length) { setErr(L('Nothing was changed', 'எதுவும் மாற்றப்படவில்லை')); return; }
    setBusy(true);
    try { const r = await api('/veg/parties/opening-balances', 'POST', { kind, reason, rows: changed.map(p => ({ id: p.id, openingBalance: String(signed(vals[p.id]) / 100) })) }); ctx.toast(L(`${r.changed} opening balance(s) saved`, `${r.changed} தொடக்க பாக்கி சேமிக்கப்பட்டது`)); onDone(true); }
    catch (x) { setErr(x.message); setBusy(false); }
  };
  const down = e => { if (e.key === 'Enter' && e.target.dataset.ob) { e.preventDefault(); const all = [...document.querySelectorAll('input[data-ob]')], i = all.indexOf(e.target); if (all[i + 1]) { all[i + 1].focus(); all[i + 1].select(); } } };
  return (
    <form className="panel" onSubmit={save} onKeyDown={down}>
      <h2>{L('Edit opening balances', 'தொடக்க பாக்கி திருத்து')}</h2>
      <p className="sub">{L('Type the opening balance straight into each box (Enter goes to the next), then Save all with the reason. Only the changed ones are saved. A minus amount means we owe them.', 'ஒவ்வொரு பெட்டியிலும் தொடக்க பாக்கியை உள்ளிடவும் (Enter அடுத்தது), பின் காரணத்துடன் சேமிக்கவும்.')}</p>
      <div className="scroll" style={{ maxHeight: '60vh' }}><table><thead><tr><th>{kind === 'customer' ? L('Shop', 'கடை') : L('Code', 'குறியீடு')}</th><th>{L('Name', 'பெயர்')}</th><th className="r">{L('Opening balance ₹', 'தொடக்க பாக்கி ₹')}</th><th className="r">{kind === 'customer' ? L('Outstanding now', 'இப்போதைய நிலுவை') : L('We owe now', 'தர வேண்டியது')}</th></tr></thead>
        <tbody>{rows.map(p => { const ch = changed.includes(p); return <tr key={p.id} style={ch ? { background: 'var(--sunk)' } : undefined}>
          <td>{p.shopNo || '–'}</td><td>{p.name}{!p.active && <small className="sub"> · {L('inactive', 'செயலற்ற')}</small>}</td>
          <td className="r"><input data-ob="1" style={{ width: 130, textAlign: 'right' }} inputMode="decimal" aria-label={`Opening balance ${p.name}`} value={now(p)} onFocus={e => e.target.select()} onChange={e => setVals(v => ({ ...v, [p.id]: e.target.value }))} />
            {ch && <small className="sub"><br />{L('was', 'முன்பு')} {inr(p.openingBalancePaise || 0)}</small>}</td>
          <td className="r num">{inr(p.duePaise || 0)}</td></tr>; })}</tbody></table></div>
      <label className="field">{L('Reason', 'காரணம்')}<input value={reason} onChange={e => setReason(e.target.value)} required minLength="5" maxLength="200" placeholder={L('e.g. Balances from the old book', 'எ.கா. பழைய புத்தக பாக்கி')} /></label>
      {bad.length > 0 && <p className="neg">{L(`Check the amount of ${bad.map(p => p.name).join(', ')}`, `சரிபார்க்கவும்: ${bad.map(p => p.name).join(', ')}`)}</p>}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri big" disabled={busy || !changed.length || bad.length > 0 || reason.trim().length < 5}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L(`Save all (${changed.length} changed)`, `அனைத்தையும் சேமி (${changed.length})`)}</button>
        <button type="button" className="btn" onClick={() => onDone(false)}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

export function PartyList({ ctx, kinds }) {
  const { L } = ctx, nav = useNavigate();
  const [kind, setKind] = useState(kinds[0]), [q, setQ] = useState(''), [all, setAll] = useState(false), [obEdit, setObEdit] = useState(false), [clEdit, setClEdit] = useState(false);
  const { data, error, reload } = useLoad(() => api(`/veg/parties?kind=${kind}${all ? '&all=1' : ''}`), [kind, all]);
  const needle = q.trim().toLowerCase();
  const rows = data ? data.parties.filter(p => !needle || (p.name + ' ' + p.partyNo + ' ' + p.shopNo + ' ' + p.place + ' ' + p.phone + ' ' + (p.address || '') + ' ' + vehicleText(p)).toLowerCase().includes(needle)) : [];
  const mayAdd = can(ctx, 'veg', kind === 'customer' ? 'vegsell' : 'vegpurchase');
  const total = rows.reduce((s, p) => s + Math.max(0, p.duePaise), 0);
  // Delete works only for someone with no history; the server says so otherwise (make them inactive instead).
  const remove = p => { if (window.confirm(L(`Delete ${p.name}? This cannot be undone.`, `${p.name} நீக்கவா?`))) api('/veg/parties/' + p.id, 'DELETE').then(() => { ctx.toast(L('Deleted', 'நீக்கப்பட்டது')); reload(); }, x => ctx.toast(x.message)); };
  const toggle = p => api('/veg/parties/' + p.id, 'PUT', { active: !p.active }).then(reload, x => ctx.toast(x.message));
  return (
    <>
      <FinHead title={kinds.includes('customer') ? L('Customers & shops', 'வாடிக்கையாளர்கள் & கடைகள்') : kinds.includes('supplier') ? L('Farmers', 'விவசாயிகள்') : L('Transport companies', 'போக்குவரத்து நிறுவனங்கள்')}
        sub={kind === 'customer' ? L(`They owe ${inr(total)} in all`, `மொத்த நிலுவை ${inr(total)}`) : L(`We owe ${inr(total)} in all`, `நாம் தர வேண்டியது ${inr(total)}`)}>
        {kind === 'customer' && can(ctx, 'vegapprove') && !clEdit && <button className="btn" onClick={() => { setClEdit(true); setObEdit(false); }}>{L('Edit credit limits', 'கடன் வரம்பு திருத்து')}</button>}
        {can(ctx, 'vegapprove') && !obEdit && <button className="btn" onClick={() => { setObEdit(true); setClEdit(false); }}>{L('Edit opening balances', 'தொடக்க பாக்கி திருத்து')}</button>}
        {kind !== 'transport' && can(ctx, 'vegapprove') && <button className="btn" onClick={() => ctx.openSheet(<ExcelUploadSheet ctx={ctx} what={traysUploadOf(L, kind)} onDone={reload} />)}>{L('Upload opening trays', 'தொடக்க தட்டுகள் பதிவேற்று')}</button>}
        {data && <button className="btn" onClick={() => downloadList(kind === 'supplier' ? 'farmers' : kind === 'transport' ? 'transport-companies' : 'customers', partyCols(kind), rows, ctx.data.today).catch(x => ctx.toast(x.message))}>{L('Download Excel', 'Excel பதிவிறக்கு')}</button>}
        {mayAdd && <button className="btn" onClick={() => ctx.openSheet(<ExcelUploadSheet ctx={ctx} what={partyUploadOf(L, kind)} onDone={reload} />)}>{L('Upload Excel', 'Excel பதிவேற்று')}</button>}
        {mayAdd && <button className="btn pri" onClick={() => ctx.openSheet(<PartySheet ctx={ctx} kind={kind} onDone={reload} />)}>+ {L('Add', 'சேர்')} {kindWord(L, kind)}</button>}
      </FinHead>
      {kinds.length > 1 && <Tabs label="Kind" value={kind} onChange={k => { setKind(k); setObEdit(false); setClEdit(false); }} tabs={kinds.map(k => [k, kindWord(L, k)])} />}
      <div className="fbar"><input className="fsearch" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={kind === 'supplier' ? L('Search name, code, area or phone', 'பெயர், குறியீடு, பகுதி, தொலைபேசி') : kind === 'transport' ? L('Search transport no., name, place or phone', 'எண், பெயர், ஊர், தொலைபேசி') : L('Search name, shop no., place or phone', 'பெயர், கடை எண், ஊர், தொலைபேசி')} aria-label="Search" />
        <label className="check"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /><span>{L('Show inactive', 'செயலற்றவர்களையும் காட்டு')}</span></label></div>
      <ErrorBox error={error} retry={reload} />
      {data && obEdit && <OpeningBalancesEdit ctx={ctx} kind={kind} rows={rows} onDone={saved => { setObEdit(false); if (saved) reload(); }} />}
      {data && clEdit && kind === 'customer' && <CreditLimitsEdit ctx={ctx} rows={rows} onDone={saved => { setClEdit(false); if (saved) reload(); }} />}
      {!data ? <Loading /> : obEdit || clEdit ? null : <div className="panel"><DataTable rows={rows} onRow={p => nav(vegPath.party(p.id))} empty={L('Nobody here yet.', 'இன்னும் யாரும் இல்லை.')} columns={[
        ...(kind === 'customer' ? [{ key: 'shopNo', label: L('Shop', 'கடை') }] : [{ key: 'shopNo', label: kind === 'supplier' ? L('Code', 'குறியீடு') : L('Transport no.', 'போக்குவரத்து எண்'), render: p => p.shopNo || '–' }]),
        { key: 'name', label: L('Name', 'பெயர்'), render: p => <>{p.name}{!p.active && <span className="fbadge mute" style={{ marginLeft: 6 }}>{L('Inactive', 'செயலற்றவர்')}</span>}</> },
        { key: 'place', label: kind === 'supplier' ? L('Area', 'பகுதி') : L('Place', 'ஊர்') }, { key: 'phone', label: L('Phone', 'தொலைபேசி') },
        ...(kind !== 'transport' ? [{ key: 'trays', label: L('Trays', 'தட்டுகள்'), type: 'num' }] : [{ key: 'vehicles', label: L('Vehicles', 'வண்டிகள்'), nosort: true, render: p => vehicleText(p) || '–' }, { key: 'address', label: L('Details', 'விவரம்'), render: p => p.address || '–' }]),
        { key: 'duePaise', label: kind === 'customer' ? L('Outstanding', 'நிலுவை') : L('We owe', 'தர வேண்டியது'), type: 'money', render: p => <span className={p.duePaise > 0 && kind === 'customer' ? 'neg' : ''}>{inr(p.duePaise)}</span> },
        ...(kind === 'customer' ? [{ key: 'creditLimitPaise', label: L('Credit limit', 'கடன் வரம்பு'), type: 'money', render: p => (p.creditLimitPaise > 0 ? <>{inr(p.creditLimitPaise)}{p.premium && <span className="fbadge gold" style={{ marginLeft: 4 }}>{L('Premium', 'முன்னுரிமை')} +{p.premiumGracePct || 0}%</span>}
          {p.duePaise > creditAllowed(p) ? <span className="fbadge bad" style={{ marginLeft: 4 }}>{L('Over limit', 'வரம்பு மீறல்')}</span> : <small className="sub"> · {L('left', 'மீதி')} {inr(creditAllowed(p) - Math.max(0, p.duePaise))}</small>}</> : '–') }] : []),
        ...(mayAdd ? [{ key: 'act', label: '', nosort: true, render: p => <div className="acts" style={{ flexWrap: 'nowrap' }}>
          {kind === 'supplier' && p.active && can(ctx, 'vegapprove') && <button className="btn sm pri" onClick={e => { e.stopPropagation(); ctx.openSheet(<AdvanceSheet ctx={ctx} farmer={p} onDone={reload} />); }}>{L('Advance', 'முன்பணம்')}</button>}
          <button className="btn sm" onClick={e => { e.stopPropagation(); ctx.openSheet(<PartySheet ctx={ctx} party={p} onDone={reload} />); }}>{L('Edit', 'திருத்து')}</button>
          <button className="btn sm" onClick={e => { e.stopPropagation(); toggle(p); }}>{p.active ? L('Make inactive', 'செயலற்றதாக்கு') : L('Make active', 'செயல்படுத்து')}</button>
          <button className="btn sm ghost" style={{ color: 'var(--bad, #b42318)' }} onClick={e => { e.stopPropagation(); remove(p); }}>{L('Delete', 'நீக்கு')}</button></div> }] : [])]} /></div>}
    </>
  );
}

// Opening trays with a customer or farmer (an approver): the trays they already had when the business started using the system. Entered as a tray
// movement ("Opening balance with a party"), so it stays in their tray history; a wrong count is corrected by another movement, never edited.
function OpeningTraysSheet({ ctx, party, onDone }) {
  const { L } = ctx;
  const [f, setF] = useState({ qty: '', date: ctx.data.today, note: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const save = async e => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await api('/veg/trays', 'POST', { type: 'party_opening', partyId: party.id, qty: f.qty, date: f.date, note: f.note || 'Opening trays' }); ctx.toast(L('Opening trays saved', 'தொடக்க தட்டுகள் சேமிக்கப்பட்டது')); ctx.closeSheet(); onDone(); }
    catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <form className="fsheet" onSubmit={save}>
      <h2>{L('Opening trays · ', 'தொடக்க தட்டுகள் · ')}{party.name}</h2>
      <p className="sub">{L(`Trays ${party.name} already had before you started using this system. Now with them: ${party.trays || 0}.`, `இந்த அமைப்புக்கு முன்பே ${party.name} இடம் இருந்த தட்டுகள். இப்போது: ${party.trays || 0}.`)}</p>
      <div className="grid g2">
        <label className="field">{L('Trays', 'தட்டுகள்')}<input className="big" inputMode="numeric" value={f.qty} onChange={e => setF({ ...f, qty: e.target.value })} required autoFocus /></label>
        <label className="field">{L('Date', 'தேதி')}<input type="date" value={f.date} max={ctx.data.today} onChange={e => setF({ ...f, date: e.target.value })} /></label>
      </div>
      <label className="field">{L('Note', 'குறிப்பு')}<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} maxLength="200" placeholder={L('Opening trays', 'தொடக்க தட்டுகள்')} /></label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy}>{L('Save', 'சேமி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

export function PartyDetail({ ctx }) {
  const { L } = ctx, { id } = useParams(), nav = useNavigate();
  const { data, error, reload } = useLoad(() => api('/veg/parties/' + id), [id]);
  const [tab, setTab] = useState('ledger'), [vehicle, setVehicle] = useState(null), [showDel, setShowDel] = useState(false);   // deleted bills and reversed entries are hidden unless asked for
  if (!data) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  const p = data.party, cust = p.kind === 'customer';
  const mayPay = cust ? can(ctx, 'veg', 'vegsell', 'vegcollect', 'vegdesk') : can(ctx, 'veg', 'vegpurchase');
  const invoices = data.invoices || [];   // only a customer's page has invoices (a farmer's or transport company's has none)
  const delLedger = data.ledger.filter(r => !r.live).length, liveInvoices = invoices.filter(i => i.status === 'posted'), delInvoices = invoices.length - liveInvoices.length;
  // Double bills: two or more bills of this customer on one date, to be merged into one bill (an approver merges them here).
  const dupGroups = cust ? doubleBillGroups(liveInvoices.map(i => ({ ...i, customerId: p.id, customer: p.name, shopNo: p.shopNo }))) : [], dupIds = new Set(dupGroups.flatMap(g => g.ids));
  const mergeDay = async g => {
    if (!window.confirm(L(`Merge ${g.nos.join(', ')} of ${dateText(g.date)} into one bill?`, `${g.nos.length} பில்களை ஒரே பில்லாக இணைக்கவா?`))) return;
    try { const m = await api('/veg/invoices/merge', 'POST', { ids: g.ids }); ctx.toast(L(`Merged into ${m.invoiceNo} · ${inr(m.totalPaise)}`, `${m.invoiceNo} ஆக இணைக்கப்பட்டது`)); reload(); }
    catch (x) { ctx.toast(x.message); }
  };
  const tabs = [['ledger', L('Statement', 'கணக்கு')], ...(cust ? [['invoices', L('Invoices', 'பில்கள்'), liveInvoices.length], ['buys', L('Purchases', 'வாங்கியவை')], ['deliveries', L('Deliveries', 'டெலிவரி'), data.deliveries.length], ['returns', L('Returns', 'திரும்பியவை'), data.returns.length]] : []),
    ...(p.kind !== 'transport' ? [['trays', L('Trays', 'தட்டுகள்'), p.trays]] : [['vehicles', L('Vehicles', 'வண்டிகள்'), data.vehicles.length], ['trips', L('Trips', 'பயணங்கள்'), data.trips.length]])];
  return (
    <>
      <BackLink backLabel={L('‹ Back', '‹ பின்செல்')} className="fback" to={cust ? '/veg/customers' : p.kind === 'supplier' ? '/veg/farmers' : '/veg/vendors'}>‹ {cust ? L('Customers', 'வாடிக்கையாளர்கள்') : p.kind === 'supplier' ? L('Farmers', 'விவசாயிகள்') : L('Transport companies', 'போக்குவரத்து நிறுவனங்கள்')}</BackLink>
      <FinHead title={(p.shopNo ? p.shopNo + ' · ' : '') + p.name} sub={[kindWord(L, p.kind), p.partyNo, p.place, p.phone, p.address, p.delivery].filter(Boolean).join(' · ')}>
        {mayPay && p.duePaise > 0 && <button className="btn pri" onClick={() => ctx.openSheet(<PaySheet ctx={ctx} party={p} kind={cust ? 'in' : 'out'} max={p.duePaise} onDone={reload} />)}>{cust ? L('Receive money', 'வரவு வை') : L('Pay', 'செலுத்து')}</button>}
        {cust && mayPay && p.duePaise > 0 && <button className="btn pri" onClick={() => collectInvoiceWise(ctx, p, reload)}>{L('Receive invoice-wise', 'பில் வாரியாக வரவு')}</button>}
        {cust && can(ctx, 'veg', 'vegsell') && p.active && <button className="btn" onClick={() => nav(`/veg/invoices/new?customer=${p.id}`)}>{L('New invoice', 'புதிய பில்')}</button>}
        {cust && can(ctx, 'veg', 'vegsell') && p.active && <button className="btn" onClick={() => nav(`/veg/distribution/new?customer=${p.id}`)}>{L('New delivery', 'புதிய டெலிவரி')}</button>}
        {p.kind === 'supplier' && p.active && can(ctx, 'vegapprove') && <button className="btn pri" onClick={() => ctx.openSheet(<AdvanceSheet ctx={ctx} farmer={p} onDone={reload} />)}>{L('Give advance', 'முன்பணம் கொடு')}</button>}
        {p.kind !== 'transport' && can(ctx, 'vegapprove') && <button className="btn" onClick={() => ctx.openSheet(<OpeningTraysSheet ctx={ctx} party={p} onDone={reload} />)}>{L('Opening trays', 'தொடக்க தட்டுகள்')}</button>}
        {can(ctx, 'veg', cust ? 'vegsell' : 'vegpurchase') && <button className="btn" onClick={() => ctx.openSheet(<PartySheet ctx={ctx} party={p} onDone={reload} />)}>{L('Edit', 'திருத்து')}</button>}
        {can(ctx, 'veg', cust ? 'vegsell' : 'vegpurchase') && <button className="btn ghost" onClick={() => api('/veg/parties/' + p.id, 'PUT', { active: !p.active }).then(reload, x => ctx.toast(x.message))}>{p.active ? L('Make inactive', 'செயலற்றதாக்கு') : L('Make active', 'செயல்படுத்து')}</button>}
      </FinHead>
      <div className="fstats">
        <Stat label={L('Balance', 'நிலுவை')} value={dueText(p, inr)} tone={p.duePaise > 0 && cust ? 'neg' : ''} />
        <Stat label={L('Opening', 'தொடக்கம்')} value={inr(p.openingPaise)} />
        {cust ? <><Stat label={L('Billed', 'பில் தொகை')} value={inr(p.billedPaise)} /><Stat label={L('Received', 'வரவு')} value={inr(p.receivedPaise)} /><Stat label={L('Returns credited', 'திரும்பியவை')} value={inr(p.returnsPaise)} /></>
          : p.kind === 'supplier' ? <><Stat label={L('Bought (net payable)', 'கொள்முதல்')} value={inr(p.purchasedPaise)} /><Stat label={L('Paid', 'செலுத்தியது')} value={inr(p.paidPaise)} /><Stat label={L('Sent back', 'திருப்பியவை')} value={inr(p.returnsPaise)} /></>
            : <><Stat label={L('Charges', 'கட்டணம்')} value={inr(p.chargesPaise)} /><Stat label={L('Paid', 'செலுத்தியது')} value={inr(p.paidPaise)} /></>}
        {p.kind !== 'transport' && <Stat label={L('Trays with them', 'அவர்களிடம் தட்டுகள்')} value={p.trays} />}
      </div>
      {dupGroups.length > 0 && <div className="fbar no-print dup-note" role="status"><span>⚠ {L('Two or more bills on the same date: merge them into one bill.', 'ஒரே தேதியில் பல பில்கள்: ஒரே பில்லாக இணைக்கவும்.')}</span>
        <div style={{ flexBasis: '100%', display: 'grid', gap: 6 }}>{dupGroups.map(g => <div key={g.key} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <span><b>{dateText(g.date)}</b> · {g.nos.join(', ')}</span>
          {can(ctx, 'vegapprove') && <button type="button" className="btn sm pri" onClick={() => mergeDay(g)}>{L(`Merge ${g.ids.length} into one bill`, `${g.ids.length} பில்களை இணை`)}</button>}</div>)}</div></div>}
      <Tabs label="Party" value={tab} onChange={setTab} tabs={tabs} />
      <div className="panel">
        {((tab === 'ledger' && delLedger > 0) || (tab === 'invoices' && delInvoices > 0)) && <div className="fbar no-print"><button type="button" className="btn sm ghost" onClick={() => setShowDel(v => !v)}>{showDel ? L('Hide deleted', 'நீக்கியவற்றை மறை') : L(`Show deleted (${tab === 'ledger' ? delLedger : delInvoices})`, `நீக்கியவை (${tab === 'ledger' ? delLedger : delInvoices})`)}</button></div>}
        {tab === 'ledger' && <DataTable rows={data.ledger.filter(r => showDel || r.live).map((r, i) => ({ ...r, key: i, debitPaise: r.live ? r.debitPaise : 0, creditPaise: r.live ? r.creditPaise : 0 }))} rowKey={r => r.key} footer={false} pageSize={100}
          onRow={r => (r.type === 'invoice' ? nav(vegPath.invoice(r.id)) : r.type === 'patti' ? nav(vegPath.patti(r.id)) : r.type === 'return' ? nav(vegPath.ret(r.id)) : null)} columns={[
            { key: 'date', label: L('Date', 'தேதி'), type: 'date', nosort: true }, { key: 'ref', label: L('Ref', 'எண்'), nosort: true },
            { key: 'note', label: L('Details', 'விவரம்'), nosort: true, render: r => <>{r.note}{!r.live && <> <Status s="deleted" /></>}</> },
            { key: 'debitPaise', label: cust ? L('Billed', 'பில்') : L('Owed', 'தர வேண்டியது'), type: 'money', nosort: true, blankZero: true },
            { key: 'creditPaise', label: cust ? L('Received / credited', 'வரவு') : L('Paid / returned', 'செலுத்தியது'), type: 'money', nosort: true, blankZero: true },
            { key: 'balancePaise', label: L('Balance', 'நிலுவை'), type: 'money', nosort: true }]} />}
        {tab === 'invoices' && <DataTable rows={(showDel ? invoices : liveInvoices).map(i => ({ ...i, totalPaise: i.status === 'posted' ? i.totalPaise : 0, ...(dupIds.has(i.id) ? { _className: 'dup-bill' } : {}) }))} onRow={i => nav(vegPath.invoice(i.id))} columns={[
          { key: 'invoiceNo', label: L('Invoice', 'பில்'), render: i => (dupIds.has(i.id) ? <>{i.invoiceNo} <span className="chip gold" title={L('Same date as another bill: merge', 'ஒரே தேதி: இணைக்கவும்')}>{L('Double', 'இரட்டை')}</span></> : i.invoiceNo) }, { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'items', label: L('Items', 'பொருட்கள்'), nosort: true },
          { key: 'totalPaise', label: L('Total', 'மொத்தம்'), type: 'money' }, { key: 'status', label: L('Status', 'நிலை'), render: i => <Status s={i.status === 'cancelled' ? 'deleted' : i.status} /> }]} />}
        {tab === 'buys' && <DataTable rows={data.purchases.map(x => ({ ...x, id: x.item }))} columns={[{ key: 'item', label: L('Vegetable', 'காய்கறி') }, { key: 'qtyMilli', label: L('kg', 'கிலோ'), type: 'num', render: x => kg(x.qtyMilli) }, { key: 'amountPaise', label: L('Amount', 'தொகை'), type: 'money' }]} />}
        {tab === 'deliveries' && <DataTable rows={data.deliveries} onRow={d => nav(vegPath.distribution(d.id))} columns={[{ key: 'no', label: L('Delivery', 'டெலிவரி') }, { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'items', label: L('Items', 'பொருட்கள்'), nosort: true }, { key: 'status', label: L('Status', 'நிலை'), render: d => <Status s={d.status} /> }]} />}
        {tab === 'returns' && <DataTable rows={data.returns} onRow={r => nav(vegPath.ret(r.id))} columns={[{ key: 'no', label: L('Return', 'திரும்பல்') }, { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'amountPaise', label: L('Credit', 'வரவு'), type: 'money' }, { key: 'status', label: L('Status', 'நிலை'), render: r => <Status s={r.status} /> }]} />}
        {tab === 'vehicles' && <DataTable rows={data.vehicles.map(v => ({ ...v, id: v.vehicleNo || '-' }))} onRow={v => { setVehicle(v.vehicleNo); setTab('trips'); }} empty={L('No vehicles yet: add them with Edit.', 'வண்டிகள் இல்லை.')} columns={[
          { key: 'vehicleNo', label: L('Vehicle', 'வண்டி'), render: v => v.vehicleNo || L('No vehicle number', 'எண் இல்லை') }, { key: 'brand', label: L('Brand', 'நிறுவனம்'), render: v => v.brand || '–' }, { key: 'model', label: L('Model', 'மாடல்'), nosort: true, render: v => (v.docs && v.docs.model) || '–' },
          ...VEHICLE_DATES.map(([k, en, ta]) => ({ key: k, label: L(en.replace(' expiry', ''), ta), nosort: true, render: v => { const d = v.docs && v.docs[k]; return d ? <span style={d < ctx.data.today ? { color: 'var(--bad, #b42318)', fontWeight: 600 } : undefined}>{d.split('-').reverse().join('-')}</span> : '–'; } })), { key: 'trips', label: L('Trips', 'பயணங்கள்'), type: 'num' },
          { key: 'kgMilli', label: L('kg brought', 'கொண்டுவந்த கிலோ'), type: 'num', render: v => kg(v.kgMilli) }, { key: 'freightPaise', label: L('Freight', 'வாடகை'), type: 'money' }, { key: 'lastDate', label: L('Last trip', 'கடைசி பயணம்'), type: 'date' }]} />}
        {tab === 'trips' && <>
          {vehicle !== null && <p className="note">{L('Vehicle', 'வண்டி')} <b>{vehicle || L('No vehicle number', 'எண் இல்லை')}</b> · <button type="button" className="btn sm ghost" onClick={() => setVehicle(null)}>{L('Show all vehicles', 'எல்லா வண்டிகளும்')}</button></p>}
          <DataTable rows={data.trips.filter(t => vehicle === null || t.vehicleNo === vehicle)} onRow={t => t.pattiId && nav(vegPath.patti(t.pattiId))} empty={L('No trips yet.', 'பயணங்கள் இல்லை.')} columns={[
            { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'vehicleNo', label: L('Vehicle', 'வண்டி'), render: t => t.vehicleNo || '–' }, { key: 'farmer', label: L('Farmer', 'விவசாயி') },
            { key: 'pattiNo', label: L('Patti', 'பட்டி'), render: t => t.pattiNo || '–' }, { key: 'kgMilli', label: L('kg', 'கிலோ'), type: 'num', render: t => kg(t.kgMilli) }, { key: 'freightPaise', label: L('Freight', 'வாடகை'), type: 'money' }]} /></>}
        {tab === 'trays' && <DataTable rows={data.trayLedger} footer={false} empty={L('No tray movements.', 'தட்டு நகர்வு இல்லை.')} columns={[{ key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'type', label: L('What', 'என்ன') }, { key: 'ref', label: L('Ref', 'எண்'), render: e => e.ref.no || e.note },
          { key: 'partyDelta', label: L('Trays ±', 'தட்டுகள் ±'), type: 'num', render: e => (e.status === 'posted' ? (e.partyDelta > 0 ? '+' : '') + e.partyDelta : <s>{e.partyDelta}</s>) }, { key: 'status', label: L('Status', 'நிலை'), render: e => <Status s={e.status} /> }]} />}
      </div>
    </>
  );
}

// ---------------- The day's rate board

export function Rates({ ctx }) {
  const { L } = ctx, [date, setDate] = useSticky('rates-date', ctx.data.today);
  const items = useLoad(() => api('/veg/items'), []), rates = useLoad(() => api('/veg/rates?date=' + date), [date]);
  const [typed, setTyped] = useState({}), [busy, setBusy] = useState(false);
  if (!items.data || !rates.data) return items.error || rates.error ? <ErrorBox error={items.error || rates.error} /> : <Loading />;
  const val = id => (typed[id] !== undefined ? typed[id] : rates.data.rates[id] != null ? String(rates.data.rates[id] / 100) : '');
  const save = async () => {
    setBusy(true);
    try { await api('/veg/rates', 'PUT', { date, rates: Object.entries(typed).map(([itemId, rate]) => ({ itemId, rate })) }); setTyped({}); await rates.reload(); ctx.toast(L('Rates saved', 'விலைகள் சேமிக்கப்பட்டன')); }
    catch (e) { ctx.toast(e.message); } finally { setBusy(false); }
  };
  const edit = can(ctx, 'veg', 'vegsell', 'vegapprove');
  return (
    <>
      <FinHead title={L("Today's selling rates", 'இன்றைய விற்பனை விலை')} sub={L('Fills the rate on new invoice lines. Every invoice keeps the rate it was billed at.', 'புதிய பில் வரியில் விலையை நிரப்பும். பழைய பில்கள் மாறாது.')}>
        {edit && <button className="btn pri" disabled={busy || !Object.keys(typed).length} onClick={save}>{L('Save rates', 'விலை சேமி')}</button>}
      </FinHead>
      <div className="fbar"><label className="field">{L('Date', 'தேதி')}<input type="date" value={date} max={ctx.data.today} onChange={e => { setDate(e.target.value || ctx.data.today); setTyped({}); }} /></label></div>
      <div className="panel"><div className="vrates">{items.data.items.map(i => (
        <label key={i.id} className="field">{i.name}{i.variety ? ' · ' + i.variety : ''}<input inputMode="decimal" value={val(i.id)} placeholder="₹ / kg" disabled={!edit} onChange={e => setTyped({ ...typed, [i.id]: e.target.value })}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); const n = e.currentTarget.closest('label').nextElementSibling; if (n) n.querySelector('input').focus(); } }} /></label>))}</div></div>
    </>
  );
}

// ---------------- Settings

export function Settings({ ctx }) {
  const { L } = ctx;
  const { data, error, reload } = useLoad(() => api('/veg/settings'), []);
  const [f, setF] = useState(null), [busy, setBusy] = useState(false);
  if (!data) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  const s = f || { ...data.settings, locations: data.settings.locations.join(', '), grades: data.settings.grades.join(', '), expenseCategories: data.settings.expenseCategories.join(', ') };
  const set = k => e => setF({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }), edit = can(ctx, 'vegapprove');
  const save = async e => {
    e.preventDefault(); setBusy(true);
    try { await api('/veg/settings', 'PUT', s); setF(null); await reload(); ctx.toast(L('Settings saved', 'அமைப்புகள் சேமிக்கப்பட்டன')); } catch (x) { ctx.toast(x.message); } finally { setBusy(false); }
  };
  const box = (k, en, ta, hint) => <label className="check"><input type="checkbox" checked={!!s[k]} onChange={set(k)} disabled={!edit} /><span><b>{L(en, ta)}</b><small>{hint}</small></span></label>;
  return (
    <form onSubmit={save}>
      <FinHead title={L('Vegetable settings', 'காய்கறி அமைப்புகள்')} sub={edit ? '' : L('Only an approver can change these.', 'அனுமதியாளர் மட்டுமே மாற்ற முடியும்.')}>
        {edit && <button className="btn pri" disabled={busy || !f}>{L('Save', 'சேமி')}</button>}
      </FinHead>
      <div className="panel"><h2>{L('Invoices', 'பில்கள்')}</h2>
        <div className="grid g2">
          <label className="field">{L('Name on invoices', 'பில்லில் பெயர்')}<input value={s.businessName} onChange={set('businessName')} disabled={!edit} placeholder={ctx.data.settings.business} /></label>
          <label className="field">{L('Days before unsold vegetables are written off', 'வீணாக்கும் முன் நாட்கள்')}<input inputMode="numeric" value={s.wastageDays} onChange={set('wastageDays')} disabled={!edit} /></label>
          <label className="field">{L('Rate paid to the farmer for unsold vegetables (₹ per kg)', 'வீணான காய்கறிக்கு விலை (₹/கிலோ)')}<input inputMode="decimal" value={s.wasteRate} onChange={set('wasteRate')} disabled={!edit} /></label>
          <label className="field">{L("Commission % (farmer's Patti)", 'கமிஷன் % (பட்டி)')}<input inputMode="decimal" value={s.commissionPct} onChange={set('commissionPct')} disabled={!edit} /></label>
          {/* Cooly and postage per box and bag: the Farmer Patti works them out from its boxes and bags (blank: the cooly / postage typed on the farmer's loads, as before). */}
          {/* Pack types (tray, small box, big box, bag…) with their cooly each: chosen on each Load invoice line; the Farmer Patti's cooly is each pack's count × its rate. */}
          <div className="field" style={{ gridColumn: '1 / -1' }}>{L('Pack types and their cooly (₹ each, Farmer Patti)', 'பொதி வகைகள் மற்றும் கூலி (₹)')}
            <table style={{ marginTop: 4, maxWidth: 520 }}><thead><tr><th className="l">{L('Pack type', 'பொதி வகை')}</th><th>{L('Cooly ₹ each', 'கூலி ₹')}</th><th /></tr></thead><tbody>
              {(s.packTypes || []).map((pt, i) => <tr key={i}><td><input aria-label={`Pack type ${i + 1}`} value={pt.name} maxLength="30" disabled={!edit} onChange={e => setF({ ...s, packTypes: s.packTypes.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} placeholder={L('Tray, Small box, Big box, Bag…', 'தட்டு, பெட்டி, பை…')} /></td>
                <td><input aria-label={`Cooly ${i + 1}`} inputMode="decimal" value={pt.cooly} disabled={!edit} onChange={e => setF({ ...s, packTypes: s.packTypes.map((x, j) => (j === i ? { ...x, cooly: e.target.value } : x)) })} style={{ width: 100 }} /></td>
                <td>{edit && <button type="button" className="btn sm ghost" aria-label={`Remove pack type ${i + 1}`} onClick={() => setF({ ...s, packTypes: s.packTypes.filter((_, j) => j !== i) })}>✕</button>}</td></tr>)}</tbody></table>
            {edit && <button type="button" className="btn sm" style={{ marginTop: 4 }} onClick={() => setF({ ...s, packTypes: [...(s.packTypes || []), { id: '', name: '', cooly: '' }] })}>+ {L('Add pack type', 'பொதி வகை சேர்')}</button>}
            <small className="sub" style={{ display: 'block' }}>{L('Choose the box type (Tray, Box…) on each Load invoice line; its bags are at the Bag rate. A line with none chosen counts as Box. The Farmer Patti\'s cooly is the total of the farmer\'s loads of the day.', 'சரக்கு பில் வரியில் பெட்டி வகையைத் தேர்வு செய்யவும்; பைகள் பை கூலியில்.')}</small></div>
          <label className="field">{L('Postage per Patti (₹, Farmer Patti)', 'ஒரு பட்டிக்கு தபால் (₹)')}<input inputMode="decimal" value={s.postageBoxRate || ''} onChange={e => setF({ ...s, postageBoxRate: e.target.value, postageBagRate: e.target.value })} disabled={!edit} placeholder={L('blank: as on the load', 'காலி: சரக்கில் உள்ளபடி')} /></label>
          <label className="field">{L('Line under the name (bill and Patti)', 'பெயர் கீழ் வரி')}<input value={s.shopTagline} onChange={set('shopTagline')} disabled={!edit} placeholder="Green Vegetables Wholesale Merchant" /></label>
          <label className="field">{L('Shop address (bill and Patti)', 'கடை முகவரி')}<input value={s.shopAddress} onChange={set('shopAddress')} disabled={!edit} /></label>
          <label className="field">{L('Mobile numbers (bill and Patti)', 'கைபேசி எண்கள்')}<input value={s.shopPhone} onChange={set('shopPhone')} disabled={!edit} /></label>
          <label className="field">{L('Proprietor (bill and Patti)', 'உரிமையாளர்')}<input value={s.proprietor} onChange={set('proprietor')} disabled={!edit} /></label>
          <label className="field">{L('Top line, e.g. blessing (bill)', 'மேல் வரி (பில்)')}<input value={s.shopBlessing} onChange={set('shopBlessing')} disabled={!edit} placeholder="ஸ்ரீ திருத்தணி முருகன் துணை" /></label>
          <label className="field">{L('Name in Tamil (bill)', 'தமிழ் பெயர் (பில்)')}<input value={s.shopNameTa} onChange={set('shopNameTa')} disabled={!edit} /></label>
          <label className="field">{L('Line under the name in Tamil (bill)', 'தமிழ் வரி (பில்)')}<input value={s.shopTaglineTa} onChange={set('shopTaglineTa')} disabled={!edit} /></label>
          <label className="field">{L('Shop number (bill)', 'கடை எண் (பில்)')}<input value={s.shopNo} onChange={set('shopNo')} disabled={!edit} placeholder="D-84, C-88/4" /></label>
          <div className="field">{L('Logo (bill and Patti)', 'லோகோ (பில், பட்டி)')}
            {s.shopLogo && <img src={s.shopLogo} alt="" style={{ maxHeight: 90, maxWidth: 160, objectFit: 'contain', display: 'block', margin: '6px 0' }} />}
            {edit && <div className="acts"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => logoOf(e.target.files[0]).then(v => v && setF({ ...f, shopLogo: v }), x => ctx.toast(x.message))} />
              {s.shopLogo && <button type="button" className="btn sm ghost" onClick={() => setF({ ...f, shopLogo: '' })}>{L('Remove', 'நீக்கு')}</button>}</div>}</div>
          <label className="field">{L('Invoice footer', 'பில் அடிக்குறிப்பு')}<input value={s.invoiceFooter} onChange={set('invoiceFooter')} disabled={!edit} /></label>
          <label className="field">{L('Tax name', 'வரி பெயர்')}<input value={s.taxLabel} onChange={set('taxLabel')} disabled={!edit} /></label>
          <label className="field">{L('Tax rate %', 'வரி %')}<input inputMode="decimal" value={s.taxRatePct} onChange={set('taxRatePct')} disabled={!edit} /></label>
        </div>
        {box('taxEnabled', 'Charge tax on invoices', 'பில்லில் வரி', 'Off for exempt produce. Old invoices keep what they were billed with.')}
        {box('roundOff', 'Round invoice totals to the rupee', 'மொத்தத்தை ரூபாயாக முழுமையாக்கு', 'Half up; the difference is shown as its own line.')}
      </div>
      <div className="panel"><h2>{L('Stop billing customers who stopped buying', 'வாங்காமல் நிலுவை வைத்தவர்களுக்கு பில் நிறுத்தம்')}</h2>
        <label className="check"><input type="checkbox" checked={!!s.stopStoppedBuyers} onChange={set('stopStoppedBuyers')} disabled={!edit || !ctx.user.isAdmin} /><span><b>{L('Stop credit bills for HIGH alert customers', 'அவசர வாடிக்கையாளர்களுக்கு கடன் பில் நிறுத்து')}</b>
          <small>{L(`A customer who owes, has no bill for more than the days below and has paid nothing since their last bill gets no bill left owing (Retail bill, Credit bill, Billing, Sales entry). Once they pay any amount they can be billed again; a bill paid in full now is always allowed. Only the Super Admin turns this on or off.`, 'நிலுவை உள்ள, கீழே உள்ள நாட்களுக்கு மேல் பில் இல்லாத, கடைசி பில்லுக்குப் பின் எதுவும் செலுத்தாத வாடிக்கையாளருக்கு கடன் பில் இல்லை. ஏதேனும் தொகை செலுத்தியதும் மீண்டும் பில் போடலாம்; முழுதாக இப்போதே செலுத்தும் பில் எப்போதும் அனுமதி. Super Admin மட்டும் மாற்றலாம்.')}</small></span></label>
        <div className="grid g2"><label className="field">{L('Days without buying (more than)', 'வாங்காத நாட்கள் (இதற்கு மேல்)')}<input inputMode="numeric" value={s.stopStoppedDays || '3'} onChange={set('stopStoppedDays')} disabled={!edit || !ctx.user.isAdmin} /></label></div>
        {!ctx.user.isAdmin && <p className="sub">{L('Only the Super Admin can change these.', 'Super Admin மட்டுமே மாற்ற முடியும்.')}</p>}
      </div>
      <div className="panel"><h2>{L('Stock', 'இருப்பு')}</h2>
        {box('loadStock', 'Sell from load stock', 'சரக்கு இருப்பிலிருந்து விற்பனை', `Load invoice lines are the stock (boxes, bags, kg). Arrival entry and Retail bill pick from them, never more than is left; a load invoice is changed on its own day only. Turn off to go back to the old way.${s.loadStockFrom ? ' On since ' + s.loadStockFrom.split('-').reverse().join('/') + '.' : ''}`)}
        {box('oneBillPerDay', 'One bill per customer per day', 'ஒரு நாளுக்கு ஒரு வாடிக்கையாளருக்கு ஒரு பில்', 'A customer\'s bill made later in the day (Billing, cash or credit; a Retail bill; an Order bill; a New invoice) goes into their bill made earlier that day, so the customer has one bill. Not for CASH BILL, delivery bills, or bills with charges or goods returned. Bills left double are highlighted on Invoices and on the customer, to merge with one click. Off: each makes its own bill (Merge still joins them).')}
        {box('allowNegativeStock', 'Allow an approver to sell more than is in stock', 'இருப்பை விட அதிகம் விற்க அனுமதி', 'Off by default. Every such sale needs a reason and is marked.')}
        {box('requireInspection', 'Inspect every Patti line before confirming', 'உறுதிப்படுத்தும் முன் ஆய்வு', 'Quality first: rejected produce never becomes stock unless an approver lets it in.')}
        <div className="grid g2">
          <label className="field">{L('Batch selection', 'பேட்ச் தேர்வு')}<select value={s.batchAllocation} onChange={set('batchAllocation')} disabled={!edit}><option value="fifo">{L('Oldest first (FIFO), or the batch chosen', 'பழையது முதலில் (FIFO)')}</option><option value="manual">{L('Always choose the batch', 'எப்போதும் பேட்ச் தேர்வு')}</option></select></label>
          <label className="field">{L('Pay vendors on', 'விவசாயிக்கு செலுத்துவது')}<select value={s.pattiAmountOn} onChange={set('pattiAmountOn')} disabled={!edit}><option value="accepted">{L('Accepted weight', 'ஏற்ற எடை')}</option><option value="received">{L('Received weight', 'பெற்ற எடை')}</option></select></label>
          <label className="field">{L('Locations (comma separated)', 'இடங்கள்')}<input value={s.locations} onChange={set('locations')} disabled={!edit} /></label>
          <label className="field">{L('Qualities', 'தரங்கள்')}<input value={s.grades} onChange={set('grades')} disabled={!edit} /></label>
          <label className="field">{L('Expense categories', 'செலவு வகைகள்')}<input value={s.expenseCategories} onChange={set('expenseCategories')} disabled={!edit} /></label>
        </div>
      </div>
    </form>
  );
}

