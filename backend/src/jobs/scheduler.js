import { logger } from '../config/logger.js';
import { getPool } from '../db/pool.js';
import { runReminderAndOverdueJob } from './reminderJob.js';
import { runEmailRetryJob } from './emailRetryJob.js';
import { runAnnouncementPublishJob } from './announcementJob.js';
import { runAiIndexingSweep } from './aiIndexingJob.js';
import { runChatRetentionJob } from './chatRetentionJob.js';

const SCHEDULER_LOCK_NAME = 'aau_clearance_scheduler_sweep';
let localSweepRunning = false;

export async function runAllJobsOnce({ asOf = new Date() } = {}) {
  const reminders = await runReminderAndOverdueJob({ asOf });
  const emails = await runEmailRetryJob({ asOf });
  const announcements = await runAnnouncementPublishJob({ asOf });
  const aiIndexing = await runAiIndexingSweep();
  const chatRetention = await runChatRetentionJob({ asOf });
  // Keep free-tier MySQL storage compact by pruning expired rate-limit buckets
  await getPool()
    .query('DELETE FROM rate_limit_bucket WHERE expires_at < UTC_TIMESTAMP(3) LIMIT 2000')
    .catch(() => {});
  return {
    asOf: asOf.toISOString(),
    reminders,
    emails,
    announcements,
    aiIndexingCount: aiIndexing.length,
    chatRetention,
  };
}

/**
 * Runs a single scheduled sweep guarded by both an in-process flag and a MySQL
 * advisory lock so overlapping ticks or rolling deployments never run jobs twice.
 */
export async function runAllJobsWithLock({ asOf = new Date(), db = getPool() } = {}) {
  if (localSweepRunning) {
    return { skipped: true, reason: 'LOCAL_SWEEP_IN_PROGRESS' };
  }
  localSweepRunning = true;
  let conn = null;
  let lockAcquired = false;
  try {
    conn = await db.getConnection();
    const [[lockRow]] = await conn.query('SELECT GET_LOCK(?, 0) AS acquired', [
      SCHEDULER_LOCK_NAME,
    ]);
    lockAcquired = Number(lockRow?.acquired ?? 0) === 1;
    if (!lockAcquired) {
      return { skipped: true, reason: 'DB_LOCK_HELD' };
    }
    return await runAllJobsOnce({ asOf });
  } finally {
    if (conn) {
      if (lockAcquired) {
        try {
          await conn.query('SELECT RELEASE_LOCK(?)', [SCHEDULER_LOCK_NAME]);
        } catch {
          // Lock automatically releases when connection closes
        }
      }
      conn.release();
    }
    localSweepRunning = false;
  }
}

export function startScheduler({
  env,
  runSweepFn = runAllJobsWithLock,
  startupDelayMs = 2000,
} = {}) {
  if (!env?.schedulerEnabled || env.NODE_ENV === 'test') return null;
  const intervalMs = Math.max(5, Number(env.SCHEDULER_INTERVAL_SECONDS || 60)) * 1000;
  const runSafe = async () => {
    try {
      await runSweepFn();
    } catch (err) {
      logger.warn('Scheduled job sweep failed', { message: err?.message || String(err) });
    }
  };

  // Run one catch-up sweep shortly after boot/wake so a sleeping free-tier service still
  // processes overdue reminders, scheduled announcements, and queued emails immediately.
  const startupTimer = setTimeout(runSafe, Math.max(0, Number(startupDelayMs) || 0));
  startupTimer.unref?.();

  const intervalTimer = setInterval(runSafe, intervalMs);
  intervalTimer.unref?.();

  return {
    intervalTimer,
    startupTimer,
    stop() {
      clearTimeout(startupTimer);
      clearInterval(intervalTimer);
    },
  };
}
