import React, { useEffect, useState } from 'react';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText, phoneText, localToday } from '../chit/chitBook.js';
import { memberCollectPath } from '../chit/memberPay.js';
import { dayRows, dayTable, dayBadDebt, badName, shiftDay } from '../chit/dayReport.js';
import { groupIdByName } from '../chit/chitHome.js';
import { groupDuesLink } from '../chit/groupDues.js';

// Whole rupees without the .00, so the amounts fit a phone screen (the printed sheet keeps them).
const short = p => (p % 100 ? paiseINR(p) : paiseINR(p).replace(/\.00$/, ''));

// Day report: the day's collection sheet to submit: No., name, cash, account, total, with Print / PDF / Excel. Optionally the members of running groups who paid
// nothing that day, with 0. The day is kept in the address (?d=).
export default function ChitDay({ date, onDate, groups, L = (en) => en }) {
  const day = date || localToday(), idOf = groupIdByName(groups);
  const [r, setR] = useState(null), [error, setError] = useState(''), [withZero, setWithZero] = useState(() => { try { return localStorage.getItem('nf-day-zero') === '1'; } catch (e) { return false; } });
  useEffect(() => { setR(null); setError(''); api(`/chit/day?date=${day}&all=1`).then(setR).catch(e => setError(e.message)); }, [day]);
  const zero = v => { setWithZero(v); try { localStorage.setItem('nf-day-zero', v ? '1' : '0'); } catch (e) { /* private mode */ } };
  const T = r && r.totals, ded = (T && T.deductionPaise) || 0, grand = T ? (T.collectedPaise == null ? T.totalPaise : T.collectedPaise) : 0, rows = r ? dayRows(r, withZero) : [], bad = r ? dayBadDebt(r) : null, B = bad ? bad.totals : { cashPaise: 0, accountPaise: 0, totalPaise: 0 };   // the day's totals count the bad debt collected
  return (
    <div className="panel">
      {r && <div className="toolbar-end"><ExportBar make={() => dayTable(r, withZero)} L={L} /></div>}
      <div className="row daybar">
        <button type="button" className="btn sm" onClick={() => onDate(shiftDay(day, -1))}>{L('← Previous day', '← முந்தைய நாள்')}</button>
        <input type="date" aria-label={L('Day', 'நாள்')} value={day} max={localToday()} onChange={e => e.target.value && onDate(e.target.value)} style={{ maxWidth: 170 }} />
        <button type="button" className="btn sm" disabled={day >= localToday()} onClick={() => onDate(shiftDay(day, 1))}>{L('Next day →', 'அடுத்த நாள் →')}</button>
        {day !== localToday() && <button type="button" className="btn sm" onClick={() => onDate(localToday())}>{L('Today', 'இன்று')}</button>}
        <span className="row" style={{ gap: 6 }}><input id="day-zero" type="checkbox" checked={withZero} onChange={e => zero(e.target.checked)} /><label htmlFor="day-zero" style={{ margin: 0, textTransform: 'none' }}>{L('Also list members who paid nothing (0)', 'எதுவும் செலுத்தாத உறுப்பினர்களையும் காட்டு (0)')}</label></span>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {!r && !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {r && <>
        <Tiles>
          <Tile label={L('Cash', 'ரொக்கம்')} value={paiseINR(T.cashPaise + B.cashPaise)} /><Tile label={L('Account (UPI / bank)', 'கணக்கு (UPI / வங்கி)')} value={paiseINR(T.accountPaise + B.accountPaise)} />
          {T.unknownPaise > 0 && <Tile label={L('Mode not recorded (not counted as cash)', 'முறை பதிவாகவில்லை (ரொக்கத்தில் சேரவில்லை)')} value={paiseINR(T.unknownPaise)} />}
          {ded > 0 && <Tile label={L('Deducted from payouts', 'பணப்பட்டுவாடாவில் பிடித்தம்')} value={paiseINR(ded)} />}
          <Tile label={L('Total', 'மொத்தம்')} value={paiseINR(grand + B.totalPaise)} className="pos" /><Tile label={L('Members paid', 'செலுத்திய உறுப்பினர்கள்')} value={T.members} />
          {T.lateFeePaise > 0 && <Tile label={L('of which late fees', 'இதில் தாமதக் கட்டணம்')} value={paiseINR(T.lateFeePaise)} />}
          {bad && <Tile label={L('of which bad debt', 'இதில் வராக்கடன்')} value={paiseINR(B.totalPaise)} />}
        </Tiles>
        <p className="note">{dateText(r.date)} · {L('money received that day, in the order it was collected.', 'அன்று பெற்ற பணம், வசூலித்த வரிசையில்.')} UPI {paiseINR(T.upiPaise)} · {L('bank', 'வங்கி')} {paiseINR(T.bankPaise)}.</p>
        {!rows.length ? <p className="note">{L(`Nothing was collected on ${dateText(r.date)}.`, `${dateText(r.date)} அன்று எதுவும் வசூலாகவில்லை.`)}</p> : <div className="scroll"><table>
          <thead><tr><th>{L('No.', 'எண்')}</th><th className="l">{L('Name', 'பெயர்')}</th><th>{L('Cash · Account', 'ரொக்கம் · கணக்கு')}</th></tr></thead>
          <tbody>{rows.map((x, i) => <tr key={x.memberId} style={x.zero ? { opacity: 0.7 } : undefined}>
            <td>{i + 1}</td>
            <td className="l" style={{ whiteSpace: 'normal' }}><Link to={memberCollectPath(x.memberId)}><b>{x.name}</b></Link> <span className="sub">· {phoneText(x.phone)}</span>
              <div className="sub">{x.groups.map((n, i) => <React.Fragment key={n}>{i > 0 && ', '}{idOf.get(n) ? <Link to={groupDuesLink(idOf.get(n))}>{n}</Link> : n}</React.Fragment>)}{x.receipts.length ? ` · ${x.receipts.join(', ')}` : ''}{x.heldPaise ? L(` · ${paiseINR(x.heldPaise)} kept with the member`, ` · ${paiseINR(x.heldPaise)} உறுப்பினரிடம் வைக்கப்பட்டது`) : ''}{x.lateFeePaise > 0 ? L(` · includes late fee ${short(x.lateFeePaise)}`, ` · தாமதக் கட்டணம் ${short(x.lateFeePaise)} சேர்த்து`) : ''}</div></td>
            <td style={{ whiteSpace: 'nowrap' }}>{x.zero ? <span className="sub">0</span> : <>
              {x.cashPaise > 0 && <div><span className="sub">{L('Cash', 'ரொக்கம்')} </span>{short(x.cashPaise)}</div>}
              {x.accountPaise > 0 && <div><span className="sub">{L('Account', 'கணக்கு')} </span>{short(x.accountPaise)}</div>}
              {x.unknownPaise > 0 && <div><span className="sub">{L('Mode not recorded', 'முறை பதிவாகவில்லை')} </span>{short(x.unknownPaise)}</div>}
              {x.deductionPaise > 0 && <div><span className="sub">{L('Deducted from payout', 'பணப்பட்டுவாடாவில் பிடித்தம்')} </span>{short(x.deductionPaise)}</div>}
              {(x.unknownPaise > 0 ? 1 : 0) + (x.cashPaise > 0 ? 1 : 0) + (x.accountPaise > 0 ? 1 : 0) + (x.deductionPaise > 0 ? 1 : 0) > 1 && <div><b>{short(x.collectedPaise == null ? x.totalPaise : x.collectedPaise)}</b></div>}</>}</td></tr>)}</tbody>
          <tfoot><tr><th /><th className="l">{bad ? L('Members total', 'உறுப்பினர்கள் மொத்தம்') : L('Total', 'மொத்தம்')}</th><th style={{ whiteSpace: 'nowrap' }}><div><span className="sub">{L('Cash', 'ரொக்கம்')} </span>{short(T.cashPaise)}</div><div><span className="sub">{L('Account', 'கணக்கு')} </span>{short(T.accountPaise)}</div>{T.unknownPaise > 0 && <div><span className="sub">{L('Mode not recorded', 'முறை பதிவாகவில்லை')} </span>{short(T.unknownPaise)}</div>}{ded > 0 && <div><span className="sub">{L('Deducted from payout', 'பணப்பட்டுவாடாவில் பிடித்தம்')} </span>{short(ded)}</div>}<div>{short(grand)}</div></th></tr></tfoot>
        </table></div>}
        {ded > 0 && <div className="box" style={{ marginTop: 12 }}>
          <h3>{L('Deducted from payouts (kept back for their shortage)', 'பணப்பட்டுவாடாவில் பிடித்தம் (பாக்கிக்காக)')}</h3>
          <div className="scroll"><table>
            <thead><tr><th>{L('No.', 'எண்')}</th><th className="l">{L('Name', 'பெயர்')}</th><th>{L('Deducted', 'பிடித்தம்')}</th></tr></thead>
            <tbody>{r.rows.filter(x => x.deductionPaise > 0).map((x, i) => <tr key={x.memberId}><td>{i + 1}</td>
              <td className="l" style={{ whiteSpace: 'normal' }}><Link to={memberCollectPath(x.memberId)}><b>{x.name}</b></Link> <span className="sub">· {phoneText(x.phone)}</span>
                <div className="sub">{x.groups.join(', ')}</div></td>
              <td style={{ whiteSpace: 'nowrap' }}>{short(x.deductionPaise)}</td></tr>)}</tbody>
            <tfoot><tr><th /><th className="l">{L('Total', 'மொத்தம்')}</th><th style={{ whiteSpace: 'nowrap' }}>{short(ded)}</th></tr></tfoot>
          </table></div>
        </div>}
        {bad && <div className="box" style={{ marginTop: 12 }}>
          <h3>{L('Bad debt collected (completed chits)', 'வராக்கடன் வசூல் (முடிந்த சீட்டுகள்)')}</h3>
          <div className="scroll"><table>
            <thead><tr><th>{L('No.', 'எண்')}</th><th className="l">{L('Name', 'பெயர்')}</th><th>{L('Cash · Account', 'ரொக்கம் · கணக்கு')}</th></tr></thead>
            <tbody>{bad.rows.map((x, i) => <tr key={x.debtId}><td>{i + 1}</td>
              <td className="l" style={{ whiteSpace: 'normal' }}><b>{badName(x)}</b>{x.previousChit && <div className="sub">{x.previousChit}{x.receipts.length ? ` · ${x.receipts.join(', ')}` : ''}</div>}</td>
              <td style={{ whiteSpace: 'nowrap' }}>{x.cashPaise > 0 && <div><span className="sub">{L('Cash', 'ரொக்கம்')} </span>{short(x.cashPaise)}</div>}
                {x.accountPaise > 0 && <div><span className="sub">{L('Account', 'கணக்கு')} </span>{short(x.accountPaise)}</div>}
                {x.cashPaise > 0 && x.accountPaise > 0 && <div><b>{short(x.totalPaise)}</b></div>}</td></tr>)}</tbody>
            <tfoot><tr><th /><th className="l">{L('Total', 'மொத்தம்')}</th><th style={{ whiteSpace: 'nowrap' }}>{short(bad.totals.totalPaise)}</th></tr></tfoot>
          </table></div>
          <table style={{ marginTop: 8 }}><tfoot><tr><th /><th className="l">{L('Total (members + bad debt)', 'மொத்தம் (உறுப்பினர்கள் + வராக்கடன்)')}</th><th style={{ whiteSpace: 'nowrap' }}>
            <div><span className="sub">{L('Cash', 'ரொக்கம்')} </span>{short(T.cashPaise + B.cashPaise)}</div><div><span className="sub">{L('Account', 'கணக்கு')} </span>{short(T.accountPaise + B.accountPaise)}</div>{ded > 0 && <div><span className="sub">{L('Deducted from payout', 'பணப்பட்டுவாடாவில் பிடித்தம்')} </span>{short(ded)}</div>}<div>{short(grand + B.totalPaise)}</div></th></tr></tfoot></table>
        </div>}
      </>}
    </div>
  );
}
