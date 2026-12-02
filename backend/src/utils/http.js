// Small helpers for input cleaning and friendly errors.
class HttpError extends Error { constructor(message, status = 400, extra = null) { super(message); this.status = status; this.extra = extra; } }

const str = v => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, 80);
const fail = (msg, status = 400, extra = null) => { throw new HttpError(msg, status, extra); };
const need = (v, msg) => { if (!v) fail(msg); return v; };
const ok = (res, extra) => res.json({ ok: true, ...extra });

module.exports = { HttpError, str, fail, need, ok };
