const env = require('./config/env');
const { connectDB, disconnectDB, safeUri } = require('./config/db');
const { prepareDatabase } = require('./services/dataService');
const app = require('./app');

async function start() {
  try {
    await connectDB();
    await prepareDatabase();
  } catch (err) {
    console.error(`Could not connect to MongoDB at ${safeUri(env.MONGODB_URI)}: ${err.message}`);
    console.error('Check MONGODB_URI in backend/.env, and on a managed database (Atlas, DigitalOcean) allow this machine\'s IP address.');
    process.exit(1);
  }
  const server = app.listen(env.PORT, () => console.log(`Nellai Fruits API running on http://localhost:${env.PORT}/api`));
  const stop = () => server.close(() => disconnectDB().finally(() => process.exit(0)));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

start();
