import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useSticky } from '../utils/sticky.js';
import { api } from '../api/client.js';
import { useLoad, DataTable, FinHead, ErrorBox, Loading, Stat } from '../finance/ui.jsx';
import { inr, dateText } from '../finance/fin.js';
import { can, Range } from './parts.jsx';
import { RentSheet, SetRentSheet } from './VegLoadInvoice.jsx';

// Vegetables wholesale: the vehicle rent of every load in one place. Set a load's rent, see what is paid and due, and pay it in cash out of the day's retail cash sales.
export function VehicleRent({ ctx }) {
  const { L } = ctx, t = ctx.data.today, [range, setRange] = useSticky('vehiclerent-range', { from: t.slice(0, 8) + '01', to: t }), [show, setShow] = useSticky('vehiclerent-show-b', '');
  const { data, error, reload } = useLoad(() => api(`/veg/vehicle-rent?from=${range.from}&to=${range.to}&date=${t}`), [range.from, range.to, t]);
  const may = can(ctx, 'veg', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegcollect', 'vegapprove');
  const all = data ? data.rows : [], rows = all.filter(r => (show === 'due' ? r.duePaise > 0 : show === 'paid' ? r.rentPaise > 0 && r.duePaise === 0 : show === 'none' ? r.rentPaise === 0 && !(r.group && r.group.rentPaise > 0) : true));
  const setRent = r => ctx.openSheet(<SetRentSheet ctx={ctx} row={r} onDone={reload} />);
  const chips = [['due', L('Rent due', 'நிலுவை')], ['paid', L('Paid', 'செலுத்தியது')], ['none', L('No rent set', 'வாடகை இல்லை')], ['', L('All loads', 'அனைத்தும்')]];
  return (
    <>
      <FinHead title={L('Vehicle rent', 'வாகன வாடகை')} sub={L('Set the rent of each load. It is paid from Money → Expenses → Pay vehicle rent.', 'ஒவ்வொரு சரக்கின் வாடகையை பதிந்து, சில்லறை விற்பனை ரொக்கத்திலிருந்து செலுத்தவும்.')} />
      <Range ctx={ctx} value={range} onChange={setRange}>
        <div className="filters" role="group" aria-label="Show">{chips.map(([k, w]) => <button type="button" key={k} aria-pressed={show === k} onClick={() => setShow(k)}>{w}</button>)}</div>
      </Range>
      <ErrorBox error={error} retry={reload} />
      {!data ? <Loading /> : <>
        <div className="fstats"><Stat label={L('Rent', 'வாடகை')} value={inr(data.totals.rentPaise)} /><Stat label={L('Paid', 'செலுத்தியது')} value={inr(data.totals.paidPaise)} tone="pos" /><Stat label={L('Due', 'நிலுவை')} value={inr(data.totals.duePaise)} tone={data.totals.duePaise ? 'neg' : undefined} />
          <Stat label={L('Retail cash left today', 'இன்றைய சில்லறை ரொக்கம் மீதம்')} value={inr(data.retailCash.availablePaise)} hint={`${L('received', 'பெற்றது')} ${inr(data.retailCash.receivedPaise)} · ${L('used for rent', 'வாடகைக்கு')} ${inr(data.retailCash.usedPaise)}`} tone="pos" /></div>
        <div className="panel"><DataTable rows={rows} empty={show === 'due' ? L('No rent is due.', 'நிலுவை வாடகை இல்லை.') : L('No loads here.', 'இங்கு சரக்கு இல்லை.')} columns={[
          { key: 'date', label: L('Date', 'தேதி'), type: 'date' },
          { key: 'no', label: L('Load invoice', 'சரக்கு பில்'), render: r => <Link to={'/veg/load-invoices/' + r.id}>{r.no}{r.loadNo ? ` · ${r.loadNo}` : ''}</Link> },
          { key: 'vehicle', label: L('Vehicle', 'வாகனம்'), render: r => r.vehicle || '–' }, { key: 'boxes', label: L('Boxes', 'பெட்டிகள்'), type: 'num' },
          { key: 'rentPaise', label: L('Rent', 'வாடகை'), type: 'money', render: r => (r.rentPaise ? <>{inr(r.rentPaise)}{r.group && <small className="sub" title={r.group.nos.join(' + ')}> · {r.group.nos.length} {L('loads', 'சரக்குகள்')}</small>}</> : r.group && r.group.rentOn ? <span className="sub">{L('with', 'உடன்')} {r.group.rentOn}</span> : <span className="sub">{L('not set', 'இல்லை')}</span>) },
          { key: 'paidPaise', label: L('Paid', 'செலுத்தியது'), type: 'money', render: r => (r.paidPaise ? <span className="pos">{inr(r.paidPaise)}</span> : '–') },
          { key: 'duePaise', label: L('Due', 'நிலுவை'), type: 'money', render: r => (r.duePaise ? <b className="neg">{inr(r.duePaise)}</b> : r.group && r.group.rentOn ? '–' : r.rentPaise ? <span className="pos">{L('Paid', 'செலுத்தியது')}</span> : '–') },
          { key: 'act', label: '', nosort: true, render: r => (may ? <span className="facts"><button className="btn sm pri" onClick={() => setRent(r.group ? { ...r, rentPaise: r.group.rentPaise, paidPaise: r.group.paidPaise } : r)}>{r.rentPaise || (r.group && r.group.rentPaise) ? L('Change rent', 'மாற்று') : L('Set rent', 'வாடகை பதி')}</button></span> : null) }]} /></div>
      </>}
    </>
  );
}

// Money → Expenses → Pay vehicle rent: each vehicle with the rent due on all its loads added together; choose one to pay it in one payment by cash (from the day's retail cash sales), UPI, bank or other.
// The payment is shared over the vehicle's loads, oldest first.
export function PayRentSheet({ ctx, onDone }) {
  const { L } = ctx, t = ctx.data.today, from = new Date(Date.parse(t + 'T00:00:00Z') - 365 * 864e5).toISOString().slice(0, 10);
  const { data, error } = useLoad(() => api(`/veg/vehicle-rent?from=${from}&to=${t}&date=${t}`), []);
  const rows = data ? (data.vehicles || []).filter(v => v.duePaise > 0) : [];
  const pick = v => ctx.openSheet(<RentSheet ctx={ctx} vehicle={v.vehicle} x={{ loads: v.loads }} rent={{ rentPaise: v.rentPaise, paidPaise: v.paidPaise, duePaise: v.duePaise, retailCash: data.retailCash }} onDone={onDone} />);
  return (
    <div className="fsheet">
      <h2>{L('Pay vehicle rent', 'வாகன வாடகை செலுத்து')}</h2>
      <ErrorBox error={error} />
      {!data ? <Loading /> : !rows.length ? <p className="sub">{L('No rent is due. Set the rent of a load on the Vehicle rent page first.', 'நிலுவை வாடகை இல்லை. முதலில் வாகன வாடகை பக்கத்தில் வாடகையை பதியவும்.')}</p>
        : <>
          <p className="sub">{L('The rent of the same vehicle is added together. Choose the vehicle to pay. Retail cash left today', 'ஒரே வாகனத்தின் வாடகை சேர்த்து காட்டப்படும். வாகனத்தை தேர்வு செய்க. இன்றைய சில்லறை ரொக்கம் மீதம்')} <b>{inr(data.retailCash.availablePaise)}</b></p>
          {rows.map(v => <button key={v.vehicle} type="button" className="btn" style={{ display: 'flex', width: '100%', justifyContent: 'space-between', margin: '4px 0' }} onClick={() => pick(v)}>
            <span>{v.vehicle} · {v.loads} {L('loads', 'சரக்குகள்')}</span><b>{L('due', 'நிலுவை')} {inr(v.duePaise)}</b></button>)}</>}
      <div className="acts"><button type="button" className="btn" onClick={ctx.closeSheet}>{L('Close', 'மூடு')}</button></div>
    </div>
  );
}
