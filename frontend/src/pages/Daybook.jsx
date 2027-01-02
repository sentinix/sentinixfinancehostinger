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
import { MODULES, OUTWARD, headRows, headsFor, headText, VARAVU, gather, modeText, moduleText, particulars, plParts, plText, split } from '../daybook/heads.js';

const signed = p => (p < 0 ? '−' : p > 0 ? '+' : '') + inr(Math.abs(p));
const NONE = '-';   // the lines with no ledger head, in the head filter

// The cash and the bank / UPI part of a total, as rows of a table of four columns.
function SplitRows({ L, by }) {
  return <>{by.rows.map(r => <tr key={r.key} className="db-part"><td>{L(r.en, r.ta)}</td><td className="r num">{inr(r.inPaise)}</td><td className="r num">{inr(r.outPaise)}</td><td className={tone(r.netPaise)}>{signed(r.netPaise)}</td></tr>)}
    {by.after && by.after.map(([en, ta, p]) => <tr key={en} className="db-part db-after"><td colSpan={3}>{L(en, ta)}</td><td className={tone(p)}>{signed(p)}</td></tr>)}</>;
}

const tone = p => 'r num ' + (p < 0 ? 'neg' : p > 0 ? 'pos' : '');
// Every ledger head on its own row under its module, then the total and how the money moved.
function HeadTable({ L, data, by, every, onEvery }) {
  const groups = headRows(data.rows, every, data.may), cell = p => (p ? inr(p) : '–');
  return <div className="panel db-sum"><div className="cl-bar"><h2>{L('By ledger code', 'கணக்குக் குறியீடு வாரியாக')}</h2><label className="iv-check db-every"><input type="checkbox" checked={every} onChange={e => onEvery(e.target.checked)} />{L('Show all codes (including ₹0)', 'எல்லாக் குறியீடுகளும் (₹0 உட்பட)')}</label></div>
    <div className="scroll"><table>
      <thead><tr><th>{L('Ledger code', 'கணக்குக் குறியீடு')}</th><th className="r">{L('Total Varavu (in)', 'மொத்த வரவு')}</th><th className="r">{L('Total Outward', 'மொத்த செலவு')}</th><th className="r">{L('Net flow', 'நிகரம்')}</th></tr></thead>
      {groups.map(([m, rows]) => <tbody key={m || 'none'}><tr className="db-mod"><th colSpan={4} scope="rowgroup"><span className={'cm-tag m-' + (m || 'none')}>{moduleText(L, m)}</span></th></tr>
        {rows.map(r => <tr key={r.code} className={r.off ? 'db-off' : ''}><td><b>{r.code || '–'}</b><div className="sub">{headText(L, r.code)}{r.adjustedPaise > 0 && L(` · includes ${inr(r.adjustedPaise)} adjusted from prize`, ` · பரிசில் சரிக்கட்டிய ${inr(r.adjustedPaise)} உட்பட`)}{r.off && L(' · not in the total', ' · மொத்தத்தில் இல்லை')}</div></td>
          <td className="r num">{cell(r.inPaise)}</td><td className="r num">{cell(r.outPaise)}</td><td className={r.off ? 'r num' : tone(r.netPaise)}>{r.off ? '–' : <b>{signed(r.netPaise)}</b>}</td></tr>)}</tbody>)}
      {!groups.length && <tbody><tr><td colSpan={4} className="sub">{L('No money in or out on these dates.', 'இந்தத் தேதிகளில் வரவு செலவு இல்லை.')}</td></tr></tbody>}
      <tfoot><tr><td>{L('Total', 'மொத்தம்')}</td><td className="r num">{inr(data.total.inPaise)}</td><td className="r num">{inr(data.total.outPaise)}</td><td className={tone(data.total.netPaise)}>{signed(data.total.netPaise)}</td></tr><SplitRows L={L} by={by} /></tfoot></table></div></div>;
}

// What the profit table leaves out or counts apart from the table above it, only where there is some. Also on paper and in the CSV.
const plNotes = (L, pl) => [L('Chit money collected and paid out, loans, investor principal, partner accounts and share capital are not profit or loss, so they are not here.', 'சீட்டுப் பணம், கடன் அசல், முதலீட்டாளர் அசல், பங்குதாரர் கணக்கு, மூலதனம் ஆகியவை லாப நஷ்டம் அல்ல; இங்கே சேராது.'),
  L('Commission counts on the auction date. An expense marked For: Chit or Finance in the Expenses list is under that business; all others are under Property & Office.', 'கமிஷன் ஏல தேதியில் சேரும். செலவுப் பட்டியலில் சீட்டு அல்லது நிதி எனக் குறித்த செலவு அந்தப் பிரிவில்; மற்றவை சொத்து & அலுவலகத்தில்.'),
  pl.tdsPaise > 0 && L(`Interest to investors is before TDS: ${inr(pl.tdsPaise)} of it was kept back as TDS, so the table above shows that much less.`, `முதலீட்டாளர் வட்டி TDS-க்கு முன்: ${inr(pl.tdsPaise)} TDS பிடித்தது, மேலே உள்ள பட்டியலில் அவ்வளவு குறைவு.`),
  pl.noCashPaise > 0 && L(`Finance interest includes ${inr(pl.noCashPaise)} settled from an advance or by TDS, which is not in V-INT.`, `நிதி வட்டியில் முன்பணம் அல்லது TDS மூலம் தீர்ந்த ${inr(pl.noCashPaise)} உண்டு; அது V-INT-ல் இல்லை.`),
  (pl.lateFeePaise !== 0 || pl.otherChitPaise !== 0) && L(`Not counted here: chit late fees ${inr(pl.lateFeePaise)} and other chit income ${inr(pl.otherChitPaise)}. They are in Profit & Loss.`, `இங்கே சேராதவை: சீட்டு தாமதக் கட்டணம் ${inr(pl.lateFeePaise)}, மற்ற சீட்டு வருமானம் ${inr(pl.otherChitPaise)}. அவை லாப நஷ்டப் பக்கத்தில் உள்ளன.`)].filter(Boolean);
function ProfitTable({ L, pl }) {
  const side = (p, parts) => <td className="r num">{inr(p)}{parts.map(x => <div key={x.key} className="sub">{plParts(L, [x])}</div>)}</td>;
  return <div className="panel db-sum db-pl"><div className="cl-bar"><h2>{L('Profit & Loss by module', 'பிரிவு வாரியாக லாப நஷ்டம்')}</h2></div>
    <div className="scroll"><table><thead><tr><th>{L('Module', 'பிரிவு')}</th><th className="r">{L('Income', 'வருமானம்')}</th><th className="r">{L('Expenses', 'செலவுகள்')}</th><th className="r">{L('Profit / (Loss)', 'லாபம் / (நஷ்டம்)')}</th></tr></thead>
      <tbody>{pl.rows.map(r => <tr key={r.key}><td><b>{plText(L, r.key)}</b></td>{side(r.incomePaise, r.income)}{side(r.costPaise, r.costs)}<td className={tone(r.netPaise)}><b>{signed(r.netPaise)}</b></td></tr>)}</tbody>
      <tfoot><tr><td>{L('Total net business profit / (loss)', 'மொத்த நிகர லாபம் / (நஷ்டம்)')}</td><td className="r num">{inr(pl.total.incomePaise)}</td><td className="r num">{inr(pl.total.costPaise)}</td><td className={tone(pl.total.netPaise)}>{signed(pl.total.netPaise)}</td></tr></tfoot></table></div>
    <ul className="cl-how">{plNotes(L, pl).map(t => <li key={t}>{t}</li>)}</ul></div>;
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
  const { L } = ctx, day = ctx.data.today, [range, setRange] = useState({ from: day, to: day }), [module, setModule] = useState('all'), [code, setCode] = useState(''), [each, setEach] = useState(false), [every, setEvery] = useState(false);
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
  // The two tables above the list, for paper and CSV: only with the whole report, never with a filtered list.
  const whole = () => { const en = x => x, M = { money: true }, pl = data.pl;
    return [{ title: 'By ledger code', columns: [{ label: 'Module' }, { label: 'Ledger code', nowrap: true }, { label: 'Description', wide: true }, { label: 'Varavu', ...M }, { label: 'Outward', ...M }, { label: 'Net', ...M }],
      rows: headRows(data.rows, every, may).flatMap(([m, l]) => l.map(r => [moduleText(en, m), r.code || 'No head', headText(en, r.code) + (r.adjustedPaise > 0 ? `, includes ${inr(r.adjustedPaise)} adjusted from prize` : '') + (r.off ? `, not in the total: ${inr(r.inPaise)} to cash, ${inr(r.outPaise)} to bank` : ''), r.off ? null : r.inPaise, r.off ? null : r.outPaise, r.off ? null : r.netPaise])), foot: ['Total', '', '', data.total.inPaise, data.total.outPaise, data.total.netPaise] },
    ...(pl ? [{ title: 'Profit & Loss by module', columns: [{ label: 'Module' }, { label: 'Made up of', wide: true }, { label: 'Income', ...M }, { label: 'Expenses', ...M }, { label: 'Profit / (Loss)', ...M }],
      rows: pl.rows.map(r => [plText(en, r.key), [plParts(en, r.income), r.costs.length && 'less ' + plParts(en, r.costs)].filter(Boolean).join(' · '), r.incomePaise, r.costPaise, r.netPaise]), foot: ['Total net business profit / (loss)', '', pl.total.incomePaise, pl.total.costPaise, pl.total.netPaise], notes: plNotes(en, pl) }] : [])]; };
  const withTables = !!data && !filtered && data.all;
  // The CSV: those tables first, then the list, which ends with the same split under the total's own columns.
  const csv = () => { const r = report(), at = r.columns.findIndex(c => c.key === 'inPaise'), blank = Array(at - 1).fill(''), rs = p => (p == null ? '' : (p / 100).toFixed(2)), q = v => `"${String(v ?? '').replace(/"/g, '""')}"`, line = x => x.map(q).join(',');
    const table = t => [line([t.title]), line(t.columns.map(c => c.label)), ...[...t.rows, t.foot].map(x => line(x.map((v, i) => (t.columns[i].money ? rs(v) : v)))), ...(t.title === 'By ledger code' ? partRows(allBy).map(([en, a, b, c]) => line([en, '', '', rs(a), rs(b), rs(c)])) : []), ...(t.notes || []).map(n => line([n])), ''];
    return '\uFEFF' + [...(withTables ? [...whole().flatMap(table), line(['All entries'])] : []), reportCsv(r).replace(/^\uFEFF/, ''), ...by.rows.map(x => line([x.en, ...blank, rs(x.inPaise), rs(x.outPaise)])), ...(by.after || []).map(([en, , p]) => line([en, ...blank, ...(p < 0 ? ['', rs(-p)] : [rs(p), ''])]))].join('\r\n'); };
  const print = () => {
    const parts = tableHtml({ columns: [{ label: 'Cash and bank' }, { label: 'Varavu', money: true }, { label: 'Outward', money: true }, { label: 'Net', money: true }], rows: partRows(by), foot: null }, true);
    // On paper the module is left out: the details name it, and they get its room.
    const r = report(), main = exportTable({ ...r, columns: r.columns.filter(c => c.key !== 'module') }, about, { big: true });
    main.columns[1].nowrap = main.columns[4].nowrap = main.columns[3].wide = true;
    if (!withTables) { printPage(title, tableHtml(main) + parts, { big: true }); return; }
    const [byCode, pl] = whole();
    printPage(title, tableHtml({ ...byCode, title, subtitle: about }) + parts + (pl ? `<h2 style="margin-top:14px">${pl.title.replace('&', '&amp;')}</h2>` + tableHtml(pl, true) + `<div class="sub">${pl.notes.join(' ').replace(/&/g, '&amp;')}</div>` : '') + '<h2 style="margin-top:14px">All entries</h2>' + tableHtml(main, true), { big: true });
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
        {data.all ? <><HeadTable L={L} data={data} by={allBy} every={every} onEvery={setEvery} />{data.pl && <ProfitTable L={L} pl={data.pl} />}</>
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
