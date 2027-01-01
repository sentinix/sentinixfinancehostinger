// The Cashier's screens: the counter's work and nothing else. The server keeps its own list (backend middleware/cashierGate.js).
export const CASHIER_ROLE = 'CASHIER';
const PAGES = ['/chit/collect', '/chit/collection', '/chit/passbook', '/chit/dues', '/chit/group-dues', '/chit/bad-debt', '/finance/clients', '/finance/collect', '/finance/dues', '/cash/handover', '/expenses', '/expenses/list', '/account'];
export const cashierOpens = path => PAGES.includes(path);
