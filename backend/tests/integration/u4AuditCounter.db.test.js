import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { getPool, closePool } from '../../src/db/pool.js';
import { withTransaction } from '../../src/db/tx.js';
import { writeAudit } from '../../src/services/auditService.js';
import { isDatabaseAvailable, ensureSeededTestDatabase } from '../helpers/dbTestHelper.js';

const dbReady = await isDatabaseAvailable();

describe.skipIf(!dbReady)('U4: Atomic audit_counter eliminates audit_ref MAX+1 collisions (DB)', () => {
  beforeAll(async () => {
    await ensureSeededTestDatabase();
  });

  afterAll(async () => {
    await closePool();
  });

  it('writes 50 parallel audit rows with 50 distinct AUD-YYYY-NNNNNN refs and zero duplicate-key errors', async () => {
    const pool = getPool();
    const count = 50;

    const refs = await Promise.all(
      Array.from({ length: count }, (_, i) =>
        writeAudit(
          {
            actorId: null,
            action: 'U4_CONCURRENCY_TEST',
            entityType: 'SYSTEM',
            entityId: i + 1,
            detail: { idx: i },
          },
          { db: pool }
        )
      )
    );

    expect(refs).toHaveLength(count);
    const uniqueRefs = new Set(refs);
    expect(uniqueRefs.size).toBe(count);
    for (const ref of refs) {
      expect(ref).toMatch(/^AUD-\d{4}-\d{6,}$/);
    }
  });

  it('writes 20 parallel audit rows inside concurrent transactions without deadlock or duplicate-key errors', async () => {
    const count = 20;
    const refs = await Promise.all(
      Array.from({ length: count }, (_, i) =>
        withTransaction(async (conn) =>
          writeAudit(
            {
              actorId: null,
              action: 'U4_TX_CONCURRENCY_TEST',
              entityType: 'SYSTEM',
              entityId: 1000 + i,
              detail: { txIdx: i },
            },
            { db: conn }
          )
        )
      )
    );

    expect(refs).toHaveLength(count);
    expect(new Set(refs).size).toBe(count);
  });

  it('re-running runtime migrations never lowers audit_counter below existing audit_log refs', async () => {
    const pool = getPool();
    const { runIdempotentMigrations } = await import('../../src/db/migrations.js');
    const year = new Date().getUTCFullYear();
    const [[before]] = await pool.query(
      'SELECT last_serial FROM audit_counter WHERE ref_year = ?',
      [year]
    );
    await runIdempotentMigrations(pool, { includeReferenceSchema: false });
    const [[after]] = await pool.query(
      'SELECT last_serial FROM audit_counter WHERE ref_year = ?',
      [year]
    );
    expect(Number(after.last_serial)).toBeGreaterThanOrEqual(Number(before.last_serial));

    const ref = await writeAudit(
      { actorId: null, action: 'U4_AFTER_RE_MIGRATION', entityType: 'SYSTEM' },
      { db: pool }
    );
    expect(ref).toMatch(new RegExp(`^AUD-${year}-\\d{6,}$`));
  });
});
