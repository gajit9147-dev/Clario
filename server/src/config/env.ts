import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '..', '..', '..');

dotenv.config({ path: path.join(repoRoot, '.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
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
