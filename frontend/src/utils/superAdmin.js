// Who is signed in is the Owner: in Chit only they change or reverse records (groups, members, auctions, payouts…), and only they key in an earlier day
// without an approval (the server checks it too: services/pastDate.js). App.jsx sets it whenever the signed-in user changes.
let flag = false;
export const setSuperAdmin = v => { flag = !!v; };
export const isSuperAdmin = () => flag;
// Who may correct or reverse an auction, a payout or another dated Chit entry: the Owner, and the Manager for today's (or a day the Owner approved: the server says so).
let fixes = false;
export const setCanCorrect = v => { fixes = !!v; };
export const canCorrect = () => flag || fixes;
