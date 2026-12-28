import { beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { getPool } from '../../src/db/pool.js';
import { buildAdminRouter } from '../../src/modules/admin/routes.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { runSeed } from '../../src/seed/run.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';

const dbReady = await isDatabaseAvailable();

describe.skipIf(!dbReady)('Admin Dashboard — Where requests are waiting (live MySQL)', () => {
  const pool = getPool();
  let sysAdminId;
  let collegeAdminId;
  let studentUserId;
  let officerUserId;
  let cncsCollegeId;
  let otherCollegeId;
  let otherCampus;

  function makeApp({
    userId,
    roleCode = ROLE_CODE.SYSTEM_ADMIN,
    permissions = ['MONITOR_AGGREGATES'],
    enforcement = 'database',
  }) {
    const app = express();
    app.use(express.json());
    app.use(
      '/api/v1/admin',
      buildAdminRouter({
        sessionMiddleware: (req, _res, next) => {
          req.auth = {
            userId,
            primaryRoleCode: roleCode,
            actingRoleCode: roleCode,
            roleCodes: [roleCode],
            effectivePermissions: permissions,
          };
          next();
        },
        env: { PERMISSIONS_ENFORCEMENT: enforcement },
      })
    );
    app.use(errorHandler);
    return app;
  }

  beforeAll(async () => {
    await resetTestDatabase();
    await runIdempotentMigrations(pool, { includeReferenceSchema: false });
    await runSeed();

    const [[sa]] = await pool.query(
      "SELECT user_id FROM user_account WHERE university_email = 'fikadu.tessema@aau.edu.et' LIMIT 1"
    );
    const [[ca]] = await pool.query(
      "SELECT user_id FROM user_account WHERE university_email = 'samuel.mekonnen@aau.edu.et' LIMIT 1"
    );
    const [[st]] = await pool.query(
      `SELECT u.user_id FROM user_account u
         JOIN student_profile sp ON sp.user_id = u.user_id LIMIT 1`
    );
    const [[off]] = await pool.query(
      `SELECT u.user_id FROM user_account u
         JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
         JOIN role r ON r.role_id = ra.role_id
        WHERE r.role_code = 'ROLE_LIBRARY_OFFICER' LIMIT 1`
    );
    sysAdminId = Number(sa.user_id);
    collegeAdminId = Number(ca.user_id);
    studentUserId = Number(st.user_id);
    officerUserId = Number(off.user_id);

    // Cancel any seeded open requests & pending tasks so counts in this test are exact
    await pool.query("UPDATE clearance_task SET task_status = 'CANCELLED' WHERE task_status IN ('WAITING','PENDING')");
    await pool.query("UPDATE clearance_request SET status = 'CANCELLED' WHERE status IN ('DRAFT','IN_REVIEW','RETURNED')");

    // Pick two active colleges on different campuses
    const [colleges] = await pool.query(
      `SELECT college_id, code, campus FROM college WHERE status = 'ACTIVE' ORDER BY college_id ASC`
    );
    const colA = colleges[0];
    const colB = colleges.find((c) => c.campus !== colA.campus) || colleges[1];
    cncsCollegeId = Number(colA.college_id);
    otherCollegeId = Number(colB.college_id);
    otherCampus = colB.campus;

    // Fetch distinct student profiles and two active workflows (in case seed has < 4 students)
    const [studentRows] = await pool.query('SELECT user_id FROM student_profile ORDER BY user_id ASC LIMIT 6');
    const [wfRows] = await pool.query(
      `SELECT wd.workflow_id, wd.form_type_id, ft.type_code
         FROM workflow_definition wd
         JOIN form_type ft ON ft.form_type_id = wd.form_type_id
        WHERE wd.status = 'ACTIVE'
        ORDER BY FIELD(ft.type_code, 'UNDERGRADUATE', 'EVENING', 'GRADUATE', 'LOST_ID') ASC`
    );
    const wf1 = wfRows[0];
    const wf2 = wfRows[1];
    const [stages1] = await pool.query(
      `SELECT ws.stage_id, ws.sequence_no, ot.type_code
         FROM workflow_stage ws
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
        WHERE ws.workflow_id = ?
        ORDER BY ws.sequence_no ASC`,
      [wf1.workflow_id]
    );
    const [stages2] = await pool.query(
      `SELECT ws.stage_id, ws.sequence_no, ot.type_code
         FROM workflow_stage ws
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
        WHERE ws.workflow_id = ?
        ORDER BY ws.sequence_no ASC`,
      [wf2.workflow_id]
    );
    const libStage1 = stages1.find((s) => s.type_code === 'LIBRARY');
    const deptStage1 = stages1.find((s) => s.type_code === 'DEPARTMENT');
    const libStage2 = stages2.find((s) => s.type_code === 'LIBRARY');

    const [[anyOffice]] = await pool.query("SELECT office_id FROM office WHERE status = 'ACTIVE' LIMIT 1");

    // Helper to insert an IN_REVIEW request with one PENDING task
    async function insertPending({ refNo, studentId, wf, collegeId, stage, hoursAgo, overdue }) {
      const [reqRes] = await pool.query(
        `INSERT INTO clearance_request
           (reference_no, student_id, form_type_id, workflow_id, college_id, status, submitted_at)
         VALUES (?, ?, ?, ?, ?, 'IN_REVIEW', DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? HOUR))`,
        [refNo, studentId, wf.form_type_id, wf.workflow_id, collegeId, hoursAgo]
      );
      const requestId = reqRes.insertId;
      await pool.query(
        `INSERT INTO clearance_task
           (request_id, stage_id, sequence_no, office_id, task_status, activated_at, overdue_due_at)
         VALUES (?, ?, ?, ?, 'PENDING',
                 DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? HOUR),
                 ${overdue ? 'DATE_SUB(UTC_TIMESTAMP(), INTERVAL 4 HOUR)' : 'DATE_ADD(UTC_TIMESTAMP(), INTERVAL 48 HOUR)'})`,
        [requestId, stage.stage_id, stage.sequence_no, anyOffice.office_id, hoursAgo]
      );
    }

    const s0 = studentRows[0].user_id;
    const s1 = studentRows[1].user_id;
    const s2 = studentRows[2]?.user_id ?? s0;

    // 3 PENDING at Library (2 in colA: 1 overdue 72h, 1 on-time 12h; 1 in colB: overdue 48h)
    await insertPending({ refNo: 'AAU-WQ-001', studentId: s0, wf: wf1, collegeId: cncsCollegeId, stage: libStage1, hoursAgo: 72, overdue: true });
    await insertPending({ refNo: 'AAU-WQ-002', studentId: s1, wf: wf1, collegeId: cncsCollegeId, stage: libStage1, hoursAgo: 12, overdue: false });
    await insertPending({ refNo: 'AAU-WQ-003', studentId: s0, wf: wf2, collegeId: otherCollegeId, stage: libStage2, hoursAgo: 48, overdue: true });

    // 1 PENDING at Department (in colA, on-time 6h)
    await insertPending({ refNo: 'AAU-WQ-004', studentId: s2, wf: wf1, collegeId: cncsCollegeId, stage: deptStage1, hoursAgo: 6, overdue: false });
  });

  it('returns exact totals sorted longest queue first, overdue from overdue_due_at, college breakdown, and zero PII', async () => {
    const app = makeApp({ userId: sysAdminId });
    const res = await request(app).get('/api/v1/admin/dashboard/waiting-queues?dateRange=7d');

    expect(res.status).toBe(200);
    expect(res.body.scope).toBe('CURRENT');
    expect(res.body.totalPending).toBe(4);
    expect(res.body.totalOverdue).toBe(2);
    expect(res.body.items).toHaveLength(2);

    // Longest queue first: Library (3 pending, 2 overdue) before Department (1 pending, 0 overdue)
    const [first, second] = res.body.items;
    expect(first.officeTypeCode).toBe('LIBRARY');
    expect(first.pendingCount).toBe(3);
    expect(first.overdueCount).toBe(2);
    expect(first.onTimeCount).toBe(1);
    expect(first.avgWaitingHours).toBeGreaterThanOrEqual(43);
    expect(first.avgWaitingHours).toBeLessThanOrEqual(45);
    expect(first.byCollege).toHaveLength(2);
    expect(first.byCollege[0].collegeId).toBe(cncsCollegeId);
    expect(first.byCollege[0].pendingCount).toBe(2);
    expect(first.byCollege[0].overdueCount).toBe(1);
    expect(first.byCollege[1].collegeId).toBe(otherCollegeId);
    expect(first.byCollege[1].pendingCount).toBe(1);
    expect(first.byCollege[1].overdueCount).toBe(1);

    expect(second.officeTypeCode).toBe('DEPARTMENT');
    expect(second.pendingCount).toBe(1);
    expect(second.overdueCount).toBe(0);
    expect(second.onTimeCount).toBe(1);
    expect(second.avgWaitingHours).toBeGreaterThanOrEqual(5);
    expect(second.avgWaitingHours).toBeLessThanOrEqual(7);

    // Zero student PII or request reference numbers in response
    const rawJson = JSON.stringify(res.body);
    expect(rawJson).not.toContain('AAU-WQ-');
    expect(rawJson).not.toMatch(/studentName|studentNumber|student_id|university_email/i);
  });

  it('respects both Campus and College filters and rejects invalid collegeId', async () => {
    const app = makeApp({ userId: sysAdminId });

    // Campus filter
    const campusRes = await request(app).get(
      `/api/v1/admin/dashboard/waiting-queues?campus=${encodeURIComponent(otherCampus)}`
    );
    expect(campusRes.status).toBe(200);
    expect(campusRes.body.filters.campus).toBe(otherCampus);
    expect(campusRes.body.totalPending).toBe(1);
    expect(campusRes.body.totalOverdue).toBe(1);
    expect(campusRes.body.items).toHaveLength(1);
    expect(campusRes.body.items[0].officeTypeCode).toBe('LIBRARY');

    // College filter
    const colRes = await request(app).get(
      `/api/v1/admin/dashboard/waiting-queues?collegeId=${cncsCollegeId}`
    );
    expect(colRes.status).toBe(200);
    expect(colRes.body.filters.collegeId).toBe(cncsCollegeId);
    expect(colRes.body.totalPending).toBe(3);
    expect(colRes.body.totalOverdue).toBe(1);
    expect(colRes.body.items).toHaveLength(2);
    expect(colRes.body.items[0].byCollege).toHaveLength(1);
    expect(colRes.body.items[0].byCollege[0].collegeId).toBe(cncsCollegeId);

    // Empty state for a campus with no pending tasks
    const emptyRes = await request(app).get(
      '/api/v1/admin/dashboard/waiting-queues?campus=NoSuchCampusXYZ'
    );
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.totalPending).toBe(0);
    expect(emptyRes.body.totalOverdue).toBe(0);
    expect(emptyRes.body.items).toEqual([]);

    // Invalid collegeId
    const badRes = await request(app).get('/api/v1/admin/dashboard/waiting-queues?collegeId=abc');
    expect(badRes.status).toBe(422);
  });

  it('refuses non-System-Admin roles (College Admin, Officer, Student) with 403', async () => {
    for (const enforcement of ['legacy', 'database']) {
      const caApp = makeApp({
        userId: collegeAdminId,
        roleCode: ROLE_CODE.COLLEGE_ADMIN,
        permissions: ['MONITOR_COLLEGE_REQUESTS'],
        enforcement,
      });
      const caRes = await request(caApp).get('/api/v1/admin/dashboard/waiting-queues');
      expect(caRes.status).toBe(403);

      const officerApp = makeApp({
        userId: officerUserId,
        roleCode: ROLE_CODE.LIBRARY_OFFICER,
        permissions: ['VIEW_TASK_QUEUE', 'APPROVE_RETURN_TASK'],
        enforcement,
      });
      const offRes = await request(officerApp).get('/api/v1/admin/dashboard/waiting-queues');
      expect(offRes.status).toBe(403);

      const studentApp = makeApp({
        userId: studentUserId,
        roleCode: ROLE_CODE.STUDENT,
        permissions: ['SUBMIT_REQUEST', 'VIEW_OWN_REQUESTS'],
        enforcement,
      });
      const stRes = await request(studentApp).get('/api/v1/admin/dashboard/waiting-queues');
      expect(stRes.status).toBe(403);
    }
  });
});
