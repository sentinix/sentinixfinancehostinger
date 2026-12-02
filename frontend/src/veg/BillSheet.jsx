import React from 'react';
import { kg, billPrintLines } from './veg.js';
import kkLogo from '../assets/patti-logo-right.jpg';   // the KK logo at the top right, as on the Farmer Patti (Lord Murugan from Settings at the top left)

// A vegetable-wise less (Receive invoice-wise, ₹ per kg) shows on its vegetable's line (₹ per kg and what it came to), is in the LESS AMOUNT and comes off the Net Balance.
// The printed bill, laid out like the shop's paper bill: the heading (logo, blessing, Tamil name, lines, stall number, address, mobile, proprietor), the buyer, bill no. and
// date (the buyer by name only, without their shop / serial number), the table (vegetable, kgs, rate, amount) filled to a fixed height, then less amount, value, old balance, cash received and net balance.
const money = x => ((x || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MIN_ROWS = 14;

// right: a second picture at the top right (the Farmer Patti's KK logo); the heading keeps its height, its words a little smaller.
// swap: the KK shop logo on the left and the logo from Settings (Lord Murugan) on the right (the invoice).
export function BillHeading({ shop = {}, L, right = '', swap = false }) {
  const leftPic = swap && right ? right : shop.logo, rightPic = swap && right ? shop.logo : right;
  return (
    <div className={'vb-head' + (rightPic ? ' vb-two' : '')}>
      {leftPic ? <img className="vb-logo" src={leftPic} alt="" /> : <div className="vb-logo" />}
      <div className="vb-name">
        {shop.blessing && <div className="vb-bless">{shop.blessing}</div>}
        <div className="vb-title">{shop.nameTa || shop.name}</div>
        {shop.nameTa && shop.name && <div className="vb-sub">{shop.name}</div>}
        {shop.taglineTa && <div className="vb-line">{shop.taglineTa}</div>}
        {shop.tagline && <div className="vb-tag">{shop.tagline}</div>}
        {(shop.shopNo || shop.address) && <div className="vb-line">{shop.shopNo ? `${L('Shop No.', 'கடை எண்')} ${shop.shopNo}` : ''}{shop.shopNo && shop.address ? ', ' : ''}{shop.address}</div>}
        {shop.phone && <div className="vb-line">{L('Mobile No.', 'கைபேசி')}:- {shop.phone}</div>}
        {shop.proprietor && <div className="vb-prop"><span>{L('Proprietor', 'உரிமையாளர்')}:-</span> <b>{shop.proprietor}</b></div>}
      </div>
      {rightPic && <img className="vb-logo vb-logo-r" src={rightPic} alt="" />}
    </div>
  );
}

export default function BillSheet({ i, L }) {
  const c = i.customer || {}, rows = billPrintLines(i.lines), fill = Math.max(0, MIN_ROWS - rows.length);
  // A line sold by the box (Retail bill from a load) shows its boxes and the rate per box; only kg lines add to the total kg.
  const totalMilli = rows.reduce((s, l) => s + (l.byBox ? 0 : l.qtyMilli), 0), totalBoxes = rows.reduce((s, l) => s + (l.byBox && l.unit !== 'bag' ? Math.round(l.qtyMilli / 1000) : 0), 0), totalBags = rows.reduce((s, l) => s + (l.byBox && l.unit === 'bag' ? Math.round(l.qtyMilli / 1000) : 0), 0), counted = totalBoxes + totalBags > 0, value = i.totalPaise + (i.discountPaise || 0), less = (i.discountPaise || 0) + (i.lineLessPaise || 0), cash = i.billCashPaise != null ? i.billCashPaise : i.paidPaise || 0, old = i.oldBalancePaise || 0;   // billCashPaise: a Credit bill's day collection too
  const settled = c.shopNo === 'CASH' || !i.customer;   // a CASH BILL / retail sale (paid at the counter by cash, GPay…): no old balance and no balance left to show
  const ded = i.billDeductionPaise || 0, net = i.status === 'posted' ? old + i.totalPaise - cash - ded - (i.returnsPaise || 0) - (i.lineLessPaise || 0) : 0, d = String(i.date || '').split('-').reverse().join('/');
  return (
    <div className="vbill">
      <BillHeading shop={i.shop} L={L} right={kkLogo} />   {/* Lord Murugan (Settings) left, KK right, as on the Farmer Patti */}
      <div className="vb-meta"><div className="vb-buyer">{c.shopNo === 'CASH' ? L('RETAIL SALE', 'சில்லறை விற்பனை') : c.name || L('RETAIL SALE', 'சில்லறை விற்பனை')}</div>
        <div className="vb-no"><div><span>{L('Bill No', 'பில் எண்')}</span><b>{i.invoiceNo}</b></div><div><span>{L('Date', 'தேதி')}</span><b>{d}</b></div></div></div>
      <table className="vb-table"><thead><tr><th>{L('Vegetables', 'காய்கறிகள்')}</th><th className="r">{counted ? L('Qty', 'அளவு') : L('Kgs.', 'கிலோ')}</th><th className="r">{L('Rate', 'விலை')}</th><th className="r">{L('Amount', 'தொகை')}</th></tr></thead>
        <tbody>{rows.map(l => <tr key={l.lineId}><td><b>{l.itemName}</b>{l.localName ? <span className="vb-ta"> · {l.localName}</span> : null}{l.grade === 'Mudakku' ? <span className="vb-ta"> · {L('Mudakku', 'முடக்கு')}</span> : null}{l.paidBy ? <b className="vb-ta"> · {l.paidMode === 'cash' ? L('PAID CASH', 'ரொக்கம் செலுத்தியது') : L('PAID', 'செலுத்தியது')}</b> : null}{l.lessPaise > 0 ? <b className="vb-ta vb-lessl"> · {L('Less', 'கழிவு')} {money(l.lessPerKgPaise)}/kg = {money(l.lessPaise)}</b> : null}</td><td className="r">{l.byBox ? `${Math.round(l.qtyMilli / 1000)} ${l.unit === 'bag' ? L('bag', 'பை') : L('box', 'பெட்டி')}` : kg(l.qtyMilli).replace(/\s*kg$/, '')}</td><td className="r">{money(l.ratePaise)}{l.byBox ? <small>/{l.unit === 'bag' ? L('bag', 'பை') : L('box', 'பெட்டி')}</small> : null}</td><td className="r">{money(l.netPaise)}</td></tr>)}
          {Array.from({ length: fill }, (_, k) => <tr key={'f' + k} className="vb-blank"><td /><td /><td /><td /></tr>)}</tbody></table>
      <div className="vb-foot">
        <div className="vb-less"><span>{L('LESS AMOUNT', 'தள்ளுபடி')}</span><b>{money(less)}</b>
          <span className="vb-tot">{[...(totalMilli || !counted ? [<>{L('Total kg', 'மொத்த கிலோ')}: <b>{kg(totalMilli)}</b></>] : []), ...(totalBoxes ? [<>{L('Boxes', 'பெட்டி')}: <b>{totalBoxes}</b></>] : []), ...(totalBags ? [<>{L('Bags', 'பைகள்')}: <b>{totalBags}</b></>] : [])].map((x, k) => <span key={k}>{k ? ' · ' : ''}{x}</span>)}</span></div>
        <div className="vb-sums">
          <div className="vb-row"><span><b>{counted && !totalMilli ? [totalBoxes ? `${totalBoxes} ${L('box', 'பெட்டி')}` : '', totalBags ? `${totalBags} ${L('bag', 'பை')}` : ''].filter(Boolean).join(' · ') : kg(totalMilli).replace(/\s*kg$/, '')}</b></span><span>{L('Value', 'மதிப்பு')}</span><b>{money(value)}</b></div>
          {!settled && <div className="vb-row"><span /><span>{L('Old Balance', 'பழைய பாக்கி')}</span><span>{money(old)}</span></div>}
          <div className="vb-row"><span /><span>{L('Cash Received', 'பெற்ற தொகை')}</span><span>{money(cash)}</span></div>
          {ded > 0 && <div className="vb-row"><span /><span>{L('Deduction', 'கழிவு')}</span><span>{money(ded)}</span></div>}
          {/* Goods the customer brought back on this bill: taken off it (a credit note each), so the bill and the balance show the goods reduced. */}
          {i.status === 'posted' && (i.returnsPaise || 0) > 0 && <div className="vb-row vb-ret"><span /><span>{L('Less: goods returned', 'திரும்பிய பொருள் கழிவு')}{(i.returns || []).filter(r => r.status === 'posted').length ? <small> ({(i.returns || []).filter(r => r.status === 'posted').map(r => r.no).join(', ')})</small> : null}</span><span>− {money(i.returnsPaise)}</span></div>}
          {i.status === 'posted' && (i.returnsPaise || 0) > 0 && settled && <div className="vb-row vb-net"><span /><span>{L('Net bill', 'நிகர பில்')}</span><b>{money(i.totalPaise - i.returnsPaise)}</b></div>}
          {!settled && <div className="vb-row vb-net"><span /><span>{L('Net Balance', 'நிகர பாக்கி')}</span><b>{money(net)}</b></div>}
          <div className="vb-row vb-traysno"><span /><span>{L('Trays issued', 'கொடுத்த தட்டுகள்')}</span><b>{i.trays > 0 ? i.trays : i.arrivalTrays || 0}</b></div>
          {(i.traysReturned || i.arrivalTraysReturned) > 0 && <div className="vb-row vb-traysno"><span /><span>{L('Trays returned', 'திரும்பிய தட்டுகள்')}</span><b>{i.traysReturned || i.arrivalTraysReturned}</b></div>}
          {i.trayBalance > 0 && <div className="vb-row vb-trays"><span /><span>{L('Trays pending', 'நிலுவை தட்டுகள்')}</span><b>{i.trayBalance}</b></div>}
        </div>
      </div>
      {i.footer && <p className="vb-note">{i.footer}</p>}
    </div>
  );
}
