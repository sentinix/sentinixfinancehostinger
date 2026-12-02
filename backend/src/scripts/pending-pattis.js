// Pending farmer's Pattis and the arrivals they pay for (read only: nothing is changed). The same list as Vegetables → Patti → Pending Pattis.
//   npm run pending-pattis                         every confirmed Patti not fully paid (Pending or Partly paid)
//   npm run pending-pattis -- --vendor GKS          only that farmer (name, any part of it)
//   npm run pending-pattis -- --csv out.csv         also write one row per arrival line to a CSV file
// An arrival dated AFTER its Patti is marked "LATER THAN PATTI".
'use strict';
const fs = require('fs');
const path = require('path');
const { connectDB, disconnectDB } = require('../config/db');
const { withoutTenant } = require('../services/tenancy');
const { pendingPattis } = require('../services/vegPendingPattis');

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] || '' : ''; };
const rs = p => '₹' + (Math.round(p || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const kg = m => (Math.round(m || 0) / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 }) + ' kg';
const dmy = d => (d ? d.split('-').reverse().join('-') : '');
const csvCell = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
const LINK = { whole: 'paid whole on Patti', sale: 'its sale (bill) paid in Patti' };

async function report() {
  const list = await pendingPattis({ vendorText: arg('--vendor').trim() }), csvFile = arg('--csv'), rows = [];
  if (!list.length) { console.log('No pending Pattis.'); return; }
  for (const p of list) {
    console.log('\n' + '='.repeat(100));
    console.log(`${p.pattiNo}   Patti date ${dmy(p.date)}   ${p.vendor || p.vendorId}${p.place ? ' (' + p.place + ')' : ''}   [${p.payStatus === 'partial' ? 'Partly paid' : 'Pending'}]`);
    console.log(`   Net ${rs(p.netPayablePaise)}   advance ${rs(p.advancePaise)}   paid ${rs(p.paidPaise)}   BALANCE ${rs(p.balancePaise)}` + (p.saleDate ? `   (sales of ${dmy(p.saleDate)})` : ''));
    if (!p.arrivals.length) console.log('   (no arrival: made from Sales entry / Retail bill lines or load leftover)');
    for (const l of p.arrivals) {
      console.log(`   ${l.arrivalNo.padEnd(9)} ${dmy(l.arrivalDate)}  ${l.itemName.padEnd(14)} ${kg(l.qtyMilli).padStart(10)} @ ${rs(l.ratePaise).padEnd(7)}`
        + ` buyer ${l.buyer || '-'}  bill ${l.invoiceNo || '-'}  (${LINK[l.link]})${l.laterThanPatti ? '   <-- LATER THAN PATTI' : ''}`);
      rows.push({ patti: p.pattiNo, pattiDate: dmy(p.date), farmer: p.vendor, status: p.payStatus, balance: (p.balancePaise / 100).toFixed(2), arrival: l.arrivalNo, arrivalDate: dmy(l.arrivalDate),
        vegetable: l.itemName, kg: (l.qtyMilli / 1000).toFixed(3), price: (l.ratePaise / 100).toFixed(2), buyer: l.buyer, bill: l.invoiceNo, link: LINK[l.link], laterThanPatti: l.laterThanPatti ? 'yes' : '' });
    }
  }
  console.log('\n' + '='.repeat(100));
  console.log(`${list.length} pending Patti(s), balance to pay ${rs(list.reduce((s, p) => s + p.balancePaise, 0))}`);
  if (csvFile && rows.length) {
    const file = path.resolve(csvFile), head = Object.keys(rows[0]);
    fs.writeFileSync(file, [head.join(','), ...rows.map(r => head.map(k => csvCell(r[k])).join(','))].join('\n') + '\n');
    console.log(`CSV written: ${file}`);
  }
}

(async () => { await connectDB(); await withoutTenant(report); })()
  .catch(e => { console.error('Failed: ' + e.message); process.exitCode = 1; })
  .finally(() => disconnectDB());
