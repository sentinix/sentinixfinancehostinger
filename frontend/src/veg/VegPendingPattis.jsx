import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useLoad, FinHead, ErrorBox, Loading, Tabs } from '../finance/ui.jsx';
import { inr, dateText } from '../finance/fin.js';
import ExportBar from '../chit/ExportBar.jsx';
import { kg, doubleBillGroups, vegPath } from './veg.js';
import { PayStatus, can, askReason } from './parts.jsx';
import { FarmerPayout, payFarmer } from './VegFarmerPay.jsx';

// Pending Pattis: every confirmed farmer's Patti not fully paid (Pending or Part paid), with the arrivals it pays for. An arrival dated after its
// Patti is marked (the Patti was dated earlier than a sale it took in). Read only: the Patti and the arrival open from their numbers.
// Two lists: arrivals with no Patti made yet (billed or still in stock), and Pattis made but not fully paid.
export function PendingPattis({ ctx }) {
  const { L } = ctx, [tab, setTab] = useState('notmade');
  const tabs = <Tabs value={tab} onChange={setTab} label={L('Pending Pattis', 'நிலுவை பட்டிகள்')} tabs={[['notmade', L('Patti not made yet', 'பட்டி போடாதவை')], ['unpaid', L('Patti made, not paid', 'பட்டி போட்டது, செலுத்தாதது')], ['double', L('Double entries', 'இரட்டை பதிவுகள்')], ...(can(ctx, 'veg', 'vegpurchase') ? [['pay', L('Pay farmers', 'விவசாயிகளுக்கு செலுத்து')]] : [])]} />;
  return tab === 'notmade' ? <NotMade ctx={ctx} tabs={tabs} /> : tab === 'double' ? <DoubleEntries ctx={ctx} tabs={tabs} /> : tab === 'pay' ? <><FinHead title={L('Pay farmers', 'விவசாயிகளுக்கு செலுத்து')} sub={L('Pay one farmer over all their Pattis, or many farmers in one go.', 'ஒரு விவசாயி அல்லது பலருக்கு ஒரே நேரத்தில் செலுத்தவும்.')} />{tabs}<FarmerPayout ctx={ctx} /></> : <MadeNotPaid ctx={ctx} tabs={tabs} />;
}

// Arrivals of every farmer approved but in no Patti yet: billed (its bill) or not, and what is still in stock. One panel per farmer, the oldest first;
// "Make Patti" opens Farmer Patti on that farmer.
function NotMade({ ctx, tabs }) {
  const { L } = ctx, [find, setFind] = useState(''), mayMark = can(ctx, 'veg', 'vegpurchase', 'vegapprove');
  const { data, error, reload } = useLoad(() => api('/veg/pending-pattis/not-made'), []);
  // Farmers with an old (opening) balance still to pay: shown here too, Patti made or not, with a Pay button.
  const mayPay = can(ctx, 'veg', 'vegpurchase'), pay = useLoad(() => (mayPay ? api('/veg/farmer-payout') : Promise.resolve({ farmers: [] })), [mayPay]);
  const oldOf = new Map(((pay.data && pay.data.farmers) || []).filter(x => x.openingPaise > 0).map(x => [x.id, x]));
  const t = find.trim().toLowerCase();
  const list = (data ? data.farmers : []).filter(f => !t || [f.vendor, f.vendorCode, ...f.lines.map(l => l.arrivalNo), ...f.lines.map(l => l.itemName)].some(x => String(x || '').toLowerCase().includes(t)));
  const onlyOld = [...oldOf.values()].filter(o => !data || !data.farmers.some(f => f.vendorId === o.id)).filter(o => !t || [o.name, o.shopNo].some(x => String(x || '').toLowerCase().includes(t)));
  const value = list.reduce((s, f) => s + f.valuePaise, 0), stock = list.reduce((s, f) => s + f.inStockMilli, 0), lines = list.reduce((s, f) => s + f.lines.length, 0);
  const billWord = l => l.invoiceNo ? l.invoiceNo : l.billStatus === 'not_billed' ? L('Not billed', 'பில் இல்லை') : L('Not billed yet', 'இன்னும் பில் இல்லை');
  const make = () => ({ title: L('Patti not made yet', 'பட்டி போடாதவை'), subtitle: `${list.length} ${L('farmers', 'விவசாயிகள்')} · ${inr(value)}`, big: true,
    columns: [{ label: L('Farmer', 'விவசாயி') }, { label: L('Arrival', 'வரவு') }, { label: L('Arrival date', 'வரவு தேதி') }, { label: L('Vegetable', 'காய்கறி') }, { label: L('Kg', 'கிலோ'), num: true },
      { label: L('Price/kg', 'விலை'), money: true }, { label: L('Value', 'மதிப்பு'), money: true }, { label: L('Buyer', 'வாங்கியவர்') }, { label: L('Bill', 'பில்') }, { label: L('In stock', 'இருப்பு'), num: true }],
    rows: list.flatMap(f => f.lines.map((l, i) => [i ? '' : f.vendor, l.arrivalNo, dateText(l.arrivalDate), l.itemName + (l.mudakku ? ' (Mudakku)' : ''), kg(l.qtyMilli), l.ratePaise, l.valuePaise, l.buyer, billWord(l), l.inStockMilli ? kg(l.inStockMilli) : ''])),
    foot: [L('Total', 'மொத்தம்'), '', '', '', '', '', value, '', '', kg(stock)] });
  return (
    <>
      <FinHead title={L('Pending Pattis', 'நிலுவை பட்டிகள்')} sub={L('Vegetables arrived (billed, or still in stock) that are in no Patti yet, one farmer and day at a time, the newest day first. Make Patti opens Farmer Patti on that farmer and day: a Patti is of one day.', 'வந்த காய்கறிகள் (பில் போட்டவை அல்லது இருப்பில் உள்ளவை) இன்னும் எந்த பட்டியிலும் இல்லை.')}>
        <button className="btn" onClick={reload}>{L('Refresh', 'புதுப்பி')}</button>
      </FinHead>
      {tabs}
      <div className="filters">
        <label className="field">{L('Farmer, arrival no. or vegetable', 'விவசாயி / வரவு எண் / காய்கறி')}<input value={find} onChange={e => setFind(e.target.value)} placeholder={L('Search', 'தேடு')} /></label>
        {data && <p style={{ margin: 0, alignSelf: 'end', fontSize: 16 }}><b>{list.length}</b> {L('farmers', 'விவசாயிகள்')} · <b>{lines}</b> {L('arrival lines', 'வரவு வரிகள்')} · {L('value', 'மதிப்பு')} <b>{inr(value)}</b>{stock > 0 && <> · {L('in stock', 'இருப்பில்')} <b>{kg(stock)}</b></>}</p>}
        {list.length > 0 && <div className="no-print" style={{ alignSelf: 'end' }}><ExportBar L={L} make={make} /></div>}
      </div>
      <ErrorBox error={error} retry={reload} />
      {onlyOld.length > 0 && <div className="panel">
        <h3 style={{ margin: '0 0 6px' }}>{L('Old balance to pay (no Patti yet)', 'பழைய பாக்கி (பட்டி இன்னும் இல்லை)')}</h3>
        <div className="scroll"><table className="vbill"><thead><tr><th className="l">{L('Farmer', 'விவசாயி')}</th><th className="r">{L('Old balance', 'பழைய பாக்கி')}</th><th /></tr></thead>
          <tbody>{onlyOld.map(o => <tr key={o.id}><td className="l">{o.shopNo ? <b>{o.shopNo} · </b> : null}{o.name}{o.place ? <small className="sub"> · {o.place}</small> : null}</td><td className="r num"><b>{inr(o.openingPaise)}</b></td>
            <td><button type="button" className="btn sm pri" onClick={() => payFarmer(ctx, o.id, () => { pay.reload(); reload(); })}>{L('Pay', 'செலுத்து')}</button></td></tr>)}</tbody></table></div></div>}
      {!data ? <Loading /> : !list.length ? <div className="panel"><p className="sub">{L('Every approved arrival is in a Patti.', 'அனைத்து வரவுகளும் பட்டியில் உள்ளன.')}</p></div>
        : list.map(f => <div className="panel" key={f.key || f.vendorId}>
          <div className="head" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h3 style={{ margin: 0 }}>{f.vendorCode ? f.vendorCode + ' · ' : ''}{f.vendor}{f.place ? ` (${f.place})` : ''} · {dateText(f.day || f.oldestDate)}</h3>
            <span style={{ fontSize: 16 }}>{kg(f.qtyMilli)} · <b>{inr(f.valuePaise)}</b>{f.inStockMilli > 0 && <> · {L('in stock', 'இருப்பில்')} {kg(f.inStockMilli)}</>} <Link className="btn sm pri" to={'/veg/farmer-patti?vendorId=' + encodeURIComponent(f.vendorId) + (f.day ? '&date=' + f.day : '')} title={L("That day's Patti only", 'அந்த நாளின் பட்டி மட்டும்')}>{L('Make Patti', 'பட்டி போடு')}</Link>{oldOf.has(f.vendorId) && <> · <span className="neg">{L('old balance', 'பழைய பாக்கி')} <b>{inr(oldOf.get(f.vendorId).openingPaise)}</b></span> <button type="button" className="btn sm" onClick={() => payFarmer(ctx, f.vendorId, () => { pay.reload(); reload(); })}>{L('Pay old balance', 'பழைய பாக்கி செலுத்து')}</button></>}</span>
          </div>
          <div className="scroll"><table className="vbill"><thead><tr><th>{L('Arrival', 'வரவு')}</th><th>{L('Arrival date', 'வரவு தேதி')}</th><th>{L('Vegetable', 'காய்கறி')}</th><th className="r">{L('Kg', 'கிலோ')}</th><th className="r">{L('Price/kg', 'விலை')}</th><th className="r">{L('Value', 'மதிப்பு')}</th><th className="r">{L('Boxes', 'பெட்டி')}</th><th>{L('Buyer', 'வாங்கியவர்')}</th><th>{L('Bill', 'பில்')}</th><th className="r">{L('In stock', 'இருப்பு')}</th><th className="no-print"></th></tr></thead>
            <tbody>{f.lines.map(l => <tr key={l.arrivalId + l.lineId}>
              <td><Link to={'/veg/arrival-entry?id=' + l.arrivalId}><b>{l.arrivalNo}</b></Link></td><td>{dateText(l.arrivalDate)}</td><td>{l.itemName}{l.mudakku ? ' ' + L('Mudakku', 'முடக்கு') : ''}</td>
              <td className="r num">{kg(l.qtyMilli)}</td><td className="r num">{inr(l.ratePaise)}</td><td className="r num">{inr(l.valuePaise)}</td><td className="r num">{l.trays || ''}</td><td>{l.buyer || '-'}</td>
              <td>{l.invoiceNo ? l.invoiceNo : <span className="fbadge gold">{billWord(l)}</span>}</td><td className="r num">{l.inStockMilli ? kg(l.inStockMilli) : '–'}</td>
              <td className="no-print">{mayMark && !l.billStatus && <button type="button" className="btn sm ghost" style={{ color: 'var(--bad)', whiteSpace: 'nowrap' }} onClick={() => markDouble(ctx, l, f, reload)}>{L('Double entry', 'இரட்டை பதிவு')}</button>}</td></tr>)}</tbody></table></div>
        </div>)}
    </>
  );
}

// A line entered twice by mistake (not billed yet): marked a double entry with a reason. It leaves this list, Farmer Patti and Billing, and is listed under
// Double entries (unmarked from there). Its stock and the arrival stay: to take them out, delete the arrival (an approver).
const markDouble = (ctx, l, f, onDone) => askReason(ctx, { title: ctx.L(`${l.itemName} of ${l.arrivalNo}: a double entry?`, `${l.itemName} (${l.arrivalNo}): இரட்டை பதிவா?`), confirmLabel: ctx.L('Mark double entry', 'இரட்டை பதிவு எனக் குறி'),
  children: <p className="sub">{f.vendor} · {dateText(l.arrivalDate)} · {kg(l.qtyMilli)} · {inr(l.valuePaise)}<br />{ctx.L('It leaves Patti not made yet, Farmer Patti and Billing, and is listed under Double entries, where it can be unmarked. The stock and the arrival stay: to take them out, delete the arrival.', 'பட்டி போடாதவை, விவசாயி பட்டி, பில்லிங்கிலிருந்து நீங்கி இரட்டை பதிவுகளில் காட்டப்படும்.')}</p>,
  onConfirm: why => api(`/veg/arrival-entries/${l.arrivalId}/lines/${l.lineId}/double-entry`, 'POST', { reason: why }).then(() => { ctx.toast(ctx.L('Marked a double entry: see Double entries', 'இரட்டை பதிவு எனக் குறிக்கப்பட்டது')); onDone(); }) });

function DoubleEntries({ ctx, tabs }) {
  const { L } = ctx, { data, error, reload } = useLoad(() => api('/veg/pending-pattis/double-entries'), []), mayMark = can(ctx, 'veg', 'vegpurchase', 'vegapprove');
  const rows = data ? data.rows : [], value = rows.reduce((t, r) => t + r.valuePaise, 0);
  const unmark = r => askReason(ctx, { title: L(`Unmark ${r.itemName} of ${r.arrivalNo}`, `${r.arrivalNo} குறி நீக்கு`), confirmLabel: L('Unmark', 'குறி நீக்கு'), safe: true,
    children: <p className="sub">{L('It goes back to Patti not made yet, Farmer Patti and Billing.', 'மீண்டும் பட்டி போடாதவை, பில்லிங்கில் வரும்.')}</p>,
    onConfirm: why => api(`/veg/arrival-entries/${r.arrivalId}/lines/${r.lineId}/double-entry`, 'POST', { undo: true, reason: why }).then(() => { ctx.toast(L('Unmarked', 'குறி நீக்கப்பட்டது')); reload(); }) });
  const make = () => ({ title: L('Double entries', 'இரட்டை பதிவுகள்'), subtitle: `${rows.length} · ${inr(value)}`, big: true,
    columns: [{ label: L('Farmer', 'விவசாயி') }, { label: L('Arrival', 'வரவு') }, { label: L('Arrival date', 'வரவு தேதி') }, { label: L('Vegetable', 'காய்கறி') }, { label: L('Kg', 'கிலோ'), num: true }, { label: L('Value', 'மதிப்பு'), money: true },
      { label: L('Buyer', 'வாங்கியவர்') }, { label: L('In stock', 'இருப்பு'), num: true }, { label: L('Marked', 'குறித்தது') }, { label: L('Reason', 'காரணம்') }],
    rows: rows.map(r => [r.vendor, r.arrivalNo, dateText(r.arrivalDate), r.itemName, kg(r.qtyMilli), r.valuePaise, r.buyer, r.inStockMilli ? kg(r.inStockMilli) : '', `${r.markedBy} · ${dateText(r.markedAt.slice(0, 10))}`, r.reason]),
    foot: [L('Total', 'மொத்தம்'), '', '', '', '', value, '', '', '', ''] });
  return (
    <>
      <FinHead title={L('Double entries', 'இரட்டை பதிவுகள்')} sub={L('Arrival lines marked as entered twice: kept out of Patti not made yet, Farmer Patti and Billing. Unmark one to bring it back; to take its stock out, delete the arrival (open it from its number).', 'இரண்டு முறை பதியப்பட்ட வரவு வரிகள்.')}>
        <button className="btn" onClick={reload}>{L('Refresh', 'புதுப்பி')}</button>
      </FinHead>
      {tabs}
      <DoubleBills ctx={ctx} />
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : !rows.length ? <div className="panel"><p className="sub">{L('No arrival line is marked a double entry.', 'இரட்டை பதிவு எதுவும் இல்லை.')}</p></div> : <div className="panel">
        <div className="head" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 8 }}><p style={{ margin: 0, fontSize: 16 }}><b>{rows.length}</b> {L('line(s)', 'வரிகள்')} · {L('value', 'மதிப்பு')} <b>{inr(value)}</b></p><div className="no-print"><ExportBar L={L} make={make} /></div></div>
        <div className="scroll"><table className="vbill"><thead><tr><th>{L('Farmer', 'விவசாயி')}</th><th>{L('Arrival', 'வரவு')}</th><th>{L('Arrival date', 'வரவு தேதி')}</th><th>{L('Vegetable', 'காய்கறி')}</th><th className="r">{L('Kg', 'கிலோ')}</th><th className="r">{L('Value', 'மதிப்பு')}</th><th>{L('Buyer', 'வாங்கியவர்')}</th><th className="r">{L('In stock', 'இருப்பு')}</th><th>{L('Marked', 'குறித்தது')}</th><th>{L('Reason', 'காரணம்')}</th><th className="no-print"></th></tr></thead>
          <tbody>{rows.map(r => <tr key={r.arrivalId + r.lineId}>
            <td>{r.vendorCode ? <b>{r.vendorCode} · </b> : null}{r.vendor}</td><td><Link to={'/veg/arrival-entry?id=' + r.arrivalId}><b>{r.arrivalNo}</b></Link></td><td>{dateText(r.arrivalDate)}</td><td>{r.itemName}</td>
            <td className="r num">{kg(r.qtyMilli)}</td><td className="r num">{inr(r.valuePaise)}</td><td>{r.buyer || '-'}</td><td className="r num">{r.inStockMilli ? kg(r.inStockMilli) : '–'}</td>
            <td>{r.markedBy}<br /><small className="sub">{dateText(r.markedAt.slice(0, 10))}</small></td><td>{r.reason}</td>
            <td className="no-print">{mayMark && <button type="button" className="btn sm" onClick={() => unmark(r)}>{L('Unmark', 'குறி நீக்கு')}</button>}</td></tr>)}</tbody></table></div></div>}
    </>
  );
}

// Double bills: a customer with two or more bills on one date in the last 30 days (CASH BILL aside), to merge into one bill (an approver).
function DoubleBills({ ctx }) {
  const { L } = ctx, t = ctx.data.today, from = new Date(new Date(t + 'T00:00:00Z').getTime() - 30 * 86400000).toISOString().slice(0, 10);
  const { data, error, reload } = useLoad(() => api(`/veg/invoices?from=${from}&to=${t}`), [from, t]), [busy, setBusy] = useState('');
  const live = data ? data.invoices.filter(i => i.status === 'posted') : [], byId = new Map(live.map(i => [i.id, i]));
  const groups = doubleBillGroups(live).reverse();   // the latest date first
  const merge = async g => {
    if (!window.confirm(L(`Merge ${g.nos.join(', ')} of ${g.customer} (${dateText(g.date)}) into one bill?`, `${g.nos.length} பில்களை ஒரே பில்லாக இணைக்கவா?`))) return;
    setBusy(g.key);
    try { const m = await api('/veg/invoices/merge', 'POST', { ids: g.ids }); ctx.toast(L(`Merged into ${m.invoiceNo} · ${inr(m.totalPaise)}`, `${m.invoiceNo} ஆக இணைக்கப்பட்டது`)); reload(); }
    catch (x) { ctx.toast(x.message); }
    setBusy('');
  };
  return (
    <div className="panel">
      <div className="head"><h3 style={{ margin: 0 }}>{L('Double bills', 'இரட்டை பில்கள்')}</h3></div>
      <p className="sub">{L('A customer with two or more bills on the same date (last 30 days). Merge them into one bill.', 'ஒரே வாடிக்கையாளருக்கு ஒரே தேதியில் பல பில்கள் (கடந்த 30 நாட்கள்). ஒரே பில்லாக இணைக்கவும்.')}</p>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : !groups.length ? <p className="sub">{L('No double bills.', 'இரட்டை பில் இல்லை.')}</p>
        : <div className="scroll"><table className="vbill"><thead><tr><th>{L('Date', 'தேதி')}</th><th>{L('Customer', 'வாடிக்கையாளர்')}</th><th>{L('Bills', 'பில்கள்')}</th><th className="r">{L('Total', 'மொத்தம்')}</th><th /></tr></thead>
          <tbody>{groups.map(g => <tr key={g.key} className="dup-bill">
            <td>{dateText(g.date)}</td><td>{g.customer}</td>
            <td>{g.ids.map((id, k) => <React.Fragment key={id}>{k ? ', ' : ''}<Link to={vegPath.invoice(id)}><b>{g.nos[k]}</b></Link></React.Fragment>)}</td>
            <td className="r num">{inr(g.ids.reduce((s, id) => s + ((byId.get(id) || {}).totalPaise || 0), 0))}</td>
            <td className="no-print">{can(ctx, 'vegapprove') && <button type="button" className="btn sm pri" disabled={!!busy} onClick={() => merge(g)}>{busy === g.key ? L('Merging…', 'இணைக்கிறது…') : L(`Merge ${g.ids.length} into one bill`, `${g.ids.length} பில்களை இணை`)}</button>}</td></tr>)}</tbody></table></div>}
    </div>
  );
}

// Pattis made and confirmed but not fully paid, with the arrivals each pays for.
function MadeNotPaid({ ctx, tabs }) {
  const { L } = ctx, [find, setFind] = useState(''), [onlyLater, setOnlyLater] = useState(false);
  const { data, error, reload } = useLoad(() => api('/veg/pending-pattis'), []);
  const t = find.trim().toLowerCase();
  const list = (data ? data.rows : []).filter(p => (!t || [p.vendor, p.vendorCode, p.pattiNo, ...p.arrivals.map(a => a.arrivalNo)].some(x => String(x || '').toLowerCase().includes(t))) && (!onlyLater || p.laterArrivals > 0));
  const total = list.reduce((s, p) => s + p.balancePaise, 0), later = list.reduce((s, p) => s + p.laterArrivals, 0);
  const how = l => l.link === 'whole' ? L('Paid whole on Patti', 'பட்டியில் முழுதும்') : L('Bill paid in Patti', 'பில் பட்டியில்');
  const make = () => ({ title: L('Pending Pattis', 'நிலுவை பட்டிகள்'), subtitle: `${list.length} ${L('Pattis', 'பட்டிகள்')} · ${L('balance', 'நிலுவை')} ${inr(total)}`, big: true,
    columns: [{ label: L('Patti', 'பட்டி') }, { label: L('Patti date', 'பட்டி தேதி') }, { label: L('Farmer', 'விவசாயி') }, { label: L('Balance', 'நிலுவை'), money: true }, { label: L('Arrival', 'வரவு') }, { label: L('Arrival date', 'வரவு தேதி') },
      { label: L('Vegetable', 'காய்கறி') }, { label: L('Kg', 'கிலோ'), num: true }, { label: L('Price/kg', 'விலை'), money: true }, { label: L('Buyer', 'வாங்கியவர்') }, { label: L('Bill', 'பில்') }, { label: L('Note', 'குறிப்பு') }],
    rows: list.flatMap(p => (p.arrivals.length ? p.arrivals : [null]).map((a, i) => [i ? '' : p.pattiNo, i ? '' : dateText(p.date), i ? '' : p.vendor, i ? '' : p.balancePaise,
      a ? a.arrivalNo : L('No arrival', 'வரவு இல்லை'), a ? dateText(a.arrivalDate) : '', a ? a.itemName : '', a ? kg(a.qtyMilli) : '', a ? a.ratePaise : '', a ? a.buyer : '', a ? a.invoiceNo : '',
      a && a.laterThanPatti ? L('Arrival later than Patti', 'பட்டிக்குப் பின் வரவு') : ''])),
    foot: ['', '', L('Total', 'மொத்தம்'), total, '', '', '', '', '', '', '', ''] });
  return (
    <>
      <FinHead title={L('Pending Pattis', 'நிலுவை பட்டிகள்')} sub={L('Farmer’s Pattis not fully paid yet, with the arrivals each one pays for. An arrival dated after its Patti is marked in red.', 'இன்னும் முழுதும் செலுத்தப்படாத விவசாயி பட்டிகள், ஒவ்வொன்றும் செலுத்தும் வரவுகளுடன். பட்டி தேதிக்குப் பின் வந்த வரவு சிவப்பில்.')}>
        <button className="btn" onClick={reload}>{L('Refresh', 'புதுப்பி')}</button>
      </FinHead>
      {tabs}
      <div className="filters">
        <label className="field">{L('Farmer, Patti or arrival no.', 'விவசாயி / பட்டி / வரவு எண்')}<input value={find} onChange={e => setFind(e.target.value)} placeholder={L('Search', 'தேடு')} /></label>
        <label className="row" style={{ gap: 6, alignSelf: 'end' }}><input type="checkbox" checked={onlyLater} onChange={e => setOnlyLater(e.target.checked)} />{L('Only Pattis with an arrival later than the Patti', 'பட்டிக்குப் பின் வரவு உள்ளவை மட்டும்')}</label>
        {data && <p style={{ margin: 0, alignSelf: 'end', fontSize: 16 }}><b>{list.length}</b> {L('Pattis', 'பட்டிகள்')} · {L('balance to pay', 'செலுத்த வேண்டியது')} <b>{inr(total)}</b>
          {later > 0 && <> · <b style={{ color: 'var(--bad)' }}>{later}</b> {L('arrival(s) later than their Patti', 'பட்டிக்குப் பின் வரவுகள்')}</>}</p>}
        {list.length > 0 && <div className="no-print" style={{ alignSelf: 'end' }}><ExportBar L={L} make={make} /></div>}
      </div>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : !list.length ? <div className="panel"><p className="sub">{L('No pending Pattis.', 'நிலுவை பட்டிகள் இல்லை.')}</p></div>
        : list.map(p => <div className="panel" key={p.id}>
          <div className="head" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h3 style={{ margin: 0 }}><Link to={'/veg/pattis/' + p.id}>{p.pattiNo}</Link> · {dateText(p.date)} · {p.vendorCode ? p.vendorCode + ' · ' : ''}{p.vendor}{p.place ? ` (${p.place})` : ''}</h3>
            {can(ctx, 'veg', 'vegpurchase') && <button type="button" className="btn sm pri no-print" onClick={() => payFarmer(ctx, p.vendorId, reload)}>{L('Pay farmer', 'விவசாயிக்கு செலுத்து')}</button>}
            <span style={{ fontSize: 16 }}>{L('Net', 'நிகர')} <b>{inr(p.netPayablePaise)}</b>{p.advancePaise > 0 && <> · {L('advance', 'முன்பணம்')} {inr(p.advancePaise)}</>} · {L('paid', 'செலுத்தியது')} {inr(p.paidPaise)} · {L('balance', 'நிலுவை')} <b>{inr(p.balancePaise)}</b> <PayStatus s={p.payStatus} L={L} /></span>
          </div>
          {!p.arrivals.length ? <p className="sub">{L('No arrival: made from Sales entry / Retail bill lines or load leftover.', 'வரவு இல்லை: விற்பனை பதிவு / சில்லறை பில் / சரக்கு மீதத்திலிருந்து.')}</p>
            : <div className="scroll"><table className="vbill"><thead><tr><th>{L('Arrival', 'வரவு')}</th><th>{L('Arrival date', 'வரவு தேதி')}</th><th>{L('Vegetable', 'காய்கறி')}</th><th className="r">{L('Kg', 'கிலோ')}</th><th className="r">{L('Price/kg', 'விலை')}</th><th>{L('Buyer', 'வாங்கியவர்')}</th><th>{L('Bill', 'பில்')}</th><th>{L('In Patti as', 'பட்டியில்')}</th></tr></thead>
              <tbody>{p.arrivals.map(a => <tr key={a.arrivalId + a.lineId} style={a.laterThanPatti ? { background: 'var(--bad-soft)' } : undefined}>
                <td><Link to={'/veg/arrival-entry?id=' + a.arrivalId}><b>{a.arrivalNo}</b></Link></td>
                <td>{dateText(a.arrivalDate)}{a.laterThanPatti && <> <span className="fbadge bad">{L('After Patti date', 'பட்டி தேதிக்குப் பின்')}</span></>}</td>
                <td>{a.itemName}</td><td className="r num">{kg(a.qtyMilli)}</td><td className="r num">{inr(a.ratePaise)}</td><td>{a.buyer || '-'}</td>
                <td>{a.invoiceId ? <Link to={'/veg/invoices/' + a.invoiceId}>{a.invoiceNo}</Link> : '-'}</td><td>{how(a)}</td></tr>)}</tbody></table></div>}
        </div>)}
    </>
  );
}
