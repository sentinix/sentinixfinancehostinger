import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { setCanCorrect, setSuperAdmin } from './utils/superAdmin.js';
import { approvalBusinesses, approvalName } from './utils/approvals.js';
import { CASHIER_ROLE, cashierOpens } from './utils/cashier.js';
import { forgetPeople } from './components/CollectionPerson.jsx';
import { useScrollRestore } from './utils/scrollRestore.js';
import { api, whenSignedOut } from './api/client.js';
import DeletePasswordHost from './components/DeletePasswordHost.jsx';
import { lookups } from './utils/format.js';
import Today from './pages/Today.jsx';
import Collect from './pages/Collect.jsx';
import Account from './pages/Account.jsx';

// Today and Collect load with the app; every other screen loads the first time it is opened, so the first
// download on market mobile data stays small. Once the app is idle the user's other screens are fetched
// in the background (preload below), so opening them later is instant.
const lazyPage = load => Object.assign(React.lazy(load), { preload: load });

// A screen that cannot be downloaded (no signal, or a new version was published and the old files are gone)
// shows this instead of a blank app. Reloading fetches the current version.
class ScreenLoadError extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="panel"><h2>This screen did not load</h2><p className="sub">Check the internet connection, then reload. If the app was just updated, reloading fetches the new version.</p>
      <div className="acts" style={{ marginTop: 12 }}><button className="btn pri" onClick={() => window.location.reload()}>Reload</button></div></div>;
  }
}
const Chit = lazyPage(() => import('./pages/Chit.jsx'));
const GiveAmount = lazyPage(() => import('./pages/GiveAmount.jsx'));
const Members = lazyPage(() => import('./pages/Members.jsx'));
const Schemes = lazyPage(() => import('./pages/Schemes.jsx'));
const Handover = lazyPage(() => import('./pages/Handover.jsx'));
const DayClose = lazyPage(() => import('./pages/DayClose.jsx'));
const Masters = lazyPage(() => import('./pages/Masters.jsx'));
const Options = lazyPage(() => import('./pages/Options.jsx'));
const Users = lazyPage(() => import('./pages/Users.jsx'));
const FieldAgents = lazyPage(() => import('./pages/Users.jsx').then(m => ({ default: m.FieldAgents })));
const Activity = lazyPage(() => import('./pages/Activity.jsx'));
const Expenses = lazyPage(() => import('./pages/Expenses.jsx'));
const Daybook = lazyPage(() => import('./pages/Daybook.jsx'));
const Reports = lazyPage(() => import('./pages/Reports.jsx'));
const Finance = lazyPage(() => import('./pages/Finance.jsx'));
const Property = lazyPage(() => import('./pages/Property.jsx'));   // property management: rent, deposits, repairs
const InvestorBorrowings = lazyPage(() => import('./pages/InvestorBorrowings.jsx'));   // money borrowed from outside investors, apart from Finance (money lent out)
const INVESTOR_VIEW = ['invborrow', 'invborrowview'];
const PROP_VIEW = ['property', 'propertyview'];
const PastDates = lazyPage(() => import('./pages/PastDates.jsx'));
const Cash = lazyPage(() => import('./pages/Cash.jsx'));   // Cash Management: actual physical cash in hand, separate from the Final report
const AgentHandover = lazyPage(() => import('./pages/AgentHandover.jsx'));   // the cash an agent collected, counted and signed for
const ClientLedger = lazyPage(() => import('./pages/ClientLedger.jsx'));   // one client over Chit and Finance, dues, profit and loss, TDS
const CollectorApp = lazyPage(() => import('./pages/CollectorApp.jsx'));   // a Field Collector's own login: collect and dues only
import Login, { AuthFrame } from './pages/Login.jsx';
import { ChangePasswordForm } from './pages/Account.jsx';
import { CHIT_VIEW } from './chit/shared.js';
import { MODULES, SECTIONS, firstOpen, moduleOf } from './chit/menu.js';
import { OLD_REPORTS, REPORTS_PATH, oldReportTo, reportsPath } from './chit/reports.js';
import { CASH_VIEW } from './cash/cashView.js';
import { HANDOVER_VIEW } from './cash/handoverView.js';
import { FIN_VIEW } from './finance/fin.js';
import { NavIcon } from './finance/icons.jsx';
import { ThemeButton } from './components/ThemeSwitch.jsx';
import { useBackTrail } from './components/BackLink.jsx';

// Separate businesses share one app. Today is the dashboard for all of them; each business has its own
// screens; a few screens are common to all. A page is [path, English, Tamil, page, permissions (any one of them shows the page; empty = everyone signed in), one more that is needed as well].
const BUSINESSES = [
  // { key: 'daily', en: 'Thandal', ta: 'தண்டல்', hint: 'Koyambedu daily collection', pages: [
  //   ['/give', 'Give amount', 'தொகை வழங்கு', GiveAmount, ['members']], ['/collect', 'Collect', 'வசூல்', Collect, ['collect']], ['/members', 'Members', 'உறுப்பினர்கள்', Members, []],
  //   ['/handover', 'Handover', 'பட்டுவாடா', Handover, ['handover']], ['/dayclose', 'Day close', 'நாள் முடிவு', DayClose, ['dayclose']],
  //   ['/schemes', 'Schemes', 'திட்டங்கள்', Schemes, ['schemes']], ['/masters', 'Masters', 'மாஸ்டர்', Masters, ['masters']]] },
  // Finance: clients, finance transactions with monthly interest, collections, dues, ledger, reports and settings.
  { key: 'finance', en: 'Finance', ta: 'நிதி', hint: 'Monthly interest finance', pages: [
    ['/finance', 'Dashboard', 'முகப்பு', Finance, FIN_VIEW], ['/finance/clients', 'Borrowers', 'வாடிக்கையாளர்கள்', Finance, FIN_VIEW], ['/finance/loans', 'Loans', 'கடன்கள்', Finance, FIN_VIEW],
    ['/finance/collect', 'Collections', 'வசூல்', Finance, FIN_VIEW], ['/finance/dues', 'Pending Dues', 'நிலுவைகள்', Finance, FIN_VIEW], ['/finance/ledger', 'Borrower Ledger', 'வாடிக்கையாளர் லெட்ஜர்', Finance, FIN_VIEW],
    ['/finance/reports', 'Reports', 'அறிக்கைகள்', Finance, ['financereports']], ['/finance/pl', 'Total Income & P&L', 'வருமானம் & லாபம்', Finance, FIN_VIEW, 'plview'], ['/finance/tds', 'TDS (26AS)', 'TDS (26AS)', Finance, FIN_VIEW, 'tds'], ['/finance/settings', 'Settings', 'அமைப்புகள்', Finance, FIN_VIEW]] },
  // Investor Borrowings: money borrowed from outside investors, right below Finance and never mixed with it.
  { key: 'investors', en: 'Investor Borrowings', ta: 'முதலீட்டாளர் கடன்கள்', hint: 'Money borrowed from outside investors', pages: [['/investors', 'Investor Borrowings', 'முதலீட்டாளர் கடன்கள்', InvestorBorrowings, INVESTOR_VIEW]] },
  // The Chit menu: eight modules, each with its screens (chit/menu.js).
  { key: 'chit', en: 'Chit', ta: 'சீட்டு', hint: 'Groups and members', pages: MODULES.flatMap(m => m.pages).map(([path, en, ta]) => [path, en, ta, Chit, CHIT_VIEW]) },
  // Property management: shops and houses let daily or monthly, rent and maintenance, deposits, repairs and reports.
  { key: 'property', en: 'Property', ta: 'சொத்து', hint: 'Rent, deposits and repairs', pages: [
    ['/property', 'Dashboard', 'முகப்பு', Property, PROP_VIEW], ['/property/collect', 'Collect rent', 'வாடகை வசூல்', Property, ['property']], ['/property/agreements', 'Agreements', 'ஒப்பந்தங்கள்', Property, PROP_VIEW],
    ['/property/expenses', 'Repairs & maintenance', 'பழுது & பராமரிப்பு', Property, PROP_VIEW],
    ['/property/pending', 'Pending rent', 'நிலுவை வாடகை', Property, PROP_VIEW], ['/property/payment-report', 'Payment report', 'பண அறிக்கை', Property, PROP_VIEW], ['/property/deposits', 'Advance report', 'முன்பண அறிக்கை', Property, PROP_VIEW],
    ['/property/expense-report', 'Expense report', 'செலவு அறிக்கை', Property, PROP_VIEW], ['/property/summary', 'Property summary', 'சொத்து சுருக்கம்', Property, PROP_VIEW], ['/property/statement', 'Renter statement', 'வாடகைதாரர் கணக்கு', Property, PROP_VIEW],
    ['/property/properties', 'Properties list', 'சொத்து பட்டியல்', Property, PROP_VIEW], ['/property/renters', 'Renters list', 'வாடகைதாரர் பட்டியல்', Property, PROP_VIEW]] },
  // Cash Management: the physical cash actually in the office, from real cash receipts and payments only (not the Final report's total).
  { key: 'cash', en: 'Cash Management', ta: 'பண நிர்வாகம்', hint: 'Cash box, bank and every rupee in and out', pages: [
    ['/cash', 'Cash & Bank', 'ரொக்கம் & வங்கி', Cash, CASH_VIEW], ['/cash/transactions', 'Daily Cash Transactions', 'தினசரி ரொக்கப் பரிவர்த்தனைகள்', Cash, CASH_VIEW],
    ['/cash/handover', 'Agent Cash Handover', 'முகவர் ரொக்க ஒப்படைப்பு', AgentHandover, HANDOVER_VIEW], ['/cash/history', 'Cash Reconciliation History', 'ரொக்கச் சரிபார்ப்பு வரலாறு', Cash, CASH_VIEW], ['/cash/dues-report', 'Dues & Advance Report', 'நிலுவை & முன்பண அறிக்கை', Cash, CASH_VIEW]] },
  { key: 'expenses', en: 'Expenses', ta: 'செலவுகள்', hint: 'Money in and out by ledger head', pages: [
    ['/expenses', 'Varavu & Outward', 'வரவு & செலவு', Daybook, ['expenses', ...CASH_VIEW]], ['/expenses/list', 'Expenses List', 'செலவுப் பட்டியல்', Expenses, ['expenses']]] }
];
// The menu of each business in sections (menu → sub-menus). A page not listed stays at the top (the dashboard). The section of the page open is always shown;
// the others open and close with a click, and that is remembered on this device.
const MENU_GROUPS = {
  property: [
    ['daily', 'Daily work', 'தினசரி பணி', ['/property/collect', '/property/agreements', '/property/expenses']],
    ['reports', 'Reports', 'அறிக்கைகள்', ['/property/deposits', '/property/expense-report', '/property/summary', '/property/statement']]
  ],   // Pending rent, Payment report and the Properties and Renters lists are not in a group: always on the menu, under Dashboard
  finance: [
    ['daily', 'Daily work', 'தினசரி பணி', ['/finance/clients', '/finance/loans', '/finance/collect', '/finance/dues', '/finance/ledger']],
    ['more', 'Reports & settings', 'அறிக்கைகள் & அமைப்புகள்', ['/finance/reports', '/finance/pl', '/finance/tds', '/finance/settings']]
  ]
};
const ROOTS = ['/chit', '/finance', '/property', '/cash', '/expenses'];
const inPath = (loc, path) => loc === path || (!ROOTS.includes(path) && loc.startsWith(path + '/'));
const readOpen = () => { try { return JSON.parse(localStorage.getItem('nf-menu-open') || '{}') || {}; } catch (e) { return {}; } };
const COMMON = [
  ['/client-ledger', 'Chit + Finance Ledger', 'சீட்டு + நிதி லெட்ஜர்', ClientLedger, [...CHIT_VIEW, ...FIN_VIEW]],
  ['/reports', 'Reports', 'அறிக்கைகள்', Reports, ['reports']],
  ['/options', 'Settings', 'அமைப்புகள்', Options, ['settings', 'data', 'backup']], ['/users', 'Users & Roles', 'பயனர்கள் & பங்குகள்', Users, ['users', 'roles']],
  ['/agents', 'Field Agents', 'வசூல் முகவர்கள்', FieldAgents, ['auction', 'finance', 'settings']],   // for a login without Users & Roles, where the list also is
  ['/activity', 'Activity', 'செயல்பாடு', Activity, ['audit']],
  ['/account', 'My account', 'என் கணக்கு', Account, []]
];
const HOME = ['/today', 'Today', 'இன்று', Today, []];
// The area (menu) of a page, as the server names them for home access (services/officeHours): each business whole,
// the administration pages as admin. The Today page and My account are always open.
function areaOfPage(path) {
  if (path === '/today' || path === '/account' || path.startsWith('/approvals')) return 'common';
  if (path === '/reports' || path.startsWith('/chit') || path === '/cash' || path.startsWith('/cash/')) return 'chit';   // Cash Management: the Chit company's cash, the same office-hours area as on the server
  if (path === '/client-ledger') return 'ledger';
  for (const k of ['finance', 'investors', 'property', 'expenses']) if (path === '/' + k || path.startsWith('/' + k + '/')) return k;
  return 'admin';
}
// A page closed now: outside the employee's office hours and not enabled for home access.
function OutOfHours({ ctx, access }) {
  const { L } = ctx, DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return <div className="panel" role="alert" style={{ maxWidth: 640 }}><h2>{L('Access denied', 'அனுமதி இல்லை')}</h2>
    <p>{L('This menu is open during your office hours only. Outside them only the menus your administrator enabled for home access are open.', 'இந்த பகுதி அலுவலக நேரத்தில் மட்டும். அலுவலக நேரத்திற்கு வெளியே நிர்வாகி அனுமதித்தவை மட்டும்.')}</p>
    <p className="sub">{L('Office hours', 'அலுவலக நேரம்')}: {(access.days || []).map(d => DAYS[d]).join(', ')} · {access.start}–{access.end} ({access.tz})</p></div>;
}
const PAGES = [HOME, ...BUSINESSES.flatMap(b => b.pages), ...COMMON];
const BUSINESS_OF = Object.fromEntries(BUSINESSES.flatMap(b => b.pages.map(p => [p[0], b.key])));
// Old links used #collect, #members… — send them to the new paths.
const OLD_HASH = Object.fromEntries(PAGES.map(p => [p[0].slice(1), p[0]]).concat(Object.keys(OLD_REPORTS).map(p => [p.slice(1), p])));
const readBiz = () => { try { return localStorage.getItem('nf-biz') || 'daily'; } catch (e) { return 'daily'; } };

// Whether a role opens a page: its permissions, and for a Cashier also the list of counter screens. The server refuses the rest whatever is shown here.
function opens(user, p) {
  const has = k => (user.permissions || []).includes(k);
  return (!p[4].length || p[4].some(has)) && (typeof p[5] !== 'string' || has(p[5])) && (user.role !== CASHIER_ROLE || cashierOpens(p[0]));
}
// The screen a business opens on: its first one; at the counter, where money is taken.
const homeOf = b => (b.pages.find(p => p[0] === '/finance/collect' && !b.pages.some(x => x[0] === '/finance')) || b.pages[0])[0];

// An old Chit report address, saved as a bookmark: opens its part of Reports & Cash Tally, with the day, group or member it carried.
function OldReport() { const { pathname, search } = useLocation(); return <Navigate to={oldReportTo(pathname, search)} replace />; }

export default function App() {
  const [lang, setLangState] = useState(() => { try { return localStorage.getItem('nf-lang') || 'en'; } catch (e) { return 'en'; } });
  const setLang = l => { setLangState(l); try { localStorage.setItem('nf-lang', l); } catch (e) { /* ignore */ } };
  const L = useCallback((en, ta) => (lang === 'ta' && ta ? ta : en), [lang]);

  // 'checking' while the server says who the session cookie belongs to, then the signed-in user or null.
  const [user, setUser] = useState('checking'), navigate = useNavigate();
  setSuperAdmin(!!(user && user.isAdmin)); setCanCorrect(!!(user && (user.permissions || []).includes('correct')));
  const [waiting, setWaiting] = useState({});   // requests still to be answered, by business: { chit, finance… }
  useEffect(() => {
    if (!user || user === 'checking' || !approvalBusinesses(user).length) { setWaiting({}); return undefined; }
    const get = () => api('/date-unlocks?state=pending').then(r => setWaiting(r.rows.reduce((t, x) => ({ ...t, [x.business]: (t[x.business] || 0) + 1 }), {}))).catch(() => {});
    get(); window.addEventListener('approvals-changed', get); const t = setInterval(get, 60000);
    return () => { window.removeEventListener('approvals-changed', get); clearInterval(t); };
  }, [user]);
  const [notice, setNotice] = useState('');

  const signOut = useCallback(async msg => { try { await api('/auth/logout', 'POST', {}); } catch (e) { return e.message; } forgetPeople(); setUser(null); setNotice(typeof msg === 'string' ? msg : ''); navigate('/', { replace: true }); return ''; }, [navigate]);
  useEffect(() => {
    // The first check finds nobody signed in on a new browser: that is no news, so only a session that ends says so.
    let had = false;
    whenSignedOut(msg => { forgetPeople(); setUser(null); if (had) setNotice(msg || 'Please sign in again.'); });
    api('/auth/me').then(r => setUser(r.user)).catch(e => { if (e.status !== 401) { setUser(null); setNotice(e.message); } }).finally(() => { had = true; });
  }, []);
  // Office hours and home access: checked again every minute, so the menus close at the closing time (and open in the morning) without a reload.
  // The server refuses every request outside the rules whatever this screen shows.
  const signedIn = !!(user && user !== 'checking');
  useEffect(() => {
    if (!signedIn) return undefined;
    const t = setInterval(() => api('/auth/me').then(r => setUser(prev => (prev && prev !== 'checking' && JSON.stringify(prev.access) === JSON.stringify(r.user.access) ? prev : r.user))).catch(() => {}), 60e3);
    return () => clearInterval(t);
  }, [signedIn]);

  if (user === 'checking') return <div className="err"><p className="sub">{L('Loading…', 'ஏற்றுகிறது…')}</p></div>;
  if (!user) return <Login onSignedIn={u => { forgetPeople(); setNotice(''); setUser(u); }} notice={notice} L={L} lang={lang} setLang={setLang} />;
  if (user.mustChangePassword) return (
    <AuthFrame business={L('Welcome, ', 'வணக்கம், ') + user.name} L={L} lang={lang} setLang={setLang}>
      <div><h2 className="auth-title">{L('Choose your own password', 'உங்கள் கடவுச்சொல்லைத் தேர்ந்தெடுக்கவும்')}</h2>
        <p className="sub">{L('You signed in with a temporary password. Pick a new one that only you know.', 'தற்காலிக கடவுச்சொல்லுடன் உள்நுழைந்தீர்கள். உங்களுக்கு மட்டும் தெரிந்த புதியதைத் தேர்ந்தெடுக்கவும்.')}</p></div>
      <ChangePasswordForm L={L} forced onChanged={setUser} />
      <button className="btn ghost" onClick={() => signOut()}>{L('Sign out', 'வெளியேறு')}</button>
    </AuthFrame>
  );
  return <Workspace user={user} setUser={setUser} signOut={signOut} L={L} lang={lang} setLang={setLang} waiting={waiting} />;
}

function Workspace({ user, setUser, signOut, L, lang, setLang, waiting = {} }) {
  const [data, setData] = useState(null);
  const [menuOpen, setMenuOpen] = useState(readOpen);   // menu sections opened by hand (MENU_GROUPS)
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState(null);
  useScrollRestore();
  const [toastMsg, setToastMsg] = useState('');
  const [lastBiz, setLastBiz] = useState(readBiz);
  const timer = useRef();
  const navigate = useNavigate();
  const location = useLocation();
  useBackTrail();   // where each page was opened from, for the pages' own Back links

  const reload = useCallback(() => api('/state').then(d => { setData(d); setError(''); }).catch(e => setError(e.message)), []);
  const toast = useCallback(msg => { setToastMsg(msg); clearTimeout(timer.current); timer.current = setTimeout(() => setToastMsg(''), 2400); }, []);

  useEffect(() => {
    reload();
    const onKey = e => { if (e.key === 'Escape') setSheet(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reload]);

  useEffect(() => {
    const old = OLD_HASH[location.hash.slice(1)];
    if (old) navigate(old, { replace: true });
    setSheet(null);
    const b = BUSINESS_OF[location.pathname];
    if (b) { setLastBiz(b); try { localStorage.setItem('nf-biz', b); } catch (e) { /* ignore */ } }
  }, [location.pathname, location.hash, navigate]);

  // Once the first screen is up, fetch the user's other screens in the background so opening them is instant.
  const ready = !!data;
  useEffect(() => {
    if (!ready || user.collectorOnly) return undefined;
    const t = setTimeout(() => PAGES.forEach(p => {
      if (p[3].preload && opens(user, p)) p[3].preload().catch(() => { /* loaded when opened */ });
    }), 3000);
    return () => clearTimeout(t);
  }, [ready, user]);

  // Signing out needs the server to take the cookie back: without a connection the person is still signed in, and is told so.
  const leave = useCallback(async msg => { const problem = await signOut(msg); if (problem) toast(L('You are still signed in. ', 'நீங்கள் இன்னும் உள்நுழைந்துள்ளீர்கள். ') + problem); }, [signOut, toast, L]);

  // Run a server change, refresh the screen, then show a message. Returns the server reply, or null on failure.
  const act = useCallback(async (fn, msg) => {
    try { const res = await fn(); await reload(); if (msg) toast(msg); return res; }
    catch (e) { toast(e.message); return null; }
  }, [reload, toast]);

  if (!data) return <div className="err">{error ? <><h2>Cannot load data</h2><p className="sub">{error}</p><div className="acts" style={{ justifyContent: 'center', marginTop: 12 }}><button className="btn pri" onClick={reload}>Try again</button><button className="btn" onClick={() => signOut()}>Sign out</button></div></> : <p className="sub">Loading…</p>}</div>;

  const can = key => (key === 'auctionview' ? CHIT_VIEW.some(k => user.permissions.includes(k)) : user.permissions.includes(key));
  const rolePage = p => opens(user, p);
  // Outside office hours only the menus enabled for home access (the server checks the same: services/officeHours there).
  const access = user.access || { open: true, homeAreas: [] }, homeOk = path => access.open || ['common'].includes(areaOfPage(path)) || (access.homeAreas || []).includes(areaOfPage(path));
  const allowedPage = p => rolePage(p) && homeOk(p[0]);
  const allowed = PAGES.filter(allowedPage);
  // Approvals (past dates): the Owner answers, the Manager and the business admins ask. waiting: requests still to be answered (for the Owner, everyone's).
  const apprBiz = approvalBusinesses(user), canApprovals = apprBiz.length > 0;
  // Where the login starts: its role's first screen, unless that is closed now (office hours).
  const start = [user.landing, '/today', '/account'].find(x => allowed.some(p => p[0] === x)), cashier = user.role === CASHIER_ROLE, hasToday = allowed.includes(HOME);
  const businesses = BUSINESSES.map(b => ({ ...b, pages: b.pages.filter(allowedPage) })).filter(b => b.pages.length);
  const common = COMMON.filter(p => p[0] !== '/account' && allowedPage(p) && !(p[0] === '/agents' && allowed.some(x => x[0] === '/users')));
  // The business being worked on: the one the page belongs to, or on a common page the last one used.
  const here = BUSINESS_OF[location.pathname] || (location.pathname.startsWith('/chit/') ? 'chit' : location.pathname.startsWith('/finance/') ? 'finance' : location.pathname.startsWith('/property/') ? 'property' : undefined);
  // No business open (an employee outside office hours with no home menus, or a role with no business pages): an empty one, so the screen still has
  // its rail, Account and Sign out, and the Access denied notice.
  const biz = businesses.find(b => b.key === here) || businesses.find(b => b.key === lastBiz) || businesses[0] || { key: 'none', en: 'No menus open', ta: 'பகுதிகள் இல்லை', hint: '', pages: [] };
  const menuApprovals = apprBiz.filter(b => !user.isAdmin || b === 'chit' || waiting[b] > 0);   // the Owner's menu names a business only when it has a request (Chit always: its page is used daily)
  // The Chit requests are answered on Reports & Cash Tally; a user who cannot open that page now (outside their office hours) keeps the page of the requests alone.
  const apprPath = b => (b === 'chit' && allowed.some(p => p[0] === REPORTS_PATH) ? reportsPath('approvals') : '/approvals/' + b), onAppr = b => (location.pathname + location.search).startsWith(apprPath(b)) ? 'page' : undefined;
  const ctx = { waiting, data, ...lookups(data), reload, act, toast, lang, setLang, L, navigate, openSheet: setSheet, closeSheet: () => setSheet(null), user, setUser, can, signOut: leave, allows: path => allowed.some(p => p[0] === path) };
  const overlays = <>
    {sheet && <div className="ov" data-in={here} onClick={e => { if (e.target === e.currentTarget) setSheet(null); }}><div className="sheet" role="dialog" aria-modal="true">{sheet}</div></div>}
    {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    <DeletePasswordHost />
  </>;
  if (user.collectorOnly) return <><ScreenLoadError><Suspense fallback={<p className="sub">Loading…</p>}><CollectorApp data={data} ctx={ctx} /></Suspense></ScreenLoadError>{overlays}</>;
  const name = data.settings.business;
  const initials = user.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const toggleMenu = (id, v) => setMenuOpen(o => { const n = { ...o, [id]: v }; try { localStorage.setItem('nf-menu-open', JSON.stringify(n)); } catch (e) { /* ignore */ } return n; });
  const link = ([path, en, ta]) => <NavLink key={path} to={path} end={!['/property/agreements', '/finance/clients', '/finance/loans'].includes(path)}><NavIcon path={path} />{L(en, ta)}</NavLink>;

  return (
    <>
      <div className="app" data-biz={biz.key}>
        <aside className="rail">
          <div className="brand">
            <div className="mark">{name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()}</div>
            <div><b>{name}</b><small>{L(biz.en, biz.ta)}</small></div>
            <ThemeButton L={L} />
          </div>
          {hasToday && <NavLink to="/today" end className="home-link">{L('Today', 'இன்று')}<small>{L('All businesses at a glance', 'அனைத்து தொழில்களும் ஒரே பார்வையில்')}</small></NavLink>}
          {menuApprovals.length > 0 && <div className="appr-box"><span className="appr-title">{L('Approvals', 'அனுமதிகள்')}<small>{L('Past dates', 'பழைய தேதிகள்')}</small></span>
            {menuApprovals.map(b => <Link key={b} to={apprPath(b)} aria-current={onAppr(b)} className={'appr-link biz-' + b}>{approvalName(L, b)}{waiting[b] > 0 && <span className="appr-count" aria-label={L(`${waiting[b]} waiting`, `${waiting[b]} காத்திருக்கிறது`)}>{waiting[b]}</span>}</Link>)}</div>}
          {businesses.length > 1 && <div className="biz-switch" role="group" aria-label={L('Business', 'தொழில்')}>
            <span className="rail-label">{L('Business', 'தொழில்')}</span>
            {businesses.map(b => (
              <button key={b.key} className={'biz-' + b.key} aria-pressed={b.key === biz.key} title={b.hint}
                onClick={() => { if (b.key !== biz.key || here !== b.key) navigate(homeOf(b)); }}>
                <i aria-hidden="true" /><span>{L(b.en, b.ta)}</span>
              </button>
            ))}
          </div>}
          <nav aria-label={L(biz.en, biz.ta)} data-in={here} data-quick={biz.key === 'chit' && here === 'chit' ? '' : undefined}>
            {biz.key === 'chit' && here === 'chit' && [['/today', 'Today', 'இன்று'], ['/chit/home', 'Chit home', 'சீட்டு முகப்பு'], ['/chit/collect', 'Collect', 'வசூல்'], ['/chit/auction', 'Auction', 'ஏலம்'], ['/chit/payouts', 'Pay', 'வழங்கு'], ['/account', 'Account', 'கணக்கு']]
              .filter(([to]) => ctx.allows(to)).map(([to, en, ta]) => <NavLink key={'q' + to} to={to} end className="nav-phone">{L(en, ta)}</NavLink>)}
            {hasToday && <NavLink to="/today" end className="nav-home">{L('Today', 'இன்று')}</NavLink>}
            {menuApprovals.map(b => <Link key={b} to={apprPath(b)} aria-current={onAppr(b)} className="nav-home nav-appr">{L('Approvals', 'அனுமதிகள்')} · {approvalName(L, b)}{waiting[b] > 0 ? ` (${waiting[b]})` : ''}</Link>)}
            {biz.key !== 'chit' && <span className="rail-label">{L(biz.en, biz.ta)}</span>}
            {biz.key === 'chit' ? SECTIONS.map(([sk, en, ta]) => { const modules = MODULES.filter(m => m.section === sk && firstOpen(ctx.allows, m));
              return modules.length > 0 && <div key={sk} className="menu-section" role="group" aria-label={L(en, ta)}><span className="rail-label">{L(en, ta)}</span>
                {modules.map(m => <Link key={m.key} to={firstOpen(ctx.allows, m)[0]} aria-current={moduleOf(location.pathname) === m ? 'page' : undefined}><NavIcon path={m.pages[0][0]} />{L(m.en, m.ta)}</Link>)}</div>; })
            : MENU_GROUPS[biz.key] ? <>
              {biz.pages.filter(p => !MENU_GROUPS[biz.key].some(g => g[3].includes(p[0]))).map(link)}
              {MENU_GROUPS[biz.key].map(([gk, en, ta, paths]) => { const pages = paths.map(x => biz.pages.find(p => p[0] === x)).filter(Boolean);
                if (!pages.length) return null;
                const id = biz.key + '.' + gk, here = pages.some(p => inPath(location.pathname, p[0])), open = here || !!menuOpen[id];
                return <div key={id} className={'menu-group' + (open ? ' open' : '') + (here ? ' here' : '')}>
                  <button type="button" className="menu-head" aria-expanded={open} onClick={() => toggleMenu(id, !open)}><span>{L(en, ta)}</span><small>{pages.length}</small><i aria-hidden="true">{open ? '▾' : '▸'}</i></button>
                  {open && <div className="menu-items">{pages.map(link)}</div>}</div>; })}
            </> : <>
              {biz.pages.map(link)}
            </>}
            {common.length > 0 && <><span className="rail-label common">{L('Common to all', 'அனைத்துக்கும் பொது')}</span>{common.map(link)}</>}
            <NavLink to="/account" className="nav-me">{L('Account', 'கணக்கு')}</NavLink>
          </nav>
          <div className="me">
            <NavLink to="/account" className="me-link" aria-label="My account"><span className="avatar">{initials}</span><span><b>{user.name}</b><small>{user.roleName}</small></span></NavLink>
            <button className="btn sm ghost" onClick={() => leave()}>{L('Sign out', 'வெளியேறு')}</button>
          </div>
        </aside>
        <main data-in={here || undefined}>
          <div className={'biz-tag' + (here ? '' : ' common')}><i aria-hidden="true" />{here ? L(biz.en + ' · ' + biz.hint, biz.ta)
            : location.pathname === '/today' ? L('All businesses', 'அனைத்து தொழில்கள்') : L('Common to all businesses', 'அனைத்து தொழில்களுக்கும் பொது')}</div>
          {!businesses.length && !access.open && <OutOfHours ctx={ctx} access={access} />}
          <ScreenLoadError key={location.pathname}>
            <Suspense fallback={<p className="sub">Loading…</p>}>
              <Routes>
                {allowed.map(([path, , , Page]) => <Route key={path} path={path} element={<Page ctx={ctx} />} />)}
                {canApprovals && <Route path="/approvals/:biz" element={<PastDates ctx={ctx} waiting={waiting} />} />}
                {apprBiz.includes('chit') && apprPath('chit') !== '/approvals/chit' && <Route path="/approvals/chit" element={<Navigate to={apprPath('chit')} replace />} />}
                {can('auctionview') && !cashier && Object.keys(OLD_REPORTS).map(p => <Route key={p} path={p} element={<OldReport />} />)}
                {canApprovals && [['/approvals', apprBiz[0]], ['/chit/past-dates', 'chit']].map(([p, b]) => <Route key={p} path={p} element={<Navigate to={'/approvals/' + b} replace />} />)}
                {can('auction') && <Route path="/chit/new" element={<Chit ctx={ctx} />} />}
                {can('auctionview') && !cashier && <Route path="/chit/g/:id" element={<Chit ctx={ctx} />} />}
                {PROP_VIEW.some(can) && <Route path="/property/agreements/:id" element={<Property ctx={ctx} />} />}
                {FIN_VIEW.some(can) && ['/finance/clients/:id', '/finance/loans/new', '/finance/loans/:id', '/finance/receipt/:id'].map(p => <Route key={p} path={p} element={<Finance ctx={ctx} />} />)}
                {PAGES.filter(p => rolePage(p) && !homeOk(p[0])).map(([path]) => <Route key={'ooh' + path} path={path} element={<OutOfHours ctx={ctx} access={access} />} />)}
                <Route path="/roles" element={<Navigate to="/users?tab=roles" replace />} />
                <Route path="*" element={<Navigate to={start} replace />} />
              </Routes>
            </Suspense>
          </ScreenLoadError>
        </main>
      </div>
      {overlays}
    </>
  );
}
