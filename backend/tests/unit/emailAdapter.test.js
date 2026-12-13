import { describe, expect, it, vi } from 'vitest';
import {
  PERMITTED_RECIPIENT_DOMAIN,
  createSmtpTransporter,
  normalizeAndValidateRecipient,
  validateEmailRecipients,
  verifyEmailConnection,
  sendEmail,
} from '../../src/services/emailAdapter.js';
import { notifyUser } from '../../src/services/notificationService.js';
import { runEmailRetryJob } from '../../src/jobs/emailRetryJob.js';

describe('emailAdapter (Resend SMTP + strict @aau.edu.et recipient enforcement)', () => {
  const resendEnv = {
    EMAIL_MODE: 'smtp',
    EMAIL_FROM: 'AAU Clearance System <clearance@web-cms.app>',
    SMTP_HOST: 'smtp.resend.com',
    SMTP_PORT: 465,
    SMTP_USER: 'resend',
    SMTP_PASSWORD: 're_test_dummy_key_not_real',
  };

  it('builds implicit-TLS Nodemailer transport for Resend port 465', () => {
    const transporter = createSmtpTransporter(resendEnv);
    expect(transporter.options.host).toBe('smtp.resend.com');
    expect(transporter.options.port).toBe(465);
    expect(transporter.options.secure).toBe(true);
    expect(transporter.options.requireTLS).toBe(false);
    expect(transporter.options.auth).toEqual({
      user: 'resend',
      pass: 're_test_dummy_key_not_real',
    });
    expect(transporter.options.tls).toEqual({ minVersion: 'TLSv1.2' });
  });

  it('throws clear validation errors when SMTP host or password is missing', () => {
    expect(() =>
      createSmtpTransporter({ ...resendEnv, SMTP_HOST: '' })
    ).toThrow(/SMTP_HOST is required/);
    expect(() =>
      createSmtpTransporter({ ...resendEnv, SMTP_PASSWORD: '' })
    ).toThrow(/SMTP_PASSWORD is required/);
  });

  it('1. allows valid @aau.edu.et recipients regardless of sender domain (web-cms.app)', async () => {
    expect(PERMITTED_RECIPIENT_DOMAIN).toBe('aau.edu.et');
    expect(normalizeAndValidateRecipient('student@aau.edu.et')).toBe('student@aau.edu.et');
    expect(normalizeAndValidateRecipient('staff@aau.edu.et')).toBe('staff@aau.edu.et');
    expect(normalizeAndValidateRecipient('natnael.ugr-8142-16@aau.edu.et')).toBe(
      'natnael.ugr-8142-16@aau.edu.et'
    );

    const sendMail = vi.fn().mockResolvedValue({
      messageId: '<msg-123@web-cms.app>',
      accepted: ['natnael.ugr-8142-16@aau.edu.et'],
      rejected: [],
    });
    const res = await sendEmail(
      { to: 'natnael.ugr-8142-16@aau.edu.et', subject: 'Test', text: 'Hello' },
      { env: resendEnv, createTransport: () => ({ sendMail }) }
    );
    expect(sendMail).toHaveBeenCalledWith({
      from: 'AAU Clearance System <clearance@web-cms.app>',
      to: 'natnael.ugr-8142-16@aau.edu.et',
      subject: 'Test',
      text: 'Hello',
    });
    expect(res).toEqual({
      delivered: true,
      mode: 'smtp',
      from: 'AAU Clearance System <clearance@web-cms.app>',
      messageId: '<msg-123@web-cms.app>',
      accepted: ['natnael.ugr-8142-16@aau.edu.et'],
      rejected: [],
    });
  });

  it('2. normalizes uppercase domains and surrounding whitespace', async () => {
    expect(normalizeAndValidateRecipient('  Student.One@AAU.EDU.ET  ')).toBe(
      'Student.One@aau.edu.et'
    );
    expect(normalizeAndValidateRecipient('  Natnael <natnael@Aau.Edu.Et>  ')).toBe(
      'natnael@aau.edu.et'
    );

    const sendMail = vi.fn().mockResolvedValue({
      messageId: '<msg-norm@web-cms.app>',
      accepted: ['staff@aau.edu.et'],
      rejected: [],
    });
    await sendEmail(
      { to: '  staff@AAU.EDU.ET  ', subject: 'Normalized', text: 'Body' },
      { env: resendEnv, createTransport: () => ({ sendMail }) }
    );
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'staff@aau.edu.et' })
    );
  });

  it('3. rejects Gmail and Yahoo recipients', () => {
    expect(() => normalizeAndValidateRecipient('someone@gmail.com')).toThrow(
      /only @aau\.edu\.et/i
    );
    expect(() => normalizeAndValidateRecipient('someone@yahoo.com')).toThrow(
      /only @aau\.edu\.et/i
    );
    expect(() => normalizeAndValidateRecipient('SOMEONE@GMAIL.COM')).toThrow(
      /only @aau\.edu\.et/i
    );
  });

  it('4. rejects lookalike domains (fakeaau.edu.et, aau.edu.et.evil.com, my-aau.edu.et)', () => {
    for (const bad of [
      'user@fakeaau.edu.et',
      'user@my-aau.edu.et',
      'user@aau.edu.et.evil.com',
      'user@aau.edu.et.et',
      'user@aau.edu.et.',
      'aau.edu.et@gmail.com',
    ]) {
      expect(() => normalizeAndValidateRecipient(bad)).toThrow(/only @aau\.edu\.et/i);
    }
  });

  it('5. rejects subdomains (sub.aau.edu.et, mail.aau.edu.et)', () => {
    for (const sub of [
      'user@sub.aau.edu.et',
      'user@mail.aau.edu.et',
      'user@cs.cnas.aau.edu.et',
    ]) {
      expect(() => normalizeAndValidateRecipient(sub)).toThrow(/only @aau\.edu\.et/i);
    }
  });

  it('6. rejects multi-recipient messages (to/cc/bcc) if any single address is unauthorized', () => {
    expect(() =>
      validateEmailRecipients({ to: ['student@aau.edu.et', 'someone@gmail.com'] })
    ).toThrow(/only @aau\.edu\.et/i);
    expect(() =>
      validateEmailRecipients({ to: 'student@aau.edu.et, user@sub.aau.edu.et' })
    ).toThrow(/only @aau\.edu\.et/i);
    expect(() =>
      validateEmailRecipients({
        to: 'student@aau.edu.et',
        cc: ['staff@aau.edu.et', 'external@yahoo.com'],
      })
    ).toThrow(/only @aau\.edu\.et/i);
    expect(() =>
      validateEmailRecipients({
        to: 'student@aau.edu.et',
        bcc: 'leak@fakeaau.edu.et',
      })
    ).toThrow(/only @aau\.edu\.et/i);
  });

  it('7. makes zero SMTP requests and logs no recipient PII or credentials for rejected recipients', async () => {
    const createTransport = vi.fn();
    const warnSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      sendEmail(
        {
          to: ['student@aau.edu.et', 'blocked.person@gmail.com'],
          subject: 'Blocked test',
          text: 'Should never send',
        },
        { env: resendEnv, createTransport }
      )
    ).rejects.toMatchObject({ code: 'EMAIL_RECIPIENT_DOMAIN_NOT_ALLOWED' });

    expect(createTransport).not.toHaveBeenCalled();

    const logged = warnSpy.mock.calls.flat().join(' ');
    expect(logged).not.toContain('blocked.person@gmail.com');
    expect(logged).not.toContain('student@aau.edu.et');
    expect(logged).not.toContain('re_test_dummy_key_not_real');
    warnSpy.mockRestore();
  });

  it('8. preserves existing console mode behavior for valid @aau.edu.et recipients', async () => {
    const spy = vi.fn();
    const res = await sendEmail(
      { to: 'student@aau.edu.et', subject: 'Clearance update', text: 'Body' },
      { env: { ...resendEnv, EMAIL_MODE: 'console' }, createTransport: spy }
    );
    expect(spy).not.toHaveBeenCalled();
    expect(res.delivered).toBe(true);
    expect(res.mode).toBe('console');
  });

  it('verifies SMTP connection via transporter.verify()', async () => {
    const verify = vi.fn().mockResolvedValue(true);
    const res = await verifyEmailConnection({
      env: resendEnv,
      createTransport: () => ({ verify }),
    });
    expect(verify).toHaveBeenCalledTimes(1);
    expect(res).toEqual({
      ok: true,
      mode: 'smtp',
      host: 'smtp.resend.com',
      port: 465,
      secure: true,
      from: 'AAU Clearance System <clearance@web-cms.app>',
    });
  });

  it('rethrows SMTP errors without leaking SMTP_PASSWORD or recipient address to logs', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const boom = Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 });
    const sendMail = vi.fn().mockRejectedValue(boom);

    await expect(
      sendEmail(
        { to: 'student@aau.edu.et', subject: 'Test', text: 'Hello' },
        { env: resendEnv, createTransport: () => ({ sendMail }) }
      )
    ).rejects.toThrow('Invalid login');

    const logged = errSpy.mock.calls.flat().join(' ');
    expect(logged).not.toContain('re_test_dummy_key_not_real');
    expect(logged).not.toContain('student@aau.edu.et');
    errSpy.mockRestore();
  });

  it('9. preserves notificationService IN_APP intact & emailRetryJob retry workflow when a recipient is blocked', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const updates = [];
    const inserts = [];

    const stubDb = {
      async query(sql, params) {
        if (sql.includes('FROM user_account')) {
          return [
            [
              {
                university_email: 'external.user@gmail.com',
                notify_in_app: 1,
                notify_email: 1,
              },
            ],
          ];
        }
        if (sql.startsWith('INSERT INTO notification')) {
          inserts.push({ sql, params });
          return [{ insertId: 900 + inserts.length }];
        }
        if (sql.startsWith('UPDATE notification')) {
          updates.push({ sql, params });
          return [{ affectedRows: 1 }];
        }
        if (sql.includes('FROM system_setting')) {
          return [[{ setting_value: '3' }]];
        }
        if (sql.includes('FROM notification n')) {
          return [
            [
              {
                notification_id: 902,
                title: 'Status changed',
                body: 'Please check your dashboard',
                attempts: 1,
                university_email: 'external.user@gmail.com',
              },
            ],
          ];
        }
        return [[]];
      },
    };

    // notifyUser inserts IN_APP as SENT, attempts EMAIL which is blocked centrally, and marks EMAIL FAILED (BR-066)
    await notifyUser(
      {
        userId: 42,
        type: 'DECISION',
        title: 'Status changed',
        body: 'Please check your dashboard',
      },
      { db: stubDb }
    );

    expect(inserts).toHaveLength(2);
    expect(inserts[0].sql).toContain("'IN_APP', 'SENT'");
    expect(updates).toHaveLength(1);
    expect(updates[0].sql).toContain("delivery_status = 'FAILED'");

    // runEmailRetryJob safely catches blocked recipient, increments attempts, and never throws
    const retryRes = await runEmailRetryJob({ db: stubDb });
    expect(retryRes).toEqual({ attempted: 1, sent: 0, failed: 1 });
    expect(updates).toHaveLength(2);
    expect(updates[1].sql).toContain("delivery_status = 'FAILED', attempts = attempts + 1");

    errSpy.mockRestore();
  });
});
