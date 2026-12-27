import { describe, it, expect, vi } from 'vitest';
import {
  validatePlatformSettingsPayload,
  updatePlatformSettings,
} from '../../src/modules/admin/service.js';

describe('U18 — Platform reminderAfterDays and overdueAfterDays cannot conflict on partial updates', () => {
  it('rejects partial reminderAfterDays >= current stored overdueAfterDays', async () => {
    const mockDb = {
      query: vi.fn(async (sql, params = []) => {
        if (sql.includes('FROM system_configuration')) {
          if (params[0] === 'reminder.after_days') {
            return [[{ scope_type: 'PLATFORM', value_json: JSON.stringify({ value: 2 }) }]];
          }
          if (params[0] === 'reminder.overdue_after_days') {
            return [[{ scope_type: 'PLATFORM', value_json: JSON.stringify({ value: 3 }) }]];
          }
          return [[]];
        }
        return [{ affectedRows: 1 }];
      }),
    };

    const auth = { userId: 1, primaryRoleCode: 'ROLE_SYSTEM_ADMIN' };

    // Updating ONLY reminderAfterDays to 5 while stored overdueAfterDays is 3 MUST fail with 422
    await expect(
      updatePlatformSettings(auth, { reminderAfterDays: 5 }, { db: mockDb, runTx: (fn) => fn(mockDb) })
    ).rejects.toMatchObject({ status: 422 });

    // Updating ONLY overdueAfterDays to 2 while stored reminderAfterDays is 2 MUST fail with 422
    await expect(
      updatePlatformSettings(auth, { overdueAfterDays: 2 }, { db: mockDb, runTx: (fn) => fn(mockDb) })
    ).rejects.toMatchObject({ status: 422 });

    // Pure validator also enforces merged current values
    expect(() =>
      validatePlatformSettingsPayload({ reminderAfterDays: 4 }, { reminderAfterDays: 2, overdueAfterDays: 3 })
    ).toThrow(/Overdue threshold must be greater/i);
  });
});
