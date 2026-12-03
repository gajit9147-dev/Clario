import { createApp } from './app.js';
import { loadEnvConfig } from './config/env.js';

const env = loadEnvConfig();
const app = createApp({ env });

const server = app.listen(env.PORT, '0.0.0.0', () => {
  console.info(`Clario server listening on port ${String(env.PORT)} (${env.NODE_ENV})`);
});

function shutdown(signal: string): void {
  console.info(`Received ${signal}, shutting down Clario server...`);
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => {
  shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
