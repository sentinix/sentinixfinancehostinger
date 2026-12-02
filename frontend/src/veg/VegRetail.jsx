import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useLoad, FinHead, ErrorBox, Loading } from '../finance/ui.jsx';
import { inr, dateText } from '../finance/fin.js';
import { retailFigures, itemByCode, rupeeField, toPaise, requestId, vegPath, MODES, kg, doubleBillGroups } from './veg.js';
import BillSheet from './BillSheet.jsx';
import { can, PartyPicker, ItemPicker, usePrintPage, BILL_PAGE, WhatsAppPdf, askReason } from './parts.jsx';
import SearchSelect from '../components/SearchSelect.jsx';
import { deleteWithLinks, requestChange, deleteOwnOrAsk, ownToday } from './VegChanges.jsx';
import { shiftDay } from '../chit/dayReport.js';

// Vegetables → Retail bill: one customer's sale, as on the old FrmRetail screen. Code (or vegetable), the farmer's arrival it is sold from, kg, rate, boxes and
// value on each line (the farmer carries to the next line when they brought that vegetable too); on the right the veg value, the customer's old balance, the less
// amount, the collection and the bill amount. Never more than is left of an arrival; what is not sold stays in it for the next days. Each line goes to its
// farmer's Patti rate fixing. Every Save is its own bill number (POST /veg/retail-bills). Save & Print prints it.
// load: the Retail bill line's load invoice (a new line keeps the load of the line above).
const blankRow = (vendorId = '', load = '') => ({ key: Math.random().toString(36).slice(2), code: '', itemId: '', vendorId, load, pick: '', perBox: '', qty: '', rate: '', boxes: '', unit: '', kg: '' });
// A load line is sold by the box, the bag or the kg, whichever it was loaded with (kg only where the load invoice gave the kg).
const UNITS = [['box', 'Box', 'பெட்டி'], ['bag', 'Bag', 'பை'], ['kg', 'Kg', 'கிலோ'], ['loose', 'Loose kg', 'உதிரி கிலோ']];   // loose: kg of opened bags or boxes (Open bag / Open box on Load stock)
const unitsOf = a => (a ? UNITS.filter(([u]) => (u === 'box' ? a.boxes > 0 : u === 'bag' ? a.bags > 0 : u === 'loose' ? a.looseMilli > 0 : a.acceptedMilli > 0)).map(([u]) => u) : []);
// How far back a Retail bill offers load invoices with boxes left.
const LOAD_DAYS = 7;

export function OrderBill({ ctx }) { return <RetailBill ctx={ctx} order />; }

// order: the Order bill, the same screen with no farmer, arrival or boxes: vegetable, kg and price for a customer's order (POST /veg/order-bills). No stock is taken and nothing goes to a Patti.
export function RetailBill({ ctx, order = false }) {
  const { L } = ctx, today = ctx.data.today, billRef = useRef(null);
  const items = useLoad(() => api('/veg/items'), []), settings = useLoad(() => api('/veg/settings'), []);
  const [customerId, setCustomerId] = useState(''), [date, setDate] = useState(today), [rows, setRows] = useState([blankRow(), blankRow(), blankRow()]);
  const [collection, setCollection] = useState(''), [payType, setPayType] = useState('credit'), [mode, setMode] = useState('cash'), [less, setLess] = useState(''), [traysIssued, setTraysIssued] = useState(''), [traysReturned, setTraysReturned] = useState(''), [rid, setRid] = useState(requestId());
  const [party, setParty] = useState(null), [rates, setRates] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [saved, setSaved] = useState(null), [printNow, setPrintNow] = useState(false);
  // Editing a saved bill (?edit=id): its lines fill the form; what it took counts as left again; Save changes keeps its number (PUT); no reason is asked.
  const editId = new URLSearchParams(window.location.search).get('edit') || '', nav = useNavigate();
  const [editing, setEditing] = useState(null);
  usePrintPage(BILL_PAGE);   // Save & Print: the bill on its own paper
  const day = useLoad(() => api(`/veg/invoices?from=${today}&to=${today}`), [saved && saved.id]);
  const arr = useLoad(() => (order ? Promise.resolve({ rows: [] }) : api('/veg/retail-bills/arrivals?loads=only' + (editId ? '&editing=' + editId : ''))), [saved && saved.id, order, editId]);   // the load invoice lines with boxes left to sell
  useEffect(() => {
    if (!editId || !items.data) return;
    api(`/veg/${order ? 'order' : 'retail'}-bills/${editId}/lines`).then(r => {
      const byItem = Object.fromEntries((items.data.items || []).map(x => [x.id, x]));
      setEditing(r.invoice); setCustomerId(r.invoice.customerId); setDate(r.invoice.date); setLess(r.lessPaise ? rupeeField(r.lessPaise) : ''); setTraysIssued(r.traysIssued ? String(r.traysIssued) : ''); setTraysReturned(r.traysReturned ? String(r.traysReturned) : '');
      setRows([...r.lines.map(l => ({ ...blankRow(l.vendorId || '', !order && l.source === 'load' ? l.arrivalId : ''), code: (byItem[l.itemId] || {}).code || '', itemId: l.itemId, pick: !order && l.source === 'load' ? l.arrivalId + '|' + l.lineId : '',
        qty: String(l.qtyMilli / 1000), rate: rupeeField(l.ratePaise), unit: l.unit === 'bag' ? 'bag' : l.unit === 'loose' ? 'loose' : l.byBox || l.boxes ? 'box' : l.source === 'load' ? 'kg' : '',
        boxes: l.unit === 'bag' ? String(l.bags || l.qtyMilli / 1000) : l.byBox || l.boxes ? (l.boxes ? String(l.boxes) : '') : l.source === 'load' ? String(l.qtyMilli / 1000) : '', kg: l.kgPriced ? String(l.qtyMilli / 1000) : '' })), blankRow('', !order && r.lines.length && r.lines[r.lines.length - 1].source === 'load' ? r.lines[r.lines.length - 1].arrivalId : '')]);
    }).catch(e => setErr(e.message));
  }, [editId, items.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const grid = useRef(null);
  useEffect(() => {
    setParty(null); setRates(null);
    if (!customerId) return;
    api('/veg/parties/' + customerId).then(r => setParty(r.party)).catch(e => setErr(e.message));
    api('/veg/rates?customerId=' + customerId).then(setRates).catch(() => setRates(null));
  }, [customerId, saved && saved.id]);
  useEffect(() => { if (printNow && saved) { setPrintNow(false); setTimeout(() => window.print(), 300); } }, [printNow, saved]);
  if (!can(ctx, 'veg', 'vegsell', 'vegdesk')) return <p className="note">{L('The Retail bill needs the Vegetables selling permission.', 'சில்லறை பில்லுக்கு விற்பனை அனுமதி தேவை.')}</p>;
  if (!items.data || !arr.data || !settings.data) return items.error || arr.error || settings.error ? <ErrorBox error={items.error || arr.error || settings.error} /> : <Loading />;
  const list = items.data.items || [], s = settings.data.settings;
  // Delete a bill (an approver: at once, with a reason; its money received is reversed). Anyone else asks an approver to delete it.
  const approver = can(ctx, 'vegapprove'), delBill = (i, onDone) => (approver ? deleteWithLinks(ctx, { kind: 'invoice', id: i.id, no: i.invoiceNo, onDone }) : deleteOwnOrAsk(ctx, { kind: 'invoice', id: i.id, no: i.invoiceNo, own: ownToday(ctx, i.by, i.date), onDone }));
  // The latest load invoice date (tomorrow's load written in the evening): a Retail bill may be dated up to it, never after tomorrow.
  const tomorrow = shiftDay(today, 1), latestLoad = arr.data.rows.reduce((m, a) => (a.date > m && a.date <= tomorrow ? a.date : m), today);
  // Retail bill: sold from a load invoice by the box. The load number is chosen, then its farmer and vegetable (with the boxes left), the boxes and the rate per box.
  const arrivals = arr.data.rows.filter(a => a.date <= date && a.date >= shiftDay(date, -LOAD_DAYS)), keyOf = a => a.arrivalId + '|' + a.lineId, byKey = Object.fromEntries(arrivals.map(a => [keyOf(a), a]));
  // The unit of a line: the one chosen, else the first the load line has (box, then bag, then kg).
  const unitOf = r => { const us = unitsOf(byKey[r.pick]); return us.includes(r.unit) ? r.unit : us[0] || 'box'; };
  // Total kg typed on a box or bag line: billed as kg × price per kg (the boxes or bags are still taken from the load); empty: billed per box or bag.
  const kgPriced = r => !order && ['box', 'bag'].includes(unitOf(r)) && String(r.kg || '').trim() !== '';
  const boxN = r => (['kg', 'loose'].includes(unitOf(r)) ? Number(String(r.boxes || '').trim()) || 0 : parseInt(String(r.boxes || '').trim(), 10) || 0);
  // What each load line has given to the other lines of this bill (in that unit), so a line offers only what is really left.
  const usedOf = (pick, unit, exceptKey) => rows.reduce((t, r) => t + (r.pick === pick && r.key !== exceptKey && unitOf(r) === unit ? boxN(r) : 0), 0);
  const usedBoxes = (pick, exceptKey) => usedOf(pick, 'box', exceptKey);
  const leftIn = (a, unit) => (!a ? null : unit === 'bag' ? a.leftBags : unit === 'loose' ? (a.leftLooseMilli == null ? null : a.leftLooseMilli / 1000) : unit === 'kg' ? (a.leftMilli == null ? null : a.leftMilli / 1000) : a.leftBoxes);
  // The kg left on a load line that has kg, less what the other lines of this bill take of it (Total kg on box or bag lines, and lines sold by the kg).
  const kgOf = r => (kgPriced(r) ? Number(r.kg) || 0 : unitOf(r) === 'kg' ? boxN(r) : 0);
  const kgLeftFor = (r, a) => (!a || !(a.acceptedMilli > 0) || a.leftMilli == null ? null : Math.max(0, Math.round((a.leftMilli / 1000 - rows.reduce((t, x) => t + (x.pick === r.pick && x.key !== r.key ? kgOf(x) : 0), 0)) * 1000) / 1000));
  const kgOver = r => { const lf = kgPriced(r) ? kgLeftFor(r, byKey[r.pick]) : null; return lf !== null && kgOf(r) > lf ? lf : null; };
  const boxesLeftFor = (r, a) => { const u = unitOf(r), lf = leftIn(a, u); return lf == null ? null : Math.max(0, Math.round((lf - usedOf(r.pick, u, r.key)) * 1000) / 1000); };
  const leftText = (a, exceptKey) => [a.boxes > 0 ? `${Math.max(0, (a.leftBoxes || 0) - usedOf(keyOf(a), 'box', exceptKey))} ${L('boxes', 'பெட்டி')}` : '', a.bags > 0 ? `${Math.max(0, (a.leftBags || 0) - usedOf(keyOf(a), 'bag', exceptKey))} ${L('bags', 'பை')}` : '',
    a.acceptedMilli > 0 && a.leftMilli != null ? `${Math.max(0, Math.round((a.leftMilli / 1000 - rows.reduce((t, x) => t + (x.pick === keyOf(a) && x.key !== exceptKey ? kgOf(x) : 0), 0)) * 10) / 10)} kg` : '',   // kg sold by the kg, and Total kg typed on box / bag lines
    a.looseMilli > 0 && a.leftLooseMilli != null ? `${Math.max(0, Math.round((a.leftLooseMilli / 1000 - usedOf(keyOf(a), 'loose', exceptKey)) * 10) / 10)} kg ${L('loose', 'உதிரி')}` : ''].filter(Boolean).join(' · ') + ' ' + L('left', 'மீதம்');
  const oldMark = a => (a.old ? (a.ageDays === 1 ? L("Yesterday's · ", 'நேற்றையது · ') : L(`${a.ageDays} days old · `, `${a.ageDays} நாள் பழையது · `)) : '');
  const loads = [...new Map(arrivals.map(a => [a.arrivalId, a])).values()].sort((x, y) => (y.date || '').localeCompare(x.date || '') || String(y.no).localeCompare(String(x.no)));
  const loadOptions = loads.map(ld => { const ls = arrivals.filter(a => a.arrivalId === ld.arrivalId), bx = ls.reduce((t, a) => t + Math.max(0, (a.leftBoxes || 0) - usedOf(keyOf(a), 'box', '')), 0), bg = ls.reduce((t, a) => t + Math.max(0, (a.leftBags || 0) - usedOf(keyOf(a), 'bag', '')), 0);
    return { value: ld.arrivalId, label: `${oldMark(ld)}${ld.no} · ${dateText(ld.date)} · ${[bx ? `${bx} ${L('boxes', 'பெட்டி')}` : '', bg ? `${bg} ${L('bags', 'பை')}` : ''].filter(Boolean).join(' · ') || L('kg', 'கிலோ')} ${L('left', 'மீதம்')}` }; });
  // After the vegetable: every load line of it with something left, by load invoice and farmer (earlier loads marked).
  // Today's loads first; earlier loads below, in red (sell them first).
  // Stock by quality, as on the Arrival entry: GOOD lots first, then MUDAKKU (a load line keyed Average or Poor, or a Mudakku arrival line; Mudakku on the farmer's Patti).
  const lotC = a => (a.mudakku ? 'mud' : 'good'), lotW = c => (c === 'mud' ? L('MUDAKKU', 'முடக்கு') : L('GOOD', 'நல்லது'));
  const lotTag = c => <span className={'fbadge ' + (c === 'mud' ? 'gold' : 'good')} style={{ fontSize: 11, padding: '0 6px' }}>{lotW(c)}</span>;
  const stockByQ = r => ['good', 'mud'].map(c => ({ c, text: arrivals.filter(a => r.itemId && a.itemId === r.itemId && lotC(a) === c).map(a => leftText(a, r.key)).filter(Boolean).join(' + ') })).filter(x => x.text);
  const optionsFor = r => arrivals.filter(a => r.itemId && a.itemId === r.itemId).sort((x, y) => (!!x.old - !!y.old) || String(y.date).localeCompare(String(x.date)) || (lotC(x) === lotC(y) ? 0 : lotC(x) === 'good' ? -1 : 1) || String(x.no).localeCompare(String(y.no))).map(a => ({ value: keyOf(a), cls: a.old ? 'old' : '',
    label: `${lotW(lotC(a))} · ${oldMark(a)}${a.no}${a.loadNo ? ' (' + a.loadNo + ')' : ''} · ${[a.farmerCode, a.farmer].filter(Boolean).join(' · ')} · ${leftText(a, r.key)}` }));
  // Boxes, bags (and kg, when a load has kg or opened bags): the quantity is typed in the unit the line is sold by.
  const qtyCells = [['box', 'Boxes', 'பெட்டி', false], ['bag', 'Bags', 'பை', false], ...(arrivals.some(a => a.acceptedMilli > 0 || a.looseMilli > 0) ? [['kg', 'Kg', 'கிலோ', true]] : [])];
  const byId = Object.fromEntries(list.map(i => [i.id, i]));
  const rateFor = itemId => { if (!rates) return ''; const last = rates.lastForCustomer && rates.lastForCustomer[itemId]; if (last && last.date === today) return rupeeField(last.ratePaise); return rates.rates && rates.rates[itemId] ? rupeeField(rates.rates[itemId]) : ''; };
  // Both bills: Credit (nothing paid now), Paid in full (the bill's own amount) or Part payment (the amount typed); how it is paid (cash / UPI / bank) goes with it.
  // A Retail bill line is worked out as boxes × rate per box.
  const calc = order ? rows : rows.map(r => ({ ...r, qty: kgPriced(r) ? r.kg : r.boxes }));
  // The shop's CASH BILL customer chosen (or brought from the arrival's buyer): a counter sale like a bill with no customer: paid in full now, no old balance.
  const cashParty = !!(party && party.shopNo === 'CASH');
  const base = { oldBalancePaise: party && !cashParty ? party.duePaise || 0 : 0, less, taxPct: s.taxEnabled ? s.taxRatePct : 0, roundOff: s.roundOff };
  // Retail bill with no customer: an unknown buyer at the counter (goes on CASH BILL), always paid in full now.
  const walkIn = !order && !editing && (!customerId || cashParty), pay = walkIn || (cashParty && !editing) ? 'full' : payType;
  const effCollection = pay === 'full' ? rupeeField(retailFigures(calc, { ...base, collection: '' }).totalPaise) : pay === 'part' ? collection : '';
  const f = retailFigures(calc, { ...base, collection: effCollection });
  // The Vegetable admin (and the Super Admin) may sell more than is left once the Super Admin approves it: the screen only marks the line, and the server
  // refuses it (offering to ask) until an approval is there.
  const canAsk = !!ctx.user.isAdmin || can(ctx, 'vegapprove');
  if (!order) {
    f.errors = f.errors.map(e => e.replace(/enter the quantity/, 'enter how many (boxes, bags or kg)'));
    rows.forEach((r, i) => {
      const a = byKey[r.pick], left = boxesLeftFor(r, a), kl = kgOver(r);
      if (a && kl !== null && !canAsk) f.errors.unshift(L(`Line ${i + 1}: only ${kl} kg of ${a.itemName} is left in this load`, `வரி ${i + 1}: இந்த லோடில் ${a.itemName} ${kl} கிலோ மட்டுமே மீதம்`));
      if (r.itemId && !a) f.errors.unshift(L(`Line ${i + 1}: choose the load invoice and farmer`, `வரி ${i + 1}: லோடு, விவசாயியைத் தேர்வு செய்யவும்`));
      else if (a && left !== null && boxN(r) > left && !canAsk) { const u = unitOf(r), w = u === 'bag' ? L('bag(s)', 'பை') : u === 'kg' ? 'kg' : u === 'loose' ? L('kg loose', 'உதிரி கிலோ') : L('box(es)', 'பெட்டி'); f.errors.unshift(L(`Line ${i + 1}: only ${left} ${w} of ${a.itemName} are left in load ${a.no}`, `வரி ${i + 1}: லோடு ${a.no} இல் ${left} ${w} மட்டும்`)); }
    });
  }
  // Order bill: kg per box and boxes are not used. A new line at the end keeps the farmer and the load of the line above.
  // A load chosen on a line is also taken by the empty lines below it (until a line with its own load).
  const set = (i, patch) => setRows(rs => { let n = rs.map((r, j) => (j === i ? { ...r, ...patch } : r));
    if ('load' in patch) { let stop = false; n = n.map((r, j) => { if (j <= i || stop) return r; if (r.itemId || r.code || r.pick || (r.load && r.load !== rs[i].load)) { stop = true; return r; } return { ...r, load: patch.load }; }); }
    return i === n.length - 1 && (n[i].itemId || n[i].code || n[i].pick) ? [...n, blankRow('', n[i].load || '')] : n; });
  // A load line chosen: its vegetable fills the line (with its code), and the load's selling price as the rate per box when the line has none.
  const pickLine = (i, v) => { const a = byKey[v]; if (!a) { set(i, { pick: '' }); return; } const it = byId[a.itemId]; set(i, { pick: v, unit: unitsOf(a)[0] || 'box', itemId: a.itemId, code: it ? it.code || '' : rows[i].code, rate: rows[i].rate || (a.spPaise ? rupeeField(a.spPaise) : '') }); };
  // The arrival for a vegetable (oldest first): the same farmer as the line above when they brought it, else the farmer's when only one farmer has it, else to choose.
  const pickFor = (i, itemId) => { if (!order) { const mine = arrivals.filter(a => a.itemId === itemId); return mine.length === 1 ? keyOf(mine[0]) : ''; }   // the load's only line of that vegetable
    const mine = arrivals.filter(a => a.itemId === itemId), prev = i > 0 ? (byKey[rows[i - 1].pick] || {}).vendorId : '', same = mine.find(a => a.vendorId === prev);
    return same ? keyOf(same) : mine.length && mine.every(a => a.vendorId === mine[0].vendorId) ? keyOf(mine[0]) : ''; };   // one farmer only: their oldest arrival
  const spOf = pick => { const a = byKey[pick]; return a && a.spPaise ? rupeeField(a.spPaise) : ''; };
  const rateOf = (i, itemId, pick) => (order ? rateFor(itemId) : spOf(pick));
  const pickItem = (i, itemId) => { const it = byId[itemId], pick = rows[i].itemId === itemId && rows[i].pick ? rows[i].pick : pickFor(i, itemId); set(i, { itemId, code: it ? it.code || '' : '', rate: rows[i].rate || rateOf(i, itemId, pick), pick }); };
  // A code that matches no vegetable (or an empty one) clears the line's vegetable and rate, so a wrong code is never billed.
  const typeCode = (i, code) => { const it = itemByCode(list, code); if (!it) { set(i, { code, itemId: '', rate: '', pick: '' }); return; } const pick = rows[i].itemId === it.id && rows[i].pick ? rows[i].pick : pickFor(i, it.id);
    set(i, { code, itemId: it.id, rate: rows[i].itemId === it.id && rows[i].rate ? rows[i].rate : rateOf(i, it.id, pick), pick }); };
  // Another load chosen on a line: its farmer, vegetable and rate are chosen again from that load.
  const pickLoad = (i, load) => { if (load === rows[i].load) return; set(i, { load, pick: '', itemId: '', code: '', rate: '', boxes: '' }); };
  // Enter moves to the next box (and to the next line from the last box of a line), like the old screen.
  const enter = e => {
    if (e.key !== 'Enter' || e.target.tagName === 'BUTTON') return;
    const boxes = [...grid.current.querySelectorAll('input:not([disabled]), select')], at = boxes.indexOf(e.target);
    if (at >= 0) { e.preventDefault(); const next = boxes[at + 1]; if (next) { next.focus(); if (next.select) next.select(); } }
  };
  const reset = () => { setRows([blankRow(), blankRow(), blankRow()]); setCollection(''); setPayType('credit'); setLess(''); setTraysIssued(''); setTraysReturned(''); setMode('cash'); setRid(requestId()); setErr(''); };
  const save = async print => {
    setErr('');
    if (!customerId && order) { setErr(L('Choose the customer (Viyabari)', 'வியாபாரியைத் தேர்வு செய்யவும்')); return; }
    if (f.errors.length) { setErr(f.errors[0]); return; }
    if (!order && !editing && party && party.stopped && party.stopped.stopOn && pay !== 'full') { setErr(L(`Credit billing is stopped for ${party.name}: collect a payment first, or make this bill Paid in full.`, `${party.name}: கடன் பில் நிறுத்தப்பட்டது; முதலில் பணம் பெறவும் அல்லது முழுதாக செலுத்தியதாக போடவும்.`)); return; }
    if (!editing && pay === 'part' && !(toPaise(collection) > 0)) { setErr(L('Enter the amount paid now (a part payment)', 'செலுத்திய தொகையை உள்ளிடவும்')); return; }
    setBusy(true);
    if (editing) {
      try {
        const inv = await api(`/veg/${order ? 'order' : 'retail'}-bills/${editing.id}`, 'PUT', { less, ...(order ? (customerId && customerId !== editing.customerId ? { customerId } : {}) : { traysIssued, traysReturned }), lines: f.lines.map(l => { if (order) return { itemId: l.itemId, qty: l.qty, rate: l.rate }; const a = byKey[l.pick] || {}, u = unitOf(l); return { source: 'load', arrivalId: a.arrivalId, lineId: a.lineId, unit: u, rate: l.rate, byBox: u === 'box', ...(kgPriced(l) ? { kg: l.kg } : {}), ...(u === 'bag' ? { bags: l.boxes } : u === 'kg' || u === 'loose' ? { qty: l.boxes } : { boxes: l.boxes }) }; }) });
        ctx.toast(`${L('Bill', 'பில்')} ${inv.invoiceNo} ${L('changed', 'மாற்றப்பட்டது')} · ${inr(inv.totalPaise)}`);
        nav(vegPath.invoice(inv.id) + (print ? '?print=1' : ''), { replace: true });   // the saved bill takes the form's place: Back goes where the form was opened from
      } catch (x) { setErr(x.message); }
      setBusy(false); return;
    }
    try {
      const inv = await api(order ? '/veg/order-bills' : '/veg/retail-bills', 'POST', { customerId: walkIn ? '' : customerId, date, ...(order || walkIn ? {} : { traysIssued, traysReturned }), lines: f.lines.map(l => { if (order) return { itemId: l.itemId, qty: l.qty, rate: l.rate }; const a = byKey[l.pick] || {}, u = unitOf(l); return { source: 'load', arrivalId: a.arrivalId, lineId: a.lineId, unit: u, rate: l.rate, byBox: u === 'box', ...(kgPriced(l) ? { kg: l.kg } : {}), ...(u === 'bag' ? { bags: l.boxes } : u === 'kg' ? { qty: l.boxes } : { boxes: l.boxes }) }; }), less, paid: f.collectionPaise ? effCollection : '', mode, requestId: rid });
      setSaved(inv); ctx.toast(inv.mergedFrom ? L(`${inv.mergedFrom} added to ${inv.invoiceNo} (one bill per customer per day) · ${inr(inv.totalPaise)}`, `${inv.mergedFrom} → ${inv.invoiceNo} (ஒரு நாளுக்கு ஒரு பில்) · ${inr(inv.totalPaise)}`) : `${L('Bill', 'பில்')} ${inv.invoiceNo} · ${inr(inv.totalPaise)}`); reset();
      if (print) setPrintNow(true);
    } catch (x) { setErr(x.message); }   // more than is left in a load: refused, no approval lets it
    setBusy(false);
  };
  const money = (label, value, tone) => <div className="vretail-fig"><span>{label}</span><b className={tone || ''}>{value}</b></div>;
  return (
    <>
      <div className="no-print">
        <FinHead title={order ? L('Order bill', 'ஆர்டர் பில்') : L('Retail bill', 'சில்லறை பில்')} sub={order ? L('A customer\'s order: the code or vegetable, kg and price. No arrival, no farmer, no boxes: no stock is taken and nothing goes to a Patti. Every Save is a new bill number.', 'வாடிக்கையாளர் ஆர்டர்: காய்கறி, கிலோ, விலை. வரவு, விவசாயி, பெட்டி இல்லை; இருப்பு எடுக்கப்படாது; பட்டிக்கு போகாது.') : L('One customer\'s sale from load invoices: the code or vegetable, then the load invoice and farmer it comes from (with what is left), the boxes or bags (or kg) and the rate per unit. It is taken off that load; never more than is left (earlier loads are marked). Each line goes to its farmer\'s Patti rate fixing. Every Save is a new bill number.',
          'லோடு பில்லிலிருந்து பெட்டி வாரியாக ஒரு வியாபாரியின் விற்பனை: லோடு பில் எண், அதன் விவசாயி, காய்கறி (மீத பெட்டிகள்), பெட்டிகள், பெட்டிக்கு விலை. மதிப்பு = பெட்டி × விலை. பெட்டிகள் அந்த லோடிலிருந்து குறையும்.')} />
        <div className="panel vretail" ref={grid} onKeyDown={enter}>
          <div className="vretail-top">
            <label className="field">{L('Bill No.', 'பில் எண்')}<input value={editing ? editing.invoiceNo : L('New', 'புதியது')} disabled /></label>
            <label className="field">{L('Date', 'தேதி')}<input type="date" value={date} max={latestLoad} disabled={!!editing} onChange={e => setDate(e.target.value || today)} />
              {!editing && latestLoad > today && date !== latestLoad && <button type="button" className="btn sm" style={{ marginTop: 4 }} onClick={() => setDate(latestLoad)}>{L(`Bill ${dateText(latestLoad)}'s load`, `${dateText(latestLoad)} லோடு பில்`)}</button>}
              {date > today && <small className="sub" style={{ color: 'var(--bad, #b42318)' }}>{L("Tomorrow's load: this bill is dated tomorrow", 'நாளைய லோடு: இந்த பில் நாளைய தேதி')}</small>}</label>
            <div className="vretail-cust">{editing && order ? <><PartyPicker ctx={ctx} kind="customer" value={customerId} onChange={v => setCustomerId(v || editing.customerId)} allowAdd={false} label={L('Viyabari (customer)', 'வியாபாரி')} />
              {customerId !== editing.customerId && <small className="sub">{L(`The bill goes from ${editing.customer ? editing.customer.name : ''} to this customer: their balance and credit limit. Not while money was received on it.`, 'பில் இந்த வியாபாரிக்கு மாறும்.')}</small>}</>
              : editing ? <div className="field">{L('Viyabari (customer)', 'வியாபாரி')}<b>{editing.customer ? editing.customer.name : 'CASH BILL'}</b></div> : <PartyPicker ctx={ctx} kind="customer" value={customerId} onChange={setCustomerId} label={order ? L('Viyabari (customer)', 'வியாபாரி') : L('Viyabari (customer) · leave empty for an unknown buyer', 'வியாபாரி · தெரியாத வாங்குபவருக்கு காலியாக விடவும்')} />}
              {walkIn && <small className="sub">{L('No customer: billed as CASH BILL and paid in full now.', 'வாடிக்கையாளர் இல்லை: CASH BILL ஆக, முழுவதும் இப்போது செலுத்தப்படும்.')}</small>}</div>
          </div>
          <div className="vretail-body">
            {!order && customerId && party && party.stopped && <div className="alert" role="alert" style={{ borderLeft: '6px solid #b42318', margin: '6px 0' }}>
              <b className="neg">{party.stopped.stopOn ? L('CREDIT BILLING STOPPED', 'கடன் பில் நிறுத்தப்பட்டது') : L('HIGH ALERT · stopped buying', 'அவசரம் · வாங்குவதை நிறுத்தியவர்')}</b>
              {' · '}{L(`${party.name} has no bill for ${party.stopped.days} days (last ${party.stopped.lastBillNo || ''} on ${dateText(party.stopped.lastBill)}) and has paid nothing since; owes ${inr(party.duePaise || 0)}.`, `${party.name}: ${party.stopped.days} நாட்களாக பில் இல்லை (கடைசி ${party.stopped.lastBillNo || ''}, ${dateText(party.stopped.lastBill)}), அதன் பின் எதுவும் செலுத்தவில்லை; நிலுவை ${inr(party.duePaise || 0)}.`)}
              {' '}{party.stopped.stopOn ? L('Collect a payment first (any amount), or make this bill Paid in full.', 'முதலில் பணம் பெறவும் (எந்தத் தொகையும்), அல்லது இந்த பில்லை முழுதாக செலுத்தியதாக போடவும்.') : L('Collect the old balance.', 'பழைய பாக்கியை வசூலிக்கவும்.')}</div>}
            <div className="scroll"><table className="asprint vretail-grid">
              <thead><tr><th className="num">#</th><th className="l">{L('Code', 'குறியீடு')}</th><th className="l">{L('Vegetable name', 'காய்கறி')}</th>{!order && <th className="l">{L('Load invoice · farmer (left)', 'லோடு · விவசாயி (மீதம்)')}</th>}{!order && qtyCells.map(([u, label, ta]) => <th key={u} className="num">{L(label, ta)}</th>)}{!order && <th className="num">{L('Total kg', 'மொத்த கிலோ')}</th>}{order && <th className="num">{L('Kgs.', 'கிலோ')}</th>}<th className="num">{order ? L('Rate', 'விலை') : L('Price', 'விலை')}</th><th className="num">{L('Value', 'தொகை')}</th></tr></thead>
              <tbody>{rows.map((r, i) => { const l = f.lines.find(x => x.key === r.key);
                return <tr key={r.key}>
                  <td className="num">{i + 1}</td>
                  <td><input aria-label={L(`Code, line ${i + 1}`, `குறியீடு ${i + 1}`)} value={r.code} onChange={e => typeCode(i, e.target.value)} style={{ width: '4.2em' }} /></td>
                  <td style={{ minWidth: '10em' }}><ItemPicker ctx={ctx} items={list} value={r.itemId} onChange={v => pickItem(i, v)} ariaLabel={L(`Vegetable, line ${i + 1}`, `காய்கறி ${i + 1}`)} tabPicks /></td>
                  {!order && <td style={{ minWidth: '14em' }}>{r.itemId && !optionsFor(r).length ? <span className="neg" style={{ fontSize: 13 }}>{L('No load has this vegetable left', 'இந்த காய்கறி எந்த லோடிலும் மீதம் இல்லை')}</span>
                    : <SearchSelect value={r.pick} options={optionsFor(r)} onChange={v => pickLine(i, v)} ariaLabel={L(`Load invoice and farmer, line ${i + 1}`, `லோடு, விவசாயி ${i + 1}`)} L={L} placeholder={r.itemId ? L('Load invoice · farmer…', 'லோடு · விவசாயி…') : L('Choose the vegetable first', 'முதலில் காய்கறி')} disabled={!r.itemId} tabPicks />}
                    {/* What this farmer's load line has left once this line and the others above are taken (not saved yet): so the next line is not typed over it */}
                    {r.itemId && !byKey[r.pick] && stockByQ(r).length > 0 && <small className="sub" style={{ display: 'block', fontSize: 11.5, lineHeight: 1.4 }}>{stockByQ(r).map(x => <span key={x.c} style={{ marginRight: 8 }}>{lotTag(x.c)} <b>{x.text}</b></span>)}</small>}
                    {byKey[r.pick] && <small className="sub" style={{ display: 'block', fontSize: 11.5, lineHeight: 1.25 }}>{lotTag(lotC(byKey[r.pick]))} {L('After this line', 'இந்த வரிக்குப் பின்')}: <b>{leftText(byKey[r.pick], '')}</b></small>}</td>}
                  {!order && qtyCells.map(([u, label, ta, kgLike]) => { const a = byKey[r.pick], has = unitsOf(a).includes(u) || (u === 'kg' && unitsOf(a).includes('loose')), uu = u === 'kg' && a && !unitsOf(a).includes('kg') ? 'loose' : u, mine = unitOf(r) === uu && r.unit === uu;
                    const lf = mine ? boxesLeftFor(r, a) : has ? (() => { const v = leftIn(a, uu); return v == null ? null : Math.max(0, Math.round((v - usedOf(r.pick, uu, r.key)) * 1000) / 1000); })() : null;
                    return <td key={u}><input inputMode={kgLike ? 'decimal' : 'numeric'} aria-label={L(`${label}, line ${i + 1}`, `${ta} ${i + 1}`)} disabled={!has} value={mine ? r.boxes : ''} placeholder={has && lf !== null ? L(`of ${lf}`, `${lf} இல்`) : ''}
                      onChange={e => set(i, { unit: uu, boxes: e.target.value })} className={mine && lf !== null && boxN(r) > lf ? 'over' : ''} style={{ width: '4.2em', textAlign: 'right' }} />
                      {mine && lf !== null && boxN(r) > lf && <small className="neg" role="alert" style={{ display: 'block', fontSize: 11, lineHeight: 1.2, whiteSpace: 'nowrap' }}>{L(`Only ${lf} left`, `${lf} மட்டுமே மீதம்`)}</small>}</td>; })}
                  {!order && <td><input inputMode="decimal" aria-label={L(`Total kg, line ${i + 1}`, `மொத்த கிலோ ${i + 1}`)} disabled={!r.pick || !['box', 'bag'].includes(unitOf(r))} value={['box', 'bag'].includes(unitOf(r)) ? r.kg || '' : ''}
                    title={L('The weight: with it the line is priced per kg; leave it empty to price per box or bag', 'எடை: இருந்தால் கிலோ விலை; இல்லையெனில் பெட்டி / பை விலை')} onChange={e => set(i, { kg: e.target.value })} className={kgOver(r) !== null ? 'over' : ''} style={{ width: '5em', textAlign: 'right' }} />
                    {kgOver(r) !== null && <small className="neg" role="alert" style={{ display: 'block', fontSize: 11, lineHeight: 1.2, whiteSpace: 'nowrap' }}>{L(`Only ${kgOver(r)} kg left`, `${kgOver(r)} கிலோ மட்டுமே மீதம்`)}</small>}</td>}
                  {order && <td><input inputMode="decimal" aria-label={L(`Kgs, line ${i + 1}`, `கிலோ ${i + 1}`)} value={r.qty} onChange={e => set(i, { qty: e.target.value })} style={{ width: '5em', textAlign: 'right' }} /></td>}
                  <td><input inputMode="decimal" aria-label={order ? L(`Rate, line ${i + 1}`, `விலை ${i + 1}`) : L(`Price, line ${i + 1}`, `விலை ${i + 1}`)} value={r.rate} placeholder={order || !r.pick ? '' : kgPriced(r) || ['kg', 'loose'].includes(unitOf(r)) ? L('/kg', '/கிலோ') : unitOf(r) === 'bag' ? L('/bag', '/பை') : L('/box', '/பெட்டி')} onChange={e => set(i, { rate: e.target.value })} style={{ width: '5em', textAlign: 'right', background: '#fff9db' }} /></td>
                  <td className="num" style={{ whiteSpace: 'nowrap' }}>{l && l.grossPaise ? inr(l.grossPaise) : '0.00'}</td></tr>; })}</tbody>
            </table></div>
            <div className="vretail-side">
              {!order && (() => { const t = rows.reduce((n, r) => n + (kgPriced(r) ? Number(r.kg) || 0 : ['kg', 'loose'].includes(unitOf(r)) && r.pick ? Number(r.boxes) || 0 : 0), 0); return t > 0 ? money(L('Total kg', 'மொத்த கிலோ'), `${Math.round(t * 1000) / 1000} kg`) : null; })()}
              {money(L('Veg. Value', 'காய்கறி மதிப்பு'), inr(f.vegValuePaise))}
              {!(walkIn || cashParty) && money(L('Old Balance', 'பழைய பாக்கி'), customerId ? (party ? inr(f.oldBalancePaise) : '…') : '—', f.oldBalancePaise > 0 ? 'neg' : '')}
              <label className="field">{L('Less Amount', 'குறைப்பு')}<input inputMode="decimal" value={less} onChange={e => setLess(e.target.value)} style={{ textAlign: 'right' }} /></label>
              {!order && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label className="field">{L('Trays issued', 'கொடுத்த தட்டு')}<input inputMode="numeric" aria-label={L('Trays issued', 'கொடுத்த தட்டு')} value={walkIn ? '' : traysIssued} disabled={walkIn} title={walkIn ? L('Choose the customer to issue trays', 'தட்டு கொடுக்க வாடிக்கையாளரைத் தேர்வு செய்யவும்') : L('Trays given to the customer with this bill', 'இந்த பில்லுடன் கொடுத்த தட்டு')} onChange={e => setTraysIssued(e.target.value)} style={{ textAlign: 'right' }} /></label>
                <label className="field">{L('Trays returned', 'திரும்பிய தட்டு')}<input inputMode="numeric" aria-label={L('Trays returned', 'திரும்பிய தட்டு')} value={walkIn ? '' : traysReturned} disabled={walkIn} title={walkIn ? L('Choose the customer to take back trays', 'தட்டு திரும்பப் பெற வாடிக்கையாளரைத் தேர்வு செய்யவும்') : L('Trays the customer brought back', 'வாடிக்கையாளர் திருப்பிய தட்டு')} onChange={e => setTraysReturned(e.target.value)} style={{ textAlign: 'right' }} /></label></div>}
              {editing ? <p className="note">{L(`Changing bill ${editing.invoiceNo}: what was received on it stays (the new total cannot be less).`, `பில் ${editing.invoiceNo} மாற்றம்: பெற்ற தொகை அப்படியே.`)}</p> : <>
                <label className="field">{L('Payment', 'செலுத்தும் வகை')}<select value={pay} disabled={walkIn || cashParty} onChange={e => setPayType(e.target.value)}>
                  <option value="credit">{L('Credit bill (pay later)', 'கடன் பில் (பின்னர்)')}</option><option value="full">{L('Paid in full', 'முழுவதும் செலுத்தியது')}</option><option value="part">{L('Part payment', 'பகுதி செலுத்தல்')}</option></select></label>
                {pay === 'part' && <label className="field">{L('Paid now', 'இப்போது செலுத்தியது')}<input inputMode="decimal" value={collection} onChange={e => setCollection(e.target.value)} style={{ textAlign: 'right' }} /></label>}
                {pay === 'full' && money(L('Paid now', 'இப்போது செலுத்தியது'), inr(f.collectionPaise), 'pos')}
                {pay !== 'credit' && <label className="field">{L('Paid by', 'செலுத்தும் முறை')}<select value={mode} onChange={e => setMode(e.target.value)}>{MODES.map(([v, en, ta]) => <option key={v} value={v}>{L(en, ta)}</option>)}</select></label>}
              </>}
              <div className="vretail-bill"><span>{L('Bill Amount', 'பில் தொகை')}</span><b>{inr(f.billPaise)}</b></div>
              {!(walkIn || cashParty) && f.collectionPaise > 0 && money(L('Balance after collection', 'வசூலுக்குப் பின் பாக்கி'), inr(f.balanceAfterPaise), f.balanceAfterPaise > 0 ? 'neg' : 'pos')}
            </div>
          </div>
          {err && <div className="alert" role="alert">{err}</div>}
          <div className="acts" style={{ justifyContent: 'flex-end' }}>
            {editing && <button type="button" className="btn big" onClick={() => nav(vegPath.invoice(editing.id))}>{L('Cancel', 'ரத்து')}</button>}
            {editing && <button type="button" className="btn big ghost" onClick={() => delBill(editing, () => nav(order ? '/veg/order-bill' : '/veg/retail-bill'))}>{approver || ownToday(ctx, editing.by, editing.date) ? L('Delete bill', 'பில் நீக்கு') : L('Request delete', 'நீக்கக் கேள்')}</button>}
            <button type="button" className="btn big" disabled={busy} onClick={() => save(false)}>{busy ? L('Saving…', 'சேமிக்கிறது…') : editing ? L('Save changes', 'மாற்றம் சேமி') : L('Save', 'சேமி')}</button>
            <button type="button" className="btn pri big" disabled={busy} onClick={() => save(true)}>{editing ? L('Save changes & Print', 'மாற்றி அச்சிடு') : L('Save & Print', 'சேமித்து அச்சிடு')}</button>
          </div>
        </div>
        {saved && <div className="panel"><div className="head"><h3>{L('Last bill', 'கடைசி பில்')} {saved.invoiceNo} · {saved.customer ? saved.customer.name : 'CASH BILL'} · {inr(saved.totalPaise)}</h3>
          <span className="row"><button className="btn" onClick={() => window.print()}>{L('Print', 'அச்சிடு')}</button>
            <WhatsAppPdf ctx={ctx} paper={billRef} className="btn" fileName={`Bill-${saved.invoiceNo}.pdf`} phone={saved.customer && saved.customer.phone}
              text={`${(saved.shop && saved.shop.name) || ''} · ${L('Bill', 'பில்')} ${saved.invoiceNo} · ${dateText(saved.date)}${saved.customer ? ' · ' + saved.customer.name : ''} · ${inr(saved.totalPaise)}`} />
            <Link className="btn" to={vegPath.invoice(saved.id)}>{L('Open', 'திற')}</Link><button className="btn ghost" onClick={() => setSaved(null)}>{L('Close', 'மூடு')}</button></span></div></div>}
        <div className="panel"><div className="head"><h3>{L(`Today's bills · ${dateText(today)}`, `இன்றைய பில்கள் · ${dateText(today)}`)}</h3></div>
          {!day.data ? <Loading /> : !day.data.invoices.length ? <p className="note">{L('No bills yet today.', 'இன்று இன்னும் பில் இல்லை.')}</p> : <div className="scroll"><table className="asprint">
            <thead><tr><th className="l">{L('Bill No.', 'பில் எண்')}</th><th className="l">{L('Time', 'நேரம்')}</th><th className="l">{L('Customer', 'வியாபாரி')}</th><th className="num">{L('Bill', 'பில்')}</th><th className="num">{L('Paid', 'செலுத்தியது')}</th><th className="num">{L('Balance', 'பாக்கி')}</th><th /></tr></thead>
            <tbody>{(dayDup => day.data.invoices.map(i => <tr key={i.id} className={dayDup.has(i.id) ? 'dup-bill' : undefined} style={i.status !== 'posted' ? { opacity: 0.5 } : undefined}><td className="l"><b>{i.invoiceNo}</b>{dayDup.has(i.id) && <> <span className="chip gold" title={L('Same customer, same date: merge on Invoices', 'ஒரே வாடிக்கையாளர், ஒரே தேதி: இணைக்கவும்')}>{L('Double', 'இரட்டை')}</span></>}</td><td className="l">{i.time}</td><td className="l">{i.customer}</td>
              <td className="num">{inr(i.totalPaise)}</td><td className="num">{inr(i.paidPaise || 0)}</td><td className="num">{inr(i.balancePaise || 0)}</td><td><Link to={vegPath.invoice(i.id)}>{L('Open', 'திற')}</Link>{i.status === 'posted' && <> · <button type="button" className="flink" onClick={() => delBill(i, day.reload)}>{approver || ownToday(ctx, i.by, i.date) ? L('Delete', 'நீக்கு') : L('Request delete', 'நீக்கக் கேள்')}</button></>}</td></tr>))(new Set(doubleBillGroups(day.data.invoices).flatMap(g => g.ids)))}</tbody>
            <tfoot><tr><th className="l" colSpan="3">{L('TOTAL', 'மொத்தம்')}</th><th className="num">{inr(day.data.totals.totalPaise)}</th><th className="num">{inr(day.data.totals.paidPaise)}</th><th className="num">{inr(day.data.totals.balancePaise)}</th><th /></tr></tfoot>
          </table></div>}</div>
      </div>
      {saved && <div className="vretail-print"><div className="panel vinvoice"><div ref={billRef}><BillSheet i={saved} L={L} /></div></div></div>}
    </>
  );
}
