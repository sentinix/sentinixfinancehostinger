import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText } from '../chit/chitBook.js';

// How late, in the report's own steps. [key, from, to]
const BANDS = [['all', 1, Infinity], ['d10', 1, 10], ['d20', 11, 20], ['d30', 21, 30], ['over', 31, Infinity]];
const bandText = (L, k) => ({ all: L('All', 'அனைத்தும்'), d10: L('1 to 10 days', '1 – 10 நாள்'), d20: L('11 to 20 days', '11 – 20 நாள்'), d30: L('21 to 30 days', '21 – 30 நாள்'), over: L('Over 30 days', '30 நாளுக்கு மேல்') }[k]);
const inBand = (r, k) => { const [, a, b] = BANDS.find(x => x[0] === k); return r.days >= a && r.days <= b; };
const percent = (r, days) => (r.rateBp * days / 3000).toFixed(1) + '%';
const sum = (rows, f) => rows.reduce((t, x) => t + f(x), 0);

// For Print / PDF / Excel. The title says it is internal, so a printed copy cannot pass for a bill.
function interestTable(r, rows, band) {
  return { title: 'INTERNAL ONLY, NOT COLLECTED · Interest reference 1.5%', subtitle: `As of ${dateText(r.today)}${band === 'all' ? '' : ' · ' + bandText(en => en, band) + ' late'} · never charged to members`,
    columns: [{ label: 'Member' }, { label: 'Group' }, { label: 'Month', num: true }, { label: 'Late from' }, { label: 'Days late', num: true }, { label: 'Unpaid', money: true }, { label: 'Interest till today', money: true }, ...r.markDays.map(d => ({ label: `${d} days (${percent(r, d)})`, money: true }))],
    rows: rows.map(x => [x.name, `${x.groupName} · ${x.number}`, x.month, dateText(x.from), x.days, x.unpaidPaise, x.interestPaise, ...x.marks]),
    foot: ['Total', '', '', '', '', sum(rows, x => x.unpaidPaise), sum(rows, x => x.interestPaise), ...r.markDays.map((_, i) => sum(rows, x => x.marks[i]))] };
}

// Reports & Cash Tally → Audit & Internal: what the delay of each unpaid instalment would come to at 1.5% a month (GET /chit/interest-ref, the Chit permission). To look at only:
// there is nothing to collect, send or save here, and no other screen reads these figures.
export default function ChitInterestRef({ L }) {
  const [r, setR] = useState(null), [error, setError] = useState(''), [q, setQ] = useState(''), [band, setBand] = useState('all');
  useEffect(() => { let live = true; api('/chit/interest-ref').then(x => live && setR(x), e => live && setError(e.message)); return () => { live = false; }; }, []);
  const words = q.trim().toLowerCase(), found = r ? r.rows.filter(x => !words || [x.name, x.phone, x.groupName, x.number].some(v => String(v || '').toLowerCase().includes(words))) : [], rows = found.filter(x => inBand(x, band));
  return (
    <div className="panel">
      <div className="ir-top"><h2>{L('Internal late interest reference', 'உள் தாமத வட்டி குறிப்பு')}</h2><span className="ir-badge">{L('INTERNAL ONLY — NOT COLLECTED', 'உள் பயன்பாடு மட்டும் — வசூலிக்கப்படாது')}</span></div>
      <p className="note">{L('What each delay costs at 1.5% a month (30 days), on the amount still unpaid today. Never charged: it is in no balance, passbook, receipt or WhatsApp message, and it is not the late fee of a group. Days count from the auction date; for daily and weekly members, from the end of that collection month. Grace days are not taken off.', 'இன்று செலுத்தாமல் உள்ள தொகைக்கு மாதம் (30 நாள்) 1.5% வீதம் தாமதத்தின் செலவு. வசூலிக்கப்படாது: நிலுவை, பாஸ்புக், ரசீது, WhatsApp எதிலும் சேராது; குழுவின் தாமதக் கட்டணமும் அல்ல. நாட்கள் ஏல தேதியிலிருந்து; தினசரி, வாராந்திர உறுப்பினர்களுக்கு அந்த வசூல் மாத முடிவிலிருந்து. கூடுதல் நாட்கள் கழிக்கப்படவில்லை.')}</p>
      {error && <div className="alert" role="alert">{error}</div>}
      {!r && !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {r && <>
        <Tiles>
          <Tile label={L('Late and unpaid', 'தாமதமான நிலுவை')} value={paiseINR(sum(rows, x => x.unpaidPaise))} />
          <Tile label={L('Interest till today (reference)', 'இன்று வரை வட்டி (குறிப்பு)')} value={paiseINR(sum(rows, x => x.interestPaise))} />
          <Tile label={L('Members late', 'தாமதமான உறுப்பினர்கள்')} value={new Set(rows.map(x => x.memberId)).size} />
          <Tile label={L('Instalments late', 'தாமதமான தவணைகள்')} value={rows.length} />
        </Tiles>
        {r.notLatePaise > 0 && <p className="sub">{L(`${paiseINR(r.notLatePaise)} more is unpaid but not late yet, so it is not here. Dues & shortage counts it.`, `மேலும் ${paiseINR(r.notLatePaise)} செலுத்தவில்லை, ஆனால் இன்னும் தாமதம் இல்லை; இங்கு சேரவில்லை. நிலுவை பக்கம் இதைக் கணக்கிடும்.`)}</p>}
        <div className="ir-find">
          <input type="search" aria-label={L('Search member or group', 'உறுப்பினர் அல்லது குழு தேடு')} placeholder={L('Search member or group', 'உறுப்பினர் / குழு தேடு')} value={q} onChange={e => setQ(e.target.value)} />
          <div className="gw-chips" role="group" aria-label={L('Days late', 'தாமத நாட்கள்')}>{BANDS.map(([k]) => <button key={k} type="button" className="btn sm quiet" aria-pressed={band === k} onClick={() => setBand(k)}>{bandText(L, k)} ({found.filter(x => inBand(x, k)).length})</button>)}</div>
          {rows.length > 0 && <ExportBar L={L} make={() => interestTable(r, rows, band)} />}
        </div>
        {!rows.length ? <p className="note">{L('No late instalment here.', 'இங்கு தாமதமான தவணை இல்லை.')}</p> : <div className="scroll"><table className="ir-table">
          <thead><tr><th className="l">{L('Member and month', 'உறுப்பினர் & மாதம்')}</th><th>{L('Late from', 'தாமதம் தொடக்கம்')}</th><th>{L('Days late', 'தாமத நாட்கள்')}</th><th>{L('Unpaid', 'நிலுவை')}</th><th>{L('Interest till today', 'இன்று வரை வட்டி')}</th>
            {r.markDays.map(d => <th key={d}>{L(`${d} days`, `${d} நாள்`)}<div>{percent(r, d)}</div></th>)}</tr></thead>
          <tbody>{rows.map(x => <tr key={x.groupId + x.memberId + x.month}><td className="l"><b>{x.name}</b><div className="sub">{x.groupName} · {x.number} · {L(`month ${x.month}`, `மாதம் ${x.month}`)}</div></td><td>{dateText(x.from)}</td><td>{x.days}</td><td>{paiseINR(x.unpaidPaise)}</td><td><b>{paiseINR(x.interestPaise)}</b></td>
            {x.marks.map((m, i) => <td key={i}>{paiseINR(m)}</td>)}</tr>)}</tbody>
          <tfoot><tr><th className="l">{L('TOTAL', 'மொத்தம்')}</th><th /><th /><th>{paiseINR(sum(rows, x => x.unpaidPaise))}</th><th>{paiseINR(sum(rows, x => x.interestPaise))}</th>{r.markDays.map((d, i) => <th key={d}>{paiseINR(sum(rows, x => x.marks[i]))}</th>)}</tr></tfoot>
        </table></div>}
      </>}
    </div>
  );
}
