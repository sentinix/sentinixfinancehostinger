import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import GroupPicker from '../chit/GroupPicker.jsx';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText, localToday } from '../chit/chitBook.js';
import { currentMonth, ordinal, sheetDate, sheetRows } from '../chit/monthSheet.js';
import { printSheet, pdfSheet, excelSheet } from '../chit/monthSheetExport.js';

// Whole rupees without the .00, so a wide sheet stays readable (Excel keeps the exact amounts).
const amt = p => (p == null ? '' : p % 100 ? paiseINR(p) : paiseINR(p).replace(/\.00$/, ''));

// Month sheet: one group's month the way it is kept on paper. A row for every day from this month's auction to the day before the next auction, a column for every
// member (numbered in the order they joined; winners show the month they won), the day totals, and at the foot each member's total, the amount due and the balance.
export default function ChitSheet({ L = en => en, groups, groupId, month, onPick }) {
  const group = groups.find(g => g.id === groupId), m = group ? (month >= 1 && month <= group.months ? month : currentMonth(group, localToday())) : 0;
  const [s, setS] = useState(null), [error, setError] = useState('');
  useEffect(() => {
    setS(null); setError('');
    if (!group) return undefined;
    let live = true;
    api(`/chit/groups/${group.id}/sheet/${m}`).then(r => live && setS(r), e => live && setError(e.message));
    return () => { live = false; };
  }, [groupId, m]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="panel">
      <GroupPicker L={L} groups={groups} value={groupId} onPick={id => onPick(id, 0)} action={L('Open sheet', 'தாளைத் திற')} />
      {group && <div className="row daybar">
        <button type="button" className="btn sm" disabled={m <= 1} onClick={() => onPick(group.id, m - 1)}>{L('← Previous month', '← முந்தைய மாதம்')}</button>
        <label>{L('Month', 'மாதம்')}<select value={m} onChange={e => onPick(group.id, Number(e.target.value))}>
          {Array.from({ length: group.months }, (_, i) => <option key={i} value={i + 1}>{L(`${ordinal(i + 1)} month`, `${i + 1}-ஆம் மாதம்`)}{group.auctionDates && group.auctionDates[i] ? ` · ${dateText(group.auctionDates[i])}` : ''}</option>)}
        </select></label>
        <button type="button" className="btn sm" disabled={m >= group.months} onClick={() => onPick(group.id, m + 1)}>{L('Next month →', 'அடுத்த மாதம் →')}</button>
        {s && <span className="toolbar-end"><ExportBar L={L} make={() => s} print={printSheet} pdf={pdfSheet} excel={excelSheet} /></span>}
      </div>}
      {error && <div className="alert" role="alert">{error}</div>}
      {group && !s && !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {s && <>
        <div className="sheet-title"><b>{s.group.name} – {paiseINR(s.group.valuePaise).replace(/\.00$/, '')} – {L(`${ordinal(s.month)} month`, `${s.month}-ஆம் மாதம்`)}</b>
          <span>{L(`${s.group.ownDates ? 'This' : `Every month ${ordinal(s.group.auctionDay)} auction · this`} auction ${dateText(s.auctionDate)}`, `${s.group.ownDates ? '' : `ஒவ்வொரு மாதமும் ${s.group.auctionDay}-ஆம் தேதி ஏலம் · `}இந்த ஏலம் ${dateText(s.auctionDate)}`)}</span></div>
        <Tiles>
          <Tile label={L('Collected for this month', 'இந்த மாதத்துக்கு வசூல்')} value={amt(s.totals.paidPaise)} className="pos" />
          <Tile label={L('Amount due', 'செலுத்த வேண்டியது')} value={amt(s.totals.duePaise)} />
          <Tile label={L('Short', 'பற்றாக்குறை')} value={amt(s.totals.shortPaise)} className={s.totals.shortPaise ? 'neg' : ''} />
          <Tile label={L('Excess', 'அதிகம்')} value={amt(s.totals.excessPaise)} />
        </Tiles>
        {s.dueIsEstimate && <p className="note">{L('This month’s auction is not recorded yet, so the amount due is the full share, an estimate. It becomes final when the auction is recorded.', 'இந்த மாத ஏலம் இன்னும் பதிவாகவில்லை, எனவே செலுத்த வேண்டியது முழுப் பங்கு, ஒரு மதிப்பீடு. ஏலம் பதிவானதும் இறுதியாகும்.')}</p>}
        <div className="scroll sheet-grid"><table>
          <thead>
            <tr><th className="l">{L('Date', 'தேதி')}</th>{s.members.map(x => <th key={x.memberId} className={x.wonMonth ? 'won' : ''} title={x.phone}>
              <span className="sheet-no">{x.no}</span><span className="sheet-name">{x.name}</span>{x.wonMonth ? <span className="tag">{L(`Won ${ordinal(x.wonMonth)}`, `${x.wonMonth}-ல் வென்றார்`)}</span> : null}{!x.inGroup && <span className="tag rev">{L('Left', 'விலகினார்')}</span>}</th>)}
              <th>{L('Total', 'மொத்தம்')}</th></tr>
          </thead>
          <tbody>{sheetRows(s).map(r => <tr key={r.key} className={r.key === 'before' || r.key === 'after' ? 'sheet-extra' : ''}>
            <td className="l">{r.key === 'before' ? L('Paid before the auction', 'ஏலத்துக்கு முன் செலுத்தியது') : r.key === 'after' ? L('After the next auction', 'அடுத்த ஏலத்துக்குப் பிறகு') : sheetDate(r.key)}</td>
            {r.cells.map((c, i) => <td key={i}>{amt(c)}</td>)}<td className="key">{amt(r.total)}</td></tr>)}</tbody>
          <tfoot>
            <tr><th className="l">{L('TOTAL', 'மொத்தம்')}</th>{s.members.map(x => <th key={x.memberId}>{amt(x.paidPaise)}</th>)}<th>{amt(s.totals.paidPaise)}</th></tr>
            <tr><th className="l">{L('AMOUNT DUE', 'செலுத்த வேண்டியது')}{s.dueIsEstimate ? ' *' : ''}</th>{s.members.map(x => <th key={x.memberId}>{amt(x.duePaise)}</th>)}<th>{amt(s.totals.duePaise)}</th></tr>
            <tr><th className="l">{L('BALANCE', 'இருப்பு')}</th>{s.members.map(x => <th key={x.memberId} className={x.balancePaise < 0 ? 'neg' : x.balancePaise > 0 ? 'pos' : ''}>{amt(x.balancePaise)}</th>)}
              <th className={s.totals.balancePaise < 0 ? 'neg' : 'pos'}>{amt(s.totals.balancePaise)}</th></tr>
          </tfoot>
        </table></div>
        <p className="note">{L(`${sheetDate(s.from)} to ${sheetDate(s.to)}: what each member paid for the ${ordinal(s.month)} month, by day. Balance = total − amount due: below zero is short, above zero is excess. Reversed entries are left out.`, `${sheetDate(s.from)} முதல் ${sheetDate(s.to)} வரை: ${s.month}-ஆம் மாதத்துக்கு ஒவ்வொருவரும் செலுத்தியது, நாள் வாரியாக. இருப்பு = மொத்தம் − செலுத்த வேண்டியது: பூஜ்யத்துக்குக் கீழே பற்றாக்குறை, மேலே அதிகம். திரும்பப் பெற்றவை சேர்க்கப்படவில்லை.`)}</p>
      </>}
    </div>
  );
}
