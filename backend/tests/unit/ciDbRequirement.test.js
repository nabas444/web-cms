import { describe, expect, it } from 'vitest';
import {
  assertSafeTestDatabase,
  isDatabaseAvailable,
  isDbTestsRequired,
} from '../helpers/dbTestHelper.js';

describe('U23: CI database requirement and test-database safety guards', () => {
  it('treats REQUIRE_DB_TESTS=true or CI=true as requiring DB tests', () => {
    expect(isDbTestsRequired({ REQUIRE_DB_TESTS: 'true' })).toBe(true);
    expect(isDbTestsRequired({ CI: 'true' })).toBe(true);
    expect(isDbTestsRequired({ REQUIRE_DB_TESTS: 'false', CI: 'false' })).toBe(false);
  });

  it('fails loudly instead of silently skipping when REQUIRE_DB_TESTS=true and MySQL is unreachable', async () => {
    await expect(
      isDatabaseAvailable({
        DB_HOST: '127.0.0.1',
        DB_PORT: 1,
        DB_USER: 'root',
        DB_PASSWORD: 'wrong',
        DB_NAME: 'aau_clearance_test',
        DB_NAME_TEST: 'aau_clearance_test',
        REQUIRE_DB_TESTS: 'true',
      })
    ).rejects.toThrow(/Database tests are required/);
  });

  it('returns false gracefully when REQUIRE_DB_TESTS is unset and MySQL is unreachable', async () => {
    const ok = await isDatabaseAvailable({
      DB_HOST: '127.0.0.1',
      DB_PORT: 1,
      DB_USER: 'root',
      DB_PASSWORD: 'wrong',
      DB_NAME: 'aau_clearance_test',
      DB_NAME_TEST: 'aau_clearance_test',
      REQUIRE_DB_TESTS: 'false',
      CI: 'false',
    });
    expect(ok).toBe(false);
  });

  it('refuses resetting a non-local database host or a non-test database name', () => {
    expect(() =>
      assertSafeTestDatabase({ DB_HOST: 'mysql.railway.internal', DB_NAME_TEST: 'aau_clearance_test' })
    ).toThrow(/non-local database host/);
    expect(() =>
      assertSafeTestDatabase({ DB_HOST: '127.0.0.1', DB_NAME_TEST: 'aau_clearance' })
    ).toThrow(/does not include "test"/);
    expect(() =>
      assertSafeTestDatabase({ DB_HOST: '127.0.0.1', DB_NAME_TEST: 'aau_clearance_test' })
    ).not.toThrow();
  });
});
