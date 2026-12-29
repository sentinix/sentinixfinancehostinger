import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { setSuperAdmin, setVegAdmin } from './utils/superAdmin.js';
import { useScrollRestore } from './utils/scrollRestore.js';
import { api, getToken, setToken, whenSignedOut } from './api/client.js';
import DeletePasswordHost from './components/DeletePasswordHost.jsx';
import CreditOverrideHost from './components/CreditOverrideHost.jsx';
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
const Roles = lazyPage(() => import('./pages/Roles.jsx'));
const Activity = lazyPage(() => import('./pages/Activity.jsx'));
const Expenses = lazyPage(() => import('./pages/Expenses.jsx'));
const Reports = lazyPage(() => import('./pages/Reports.jsx'));
const Finance = lazyPage(() => import('./pages/Finance.jsx'));
const Vegetables = lazyPage(() => import('./pages/Vegetables.jsx'));
const Property = lazyPage(() => import('./pages/Property.jsx'));   // property management: rent, deposits, repairs
const PROP_VIEW = ['property', 'propertyview'];
const PastDates = lazyPage(() => import('./pages/PastDates.jsx'));
const Cash = lazyPage(() => import('./pages/Cash.jsx'));   // Cash Management: actual physical cash in hand, separate from the Final report
const AgentHandover = lazyPage(() => import('./pages/AgentHandover.jsx'));   // the cash an agent collected, counted and signed for
const APPR = { chit: ['Chit', 'சீட்டு'], veg: ['Vegetables', 'காய்கறி'] };
const apprBiz = u => (u.isAdmin ? ['chit', 'veg'] : [...((u.permissions || []).includes('auction') ? ['chit'] : []), ...(['veg', 'vegapprove', 'vegsuperedit'].some(k => (u.permissions || []).includes(k)) ? ['veg'] : [])]);   // past-date approvals (Chit and Vegetables)
const CollectorApp = lazyPage(() => import('./pages/CollectorApp.jsx'));   // a Field Collector's own login: collect and dues only
import Login, { AuthFrame } from './pages/Login.jsx';
import { ChangePasswordForm } from './pages/Account.jsx';
import { CHIT_VIEW } from './chit/shared.js';
import { OLD_REPORTS, REPORTS_PATH, oldReportTo, reportsPath } from './chit/reports.js';
import { CASH_VIEW } from './cash/cashView.js';
import { HANDOVER_VIEW } from './cash/handoverView.js';
import { FIN_VIEW } from './finance/fin.js';
import { VEG_VIEW, VEG_REPORTS } from './veg/veg.js';
import { NavIcon } from './finance/icons.jsx';
import { ThemeButton } from './components/ThemeSwitch.jsx';
import { useBackTrail } from './components/BackLink.jsx';

// Separate businesses share one app. Today is the dashboard for all of them; each business has its own
// screens; a few screens are common to all. A page is [path, English, Tamil, page, permissions (any one of them shows the page; empty = everyone signed in)].
const BUSINESSES = [
  // { key: 'daily', en: 'Thandal', ta: 'தண்டல்', hint: 'Koyambedu daily collection', pages: [
  //   ['/give', 'Give amount', 'தொகை வழங்கு', GiveAmount, ['members']], ['/collect', 'Collect', 'வசூல்', Collect, ['collect']], ['/members', 'Members', 'உறுப்பினர்கள்', Members, []],
  //   ['/handover', 'Handover', 'பட்டுவாடா', Handover, ['handover']], ['/dayclose', 'Day close', 'நாள் முடிவு', DayClose, ['dayclose']],
  //   ['/schemes', 'Schemes', 'திட்டங்கள்', Schemes, ['schemes']], ['/masters', 'Masters', 'மாஸ்டர்', Masters, ['masters']]] },
  // Finance: clients, finance transactions with monthly interest, collections, dues, ledger, reports and settings.
  { key: 'finance', en: 'Finance', ta: 'நிதி', hint: 'Monthly interest finance', pages: [
    ['/finance', 'Dashboard', 'முகப்பு', Finance, FIN_VIEW], ['/finance/clients', 'Clients', 'வாடிக்கையாளர்கள்', Finance, FIN_VIEW], ['/finance/loans', 'Finance Transactions', 'நிதி பரிவர்த்தனைகள்', Finance, FIN_VIEW],
    ['/finance/collect', 'Collections', 'வசூல்', Finance, FIN_VIEW], ['/finance/dues', 'Pending Dues', 'நிலுவைகள்', Finance, FIN_VIEW], ['/finance/ledger', 'Client Ledger', 'வாடிக்கையாளர் லெட்ஜர்', Finance, FIN_VIEW],
    ['/finance/reports', 'Reports', 'அறிக்கைகள்', Finance, ['financereports']], ['/finance/settings', 'Settings', 'அமைப்புகள்', Finance, FIN_VIEW]] },
  // Vegetables wholesale: Patti from vendors, transport, quality, batches, distribution, invoices, trays, returns, wastage, money and reports. Kept apart from Finance: its own permissions, admin and manager.
  { key: 'veg', en: 'Vegetables', ta: 'காய்கறிகள்', hint: 'Wholesale: Patti, stock, distribution and billing', pages: [
    ['/veg', 'Dashboard', 'முகப்பு', Vegetables, VEG_VIEW], ['/veg/load-invoices', 'Load invoice', 'சரக்கு பில்', Vegetables, [...VEG_VIEW, 'vegcounter', 'vegdesk']], ['/veg/load-stock', 'Load stock', 'சரக்கு இருப்பு', Vegetables, [...VEG_VIEW, 'vegcounter', 'vegdesk']], ['/veg/arrival-entry', 'Arrival entry', 'வரவு பதிவு', Vegetables, ['veg', 'vegpurchase', 'vegcounter', 'vegdesk']], ['/veg/arrival-register', 'Arrival register', 'வரவு பதிவேடு', Vegetables, [...VEG_VIEW, 'vegcounter', 'vegdesk']], ['/veg/load-invoice-report', 'Load invoice report', 'சரக்கு பில் அறிக்கை', Vegetables, [...VEG_REPORTS, 'vegdesk']], ['/veg/arrival-report', 'Arrival report', 'வரவு அறிக்கை', Vegetables, VEG_REPORTS], ['/veg/recent-arrivals', 'Recent arrivals', 'சமீபத்திய வரவுகள்', Vegetables, [...VEG_VIEW, 'vegcounter', 'vegdesk']], ['/veg/arrival-billing', 'Billing', 'பில்லிங்', Vegetables, ['veg', 'vegsell', 'vegapprove']], ['/veg/change-requests', 'Edit & delete requests', 'திருத்த / நீக்க கோரிக்கைகள்', Vegetables, ['veg', 'vegsell', 'vegpurchase', 'vegcounter', 'vegdesk', 'vegapprove']], ['/veg/pattis', 'Purchase & Patti', 'கொள்முதல் & பட்டி', Vegetables, VEG_VIEW],
    ['/veg/loads', 'Receive load', 'சரக்கு வரவு', Vegetables, VEG_VIEW], ['/veg/sales-entry', 'Sales entry', 'விற்பனை பதிவு', Vegetables, VEG_VIEW], ['/veg/rate-fixing', 'Patti rate fixing', 'பட்டி விலை நிர்ணயம்', Vegetables, VEG_VIEW], ['/veg/credit-bill', 'Credit bill', 'கடன் பில்', Vegetables, VEG_VIEW], ['/veg/retail-bill', 'Retail bill', 'சில்லறை பில்', Vegetables, ['veg', 'vegsell', 'vegdesk']], ['/veg/retail-bills-report', 'Retail bill report', 'சில்லறை பில் அறிக்கை', Vegetables, VEG_REPORTS], ['/veg/retail-bills-list', 'Retail bills list', 'சில்லறை பில் பட்டியல்', Vegetables, VEG_REPORTS], ['/veg/order-bill', 'Order bill', 'ஆர்டர் பில்', Vegetables, ['veg', 'vegsell', 'vegdesk']], ['/veg/order-bills-report', 'Order bill report', 'ஆர்டர் பில் அறிக்கை', Vegetables, VEG_REPORTS], ['/veg/rate-fixing-report', 'Patti rate fixing report', 'பட்டி விலை நிர்ணய அறிக்கை', Vegetables, VEG_REPORTS], ['/veg/daily-summary', 'Daily summary', 'தினசரி சுருக்கம்', Vegetables, VEG_REPORTS], ['/veg/farmer-patti', 'Farmer Patti', 'விவசாயி பட்டி', Vegetables, VEG_VIEW], ['/veg/pending-pattis', 'Pending Pattis', 'நிலுவை பட்டிகள்', Vegetables, VEG_VIEW],
    ['/veg/stock', 'Stock & batches', 'இருப்பு & பேட்ச்', Vegetables, VEG_VIEW], ['/veg/distribution', 'Distribution', 'விநியோகம்', Vegetables, VEG_VIEW],
    ['/veg/invoices', 'Invoices', 'பில்கள்', Vegetables, VEG_VIEW], ['/veg/trays', 'Trays', 'தட்டுகள்', Vegetables, [...VEG_VIEW, 'vegdesk']],
    ['/veg/payments', 'Payments', 'பணம்', Vegetables, [...VEG_VIEW, 'vegdesk']], ['/veg/farmer-payments', 'Farmer payments', 'விவசாயி பணம்', Vegetables, VEG_VIEW], ['/veg/dues', 'Dues', 'நிலுவைகள்', Vegetables, VEG_VIEW], ['/veg/farmer-dues', 'Farmer dues', 'விவசாயி நிலுவை', Vegetables, VEG_VIEW], ['/veg/vehicle-rent', 'Vehicle rent', 'வாகன வாடகை', Vegetables, VEG_VIEW],
    ['/veg/credit-stopped', 'Credit stopped buying', 'கடன் வாங்கி வராதவர்கள்', Vegetables, VEG_REPORTS],
    ['/veg/farmer-status', 'Farmer Patti status', 'விவசாயி பட்டி நிலை', Vegetables, VEG_REPORTS], ['/veg/vyapari-status', 'Vyapari status', 'வியாபாரி நிலை', Vegetables, VEG_REPORTS], ['/veg/vyapari-daily', 'Vyapari daily status', 'வியாபாரி தினசரி நிலை', Vegetables, VEG_REPORTS],
    ['/veg/all-pattis', 'All Pattis', 'அனைத்து பட்டிகள்', Vegetables, VEG_REPORTS], ['/veg/split-pattis', 'Split Patti report', 'பிரித்த பட்டி அறிக்கை', Vegetables, VEG_REPORTS], ['/veg/owner-sales', 'Owner sales report', 'உரிமையாளர் விற்பனை அறிக்கை', Vegetables, VEG_REPORTS],
    ['/veg/collection-report', 'Collection report', 'வசூல் அறிக்கை', Vegetables, VEG_REPORTS], ['/veg/farmer-statement', 'Farmer statement', 'விவசாயி கணக்கு அறிக்கை', Vegetables, VEG_REPORTS], ['/veg/farmer-summary', 'All farmers balance', 'அனைத்து விவசாயிகள் நிலுவை', Vegetables, VEG_REPORTS], ['/veg/customer-statement', 'Customer statement', 'வியாபாரி கணக்கு அறிக்கை', Vegetables, VEG_REPORTS], ['/veg/reports', 'Reports', 'அறிக்கைகள்', Vegetables, VEG_REPORTS],
    ['/veg/sales-from-load', 'Sales from loads', 'சரக்கிலிருந்து விற்பனை', Vegetables, VEG_VIEW, 'more'], ['/veg/returns', 'Returns', 'திரும்பியவை', Vegetables, VEG_VIEW, 'more'], ['/veg/wastage', 'Wastage', 'வீண்', Vegetables, VEG_VIEW, 'more'],
    ['/veg/dayend', 'Day-end & carryover', 'நாள் முடிவு', Vegetables, VEG_VIEW, 'more'], ['/veg/leftover', 'Leftover stock', 'மீதமுள்ள இருப்பு', Vegetables, VEG_VIEW, 'more'], ['/veg/stock-balance', 'Stock balance', 'இருப்பு நிலை', Vegetables, VEG_VIEW, 'more'], ['/veg/expenses', 'Expenses', 'செலவுகள்', Vegetables, VEG_VIEW, 'more'],
    ['/veg/rates', "Today's rates", 'இன்றைய விலை', Vegetables, VEG_VIEW, 'more'],
    // Masters: the lists everything else is entered against.
    ['/veg/farmers', 'Farmers', 'விவசாயிகள்', Vegetables, VEG_VIEW, 'masters'], ['/veg/customers', 'Customers & shops', 'வாடிக்கையாளர் & கடைகள்', Vegetables, VEG_VIEW, 'masters'],
    ['/veg/items', 'Vegetables', 'காய்கறிகள்', Vegetables, VEG_VIEW, 'masters'], ['/veg/vendors', 'Transport companies', 'போக்குவரத்து நிறுவனங்கள்', Vegetables, VEG_VIEW, 'masters'],
    ['/veg/settings', 'Settings', 'அமைப்புகள்', Vegetables, VEG_VIEW, 'more']] },
  // The Chit menu: groups, monthly auctions, collection, reports and members.
  { key: 'chit', en: 'Chit', ta: 'சீட்டு', hint: 'Groups and members', pages: [
    ['/chit/home', 'Chit home', 'சீட்டு முகப்பு', Chit, CHIT_VIEW], [REPORTS_PATH, 'Reports & Cash Tally', 'அறிக்கைகள் & ரொக்கச் சரிபார்ப்பு', Chit, CHIT_VIEW], ['/chit/collection', 'Collection', 'வசூல்', Chit, CHIT_VIEW], ['/chit/collect', 'Collect from member', 'உறுப்பினரிடம் வசூல்', Chit, CHIT_VIEW], ['/chit/passbook', 'Member passbook', 'உறுப்பினர் பாஸ்புக்', Chit, CHIT_VIEW], ['/chit/payouts', 'Pay winners', 'வெற்றியாளர்களுக்கு வழங்கு', Chit, CHIT_VIEW], ['/chit/sheet', 'Month sheet', 'மாதத் தாள்', Chit, CHIT_VIEW], ['/chit/group-dues', 'Group dues', 'குழு வாரி நிலுவை', Chit, CHIT_VIEW], ['/chit/auction', 'Monthly auction', 'மாதாந்திர ஏலம்', Chit, CHIT_VIEW], ['/chit/dues', 'Dues & shortage', 'நிலுவை & பற்றாக்குறை', Chit, CHIT_VIEW],
    ['/chit/pending', 'Pending members', 'நிலுவை உறுப்பினர்கள்', Chit, CHIT_VIEW, 'more'], ['/chit/standing', 'Member standing', 'உறுப்பினர் நிலை', Chit, CHIT_VIEW, 'more'], ['/chit/discontinued', 'Discontinued', 'விலகியவர்கள்', Chit, CHIT_VIEW, 'more'], ['/chit/bad-debt', 'Bad debt', 'வராக்கடன்', Chit, CHIT_VIEW, 'more'], ['/chit/extra-auctions', 'Extra auctions', 'கூடுதல் ஏலங்கள்', Chit, CHIT_VIEW, 'more'], ['/chit/company', 'Company auctions', 'நிறுவன ஏலங்கள்', Chit, CHIT_VIEW, 'more'], ['/chit', 'Groups', 'குழுக்கள்', Chit, CHIT_VIEW, 'more'], ['/chit/members', 'Members', 'உறுப்பினர்கள்', Chit, CHIT_VIEW, 'more']] },
  // Property management: shops and houses let daily or monthly, rent and maintenance, deposits, repairs and reports.
  { key: 'property', en: 'Property', ta: 'சொத்து', hint: 'Rent, deposits and repairs', pages: [
    ['/property', 'Dashboard', 'முகப்பு', Property, PROP_VIEW], ['/property/collect', 'Collect rent', 'வாடகை வசூல்', Property, ['property']], ['/property/agreements', 'Agreements', 'ஒப்பந்தங்கள்', Property, PROP_VIEW],
    ['/property/expenses', 'Repairs & maintenance', 'பழுது & பராமரிப்பு', Property, PROP_VIEW],
    ['/property/pending', 'Pending rent', 'நிலுவை வாடகை', Property, PROP_VIEW], ['/property/payment-report', 'Payment report', 'பண அறிக்கை', Property, PROP_VIEW], ['/property/deposits', 'Advance report', 'முன்பண அறிக்கை', Property, PROP_VIEW],
    ['/property/expense-report', 'Expense report', 'செலவு அறிக்கை', Property, PROP_VIEW], ['/property/summary', 'Property summary', 'சொத்து சுருக்கம்', Property, PROP_VIEW], ['/property/statement', 'Renter statement', 'வாடகைதாரர் கணக்கு', Property, PROP_VIEW],
    ['/property/properties', 'Properties list', 'சொத்து பட்டியல்', Property, PROP_VIEW], ['/property/renters', 'Renters list', 'வாடகைதாரர் பட்டியல்', Property, PROP_VIEW]] },
  // Cash Management: the physical cash actually in the office, from real cash receipts and payments only (not the Final report's total).
  { key: 'cash', en: 'Cash Management', ta: 'பண நிர்வாகம்', hint: 'Actual physical cash in hand', pages: [
    ['/cash', 'Actual Cash in Hand', 'உண்மையான கையிருப்பு ரொக்கம்', Cash, CASH_VIEW], ['/cash/transactions', 'Daily Cash Transactions', 'தினசரி ரொக்கப் பரிவர்த்தனைகள்', Cash, CASH_VIEW],
    ['/cash/handover', 'Agent Cash Handover', 'முகவர் ரொக்க ஒப்படைப்பு', AgentHandover, HANDOVER_VIEW], ['/cash/history', 'Cash Reconciliation History', 'ரொக்கச் சரிபார்ப்பு வரலாறு', Cash, CASH_VIEW], ['/cash/dues-report', 'Dues & Advance Report', 'நிலுவை & முன்பண அறிக்கை', Cash, CASH_VIEW]] },
  { key: 'expenses', en: 'Expenses', ta: 'செலவுகள்', hint: 'What the business spends', pages: [
    ['/expenses', 'Expenses', 'செலவுகள்', Expenses, ['expenses']]] }
];
// The menu of each business in sections (menu → sub-menus). A page not listed stays at the top (the dashboard). The section of the page open is always shown;
// the others open and close with a click, and that is remembered on this device.
// Pages that still open (from links on other pages) but are not shown in the menu.
const NOT_IN_MENU = ['/veg/loads', '/veg/distribution', '/veg/sales-from-load', '/veg/dayend', '/veg/leftover', '/veg/sales-entry', '/veg/credit-bill'];   // Day-end & carryover, Leftover stock: not used with load stock; Sales entry, Credit bill: off the menu (all still open by link, e.g. Recent arrivals)
// Businesses hidden from the side menu (the business buttons and Approvals); their pages still open by address. Empty the list to show them again.
// A login whose only business is a hidden one still sees it, so nobody is left without a menu.
const HIDDEN_BUSINESSES = ['veg'];
const MENU_GROUPS = {
  veg: [
    ['arrivals', 'Arrivals', 'வரவு', ['/veg/load-invoices', '/veg/load-stock', '/veg/load-invoice-report', '/veg/arrival-entry', '/veg/arrival-register', '/veg/arrival-report', '/veg/recent-arrivals', '/veg/arrival-billing', '/veg/change-requests']],
    ['sales', 'Sales', 'விற்பனை', ['/veg/retail-bill', '/veg/retail-bills-report', '/veg/retail-bills-list', '/veg/order-bill', '/veg/order-bills-report', '/veg/invoices', '/veg/returns', '/veg/rates']],
    ['patti', 'Patti', 'பட்டி', ['/veg/rate-fixing', '/veg/rate-fixing-report', '/veg/farmer-patti', '/veg/pending-pattis', '/veg/pattis']],
    ['stock', 'Stock', 'இருப்பு', ['/veg/stock', '/veg/stock-balance', '/veg/trays', '/veg/wastage']],
    ['money', 'Money', 'பணம்', ['/veg/payments', '/veg/farmer-payments', '/veg/dues', '/veg/farmer-dues', '/veg/vehicle-rent', '/veg/credit-stopped', '/veg/expenses']],
    ['reports', 'Reports', 'அறிக்கைகள்', ['/veg/daily-summary', '/veg/collection-report', '/veg/farmer-statement', '/veg/farmer-summary', '/veg/customer-statement', '/veg/owner-sales', '/veg/farmer-status', '/veg/vyapari-status', '/veg/vyapari-daily', '/veg/all-pattis', '/veg/reports']],   // Split Patti report: in no section, so it stays on the main menu under Dashboard
    ['masters', 'Masters', 'முதன்மை பட்டியல்கள்', ['/veg/farmers', '/veg/customers', '/veg/items', '/veg/vendors', '/veg/settings']]
  ],
  chit: [
    ['daily', 'Daily work', 'தினசரி பணி', ['/chit/collection', '/chit/collect', '/chit/passbook', '/chit/auction', '/chit/payouts', '/chit/sheet']],
    ['groups', 'Groups & members', 'குழுக்கள் & உறுப்பினர்கள்', ['/chit', '/chit/members', '/chit/group-dues', '/chit/discontinued', '/chit/bad-debt', '/chit/extra-auctions']],
    ['dues', 'Dues', 'நிலுவைகள்', ['/chit/dues', '/chit/pending', '/chit/standing']],
    ['company', 'Company', 'நிறுவனம்', ['/chit/company']]
  ],   // Reports & Cash Tally is in no group: always on the menu, under Chit home
  property: [
    ['daily', 'Daily work', 'தினசரி பணி', ['/property/collect', '/property/agreements', '/property/expenses']],
    ['reports', 'Reports', 'அறிக்கைகள்', ['/property/deposits', '/property/expense-report', '/property/summary', '/property/statement']]
  ],   // Pending rent, Payment report and the Properties and Renters lists are not in a group: always on the menu, under Dashboard
  finance: [
    ['daily', 'Daily work', 'தினசரி பணி', ['/finance/clients', '/finance/loans', '/finance/collect', '/finance/dues', '/finance/ledger']],
    ['more', 'Reports & settings', 'அறிக்கைகள் & அமைப்புகள்', ['/finance/reports', '/finance/settings']]
  ]
};
const ROOTS = ['/veg', '/chit', '/finance', '/property', '/cash'];
const inPath = (loc, path) => loc === path || (!ROOTS.includes(path) && loc.startsWith(path + '/'));
const readOpen = () => { try { return JSON.parse(localStorage.getItem('nf-menu-open') || '{}') || {}; } catch (e) { return {}; } };
const COMMON = [
  ['/reports', 'Reports', 'அறிக்கைகள்', Reports, ['reports']],
  ['/options', 'Options', 'அமைப்புகள்', Options, ['settings', 'data', 'backup']], ['/users', 'Users', 'பயனர்கள்', Users, ['users']],
  ['/roles', 'Roles', 'பங்குகள்', Roles, ['roles']], ['/activity', 'Activity', 'செயல்பாடு', Activity, ['audit']],
  ['/account', 'My account', 'என் கணக்கு', Account, []]
];
const HOME = ['/', 'Today', 'இன்று', Today, []];
// The area (menu) of a page, as the server names them for home access (services/officeHours): Vegetables by its menu group, the other businesses whole,
// the administration pages as admin. The Today page and My account are always open.
function areaOfPage(path) {
  if (path === '/' || path === '/account' || path.startsWith('/approvals')) return 'common';
  if (path === '/veg') return 'veg.dashboard';
  const g = (MENU_GROUPS.veg || []).find(x => x[3].includes(path));
  if (g) return 'veg.' + g[0];
  if (path.startsWith('/veg/')) return /pattis|farmer-patti|rate-fixing/.test(path) ? 'veg.patti' : /stock|dayend|leftover|tray|wastage/.test(path) ? 'veg.stock' : 'veg.arrivals';
  if (path === '/reports' || path.startsWith('/chit') || path === '/cash' || path.startsWith('/cash/')) return 'chit';   // Cash Management: the Chit company's cash, the same office-hours area as on the server
  for (const k of ['finance', 'property', 'expenses']) if (path === '/' + k || path.startsWith('/' + k + '/')) return k;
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
const OLD_HASH = Object.fromEntries(PAGES.map(p => [p[0] === '/' ? 'today' : p[0].slice(1), p[0]]).concat(Object.keys(OLD_REPORTS).map(p => [p.slice(1), p])));
const readBiz = () => { try { return localStorage.getItem('nf-biz') || 'daily'; } catch (e) { return 'daily'; } };

// An old Chit report address, saved as a bookmark: opens its part of Reports & Cash Tally, with the day, group or member it carried.
function OldReport() { const { pathname, search } = useLocation(); return <Navigate to={oldReportTo(pathname, search)} replace />; }

export default function App() {
  const [lang, setLangState] = useState(() => { try { return localStorage.getItem('nf-lang') || 'en'; } catch (e) { return 'en'; } });
  const setLang = l => { setLangState(l); try { localStorage.setItem('nf-lang', l); } catch (e) { /* ignore */ } };
  const L = useCallback((en, ta) => (lang === 'ta' && ta ? ta : en), [lang]);

  // 'checking' while a saved token is verified, then the signed-in user or null.
  const [user, setUser] = useState(getToken() ? 'checking' : null);
  setSuperAdmin(!!(user && user.isAdmin));
  setVegAdmin(!!(user && user !== 'checking' && (user.permissions || []).includes('vegapprove')));
  const [waiting, setWaiting] = useState({});   // requests still to be answered, by business: { chit, veg }
  useEffect(() => {
    if (!user || user === 'checking' || !(user.isAdmin || ['auction', 'veg', 'vegapprove', 'vegsuperedit'].some(k => (user.permissions || []).includes(k)))) { setWaiting({}); return undefined; }
    const get = () => api('/date-unlocks?state=pending').then(r => setWaiting(r.rows.reduce((t, x) => ({ ...t, [x.business]: (t[x.business] || 0) + 1 }), {}))).catch(() => {});
    get(); window.addEventListener('approvals-changed', get); const t = setInterval(get, 60000);
    return () => { window.removeEventListener('approvals-changed', get); clearInterval(t); };
  }, [user]);
  const [notice, setNotice] = useState('');

  const signOut = useCallback(msg => { setToken(''); setUser(null); setNotice(msg || ''); }, []);
  useEffect(() => {
    whenSignedOut(msg => { setUser(u => (u ? null : u)); setNotice(msg || 'Please sign in again.'); });
    if (getToken()) api('/auth/me').then(r => setUser(r.user)).catch(e => { if (e.status !== 401) { setUser(null); setNotice(e.message); } });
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
  if (!user) return <Login onSignedIn={u => { setNotice(''); setUser(u); }} notice={notice} L={L} lang={lang} setLang={setLang} />;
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
      if (p[3].preload && (!p[4].length || p[4].some(k => user.permissions.includes(k)))) p[3].preload().catch(() => { /* loaded when opened */ });
    }), 3000);
    return () => clearTimeout(t);
  }, [ready, user.permissions, user.collectorOnly]);

  // Run a server change, refresh the screen, then show a message. Returns the server reply, or null on failure.
  const act = useCallback(async (fn, msg) => {
    try { const res = await fn(); await reload(); if (msg) toast(msg); return res; }
    catch (e) { toast(e.message); return null; }
  }, [reload, toast]);

  if (!data) return <div className="err">{error ? <><h2>Cannot load data</h2><p className="sub">{error}</p><div className="acts" style={{ justifyContent: 'center', marginTop: 12 }}><button className="btn pri" onClick={reload}>Try again</button><button className="btn" onClick={() => signOut()}>Sign out</button></div></> : <p className="sub">Loading…</p>}</div>;

  const can = key => (key === 'auctionview' ? CHIT_VIEW.some(k => user.permissions.includes(k)) : user.permissions.includes(key));
  // A role with the Vegetables restriction 'no Pattis' (the Vegetable Collector) has no Patti menu or Patti report.
  const NO_PATTI = ['/veg/pattis', '/veg/rate-fixing', '/veg/rate-fixing-report', '/veg/daily-summary', '/veg/farmer-patti', '/veg/pending-pattis', '/veg/farmer-status', '/veg/all-pattis', '/veg/split-pattis', '/veg/owner-sales', '/veg/farmer-statement', '/veg/farmer-summary'];
  const rolePage = p => (!p[4].length || p[4].some(can)) && !(can('vegnopatti') && !user.isAdmin && NO_PATTI.includes(p[0]));
  // Outside office hours only the menus enabled for home access (the server checks the same: services/officeHours there).
  const access = user.access || { open: true, homeAreas: [] }, homeOk = path => access.open || ['common'].includes(areaOfPage(path)) || (access.homeAreas || []).includes(areaOfPage(path)) || (access.homeAreas || []).includes('page:' + path);   // a whole menu, or the sub-menu alone
  const allowedPage = p => rolePage(p) && homeOk(p[0]);
  const allowed = PAGES.filter(allowedPage);
  // Approvals (past dates of Chit and Vegetables): the Super Admin answers, the business admins ask. waiting: requests still to be answered (for the Super Admin, everyone's).
  const canApprovals = !!(user && (user.isAdmin || ['auction', 'veg', 'vegapprove', 'vegsuperedit'].some(can)));
  const businesses = BUSINESSES.map(b => ({ ...b, pages: b.pages.filter(allowedPage) })).filter(b => b.pages.length);
  const shown = businesses.filter(b => !HIDDEN_BUSINESSES.includes(b.key));
  const menuBusinesses = shown.length ? shown : businesses;
  const common = COMMON.filter(p => p[0] !== '/account' && allowedPage(p));
  // The business being worked on: the one the page belongs to, or on a common page the last one used.
  const here = BUSINESS_OF[location.pathname] || (location.pathname.startsWith('/chit/') ? 'chit' : location.pathname.startsWith('/finance/') ? 'finance' : location.pathname.startsWith('/veg/') ? 'veg' : location.pathname.startsWith('/property/') ? 'property' : undefined);
  // No business open (an employee outside office hours with no home menus, or a role with no business pages): an empty one, so the screen still has
  // its rail, Account and Sign out, and the Access denied notice.
  const biz = businesses.find(b => b.key === here) || menuBusinesses.find(b => b.key === lastBiz) || menuBusinesses[0] || { key: 'none', en: 'No menus open', ta: 'பகுதிகள் இல்லை', hint: '', pages: [] };
  const menuApprovals = canApprovals ? apprBiz(user).filter(b => !shown.length || !HIDDEN_BUSINESSES.includes(b)) : [];
  // The Chit requests are answered on Reports & Cash Tally; a user who cannot open that page now (outside their office hours) keeps the page of the requests alone.
  const apprPath = b => (b === 'chit' && allowed.some(p => p[0] === REPORTS_PATH) ? reportsPath('approvals') : '/approvals/' + b), onAppr = b => (location.pathname + location.search).startsWith(apprPath(b)) ? 'page' : undefined;
  const ctx = { waiting, data, ...lookups(data), reload, act, toast, lang, setLang, L, navigate, openSheet: setSheet, closeSheet: () => setSheet(null), user, setUser, can, signOut };
  const overlays = <>
    {sheet && <div className="ov" data-in={here} onClick={e => { if (e.target === e.currentTarget) setSheet(null); }}><div className="sheet" role="dialog" aria-modal="true">{sheet}</div></div>}
    {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    <DeletePasswordHost />
    <CreditOverrideHost />
  </>;
  if (user.collectorOnly) return <><ScreenLoadError><Suspense fallback={<p className="sub">Loading…</p>}><CollectorApp data={data} ctx={ctx} /></Suspense></ScreenLoadError>{overlays}</>;
  const name = data.settings.business;
  const deskOnly = user.permissions.length > 0 && user.permissions.every(k => k === 'vegdesk');   // the front-desk login: no Today page, it opens on the arrival entry
  const initials = user.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const toggleMenu = (id, v) => setMenuOpen(o => { const n = { ...o, [id]: v }; try { localStorage.setItem('nf-menu-open', JSON.stringify(n)); } catch (e) { /* ignore */ } return n; });
  const link = ([path, en, ta]) => <NavLink key={path} to={path} end={!['/property/agreements', '/finance/clients', '/finance/loans', '/veg/pattis', '/veg/stock', '/veg/distribution', '/veg/invoices', '/veg/returns'].includes(path)}><NavIcon path={path} />{L(en, ta)}</NavLink>;

  return (
    <>
      <div className="app" data-biz={biz.key}>
        <aside className="rail">
          <div className="brand">
            <div className="mark">{name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()}</div>
            <div><b>{name}</b><small>{L(biz.en, biz.ta)}</small></div>
            <ThemeButton L={L} />
          </div>
          {!deskOnly && <NavLink to="/" end className="home-link">{L('Today', 'இன்று')}<small>{L('All businesses at a glance', 'அனைத்து தொழில்களும் ஒரே பார்வையில்')}</small></NavLink>}
          {menuApprovals.length > 0 && <div className="appr-box"><span className="appr-title">{L('Approvals', 'அனுமதிகள்')}<small>{L('Past dates', 'பழைய தேதிகள்')}</small></span>
            {menuApprovals.map(b => <Link key={b} to={apprPath(b)} aria-current={onAppr(b)} className={'appr-link biz-' + b}>{L(APPR[b][0], APPR[b][1])}{waiting[b] > 0 && <span className="appr-count" aria-label={L(`${waiting[b]} waiting`, `${waiting[b]} காத்திருக்கிறது`)}>{waiting[b]}</span>}</Link>)}</div>}
          {menuBusinesses.length > 1 && <div className="biz-switch" role="group" aria-label={L('Business', 'தொழில்')}>
            <span className="rail-label">{L('Business', 'தொழில்')}</span>
            {menuBusinesses.map(b => (
              <button key={b.key} className={'biz-' + b.key} aria-pressed={b.key === biz.key} title={b.hint}
                onClick={() => { if (b.key !== biz.key || here !== b.key) navigate(b.pages[0][0]); }}>
                <i aria-hidden="true" /><span>{L(b.en, b.ta)}</span>
              </button>
            ))}
          </div>}
          <nav aria-label={L(biz.en, biz.ta)} data-in={here} data-quick={biz.key === 'chit' && here === 'chit' ? '' : undefined}>
            {biz.key === 'chit' && here === 'chit' && [['/', 'Today', 'இன்று'], ['/chit/home', 'Chit home', 'சீட்டு முகப்பு'], ['/chit/collect', 'Collect', 'வசூல்'], ['/chit/auction', 'Auction', 'ஏலம்'], ['/chit/payouts', 'Pay', 'வழங்கு'], ['/account', 'Account', 'கணக்கு']]
              .map(([to, en, ta]) => <NavLink key={'q' + to} to={to} end className="nav-phone">{L(en, ta)}</NavLink>)}
            {!deskOnly && <NavLink to="/" end className="nav-home">{L('Today', 'இன்று')}</NavLink>}
            {menuApprovals.map(b => <Link key={b} to={apprPath(b)} aria-current={onAppr(b)} className="nav-home nav-appr">{L(`Approvals · ${APPR[b][0]}`, `அனுமதிகள் · ${APPR[b][1]}`)}{waiting[b] > 0 ? ` (${waiting[b]})` : ''}</Link>)}
            <span className="rail-label">{L(biz.en, biz.ta)}</span>
            {MENU_GROUPS[biz.key] ? <>
              {biz.pages.filter(p => !NOT_IN_MENU.includes(p[0]) && !MENU_GROUPS[biz.key].some(g => g[3].includes(p[0]))).map(link)}
              {MENU_GROUPS[biz.key].map(([gk, en, ta, paths]) => { const pages = paths.map(x => biz.pages.find(p => p[0] === x)).filter(Boolean);
                if (!pages.length) return null;
                const id = biz.key + '.' + gk, here = pages.some(p => inPath(location.pathname, p[0])), open = here || (menuOpen[id] === undefined ? id === 'chit.daily' : menuOpen[id]);   // the Chit daily work is open until it is closed by hand
                return <div key={id} className={'menu-group' + (open ? ' open' : '') + (here ? ' here' : '')}>
                  <button type="button" className="menu-head" aria-expanded={open} onClick={() => toggleMenu(id, !open)}><span>{L(en, ta)}</span><small>{pages.length}</small><i aria-hidden="true">{open ? '▾' : '▸'}</i></button>
                  {open && <div className="menu-items">{pages.map(link)}</div>}</div>; })}
            </> : <>
              {biz.pages.filter(p => !p[5]).map(link)}
              {biz.pages.some(p => p[5] === 'masters') && <><span className="rail-label common">{L('Masters', 'முதன்மை பட்டியல்கள்')}</span>{biz.pages.filter(p => p[5] === 'masters').map(link)}</>}
              {biz.pages.some(p => p[5] === 'more') && <><span className="rail-label common">{L('More', 'மேலும்')}</span>{biz.pages.filter(p => p[5] === 'more').map(link)}</>}
            </>}
            {common.length > 0 && <><span className="rail-label common">{L('Common to all', 'அனைத்துக்கும் பொது')}</span>{common.map(link)}</>}
            <NavLink to="/account" className="nav-me">{L('Account', 'கணக்கு')}</NavLink>
          </nav>
          <div className="me">
            <NavLink to="/account" className="me-link" aria-label="My account"><span className="avatar">{initials}</span><span><b>{user.name}</b><small>{user.roleName}</small></span></NavLink>
            <button className="btn sm ghost" onClick={() => signOut()}>{L('Sign out', 'வெளியேறு')}</button>
          </div>
        </aside>
        <main data-in={here || undefined}>
          <div className={'biz-tag' + (here ? '' : ' common')}><i aria-hidden="true" />{here ? L(biz.en + ' · ' + biz.hint, biz.ta)
            : location.pathname === '/' ? L('All businesses', 'அனைத்து தொழில்கள்') : L('Common to all businesses', 'அனைத்து தொழில்களுக்கும் பொது')}</div>
          {!businesses.length && !access.open && <OutOfHours ctx={ctx} access={access} />}
          <ScreenLoadError key={location.pathname}>
            <Suspense fallback={<p className="sub">Loading…</p>}>
              <Routes>
                {deskOnly && <Route path="/" element={<Navigate to="/veg/arrival-entry" replace />} />}
                {allowed.map(([path, , , Page]) => <Route key={path} path={path} element={<Page ctx={ctx} />} />)}
                {canApprovals && <Route path="/approvals/:biz" element={<PastDates ctx={ctx} waiting={waiting} />} />}
                {canApprovals && apprBiz(user).includes('chit') && apprPath('chit') !== '/approvals/chit' && <Route path="/approvals/chit" element={<Navigate to={apprPath('chit')} replace />} />}
                {can('auctionview') && Object.keys(OLD_REPORTS).map(p => <Route key={p} path={p} element={<OldReport />} />)}
                {canApprovals && [['/approvals', apprBiz(user)[0]], ['/chit/past-dates', 'chit'], ['/veg/past-dates', 'veg']].map(([p, b]) => <Route key={p} path={p} element={<Navigate to={'/approvals/' + b} replace />} />)}
                {can('auction') && <Route path="/chit/new" element={<Chit ctx={ctx} />} />}
                {can('auctionview') && <Route path="/chit/g/:id" element={<Chit ctx={ctx} />} />}
                {PROP_VIEW.some(can) && <Route path="/property/agreements/:id" element={<Property ctx={ctx} />} />}
                {can('vegcounter') && !VEG_VIEW.some(can) && !can('vegdesk') && <Route path="/veg/load-invoices/:id" element={<Vegetables ctx={ctx} />} />}
                {can('vegdesk') && !VEG_VIEW.some(can) && ['/veg/invoices/:id', '/veg/load-invoices/:id'].map(p => <Route key={p} path={p} element={<Vegetables ctx={ctx} />} />)}
                {VEG_VIEW.some(can) && ['/veg/pattis/new', '/veg/loads/new', '/veg/buy-deliver', '/veg/pattis/:id', '/veg/pattis/:id/edit', '/veg/stock/:id', '/veg/distribution/new', '/veg/distribution/:id', '/veg/invoices/new', '/veg/invoices/:id', '/veg/parties/:id', '/veg/returns/new', '/veg/returns/:id', '/veg/load-invoices/:id'].map(p => <Route key={p} path={p} element={<Vegetables ctx={ctx} />} />)}
                {FIN_VIEW.some(can) && ['/finance/clients/:id', '/finance/loans/new', '/finance/loans/:id', '/finance/receipt/:id'].map(p => <Route key={p} path={p} element={<Finance ctx={ctx} />} />)}
                {PAGES.filter(p => rolePage(p) && !homeOk(p[0])).map(([path]) => <Route key={'ooh' + path} path={path} element={<OutOfHours ctx={ctx} access={access} />} />)}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </ScreenLoadError>
        </main>
      </div>
      {overlays}
    </>
  );
}
