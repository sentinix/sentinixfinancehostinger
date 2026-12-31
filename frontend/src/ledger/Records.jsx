import React, { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { on } from './ledger.js';
import { dateText } from './text.js';

const NAMES = L => ({ auctions: L('Chit auctions', 'சீட்டு ஏலங்கள்'), collections: L('Chit collections', 'சீட்டு வசூல்'), loans: L('Finance loans', 'நிதிக் கடன்கள்'), interest: L('Loan interest charged', 'விதித்த கடன் வட்டி'), receipts: L('Finance receipts', 'நிதி ரசீதுகள்'), financeExpenses: L('Finance expenses', 'நிதிச் செலவுகள்'), investorInterest: L('Interest paid to investors', 'முதலீட்டாளர் வட்டி'), expenses: L('Expenses menu', 'செலவுகள் பட்டியல்'), cashExpenses: L('Cash Management expenses', 'பண மேலாண்மைச் செலவுகள்') });
const SIDE = { auctions: 'chit', collections: 'chit', loans: 'finance', interest: 'finance', receipts: 'finance', financeExpenses: 'finance', expenses: 'common', investorInterest: 'common', cashExpenses: 'common' };

// What is stored at all, from the first date to the last, so that a ₹0 above explains itself: nothing entered, or entered on other dates. turn: changes when the page loaded again.
export default function Records({ L, f, range, turn }) {
  const { from, to } = range, [d, setD] = useState(null), names = NAMES(L);
  useEffect(() => { let live = true; if (from <= to) api(`/client-ledger/records?from=${from}&to=${to}`).then(x => live && setD(x), () => live && setD(null)); return () => { live = false; }; }, [from, to, turn]);
  if (!d) return null;
  const list = d.list.filter(x => SIDE[x.key] === 'common' || on(f, SIDE[x.key])), unread = list.reduce((t, x) => t + x.unread, 0);
  return <div className="panel cl-found no-print"><h2>{L('Records in the app', 'பதிவில் உள்ளவை')}</h2>
    <p className="sub">{L(`What is entered, and how much of it is in ${dateText(d.from)} to ${dateText(d.to)}. If a line above is ₹0, see here whether anything is entered on these dates.`, `பதிவானவை, அவற்றில் ${dateText(d.from)} முதல் ${dateText(d.to)} வரை உள்ளவை. மேலே ₹0 என்றால், இந்தத் தேதிகளில் பதிவு உள்ளதா என இங்கே பார்க்கவும்.`)}</p>
    <ul>{list.map(x => <li key={x.key}><span>{names[x.key]}</span>{x.count ? <><b className="num">{L(`${x.within} of ${x.count}`, `${x.count}-இல் ${x.within}`)}</b><small>{x.first ? L(`${dateText(x.first)} to ${dateText(x.last)}`, `${dateText(x.first)} முதல் ${dateText(x.last)} வரை`) : ''}</small></> : <><b>0</b><small>{L('Nothing entered yet', 'இன்னும் பதிவு இல்லை')}</small></>}</li>)}</ul>
    {unread > 0 && <p className="cl-ask">{L(`${unread === 1 ? '1 record has' : `${unread} records have`} a date that cannot be read, so no report counts ${unread === 1 ? 'it' : 'them'}: ${list.filter(x => x.unread).map(x => `${names[x.key]} ${x.unread}`).join(', ')}.`, `${unread} பதிவுகளின் தேதியைப் படிக்க முடியவில்லை; எந்த அறிக்கையிலும் சேராது: ${list.filter(x => x.unread).map(x => `${names[x.key]} ${x.unread}`).join(', ')}.`)}</p>}
  </div>;
}
