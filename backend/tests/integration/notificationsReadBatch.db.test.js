import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import request from 'supertest';
import { getPool } from '../../src/db/pool.js';
import { buildNotificationsRouter } from '../../src/modules/notifications/routes.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { ensureSeededTestDatabase, isDatabaseAvailable } from '../helpers/dbTestHelper.js';

const dbReady = await isDatabaseAvailable();

describe.skipIf(!dbReady)('Notification bell batch mark-read API (DB)', () => {
  const pool = getPool();
  const createdIds = [];
  let userAId;
  let userBId;

  function makeAppFor(userId) {
    const app = express();
    app.use(express.json());
    app.use(
      '/api/v1/notifications',
      buildNotificationsRouter({
        sessionMiddleware: (req, _res, next) => {
          req.auth = {
            userId,
            primaryRoleCode: ROLE_CODE.STUDENT,
            roleCodes: [ROLE_CODE.STUDENT],
          };
          next();
        },
      })
    );
    app.use(errorHandler);
    return app;
  }

  beforeAll(async () => {
    await ensureSeededTestDatabase();
    const [users] = await pool.query(
      "SELECT user_id FROM user_account WHERE status = 'ACTIVE' ORDER BY user_id ASC LIMIT 2"
    );
    userAId = Number(users[0].user_id);
    userBId = Number(users[1].user_id);

    // Ensure clean baseline for both test users' test rows
    for (const [uid, title] of [
      [userAId, 'Bell Test A1'],
      [userAId, 'Bell Test A2'],
      [userAId, 'Bell Test A3'],
      [userBId, 'Bell Test B1'],
    ]) {
      const [ins] = await pool.query(
        `INSERT INTO notification
           (user_id, type, title, body, link_path, channel, delivery_status, attempts, sent_at, read_at)
         VALUES (?, 'SYSTEM', ?, 'Test notification body', '/notifications', 'IN_APP', 'SENT', 1, NOW(3), NULL)`,
        [uid, title]
      );
      createdIds.push(Number(ins.insertId));
    }
  });

  afterAll(async () => {
    if (!dbReady || createdIds.length === 0) return;
    await pool.query('DELETE FROM notification WHERE notification_id IN (?)', [createdIds]);
  });

  it('marks only caller notifications via read-batch, ignores other users IDs, and is idempotent', async () => {
    const appA = makeAppFor(userAId);
    const appB = makeAppFor(userBId);
    const [idA1, idA2, idA3, idB1] = createdIds;

    const beforeA = await request(appA).get('/api/v1/notifications/unread-count');
    expect(beforeA.status).toBe(200);
    const initialA = beforeA.body.unreadCount;
    expect(initialA).toBeGreaterThanOrEqual(3);

    // User A submits 2 of their own IDs + User B's ID + spoofed userId in body
    const res1 = await request(appA)
      .post('/api/v1/notifications/read-batch')
      .send({ notificationIds: [idA1, idA2, idB1], userId: userBId });

    expect(res1.status).toBe(200);
    expect(res1.body.markedCount).toBe(2);
    expect(res1.body.unreadCount).toBe(initialA - 2);

    // User B's notification MUST remain unread
    const [[rowB]] = await pool.query(
      'SELECT read_at FROM notification WHERE notification_id = ?',
      [idB1]
    );
    expect(rowB.read_at).toBeNull();

    // Repeated call with same IDs is harmless & idempotent
    const resRepeat = await request(appA)
      .post('/api/v1/notifications/read-batch')
      .send({ notificationIds: [idA1, idA2] });
    expect(resRepeat.status).toBe(200);
    expect(resRepeat.body.markedCount).toBe(0);
    expect(resRepeat.body.unreadCount).toBe(initialA - 2);

    // Remaining third notification for User A is still unread until marked
    const [[rowA3]] = await pool.query(
      'SELECT read_at FROM notification WHERE notification_id = ?',
      [idA3]
    );
    expect(rowA3.read_at).toBeNull();

    // Mark single notification read
    const resOne = await request(appA).post(`/api/v1/notifications/${idA3}/read`);
    expect(resOne.status).toBe(200);
    expect(resOne.body.markedCount).toBe(1);
    expect(resOne.body.unreadCount).toBe(initialA - 3);

    // Invalid batch payload returns 422
    const resInvalid = await request(appA)
      .post('/api/v1/notifications/read-batch')
      .send({ notificationIds: [] });
    expect(resInvalid.status).toBe(422);

    // User B can still read their own unread count cleanly
    const resB = await request(appB).get('/api/v1/notifications/unread-count');
    expect(resB.status).toBe(200);
    expect(resB.body.unreadCount).toBeGreaterThanOrEqual(1);
  });
});
