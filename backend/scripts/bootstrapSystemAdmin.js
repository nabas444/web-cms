/**
 * One-time, audited production bootstrap for the first System Administrator.
 *
 * Safeguards:
 * - Supports --dry-run (prints planned changes without writing anything to MySQL).
 * - Refuses to run if ANY active ROLE_SYSTEM_ADMIN account already exists.
 * - Enforces exact @aau.edu.et email domain.
 * - Executes inside a single transaction and writes an immutable audit_log entry.
 * - Never prints database passwords, JWT secrets, or other credentials.
 *
 * Usage:
 *   node scripts/bootstrapSystemAdmin.js --email=you@aau.edu.et --name="Your Full Name" --dry-run
 *   node scripts/bootstrapSystemAdmin.js --email=you@aau.edu.et --name="Your Full Name"
 */
import { pathToFileURL } from 'node:url';
import { loadEnv } from '../src/config/env.js';
import { closePool, getPool } from '../src/db/pool.js';
import { withTransaction } from '../src/db/tx.js';
import { isExactAllowedEmailDomain } from '../src/services/googleVerifier.js';
import { writeAudit } from '../src/services/auditService.js';

export function parseBootstrapArgs(argv = process.argv.slice(2), envMap = process.env) {
  let email = envMap.BOOTSTRAP_ADMIN_EMAIL || '';
  let fullName = envMap.BOOTSTRAP_ADMIN_NAME || '';
  let dryRun = false;

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg.startsWith('--email=')) {
      email = arg.slice('--email='.length);
    } else if (arg.startsWith('--name=')) {
      fullName = arg.slice('--name='.length);
    }
  }

  return {
    email: String(email || '').trim().toLowerCase(),
    fullName: String(fullName || '').trim(),
    dryRun,
  };
}

/**
 * Pure, testable bootstrap workflow.
 */
export async function bootstrapFirstSystemAdmin(
  { email, fullName, dryRun = false, allowedDomain = 'aau.edu.et' },
  { db = getPool(), runInTx = withTransaction } = {}
) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const normalizedName = String(fullName || '').trim();

  if (!isExactAllowedEmailDomain(normalizedEmail, allowedDomain)) {
    throw new Error(`Email must be an exact @${allowedDomain} institutional address.`);
  }
  if (normalizedName.length < 2 || normalizedName.length > 160) {
    throw new Error('Full name must be between 2 and 160 characters.');
  }

  // 1. Refuse if ANY active System Administrator already exists
  const [existingAdmins] = await db.query(
    `SELECT u.user_id, u.university_email
       FROM user_account u
       JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
       JOIN role r ON r.role_id = ra.role_id AND r.role_code = 'ROLE_SYSTEM_ADMIN'
      WHERE u.status IN ('ACTIVE', 'INVITED')
      LIMIT 1`
  );
  if (existingAdmins.length > 0) {
    throw new Error(
      'Bootstrap refused: a System Administrator account already exists. Manage additional administrators from /admin/users.'
    );
  }

  // 2. Verify schema reference data is present
  const [[sysAdminRole]] = await db.query(
    "SELECT role_id, default_title FROM role WHERE role_code = 'ROLE_SYSTEM_ADMIN' LIMIT 1"
  );
  if (!sysAdminRole) {
    throw new Error(
      'ROLE_SYSTEM_ADMIN not found in role table. Apply docs/03_DATABASE_SCHEMA_PROD.sql before bootstrapping.'
    );
  }

  const [[existingUser]] = await db.query(
    'SELECT user_id, status FROM user_account WHERE university_email = ? LIMIT 1',
    [normalizedEmail]
  );

  if (dryRun) {
    return {
      dryRun: true,
      email: normalizedEmail,
      fullName: normalizedName,
      roleCode: 'ROLE_SYSTEM_ADMIN',
      scopeType: 'GLOBAL',
      action: existingUser ? 'ATTACH_ROLE_TO_EXISTING_USER' : 'CREATE_INVITED_USER_AND_ASSIGN_ROLE',
      existingUserId: existingUser ? Number(existingUser.user_id) : null,
    };
  }

  return runInTx(async (conn) => {
    // Re-check inside transaction with lock to prevent race conditions
    const [lockedAdmins] = await conn.query(
      `SELECT u.user_id
         FROM user_account u
         JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
         JOIN role r ON r.role_id = ra.role_id AND r.role_code = 'ROLE_SYSTEM_ADMIN'
        WHERE u.status IN ('ACTIVE', 'INVITED')
        LIMIT 1
        FOR UPDATE`
    );
    if (lockedAdmins.length > 0) {
      throw new Error('Bootstrap refused: a System Administrator account already exists.');
    }

    let userId;
    if (existingUser) {
      userId = Number(existingUser.user_id);
      await conn.query(
        `UPDATE user_account
            SET full_name = ?, status = IF(status = 'INACTIVE', 'INVITED', status)
          WHERE user_id = ?`,
        [normalizedName, userId]
      );
    } else {
      const [ins] = await conn.query(
        `INSERT INTO user_account (university_email, full_name, status, language)
         VALUES (?, ?, 'INVITED', 'en')`,
        [normalizedEmail, normalizedName]
      );
      userId = Number(ins.insertId);
    }

    await conn.query(
      `INSERT INTO role_assignment
         (user_id, role_id, scope_type, college_id, office_id, valid_from, status, created_by)
       VALUES (?, ?, 'GLOBAL', NULL, NULL, CURDATE(), 'ACTIVE', ?)`,
      [userId, Number(sysAdminRole.role_id), userId]
    );

    const auditRef = await writeAudit(
      {
        actorId: userId,
        actorRoleCode: 'ROLE_SYSTEM_ADMIN',
        actorTitle: sysAdminRole.default_title || 'System Administrator',
        action: 'SYSTEM_ADMIN_BOOTSTRAPPED',
        entityType: 'USER_ACCOUNT',
        entityId: userId,
        detail: {
          email: normalizedEmail,
          scopeType: 'GLOBAL',
          method: 'ONE_TIME_BOOTSTRAP_CLI',
        },
      },
      { db: conn }
    );

    return {
      dryRun: false,
      userId,
      email: normalizedEmail,
      fullName: normalizedName,
      roleCode: 'ROLE_SYSTEM_ADMIN',
      scopeType: 'GLOBAL',
      status: 'INVITED',
      auditRef,
    };
  });
}

async function main() {
  const env = loadEnv();
  const { email, fullName, dryRun } = parseBootstrapArgs();

  if (!email || !fullName) {
    console.error(
      'Usage: node scripts/bootstrapSystemAdmin.js --email=you@aau.edu.et --name="Your Full Name" [--dry-run]'
    );
    process.exit(1);
  }

  try {
    const result = await bootstrapFirstSystemAdmin({
      email,
      fullName,
      dryRun,
      allowedDomain: env.ALLOWED_EMAIL_DOMAIN,
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error(`Bootstrap failed: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}

const isDirectRun =
  process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isDirectRun) {
  main();
}
