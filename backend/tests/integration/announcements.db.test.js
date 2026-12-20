import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { getPool } from '../../src/db/pool.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { loadEnv } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { runAnnouncementPublishJob } from '../../src/jobs/announcementJob.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';
import { runSeed } from '../../src/seed/run.js';

const dbReady = await isDatabaseAvailable();

async function loginAs(app, email) {
  const res = await request(app)
    .post('/api/v1/auth/dev-login')
    .set('X-Requested-With', 'aau-clearance')
    .send({ email });
  expect(res.status).toBe(200);
  return res.headers['set-cookie'];
}

describe.skipIf(!dbReady)('Announcements live MySQL integration (fix/announcements)', () => {
  let app;

  beforeAll(async () => {
    await resetTestDatabase();
    await runIdempotentMigrations(getPool());
    // Idempotency check: running twice must succeed without error
    await runIdempotentMigrations(getPool());
    await runSeed();
    const env = loadEnv({
      NODE_ENV: 'test',
      DEV_LOGIN_ENABLED: 'true',
      EMAIL_MODE: 'console',
    });
    app = createApp(env);
  }, 30_000);

  it('enforces college isolation (404), in-place edit audit & Edited badge, mark-as-read 404, scheduling, and zero emails on publish', async () => {
    const db = getPool();
    const [[beforeEmails]] = await db.query('SELECT COUNT(*) AS cnt FROM email_delivery_log');

    const cncsAdminCookie = await loginAs(app, 'samuel.mekonnen@aau.edu.et'); // CNCS College Admin
    const cssAdminCookie = await loginAs(app, 'almaz.negash@aau.edu.et'); // CSS College Admin
    const sysAdminCookie = await loginAs(app, 'fikadu.tessema@aau.edu.et'); // System Admin
    const cncsStudentCookie = await loginAs(app, 'abebe.bekele@aau.edu.et'); // CNCS Student

    // Find a CSS student (different college)
    const [[cssStudent]] = await db.query(
      `SELECT u.university_email
         FROM user_account u
         JOIN student_profile sp ON sp.user_id = u.user_id
         JOIN college c ON c.college_id = sp.college_id
        WHERE c.code = 'CSS' AND u.status = 'ACTIVE'
        LIMIT 1`
    );
    const cssStudentCookie = await loginAs(app, cssStudent.university_email);

    // 1. CNCS College Admin cannot create announcement with zero audiences (422)
    const zeroAud = await request(app)
      .post('/api/v1/manage/announcements')
      .set('Cookie', cncsAdminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        title: 'Bad audience',
        body: 'No one selected.',
        audienceStudents: false,
        audienceStaff: false,
        publishNow: true,
      });
    expect(zeroAud.status).toBe(422);

    // 2. CNCS College Admin creates & publishes a students-only announcement
    const created = await request(app)
      .post('/api/v1/manage/announcements')
      .set('Cookie', cncsAdminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        title: 'CNCS Clearance Cutoff',
        body: 'Please submit your clearance forms before Friday.',
        category: 'DEADLINE',
        audienceStudents: true,
        audienceStaff: false,
        isPinned: true,
        publishNow: true,
      });
    expect(created.status).toBe(201);
    const annId = created.body.announcementId;
    expect(created.body.isEdited).toBe(false);

    // 3. CSS College Admin gets 404 on every mutating action against CNCS's announcement
    expect(
      (
        await request(app)
          .patch(`/api/v1/manage/announcements/${annId}`)
          .set('Cookie', cssAdminCookie)
          .set('X-Requested-With', 'aau-clearance')
          .send({ title: 'Cross-college tamper' })
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/v1/manage/announcements/${annId}/unpublish`)
          .set('Cookie', cssAdminCookie)
          .set('X-Requested-With', 'aau-clearance')
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .delete(`/api/v1/manage/announcements/${annId}`)
          .set('Cookie', cssAdminCookie)
          .set('X-Requested-With', 'aau-clearance')
      ).status
    ).toBe(404);

    // 4. CNCS College Admin edits the published announcement in place -> sets edited_at + writes before/after audit
    const edited = await request(app)
      .patch(`/api/v1/manage/announcements/${annId}`)
      .set('Cookie', cncsAdminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        title: 'CNCS Clearance Cutoff (Extended)',
        body: 'Extended to Monday 5:00 PM.',
      });
    expect(edited.status).toBe(200);
    expect(edited.body.isEdited).toBe(true);
    expect(edited.body.editedAt).toBeTruthy();

    const [[auditRow]] = await db.query(
      `SELECT action, detail
         FROM audit_log
        WHERE action = 'ANNOUNCEMENT_UPDATED' AND entity_type = 'ANNOUNCEMENT' AND entity_id = ?
        ORDER BY audit_id DESC
        LIMIT 1`,
      [annId]
    );
    expect(auditRow).toBeTruthy();
    const detail = typeof auditRow.detail === 'string' ? JSON.parse(auditRow.detail) : auditRow.detail;
    expect(detail.wasPublished).toBe(true);
    expect(detail.before.title).toBe('CNCS Clearance Cutoff');
    expect(detail.after.title).toBe('CNCS Clearance Cutoff (Extended)');

    // 5. CNCS Student sees the announcement with isEdited=true & collegeName, and marks it read (204)
    const studentList = await request(app).get('/api/v1/announcements').set('Cookie', cncsStudentCookie);
    expect(studentList.status).toBe(200);
    const hit = studentList.body.find((a) => a.announcementId === annId);
    expect(hit).toBeTruthy();
    expect(hit.isEdited).toBe(true);
    expect(hit.collegeCode).toBe('CNCS');
    expect(hit.isRead).toBe(false);

    const markOk = await request(app)
      .post(`/api/v1/announcements/${annId}/read`)
      .set('Cookie', cncsStudentCookie)
      .set('X-Requested-With', 'aau-clearance');
    expect(markOk.status).toBe(204);

    // 6. CSS Student cannot see or mark CNCS's announcement as read (404)
    const markCrossCollege = await request(app)
      .post(`/api/v1/announcements/${annId}/read`)
      .set('Cookie', cssStudentCookie)
      .set('X-Requested-With', 'aau-clearance');
    expect(markCrossCollege.status).toBe(404);

    // 7. CNCS Manager sees real readCount = 1
    const mgrList = await request(app)
      .get('/api/v1/manage/announcements')
      .set('Cookie', cncsAdminCookie);
    expect(mgrList.status).toBe(200);
    const mgrItem = mgrList.body.find((a) => a.announcementId === annId);
    expect(mgrItem.readCount).toBe(1);
    expect(mgrItem.isEdited).toBe(true);

    // 8. System Admin schedules a UNIVERSITY announcement -> 404 to mark read while SCHEDULED, visible after publish job
    const futureIso = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const scheduled = await request(app)
      .post('/api/v1/manage/announcements')
      .set('Cookie', sysAdminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        title: 'University Maintenance Window',
        body: 'Scheduled system maintenance on Sunday morning.',
        category: 'NOTICE',
        audienceStudents: true,
        audienceStaff: true,
        publishNow: false,
        publishAt: futureIso,
      });
    expect(scheduled.status).toBe(201);
    expect(scheduled.body.status).toBe('SCHEDULED');
    const schedId = scheduled.body.announcementId;

    const readWhileScheduled = await request(app)
      .post(`/api/v1/announcements/${schedId}/read`)
      .set('Cookie', cncsStudentCookie)
      .set('X-Requested-With', 'aau-clearance');
    expect(readWhileScheduled.status).toBe(404);

    const jobRes = await runAnnouncementPublishJob({
      asOf: new Date(Date.now() + 3 * 60 * 60 * 1000),
      db,
    });
    expect(jobRes.published).toBeGreaterThanOrEqual(1);

    const readAfterPublish = await request(app)
      .post(`/api/v1/announcements/${schedId}/read`)
      .set('Cookie', cncsStudentCookie)
      .set('X-Requested-With', 'aau-clearance');
    expect(readAfterPublish.status).toBe(204);

    // 9. Zero emails sent on publish (in-portal only)
    const [[afterEmails]] = await db.query('SELECT COUNT(*) AS cnt FROM email_delivery_log');
    expect(Number(afterEmails.cnt)).toBe(Number(beforeEmails.cnt));
  });
});
