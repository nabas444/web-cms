import { describe, expect, it, vi } from 'vitest';
import { runStartupMigrationsWithLock } from '../../src/db/migrations.js';
import { startServer } from '../../src/server.js';

describe('U16: Startup migrations awaited under MySQL advisory lock before listen', () => {
  it('acquires GET_LOCK, awaits migrations, and releases RELEASE_LOCK even on failure', async () => {
    const calls = [];
    const mockConn = {
      query: vi.fn(async (sql, params) => {
        calls.push({ sql, params });
        if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
        return [[{}]];
      }),
      release: vi.fn(),
    };
    const mockDb = {
      getConnection: vi.fn(async () => mockConn),
      query: vi.fn(async () => [[{ cnt: 1 }]]),
    };

    await expect(
      runStartupMigrationsWithLock({
        db: mockDb,
        migrateFn: async () => {
          throw new Error('Synthetic DDL migration failure');
        },
        lockName: 'aau_migrations',
        timeoutSeconds: 60,
      })
    ).rejects.toThrow(/Synthetic DDL migration failure/);

    expect(calls[0].sql).toContain('GET_LOCK');
    expect(calls[0].params).toEqual(['aau_migrations', 60]);
    expect(calls[1].sql).toContain('RELEASE_LOCK');
    expect(mockConn.release).toHaveBeenCalledTimes(1);
  });

  it('aborts startup with an error when GET_LOCK cannot be acquired', async () => {
    const mockConn = {
      query: vi.fn(async () => [[{ acquired: 0 }]]),
      release: vi.fn(),
    };
    const mockDb = { getConnection: vi.fn(async () => mockConn) };
    const migrateFn = vi.fn();

    await expect(
      runStartupMigrationsWithLock({ db: mockDb, migrateFn, timeoutSeconds: 1 })
    ).rejects.toThrow(/Failed to acquire MySQL migration advisory lock/);
    expect(migrateFn).not.toHaveBeenCalled();
    expect(mockConn.release).toHaveBeenCalledTimes(1);
  });

  it('does not call app.listen when startup migrations fail', async () => {
    const listenSpy = vi.fn();
    const createAppFn = vi.fn(() => ({ listen: listenSpy }));
    const startSchedulerFn = vi.fn();

    await expect(
      startServer({
        envOverride: { PORT: 0, NODE_ENV: 'test', serveFrontend: false, devLoginEnabled: false, PERMISSIONS_ENFORCEMENT: 'database', schedulerEnabled: false },
        runMigrationsFn: async () => {
          throw new Error('Migration crashed');
        },
        createAppFn,
        startSchedulerFn,
      })
    ).rejects.toThrow(/Migration crashed/);

    expect(createAppFn).not.toHaveBeenCalled();
    expect(listenSpy).not.toHaveBeenCalled();
    expect(startSchedulerFn).not.toHaveBeenCalled();
  });

  it('awaits migrations strictly before listening', async () => {
    const order = [];
    const fakeServer = { once: vi.fn(), close: vi.fn() };
    const createAppFn = vi.fn(() => ({
      listen: vi.fn((_port, _host, cb) => {
        order.push('listen');
        cb();
        return fakeServer;
      }),
    }));

    await startServer({
      envOverride: { PORT: 0, NODE_ENV: 'test', serveFrontend: false, devLoginEnabled: false, PERMISSIONS_ENFORCEMENT: 'database', schedulerEnabled: false },
      runMigrationsFn: async () => {
        await new Promise((r) => setTimeout(r, 20));
        order.push('migrations-done');
        return { seededReferenceData: false };
      },
      createAppFn,
      startSchedulerFn: vi.fn(() => null),
    });

    expect(order).toEqual(['migrations-done', 'listen']);
  });
});
