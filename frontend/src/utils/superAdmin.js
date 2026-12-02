// Who is signed in is the Super Admin: in Chit only they change or reverse records (groups, members, auctions, payouts…), and only they key in an earlier day
// without an approval (the server checks it too: services/pastDate.js). App.jsx sets it whenever the signed-in user changes.
let flag = false;
export const setSuperAdmin = v => { flag = !!v; };
export const isSuperAdmin = () => flag;
// The Vegetable Admin (the approve permission) can restore deleted arrivals and key in an earlier day of Vegetables, like the Super Admin.
let vflag = false;
export const setVegAdmin = v => { vflag = !!v; };
export const isVegAdmin = () => flag || vflag;
