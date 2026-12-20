import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { getPool } from '../../src/db/pool.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { loadEnv } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { workflowEngine } from '../../src/engine/index.js';
import { runAllJobsOnce } from '../../src/jobs/scheduler.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';
import { runSeed } from '../../src/seed/run.js';

// Live MySQL end-to-end integration tests (Phases 01-11).
// Skipped automatically when MySQL is unreachable — never faked with mock data.
const dbReady = await isDatabaseAvailable();

describe.skipIf(!dbReady)('Phases 01–11 live MySQL end-to-end integration (aau_clearance_test)', () => {
  beforeAll(async () => {
    await resetTestDatabase();
    await runIdempotentMigrations(getPool());
    await runSeed();
  }, 30_000);

  it('Phase 01–02: /api/v1/health reports db=up and /auth/dev-login sets aau_session cookie + /auth/me returns profile', async () => {
    const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'true' });
    const app = createApp(env);

    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.body.database).toBe('up');

    const devUsers = await request(app).get('/api/v1/auth/dev-users');
    expect(devUsers.status).toBe(200);
    expect(devUsers.body.length).toBeGreaterThanOrEqual(15);

    const login = await request(app)
      .post('/api/v1/auth/dev-login')
      .set('X-Requested-With', 'aau-clearance')
      .send({ email: 'abebe.bekele@aau.edu.et' });
    expect(login.status).toBe(200);
    expect(login.body.primaryRoleCode).toBe('ROLE_STUDENT');

    const cookie = login.headers['set-cookie'];
    const me = await request(app).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(200);
    expect(me.body.email).toBe('abebe.bekele@aau.edu.et');
  });

  it('T-COMP-01 / T-QR-01 / T-WF-04 / T-WF-05: full Undergraduate lifecycle -> PDF/QR -> public verify HASH_OK -> college_record NEW', async () => {
    const db = getPool();
    const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'true' });
    const app = createApp(env);

    const [[student]] = await db.query(
      "SELECT user_id FROM user_account WHERE university_email = 'abebe.bekele@aau.edu.et' LIMIT 1"
    );
    const draft = await workflowEngine.createDraft({
      studentId: Number(student.user_id),
      formTypeCode: 'UNDERGRADUATE',
    });

    await db.query(
      `UPDATE request_version
          SET field_data = JSON_SET(field_data, '$.last_class_date', CURDATE(), '$.withdrawal_reason', 'GRADUATION')
        WHERE request_id = ? AND kind = 'DRAFT'`,
      [draft.requestId]
    );

    const submitted = await workflowEngine.submit({
      requestId: draft.requestId,
      studentId: Number(student.user_id),
    });
    expect(submitted.status).toBe('IN_REVIEW');
    expect(submitted.referenceNo).toMatch(/^\d{4}-UG-\d{6}$/);

    // Sequentially approve every non-skipped task through Registrar
    const [tasks] = await db.query(
      `SELECT ct.task_id, ct.office_id, ct.task_status, ot.type_code, r.role_code
         FROM clearance_task ct
         JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
         JOIN role r ON r.role_id = ws.responsible_role_id
        WHERE ct.request_id = ? AND ct.task_status <> 'SKIPPED'
        ORDER BY ct.sequence_no`,
      [draft.requestId]
    );

    let lastResult = null;
    for (const t of tasks) {
      const [[officer]] = await db.query(
        "SELECT user_id FROM role_assignment WHERE office_id = ? AND status = 'ACTIVE' LIMIT 1",
        [t.office_id]
      );
      lastResult = await workflowEngine.approve({
        taskId: Number(t.task_id),
        officerUserId: Number(officer.user_id),
        actorRoleCode: t.role_code,
        actorTitle: t.type_code,
      });
    }

    expect(lastResult.completed).toBe(true);
    expect(lastResult.completion.pdfHash).toMatch(/^[a-f0-9]{64}$/);

    const [[rec]] = await db.query(
      'SELECT record_state FROM college_record WHERE request_id = ? LIMIT 1',
      [draft.requestId]
    );
    expect(rec.record_state).toBe('NEW');

    // Public QR verification (no cookie required, BR-060)
    const verify = await request(app).get(`/api/v1/public/verify/${lastResult.completion.qrToken}`);
    expect(verify.status).toBe(200);
    expect(verify.body.valid).toBe(true);
    expect(verify.body.integrity).toBe('HASH_OK');
    expect(verify.body.studentNumber).toBeUndefined();

    const unknown = await request(app).get('/api/v1/public/verify/unknown-token-xyz');
    expect(unknown.status).toBe(404);
    expect(unknown.body.valid).toBe(false);
  });

  it('T-PAY-01 / T-RBAC-02: DB triggers block Registrar verifying WOREDA_POLICE (BR-045) and combining College Admin + Registrar (FR-042)', async () => {
    const db = getPool();

    const [[policePay]] = await db.query(
      "SELECT payment_id FROM payment_record WHERE payment_code = 'WOREDA_POLICE' LIMIT 1"
    );
    const [[regOffice]] = await db.query(
      `SELECT o.office_id, ra.user_id
         FROM office o
         JOIN office_type ot ON ot.office_type_id = o.office_type_id
         JOIN role_assignment ra ON ra.office_id = o.office_id AND ra.status = 'ACTIVE'
        WHERE ot.type_code = 'REGISTRAR'
        LIMIT 1`
    );

    await expect(
      db.query(
        "INSERT INTO payment_verification (payment_id, office_id, verified_by, result) VALUES (?, ?, ?, 'VERIFIED')",
        [policePay.payment_id, regOffice.office_id, regOffice.user_id]
      )
    ).rejects.toThrow(/BR-045/i);

    const [[caRole]] = await db.query("SELECT role_id FROM role WHERE role_code = 'ROLE_COLLEGE_ADMIN'");
    const [[col]] = await db.query("SELECT college_id FROM college WHERE code = 'LAW'");
    await expect(
      db.query(
        "INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, valid_from, status) VALUES (?, ?, 'COLLEGE', ?, CURDATE(), 'ACTIVE')",
        [regOffice.user_id, caRole.role_id, col.college_id]
      )
    ).rejects.toThrow(/FR-042/i);
  });

  it('T-SCHED-01: runs scheduler sweep cleanly against seeded database', async () => {
    const futureDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    const result = await runAllJobsOnce({ asOf: futureDate });
    expect(result.reminders).toBeDefined();
    expect(result.emails).toBeDefined();
    expect(result.announcements).toBeDefined();
  });

  it('Fix 3: Active Admins & Officers and Colleges card counts equal filtered list totals, and College Admin / Officer URL tampering is ignored server-side', async () => {
    const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'true' });
    const app = createApp(env);

    // 1. System Admin parity: Colleges & Active Admins & Officers
    const adminLogin = await request(app)
      .post('/api/v1/auth/dev-login')
      .set('X-Requested-With', 'aau-clearance')
      .send({ email: 'fikadu.tessema@aau.edu.et' });
    expect(adminLogin.status).toBe(200);
    const adminCookie = adminLogin.headers['set-cookie'];

    const [adminDash, activeUsers, activeColleges, clearanceSummary] = await Promise.all([
      request(app).get('/api/v1/admin/dashboard?dateRange=30d').set('Cookie', adminCookie),
      request(app).get('/api/v1/admin/users?scope=staff&status=ACTIVE').set('Cookie', adminCookie),
      request(app).get('/api/v1/admin/colleges?status=ACTIVE').set('Cookie', adminCookie),
      request(app).get('/api/v1/admin/clearance-summary?dateRange=30d').set('Cookie', adminCookie),
    ]);
    expect(adminDash.status).toBe(200);
    expect(activeUsers.status).toBe(200);
    expect(activeColleges.status).toBe(200);
    expect(clearanceSummary.status).toBe(200);
    expect(adminDash.body.aggregates.activeAdminsAndOfficers).toBe(activeUsers.body.total);
    expect(adminDash.body.aggregates.collegesActive).toBe(activeColleges.body.length);
    // Completed Clearances card total === /admin/clearance-summary total (aggregate-only, no PII)
    expect(clearanceSummary.body.totalCompleted).toBe(adminDash.body.aggregates.requestsCompleted);
    const collegeSum = clearanceSummary.body.byCollege.reduce((s, r) => s + r.completedCount, 0);
    const formSum = clearanceSummary.body.byFormType.reduce((s, r) => s + r.completedCount, 0);
    const monthSum = clearanceSummary.body.byMonth.reduce((s, r) => s + r.completedCount, 0);
    expect(collegeSum).toBe(clearanceSummary.body.totalCompleted);
    expect(formSum).toBe(clearanceSummary.body.totalCompleted);
    expect(monthSum).toBe(clearanceSummary.body.totalCompleted);
    const summaryJson = JSON.stringify(clearanceSummary.body);
    expect(summaryJson).not.toMatch(/studentName|studentNumber|referenceNo|university_email/i);

    // 2. College Admin parity (CNCS + CSS) + tampered ?collegeId=9999 ignored server-side
    for (const email of ['samuel.mekonnen@aau.edu.et', 'almaz.negash@aau.edu.et']) {
      const caLogin = await request(app)
        .post('/api/v1/auth/dev-login')
        .set('X-Requested-With', 'aau-clearance')
        .send({ email });
      expect(caLogin.status).toBe(200);
      const caCookie = caLogin.headers['set-cookie'];

      const [caDash, caList, caTampered] = await Promise.all([
        request(app).get('/api/v1/college/dashboard?dateRange=30d').set('Cookie', caCookie),
        request(app).get('/api/v1/college/requests?tab=COMPLETED&dateRange=30d').set('Cookie', caCookie),
        request(app)
          .get('/api/v1/college/requests?tab=COMPLETED&dateRange=30d&collegeId=9999')
          .set('Cookie', caCookie),
      ]);
      expect(caDash.status).toBe(200);
      expect(caList.status).toBe(200);
      expect(caTampered.status).toBe(200);
      expect(caDash.body.counts.completed).toBe(caList.body.total);
      expect(caTampered.body.total).toBe(caList.body.total);

      // Non-System-Admin must receive 403 on /admin/clearance-summary
      const caSummaryBlocked = await request(app)
        .get('/api/v1/admin/clearance-summary?dateRange=30d')
        .set('Cookie', caCookie);
      expect(caSummaryBlocked.status).toBe(403);
    }

    // 3. Officer parity + tampered ?officeId=9999 ignored server-side
    const offLogin = await request(app)
      .post('/api/v1/auth/dev-login')
      .set('X-Requested-With', 'aau-clearance')
      .send({ email: 'meron.alemu@aau.edu.et' });
    expect(offLogin.status).toBe(200);
    const offCookie = offLogin.headers['set-cookie'];

    const [offDash, offList, offTampered] = await Promise.all([
      request(app).get('/api/v1/office/dashboard?dateRange=30d').set('Cookie', offCookie),
      request(app).get('/api/v1/office/tasks?tab=DECIDED&dateRange=30d').set('Cookie', offCookie),
      request(app)
        .get('/api/v1/office/tasks?tab=DECIDED&dateRange=30d&officeId=9999')
        .set('Cookie', offCookie),
    ]);
    expect(offDash.status).toBe(200);
    expect(offList.status).toBe(200);
    expect(offTampered.status).toBe(200);
    expect(offDash.body.counts.decided).toBe(offList.body.total);
    expect(offTampered.body.total).toBe(offList.body.total);

    const offSummaryBlocked = await request(app)
      .get('/api/v1/admin/clearance-summary?dateRange=30d')
      .set('Cookie', offCookie);
    expect(offSummaryBlocked.status).toBe(403);
  });
});
