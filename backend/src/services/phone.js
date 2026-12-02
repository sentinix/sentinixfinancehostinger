// One person, one number: the same phone typed as "98765 43210", "+91 98765-43210" or "09876543210" is the same key.
function normalizePhone(p) {
  let d = String(p == null ? '' : p).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);   // India country code
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1); // trunk zero
  return d;
}
module.exports = { normalizePhone };
