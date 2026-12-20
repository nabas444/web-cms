import crypto from 'node:crypto';
import { getPool } from '../db/pool.js';
import { toMysqlDatetime } from '../utils/dates.js';
import { Errors, ERROR_CODES } from '../utils/errors.js';

const CONCURRENT_GRACE_SECONDS = 15;

export function hashSessionToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

export function normalizeClientIp(ip) {
  if (!ip) return null;
  let cleaned = String(ip).trim();
  if (!cleaned) return null;
  if (cleaned.includes(',')) cleaned = cleaned.split(',')[0].trim();
  if (cleaned.startsWith('::ffff:')) cleaned = cleaned.slice(7);
  return cleaned.slice(0, 64) || null;
}

export function extractLocationHint(req) {
  if (!req || typeof req.get !== 'function') return null;
  const city = req.get('cf-ipcity') || req.get('x-vercel-ip-city') || req.get('x-geo-city') || '';
  const country =
    req.get('cf-ipcountry') || req.get('x-vercel-ip-country') || req.get('x-geo-country') || '';
  const parts = [city.trim(), country.trim()].filter((p) => p && p !== 'XX' && p !== 'T1');
  return parts.length > 0 ? parts.join(', ').slice(0, 120) : null;
}

export function parseClientDevice(userAgent = '') {
  const ua = String(userAgent || '');

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let os = 'Unknown OS';
  if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let deviceType = 'Desktop';
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
    deviceType = 'Tablet';
  } else if (/Mobile|iPhone|iPod|Android.*Mobile/i.test(ua)) {
    deviceType = 'Mobile';
  }

  return { browser, os, deviceType };
}

function isMissingTableOrConnError(err) {
  const code = err?.code || '';
  return (
    code === 'ER_NO_SUCH_TABLE' ||
    code === 'ENOTFOUND' ||
    code === 'ECONNREFUSED' ||
    code === 'PROTOCOL_CONNECTION_LOST'
  );
}

export async function createUserSession(
  { userId, token, expiresAt, userAgent = '', ipAddress = null, locationHint = null },
  { db = getPool() } = {}
) {
  try {
    const tokenHash = hashSessionToken(token);
    const { browser, os, deviceType } = parseClientDevice(userAgent);
    const ip = normalizeClientIp(ipAddress);
    const expSql = toMysqlDatetime(expiresAt instanceof Date ? expiresAt : new Date(expiresAt));
    const [ins] = await db.query(
      `INSERT INTO user_session
         (user_id, token_hash, browser, os, device_type, ip_address, location_hint, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [Number(userId), tokenHash, browser, os, deviceType, ip, locationHint || null, expSql]
    );
    return Number(ins.insertId);
  } catch (err) {
    if (isMissingTableOrConnError(err)) return null;
    throw err;
  }
}

/**
 * Validates that the incoming JWT belongs to an active (non-revoked) server-side
 * session, rotates token_hash on sliding expiry while keeping previous_token_hash
 * valid for CONCURRENT_GRACE_SECONDS (safe for Promise.all bursts), and backfills
 * a session row for valid pre-deploy cookies so existing logins are never dropped.
 */
export async function validateAndSlideUserSession(
  { userId, rawToken, nextToken, nextExpiresAt, userAgent = '', ipAddress = null, locationHint = null },
  { db = getPool() } = {}
) {
  const uid = Number(userId);
  const currentHash = hashSessionToken(rawToken);
  const nextHash = hashSessionToken(nextToken);
  const nextExpSql = toMysqlDatetime(nextExpiresAt instanceof Date ? nextExpiresAt : new Date(nextExpiresAt));
  const ip = normalizeClientIp(ipAddress);

  let rows;
  try {
    [rows] = await db.query(
      `SELECT session_id, token_hash, previous_token_hash, previous_token_valid_until,
              expires_at, revoked_at
         FROM user_session
        WHERE user_id = ? AND (token_hash = ? OR previous_token_hash = ?)
        ORDER BY session_id DESC
        LIMIT 1`,
      [uid, currentHash, currentHash]
    );
  } catch (err) {
    if (isMissingTableOrConnError(err)) {
      return { sessionId: null, shouldSetCookie: true };
    }
    throw err;
  }

  const row = Array.isArray(rows) ? rows[0] : null;
  const nowMs = Date.now();

  if (row) {
    if (row.revoked_at) {
      throw Errors.unauthenticated(
        ERROR_CODES.SESSION_REVOKED,
        'You were signed out from this device. Please sign in again.'
      );
    }
    if (row.expires_at && new Date(row.expires_at).getTime() < nowMs) {
      throw Errors.unauthenticated(
        ERROR_CODES.SESSION_EXPIRED,
        'Your session ended after inactivity. Please sign in again.'
      );
    }

    if (row.token_hash === currentHash) {
      if (nextHash !== currentHash) {
        // Never rotate into a token_hash already held by another session of this user
        const [[collision]] = await db.query(
          `SELECT session_id
             FROM user_session
            WHERE user_id = ? AND session_id <> ?
              AND (token_hash = ? OR previous_token_hash = ?)
            LIMIT 1`,
          [uid, row.session_id, nextHash, nextHash]
        );
        if (collision) {
          await db.query(
            `UPDATE user_session
                SET last_active_at = CURRENT_TIMESTAMP(3),
                    expires_at = ?,
                    ip_address = COALESCE(?, ip_address),
                    location_hint = COALESCE(?, location_hint)
              WHERE session_id = ? AND revoked_at IS NULL`,
            [nextExpSql, ip, locationHint || null, row.session_id]
          );
          return { sessionId: Number(row.session_id), shouldSetCookie: false };
        }

        const graceUntilSql = toMysqlDatetime(new Date(nowMs + CONCURRENT_GRACE_SECONDS * 1000));
        const [upd] = await db.query(
          `UPDATE user_session
              SET previous_token_hash = token_hash,
                  previous_token_valid_until = ?,
                  token_hash = ?,
                  last_active_at = CURRENT_TIMESTAMP(3),
                  expires_at = ?,
                  ip_address = COALESCE(?, ip_address),
                  location_hint = COALESCE(?, location_hint)
            WHERE session_id = ? AND token_hash = ? AND revoked_at IS NULL`,
          [graceUntilSql, nextHash, nextExpSql, ip, locationHint || null, row.session_id, currentHash]
        );
        return {
          sessionId: Number(row.session_id),
          shouldSetCookie: Number(upd?.affectedRows || 0) > 0,
        };
      }
      await db.query(
        'UPDATE user_session SET last_active_at = CURRENT_TIMESTAMP(3), expires_at = ? WHERE session_id = ?',
        [nextExpSql, row.session_id]
      );
      return { sessionId: Number(row.session_id), shouldSetCookie: true };
    }

    // Matched via previous_token_hash -> allow inside concurrent grace window
    const validUntilMs = row.previous_token_valid_until
      ? new Date(row.previous_token_valid_until).getTime()
      : 0;
    if (validUntilMs >= nowMs) {
      await db.query(
        'UPDATE user_session SET last_active_at = CURRENT_TIMESTAMP(3) WHERE session_id = ?',
        [row.session_id]
      );
      return { sessionId: Number(row.session_id), shouldSetCookie: false };
    }

    throw Errors.unauthenticated(
      ERROR_CODES.SESSION_REVOKED,
      'You were signed out from this device. Please sign in again.'
    );
  }

  // No row exists yet -> existing pre-deploy valid session: auto-backfill gracefully
  const { browser, os, deviceType } = parseClientDevice(userAgent);
  const graceUntilSql = toMysqlDatetime(new Date(nowMs + CONCURRENT_GRACE_SECONDS * 1000));
  const [ins] = await db.query(
    `INSERT IGNORE INTO user_session
       (user_id, token_hash, previous_token_hash, previous_token_valid_until,
        browser, os, device_type, ip_address, location_hint, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      uid,
      nextHash,
      nextHash !== currentHash ? currentHash : null,
      nextHash !== currentHash ? graceUntilSql : null,
      browser,
      os,
      deviceType,
      ip,
      locationHint || null,
      nextExpSql,
    ]
  );
  if (ins?.insertId) {
    return { sessionId: Number(ins.insertId), shouldSetCookie: true };
  }
  const [[existing]] = await db.query(
    'SELECT session_id FROM user_session WHERE user_id = ? AND (token_hash = ? OR previous_token_hash = ?) LIMIT 1',
    [uid, nextHash, currentHash]
  );
  return {
    sessionId: existing ? Number(existing.session_id) : null,
    shouldSetCookie: false,
  };
}

export async function listActiveUserSessions(userId, currentSessionId = null, { db = getPool() } = {}) {
  const [rows] = await db.query(
    `SELECT session_id, browser, os, device_type, ip_address, location_hint,
            signed_in_at, last_active_at, expires_at
       FROM user_session
      WHERE user_id = ?
        AND revoked_at IS NULL
        AND expires_at > CURRENT_TIMESTAMP(3)
      ORDER BY (session_id = ?) DESC, last_active_at DESC, session_id DESC`,
    [Number(userId), Number(currentSessionId || 0)]
  );
  return rows.map((r) => ({
    sessionId: Number(r.session_id),
    isCurrent: currentSessionId !== null && Number(r.session_id) === Number(currentSessionId),
    browser: r.browser,
    os: r.os,
    deviceType: r.device_type,
    ipAddress: r.ip_address ?? null,
    location: r.location_hint ?? null,
    signedInAt: new Date(r.signed_in_at).toISOString(),
    lastActiveAt: new Date(r.last_active_at).toISOString(),
    expiresAt: new Date(r.expires_at).toISOString(),
  }));
}

export async function revokeUserSessionById(
  userId,
  sessionId,
  reason = 'Ended by user',
  { db = getPool() } = {}
) {
  const [res] = await db.query(
    `UPDATE user_session
        SET revoked_at = CURRENT_TIMESTAMP(3),
            revoked_reason = ?
      WHERE session_id = ? AND user_id = ? AND revoked_at IS NULL`,
    [String(reason).slice(0, 120), Number(sessionId), Number(userId)]
  );
  if (!res || Number(res.affectedRows) === 0) {
    throw Errors.notFound('Session not found.');
  }
  return { revoked: true, sessionId: Number(sessionId) };
}

export async function revokeOtherUserSessions(
  userId,
  currentSessionId,
  reason = 'Ended all other sessions',
  { db = getPool() } = {}
) {
  const [res] = await db.query(
    `UPDATE user_session
        SET revoked_at = CURRENT_TIMESTAMP(3),
            revoked_reason = ?
      WHERE user_id = ?
        AND revoked_at IS NULL
        AND session_id <> ?`,
    [String(reason).slice(0, 120), Number(userId), Number(currentSessionId || 0)]
  );
  return { revokedCount: Number(res?.affectedRows || 0) };
}

export async function revokeAllUserSessions(
  userId,
  reason = 'Account access updated',
  { db = getPool() } = {}
) {
  try {
    const [res] = await db.query(
      `UPDATE user_session
          SET revoked_at = CURRENT_TIMESTAMP(3),
              revoked_reason = ?
        WHERE user_id = ? AND revoked_at IS NULL`,
      [String(reason).slice(0, 120), Number(userId)]
    );
    return { revokedCount: Number(res?.affectedRows || 0) };
  } catch (err) {
    if (isMissingTableOrConnError(err)) return { revokedCount: 0 };
    throw err;
  }
}

export async function revokeSessionByToken(
  userId,
  rawToken,
  reason = 'Signed out',
  { db = getPool() } = {}
) {
  if (!rawToken) return { revoked: false };
  try {
    const h = hashSessionToken(rawToken);
    const [res] = await db.query(
      `UPDATE user_session
          SET revoked_at = CURRENT_TIMESTAMP(3),
              revoked_reason = ?
        WHERE user_id = ?
          AND (token_hash = ? OR previous_token_hash = ?)
          AND revoked_at IS NULL`,
      [String(reason).slice(0, 120), Number(userId), h, h]
    );
    return { revoked: Number(res?.affectedRows || 0) > 0 };
  } catch (err) {
    if (isMissingTableOrConnError(err)) return { revoked: false };
    throw err;
  }
}
