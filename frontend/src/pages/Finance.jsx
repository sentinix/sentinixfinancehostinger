import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import FinDashboard from '../finance/FinDashboard.jsx';
import { ClientList, ClientProfile } from '../finance/FinClients.jsx';
import { LoanList, LoanForm, LoanDetail } from '../finance/FinLoans.jsx';
import FinCollect from '../finance/FinCollect.jsx';
import FinDues from '../finance/FinDues.jsx';
import FinLedger from '../finance/FinLedger.jsx';
import FinReports from '../finance/FinReports.jsx';
import FinSettings from '../finance/FinSettings.jsx';
import FinReceipt from '../finance/FinReceipt.jsx';
import { may } from '../finance/ui.jsx';
import { T, setFinLang } from '../finance/i18n.js';

// The Finance business: one lazily-loaded page that shows the screen for the path. Self-contained: it uses /api/finance only.
export default function Finance({ ctx }) {
  setFinLang(ctx.lang);   // every Finance screen below reads it through T()
  const p = useLocation().pathname.replace(/\/+$/, '');
  let screen;
  if (p === '/finance') screen = <FinDashboard ctx={ctx} />;
  else if (p === '/finance/clients') screen = <ClientList ctx={ctx} />;
  else if (p.startsWith('/finance/clients/')) screen = <ClientProfile ctx={ctx} />;
  else if (p === '/finance/loans') screen = <LoanList ctx={ctx} />;
  else if (p === '/finance/loans/new') screen = may(ctx, 'finance', 'financeapprove') ? <LoanForm ctx={ctx} /> : <p className="note">{T('Creating a loan needs the Finance permission.')}</p>;
  else if (p.startsWith('/finance/loans/')) screen = <LoanDetail ctx={ctx} />;
  else if (p === '/finance/collect') screen = <FinCollect ctx={ctx} />;
  else if (p === '/finance/dues') screen = <FinDues ctx={ctx} />;
  else if (p === '/finance/ledger') screen = <FinLedger ctx={ctx} />;
  else if (p === '/finance/reports') screen = <FinReports ctx={ctx} />;
  else if (p === '/finance/pl' || p === '/finance/tds') return <Navigate to={'/client-ledger?tab=' + p.slice(9)} replace />;   // one register for Chit and Finance together
  else if (p === '/finance/settings') screen = <FinSettings ctx={ctx} />;
  else if (p.startsWith('/finance/receipt/')) screen = <FinReceipt ctx={ctx} />;
  else screen = <FinDashboard ctx={ctx} />;
  return <div className="fin">{screen}</div>;
}
