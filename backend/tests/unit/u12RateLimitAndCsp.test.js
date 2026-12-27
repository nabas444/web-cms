import express from 'express';
import request from 'supertest';
import { describe, it, expect } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { createRateLimiter } from '../../src/middleware/rateLimit.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';

describe('U12 — Hardened CSP (no unsafe-inline scripts) and DB-backed persistent rate limiter', () => {
  it('omits unsafe-inline from Content-Security-Policy script-src while preserving Google Identity Services', async () => {
    const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'false' });
    const app = createApp(env);

    const res = await request(app).get('/api/v1/health');
    const csp = res.headers['content-security-policy'] || '';
    const scriptDirective =
      csp
        .split(';')
        .map((d) => d.trim())
        .find((d) => d.startsWith('script-src')) || '';

    expect(scriptDirective).toContain("'self'");
    expect(scriptDirective).toContain('https://accounts.google.com/gsi/client');
    expect(scriptDirective).not.toContain("'unsafe-inline'");
  });

  it('persists rate-limit counters across separate limiter instances (restarts) when DB-backed', async () => {
    // Shared in-memory mock emulating MySQL rate_limit_bucket across two server restarts
    const store = new Map();
    const sharedDb = {
      async query(sql, params = []) {
        if (sql.includes('INSERT INTO rate_limit_bucket')) {
          const key = `${params[0]}::${params[1]}`;
          const next = (store.get(key) || 0) + 1;
          store.set(key, next);
          return [{ insertId: next, affectedRows: 1 }];
        }
        return [{ affectedRows: 0 }];
      },
    };

    const makeApp = () => {
      const app = express();
      app.get(
        '/limited',
        createRateLimiter({
          windowMs: 60_000,
          max: 2,
          namespace: 'u12-test',
          persist: true,
          db: sharedDb,
        }),
        (_req, res) => res.json({ ok: true })
      );
      app.use(errorHandler);
      return app;
    };

    // Instance 1 consumes 2 hits
    const app1 = makeApp();
    expect((await request(app1).get('/limited')).status).toBe(200);
    expect((await request(app1).get('/limited')).status).toBe(200);

    // Instance 2 (fresh process/restart, empty memory) MUST STILL block hit #3 with 429
    const app2 = makeApp();
    const blocked = await request(app2).get('/limited');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });
});
