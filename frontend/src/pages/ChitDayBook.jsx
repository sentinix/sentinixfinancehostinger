import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import ChitDay from './ChitDay.jsx';
import { paiseINR } from '../chit/shared.js';
import { dateText, localToday, groupPath, sortedGroups } from '../chit/chitBook.js';
import { dayPath, shiftDay } from '../chit/dayReport.js';
import { accountPaise, csvName, dayBookCsv, entryName, extraColumns, groupTitle, logRows, modeName, periodText, printDayBook, tallyRows, whenText } from '../chit/dayBook.js';
import { download } from '../utils/format.js';

// Whole rupees without the .00, so the amounts fit; the minus is a true minus sign.
const short = p => (p < 0 ? '−' : '') + paiseINR(Math.abs(p)).replace(/\.00$/, '');
const some = p => (p ? short(p) : '—');
const LINES = 200;   // a long period shows its first lines until asked for all; Print and CSV always have every line

const Mode = ({ m, L }) => <span className={'chip db-' + m}>{modeName(m, L)}</span>;

function Card({ label, chip, tone, value, children }) {
  return <div className={'db-card ' + tone}><div className="db-card-top"><span>{label}</span>{chip}</div><b>{value}</b><div className="db-card-foot">{children}</div></div>;
}

function Cards({ r, L }) {
  const T = r.totals, d = r.drawer, C = T.collected, cashIn = C.cashPaise + T.lateFee.cashPaise + T.otherIn.cashPaise, cashOut = T.prize.cashPaise + T.otherOut.cashPaise;
  return (
    <div className="db-cards">
      <Card tone="in" label={L('Total collections (+)', 'மொத்த வசூல் (+)')} chip={<span className="chip good">{L(`${T.receipts} receipt${T.receipts === 1 ? '' : 's'}`, `${T.receipts} ரசீது`)}</span>} value={short(C.totalPaise)}>
        <span>{L('Cash', 'ரொக்கம்')} {short(C.cashPaise)}</span><span>{L('Bank / UPI', 'வங்கி / UPI')} {short(accountPaise(C))}</span>{T.lateFee.totalPaise > 0 && <span>{L('Late fees, on top', 'கூடுதலாக தாமதக் கட்டணம்')} {short(T.lateFee.totalPaise)}</span>}</Card>
      <Card tone="out" label={L('Paid out (−)', 'வழங்கியது (−)')} chip={<span className="chip gold">{L(`${T.winners} winner${T.winners === 1 ? '' : 's'} paid`, `${T.winners} வெற்றியாளர்`)}</span>} value={short(T.outPaise)}>
        {T.otherOut.totalPaise > 0 && <span>{L('Prizes', 'ஏலத் தொகை')} {short(T.prize.totalPaise)} · {L('other', 'பிற')} {short(T.otherOut.totalPaise)}</span>}<span>{L('Commission earned', 'கமிஷன்')} {short(T.commissionPaise)}</span></Card>
      {d ? <Card tone="cash" label={L('Cash that should be in the office', 'அலுவலகத்தில் இருக்க வேண்டிய ரொக்கம்')} chip={<i />} value={short(d.closingPaise)}>
        <span>{L('Opening', 'தொடக்கம்')} {short(d.openingPaise)}</span><span>{d.countedPaise == null ? L('Not counted yet', 'இன்னும் எண்ணவில்லை') : d.differencePaise === 0 ? <b className="pos">{L('Counted: tallies', 'எண்ணியது: சரி')}</b> : <b className="neg">{d.differencePaise < 0 ? L('Short', 'குறைவு') : L('Extra', 'அதிகம்')} {short(Math.abs(d.differencePaise))}</b>}</span></Card>
        : <Card tone="cash" label={L('Chit cash, received less paid', 'சீட்டு ரொக்கம், வரவு கழித்தல் செலவு')} chip={<i />} value={short(cashIn - cashOut)}>
          <span>{L('Received', 'வரவு')} {short(cashIn)}</span><span>{L('Paid', 'செலவு')} {short(cashOut)}</span></Card>}
      <Card tone={T.netPaise < 0 ? 'minus' : 'in'} label={L('Net cash flow', 'நிகர பண ஓட்டம்')} chip={<span className={'chip ' + (T.netPaise < 0 ? 'bad' : 'good')}>{T.netPaise < 0 ? L('Net outflow', 'நிகர செலவு') : L('Net surplus', 'நிகர வரவு')}</span>} value={(T.netPaise > 0 ? '+' : '') + short(T.netPaise)}>
        <span>{L('All money received less all paid out', 'எல்லா வரவும் கழித்தல் எல்லா செலவும்')}</span></Card>
    </div>
  );
}

function Tally({ r, L }) {
  const rows = tallyRows(r, L), unk = rows.some(x => x[4]);
  return (
    <div className="panel"><h3>{L('Cash and bank tally', 'ரொக்கம் & வங்கி சரிபார்ப்பு')}</h3>
      <div className="scroll" style={{ marginTop: 10 }}><table className="db-tally">
        <thead><tr><th className="l" /><th>{L('Cash', 'ரொக்கம்')}</th><th>{L('Bank / UPI', 'வங்கி / UPI')}</th>{unk && <th>{L('Mode not recorded', 'முறை பதிவாகவில்லை')}</th>}<th>{L('Total', 'மொத்தம்')}</th></tr></thead>
        <tbody>{rows.map(([kind, label, c, a, u, t]) => <tr key={label} className={kind ? 'db-t-' + kind : undefined}><td className="l">{label}</td><td>{short(c)}</td><td>{a == null ? '' : short(a)}</td>{unk && <td>{u == null ? '' : short(u)}</td>}<td>{t == null ? '' : short(t)}</td></tr>)}</tbody></table></div>
      {!r.drawer && r.seesCash && !r.groupId && <p className="note">{r.cashStart ? L(`The office cash is kept from ${dateText(r.cashStart)}, so there is no opening or closing for this period.`, `அலுவலக ரொக்கக் கணக்கு ${dateText(r.cashStart)} முதல்; இந்தக் காலத்துக்கு தொடக்கம்/இறுதி இல்லை.`)
        : <>{L('To see the opening and closing cash here, first enter the opening cash in', 'தொடக்க மற்றும் இறுதி ரொக்கம் காண, முதலில் தொடக்க ரொக்கத்தைப் பதியவும்:')} <Link to="/cash">{L('Actual Cash in Hand', 'உண்மையான கையிருப்பு ரொக்கம்')}</Link>.</>}</p>}
      {unk && <p className="note neg">{L('Some entries do not say how they were paid. They are not counted as cash until someone says so in Cash Management.', 'சில பதிவுகளில் பணம் செலுத்திய முறை இல்லை. பண நிர்வாகத்தில் சரிபார்க்கும் வரை அவை ரொக்கமாகக் கணக்கில் சேராது.')}</p>}
    </div>
  );
}

function Groups({ r, L }) {
  const T = r.totals, X = extraColumns(T), th = { rec: L('Receipts', 'ரசீதுகள்'), cash: L('Cash collected', 'ரொக்க வசூல்'), acc: L('Bank / UPI', 'வங்கி / UPI'), unk: L('Mode not recorded', 'முறை பதிவாகவில்லை'), tot: L('Total collected', 'மொத்த வசூல்'), fee: L('Late fees', 'தாமதக் கட்டணம்'), oin: L('Company money back', 'நிறுவனப் பணம் வரவு'), prize: L('Prize payout', 'ஏல வழங்கல்'), oout: L('Other paid out', 'பிற செலவு'), div: L('Dividend, each', 'தள்ளுபடி, ஒருவருக்கு'), com: L('Commission', 'கமிஷன்') };
  const cells = g => <><td data-label={th.rec}>{g.receipts}</td><td data-label={th.cash}>{some(g.collected.cashPaise)}</td><td data-label={th.acc}>{some(accountPaise(g.collected))}</td>{X.unknown && <td data-label={th.unk}>{some(g.collected.unknownPaise)}</td>}<td data-label={th.tot} className="db-in">{some(g.collected.totalPaise)}</td>
    {X.lateFee && <td data-label={th.fee} className="db-in">{some(g.lateFee.totalPaise)}</td>}{X.otherIn && <td data-label={th.oin} className="db-in">{some(g.otherIn.totalPaise)}</td>}<td data-label={th.prize} className="db-out">{some(g.prize.totalPaise)}</td>{X.otherOut && <td data-label={th.oout} className="db-out">{some(g.otherOut.totalPaise)}</td>}</>;
  return (
    <div className="panel"><h3>{L('By chit group', 'குழு வாரியாக')}</h3><p className="sub">{L('Commission and dividend are of the auctions held in this period. A receipt that covers two groups counts in both, and once in the total.', 'கமிஷனும் தள்ளுபடியும் இந்தக் காலத்தில் நடந்த ஏலங்களுக்கு. இரண்டு குழுக்களுக்கான ஒரே ரசீது இரண்டிலும் எண்ணப்படும், மொத்தத்தில் ஒரு முறை.')}</p>
      {!r.groups.length ? <p className="note">{L('No money moved and no auction was held.', 'பண நடமாட்டமும் ஏலமும் இல்லை.')}</p> : <div className="scroll db-cardrows" style={{ marginTop: 10 }}><table>
        <thead><tr><th className="l">{L('Chit group', 'சீட்டுக் குழு')}</th>{['rec', 'cash', 'acc', X.unknown && 'unk', 'tot', X.lateFee && 'fee', X.otherIn && 'oin', 'prize', X.otherOut && 'oout', 'div', 'com'].filter(Boolean).map(k => <th key={k}>{th[k]}</th>)}</tr></thead>
        <tbody>{r.groups.map(g => <tr key={g.groupId || 'none'}><td className="l db-name">{g.groupId ? <Link to={groupPath(g.groupId)}><b>{groupTitle(g, L)}</b></Link> : <b>{groupTitle(g, L)}</b>}<div className="sub">{g.number || L('Bad debt and old amounts', 'வராக்கடன் மற்றும் பழைய தொகைகள்')}</div></td>{cells(g)}
          <td data-label={th.div}>{g.auctions ? short(g.dividendPaise) : '—'}</td><td data-label={th.com}>{g.auctions ? short(g.commissionPaise) : '—'}</td></tr>)}</tbody>
        <tfoot><tr><td className="l db-name"><b>{L('Total', 'மொத்தம்')}</b></td>{cells(T)}<td className="db-skip" /><td data-label={th.com}>{some(T.commissionPaise)}</td></tr></tfoot></table></div>}
    </div>
  );
}

function Log({ r, mode, L }) {
  const [all, setAll] = useState(false), rows = logRows(r.rows, mode), shown = all ? rows : rows.slice(0, LINES), many = r.from !== r.to, sum = k => rows.reduce((t, x) => t + x[k], 0);
  return (
    <div className="panel"><h3>{L('Day book', 'நாள் புத்தகம்')}{mode && <> · {modeName(mode, L)}</>}</h3><p className="sub">{L('Every receipt and payout, in the order it was entered. The running total is money in less money out.', 'ஒவ்வொரு ரசீதும் வழங்கலும், பதிந்த வரிசையில். நடப்பு மொத்தம் = வரவு கழித்தல் செலவு.')}</p>
      {!rows.length ? <p className="note">{L('No entries.', 'பதிவுகள் இல்லை.')}</p> : <div className="scroll db-cardrows db-log" style={{ marginTop: 10 }}><table>
        <thead><tr><th className="l">{L('Receipt no.', 'ரசீது எண்')}</th><th className="l">{many ? L('Date · time', 'தேதி · நேரம்') : L('Time', 'நேரம்')}</th><th className="l">{L('Member', 'உறுப்பினர்')}</th><th className="l">{L('Chit group', 'சீட்டுக் குழு')}</th><th className="l">{L('Mode', 'முறை')}</th><th className="l">{L('Entered by', 'பதிந்தவர்')}</th><th>{L('In (+)', 'வரவு (+)')}</th><th>{L('Out (−)', 'செலவு (−)')}</th><th>{L('Running total', 'நடப்பு மொத்தம்')}</th></tr></thead>
        <tbody>{shown.map(x => <tr key={x.key}>
          <td className="l db-no">{x.voucher || '—'}</td><td className="l db-when">{many && <div>{dateText(x.date)}</div>}<span className="sub">{whenText(x, L) || (many ? '' : '—')}</span></td>
          <td className="l db-name"><b>{x.memberName || L('Company', 'நிறுவனம்')}</b><div className="sub">{entryName(x, L)}{x.mode === 'none' && ` ${short(x.amountPaise)}`}</div></td>
          <td className="l db-grp">{x.groupName || '—'}{x.month > 0 && <div className="sub">{L(`Month ${x.month}`, `மாதம் ${x.month}`)}</div>}</td><td className="l db-mode"><Mode m={x.mode} L={L} /></td><td className="l db-by">{x.by || '—'}</td>
          <td data-label={L('In (+)', 'வரவு (+)')} className="db-in">{some(x.inPaise)}</td><td data-label={L('Out (−)', 'செலவு (−)')} className="db-out">{some(x.outPaise)}</td><td data-label={L('Running total', 'நடப்பு மொத்தம்')}>{short(x.runningPaise)}</td></tr>)}</tbody>
        <tfoot><tr><td className="l db-name" colSpan={6}><b>{L('Total', 'மொத்தம்')}</b></td><td data-label={L('In (+)', 'வரவு (+)')} className="db-in">{some(sum('inPaise'))}</td><td data-label={L('Out (−)', 'செலவு (−)')} className="db-out">{some(sum('outPaise'))}</td><td data-label={L('Net', 'நிகரம்')}>{short(sum('inPaise') - sum('outPaise'))}</td></tr></tfoot></table></div>}
      {shown.length < rows.length && <button type="button" className="btn sm" style={{ marginTop: 12 }} onClick={() => setAll(true)}>{L(`Show all ${rows.length} entries`, `எல்லா ${rows.length} பதிவுகளும்`)}</button>}
    </div>
  );
}

// The day collection and payout summary: the figures, the cash and bank tally, each group, and every entry, for one day or a period, with a register to print and sign.
function DayBook({ L, groups, date, to, onGo }) {
  const now = localToday(), from = date || now, last = to && to >= from ? to : from;
  const [range, setRange] = useState(last !== from), [groupId, setGroupId] = useState(''), [mode, setMode] = useState(''), [r, setR] = useState(null), [error, setError] = useState('');
  useEffect(() => { let live = true; setR(null); setError(''); api(`/chit/day-book?from=${from}&to=${last}${groupId ? `&groupId=${encodeURIComponent(groupId)}` : ''}`).then(x => live && setR(x), e => live && setError(e.message)); return () => { live = false; }; }, [from, last, groupId]);
  const group = groups.find(g => g.id === groupId), opts = { mode, groupName: group ? group.name : '' };
  const go = (d, t = '') => onGo(d, { to: t });
  return (
    <div className="grid db" style={{ gap: 14 }}>
      <div className="row daybar db-bar">
        {!range && <button type="button" className="btn sm" aria-label={L('Previous day', 'முந்தைய நாள்')} onClick={() => go(shiftDay(from, -1))}>←</button>}
        <input type="date" aria-label={range ? L('From', 'முதல்') : L('Day', 'நாள்')} value={from} max={range ? last : now} onChange={e => e.target.value && go(e.target.value, range ? last : '')} />
        {range ? <><span>{L('to', 'வரை')}</span><input type="date" aria-label={L('To', 'வரை')} value={last} min={from} max={now} onChange={e => e.target.value && go(from, e.target.value)} /></>
          : <button type="button" className="btn sm" aria-label={L('Next day', 'அடுத்த நாள்')} disabled={from >= now} onClick={() => go(shiftDay(from, 1))}>→</button>}
        {(from !== now || last !== now) && <button type="button" className="btn sm" onClick={() => { setRange(false); go(now); }}>{L('Today', 'இன்று')}</button>}
        <label className="db-check"><input type="checkbox" checked={range} onChange={e => { setRange(e.target.checked); if (!e.target.checked) go(from); }} />{L('Several days', 'பல நாட்கள்')}</label>
        <select aria-label={L('Chit group', 'சீட்டுக் குழு')} value={groupId} onChange={e => setGroupId(e.target.value)}><option value="">{L('All groups', 'எல்லா குழுக்களும்')}</option>{sortedGroups(groups).map(g => <option key={g.id} value={g.id}>{g.name} ({g.number})</option>)}</select>
        <select aria-label={L('Payment mode', 'பண முறை')} value={mode} onChange={e => setMode(e.target.value)}><option value="">{L('All payment modes', 'எல்லா முறைகளும்')}</option>{['cash', 'upi', 'bank'].map(m => <option key={m} value={m}>{modeName(m, L)}</option>)}</select>
        <span className="db-acts"><button type="button" className="btn sm quiet" disabled={!r} onClick={() => printDayBook(r, opts, L)}>{L('Print / PDF', 'அச்சிடு / PDF')}</button><button type="button" className="btn sm" disabled={!r} onClick={() => download(csvName(r), dayBookCsv(r, opts, L), 'text/csv;charset=utf-8')}>{L('Export CSV', 'CSV பதிவிறக்கு')}</button></span>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {!r && !error && <p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p>}
      {r && <>
        <h2 className="db-title">{periodText(r)}{group && <span className="sub"> · {group.name}</span>}</h2>
        <Cards r={r} L={L} /><Tally r={r} L={L} /><Groups r={r} L={L} /><Log key={mode} r={r} mode={mode} L={L} />
      </>}
    </div>
  );
}

// Day report: the collection and payout summary first, and the day's collection sheet (members and what each paid) on the second tab.
export default function ChitDayReport({ L = en => en, groups, date, to, view, onGo }) {
  const sheet = view === 'sheet';
  return (
    <div className="grid" style={{ gap: 14 }}>
      <div className="group-tabs" role="navigation" aria-label={L('Day report', 'நாள் அறிக்கை')}>
        <Link to={dayPath(date)} replace aria-current={sheet ? undefined : 'page'}>{L('Collection and payout summary', 'வசூல் & வழங்கல் சுருக்கம்')}</Link>
        <Link to={dayPath(date, { view: 'sheet' })} replace aria-current={sheet ? 'page' : undefined}>{L('Collection sheet', 'வசூல் தாள்')}</Link></div>
      {sheet ? <ChitDay L={L} groups={groups} date={date} onDate={d => onGo(d, { view: 'sheet' })} /> : <DayBook L={L} groups={groups} date={date} to={to} onGo={onGo} />}
    </div>
  );
}
