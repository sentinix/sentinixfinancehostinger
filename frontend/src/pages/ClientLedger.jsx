import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client.js';
import { setBusiness } from '../chit/exportTable.js';
import { directory, link, placeOf } from '../ledger/ledger.js';
import { filterText } from '../ledger/text.js';
import ClientView from '../ledger/ClientView.jsx';
import Directory from '../ledger/Directory.jsx';
import Dues from '../ledger/Dues.jsx';
import ProfitLoss from '../ledger/ProfitLoss.jsx';
import Tds from '../ledger/Tds.jsx';
import { CHIT_VIEW } from '../chit/shared.js';
import { FIN_VIEW } from '../finance/fin.js';

// Chit + Finance Ledger: one client over both businesses, everyone's dues, the profit and loss and the TDS register, under one filter (All / Chit only / Finance only) that every tab
// and the print follow. A login with only one of the two businesses sees that one, with no filter.
export default function ClientLedger({ ctx }) {
  const { L, can, data, toast } = ctx, [params] = useSearchParams(), navigate = useNavigate();
  const sees = { chit: CHIT_VIEW.some(can), finance: FIN_VIEW.some(can) }, place = placeOf(params, sees), { tab, f, key } = place;
  const [d, setD] = useState(null), [error, setError] = useState('');
  setBusiness(data.settings.business);
  const load = useCallback(() => api('/client-ledger/clients').then(r => { setD(r); setError(''); }).catch(e => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const list = useMemo(() => (d ? directory(d.rows, f) : []), [d, f]);
  const go = (o, replace) => navigate(link(place, o), { replace: !!replace });
  const tabs = [['client', L('Client Details & Print', 'வாடிக்கையாளர் விவரம் & அச்சு')], ['clients', L('Client Directory', 'வாடிக்கையாளர் பட்டியல்')], ['dues', L('Dues & Shortages', 'நிலுவை & பாக்கிகள்')],
    ...(can('plview') ? [['pl', L('Profit & Loss', 'லாபம் & நஷ்டம்')]] : []), ...(can('tds') ? [['tds', L('TDS (Payable & Receivable)', 'TDS (செலுத்த & பெற)')]] : [])], closed = !tabs.some(t => t[0] === tab);
  const shared = { L, f, d, list, reload: load, toast, onOpen: k => go({ tab: 'client', key: k }) };
  return (
    <div className="ac cl db">
      <div className="cl-head no-print">
        <h1>{L('Chit + Finance Ledger', 'சீட்டு + நிதி லெட்ஜர்')}</h1>
        {sees.chit && sees.finance ? <div className="cl-filter" role="group" aria-label={L('Show', 'காட்டு')}>{['all', 'chit', 'finance'].map(k => <Link key={k} to={link(place, { f: k })} replace className={'cl-f-' + k} aria-current={f === k ? 'true' : undefined}>{filterText(L, k)}</Link>)}</div>
          : <span className="chip">{filterText(L, f)}</span>}
      </div>
      <div role="navigation" className="rp-tabs cl-tabs" aria-label={L('Parts of the ledger', 'லெட்ஜர் பகுதிகள்')}>{tabs.map(([k, text]) => <Link key={k} to={link(place, { tab: k })} aria-current={tab === k ? 'page' : undefined}>{text}</Link>)}</div>
      {error && <p className="alert" role="alert">{error} <button type="button" className="btn sm" onClick={load}>{L('Try again', 'மீண்டும் முயற்சி')}</button></p>}
      {closed ? <div className="alert" role="alert">{L('Your role does not open this.', 'உங்கள் பங்குக்கு இது திறக்காது.')}</div> : tab === 'pl' ? <ProfitLoss L={L} f={f} today={data.today} /> : !d ? !error && <div className="panel"><p className="note">{L('Loading…', 'ஏற்றுகிறது…')}</p></div>
        : tab === 'client' ? <ClientView key={key} {...shared} who={key} business={data.settings.business} onPick={k => go({ key: k }, true)} /> : tab === 'clients' ? <Directory {...shared} /> : tab === 'dues' ? <Dues {...shared} /> : <Tds {...shared} today={data.today} challan={params.get('challan') || ''} />}
    </div>
  );
}
