import React, { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { MemberCollect, ChitDues, memberCollectPath } from './ChitMemberPay.jsx';
import ChitPassbook from './ChitPassbook.jsx';
import { passbookPath } from '../chit/passbook.js';
import FinCollect from '../finance/FinCollect.jsx';
import FinDues from '../finance/FinDues.jsx';
import FinReceipt from '../finance/FinReceipt.jsx';
import { Dues as VegDues, Payments as VegPayments } from '../veg/VegMoney.jsx';
import { LoadInvoices, LoadInvoiceDetail } from '../veg/VegLoadInvoice.jsx';
import { VehicleRent } from '../veg/VegVehicleRent.jsx';
import { VegReports } from '../veg/VegReports.jsx';
import AgentHandover from './AgentHandover.jsx';
import Account from './Account.jsx';
import { setFinLang } from '../finance/i18n.js';
import { ThemeButton } from '../components/ThemeSwitch.jsx';
import { COLLECTOR_PAGES, collectorBusinesses } from '../utils/collector.js';

// A Field Collector's own login: nothing but taking payments and seeing dues (and, for Vegetables, writing Load invoices and their reports), for the businesses chosen on their user (Chit, Finance, Vegetables).
// The server allows only these screens' calls for such a login (middleware/collectorGate.js); this shell simply shows nothing else.
function ChitCollect({ ctx, passbook = false }) {
  const [members, setMembers] = useState(null), [error, setError] = useState(''), [sp] = useSearchParams();
  useEffect(() => { api('/chit/members').then(r => setMembers(r.members)).catch(e => setError(e.message)); }, []);
  if (error) return <div className="alert" role="alert">{error}</div>;
  if (!members) return <p className="sub">{ctx.L('Loading…', 'ஏற்றுகிறது…')}</p>;
  if (passbook) return <ChitPassbook L={ctx.L} members={members} canCollect fieldLogin business={ctx.data.settings.business} memberId={sp.get('m') || ''} groupId={sp.get('g') || ''}
    onPick={(id, g) => ctx.navigate(passbookPath(id, g), { replace: !!sp.get('m') })} />;
  return <MemberCollect L={ctx.L} members={members} canEdit={false} canCollect toast={ctx.toast} links={false} memberId={sp.get('m') || ''}
    onPick={id => ctx.navigate(memberCollectPath(id), { replace: true })} />;
}

export default function CollectorApp({ data, ctx }) {
  const { L, user, signOut } = ctx, location = useLocation(), navigate = useNavigate();
  setFinLang(ctx.lang);
  const mine = collectorBusinesses(user);
  const here = mine.find(b => location.pathname.startsWith('/' + b + '/')) || mine[0];
  const c = { ...ctx, navigate };
  const name = data.settings.business;
  const initials = user.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const first = mine.length ? COLLECTOR_PAGES[mine[0]].pages[0][0] : '/account';
  return (
    <div className="app collector-app" data-biz={here || undefined}>
      <aside className="rail">
        <div className="brand">
          <div className="mark">{name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()}</div>
          <div><b>{name}</b><small>{L('Collector', 'வசூலிப்பவர்')}</small></div>
          <ThemeButton L={L} />
        </div>
        <nav data-in={here || undefined} aria-label={L('Collection', 'வசூல்')}>
          {mine.map(b => <React.Fragment key={b}>
            <span className="rail-label">{L(COLLECTOR_PAGES[b].en, COLLECTOR_PAGES[b].ta)}</span>
            {COLLECTOR_PAGES[b].pages.filter(([path]) => !(path === '/finance/handover' && mine.includes('chit'))).map(([path, en, ta]) => <NavLink key={path} to={path}>{L(en, ta)}</NavLink>)}
          </React.Fragment>)}
          <NavLink to="/account" className="nav-me">{L('Account', 'கணக்கு')}</NavLink>
        </nav>
        <div className="me">
          <NavLink to="/account" className="me-link" aria-label="My account"><span className="avatar">{initials}</span><span><b>{user.name}</b><small>{L('Collector', 'வசூலிப்பவர்')} · {mine.map(b => L(COLLECTOR_PAGES[b].en, COLLECTOR_PAGES[b].ta)).join(', ')}</small></span></NavLink>
          <button className="btn sm ghost" onClick={() => signOut()}>{L('Sign out', 'வெளியேறு')}</button>
        </div>
      </aside>
      <main data-in={here || undefined}>
        {!mine.length && <div className="panel"><p className="note">{L('No business is chosen for this collector yet. Ask the office to choose Chit, Finance or Vegetables on your user.', 'இந்த வசூலிப்பவருக்கு இன்னும் தொழில் தேர்வு செய்யப்படவில்லை.')}</p></div>}
        <Routes>
          {mine.includes('chit') && <>
            <Route path="/chit/collect" element={<div className="ac chit-ui"><ChitCollect ctx={c} /></div>} />
            <Route path="/chit/handover" element={<AgentHandover ctx={c} />} />
            <Route path="/chit/passbook" element={<div className="ac chit-ui"><ChitCollect ctx={c} passbook /></div>} />
            <Route path="/chit/dues" element={<div className="ac chit-ui"><ChitDues L={L} links={false} business={data.settings.business} onCollect={id => navigate(memberCollectPath(id))} /></div>} />
          </>}
          {mine.includes('finance') && <>
            <Route path="/finance/collect" element={<div className="fin"><FinCollect ctx={c} /></div>} />
            <Route path="/finance/handover" element={<AgentHandover ctx={c} />} />
            <Route path="/finance/dues" element={<div className="fin"><FinDues ctx={c} /></div>} />
            <Route path="/finance/receipt/:id" element={<div className="fin"><FinReceipt ctx={c} /></div>} />
          </>}
          {mine.includes('veg') && <>
            <Route path="/veg/dues" element={<div className="fin veg"><VegDues ctx={c} /></div>} />
            <Route path="/veg/payments" element={<div className="fin veg"><VegPayments ctx={c} /></div>} />
            <Route path="/veg/load-invoices" element={<div className="fin veg"><LoadInvoices ctx={c} /></div>} />
            <Route path="/veg/vehicle-rent" element={<div className="fin veg"><VehicleRent ctx={c} /></div>} />
            <Route path="/veg/load-invoices/:id" element={<div className="fin veg"><LoadInvoiceDetail ctx={c} /></div>} />
            <Route path="/veg/load-invoice-report" element={<div className="fin veg"><VegReports key="li" ctx={c} fixed="loadinvoices" /></div>} />
          </>}
          <Route path="/account" element={<Account ctx={c} />} />
          <Route path="*" element={<Navigate to={first} replace />} />
        </Routes>
      </main>
    </div>
  );
}
