import { createApp } from './app.js';
import { loadEnvConfig } from './config/env.js';

const env = loadEnvConfig();
const app = createApp({ env });

const server = app.listen(env.PORT, '0.0.0.0', () => {
  console.info(`Clario server listening on port ${String(env.PORT)} (${env.NODE_ENV})`);
});

const SHUTDOWN_GRACE_MS = 10_000;

function shutdown(signal: string): void {
  console.info(`Received ${signal}, shutting down Clario server...`);
  // Report sessions live only in memory; stop accepting work, then drop idle keep-alive sockets
  // so close() can finish. The forced exit is a backstop for requests that never complete.
  const forceExit = setTimeout(() => {
    console.error('Graceful shutdown timed out; exiting.');
    process.exit(1);
  }, SHUTDOWN_GRACE_MS);
  forceExit.unref();
  server.close(() => {
    process.exit(0);
  });
  server.closeIdleConnections();
}

process.on('unhandledRejection', (reason) => {
  const name = reason instanceof Error ? reason.name : 'UnknownRejection';
  console.error(`Unhandled promise rejection (${name}); shutting down.`);
  shutdown('unhandledRejection');
});

process.on('SIGINT', () => {
  shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
