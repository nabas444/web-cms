import { getPool } from '../db/pool.js';
import { logger } from '../config/logger.js';

const FAILED_SIGNIN_WINDOW_MS = 60_000;
const SESSION_EXPIRED_WINDOW_MS = 5 * 60_000;
const failedSignInTracker = new Map();
const sessionExpiredTracker = new Map();

/**
 * Privacy-preserving IP masker:
 * - IPv4 (including ::ffff: mapped): zeroes last octet (e.g. 196.188.12.45 -> 196.188.12.0)
 * - IPv6: truncates to /64 prefix (e.g. 2001:db8:abcd:1234::/64)
 * - Empty or invalid: returns null
 */
export function maskIpAddress(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') return null;
  let ip = rawIp.trim();
  if (!ip) return null;
  if (ip.includes(',')) {
    ip = ip.split(',')[0].trim();
  }
  if (ip.toLowerCase().startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);

  // IPv4 check
  const v4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const octets = [Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4])];
    if (octets.every((n) => n >= 0 && n <= 255)) {
      return `${octets[0]}.${octets[1]}.${octets[2]}.0`;
    }
    return null;
  }

  // IPv6 check -> normalize and zero lower 64 bits (/64)
  if (ip.includes(':')) {
    if (ip === '::1') return '0:0:0:0::/64';
    const halves = ip.split('::');
    if (halves.length > 2) return null;
    const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
    const right = halves[1] ? halves[1].split(':').filter(Boolean) : [];
    const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
    if (missing < 0 || left.length + right.length + missing !== 8) return null;
    const full = [...left, ...Array(missing).fill('0'), ...right];
    if (!full.every((h) => /^[0-9a-fA-F]{1,4}$/.test(h))) return null;
    const prefix = full.slice(0, 4).map((h) => h.toLowerCase().replace(/^0+/, '') || '0');
    return `${prefix.join(':')}::/64`;
  }

  return null;
}

/**
 * Parses a User-Agent string into a compact "Browser on OS" label.
 * Never returns or stores the raw User-Agent string.
 */
export function parseBrowserOs(userAgent) {
  if (!userAgent || typeof userAgent !== 'string') return 'Web browser';
  const ua = userAgent;

  let browser = 'Web browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\/|CriOS\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\/|FxiOS\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\/|Chromium/i.test(ua)) browser = 'Safari';

  let os = '';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return os ? `${browser} on ${os}` : browser;
}

/**
 * Extracts only the email domain (e.g. "gmail.com") for privacy-safe failed sign-in auditing.
 */
export function extractEmailDomain(email) {
  const s = String(email || '').trim().toLowerCase();
  const at = s.lastIndexOf('@');
  if (at === -1 || at === s.length - 1) return null;
  return s.slice(at + 1).slice(0, 120) || null;
}

/**
 * Generates an append-only audit_log row with reference AUD-YYYY-NNNNNN (FR-108, FR-120, BR-067).
 * Never imports Express.
 */
export async function writeAudit(
  {
    actorId = null,
    actorRoleCode = null,
    actorTitle = null,
    collegeId = null,
    action,
    entityType,
    entityId = null,
    requestId = null,
    detail = null,
  },
  { db = getPool() } = {}
) {
  const year = new Date().getUTCFullYear();
  // Atomic per-year sequence via audit_counter on the caller's db/conn (never checks out a
  // second connection from the pool inside a transaction, avoiding pool-starvation deadlocks).
  const [counterRes] = await db.query(
    `INSERT INTO audit_counter (ref_year, last_serial)
     VALUES (?, LAST_INSERT_ID(1))
     ON DUPLICATE KEY UPDATE last_serial = LAST_INSERT_ID(last_serial + 1)`,
    [year]
  );
  const nextSeq = Number(counterRes?.insertId ?? 0);
  if (!Number.isInteger(nextSeq) || nextSeq <= 0) {
    throw new Error('Failed to allocate next audit_ref sequence number');
  }
  const auditRef = `AUD-${year}-${String(nextSeq).padStart(6, '0')}`;

  await db.query(
    `INSERT INTO audit_log
       (audit_ref, actor_id, actor_role_code, actor_title, college_id, action, entity_type, entity_id, request_id, detail)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      auditRef,
      actorId,
      actorRoleCode,
      actorTitle,
      collegeId,
      action,
      entityType,
      entityId,
      requestId,
      detail ? JSON.stringify(detail) : null,
    ]
  );

  return auditRef;
}

/**
 * Non-blocking audit writer: failures are logged separately and NEVER throw or block sign-in/user flows.
 */
export async function safeWriteAudit(payload, opts = {}) {
  try {
    return await writeAudit(payload, opts);
  } catch (err) {
    logger.warn('Non-blocking audit write failed', {
      action: payload?.action || 'UNKNOWN',
      entityType: payload?.entityType || 'UNKNOWN',
      code: err?.code || null,
      message: err?.message || 'Audit write error',
    });
    return null;
  }
}

/**
 * Records a failed sign-in attempt with source-based collapsing (rate-limiting repeated identical
 * failures within 60s) and strict privacy minimization:
 * - Masked IP + parsed Browser/OS only (never raw User-Agent)
 * - For non-users (actorId === null): attempted email DOMAIN only, NEVER full email
 */
export async function recordFailedSignInAudit(
  {
    actorId = null,
    actorRoleCode = null,
    collegeId = null,
    email = null,
    emailDomain = null,
    reasonCode = 'UNAUTHENTICATED',
    ipAddress = null,
    userAgent = null,
  },
  opts = {}
) {
  const maskedIp = maskIpAddress(ipAddress);
  const browserSummary = parseBrowserOs(userAgent);
  const domain = actorId ? null : (emailDomain || extractEmailDomain(email));

  const key = `${maskedIp || 'no-ip'}|${reasonCode}|${actorId ? `u:${actorId}` : `d:${domain || 'unknown'}`}`;
  const now = Date.now();
  const prev = failedSignInTracker.get(key);

  if (prev && now - prev.lastWrittenAt < FAILED_SIGNIN_WINDOW_MS) {
    prev.suppressedCount += 1;
    return { written: false, collapsed: true, suppressedCount: prev.suppressedCount };
  }

  const collapsedPrevious = prev?.suppressedCount || 0;
  failedSignInTracker.set(key, { lastWrittenAt: now, suppressedCount: 0 });
  if (failedSignInTracker.size > 2000) {
    for (const [k, v] of failedSignInTracker) {
      if (now - v.lastWrittenAt > FAILED_SIGNIN_WINDOW_MS * 2) failedSignInTracker.delete(k);
    }
  }

  const detail = {
    outcome: 'FAILED',
    reasonCode,
    browserSummary,
    ...(maskedIp ? { maskedIp } : {}),
    ...(!actorId && domain ? { emailDomain: domain } : {}),
    ...(collapsedPrevious > 0 ? { collapsedAttempts: collapsedPrevious } : {}),
  };

  const auditRef = await safeWriteAudit(
    {
      actorId,
      actorRoleCode,
      collegeId,
      action: 'AUTH_SIGN_IN_FAILED',
      entityType: 'AUTH_SESSION',
      entityId: actorId,
      detail,
    },
    opts
  );

  return { written: Boolean(auditRef), collapsed: false, auditRef };
}

/**
 * Records a session expiry event at most once per 5 minutes per user (non-blocking).
 */
export async function recordSessionExpiredAudit({ userId, roleCode = null, ipAddress = null, userAgent = null }, opts = {}) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) return null;
  const now = Date.now();
  const last = sessionExpiredTracker.get(uid);
  if (last && now - last < SESSION_EXPIRED_WINDOW_MS) {
    return null;
  }
  sessionExpiredTracker.set(uid, now);
  return safeWriteAudit(
    {
      actorId: uid,
      actorRoleCode: roleCode,
      action: 'AUTH_SESSION_EXPIRED',
      entityType: 'AUTH_SESSION',
      entityId: uid,
      detail: {
        outcome: 'FAILED',
        reasonCode: 'SESSION_EXPIRED',
        browserSummary: parseBrowserOs(userAgent),
        ...(maskIpAddress(ipAddress) ? { maskedIp: maskIpAddress(ipAddress) } : {}),
      },
    },
    opts
  );
}

export function resetAuditRateLimiters() {
  failedSignInTracker.clear();
  sessionExpiredTracker.clear();
}
