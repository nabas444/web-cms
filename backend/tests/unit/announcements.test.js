import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { ROLE_CODE } from '../../src/config/constants.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { buildManageAnnouncementsRouter } from '../../src/modules/manage-announcements/routes.js';
import { buildAnnouncementsRouter } from '../../src/modules/announcements/routes.js';

function makeApp(auth, mockDb, { now = new Date('2026-12-20T12:00:00.000Z') } = {}) {
  const app = express();
  app.use(express.json());
  const sessionMw = (req, _res, next) => {
    req.auth = auth;
    next();
  };
  app.use(
    '/api/v1/manage/announcements',
    buildManageAnnouncementsRouter({ sessionMiddleware: sessionMw, db: mockDb, nowFn: () => now })
  );
  app.use(
    '/api/v1/announcements',
    buildAnnouncementsRouter({ sessionMiddleware: sessionMw, db: mockDb })
  );
  app.use(errorHandler);
  return app;
}

const collegeAdminA = {
  userId: 10,
  primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN,
  roleCodes: [ROLE_CODE.COLLEGE_ADMIN],
  primaryAssignment: { college_id: 1 },
  assignments: [{ college_id: 1 }],
};

const systemAdmin = {
  userId: 1,
  primaryRoleCode: ROLE_CODE.SYSTEM_ADMIN,
  roleCodes: [ROLE_CODE.SYSTEM_ADMIN],
  primaryAssignment: { college_id: null },
  assignments: [],
};

const studentCollege1 = {
  userId: 50,
  primaryRoleCode: ROLE_CODE.STUDENT,
  roleCodes: [ROLE_CODE.STUDENT],
  student: { college_id: 1 },
  primaryAssignment: { college_id: 1 },
  assignments: [],
};

describe('Announcements unit tests: validation, 404 scope isolation, in-place edits, and mark-as-read visibility', () => {
  it('requires at least one audience on create and update, and rejects past scheduled publishAt', async () => {
    const db = { query: vi.fn() };
    const app = makeApp(collegeAdminA, db);

    const noAudience = await request(app).post('/api/v1/manage/announcements').send({
      title: 'Window open',
      body: 'Submit your clearance form now.',
      category: 'NOTICE',
      audienceStudents: false,
      audienceStaff: false,
      publishNow: true,
    });
    expect(noAudience.status).toBe(422);
    expect(db.query).not.toHaveBeenCalled();

    const pastSchedule = await request(app).post('/api/v1/manage/announcements').send({
      title: 'Scheduled notice',
      body: 'This timestamp is in the past.',
      category: 'DEADLINE',
      audienceStudents: true,
      audienceStaff: false,
      publishNow: false,
      publishAt: '2026-12-19T10:00:00.000Z',
    });
    expect(pastSchedule.status).toBe(422);
    expect(db.query).not.toHaveBeenCalled();
  });

  it('enforces 404 when College Admin touches another college or university announcement, and when System Admin touches a college announcement', async () => {
    const otherCollegeRow = {
      announcement_id: 99,
      scope: 'COLLEGE',
      college_id: 2,
      category: 'NOTICE',
      audience_students: 1,
      audience_staff: 1,
      is_pinned: 0,
      status: 'DRAFT',
      publish_at: null,
      edited_at: null,
      current_title: 'College 2 draft',
      current_body: 'Body text here',
      title: 'College 2 draft',
    };
    const universityRow = {
      ...otherCollegeRow,
      announcement_id: 100,
      scope: 'UNIVERSITY',
      college_id: null,
    };

    const db = {
      query: vi.fn(async (sql, params) => {
        if (sql.includes('FROM announcement')) {
          const id = params[0];
          if (id === 99) return [[otherCollegeRow]];
          if (id === 100) return [[universityRow]];
          return [[]];
        }
        return [{ affectedRows: 1 }];
      }),
    };

    const caApp = makeApp(collegeAdminA, db);
    // College Admin A vs College 2 announcement -> 404 on every mutating route
    expect((await request(caApp).patch('/api/v1/manage/announcements/99').send({ title: 'Hack' })).status).toBe(404);
    expect((await request(caApp).delete('/api/v1/manage/announcements/99')).status).toBe(404);
    expect((await request(caApp).post('/api/v1/manage/announcements/99/publish')).status).toBe(404);
    expect((await request(caApp).post('/api/v1/manage/announcements/99/unpublish')).status).toBe(404);

    // College Admin A vs University announcement -> 404 on every mutating route
    expect((await request(caApp).patch('/api/v1/manage/announcements/100').send({ title: 'Hack' })).status).toBe(404);
    expect((await request(caApp).delete('/api/v1/manage/announcements/100')).status).toBe(404);
    expect((await request(caApp).post('/api/v1/manage/announcements/100/publish')).status).toBe(404);
    expect((await request(caApp).post('/api/v1/manage/announcements/100/unpublish')).status).toBe(404);

    // System Admin vs College announcement -> 404
    const saApp = makeApp(systemAdmin, db);
    expect((await request(saApp).patch('/api/v1/manage/announcements/99').send({ title: 'Edit' })).status).toBe(404);
  });

  it('stamps edited_at and writes before/after ANNOUNCEMENT_UPDATED audit when editing a PUBLISHED announcement', async () => {
    const queries = [];
    const publishedRow = {
      announcement_id: 55,
      scope: 'COLLEGE',
      college_id: 1,
      category: 'NOTICE',
      audience_students: 1,
      audience_staff: 1,
      is_pinned: 0,
      status: 'PUBLISHED',
      publish_at: new Date('2026-12-18T08:00:00.000Z'),
      edited_at: null,
      current_title: 'Old title',
      current_body: 'Old body text.',
    };

    const db = {
      query: vi.fn(async (sql, params) => {
        queries.push({ sql, params });
        if (sql.includes('SELECT a.*, atxt.title')) return [[publishedRow]];
        if (sql.includes('INSERT INTO audit_counter')) return [{ insertId: 2, affectedRows: 1 }];
        return [{ affectedRows: 1, insertId: 1 }];
      }),
    };

    const app = makeApp(collegeAdminA, db);

    // Editing to zero audiences is rejected with 422
    const badAud = await request(app)
      .patch('/api/v1/manage/announcements/55')
      .send({ audienceStudents: false, audienceStaff: false });
    expect(badAud.status).toBe(422);

    // Valid edit of PUBLISHED announcement stamps edited_at and logs before/after
    const res = await request(app)
      .patch('/api/v1/manage/announcements/55')
      .send({ title: 'Updated title', body: 'Updated body text.' });
    expect(res.status).toBe(200);
    expect(res.body.isEdited).toBe(true);
    expect(res.body.editedAt).toBe('2026-12-20T12:00:00.000Z');

    const updateAnn = queries.find((q) => q.sql.includes('UPDATE announcement\n'));
    expect(updateAnn.params[6]).toBe('2026-12-20 12:00:00.000');

    const auditInsert = queries.find((q) => q.sql.includes('INSERT INTO audit_log'));
    expect(auditInsert).toBeTruthy();
    const detailJson = JSON.parse(auditInsert.params.find((p) => typeof p === 'string' && p.includes('"wasPublished"')));
    expect(detailJson.wasPublished).toBe(true);
    expect(detailJson.before.title).toBe('Old title');
    expect(detailJson.after.title).toBe('Updated title');
  });

  it('returns 404 on POST /announcements/:id/read when announcement is not visible, and 204 when visible', async () => {
    const queries = [];
    const db = {
      query: vi.fn(async (sql, params) => {
        queries.push({ sql, params });
        if (sql.includes('SELECT a.announcement_id')) {
          return params[0] === 77 ? [[{ announcement_id: 77 }]] : [[]];
        }
        return [{ affectedRows: 1 }];
      }),
    };

    const app = makeApp(studentCollege1, db);

    // Non-visible announcement (e.g. draft, wrong audience, other college) -> 404 and NO insert
    const hiddenRes = await request(app).post('/api/v1/announcements/88/read');
    expect(hiddenRes.status).toBe(404);
    expect(queries.some((q) => q.sql.includes('INSERT INTO announcement_read'))).toBe(false);

    // Visible announcement -> 204 and inserts announcement_read
    const visibleRes = await request(app).post('/api/v1/announcements/77/read');
    expect(visibleRes.status).toBe(204);
    expect(queries.some((q) => q.sql.includes('INSERT INTO announcement_read'))).toBe(true);
  });
});
