// Past-date approvals, business by business: [key, English, Tamil, who may ask]. As the server has it (backend services/pastDate.js).
export const APPROVALS = [['chit', 'Chit', 'சீட்டு', ['auction']], ['finance', 'Finance', 'நிதி', ['finance', 'financeapprove']], ['investors', 'Investor Borrowings', 'முதலீட்டாளர் கடன்கள்', ['invborrow']], ['cash', 'Cash & Expenses', 'பணம் & செலவுகள்', ['cashentry', 'expenses']]];
export const approvalName = (L, key) => { const a = APPROVALS.find(x => x[0] === key); return a ? L(a[1], a[2]) : key; };
// The Owner answers them all. The Manager asks for each business they work in; any other role that runs the chits asks for Chit (the other businesses have no past-date rule for it). A Cashier works on today only.
export const approvalBusinesses = user => APPROVALS.filter(([k, , , keys]) => user.isAdmin || (user.role !== 'CASHIER' && (k === 'chit' || user.role === 'MANAGER') && keys.some(p => (user.permissions || []).includes(p)))).map(a => a[0]);
