import React from 'react';
import { Link } from 'react-router-dom';
import { link } from './ledger.js';

// From Chit → Reports and Finance → Reports to the one income, profit and TDS register of the company (the Chit + Finance Ledger), opened on both businesses together.
export default function SharedLinks({ L, tds = true }) {
  const at = tab => link({ tab, f: 'all', key: '' });
  return <div className="shared-links"><span>{L('Chit and Finance together:', 'சீட்டு, நிதி இரண்டும் சேர்த்து:')}</span><Link to={at('pl')}>{L('Total income & P&L', 'மொத்த வருமானம் & லாப நஷ்டம்')}</Link>{tds && <Link to={at('tds')}>{L('TDS: challans and Form 26AS', 'TDS: சலான்கள், படிவம் 26AS')}</Link>}</div>;
}
