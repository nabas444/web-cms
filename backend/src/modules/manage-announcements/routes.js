import { Router } from 'express';
import { ROLE_CODE } from '../../config/constants.js';
import { getPool } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { requireSession } from '../../middleware/session.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import { writeAudit } from '../../services/auditService.js';
import { toMysqlDatetime } from '../../utils/dates.js';
import { Errors } from '../../utils/errors.js';
import {
  isExplicitPagination,
  paginatedResult,
  parsePagination,
} from '../../utils/pagination.js';
import { createAnnouncementSchema, updateAnnouncementSchema } from './schemas.js';

function resolveScope(auth) {
  const actingRole = auth.actingRoleCode || auth.primaryRoleCode;
  if (
    actingRole === ROLE_CODE.SYSTEM_ADMIN ||
    (!actingRole && auth.roleCodes?.includes(ROLE_CODE.SYSTEM_ADMIN))
  ) {
    return { scope: 'UNIVERSITY', collegeId: null };
  }
  const collegeId = auth.primaryAssignment?.college_id;
  if (!collegeId) throw Errors.forbidden('FORBIDDEN', 'College scope required.');
  return { scope: 'COLLEGE', collegeId: Number(collegeId) };
}

function parseAnnouncementId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw Errors.notFound();
  }
  return id;
}

function assertInScope(row, scope, collegeId) {
  if (!row || row.scope !== scope || (scope === 'COLLEGE' && Number(row.college_id) !== collegeId)) {
    throw Errors.notFound();
  }
}

export function buildManageAnnouncementsRouter({
  sessionMiddleware = requireSession,
  env = null,
  db = null,
  nowFn = () => new Date(),
} = {}) {
  const router = Router();
  const getDb = () => db || getPool();
  const runTx = (fn) => (db ? fn(db) : withTransaction(fn));

  const managers = [
    sessionMiddleware,
    requirePermission(['PUBLISH_ANNOUNCEMENT_COLLEGE', 'PUBLISH_ANNOUNCEMENT_UNIVERSITY'], {
      legacyRoles: [ROLE_CODE.COLLEGE_ADMIN, ROLE_CODE.SYSTEM_ADMIN],
      env,
    }),
  ];

  router.get('/', ...managers, async (req, res, next) => {
    try {
      const { scope, collegeId } = resolveScope(req.auth);
      const where = ['a.scope = ?'];
      const params = [scope];
      if (scope === 'COLLEGE') {
        where.push('a.college_id = ?');
        params.push(collegeId);
      }

      const explicit = isExplicitPagination(req.query);
      const { page, pageSize, offset } = parsePagination(req.query, {
        defaultPageSize: explicit ? 20 : 100,
        maxPageSize: 100,
      });

      const [rows] = await getDb().query(
        `SELECT a.announcement_id, a.scope, a.college_id, a.category, a.audience_students,
                a.audience_staff, a.status, a.publish_at, a.edited_at, a.is_pinned, a.created_at,
                atxt.title, atxt.body,
                pub.full_name AS publisher_name,
                COALESCE(rc.read_count, 0) AS read_count
           FROM announcement a
           JOIN announcement_text atxt ON atxt.announcement_id = a.announcement_id AND atxt.language = 'en'
           LEFT JOIN user_account pub ON pub.user_id = a.published_by
           LEFT JOIN (
             SELECT announcement_id, COUNT(*) AS read_count
               FROM announcement_read
              GROUP BY announcement_id
           ) rc ON rc.announcement_id = a.announcement_id
          WHERE ${where.join(' AND ')}
          ORDER BY a.is_pinned DESC, a.created_at DESC
          LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      );

      const items = rows.map((r) => ({
        announcementId: Number(r.announcement_id),
        scope: r.scope,
        collegeId: r.college_id ? Number(r.college_id) : null,
        category: r.category,
        audienceStudents: Boolean(r.audience_students),
        audienceStaff: Boolean(r.audience_staff),
        status: r.status,
        isPinned: Boolean(r.is_pinned),
        title: r.title,
        body: r.body,
        publishedAt: r.publish_at ? new Date(r.publish_at).toISOString() : null,
        editedAt: r.edited_at ? new Date(r.edited_at).toISOString() : null,
        isEdited: Boolean(r.edited_at),
        readCount: Number(r.read_count ?? 0),
        publisherName: r.publisher_name ?? null,
        createdAt: new Date(r.created_at).toISOString(),
      }));

      if (explicit) {
        const [[countRow]] = await getDb().query(
          `SELECT COUNT(*) AS total FROM announcement a WHERE ${where.join(' AND ')}`,
          params
        );
        const total = Number(countRow?.total ?? items.length);
        res.setHeader('X-Total-Count', String(total));
        return res.status(200).json(paginatedResult({ page, pageSize, total, items }));
      }

      return res.status(200).json(items);
    } catch (err) {
      next(err);
    }
  });

  router.post('/', ...managers, validateBody(createAnnouncementSchema), async (req, res, next) => {
    try {
      const { scope, collegeId } = resolveScope(req.auth);
      const {
        category,
        audienceStudents,
        audienceStaff,
        isPinned,
        title,
        body,
        publishNow,
        publishAt,
      } = req.body;

      const nowDate = nowFn();
      const nowSql = toMysqlDatetime(nowDate);

      let status = 'DRAFT';
      let publishAtSql = null;
      let publishAtIso = null;
      let auditAction = 'ANNOUNCEMENT_CREATED';

      if (publishNow) {
        status = 'PUBLISHED';
        publishAtSql = nowSql;
        publishAtIso = nowDate.toISOString();
        auditAction = 'ANNOUNCEMENT_PUBLISHED';
      } else if (publishAt) {
        const scheduledDate = new Date(publishAt);
        if (Number.isNaN(scheduledDate.getTime()) || scheduledDate.getTime() <= nowDate.getTime()) {
          throw Errors.validation('Scheduled publish time must be in the future.', [
            { field: 'publishAt', message: 'Scheduled publish time must be in the future.' },
          ]);
        }
        status = 'SCHEDULED';
        publishAtSql = toMysqlDatetime(scheduledDate);
        publishAtIso = scheduledDate.toISOString();
        auditAction = 'ANNOUNCEMENT_SCHEDULED';
      }

      const announcementId = await runTx(async (conn) => {
        const [ins] = await conn.query(
          `INSERT INTO announcement
             (scope, college_id, category, audience_students, audience_staff, status, publish_at, is_pinned, published_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            scope,
            collegeId,
            category,
            audienceStudents ? 1 : 0,
            audienceStaff ? 1 : 0,
            status,
            publishAtSql,
            isPinned ? 1 : 0,
            req.auth.userId,
          ]
        );
        const id = Number(ins.insertId);
        await conn.query(
          "INSERT INTO announcement_text (announcement_id, language, title, body) VALUES (?, 'en', ?, ?)",
          [id, title, body]
        );
        await writeAudit(
          {
            actorId: req.auth.userId,
            actorRoleCode: req.auth.primaryRoleCode,
            collegeId,
            action: auditAction,
            entityType: 'ANNOUNCEMENT',
            entityId: id,
            detail: {
              scope,
              category,
              audienceStudents,
              audienceStaff,
              isPinned,
              status,
              publishAt: publishAtIso,
              title,
            },
          },
          { db: conn }
        );
        return id;
      });

      res.status(201).json({
        announcementId,
        scope,
        collegeId,
        category,
        audienceStudents,
        audienceStaff,
        isPinned,
        status,
        publishedAt: publishAtIso,
        editedAt: null,
        isEdited: false,
        title,
        body,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/:announcementId',
    ...managers,
    validateBody(updateAnnouncementSchema),
    async (req, res, next) => {
      try {
        const { scope, collegeId } = resolveScope(req.auth);
        const id = parseAnnouncementId(req.params.announcementId);
        const nowDate = nowFn();
        const nowSql = toMysqlDatetime(nowDate);

        const updatedPayload = await runTx(async (conn) => {
          const [[row]] = await conn.query(
            `SELECT a.*, atxt.title AS current_title, atxt.body AS current_body
               FROM announcement a
               JOIN announcement_text atxt ON atxt.announcement_id = a.announcement_id AND atxt.language = 'en'
              WHERE a.announcement_id = ?
              LIMIT 1`,
            [id]
          );
          assertInScope(row, scope, collegeId);

          const before = {
            category: row.category,
            audienceStudents: Boolean(row.audience_students),
            audienceStaff: Boolean(row.audience_staff),
            isPinned: Boolean(row.is_pinned),
            status: row.status,
            publishAt: row.publish_at ? new Date(row.publish_at).toISOString() : null,
            title: row.current_title,
            body: row.current_body,
          };

          const nextCat = req.body.category ?? before.category;
          const nextStud =
            req.body.audienceStudents !== undefined
              ? Boolean(req.body.audienceStudents)
              : before.audienceStudents;
          const nextStaff =
            req.body.audienceStaff !== undefined
              ? Boolean(req.body.audienceStaff)
              : before.audienceStaff;
          const nextPinned =
            req.body.isPinned !== undefined ? Boolean(req.body.isPinned) : before.isPinned;
          const nextTitle = req.body.title !== undefined ? req.body.title : before.title;
          const nextBody = req.body.body !== undefined ? req.body.body : before.body;

          if (!nextStud && !nextStaff) {
            throw Errors.validation('Select at least one audience (Students or Staff).', [
              { field: 'audienceStudents', message: 'Select at least one audience.' },
            ]);
          }

          let nextStatus = before.status;
          let nextPublishAtSql = row.publish_at ? toMysqlDatetime(new Date(row.publish_at)) : null;
          let nextPublishAtIso = before.publishAt;

          if (req.body.publishAt !== undefined) {
            if (row.status === 'PUBLISHED') {
              throw Errors.validation('Published announcements cannot be rescheduled.', [
                { field: 'publishAt', message: 'Published announcements cannot be rescheduled.' },
              ]);
            }
            if (req.body.publishAt === null) {
              nextStatus = 'DRAFT';
              nextPublishAtSql = null;
              nextPublishAtIso = null;
            } else {
              const scheduledDate = new Date(req.body.publishAt);
              if (Number.isNaN(scheduledDate.getTime()) || scheduledDate.getTime() <= nowDate.getTime()) {
                throw Errors.validation('Scheduled publish time must be in the future.', [
                  { field: 'publishAt', message: 'Scheduled publish time must be in the future.' },
                ]);
              }
              nextStatus = 'SCHEDULED';
              nextPublishAtSql = toMysqlDatetime(scheduledDate);
              nextPublishAtIso = scheduledDate.toISOString();
            }
          }

          const wasPublished = row.status === 'PUBLISHED';
          const contentChanged =
            nextTitle !== before.title ||
            nextBody !== before.body ||
            nextCat !== before.category ||
            nextStud !== before.audienceStudents ||
            nextStaff !== before.audienceStaff ||
            nextPinned !== before.isPinned;

          const nextEditedAtSql =
            wasPublished && contentChanged
              ? nowSql
              : row.edited_at
                ? toMysqlDatetime(new Date(row.edited_at))
                : null;
          const nextEditedAtIso =
            wasPublished && contentChanged
              ? nowDate.toISOString()
              : row.edited_at
                ? new Date(row.edited_at).toISOString()
                : null;

          await conn.query(
            `UPDATE announcement
                SET category = ?,
                    audience_students = ?,
                    audience_staff = ?,
                    is_pinned = ?,
                    status = ?,
                    publish_at = ?,
                    edited_at = ?
              WHERE announcement_id = ?`,
            [
              nextCat,
              nextStud ? 1 : 0,
              nextStaff ? 1 : 0,
              nextPinned ? 1 : 0,
              nextStatus,
              nextPublishAtSql,
              nextEditedAtSql,
              id,
            ]
          );

          if (nextTitle !== before.title || nextBody !== before.body) {
            await conn.query(
              "UPDATE announcement_text SET title = ?, body = ? WHERE announcement_id = ? AND language = 'en'",
              [nextTitle, nextBody, id]
            );
          }

          const after = {
            category: nextCat,
            audienceStudents: nextStud,
            audienceStaff: nextStaff,
            isPinned: nextPinned,
            status: nextStatus,
            publishAt: nextPublishAtIso,
            title: nextTitle,
            body: nextBody,
          };

          await writeAudit(
            {
              actorId: req.auth.userId,
              actorRoleCode: req.auth.primaryRoleCode,
              collegeId,
              action: 'ANNOUNCEMENT_UPDATED',
              entityType: 'ANNOUNCEMENT',
              entityId: id,
              detail: {
                scope,
                wasPublished,
                editedAt: nextEditedAtIso,
                before,
                after,
              },
            },
            { db: conn }
          );

          return {
            announcementId: id,
            updated: true,
            status: nextStatus,
            publishedAt: nextPublishAtIso,
            editedAt: nextEditedAtIso,
            isEdited: Boolean(nextEditedAtIso),
          };
        });

        res.status(200).json(updatedPayload);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete('/:announcementId', ...managers, async (req, res, next) => {
    try {
      const { scope, collegeId } = resolveScope(req.auth);
      const id = parseAnnouncementId(req.params.announcementId);
      await runTx(async (conn) => {
        const [[row]] = await conn.query(
          `SELECT a.*, atxt.title
             FROM announcement a
             LEFT JOIN announcement_text atxt ON atxt.announcement_id = a.announcement_id AND atxt.language = 'en'
            WHERE a.announcement_id = ?
            LIMIT 1`,
          [id]
        );
        assertInScope(row, scope, collegeId);
        if (row.status !== 'DRAFT') {
          throw Errors.conflict('REQUEST_NOT_EDITABLE', 'Only draft announcements can be deleted.');
        }
        await conn.query('DELETE FROM announcement_text WHERE announcement_id = ?', [id]);
        await conn.query('DELETE FROM announcement WHERE announcement_id = ?', [id]);
        await writeAudit(
          {
            actorId: req.auth.userId,
            actorRoleCode: req.auth.primaryRoleCode,
            collegeId,
            action: 'ANNOUNCEMENT_DELETED',
            entityType: 'ANNOUNCEMENT',
            entityId: id,
            detail: { scope, title: row.title || null },
          },
          { db: conn }
        );
      });
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  router.post('/:announcementId/publish', ...managers, async (req, res, next) => {
    try {
      const { scope, collegeId } = resolveScope(req.auth);
      const id = parseAnnouncementId(req.params.announcementId);
      const nowDate = nowFn();
      const nowSql = toMysqlDatetime(nowDate);

      await runTx(async (conn) => {
        const [[row]] = await conn.query(
          'SELECT * FROM announcement WHERE announcement_id = ? LIMIT 1',
          [id]
        );
        assertInScope(row, scope, collegeId);

        // If publishing a DRAFT or SCHEDULED item early, stamp actual publish time;
        // if republishing an UNPUBLISHED item, keep original publish_at if present.
        const publishAtSql =
          row.status === 'UNPUBLISHED' && row.publish_at
            ? toMysqlDatetime(new Date(row.publish_at))
            : nowSql;

        await conn.query(
          "UPDATE announcement SET status = 'PUBLISHED', publish_at = ? WHERE announcement_id = ?",
          [publishAtSql, id]
        );
        await writeAudit(
          {
            actorId: req.auth.userId,
            actorRoleCode: req.auth.primaryRoleCode,
            collegeId,
            action: 'ANNOUNCEMENT_PUBLISHED',
            entityType: 'ANNOUNCEMENT',
            entityId: id,
            detail: { scope, previousStatus: row.status },
          },
          { db: conn }
        );
      });
      res.status(200).json({ announcementId: id, status: 'PUBLISHED' });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:announcementId/unpublish', ...managers, async (req, res, next) => {
    try {
      const { scope, collegeId } = resolveScope(req.auth);
      const id = parseAnnouncementId(req.params.announcementId);
      await runTx(async (conn) => {
        const [[row]] = await conn.query(
          'SELECT * FROM announcement WHERE announcement_id = ? LIMIT 1',
          [id]
        );
        assertInScope(row, scope, collegeId);
        await conn.query(
          "UPDATE announcement SET status = 'UNPUBLISHED' WHERE announcement_id = ?",
          [id]
        );
        await writeAudit(
          {
            actorId: req.auth.userId,
            actorRoleCode: req.auth.primaryRoleCode,
            collegeId,
            action: 'ANNOUNCEMENT_UNPUBLISHED',
            entityType: 'ANNOUNCEMENT',
            entityId: id,
            detail: { scope, previousStatus: row.status },
          },
          { db: conn }
        );
      });
      res.status(200).json({ announcementId: id, status: 'UNPUBLISHED' });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
