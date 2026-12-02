import React, { useEffect, useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import SearchSelect from '../components/SearchSelect.jsx';
import { useLoad, DataTable, FinHead, Tabs, ErrorBox, Loading } from '../finance/ui.jsx';
import { inr, dateText, exportTable } from '../finance/fin.js';
import ExportBar from '../chit/ExportBar.jsx';
import { printArea, pdfArea, excelArea } from './areaExport.js';
import { kg, arrivalCheck, QUALITY, qtyField, rupeeField, billPlan, billKey, splitByFarmer, partyLabel, boxKg, counterOnly, MODES, gradeQuality } from './veg.js';
import { Status, statusWord, PayStatus, can, Range, PartyPicker, ItemPicker, enterNext, askReason, sendTraysToFarmer } from './parts.jsx';
import { addPartySheet } from './VegMasters.jsx';
import { requestChange, deleteWithLinks, useRequestsFor, deleteOwnOrAsk, ownToday } from './VegChanges.jsx';
import { isVegAdmin } from '../utils/superAdmin.js';
import { nextDay } from '../utils/dates.js';
import BackLink from '../components/BackLink.jsx';

// Vegetables wholesale: arrival entry at the counter, and the arrival register. The counter enters each arrival once: the vendor (farmer) and, per
// vegetable, the kg, price per kg, buyer and shop number, trays, returns, quality, the rejected vegetable kg and a remark. Save as draft keeps it to
// finish later; Submit sends it for approval, after which the counter cannot change it (they ask for a correction). An approver approves it (its stock
// is made then, once), corrects it with a reason, or undoes the approval while its stock is untouched. The server checks everything again.

const ENTER = ['veg', 'vegpurchase', 'vegcounter', 'vegdesk'], BILL = ['veg', 'vegsell', 'vegapprove'];
// The prices typed on an arrival's lines, { lineId: ₹/kg }, for the lines that have one.
// The admin's check of a submitted arrival: each line's price and kg (the server keeps what did not change).
const pricesOf = rows => Object.fromEntries(rows.filter(r => r.lineId && (String(r.rate || '').trim() !== '' || String(r.qty || '').trim() !== '')).map(r => [r.lineId, { rate: r.rate, qty: r.qty }]));
const HISTORY = { discarded: ['Deleted / discarded', 'நீக்கப்பட்டது'], restored: ['Brought back after a delete (Super Admin)', 'நீக்கியதிலிருந்து மீட்கப்பட்டது'], priced: ['Prices entered', 'விலை பதிவு'], approved: ['Approved (stock made)', 'ஒப்புதல் (இருப்பு)'], corrected: ['Corrected', 'திருத்தப்பட்டது'], approval_undone: ['Approval undone (stock taken back)', 'ஒப்புதல் ரத்து'],
  correction_asked: ['Correction asked', 'திருத்தம் கேட்கப்பட்டது'], request_dismissed: ['Request answered, not changed', 'கோரிக்கைக்கு பதில்'],
  billed: ['Billed', 'பில் செய்யப்பட்டது'], bill_cancelled: ['Bill cancelled (lines free again)', 'பில் ரத்து'] };
// The approver's buttons and the counter's request, shared by the arrival form and the register. Each calls the server and then onDone(arrival).
// The Super Admin brings back an arrival deleted by mistake: it comes back as it was (an approved one, submitted, to approve and bill again), with a reason.
export function restoreArrival(ctx, a, onDone) {
  const { L } = ctx;
  askReason(ctx, { title: L(`Restore arrival ${a.no}`, `வரவு ${a.no} மீட்டெடு`), confirmLabel: L('Restore', 'மீட்டெடு'), safe: true, field: L('Why bring it back?', 'ஏன் மீட்க வேண்டும்?'),
    children: <p className="sub">{L('It comes back as it was before the delete: a draft as a draft; an approved arrival as submitted, to approve again (its stock is made again) and bill again. Bills and Pattis deleted with it stay deleted.', 'நீக்குவதற்கு முன் இருந்தபடி திரும்பும்; மீண்டும் ஒப்புதல், பில்.')}</p>,
    onConfirm: async reason => { const r = await api(`/veg/arrival-entries/${a.id}/restore`, 'POST', { reason }); ctx.toast(L(`Arrival ${a.no} restored`, `${a.no} மீட்கப்பட்டது`)); onDone(r); } });
}
export function entryActions(ctx, a, onDone) {
  const { L } = ctx, go = async (path, body, msg) => { const r = await api(`/veg/arrival-entries/${a.id}/${path}`, 'POST', body); ctx.toast(msg); onDone(r); };
  return {
    // prices: { lineId: ₹/kg } typed on the form. An arrival is approved only with every vegetable priced: the admin checks the counter's list and prices it first.
    approve: async prices => {
      const missing = (a.lines || []).filter(l => !l.ratePaise && !(prices && String(prices[l.lineId] || '').trim() !== ''));
      if (missing.length) { ctx.toast(L('Enter the price of every vegetable first', 'முதலில் எல்லா காய்கறிகளுக்கும் விலை பதிவு செய்யவும்')); return; }
      if (!window.confirm(L(`Approve arrival ${a.no}? Its stock is made now (kg less rejected kg).`, `${a.no} ஒப்புதல் தரவா? இருப்பு இப்போது சேரும்.`))) return;
      try { await go('approve', prices ? { prices } : {}, L(`Arrival ${a.no} approved`, `${a.no} ஒப்புதல்`)); } catch (x) { ctx.toast(x.message); }
    },
    savePrices: async prices => { try { await go('prices', { prices }, L('Kg and prices saved', 'கிலோ, விலை சேமிக்கப்பட்டது')); } catch (x) { ctx.toast(x.message); } },
    unapprove: () => askReason(ctx, { title: L(`Undo the approval of ${a.no}`, `${a.no} ஒப்புதலை ரத்து செய்`), confirmLabel: L('Undo approval', 'ஒப்புதல் ரத்து'),
      children: <p className="sub">{L('Its stock is taken back and the arrival is submitted again, to be corrected and approved. Only while none of its stock is billed, moved or written off.', 'இருப்பு திரும்பப் பெறப்படும்; மீண்டும் ஒப்புதலுக்கு வரும்.')}</p>,
      onConfirm: reason => go('unapprove', { reason }, L(`Approval of ${a.no} undone`, `${a.no} ஒப்புதல் ரத்து`)) }),
    ask: () => askReason(ctx, { title: L(`Ask to correct ${a.no}`, `${a.no} திருத்தம் கேள்`), confirmLabel: L('Send request', 'அனுப்பு'), safe: true, field: L('What should be corrected?', 'என்ன திருத்த வேண்டும்?'),
      children: <p className="sub">{L('An approver corrects it, or answers you.', 'ஒப்புதல் தருபவர் திருத்துவார் அல்லது பதில் தருவார்.')}</p>,
      onConfirm: reason => go('request-correction', { reason }, L('Correction asked', 'திருத்தம் கேட்கப்பட்டது')) }),
    dismiss: () => askReason(ctx, { title: L(`Answer the request on ${a.no}`, `${a.no} கோரிக்கைக்கு பதில்`), confirmLabel: L('Answer without a change', 'மாற்றாமல் பதில்'), safe: true, field: L('Answer for the counter', 'கவுண்டருக்கு பதில்'),
      onConfirm: reason => go('dismiss-request', { reason }, L('Request answered', 'பதில் அனுப்பப்பட்டது')) })
  };
}
const ALL = '__all_farmers';   // the "Other farmer… (show all)" choice
const blankLine = () => ({ key: Math.random().toString(36).slice(2), vendorId: '', itemId: '', perBox: '', qty: '', rate: '', customerId: '', cashPayMode: '', trays: '', bags: '', traysIssued: '', returns: '', quality: '', rejected: '', remarks: '', load: '', loadUnit: '' });
const toLine = l => ({ key: l.lineId, lineId: l.lineId, itemId: l.itemId, perBox: qtyField(l.perBoxMilli), qty: qtyField(l.qtyMilli), rate: rupeeField(l.ratePaise), customerId: l.customerId, cashPayMode: l.cashPayMode || '', trays: l.trays ? String(l.trays) : '', bags: l.bags ? String(l.bags) : '',
  // A Rejected line with all of it rejected shows the box empty ("all of it"); any other rejected kg is shown as entered.
  traysIssued: l.traysIssued ? String(l.traysIssued) : '', returns: l.returnsCount ? String(l.returnsCount) : '', quality: l.quality || '', rejected: l.rejectedMilli && !(l.quality === 'rejected' && l.rejectedMilli === l.qtyMilli) ? qtyField(l.rejectedMilli) : '', remarks: l.remarks || '', load: l.loadId ? l.loadId + '|' + l.loadLineId : '', loadUnit: l.loadUnit === 'loose' ? 'loose' : '' });
const body = (f, rows, vendorId = f.vendorId) => ({ vendorId, note: f.note, ...(f.date ? { date: f.date } : {}), lines: rows.filter(r => r.itemId || r.qty || r.rate).map(r => ({ lineId: r.lineId, itemId: r.itemId, perBox: '0', qty: r.qty, rate: r.rate,
  customerId: r.customerId, cashPayMode: r.cashPayMode || '', trays: r.trays, bags: r.bags, traysIssued: r.traysIssued, returns: r.returns, quality: r.quality, rejected: r.rejected, remarks: r.remarks, ...(r.load ? { loadId: r.load.split('|')[0], loadLineId: r.load.split('|')[1], loadUnit: r.loadUnit || '' } : {}) })) });

// The counter's arrival entry. ?id= opens a draft to finish it; a submitted arrival opens read-only.
export function ArrivalEntryForm({ ctx }) {
  const { L } = ctx, nav = useNavigate(), [sp] = useSearchParams(), id = sp.get('id') || '';
  const stoppedList = useLoad(() => api('/veg/stopped-customers').catch(() => null), []);   // customers who stopped buying: warned when chosen as the buyer
  const loadStock = useLoad(() => api('/veg/load-stock' + (sp.get('id') ? '?arrival=' + encodeURIComponent(sp.get('id')) : '')), [sp.get('id')]);   // selling from load stock: the load lines to pick from
  const items = useLoad(() => api('/veg/items'), []), custs = useLoad(() => api('/veg/parties?kind=customer'), []), farmers = useLoad(() => api('/veg/parties?kind=supplier'), []), itemFarmers = useLoad(() => api('/veg/items/farmers').catch(() => ({ farmers: {} })), []), arrReq = useRequestsFor('arrival', id);
  const [f, setF] = useState({ vendorId: '', note: '', date: ctx.data.today }), [rows, setRows] = useState([blankLine()]), [saved, setSaved] = useState([]), [entry, setEntry] = useState(null);
  useEffect(() => { if (loadStock.data) loadStock.reload(); }, [entry && entry.updatedAt, saved.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [tried, setTried] = useState(false), [fixing, setFixing] = useState(false);
  const [fails, setFails] = useState([]);   // the farmers of the last save that were not saved, with the reason
  // A new entry not saved yet is kept in this browser as it is typed, so a refresh, a closed tab or a failed save never loses it; it is brought back on opening
  // Arrival entry again, and cleared once everything is saved. Leaving the page with unsaved vegetables asks first.
  const keepKey = 'arrivalEntryUnsaved:' + ((ctx.user && ctx.user.username) || ''), [restored, setRestored] = useState(0);
  const typed = rs => rs.filter(r => r.itemId || r.qty || r.rate);
  useEffect(() => {
    if (id) return;
    try { const k = JSON.parse(localStorage.getItem(keepKey) || 'null'); if (k && Array.isArray(k.rows) && typed(k.rows).length) { setRows([...typed(k.rows), blankLine()]); if (k.f) setF(x => ({ ...x, ...k.f })); setRestored(typed(k.rows).length); } } catch (e) { /* nothing kept */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (entry || id) return;
    try { if (typed(rows).length) localStorage.setItem(keepKey, JSON.stringify({ f: { vendorId: f.vendorId, note: f.note, date: f.date }, rows: typed(rows), at: new Date().toISOString() })); else localStorage.removeItem(keepKey); } catch (e) { /* not kept */ }
  }, [rows, f, entry, id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const warn = e => { if (!entry && typed(rows).length) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [rows, entry]); // eslint-disable-line react-hooks/exhaustive-deps
  // Edit from the register (edit=1) opens it ready to correct when it is loaded (a submitted arrival, or an approved one while nothing of it is billed).
  const editable = a => a.status !== 'cancelled' && ['submitted', 'approved', 'billed'].includes(a.entryStatus);   // billed too: a billed line's kg and price change with its bill
  // Correcting opens it as on Arrival entry: the farmer on each row, and an empty row at the end to add a vegetable.
  const asEntryRows = (rs, vendorId) => [...rs.filter(r => r.itemId || r.qty || r.rate).map(r => ({ ...r, vendorId: r.vendorId || vendorId })), { ...blankLine(), vendorId }];
  const startFix = () => { setFixing(true); setRows(rs => asEntryRows(rs, entry.vendorId)); };
  const show = (a, opening = false) => { const fix = opening && (sp.get('edit') === '1' || (sp.get('check') === '1' && can(ctx, 'vegarrivalapprove'))) && editable(a); setEntry(a); setFixing(fix); setF({ vendorId: a.vendorId, note: a.note || '', date: a.date }); setRows(fix ? asEntryRows(a.lines.map(toLine), a.vendorId) : [...a.lines.map(toLine), ...(a.entryStatus === 'draft' ? [blankLine()] : [])]); };
  useEffect(() => {
    if (!id) { setEntry(null); setFixing(false); return; }
    api('/veg/arrival-entries/' + id).then(a => show(a, true), e => setErr(e.message));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!items.data || !custs.data || !farmers.data) return err ? <ErrorBox error={err} /> : <Loading />;
  const multi = !entry;   // a new entry names the farmer on each row; it is saved as one arrival per farmer
  const mayEnter = can(ctx, ...ENTER), mayApprove = can(ctx, 'vegapprove', 'vegsuperedit'),   // the Vegetable Head corrects like the Super Admin
    mayCheck = can(ctx, 'vegarrivalapprove'), priceUser = true;   // mayCheck: check & approve arrivals
  const live = entry && entry.status !== 'cancelled', isDraft = live && entry.entryStatus === 'draft', isSub = live && entry.entryStatus === 'submitted', isAppr = live && ['approved', 'billed'].includes(entry.entryStatus);
  const anyBilled = !!entry && entry.lines.some(l => l.billStatus), billedLine = r => !!entry && !!r.lineId && entry.lines.some(l => l.lineId === r.lineId && l.billStatus);   // a billed line changes too (its bill follows) but is not taken off here
  const asked = entry && entry.correctionRequest && entry.correctionRequest.status === 'open';
  const ownToday = !!entry && isSub && (entry.createdBy === ctx.user.username || can(ctx, 'vegdayedit')) && entry.date === ctx.data.today;   // the counter / collector corrects their own submitted entry the same day
  const pricing = isSub && mayCheck && !fixing;   // the admin checks the counter's list and enters the price of each vegetable, then approves
  const showPrice = true;   // the counter may enter a price too, not required; the admin adds or corrects it before approving
  const locked = entry && !isDraft && !fixing, stockFixed = false;   // an approved arrival not billed is corrected in full (a change of vendor, vegetable or kg remakes its stock)
  // Check & approve opened from a list: once approved, go back to the list where it was left (the register with its filters and place).
  const checking = sp.get('check') === '1', goBack = () => (window.history.state && window.history.state.idx > 0 ? nav(-1) : nav('/veg/arrival-register'));
  const acts = entry ? entryActions(ctx, entry, a => { show(a); if (checking && a && a.entryStatus === 'approved') goBack(); }) : null;
  // The farmer of a correction (every row the same one), or null with the problem shown.
  const fixVendor = () => {
    setTried(true); setErr('');
    if (chk.errors.length) { setErr(chk.errors[0]); return null; }
    if (firstOver()) { setErr(firstOver()); return null; }
    const used = rows.filter(r => r.itemId || r.qty || r.rate), noFarmer = used.findIndex(r => !r.vendorId), vendors = [...new Set(used.map(r => r.vendorId))];
    if (noFarmer >= 0) { setErr(L(`Line ${noFarmer + 1}: choose the farmer`, `வரி ${noFarmer + 1}: விவசாயியைத் தேர்வு செய்யவும்`)); return null; }
    if (vendors.length > 1) { setErr(L(`Arrival ${entry.no} is one farmer's: give every row the same farmer. A vegetable of another farmer: remove it here and enter it on Arrival entry.`, `ஒரு வரவுக்கு ஒரு விவசாயி: எல்லா வரிகளிலும் அதே விவசாயி.`)); return null; }
    return vendors[0] || f.vendorId;
  };
  // Check & approve: everything can be changed. Only the kg and prices changed: approved with them (as before). Anything else changed: the changes
  // saved as a correction (no reason asked), then approved.
  const approveFix = () => {
    const vendorId = fixVendor(); if (!vendorId) return;
    const used = rows.filter(r => r.itemId || r.qty || r.rate), old = new Map(entry.lines.map(l => [l.lineId, toLine(l)]));
    const same = (r, o) => ['itemId', 'customerId', 'cashPayMode', 'trays', 'bags', 'traysIssued', 'returns', 'quality', 'rejected', 'remarks'].every(k => String(r[k] || '') === String(o[k] || ''));
    const onlyKgPrice = vendorId === entry.vendorId && f.date === entry.date && (f.note || '') === (entry.note || '') && used.length === entry.lines.length && used.every(r => r.lineId && old.has(r.lineId) && same(r, old.get(r.lineId)));
    if (onlyKgPrice) { acts.approve(pricesOf(used)); return; }
    run(async () => {
      const c = await api(`/veg/arrival-entries/${entry.id}/correct`, 'POST', body(f, rows, vendorId));
      try { const a = await api(`/veg/arrival-entries/${entry.id}/approve`, 'POST', {}); ctx.toast(L(`Arrival ${a.no} corrected and approved`, `${a.no} திருத்தி ஒப்புதல்`)); setTried(false); show(a); if (checking) goBack(); }
      catch (x) { show(c); throw new Error(L(`Changes saved, but not approved: ${x.message}`, `மாற்றங்கள் சேமிக்கப்பட்டன; ஒப்புதல் இல்லை: ${x.message}`)); }
    });
  };
  // Saves straight away (no reason asked): every change is listed in the arrival's history and the activity log.
  const run = async fn => { setErr(''); setBusy(true); try { await fn(); } catch (x) { setErr(x.message); window.scrollTo(0, 0); } setBusy(false); };
  const saveFix = () => {
    const vendorId = fixVendor(); if (!vendorId) return;
    run(async () => {
      try { const a = await api(`/veg/arrival-entries/${entry.id}/correct`, 'POST', body(f, rows, vendorId)); ctx.toast(L(`Arrival ${a.no} corrected`, `${a.no} திருத்தப்பட்டது`)); setTried(false); show(a); }
      catch (x) { if (!/sold|moved|written off/i.test(x.message) || !(await addNewLines(vendorId, x))) throw x; }
    });
  };
  // Some of this arrival's stock is already sold, so the server takes no change to its vegetables. A vegetable added on the empty row is then saved
  // as a new arrival of the same farmer and date (its own stock), so nothing already sold is checked. Only when the lines already there are unchanged.
  const addNewLines = async (vendorId, x) => {
    const lineOf = r => JSON.stringify(body(f, [r]).lines[0]), old = new Map(entry.lines.map(l => [l.lineId, lineOf(toLine(l))]));
    const used = rows.filter(r => r.itemId || r.qty || r.rate), added = used.filter(r => !r.lineId), kept = used.filter(r => r.lineId);
    if (!added.length) return false;
    const unchanged = vendorId === entry.vendorId && f.date === entry.date && kept.length === entry.lines.length && kept.every(r => old.get(r.lineId) === lineOf(r));
    if (!unchanged) throw new Error(`${x.message} ${L('To add a vegetable, put the other lines back as they were (or Cancel), then add only the new vegetable and Save correction.', 'புதிய காய்கறி சேர்க்க, மற்ற வரிகளை முன்பு போல வைத்து, புதியதை மட்டும் சேர்க்கவும்.')}`);
    let a = await api('/veg/arrival-entries', 'POST', { ...body(f, added, vendorId), date: entry.date, note: f.note, submit: true });
    if (mayCheck || mayApprove) { try { a = await api(`/veg/arrival-entries/${a.id}/approve`, 'POST', {}); } catch (e) { /* stays submitted, for approval in the register */ } }
    ctx.toast(L(`Stock of ${entry.no} is partly sold: the new vegetable is saved as arrival ${a.no} (same farmer and date)${a.entryStatus === 'approved' ? ', approved' : ', submitted for approval'}`,
      `${entry.no} இருப்பு ஓரளவு விற்கப்பட்டது: புதிய காய்கறி வரவு ${a.no} ஆக சேமிக்கப்பட்டது`));
    setTried(false); nav('/veg/arrival-entry?id=' + a.id);
    return true;
  };
  const customers = custs.data.parties.filter(c => c.active !== false || rows.some(r => r.customerId === c.id)).map(c => ({ value: c.id, label: c.name + (c.place ? ' · ' + c.place : '') + balanceText(c.duePaise) }));
  const qualityOptions = QUALITY.filter(([k]) => k !== 'average' || rows.some(r => r.quality === 'average')).map(([k, en, ta]) => ({ value: k, label: k === 'poor' ? L('Poor (Mudakku)', 'மோசம் (முடக்கு)') : L(en, ta) }));   // Good / Poor: Poor is Mudakku on the bill and the Patti
  const farmerOptions = farmers.data.parties.filter(c => c.active !== false || rows.some(r => r.vendorId === c.id)).map(c => ({ value: c.id, label: partyLabel(c) }));
  // Once the vegetable is chosen, the Farmer choice lists only the farmers who brought it lately (most often first), and "Other farmer…" opens them all.
  const farmersFor = r => { const ids = r.itemId && !r.allFarmers && itemFarmers.data && itemFarmers.data.farmers[r.itemId]; if (!ids || !ids.length) return farmerOptions;
    const byId = new Map(farmerOptions.map(o => [o.value, o])), list = [...ids, ...(r.vendorId && !ids.includes(r.vendorId) ? [r.vendorId] : [])].map(id => byId.get(id)).filter(Boolean);
    return [...list, { value: ALL, label: L('Other farmer… (show all)', 'மற்ற விவசாயி… (அனைவரும்)') }]; };
  // Selling from load stock (the switch on): each line picks the load line it came from: the farmer's lines of that vegetable with something left (earlier days marked).
  const lsOn = !!(loadStock.data && loadStock.data.on), lsRows = loadStock.data ? loadStock.data.rows : [];
  // The latest load invoice date (tomorrow's load written in the evening): an arrival may be dated up to it, never after tomorrow.
  const tmrw = new Date(Date.parse(ctx.data.today + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10), latestLoad = lsRows.reduce((m, x) => (x.date > m && x.date <= tmrw ? x.date : m), ctx.data.today);
  const lsLeft = x => [x.boxes ? `${x.leftBoxes} ${L('boxes', 'பெட்டி')}` : '', x.bags ? `${x.leftBags} ${L('bags', 'பை')}` : '', x.kgMilli && x.leftMilli != null ? `${Math.round(x.leftMilli / 1000)} kg` : '', x.looseMilli ? `${Math.round(x.leftLooseMilli / 100) / 10} kg ${L('loose', 'உதிரி')}` : ''].filter(Boolean).join(' · ');
  // After the vegetable: every farmer's load line of it with something left (like the Retail bill); picking one sets the farmer. An arrival of one farmer
  // already saved (not a new entry) lists only that farmer's lines.
  // The load stock by quality, like two vegetables: Good, and Mudakku (a load line keyed Average or Poor). A row's quality picks which: Good shows the Good lots,
  // Mudakku (Poor or Average) the Mudakku lots; no quality yet (or Rejected): both, Good first.
  const lotClass = x => (gradeQuality(x.grade) === 'poor' ? 'mud' : 'good'), rowClass = r => (r.quality === 'good' ? 'good' : ['poor', 'average'].includes(r.quality) ? 'mud' : '');
  const lotWord = c => (c === 'mud' ? L('MUDAKKU', 'முடக்கு') : L('GOOD', 'நல்லது'));
  const lotsOf = r => { const v = multi || fixing ? '' : f.vendorId; return lsRows.map(x => netOf(x, r)).filter(x => (!v || x.vendorId === v) && !!r.itemId && x.itemId === r.itemId && ((x.hasLeft && anyLeft(x)) || r.load === x.loadId + '|' + x.lineId)); };
  // Under the vegetable: what is left of it in the loads, Good and Mudakku apart (boxes, bags, kg).
  const stockByQuality = r => { const by = { good: { b: 0, g: 0, k: 0 }, mud: { b: 0, g: 0, k: 0 } };
    for (const x of lotsOf(r)) { const t = by[lotClass(x)]; t.b += x.boxes ? x.leftBoxes || 0 : 0; t.g += x.bags ? x.leftBags || 0 : 0; t.k += x.kgMilli && x.leftMilli != null ? x.leftMilli : 0; }
    const w = t => [t.b ? `${t.b} ${L('boxes', 'பெட்டி')}` : '', t.g ? `${t.g} ${L('bags', 'பை')}` : '', t.k ? `${Math.round(t.k / 1000)} kg` : ''].filter(Boolean).join(' · ');
    return ['good', 'mud'].filter(c => w(by[c])).map(c => ({ c, text: w(by[c]) })); };
  const loadsFor = r => { const want = rowClass(r); return lotsOf(r).filter(x => !want || lotClass(x) === want || r.load === x.loadId + '|' + x.lineId)
    .sort((a, b) => (!!a.old - !!b.old) || String(b.date).localeCompare(String(a.date)) || (lotClass(a) === lotClass(b) ? 0 : lotClass(a) === 'good' ? -1 : 1))   // today's first, then yesterday's and older (in red); Good before Mudakku within a day
    .map(x => ({ value: x.loadId + '|' + x.lineId, cls: x.old ? 'old' : '', label: `${lotWord(lotClass(x))} · ${x.old ? (x.ageDays === 1 ? L("Yesterday's · ", 'நேற்றையது · ') : L(`${x.ageDays} days old · `, `${x.ageDays} நாள் · `)) : ''}${x.no}${x.loadNo ? ' (' + x.loadNo + ')' : ''} · ${[x.farmerCode, x.farmer].filter(Boolean).join(' · ')}${gradeText(x.grade)} · ${lsLeft(x)} ${L('left', 'மீதம்')}` })); };
  const lsLine = r => lsRows.find(y => y.loadId + '|' + y.lineId === r.load);
  // The load line's grade in the list (Good and Average lines of the same farmer and vegetable told apart); Poor and Average are Mudakku.
  const gradeText = g => { const t = String(g || '').trim(); return !t ? '' : gradeQuality(t) === 'poor' ? ` · ${t} (${L('Mudakku', 'முடக்கு')})` : ` · ${t}`; };
  // What a load lot has left once the other lines typed on this entry are taken out of it (not saved yet): shown in the list and under the line, so the next line sees it.
  const typedNum = v => Number(String(v == null ? '' : v).trim()) || 0, isLoose = y => { const z = lsLine(y); return !!z && y.loadUnit === 'loose' && z.looseMilli > 0; };
  const netOf = (x, r) => { const k = x.loadId + '|' + x.lineId, mine = rows.filter(y => y.load === k && (!r || y.key !== r.key)), sum = f => mine.reduce((t, y) => t + f(y), 0), cut = (a, b) => (a == null ? a : Math.max(0, Math.round((a - b) * 1000) / 1000));
    return { ...x, leftBoxes: cut(x.leftBoxes, sum(y => (isLoose(y) ? 0 : typedNum(y.trays)))), leftBags: cut(x.leftBags, sum(y => (isLoose(y) ? 0 : typedNum(y.bags)))), leftMilli: cut(x.leftMilli, sum(y => (isLoose(y) ? 0 : Math.round(typedNum(y.qty) * 1000)))), leftLooseMilli: cut(x.leftLooseMilli, sum(y => (isLoose(y) ? Math.round(typedNum(y.qty) * 1000) : 0))) }; };
  const anyLeft = x => { const t = [x.boxes > 0 ? x.leftBoxes : null, x.bags > 0 ? x.leftBags : null, x.kgMilli > 0 ? x.leftMilli : null, x.looseMilli > 0 ? x.leftLooseMilli : null].filter(v => v != null); return !t.length || t.some(v => v > 0); };
  // The buyer stopped buying (owes, no bill for days, nothing paid since): a red note under the buyer; with the stop-billing switch on, not saved.
  const stopped = (stoppedList.data && stoppedList.data.customers || []).reduce((m, c) => m.set(c.customerId, c), new Map()), stopOn = !!(stoppedList.data && stoppedList.data.stopOn);
  const stopMsg = c => (stopOn ? L(`Credit billing is stopped for ${c.customer}: no bill for ${c.daysSinceBill} days, nothing paid since (owes ${inr(c.duePaise)}). Collect a payment first.`, `${c.customer}: கடன் பில் நிறுத்தப்பட்டது; ${c.daysSinceBill} நாட்களாக பில் இல்லை, பணமும் தரவில்லை (நிலுவை ${inr(c.duePaise)}). முதலில் பணம் பெறவும்.`)
    : L(`HIGH ALERT: ${c.customer} stopped buying: no bill for ${c.daysSinceBill} days, nothing paid since (owes ${inr(c.duePaise)}).`, `அவசரம்: ${c.customer} ${c.daysSinceBill} நாட்களாக வாங்கவில்லை, பணமும் தரவில்லை (நிலுவை ${inr(c.duePaise)}).`));
  const firstStopped = () => { if (!stopOn) return ''; const r = rows.find(x => (x.itemId || x.qty) && stopped.has(x.customerId)); return r ? stopMsg(stopped.get(r.customerId)) : ''; };
  // Whole boxes or bags left of a load lot (opened ones are loose kg): none left and loose kg left, a line takes the loose kg.
  const wholeLeft = x => (x.unit === 'box' ? x.leftBoxes || 0 : x.leftBags || 0);
  const lsUnit = r => { const x = lsLine(r); return !x ? '' : r.loadUnit === 'loose' && x.looseMilli > 0 ? 'loose' : x.unit; };
  // Never more than the load lot has left: the boxes, bags and kg of a line taken from a load, less what the other lines here take of the same lot.
  // { trays | bags | qty: left } for each box that is over; shown under the box as it is typed, and the arrival is not saved while one is over.
  const numOf = v => Number(String(v == null ? '' : v).trim()) || 0;
  const lsOver = r => {
    const x = lsLine(r); if (!x) return {};
    const others = rs => rows.filter(y => y.key !== r.key && y.load === r.load).reduce((t, y) => t + rs(y), 0), out = {}, loose = lsUnit(r) === 'loose';
    const check = (k, left, used) => { if (left == null) return; const lf = Math.max(0, Math.round((left - used) * 1000) / 1000); if (numOf(r[k]) > lf) out[k] = lf; };
    if (x.boxes > 0 && !loose) check('trays', x.leftBoxes, others(y => (lsUnit(y) === 'loose' ? 0 : numOf(y.trays))));
    if (x.bags > 0 && !loose) check('bags', x.leftBags, others(y => (lsUnit(y) === 'loose' ? 0 : numOf(y.bags))));
    if (loose) check('qty', x.leftLooseMilli == null ? null : x.leftLooseMilli / 1000, others(y => (lsUnit(y) === 'loose' ? numOf(y.qty) : 0)));
    else if (x.kgMilli > 0 && x.leftMilli != null) check('qty', x.leftMilli / 1000, others(y => (lsUnit(y) === 'loose' ? 0 : numOf(y.qty))));
    return out;
  };
  const overText = (k, lf) => (k === 'trays' ? L(`Only ${lf} boxes left in this lot`, `இந்த லாட்டில் ${lf} பெட்டி மட்டுமே`) : k === 'bags' ? L(`Only ${lf} bags left in this lot`, `இந்த லாட்டில் ${lf} பை மட்டுமே`) : L(`Only ${lf} kg left in this lot`, `இந்த லாட்டில் ${lf} கிலோ மட்டுமே`));
  const overMsg = (r, k) => { const o = lsOver(r); return k in o ? <small className="neg" role="alert" style={{ display: 'block', fontSize: 11.5, lineHeight: 1.25 }}>{overText(k, o[k])}</small> : null; };
  const firstOver = () => { for (const [i, r] of rows.entries()) { const o = lsOver(r), k = Object.keys(o)[0]; if (k) return L(`Line ${i + 1}: `, `வரி ${i + 1}: `) + overText(k, o[k]); } return ''; };
  const shopOf = cid => (custs.data.parties.find(c => c.id === cid) || {}).shopNo || '';
  const chk = arrivalCheck(rows, true, fixing && isAppr), draftChk = arrivalCheck(rows, false), byKey = new Map(chk.lines.map(l => [l.key, l]));
  // Choosing a vegetable on the last row opens a new, empty row: nothing (buyer, farmer, quality or anything else) is copied from the row above.
  // Boxes and Total kg are typed as they are (no kg per box: it is saved as 0).
  const rowsAfter = (rs, i, k, v) => {
    if (k === 'vendorId' && v === ALL) return rs.map((r, j) => (j === i ? { ...r, allFarmers: true } : r));
    if (k === 'load') { const x = lsRows.find(y => y.loadId + '|' + y.lineId === v); if (x) { const gq = gradeQuality(x.grade), n = rs.map((r, j) => (j === i ? { ...r, load: v, loadUnit: wholeLeft(x) <= 0 && x.leftLooseMilli > 0 ? 'loose' : '', itemId: x.itemId, ...(gq && r.quality !== 'rejected' ? { quality: gq } : {}), ...(multi || fixing ? { vendorId: x.vendorId } : {}) } : r)); return i === n.length - 1 ? [...n, blankLine()] : n; } }
    const n = rs.map((r, j) => { if (j !== i) return r; const x = { ...r, [k]: v }; if ((k === 'itemId' || k === 'vendorId') && r.load) { const y = lsRows.find(z => z.loadId + '|' + z.lineId === r.load); if (y && ((k === 'itemId' && y.itemId !== v) || (k === 'vendorId' && y.vendorId !== v))) x.load = ''; } if (k === 'perBox' || k === 'trays') { const t = boxKg(x.perBox, x.trays); if (t !== null) x.qty = t; } return x; });
    if (lsOn && (k === 'quality' || k === 'itemId') && !locked) {   // the quality picks the lot: one of the other quality is let go; the only lot of this quality is taken
      const r = n[i], want = rowClass(r), cur = r.load && lsRows.find(z => z.loadId + '|' + z.lineId === r.load);
      if (cur && want && lotClass(cur) !== want) n[i] = { ...r, load: '', loadUnit: '' };
      if (!n[i].load && want && n[i].itemId) { const only = lotsOf(n[i]).filter(x => lotClass(x) === want); if (only.length === 1) n[i] = { ...n[i], load: only[0].loadId + '|' + only[0].lineId, loadUnit: wholeLeft(only[0]) <= 0 && only[0].leftLooseMilli > 0 ? 'loose' : '', ...(multi || fixing ? { vendorId: only[0].vendorId } : {}) }; }
    }
    if (i === n.length - 1 && k === 'itemId' && v) return [...n, blankLine()];
    return n;
  };
  // A correction: an arrival is one farmer's, so a farmer chosen on any row (picked, or with a load line of another farmer) is the whole arrival's farmer: every
  // row takes it, and a row's load line of the old farmer is let go (choose that row's lot of the new farmer's load again).
  const setRow = (i, k, v) => setRows(rs => {
    const n = rowsAfter(rs, i, k, v), to = n[i] && n[i].vendorId;
    if (!fixing || !to || (rs[i] && rs[i].vendorId === to)) return n;
    return n.map((r, j) => { if (j === i || r.vendorId === to) return r; const y = r.load && lsRows.find(z => z.loadId + '|' + z.lineId === r.load); return { ...r, vendorId: to, ...(y && y.vendorId !== to ? { load: '', loadUnit: '' } : {}) }; });
  });
  const farmerName = id => { const p = farmers.data.parties.find(x => x.id === id); return p ? p.name : ''; };
  const addFarmer = i => addPartySheet(ctx, 'supplier', p => { farmers.reload(); if (p && p.id) setRow(i, 'vendorId', p.id); });
  const addCustomer = i => addPartySheet(ctx, 'customer', p => { custs.reload(); if (p && p.id) setRow(i, 'customerId', p.id); });
  const save = async submit => {
    setTried(true); setErr(''); setSaved([]); setFails([]);
    if (!multi && !f.vendorId) { setErr(L('Choose the vendor (farmer), or + Add Farmer', 'விவசாயியைத் தேர்வு செய்யவும்')); return; }
    const problems = submit ? chk.errors : draftChk.errors;
    if (problems.length) { setErr(problems[0]); return; }
    if (firstOver()) { setErr(firstOver()); return; }
    if (firstStopped()) { setErr(firstStopped()); return; }
    const used = multi ? rows.filter(r => r.itemId || r.qty || r.rate) : [];
    const noFarmer = multi ? used.findIndex(r => !r.vendorId) : -1;
    if (noFarmer >= 0) { setErr(L(`Line ${noFarmer + 1}: choose the farmer, or + Add Farmer`, `வரி ${noFarmer + 1}: விவசாயியைத் தேர்வு செய்யவும்`)); return; }
    const groups = multi ? splitByFarmer(rows) : [];
    if (submit && !window.confirm(multi && groups.length > 1 ? L(`Submit for approval? ${groups.length} arrivals will be made, one for each farmer.`, `ஒப்புதலுக்கு அனுப்பவா? ஒவ்வொரு விவசாயிக்கும் ஒரு வரவு (${groups.length}) உருவாகும்.`) : L('Submit this arrival for approval? After this the counter cannot change it.', 'ஒப்புதலுக்கு அனுப்பவா? அதன் பிறகு மாற்ற முடியாது.'))) return;
    setBusy(true);
    const made = [];
    try {
      if (entry) {
        let a = await api('/veg/arrival-entries/' + entry.id, 'PUT', body(f, rows)); if (submit) a = await api(`/veg/arrival-entries/${entry.id}/submit`, 'POST', {});
        made.push(a); nav('/veg/arrival-entry', { replace: true });
      } else {
        // One arrival per farmer, every farmer tried (one farmer's problem never stops the others). The farmers saved are taken off the form; those not saved stay,
        // with the reason for each shown at the top, to correct and save again.
        const failed = [];
        for (const g of groups) {
          try { made.push(await api('/veg/arrival-entries', 'POST', { ...body(f, g.rows, g.vendorId), submit })); }
          catch (x) { failed.push({ vendorId: g.vendorId, name: farmerName(g.vendorId) || L('No farmer', 'விவசாயி இல்லை'), count: g.rows.length, message: x.message }); }
        }
        if (failed.length) {
          const left = new Set(failed.map(x => x.vendorId));
          setRows([...rows.filter(r => left.has(r.vendorId) && (r.itemId || r.qty || r.rate)), blankLine()]);
          setSaved(made); setBusy(false); setFails(failed); window.scrollTo(0, 0);
          setErr(L(`${failed.length} farmer(s) NOT saved: ${failed.map(x => x.name).join(', ')}. Their vegetables are still on the form.`, `${failed.length} விவசாயிகள் சேமிக்கப்படவில்லை: ${failed.map(x => x.name).join(', ')}.`));
          return;
        }
      }
      setSaved(made); setTried(false);
      const cashMade = made.flatMap(m => m.cashBills || []);
      ctx.toast(submit ? L(`${made.map(m => m.no).join(', ')} submitted${cashMade.length ? ` · Paid bill ${cashMade.map(i => i.invoiceNo).join(', ')} made` : ''}`, `${made.map(m => m.no).join(', ')} அனுப்பப்பட்டது`) : L(`${made.map(m => m.no).join(', ')} saved as draft`, `${made.map(m => m.no).join(', ')} வரைவாக சேமிக்கப்பட்டது`));
      // Ready for the next arrival at once.
      setEntry(null); setF(x => ({ vendorId: '', note: '', date: x.date })); setRows([blankLine()]);
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  return (
    <form className="varrival" onSubmit={e => { e.preventDefault(); save(false); }} onKeyDown={enterNext}>
      <BackLink backLabel={L('‹ Back', '‹ பின்செல்')} className="fback" to="/veg/arrival-register">‹ {L('Back', 'பின்செல்')}</BackLink>   {/* the page it was opened from; the register when opened directly */}
      <FinHead title={entry && fixing ? `${L('Arrival entry', 'வரவு பதிவு')} · ${L('editing', 'திருத்தம்')} ${entry.no}` : entry ? `${L('Arrival', 'வரவு')} ${entry.no}` : L('Arrival entry', 'வரவு பதிவு')}
        sub={entry ? `${dateText(entry.date)} · ${entry.time || ''}${entry.createdBy ? ` · ${L('entered by', 'பதிவு செய்தவர்')} ${entry.createdBy}` : ''}${entry.createdAt ? ` ${L('on', '')} ${enteredAt(entry.createdAt)}` : ''}` : L(`${dateText(f.date)} · the arrival number and time are given when it is saved`, `${dateText(f.date)} · சேமிக்கும்போது எண் கிடைக்கும்`)}>
        {entry && <Status s={entry.status === 'cancelled' ? 'discarded' : entry.entryStatus} />}
        {entry && mayCheck && isSub && !fixing && <button type="button" className="btn pri" disabled={asked || busy} title={asked ? L('Answer the counter\'s request first', 'முதலில் கோரிக்கைக்கு பதில் தரவும்') : ''} onClick={() => acts.approve(pricesOf(rows))}>{L('Approve', 'ஒப்புதல்')}</button>}
        {entry && ((isSub && (mayCheck || ownToday)) || (isAppr && mayApprove)) && !fixing && <button type="button" className="btn" onClick={startFix}>{L('Correct…', 'திருத்து…')}</button>}
        {entry && live && entry.entryStatus !== 'draft' && !fixing && can(ctx, 'veg', 'vegpurchase', 'vegsell', 'vegdesk') && <button type="button" className="btn" onClick={() => sendTraysToFarmer(ctx, entry)}>{L('Send trays to farmer', 'விவசாயிக்கு தட்டுகள் அனுப்பு')}</button>}
        {entry && isAppr && !fixing && can(ctx, ...BILL) && entry.lines.some(l => !l.billStatus) && <button type="button" className="btn pri" onClick={() => nav('/veg/arrival-billing?arrival=' + entry.id)}>{L('Bill', 'பில் செய்')}</button>}
        {entry && isAppr && !fixing && entry.lines.some(l => !l.billStatus && !l.paidPattiId) && can(ctx, 'veg', 'vegpurchase') && <button type="button" className="btn" title={L('Pay the farmer now at the arrival price; the shops are billed later as usual (not paid to the farmer again)', 'இப்போதே வரவு விலையில் பட்டி; கடைகளுக்கு பின்னர் பில்')}
          onClick={() => nav(`/veg/farmer-patti?vendorId=${entry.vendorId}&arrivals=${entry.id}`)}>{L('Patti now (bill later)', 'இப்போது பட்டி (பில் பின்னர்)')}</button>}
        {entry && entry.lines.some(l => l.billStatus === 'billed' && !l.pattiNo) && can(ctx, 'veg', 'vegpurchase') && <button type="button" className="btn" onClick={() => nav(`/veg/farmer-patti?vendorId=${entry.vendorId}&arrivals=${entry.id}`)}>{L('Make Patti', 'பட்டி செய்')}</button>}
        {entry && mayApprove && isAppr && !fixing && !entry.lines.some(l => l.billStatus) && <button type="button" className="btn ghost" onClick={acts.unapprove}>{L('Undo approval', 'ஒப்புதல் ரத்து')}</button>}
        {entry && mayEnter && !mayApprove && (isSub || isAppr) && !asked && <button type="button" className="btn" onClick={acts.ask}>{L('Ask for correction', 'திருத்தம் கேள்')}</button>}
        {entry && mayApprove && live && entry.entryStatus !== 'draft' && !fixing && <button type="button" className="btn ghost" onClick={() => deleteWithLinks(ctx, { kind: 'arrival', id: entry.id, no: entry.no, onDone: () => nav('/veg/arrival-register') })}>{L('Delete', 'நீக்கு')}</button>}
        {entry && mayEnter && !mayApprove && (isSub || isAppr) && !entry.lines.some(l => l.billStatus) && !arrReq.open && <button type="button" className="btn ghost" onClick={() => deleteOwnOrAsk(ctx, { kind: 'arrival', id: entry.id, no: entry.no, own: ownToday(ctx, entry.createdBy, entry.date), onDone: () => { arrReq.reload(); if (ownToday(ctx, entry.createdBy, entry.date)) nav('/veg/arrival-entry'); } })}>{ownToday(ctx, entry.createdBy, entry.date) ? L('Delete', 'நீக்கு') : L('Request delete', 'நீக்கக் கேள்')}</button>}
        {entry && arrReq.open && <span className="sub">{L('Waiting for the admin: delete asked', 'அட்மினுக்காக காத்திருக்கிறது')}</span>}
      </FinHead>
      {entry && entry.status === 'cancelled' && (() => { const h = [...(entry.history || [])].reverse().find(x => x.kind === 'discarded');
        return <div className="panel" role="alert" style={{ borderColor: 'var(--bad, #b42318)', borderWidth: 2 }}>
          <b style={{ color: 'var(--bad, #b42318)', fontSize: 17 }}>{L(`This arrival was deleted`, `இந்த வரவு நீக்கப்பட்டது`)}</b>
          <span className="sub"> · {L('by', 'நீக்கியவர்')} <b>{entry.cancelledBy || (h && h.by) || '?'}</b>{h && h.at ? ` · ${new Date(h.at).toLocaleString('en-IN')}` : ''}</span>
          <p style={{ margin: '6px 0' }}>{L('Reason', 'காரணம்')}: {entry.cancelReason || (h && h.reason) || '—'}</p>
          {isVegAdmin() && <button type="button" className="btn pri" onClick={() => restoreArrival(ctx, entry, show)}>{L('Restore this arrival', 'இந்த வரவை மீட்டெடு')}</button>}
        </div>; })()}
      {asked && <div className="panel" role="status" style={{ borderColor: 'var(--gold, #b7791f)' }}>
        <b>{L('Correction asked', 'திருத்தம் கேட்கப்பட்டது')}</b> <span className="sub">· {entry.correctionRequest.by} · {new Date(entry.correctionRequest.at).toLocaleString('en-IN')}</span>
        <p style={{ margin: '6px 0' }}>{entry.correctionRequest.reason}</p>
        {(isSub ? mayCheck : mayApprove) && <div className="acts">{!fixing && <button type="button" className="btn sm" onClick={startFix}>{L('Correct…', 'திருத்து…')}</button>}
          <button type="button" className="btn sm ghost" onClick={acts.dismiss}>{L('Answer without a change', 'மாற்றாமல் பதில்')}</button></div>}</div>}
      {pricing && <div className="panel" role="status" style={{ borderColor: 'var(--gold, #b7791f)' }}>
        <b>{L('Check the list: correct the kg and enter the prices', 'பட்டியலைச் சரிபார்த்து கிலோ, விலை பதிவு செய்யவும்')}</b>
        <span className="sub"> · {L('The counter gives only the receiving and delivery. Correct the kg where needed and enter the price of each vegetable, then Approve.', 'கவுண்டர் வரவு, விநியோகம் மட்டும் பதிவு செய்யும். ஒவ்வொரு காய்க்கும் விலை பதிவு செய்து ஒப்புதல் தரவும்.')}</span>
        <div className="acts"><button type="button" className="btn sm" onClick={() => acts.savePrices(pricesOf(rows))}>{L('Save kg & prices', 'கிலோ, விலையை சேமி')}</button></div></div>}
      {fails.length > 0 && !entry && <div className="panel" role="alert" style={{ borderColor: 'var(--bad, #b42318)', borderWidth: 2 }}>
        <b style={{ color: 'var(--bad, #b42318)', fontSize: 17 }}>{L(`Not saved: ${fails.length} farmer(s)`, `சேமிக்கப்படவில்லை: ${fails.length} விவசாயிகள்`)}</b>
        <ul style={{ margin: '6px 0' }}>{fails.map(x => <li key={x.vendorId || '-'}><b>{x.name}</b> ({x.count} {L('vegetables', 'காய்கறிகள்')}): {x.message}</li>)}</ul>
        <span className="sub">{L('Their vegetables are still below. Correct them and save again. The other farmers were saved.', 'அவற்றின் காய்கறிகள் கீழே உள்ளன. திருத்தி மீண்டும் சேமிக்கவும்.')}</span>
        <button type="button" className="btn sm ghost" style={{ marginLeft: 8 }} onClick={() => setFails([])}>{L('Close', 'மூடு')}</button></div>}
      {restored > 0 && !entry && <div className="panel" role="status" style={{ borderColor: 'var(--gold, #b7791f)', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <b>{L(`${restored} vegetable(s) not saved yet were brought back from this browser.`, `சேமிக்காத ${restored} காய்கறிகள் மீட்கப்பட்டன.`)}</b>
        <span className="sub">{L('Check them, then Save as draft or Submit arrival.', 'சரிபார்த்து சேமிக்கவும்.')}</span>
        <button type="button" className="btn sm ghost" onClick={() => { if (window.confirm(L('Clear these unsaved vegetables?', 'சேமிக்காதவற்றை அழிக்கவா?'))) { setRows([blankLine()]); setRestored(0); } }}>{L('Clear them', 'அழி')}</button>
        <button type="button" className="btn sm" onClick={() => setRestored(0)}>{L('OK', 'சரி')}</button></div>}
      {saved.length > 0 && <div className="panel" role="status" style={{ borderColor: 'var(--good, #1f7a4d)' }}>
        {saved.map(a => <div key={a.id} style={{ margin: '4px 0' }}><p style={{ margin: 0 }}><b className="pos">✓ {a.entryStatus === 'billed' ? L(`Arrival ${a.no}: CASH BILL made`, `வரவு ${a.no}: CASH BILL செய்யப்பட்டது`) : a.entryStatus === 'submitted' ? L(`Arrival ${a.no} submitted for approval`, `வரவு ${a.no} ஒப்புதலுக்கு அனுப்பப்பட்டது`) : L(`Arrival ${a.no} saved as draft`, `வரவு ${a.no} வரைவாக சேமிக்கப்பட்டது`)}</b>
          <span className="sub"> · {a.vendor ? a.vendor.name : ''} · {kg(a.totalMilli)}{priceUser && a.valuePaise > 0 ? ' · ' + inr(a.valuePaise) : ''} · </span><Link to={'/veg/arrival-entry?id=' + a.id}>{L('Open it', 'திற')}</Link></p>
          {/* CASH BILL lines are billed as soon as the arrival is submitted (no approval, no Billing): their bills, to open and print. */}
          {(a.cashBills || []).map(i => <p key={i.id} style={{ margin: '2px 0 0 18px' }}><b className="pos">✓ {L('Paid bill', 'செலுத்திய பில்')} {i.invoiceNo}</b> <span className="sub">· {inr(i.totalPaise)}{i.arrivalNo && i.arrivalNo !== a.no ? ` · ${L('arrival', 'வரவு')} ${i.arrivalNo}` : ''} · </span>
            <Link to={'/veg/invoices/' + i.id + '?print=1'}>{L('Open & print', 'திற / அச்சிடு')}</Link></p>)}
          {a.cashBillNote && <p className="neg" style={{ margin: '2px 0 0 18px' }}>{a.cashBillNote}</p>}</div>)}</div>}
      <div className="panel">
        <div className="grid g2">
          {multi || fixing ? null : locked || stockFixed ? <div className="field">{L('Vendor (farmer)', 'விவசாயி')}<b>{entry.vendor ? `${entry.vendor.shopNo ? entry.vendor.shopNo + ' · ' : ''}${entry.vendor.name}` : ''}</b></div>
            : <PartyPicker ctx={ctx} kind="supplier" value={f.vendorId} onChange={v => setF(x => ({ ...x, vendorId: v }))} label={L('Vendor (farmer)', 'விவசாயி')} />}
          {(!entry || isDraft || fixing) ? <label className="field">{L('Arrival date', 'வரவு தேதி')}<input type="date" value={f.date} max={latestLoad} title={fixing && anyBilled ? L('Some of it is billed: its bills, the money received with them and its stock move to the new date too', 'பில் செய்யப்பட்டது: பில், பெற்ற பணம், இருப்பு புதிய தேதிக்கு மாறும்') : ''} onChange={e => setF(x => ({ ...x, date: e.target.value || ctx.data.today }))} />
            {(!entry || isDraft) && latestLoad > ctx.data.today && f.date !== latestLoad && <button type="button" className="btn sm" style={{ marginTop: 4 }} onClick={() => setF(x => ({ ...x, date: latestLoad }))}>{L(`Enter ${dateText(latestLoad)}'s load`, `${dateText(latestLoad)} லோடு பதிவு`)}</button>}
            {f.date > ctx.data.today && <small className="sub" style={{ color: 'var(--bad, #b42318)' }}>{L("Tomorrow's load: this arrival is dated tomorrow", 'நாளைய லோடு: இந்த வரவு நாளைய தேதி')}</small>}
            {f.date < ctx.data.today && <small className="sub" style={{ color: 'var(--bad, #b42318)' }}>{L('An earlier day: the Super Admin or Vegetable Admin can save it; others need a past-date approval for this date.', 'முந்தைய நாள்: சூப்பர் அட்மின் அல்லது ஒப்புதல் தேவை.')}</small>}</label>
            : <div className="field">{L('Arrival date', 'வரவு தேதி')}<b>{dateText(entry.date)}</b></div>}
        </div>
      </div>
      <div className="panel varows">
        {locked && entry && isAppr && mayApprove && <button type="button" className="vedit-hit no-print" onClick={startFix} title={L('Click to edit this arrival', 'திருத்த கிளிக் செய்யவும்')} aria-label={L('Edit this arrival', 'திருத்து')} />}
      {rows.map((r, i) => { const l = byKey.get(r.key), last = i === rows.length - 1 && !r.itemId && !r.qty && !r.rate, el = entry && entry.lines.find(x => x.lineId === r.lineId);
        // The line's bill and Patti: beside its number on a wide screen (one line per vegetable), at the end of its second row otherwise (not over the Bags box).
        const tags = <>{el && el.billStatus === 'billed' ? <Link className="fbadge good" to={'/veg/invoices/' + el.invoiceId}>{el.invoiceNo}</Link> : el && el.billStatus === 'not_billed' ? <span className="fbadge mute" title={el.billNote}>{L('Not billed', 'பில் இல்லை')}</span> : null}
          {el && el.pattiNo ? <Link className="fbadge info" to={'/veg/pattis/' + el.pattiId}>{el.pattiNo}</Link> : null}</>;
        return (
        <div className={'varow' + (last ? ' vnext' : '') + (showPrice ? '' : ' noprice') + (multi || fixing ? ' vmulti' : '')} key={r.key}>
          <div className="vno">{i + 1}<span className="vno-tags">{tags}</span></div>
          <div className="va-a"><div className="field vbuyer">{L('Buyer (shop, optional)', 'வாங்குபவர் (விருப்பம்)')}
            <div className="vpick"><SearchSelect L={L} value={r.customerId} options={customers} onChange={v => setRow(i, 'customerId', v)} ariaLabel={`Buyer ${i + 1}`} placeholder={L('Shop no. or name…', 'கடை எண் அல்லது பெயர்…')} disabled={locked} tabPicks typeToPick />
              {!locked && can(ctx, 'veg', 'vegsell', 'vegcounterparty', 'vegdesk') && <button type="button" className="vplus" tabIndex={-1} title={L('Add Customer', 'வாடிக்கையாளர் சேர்')} aria-label={L('Add Customer', 'வாடிக்கையாளர் சேர்')} onClick={() => addCustomer(i)}>+</button>}</div>
            {!locked && stopped.has(r.customerId) && <small className="neg" role="alert" style={{ display: 'block', fontSize: 11.5, lineHeight: 1.25, fontWeight: 600, maxWidth: 260 }}>{stopMsg(stopped.get(r.customerId))}</small>}</div>
          <div className="vitem"><ItemPicker ctx={ctx} items={items.data.items} value={r.itemId} onChange={v => setRow(i, 'itemId', v)} label={L('Vegetable', 'காய்கறி')} ariaLabel={`Vegetable ${i + 1}`} disabled={locked || stockFixed} tabPicks />
            {lsOn && <div className="vload" style={{ marginTop: 4 }}><SearchSelect L={L} value={r.load || ''} options={loadsFor(r)} onChange={v => setRow(i, 'load', v)} ariaLabel={`Load ${i + 1}`} placeholder={!r.itemId ? L('Choose the vegetable first', 'முதலில் காய்கறி') : loadsFor(r).length ? L('Load invoice · farmer…', 'லோடு · விவசாயி…') : L('No load has this vegetable left', 'இந்த காய்கறி லோடில் இல்லை')} disabled={locked} tabPicks />
              {!locked && r.itemId && !r.load && stockByQuality(r).length > 0 && <small className="sub" style={{ display: 'block' }}>{L('Load stock', 'லோடு இருப்பு')}: {stockByQuality(r).map(({ c, text }) => <span key={c} style={{ marginRight: 8 }}><span className={'fbadge ' + (c === 'mud' ? 'gold' : 'good')} style={{ fontSize: 11, padding: '0 6px' }}>{lotWord(c)}</span> <b>{text}</b></span>)}</small>}
              {!locked && lsLine(r) && <small className="sub" style={{ display: 'block' }}><span className={'fbadge ' + (lotClass(lsLine(r)) === 'mud' ? 'gold' : 'good')} style={{ fontSize: 11, padding: '0 6px' }}>{lotWord(lotClass(lsLine(r)))}</span> {L('Left after this line', 'இந்த வரிக்குப் பின் மீதம்')}: <b>{lsLeft(netOf(lsLine(r)))}</b></small>}
              {r.load && (lsLine(r) || {}).looseMilli > 0 && ['bag', 'box'].includes((lsLine(r) || {}).unit) && <select aria-label={`Load unit ${i + 1}`} value={r.loadUnit === 'loose' ? 'loose' : ''} disabled={locked} onChange={e => setRow(i, 'loadUnit', e.target.value)} style={{ marginTop: 4 }}>{lsLine(r).unit === 'box' ? <><option value="">{L('Whole boxes', 'முழு பெட்டிகள்')}</option><option value="loose">{L('Loose kg (opened boxes)', 'உதிரி கிலோ (திறந்த பெட்டிகள்)')}</option></> : <><option value="">{L('Whole bags', 'முழு பைகள்')}</option><option value="loose">{L('Loose kg (opened bags)', 'உதிரி கிலோ (திறந்த பைகள்)')}</option></>}</select>}
              {r.load && <small className="sub" style={{ fontSize: 12, lineHeight: 1.3 }}>{lsUnit(r) === 'loose' ? L('Total kg is taken from the loose kg', 'மொத்த கிலோ உதிரியிலிருந்து') : lsUnit(r) === 'bag' ? L('Enter the bags: they are taken from the load', 'பைகளை உள்ளிடவும்') : lsUnit(r) === 'kg' ? L('The kg is taken from the load', 'கிலோ சரக்கிலிருந்து') : L('Enter the boxes: they are taken from the load', 'பெட்டிகளை உள்ளிடவும்')}</small>}</div>}</div>
          <label className="field">{L('Boxes', 'பெட்டி')}<input aria-label={`Trays ${i + 1}`} inputMode="numeric" value={r.trays} disabled={locked} className={'trays' in lsOver(r) ? 'over' : ''} onChange={e => setRow(i, 'trays', e.target.value)} />{overMsg(r, 'trays')}</label>
          <label className="field">{L('Bags', 'பைகள்')}<input aria-label={`Bags ${i + 1}`} inputMode="numeric" value={r.bags} disabled={locked} className={'bags' in lsOver(r) ? 'over' : ''} onChange={e => setRow(i, 'bags', e.target.value)} />{overMsg(r, 'bags')}</label>
          <label className="field">{L('Total kg', 'மொத்த கிலோ')}<input aria-label={`Kg ${i + 1}`} inputMode="decimal" value={r.qty} disabled={(locked && !pricing) || stockFixed} className={'qty' in lsOver(r) ? 'over' : ''} onChange={e => setRow(i, 'qty', e.target.value)} />{overMsg(r, 'qty')}</label>
          {showPrice && <label className="field">{L('Price ₹/kg', 'விலை')}<input aria-label={`Price ${i + 1}`} inputMode="decimal" value={r.rate} disabled={locked && !pricing} onChange={e => setRow(i, 'rate', e.target.value)} /></label>}
          {(multi || fixing) && <div className="field vbuyer vfarmer">{L('Farmer', 'விவசாயி')}
            <div className="vpick"><SearchSelect L={L} value={r.vendorId} options={farmersFor(r)} onChange={v => setRow(i, 'vendorId', v)} ariaLabel={`Farmer ${i + 1}`} placeholder={L('Code or name…', 'குறியீடு அல்லது பெயர்…')} disabled={false} tabPicks typeToPick />
              {can(ctx, 'veg', 'vegpurchase', 'vegcounterparty', 'vegdesk') && <button type="button" className="vplus" tabIndex={-1} title={L('Add Farmer', 'விவசாயி சேர்')} aria-label={L('Add Farmer', 'விவசாயி சேர்')} onClick={() => addFarmer(i)}>+</button>}</div></div>}
          {showPrice && <div className="field">{L('Value', 'மதிப்பு')}<b className="num">{l && l.valuePaise ? inr(l.valuePaise) : '–'}</b></div>}
          <div className="field">{L('Quality', 'தரம்')}
            <SearchSelect L={L} value={r.quality} options={qualityOptions} onChange={v => setRow(i, 'quality', v)} ariaLabel={`Quality ${i + 1}`} placeholder={L('Choose…', 'தேர்வு…')} disabled={locked} tabPicks typeToPick /></div></div>
          <div className="va-b"><label className="field">{L('Trays issued', 'கொடுத்த தட்டு')}<input aria-label={`Trays issued ${i + 1}`} title={L('Trays issued to the buyer', 'வாங்குபவருக்கு கொடுத்த தட்டு')} inputMode="numeric" value={r.traysIssued || ''} disabled={locked} onChange={e => setRow(i, 'traysIssued', e.target.value)} /></label>
          <label className="field">{L('Trays returned', 'திரும்பிய தட்டு')}<input aria-label={`Returns ${i + 1}`} title={L('Trays returned by the buyer', 'திரும்பிய தட்டு')} inputMode="numeric" value={r.returns} disabled={locked} onChange={e => setRow(i, 'returns', e.target.value)} /></label>
          <label className="field">{L('Rejected kg', 'நிராகரிப்பு')}<input aria-label={`Rejected kg ${i + 1}`} inputMode="decimal" value={r.rejected} disabled={locked || stockFixed}
            placeholder={r.quality === 'rejected' ? L('all', 'முழுவதும்') : '0'} onChange={e => setRow(i, 'rejected', e.target.value)} /></label>
          {/* Payment mode: paid now by cash / UPI / bank / other (billed at once, settled on the buyer's own account; with no buyer it is a CASH BILL), or billed later. */}
          <label className="field vcashpay">{L('Payment', 'செலுத்துதல்')}<select aria-label={`Payment ${i + 1}`} value={r.cashPayMode || ''} disabled={locked} onChange={e => setRow(i, 'cashPayMode', e.target.value)}>
            <option value="">{r.customerId ? L('Credit (bill to the buyer)', 'கடன் (வாங்குபவருக்கு பில்)') : L('Bill later', 'பின்னர் பில்')}</option>
            {MODES.map(([v, en, ta]) => <option key={v} value={v}>{L(`Paid now · ${en}`, `இப்போது செலுத்தியது · ${ta}`)}</option>)}</select></label>
          {el && (el.billStatus || el.pattiNo) && <div className="vtags">{tags}</div>}</div>
          <div className="vdel">{!locked && !stockFixed && !last && !billedLine(r) && <button type="button" className="btn sm ghost" aria-label={`Remove vegetable ${i + 1}`} onClick={() => setRows(rs => (rs.length > 1 ? rs.filter((_, j) => j !== i) : [blankLine()]))}>✕</button>}</div>
        </div>); })}
      {locked && !fixing && (isAppr ? mayApprove : isSub && (mayCheck || ownToday)) && <p className="note" style={{ margin: '6px 0 0' }}>{L('To change anything here (buyer, vegetable, kg, price, quality, trays), click a box (or press Correct… at the top): the boxes open, then Save correction.', 'மாற்ற மேலே உள்ள திருத்து… அழுத்தவும்.')}</p>}
      {!locked && !stockFixed && <p className="note" style={{ margin: '6px 0 0' }}>{fixing ? (isAppr && anyBilled
        ? L('Some of it is billed: a billed line (marked with its bill) can change its kg, price, vegetable, rejected kg and buyer too, and its bill, stock and the farmer\'s Patti follow; a new buyer takes the line off its bill and bills it to them on the same date. A wrong date can be corrected too: its bills, the money received with them (a CASH BILL) and its stock move to the new date (not while any of it is in a farmer\'s Patti, sold on Retail bills or returned); the farmer changes for the whole arrival (every row) while no farmer Patti pays for it. Then Save correction.', 'பில் செய்த வரியையும் மாற்றலாம் (கிலோ, விலை, காய்கறி, வாங்குபவர்); பில்லும் மாறும். காரணத்துடன் சேமிக்கவும்.')
        : isAppr
        ? L('Change anything, add a vegetable on the empty row or ✕ one out, then Save correction. A change of the farmer, a vegetable or the kg remakes its stock (not once some of it is sold or moved; a vegetable added then is saved as a new arrival of the same farmer and date). Enter moves along the line as on Arrival entry.', 'எதையும் மாற்றலாம்; காலி வரியில் காய்கறி சேர்க்கலாம். காரணத்துடன் சேமிக்கவும். விவசாயி, காய்கறி, கிலோ மாற்றினால் இருப்பு புதிதாக அமையும்.')
        : L('Change anything, add a vegetable on the empty row or ✕ one out, then Save correction. Enter moves along the line as on Arrival entry.', 'எதையும் மாற்றலாம்; காலி வரியில் காய்கறி சேர்க்கலாம். காரணத்துடன் சேமிக்கவும்.'))
        : multi ? L('Choose the buyer (or leave it empty: the vegetable then goes into stock, for a Retail bill, Billing to a shop chosen there, or the farmer\'s Patti), type the vegetable number or name, then Enter moves along the line (boxes, bags, total kg, price, farmer, quality, trays issued, trays returned, rejected, payment) and on to the next row. With no buyer, Payment can make it a CASH BILL: it is billed (paid now) as soon as you submit, with no approval. One arrival is made for each farmer when you save; the admin approves each and can change the kg, price and anything else.', 'வாங்குபவரைத் தேர்வு செய்து, காய்கறி எண் அல்லது பெயரை தட்டச்சு செய்து Enter அழுத்தவும். சேமிக்கும்போது ஒவ்வொரு விவசாயிக்கும் ஒரு வரவு உருவாகும்; அட்மின் ஒப்புதல் தந்து கிலோ, விலை மாற்றலாம்.') : L('Choose the buyer, type the vegetable number or name, then Enter moves along the line (boxes, bags, total kg, price, quality, trays issued, trays returned, rejected) and on to the next row.', 'வாங்குபவரைத் தேர்வு செய்து, காய்கறி எண் அல்லது பெயரை தட்டச்சு செய்து Enter அழுத்தவும்.')}</p>}
      </div>
      {(err || (tried && chk.errors.length > 0)) && <div className="alert" role="alert">{err || chk.errors[0]}</div>}
      <div className="vstick">
        <span className="sub">{chk.lines.length} {L('vegetables', 'காய்கறிகள்')} · {L('total', 'மொத்தம்')} <b className="num">{kg(chk.qtyMilli)}</b>{(() => { const sum = k => chk.lines.reduce((s, l) => s + (Number.isInteger(Number(l[k])) && Number(l[k]) > 0 ? Number(l[k]) : 0), 0);
          return [['trays', 'boxes', 'பெட்டி'], ['bags', 'bags', 'பைகள்'], ['traysIssued', 'trays issued', 'கொடுத்த தட்டு'], ['returns', 'trays returned', 'திரும்பிய தட்டு']].map(([k, en, ta]) => { const t = sum(k); return t ? <span key={k}> · <b className="num">{t}</b> {L(en, ta)}</span> : null; }); })()}{showPrice && <> · <b className="num">{inr(chk.valuePaise)}</b></>}</span>
        {fixing && <div className="acts">
          <button type="button" className="btn big" onClick={() => show(entry)}>{L('Cancel', 'ரத்து')}</button>
          <button type="button" className={'btn big' + (isSub && mayCheck ? '' : ' pri')} disabled={busy} onClick={saveFix}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save correction', 'திருத்தத்தை சேமி')}</button>
          {isSub && mayCheck && <button type="button" className="btn pri big" disabled={asked || busy} title={asked ? L('Answer the counter\'s request first', 'முதலில் கோரிக்கைக்கு பதில் தரவும்') : ''} onClick={approveFix}>{L('Approve', 'ஒப்புதல்')}</button>}
        </div>}
        {!locked && !fixing && mayEnter && <div className="acts">
          <button className="btn big" disabled={busy}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save as draft', 'வரைவாக சேமி')}</button>
          <button type="button" className="btn pri big" disabled={busy} onClick={() => save(true)}>{L('Submit arrival', 'வரவை அனுப்பு')}</button>
        </div>}
      </div>
      {entry && entry.pattis && entry.pattis.length > 0 && <div className="panel"><h2>{L("Farmer's Patti", 'விவசாயி பட்டி')}</h2>
        {entry.pattis.map(p => <p key={p.id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', margin: '6px 0' }}><Link to={'/veg/pattis/' + p.id}><b>{p.pattiNo}</b></Link><span className="sub">{dateText(p.date)}</span>
          <span>{L('Net', 'நிகர')} <b className="num">{inr(p.netPayablePaise)}</b></span>{p.advancePaise > 0 && <span className="sub">{L('advance collected', 'முன்பணம்')} {inr(p.advancePaise)}</span>}
          <span className="sub">{L('paid', 'செலுத்தியது')} {inr(p.paidPaise)}</span><span>{L('balance', 'மீதி')} <b className="num">{inr(p.balancePaise)}</b></span><PayStatus s={p.payStatus} L={L} /></p>)}</div>}
      {entry && entry.history && entry.history.length > 0 && <div className="panel"><h2>{L('History', 'வரலாறு')}</h2>
        <ul className="vhist">{[...entry.history].reverse().map((h, i) => <li key={i}><b>{HISTORY[h.kind] ? L(...HISTORY[h.kind]) : h.kind}</b> <span className="sub">· {h.by} · {new Date(h.at).toLocaleString('en-IN')}</span>
          {h.reason && <div>{L('Reason', 'காரணம்')}: {h.reason}</div>}{h.changes && h.changes.length > 0 && <ul>{h.changes.map((c, j) => <li key={j}>{c}</li>)}</ul>}</li>)}</ul></div>}
    </form>
  );
}

// The arrival register: one row per vegetable, with filters; a draft can be finished, submitted or discarded from here.
// The register lists lines (one per vegetable); an arrival is shown once, its vegetables inside, with the weight, value, trays and returns added up.
// Boxes sold of a line: all its boxes once billed (Billing), else those sold on Retail bills; boxes left: the rest, while it is still to be sold.
const soldBoxesOf = r => (r.billStatus === 'billed' ? r.trays || 0 : Math.min(r.trays || 0, r.soldBoxes || 0)), boxesLeftOf = r => (r.billStatus || r.status === 'discarded' ? 0 : Math.max(0, (r.trays || 0) - soldBoxesOf(r)));
const byArrival = rows => { const m = new Map(); for (const r of rows) { const a = m.get(r.id) || { ...r, lines: [], qtyMilli: 0, valuePaise: 0, trays: 0, bags: 0, traysIssued: 0, returnsCount: 0, soldMilli: 0, leftMilli: 0, soldBoxes: 0, boxesLeft: 0 }; a.lines.push(r); a.soldBoxes += soldBoxesOf(r); a.boxesLeft += boxesLeftOf(r); a.bags += r.bags || 0; a.traysIssued += r.traysIssued || 0; a.qtyMilli += r.qtyMilli; a.soldMilli += r.soldMilli || 0; a.leftMilli += r.leftMilli || 0; a.valuePaise += r.valuePaise; a.trays += r.trays; a.returnsCount += r.returnsCount; m.set(r.id, a); } return [...m.values()].map(withBilling); };
// An approved arrival's billing from all its lines (not the first one): Billed (every line billed), Part billed (some billed, some waiting: e.g. billed to several
// buyers and one buyer's bill deleted), or Approved; with every bill it is on.
const withBilling = a => {
  if (!['approved', 'billed'].includes(a.status)) return a;
  const billed = a.lines.filter(l => l.billStatus === 'billed'), open = a.lines.filter(l => !l.billStatus);
  const invoices = [...new Map(billed.filter(l => l.invoiceId).map(l => [l.invoiceId, l.invoiceNo])).entries()];
  return { ...a, invoices, status: billed.length && open.length ? 'partbilled' : billed.length ? 'billed' : 'approved', billStatus: open.length ? '' : a.billStatus };
};
// 'YYYY-MM-DD' n days before a date (the Discarded tab looks back a month by default: a deleted arrival keeps its own date).
const daysBefore = (date, n) => { const [y, m, d] = date.split('-').map(Number), x = new Date(Date.UTC(y, m - 1, d - n)); return x.toISOString().slice(0, 10); };
// The vegetables of one arrival in the register: a total by vegetable, the first few lines one per line, and Show all for a small table of every line.
const LINES_SHOWN = 3;
// A line's bill, on an approved arrival: its invoice number, or 'to bill' while it waits for Billing.
// When an arrival was entered (saved first), in the shop's own time: 12-11-2026, 1:30 pm. Its date is the day the vegetables came, which may be earlier.
const enteredAt = iso => { const d = new Date(iso); return isNaN(d) ? '' : `${dateText(d.toLocaleDateString('en-CA'))}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`; };
const billMark = (l, r) => (!['approved', 'billed', 'partbilled'].includes(r.status) ? null : l.billStatus === 'billed' && l.invoiceNo ? <small className="fbadge good" style={{ marginRight: 4 }}>{l.invoiceNo}</small>
  : !l.billStatus ? <>{l.deletedBill && <Link className="fbadge bad" style={{ marginRight: 4 }} onClick={e => e.stopPropagation()} to={'/veg/invoices/' + l.deletedBill.invoiceId}
      title={`Deleted${l.deletedBill.by ? ' by ' + l.deletedBill.by : ''}${l.deletedBill.at ? ' on ' + new Date(l.deletedBill.at).toLocaleString() : ''}${l.deletedBill.reason ? ': ' + l.deletedBill.reason : ''}`}>{l.deletedBill.invoiceNo} deleted</Link>}
      {l.paidPattiId && <Link className="fbadge info" style={{ marginRight: 4 }} onClick={e => e.stopPropagation()} to={'/veg/pattis/' + l.paidPattiId} title="The farmer is paid for it on this Patti; it is the shop's stock now, to be sold (billed)">In Patti {l.paidPattiNo || ''}</Link>}
      <small className="fbadge gold" style={{ marginRight: 4 }}>{l.deletedBill ? 'bill again' : 'to bill'}</small></> : null);
// What a customer owes, beside the name where a buyer is chosen: the same name twice (with a hyphen, a different shop) is told apart by it. Nothing when the screen is not given it.
const balanceText = due => (typeof due !== 'number' ? '' : due > 0 ? ` · owes ${inr(due)}` : due < 0 ? ` · advance ${inr(-due)}` : ' · nil');

function ArrivalLines({ L, r, open, onToggle, priceUser }) {
  const q = l => { const x = QUALITY.find(([k]) => k === l.quality); return x ? L(x[1], x[2]) : ''; };
  // The line's quality as a tag on each line (a load invoice's Average or Poor comes in as Poor: Mudakku, marked so it is told apart from Good).
  const qTag = l => (l.quality ? <span className={'fbadge ' + (l.quality === 'good' ? 'good' : l.quality === 'rejected' ? 'bad' : 'gold')} style={{ fontSize: 11, padding: '0 6px' }}>{l.quality === 'poor' ? L('Mudakku', 'முடக்கு') : q(l)}</span> : null);
  const byItem = new Map(); for (const l of r.lines) byItem.set(l.itemName, (byItem.get(l.itemName) || 0) + l.qtyMilli);
  const summary = [...byItem].map(([n, m]) => `${n} ${kg(m)}`).join(' · ');
  const stop = e => e.stopPropagation();
  return <div className="valines">
    <div className="sub"><b>{r.lines.length} {L('vegetables', 'காய்கறிகள்')}</b> · {summary}</div>
    {open ? <div className="valines-t" onClick={stop}><table><thead><tr><th>#</th><th>{L('Vegetable', 'காய்கறி')}</th><th className="r">{L('Kg', 'கிலோ')}</th>{priceUser && <><th className="r">₹/kg</th><th className="r">{L('Value', 'மதிப்பு')}</th></>}<th>{L('Shop · buyer', 'கடை')}</th><th>{L('Quality', 'தரம்')}</th><th className="r">{L('Boxes', 'பெட்டி')}</th><th className="r">{L('Bags', 'பைகள்')}</th><th className="r">{L('Trays issued', 'கொடுத்த தட்டு')}</th><th className="r">{L('Trays returned', 'திரும்பிய தட்டு')}</th></tr></thead>
      <tbody>{r.lines.map((l, i) => <tr key={l.lineId}><td>{i + 1}</td><td><b>{l.itemName}</b>{l.rejectedMilli ? <small className="neg"> · {kg(l.rejectedMilli)} {L('rejected', 'நிராகரிப்பு')}</small> : null}{l.soldMilli > 0 ? <small className="pos"> · {L('sold', 'விற்றது')} {kg(l.soldMilli)}</small> : null}</td>
        <td className="r">{kg(l.qtyMilli)}</td>{priceUser && <><td className="r">{l.ratePaise ? inr(l.ratePaise) : '–'}</td><td className="r">{l.valuePaise ? inr(l.valuePaise) : '–'}</td></>}
        <td>{billMark(l, r)}{[l.buyer].filter(Boolean).join(' · ')}</td><td>{qTag(l)}</td><td className="r">{l.trays || ''}</td><td className="r">{l.bags || ''}</td><td className="r">{l.traysIssued || ''}</td><td className="r">{l.returnsCount || ''}</td></tr>)}</tbody></table></div>
      : r.lines.slice(0, LINES_SHOWN).map(l => <div key={l.lineId} className="valine">{billMark(l, r)}<b>{l.itemName}</b> {qTag(l)} {kg(l.qtyMilli)}{priceUser && l.ratePaise ? ` · ${inr(l.ratePaise)}/kg · ${inr(l.valuePaise)}` : ''}<small className="sub">{[' ', [l.buyer || (l.cashPayMode ? 'CASH BILL' : '')].filter(Boolean).join(' · '), l.trays ? `${l.trays} ${L('boxes', 'பெட்டி')}` : '', l.bags ? `${l.bags} ${L('bags', 'பைகள்')}` : '', l.traysIssued ? `${l.traysIssued} ${L('trays issued', 'கொடுத்த தட்டு')}` : '', l.returnsCount ? `${l.returnsCount} ${L('trays returned', 'திரும்பிய தட்டு')}` : ''].filter(Boolean).join(' · ').replace(/^ · /, ' · ')}</small></div>)}
    {r.lines.length > LINES_SHOWN && <button type="button" className="btn sm ghost" onClick={e => { stop(e); onToggle(); }}>{open ? L('Show fewer', 'குறைவாக') : L(`Show all ${r.lines.length}`, `அனைத்தும் (${r.lines.length})`)}</button>}
  </div>;
}

// The same lines by vegetable: one row per vegetable (its arrivals, farmers, kg, value, trays, kg left), the lines inside (arrival, farmer, kg, price, buyer).
const byVegetable = rows => {
  const m = new Map();
  for (const r of rows) {
    const k = r.itemId || r.itemName, v = m.get(k) || { key: k, itemName: r.itemName, lines: [], arrivals: new Set(), farmers: new Set(), custBoxes: new Map(), qtyMilli: 0, valuePaise: 0, trays: 0, returnsCount: 0, soldMilli: 0, leftMilli: 0, rejectedMilli: 0 };
    v.lines.push(r); v.arrivals.add(r.id); if (r.vendor) v.farmers.add(r.vendor);
    { const ck = r.customerId || '', c = v.custBoxes.get(ck) || { key: ck || '-', label: [r.buyer].filter(Boolean).join(' · '), boxes: 0 }; c.boxes += r.trays || 0; v.custBoxes.set(ck, c); }   // the boxes of this vegetable that go to each customer
    for (const f of ['qtyMilli', 'valuePaise', 'trays', 'returnsCount', 'soldMilli', 'leftMilli', 'rejectedMilli']) v[f] += r[f] || 0;
    m.set(k, v);
  }
  return [...m.values()].map(v => ({ ...v, custBoxes: [...v.custBoxes.values()].filter(c => c.boxes > 0).sort((a, b) => b.boxes - a.boxes), arrivalCount: v.arrivals.size, farmerCount: v.farmers.size, avgPaise: v.qtyMilli ? Math.round(v.valuePaise * 1000 / v.qtyMilli) : 0 })).sort((a, b) => b.qtyMilli - a.qtyMilli);
};
// Box statement: for each farmer and vegetable, the boxes received, the boxes issued to customers (lines that name a buyer, less what Retail bills already sold from them), the boxes sold on
// Retail bills, and what remains: received = issued + sold + remaining. Only submitted, approved and billed arrivals count (not drafts or discarded ones).
const BOX_STATES = ['submitted', 'approved', 'billed'];
const boxStatement = rows => {
  const m = new Map();
  for (const r of rows.filter(x => BOX_STATES.includes(x.status))) {
    const k = (r.vendorId || r.vendor) + '|' + (r.itemId || r.itemName), x = m.get(k) || { key: k, farmer: r.vendor || '', itemName: r.itemName, received: 0, issued: 0, sold: 0, remaining: 0, cust: new Map() };
    const got = r.trays || 0, sold = Math.min(got, r.soldBoxes || 0), rest = got - sold;
    x.received += got; x.sold += sold;
    if (r.customerId) { x.issued += rest; const c = x.cust.get(r.customerId) || { key: r.customerId, label: [r.buyer].filter(Boolean).join(' · '), boxes: 0 }; c.boxes += rest; x.cust.set(r.customerId, c); } else x.remaining += rest;
    m.set(k, x);
  }
  return [...m.values()].filter(x => x.received > 0).map(x => ({ ...x, cust: [...x.cust.values()].filter(c => c.boxes > 0).sort((a, b) => b.boxes - a.boxes) })).sort((a, b) => a.farmer.localeCompare(b.farmer) || a.itemName.localeCompare(b.itemName));
};
// The same lines by customer (the buyer each line goes to): one row per customer with the lines inside (arrival, farmer, vegetable, kg, price, status), so a customer's
// whole day is seen together. A line with no buyer (into stock) is grouped under "No buyer".
const byCustomer = rows => {
  const m = new Map();
  for (const r of rows) {
    const k = r.customerId || '', c = m.get(k) || { key: k || '-', customer: r.buyer || '', shopNo: r.shopNo || '', lines: [], arrivals: new Set(), farmers: new Set(), qtyMilli: 0, valuePaise: 0, trays: 0, soldMilli: 0, leftMilli: 0 };
    c.lines.push(r); c.arrivals.add(r.id); if (r.vendor) c.farmers.add(r.vendor);
    for (const f of ['qtyMilli', 'valuePaise', 'trays', 'soldMilli', 'leftMilli']) c[f] += r[f] || 0;
    m.set(k, c);
  }
  return [...m.values()].map(c => ({ ...c, arrivalCount: c.arrivals.size, farmerCount: c.farmers.size })).sort((x, y) => (x.key === '-') - (y.key === '-') || y.qtyMilli - x.qtyMilli);
};
// The same lines by the area of the farmer (his Area in Masters → Farmers, for example Thiruvannamalai): one row per area with its arrivals, farmers, kg, boxes and value, and the lines inside.
// A farmer with no area is grouped under "No area".
const byArea = rows => {
  const m = new Map();
  for (const r of rows.filter(x => x.id && x.vendorId)) {
    const label = String(r.vendorPlace || '').trim(), k = label.toUpperCase(), a = m.get(k) || { key: k || '-', area: label, lines: [], arrivals: new Set(), farmers: new Set(), qtyMilli: 0, valuePaise: 0, trays: 0 };
    a.lines.push(r); a.arrivals.add(r.id); if (r.vendor) a.farmers.add(r.vendor);
    for (const f of ['qtyMilli', 'valuePaise', 'trays']) a[f] += r[f] || 0;
    m.set(k, a);
  }
  return [...m.values()].map(a => ({ ...a, arrivalCount: a.arrivals.size, farmerCount: a.farmers.size })).sort((x, y) => (x.key === '-') - (y.key === '-') || x.area.localeCompare(y.area));
};
function AreaLines({ L, a, onOpen }) {
  return <div className="valines-t"><table><thead><tr><th>{L('Arrival', 'வரவு')}</th><th>{L('Farmer', 'விவசாயி')}</th><th>{L('Vegetable', 'காய்கறி')}</th><th className="r">{L('Kg', 'கிலோ')}</th><th className="r">{L('Boxes', 'பெட்டி')}</th><th>{L('Buyer', 'வாங்குபவர்')}</th><th>{L('Status', 'நிலை')}</th></tr></thead>
    <tbody>{a.lines.map(l => <tr key={l.id + l.lineId} style={{ cursor: 'pointer' }} onClick={() => onOpen(l.id)}><td><b>{l.no}</b></td><td>{l.vendor}</td><td>{l.itemName}</td><td className="r">{kg(l.qtyMilli)}</td><td className="r">{l.trays || ''}</td><td>{l.buyer || '–'}</td><td><Status s={l.status} /></td></tr>)}</tbody></table></div>;
}
function CustomerLines({ L, c, onOpen, priceUser }) {
  return <div className="valines-t"><table><thead><tr><th>{L('Arrival', 'வரவு')}</th><th>{L('Farmer', 'விவசாயி')}</th><th>{L('Vegetable', 'காய்கறி')}</th><th className="r">{L('Kg', 'கிலோ')}</th>{priceUser && <><th className="r">₹/kg</th><th className="r">{L('Value', 'மதிப்பு')}</th></>}<th className="r">{L('Boxes', 'பெட்டி')}</th><th>{L('Status', 'நிலை')}</th></tr></thead>
    <tbody>{c.lines.map(l => <tr key={l.id + l.lineId} style={{ cursor: 'pointer' }} onClick={() => onOpen(l.id)}><td><b>{l.no}</b></td><td>{l.vendor}</td><td>{l.itemName}</td><td className="r">{kg(l.qtyMilli)}</td>{priceUser && <><td className="r">{l.ratePaise ? inr(l.ratePaise) : '–'}</td><td className="r">{l.valuePaise ? inr(l.valuePaise) : '–'}</td></>}<td className="r">{l.trays || ''}</td><td><Status s={l.status} /></td></tr>)}</tbody></table></div>;
}
function VegetableLines({ L, v, open, onToggle, onOpen, priceUser, canCheck, onCheck }) {
  const stop = e => e.stopPropagation();
  const chk = l => canCheck && l.status === 'submitted' && l.correction !== 'open' ? <button type="button" className="btn sm pri" onClick={e => { stop(e); onCheck(l.id); }}>{L('Check & approve', 'சரிபார்த்து ஒப்புதல்')}</button> : null;
  return <div className="valines">
    <div className="sub"><b>{v.lines.length} {L('lines', 'வரிகள்')}</b> · {v.arrivalCount} {L('arrival(s)', 'வரவுகள்')} · {[...v.farmers].join(', ')}</div>
    {open ? <div className="valines-t" onClick={stop}><table><thead><tr><th>{L('Arrival', 'வரவு')}</th><th>{L('Farmer', 'விவசாயி')}</th><th className="r">{L('Kg', 'கிலோ')}</th>{priceUser && <><th className="r">₹/kg</th><th className="r">{L('Value', 'மதிப்பு')}</th></>}<th>{L('Shop · buyer', 'கடை')}</th><th className="r">{L('Boxes', 'பெட்டி')}</th><th>{L('Status', 'நிலை')}</th><th></th></tr></thead>
      <tbody>{v.lines.map(l => <tr key={l.id + l.lineId} style={{ cursor: 'pointer' }} onClick={() => onOpen(l.id)}><td><b>{l.no}</b></td><td>{l.vendor}</td><td className="r">{kg(l.qtyMilli)}</td>{priceUser && <><td className="r">{l.ratePaise ? inr(l.ratePaise) : '–'}</td><td className="r">{l.valuePaise ? inr(l.valuePaise) : '–'}</td></>}
        <td>{[l.buyer].filter(Boolean).join(' · ')}</td><td className="r">{l.trays || ''}</td><td><Status s={l.status} /></td><td>{chk(l)}</td></tr>)}</tbody></table></div>
      : v.lines.slice(0, LINES_SHOWN).map(l => <div key={l.id + l.lineId} className="valine"><b>{l.no}</b> · {l.vendor} · {kg(l.qtyMilli)}{priceUser && l.ratePaise ? ` · ${inr(l.ratePaise)}/kg · ${inr(l.valuePaise)}` : ''}<small className="sub">{[l.buyer].filter(Boolean).length ? ' · ' + [l.buyer].filter(Boolean).join(' · ') : ''}</small></div>)}
    {v.lines.length > LINES_SHOWN && <button type="button" className="btn sm ghost" onClick={e => { stop(e); onToggle(); }}>{open ? L('Show fewer', 'குறைவாக') : L(`Show all ${v.lines.length}`, `அனைத்தும் (${v.lines.length})`)}</button>}
  </div>;
}

// Check & approve by customer: every submitted arrival line, grouped by the customer it goes to (from all the farmers' arrivals). The approver looks at a customer's
// lines, corrects the kg or price there if needed and presses Mark checked; an arrival is approved (its stock made) as soon as every customer on it is checked.
function CustomerCheck({ ctx, range, onDone, onShow }) {
  const { L } = ctx, [edits, setEdits] = useState({}), [busy, setBusy] = useState(''), [msg, setMsg] = useState(''), [err, setErr] = useState(''), [q, setQ] = useState(''), [hideDone, setHideDone] = useState(true);
  const { data, error, reload } = useLoad(() => api(`/veg/arrival-entries?status=submitted&from=${range.from}&to=${range.to}`), [range.from, range.to]);
  // Nothing submitted in the dates: what the arrivals of the dates are instead (drafts not submitted yet, approved, billed), so the empty page explains itself.
  const others = useLoad(() => (data && !data.rows.length ? api(`/veg/arrival-entries?from=${range.from}&to=${range.to}`) : Promise.resolve(null)), [data, range.from, range.to]);
  if (!data) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  const key = l => l.id + '|' + l.lineId, val = (l, k) => (edits[key(l)] && edits[key(l)][k] !== undefined ? edits[key(l)][k] : k === 'qty' ? qtyField(l.qtyMilli) : rupeeField(l.ratePaise || 0));
  const set = (l, k, v) => setEdits(x => ({ ...x, [key(l)]: { ...(x[key(l)] || {}), [k]: v } }));
  const groups = new Map();
  for (const l of data.rows) { const k = l.customerId || ''; if (!groups.has(k)) groups.set(k, { customerId: k, name: l.buyer || L('No buyer (into stock)', 'வாங்குபவர் இல்லை'), shopNo: l.shopNo || '', lines: [] }); groups.get(k).lines.push(l); }
  const needle = q.trim().toLowerCase();
  const list = [...groups.values()].map(g => ({ ...g, open: g.lines.filter(l => !l.checked).length })).filter(g => (!hideDone || g.open) && (!needle || (g.shopNo + ' ' + g.name).toLowerCase().includes(needle)))
    .sort((a, b) => (b.open > 0) - (a.open > 0) || a.name.localeCompare(b.name));
  // Each arrival: how many customers on it still wait, to say what Mark checked will do.
  const leftOn = new Map(); for (const l of data.rows) if (!l.checked) { const s2 = leftOn.get(l.id) || new Set(); s2.add(l.customerId || ''); leftOn.set(l.id, s2); }
  const go = async (g, uncheck) => {
    setErr(''); setMsg(''); setBusy(g.customerId + (uncheck ? '-' : '+'));
    try {
      const lines = g.lines.filter(l => (uncheck ? l.checked : true)).map(l => ({ id: l.id, lineId: l.lineId, ...(uncheck ? {} : { qty: val(l, 'qty'), rate: val(l, 'rate') }) }));
      const r = await api('/veg/arrival-entries/check-customer', 'POST', { customerId: g.customerId, uncheck, lines });
      setMsg(uncheck ? L(`${g.name}: check taken off`, `${g.name}: சரிபார்ப்பு நீக்கப்பட்டது`)
        : L(`${g.name} checked.${r.approved.length ? ` Approved: ${r.approved.join(', ')}.` : ''}${r.waiting.length ? ` Waiting for other customers: ${r.waiting.map(w => w.no + (w.problem ? ` (${w.problem})` : '')).join(', ')}.` : ''}`, `${g.name} சரிபார்க்கப்பட்டது. ஒப்புதல்: ${r.approved.join(', ') || '–'}`));
      setEdits({}); reload(); onDone && onDone();
    } catch (x) { setErr(x.message); }
    setBusy('');
  };
  return (
    <div className="panel">
      <p className="sub" style={{ margin: '4px 0 10px' }}>{L('Every submitted arrival line, customer by customer. Check a customer\'s lines (correct the kg or price here if needed) and press Mark checked. An arrival is approved, and its stock made, once every customer on it is checked.', 'ஒவ்வொரு வாடிக்கையாளரின் வரிகளைச் சரிபார்த்து Mark checked அழுத்தவும். ஒரு வரவின் எல்லா வாடிக்கையாளர்களும் சரிபார்த்ததும் அது ஒப்புதல் பெறும்.')}</p>
      <div className="fbar"><input className="fsearch" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Customer or shop no.', 'வாடிக்கையாளர் / கடை எண்')} aria-label="Search customers" />
        <label className="check"><input type="checkbox" checked={hideDone} onChange={e => setHideDone(e.target.checked)} /><span>{L('Only customers still to check', 'சரிபார்க்க வேண்டியவர்கள் மட்டும்')}</span></label></div>
      {msg && <div className="note" role="status">{msg}</div>}
      {err && <div className="alert" role="alert">{err}</div>}
      {!list.length && <p className="sub">{data.rows.length ? L('Every customer in these dates is checked. Untick "Only customers still to check" to see them.', 'அனைவரும் சரிபார்க்கப்பட்டனர்.')
        : L('No arrival is waiting for approval in these dates: only submitted arrivals are checked here.', 'இந்த தேதிகளில் ஒப்புதலுக்கு காத்திருக்கும் வரவு இல்லை.')}</p>}
      {!data.rows.length && others.data && (() => {
        const all = byArrival(others.data.rows).filter(a => a.date >= range.from && a.date <= range.to), n = st => all.filter(a => a.status === st).length;
        const parts = [['draft', n('draft'), L('draft(s), not submitted yet', 'வரைவுகள் (அனுப்பப்படவில்லை)')], ['approved', n('approved') + n('partbilled'), L('approved, to bill', 'ஒப்புதல் பெற்றவை')], ['billed', n('billed'), L('billed', 'பில் செய்தவை')]].filter(x => x[1]);
        return parts.length ? <p className="sub">{L(`In ${dateText(range.from)} – ${dateText(range.to)}:`, 'இந்த தேதிகளில்:')} {parts.map(([st, c, w], i) => <React.Fragment key={st}>{i ? ' · ' : ''}<button type="button" className="linkish" onClick={() => onShow && onShow(st)}>{c} {w}</button></React.Fragment>)}</p>
          : <p className="sub">{L('No arrivals at all in these dates. Change the From / To dates.', 'இந்த தேதிகளில் வரவுகள் இல்லை.')}</p>;
      })()}
      {list.map(g => { const kgs = g.lines.reduce((t, l) => t + l.qtyMilli, 0), value = g.lines.reduce((t, l) => t + (l.valuePaise || 0), 0); return (
        <div key={g.customerId || '-'} className="box" style={{ margin: '10px 0', padding: 10, border: '1px solid var(--line)', borderRadius: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <b>{g.name}</b>
            <span className="sub">{g.lines.length} {L('lines', 'வரிகள்')} · {kg(kgs)} · {inr(value)} · {g.open ? <span className="neg">{g.open} {L('to check', 'சரிபார்க்க')}</span> : <span className="pos">✓ {L('checked', 'சரிபார்த்தது')}</span>}</span>
            <span className="acts">{g.open > 0 && <button type="button" className="btn sm pri" disabled={!!busy} onClick={() => go(g, false)}>{busy === g.customerId + '+' ? L('Saving…', 'சேமிக்கிறது…') : L(`Mark checked (${g.lines.length})`, `சரிபார்த்தது (${g.lines.length})`)}</button>}
              {g.lines.some(l => l.checked) && <button type="button" className="btn sm ghost" disabled={!!busy} onClick={() => go(g, true)}>{L('Take check off', 'சரிபார்ப்பை நீக்கு')}</button>}</span>
          </div>
          <div className="scroll"><table><thead><tr><th>{L('Arrival', 'வரவு')}</th><th>{L('Farmer', 'விவசாயி')}</th><th>{L('Vegetable', 'காய்கறி')}</th><th className="r">{L('Kg', 'கிலோ')}</th><th className="r">{L('Price ₹/kg', 'விலை')}</th><th className="r">{L('Value', 'மதிப்பு')}</th><th>{L('Quality', 'தரம்')}</th><th /></tr></thead>
            <tbody>{g.lines.map(l => <tr key={key(l)}><td><Link to={'/veg/arrival-entry?id=' + l.id}>{l.no}</Link></td><td>{l.vendor}</td><td><b>{l.itemName}</b></td>
              <td className="r"><input style={{ width: 80, textAlign: 'right' }} inputMode="decimal" aria-label={`Kg ${l.no} ${l.itemName}`} value={val(l, 'qty')} disabled={l.checked} onChange={e => set(l, 'qty', e.target.value)} /></td>
              <td className="r"><input style={{ width: 80, textAlign: 'right' }} inputMode="decimal" aria-label={`Price ${l.no} ${l.itemName}`} value={val(l, 'rate')} disabled={l.checked} onChange={e => set(l, 'rate', e.target.value)} /></td>
              <td className="r num">{inr(l.valuePaise || 0)}</td><td>{l.quality}</td>
              <td>{l.checked ? <small className="fbadge good">✓ {l.checkedBy}</small> : (leftOn.get(l.id) || new Set()).size > 1 ? <small className="sub">{L(`${(leftOn.get(l.id) || new Set()).size - 1} other customer(s) on ${l.no} to check`, `${l.no}: மற்றவர்கள் சரிபார்க்க`)}</small> : <small className="sub">{L(`approves ${l.no}`, `${l.no} ஒப்புதல்`)}</small>}</td></tr>)}</tbody></table></div>
        </div>); })}
    </div>
  );
}

export function ArrivalRegister({ ctx }) {
  const { L } = ctx, nav = useNavigate(), t = ctx.data.today, [sp] = useSearchParams();   // a dashboard figure opens the register with its filters
  // Long arrivals stay short: the first vegetables, with Show all for the rest (one arrival, or every arrival).
  const [opened, setOpened] = useState(() => new Set()), [allOpen, setAllOpen] = useState(false), [view, setView] = useSticky('reg-view', 'farmer', ['veg', 'bycust', 'area', 'boxes', 'lot', 'cust'].includes(sp.get('view')) ? sp.get('view') : undefined);   // By farmer (one row per arrival) or By vegetable
  const flipOpen = id => setOpened(x => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [range, setRange] = useSticky('reg-range', { from: t, to: t }, sp.get('from') || sp.get('to') ? { from: sp.get('from') || t, to: sp.get('to') || t } : undefined), [status, setStatus] = useSticky('reg-status', '', sp.get('status')), [vendorId, setVendorId] = useSticky('reg-vendor', '', sp.get('vendorId')), [itemId, setItemId] = useSticky('reg-item', '', sp.get('itemId')), [shop, setShop] = useSticky('reg-shop', '', sp.get('shop')), [quality, setQuality] = useSticky('reg-quality', ''), [q, setQ] = useSticky('reg-q', '');
  const [pay, setPay] = useSticky('reg-pay', '');   // Bill type: '' all, 'cash' CASH BILL, 'credit' billed to a customer, 'none' no buyer (into stock)
  const [clock, setClock] = useSticky('reg-clock', { from: '', to: '' });   // the Box statement's time window (HH:MM), on top of the dates
  // Clear filters: back to all arrivals of today (status, vendor, vegetable, shop, quality and search cleared). Shown only while a filter is set.
  const filtersOn = !!(status || vendorId || itemId || shop || quality || pay || q || range.from !== t || range.to !== t);
  const clearFilters = () => { setStatus(''); setVendorId(''); setItemId(''); setShop(''); setQuality(''); setPay(''); setQ(''); setRange({ from: t, to: t }); };
  const items = useLoad(() => api('/veg/items'), []);
  const qs = `from=${range.from}&to=${range.to}&status=${status === 'asked' || status === 'rebill' ? '' : status}&rebill=${status === 'rebill' ? 1 : ''}&correction=${status === 'asked' ? 'open' : ''}&vendorId=${vendorId}&itemId=${itemId}&shopNo=${encodeURIComponent(shop)}&quality=${quality}&pay=${pay}&q=${encodeURIComponent(q)}`;
  const { data, error, reload } = useLoad(() => api('/veg/arrival-entries?' + qs), [qs]);
  // The front desk sees only its own arrivals in the register, but its Box statement counts every arrival (boxes only, no prices): fetched on its own.
  const deskOnly = counterOnly(ctx.user.permissions), timed = view === 'boxes' && !!(clock.from || clock.to),
    boxesAll = useLoad(() => (deskOnly && view === 'boxes' && !timed ? api('/veg/arrival-entries?boxes=1&' + qs) : Promise.resolve(null)), [qs, view, deskOnly, timed]),
    boxesTimed = useLoad(() => (timed ? api(`/veg/box-statement?from=${range.from}&to=${range.to}&fromTime=${clock.from}&toTime=${clock.to}&vendorId=${vendorId}&itemId=${itemId}`) : Promise.resolve(null)), [timed, range.from, range.to, clock.from, clock.to, vendorId, itemId]);
  const mayEnter = can(ctx, ...ENTER), mayApprove = can(ctx, 'vegapprove'), mayCheck = can(ctx, 'vegarrivalapprove'), mayBill = can(ctx, ...BILL), priceUser = true;
  const act = async (fn, msg) => { try { await fn(); ctx.toast(msg); reload(); } catch (x) { ctx.toast(x.message); } };
  // Approve many at once (an entry with several farmers makes one arrival per farmer): tick the submitted ones, already priced, and approve them together.
  const [sel, setSel] = useState(() => new Set()), [approving, setApproving] = useState(false);
  const rowsNow = data ? byArrival(data.rows) : [], priced = r => r.lines.every(l => l.ratePaise > 0);
  // Print / PDF / Excel of the register: the arrivals shown (dates and filters), one row per vegetable line, with the boxes, bags, kg and value added up.
  const qWord = qv => { const x = QUALITY.find(([k]) => k === qv); return x ? L(x[1], x[2]) : ''; };
  const registerSub = () => [range.from === range.to ? dateText(range.from) : `${dateText(range.from)} – ${dateText(range.to)}`, status ? statusWord(status) : '', pay === 'cash' ? L('Cash bill', 'ரொக்க பில்') : pay === 'credit' ? L('Credit', 'கடன்') : pay === 'none' ? L('No buyer', 'வாங்குபவர் இல்லை') : '', q ? `“${q}”` : ''].filter(Boolean).join(' · ');
  const registerReport = () => {
    const rows = [...(data ? data.rows : [])].sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.no).localeCompare(String(b.no)));
    const n = m => (m ? Math.round(m) / 1000 : ''), sum = f => rows.reduce((t, r) => t + (r[f] || 0), 0);
    return { title: L('Arrival register', 'வரவு பதிவேடு'),
      columns: [{ key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'no', label: L('Arrival', 'வரவு') }, { key: 'vendor', label: L('Farmer', 'விவசாயி') }, { key: 'item', label: L('Vegetable', 'காய்கறி') },
        { key: 'buyer', label: L('Buyer', 'வாங்குபவர்') }, { key: 'trays', label: L('Boxes', 'பெட்டி'), type: 'num' }, { key: 'bags', label: L('Bags', 'பை'), type: 'num' }, { key: 'kg', label: L('Kg', 'கிலோ'), type: 'num' },
        { key: 'rejected', label: L('Rejected kg', 'நிராகரித்த கிலோ'), type: 'num' }, { key: 'ratePaise', label: L('Price ₹/kg', 'விலை'), type: 'money' }, { key: 'valuePaise', label: L('Value', 'மதிப்பு'), type: 'money' }, { key: 'bill', label: L('Bill / status', 'பில் / நிலை') }],
      rows: rows.map(r => ({ date: r.date, no: r.no + (r.time ? ' · ' + r.time : ''), vendor: [r.vendorCode, r.vendor].filter(Boolean).join(' · '), item: r.itemName + (r.quality && r.quality !== 'good' ? ' · ' + qWord(r.quality) : ''),
        buyer: [r.shopNo, r.buyer].filter(Boolean).join(' · ') || (r.cashPayMode ? L('Cash', 'ரொக்கம்') : ''), trays: r.trays || '', bags: r.bags || '', kg: n(r.qtyMilli), rejected: n(r.rejectedMilli), ratePaise: r.ratePaise || '', valuePaise: r.valuePaise || '',
        bill: r.invoiceNo || (r.paidPattiNo ? L('Patti', 'பட்டி') + ' ' + r.paidPattiNo : statusWord(r.status)) })),
      totals: { trays: sum('trays') || '', bags: sum('bags') || '', kg: n(sum('qtyMilli')), rejected: n(sum('rejectedMilli')), valuePaise: sum('valuePaise') } };
  };
  const approvable = r => mayCheck && r.status === 'submitted' && r.correction !== 'open' && priced(r);
  const ready = rowsNow.filter(approvable), chosen = ready.filter(r => sel.has(r.id));
  // Bill many at once: tick the approved arrivals not billed yet and open Billing with just those (all their lines ticked there).
  const [bsel, setBsel] = useState(() => new Set());
  // Or put them on the farmer's Patti now at the arrival price (bill the shops later), as Patti now on an arrival: the same ticks, one farmer's Patti at a time.
  const mayPatti = can(ctx, 'veg', 'vegpurchase'), pattiable = r => mayPatti && ['approved', 'partbilled'].includes(r.status) && r.lines.some(l => !l.billStatus && !l.paidPattiId);
  const billable = r => mayBill && ((r.status === 'approved' && !r.billStatus) || r.status === 'partbilled'), toBill = rowsNow.filter(r => billable(r) || pattiable(r)), bchosen = toBill.filter(r => bsel.has(r.id));
  const pchosen = bchosen.filter(pattiable), billChosen = bchosen.filter(billable);
  const pattiSelected = () => {
    const vendorId = pchosen[0].vendorId, mine = pchosen.filter(r => r.vendorId === vendorId), others = [...new Set(pchosen.filter(r => r.vendorId !== vendorId).map(r => r.vendor))];
    if (others.length) ctx.toast(L(`A Patti is one farmer's: opened ${pchosen[0].vendor} now; then do ${others.join(', ')}`, `ஒரு பட்டி ஒரு விவசாயிக்கு: ${pchosen[0].vendor} திறக்கப்பட்டது; பின்னர் ${others.join(', ')}`));
    nav(`/veg/farmer-patti?vendorId=${vendorId}&arrivals=${mine.map(r => r.id).join(',')}`);   // the whole arrivals ticked on the Patti
  };
  const btoggle = id => setBsel(x => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggle = id => setSel(x => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const approveMany = async () => {
    if (!chosen.length || !window.confirm(L(`Approve ${chosen.length} arrival(s): ${chosen.map(r => r.no).join(', ')}? Their stock is made now (kg less rejected kg).`, `${chosen.length} வரவுகளுக்கு ஒப்புதல் தரவா?`))) return;
    setApproving(true);
    const ok = [], bad = [];
    for (const r of chosen) { try { await api(`/veg/arrival-entries/${r.id}/approve`, 'POST', {}); ok.push(r.no); } catch (x) { bad.push(`${r.no}: ${x.message}`); } }
    setApproving(false); setSel(new Set()); reload();
    ctx.toast((ok.length ? L(`Approved ${ok.join(', ')}`, `ஒப்புதல்: ${ok.join(', ')}`) : '') + (bad.length ? ` · ${L('Not approved', 'ஒப்புதல் இல்லை')}: ${bad.join('; ')}` : ''));
  };
  const submit = r => window.confirm(L(`Submit arrival ${r.no} for approval? After this the counter cannot change it.`, `${r.no} அனுப்பவா?`)) && act(() => api(`/veg/arrival-entries/${r.id}/submit`, 'POST', {}), L(`Arrival ${r.no} submitted`, `${r.no} அனுப்பப்பட்டது`));
  const discard = r => askReason(ctx, { title: L(`Discard draft ${r.no}`, `வரைவு ${r.no} நீக்கு`), confirmLabel: L('Discard', 'நீக்கு'),
    children: <p className="sub">{L('The draft is kept, marked discarded. Give the reason.', 'வரைவு நீக்கப்பட்டதாகக் குறிக்கப்படும். காரணம் தரவும்.')}</p>,
    onConfirm: async reason => { await api(`/veg/arrival-entries/${r.id}/discard`, 'POST', { reason }); ctx.toast(L(`Draft ${r.no} discarded`, `${r.no} நீக்கப்பட்டது`)); reload(); } });
  // A row that came in without an Arrival entry opens where it was made: its Patti, Receive load, or the Sales entry of its day.
  const openRow = r => nav(r.source === 'patti' ? '/veg/pattis/' + r.refId : r.source === 'load' ? '/veg/loads' : r.source === 'sales' ? '/veg/sales-entry?date=' + r.refId : '/veg/arrival-entry?id=' + r.id);
  const gone = r => r.lines.some(l => l.deletedBill);   // a bill of this arrival was deleted: its lines wait to be billed again
  const mainAct = r => (r.status === 'draft' && mayEnter ? <div className="acts" style={{ flexWrap: 'nowrap' }}>
          <button className="btn sm" onClick={e => { e.stopPropagation(); nav('/veg/arrival-entry?id=' + r.id); }}>{L('Edit', 'திருத்து')}</button>
          <button className="btn sm" onClick={e => { e.stopPropagation(); submit(r); }}>{L('Submit', 'அனுப்பு')}</button>
          <button className="btn sm ghost" style={{ color: 'var(--bad, #b42318)' }} onClick={e => { e.stopPropagation(); discard(r); }}>{L('Discard', 'நீக்கு')}</button></div>
          : (r.status === 'billed' || r.status === 'partbilled') && (r.invoices || []).length ? <div className="acts" style={{ flexWrap: 'wrap' }}>
            {r.invoices.map(([id, no]) => <Link key={id} className="btn sm ghost" onClick={e => e.stopPropagation()} to={'/veg/invoices/' + id}>{no}</Link>)}
            {mayApprove && <button className="btn sm" onClick={e => { e.stopPropagation(); nav('/veg/arrival-entry?edit=1&id=' + r.id); }}>{L('Edit', 'திருத்து')}</button>}
            {r.status === 'partbilled' && mayBill && <button className="btn sm pri" onClick={e => { e.stopPropagation(); nav('/veg/arrival-billing?arrival=' + r.id + (gone(r) ? '&again=1' : '')); }}>{gone(r) ? L('Bill again', 'மீண்டும் பில் செய்') : L('Bill the rest', 'மீதியை பில் செய்')}</button>}</div>
          : r.status === 'approved' && !r.billStatus && (mayBill || mayApprove) ? <div className="acts" style={{ flexWrap: 'nowrap' }}>
            {mayApprove && <button className="btn sm" onClick={e => { e.stopPropagation(); nav('/veg/arrival-entry?edit=1&id=' + r.id); }}>{L('Edit', 'திருத்து')}</button>}
            {mayBill && <button className="btn sm pri" onClick={e => { e.stopPropagation(); nav('/veg/arrival-billing?arrival=' + r.id + (gone(r) ? '&again=1' : '')); }}>{gone(r) ? L('Bill again', 'மீண்டும் பில் செய்') : L('Bill', 'பில்')}</button>}</div>
          : r.status === 'submitted' && mayCheck && r.correction !== 'open' ? <button className="btn sm pri" onClick={e => { e.stopPropagation(); nav('/veg/arrival-entry?check=1&id=' + r.id); }}>{L('Check & approve', 'சரிபார்த்து ஒப்புதல்')}</button>
          : r.status === 'submitted' && mayEnter && !mayCheck && (r.createdBy === ctx.user.username || can(ctx, 'vegdayedit')) && r.date === t ? <button className="btn sm" onClick={e => { e.stopPropagation(); nav('/veg/arrival-entry?edit=1&id=' + r.id); }}>{L('Edit', 'திருத்து')}</button>
          : (r.status === 'submitted' || r.status === 'approved') && mayEnter && !mayApprove && r.correction !== 'open' ? <button className="btn sm" onClick={e => { e.stopPropagation(); entryActions(ctx, r, reload).ask(); }}>{L('Ask correction', 'திருத்தம் கேள்')}</button> : null);
  const moreAct = r => r.status === 'discarded' && isVegAdmin() ? <button className="btn sm pri" onClick={e => { e.stopPropagation(); restoreArrival(ctx, r, reload); }}>{L('Restore', 'மீட்டெடு')}</button>
    : mayApprove && ['submitted', 'approved', 'billed', 'partbilled'].includes(r.status) ? <button className="btn sm ghost" onClick={e => { e.stopPropagation(); deleteWithLinks(ctx, { kind: 'arrival', id: r.id, no: r.no, onDone: reload }); }}>{L('Delete', 'நீக்கு')}</button> : (r.status === 'submitted' || r.status === 'approved') && !r.billStatus && r.correction !== 'open' ? (mayApprove ? null
    : mayEnter ? <button className="btn sm ghost" onClick={e => { e.stopPropagation(); deleteOwnOrAsk(ctx, { kind: 'arrival', id: r.id, no: r.no, own: ownToday(ctx, r.createdBy, r.date), onDone: reload }); }}>{ownToday(ctx, r.createdBy, r.date) ? L('Delete', 'நீக்கு') : L('Request delete', 'நீக்கக் கேள்')}</button> : null) : null;
  const trayAct = r => (can(ctx, 'veg', 'vegpurchase', 'vegsell', 'vegdesk') && ['submitted', 'approved', 'billed'].includes(r.status) ? <button className="btn sm ghost" onClick={e => { e.stopPropagation(); sendTraysToFarmer(ctx, r); }}>{L('Send trays', 'தட்டுகள் அனுப்பு')}</button> : null);
  return (
    <>
      <FinHead title={L('Arrival register', 'வரவு பதிவேடு')} sub={L('Every arrival entered at the counter, one row per arrival, its vegetables inside. Every tab shows the dates chosen only, drafts too.', 'கவுண்டரில் பதிந்த வரவுகள்.')}>
        {mayEnter && <button className="btn pri big" onClick={() => nav('/veg/arrival-entry')}>+ {L('Arrival entry', 'வரவு பதிவு')}</button>}
      </FinHead>
      <Tabs label="View" value={view} onChange={v => { setView(v); setOpened(new Set()); setAllOpen(false); }} tabs={[['farmer', L('By farmer (arrival)', 'விவசாயி வாரியாக')], ['veg', L('By vegetable', 'காய்கறி வாரியாக')], ['bycust', L('By customer', 'வாடிக்கையாளர் வாரியாக')], ['area', L('By area', 'பகுதி வாரியாக')], ['boxes', L('Box statement', 'பெட்டி கணக்கு')], ...(mayCheck ? [['cust', L('Check & approve by customer', 'வாடிக்கையாளர் வாரியாக சரிபார்த்து ஒப்புதல்')]] : []), ...(mayCheck ? [['lot', L('Check & approve (whole lot)', 'சரிபார்த்து ஒப்புதல் (முழு வரவு)')]] : [])]} />
      {/* Check & approve by customer works on the submitted arrivals of the dates only: no status, vendor or other filters there. */}
      {view !== 'cust' && <Tabs label="Status" value={status} onChange={v => { setStatus(v); if (v === 'discarded' && range.from === range.to) setRange({ from: daysBefore(t, 30), to: t }); }} tabs={[['', L('All', 'அனைத்தும்')], ['draft', L('Draft', 'வரைவு')], ['submitted', L('Submitted', 'அனுப்பியது')], ['approved', L('Approved', 'ஒப்புதல்')], ['billed', L('Billed', 'பில்')], ['rebill', L('Bill deleted', 'பில் நீக்கப்பட்டது')], ['other', L('Patti / Receive load / Sales entry', 'பட்டி / சரக்கு / விற்பனை பதிவு')], ['discarded', L('Discarded', 'நீக்கியது')], ['asked', L('Correction asked', 'திருத்தம் கேட்டவை')]]} />}
      <Range ctx={ctx} value={range} onChange={setRange}>{view !== 'cust' && <>
        <div className="fwide"><PartyPicker ctx={ctx} kind="supplier" value={vendorId} allowAdd={false} all onChange={v => setVendorId(v || '')} label={L('Vendor', 'விவசாயி')} /></div>
        {items.data && <div className="fwide"><ItemPicker ctx={ctx} items={[{ id: '', name: L('All vegetables', 'அனைத்தும்'), variety: '' }, ...items.data.items]} value={itemId} onChange={v => setItemId(v || '')} label={L('Vegetable', 'காய்கறி')} /></div>}
        <label className="field">{L('Shop no.', 'கடை எண்')}<input value={shop} onChange={e => setShop(e.target.value.trim())} maxLength="20" /></label>
        <label className="field">{L('Quality', 'தரம்')}<select value={quality} onChange={e => setQuality(e.target.value)}><option value="">{L('All', 'அனைத்தும்')}</option>{QUALITY.map(([k, en, ta]) => <option key={k} value={k}>{L(en, ta)}</option>)}</select></label>
        <label className="field">{L('Bill type', 'பில் வகை')}<select value={pay} onChange={e => setPay(e.target.value)}><option value="">{L('All', 'அனைத்தும்')}</option><option value="cash">{L('Cash bill', 'ரொக்க பில்')}</option><option value="credit">{L('Credit (customer)', 'கடன் (வாடிக்கையாளர்)')}</option><option value="none">{L('No buyer (stock)', 'வாங்குபவர் இல்லை')}</option></select></label>
        <input className="fsearch" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Arrival no., vendor, vegetable, buyer, shop', 'எண், விவசாயி, காய், கடை')} aria-label="Search" />
        {filtersOn && <button type="button" className="btn sm" onClick={clearFilters}>{L('Clear filters', 'வடிகட்டிகளை நீக்கு')}</button>}</>}
      </Range>
      <ErrorBox error={error} retry={reload} />
      {data && data.rows.length > 0 && !['boxes', 'area'].includes(view) && <div className="acts no-print"><ExportBar L={L} make={() => exportTable(registerReport(), registerSub(), { big: true })} /></div>}
      {mayCheck && view !== 'cust' && ready.length > 0 && <div className="panel" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <b>{L(`${ready.length} submitted arrival(s) ready to approve`, `${ready.length} ஒப்புதலுக்கு தயார்`)}</b>
        <button className="btn sm" onClick={() => setSel(chosen.length === ready.length ? new Set() : new Set(ready.map(r => r.id)))}>{chosen.length === ready.length ? L('Clear', 'நீக்கு') : L('Select all', 'அனைத்தும் தேர்வு')}</button>
        <button className="btn pri" disabled={!chosen.length || approving} onClick={approveMany}>{approving ? L('Approving…', 'ஒப்புதல் தருகிறது…') : L(`Approve selected (${chosen.length})`, `தேர்ந்தவற்றுக்கு ஒப்புதல் (${chosen.length})`)}</button>
        <small className="sub">{L('An arrival without a price on every vegetable is opened with Check & approve instead.', 'விலை இல்லாத வரவுக்கு சரிபார்த்து ஒப்புதல்.')}</small></div>}
      {data && view === 'farmer' && toBill.length > 0 && <div className="fbar no-print"><b>{L(`${toBill.length} approved arrival(s) waiting to be billed or put on a Patti`, `${toBill.length} வரவுகள் பில் / பட்டிக்கு`)}</b>
        <button className="btn sm" onClick={() => setBsel(bchosen.length === toBill.length ? new Set() : new Set(toBill.map(r => r.id)))}>{bchosen.length === toBill.length ? L('Clear', 'நீக்கு') : L('Select all', 'அனைத்தும் தேர்வு')}</button>
        {mayBill && <button className="btn pri" disabled={!billChosen.length} onClick={() => nav('/veg/arrival-billing?arrival=' + billChosen.map(r => r.id).join(','))}>{L(`Bill selected (${billChosen.length})`, `தேர்ந்தவற்றுக்கு பில் (${billChosen.length})`)}</button>}
        {mayPatti && <button className="btn pri" disabled={!pchosen.length} title={L('Pay the farmer now at the arrival price; the shops are billed later as usual (not paid to the farmer again)', 'இப்போதே வரவு விலையில் பட்டி; கடைகளுக்கு பின்னர் பில்')} onClick={pattiSelected}>{L(`Patti now (${pchosen.length})`, `இப்போது பட்டி (${pchosen.length})`)}</button>}
        <small className="sub">{L('Bill opens Billing with the selected arrivals (check the buyers and Bill). Patti now opens the farmer\'s Patti with their vegetables ticked, at the arrival price; bill the shops later.', 'பில்: பில்லிங் திறக்கும். பட்டி: விவசாயி பட்டி திறக்கும்.')}</small></div>}
      {data && view !== 'cust' && view !== 'bycust' && view !== 'area' && view !== 'boxes' && (view === 'veg' ? byVegetable(data.rows) : rowsNow).some(r => r.lines.length > LINES_SHOWN) && <div className="fbar no-print"><button className="btn sm" onClick={() => { setAllOpen(v => !v); setOpened(new Set()); }}>{allOpen ? L('Show fewer vegetables', 'குறைவாக காட்டு') : L('Show all vegetables', 'எல்லா காய்கறிகளும்')}</button>
        <small className="sub">{view === 'veg' ? L(`Each vegetable shows its first ${LINES_SHOWN} lines; Show all opens the rest (click a line to open its arrival).`, `ஒவ்வொரு காய்கறியிலும் முதல் ${LINES_SHOWN} வரிகள்.`) : L(`Each arrival shows its first ${LINES_SHOWN} vegetables; Show all opens the rest.`, `ஒவ்வொரு வரவிலும் முதல் ${LINES_SHOWN} காய்கறிகள்; மீதம் 'அனைத்தும்'.`)}</small></div>}
      {data && view === 'boxes' && <div className="panel no-print"><div className="row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
        <label className="field">{L('From time', 'தொடக்க நேரம்')}<input type="time" value={clock.from} onChange={e => setClock(c => ({ ...c, from: e.target.value }))} /></label>
        <label className="field">{L('To time', 'முடிவு நேரம்')}<input type="time" value={clock.to} onChange={e => setClock(c => ({ ...c, to: e.target.value }))} /></label>
        {timed && <button type="button" className="btn sm" onClick={() => setClock({ from: '', to: '' })}>{L('Clear times', 'நேரத்தை நீக்கு')}</button>}</div>
        <small className="sub">{L('Optional. With a time, the dates above start and end at those times (for example 6:00 PM to 6:00 PM next day): arrivals are counted by the time they were entered, Retail sales by the time of the bill. The dates, farmer and vegetable filters apply; the status, shop, quality and search filters do not.', 'நேரம் கொடுத்தால் மேலே உள்ள தேதிகள் அந்த நேரத்தில் தொடங்கி முடியும்: வரவுகள் பதிவு நேரப்படியும், சில்லறை விற்பனை பில் நேரப்படியும் கணக்கிடப்படும்.')}</small></div>}
      {data && view === 'boxes' && (() => { const src = timed ? boxesTimed : deskOnly ? boxesAll : null;
        if (src && !src.data) return src.error ? <ErrorBox error={src.error} retry={src.reload} /> : <Loading />;
        const rows = timed ? src.data.rows : boxStatement(deskOnly ? boxesAll.data.rows : data.rows), sum = f => rows.reduce((t, x) => t + x[f], 0);
        // Print / PDF / Excel: the statement as shown (the page's dates and filters), with each column added up.
        const make = () => ({ title: L('Box statement', 'பெட்டி கணக்கு'), subtitle: `${dateText(range.from)}${timed && clock.from ? ' ' + clock.from : ''} – ${dateText(range.to)}${timed && clock.to ? ' ' + clock.to : ''}`,
          columns: [{ label: L('Farmer', 'விவசாயி') }, { label: L('Vegetable', 'காய்கறி') }, { label: L('Boxes received', 'பெற்ற பெட்டிகள்'), num: true }, { label: L('Issued to customers', 'வாடிக்கையாளருக்கு'), num: true },
            { label: L('Issued to', 'யாருக்கு'), lines: true }, { label: L('Sold (Retail bills)', 'விற்றவை'), num: true }, { label: L('Remaining', 'மீதம்'), num: true }],
          rows: rows.map(x => [x.farmer, x.itemName, x.received, x.issued, x.cust.map(c => `${c.label || L('No buyer', 'வாங்குபவர் இல்லை')}: ${c.boxes}`).join('\n'), x.sold, x.remaining]),
          foot: [L('Total', 'மொத்தம்'), '', sum('received'), sum('issued'), '', sum('sold'), sum('remaining')] });
        return <div className="panel">{rows.length > 0 && <div className="acts no-print"><ExportBar L={L} make={() => ({ ...make(), big: true })} /></div>}<p className="sub">{L('Boxes received from each farmer, issued to customers (lines with a buyer), sold on Retail bills, and what remains (lines with no buyer, not yet sold). Received = issued + sold + remaining. Drafts and discarded arrivals are not counted.', 'ஒவ்வொரு விவசாயியிடமிருந்து பெற்ற பெட்டிகள், வாடிக்கையாளருக்கு கொடுத்தவை, சில்லறை பில்லில் விற்றவை, மீதம். பெற்றவை = கொடுத்தவை + விற்றவை + மீதம்.')}</p>
          <DataTable rows={rows} rowKey={x => x.key} pageSize={100} empty={<>{L('No boxes received in these dates.', 'இந்த தேதிகளில் பெட்டிகள் இல்லை.')} {filtersOn && <button type="button" className="btn sm" onClick={clearFilters}>{L('Clear filters', 'வடிகட்டிகளை நீக்கு')}</button>}</>}
            totals={{ received: sum('received'), issued: sum('issued'), sold: sum('sold'), remaining: sum('remaining') }} columns={[
            { key: 'farmer', label: L('Farmer', 'விவசாயி'), render: x => <b>{x.farmer}</b> },
            { key: 'itemName', label: L('Vegetable', 'காய்கறி') },
            { key: 'received', label: L('Boxes received', 'பெற்ற பெட்டிகள்'), type: 'num' },
            { key: 'issued', label: L('Issued to customers', 'வாடிக்கையாளருக்கு'), type: 'num' },
            { key: 'cust', label: L('Issued to', 'யாருக்கு'), nosort: true, render: x => (x.cust.length ? <div>{x.cust.map(c => <div key={c.key}>{c.label}: <b>{c.boxes}</b></div>)}</div> : '') },
            { key: 'sold', label: L('Sold (Retail bills)', 'விற்றவை'), type: 'num' },
            { key: 'remaining', label: L('Remaining', 'மீதம்'), type: 'num', render: x => (x.remaining ? <b className="neg">{x.remaining}</b> : 0) }]} /></div>; })()}
      {data && view === 'area' && (() => { const areas = byArea(data.rows);
        // Print / PDF / Excel as on the screen: each area with its arrivals and farmers, the lines under them, and its weight, value and boxes.
        const make = () => ({ title: L('Arrivals by area', 'பகுதி வாரியாக வரவுகள்'), subtitle: `${dateText(range.from)} – ${dateText(range.to)}`,
          labels: { area: L('Area', 'பகுதி'), lines: L('Arrivals · farmers', 'வரவுகள் · விவசாயிகள்'), weight: L('Weight', 'எடை'), value: L('Value', 'மதிப்பு'), boxes: L('Boxes', 'பெட்டி'),
            arrival: L('Arrival', 'வரவு'), farmer: L('Farmer', 'விவசாயி'), vegetable: L('Vegetable', 'காய்கறி'), kg: L('Kg', 'கிலோ'), buyer: L('Buyer', 'வாங்குபவர்'), status: L('Status', 'நிலை'),
            arrivals: L('arrival(s)', 'வரவுகள்'), farmers: L('farmer(s)', 'விவசாயிகள்'), total: L('Total', 'மொத்தம்'), noArea: L('No area', 'பகுதி இல்லை') },
          areas: areas.map(a => ({ area: a.area, arrivals: a.arrivalCount, farmers: [...a.farmers], kg: kg(a.qtyMilli), valuePaise: a.valuePaise, boxes: a.trays,
            lines: a.lines.map(l => ({ no: l.no, farmer: l.vendor, vegetable: l.itemName, kg: kg(l.qtyMilli), boxes: l.trays || 0, buyer: l.buyer || '', status: statusWord(l.status) })) })),
          total: { kg: kg(areas.reduce((t, a) => t + a.qtyMilli, 0)), valuePaise: areas.reduce((t, a) => t + a.valuePaise, 0), boxes: areas.reduce((t, a) => t + a.trays, 0) } });
        return <div className="panel">{areas.length > 0 && <div className="acts no-print"><ExportBar L={L} make={make} print={printArea} pdf={pdfArea} excel={excelArea} /></div>}
          <DataTable rows={areas} rowKey={a => a.key} pageSize={50} empty={<>{L('No arrivals for these filters.', 'வரவுகள் இல்லை.')} {filtersOn && <button type="button" className="btn sm" onClick={clearFilters}>{L('Clear filters', 'வடிகட்டிகளை நீக்கு')}</button>}</>}
            totals={{ qtyMilli: kg(data.totals.qtyMilli), valuePaise: data.totals.valuePaise, trays: data.totals.trays }} columns={[
            { key: 'area', label: L('Area', 'பகுதி'), render: a => <b>{a.area || L('No area', 'பகுதி இல்லை')}</b> },
            { key: 'lines', label: L('Arrivals · farmers', 'வரவுகள் · விவசாயிகள்'), nosort: true, render: a => <div className="valines"><div className="sub"><b>{a.arrivalCount} {L('arrival(s)', 'வரவுகள்')}</b> · {a.farmerCount} {L('farmer(s)', 'விவசாயிகள்')}: {[...a.farmers].join(', ')}</div>
              <AreaLines L={L} a={a} onOpen={id => openRow((data && data.rows.find(x => x.id === id)) || { id })} /></div> },
            { key: 'qtyMilli', label: L('Weight', 'எடை'), type: 'num', render: a => kg(a.qtyMilli) },
            { key: 'valuePaise', label: L('Value', 'மதிப்பு'), type: 'money' },
            { key: 'trays', label: L('Boxes', 'பெட்டி'), type: 'num' }]} /></div>; })()}
      {data && view === 'bycust' && <div className="panel"><DataTable rows={byCustomer(data.rows)} rowKey={c => c.key} pageSize={50} empty={<>{L('No arrivals for these filters.', 'வரவுகள் இல்லை.')} {filtersOn && <button type="button" className="btn sm" onClick={clearFilters}>{L('Clear filters', 'வடிகட்டிகளை நீக்கு')}</button>}</>}
        totals={{ qtyMilli: kg(data.totals.qtyMilli), valuePaise: data.totals.valuePaise, trays: data.totals.trays }} columns={[
        { key: 'customer', label: L('Customer', 'வாடிக்கையாளர்'), render: c => <b>{c.key === '-' ? L('No buyer (into stock)', 'வாங்குபவர் இல்லை') : c.customer}</b> },
        { key: 'lines', label: L('Lines · arrivals · farmers', 'வரிகள் · வரவுகள் · விவசாயிகள்'), nosort: true, render: c => <div className="valines"><div className="sub"><b>{c.lines.length} {L('lines', 'வரிகள்')}</b> · {c.arrivalCount} {L('arrival(s)', 'வரவுகள்')} · {[...c.farmers].join(', ')}</div>
          <CustomerLines L={L} c={c} onOpen={id => openRow((data && data.rows.find(x => x.id === id)) || { id })} priceUser={priceUser} /></div> },
        { key: 'qtyMilli', label: L('Weight', 'எடை'), type: 'num', render: c => kg(c.qtyMilli) },
        { key: 'valuePaise', label: L('Value', 'மதிப்பு'), type: 'money' },
        { key: 'trays', label: L('Boxes', 'பெட்டி'), type: 'num' }]} /></div>}
      {data && view === 'veg' && <div className="panel"><DataTable rows={byVegetable(data.rows)} rowKey={v => v.key} pageSize={50} empty={<>{L('No arrivals for these filters.', 'வரவுகள் இல்லை.')} {filtersOn && <button type="button" className="btn sm" onClick={clearFilters}>{L('Clear filters', 'வடிகட்டிகளை நீக்கு')}</button>}</>}
        totals={{ qtyMilli: kg(data.totals.qtyMilli), leftMilli: kg(data.totals.leftMilli || 0), valuePaise: data.totals.valuePaise, trays: data.totals.trays }} columns={[
        { key: 'itemName', label: L('Vegetable', 'காய்கறி'), render: v => <b>{v.itemName}</b> },
        { key: 'lines', label: L('Arrivals · farmers', 'வரவுகள் · விவசாயிகள்'), nosort: true, render: v => <VegetableLines L={L} v={v} open={allOpen || opened.has(v.key)} onToggle={() => flipOpen(v.key)} onOpen={id => openRow((data && data.rows.find(x => x.id === id)) || { id })} priceUser={priceUser} canCheck={mayApprove} onCheck={id => nav('/veg/arrival-entry?check=1&id=' + id)} /> },
        { key: 'farmerCount', label: L('Farmers', 'விவசாயிகள்'), type: 'num' },
        { key: 'qtyMilli', label: L('Weight', 'எடை'), type: 'num', render: v => kg(v.qtyMilli) },
        { key: 'avgPaise', label: L('Avg ₹/kg', 'சராசரி விலை'), type: 'money' },
        { key: 'valuePaise', label: L('Value', 'மதிப்பு'), type: 'money' },
        { key: 'trays', label: L('Boxes received', 'பெற்ற பெட்டிகள்'), type: 'num' },
        { key: 'custBoxes', label: L('Boxes for each customer', 'வாடிக்கையாளர் வாரியாக பெட்டிகள்'), nosort: true, render: v => (v.custBoxes.length ? <div>{v.custBoxes.map(c => <div key={c.key}>{c.label || L('No buyer', 'வாங்குபவர் இல்லை')}: <b>{c.boxes}</b></div>)}</div> : '') },
        { key: 'leftMilli', label: L('Left to sell', 'மீதம்'), type: 'num', render: v => (v.leftMilli ? <b className="neg">{kg(v.leftMilli)}</b> : '') },
        ...(mayCheck ? [{ key: 'act', label: L('Check & approve', 'சரிபார்த்து ஒப்புதல்'), nosort: true, render: v => { const subm = [...new Map(v.lines.filter(l => l.status === 'submitted' && l.correction !== 'open').map(l => [l.id, l])).values()];
          return subm.length ? <div style={{ display: 'grid', gap: 6, justifyItems: 'start' }}>{subm.map(l => <button key={l.id} type="button" className="btn sm pri" onClick={e => { e.stopPropagation(); nav('/veg/arrival-entry?check=1&id=' + l.id); }}>{L('Check & approve', 'சரிபார்த்து ஒப்புதல்')} · {l.no}</button>)}</div> : null; } }] : [])]} /></div>}
      {view === 'cust' && mayCheck && <CustomerCheck ctx={ctx} range={range} onDone={reload} onShow={st => { setView('farmer'); setStatus(st); }} />}
      {view === 'lot' && !mayCheck && <p className="sub">{L('Checking and approving arrivals is for whoever approves them.', 'வரவுகளுக்கு ஒப்புதல் தருபவர் மட்டும்.')}</p>}
      {view === 'lot' && mayCheck && (!data ? <Loading /> : <div className="panel"><p className="sub" style={{ margin: '6px 0 10px' }}>{L('Every submitted arrival as one whole lot: all its vegetables together. Check & approve opens the whole lot at once.', 'சமர்ப்பித்த ஒவ்வொரு வரவும் முழுதாக. சரிபார்த்து ஒப்புதல் முழு வரவையும் திறக்கும்.')}</p>
        <DataTable rows={rowsNow.filter(r => r.status === 'submitted' && r.correction !== 'open')} rowKey={r => r.id} onRow={r => nav('/veg/arrival-entry?check=1&id=' + r.id)} pageSize={50} empty={L('No submitted arrivals waiting.', 'காத்திருக்கும் வரவுகள் இல்லை.')} columns={[
          { key: 'no', label: L('Arrival no. · date', 'வரவு எண் · தேதி'), render: r => <><b>{r.no}</b><br /><small className="sub">{dateText(r.date)}{r.time ? ' · ' + r.time : ''}</small>{r.createdBy && <><br /><small className="sub">{L('by', 'பதிவு')} {r.createdBy}{r.createdAt ? ` · ${enteredAt(r.createdAt)}` : ''}</small></>}</> }, { key: 'vendor', label: L('Vendor', 'விவசாயி') },
          { key: 'lines', label: L('Vegetables (whole lot)', 'காய்கறிகள்'), nosort: true, render: r => <ArrivalLines L={L} r={r} open onToggle={() => {}} priceUser={priceUser} /> },
          { key: 'qtyMilli', label: L('Weight', 'எடை'), type: 'num', render: r => kg(r.qtyMilli) }, { key: 'valuePaise', label: L('Value', 'மதிப்பு'), type: 'money' }, { key: 'trays', label: L('Boxes', 'பெட்டி'), type: 'num' },
          { key: 'act', label: '', nosort: true, render: r => <button type="button" className="btn sm pri" onClick={e => { e.stopPropagation(); nav('/veg/arrival-entry?check=1&id=' + r.id); }}>{L('Check & approve', 'சரிபார்த்து ஒப்புதல்')}</button> }]} /></div>)}
      {view === 'farmer' && (!data ? <Loading /> : <div className="panel"><DataTable rows={rowsNow} rowKey={r => r.id} onRow={openRow} pageSize={50}
        empty={<>{L('No arrivals for these filters.', 'வரவுகள் இல்லை.')} {filtersOn && <button type="button" className="btn sm" onClick={clearFilters}>{L('Clear filters', 'வடிகட்டிகளை நீக்கு')}</button>}</>} totals={{ qtyMilli: kg(data.totals.qtyMilli), soldMilli: kg(data.totals.soldMilli || 0), leftMilli: kg(data.totals.leftMilli || 0), ...(priceUser ? { valuePaise: data.totals.valuePaise } : {}), trays: data.totals.trays, soldBoxes: rowsNow.reduce((t, r) => t + (r.soldBoxes || 0), 0), boxesLeft: rowsNow.reduce((t, r) => t + (r.boxesLeft || 0), 0), bags: rowsNow.reduce((t, r) => t + (r.bags || 0), 0), traysIssued: rowsNow.reduce((t, r) => t + (r.traysIssued || 0), 0), returnsCount: data.totals.returnsCount }} columns={[
        ...((mayCheck && ready.length) || toBill.length ? [{ key: 'pick', label: '', nosort: true, render: r => (approvable(r) ? <input type="checkbox" aria-label={`Select ${r.no}`} checked={sel.has(r.id)} onClick={e => e.stopPropagation()} onChange={() => toggle(r.id)} /> : billable(r) || pattiable(r) ? <input type="checkbox" aria-label={`Select ${r.no} to bill or Patti`} checked={bsel.has(r.id)} onClick={e => e.stopPropagation()} onChange={() => btoggle(r.id)} /> : null) }] : []),
        { key: 'no', label: L('Arrival no. · date', 'வரவு எண் · தேதி'), render: r => <><b>{r.no}</b><br /><small className="sub">{dateText(r.date)}{r.time ? ' · ' + r.time : ''}</small>{r.createdBy && <><br /><small className="sub">{L('by', 'பதிவு')} {r.createdBy}{r.createdAt ? ` · ${enteredAt(r.createdAt)}` : ''}</small></>}</> }, { key: 'vendor', label: L('Vendor', 'விவசாயி') },
        { key: 'lines', label: L('Vegetables', 'காய்கறிகள்'), nosort: true, render: r => <ArrivalLines L={L} r={r} open={allOpen || opened.has(r.id)} onToggle={() => flipOpen(r.id)} priceUser={priceUser} /> },
        { key: 'qtyMilli', label: L('Weight', 'எடை'), type: 'num', render: r => kg(r.qtyMilli) },
        { key: 'soldMilli', label: L('Sold (retail)', 'விற்றது'), type: 'num', render: r => (r.soldMilli ? kg(r.soldMilli) : '') }, { key: 'leftMilli', label: L('Left to sell', 'மீதம்'), type: 'num', render: r => (r.leftMilli ? <b className="neg">{kg(r.leftMilli)}</b> : '') },
        { key: 'valuePaise', label: L('Value', 'மதிப்பு'), type: 'money' },
        { key: 'trays', label: L('Boxes', 'பெட்டி'), type: 'num', render: r => r.trays || '' },
        { key: 'soldBoxes', label: L('Sold boxes', 'விற்ற பெட்டி'), type: 'num', render: r => r.soldBoxes || '' }, { key: 'boxesLeft', label: L('Boxes left', 'மீத பெட்டி'), type: 'num', render: r => (r.boxesLeft ? <b className="neg">{r.boxesLeft}</b> : '') },
        { key: 'bags', label: L('Bags', 'பைகள்'), type: 'num', render: r => r.bags || '' },
        { key: 'traysIssued', label: L('Trays issued', 'கொடுத்த தட்டு'), type: 'num', render: r => r.traysIssued || '' }, { key: 'returnsCount', label: L('Trays returned', 'திரும்பிய தட்டு'), type: 'num', render: r => r.returnsCount || '' },
        { key: 'status', label: L('Status', 'நிலை'), render: r => <><Status s={r.status} />{['approved', 'partbilled'].includes(r.status) && r.lines.some(l => !l.billStatus) && r.lines.filter(l => !l.billStatus).every(l => l.paidPattiId) && <><br /><small className="sub">{L('In Patti: farmer paid; to sell (bill)', 'பட்டியில்: விவசாயிக்கு செலுத்தப்பட்டது; விற்க வேண்டும்')}</small></>}{r.correction === 'open' && <><br /><small className="fbadge gold" title={L('Correction asked', 'திருத்தம் கேட்டது')}>{L('Fix asked', 'திருத்தம்')}</small></>}</> },
        { key: 'act', label: '', nosort: true, render: r => <div style={{ display: 'grid', gap: 6, justifyItems: 'start' }}>{mainAct(r)}{moreAct(r)}{trayAct(r)}</div> }].filter(c => priceUser || (c.key !== 'ratePaise' && c.key !== 'valuePaise'))} /></div>)}
    </>
  );
}

// Billing approved arrivals: every approved line not billed yet, by buyer. Tick the lines (all are ticked), choose cash or credit for a buyer, and Bill:
// one invoice per buyer, at the arrival's price. An approver may change the price, bill the rejected kg at its own price, or mark a line all rejected
// as not billed, giving the reason. ?arrival= shows one arrival's lines.
function ToBill({ ctx }) {
  const { L } = ctx, [sp] = useSearchParams(), arrival = sp.get('arrival') || '', again = sp.get('again') === '1', nav = useNavigate();
  const [vendorId, setVendorId] = useState(sp.get('vendorId') || ''), [customerId, setCustomerId] = useState(''), [itemId, setItemId] = useState(''), items = useLoad(() => api('/veg/items'), []), [pick, setPick] = useState({}), [modes, setModes] = useState({}), [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [done, setDone] = useState(null), [billDate, setBillDate] = useState(ctx.data.today), [dateSet, setDateSet] = useState(false), [allDays, setAllDays] = useState(false);   // allDays: arrivals of every day, not only the bill date's
  const qs = `vendorId=${vendorId}&customerId=${customerId}&itemId=${itemId}&arrivalId=${arrival}`;
  const { data, error, reload } = useLoad(() => api('/veg/arrival-entries/to-bill?' + qs), [qs]);
  const approver = can(ctx, 'vegapprove');
  // Billing one arrival: the bill date starts as the arrival's date (an earlier day's arrival is billed on its own day), unless a date was chosen.
  useEffect(() => { if (data && arrival && !arrival.includes(',') && !dateSet && data.rows[0] && data.rows[0].date) setBillDate(data.rows[0].date < ctx.data.today ? data.rows[0].date : ctx.data.today); }, [data, arrival]); // eslint-disable-line react-hooks/exhaustive-deps
  // Bill again (a bill of these lines was deleted): an approver starts from the price of the deleted bill, with the reason filled in, to correct and save.
  const oldRate = r => (again && approver && r.deletedBill && r.deletedBill.ratePaise && r.deletedBill.ratePaise !== r.ratePaise ? rupeeField(r.deletedBill.ratePaise) : undefined);
  useEffect(() => { if (data) {
    setPick(Object.fromEntries(data.rows.filter(r => r.acceptedMilli > 0 && (r.customerId ? r.buyerActive : !!r.cashPayMode)).map(r => [billKey(r), { on: true, ...(oldRate(r) ? { rate: oldRate(r) } : {}) }])));
    const was = [...new Set(data.rows.filter(oldRate).map(r => r.deletedBill.invoiceNo))];
    if (was.length) setReason(r => r || `Billed again at the price of deleted bill ${was.join(', ')}`);
  } }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  const set = (r, patch) => setPick(p => ({ ...p, [billKey(r)]: { ...(p[billKey(r)] || {}), ...patch } }));
  // Only the arrivals of the bill date (an arrival opened from the register: all of its lines), unless every day is asked for. Lines not shown are not billed.
  const dayRows = arrival || allDays ? data.rows : data.rows.filter(r => r.date === billDate), otherDays = data.rows.length - dayRows.length;
  const plan = billPlan(dayRows, pick, modes);
  const byBuyer = new Map();
  for (const r of dayRows) { const k = r.customerId || '-'; if (!byBuyer.has(k)) byBuyer.set(k, []); byBuyer.get(k).push(r); }
  const go = async () => {
    setErr(''); setDone(null);
    if (plan.errors.length) { setErr(plan.errors[0]); return; }
    if (!plan.lines.length) { setErr(L('Tick the lines to bill', 'பில் செய்ய வரிகளைத் தேர்வு செய்யவும்')); return; }
    if (plan.decided && reason.trim().length < 5) { setErr(L('Give the reason for the price or rejected-kg decision (at least 5 letters)', 'காரணம் தரவும்')); return; }
    if (!window.confirm(L(`Make ${plan.groups.length} bill(s) for ${inr(plan.valuePaise)}, dated ${dateText(billDate)}?`, `${plan.groups.length} பில் செய்யவா?`))) return;
    setBusy(true);
    try {
      const r = await api('/veg/arrival-entries/bill', 'POST', { date: billDate, lines: plan.lines, reason: reason.trim() });
      setDone(r); setReason(''); setModes({}); reload();
      const joined = r.merged || [];   // a customer's later bill of the day (credit or cash) goes into the earlier one (one bill per customer per day)
      ctx.toast(joined.length ? L(`${r.invoices.length} bill(s): ${joined.map(m => `${m.from} added to ${m.into}`).join(', ')} (one bill per customer per day)`, `${joined.map(m => `${m.from} → ${m.into}`).join(', ')} (ஒரு நாளுக்கு ஒரு பில்)`)
        : L(`${r.invoices.length} bill(s) made`, `${r.invoices.length} பில்கள்`));
    } catch (x) { setErr(x.message); reload(); }
    setBusy(false);
  };
  return (
    <>
      <FinHead title={L('Billing', 'பில்லிங்')} sub={L('Approved arrivals not billed yet. One bill per buyer per day, at the arrival\'s price (billed again later the same day, it goes into that buyer\'s bill); nothing is typed again.', 'ஒப்புதல் பெற்ற வரவுகள்: ஒவ்வொரு வாங்குபவருக்கும் ஒரு பில்.')}>
        {arrival && <button className="btn" onClick={() => nav('/veg/arrival-billing')}>{L('All arrivals', 'அனைத்து வரவுகள்')}</button>}
      </FinHead>
      {done && <div className="panel" role="status" style={{ borderColor: 'var(--good, #1f7a4d)' }}><b className="pos">✓ {L('Bills made', 'பில்கள் செய்யப்பட்டன')}</b>
        <div className="acts" style={{ marginTop: 8 }}>{done.invoices.map(i => <Link key={i.id} className="btn sm" to={'/veg/invoices/' + i.id}>{i.invoiceNo} · {i.customer ? i.customer.name : ''} · {inr(i.totalPaise)}{i.payStatus === 'paid' ? ' · ' + L('cash', 'ரொக்கம்') : ''}</Link>)}</div>
        {(done.merged || []).length > 0 && <p className="sub" style={{ marginBottom: 0 }}>{L('One bill per customer per day', 'ஒரு நாளுக்கு ஒரு பில்')}: {done.merged.map(m => L(`${m.from} added to ${m.into}`, `${m.from} → ${m.into}`)).join(' · ')}</p>}</div>}
      <div className="filters"><label className="field">{L('Bill date', 'பில் தேதி')}<input type="date" value={billDate} max={ctx.data.today} onChange={e => { setBillDate(e.target.value || ctx.data.today); setDateSet(true); }} />
        {billDate < ctx.data.today && <small className="sub" style={{ color: 'var(--bad, #b42318)' }}>{L('An earlier day: the Super Admin or Vegetable Admin can bill it; others need a past-date approval for this date.', 'முந்தைய நாள்: சூப்பர் அட்மின் அல்லது ஒப்புதல் தேவை.')}</small>}</label>
        {!arrival && <label className="row" style={{ gap: 8, alignItems: 'center', alignSelf: 'end' }}><input type="checkbox" checked={allDays} onChange={e => setAllDays(e.target.checked)} />{L('Show arrivals of all days', 'எல்லா நாட்களின் வரவுகளும்')}</label>}
        {!arrival && !allDays && otherDays > 0 && <p className="note" style={{ margin: 0, alignSelf: 'end' }}>{L(`Showing the arrivals of ${dateText(billDate)} only. ${otherDays} line(s) of other days are waiting too: change the bill date or tick Show arrivals of all days.`, `${dateText(billDate)} வரவுகள் மட்டும். மற்ற நாட்களின் ${otherDays} வரிகளும் காத்திருக்கின்றன.`)}</p>}</div>
      {!arrival && <div className="filters">
        <div className="fwide"><PartyPicker ctx={ctx} kind="supplier" value={vendorId} allowAdd={false} all onChange={v => setVendorId(v || '')} label={L('Vendor', 'விவசாயி')} /></div>
        <div className="fwide"><PartyPicker ctx={ctx} kind="customer" value={customerId} allowAdd={false} all onChange={v => setCustomerId(v || '')} label={L('Buyer', 'வாங்குபவர்')} /></div>
        {items.data && <div className="fwide"><ItemPicker ctx={ctx} items={[{ id: '', name: L('All vegetables', 'அனைத்தும்'), variety: '' }, ...items.data.items]} value={itemId} onChange={v => setItemId(v || '')} label={L('Vegetable', 'காய்கறி')} /></div>}
      </div>}
      {dayRows.length === 0 && <div className="panel"><p className="sub">{L('Nothing waiting to be billed. Approve submitted arrivals in the arrival register.', 'பில் செய்ய எதுவும் இல்லை.')}</p></div>}
      {[...byBuyer.entries()].map(([cid, rows]) => { const first = rows[0]; return (
        <div className="panel" key={cid}>
          <div className="head"><h2>{first.buyer || L('No buyer', 'வாங்குபவர் இல்லை')}{!first.buyerActive && <span className="fbadge bad" style={{ marginLeft: 6 }}>{L('Inactive', 'செயலற்றது')}</span>}</h2>
            {<label className="field" style={{ margin: 0 }}><select aria-label={`Payment ${first.buyer}`} value={modes[cid] || 'credit'} onChange={e => setModes(m => ({ ...m, [cid]: e.target.value }))}>
              <option value="credit">{L('Credit', 'கடன்')}</option><option value="cash">{L('Cash (received now)', 'ரொக்கம்')}</option></select></label>}</div>
          <div className="scroll"><table className="vbill">
            <thead><tr><th></th><th>{L('Arrival', 'வரவு')}</th><th>{L('Vendor', 'விவசாயி')}</th><th>{L('Vegetable', 'காய்கறி')}</th><th className="r">{L('Kg to bill', 'பில் கிலோ')}</th><th className="r">{L('Price ₹/kg', 'விலை')}</th>
              <th>{L('Rejected kg', 'நிராகரிப்பு')}</th><th className="r">{L('Value', 'மதிப்பு')}</th></tr></thead>
            <tbody>{rows.map(r => { const p = pick[billKey(r)] || {}, cb = !r.customerId && (p.cashBill === undefined ? !!r.cashPayMode && !p.customerId : !!p.cashBill), rate = p.rate !== undefined && p.rate !== '' ? p.rate : rupeeField(r.ratePaise), one = billPlan([r], { [billKey(r)]: { ...p, on: true } }); return (
              <tr key={billKey(r)} className={p.on ? '' : 'off'}>
                <td><input type="checkbox" aria-label={`Bill ${r.itemName} ${r.no}`} checked={!!p.on} onChange={e => set(r, { on: e.target.checked })} /></td>
                <td><Link to={'/veg/arrival-entry?id=' + r.id}>{r.no}</Link><br /><small className="sub">{dateText(r.date)}</small></td>
                <td>{r.vendor}</td><td>{r.itemName}{r.deletedBill && <div><Link className="fbadge bad" to={'/veg/invoices/' + r.deletedBill.invoiceId}>{r.deletedBill.invoiceNo} {L('deleted', 'நீக்கப்பட்டது')}</Link> <small className="sub">{r.deletedBill.ratePaise ? `${L('was', 'முன்பு')} ${inr(r.deletedBill.ratePaise)}/kg` : ''}{r.deletedBill.reason ? ` · ${r.deletedBill.reason}` : ''}</small></div>}{!r.customerId && <div style={{ minWidth: 200, marginTop: 4 }}>{r.badBuyer && <small className="neg" style={{ display: 'block' }}>{L(`Buyer entered: ${r.badBuyer}`, `உள்ளிட்ட வாங்குபவர்: ${r.badBuyer}`)}</small>}{!cb && <PartyPicker ctx={ctx} kind="customer" allowAdd={false} value={p.customerId || ''} onChange={v => set(r, { customerId: v || '', on: !!v || p.on })} label={L('Shop to bill', 'பில் கடை')} />}
                  {/* or a CASH BILL: no customer name, paid in full now, by cash, UPI or bank (as on the Retail bill, without opening it) */}
                  <label className="check" style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '4px 0' }}><input type="checkbox" aria-label={`CASH BILL ${r.itemName} ${r.no}`} checked={cb} onChange={e => set(r, { cashBill: e.target.checked, on: e.target.checked || p.on })} /><b>{L('CASH BILL (paid now)', 'CASH BILL (இப்போது செலுத்தியது)')}</b></label>
                  {cb && <label className="field" style={{ margin: '0 0 4px' }}>{L('Paid by', 'செலுத்தும் முறை')}<select aria-label={`Paid by ${r.itemName} ${r.no}`} value={p.payMode || r.cashPayMode || 'cash'} onChange={e => set(r, { payMode: e.target.value })}>{MODES.map(([v, en, ta]) => <option key={v} value={v}>{L(en, ta)}</option>)}</select></label>}<Link className="sub" style={{ fontSize: 12 }} to={`/veg/farmer-patti?vendorId=${r.vendorId}&arrivals=${r.id}|${r.lineId}`}>{L('or Patti without bill ›', 'அல்லது பில் இல்லா பட்டி ›')}</Link></div>}</td>
                <td className="r num">{kg(r.acceptedMilli)}</td>
                <td className="r">{approver && r.acceptedMilli > 0 ? <input className="num" style={{ width: 90, textAlign: 'right' }} inputMode="decimal" aria-label={`Price ${r.itemName} ${r.no}`} value={rate} onChange={e => set(r, { rate: e.target.value })} />
                  : <span className="num">{r.acceptedMilli > 0 ? inr(r.ratePaise) : '–'}</span>}{rate !== rupeeField(r.ratePaise) && <><br /><small className="sub">{L('arrival', 'வரவு')} {inr(r.ratePaise)}</small></>}</td>
                <td>{r.rejectedMilli > 0 ? <>{kg(r.rejectedMilli)} <small className="sub">{L('not billed', 'பில் இல்லை')}</small>
                  {approver && <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4, flexWrap: 'wrap' }}>
                    {!p.noBill && <input style={{ width: 90 }} inputMode="decimal" placeholder={L('bill at ₹/kg', '₹/கிலோ')} aria-label={`Rejected price ${r.itemName} ${r.no}`} value={p.rejectedRate || ''} onChange={e => set(r, { rejectedRate: e.target.value })} />}
                    {r.acceptedMilli <= 0 && <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={!!p.noBill} onChange={e => set(r, { noBill: e.target.checked, rejectedRate: '' })} />{L('Mark not billed', 'பில் இல்லை')}</label>}</div>}</> : '–'}</td>
                <td className="r num">{p.noBill ? '–' : one.errors.length ? '–' : inr(one.valuePaise)}</td>
              </tr>); })}</tbody>
          </table></div>
        </div>); })}
      {dayRows.length > 0 && <>
        {plan.decided && <div className="panel"><label className="field">{L('Reason for the price or rejected-kg decision', 'விலை / நிராகரிப்பு முடிவுக்கான காரணம்')}<input value={reason} onChange={e => setReason(e.target.value)} maxLength="200" placeholder={L('Why? (at least 5 letters)', 'ஏன்?')} /></label></div>}
        {(err || plan.errors.length > 0) && <div className="alert" role="alert">{err || plan.errors[0]}</div>}
        <div className="vstick">
          <span className="sub">{plan.lines.length} {L('lines', 'வரிகள்')} · {plan.groups.length} {L('bills', 'பில்கள்')} · <b className="num">{kg(plan.groups.reduce((s, g) => s + g.qtyMilli, 0))}</b>{(() => { const t = dayRows.filter(r => (pick[billKey(r)] || {}).on).reduce((s, r) => s + (r.trays || 0), 0); return t ? <> · <b className="num">{t}</b> {L('trays / bags', 'தட்டு / பை')}</> : null; })()} · <b className="num">{inr(plan.valuePaise)}</b></span>
          <div className="acts"><button className="btn pri big" disabled={busy || !plan.lines.length} onClick={go}>{busy ? L('Billing…', 'பில் செய்கிறது…') : L('Bill', 'பில் செய்')}</button></div>
        </div></>}
    </>
  );
}

// One row per bill: the lines of the register that went into the same bill are shown together.
const byBill = rows => { const m = new Map(); for (const r of rows) { const k = r.invoiceId || r.id + r.lineId, a = m.get(k) || { ...r, key: k, lines: [], qtyMilli: 0, valuePaise: 0 }; a.lines.push(r); a.qtyMilli += r.qtyMilli; a.valuePaise += r.valuePaise; m.set(k, a); } return [...m.values()]; };
// Billing has two tabs: what is still to be billed, and what has been billed (each line with its invoice, to open or print).
function BilledLines({ ctx }) {
  const { L } = ctx, t = ctx.data.today, [range, setRange] = useSticky('recent-range', { from: t, to: t }), [q, setQ] = useState('');
  const { data, error, reload } = useLoad(() => api(`/veg/arrival-entries?status=billed&from=${range.from}&to=${range.to}&q=${encodeURIComponent(q)}`), [range.from, range.to, q]);
  const rows = data ? data.rows.filter(r => r.billStatus === 'billed') : [];
  return (
    <>
      <FinHead title={L('Billing', 'பில்லிங்')} sub={L('Arrivals already billed: open the bill to see or print it.', 'பில் செய்யப்பட்ட வரவுகள்: பில்லைத் திறந்து அச்சிடலாம்.')} />
      <Range ctx={ctx} value={range} onChange={setRange}><input className="fsearch" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Arrival no., vendor, vegetable, buyer, shop', 'எண், விவசாயி, காய், கடை')} aria-label="Search" /></Range>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <div className="panel"><DataTable rows={byBill(rows)} rowKey={r => r.key} pageSize={50}
        empty={L('Nothing billed in these dates.', 'இந்த தேதிகளில் பில் இல்லை.')} columns={[
          { key: 'invoiceNo', label: L('Bill', 'பில்'), render: r => (r.invoiceId ? <Link className="btn sm" to={'/veg/invoices/' + r.invoiceId}>{r.invoiceNo || L('Open', 'திற')}</Link> : '–') },
          { key: 'no', label: L('Arrival no. · date', 'வரவு எண் · தேதி'), render: r => <><Link to={'/veg/arrival-entry?id=' + r.id}>{r.no}</Link><br /><small className="sub">{dateText(r.date)}</small></> },
          { key: 'vendor', label: L('Vendor', 'விவசாயி') },
          { key: 'lines', label: L('Vegetables', 'காய்கறிகள்'), nosort: true, render: r => <div style={{ display: 'grid', gap: 4 }}>{r.lines.map(l => <div key={l.lineId}><b>{l.itemName}</b> · {kg(l.qtyMilli)}{l.ratePaise ? ` · ${inr(l.ratePaise)}/kg · ${inr(l.valuePaise)}` : ''}</div>)}</div> },
          { key: 'qtyMilli', label: L('Weight', 'எடை'), type: 'num', render: r => kg(r.qtyMilli) }, { key: 'valuePaise', label: L('Value', 'மதிப்பு'), type: 'money' },
          { key: 'shopNo', label: L('Buyer', 'வாங்குபவர்'), render: r => [r.buyer].filter(Boolean).join(' · ') || '–' }]} /></div>}
    </>
  );
}

export function ArrivalBilling({ ctx }) {
  const { L } = ctx, [sp] = useSearchParams(), [tab, setTab] = useState(sp.get('tab') || '');
  return (
    <>
      <Tabs label="Billing" value={tab} onChange={setTab} tabs={[['', L('To bill', 'பில் செய்ய')], ['billed', L('Billed', 'பில் செய்தவை')]]} />
      {tab === 'billed' ? <BilledLines ctx={ctx} /> : <ToBill ctx={ctx} />}
    </>
  );
}

// Recent arrivals: what was saved on a day, newest first, grouped by each save (the same time and person: one entry with several farmers makes one arrival per
// farmer, all saved together). Each save shows how many arrivals, vegetables, kg and value it made, to check at a glance that everything entered was saved.
export function RecentArrivals({ ctx }) {
  const { L } = ctx, nav = useNavigate(), [date, setDate] = useSticky('recent-date', ctx.data.today), [vendorId, setVendorId] = useState('');   // vendorId: one farmer's arrivals only
  const { data, error, reload } = useLoad(() => api(`/veg/arrival-entries?from=${date}&to=${date}`), [date]);
  const priceUser = can(ctx, 'veg', 'vegapprove', 'vegpurchase', 'vegsell', 'vegreports');
  const arrivals = data ? byArrival(data.rows).filter(a => a.date === date && (!vendorId || a.vendorId === vendorId)) : [];   // the day chosen only, drafts too
  const saves = [];
  for (const a of arrivals) {
    const k = `${a.date}|${a.time}|${a.createdBy}`;
    let s = saves.find(x => x.key === k);
    if (!s) { s = { key: k, date: a.date, time: a.time, by: a.createdBy, list: [] }; saves.push(s); }
    s.list.push(a);
  }
  const sum = (xs, f) => xs.reduce((t, x) => t + f(x), 0);
  const all = { arrivals: arrivals.length, lines: sum(arrivals, a => a.lines.length), qty: sum(arrivals, a => a.qtyMilli), value: sum(arrivals, a => a.valuePaise) };
  return (
    <>
      <FinHead title={L('Recent arrivals', 'சமீபத்திய வரவுகள்')} sub={L('Every save of the day, newest first: how many arrivals (one per farmer), vegetables and kg it made. Check that everything entered is here.', 'ஒவ்வொரு சேமிப்பும்: எத்தனை வரவுகள், காய்கறிகள், கிலோ.')}>
        <button className="btn" onClick={reload}>{L('Refresh', 'புதுப்பி')}</button>
      </FinHead>
      <div className="filters"><label className="field">{L('Date', 'தேதி')}<input type="date" value={date} max={nextDay(ctx.data.today)} onChange={e => setDate(e.target.value || ctx.data.today)} /></label>
        <div className="fwide"><PartyPicker ctx={ctx} kind="supplier" value={vendorId} allowAdd={false} all onChange={v => setVendorId(v || '')} label={L('Farmer', 'விவசாயி')} /></div>
        {data && <p style={{ margin: 0, alignSelf: 'end', fontSize: 16 }}>{vendorId ? L('Farmer total', 'விவசாயி மொத்தம்') : L('Day total', 'நாள் மொத்தம்')}: <b>{all.arrivals}</b> {L('arrivals', 'வரவுகள்')} · <b>{all.lines}</b> {L('vegetables', 'காய்கறிகள்')} · <b>{kg(all.qty)}</b>{priceUser && <> · <b>{inr(all.value)}</b></>}</p>}</div>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : !saves.length ? <div className="panel"><p className="sub">{L('Nothing saved on this day.', 'இந்த நாளில் எதுவும் சேமிக்கப்படவில்லை.')}</p></div>
        : saves.map(s => <div className="panel" key={s.key}>
          <div className="head" style={{ alignItems: 'center' }}><h3 style={{ margin: 0 }}>{L('Saved', 'சேமித்தது')} {dateText(s.date)} · {s.time}{s.by ? ` · ${s.by}` : ''}</h3>
            <span style={{ fontSize: 16 }}><b>{s.list.length}</b> {L('arrival(s)', 'வரவு')} · <b>{sum(s.list, a => a.lines.length)}</b> {L('vegetables', 'காய்கறிகள்')} · <b>{kg(sum(s.list, a => a.qtyMilli))}</b>{priceUser && <> · <b>{inr(sum(s.list, a => a.valuePaise))}</b></>}</span></div>
          <div className="scroll"><table className="vbill"><thead><tr><th>{L('Arrival', 'வரவு')}</th><th>{L('Farmer', 'விவசாயி')}</th><th className="r">{L('Vegetables', 'காய்கறிகள்')}</th><th className="r">{L('Kg', 'கிலோ')}</th>{priceUser && <th className="r">{L('Value', 'மதிப்பு')}</th>}<th>{L('Status', 'நிலை')}</th></tr></thead>
            <tbody>{s.list.map(a => <tr key={a.id} style={{ cursor: 'pointer' }} onClick={() => nav('/veg/arrival-entry?id=' + a.id)}>
              <td><Link to={'/veg/arrival-entry?id=' + a.id} onClick={e => e.stopPropagation()}><b>{a.no}</b></Link></td><td>{a.vendorCode ? a.vendorCode + ' · ' : ''}{a.vendor}</td>
              <td className="r num">{a.lines.length}</td><td className="r num">{kg(a.qtyMilli)}</td>{priceUser && <td className="r num">{inr(a.valuePaise)}</td>}<td><Status s={a.status} /></td></tr>)}</tbody></table></div>
        </div>)}
    </>
  );
}
