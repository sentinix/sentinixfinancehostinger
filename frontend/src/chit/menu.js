// The Chit menu: eight modules in three sections, one list for the side menu (App.jsx) and the bar at the top of every Chit screen (pages/Chit.jsx). A module opens on its
// first screen; its other screens are the tabs under the bar. Every screen keeps its own address, so links and bookmarks to it still work.
import { REPORTS_PATH } from './reports.js';

export const SECTIONS = [['daily', 'Daily Work', 'தினசரி பணி'], ['ledgers', 'Groups & Ledgers', 'குழுக்கள் & பேரேடுகள்'], ['reports', 'Reports & Tally', 'அறிக்கைகள் & சரிபார்ப்பு']];

// key, section, name, and the screens: [address, English, Tamil]. ownTabs: the screens draw their own switch, so no tabs are added above them.
export const MODULES = [
  { key: 'home', section: 'daily', en: 'Chit home', ta: 'சீட்டு முகப்பு', pages: [['/chit/home', 'Chit home', 'சீட்டு முகப்பு']] },
  { key: 'collection', section: 'daily', en: 'Collection', ta: 'வசூல்', ownTabs: true, pages: [['/chit/collect', 'By member', 'உறுப்பினர் வாரியாக'], ['/chit/collection', 'By group', 'குழு வாரியாக']] },
  { key: 'auctions', section: 'daily', en: 'Auctions', ta: 'ஏலங்கள்', pages: [['/chit/auction', 'Monthly auction', 'மாத ஏலம்'], ['/chit/extra-auctions', 'Extra auctions', 'கூடுதல் ஏலங்கள்'], ['/chit/company', 'Company auctions', 'நிறுவன ஏலங்கள்']] },
  { key: 'payouts', section: 'daily', en: 'Pay winners', ta: 'வெற்றியாளர் தொகை', pages: [['/chit/payouts', 'Pay winners', 'வெற்றியாளர்களுக்கு வழங்கு']] },
  { key: 'groups', section: 'ledgers', en: 'Groups & members', ta: 'குழுக்கள் & உறுப்பினர்கள்', pages: [['/chit', 'Groups', 'குழுக்கள்'], ['/chit/members', 'Members', 'உறுப்பினர்கள்'], ['/chit/discontinued', 'Discontinued', 'விலகியவர்கள்']] },
  { key: 'ledgers', section: 'ledgers', en: 'Passbook & ledgers', ta: 'பாஸ்புக் & பேரேடுகள்', pages: [['/chit/passbook', 'Member passbook', 'உறுப்பினர் பாஸ்புக்'], ['/chit/sheet', 'Month sheet', 'மாதத் தாள்'], ['/chit/standing', 'Member standing', 'உறுப்பினர் நிலை']] },
  { key: 'dues', section: 'ledgers', en: 'Dues & pending', ta: 'நிலுவைகள்', pages: [['/chit/dues', 'Dues & shortage', 'நிலுவை & பற்றாக்குறை'], ['/chit/group-dues', 'Group dues', 'குழு வாரி நிலுவை'], ['/chit/pending', 'Pending members', 'நிலுவை உறுப்பினர்கள்'], ['/chit/bad-debt', 'Bad debt', 'வராக்கடன்']] },
  { key: 'reports', section: 'reports', en: 'Reports & Cash Tally', ta: 'அறிக்கைகள் & ரொக்கச் சரிபார்ப்பு', ownTabs: true, pages: [[REPORTS_PATH, 'Reports & Cash Tally', 'அறிக்கைகள் & ரொக்கச் சரிபார்ப்பு']] }
];

// The first screen of a module this login opens (none: the module is not on its menu). allows: ctx.allows.
export const firstOpen = (allows, m) => m.pages.find(p => allows(p[0]));

// The module a screen belongs to. One group (/chit/g/…) and the new group screen are in Groups & members.
export const moduleOf = path => MODULES.find(m => m.pages.some(p => p[0] === path)) || (path === '/chit/new' || path.startsWith('/chit/g/') ? MODULES.find(m => m.key === 'groups') : undefined);
