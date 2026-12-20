import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { getPool } from '../../src/db/pool.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { loadEnv } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';
import { runSeed } from '../../src/seed/run.js';

const dbReady = await isDatabaseAvailable();

async function makePngBuffer(r = 30, g = 90, b = 180) {
  return sharp({
    create: {
      width: 640,
      height: 640,
      channels: 3,
      background: { r, g, b },
    },
  })
    .png()
    .toBuffer();
}

async function loginAs(app, email) {
  const res = await request(app)
    .post('/api/v1/auth/dev-login')
    .set('X-Requested-With', 'aau-clearance')
    .send({ email });
  expect(res.status).toBe(200);
  return res.headers['set-cookie'];
}

describe.skipIf(!dbReady)('Fix 5 live MySQL integration: profile photos & storage summary', () => {
  let app;

  beforeAll(async () => {
    await resetTestDatabase();
    await runIdempotentMigrations(getPool());
    await runSeed();
    const env = loadEnv({
      NODE_ENV: 'test',
      DEV_LOGIN_ENABLED: 'true',
      STORAGE_DRIVER: 'local',
    });
    app = createApp(env);
  }, 30_000);

  it('allows Student to upload, fetch, replace, and remove a profile photo, enforcing visibility and magic bytes', async () => {
    const [studentRows] = await getPool().query(
      `SELECT ua.university_email
         FROM user_account ua
         JOIN role_assignment ura ON ura.user_id = ua.user_id AND ura.status = 'ACTIVE'
         JOIN role r ON r.role_id = ura.role_id
        WHERE r.role_code = 'ROLE_STUDENT' AND ua.status = 'ACTIVE'
        ORDER BY ua.user_id ASC
        LIMIT 2`
    );
    expect(studentRows.length).toBeGreaterThanOrEqual(2);
    const studentAEmail = studentRows[0].university_email;
    const studentBEmail = studentRows[1].university_email;

    const [[adminRow]] = await getPool().query(
      `SELECT ua.university_email
         FROM user_account ua
         JOIN role_assignment ura ON ura.user_id = ua.user_id AND ura.status = 'ACTIVE'
         JOIN role r ON r.role_id = ura.role_id
        WHERE r.role_code = 'ROLE_SYSTEM_ADMIN' AND ua.status = 'ACTIVE'
        LIMIT 1`
    );

    const studentACookie = await loginAs(app, studentAEmail);
    const studentBCookie = await loginAs(app, studentBEmail);
    const adminCookie = await loginAs(app, adminRow.university_email);

    // 1. Reject fake .jpg with PDF magic bytes (415)
    const fakePdf = Buffer.from('%PDF-1.4\nfake payload\n');
    const badRes = await request(app)
      .post('/api/v1/me/photo')
      .set('Cookie', studentACookie)
      .set('X-Requested-With', 'aau-clearance')
      .attach('file', fakePdf, { filename: 'spoof.jpg', contentType: 'image/jpeg' });
    expect(badRes.status).toBe(415);

    // 2. Upload valid PNG -> resized & stored as WebP
    const png1 = await makePngBuffer(15, 76, 156);
    const up1 = await request(app)
      .post('/api/v1/me/photo')
      .set('Cookie', studentACookie)
      .set('X-Requested-With', 'aau-clearance')
      .attach('file', png1, { filename: 'avatar1.png', contentType: 'image/png' });
    expect(up1.status).toBe(200);
    expect(up1.body.photoUrl).toMatch(/^\/api\/v1\/files\/\d+$/);
    const firstUrl = up1.body.photoUrl;

    // 3. Owner & System Admin can fetch; another student gets 404; anonymous gets 401
    const selfGet = await request(app).get(firstUrl).set('Cookie', studentACookie);
    expect(selfGet.status).toBe(200);
    expect(selfGet.headers['content-type']).toMatch(/image\/webp/);
    expect(selfGet.headers['cache-control']).toBe('private, max-age=3600');
    expect(selfGet.headers['x-content-type-options']).toBe('nosniff');

    const adminGet = await request(app).get(firstUrl).set('Cookie', adminCookie);
    expect(adminGet.status).toBe(200);

    const otherStudentGet = await request(app).get(firstUrl).set('Cookie', studentBCookie);
    expect(otherStudentGet.status).toBe(404);

    const anonGet = await request(app).get(firstUrl);
    expect(anonGet.status).toBe(401);

    // 4. Replace photo -> old file removed, new file loads
    const png2 = await makePngBuffer(20, 120, 90);
    const up2 = await request(app)
      .post('/api/v1/me/photo')
      .set('Cookie', studentACookie)
      .set('X-Requested-With', 'aau-clearance')
      .attach('file', png2, { filename: 'avatar2.png', contentType: 'image/png' });
    expect(up2.status).toBe(200);
    expect(up2.body.photoUrl).not.toBe(firstUrl);

    const oldAfterReplace = await request(app).get(firstUrl).set('Cookie', studentACookie);
    expect(oldAfterReplace.status).toBe(404);

    const newGet = await request(app).get(up2.body.photoUrl).set('Cookie', studentACookie);
    expect(newGet.status).toBe(200);

    // 5. Remove photo -> photoUrl becomes null, file returns 404
    const delRes = await request(app)
      .delete('/api/v1/me/photo')
      .set('Cookie', studentACookie)
      .set('X-Requested-With', 'aau-clearance');
    expect(delRes.status).toBe(200);
    expect(delRes.body.photoUrl).toBeNull();

    const afterDelete = await request(app).get(up2.body.photoUrl).set('Cookie', studentACookie);
    expect(afterDelete.status).toBe(404);

    // 6. System Admin storage summary endpoint returns real driver & usage
    const storageRes = await request(app)
      .get('/api/v1/admin/storage/summary')
      .set('Cookie', adminCookie);
    expect(storageRes.status).toBe(200);
    expect(storageRes.body.activeDriver).toBe('local');
    expect(typeof storageRes.body.totalBytes).toBe('number');
    expect(typeof storageRes.body.totalFiles).toBe('number');
  });
});
