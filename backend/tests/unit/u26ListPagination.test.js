import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { ROLE_CODE } from '../../src/config/constants.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { buildAnnouncementsRouter } from '../../src/modules/announcements/routes.js';
import { buildManageAnnouncementsRouter } from '../../src/modules/manage-announcements/routes.js';

function makeApp(auth, mockDb) {
  const app = express();
  app.use(express.json());
  const sessionMw = (req, _res, next) => {
    req.auth = auth;
    next();
  };
  app.use('/api/v1/announcements', buildAnnouncementsRouter({ sessionMiddleware: sessionMw, db: mockDb }));
  app.use(
    '/api/v1/manage/announcements',
    buildManageAnnouncementsRouter({ sessionMiddleware: sessionMw, db: mockDb })
  );
  app.use(errorHandler);
  return app;
}

const studentAuth = {
  userId: 50,
  primaryRoleCode: ROLE_CODE.STUDENT,
  actingRoleCode: ROLE_CODE.STUDENT,
  roleCodes: [ROLE_CODE.STUDENT],
  student: { college_id: 1 },
  primaryAssignment: { college_id: 1 },
  assignments: [],
};

const sysAdminAuth = {
  userId: 1,
  primaryRoleCode: ROLE_CODE.SYSTEM_ADMIN,
  actingRoleCode: ROLE_CODE.SYSTEM_ADMIN,
  roleCodes: [ROLE_CODE.SYSTEM_ADMIN],
  primaryAssignment: { college_id: null },
  assignments: [],
};

describe('U26: bounded SQL LIMIT/OFFSET pagination on announcements and managed announcements', () => {
  it('applies SQL LIMIT ? OFFSET ? and returns { page, pageSize, total, items } when page/pageSize are supplied on GET /announcements', async () => {
    const queries = [];
    const mockDb = {
      query: vi.fn(async (sql, params) => {
        queries.push({ sql, params });
        if (/SELECT COUNT\(\*\)/i.test(sql)) {
          return [[{ total: 42 }]];
        }
        return [
          [
            {
              announcement_id: 10,
              scope: 'UNIVERSITY',
              college_id: null,
              category: 'NOTICE',
              is_pinned: 0,
              publish_at: '2026-12-20T10:00:00Z',
              edited_at: null,
              title: 'Notice 10',
              body: 'Body 10',
              college_name: null,
              college_code: null,
              is_read: 0,
            },
          ],
        ];
      }),
    };

    const app = makeApp(studentAuth, mockDb);
    const res = await request(app).get('/api/v1/announcements?page=2&pageSize=15');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      page: 2,
      pageSize: 15,
      total: 42,
    });
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(res.body.items).toHaveLength(1);

    const selectQuery = queries.find((q) => /FROM announcement a/i.test(q.sql) && !/COUNT\(\*\)/i.test(q.sql));
    expect(selectQuery).toBeTruthy();
    expect(selectQuery.sql).toMatch(/LIMIT \? OFFSET \?/i);
    expect(selectQuery.params.slice(-2)).toEqual([15, 15]);
  });

  it('caps pageSize at 100 and still applies SQL LIMIT/OFFSET even when page is omitted on GET /announcements', async () => {
    const queries = [];
    const mockDb = {
      query: vi.fn(async (sql, params) => {
        queries.push({ sql, params });
        if (/SELECT COUNT\(\*\)/i.test(sql)) return [[{ total: 5 }]];
        return [[]];
      }),
    };

    const app = makeApp(studentAuth, mockDb);
    const unpaginated = await request(app).get('/api/v1/announcements');
    expect(unpaginated.status).toBe(200);
    expect(Array.isArray(unpaginated.body)).toBe(true);

    const selectUnpaginated = queries.find((q) => /FROM announcement a/i.test(q.sql) && !/COUNT\(\*\)/i.test(q.sql));
    expect(selectUnpaginated.sql).toMatch(/LIMIT \? OFFSET \?/i);
    expect(selectUnpaginated.params.at(-2)).toBeLessThanOrEqual(100);

    queries.length = 0;
    const huge = await request(app).get('/api/v1/announcements?page=1&pageSize=9999');
    expect(huge.status).toBe(200);
    expect(huge.body.pageSize).toBe(100);
  });

  it('applies SQL LIMIT ? OFFSET ? and supports paginated envelope on GET /manage/announcements', async () => {
    const queries = [];
    const mockDb = {
      query: vi.fn(async (sql, params) => {
        queries.push({ sql, params });
        if (/^\s*SELECT COUNT\(\*\)/i.test(sql)) return [[{ total: 25 }]];
        return [
          [
            {
              announcement_id: 7,
              scope: 'UNIVERSITY',
              college_id: null,
              category: 'DEADLINE',
              audience_students: 1,
              audience_staff: 1,
              status: 'PUBLISHED',
              publish_at: '2026-12-20T10:00:00Z',
              edited_at: null,
              is_pinned: 1,
              created_at: '2026-12-20T09:00:00Z',
              title: 'Cutoff',
              body: 'Body',
              publisher_name: 'Admin',
              read_count: 3,
            },
          ],
        ];
      }),
    };

    const app = makeApp(sysAdminAuth, mockDb);
    const res = await request(app).get('/api/v1/manage/announcements?page=2&pageSize=10');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 2, pageSize: 10, total: 25 });
    expect(res.body.items).toHaveLength(1);
    const selectQuery = queries.find((q) => /^\s*SELECT a\.announcement_id/i.test(q.sql));
    expect(selectQuery).toBeTruthy();
    expect(selectQuery.sql).toMatch(/LIMIT \? OFFSET \?/i);
    expect(selectQuery.params.slice(-2)).toEqual([10, 10]);
    expect(res.headers['x-total-count']).toBe('25');
  });
});
