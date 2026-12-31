import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import ExportBar from '../chit/ExportBar.jsx';
import { plOf } from './ledger.js';
import { PL_TEXT, dateText, filterText, inr } from './text.js';
import { Fig } from './bits.jsx';
import Records from './Records.jsx';
import Period, { thisYear } from './Period.jsx';

// What both businesses earned and spent in a period, side by side. Chit is the Profit & Company Fund's figures by date, Finance its own Profit and loss.
export default function ProfitLoss({ L, f, today }) {
  const [range, setRange] = useState(() => thisYear(today)), [basis, setBasis] = useState('earned'), [d, setD] = useState(null), [error, setError] = useState('');
  useEffect(() => { let live = true; if (range.from <= range.to) api(`/client-ledger/pl?from=${range.from}&to=${range.to}`).then(r => { if (live) { setD(r); setError(''); } }).catch(e => live && setError(e.message)); return () => { live = false; }; }, [range]);
  const v = d && plOf(d, f, basis), names = PL_TEXT(L), head = { chit: L('Chit', 'சீட்டு'), finance: L('Finance', 'நிதி'), shared: L('Common', 'பொது') }, one = v && v.cols.length === 1, incomeText = L('Total company income', 'நிறுவனத்தின் மொத்த வருமானம்'), netText = f === 'all' ? L('Combined net profit', 'மொத்த நிகர லாபம்') : f === 'chit' ? L('Chit net profit', 'சீட்டு நிகர லாபம்') : L('Finance net profit', 'நிதி நிகர லாபம்');
  const blocked = d && [...(f !== 'chit' && !d.finance ? [L('Finance profit needs the permission “Finance: reports and exports”.', 'நிதி லாபத்துக்கு “நிதி அறிக்கைகள்” அனுமதி தேவை.')] : []), ...(!d.shared ? [L('Expenses from the Expenses menu need the Expenses permission, so they are not in this total.', 'செலவுகள் பகுதிக்கு அனுமதி இல்லாததால் அவை இதில் சேரவில்லை.')] : [])];
  const cells = r => <>{v.cols.map(k => <td key={k} data-label={head[k]}>{r[k] ? inr(r[k]) : '—'}</td>)}{!one && <td data-label={L('All', 'அனைத்தும்')}><b>{r.all ? inr(r.all) : '—'}</b></td>}</>;
  const row = (r, label, cls) => <tr key={r.key || label} className={cls}><td className="db-name">{label}{r.detail && r.detail.length > 0 && <div className="sub">{r.detail.join(', ')}</div>}</td>{cells(r)}</tr>;
  const table = () => { const en = PL_TEXT(x => x), H = { chit: 'Chit', finance: 'Finance', shared: 'Common' }, line = (label, r) => [label, ...v.cols.map(k => r[k]), ...(one ? [] : [r.all])];
    return { title: `Total income and profit and loss: ${filterText(x => x, f)}`, subtitle: `${dateText(d.from)} to ${dateText(d.to)}${v.cols.includes('finance') ? ` · Finance interest ${basis}` : ''}`, columns: [{ label: 'Item' }, ...v.cols.map(k => ({ label: H[k], money: true })), ...(one ? [] : [{ label: 'All', money: true }])],
      rows: [...v.income.map(r => line(en[r.key], r)), line('Total company income', v.totalIncome), ...v.more.map(r => line('Add: ' + en[r.key], r)), ...v.costs.map(r => line('Less: ' + en[r.key], r)), line('Total expenses', v.totalCosts)], foot: line(f === 'all' ? 'Combined net profit' : 'Net profit', v.net) }; };
  return <>
    <Period L={L} today={today} range={range} onRange={setRange} />
    {error && <p className="alert" role="alert">{error}</p>}
    {!v ? !error && <div className="panel"><p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p></div> : <>
      {blocked.map(t => <p key={t} className="cl-ask">{t}</p>)}
      {v.cols.length > 0 && <>
      <div className="tiles">
        <Fig label={incomeText} value={v.totalIncome.all} sub={v.cols.length > 1 && !v.cols.every(k => k === 'shared') ? v.cols.filter(k => k !== 'shared').map(k => `${head[k]} ${inr(v.totalIncome[k])}`).join(' · ') : ''} />{v.totalMore.all !== 0 && <Fig label={L('Other chit income', 'மற்ற சீட்டு வருமானம்')} value={v.totalMore.all} />}<Fig label={L('Expenses', 'செலவுகள்')} value={v.totalCosts.all} sub={!one && v.cols.includes('shared') ? `${head.shared} ${inr(v.totalCosts.shared)}` : ''} />
        <Fig label={netText} value={v.net.all} tone={v.net.all < 0 ? 'neg' : 'pos'} />
      </div>
      <div className="panel"><div className="cl-bar"><h2>{L('Total income and profit & loss', 'மொத்த வருமானம், லாபம் & நஷ்டம்')}</h2>
        {v.cols.includes('finance') && <div className="filters seg no-print" role="group" aria-label={L('Finance interest', 'நிதி வட்டி')}>{[['earned', L('Interest charged', 'விதித்த வட்டி')], ['received', L('Interest received', 'பெற்ற வட்டி')]].map(([k, t]) => <button type="button" className="btn" key={k} aria-pressed={basis === k} onClick={() => setBasis(k)}>{t}</button>)}</div>}<ExportBar L={L} make={table} /></div>
        <div className="scroll db-cardrows cl-pl"><table><thead><tr><th>{L('Item', 'விவரம்')}</th>{v.cols.map(k => <th key={k}>{head[k]}</th>)}{!one && <th>{L('All', 'அனைத்தும்')}</th>}</tr></thead>
          <tbody><tr className="cl-part"><td className="db-name" colSpan={v.cols.length + 2}>{L('Income', 'வருமானம்')}</td></tr>{v.income.map(r => row(r, names[r.key]))}{row(v.totalIncome, incomeText, 'cl-sum')}{v.more.length > 0 && <tr className="cl-part"><td className="db-name" colSpan={v.cols.length + 2}>{L('Add: other chit income', 'கூட்டுக: மற்ற சீட்டு வருமானம்')}</td></tr>}{v.more.map(r => row(r, names[r.key]))}
            <tr className="cl-part"><td className="db-name" colSpan={v.cols.length + 2}>{L('Less: expenses', 'கழிக்க: செலவுகள்')}</td></tr>{v.costs.map(r => row(r, names[r.key]))}{row(v.totalCosts, L('Total expenses', 'மொத்தச் செலவு'), 'cl-sum')}</tbody>
          <tfoot>{row(v.net, netText, 'cl-sum')}</tfoot></table></div>
        <ul className="cl-how">{v.cols.includes('chit') && <li>{L('Chit commission counts on the auction date. The Chit income lines, less bad debt, come to the same total as Profit & Company Fund.', 'சீட்டு கமிஷன் ஏல தேதியில் சேரும். சீட்டு வரிகள் லாபம் & நிறுவன நிதி பக்கத்தின் மொத்தத்துடன் பொருந்தும்.')}</li>}
          {v.cols.includes('finance') && <li>{L(`Finance interest is after discounts${d.finance.waivedPaise ? ` (${inr(d.finance.waivedPaise)} in this period)` : ''}, the same as the Finance Profit and loss report. That report does not have the Expenses menu entries marked Finance.`, `நிதி வட்டி தள்ளுபடி${d.finance.waivedPaise ? ` (${inr(d.finance.waivedPaise)})` : ''} கழித்தது; நிதி லாப நஷ்ட அறிக்கையுடன் பொருந்தும்.`)}</li>}
          {d.shared && f === 'all' && <li>{L('Common: expenses shared by both. In the Expenses menu choose Chit, Finance or Common for each one. Cash Management expenses, interest paid to investors, and those entered before this choice, are Common.', 'பொது: இரண்டுக்கும் பொதுவான செலவுகள். செலவுகள் பகுதியில் ஒவ்வொன்றுக்கும் சீட்டு, நிதி அல்லது பொது எனத் தேர்ந்தெடுக்கவும். பண நிர்வாகச் செலவுகளும், முதலீட்டாளர் வட்டியும், பழைய செலவுகளும் பொது.')}</li>}
          {v.commonPaise > 0 && <li>{L(`Common expenses of ${inr(v.commonPaise)} are not taken off here. They count under All.`, `பொதுச் செலவுகள் ${inr(v.commonPaise)} இங்கே கழிக்கப்படவில்லை; “அனைத்தும்”-இல் சேரும்.`)}</li>}
          <li>{L('An expense goes under agent commissions, salaries, bank charges or bad debt by the words in its category.', 'செலவு வகையின் பெயரைப் பொறுத்து முகவர் கமிஷன், சம்பளம், வங்கிக் கட்டணம் அல்லது வராக்கடனில் சேரும்.')}</li></ul></div></>}</>}
    {d && <Records L={L} f={f} range={range} turn={d} />}
  </>;
}
