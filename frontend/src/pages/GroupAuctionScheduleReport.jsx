import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import SearchSelect from '../components/SearchSelect.jsx';
import { copyText } from '../chit/AuctionReminders.jsx';
import { dateText, sortedGroups } from '../chit/chitBook.js';
import { loadBooks } from '../chit/printPassbook.js';
import { HEADINGS, aboutGroup, auctionSchedule, interestFigure, noteText, printSchedules, rupeeText, scheduleMessage, takenBy } from '../chit/auctionReport.js';

const load = id => api(`/chit/groups/${encodeURIComponent(id)}/auctions`);

// Every started group at once, a page each. Loaded on the first tap and printed on the second: a browser lets a tap open the print window, not a page that has been loading.
function AllGroups({ L, groups }) {
  const [busy, setBusy] = useState(''), [ready, setReady] = useState(null), [error, setError] = useState(''), list = groups.filter(g => g.status !== 'upcoming');
  if (list.length < 2) return null;
  const get = async () => {
    const at = n => setBusy(L(`Loading ${n} of ${list.length}…`, `ஏற்றுகிறது ${n} / ${list.length}…`)), byId = new Map(list.map(g => [g.id, g]));
    at(0); setError('');
    const { books, failed } = await loadBooks(list.map(g => ({ memberId: g.id })), load, at);
    setBusy('');
    if (failed.length) setError(L(`${failed.length} of ${list.length} groups could not be loaded. Please try again.`, `${list.length}-இல் ${failed.length} குழுக்களை ஏற்ற முடியவில்லை. மீண்டும் முயலவும்.`));
    else setReady(books.map(data => ({ group: byId.get(data.group.id), data })));
  };
  return <>
    {ready ? <button type="button" className="btn pri" onClick={() => printSchedules(L, ready)}>{L(`${ready.length} groups ready: Print / Save PDF`, `${ready.length} குழுக்கள் தயார்: அச்சிடு / PDF சேமி`)}</button>
      : <button type="button" className="btn" disabled={!!busy} onClick={get}>{busy || L(`Print all ${list.length} groups`, `அனைத்து ${list.length} குழுக்களையும் அச்சிடு`)}</button>}
    {error && <span className="neg" role="alert">{error}</span>}
  </>;
}

function Schedule({ L, group }) {
  const [data, setData] = useState(null), [error, setError] = useState(''), [copied, setCopied] = useState('');
  useEffect(() => { let live = true; setData(null); setError(''); setCopied(''); load(group.id).then(x => live && setData(x), e => live && setError(e.message)); return () => { live = false; }; }, [group.id]);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!data) return <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>;
  const { lines, totals: T } = auctionSchedule(data);
  const copy = () => copyText(scheduleMessage(L, group, data), setCopied, L, L('Copied. Paste it in WhatsApp.', 'நகலெடுக்கப்பட்டது. WhatsApp-இல் ஒட்டவும்.'));
  return (
    <>
      <div className="head"><div><h3>{group.name}</h3><span className="sub">{aboutGroup(L, group)}</span></div>
        <span className="row">{copied && <span className="sub" role="status">{copied}</span>}
          <button type="button" className="btn" onClick={copy}>{L('Copy Chart (WhatsApp)', 'அட்டவணையை நகலெடு (WhatsApp)')}</button>
          <button type="button" className="btn pri" onClick={() => printSchedules(L, [{ group, data }])}>{L('Print / Save PDF', 'அச்சிடு / PDF சேமி')}</button></span></div>
      <div className="scroll"><table className="gas-table">
        <thead><tr>{HEADINGS.map(([en, ta], i) => <th key={en} className={i === 1 ? 'gas-who' : undefined}>{L(en, ta)}</th>)}</tr></thead>
        <tbody>{lines.map(l => <tr key={l.key}><td>{dateText(l.date)}{l.winner && <div className="gas-name">{takenBy(L, l)}</div>}{l.note && <div className="sub">{noteText(L, l.note)}</div>}</td><td className="gas-who">{takenBy(L, l)}</td><td>{rupeeText(l.auction)}</td><td>{rupeeText(l.payable)}</td><td>{interestFigure(l.interest)}</td><td>{rupeeText(l.profit)}</td></tr>)}</tbody>
        <tfoot><tr><th>{L('TOTAL', 'மொத்தம்')}</th><th className="gas-who" /><th>{rupeeText(T.auction)}</th><th>{rupeeText(T.payable)}</th><th /><th>{rupeeText(T.profit)}</th></tr></tfoot>
      </table></div>
      <p className="note">{L('Payable and profit are for one member, in whole rupees; dues and passbooks keep the paise. A month with no auction counts the full share.', 'செலுத்த வேண்டியதும் லாபமும் ஒரு உறுப்பினருக்கு, முழு ரூபாயில்; நிலுவையும் பாஸ்புக்கும் பைசாவுடன். ஏலம் இல்லாத மாதத்துக்கு முழுப் பங்கு.')}</p>
    </>
  );
}

// Reports & Cash Tally → Auction Report: the Group-Wise Auction & Month-Wise Payable report of the group chosen (?g=); a running group to begin with.
export default function GroupAuctionScheduleReport({ L, groups, id, onPick }) {
  const list = sortedGroups(groups), group = list.find(g => g.id === id) || list.find(g => g.status === 'running') || list[0];
  if (!group) return <div className="panel"><p className="note">{L('No chit group yet.', 'இன்னும் சீட்டு குழு இல்லை.')}</p></div>;
  return (
    <div className="panel">
      <div className="gas-bar"><label>{L('Chit group', 'சீட்டு குழு')}<SearchSelect L={L} ariaLabel={L('Chit group', 'சீட்டு குழு')} value={group.id} onChange={onPick} options={list.map(g => ({ value: g.id, label: `${g.name} · ${g.number}` }))} /></label>
        <AllGroups L={L} groups={list} /></div>
      <Schedule L={L} group={group} />
    </div>
  );
}
