// Words shared by the Investor Borrowings screens.
export const MODES = L => [['cash', L('Cash', 'ரொக்கம்')], ['bank', L('Bank / UPI', 'வங்கி / UPI')]];
export const modeText = (L, m) => (MODES(L).find(x => x[0] === m) || ['', m])[1];
export const SECURITY = L => [['none', L('None', 'இல்லை')], ['note', L('Promissory note', 'கடன் பத்திரம்')], ['cheque', L('Cheque', 'காசோலை')], ['both', L('Note and cheque', 'பத்திரமும் காசோலையும்')]];
export const securityText = (L, s) => (!s || s.kind === 'none' ? L('None', 'இல்லை') : SECURITY(L).find(x => x[0] === s.kind)[1] + (s.details ? ` · ${s.details}` : ''));
// [tone, words] of where a borrowing stands.
export const stateOf = (L, b) => ({ late: ['bad', L(`${b.daysLate} day${b.daysLate === 1 ? '' : 's'} late`, `${b.daysLate} நாள் தாமதம்`)], due: ['gold', L('Due today', 'இன்று தர வேண்டும்')], settle: ['gold', L('Interest to settle', 'வட்டி பாக்கி')], ok: ['good', L('Up to date', 'நிலுவை இல்லை')], closed: ['mute', L('Closed', 'முடிந்தது')] }[b.state]);
