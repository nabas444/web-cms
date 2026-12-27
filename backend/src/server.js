import { loadEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { createApp } from './app.js';
import { closePool, getPool } from './db/pool.js';
import { startScheduler } from './jobs/scheduler.js';
import { runStartupMigrationsWithLock } from './db/migrations.js';
import { seedAauReferenceData } from './seed/aauReferenceData.js';

export async function startServer({
  envOverride = null,
  runMigrationsFn = null,
  createAppFn = createApp,
  startSchedulerFn = startScheduler,
} = {}) {
  const env = envOverride ?? loadEnv();

  const migrateRunner =
    runMigrationsFn ??
    (() =>
      runStartupMigrationsWithLock({
        db: getPool(),
        seedRefFn: seedAauReferenceData,
      }));

  const migResult = await migrateRunner();
  if (migResult?.seededReferenceData) {
    logger.info('Auto-seeded verified AAU academic reference data', migResult.counts);
  }

  const app = createAppFn(env);
  return new Promise((resolve, reject) => {
    let server;
    server = app.listen(env.PORT, '0.0.0.0', () => {
      const schedulerTimer = startSchedulerFn({ env });
      logger.info('AAU Clearance API started', {
        port: env.PORT,
        nodeEnv: env.NODE_ENV,
        serveFrontend: env.serveFrontend,
        devLoginEnabled: env.devLoginEnabled,
        permissionsEnforcement: env.PERMISSIONS_ENFORCEMENT,
        schedulerEnabled: env.schedulerEnabled,
      });
      if (env.PERMISSIONS_ENFORCEMENT === 'legacy') {
        logger.warn(
          'PERMISSIONS_ENFORCEMENT is explicitly set to "legacy". Database-driven role permissions are bypassed.'
        );
      }

      const shutdown = (signal) => {
        logger.info('Shutting down gracefully', { signal });
        if (schedulerTimer && typeof schedulerTimer.stop === 'function') {
          schedulerTimer.stop();
        } else if (schedulerTimer) {
          clearInterval(schedulerTimer);
        }
        server?.close(async () => {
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
      queueMicrotask(() => resolve({ server, schedulerTimer }));
    });
    server?.once?.('error', reject);
  });
}

const isDirectRun =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isDirectRun) {
  startServer().catch((err) => {
    logger.error('Fatal startup failure', { message: err?.message || String(err) });
    console.error(err?.message || err);
    process.exit(1);
  });
}
