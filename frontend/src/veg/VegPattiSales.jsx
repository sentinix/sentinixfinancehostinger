import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useLoad, DataTable, ErrorBox, Loading } from '../finance/ui.jsx';
import { inr, dateText } from '../finance/fin.js';
import { kg, pickedSales } from './veg.js';
import { can, askReason } from './parts.jsx';

// A farmer's Patti made from sales stays open until the user closes it. This panel (on the Patti screen) shows its state, lets the user add the farmer's later sales to it
// (Add more sales), shows the farmer's stock by vegetable, and closes it on purpose (with a review first) or, for an approver, reopens it with a reason.
const STOCK_STATUS = {
  finished: ['Finished', 'முடிந்தது'], unsold: ['Unsold stock', 'விற்காத இருப்பு'], waiting: ['Sales not in a Patti', 'பட்டியில் சேராத விற்பனை'],
  unsold_and_waiting: ['Unsold stock and sales not in a Patti', 'விற்காத இருப்பு, சேராத விற்பனை'], check: ['Check the records', 'பதிவுகளை சரிபார்']
};

// Where a vegetable's farmer stock came from: each arrival (number, date, kg received and left) and each bill that sold it (customer, kg, rate, its Patti
// or "not in a Patti"), opened from a row of the Farmer stock panel.
const packText = (L, x) => (x ? [x.boxes ? `${x.boxes} ${L('boxes', 'பெட்டி')}` : '', x.bags ? `${x.bags} ${L('bags', 'பை')}` : '', x.kgMilli ? kg(x.kgMilli) : '', x.weighedMilli ? `(${kg(x.weighedMilli)} ${L('weighed', 'எடை')})` : ''].filter(Boolean).join(' · ') : '');
function StockSourcesSheet({ ctx, r }) {
  const { L } = ctx, rateText = p => (p ? inr(p) + '/kg' : '');
  return <div className="fsheet" style={{ maxWidth: 860 }}>
    <h2>{r.itemName}: {L('where the stock came from', 'இருப்பு எங்கிருந்து')}</h2>
    <p className="sub">{L(`Received ${kg(r.receivedMilli)} · sold ${kg(r.soldMilli)} · left ${kg(r.remainingMilli)} · not in a Patti ${kg(r.notInPattiMilli)}`, `பெற்றது ${kg(r.receivedMilli)} · விற்றது ${kg(r.soldMilli)} · மீதி ${kg(r.remainingMilli)} · பட்டியில் இல்லை ${kg(r.notInPattiMilli)}`)}</p>
    <h3>{L('Arrivals', 'வரவுகள்')} ({(r.arrivals || []).length})</h3>
    <div className="scroll"><table className="vbill"><thead><tr><th className="l">{L('Arrival', 'வரவு')}</th><th className="l">{L('Date', 'தேதி')}</th><th>{L('Received', 'பெற்றது')}</th><th>{L('Left', 'மீதி')}</th></tr></thead>
      <tbody>{(r.arrivals || []).map((a, i) => <tr key={i}><td className="l">{a.arrivalId ? <Link to={'/veg/arrival-entry?id=' + a.arrivalId} onClick={ctx.closeSheet}>{a.no}</Link> : a.no}</td><td className="l">{dateText(a.date)}</td><td className="r num">{kg(a.receivedMilli)}</td><td className="r num">{a.remainingMilli ? kg(a.remainingMilli) : '–'}</td></tr>)}</tbody></table></div>
    {r.load && r.load.loads.length > 0 && <><h3 style={{ color: 'var(--bad)' }}>{L('Loads with stock left (not sold yet)', 'மீதமுள்ள சரக்குகள் (விற்கவில்லை)')} ({r.load.loads.length})</h3>
      <div className="scroll"><table className="vbill"><thead><tr><th className="l">{L('Load invoice', 'சரக்கு பில்')}</th><th className="l">{L('Date', 'தேதி')}</th><th>{L('Left', 'மீதம்')}</th></tr></thead>
        <tbody>{r.load.loads.map((x, i) => <tr key={i}><td className="l"><Link to={'/veg/load-invoices/' + x.loadId} onClick={ctx.closeSheet}>{x.no}</Link>{x.loadNo ? ` (${L('Load', 'சரக்கு')} ${x.loadNo})` : ''}</td><td className="l">{dateText(x.date)}</td><td className="r num" style={{ color: 'var(--bad)', fontWeight: 700 }}>{packText(L, x)}</td></tr>)}</tbody></table></div></>}
    <h3>{L('Sold on bills', 'பில்களில் விற்றது')} ({(r.sales || []).length})</h3>
    <div className="scroll"><table className="vbill"><thead><tr><th className="l">{L('Bill', 'பில்')}</th><th className="l">{L('Date', 'தேதி')}</th><th className="l">{L('Customer', 'வாடிக்கையாளர்')}</th><th>{L('Kg', 'கிலோ')}</th><th>{L('Rate', 'விலை')}</th><th className="l">{L('Patti', 'பட்டி')}</th></tr></thead>
      <tbody>{(r.sales || []).map((x, i) => <tr key={i} style={x.notInPattiMilli ? { background: 'var(--gold-soft)' } : undefined}><td className="l">{x.invoiceId ? <Link to={'/veg/invoices/' + x.invoiceId} onClick={ctx.closeSheet}>{x.invoiceNo}</Link> : x.invoiceNo}</td><td className="l">{x.date ? dateText(x.date) : ''}</td>
        <td className="l">{x.shopNo ? <b>{x.shopNo} · </b> : null}{x.customer}</td><td className="r num">{kg(x.qtyMilli)}</td><td className="r num">{rateText(x.ratePaise)}</td>
        <td className="l">{x.notInPattiMilli ? <span className="fbadge gold">{L(`Not in a Patti: ${kg(x.notInPattiMilli)}`, `பட்டியில் இல்லை: ${kg(x.notInPattiMilli)}`)}</span> : x.pattis.join(', ') || '–'}</td></tr>)}</tbody></table></div>
    <div className="acts"><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Back', 'பின்')}</button></div>
  </div>;
}

// The sales that can be added: tick them, see the total, confirm.
export function AddSalesSheet({ ctx, p, onDone }) {
  const { L } = ctx, [pick, setPick] = useState({}), [lo, setLo] = useState({}), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const { data, error, reload } = useLoad(() => api(`/veg/farmer-patti/${p.id}/more`), [p.id]);
  const sales = data ? data.sales : [], { chosen, qtyMilli: qty, valuePaise: value } = pickedSales(sales, pick);
  const all = sales.length > 0 && chosen.length === sales.length;
  // The farmer's load leftover (boxes, bags, kg not sold, and written off): ticked, it is paid on this Patti at the rate per box, bag or kg (the vegetable's basic price to start).
  const left = data ? data.leftover || [] : [], k = r => r.loadId + '|' + r.lineId, rs = p0 => (p0 ? String(p0 / 100) : '');
  const loOn = left.filter(r => lo[k(r)] && lo[k(r)].on), num = v => (v === '' || v == null ? 0 : Math.round(Number(v) * 100) || 0);
  const loVal = r => { const e = lo[k(r)] || {}; return r.boxes * num(e.box ?? rs(r.boxRatePaise)) + r.bags * num(e.bag ?? rs(r.bagRatePaise)) + Math.round(r.kgMilli * num(e.kg ?? rs(r.kgRatePaise)) / 1000); };
  const loTotal = loOn.reduce((t, r) => t + loVal(r), 0);
  const setL = (r, f, v) => setLo(m => ({ ...m, [k(r)]: { ...(m[k(r)] || {}), [f]: v } }));
  const add = async () => {
    if ((!chosen.length && !loOn.length) || busy) return;
    if (!window.confirm(L(`Add ${chosen.length} sale(s) ${inr(value)}${loOn.length ? ` and ${loOn.length} load leftover ${inr(loTotal)}` : ''} to Patti ${p.pattiNo}?`, `${p.pattiNo} பட்டியில் சேர்க்கவா?`))) return;
    setBusy(true); setErr('');
    try {
      if (chosen.length) await api(`/veg/farmer-patti/${p.id}/add-sales`, 'POST', { sales: chosen.map(s => s.key) });
      if (loOn.length) await api(`/veg/farmer-patti/${p.id}/add-leftover`, 'POST', { lines: loOn.map(r => { const e = lo[k(r)] || {}; return { loadId: r.loadId, lineId: r.lineId, box: e.box ?? rs(r.boxRatePaise), bag: e.bag ?? rs(r.bagRatePaise), kg: e.kg ?? rs(r.kgRatePaise) }; }) });
      ctx.toast(L('Added to the Patti', 'பட்டியில் சேர்க்கப்பட்டது')); ctx.closeSheet(); onDone();
    } catch (x) { setErr(x.message); setPick({}); setLo({}); reload(); setBusy(false); }   // taken meanwhile: the list is refreshed and the ticks cleared
  };
  const what = r => [r.boxes ? `${r.boxes} ${L('boxes', 'பெட்டி')}` : '', r.bags ? `${r.bags} ${L('bags', 'பை')}` : '', r.kgMilli ? kg(r.kgMilli) : ''].filter(Boolean).join(' · ');
  const rateBox = (r, f, label, def) => <label className="field" style={{ minWidth: 90 }}>{label}<input inputMode="decimal" style={{ width: 80 }} value={(lo[k(r)] || {})[f] ?? def} onChange={e => setL(r, f, e.target.value)} /></label>;
  return (
    <div className="fsheet" style={{ maxWidth: 900 }}>
      <h2>{L('Add more sales to', 'மேலும் விற்பனை சேர்')} {p.pattiNo}</h2>
      <p className="sub">{L("This farmer's sales of this Patti's day (its load invoices, arrivals and bills) that no Patti has paid yet, and that day's load leftover. Another day's are paid on that day's Patti. Tick the ones to add.", 'இந்த விவசாயியின் பட்டியில் சேராத விற்பனையும் சரக்கு மீதமும். சேர்க்க தேர்வு செய்யவும்.')}</p>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : sales.length === 0 ? <p className="note">{L('No sales are waiting to be added.', 'சேர்க்க விற்பனை இல்லை.')}</p> : <div className="scroll"><table>
        <thead><tr><th><input type="checkbox" aria-label="Select all" checked={all} onChange={e => setPick(e.target.checked ? Object.fromEntries(sales.map(s => [s.key, true])) : {})} /></th><th>{L('Date', 'தேதி')}</th><th>{L('Customer', 'வாடிக்கையாளர்')}</th><th>{L('Vegetable', 'காய்கறி')}</th>
          <th className="r">{L('kg', 'கிலோ')}</th><th className="r">{L('Rate', 'விலை')}</th><th className="r">{L('Amount', 'தொகை')}</th><th>{L('Bill', 'பில்')}</th></tr></thead>
        <tbody>{sales.map(s => <tr key={s.key} className={pick[s.key] ? '' : 'off'}>
          <td><input type="checkbox" aria-label={`Add ${s.invoiceNo} ${s.itemName}`} checked={!!pick[s.key]} onChange={e => setPick(m => ({ ...m, [s.key]: e.target.checked }))} /></td>
          <td>{dateText(s.date)}{s.time ? <><br /><small className="sub">{s.time}</small></> : null}</td><td>{s.customer}</td><td>{s.itemName}</td>
          <td className="r num">{kg(s.qtyMilli)}</td><td className="r num">{inr(s.ratePaise)}</td><td className="r num">{inr(s.valuePaise)}</td><td>{s.invoiceNo}</td></tr>)}</tbody></table></div>}
      {data && left.length > 0 && <>
        <h3 style={{ color: 'var(--bad)', marginBottom: 4 }}>{L('Load leftover (not sold): pay it on this Patti', 'சரக்கு மீதம் (விற்கவில்லை): இந்த பட்டியில் செலுத்து')}</h3>
        <p className="sub">{L('Tick it and give the rate: it is paid on this Patti (not a Patti of its own) and kept by the shop.', 'தேர்வு செய்து விலை கொடுக்கவும்: இந்த பட்டியில் செலுத்தப்படும், கடை வைத்துக்கொள்ளும்.')}</p>
        <div className="scroll"><table><tbody>{left.map(r => { const on = !!(lo[k(r)] && lo[k(r)].on); return <tr key={k(r)} className={on ? '' : 'off'}>
          <td><input type="checkbox" aria-label={`Add leftover ${r.no} ${r.itemName}`} checked={on} onChange={e => setL(r, 'on', e.target.checked)} /></td>
          <td><b>{r.itemName}</b><br /><small className="sub">{r.no}{r.loadNo ? ` (${L('Load', 'சரக்கு')} ${r.loadNo})` : ''} · {dateText(r.date)}</small></td>
          <td style={{ color: 'var(--bad)', fontWeight: 700 }}>{what(r)}</td>
          <td><div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>{r.boxes > 0 && rateBox(r, 'box', L('₹ / box', '₹ / பெட்டி'), rs(r.boxRatePaise))}{r.bags > 0 && rateBox(r, 'bag', L('₹ / bag', '₹ / பை'), rs(r.bagRatePaise))}{r.kgMilli > 0 && rateBox(r, 'kg', L('₹ / kg', '₹ / கிலோ'), rs(r.kgRatePaise))}</div></td>
          <td className="r num">{inr(loVal(r))}</td></tr>; })}</tbody></table></div></>}
      {err && <div className="alert" role="alert">{err}</div>}
      <p className="sub"><b>{chosen.length}</b> {L('selected', 'தேர்வு')} · <b className="num">{kg(qty)}</b> · <b className="num">{inr(value)}</b>{loOn.length ? <> · {L('leftover', 'மீதம்')} <b>{loOn.length}</b> · <b className="num">{inr(loTotal)}</b></> : null}</p>
      <div className="acts"><button type="button" className="btn pri big" disabled={busy || (!chosen.length && !loOn.length)} onClick={add}>{busy ? L('Adding…', 'சேர்க்கிறது…') : L('Add to Patti', 'பட்டியில் சேர்')}</button>
        <button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </div>
  );
}

// Closing: review the figures and what is still outside the Patti, then confirm. Nothing closes by itself.
function CloseSheet({ ctx, p, more, onDone }) {
  const { L } = ctx, f = p.figures, [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const commission = p.charges.filter(c => c.type === 'commission').reduce((t, c) => t + c.amountPaise, 0), others = p.charges.filter(c => c.type !== 'commission').reduce((t, c) => t + c.amountPaise, 0);
  const unsold = more.stock.rows.filter(r => r.remainingMilli > 0), waiting = more.sales;
  const close = async () => {
    if (busy) return;
    setBusy(true); setErr('');
    try { await api(`/veg/farmer-patti/${p.id}/close`, 'POST', {}); ctx.toast(L(`Patti ${p.pattiNo} closed`, `${p.pattiNo} மூடப்பட்டது`)); ctx.closeSheet(); onDone(); } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <div className="fsheet">
      <h2>{L('Close Patti', 'பட்டியை மூடு')} {p.pattiNo}</h2>
      <table><tbody>
        <tr><td>{L('Sold goods', 'விற்பனை மதிப்பு')}</td><td className="r num">{inr(f.goodsPaise)}</td></tr>
        <tr><td>{L('Quantity', 'அளவு')}</td><td className="r num">{kg(p.lines.reduce((t, l) => t + (l.receivedMilli || 0), 0))}</td></tr>
        <tr><td>{L('Commission', 'கமிஷன்')}</td><td className="r num">−{inr(commission)}</td></tr>
        <tr><td>{L('Other deductions', 'மற்ற பிடித்தம்')}</td><td className="r num">−{inr(others)}</td></tr>
        <tr><td>{L('Advance collected', 'முன்பணம்')}</td><td className="r num">−{inr(p.advancePaise || 0)}</td></tr>
        <tr><td><b>{L('Final payable', 'இறுதி தொகை')}</b></td><td className="r num"><b>{inr(f.netPayablePaise - (p.advancePaise || 0))}</b></td></tr>
      </tbody></table>
      {unsold.length > 0 && <div className="alert" role="alert"><b>{L('Unsold stock is still left:', 'விற்காத இருப்பு உள்ளது:')}</b> {unsold.map(r => `${r.itemName}${r.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''} ${kg(r.remainingMilli)}`).join(', ')}</div>}
      {waiting.length > 0 && <div className="alert" role="alert"><b>{L('Sales not in this Patti:', 'இந்த பட்டியில் சேராத விற்பனை:')}</b> {waiting.length} · {kg(waiting.reduce((t, s) => t + s.qtyMilli, 0))} · {inr(waiting.reduce((t, s) => t + s.valuePaise, 0))}. {L('They stay out unless you add them first.', 'முதலில் சேர்க்காவிட்டால் வெளியே இருக்கும்.')}</div>}
      <p className="sub">{L('After closing, no more sales can be added. An approver can reopen it with a reason.', 'மூடிய பின் விற்பனை சேர்க்க முடியாது. அனுமதியாளர் காரணத்துடன் திறக்கலாம்.')}</p>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button type="button" className="btn pri fdanger" disabled={busy} onClick={close}>{busy ? L('Closing…', 'மூடுகிறது…') : L('Close Patti', 'பட்டியை மூடு')}</button>
        <button type="button" className="btn" onClick={ctx.closeSheet}>{L('Back', 'பின்')}</button></div>
    </div>
  );
}

export default function PattiSalesTools({ ctx, p, reload }) {
  const { L } = ctx, open = p.phase === 'open' && p.status === 'confirmed', buy = can(ctx, 'veg', 'vegpurchase'), approver = can(ctx, 'vegapprove'), loadText = x => packText(L, x);
  const { data: more, error, reload: again } = useLoad(() => api(`/veg/farmer-patti/${p.id}/more`), [p.id, p.figures && p.figures.goodsPaise, p.phase]);
  const refresh = () => { reload(); again(); };
  return (
    <>
      <div className="panel no-print">
        <div className="head"><h2>{L('This Patti', 'இந்த பட்டி')}: <span className={'fbadge ' + (open ? 'good' : 'gold')}>{open ? L('Open', 'திறந்தது') : L('Closed', 'மூடியது')}</span></h2>
          <div className="acts">
            {open && buy && <button className="btn pri" onClick={() => ctx.openSheet(<AddSalesSheet ctx={ctx} p={p} onDone={refresh} />)}>{L('Add more sales', 'மேலும் விற்பனை சேர்')}{more && (more.sales.length + (more.leftover || []).length) ? ` (${more.sales.length + (more.leftover || []).length})` : ''}</button>}
            {open && buy && more && <button className="btn" onClick={() => ctx.openSheet(<CloseSheet ctx={ctx} p={p} more={more} onDone={refresh} />)}>{L('Close Patti', 'பட்டியை மூடு')}</button>}
            {!open && p.status === 'confirmed' && approver && <button className="btn" onClick={() => askReason(ctx, { title: L(`Reopen ${p.pattiNo}`, `${p.pattiNo} திற`), confirmLabel: L('Reopen', 'திற'), safe: true,
              children: <p className="sub">{L('More of the farmer\'s sales can then be added. Payments and advances already made stay as they are.', 'மேலும் விற்பனை சேர்க்கலாம். செலுத்திய தொகை மாறாது.')}</p>,
              onConfirm: why => api(`/veg/farmer-patti/${p.id}/reopen`, 'POST', { reason: why }).then(() => { ctx.toast(L('Patti reopened', 'பட்டி திறக்கப்பட்டது')); refresh(); }) })}>{L('Reopen', 'மீண்டும் திற')}</button>}
          </div></div>
        {open ? <p className="sub">{L('It stays open until you close it. Later sales of this farmer, to any customer, can be added.', 'நீங்கள் மூடும் வரை திறந்திருக்கும்.')}</p>
          : <p className="sub">{p.closedBy ? L(`Closed by ${p.closedBy}`, `${p.closedBy} மூடினார்`) : L('Closed', 'மூடியது')}{p.closedAt ? ' · ' + dateText(p.closedAt.slice(0, 10)) : ''}</p>}
      </div>
      <div className="panel no-print"><h2>{L('Farmer stock', 'விவசாயி இருப்பு')}</h2>
        <p className="sub">{L('Everything this farmer brought in on arrivals, all dates together, by vegetable, and what is still unsold in their loads (in red). Tap a vegetable to see its arrivals, loads and the bills that sold it.', 'இந்த விவசாயியின் அனைத்து வரவுகளும், சரக்கில் விற்காத மீதமும் (சிவப்பு), காய்கறி வாரியாக. காய்கறியைத் தொட்டால் வரவுகள், சரக்குகள், பில்கள் தெரியும்.')}</p>
        <ErrorBox error={error} retry={again} />
        {!more ? <Loading /> : more.stock.rows.length === 0 ? <p className="note">{L("No stock was received from this farmer.", 'இந்த விவசாயியிடம் இருப்பு இல்லை.')}</p>
          : <DataTable rows={more.stock.rows.map(r => ({ ...r, id: r.itemId }))} onRow={r => ctx.openSheet(<StockSourcesSheet ctx={ctx} r={r} />)} footer columns={[
            { key: 'itemName', label: L('Vegetable', 'காய்கறி') }, { key: 'receivedMilli', label: L('Received', 'பெற்றது'), type: 'num', render: r => kg(r.receivedMilli) }, { key: 'soldMilli', label: L('Sold', 'விற்றது'), type: 'num', render: r => kg(r.soldMilli) },
            { key: 'remainingMilli', label: L('Remaining', 'மீதி'), type: 'num', render: r => kg(r.remainingMilli) },
            { key: 'load', label: L('Left in loads', 'சரக்கில் மீதம்'), nosort: true, render: r => <span className="vfix-left" style={{ color: 'var(--bad)', fontWeight: 700 }}>{loadText(r.load)}</span> }, { key: 'notInPattiMilli', label: L('Not in Patti', 'பட்டியில் இல்லை'), type: 'num', render: r => kg(r.notInPattiMilli) },
            { key: 'status', label: L('Status', 'நிலை'), render: r => <span className={'fbadge ' + (r.status === 'finished' ? 'good' : r.status === 'check' ? 'bad' : 'gold')}>{L(...(STOCK_STATUS[r.status] || [r.status, r.status]))}</span> }]} />}
      </div>
    </>
  );
}
