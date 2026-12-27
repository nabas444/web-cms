import { describe, it, expect, beforeAll } from 'vitest';
import { getPool } from '../../src/db/pool.js';
import { ensureCoreFormWorkflowCatalog } from '../../src/db/coreFormCatalogMigration.js';
import { getFormDefinitionForStudent } from '../../src/modules/forms/service.js';
import { ensureSeededTestDatabase, isDatabaseAvailable } from '../helpers/dbTestHelper.js';

const dbReady = await isDatabaseAvailable();

describe.skipIf(!dbReady)('Core AAU clearance form catalog migration (DB)', () => {
  const pool = getPool();

  beforeAll(async () => {
    await ensureSeededTestDatabase();
  });

  it('idempotently ensures all 4 official form types, workflows, fields, and payment types exist', async () => {
    const first = await ensureCoreFormWorkflowCatalog(pool);
    const second = await ensureCoreFormWorkflowCatalog(pool);
    expect(first.formCount).toBe(4);
    expect(second.formCount).toBe(4);

    const [forms] = await pool.query(
      "SELECT type_code FROM form_type WHERE status = 'ACTIVE' ORDER BY type_code"
    );
    expect(forms.map((f) => f.type_code)).toEqual([
      'EVENING',
      'GRADUATE',
      'LOST_ID',
      'UNDERGRADUATE',
    ]);

    const [[stu]] = await pool.query(
      "SELECT sp.user_id FROM student_profile sp JOIN user_account u ON u.user_id = sp.user_id WHERE u.status = 'ACTIVE' LIMIT 1"
    );
    if (stu) {
      const ug = await getFormDefinitionForStudent(Number(stu.user_id), 'UNDERGRADUATE');
      expect(ug.form.typeCode).toBe('UNDERGRADUATE');
      expect(ug.route.length).toBeGreaterThanOrEqual(4);
      expect(ug.fields.length).toBeGreaterThanOrEqual(6);

      const li = await getFormDefinitionForStudent(Number(stu.user_id), 'LOST_ID');
      expect(li.form.typeCode).toBe('LOST_ID');
      expect(li.payments.length).toBe(2);
    }
  });
});
