import React from 'react';
import { paiseINR } from './shared.js';
import { fundsShortfalls } from './funds.js';

// Where the money for a payout is: the group's own collection, and the company's overall cash and account balance (every group and the company auctions, as in the Cash book).
// When the payment is more than the group's collection, the rest has to come from the company's overall funds: say so, and say if even that is short. Figures only; nothing is blocked.
// funds: GET /chit/funds. payPaise: the money about to be paid out now (the deduction moves no money).
export default function FundsNote({ funds, payPaise = 0, L = en => en }) {
  if (!funds) return null;
  const g = funds.group, c = funds.company, { overGroupPaise: overGroup, overCompanyPaise: overCompany } = fundsShortfalls(funds, payPaise);
  return (
    <div className="note" style={{ margin: '4px 0 8px' }}>
      <div>{L('This group\'s collection', 'இந்த குழுவின் வசூல்')}: <b className={g.availablePaise < 0 ? 'neg' : ''}>{paiseINR(g.availablePaise)}</b> <span className="sub">({L(`collected ${paiseINR(g.collectedPaise)} − paid out ${paiseINR(g.paidOutPaise)}${g.refundsPaidPaise ? ` − refunds ${paiseINR(g.refundsPaidPaise)}` : ''}`, `வசூல் ${paiseINR(g.collectedPaise)} − வழங்கியது ${paiseINR(g.paidOutPaise)}${g.refundsPaidPaise ? ` − திருப்பியது ${paiseINR(g.refundsPaidPaise)}` : ''}`)})</span></div>
      <div>{L('Company overall (all groups)', 'நிறுவனம் மொத்தம் (அனைத்து குழுக்கள்)')}: <b className={c.availablePaise < 0 ? 'neg' : ''}>{paiseINR(c.availablePaise)}</b> <span className="sub">({L(`cash ${paiseINR(c.cashPaise)} + account ${paiseINR(c.accountPaise)}, company auctions included`, `ரொக்கம் ${paiseINR(c.cashPaise)} + கணக்கு ${paiseINR(c.accountPaise)}, நிறுவன ஏலங்கள் உட்பட`)})</span></div>
      {payPaise > 0 && overGroup > 0 && <div className="neg">{L(`This payment ${paiseINR(payPaise)} is ${paiseINR(overGroup)} more than this group's collection: that part comes from the company's overall funds.`, `இந்த வழங்கல் ${paiseINR(payPaise)}, இந்த குழுவின் வசூலை விட ${paiseINR(overGroup)} அதிகம்: அந்த பகுதி நிறுவனத்தின் மொத்த நிதியிலிருந்து வரும்.`)}</div>}
      {payPaise > 0 && overCompany > 0 && <div className="neg"><b>{L(`The company's overall funds are also short by ${paiseINR(overCompany)}.`, `நிறுவனத்தின் மொத்த நிதியும் ${paiseINR(overCompany)} குறைவு.`)}</b></div>}
    </div>
  );
}
