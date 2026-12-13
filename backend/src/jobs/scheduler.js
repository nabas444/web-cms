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

export function startScheduler({ env }) {
  if (!env.schedulerEnabled || env.NODE_ENV === 'test') return null;
  const intervalMs = Math.max(5, Number(env.SCHEDULER_INTERVAL_SECONDS || 60)) * 1000;
  const timer = setInterval(async () => {
    try {
      await runAllJobsWithLock();
    } catch (err) {
      logger.warn('Scheduled job sweep failed', { message: err.message });
    }
  }, intervalMs);
  timer.unref?.();
  return timer;
}
