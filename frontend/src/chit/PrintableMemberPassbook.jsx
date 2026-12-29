import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api/client.js';
import { dateText, phoneText } from './chitBook.js';
import { rupees } from './passbook.js';
import { PILL, entryText, modeText } from './passbookText.js';
import { planText } from './paymentPlan.js';
import { groupsToPrint, isFinal, loadBooks, sheetOf, vouchersOf } from './printPassbook.js';

const PAGE = '@page{size:A4 portrait;margin:12mm}', PAPER = 794;   // PAPER: A4's width in screen pixels
const pad = n => String(n).padStart(2, '0');

function Vouchers({ L, entries }) {
  const v = vouchersOf(entries);
  if (!entries.length) return '—';
  if (!v.count) return v.list.map(e => <div key={e.id}>{e.receiptNo ? `${e.receiptNo} · ` : ''}{entryText(L, e)}</div>);
  const ways = [...new Set(v.entries.filter(e => e.mode).map(e => modeText(L, e.mode)))].join(', ');
  return <><div>{v.first}{v.last && ` … ${v.last}`}</div><div>{L(`${v.count} entries`, `${v.count} பதிவுகள்`)}{ways && ` · ${ways}`}</div></>;
}

// One member's place in one group on A4 paper: who and which chit, the four figures, every month, and the three signatures. book: GET /chit/members/:id/passbook; g: one of its groups.
export function PrintableMemberPassbook({ L, business, book, g }) {
  const { member, today } = book, { rows, totals: T, finalized, laterPaidPaise } = sheetOf(g), pill = PILL(L), gu = g.guarantor;
  const name = business || 'Nellai Fruits', mark = name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const guarantor = gu.notNeeded ? L('Not needed', 'தேவையில்லை') : gu.verified ? `✓ ${L('Verified', 'சரிபார்க்கப்பட்டது')}` : gu.name ? L('Not verified yet', 'இன்னும் சரிபார்க்கவில்லை') : L('Not recorded', 'பதிவாகவில்லை');
  const fact = (k, v, sub) => <div><dt>{k}</dt><dd>{v}{sub && <small>{sub}</small>}</dd></div>;
  return (
    <article className="mpb-sheet" aria-label={`${member.name} · ${g.group.name}`}>
      <header><div className="mpb-mark" aria-hidden="true">{mark}</div><div className="mpb-name"><h1>{name}</h1><p>{L('Member Passbook & Statement', 'உறுப்பினர் பாஸ்புக் & கணக்கு அறிக்கை')}</p></div>
        <div className="mpb-date"><span>{L('Statement date', 'அறிக்கை தேதி')}</span><b>{dateText(today)}</b></div></header>
      <dl className="mpb-facts">
        {fact(L('Member', 'உறுப்பினர்'), member.name)}
        {fact(L('Phone', 'போன்'), phoneText(member.phone) || '—')}
        {fact(L('Chit group', 'சீட்டு குழு'), g.group.name, `${L('No.', 'எண்')} ${g.group.number}`)}
        {fact(L('Payment plan', 'செலுத்தும் முறை'), planText(g.paymentPlan, L))}
        {fact(L('Guarantor', 'ஜாமீன்தாரர்'), guarantor, gu.name)}
        {fact(L('Chit value', 'சீட்டு மதிப்பு'), rupees(g.group.valuePaise))}
        {fact(L('Months (divisor)', 'மாதங்கள் (வகுத்தி)'), g.group.months)}
        {fact(L('Base instalment', 'அடிப்படைத் தவணை'), rupees(g.basePaise), `${rupees(g.group.valuePaise)} ÷ ${g.group.months}`)}
      </dl>
      <dl className="mpb-sums">
        {fact(L('Net due to date', 'இதுவரை நிகரத் தவணை'), rupees(T.duePaise))}
        {fact(L('Total net paid', 'மொத்தம் செலுத்தியது'), rupees(g.paidPaise), g.advancePaise > 0 && L(`${rupees(g.advancePaise)} of it is an advance`, `இதில் ${rupees(g.advancePaise)} முன்பணம்`))}
        {fact(L('Total dividend saved', 'மொத்த ஈவு'), rupees(g.dividendPaise))}
        <div className={g.shortPaise > 0 ? 'owes' : 'clear'}><dt>{L('Balance overdue', 'நிலுவை')}</dt><dd>{rupees(g.shortPaise)}{g.lateFeePaise > 0 && <small>{L(`+ late fee ${rupees(g.lateFeePaise)} if paid today`, `இன்று செலுத்தினால் + தாமதக் கட்டணம் ${rupees(g.lateFeePaise)}`)}</small>}</dd></div>
      </dl>
      <table className="mpb-table">
        <thead><tr><th>{L('Month', 'மாதம்')}</th><th>{L('Auction date', 'ஏல தேதி')}</th><th className="r">{L('Base share', 'அடிப்படைப் பங்கு')}</th><th className="r">{L('Dividend (−)', 'ஈவு (−)')}</th><th className="r">{L('Net payable', 'நிகரத் தவணை')}</th><th className="r">{L('Paid', 'செலுத்தியது')}</th><th>{L('Voucher # / Mode', 'ரசீது எண் / முறை')}</th><th>{L('Status', 'நிலை')}</th></tr></thead>
        <tbody>{rows.map(m => { const final = isFinal(m), [tone, label] = pill[m.state];
          return <tr key={m.month} className={final ? undefined : 'later'}>
            <td><b>{L(`Month ${pad(m.month)}`, `மாதம் ${pad(m.month)}`)}</b></td><td className="n">{dateText(m.date)}</td><td className="r">{m.spare ? '—' : rupees(m.basePaise)}</td>
            <td className="r">{!final || m.spare ? '—' : m.dividendPaise > 0 ? `−${rupees(m.dividendPaise)}` : rupees(0)}</td><td className="r"><b>{m.spare ? '—' : rupees(m.duePaise)}</b>{!final && !m.spare && '*'}</td>
            <td className="r">{m.paidPaise ? rupees(m.paidPaise) : '—'}{m.late.chargedPaise > 0 && <small>{L(`+ late fee ${rupees(m.late.chargedPaise)}`, `+ தாமதக் கட்டணம் ${rupees(m.late.chargedPaise)}`)}</small>}</td>
            <td className="v"><Vouchers L={L} entries={m.entries} /></td>
            <td><span className={'mpb-st ' + tone}>{m.spare ? L('Spare place', 'காலி இடம்') : label}</span>{m.shortPaise > 0 && m.paidPaise > 0 && <small>{L(`${rupees(m.shortPaise)} left`, `${rupees(m.shortPaise)} பாக்கி`)}</small>}{!final && m.paidPaise > 0 && <small>{L('Paid ahead', 'முன்பணம்')}</small>}</td></tr>; })}</tbody>
        <tfoot><tr><td colSpan="2">{L(`Finalized months: ${finalized} of ${g.group.months}`, `முடிவான மாதங்கள்: ${finalized} / ${g.group.months}`)}</td><td className="r">{rupees(T.basePaise)}</td><td className="r">{T.dividendPaise > 0 ? '−' : ''}{rupees(T.dividendPaise)}</td><td className="r">{rupees(T.duePaise)}</td><td className="r">{rupees(T.paidPaise)}</td><td colSpan="2">{g.shortPaise > 0 ? `${L('Overdue', 'நிலுவை')} ${rupees(g.shortPaise)}` : L('Nothing overdue', 'நிலுவை இல்லை')}</td></tr>
          {laterPaidPaise > 0 && <tr className="more"><td colSpan="5">{L('Paid ahead for months not finalized', 'முடிவாகாத மாதங்களுக்கு முன்பணம்')}</td><td className="r">{rupees(laterPaidPaise)}</td><td colSpan="2" /></tr>}</tfoot>
      </table>
      <div className="mpb-end">
        <p><b>{member.name} · {g.group.name} ({g.group.number}) · {dateText(today)}.</b> {L(`Dividend = (auction − commission) ÷ ${g.group.months} months, taken off the same month's share.`, `ஈவு = (ஏலம் − கமிஷன்) ÷ ${g.group.months} மாதங்கள், அதே மாதத் தவணையில் கழிக்கப்படும்.`)}{finalized < g.group.months && ` ${L('* Full share: the dividend is known once that month’s auction is recorded, and the month is not in the totals.', '* முழு பங்கு: அந்த மாத ஏலம் பதிவான பிறகே ஈவு தெரியும்; மொத்தத்தில் சேரவில்லை.')}`}</p>
        <div className="mpb-sign">{[L('Member', 'உறுப்பினர்'), L('Cashier', 'காசாளர்'), L('Foreman', 'ஃபோர்மேன்')].map(x => <div key={x}>{x}</div>)}</div>
      </div>
    </article>
  );
}

// The A4 sheets over the screen, one page (or more) for each member's group, and the button that prints them. While it is open only the sheets go to the printer.
// book and groupId: the passbook already on the screen; or people: rows of the dues list, whose books are loaded here. onlyDues: of each member, only the groups with something to
// pay. list: prints the dues list itself, one table, in place of the statements.
export default function PassbookPrint({ L, business, book = null, groupId = '', people = null, onlyDues = false, list = null, onClose }) {
  const [state, setState] = useState({ books: book ? [book] : null, failed: [] }), [done, setDone] = useState(0), [turn, setTurn] = useState(0), [zoom, setZoom] = useState(1), [listNote, setListNote] = useState('');
  const box = useRef(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (book) return undefined;
    let live = true;
    setState({ books: null, failed: [] }); setDone(0);
    loadBooks(people, id => api(`/chit/members/${encodeURIComponent(id)}/passbook`), n => live && setDone(n), 4, () => live).then(x => live && setState(x));
    return () => { live = false; };
  }, [turn]); // eslint-disable-line react-hooks/exhaustive-deps
  const sheets = useMemo(() => (state.books || []).flatMap(b => groupsToPrint(b.groups, { groupId, onlyDues }).map(g => ({ b, g }))), [state.books, groupId, onlyDues]);
  // The paper's own page and margins (a style with data-print-page also keeps utils/printFit.js away), and the page behind left out of the print.
  useEffect(() => {
    const s = document.createElement('style'), back = document.activeElement;
    s.setAttribute('data-print-page', 'A4 portrait'); s.textContent = PAGE;
    document.head.appendChild(s); document.body.classList.add('mpb-open'); box.current?.focus();
    const key = e => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', key);
    return () => { s.remove(); document.body.classList.remove('mpb-open'); window.removeEventListener('keydown', key); back?.focus?.(); };
  }, []);
  // The file name the browser offers for the PDF is the page's title.
  const first = sheets[0], fileName = !first ? '' : sheets.length === 1 ? `Passbook ${first.b.member.name} ${first.g.group.number} ${dateText(first.b.today)}` : `Passbooks ${dateText(first.b.today)}`;
  useEffect(() => { if (!fileName) return undefined; const was = document.title; document.title = fileName.replace(/[\\/:*?"<>|]+/g, '-'); return () => { document.title = was; }; }, [fileName]);
  useLayoutEffect(() => {   // on a phone the sheet is made smaller to fit the screen; the print is always full size
    const fit = () => box.current && setZoom(Math.min(1, (box.current.clientWidth - 24) / PAPER));
    fit(); window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  const printList = async () => { setListNote(''); try { await list(); } catch (e) { setListNote(e.message); } };
  return createPortal(
    <div className="mpb-root" role="dialog" aria-modal="true" aria-label={L('Printable passbook', 'அச்சிடும் பாஸ்புக்')} tabIndex={-1} ref={box}>
      <div className="mpb-bar no-print">
        <div><b>{L('Passbook statement', 'பாஸ்புக் அறிக்கை')}</b><span role="status">{!state.books ? L(`Loading ${done} of ${people.length}…`, `ஏற்றுகிறது ${done} / ${people.length}…`) : L(`${sheets.length} statement${sheets.length === 1 ? '' : 's'} · A4`, `${sheets.length} அறிக்கை · A4`)}</span></div>
        <div className="mpb-acts">{list && <button type="button" className="btn mpb-plain" onClick={printList}>{L('Dues list only', 'நிலுவை பட்டியல் மட்டும்')}</button>}
          <button type="button" className="btn mpb-plain" onClick={onClose}>{L('Close', 'மூடு')}</button>
          <button type="button" className="btn pri" disabled={!sheets.length} onClick={() => window.print()}>{L('Print / Save as PDF', 'அச்சிடு / PDF சேமி')}</button></div>
      </div>
      {listNote && <p className="alert no-print" role="alert">{listNote}</p>}
      {state.failed.length > 0 && <div className="alert no-print mpb-failed" role="alert">{L(`Not loaded, so not in this print: ${state.failed.map(x => x.name).join(', ')}.`, `ஏற்றப்படவில்லை, இந்த அச்சில் இல்லை: ${state.failed.map(x => x.name).join(', ')}.`)} <button type="button" className="btn sm" onClick={() => setTurn(t => t + 1)}>{L('Try again', 'மீண்டும் முயற்சி')}</button></div>}
      {state.books && !sheets.length && !state.failed.length && <p className="mpb-none no-print">{L('There is no passbook to print.', 'அச்சிட பாஸ்புக் எதுவும் இல்லை.')}</p>}
      <div className="mpb-pages" style={{ zoom }}>{sheets.map(({ b, g }) => <PrintableMemberPassbook key={b.member.id + g.group.id} L={L} business={business} book={b} g={g} />)}</div>
    </div>, document.body);
}
