import { Router } from 'express';
import { ROLE_CODE } from '../../config/constants.js';
import { getPool } from '../../db/pool.js';
import { requireSession } from '../../middleware/session.js';
import { requireRole } from '../../middleware/requireRole.js';
import { Errors } from '../../utils/errors.js';
import {
  isExplicitPagination,
  paginatedResult,
  parsePagination,
} from '../../utils/pagination.js';

function buildVisibilityFilters(auth) {
  const isStudent = auth.roleCodes.includes(ROLE_CODE.STUDENT);
  const collegeId = auth.student?.college_id ?? auth.primaryAssignment?.college_id ?? null;
  const clauses = ["a.status = 'PUBLISHED'"];
  const params = [];

  clauses.push(isStudent ? 'a.audience_students = 1' : 'a.audience_staff = 1');
  if (collegeId) {
    clauses.push("(a.scope = 'UNIVERSITY' OR a.college_id = ?)");
    params.push(Number(collegeId));
  } else {
    clauses.push("a.scope = 'UNIVERSITY'");
  }
  return { clauses, params };
}

export function buildAnnouncementsRouter({ sessionMiddleware = requireSession, db = null } = {}) {
  const router = Router();
  const getDb = () => db || getPool();
  const authed = [sessionMiddleware, requireRole('ANY_AUTHENTICATED')];

  router.get('/', ...authed, async (req, res, next) => {
    try {
      const { clauses, params: visParams } = buildVisibilityFilters(req.auth);
      const where = [...clauses];
      const params = [req.auth.userId, ...visParams];

      if (req.query.tab === 'DEADLINES') where.push("a.category = 'DEADLINE'");
      if (req.query.tab === 'UNIVERSITY') where.push("a.scope = 'UNIVERSITY'");
      if (req.query.tab === 'COLLEGE') where.push("a.scope = 'COLLEGE'");
      if (req.query.unreadOnly === 'true') where.push('ar.user_id IS NULL');

      const explicit = isExplicitPagination(req.query);
      const { page, pageSize, offset } = parsePagination(req.query, {
        defaultPageSize: explicit ? 20 : 100,
        maxPageSize: 100,
      });

      const fromClause = `
           FROM announcement a
           JOIN announcement_text atxt ON atxt.announcement_id = a.announcement_id AND atxt.language = 'en'
           LEFT JOIN college c ON c.college_id = a.college_id
           LEFT JOIN announcement_read ar ON ar.announcement_id = a.announcement_id AND ar.user_id = ?
          WHERE ${where.join(' AND ')}`;

      const [rows] = await getDb().query(
        `SELECT a.announcement_id, a.scope, a.college_id, a.category, a.is_pinned,
                a.publish_at, a.edited_at,
                atxt.title, atxt.body,
                c.name_en AS college_name, c.code AS college_code,
                IF(ar.user_id IS NULL, 0, 1) AS is_read
          ${fromClause}
          ORDER BY a.is_pinned DESC, a.publish_at DESC
          LIMIT ? OFFSET ?`,
        [...params, pageSize, offset]
      );

      const items = rows.map((a) => ({
        announcementId: Number(a.announcement_id),
        scope: a.scope,
        collegeId: a.college_id ? Number(a.college_id) : null,
        collegeName: a.college_name ?? null,
        collegeCode: a.college_code ?? null,
        category: a.category,
        isPinned: Boolean(a.is_pinned),
        title: a.title,
        body: a.body,
        publishedAt: a.publish_at ? new Date(a.publish_at).toISOString() : null,
        editedAt: a.edited_at ? new Date(a.edited_at).toISOString() : null,
        isEdited: Boolean(a.edited_at),
        isRead: Boolean(a.is_read),
      }));

      if (explicit) {
        const [[countRow]] = await getDb().query(`SELECT COUNT(*) AS total ${fromClause}`, params);
        const total = Number(countRow?.total ?? items.length);
        res.setHeader('X-Total-Count', String(total));
        return res.status(200).json(paginatedResult({ page, pageSize, total, items }));
      }

      return res.status(200).json(items);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:announcementId/read', ...authed, async (req, res, next) => {
    try {
      const announcementId = Number(req.params.announcementId);
      if (!Number.isInteger(announcementId) || announcementId <= 0) {
        throw Errors.notFound();
      }

      const { clauses, params: visParams } = buildVisibilityFilters(req.auth);
      const [visibleRows] = await getDb().query(
        `SELECT a.announcement_id
           FROM announcement a
          WHERE a.announcement_id = ?
            AND ${clauses.join(' AND ')}
          LIMIT 1`,
        [announcementId, ...visParams]
      );

      if (!visibleRows || visibleRows.length === 0) {
        throw Errors.notFound();
      }

      await getDb().query(
        `INSERT INTO announcement_read (announcement_id, user_id)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE read_at = read_at`,
        [announcementId, req.auth.userId]
      );
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
