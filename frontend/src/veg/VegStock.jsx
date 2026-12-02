import React, { useEffect, useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import SearchSelect from '../components/SearchSelect.jsx';
import { useLoad, DataTable, FinHead, Tabs, ErrorBox, Loading, Stat } from '../finance/ui.jsx';
import { inr, dateText } from '../finance/fin.js';
import { kg, WASTE_REASONS, vegPath, batchLabel, qtyField, toMilli } from './veg.js';
import { Status, can, Range, PartyPicker, ItemPicker, askReason } from './parts.jsx';
import { nextDay } from '../utils/dates.js';
import BackLink from '../components/BackLink.jsx';
import ExportBar from '../chit/ExportBar.jsx';

// Vegetables wholesale: stock on hand by vegetable and batch, a batch's movements, wastage, transfers, opening stock, the day-end count and trays.

const MOVE = { opening: 'Opening stock', purchase: 'Purchase (Patti)', return_in: 'Returned into stock', transfer_in: 'Transfer in', adjust_in: 'Count: more', dispatch: 'Dispatched (delivery)', sale: 'Sold (invoice)',
  vendor_return: 'Sent back to vendor', wastage: 'Wastage', transfer_out: 'Transfer out', adjust_out: 'Count: less', reversal: 'Reversal' };

function WastageSheet({ ctx, batch, batches, onDone }) {
  const { L } = ctx;
  const [f, setF] = useState({ batchId: batch ? batch.id : '', qty: '', reason: 'spoilage', note: '', date: ctx.data.today }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const b = batch || (batches || []).find(x => x.id === f.batchId);
  const save = async e => { e.preventDefault(); setBusy(true); setErr(''); try { const w = await api('/veg/wastage', 'POST', f); ctx.toast(`${w.no} · ${kg(w.qtyMilli)} · ${inr(w.costPaise)}`); ctx.closeSheet(); onDone(); } catch (x) { setErr(x.message); setBusy(false); } };
  return (
    <form className="fsheet" onSubmit={save}>
      <h2>{L('Write off wastage', 'வீணானதை கழி')}</h2>
      {batch ? <p className="sub">{batchLabel(batch, inr)}</p> : <label className="field">{L('Batch', 'பேட்ச்')}<SearchSelect L={L} value={f.batchId} onChange={v => setF({ ...f, batchId: v })} options={(batches || []).filter(x => x.availableMilli > 0).map(x => ({ value: x.id, label: batchLabel(x, inr) }))} /></label>}
      <div className="grid g2">
        <label className="field">{L('kg', 'கிலோ')}<input className="big" inputMode="decimal" value={f.qty} onChange={e => setF({ ...f, qty: e.target.value })} required autoFocus /></label>
        <label className="field">{L('Date', 'தேதி')}<input type="date" value={f.date} max={ctx.data.today} onChange={e => setF({ ...f, date: e.target.value })} /></label>
      </div>
      <div className="filters" role="group" aria-label="Reason">{WASTE_REASONS.map(([k, t]) => <button type="button" key={k} aria-pressed={f.reason === k} onClick={() => setF({ ...f, reason: k })}>{t}</button>)}</div>
      <label className="field">{L('Note', 'குறிப்பு')}<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} maxLength="200" required={f.reason === 'other'} /></label>
      {b && toMilli(f.qty) ? <p className="sub">{L('Cost written off ≈ ', 'கழிக்கும் அடக்கம் ≈ ')}{inr(Math.round(b.unitCostPaise * toMilli(f.qty) / 1000))}</p> : null}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy || !f.batchId}>{L('Write off', 'கழி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

function TransferSheet({ ctx, batch, locations, onDone }) {
  const { L } = ctx, to = locations.filter(x => x !== batch.location);
  const [f, setF] = useState({ batchId: batch.id, qty: qtyField(batch.availableMilli), toLocation: to[0] || '' }), [err, setErr] = useState('');
  const save = async e => { e.preventDefault(); setErr(''); try { await api('/veg/transfers', 'POST', f); ctx.toast(L('Moved', 'மாற்றப்பட்டது')); ctx.closeSheet(); onDone(); } catch (x) { setErr(x.message); } };
  return (
    <form className="fsheet" onSubmit={save}>
      <h2>{L('Move to another location', 'வேறு இடத்துக்கு மாற்று')}</h2>
      <p className="sub">{batchLabel(batch, inr)} · {batch.location}</p>
      {!to.length ? <p className="note">{L('Add another location in Settings first.', 'முதலில் அமைப்புகளில் இடம் சேர்க்கவும்.')}</p> : <>
        <label className="field">{L('kg', 'கிலோ')}<input inputMode="decimal" value={f.qty} onChange={e => setF({ ...f, qty: e.target.value })} required /></label>
        <label className="field">{L('To', 'எங்கு')}<select value={f.toLocation} onChange={e => setF({ ...f, toLocation: e.target.value })}>{to.map(x => <option key={x}>{x}</option>)}</select></label></>}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={!to.length}>{L('Move', 'மாற்று')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

function OpeningSheet({ ctx, items, settings, onDone }) {
  const { L } = ctx;
  const [f, setF] = useState({ itemId: '', qty: '', rate: '', grade: settings.grades[0], location: settings.locations[0], date: ctx.data.today }), [err, setErr] = useState('');
  const save = async e => { e.preventDefault(); setErr(''); try { await api('/veg/opening', 'POST', f); ctx.toast(L('Opening stock entered', 'தொடக்க இருப்பு சேர்க்கப்பட்டது')); ctx.closeSheet(); onDone(); } catch (x) { setErr(x.message); } };
  return (
    <form className="fsheet" onSubmit={save}>
      <h2>{L('Opening stock', 'தொடக்க இருப்பு')}</h2>
      <p className="sub">{L('Stock already in hand when you start using the system, at what it cost.', 'தொடங்கும்போது கையில் உள்ள இருப்பு.')}</p>
      <ItemPicker ctx={ctx} items={items} value={f.itemId} onChange={v => setF({ ...f, itemId: v })} label={L('Vegetable', 'காய்கறி')} />
      <div className="grid g2">
        <label className="field">{L('kg', 'கிலோ')}<input inputMode="decimal" value={f.qty} onChange={e => setF({ ...f, qty: e.target.value })} required /></label>
        <label className="field">{L('Cost ₹/kg', 'அடக்கம் ₹/கிலோ')}<input inputMode="decimal" value={f.rate} onChange={e => setF({ ...f, rate: e.target.value })} required /></label>
        <label className="field">{L('Quality', 'தரம்')}<select value={f.grade} onChange={e => setF({ ...f, grade: e.target.value })}>{settings.grades.map(g => <option key={g}>{g}</option>)}</select></label>
        <label className="field">{L('Location', 'இடம்')}<select value={f.location} onChange={e => setF({ ...f, location: e.target.value })}>{settings.locations.map(g => <option key={g}>{g}</option>)}</select></label>
      </div>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={!f.itemId}>{L('Save', 'சேமி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

export function Stock({ ctx }) {
  const { L } = ctx, nav = useNavigate();
  const [itemId, setItemId] = useState(''), [view, setView] = useState('items');
  const { data, error, reload } = useLoad(() => api('/veg/stock' + (itemId ? '?itemId=' + itemId : '')), [itemId]);
  const items = useLoad(() => api('/veg/items'), []), settings = useLoad(() => api('/veg/settings'), []);
  const ops = can(ctx, 'veg');
  return (
    <>
      <FinHead title={L('Stock', 'இருப்பு')} sub={data ? L(`${kg(data.totals.availableMilli)} in ${data.totals.batches} batches · worth ${inr(data.totals.valuePaise)} at cost`, `${kg(data.totals.availableMilli)} · ${inr(data.totals.valuePaise)}`) : ''}>
        {ops && <button className="btn" onClick={() => ctx.openSheet(<WastageSheet ctx={ctx} batches={data ? data.batches : []} onDone={reload} />)}>{L('Write off wastage', 'வீணானதை கழி')}</button>}
        {can(ctx, 'vegapprove') && items.data && settings.data && <button className="btn" onClick={() => ctx.openSheet(<OpeningSheet ctx={ctx} items={items.data.items} settings={settings.data.settings} onDone={reload} />)}>{L('Opening stock', 'தொடக்க இருப்பு')}</button>}
      </FinHead>
      <Tabs label="View" value={view} onChange={setView} tabs={[['items', L('By vegetable', 'காய்கறி வாரி')], ['batches', L('By batch', 'பேட்ச் வாரி')]]} />
      {items.data && <div className="fbar"><div className="fwide"><ItemPicker ctx={ctx} items={[{ id: '', name: L('All vegetables', 'அனைத்தும்'), variety: '' }, ...items.data.items]} value={itemId} onChange={setItemId} label={L('Vegetable', 'காய்கறி')} /></div></div>}
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <div className="panel">
        {view === 'items' ? <DataTable rows={data.items.map(x => ({ ...x, id: x.itemId }))} onRow={x => { setItemId(x.itemId); setView('batches'); }} empty={L('No stock. Confirm a Patti to bring stock in.', 'இருப்பு இல்லை.')} columns={[
          { key: 'itemName', label: L('Vegetable', 'காய்கறி'), render: x => <>{x.itemName}{x.low && <span className="fbadge bad" style={{ marginLeft: 6 }}>{L('Low', 'குறைவு')}</span>}</> },
          { key: 'availableMilli', label: L('In stock', 'இருப்பு'), type: 'num', render: x => kg(x.availableMilli) }, { key: 'batches', label: L('Batches', 'பேட்ச்'), type: 'num' },
          { key: 'oldestDate', label: L('Oldest', 'பழையது'), type: 'date' }, { key: 'valuePaise', label: L('Value at cost', 'அடக்க மதிப்பு'), type: 'money' }]} />
          : <DataTable rows={data.batches} onRow={b => nav(vegPath.batch(b.id))} empty={L('No stock.', 'இருப்பு இல்லை.')} columns={[
            { key: 'batchNo', label: L('Batch / load', 'பேட்ச் / சரக்கு') }, { key: 'itemName', label: L('Vegetable', 'காய்கறி') }, { key: 'grade', label: L('Quality', 'தரம்') }, { key: 'date', label: L('Bought', 'வாங்கியது'), type: 'date' },
            { key: 'ageDays', label: L('Days', 'நாள்'), type: 'num', render: b => (b.ageDays ? <span className={b.ageDays >= 2 ? 'neg' : ''}>{b.ageDays}</span> : L('today', 'இன்று')) }, { key: 'location', label: L('Location', 'இடம்') }, { key: 'vendor', label: L('Vendor', 'விவசாயி') },
            { key: 'availableMilli', label: L('In stock', 'இருப்பு'), type: 'num', render: b => <span className={b.availableMilli < 0 ? 'neg' : ''}>{kg(b.availableMilli)}</span> }, { key: 'unitCostPaise', label: L('Cost ₹/kg', 'அடக்கம்'), type: 'money', total: false },
            { key: 'valuePaise', label: L('Value', 'மதிப்பு'), type: 'money' },
            ...(ops ? [{ key: 'act', label: '', nosort: true, render: b => <span className="facts" onClick={e => e.stopPropagation()}>
              <button className="btn sm" onClick={() => ctx.openSheet(<WastageSheet ctx={ctx} batch={b} onDone={reload} />)}>{L('Wastage', 'வீண்')}</button>
              {settings.data && <button className="btn sm" onClick={() => ctx.openSheet(<TransferSheet ctx={ctx} batch={b} locations={settings.data.settings.locations} onDone={reload} />)}>{L('Move', 'மாற்று')}</button>}</span> }] : [])]} />}
      </div>}
    </>
  );
}

export function BatchDetail({ ctx }) {
  const { L } = ctx, { id } = useParams();
  const { data, error, reload } = useLoad(() => api('/veg/batches/' + id), [id]);
  if (!data) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  const b = data.batch;
  return (
    <>
      <BackLink backLabel={L('‹ Back', '‹ பின்செல்')} className="fback" to="/veg/stock">‹ {L('Stock', 'இருப்பு')}</BackLink>
      <FinHead title={`${b.batchNo} · ${b.itemName}`} sub={`${L('Bought', 'வாங்கியது')} ${dateText(b.date)} · ${b.grade} · ${b.location} · ${L('cost', 'அடக்கம்')} ${inr(b.unitCostPaise)}/kg`}>
        {b.pattiId && <Link className="btn" to={vegPath.patti(b.pattiId)}>{L('Open Patti', 'பட்டி திற')}</Link>}
      </FinHead>
      <div className="fstats"><Stat label={L('Came in', 'வந்தது')} value={kg(b.inMilli)} /><Stat label={L('In stock', 'இருப்பு')} value={kg(b.availableMilli)} /><Stat label={L('Value at cost', 'மதிப்பு')} value={inr(b.valuePaise)} />
        <Stat label={L('Ledger check', 'சரிபார்ப்பு')} value={data.matches ? L('Movements add up', 'சரியாக உள்ளது') : L('Mismatch', 'பொருந்தவில்லை')} tone={data.matches ? 'pos' : 'neg'} /></div>
      <div className="panel"><h2>{L('Every movement', 'அனைத்து நகர்வுகளும்')}</h2><DataTable rows={data.moves} footer={false} pageSize={100} columns={[
        { key: 'date', label: L('Date', 'தேதி'), type: 'date', nosort: true }, { key: 'type', label: L('What', 'என்ன'), nosort: true, render: m => <>{MOVE[m.type] || m.type}{m.override && <span className="fbadge bad" style={{ marginLeft: 4 }}>{L('below zero', 'பூஜ்ஜியத்திற்கு கீழ்')}</span>}{m.reversedBy && <span className="fbadge mute" style={{ marginLeft: 4 }}>{L('undone', 'திருப்பப்பட்டது')}</span>}</> },
        { key: 'ref', label: L('Ref', 'எண்'), nosort: true, render: m => m.ref.no }, { key: 'qtyMilli', label: L('kg ±', 'கிலோ ±'), type: 'num', nosort: true, render: m => <span className={m.qtyMilli < 0 ? 'neg' : 'pos'}>{(m.qtyMilli > 0 ? '+' : '') + kg(m.qtyMilli)}</span> },
        { key: 'runningMilli', label: L('Stock after', 'பின் இருப்பு'), type: 'num', nosort: true, render: m => kg(m.runningMilli) }, { key: 'reason', label: L('Note', 'குறிப்பு'), nosort: true }, { key: 'by', label: L('By', 'யார்'), nosort: true }]} /></div>
    </>
  );
}

export function Wastage({ ctx }) {
  const { L } = ctx, t = ctx.data.today;
  const [range, setRange] = useSticky('stock-range-a', { from: t.slice(0, 8) + '01', to: t });
  const { data, error, reload } = useLoad(() => api(`/veg/wastage?from=${range.from}&to=${range.to}`), [range.from, range.to]);
  const stock = useLoad(() => api('/veg/stock'), []);
  return (
    <>
      <FinHead title={L('Wastage', 'வீணானவை')} sub={data ? L(`${kg(data.totals.qtyMilli)} written off, costing ${inr(data.totals.costPaise)}`, `${kg(data.totals.qtyMilli)} · ${inr(data.totals.costPaise)}`) : ''}>
        {can(ctx, 'veg') && <button className="btn pri" onClick={() => ctx.openSheet(<WastageSheet ctx={ctx} batches={stock.data ? stock.data.batches : []} onDone={() => { reload(); stock.reload(); }} />)}>+ {L('Write off', 'கழி')}</button>}
      </FinHead>
      <Range ctx={ctx} value={range} onChange={setRange} />
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <div className="panel"><DataTable rows={data.wastage.map(w => ({ ...w, costPaise: w.status === 'posted' ? w.costPaise : 0 }))} empty={L('No wastage in these dates.', 'வீணானது இல்லை.')} columns={[
        { key: 'no', label: L('No.', 'எண்') }, { key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'itemName', label: L('Vegetable', 'காய்கறி') }, { key: 'batchNo', label: L('Batch', 'பேட்ச்') },
        { key: 'qtyMilli', label: L('kg', 'கிலோ'), type: 'num', render: w => [w.boxes ? `${w.boxes} ${L('boxes', 'பெட்டி')}` : '', w.bags ? `${w.bags} ${L('bags', 'பை')}` : '', w.qtyMilli || (!w.boxes && !w.bags) ? kg(w.qtyMilli) : ''].filter(Boolean).join(' · ') }, { key: 'costPaise', label: L('Cost', 'அடக்கம்'), type: 'money' },
        { key: 'reason', label: L('Reason', 'காரணம்'), render: w => (WASTE_REASONS.find(x => x[0] === w.reason) || [0, w.reason === 'count' ? 'Day-end count' : w.reason === 'customer_return' ? 'Damaged return' : w.reason === 'unsold' ? 'Unsold load' : w.reason])[1] + (w.note ? ' · ' + w.note : '') },
        { key: 'by', label: L('By', 'யார்') }, { key: 'status', label: L('Status', 'நிலை'), render: w => <Status s={w.status} /> },
        ...(can(ctx, 'vegapprove') ? [{ key: 'act', label: '', nosort: true, render: w => w.status === 'posted' && <button className="btn sm ghost" onClick={() => askReason(ctx, { title: L('Reverse ', 'திருப்பு ') + w.no, confirmLabel: L('Reverse', 'திருப்பு'), onConfirm: why => api(`/veg/wastage/${w.id}/reverse`, 'POST', { reason: why }).then(reload) })}>{L('Reverse', 'திருப்பு')}</button> }] : [])]} /></div>}
    </>
  );
}

// The day-end count: every batch with stock, what the system says, and what was counted. Blank means it matches.
export function DayEnd({ ctx }) {
  const { L } = ctx, [date, setDate] = useSticky('dayend-date', ctx.data.today);
  const { data, error, reload } = useLoad(() => api('/veg/dayend?date=' + date), [date]);
  const carry = useLoad(() => api('/veg/carryover'), []);
  const [counts, setCounts] = useState({}), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  if (!data) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  const diff = b => { const c = toMilli(counts[b.id]); return c == null ? 0 : c - b.availableMilli; };
  const close = async () => {
    setBusy(true); setErr('');
    try { await api('/veg/dayend', 'POST', { date, note, counts: Object.entries(counts).filter(([, v]) => String(v).trim() !== '').map(([batchId, physical]) => ({ batchId, physical })) }); ctx.toast(L('Day closed', 'நாள் முடிக்கப்பட்டது')); setCounts({}); reload(); carry.reload(); }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const short = data.batches.reduce((s, b) => s + Math.min(0, diff(b)), 0);
  return (
    <>
      <FinHead title={L('Day-end count', 'நாள் முடிவு கணக்கு')} sub={data.lastClosed ? L(`Last closed: ${dateText(data.lastClosed)}`, `கடைசியாக முடித்தது: ${dateText(data.lastClosed)}`) : L('No day closed yet.', 'இன்னும் நாள் முடிக்கவில்லை.')} />
      <div className="fbar"><label className="field">{L('Day', 'நாள்')}<input type="date" value={date} max={ctx.data.today} onChange={e => { setDate(e.target.value || ctx.data.today); setCounts({}); }} /></label></div>
      {data.closed ? <div className="panel"><p className="note">{L(`${dateText(date)} is closed by ${data.closed.by}. ${data.closed.lines.length} difference(s).`, `${dateText(date)} முடிக்கப்பட்டது.`)}</p>
        <DataTable rows={data.closed.lines.map(l => ({ ...l, id: l.batchId }))} empty={L('Everything matched.', 'அனைத்தும் சரி.')} columns={[{ key: 'batchNo', label: L('Batch', 'பேட்ச்') }, { key: 'itemName', label: L('Vegetable', 'காய்கறி') },
          { key: 'systemMilli', label: L('System', 'கணினி'), type: 'num', render: l => kg(l.systemMilli) }, { key: 'physicalMilli', label: L('Counted', 'எண்ணியது'), type: 'num', render: l => kg(l.physicalMilli) }, { key: 'diffMilli', label: L('Difference', 'வித்தியாசம்'), type: 'num', render: l => kg(l.diffMilli) }]} /></div>
        : <div className="panel">
          <p className="sub">{L('Enter what you counted for each batch. Leave blank if it matches. Less is written off as wastage; more needs an approver. What is left carries to tomorrow at its own cost.', 'எண்ணியதை உள்ளிடவும். பொருந்தினால் காலியாக விடவும்.')}</p>
          <div className="vcount">{data.batches.map(b => <label key={b.id} className="field"><span>{b.batchNo} · {b.itemName} · <b>{kg(b.availableMilli)}</b>{b.ageDays ? ` · ${b.ageDays}d` : ''}</span>
            <input inputMode="decimal" placeholder={L('counted kg', 'எண்ணிய கிலோ')} value={counts[b.id] || ''} onChange={e => setCounts({ ...counts, [b.id]: e.target.value })} />
            {diff(b) !== 0 && <small className={diff(b) < 0 ? 'neg' : 'pos'}>{diff(b) > 0 ? '+' : ''}{kg(diff(b))}</small>}</label>)}</div>
          {!data.batches.length && <p className="note">{L('No stock to count.', 'எண்ண இருப்பு இல்லை.')}</p>}
          <label className="field">{L('Note', 'குறிப்பு')}<input value={note} onChange={e => setNote(e.target.value)} maxLength="300" /></label>
          {short < 0 && <p className="note">{L(`${kg(-short)} will be written off.`, `${kg(-short)} கழிக்கப்படும்.`)}</p>}
          {err && <div className="alert" role="alert">{err}</div>}
          {can(ctx, 'veg', 'vegapprove') && <div className="acts"><button className="btn pri big" disabled={busy} onClick={close}>{L(`Close ${dateText(date)}`, `${dateText(date)} முடி`)}</button></div>}
        </div>}
      {carry.data && <div className="panel"><h2>{L('Carried into today', 'இன்றுக்கு கொண்டு வந்தது')} · {kg(carry.data.totals.availableMilli)} · {inr(carry.data.totals.valuePaise)}</h2>
        {carry.data.batches.length > 0 && <p className="sub"><Link to="/veg/leftover">{L('See where each came from and what happened to it →', 'ஒவ்வொன்றும் எங்கிருந்து வந்தது, என்ன ஆனது →')}</Link></p>}
        <DataTable rows={carry.data.batches} empty={L('Nothing carried over.', 'எதுவும் இல்லை.')} columns={[{ key: 'batchNo', label: L('Batch', 'பேட்ச்') }, { key: 'itemName', label: L('Vegetable', 'காய்கறி') }, { key: 'date', label: L('Bought', 'வாங்கியது'), type: 'date' },
          { key: 'ageDays', label: L('Days', 'நாள்'), type: 'num' }, { key: 'availableMilli', label: L('kg', 'கிலோ'), type: 'num', render: b => kg(b.availableMilli) }, { key: 'unitCostPaise', label: L('Cost ₹/kg', 'அடக்கம்'), type: 'money', total: false }, { key: 'valuePaise', label: L('Value', 'மதிப்பு'), type: 'money' }]} /></div>}
    </>
  );
}

// Leftover stock: every batch carried into a day from earlier days, by the day it came in, with where it came from (the farmer and the
// load, arrival entry or Patti) and what happened to it (sold, returned, wasted, counted, moved), each movement listed with its bill or record.
const FROM = { arrival: 'Arrival entry', load: 'Receive load', patti: 'Patti', opening: 'Opening stock', transfer: 'Transfer', rejected_approved: 'Rejected, let in', purchase: 'Purchase', ref: 'Record' };
const BILL = { '': 'Not billed yet', claiming: 'Being billed', billed: 'Billed', not_billed: 'Not to be billed', in_patti: 'In a Patti' };
const fromLink = f => f.kind === 'arrival' || f.kind === 'load' ? '/veg/arrival-entry?id=' + f.id : f.kind === 'patti' ? vegPath.patti(f.id) : '';
const refLink = r => !r || !r.id ? '' : r.kind === 'invoice' ? vegPath.invoice(r.id) : r.kind === 'patti' ? vegPath.patti(r.id) : r.kind === 'arrival' ? '/veg/arrival-entry?id=' + r.id
  : r.kind === 'distribution' ? vegPath.distribution(r.id) : r.kind === 'return' ? vegPath.ret(r.id) : '';
export function LeftoverStock({ ctx }) {
  const { L } = ctx, [date, setDate] = useSticky('leftover-date', ctx.data.today), [q, setQ] = useState(''), [open, setOpen] = useState({});
  const { data, error, reload } = useLoad(() => api('/veg/carryover?detail=1&date=' + date), [date]);
  const find = q.trim().toLowerCase();
  const rows = !data ? [] : data.batches.filter(b => !find || [b.batchNo, b.itemName, b.vendor, b.vendorCode, b.from && b.from.no].some(x => String(x || '').toLowerCase().includes(find)));
  const days = [...rows.reduce((m, b) => m.set(b.date, [...(m.get(b.date) || []), b]), new Map())];
  const sum = (list, k) => list.reduce((t, b) => t + (k(b) || 0), 0);
  const cell = n => n ? kg(n) : '–';
  return (
    <>
      <FinHead title={L('Leftover stock', 'மீதமுள்ள இருப்பு')} sub={L('What came in on earlier days and is still in stock: where each came from and what happened to it. Open a row for every movement.', 'முந்தைய நாட்களில் வந்து இன்னும் இருப்பில் உள்ளவை.')}>
        <button className="btn" onClick={() => window.print()}>{L('Print', 'அச்சிடு')}</button>
      </FinHead>
      <div className="fbar"><label className="field">{L('Carried into', 'இந்த நாளுக்கு')}<input type="date" value={date} max={nextDay(ctx.data.today)} onChange={e => setDate(e.target.value || ctx.data.today)} /></label>
        <label className="field fwide">{L('Search', 'தேடு')}<input value={q} onChange={e => setQ(e.target.value)} placeholder={L('Batch, vegetable, farmer or arrival no.', 'பேட்ச், காய்கறி, விவசாயி')} /></label></div>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <>
        <div className="fstats"><Stat label={L('Batches', 'பேட்ச்கள்')} value={rows.length} /><Stat label={L('Kg left', 'மீதி கிலோ')} value={kg(sum(rows, b => b.availableMilli))} />
          <Stat label={L('Value at cost', 'மதிப்பு')} value={inr(sum(rows, b => b.valuePaise))} /><Stat label={L('Days', 'நாட்கள்')} value={days.length} /></div>
        {!rows.length && <div className="panel"><p className="note">{L('Nothing carried over.', 'எதுவும் இல்லை.')}</p></div>}
        {days.map(([day, list]) => <div key={day} className="panel"><h2>{L('Came in', 'வந்தது')} {dateText(day)} · {list[0].ageDays} {L('days ago', 'நாட்களுக்கு முன்')} · {kg(sum(list, b => b.availableMilli))} {L('left', 'மீதி')} · {inr(sum(list, b => b.valuePaise))}</h2>
          <div className="scroll"><table><thead><tr><th>{L('Batch', 'பேட்ச்')}</th><th>{L('Vegetable', 'காய்கறி')}</th><th>{L('Farmer', 'விவசாயி')}</th><th>{L('From', 'எங்கிருந்து')}</th>
            <th className="r">{L('Came in', 'வந்தது')}</th><th className="r">{L('Sold', 'விற்றது')}</th><th className="r">{L('Returned', 'திரும்பியது')}</th><th className="r">{L('Wasted', 'வீண்')}</th><th className="r">{L('Other', 'மற்றவை')}</th>
            <th className="r">{L('Left', 'மீதி')}</th><th className="r">{L('Value', 'மதிப்பு')}</th><th>{L('Status', 'நிலை')}</th></tr></thead>
            <tbody>{list.map(b => { const s = b.sums || {}, f = b.from || {}, l = b.line, on = !!open[b.id], other = (s.moved || 0) + (s.counted || 0) + (s.sentBack || 0); return <React.Fragment key={b.id}>
              <tr className="click" onClick={() => setOpen({ ...open, [b.id]: !on })} aria-expanded={on}>
                <td>{on ? '▾' : '▸'} <Link to={vegPath.batch(b.id)} onClick={e => e.stopPropagation()}>{b.batchNo}</Link></td><td><b>{b.itemName}</b></td>
                <td>{b.vendor || '–'}{b.vendorCode ? ` (${b.vendorCode})` : ''}</td>
                <td>{L(FROM[f.kind] || f.kind || '', FROM[f.kind] || f.kind || '')} {fromLink(f) ? <Link to={fromLink(f)} onClick={e => e.stopPropagation()}>{f.no}</Link> : f.no}{f.vehicleNo ? ` · ${f.vehicleNo}` : ''}</td>
                <td className="r num">{cell(s.in)}</td><td className="r num">{cell(-(s.sold || 0))}</td><td className="r num">{cell(s.returned)}</td><td className="r num">{cell(-(s.wasted || 0))}</td><td className="r num">{other ? (other > 0 ? '+' : '') + kg(other) : '–'}</td>
                <td className="r num"><b>{kg(b.availableMilli)}</b></td><td className="r num">{inr(b.valuePaise)}</td>
                <td>{l ? <span className={'fbadge ' + (l.billStatus === 'billed' ? 'good' : l.billStatus ? 'info' : 'gold')}>{l.rejectedBatch ? L('Rejected kg', 'நிராகரித்தது') : L(BILL[l.billStatus] || l.billStatus, BILL[l.billStatus] || l.billStatus)}</span>
                  : (s.sold || 0) === 0 ? <span className="fbadge gold">{L('Nothing sold', 'எதுவும் விற்கவில்லை')}</span> : <span className="fbadge info">{L('Part sold', 'பகுதி விற்றது')}</span>}</td></tr>
              {on && <tr><td colSpan="12">
                {l && <p className="sub">{L('Arrival line', 'வரவு வரி')}: {kg(l.qtyMilli)}{l.boxes ? ` · ${l.boxes} ${L('boxes', 'பெட்டி')}` : ''}{l.rejectedMilli ? ` · ${L('rejected', 'நிராகரிப்பு')} ${kg(l.rejectedMilli)}` : ''}
                  {l.retailSoldMilli ? ` · ${L('sold on Retail bills', 'சில்லறை பில்')} ${kg(l.retailSoldMilli)}` : ''}{l.customer || l.shopNo ? ` · ${L('buyer', 'வாங்குபவர்')} ${l.customer || ''}${l.shopNo ? ' (' + l.shopNo + ')' : ''}` : ''}
                  {l.ratePaise ? ` · ${inr(l.ratePaise)}/kg` : ''} · {L(BILL[l.billStatus] || l.billStatus, BILL[l.billStatus] || l.billStatus)}{l.invoiceNo ? ` ${l.invoiceNo}` : ''}{l.billedMilli ? ` (${kg(l.billedMilli)})` : ''}</p>}
                <table><thead><tr><th>{L('Date', 'தேதி')}</th><th>{L('What happened', 'என்ன நடந்தது')}</th><th>{L('Bill / record', 'பில் / பதிவு')}</th><th className="r">{L('kg ±', 'கிலோ ±')}</th><th>{L('Note', 'குறிப்பு')}</th><th>{L('By', 'யார்')}</th></tr></thead>
                  <tbody>{(b.moves || []).map(m => <tr key={m.id}><td>{dateText(m.date)}</td><td>{MOVE[m.type] || m.type}{m.reversedBy && <span className="fbadge mute" style={{ marginLeft: 4 }}>{L('undone', 'திருப்பப்பட்டது')}</span>}</td>
                    <td>{refLink(m.ref) ? <Link to={refLink(m.ref)}>{m.ref.no}</Link> : (m.ref && m.ref.no) || ''}</td><td className={'r num ' + (m.qtyMilli < 0 ? 'neg' : 'pos')}>{(m.qtyMilli > 0 ? '+' : '') + kg(m.qtyMilli)}</td><td>{m.reason}</td><td>{m.by}</td></tr>)}</tbody></table>
              </td></tr>}</React.Fragment>; })}</tbody></table></div></div>)}
      </>}
    </>
  );
}

// ---------------- Trays

function TraySheet({ ctx, types, onDone, preset = {} }) {
  const { L } = ctx, ap = can(ctx, 'vegapprove');
  const [f, setF] = useState({ type: preset.type || 'from_customer', partyId: preset.partyId || '', toPartyId: '', qty: '', note: '', date: ctx.data.today }), [err, setErr] = useState('');
  const partyKind = ['to_customer', 'from_customer', 'transfer'].includes(f.type) ? 'customer' : ['from_vendor', 'to_vendor'].includes(f.type) ? 'supplier' : ['written_off', 'party_opening'].includes(f.type) ? 'customer' : '';
  const save = async e => { e.preventDefault(); setErr(''); try { await api('/veg/trays', 'POST', f); ctx.toast(L('Saved', 'சேமிக்கப்பட்டது')); ctx.closeSheet(); onDone(); } catch (x) { setErr(x.message); } };
  const choices = [...types.filter(t => !['transfer_out', 'transfer_in'].includes(t.type) && (ap || !['opening', 'party_opening', 'written_off'].includes(t.type))), { type: 'transfer', label: 'Transfer between customers' }];
  return (
    <form className="fsheet" onSubmit={save}>
      <h2>{L('Tray movement', 'தட்டு நகர்வு')}</h2>
      <label className="field">{L('What happened', 'என்ன நடந்தது')}<select value={f.type} onChange={e => setF({ ...f, type: e.target.value, partyId: '', toPartyId: '' })}>{choices.map(t => <option key={t.type} value={t.type}>{t.label}</option>)}</select></label>
      {partyKind && <PartyPicker ctx={ctx} kind={partyKind} value={f.partyId} onChange={v => setF(x => ({ ...x, partyId: v }))} label={f.type === 'transfer' ? L('From customer', 'யாரிடமிருந்து') : undefined} />}
      {f.type === 'transfer' && <PartyPicker ctx={ctx} kind="customer" value={f.toPartyId} onChange={v => setF(x => ({ ...x, toPartyId: v }))} label={L('To customer', 'யாருக்கு')} />}
      <div className="grid g2">
        <label className="field">{L('Trays', 'தட்டுகள்')}<input className="big" inputMode="numeric" value={f.qty} onChange={e => setF({ ...f, qty: e.target.value })} required /></label>
        <label className="field">{L('Date', 'தேதி')}<input type="date" value={f.date} max={ctx.data.today} onChange={e => setF({ ...f, date: e.target.value })} /></label>
      </div>
      <label className="field">{L('Note', 'குறிப்பு')}<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} maxLength="200" /></label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri">{L('Save', 'சேமி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

// Opening trays, entered on the screen: the tray stock in the office (what we hold now), and each customer's / farmer's trays (a customer: ours they hold; a farmer: his that we hold).
// Customers and farmers go through the same checked save as the Excel sheet (/veg/trays/opening-import): someone who already has opening trays is skipped, so nothing counts twice.
function OpeningTraysSheet({ ctx, physical, onDone }) {
  const { L } = ctx, [kind, setKind] = useState('customer'), [lists, setLists] = useState({}), [opens, setOpens] = useState({}), [vals, setVals] = useState({}), [q, setQ] = useState(''), [reason, setReason] = useState('');
  const [office, setOffice] = useState({ qty: '', date: ctx.data.today }), [date, setDate] = useState(ctx.data.today), [err, setErr] = useState(''), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  const load = k => Promise.all([api('/veg/parties?kind=' + k), api('/veg/trays/openings?kind=' + k)]).then(([p, o]) => { setLists(x => ({ ...x, [k]: p.parties })); setOpens(x => ({ ...x, [k]: o.openings })); }, x => setErr(x.message));
  useEffect(() => { if (!lists[kind]) load(kind); }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  // Everyone in a table, with their opening trays now in a box: typed straight in (Enter goes down), then Save all with one reason. Only the changed ones are saved:
  // a new opening entry, or the old one reversed and set again (the tray history keeps both).
  const people = lists[kind] || [], op = opens[kind] || {}, needle = q.trim().toLowerCase();
  const shown = people.filter(p => !needle || ((p.shopNo || '') + ' ' + p.name + ' ' + (p.place || '')).toLowerCase().includes(needle));
  const now = p => (vals[p.id] !== undefined ? vals[p.id] : op[p.id] ? String(op[p.id]) : '');
  const isNum = v => /^\d{0,6}$/.test(String(v).trim());
  const changed = people.filter(p => vals[p.id] !== undefined && isNum(vals[p.id]) && Number(String(vals[p.id]).trim() || 0) !== (op[p.id] || 0)), bad = people.filter(p => vals[p.id] !== undefined && !isNum(vals[p.id]));
  const down = e => { if (e.key === 'Enter' && e.target.dataset.ot) { e.preventDefault(); const all = [...document.querySelectorAll('input[data-ot]')], i = all.indexOf(e.target); if (all[i + 1]) { all[i + 1].focus(); all[i + 1].select(); } } };
  const saveOffice = async () => {
    setErr(''); setMsg('');
    if (!(Number(office.qty) > 0)) { setErr(L('Enter the number of trays in the office', 'அலுவலகத்தில் உள்ள தட்டுகள்')); return; }
    setBusy(true);
    try { await api('/veg/trays', 'POST', { type: 'opening', qty: office.qty, date: office.date, note: 'Tray stock in the office' }); setMsg(L(`${office.qty} trays added to the office stock`, `${office.qty} தட்டுகள் அலுவலக இருப்பில் சேர்க்கப்பட்டன`)); setOffice({ ...office, qty: '' }); onDone(); }
    catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const saveParties = async () => {
    setErr(''); setMsg('');
    if (bad.length) { setErr(L(`Check the trays of ${bad.map(p => p.name).join(', ')}: a whole number`, `சரிபார்க்கவும்: ${bad.map(p => p.name).join(', ')}`)); return; }
    if (!changed.length) { setErr(L('Nothing was changed', 'எதுவும் மாற்றப்படவில்லை')); return; }
    if (reason.trim().length < 5) { setErr(L('Give the reason (at least 5 letters)', 'காரணம் (குறைந்தது 5 எழுத்து)')); return; }
    setBusy(true);
    try {
      const r = await api('/veg/trays/opening-bulk', 'POST', { kind, date, reason, rows: changed.map(p => ({ partyId: p.id, trays: String(vals[p.id]).trim() })) });
      setMsg(L(`${r.changed} saved: ${r.rows.map(x => `${x.name} ${x.from} → ${x.to}`).join(', ')}`, `${r.changed} சேமிக்கப்பட்டது`)); setVals({}); await load(kind); onDone();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  return (
    <div className="fsheet">
      <h2>{L('Opening trays', 'ஆரம்ப தட்டுகள்')}</h2>
      <div className="box" style={{ display: 'grid', gap: 8, margin: '8px 0' }}>
        <b>{L('Tray stock in the office', 'அலுவலகத்தில் உள்ள தட்டு இருப்பு')} · {L('now', 'இப்போது')} {physical}</b>
        <div className="grid g2"><label className="field">{L('Trays in the office to add', 'சேர்க்கும் தட்டுகள்')}<input inputMode="numeric" value={office.qty} onChange={e => setOffice({ ...office, qty: e.target.value })} /></label>
          <label className="field">{L('Date', 'தேதி')}<input type="date" value={office.date} max={ctx.data.today} onChange={e => setOffice({ ...office, date: e.target.value || ctx.data.today })} /></label></div>
        <div className="acts"><button type="button" className="btn pri" disabled={busy} onClick={saveOffice}>{L('Add to office stock', 'அலுவலக இருப்பில் சேர்')}</button></div>
      </div>
      <div className="box" style={{ display: 'grid', gap: 8, margin: '8px 0' }}>
        <b>{L('Customer-wise / farmer-wise trays', 'வாடிக்கையாளர் / விவசாயி வாரியாக தட்டுகள்')}</b>
        <Tabs label="Who" value={kind} onChange={k => { setKind(k); setVals({}); setQ(''); }} tabs={[['customer', L('Customers (ours they hold)', 'வாடிக்கையாளர்')], ['supplier', L('Farmers (theirs we hold)', 'விவசாயிகள்')]]} />
        <div className="grid g2"><label className="field">{L('As on', 'தேதி')}<input type="date" value={date} max={nextDay(ctx.data.today)} onChange={e => setDate(e.target.value || ctx.data.today)} /></label>
          <label className="field">{L('Search', 'தேடு')}<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Code, name or place', 'குறியீடு, பெயர், ஊர்')} /></label></div>
        {!lists[kind] ? <Loading /> : <div className="scroll" style={{ maxHeight: '45vh' }} onKeyDown={down}><table><thead><tr><th>{kind === 'customer' ? L('Shop', 'கடை') : L('Code', 'குறியீடு')}</th><th>{L('Name', 'பெயர்')}</th><th className="r">{L('Opening trays', 'ஆரம்ப தட்டுகள்')}</th><th className="r">{L('Trays now', 'இப்போது')}</th></tr></thead>
          <tbody>{shown.map(p => { const ch = changed.includes(p); return <tr key={p.id} style={ch ? { background: 'var(--sunk)' } : undefined}><td>{p.shopNo || '–'}</td><td>{p.name}</td>
            <td className="r"><input data-ot="1" style={{ width: 90, textAlign: 'right' }} inputMode="numeric" aria-label={`Opening trays ${p.name}`} value={now(p)} placeholder="0" onFocus={e => e.target.select()} onChange={e => setVals(v => ({ ...v, [p.id]: e.target.value }))} />
              {ch && <small className="sub"><br />{L('was', 'முன்பு')} {op[p.id] || 0}</small>}</td><td className="r num">{p.trays || 0}</td></tr>; })}</tbody></table></div>}
        <label className="field">{L('Reason', 'காரணம்')}<input value={reason} onChange={e => setReason(e.target.value)} maxLength="200" placeholder={L('e.g. Trays from the old book', 'எ.கா. பழைய புத்தக தட்டுகள்')} /></label>
        <div className="acts"><button type="button" className="btn pri" disabled={busy || !changed.length} onClick={saveParties}>{L(`Save all (${changed.length} changed)`, `அனைத்தையும் சேமி (${changed.length})`)}</button></div>
        <small className="sub">{L('Type each one\'s opening trays (Enter goes to the next). Only the changed ones are saved; a number set again replaces the old opening entry (it is reversed, with the reason, and kept in the history).', 'ஒவ்வொருவரின் ஆரம்ப தட்டுகளை உள்ளிடவும் (Enter அடுத்தது). மாற்றியவை மட்டும் சேமிக்கப்படும்.')}</small>
      </div>
      {msg && <div className="note" role="status">{msg}</div>}
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Close', 'மூடு')}</button></div>
    </div>
  );
}

// The office's own tray count ("With us now"): set to the number counted. One entry for the difference (more or fewer than the book); an approver only.
function OfficeTraysSheet({ ctx, physical, onDone }) {
  const { L } = ctx;
  const [f, setF] = useState({ count: String(physical), date: ctx.data.today, note: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const n = /^\d+$/.test(f.count.trim()) ? Number(f.count.trim()) : null, diff = n === null ? null : n - physical;
  const save = async e => { e.preventDefault(); setErr(''); setBusy(true); try { await api('/veg/trays/office-count', 'POST', { count: f.count.trim(), date: f.date, note: f.note }); ctx.toast(L('Office trays corrected', 'அலுவலக தட்டுகள் திருத்தப்பட்டன')); ctx.closeSheet(); onDone(); } catch (x) { setErr(x.message); setBusy(false); } };
  return (
    <form className="fsheet" onSubmit={save}>
      <h2>{L('Office trays', 'அலுவலக தட்டுகள்')}</h2>
      <p className="sub">{L(`The book says ${physical} trays are with us. Enter the number really counted; the difference is saved as one correction (not a customer's or a farmer's), and can be reversed from the Ledger.`, `புத்தகத்தில் ${physical} தட்டுகள். எண்ணிய எண்ணிக்கையை உள்ளிடவும்.`)}</p>
      <div className="grid g2">
        <label className="field">{L('Trays counted', 'எண்ணிய தட்டுகள்')}<input className="big" inputMode="numeric" value={f.count} onChange={e => setF({ ...f, count: e.target.value })} required autoFocus /></label>
        <label className="field">{L('Date', 'தேதி')}<input type="date" value={f.date} max={ctx.data.today} onChange={e => setF({ ...f, date: e.target.value })} /></label>
      </div>
      {diff !== null && <p className={diff === 0 ? 'sub' : diff > 0 ? 'pos' : 'neg'}>{diff === 0 ? L('Same as the book: nothing to correct.', 'புத்தகத்துடன் சரி.') : diff > 0 ? L(`${diff} more than the book`, `புத்தகத்தை விட ${diff} அதிகம்`) : L(`${-diff} fewer than the book`, `புத்தகத்தை விட ${-diff} குறைவு`)}</p>}
      <label className="field">{L('Note', 'குறிப்பு')}<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} maxLength="200" placeholder={L('e.g. recounted the godown', 'எ.கா. மீண்டும் எண்ணினேன்')} /></label>
      {err && <div className="alert" role="alert">{err}</div>}
      <div className="acts"><button className="btn pri" disabled={busy || n === null || diff === 0}>{busy ? L('Saving…', 'சேமிக்கிறது…') : L('Save', 'சேமி')}</button><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div>
    </form>
  );
}

export function Trays({ ctx }) {
  const { L } = ctx, nav = useNavigate(), t = ctx.data.today;
  const [range, setRange] = useSticky('stock-range-b', { from: t.slice(0, 8) + '01', to: t }), [tab, setTab] = useSticky('stock-tab-b', 'balances');
  const { data, error, reload } = useLoad(() => api(`/veg/trays?from=${range.from}&to=${range.to}`), [range.from, range.to]);
  if (!data) return error ? <ErrorBox error={error} retry={reload} /> : <Loading />;
  const open = (type, partyId = '') => ctx.openSheet(<TraySheet ctx={ctx} types={data.types} onDone={reload} preset={{ type, partyId }} />);
  // Print / PDF / Excel of the tray balance (Who has them): the shop heading, the totals, then each shop's trays (shop, name, trays; no Who column), with the total.
  const who = k => ({ customer: L('Customer', 'வாடிக்கையாளர்'), supplier: L('Vendor', 'விவசாயி') })[k] || k;
  const makeBal = () => ({ letterhead: data.shop || null, portrait: true, title: L('Tray balance', 'தட்டு நிலுவை'),
    subtitle: `${dateText(t)} · ${L('With us', 'நம்மிடம்')} ${data.physical} · ${L('With customers', 'வாடிக்கையாளர்களிடம்')} ${data.withCustomers}`,
    columns: [{ label: L('Shop', 'கடை') }, { label: L('Name', 'பெயர்') }, { label: L('Trays', 'தட்டுகள்'), num: true }],
    rows: data.balances.map(b => [b.shopNo || '', b.name, b.trays]),
    foot: [L('Total', 'மொத்தம்'), '', data.balances.reduce((s, b) => s + b.trays, 0)] });
  return (
    <>
      <FinHead title={L('Trays', 'தட்டுகள்')} sub={L('Every balance is worked out from the tray ledger, never typed over.', 'ஒவ்வொரு நிலுவையும் பதிவேட்டிலிருந்து.')}>
        {can(ctx, 'veg', 'vegsell', 'vegpurchase', 'vegdesk') && <div className="acts">
          <button className="btn pri" onClick={() => open('to_customer')}>{L('Issue to customer', 'வாடிக்கையாளருக்கு கொடுத்தது')}</button>
          <button className="btn pri" onClick={() => open('from_customer')}>{L('Return from customer', 'வாடிக்கையாளர் திருப்பியது')}</button>
          <button className="btn" onClick={() => open('to_vendor')}>{L('Send to farmer', 'விவசாயிக்கு அனுப்பியது')}</button>
          <button className="btn" onClick={() => open('from_vendor')}>{L('Receive from farmer', 'விவசாயியிடம் பெற்றது')}</button>
          <button className="btn ghost" onClick={() => open('')}>+ {L('Other movement', 'மற்ற நகர்வு')}</button></div>}
        {can(ctx, 'vegapprove') && <button className="btn" onClick={() => ctx.openSheet(<OfficeTraysSheet ctx={ctx} physical={data.physical} onDone={reload} />)}>{L('Office trays', 'அலுவலக தட்டுகள்')}</button>}
        {can(ctx, 'vegapprove') && <button className="btn" onClick={() => ctx.openSheet(<OpeningTraysSheet ctx={ctx} physical={data.physical} onDone={reload} />)}>{L('Opening trays', 'ஆரம்ப தட்டுகள்')}</button>}
        <Link className="btn" to="/veg/reports?r=traystatement">{L('Tray statement', 'தட்டு அறிக்கை')}</Link>
      </FinHead>
      <div className="fstats"><Stat label={L('With us now', 'நம்மிடம்')} value={data.physical} /><Stat label={L('With customers', 'வாடிக்கையாளர்களிடம்')} value={data.withCustomers} />
        <Stat label={L("Vendors' trays we hold", 'விவசாயி தட்டுகள்')} value={data.ownedByVendors} /><Stat label={L('Damaged, missing, written off', 'சேதம் / காணவில்லை')} value={data.lost} tone="neg" /></div>
      <Tabs label="Trays" value={tab} onChange={setTab} tabs={[['balances', L('Who has them', 'யாரிடம்')], ['ledger', L('Ledger', 'பதிவேடு')]]} />
      {tab === 'balances' && data.balances.length > 0 && <div className="no-print" style={{ margin: '8px 0' }}><ExportBar L={L} make={makeBal} /></div>}
      {tab === 'ledger' && <Range ctx={ctx} value={range} onChange={setRange} />}
      <div className="panel">
        {tab === 'balances' ? <DataTable rows={data.balances.map(b => ({ ...b, id: b.partyId }))} onRow={b => nav(vegPath.party(b.partyId))} empty={L('Nobody holds trays.', 'யாரிடமும் தட்டு இல்லை.')} columns={[
          { key: 'shopNo', label: L('Shop', 'கடை') }, { key: 'name', label: L('Name', 'பெயர்') }, { key: 'kind', label: L('Who', 'யார்'), render: b => who(b.kind) }, { key: 'trays', label: L('Trays', 'தட்டுகள்'), type: 'num' },
          { key: 'act', label: '', nosort: true, render: b => { const cust = b.kind === 'customer', sup = b.kind === 'supplier', stop = e => e.stopPropagation(); return <div className="acts" style={{ flexWrap: 'wrap' }}>
            {can(ctx, 'veg', 'vegsell', 'vegpurchase', 'vegdesk') && cust && <><button className="btn sm" onClick={e => { stop(e); open('to_customer', b.partyId); }}>{L('Issue', 'கொடு')}</button><button className="btn sm" onClick={e => { stop(e); open('from_customer', b.partyId); }}>{L('Return', 'திருப்பு')}</button></>}
            {can(ctx, 'veg', 'vegsell', 'vegpurchase', 'vegdesk') && sup && <><button className="btn sm" onClick={e => { stop(e); open('to_vendor', b.partyId); }}>{L('Send', 'அனுப்பு')}</button><button className="btn sm" onClick={e => { stop(e); open('from_vendor', b.partyId); }}>{L('Receive', 'பெறு')}</button></>}
            {(cust || sup) && <Link className="btn sm ghost" onClick={stop} to={`/veg/reports?r=trayledger&${cust ? 'customer' : 'vendor'}=${b.partyId}`}>{L('Detail', 'விவரம்')}</Link>}</div>; } }]} />
          : <DataTable rows={data.ledger} footer={false} pageSize={50} columns={[{ key: 'date', label: L('Date', 'தேதி'), type: 'date' }, { key: 'label', label: L('What', 'என்ன') }, { key: 'party', label: L('Party', 'யார்') }, { key: 'qty', label: L('Trays', 'தட்டுகள்'), type: 'num' },
            { key: 'ref', label: L('Ref', 'எண்'), render: e => e.ref.no || e.note }, { key: 'by', label: L('By', 'யார்') }, { key: 'status', label: L('Status', 'நிலை'), render: e => <Status s={e.status} /> },
            ...(can(ctx, 'vegapprove') ? [{ key: 'act', label: '', nosort: true, render: e => e.status === 'posted' && <button className="btn sm ghost" onClick={() => askReason(ctx, { title: L('Reverse tray entry', 'தட்டு பதிவைத் திருப்பு'), confirmLabel: L('Reverse', 'திருப்பு'), onConfirm: why => api(`/veg/trays/${e.id}/reverse`, 'POST', { reason: why }).then(reload) })}>{L('Reverse', 'திருப்பு')}</button> }] : [])]} />}
      </div>
    </>
  );
}
