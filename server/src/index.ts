import { createApp } from './app.js';
import { config } from './config.js';
import { closeDb, getDb } from './db/database.js';

// Initialize SQLite schema before accepting requests
getDb();

const app = createApp();
const server = app.listen(config.port, config.host, () => {
  console.log(
    `[karazin-registry-api] Listening on http://${config.host}:${config.port} (env=${config.nodeEnv}, db=${config.dbPath})`
  );
});

process.on('unhandledRejection', (reason) => {
  console.error('[karazin-registry-api] Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[karazin-registry-api] Uncaught exception:', err);
});

let isShuttingDown = false;
function shutdown(signal: string): void {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[karazin-registry-api] Received ${signal}, shutting down gracefully...`);
  server.close(() => {
    closeDb();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
