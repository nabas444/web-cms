import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRevokeAllUserSessions = vi.hoisted(() => vi.fn());
const mockWriteAudit = vi.hoisted(() => vi.fn());
const mockWithTransaction = vi.hoisted(() => vi.fn());

vi.mock('../../src/services/userSessionService.js', () => ({
  revokeAllUserSessions: (...args) => mockRevokeAllUserSessions(...args),
}));

vi.mock('../../src/services/auditService.js', async () => {
  const actual = await vi.importActual('../../src/services/auditService.js');
  return {
    ...actual,
    writeAudit: (...args) => mockWriteAudit(...args),
  };
});

vi.mock('../../src/db/tx.js', async () => {
  const actual = await vi.importActual('../../src/db/tx.js');
  return {
    ...actual,
    withTransaction: (fn) => mockWithTransaction(fn),
  };
});

import { deactivateUser } from '../../src/modules/admin/service.js';
import { ROLE_CODE } from '../../src/config/constants.js';

describe('N6: deactivateUser verifies user existence and revokes active user_session rows', () => {
  const adminAuth = { userId: 1, primaryRoleCode: ROLE_CODE.SYSTEM_ADMIN };

  beforeEach(() => {
    vi.clearAllMocks();
    mockRevokeAllUserSessions.mockResolvedValue({ revokedCount: 2 });
  });

  it('throws 404 NOT_FOUND without writing an audit entry when target user does not exist', async () => {
    const conn = {
      query: vi.fn(async (sql) => {
        if (/SELECT.*FROM user_account WHERE user_id = \?/i.test(sql)) {
          return [[]];
        }
        return [[]];
      }),
    };
    mockWithTransaction.mockImplementation((fn) => fn(conn));

    await expect(deactivateUser(adminAuth, 999999)).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    expect(mockWriteAudit).not.toHaveBeenCalled();
    expect(mockRevokeAllUserSessions).not.toHaveBeenCalled();
  });

  it('revokes all active sessions inside the deactivation transaction for an existing user', async () => {
    const conn = {
      query: vi.fn(async (sql) => {
        if (/SELECT.*FROM user_account WHERE user_id = \?/i.test(sql)) {
          return [[{ user_id: 42, status: 'ACTIVE' }]];
        }
        if (/ROLE_SYSTEM_ADMIN/i.test(sql)) {
          return [[{ user_id: 1 }]];
        }
        return [{ affectedRows: 1 }];
      }),
    };
    mockWithTransaction.mockImplementation((fn) => fn(conn));

    const res = await deactivateUser(adminAuth, 42);
    expect(res).toEqual({ userId: 42, status: 'INACTIVE' });
    expect(mockRevokeAllUserSessions).toHaveBeenCalledTimes(1);
    expect(mockRevokeAllUserSessions).toHaveBeenCalledWith(
      42,
      expect.stringMatching(/deactivated/i),
      expect.objectContaining({ db: conn })
    );
    expect(mockWriteAudit).toHaveBeenCalledTimes(1);
  });
});
