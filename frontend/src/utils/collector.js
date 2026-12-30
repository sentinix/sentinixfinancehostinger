// Field Collectors: a separate login that only takes payments and sees dues, for the businesses chosen on the user (the server's User.collectFor).
export const FIELD_COLLECTOR = 'fieldcollector';
// [business, English, Tamil, the permission an admin needs to give it]
export const COLLECT_FOR = [['chit', 'Chit', 'சீட்டு', 'chitcollect'], ['finance', 'Finance', 'நிதி', 'financecollect'], ['veg', 'Vegetables', 'காய்கறிகள்', 'vegcollect']];
export const collectForText = list => COLLECT_FOR.filter(([k]) => (list || []).includes(k)).map(x => x[1]).join(', ');
// The businesses an admin can give a collector: their own (the Super Admin: all).
export const givableFor = me => COLLECT_FOR.filter(x => me.isAdmin || (me.permissions || []).includes(x[3]));
// A collector login's screens, business by business: [path, English, Tamil].
export const COLLECTOR_PAGES = {
  chit: { en: 'Chit', ta: 'சீட்டு', pages: [['/chit/collect', 'Chit collect', 'சீட்டு வசூல்'], ['/chit/dues', 'Chit dues', 'சீட்டு நிலுவை'], ['/chit/passbook', 'Passbook', 'பாஸ்புக்'], ['/chit/handover', 'Hand over cash', 'ரொக்கம் ஒப்படை']] },
  finance: { en: 'Finance', ta: 'நிதி', pages: [['/finance/collect', 'Finance collect', 'நிதி வசூல்'], ['/finance/dues', 'Finance dues', 'நிதி நிலுவை'], ['/finance/handover', 'Hand over cash', 'ரொக்கம் ஒப்படை']] },
  veg: { en: 'Vegetables', ta: 'காய்கறிகள்', pages: [['/veg/dues', 'Veg receive & dues', 'காய்கறி வரவு'], ['/veg/payments', 'My receipts', 'என் வசூல்'], ['/veg/load-invoices', 'Load invoice', 'சரக்கு பில்'], ['/veg/load-invoice-report', 'Load invoice report', 'சரக்கு பில் அறிக்கை'], ['/veg/vehicle-rent', 'Vehicle rent', 'வாகன வாடகை']] }
};
export const collectorBusinesses = user => Object.keys(COLLECTOR_PAGES).filter(b => (user.collectFor || []).includes(b));
