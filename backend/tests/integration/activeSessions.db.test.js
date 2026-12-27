import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { getPool } from '../../src/db/pool.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { loadEnv } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { signSessionToken } from '../../src/services/sessionService.js';
import { relativeDate } from '../../src/utils/dates.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';
import { runSeed } from '../../src/seed/run.js';

const dbReady = await isDatabaseAvailable();

describe.skipIf(!dbReady)('Fix 10: Active Sessions & Device Management (live MySQL)', () => {
  let app;
  let env;
  let natnaelId;
  let robelId;

  beforeAll(async () => {
    await resetTestDatabase();
    const db = getPool();
    await runIdempotentMigrations(db);
    // Idempotency check
    await runIdempotentMigrations(db);
    await runSeed();

    const [[cncs]] = await db.query("SELECT college_id FROM college WHERE code = 'CNCS' LIMIT 1");
    const [roles] = await db.query('SELECT role_id, role_code FROM role');
    const roleId = new Map(roles.map((r) => [r.role_code, Number(r.role_id)]));

    const upsert = async (email, fullName) => {
      await db.query(
        `INSERT INTO user_account (university_email, full_name, status, language)
         VALUES (?, ?, 'ACTIVE', 'en')
         ON DUPLICATE KEY UPDATE full_name = VALUES(full_name), status = 'ACTIVE'`,
        [email, fullName]
      );
      const [[u]] = await db.query(
        'SELECT user_id FROM user_account WHERE university_email = ? LIMIT 1',
        [email]
      );
      return Number(u.user_id);
    };

    natnaelId = await upsert('natnael.ugr-8142-16@aau.edu.et', 'Natnael Abebe');
    robelId = await upsert('robel.ugr-4552-16@aau.edu.et', 'Robel CNCS Admin');

    await db.query(
      "UPDATE role_assignment SET status = 'INACTIVE' WHERE user_id IN (?, ?) OR (college_id = ? AND role_id = ?)",
      [natnaelId, robelId, Number(cncs.college_id), roleId.get('ROLE_COLLEGE_ADMIN')]
    );
    await db.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, valid_from, status)
       VALUES (?, ?, 'GLOBAL', ?, 'ACTIVE')`,
      [natnaelId, roleId.get('ROLE_SYSTEM_ADMIN'), relativeDate(0)]
    );
    await db.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, valid_from, status)
       VALUES (?, ?, 'COLLEGE', ?, ?, 'ACTIVE')`,
      [robelId, roleId.get('ROLE_COLLEGE_ADMIN'), Number(cncs.college_id), relativeDate(0)]
    );

    env = loadEnv({
      NODE_ENV: 'test',
      DEV_LOGIN_ENABLED: 'true',
      EMAIL_MODE: 'console',
    });
    app = createApp(env);
  }, 30_000);

  it('lists multiple devices with full IP, ends one remotely so it loses access immediately, and blocks cross-user revoke (404)', async () => {
    // Device A: Chrome on Windows
    const loginA = await request(app)
      .post('/api/v1/auth/dev-login')
      .set('X-Requested-With', 'aau-clearance')
      .set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36')
      .send({ email: 'natnael.ugr-8142-16@aau.edu.et' });
    expect(loginA.status).toBe(200);
    let cookieA = loginA.headers['set-cookie'];

    // Wait 1.1s so Device B gets a distinct JWT iat/token
    await new Promise((r) => setTimeout(r, 1100));

    // Device B: Safari on iPhone Mobile
    const loginB = await request(app)
      .post('/api/v1/auth/dev-login')
      .set('X-Requested-With', 'aau-clearance')
      .set('User-Agent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1')
      .send({ email: 'natnael.ugr-8142-16@aau.edu.et' });
    expect(loginB.status).toBe(200);
    const cookieB = loginB.headers['set-cookie'];

    // List sessions from Device A
    const listRes = await request(app).get('/api/v1/me/sessions').set('Cookie', cookieA);
    expect(listRes.status).toBe(200);
    if (listRes.headers['set-cookie']) cookieA = listRes.headers['set-cookie'];

    const items = listRes.body.items;
    expect(items.length).toBeGreaterThanOrEqual(2);
    const current = items.find((s) => s.isCurrent);
    const mobile = items.find((s) => !s.isCurrent && s.deviceType === 'Mobile');
    expect(current).toBeTruthy();
    expect(current.browser).toBe('Chrome');
    expect(current.os).toBe('Windows');
    expect(current.ipAddress).toBeTruthy();
    expect(current.location).toBeNull();
    expect(mobile).toBeTruthy();
    expect(mobile.browser).toBe('Safari');
    expect(mobile.os).toBe('iOS');

    // Cross-user isolation: Robel cannot revoke Natnael's session (404)
    const robelLogin = await request(app)
      .post('/api/v1/auth/dev-login')
      .set('X-Requested-With', 'aau-clearance')
      .send({ email: 'robel.ugr-4552-16@aau.edu.et' });
    expect(robelLogin.status).toBe(200);
    const crossRevoke = await request(app)
      .delete(`/api/v1/me/sessions/${mobile.sessionId}`)
      .set('Cookie', robelLogin.headers['set-cookie'])
      .set('X-Requested-With', 'aau-clearance');
    expect(crossRevoke.status).toBe(404);

    // Device A ends Device B
    const revokeRes = await request(app)
      .delete(`/api/v1/me/sessions/${mobile.sessionId}`)
      .set('Cookie', cookieA)
      .set('X-Requested-With', 'aau-clearance');
    expect(revokeRes.status).toBe(200);
    if (revokeRes.headers['set-cookie']) cookieA = revokeRes.headers['set-cookie'];

    // Device B loses access immediately with 401 SESSION_REVOKED
    const deviceBNext = await request(app).get('/api/v1/auth/me').set('Cookie', cookieB);
    expect(deviceBNext.status).toBe(401);
    expect(deviceBNext.body.error.code).toBe('SESSION_REVOKED');
    expect(deviceBNext.body.error.message).toMatch(/signed out/i);

    // Device A remains active
    const deviceANext = await request(app).get('/api/v1/auth/me').set('Cookie', cookieA);
    expect(deviceANext.status).toBe(200);
  });

  it('handles concurrent Promise.all requests with the same cookie without wrongly rejecting any request', async () => {
    const login = await request(app)
      .post('/api/v1/auth/dev-login')
      .set('X-Requested-With', 'aau-clearance')
      .set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0) Firefox/132.0')
      .send({ email: 'natnael.ugr-8142-16@aau.edu.et' });
    expect(login.status).toBe(200);
    const sharedCookie = login.headers['set-cookie'];

    // Wait 1.1s so the sliding JWT produces a brand-new token hash on the burst
    await new Promise((r) => setTimeout(r, 1100));

    const results = await Promise.all([
      request(app).get('/api/v1/auth/me').set('Cookie', sharedCookie),
      request(app).get('/api/v1/me/sessions').set('Cookie', sharedCookie),
      request(app).get('/api/v1/auth/me').set('Cookie', sharedCookie),
      request(app).get('/api/v1/me/profile').set('Cookie', sharedCookie),
      request(app).get('/api/v1/auth/me').set('Cookie', sharedCookie),
    ]);

    for (const r of results) {
      expect(r.status).toBe(200);
    }
  });

  it('rejects a JWT whose user_session row is missing or deleted with 401 SESSION_REVOKED without recreating it (U15)', async () => {
    const pool = getPool();

    // Case 1: Unregistered JWT (no user_session row exists) -> 401 SESSION_REVOKED
    const { token } = signSessionToken(
      { userId: robelId, roleCode: 'ROLE_COLLEGE_ADMIN' },
      { env, inactivityMinutes: 30 }
    );
    const unregisteredCookie = `${env.SESSION_COOKIE_NAME}=${token}`;
    const [[beforeCount]] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM user_session WHERE user_id = ?',
      [robelId]
    );

    const unregRes = await request(app)
      .get('/api/v1/me/sessions')
      .set('Cookie', unregisteredCookie);
    expect(unregRes.status).toBe(401);
    expect(unregRes.body.error.code).toBe('SESSION_REVOKED');

    const [[afterCount]] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM user_session WHERE user_id = ?',
      [robelId]
    );
    expect(Number(afterCount.cnt)).toBe(Number(beforeCount.cnt));

    // Case 2: Valid logged-in session whose DB row is deleted -> immediately rejected with 401
    const login = await request(app)
      .post('/api/v1/auth/dev-login')
      .set('X-Requested-With', 'aau-clearance')
      .send({ email: 'robel.ugr-4552-16@aau.edu.et' });
    expect(login.status).toBe(200);
    const cookie = login.headers['set-cookie'];

    const listBefore = await request(app).get('/api/v1/me/sessions').set('Cookie', cookie);
    expect(listBefore.status).toBe(200);
    const current = listBefore.body.items.find((s) => s.isCurrent);
    expect(current).toBeTruthy();

    // Delete the session row directly from MySQL
    await pool.query('DELETE FROM user_session WHERE session_id = ?', [current.sessionId]);

    const afterDelete = await request(app).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(afterDelete.status).toBe(401);
    expect(afterDelete.body.error.code).toBe('SESSION_REVOKED');

    // Confirm row was NOT recreated
    const [recreated] = await pool.query(
      'SELECT session_id FROM user_session WHERE session_id = ?',
      [current.sessionId]
    );
    expect(recreated).toHaveLength(0);
  });

  it('revokes all other sessions cleanly via POST /api/v1/me/sessions/revoke-others', async () => {
    const login1 = await request(app)
      .post('/api/v1/auth/dev-login')
      .set('X-Requested-With', 'aau-clearance')
      .send({ email: 'robel.ugr-4552-16@aau.edu.et' });
    await new Promise((r) => setTimeout(r, 1100));
    const login2 = await request(app)
      .post('/api/v1/auth/dev-login')
      .set('X-Requested-With', 'aau-clearance')
      .send({ email: 'robel.ugr-4552-16@aau.edu.et' });

    const revokeOthers = await request(app)
      .post('/api/v1/me/sessions/revoke-others')
      .set('Cookie', login2.headers['set-cookie'])
      .set('X-Requested-With', 'aau-clearance');
    expect(revokeOthers.status).toBe(200);
    expect(revokeOthers.body.revokedCount).toBeGreaterThanOrEqual(1);

    // Older session is immediately revoked
    const oldCheck = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', login1.headers['set-cookie']);
    expect(oldCheck.status).toBe(401);
    expect(oldCheck.body.error.code).toBe('SESSION_REVOKED');
  });
});
