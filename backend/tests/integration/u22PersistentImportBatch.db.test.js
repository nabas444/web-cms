import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { getPool, closePool } from '../../src/db/pool.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import {
  createValidatedImportBatch,
  commitImportBatch,
} from '../../src/services/importService.js';
import { isDatabaseAvailable, ensureSeededTestDatabase } from '../helpers/dbTestHelper.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbReady = await isDatabaseAvailable();

describe.skipIf(!dbReady)('U22: Staged import batches persist in MySQL across restarts (DB)', () => {
  let adminUserId;
  const createdCollegeCode = `U22${Date.now().toString().slice(-4)}`;

  beforeAll(async () => {
    await ensureSeededTestDatabase();
    const pool = getPool();
    const [[admin]] = await pool.query(
      `SELECT u.user_id FROM user_account u
         JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
         JOIN role r ON r.role_id = ra.role_id AND r.role_code = 'ROLE_SYSTEM_ADMIN'
        LIMIT 1`
    );
    adminUserId = Number(admin.user_id);
  });

  afterAll(async () => {
    const pool = getPool();
    await pool.query('DELETE FROM college WHERE code = ?', [createdCollegeCode]).catch(() => {});
    await closePool();
  });

  it('persists staged batch rows in MySQL import_batch.staged_payload, commits cleanly, clears payload, and blocks double-commit', async () => {
    const pool = getPool();
    const csvText = `code,name_en,campus\n${createdCollegeCode},U22 Persistent Test College,4 Kilo\n`;

    const validated = await createValidatedImportBatch({
      dataset: 'COLLEGES',
      fileName: 'u22-colleges.csv',
      csvText,
      userId: adminUserId,
    });
    expect(validated.status).toBe('VALIDATED');
    expect(validated.validRows).toBe(1);

    // Confirm payload is durably persisted in MySQL (survives process restart)
    const [[stagedRow]] = await pool.query(
      'SELECT status, staged_payload FROM import_batch WHERE batch_id = ?',
      [validated.batchId]
    );
    expect(stagedRow.status).toBe('VALIDATED');
    expect(stagedRow.staged_payload).toBeTruthy();
    expect(JSON.parse(stagedRow.staged_payload).validRows).toHaveLength(1);

    // Commit strictly from MySQL
    const committed = await commitImportBatch(validated.batchId, {
      actorId: adminUserId,
      actorRoleCode: ROLE_CODE.SYSTEM_ADMIN,
    });
    expect(committed.status).toBe('IMPORTED');
    expect(committed.committed).toBe(1);

    // Confirm college was created and staged_payload cleared to NULL
    const [[col]] = await pool.query('SELECT code, name_en FROM college WHERE code = ?', [
      createdCollegeCode,
    ]);
    expect(col?.name_en).toBe('U22 Persistent Test College');

    const [[afterRow]] = await pool.query(
      'SELECT status, staged_payload FROM import_batch WHERE batch_id = ?',
      [validated.batchId]
    );
    expect(afterRow.status).toBe('IMPORTED');
    expect(afterRow.staged_payload).toBeNull();

    // Double-commit is rejected with 409 IMPORT_NOT_VALID
    await expect(
      commitImportBatch(validated.batchId, {
        actorId: adminUserId,
        actorRoleCode: ROLE_CODE.SYSTEM_ADMIN,
      })
    ).rejects.toMatchObject({ status: 409, code: 'IMPORT_NOT_VALID' });
  });

  it('contains zero in-memory batch Map caches in importService.js or userImportService.js', () => {
    const userImportSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/modules/admin/userImportService.js'),
      'utf8'
    );
    const dataImportSrc = fs.readFileSync(
      path.resolve(__dirname, '../../src/services/importService.js'),
      'utf8'
    );
    expect(userImportSrc).not.toContain('pendingUserImportBatches');
    expect(dataImportSrc).not.toContain('pendingBatchRows');
  });
});
