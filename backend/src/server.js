import { loadEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { createApp } from './app.js';
import { closePool, getPool } from './db/pool.js';
import { startScheduler } from './jobs/scheduler.js';
import { runIdempotentMigrations } from './db/migrations.js';
import { seedAauReferenceData } from './seed/aauReferenceData.js';

let env;
try {
  env = loadEnv();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const app = createApp(env);

runIdempotentMigrations()
  .then(async () => {
    // Auto-populate verified AAU reference data once on fresh/unpopulated databases
    // (safe and idempotent; never modifies users, roles, offices, or clearance requests).
    const db = getPool();
    const [[marker]] = await db.query(
      "SELECT COUNT(*) AS cnt FROM schema_migration WHERE version = '002'"
    );
    if (Number(marker?.cnt ?? 0) === 0) {
      const res = await seedAauReferenceData(db);
      logger.info('Auto-seeded verified AAU academic reference data', res.counts);
    }
  })
  .catch((err) => {
    logger.warn('Idempotent DB migrations skipped or deferred', { message: err.message });
  });

const server = app.listen(env.PORT, '0.0.0.0', () => {
  const schedulerTimer = startScheduler({ env });
  logger.info('AAU Clearance API started', {
    port: env.PORT,
    nodeEnv: env.NODE_ENV,
    serveFrontend: env.serveFrontend,
    devLoginEnabled: env.devLoginEnabled,
    permissionsEnforcement: env.PERMISSIONS_ENFORCEMENT,
    schedulerEnabled: env.schedulerEnabled,
  });

  const shutdown = (signal) => {
    logger.info('Shutting down gracefully', { signal });
    if (schedulerTimer) clearInterval(schedulerTimer);
    server.close(async () => {
      try {
        await closePool();
      } catch {
        // Ignore pool close errors during shutdown
      }
      process.exit(0);
    });
  };

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
});
