import React, { useEffect, useState } from 'react';
import SearchSelect from '../components/SearchSelect.jsx';
import { Tile, Tiles } from '../chit/Tiles.jsx';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import MemberPicker from '../chit/MemberPicker.jsx';
import GroupPicker from '../chit/GroupPicker.jsx';
import { printReceipt } from '../chit/receipt.js';
import EditPayment from '../chit/EditPayment.jsx';
import { paiseINR } from '../chit/shared.js';
import DuesFigures from '../chit/DuesFigures.jsx';
import PendingDues from '../chit/PendingDues.jsx';
import { statusText, estimatedText, isFinalized } from '../chit/duesView.js';
import { statusName, dateText, phoneText, historyLabel, standingText, reportPath, collectionPath, excelName, groupReportSheets, memberReportSheets, plLines, plColumns, MODE_TEXT, interestText } from '../chit/chitBook.js';

// Payments reports of the Chit menu: a group (month by month, every member, month-wise paid, the full history) or a member (every group they are in). Each can be saved
// as an Excel file. Worked out on the server; a month counts as due once its auction date has come.
export default function ChitReport({ groups, members, canEdit = false, L = en => en }) {
  const [params, setParams] = useSearchParams(), gid = params.get('g'), mid = params.get('m');
  const kind = mid ? 'member' : params.get('pl') ? 'pl' : 'group', [mode, setMode] = useState(kind);
  const put = own => setParams(p => { for (const k of ['g', 'm', 'pl']) p.delete(k); for (const [k, v] of Object.entries(own)) p.set(k, v); return p; }, { replace: true });   // the tab stays in the address
  const pick = (k, id) => put(id ? { [k === 'member' ? 'm' : 'g']: id } : {});
  useEffect(() => { if (gid || mid) setMode(kind); }, [gid, mid]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="grid" style={{ gap: 14 }}>
      <div className="panel">
        <div className="filters" role="tablist" aria-label={L('Report for', 'யாருக்கான அறிக்கை')} style={{ marginBottom: 8 }}>
          <button type="button" role="tab" aria-pressed={mode === 'group'} onClick={() => { setMode('group'); if (mid) pick('group', ''); }}>{L('A group', 'ஒரு குழு')}</button>
          <button type="button" role="tab" aria-pressed={mode === 'member'} onClick={() => { setMode('member'); if (gid) pick('member', ''); }}>{L('A member', 'ஒரு உறுப்பினர்')}</button>
          <button type="button" role="tab" aria-pressed={mode === 'pl'} onClick={() => { setMode('pl'); put({ pl: '1' }); }}>{L('Profit & loss · all groups', 'லாப நஷ்டம் · அனைத்து குழுக்கள்')}</button>
        </div>
        {mode === 'pl' ? <p className="note">{L("Every group's money in and out, money held, income and what is still owed.", 'ஒவ்வொரு குழுவின் வரவு செலவு, கையிருப்பு ரொக்கம், வருமானம், இன்னும் வர வேண்டிய நிலுவை.')}</p> : mode === 'group'
          ? <GroupPicker L={L} groups={groups} value={gid || ''} onPick={id => pick('group', id)} action="Report" />
          : <MemberPicker L={L} members={members} value={mid || ''} onPick={id => pick('member', id)} />}
      </div>
      {mode === 'group' && gid && <GroupReport key={gid} id={gid} L={L} canEdit={canEdit} />}
      {mode === 'member' && mid && <MemberReport key={mid} id={mid} L={L} />}
      {mode === 'pl' && <AllGroupsPL L={L} />}
    </div>
  );
}

const MonthCell = ({ m, extra, L }) => <td className="l" style={{ whiteSpace: 'normal' }}><b>{L(`Month ${m.month}`, `மாதம் ${m.month}`)}</b><br /><span className="sub">{dateText(m.date)}{extra}</span></td>;
const tone = p => (p > 0 ? 'pos' : p < 0 ? 'neg' : 'sub');
const signed = p => (p < 0 ? '−' + paiseINR(-p) : paiseINR(p));
async function saveExcel({ data, sheets }, title) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  await writeExcelFile(data, { sheets }).toFile(excelName(title));
}
function useReport(path) {
  const [r, setR] = useState(null), [error, setError] = useState(''), [tick, setTick] = useState(0);
  useEffect(() => { api(path).then(setR).catch(e => setError(e.message)); }, [path, tick]);
  return [r, error, () => setTick(t => t + 1)];
}

function GroupReport({ id, L, canEdit }) {
  const [r, error, reload] = useReport(`/chit/groups/${id}/report`), [who, setWho] = useState(''), [view, setView] = useState('months'), [busy, setBusy] = useState(false), [editError, setEditError] = useState('');
  const editPayment = async (e, body) => {
    setBusy(true); setEditError('');
    try { await api(`/chit/payments/${e.id}`, 'PUT', body); reload(); return true; } catch (x) { setEditError(x.message); return false; } finally { setBusy(false); }
  };
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!r) return <div className="panel"><p className="note">{L('Loading the report…', 'அறிக்கை ஏற்றப்படுகிறது…')}</p></div>;
  const T = r.totals, history = who ? r.history.filter(h => h.memberId === who) : r.history;
  const G = r.group, sub = `${G.number} · ${paiseINR(G.valuePaise)} · ${G.months} months · as of ${dateText(r.today)}`;
  const M = { money: true }, X = r.excess && r.excess.excessMembers ? r.excess : null, xm = m => (X ? X.months[m.month - 1] : null);
  const exportView = () => ({
    months: { title: `${G.name} · month by month`, columns: [{ label: 'Month', num: true }, { label: 'Date' }, { label: 'Status' }, { label: 'Each owes (Estimated Share until finalized)', ...M }, { label: 'Owed by all (finalized)', ...M }, { label: 'Estimated Share (not counted)', ...M }, { label: 'Paid', ...M }, { label: 'Shortage', ...M }, { label: 'Advance', ...M }, ...(X ? [{ label: `Excess members (${X.excessMembers}) due`, ...M }, { label: 'Excess collected', ...M }] : []), { label: 'Unpaid', num: true }],
      rows: r.months.map(m => [m.month, dateText(m.date), statusName(m.status), m.duePaise, m.owedPaise, m.estimatedSharePaise || 0, m.paidPaise, m.shortagePaise, m.advancePaise, ...(X ? [xm(m).duePaise, xm(m).collectedPaise] : []), m.unpaidMembers]),
      ...(X ? { foot: ['Total', '', '', '', '', '', '', '', '', X.duePaise, X.collectedPaise, ''] } : {}) },
    members: { title: `${G.name} · members`, columns: [{ label: 'Member' }, { label: 'Phone' }, { label: 'Gross due', ...M }, { label: 'Allocated', ...M }, { label: 'Gross overdue', ...M }, { label: 'Advance', ...M }, { label: 'Net outstanding', ...M }, { label: 'Moved out', ...M }, { label: 'Moved in', ...M }, { label: 'Last paid' }],
      rows: r.members.map(x => [x.name + (x.inGroup ? '' : ' (left)'), phoneText(x.phone), x.grossDuePaise, x.allocatedPaise, x.grossOverduePaise, x.advanceBalancePaise, x.netOutstandingPaise, x.movedOutPaise, x.movedInPaise, x.lastPaid ? dateText(x.lastPaid) : '']),
      foot: ['Total', '', T.grossDuePaise, T.allocatedPaise, T.grossOverduePaise, T.advanceBalancePaise, T.netOutstandingPaise, T.movedOutPaise, T.movedInPaise, ''] },
    grid: { title: `${G.name} · month-wise paid`, columns: [{ label: 'Member' }, ...r.months.map(m => ({ label: `M${m.month}`, ...M }))], rows: r.members.map(x => [x.name, ...x.months.map(c => c.paidPaise)]) },
    history: { title: `${G.name} · payment history`, columns: [{ label: 'Date' }, { label: 'Receipt' }, { label: 'Member' }, { label: 'Month', num: true }, { label: 'Entry' }, { label: 'Amount', ...M }, { label: 'Status' }],
      rows: history.map(h => [dateText(h.date), h.receiptNo || '', h.memberName, h.month, historyLabel(h, G.id) + (h.note ? ' · ' + h.note : ''), h.amountPaise, h.status === 'reversed' ? 'Reversed: ' + h.reverseReason : '']) },
    payouts: { title: `${G.name} · payouts`, columns: [{ label: 'Date' }, { label: 'Month', num: true }, { label: 'Winner' }, { label: 'Paid by' }, { label: 'Amount', ...M }, { label: 'Note' }, { label: 'Status' }],
      rows: (r.payouts || []).map(p => [dateText(p.date), p.month, p.memberName, MODE_TEXT[p.mode] || p.mode, p.amountPaise, p.note || '', p.status === 'reversed' ? 'Reversed: ' + p.reverseReason : '']),
      foot: ['Total', '', '', '', (r.payouts || []).filter(p => p.status === 'held').reduce((t, p) => t + p.amountPaise, 0), '', ''] },
    pl: { title: `${G.name} · profit and loss`, columns: [{ label: 'Item' }, { label: 'Amount', ...M }], rows: r.pl ? plLines(r.pl).map(([l, p]) => [l, p]) : [] }
  })[view];
  return (
    <div className="panel">
      <div className="head"><h2>{r.group.name} <span className="sub">· {r.group.number}</span></h2>
        <span className="row"><Link className="btn sm" to={collectionPath(r.group.id)}>{L('Collect', 'வசூல்')}</Link><button type="button" className="btn sm" onClick={() => saveExcel(groupReportSheets(r), `${r.group.name} payments`)}>{L('Excel (all sheets)', 'Excel (அனைத்து தாள்கள்)')}</button></span></div>
      <p className="note">{L(`${paiseINR(r.group.valuePaise)} · ${r.group.months} months · ${r.group.memberCount} members · as of ${dateText(r.today)}. A month is due once its auction date has passed and its auction is recorded (finalized). If the date has passed but the auction is not recorded the month is Auction Pending; if the date has not come it is Not Due Yet: their Estimated Share is shown apart and is not counted.`, `${paiseINR(r.group.valuePaise)} · ${r.group.months} மாதங்கள் · ${r.group.memberCount} உறுப்பினர்கள் · ${dateText(r.today)} நிலவரப்படி. ஏல தேதி கடந்து ஏலம் பதிவானால் மாதம் நிலுவையாகும். ஏலம் பதிவாகாவிட்டால் ''ஏலம் பதிவாகவில்லை'', தேதி வராவிட்டால் ''இன்னும் தவணை வரவில்லை'': மதிப்பிட்ட பங்கு கணக்கில் சேராது.`)}</p>
      <DuesFigures f={T} L={L} />
      <Tiles>
        <Tile label={L('Paid', 'செலுத்தியது')} value={paiseINR(T.paidPaise)} />
        {X && <Tile label={L(`Excess members (${X.excessMembers}): collected`, `கூடுதல் உறுப்பினர்கள் (${X.excessMembers}): வசூல்`)} value={paiseINR(X.collectedPaise)} className="pos" />}
        {X && <Tile label={L('Excess members: due so far', 'கூடுதல் உறுப்பினர்கள்: இதுவரை நிலுவை')} value={paiseINR(X.duePaise)} className={X.duePaise > X.collectedPaise ? 'neg' : ''} />}
        <Tile label={L('Moved out / in', 'மாற்றியது / பெற்றது')} value={`${paiseINR(T.movedOutPaise)} / ${paiseINR(T.movedInPaise)}`} />
        <Tile label={L('Paid out to winners', 'வெற்றியாளர்களுக்கு வழங்கியது')} value={paiseINR(r.auctions.reduce((t, a) => t + (a.paidOutPaise || 0), 0))} />
        <Tile label={L('Still to pay winners', 'வெற்றியாளர்களுக்கு இன்னும் வழங்க வேண்டியது')} value={paiseINR(r.auctions.reduce((t, a) => t + (a.toPayPaise || 0), 0))} className={r.auctions.some(a => a.toPayPaise > 0) ? 'neg' : ''} />
      </Tiles>
      <div className="filters" role="tablist" aria-label={L('Part of the report', 'அறிக்கையின் பகுதி')} style={{ margin: '6px 0 10px' }}>
        {[['months', L('Month by month', 'மாதம் வாரியாக')], ['members', L('Members', 'உறுப்பினர்கள்')], ['grid', L('Month-wise paid', 'மாதவாரி செலுத்தியது')], ['history', L(`Payment history (${r.history.length})`, `செலுத்திய வரலாறு (${r.history.length})`)], ['payouts', L(`Payouts (${(r.payouts || []).length})`, `வழங்கல்கள் (${(r.payouts || []).length})`)], ['pl', L('Profit & loss', 'லாப நஷ்டம்')]].map(([k, l]) =>
          <button key={k} type="button" role="tab" aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', marginBottom: 6 }}><ExportBar L={L} make={() => ({ subtitle: sub, ...exportView() })} /></div>
      {view === 'months' && <div className="scroll"><table>
        <thead><tr><th className="l">{L('Month', 'மாதம்')}</th><th>{L('Each owes / Estimated Share', 'ஒவ்வொருவர் / மதிப்பிட்ட பங்கு')}</th><th>{L('Owed by all (finalized)', 'அனைவரும் (முடிவான)')}</th><th>{L('Paid', 'செலுத்தியது')}</th><th>{L('Shortage', 'குறைவு')}</th><th>{L('Advance', 'முன்பணம்')}</th>{X && <th>{L(`Excess members (${X.excessMembers})`, `கூடுதல் உறுப்பினர்கள் (${X.excessMembers})`)}</th>}<th>{L('Unpaid', 'செலுத்தாதவர்')}</th></tr></thead>
        <tbody>{r.months.map(m => <tr key={m.month} style={m.isDue ? undefined : { opacity: 0.7 }}>
          <MonthCell L={L} m={m} extra={isFinalized(m) ? '' : ` · ${statusText(L, m.status)}`} /><td>{isFinalized(m) ? paiseINR(m.duePaise) : <i>{estimatedText(L)} {paiseINR(m.duePaise)}</i>}</td><td>{isFinalized(m) ? paiseINR(m.owedPaise) : <i>{estimatedText(L)} {paiseINR(m.estimatedSharePaise)}</i>}</td><td>{paiseINR(m.paidPaise)}</td>
          <td className={m.shortagePaise ? 'neg' : 'sub'}>{m.isDue ? paiseINR(m.shortagePaise) : '—'}</td><td className={m.advancePaise ? 'pos' : 'sub'}>{paiseINR(m.advancePaise)}</td>
          {X && <td>{!m.isDue ? <span className="sub">—</span> : <><b className={xm(m).shortPaise ? 'neg' : 'pos'}>{paiseINR(xm(m).collectedPaise)}</b>{xm(m).shortPaise > 0 && <div className="sub">{L(`of ${paiseINR(xm(m).duePaise)}`, `${paiseINR(xm(m).duePaise)} இல்`)}</div>}</>}</td>}<td>{m.isDue ? m.unpaidMembers : '—'}</td></tr>)}</tbody>
        {X && <tfoot><tr><th className="l">{L('Total', 'மொத்தம்')}</th><th /><th /><th /><th /><th /><th>{paiseINR(X.collectedPaise)}<div className="sub">{L(`of ${paiseINR(X.duePaise)} due`, `${paiseINR(X.duePaise)} நிலுவையில்`)}</div></th><th /></tr></tfoot>}
      </table></div>}
      {view === 'members' && <div className="scroll"><table>
        <thead><tr><th className="l">{L('Member', 'உறுப்பினர்')}</th><th>{L('Gross due', 'மொத்த நிலுவை')}</th><th>{L('Allocated', 'ஒதுக்கியது')}</th><th>{L('Gross overdue', 'மொத்த தாமதம்')}</th><th>{L('Advance', 'முன்பணம்')}</th><th>{L('Net outstanding', 'நிகர நிலுவை')}</th><th>{L('Moved out / in', 'மாற்றியது / பெற்றது')}</th><th className="l">{L('Last paid', 'கடைசியாக செலுத்தியது')}</th></tr></thead>
        <tbody>{r.members.map(x => <tr key={x.memberId}>
          <td className="l"><Link to={reportPath('member', x.memberId)}>{x.name}</Link>{x.inGroup ? '' : <span className="sub"> {L('(left)', '(விலகினார்)')}</span>}</td><td>{paiseINR(x.grossDuePaise)}</td><td>{paiseINR(x.allocatedPaise)}</td><td className={x.grossOverduePaise ? 'neg' : ''}>{paiseINR(x.grossOverduePaise)}</td><td className={x.advanceBalancePaise ? 'pos' : 'sub'}>{paiseINR(x.advanceBalancePaise)}</td><td className={x.netOutstandingPaise ? 'neg' : 'pos'}>{paiseINR(x.netOutstandingPaise)}</td>
          <td className="sub">{x.movedOutPaise || x.movedInPaise ? `${paiseINR(x.movedOutPaise)} / ${paiseINR(x.movedInPaise)}` : '—'}</td><td className="l">{x.lastPaid ? dateText(x.lastPaid) : '—'}</td></tr>)}</tbody>
      </table></div>}
      {view === 'grid' && <><p className="note">{L('What each member has paid for each month. Red: less than owed in a month that is due.', 'ஒவ்வொரு உறுப்பினரும் ஒவ்வொரு மாதமும் செலுத்தியது. சிவப்பு: நிலுவையான மாதத்தில் தர வேண்டியதை விடக் குறைவு.')}</p><div className="scroll"><table>
        <thead><tr><th className="l">{L('Member', 'உறுப்பினர்')}</th>{r.months.map(m => <th key={m.month}>M{m.month}</th>)}</tr></thead>
        <tbody>{r.members.map(x => <tr key={x.memberId}><td className="l">{x.name}</td>{x.months.map(c => <td key={c.month} className={c.isDue && c.paidPaise < c.duePaise ? 'neg' : c.paidPaise > c.duePaise ? 'pos' : ''} title={L(`Owes ${paiseINR(c.duePaise)}`, `தர வேண்டியது ${paiseINR(c.duePaise)}`)}>{c.paidPaise ? paiseINR(c.paidPaise) : '·'}</td>)}</tr>)}</tbody>
      </table></div></>}
      {view === 'payouts' && <>
        <h3 style={{ marginTop: 4 }}>{L('Each winner', 'ஒவ்வொரு வெற்றியாளர்')}</h3>
        {!r.auctions.length ? <p className="note">{L('No auction yet.', 'இன்னும் ஏலம் இல்லை.')}</p> : <div className="scroll"><table>
          <thead><tr><th className="l">{L('Month · winner', 'மாதம் · வெற்றியாளர்')}</th><th>{L('Net payable', 'நிகர வழங்கல்')}</th><th>{L('Paid out', 'வழங்கியது')}</th><th>{L('Still to pay', 'இன்னும் வழங்க வேண்டியது')}</th></tr></thead>
          <tbody>{r.auctions.map((a, i) => <tr key={i}><td className="l"><b>{L(`Month ${a.month}`, `மாதம் ${a.month}`)}</b> · {a.winnerName}</td><td>{paiseINR(a.netPayablePaise)}</td><td>{paiseINR(a.paidOutPaise)}</td>
            <td className={a.toPayPaise ? 'neg' : 'pos'}>{a.toPayPaise ? paiseINR(a.toPayPaise) : L('Paid in full', 'முழுதும் செலுத்தப்பட்டது')}</td></tr>)}</tbody></table></div>}
        <h3>{L('Every payout', 'அனைத்து வழங்கல்கள்')}</h3>
        {!(r.payouts || []).length ? <p className="note">{L('Nothing paid out yet.', 'இன்னும் எதுவும் வழங்கப்படவில்லை.')}</p> : <div className="scroll"><table>
          <thead><tr><th className="l">{L('Date · winner · how', 'தேதி · வெற்றியாளர் · முறை')}</th><th>{L('Amount', 'தொகை')}</th></tr></thead>
          <tbody>{r.payouts.map(p => <tr key={p.id} style={p.status === 'reversed' ? { opacity: 0.55 } : undefined}>
            <td className="l" style={{ whiteSpace: 'normal' }}><span className="sub">{dateText(p.date)}</span> · <b>{p.memberName}</b><br />{L(`Month ${p.month}`, `மாதம் ${p.month}`)} · {MODE_TEXT[p.mode] || p.mode}{p.note ? <span className="sub"> · {p.note}</span> : null}{p.status === 'reversed' ? <span className="sub"> · {L('reversed', 'திரும்பப் பெறப்பட்டது')}: {p.reverseReason}</span> : null}</td>
            <td>{paiseINR(p.amountPaise)}</td></tr>)}</tbody></table></div>}
        {(r.exits || []).length > 0 && <><h3>{L('Refunds to members who left', 'விலகிய உறுப்பினர்களுக்குத் திரும்பத் தந்தது')}</h3><div className="scroll"><table><tbody>{r.exits.map(x => <tr key={x.id} style={x.status === 'reversed' ? { opacity: 0.55 } : undefined}>
          <td className="l"><b>{x.memberName}</b> <span className="sub">· {L(`left ${dateText(x.date)}`, `${dateText(x.date)} அன்று விலகினார்`)}</span></td><td>{paiseINR(x.refundPaise)}</td>
          <td className={'l ' + (x.status === 'reversed' ? 'sub' : x.refundStatus === 'paid' ? 'pos' : 'neg')}>{x.status === 'reversed' ? L('Undone', 'ரத்தானது') : x.refundStatus === 'paid' ? L(`Paid ${dateText(x.refundDate)}`, `${dateText(x.refundDate)} அன்று செலுத்தியது`) : L('Pending', 'நிலுவையில்')}</td></tr>)}</tbody></table></div></>}
      </>}
      {view === 'pl' && r.pl && <PLStatement pl={r.pl} L={L} />}
      {view === 'history' && <>
        <label style={{ maxWidth: 320 }}>{L('Member', 'உறுப்பினர்')}<SearchSelect L={L} value={who} onChange={setWho} emptyLabel={L('Everyone', 'அனைவரும்')} options={r.members.map(x => ({ value: x.memberId, label: x.name }))} /></label>
        {editError && <div className="alert" role="alert">{editError}</div>}
        {!history.length ? <p className="note">{L('No payments yet.', 'இன்னும் பணம் செலுத்தவில்லை.')}</p> : <div className="scroll"><table>
          <thead><tr><th className="l">{L('Date · member · entry', 'தேதி · உறுப்பினர் · பதிவு')}</th><th>{L('Amount', 'தொகை')}</th></tr></thead>
          <tbody>{history.map(h => <tr key={h.id} style={h.status === 'reversed' ? { opacity: 0.55 } : undefined}>
            <td className="l" style={{ whiteSpace: 'normal' }}><span className="sub">{dateText(h.date)}</span> · <b>{h.memberName}</b><br />{L(`Month ${h.month}`, `மாதம் ${h.month}`)} · {historyLabel(h, r.group.id)}{(h.kind === 'payment' || h.kind === 'advance') && h.monthStatus && h.monthStatus !== 'finalized' && <span className="pos"> · {L('Advance', 'முன்பணம்')} ({statusText(L, h.monthStatus)})</span>}{h.note ? <span className="sub"> · {h.note}</span> : null}{h.status === 'reversed' ? <span className="sub"> · {L('reversed', 'திரும்பப் பெறப்பட்டது')}: {h.reverseReason}</span> : null}{canEdit && h.status === 'held' && h.kind === 'payment' && <EditPayment L={L} entry={h} busy={busy} onSave={editPayment} />}</td>
            <td className={h.amountPaise < 0 ? 'neg' : ''}>{signed(h.amountPaise)}{(h.kind === 'payment' || h.kind === 'advance') && <><br /><button type="button" className="btn sm ghost" onClick={() => api(`/chit/payments/${h.id}/receipt`).then(printReceipt).catch(e => alert(e.message))}>{L('Receipt', 'ரசீது')}{h.receiptNo ? ' ' + h.receiptNo : ''}</button></>}</td></tr>)}</tbody>
        </table></div>}
      </>}
    </div>
  );
}

function MemberReport({ id, L }) {
  const [r, error] = useReport(`/chit/members/${id}/report`);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!r) return <div className="panel"><p className="note">{L('Loading the report…', 'அறிக்கை ஏற்றப்படுகிறது…')}</p></div>;
  const T = r.totals;
  return (
    <div className="grid" style={{ gap: 14 }}>
      <div className="panel">
        <div className="head"><h2>{r.member.name} <span className="sub">· {phoneText(r.member.phone)}</span></h2>
          {r.groups.length > 0 && <span className="row"><ExportBar L={L} make={() => ({ title: `${r.member.name} · payments`, subtitle: `${phoneText(r.member.phone)} · as of ${dateText(r.today)}`,
            columns: [{ label: 'Group' }, { label: 'Month', num: true }, { label: 'Date' }, { label: 'Status' }, { label: 'Owes (Estimated Share until finalized)', money: true }, { label: 'Paid', money: true }, { label: 'Overdue', money: true }, { label: 'Advance', money: true }, { label: 'Auction taken', money: true }, { label: 'Dividend', money: true }],
            rows: r.groups.flatMap(g => g.months.map(m => { const w = (g.won || []).find(a => a.month === m.month); return [g.group.name, m.month, dateText(m.date), statusName(m.status), m.duePaise, m.paidPaise, m.overduePaise || 0, m.advancePaise || 0, w ? w.auctionPaise : '', w ? w.dividendPaise : '']; })) })} />
            <button type="button" className="btn sm" onClick={() => saveExcel(memberReportSheets(r), `${r.member.name} payments`)}>{L('Excel (all sheets)', 'Excel (அனைத்து தாள்கள்)')}</button></span>}</div>
        <p className="note">{L(`In ${r.groups.length} group${r.groups.length === 1 ? '' : 's'} · as of ${dateText(r.today)}`, `${r.groups.length} குழுவில் · ${dateText(r.today)} நிலவரப்படி`)}</p>
        <DuesFigures f={T} L={L} />
        <Tiles>
          <Tile label={L('Paid (all, advances included)', 'செலுத்தியது (முன்பணம் உட்பட)')} value={paiseINR(T.paidPaise)} />
        </Tiles>
        <PendingDues groups={r.groups} L={L} />
      </div>
      {!r.groups.length && <div className="panel"><p className="note">{L('Not in any group yet.', 'இன்னும் எந்த குழுவிலும் இல்லை.')}</p></div>}
      {r.groups.map(g => <div key={g.group.id} className="panel">
        <div className="head"><h3><Link to={reportPath('group', g.group.id)}>{g.group.name}</Link> <span className="sub">· {g.group.number}{g.inGroup ? '' : L(' · left', ' · விலகினார்')}</span></h3><b className={g.netOutstandingPaise ? 'neg' : 'pos'}>{g.grossOverduePaise ? L(`Overdue ${paiseINR(g.grossOverduePaise)}`, `தாமதம் ${paiseINR(g.grossOverduePaise)}`) : L('Up to date', 'நிலுவை இல்லை')}</b></div>
        <DuesFigures f={g} L={L} min={130} />
        <p className="note">{L(`Gross due ${paiseINR(g.grossDuePaise)} · allocated ${paiseINR(g.allocatedPaise)} · advance ${paiseINR(g.advanceBalancePaise)} · net outstanding ${paiseINR(g.netOutstandingPaise)}`, `மொத்த நிலுவை ${paiseINR(g.grossDuePaise)} · ஒதுக்கியது ${paiseINR(g.allocatedPaise)} · முன்பணம் ${paiseINR(g.advanceBalancePaise)} · நிகர நிலுவை ${paiseINR(g.netOutstandingPaise)}`)}{g.movedOutPaise || g.movedInPaise ? L(` · moved out ${paiseINR(g.movedOutPaise)} · moved in ${paiseINR(g.movedInPaise)}`, ` · மாற்றியது ${paiseINR(g.movedOutPaise)} · பெற்றது ${paiseINR(g.movedInPaise)}`) : ''}{g.lastPaid ? L(` · last paid ${dateText(g.lastPaid)}`, ` · கடைசியாக செலுத்தியது ${dateText(g.lastPaid)}`) : ''}</p>
        <div className="scroll"><table>
          <thead><tr><th className="l">{L('Month', 'மாதம்')}</th><th>{L('Paid · of owed / Estimated Share', 'செலுத்தியது · தர வேண்டியது / மதிப்பிட்ட பங்கு')}</th><th style={{ whiteSpace: 'normal' }}>{L('Overdue / advance', 'தாமதம் / முன்பணம்')}</th></tr></thead>
          <tbody>{g.months.map(m => <tr key={m.month} style={m.isDue ? undefined : { opacity: 0.75 }}><MonthCell L={L} m={m} extra={isFinalized(m) ? '' : ` · ${statusText(L, m.status)}`} /><td>{paiseINR(m.paidPaise)}<br /><span className="sub">{isFinalized(m) ? L(`of ${paiseINR(m.duePaise)}`, `${paiseINR(m.duePaise)} இல்`) : <i>{estimatedText(L)} {paiseINR(m.duePaise)}</i>}</span></td>
            <td className={m.overduePaise ? 'neg' : m.advancePaise ? 'pos' : 'sub'} style={{ whiteSpace: 'normal' }}>{m.overduePaise ? L(`Overdue ${paiseINR(m.overduePaise)}`, `தாமதம் ${paiseINR(m.overduePaise)}`) : m.advancePaise ? L(`Advance ${paiseINR(m.advancePaise)}`, `முன்பணம் ${paiseINR(m.advancePaise)}`) : isFinalized(m) ? L('Paid', 'செலுத்தியது') : '—'}</td></tr>)}</tbody>
        </table></div>
        {(g.won || []).map((a, i) => <p key={i} className="note"><b>{L(`Won month ${a.month}`, `மாதம் ${a.month} வென்றது`)}</b> · {L(`auction ${paiseINR(a.auctionPaise)} · dividend ${paiseINR(a.dividendPaise)} · net payable ${paiseINR(a.netPayablePaise)} · received ${paiseINR(a.paidOutPaise)}`, `ஏலம் ${paiseINR(a.auctionPaise)} · ஈவுத்தொகை ${paiseINR(a.dividendPaise)} · நிகர வழங்கல் ${paiseINR(a.netPayablePaise)} · பெற்றது ${paiseINR(a.paidOutPaise)}`)}{a.toPayPaise ? <span className="neg"> · {L(`still to receive ${paiseINR(a.toPayPaise)}`, `இன்னும் பெற வேண்டியது ${paiseINR(a.toPayPaise)}`)}</span> : <span className="pos"> · {L('paid in full', 'முழுதும் செலுத்தப்பட்டது')}</span>}</p>)}
        {(g.payouts || []).length > 0 && <details style={{ marginTop: 4 }}><summary>{L(`Payouts received (${g.payouts.length})`, `பெற்ற வழங்கல்கள் (${g.payouts.length})`)}</summary>
          <div className="scroll"><table><tbody>{g.payouts.map(p => <tr key={p.id} style={p.status === 'reversed' ? { opacity: 0.55 } : undefined}><td className="l">{dateText(p.date)}</td><td className="l">{L(`Month ${p.month}`, `மாதம் ${p.month}`)} · {MODE_TEXT[p.mode] || p.mode}{p.status === 'reversed' ? <span className="sub"> · {L('reversed', 'திரும்பப் பெறப்பட்டது')}</span> : null}</td><td>{paiseINR(p.amountPaise)}</td></tr>)}</tbody></table></div></details>}
        {g.exit && <p className="note"><b>{L(`Discontinued ${dateText(g.exit.date)}`, `${dateText(g.exit.date)} அன்று நிறுத்தினார்`)}</b> · {L(`refund ${paiseINR(g.exit.refundPaise)}`, `திரும்பத் தந்தது ${paiseINR(g.exit.refundPaise)}`)} · <span className={g.exit.refundStatus === 'paid' ? 'pos' : 'neg'}>{g.exit.refundStatus === 'paid' ? L(`paid ${dateText(g.exit.refundDate)}`, `${dateText(g.exit.refundDate)} அன்று செலுத்தியது`) : L('pending', 'நிலுவையில்')}</span></p>}
        {g.history.length > 0 && <details style={{ marginTop: 8 }}><summary>{L(`Payment history · ${g.group.name} (${g.history.length})`, `செலுத்திய வரலாறு · ${g.group.name} (${g.history.length})`)}</summary>
          <div className="scroll"><table><tbody>{g.history.map(h => <tr key={h.id} style={h.status === 'reversed' ? { opacity: 0.55 } : undefined}>
            <td className="l" style={{ whiteSpace: 'normal' }}><span className="sub">{dateText(h.date)}{h.receiptNo ? ` · ${h.receiptNo}` : ''}</span><br /><b>{g.group.name}</b> · {L(`Month ${h.month}`, `மாதம் ${h.month}`)} · {historyLabel(h, g.group.id)}{(h.kind === 'payment' || h.kind === 'advance') && h.monthStatus && h.monthStatus !== 'finalized' && <span className="pos"> · {L('Advance', 'முன்பணம்')} ({statusText(L, h.monthStatus)})</span>}{h.status === 'reversed' ? <span className="sub"> · {L('reversed', 'திரும்பப் பெறப்பட்டது')}</span> : null}</td><td className={h.amountPaise < 0 ? 'neg' : ''}>{signed(h.amountPaise)}</td></tr>)}</tbody></table></div>
        </details>}
      </div>)}
    </div>
  );
}

// A group's profit and loss as a statement, and each auction's interest rate.
function PLStatement({ pl, L }) {
  return (
    <div>
      <div className="scroll"><table><tbody>{plLines(pl).map(([label, p, kind]) => <tr key={label} style={kind === 'total' ? { fontWeight: 700, borderTop: '2px solid var(--line)' } : undefined}>
        <td className="l" style={{ whiteSpace: 'normal' }}>{kind === 'out' ? '− ' : ''}{label}</td><td className={kind === 'owed' && p ? 'neg' : kind === 'income' || (kind === 'total' && p > 0) ? 'pos' : ''}>{paiseINR(p)}</td></tr>)}</tbody></table></div>
      <p className="note">{L('Money moved between months or groups, and what passed to a company seat, only shifts money inside, so it is not counted as collected.', 'மாதங்கள் அல்லது குழுக்களுக்கு இடையே மாற்றிய தொகையும், நிறுவன இடத்துக்குச் சென்றதும் உள்ளேயே இடம் மாறுவதால், வசூலாகக் கணக்கில் சேராது.')}</p>
      {pl.interest && pl.interest.length > 0 && <><h3>{L('Winner\'s cost by auction', 'ஏலம் வாரியாக வெற்றியாளர் செலவு')}</h3><div className="scroll"><table>
        <thead><tr><th className="l">{L('Month · winner', 'மாதம் · வெற்றியாளர்')}</th><th>{L('Chit amount', 'சீட்டுத் தொகை')}</th><th>{L('Winner\'s cost / month', 'வெற்றியாளர் செலவு / மாதம்')}</th></tr></thead>
        <tbody>{pl.interest.map(x => <tr key={x.month + x.winnerName}><td className="l"><b>{L(`Month ${x.month}`, `மாதம் ${x.month}`)}</b> · {x.winnerName}</td><td>{paiseINR(x.chitAmountPaise)}</td><td>{interestText(x.interestHundredths)}</td></tr>)}</tbody></table></div></>}
    </div>
  );
}

// Profit and loss of every group: a line each and the totals; saved as Excel.
function AllGroupsPL({ L }) {
  const [r, error] = useReport('/chit/pl'), cols = r ? plColumns(r.totals) : [];
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!r) return <div className="panel"><p className="note">{L('Loading…', 'ஏற்றப்படுகிறது…')}</p></div>;
  const T = r.totals;
  return (
    <div className="panel">
      <div className="head"><h2>{L('Profit & loss · all groups', 'லாப நஷ்டம் · அனைத்து குழுக்கள்')}</h2><ExportBar L={L} make={() => ({ title: 'Profit and loss · all groups', subtitle: `As of ${dateText(r.today)}`, columns: [{ label: 'Group' }, ...cols.map(([l]) => ({ label: l, money: true }))],
        rows: r.rows.map(x => [`${x.group.name} · ${x.group.number}`, ...cols.map(([, k]) => x[k])]), foot: ['Total', ...cols.map(([, k]) => T[k])] })} /></div>
      <p className="note">{L(`As of ${dateText(r.today)} · ${r.rows.length} group${r.rows.length === 1 ? '' : 's'} (every round)`, `${dateText(r.today)} நிலவரப்படி · ${r.rows.length} குழுக்கள் (அனைத்து சுற்றுகளும்)`)}</p>
      <Tiles>
        <Tile label={L('Collected', 'வசூலானது')} value={paiseINR(T.collectedPaise)} />
        <Tile label={L('Paid out + refunds', 'வழங்கல் + திரும்பத் தந்தது')} value={paiseINR(T.paidOutPaise + T.refundsPaidPaise)} />
        <Tile label={L('Money held (cash + bank)', 'உள்ள பணம் (ரொக்கம் + வங்கி)')} value={paiseINR(T.cashHeldPaise)} className={tone(T.cashHeldPaise)} />
        <Tile label={L('Income (commission)', 'வருமானம் (கமிஷன்)')} value={paiseINR(T.incomePaise)} className="pos" />
        <Tile label={L('Still to pay winners', 'வெற்றியாளர்களுக்கு இன்னும் வழங்க வேண்டியது')} value={paiseINR(T.toPayWinnersPaise)} className={T.toPayWinnersPaise ? 'neg' : ''} />
        <Tile label={L('Gross overdue dues', 'மொத்த தாமத நிலுவை')} value={paiseINR(T.duesOutstandingPaise)} className={T.duesOutstandingPaise ? 'neg' : ''} />
        <Tile label={L('Advance balance (not applied)', 'முன்பணம் (ஒதுக்கவில்லை)')} value={paiseINR(T.advanceBalancePaise)} />
        <Tile label={L('Net outstanding after advances', 'முன்பணம் கழித்த நிலுவை')} value={paiseINR(T.netDuesOutstandingPaise)} className={T.netDuesOutstandingPaise ? 'neg' : ''} />
      </Tiles>
      {r.heldWithMembersPaise > 0 && <p className="note">{L('Also held with members (collected, not yet used for any group month):', 'உறுப்பினர்களிடம் உள்ளதும் (வசூலானது, எந்த குழு மாதத்துக்கும் இன்னும் பயன்படுத்தாதது):')} <b>{paiseINR(r.heldWithMembersPaise)}</b>. {L('It is cash the business holds, outside the groups above.', 'இது மேலே உள்ள குழுக்களுக்கு வெளியே நிறுவனத்திடம் உள்ள ரொக்கம்.')}</p>}
      {!r.rows.length ? <p className="note">{L('No group yet.', 'இன்னும் குழு இல்லை.')}</p> : <div className="scroll"><table>
        <thead><tr><th className="l">{L('Group', 'குழு')}</th>{cols.map(([l]) => <th key={l}>{l}</th>)}</tr></thead>
        <tbody>{r.rows.map(x => <tr key={x.group.id}><td className="l"><Link to={reportPath('group', x.group.id)}>{x.group.name}</Link> <span className="sub">· {x.group.number}</span></td>
          {cols.map(([l, k]) => <td key={l} className={k === 'cashHeldPaise' ? tone(x[k]) : ''}>{paiseINR(x[k])}</td>)}</tr>)}</tbody>
        <tfoot><tr><th className="l">{L('Total', 'மொத்தம்')}</th>{cols.map(([l, k]) => <th key={l}>{paiseINR(T[k])}</th>)}</tr></tfoot>
      </table></div>}
    </div>
  );
}
