import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSticky } from '../utils/sticky.js';
import { api } from '../api/client.js';
import { Head } from '../components/parts.jsx';
import { RangeBar, ReportSink, presets, rangeText } from '../reports/common.jsx';
import ChitFlowReport from '../reports/ChitFlowReport.jsx';
import OverallReport from '../reports/OverallReport.jsx';
import CashFlow from '../reports/CashFlow.jsx';
import { ExpenseReport } from '../reports/OtherReports.jsx';

// Reports for every business the user can see, for one date range. Needs the 'reports' permission;
// each business's tab also needs that business's own permission.
const TABS = [
  ['overall', 'Overall', 'மொத்தம்', null], ['cashflow', 'Cash flow', 'பணப்புழக்கம்', null], ['chit', 'Chit', 'சீட்டு', 'auctionview'],
  ['expenses', 'Expenses', 'செலவுகள்', 'expenses']
];
const SOURCES = { expenses: '/expenses' };
const readTab = () => { try { return localStorage.getItem('nf-report-tab') || 'overall'; } catch (e) { return 'overall'; } };

export default function Reports({ ctx }) {
  const { data, L, can, toast } = ctx;
  // Filled by the tables below as they render. Kept only once React has put this render on screen: a render it throws
  // away (e.g. clicking the tab already open) never reaches the tables, and would otherwise leave an empty list.
  const sink = new Map(), sinkRef = useRef(sink);
  useLayoutEffect(() => { sinkRef.current = sink; });
  const tabs = TABS.filter(t => !t[3] || can(t[3]));
  const [tab, setTabState] = useState(() => { const t = readTab(); return tabs.some(x => x[0] === t) ? t : 'overall'; });
  const setTab = t => { setTabState(t); try { localStorage.setItem('nf-report-tab', t); } catch (e) { /* ignore */ } };
  const [range, setRange] = useSticky('rep-range', () => { const [, , [from, to]] = presets(data.today)[0]; return { from, to }; });
  const [loaded, setLoaded] = useState({}), [chit, setChit] = useState(null), [error, setError] = useState(''), canChit = can('auctionview');

  useEffect(() => {
    for (const [k, path] of Object.entries(SOURCES))
      if (can(k)) api(path).then(d => setLoaded(x => ({ ...x, [k]: d })), e => setLoaded(x => ({ ...x, [k]: { error: e.message } })));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setChit(null); setError('');
    if (!canChit) return undefined;
    let live = true;
    api(`/chit/flow?from=${range.from}&to=${range.to}`).then(d => live && setChit(d), e => live && setError(e.message));
    return () => { live = false; };
  }, [range.from, range.to]);

  const failed = k => loaded[k] && loaded[k].error;
  const wait = <p className="sub">Loading…</p>;
  let body;
  const ok = Object.fromEntries(Object.entries(loaded).filter(([, v]) => !v.error)), chitReady = !canChit || chit;
  if (tab === 'chit') body = error ? <div className="alert">{error}</div> : chit ? <ChitFlowReport chit={chit} range={range} /> : wait;
  else if (tab === 'overall') body = error ? <div className="alert">{error}</div> : chitReady ? <OverallReport chit={chit} loaded={ok} can={can} range={range} /> : wait;
  else if (tab === 'cashflow') body = error ? <div className="alert">{error}</div> : chitReady ? <CashFlow chit={chit} loaded={ok} can={can} range={range} /> : wait;
  else if (failed(tab)) body = <div className="alert">Could not load: {loaded[tab].error}</div>;
  else if (!loaded[tab]) body = wait;
  else body = <ExpenseReport list={loaded.expenses.expenses} range={range} />;

  const current = tabs.find(t => t[0] === tab);
  const pdf = () => {
    const sections = [...sinkRef.current.values()];
    if (!sections.length) return toast('Nothing to download yet. Wait for the report to load.');
    import('../reports/pdf.js') // the PDF tools load only when a PDF is asked for
      .then(m => m.reportPdf({ business: data.settings.business, title: 'Reports: ' + current[1], range, sections, file: `report-${tab}-${range.from}-to-${range.to}.pdf` }))
      .catch(e => toast('Could not create the PDF: ' + e.message));
  };
  return (
    <div className="reports">
      <Head title={L('Reports', 'அறிக்கைகள்')} sub={`${L(current[1], current[2])} · ${rangeText(range)}`} />
      <div className="filters seg report-tabs no-print" role="tablist">
        {tabs.map(([k, en, ta]) => <button key={k} role="tab" aria-selected={k === tab} aria-pressed={k === tab} className={'biz-' + k} onClick={() => setTab(k)}><i aria-hidden="true" />{L(en, ta)}</button>)}
      </div>
      <RangeBar range={range} setRange={setRange} today={data.today} onPdf={pdf} />
      <ReportSink.Provider value={sink}>{body}</ReportSink.Provider>
    </div>
  );
}
