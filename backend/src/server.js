import { loadEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { createApp } from './app.js';
import { closePool } from './db/pool.js';
import { startScheduler } from './jobs/scheduler.js';
import { runIdempotentMigrations } from './db/migrations.js';

let env;
try {
  env = loadEnv();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const app = createApp(env);

runIdempotentMigrations().catch((err) => {
  logger.warn('Idempotent DB migrations skipped or deferred', { message: err.message });
});

const server = app.listen(env.PORT, '0.0.0.0', () => {
  const schedulerTimer = startScheduler({ env });
  logger.info('AAU Clearance API started', {
    port: env.PORT,
    nodeEnv: env.NODE_ENV,
    serveFrontend: env.serveFrontend,
    devLoginEnabled: env.devLoginEnabled,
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
