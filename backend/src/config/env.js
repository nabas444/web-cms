import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..', '..');

const DEFAULT_DEV_JWT_SECRET = 'dev-only-secret-change-me-at-least-32-characters-long';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  APP_BASE_URL: z.string().url().default('http://localhost:5173'),
  PUBLIC_VERIFY_BASE_URL: z.string().url().default('http://localhost:5173'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

  DB_HOST: z.string().min(1).default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
  DB_USER: z.string().min(1).default('root'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().min(1).default('aau_clearance'),
  DB_NAME_TEST: z.string().min(1).default('aau_clearance_test'),

  SESSION_JWT_SECRET: z
    .string()
    .min(32, 'SESSION_JWT_SECRET must be at least 32 characters')
    .default(DEFAULT_DEV_JWT_SECRET),
  SESSION_COOKIE_NAME: z.string().min(1).default('aau_session'),
  GOOGLE_CLIENT_ID: z.string().default(''),
  ALLOWED_EMAIL_DOMAIN: z.string().min(1).default('aau.edu.et'),

  DEV_LOGIN_ENABLED: z.string().optional().default('false'),
  PERMISSIONS_ENFORCEMENT: z.enum(['legacy', 'database']).default('database'),

  EMAIL_MODE: z.enum(['console', 'resend']).default('console'),
  EMAIL_FROM: z.string().min(1).default('AAU Clearance System <clearance@web-cms.app>'),
  RESEND_API_KEY: z.string().optional().default(''),
  RESEND_WEBHOOK_SECRET: z.string().optional().default(''),
  EMAIL_DAILY_LIMIT: z.coerce.number().int().min(1).default(90),
  EMAIL_MONTHLY_LIMIT: z.coerce.number().int().min(1).default(2800),
  EMAIL_BATCH_SIZE: z.coerce.number().int().min(1).max(50).default(10),

  STORAGE_DRIVER: z.enum(['local', 'database', 's3']).default('local'),
  STORAGE_DIR: z.string().default('./storage'),
  S3_BUCKET: z.string().optional().default(''),
  S3_ENDPOINT: z.string().optional().default(''),
  S3_REGION: z.string().optional().default('auto'),
  S3_ACCESS_KEY_ID: z.string().optional().default(''),
  S3_SECRET_ACCESS_KEY: z.string().optional().default(''),
  S3_FORCE_PATH_STYLE: z.string().optional().default('false'),
  STORAGE_QUOTA_MB: z.coerce.number().int().min(10).default(4096),
  SCHEDULER_ENABLED: z.string().optional().default('true'),
  SCHEDULER_INTERVAL_SECONDS: z.coerce.number().int().min(5).default(60),

  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().optional().default('gemini-3.5-flash-lite'),
  GEMINI_FILE_SEARCH_STORE: z.string().optional().default(''),

  SERVE_FRONTEND: z.string().optional().default('auto'),
});

let cachedEnv = null;

/**
 * Maps Railway's native MYSQL* variables to DB_* when DB_* are not explicitly supplied.
 */
function withRailwayMysqlFallback(rawSource) {
  return {
    ...rawSource,
    DB_HOST: rawSource.DB_HOST || rawSource.MYSQLHOST || undefined,
    DB_PORT: rawSource.DB_PORT || rawSource.MYSQLPORT || undefined,
    DB_USER: rawSource.DB_USER || rawSource.MYSQLUSER || undefined,
    DB_PASSWORD:
      rawSource.DB_PASSWORD !== undefined ? rawSource.DB_PASSWORD : rawSource.MYSQLPASSWORD,
    DB_NAME: rawSource.DB_NAME || rawSource.MYSQLDATABASE || undefined,
  };
}

/**
 * Validates process.env and computes runtime flags per 05_PROJECT_STRUCTURE.md section 4.3.
 * Fails fast in production if DEV_LOGIN_ENABLED=true or SESSION_JWT_SECRET is a placeholder/dev default.
 */
export function loadEnv(overrides = null) {
  if (!overrides) {
    dotenv.config({ path: path.join(backendRoot, '.env') });
  }
  const rawSource = overrides ? { ...process.env, ...overrides } : process.env;
  const parsed = envSchema.parse(withRailwayMysqlFallback(rawSource));

  if (parsed.NODE_ENV === 'production' && parsed.DEV_LOGIN_ENABLED === 'true') {
    throw new Error('DEV_LOGIN_ENABLED must be false in production');
  }
  if (
    parsed.NODE_ENV === 'production' &&
    (parsed.SESSION_JWT_SECRET === DEFAULT_DEV_JWT_SECRET ||
      parsed.SESSION_JWT_SECRET.startsWith('replace-with-') ||
      parsed.SESSION_JWT_SECRET.startsWith('dev-only-'))
  ) {
    throw new Error('SESSION_JWT_SECRET must be a unique production secret (not a default placeholder)');
  }
  if (parsed.NODE_ENV === 'production') {
    if (parsed.EMAIL_MODE !== 'resend') {
      throw new Error(
        'EMAIL_MODE must be "resend" in production (console fallback is not allowed)'
      );
    }
    if (
      !parsed.RESEND_API_KEY ||
      parsed.RESEND_API_KEY.startsWith('replace-with-') ||
      parsed.RESEND_API_KEY === 're_dummy'
    ) {
      throw new Error('RESEND_API_KEY must be set in production');
    }
  }

  // Keep 'local' working safely as a fallback; only fail startup if STORAGE_DRIVER=s3
  // is explicitly enabled without required S3-compatible bucket credentials.
  if (parsed.STORAGE_DRIVER === 's3') {
    const missing = [];
    if (!parsed.S3_BUCKET || parsed.S3_BUCKET.startsWith('replace-with-')) missing.push('S3_BUCKET');
    if (!parsed.S3_ENDPOINT || parsed.S3_ENDPOINT.startsWith('replace-with-')) missing.push('S3_ENDPOINT');
    if (!parsed.S3_ACCESS_KEY_ID || parsed.S3_ACCESS_KEY_ID.startsWith('replace-with-')) {
      missing.push('S3_ACCESS_KEY_ID');
    }
    if (!parsed.S3_SECRET_ACCESS_KEY || parsed.S3_SECRET_ACCESS_KEY.startsWith('replace-with-')) {
      missing.push('S3_SECRET_ACCESS_KEY');
    }
    if (missing.length > 0) {
      throw new Error(
        `STORAGE_DRIVER=s3 requires missing environment variable(s): ${missing.join(', ')}`
      );
    }
  }

  const devLoginEnabled =
    parsed.DEV_LOGIN_ENABLED === 'true' && parsed.NODE_ENV !== 'production';

  const serveFrontend =
    parsed.SERVE_FRONTEND === 'true' ||
    (parsed.SERVE_FRONTEND === 'auto' && parsed.NODE_ENV === 'production');

  const result = Object.freeze({
    ...parsed,
    devLoginEnabled,
    schedulerEnabled: parsed.SCHEDULER_ENABLED === 'true',
    serveFrontend,
    s3ForcePathStyle: parsed.S3_FORCE_PATH_STYLE === 'true',
  });

  if (!overrides) {
    cachedEnv = result;
  }
  return result;
}

export function getEnv() {
  if (!cachedEnv) {
    return loadEnv();
  }
  return cachedEnv;
}
