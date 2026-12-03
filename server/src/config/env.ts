import { isIP } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '..', '..', '..');

dotenv.config({ path: path.join(repoRoot, '.env') });

const TRUST_PROXY_PRESETS = new Set(['loopback', 'linklocal', 'uniquelocal']);
const MAX_TRUST_PROXY_HOPS = 10;

export type TrustProxyConfig = false | number | string | string[];

function isValidCidr(entry: string): boolean {
  const parts = entry.split('/');
  if (parts.length !== 2) {
    return false;
  }
  const [ip, prefixStr] = parts;
  if (ip === undefined || prefixStr === undefined || !/^\d+$/.test(prefixStr)) {
    return false;
  }
  const ipVersion = isIP(ip);
  const prefix = Number(prefixStr);
  if (ipVersion === 4) {
    return prefix >= 0 && prefix <= 32;
  }
  if (ipVersion === 6) {
    return prefix >= 0 && prefix <= 128;
  }
  return false;
}

function parseTrustProxy(rawValue: string, ctx: z.RefinementCtx): TrustProxyConfig {
  const trimmed = rawValue.trim();
  if (trimmed.length === 0) {
    ctx.addIssue({
      code: 'custom',
      message: 'TRUST_PROXY must not be empty',
    });
    return z.NEVER;
  }

  const lower = trimmed.toLowerCase();
  if (lower === 'false' || trimmed === '0') {
    return false;
  }

  if (lower === 'true' || lower === 'yes' || lower === 'on' || trimmed === '*') {
    ctx.addIssue({
      code: 'custom',
      message:
        'TRUST_PROXY cannot be enabled globally ("true"); use "false", a hop count (1-10), a preset (loopback, linklocal, uniquelocal), or explicit proxy IPs/CIDRs',
    });
    return z.NEVER;
  }

  if (/^\d+$/.test(trimmed)) {
    const hops = Number(trimmed);
    if (!Number.isSafeInteger(hops) || hops < 1 || hops > MAX_TRUST_PROXY_HOPS) {
      ctx.addIssue({
        code: 'custom',
        message: `TRUST_PROXY hop count must be between 1 and ${String(MAX_TRUST_PROXY_HOPS)}`,
      });
      return z.NEVER;
    }
    return hops;
  }

  const entries = trimmed.split(',').map((entry) => entry.trim());
  if (entries.some((entry) => entry.length === 0)) {
    ctx.addIssue({
      code: 'custom',
      message: 'TRUST_PROXY list must not contain empty entries',
    });
    return z.NEVER;
  }

  const normalizedEntries: string[] = [];
  for (const entry of entries) {
    const entryLower = entry.toLowerCase();
    if (TRUST_PROXY_PRESETS.has(entryLower)) {
      normalizedEntries.push(entryLower);
      continue;
    }
    if (isIP(entry) !== 0 || isValidCidr(entry)) {
      normalizedEntries.push(entry);
      continue;
    }
    ctx.addIssue({
      code: 'custom',
      message: `Invalid TRUST_PROXY entry "${entry}"; expected "false", hop count (1-${String(MAX_TRUST_PROXY_HOPS)}), preset, IP, or CIDR`,
    });
    return z.NEVER;
  }

  return normalizedEntries.length === 1 ? (normalizedEntries[0] as string) : normalizedEntries;
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  TRUST_PROXY: z.string().default('false').transform(parseTrustProxy),
  CORS_ORIGIN: z
    .string()
    .trim()
    .min(1, 'CORS_ORIGIN must not be empty')
    .default('http://localhost:5173'),
  LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
  KNOWLEDGE_DATA_DIR: z.string().trim().min(1).default('knowledge'),
  GEMINI_API_KEY: z
    .string()
    .trim()
    .optional()
    .transform((val) => (val !== undefined && val.length > 0 ? val : undefined)),
  GEMINI_MODEL: z.string().trim().min(1).default('gemini-2.5-flash'),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(15000),
  GEMINI_MAX_RETRIES: z.coerce.number().int().min(0).max(3).default(1),
  AI_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(30),
  AI_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3600000).default(60000),
  UPLOAD_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(10),
  UPLOAD_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3600000).default(60000),
  SESSION_CREATE_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(30),
  SESSION_CREATE_RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(3600000)
    .default(60000),
  OCR_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  OCR_MAX_PAGES: z.coerce.number().int().min(1).max(5).default(5),
  OCR_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(30000),
  OCR_MAX_CONCURRENT_JOBS: z.coerce.number().int().min(1).max(2).default(1),
  OCR_MAX_RSS_MB: z.coerce.number().int().min(256).max(16384).default(1536),
  SESSION_TTL_MS: z.coerce.number().int().min(1000).max(86400000).default(1800000),
  SESSION_CLEANUP_INTERVAL_MS: z.coerce.number().int().min(0).max(3600000).default(300000),
});

export type EnvConfig = z.infer<typeof envSchema> & {
  resolvedKnowledgeDir: string;
};

export function loadEnvConfig(rawEnv: NodeJS.ProcessEnv = process.env): EnvConfig {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }

  const data = parsed.data;
  const resolvedKnowledgeDir = path.isAbsolute(data.KNOWLEDGE_DATA_DIR)
    ? data.KNOWLEDGE_DATA_DIR
    : path.resolve(repoRoot, data.KNOWLEDGE_DATA_DIR);

  return {
    ...data,
    resolvedKnowledgeDir,
  };
}
