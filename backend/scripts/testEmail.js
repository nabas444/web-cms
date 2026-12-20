/**
 * Isolated development-only Resend HTTPS API verification & test-send script.
 * Does NOT touch MySQL, clearance workflows, or production routes.
 * Never prints API keys.
 *
 * Usage:
 *   1) Verify Resend API configuration only (no email sent):
 *      node scripts/testEmail.js
 *
 *   2) Send a test email to an approved recipient or Resend test address (e.g. delivered@resend.dev):
 *      node scripts/testEmail.js delivered@resend.dev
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

  console.log('1. Checking Resend HTTPS API configuration...');
  const check = await verifyEmailConnection({ env });
  console.log('   Config check passed:', JSON.stringify({
    mode: check.mode,
    from: check.from,
  }));

  const recipient = (process.argv[2] || process.env.TEST_EMAIL_TO || '').trim();
  if (!recipient) {
    console.log('2. No recipient supplied; skipped sending a test email.');
    console.log('   To send a test email, run:');
    console.log('   node scripts/testEmail.js delivered@resend.dev');
    return;
  }

  if (!EMAIL_RE.test(recipient)) {
    console.error('Invalid recipient email address format.');
    process.exitCode = 1;
    return;
  }

  console.log('2. Sending development test email via Resend HTTPS API...');
  const result = await sendEmail(
    {
      to: recipient,
      subject: 'AAU Clearance System - Email Integration Test',
      text: [
        'Hello,',
        '',
        'This is a test email from the AAU Clearance Management System.',
        '',
        'The Resend HTTPS API integration is working.',
        '',
        'Regards,',
        'AAU Clearance System',
      ].join('\n'),
    },
    { env }
  );

  console.log('   Resend API response:', JSON.stringify({
    delivered: result.delivered,
    mode: result.mode,
    from: result.from,
    messageId: result.messageId,
    attempts: result.attempts,
  }));
}

main().catch((err) => {
  console.error('Email test failed:', {
    message: err.message,
    code: err.code || null,
    statusCode: err.statusCode ?? null,
  });
  process.exitCode = 1;
});
