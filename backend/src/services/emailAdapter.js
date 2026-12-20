import crypto from 'node:crypto';
import { Resend } from 'resend';
import { getEnv } from '../config/env.js';
import { logger } from '../config/logger.js';

export const PERMITTED_RECIPIENT_DOMAIN = 'aau.edu.et';
export const RESEND_TEST_DOMAIN = 'resend.dev';

const DEFAULT_RETRY_DELAYS_MS = Object.freeze([500, 1500]);
const LOCAL_PART_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const DISPLAY_MAILBOX_RE = /^[^<>]*<([^<>\s]+)>$/;
const CONTROL_CHAR_RE = /[\r\n\0]/;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildRecipientDomainError(
  message = 'Email recipient domain is not permitted; only @aau.edu.et recipients are allowed.'
) {
  const err = new Error(message);
  err.code = 'EMAIL_RECIPIENT_DOMAIN_NOT_ALLOWED';
  return err;
}

function extractRawItems(fieldValue) {
  if (fieldValue == null) return [];
  const list = Array.isArray(fieldValue) ? fieldValue : [fieldValue];
  const items = [];
  for (const entry of list) {
    if (entry == null) continue;
    if (typeof entry === 'string') {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      for (const part of trimmed.split(',')) {
        items.push(part);
      }
    } else if (typeof entry === 'object' && typeof entry.address === 'string') {
      items.push(entry.address);
    } else {
      throw buildRecipientDomainError('Invalid email recipient entry.');
    }
  }
  return items;
}

/**
 * Normalizes a single email recipient and enforces an exact, case-insensitive
 * domain match against `aau.edu.et` in production.
 * In non-production only (`allowTestDomain: true`), Resend's official test domain
 * (`resend.dev`, e.g. `delivered@resend.dev`) is also permitted.
 */
export function normalizeAndValidateRecipient(rawRecipient, { allowTestDomain = false } = {}) {
  if (typeof rawRecipient !== 'string') {
    throw buildRecipientDomainError('Invalid email recipient.');
  }

  const trimmed = rawRecipient.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) {
    throw buildRecipientDomainError('Invalid email recipient.');
  }

  let address = trimmed;
  if (trimmed.includes('<') || trimmed.includes('>')) {
    const match = DISPLAY_MAILBOX_RE.exec(trimmed);
    if (!match) {
      throw buildRecipientDomainError('Invalid email recipient format.');
    }
    address = match[1].trim();
  }

  if (!address || /\s/.test(address)) {
    throw buildRecipientDomainError('Invalid email recipient format.');
  }

  const atIndex = address.indexOf('@');
  if (atIndex <= 0 || atIndex !== address.lastIndexOf('@')) {
    throw buildRecipientDomainError('Invalid email recipient format.');
  }

  const localPart = address.slice(0, atIndex);
  const domainPart = address.slice(atIndex + 1).toLowerCase();

  if (localPart.length > 64 || !LOCAL_PART_RE.test(localPart)) {
    throw buildRecipientDomainError('Invalid email recipient format.');
  }

  const allowed =
    domainPart === PERMITTED_RECIPIENT_DOMAIN ||
    (allowTestDomain && domainPart === RESEND_TEST_DOMAIN);

  if (!allowed) {
    throw buildRecipientDomainError();
  }

  return `${localPart}@${domainPart}`;
}

/**
 * Validates all recipients across to/cc/bcc. Rejects the entire message if any recipient
 * is malformed or outside the permitted domain(s). Zero recipient redirection.
 */
export function validateEmailRecipients(
  { to, cc = undefined, bcc = undefined },
  { allowTestDomain = false } = {}
) {
  const rawTo = extractRawItems(to);
  if (rawTo.length === 0) {
    throw buildRecipientDomainError('At least one valid @aau.edu.et recipient is required.');
  }

  const rawCc = extractRawItems(cc);
  const rawBcc = extractRawItems(bcc);

  return {
    to: rawTo.map((r) => normalizeAndValidateRecipient(r, { allowTestDomain })),
    cc: rawCc.map((r) => normalizeAndValidateRecipient(r, { allowTestDomain })),
    bcc: rawBcc.map((r) => normalizeAndValidateRecipient(r, { allowTestDomain })),
  };
}

export function isTransientEmailError(err) {
  if (!err) return false;
  if (err.code === 'EMAIL_RECIPIENT_DOMAIN_NOT_ALLOWED' || err.code === 'EMAIL_CONFIG_MISSING') {
    return false;
  }
  const status = Number(err.statusCode ?? err.responseCode);
  if (Number.isInteger(status)) {
    if (status === 429) return true;
    if (status >= 500 && status < 600) return true;
    if (status >= 400 && status < 500) return false;
  }
  const code = String(err.code || '').toUpperCase();
  return (
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    code === 'UND_ERR_CONNECT_TIMEOUT' ||
    /network|fetch failed|timeout/i.test(String(err.message || ''))
  );
}

/**
 * Creates a configured Resend HTTPS API client. Never logs or prints the API key.
 */
export function createResendClient(env = getEnv()) {
  if (!env.RESEND_API_KEY) {
    const err = new Error('RESEND_API_KEY is required when EMAIL_MODE=resend');
    err.code = 'EMAIL_CONFIG_MISSING';
    throw err;
  }
  return new Resend(env.RESEND_API_KEY);
}

/**
 * Verifies local email configuration without sending any email or exposing secrets.
 */
export async function verifyEmailConnection({ env = getEnv() } = {}) {
  if (env.EMAIL_MODE === 'console') {
    if (env.NODE_ENV === 'production') {
      const err = new Error('EMAIL_MODE=console is not permitted in production');
      err.code = 'EMAIL_CONFIG_INVALID';
      throw err;
    }
    return { ok: true, mode: 'console', from: env.EMAIL_FROM };
  }

  if (!env.RESEND_API_KEY) {
    const err = new Error('RESEND_API_KEY is required when EMAIL_MODE=resend');
    err.code = 'EMAIL_CONFIG_MISSING';
    throw err;
  }
  if (!env.EMAIL_FROM || !env.EMAIL_FROM.includes('@')) {
    const err = new Error('EMAIL_FROM must be a valid sender address on web-cms.app');
    err.code = 'EMAIL_CONFIG_INVALID';
    throw err;
  }

  return {
    ok: true,
    mode: 'resend',
    from: env.EMAIL_FROM,
  };
}

/**
 * Centralized email delivery adapter powered by the official Resend HTTPS API SDK.
 * - Enforces exact `@aau.edu.et` recipients in production (`*@resend.dev` also allowed in dev/test).
 * - Never falls back to console mode in production.
 * - Records success ONLY when Resend returns a non-empty message ID (`data.id`).
 * - Bounded retries on transient 429/5xx/network errors with Resend Idempotency-Key to prevent duplicates.
 * - Never logs API keys or recipient addresses.
 */
export async function sendEmail(
  { to, cc = undefined, bcc = undefined, subject, text, html = undefined, idempotencyKey = undefined },
  {
    env = getEnv(),
    createClient = createResendClient,
    retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
  } = {}
) {
  const allowTestDomain = env.NODE_ENV !== 'production';
  let validated;
  try {
    validated = validateEmailRecipients({ to, cc, bcc }, { allowTestDomain });
  } catch (err) {
    logger.warn('Email blocked: recipient domain not permitted', {
      code: err.code || 'EMAIL_RECIPIENT_DOMAIN_NOT_ALLOWED',
    });
    throw err;
  }

  if (env.EMAIL_MODE === 'console') {
    if (env.NODE_ENV === 'production') {
      const err = new Error('EMAIL_MODE=console is not permitted in production');
      err.code = 'EMAIL_CONFIG_INVALID';
      throw err;
    }
    const stubId = `console-${crypto.randomUUID()}`;
    logger.info('Email queued (console mode)', {
      subjectLength: String(subject || '').length,
      recipientCount: validated.to.length + validated.cc.length + validated.bcc.length,
    });
    return {
      delivered: true,
      mode: 'console',
      from: env.EMAIL_FROM,
      messageId: stubId,
      attempts: 1,
    };
  }

  const client = createClient(env);
  const stableIdempotencyKey = idempotencyKey || `aau-${crypto.randomUUID()}`;
  const payload = {
    from: env.EMAIL_FROM,
    to: validated.to,
    ...(validated.cc.length > 0 ? { cc: validated.cc } : {}),
    ...(validated.bcc.length > 0 ? { bcc: validated.bcc } : {}),
    subject,
    text,
    ...(html ? { html } : {}),
  };

  const maxAttempts = 1 + retryDelaysMs.length;
  let lastErr = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await client.emails.send(payload, {
        idempotencyKey: stableIdempotencyKey,
      });

      if (response?.error) {
        const apiErr = new Error(response.error.message || 'Resend API returned an error.');
        apiErr.code = response.error.name || 'RESEND_API_ERROR';
        apiErr.statusCode = response.error.statusCode ?? null;
        throw apiErr;
      }

      const messageId =
        typeof response?.data?.id === 'string' && response.data.id.trim()
          ? response.data.id.trim()
          : null;

      if (!messageId) {
        const missingErr = new Error('Resend API did not return a message ID.');
        missingErr.code = 'EMAIL_MISSING_MESSAGE_ID';
        missingErr.statusCode = 502;
        throw missingErr;
      }

      logger.info('Email delivered via Resend API', {
        mode: 'resend',
        messageId,
        attempts: attempt,
        recipientCount: validated.to.length + validated.cc.length + validated.bcc.length,
      });

      return {
        delivered: true,
        mode: 'resend',
        from: env.EMAIL_FROM,
        messageId,
        attempts: attempt,
        idempotencyKey: stableIdempotencyKey,
      };
    } catch (err) {
      lastErr = err;
      lastErr.attempts = attempt;
      const transient = isTransientEmailError(err);

      logger.warn('Resend API email delivery attempt failed', {
        mode: 'resend',
        attempt,
        maxAttempts,
        transient,
        code: err?.code || null,
        statusCode: err?.statusCode ?? null,
      });

      if (!transient || attempt >= maxAttempts) {
        throw lastErr;
      }

      const delay = retryDelaysMs[attempt - 1] ?? 0;
      if (delay > 0) {
        await sleep(delay);
      }
    }
  }

  throw lastErr;
}
