// Express 5 passes errors from async controllers here automatically.
function notFound(req, res) { res.status(404).json({ error: 'No such API route: ' + req.method + ' ' + req.originalUrl }); }

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON' });
  if (err.status) return res.status(err.status).json({ error: err.message, ...(err.extra || {}) });                       // our own HttpError
  if (err.code === 11000) return res.status(400).json({ error: 'That record already exists' });       // unique index
  if (err.name === 'ValidationError') return res.status(400).json({ error: Object.values(err.errors).map(e => e.message).join(', ') });
  if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid value for ' + err.path });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
}

module.exports = { notFound, errorHandler };
