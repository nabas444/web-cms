/**
 * Isolated development-only Resend SMTP verification & test-send script.
 * Does NOT touch MySQL, clearance workflows, or production routes.
 * Never prints SMTP credentials or API keys.
 *
 * Usage:
 *   1) Verify SMTP connection & auth only (no email sent):
 *      node scripts/testEmail.js
 *
 *   2) Verify SMTP and send a test email to an authorized recipient:
 *      node scripts/testEmail.js authorized.recipient@example.com
 *      (or set TEST_EMAIL_TO=authorized.recipient@example.com)
 */
import { loadEnv } from '../src/config/env.js';
import { verifyEmailConnection, sendEmail } from '../src/services/emailAdapter.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function main() {
  const env = loadEnv();

  if (env.NODE_ENV === 'production') {
    console.error('Refusing to run dev email test script when NODE_ENV=production.');
    process.exitCode = 1;
    return;
  }

  console.log('1. Checking SMTP configuration & authentication...');
  const check = await verifyEmailConnection({ env });
  console.log('   SMTP verify passed:', JSON.stringify({
    mode: check.mode,
    host: check.host || null,
    port: check.port || null,
    secure: Boolean(check.secure),
    from: check.from,
  }));

  const recipient = (process.argv[2] || process.env.TEST_EMAIL_TO || '').trim();
  if (!recipient) {
    console.log('2. No authorized recipient supplied; skipped sending a test email.');
    console.log('   To send a live test email, run:');
    console.log('   node scripts/testEmail.js your-authorized-email@example.com');
    return;
  }

  if (!EMAIL_RE.test(recipient)) {
    console.error('Invalid recipient email address format.');
    process.exitCode = 1;
    return;
  }

  console.log('2. Sending development test email via configured SMTP provider...');
  const result = await sendEmail(
    {
      to: recipient,
      subject: 'AAU Clearance System - Email Integration Test',
      text: [
        'Hello,',
        '',
        'This is a test email from the AAU Clearance Management System.',
        '',
        'The Resend SMTP integration is being tested successfully.',
        '',
        'Regards,',
        'AAU Clearance System',
      ].join('\n'),
    },
    { env }
  );

  console.log('   SMTP submission response:', JSON.stringify({
    submitted: result.delivered,
    mode: result.mode,
    from: result.from,
    messageId: result.messageId,
    accepted: result.accepted,
    rejected: result.rejected,
  }));
}

main().catch((err) => {
  console.error('Email test failed:', {
    message: err.message,
    code: err.code || null,
    responseCode: err.responseCode || null,
    command: err.command || null,
  });
  process.exitCode = 1;
});
