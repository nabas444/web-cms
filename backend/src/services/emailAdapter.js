import nodemailer from 'nodemailer';
import { getEnv } from '../config/env.js';
import { logger } from '../config/logger.js';

export const PERMITTED_RECIPIENT_DOMAIN = 'aau.edu.et';

const LOCAL_PART_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const DISPLAY_MAILBOX_RE = /^[^<>]*<([^<>\s]+)>$/;
const CONTROL_CHAR_RE = /[\r\n\0]/;

function buildRecipientDomainError(message = 'Email recipient domain is not permitted; only @aau.edu.et recipients are allowed.') {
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
 * domain match against `aau.edu.et` (no subdomains, no lookalike domains).
 */
export function normalizeAndValidateRecipient(rawRecipient) {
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

  // Strict exact-domain match: blocks gmail.com, yahoo.com, sub.aau.edu.et, fakeaau.edu.et, etc.
  if (domainPart !== PERMITTED_RECIPIENT_DOMAIN) {
    throw buildRecipientDomainError();
  }

  return `${localPart}@${domainPart}`;
}

/**
 * Validates all recipients across to/cc/bcc. Rejects the entire message if any recipient
 * is malformed or outside the exact `aau.edu.et` domain.
 */
export function validateEmailRecipients({ to, cc = undefined, bcc = undefined }) {
  const rawTo = extractRawItems(to);
  if (rawTo.length === 0) {
    throw buildRecipientDomainError('At least one valid @aau.edu.et recipient is required.');
  }

  const rawCc = extractRawItems(cc);
  const rawBcc = extractRawItems(bcc);

  return {
    to: rawTo.map((r) => normalizeAndValidateRecipient(r)),
    cc: rawCc.map((r) => normalizeAndValidateRecipient(r)),
    bcc: rawBcc.map((r) => normalizeAndValidateRecipient(r)),
  };
}

/**
 * Builds a Nodemailer SMTP transporter for the configured provider (e.g. Resend SMTP on port 465).
 * Validates required SMTP fields without logging or exposing credentials.
 */
export function createSmtpTransporter(env = getEnv()) {
  if (!env.SMTP_HOST) {
    throw new Error('SMTP_HOST is required when EMAIL_MODE=smtp');
  }
  if (env.SMTP_USER && !env.SMTP_PASSWORD) {
    throw new Error('SMTP_PASSWORD is required when SMTP_USER is set');
  }

  const isImplicitTls = env.SMTP_PORT === 465;

  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: isImplicitTls,
    requireTLS: !isImplicitTls,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    tls: {
      minVersion: 'TLSv1.2',
    },
  });
}

/**
 * Verifies SMTP connectivity and authentication without sending an email or logging credentials.
 */
export async function verifyEmailConnection({ env = getEnv(), createTransport = createSmtpTransporter } = {}) {
  if (env.EMAIL_MODE === 'console') {
    return { ok: true, mode: 'console', from: env.EMAIL_FROM };
  }

  const transporter = createTransport(env);
  try {
    await transporter.verify();
    return {
      ok: true,
      mode: 'smtp',
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      from: env.EMAIL_FROM,
    };
  } catch (err) {
    logger.warn('SMTP verification failed', {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      code: err.code || null,
      responseCode: err.responseCode || null,
      command: err.command || null,
    });
    throw err;
  }
}

/**
 * Centralized email delivery adapter (05_PROJECT_STRUCTURE.md §2).
 * Enforces exact `@aau.edu.et` recipient domain validation BEFORE any console log or SMTP request.
 * Sender domain (`EMAIL_FROM`, e.g. `web-cms.app`) is independent of permitted recipient domain.
 * Never logs credentials or recipient addresses.
 */
export async function sendEmail(
  { to, cc = undefined, bcc = undefined, subject, text, html = undefined },
  { env = getEnv(), createTransport = createSmtpTransporter } = {}
) {
  let validated;
  try {
    validated = validateEmailRecipients({ to, cc, bcc });
  } catch (err) {
    logger.warn('Email blocked: recipient domain not permitted', {
      code: err.code || 'EMAIL_RECIPIENT_DOMAIN_NOT_ALLOWED',
    });
    throw err;
  }

  if (env.EMAIL_MODE === 'console') {
    logger.info('Email queued (console mode)', {
      subjectLength: subject.length,
      recipientCount: validated.to.length + validated.cc.length + validated.bcc.length,
    });
    return { delivered: true, mode: 'console', from: env.EMAIL_FROM };
  }

  const transporter = createTransport(env);
  try {
    const info = await transporter.sendMail({
      from: env.EMAIL_FROM,
      to: validated.to.length === 1 ? validated.to[0] : validated.to,
      ...(validated.cc.length > 0 ? { cc: validated.cc } : {}),
      ...(validated.bcc.length > 0 ? { bcc: validated.bcc } : {}),
      subject,
      text,
      ...(html ? { html } : {}),
    });

    logger.info('Email delivered via SMTP', {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      messageId: info?.messageId || null,
      acceptedCount: Array.isArray(info?.accepted) ? info.accepted.length : 1,
    });

    return {
      delivered: true,
      mode: 'smtp',
      from: env.EMAIL_FROM,
      messageId: info?.messageId || null,
      accepted: info?.accepted || [],
      rejected: info?.rejected || [],
    };
  } catch (err) {
    logger.warn('SMTP email delivery failed', {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      code: err.code || null,
      responseCode: err.responseCode || null,
      command: err.command || null,
    });
    throw err;
  }
}
