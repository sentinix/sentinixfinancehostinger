const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const env = require('./config/env');
const routes = require('./routes');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', env.TRUST_PROXY); // so sign-in limits see the visitor's address behind a host's proxy
// The browser may read Content-Disposition, so a backup downloads under its dated name from another address too.
app.use(cors({ origin: env.CORS_ORIGIN.length ? env.CORS_ORIGIN : true, credentials: env.CORS_ORIGIN.length > 0, exposedHeaders: ['Content-Disposition'] }));
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => { if (req.body === undefined) req.body = {}; next(); }); // Express 5 leaves body undefined when empty

app.use('/api', routes);
app.use('/api', notFound);

// Optional: when frontend/dist exists (npm run build), serve the React app from this same server.
const dist = path.join(__dirname, '..', '..', 'frontend', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use(errorHandler);

module.exports = app;
