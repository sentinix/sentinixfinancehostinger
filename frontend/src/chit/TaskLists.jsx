import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { paiseINR } from './shared.js';
import { dateText, localToday, auctionPath, collectionPath, reportPath, groupPath, suggestGroups } from './chitBook.js';
import { sheetPath } from './monthSheet.js';
import { memberCollectPath } from './memberPay.js';
import { auctionsToRecord } from './tasks.js';
import { auctionReportPath } from './auctionReport.js';
import { memberSheetPath } from './memberSheet.js';

const whenText = (L, x) => (x.inDays === 0 ? L('Today', 'இன்று') : x.inDays === 1 ? L('Tomorrow', 'நாளை') : x.inDays > 0 ? L(`In ${x.inDays} days`, `${x.inDays} நாட்களில்`)
  : L(`${-x.inDays} day${x.inDays === -1 ? '' : 's'} late`, `${-x.inDays} நாள் தாமதம்`));

// One line of work: what it is on the left, one button on the right that opens the job itself.
export function TaskRow({ title, sub, tone = '', status, children }) {
  return <li className="task-row"><div className="task-what"><b>{title}</b><span className="sub">{sub}</span></div>{status && <span className={'task-status ' + tone}>{status}</span>}<div className="task-do">{children}</div></li>;
}

// The auctions waiting to be recorded, over every group. The button opens the entry form of that group and month.
export function AuctionTasks({ L, groups, canEdit, limit = 0, empty = true }) {
  const all = auctionsToRecord(groups, localToday()), [more, setMore] = useState(false), list = limit && !more ? all.slice(0, limit) : all;
  if (!all.length) return empty ? <p className="note">{L('No auction is waiting. The next ones show here 7 days before their date.', 'காத்திருக்கும் ஏலம் இல்லை. அடுத்தவை 7 நாட்களுக்கு முன் இங்கே வரும்.')}</p> : null;
  return <><ul className="task-list">{list.map(x => <TaskRow key={x.group.id} title={x.group.name} status={whenText(L, x)} tone={x.inDays < 0 ? 'neg' : x.inDays === 0 ? 'pos' : ''}
    sub={<>{L(`Month ${x.month} of ${x.group.months}`, `மாதம் ${x.month} / ${x.group.months}`)} · {dateText(x.date)} · {paiseINR(x.group.valuePaise)}{x.behind > 1 && <> · <span className="neg">{L(`${x.behind} months not recorded`, `${x.behind} மாதங்கள் பதிவாகவில்லை`)}</span></>}</>}>
    <Link className="btn sm pri" to={auctionPath(x.group.id, x.month)}>{canEdit ? L('Record auction', 'ஏலத்தைப் பதிவு செய்') : L('View', 'பார்')}</Link></TaskRow>)}</ul>
    {list.length < all.length && <button type="button" className="btn sm" onClick={() => setMore(true)}>{L(`Show all ${all.length}`, `அனைத்தும் காட்டு (${all.length})`)}</button>}</>;
}

// Collection can be entered from the member or from the group: one switch at the top of both screens.
export function CollectSwitch({ L, by }) {
  return <div className="collect-switch" role="navigation" aria-label={L('How to collect', 'எப்படி வசூலிக்க')}>
    <Link to={memberCollectPath()} aria-current={by === 'member' ? 'page' : undefined}><b>{L('By member', 'உறுப்பினர் வாரியாக')}</b><span>{L('One person, all their groups', 'ஒருவர், அவரது எல்லா குழுக்களும்')}</span></Link>
    <Link to={collectionPath()} aria-current={by === 'group' ? 'page' : undefined}><b>{L('By group', 'குழு வாரியாக')}</b><span>{L('One group, all its members', 'ஒரு குழு, அதன் எல்லா உறுப்பினர்களும்')}</span></Link></div>;
}

// Every group with what its members still owe, the most first, each with a Collect button. Follows what is typed in the group box (q).
// given: GET /chit/groups-dues, null while loading.
export function CollectGroups({ L, groups, q, dues: given, failed, canCollect, onPick }) {
  const dues = given && new Map(given.groups.map(g => [g.id, g]));
  const short = g => ((dues && dues.get(g.id)) || {}).shortPaise || 0;
  const list = suggestGroups(groups, q, groups.length), rows = dues ? [...list].sort((a, b) => short(b) - short(a)) : list;
  if (!rows.length) return <p className="note">{L(`No group matches “${q}”.`, `“${q}” என்ற குழு இல்லை.`)}</p>;
  return <ul className="task-list">{rows.map(g => { const d = dues && dues.get(g.id);
    return <TaskRow key={g.id} title={g.name} sub={<>{g.number} · {paiseINR(g.valuePaise)}{d && d.membersShort > 0 ? <> · {L(`${d.membersShort} member${d.membersShort === 1 ? '' : 's'} pending`, `${d.membersShort} பேர் நிலுவை`)}</> : null}</>}
      tone={d && d.shortPaise ? 'neg' : 'pos'} status={failed ? '' : !dues ? '…' : d && d.shortPaise ? paiseINR(d.shortPaise) : L('No dues', 'நிலுவை இல்லை')}>
      <button type="button" className={'btn sm pri' + (canCollect ? ' collect' : '')} onClick={() => onPick(g.id)}>{canCollect ? L('Collect', 'வசூல்') : L('View', 'பார்')}</button></TaskRow>; })}</ul>;
}

// The screens of one group side by side, so going from its auction to its collection or members never passes through the group list.
export function GroupTabs({ L, id, at }) {
  const tabs = [['auction', L('Auction', 'ஏலம்'), auctionPath(id)], ['collection', L('Collection', 'வசூல்'), collectionPath(id)], ['members', L('Members & settings', 'உறுப்பினர்கள் & அமைப்புகள்'), groupPath(id)],
    ['sheet', L('Month sheet', 'மாதத் தாள்'), sheetPath(id)], ['report', L('Payments report', 'வரவு அறிக்கை'), reportPath('group', id)], ['auctions', L('Auction report', 'ஏல அறிக்கை'), auctionReportPath(id)], ['individual', L('Individual group report', 'தனிக் குழு அறிக்கை'), memberSheetPath(id)]];
  return <div className="group-tabs" role="navigation" aria-label={L('This group', 'இந்த குழு')}>{tabs.map(([k, text, to]) => <Link key={k} to={to} aria-current={at === k ? 'page' : undefined}>{text}</Link>)}</div>;
}
