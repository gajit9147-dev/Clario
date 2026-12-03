import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { createRateLimiter } from '../server/dist/middleware/rateLimiter.js';

// Worst case for the limiter: the client map is full of live clients and a flood of brand-new
// addresses keeps arriving, so every request triggers a prune scan and is refused.
const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 100, maxTrackedClients: 1000 });
const res = { setHeader: () => undefined };
const noop = () => undefined;
for (let c = 0; c < 1000; c += 1) {
  for (let h = 0; h < 100; h += 1) limiter({ ip: `10.0.${c >> 8}.${c & 255}` }, res, noop);
}
const N = 2000;
const t0 = performance.now();
for (let i = 0; i < N; i += 1) limiter({ ip: `203.0.${i >> 8}.${i & 255}` }, res, noop);
const ms = performance.now() - t0;
process.stdout.write(`full-map new-client rejection: ${(ms / N).toFixed(3)} ms/request\n`);
