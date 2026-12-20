import { Router } from 'express';
import { z } from 'zod';
import { getPool } from '../../db/pool.js';
import { requireSession } from '../../middleware/session.js';
import { requireRole } from '../../middleware/requireRole.js';
import { validateBody } from '../../middleware/validate.js';
import { parsePagination, paginatedResult } from '../../utils/pagination.js';
import { toMysqlDatetime } from '../../utils/dates.js';
import { Errors } from '../../utils/errors.js';

const markBatchReadSchema = z.object({
  notificationIds: z.array(z.number().int().positive()).min(1).max(100),
});

async function queryUnreadCount(userId, db = getPool()) {
  const [[row]] = await db.query(
    "SELECT COUNT(*) AS cnt FROM notification WHERE user_id = ? AND channel = 'IN_APP' AND read_at IS NULL",
    [userId]
  );
  return Number(row?.cnt ?? 0);
}

export function buildNotificationsRouter({ sessionMiddleware = requireSession, db = null } = {}) {
  const router = Router();
  const authed = [sessionMiddleware, requireRole('ANY_AUTHENTICATED')];
  const resolveDb = () => db || getPool();

  router.get('/unread-count', ...authed, async (req, res, next) => {
    try {
      const unreadCount = await queryUnreadCount(req.auth.userId, resolveDb());
      res.status(200).json({ unreadCount });
    } catch (err) {
      next(err);
    }
  });

  router.get('/', ...authed, async (req, res, next) => {
    try {
      const conn = resolveDb();
      const { page, pageSize, offset } = parsePagination(req.query);
      const unreadOnly = req.query.unreadOnly === 'true';
      const where = ["user_id = ? AND channel = 'IN_APP'"];
      if (unreadOnly) where.push('read_at IS NULL');
      const whereSql = where.join(' AND ');

      const [[{ total }], [rows], unreadCount] = await Promise.all([
        conn
          .query(`SELECT COUNT(*) AS total FROM notification WHERE ${whereSql}`, [req.auth.userId])
          .then(([r]) => r),
        conn.query(
          `SELECT notification_id, type, title, body, link_path, read_at, created_at
             FROM notification
            WHERE ${whereSql}
            ORDER BY created_at DESC, notification_id DESC
            LIMIT ? OFFSET ?`,
          [req.auth.userId, pageSize, offset]
        ),
        queryUnreadCount(req.auth.userId, conn),
      ]);

      res.status(200).json({
        ...paginatedResult({
          page,
          pageSize,
          total,
          items: rows.map((r) => ({
            notificationId: Number(r.notification_id),
            type: r.type,
            title: r.title,
            body: r.body ?? null,
            linkPath: r.link_path ?? null,
            readAt: r.read_at ? new Date(r.read_at).toISOString() : null,
            createdAt: new Date(r.created_at).toISOString(),
          })),
        }),
        unreadCount,
      });
    } catch (err) {
      next(err);
    }
  });

  /**
   * Idempotently marks a specific list of the caller's own IN_APP notifications as read.
   * User identity comes strictly from the session; IDs belonging to other users are ignored.
   */
  router.post(
    '/read-batch',
    ...authed,
    validateBody(markBatchReadSchema),
    async (req, res, next) => {
      try {
        const conn = resolveDb();
        const uniqueIds = [...new Set(req.body.notificationIds.map((id) => Number(id)))];
        const [result] = await conn.query(
          `UPDATE notification
              SET read_at = ?
            WHERE user_id = ?
              AND channel = 'IN_APP'
              AND read_at IS NULL
              AND notification_id IN (?)`,
          [toMysqlDatetime(new Date()), req.auth.userId, uniqueIds]
        );
        const unreadCount = await queryUnreadCount(req.auth.userId, conn);
        res.status(200).json({
          markedCount: Number(result?.affectedRows ?? 0),
          unreadCount,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post('/read-all', ...authed, async (req, res, next) => {
    try {
      const conn = resolveDb();
      const [result] = await conn.query(
        "UPDATE notification SET read_at = ? WHERE user_id = ? AND channel = 'IN_APP' AND read_at IS NULL",
        [toMysqlDatetime(new Date()), req.auth.userId]
      );
      res.status(200).json({
        markedCount: Number(result?.affectedRows ?? 0),
        unreadCount: 0,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:notificationId/read', ...authed, async (req, res, next) => {
    try {
      const id = Number(req.params.notificationId);
      if (!Number.isInteger(id) || id <= 0) {
        throw Errors.validation('Invalid notification ID.');
      }
      const conn = resolveDb();
      const [result] = await conn.query(
        `UPDATE notification
            SET read_at = ?
          WHERE notification_id = ?
            AND user_id = ?
            AND channel = 'IN_APP'
            AND read_at IS NULL`,
        [toMysqlDatetime(new Date()), id, req.auth.userId]
      );
      const unreadCount = await queryUnreadCount(req.auth.userId, conn);
      res.status(200).json({
        markedCount: Number(result?.affectedRows ?? 0),
        unreadCount,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
