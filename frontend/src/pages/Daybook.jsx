import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { setBusiness, printPage, tableHtml } from '../chit/exportTable.js';
import { dateText, exportTable, inr, reportCsv } from '../finance/fin.js';
import { DataTable, ErrorBox, FinHead, Loading, useLoad } from '../finance/ui.jsx';
import { setFinLang } from '../finance/i18n.js';
import Dates from '../investors/Dates.jsx';
import { download } from '../utils/format.js';
import EntryForm from '../daybook/EntryForm.jsx';
import { MODULES, OUTWARD, headsFor, VARAVU, gather, modeText, moduleText, particulars, split } from '../daybook/heads.js';

const signed = p => (p < 0 ? '−' : p > 0 ? '+' : '') + inr(Math.abs(p));
const NONE = '-';   // the lines with no ledger head, in the head filter

// The cash and the bank / UPI part of a total, as rows of a table of four columns.
function SplitRows({ L, by }) {
  const tone = p => 'r num ' + (p < 0 ? 'neg' : p > 0 ? 'pos' : '');
  return <>{by.rows.map(r => <tr key={r.key} className="db-part"><td>{L(r.en, r.ta)}</td><td className="r num">{inr(r.inPaise)}</td><td className="r num">{inr(r.outPaise)}</td><td className={tone(r.netPaise)}>{signed(r.netPaise)}</td></tr>)}
    {by.after && by.after.map(([en, ta, p]) => <tr key={en} className="db-part db-after"><td colSpan={3}>{L(en, ta)}</td><td className={tone(p)}>{signed(p)}</td></tr>)}</>;
}

// The chit groups whose collections go under 02ND Chit.
function SecondChit({ ctx, groups, second, onSaved }) {
  const { L } = ctx, [on, setOn] = useState(() => new Set(second)), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const flip = id => setOn(s => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const save = async e => { e.preventDefault(); setBusy(true); setErr(''); try { await api('/expenses/daybook/second', 'PUT', { groupIds: [...on] }); ctx.toast(L('Saved', 'சேமிக்கப்பட்டது')); onSaved(); ctx.closeSheet(); } catch (x) { setErr(x.message); setBusy(false); } };
  return <form className="fsheet" onSubmit={save}><h2>{L('Groups under 02ND Chit', '02ND Chit குழுக்கள்')}</h2>
    <p className="sub">{L('Collections of the ticked groups show under 02ND Chit. All other groups show under V-CHIT. This changes this report only.', 'தேர்ந்த குழுக்களின் வசூல் 02ND Chit-ல் வரும். மற்றவை V-CHIT-ல். இந்த அறிக்கையை மட்டும் மாற்றும்.')}</p>
    {!groups.length ? <p>{L('No chit groups yet.', 'சீட்டு குழுக்கள் இல்லை.')}</p> : <div className="db-groups">{groups.map(g => <label key={g.id} className="iv-check"><input type="checkbox" checked={on.has(g.id)} onChange={() => flip(g.id)} /><span>{g.name} <small className="sub">{g.number}</small></span></label>)}</div>}
    {err && <div className="alert" role="alert">{err}</div>}
    <div className="acts"><button className="btn pri" disabled={busy}>{L('Save', 'சேமி')}</button><button type="button" className="btn fquiet" onClick={ctx.closeSheet}>{L('Cancel', 'ரத்து')}</button></div></form>;
}

// Who typed it in, who approved it (when someone else did) and who corrected it last.
const whoText = (L, w) => [L(`Entered by ${w.by}`, `பதிந்தவர் ${w.by}`), w.approved && w.approved !== w.by && L(`approved by ${w.approved}`, `ஒப்புதல் ${w.approved}`), w.edited && L(`corrected by ${w.edited}`, `திருத்தியவர் ${w.edited}`)].filter(Boolean).join(' · ');

// Varavu (Inwards) & Outward Report (/expenses): all the money in and out under the office's ledger heads (GET /expenses/daybook), and the entries typed here.
export default function Daybook({ ctx }) {
  setFinLang(ctx.lang); setBusiness(ctx.data.settings.business);
  const { L } = ctx, day = ctx.data.today, [range, setRange] = useState({ from: day, to: day }), [module, setModule] = useState('all'), [code, setCode] = useState(''), [each, setEach] = useState(false);
  const { data, error, loading, reload } = useLoad(() => api(`/expenses/daybook?from=${range.from}&to=${range.to}`), [range.from, range.to]), may = data ? data.may : {};
  const match = useMemo(() => (data ? data.lines : []).filter(l => (module === 'all' || l.module === module) && (!code || (code === NONE ? !l.code : l.code === code))), [data, module, code]);
  const rows = useMemo(() => (each ? match : gather(match)).map(l => ({ ...l, inPaise: l.dir === 'in' ? l.amountPaise : null, outPaise: l.dir === 'out' ? l.amountPaise : null })), [match, each]);
  const filtered = module !== 'all' || !!code, allBy = useMemo(() => split(data ? data.lines : []), [data]), by = useMemo(() => split(match), [match]);
  const add = f => match.filter(f).reduce((t, l) => t + l.amountPaise, 0), totals = { inPaise: add(l => l.counts && l.dir === 'in'), outPaise: add(l => l.counts && l.dir === 'out') };
  const moved = add(l => l.transfer && !l.pending), waiting = add(l => l.pending), chits = match.filter(l => l.auto && !l.gross && ['V-CHIT', '02ND Chit'].includes(l.code)).length > 1;
  const open = (dir, edit, expense) => ctx.openSheet(<EntryForm ctx={ctx} dir={dir} may={may} edit={edit} expense={expense} onSaved={reload} />);
  const change = async l => {
    if (l.source === 'cash_txn') { open(l.dir, l); return; }
    try { const x = (await api(`/expenses?from=${l.date}&to=${l.date}`)).expenses.find(e => e.id === l.sourceId); if (x) open('out', { ...l, party: x.payee, note: x.note }, x); else reload(); } catch (e) { ctx.toast(e.message); }
  };
  const editable = l => !l.auto && !(may.counter && l.date !== day) && (l.source === 'expense' ? may.expense : may.correct);
  const tag = l => (l.pending ? L('Waiting for approval', 'ஒப்புதலுக்காக') : l.transfer ? L('Not in the total', 'மொத்தத்தில் இல்லை') : '');

  // Paper and CSV, in English as the other reports. What is not in the totals has its own column, so each column adds up to its total.
  const about = [`${dateText(range.from)} to ${dateText(range.to)}`, module !== 'all' && moduleText(x => x, module), code && (code === NONE ? 'No ledger head' : code)].filter(Boolean).join(' · '), title = 'Varavu (Inwards) & Outward Report', off = rows.some(l => !l.counts);
  const report = () => ({ title, columns: [{ key: 'date', label: 'Date' }, { key: 'code', label: 'Ledger head' }, { key: 'module', label: 'Module' }, { key: 'party', label: 'Party' }, { key: 'details', label: 'Details' }, { key: 'mode', label: 'Mode' }, { key: 'inPaise', label: 'Varavu', type: 'money' }, { key: 'outPaise', label: 'Outward', type: 'money' }, ...(off ? [{ key: 'offPaise', label: 'Not in total', type: 'money' }] : [])],
    totals, rows: rows.map(l => { const en = x => x, [a, b] = particulars(en, l), [party, details] = l.gross ? [l.party, `${a} · ${b}`] : [a, b]; return { date: dateText(l.date), code: l.code || 'No head', module: moduleText(en, l.module), party, details: [details, l.pending && 'waiting for approval'].filter(Boolean).join(' · '), mode: modeText(en, l.mode), inPaise: l.counts ? l.inPaise : null, outPaise: l.counts ? l.outPaise : null, offPaise: l.counts ? null : l.amountPaise }; }) });
  const partRows = s => [...s.rows.map(r => [r.en, r.inPaise, r.outPaise, r.netPaise]), ...(s.after || []).map(([en, , p]) => [en, null, null, p])];
  // The CSV ends with the same split, under the total's own columns.
  const csv = () => { const r = report(), at = r.columns.findIndex(c => c.key === 'inPaise'), blank = Array(at - 1).fill(''), rs = p => (p == null ? '' : (p / 100).toFixed(2));
    return [reportCsv(r), ...by.rows.map(x => [x.en, ...blank, rs(x.inPaise), rs(x.outPaise)]), ...(by.after || []).map(([en, , p]) => [en, ...blank, ...(p < 0 ? ['', rs(-p)] : [rs(p), ''])])].map(x => (typeof x === 'string' ? x : x.map(v => `"${v}"`).join(','))).join('\r\n'); };
  const print = () => {
    const sum = { title: 'By module', columns: [{ label: 'Module' }, { label: 'Varavu', money: true }, { label: 'Outward', money: true }, { label: 'Net', money: true }], rows: data.rows.map(r => [moduleText(x => x, r.module), r.inPaise, r.outPaise, r.netPaise]), foot: ['Total', data.total.inPaise, data.total.outPaise, data.total.netPaise] };
    const parts = tableHtml({ ...sum, columns: [{ label: 'Cash and bank' }, ...sum.columns.slice(1)], rows: partRows(by), foot: null }, true);
    // On paper the module is left out: the details name it, and they get its room.
    const r = report(), main = exportTable({ ...r, columns: r.columns.filter(c => c.key !== 'module') }, about, { big: true });
    main.columns[1].nowrap = main.columns[4].nowrap = main.columns[3].wide = true;
    printPage(title, !filtered && data.all ? tableHtml({ ...sum, title, subtitle: about }) + parts + tableHtml(main, true) : tableHtml(main) + parts, { big: true });
  };
  const heads = (label, list) => <optgroup label={label}>{list.map(([c, en, ta]) => <option key={c} value={c}>{c} — {L(en, ta)}</option>)}</optgroup>;
  const cols = [
    { key: 'date', label: L('Date', 'தேதி'), type: 'date' },
    { key: 'code', label: L('Ledger head & module', 'தலைப்பு & பிரிவு'), render: l => <><b className="db-code">{l.code || '–'}</b><div><span className={'cm-tag m-' + (l.module || 'none')}>{moduleText(L, l.module)}</span></div></> },
    { key: 'party', label: L('Particulars', 'விவரம்'), wide: true, render: l => { const [a, b] = particulars(L, l), t = tag(l); return <><b>{a}</b>{b && <div className="sub">{b}</div>}{l.who && l.who.by && <div className="sub">{whoText(L, l.who)}</div>}{t && <span className="fbadge mute">{t}</span>}</>; } },
    { key: 'mode', label: L('Mode', 'முறை'), render: l => modeText(L, l.mode) },
    { key: 'inPaise', label: L('Varavu (in)', 'வரவு'), type: 'money', render: l => (l.inPaise == null ? '–' : l.counts ? <b className="pos">{inr(l.inPaise)}</b> : <span className="sub">{inr(l.inPaise)}</span>) },
    { key: 'outPaise', label: L('Outward', 'செலவு'), type: 'money', render: l => (l.outPaise == null ? '–' : l.counts ? <b className="neg">{inr(l.outPaise)}</b> : <span className="sub">{inr(l.outPaise)}</span>) },
    ...(match.some(editable) ? [{ key: 'a', label: '', nosort: true, render: l => (editable(l) ? <button type="button" className="btn sm fquiet" onClick={() => change(l)}>{L('Edit', 'திருத்து')}</button> : '') }] : [])];
  return (
    <div className="fin db">
      <FinHead title={L('Varavu & Outward Report', 'வரவு & செலவு அறிக்கை')} sub={may.counter ? L('The day-to-day money in and out typed in by hand, by ledger head. You add entries for today.', 'கையால் பதிந்த தினசரி வரவு செலவு. இன்றைய தேதிக்குப் பதியலாம்.') : L('All money in and out, by ledger head. Chit, Finance, Investor and Property entries come by themselves.', 'கணக்குத் தலைப்பு வாரியாக வரவும் செலவும். சீட்டு, நிதி, முதலீட்டாளர், சொத்து பதிவுகள் தானாக வரும்.')}>
        {may.cash && <button type="button" className="btn db-in" onClick={() => open('in')}>{L('+ Add Varavu (Inward)', '+ வரவு சேர்')}</button>}
        {(may.cash || may.expense) && <button type="button" className="btn pri" onClick={() => open('out')}>{L('+ Add Outward / Expense', '+ செலவு சேர்')}</button>}</FinHead>
      <div className="iv-filter"><Dates L={L} today={day} range={range} onRange={setRange} first={[L('Today', 'இன்று'), { from: day, to: day }]} />
        <div className="iv-acts"><button type="button" className="btn fquiet" disabled={!rows.length} onClick={print}>{L('Print', 'அச்சிடு')}</button><button type="button" className="btn fquiet" disabled={!rows.length} onClick={() => download(`varavu-outward-${range.from}-to-${range.to}.csv`, csv(), 'text/csv;charset=utf-8')}>{L('Export Excel (.csv)', 'Excel (.csv)')}</button></div></div>
      <ErrorBox error={error} retry={reload} />
      {!data ? loading && <Loading /> : <>
        {data.all ? <div className="panel db-sum"><div className="scroll"><table>
          <thead><tr><th>{L('Module', 'பிரிவு')}</th><th className="r">{L('Total Varavu (in)', 'மொத்த வரவு')}</th><th className="r">{L('Total Outward', 'மொத்த செலவு')}</th><th className="r">{L('Net cash flow', 'நிகரம்')}</th></tr></thead>
          <tbody>{data.rows.map(r => <tr key={r.module}><td><b>{moduleText(L, r.module)}</b></td><td className="r num">{inr(r.inPaise)}</td><td className="r num">{inr(r.outPaise)}</td><td className={'r num ' + (r.netPaise < 0 ? 'neg' : r.netPaise > 0 ? 'pos' : '')}><b>{signed(r.netPaise)}</b></td></tr>)}</tbody>
          <tfoot><tr><td>{L('Total', 'மொத்தம்')}</td><td className="r num">{inr(data.total.inPaise)}</td><td className="r num">{inr(data.total.outPaise)}</td><td className={'r num ' + (data.total.netPaise < 0 ? 'neg' : 'pos')}>{signed(data.total.netPaise)}</td></tr><SplitRows L={L} by={allBy} /></tfoot></table></div></div>
          : !may.counter && <p className="sub">{L('Your login shows the expenses only. The rest needs the Cash Management permission.', 'உங்கள் கணக்கில் செலவுகள் மட்டும் தெரியும். மற்றவைக்குப் பண நிர்வாக அனுமதி தேவை.')}</p>}
        <div className="db-bar">
          {data.all && <div className="filters seg" role="group" aria-label={L('Module', 'பிரிவு')}>{[['all', L('All', 'அனைத்தும்')], ...MODULES.filter(m => m[0] || data.lines.some(l => !l.module)).map(m => [m[0], L(m[1], m[2])])].map(([k, t]) => <button key={k} type="button" aria-pressed={module === k} onClick={() => { setModule(k); setCode(''); }}>{t}</button>)}</div>}
          <div className="iv-filter"><label>{L('Ledger Code', 'கணக்குக் குறியீடு')}<select value={code} onChange={e => { setCode(e.target.value); setModule('all'); }}><option value="">{L('All ledger codes', 'அனைத்துக் குறியீடுகள்')}</option>{(data.all || may.counter) && heads(L('Varavu (in)', 'வரவு'), headsFor(may, VARAVU))}{heads(L('Outward', 'செலவு'), headsFor(may, OUTWARD))}<option value={NONE}>{L('No ledger head', 'தலைப்பு இல்லை')}</option></select></label>
            {chits && <label className="iv-check db-each"><input type="checkbox" checked={each} onChange={e => setEach(e.target.checked)} />{L('Show every chit receipt', 'ஒவ்வொரு சீட்டு ரசீதும்')}</label>}
            {may.second && <button type="button" className="btn fquiet" onClick={() => ctx.openSheet(<SecondChit ctx={ctx} groups={data.groups} second={data.second} onSaved={reload} />)}>{L('Set 02ND Chit groups', '02ND Chit குழுக்கள்')}</button>}
            {may.expense && <Link className="btn fquiet" to="/expenses/list">{L('Expenses list', 'செலவுப் பட்டியல்')}</Link>}</div>
        </div>
        <DataTable rows={rows} columns={cols} totals={totals} pageSize={50} empty={L('No money in or out on these dates.', 'இந்தத் தேதிகளில் வரவு செலவு இல்லை.')} />
        {(filtered || !data.all) && rows.length > 0 && <div className="panel db-sum"><div className="scroll"><table><thead><tr><th>{L('Total of this list', 'இந்தப் பட்டியலின் மொத்தம்')}</th><th className="r">{L('Varavu (in)', 'வரவு')}</th><th className="r">{L('Outward', 'செலவு')}</th><th className="r">{L('Net', 'நிகரம்')}</th></tr></thead>
          <tbody><SplitRows L={L} by={by} /></tbody></table></div></div>}
        {(moved > 0 || waiting > 0) && <p className="sub">{[moved > 0 && L(`Cash ↔ bank transfers of ${inr(moved)} are listed but not added: the money only changed place.`, `ரொக்கம் ↔ வங்கி மாற்றம் ${inr(moved)} மொத்தத்தில் சேராது.`), waiting > 0 && L(`${inr(waiting)} waits for approval in Cash Management.`, `${inr(waiting)} பண நிர்வாகத்தில் ஒப்புதலுக்காக உள்ளது.`)].filter(Boolean).join(' ')}</p>}
      </>}
    </div>
  );
}
