import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { loadEnv } from '../../src/config/env.js';
import { runSqlFile } from '../../src/db/runSqlFile.js';
import { getPool } from '../../src/db/pool.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { runSeed } from '../../src/seed/run.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.resolve(__dirname, '..', '..', '..', 'docs', '03_DATABASE_SCHEMA.sql');

const SAFE_TEST_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', 'mysql']);

export function isDbTestsRequired(envObj = process.env) {
  return String(envObj.REQUIRE_DB_TESTS || '').toLowerCase() === 'true' ||
    String(envObj.CI || '').toLowerCase() === 'true';
}

export async function isDatabaseAvailable(overrides = null) {
  const env = loadEnv(overrides);
  let conn;
  try {
    conn = await mysql.createConnection({
      host: env.DB_HOST,
      port: env.DB_PORT,
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      allowPublicKeyRetrieval: true,
      connectTimeout: 1500,
    });
    await conn.query('SELECT 1');
    return true;
  } catch (err) {
    if (isDbTestsRequired(overrides ?? process.env)) {
      throw new Error(
        `Database tests are required (REQUIRE_DB_TESTS/CI is true) but MySQL at ${env.DB_HOST}:${env.DB_PORT} is unreachable: ${err.message}`
      );
    }
    return false;
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
}

export function assertSafeTestDatabase(env = loadEnv()) {
  if (!SAFE_TEST_HOSTS.has(String(env.DB_HOST || '').toLowerCase())) {
    throw new Error(
      `Refusing to reset non-local database host "${env.DB_HOST}". Test resets may only run against local/Docker MySQL.`
    );
  }
  if (!String(env.DB_NAME_TEST || '').toLowerCase().includes('test')) {
    throw new Error(
      `Refusing to reset database "${env.DB_NAME_TEST}" because its name does not include "test".`
    );
  }
}

export async function resetTestDatabase() {
  const env = loadEnv();
  assertSafeTestDatabase(env);
  await runSqlFile({
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    dbName: env.DB_NAME_TEST,
    sqlFilePath: schemaPath,
  });
}

/**
 * Ensures a clean, migrated, seeded local test database when an integration test
 * relies on baseline seeded users/colleges (works regardless of test file execution order).
 */
export async function ensureSeededTestDatabase() {
  const pool = getPool();
  let needsReset = false;
  try {
    const [[row]] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM user_account WHERE status = 'ACTIVE'"
    );
    if (Number(row?.cnt ?? 0) < 5) needsReset = true;
  } catch {
    needsReset = true;
  }
  if (needsReset) {
    await resetTestDatabase();
    await runIdempotentMigrations(pool, { includeReferenceSchema: false });
    await runSeed();
  } else {
    await runIdempotentMigrations(pool, { includeReferenceSchema: false });
  }
}
