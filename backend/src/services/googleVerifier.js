import { OAuth2Client } from 'google-auth-library';
import { getEnv } from '../config/env.js';
import { Errors, ERROR_CODES } from '../utils/errors.js';

const VALID_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const clientCache = new Map();

function getClient(clientId) {
  if (!clientCache.has(clientId)) {
    clientCache.set(clientId, new OAuth2Client(clientId));
  }
  return clientCache.get(clientId);
}

/**
 * Pure helper validating exact institutional email domain (BR-001).
 * Rejects subdomains (user@sub.aau.edu.et) and lookalikes (user@fakeaau.edu.et).
 */
export function isExactAllowedEmailDomain(email, allowedDomain = 'aau.edu.et') {
  const normalized = String(email || '').trim().toLowerCase();
  const domain = String(allowedDomain || 'aau.edu.et').trim().toLowerCase();
  const parts = normalized.split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  return parts[1] === domain;
}

/**
 * Verifies a Google Identity Services (GIS) ID token and enforces:
 * - Signature and audience against GOOGLE_CLIENT_ID
 * - Valid Google issuer (when present)
 * - Strict email_verified === true
 * - Exact institutional domain (ALLOWED_EMAIL_DOMAIN, default aau.edu.et)
 *
 * Never imports Express. Accepts an optional verifyFn for unit testing.
 */
export async function verifyGoogleIdToken(idToken, { env = getEnv(), verifyFn = null } = {}) {
  if (!idToken || typeof idToken !== 'string' || !idToken.trim()) {
    throw Errors.unauthenticated(ERROR_CODES.UNAUTHENTICATED, 'Missing Google ID token.');
  }

  const clientId = String(env.GOOGLE_CLIENT_ID || '').trim();
  if (!verifyFn && (!clientId || clientId.startsWith('your-google-oauth'))) {
    throw Errors.unauthenticated(
      ERROR_CODES.UNAUTHENTICATED,
      'Google Sign-In is not configured on the server.'
    );
  }

  let payload;
  try {
    if (verifyFn) {
      payload = await verifyFn(idToken);
    } else {
      const client = getClient(clientId);
      const ticket = await client.verifyIdToken({
        idToken: idToken.trim(),
        audience: clientId,
      });
      payload = ticket.getPayload();
    }
  } catch {
    throw Errors.unauthenticated(ERROR_CODES.UNAUTHENTICATED, 'Invalid Google ID token.');
  }

  if (!payload || !payload.email || !payload.sub) {
    throw Errors.unauthenticated(ERROR_CODES.UNAUTHENTICATED, 'Invalid Google account payload.');
  }

  // Enforce audience explicitly if present on payload (covers injected test verifiers too)
  if (payload.aud && clientId && payload.aud !== clientId) {
    throw Errors.unauthenticated(ERROR_CODES.UNAUTHENTICATED, 'Google token audience mismatch.');
  }

  // Enforce standard Google issuer when present
  if (payload.iss && !VALID_ISSUERS.has(String(payload.iss))) {
    throw Errors.unauthenticated(ERROR_CODES.UNAUTHENTICATED, 'Invalid Google token issuer.');
  }

  // Strict boolean check: email_verified must be explicitly true
  if (payload.email_verified !== true) {
    throw Errors.unauthenticated(
      ERROR_CODES.UNAUTHENTICATED,
      'Google account email is not verified.'
    );
  }

  const email = String(payload.email).trim().toLowerCase();
  const allowedDomain = String(env.ALLOWED_EMAIL_DOMAIN || 'aau.edu.et').trim().toLowerCase();
  if (!isExactAllowedEmailDomain(email, allowedDomain)) {
    const err = Errors.forbidden(
      ERROR_CODES.DOMAIN_NOT_ALLOWED,
      `Sign-in is restricted to @${allowedDomain} university accounts.`
    );
    err.attemptedDomain = email.split('@')[1] || null;
    throw err;
  }

  return {
    email,
    googleSubject: String(payload.sub),
    fullName: payload.name || email,
  };
}
