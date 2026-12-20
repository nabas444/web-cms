import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import {
  isExactAllowedEmailDomain,
  verifyGoogleIdToken,
} from '../../src/services/googleVerifier.js';
import {
  ensureFileSearchStore,
  extractGroundings,
  generateGroundedAnswer,
  isConfiguredStoreName,
} from '../../src/services/geminiService.js';
import { indexKnowledgeVersion } from '../../src/jobs/aiIndexingJob.js';
import { runAllJobsWithLock } from '../../src/jobs/scheduler.js';
import { bootstrapFirstSystemAdmin } from '../../scripts/bootstrapSystemAdmin.js';

const PROD_SECRET = 'a-very-strong-unique-production-session-secret-64-chars-minimum-12345';

describe('Production Readiness: Google GIS, Gemini File Search & Railway Option A1', () => {
  describe('Google GIS ID-Token Verification', () => {
    const testEnv = {
      GOOGLE_CLIENT_ID: '153640968208-test.apps.googleusercontent.com',
      ALLOWED_EMAIL_DOMAIN: 'aau.edu.et',
    };

    it('enforces exact @aau.edu.et domain and rejects subdomains and lookalikes', () => {
      expect(isExactAllowedEmailDomain('student@aau.edu.et')).toBe(true);
      expect(isExactAllowedEmailDomain('  STAFF@AAU.EDU.ET  ')).toBe(true);
      expect(isExactAllowedEmailDomain('someone@gmail.com')).toBe(false);
      expect(isExactAllowedEmailDomain('user@sub.aau.edu.et')).toBe(false);
      expect(isExactAllowedEmailDomain('user@fakeaau.edu.et')).toBe(false);
    });

    it('rejects unverified email, audience mismatch, invalid issuer, and non-AAU domains', async () => {
      await expect(
        verifyGoogleIdToken('tok', {
          env: testEnv,
          verifyFn: async () => ({
            email: 'student@aau.edu.et',
            sub: 'sub-1',
            aud: testEnv.GOOGLE_CLIENT_ID,
            email_verified: false,
          }),
        })
      ).rejects.toThrowError(/not verified/i);

      await expect(
        verifyGoogleIdToken('tok', {
          env: testEnv,
          verifyFn: async () => ({
            email: 'student@aau.edu.et',
            sub: 'sub-1',
            aud: testEnv.GOOGLE_CLIENT_ID,
            // email_verified omitted (must be strictly true)
          }),
        })
      ).rejects.toThrowError(/not verified/i);

      await expect(
        verifyGoogleIdToken('tok', {
          env: testEnv,
          verifyFn: async () => ({
            email: 'student@aau.edu.et',
            sub: 'sub-1',
            aud: 'wrong-client-id.apps.googleusercontent.com',
            email_verified: true,
          }),
        })
      ).rejects.toThrowError(/audience mismatch/i);

      await expect(
        verifyGoogleIdToken('tok', {
          env: testEnv,
          verifyFn: async () => ({
            email: 'student@aau.edu.et',
            sub: 'sub-1',
            aud: testEnv.GOOGLE_CLIENT_ID,
            iss: 'https://evil.example.com',
            email_verified: true,
          }),
        })
      ).rejects.toThrowError(/issuer/i);

      await expect(
        verifyGoogleIdToken('tok', {
          env: testEnv,
          verifyFn: async () => ({
            email: 'user@sub.aau.edu.et',
            sub: 'sub-1',
            aud: testEnv.GOOGLE_CLIENT_ID,
            iss: 'https://accounts.google.com',
            email_verified: true,
          }),
        })
      ).rejects.toThrowError(/restricted to @aau\.edu\.et/i);

      const ok = await verifyGoogleIdToken('tok', {
        env: testEnv,
        verifyFn: async () => ({
          email: 'Student.One@AAU.EDU.ET',
          sub: 'google-sub-999',
          name: 'Student One',
          aud: testEnv.GOOGLE_CLIENT_ID,
          iss: 'https://accounts.google.com',
          hd: 'aau.edu.et',
          email_verified: true,
        }),
      });
      expect(ok).toEqual({
        email: 'student.one@aau.edu.et',
        googleSubject: 'google-sub-999',
        fullName: 'Student One',
      });
    });
  });

  describe('Gemini 3.5 Flash-Lite & File Search RAG', () => {
    it('rejects placeholder store IDs and calls models.generateContent with fileSearch tool + extracts citations', async () => {
      expect(isConfiguredStoreName('fileSearchStores/replace-with-store-id')).toBe(false);
      expect(isConfiguredStoreName('fileSearchStores/aau-kb-123')).toBe(true);

      const mockClient = {
        models: {
          generateContent: vi.fn().mockResolvedValue({
            text: 'Lost ID clearance requires a Campus Police report and payment receipt.',
            candidates: [
              {
                groundingMetadata: {
                  groundingChunks: [
                    {
                      retrievedContext: {
                        title: 'AAU Clearance Procedures Manual',
                        uri: 'fileSearchStores/aau-kb-123/documents/doc-1',
                        pageNumber: 4,
                      },
                    },
                    {
                      // Duplicate citation should be deduplicated
                      retrievedContext: {
                        title: 'AAU Clearance Procedures Manual',
                        uri: 'fileSearchStores/aau-kb-123/documents/doc-1',
                        pageNumber: 4,
                      },
                    },
                  ],
                },
              },
            ],
            usageMetadata: {
              promptTokenCount: 120,
              candidatesTokenCount: 24,
              totalTokenCount: 144,
            },
          }),
        },
      };

      const fakeEnv = {
        GEMINI_API_KEY: 'test-key-synthetic',
        GEMINI_MODEL: 'gemini-3.5-flash-lite',
        GEMINI_FILE_SEARCH_STORE: 'fileSearchStores/aau-kb-123',
      };

      const res = await generateGroundedAnswer(
        { questionText: 'What is required for Lost Student ID clearance?' },
        { env: fakeEnv, client: mockClient }
      );

      expect(mockClient.models.generateContent).toHaveBeenCalledTimes(1);
      const callArg = mockClient.models.generateContent.mock.calls[0][0];
      expect(callArg.model).toBe('gemini-3.5-flash-lite');
      expect(callArg.config.tools).toEqual([
        { fileSearch: { fileSearchStoreNames: ['fileSearchStores/aau-kb-123'] } },
      ]);
      expect(res.answerText).toMatch(/Campus Police/i);
      expect(res.citations).toHaveLength(1);
      expect(res.citations[0]).toEqual({
        title: 'AAU Clearance Procedures Manual',
        sourceReference: 'fileSearchStores/aau-kb-123/documents/doc-1',
        pageNumber: 4,
      });
      expect(res.totalTokens).toBe(144);
    });

    it('never fabricates citations when Gemini returns no grounding chunks', () => {
      expect(extractGroundings({ text: 'I cannot verify this.', candidates: [{}] })).toEqual([]);
    });

    it('reuses existing File Search store without creating duplicates', async () => {
      const mockClient = {
        fileSearchStores: {
          list: vi.fn().mockResolvedValue(
            (async function* () {
              yield {
                name: 'fileSearchStores/existing-store-7',
                displayName: 'AAU Clearance Knowledge Base',
                activeDocumentsCount: 2,
                sizeBytes: 4096,
              };
            })()
          ),
          create: vi.fn(),
        },
      };
      const fakeEnv = {
        GEMINI_API_KEY: 'test-key-synthetic',
        GEMINI_FILE_SEARCH_STORE: '',
      };

      const store = await ensureFileSearchStore(
        { displayName: 'AAU Clearance Knowledge Base', createIfMissing: true },
        { env: fakeEnv, client: mockClient }
      );
      expect(store.name).toBe('fileSearchStores/existing-store-7');
      expect(store.created).toBe(false);
      expect(mockClient.fileSearchStores.create).not.toHaveBeenCalled();
    });

    it('prevents duplicate indexing: skips INDEXED and polls existing operation when PROCESSING', async () => {
      const mockUpload = vi.fn();
      const mockPoll = vi.fn().mockResolvedValue({
        done: true,
        response: { documentName: 'fileSearchStores/s1/documents/d99' },
      });
      const mockGemini = {
        fileSearchStores: { uploadToFileSearchStore: mockUpload },
        operations: { get: mockPoll },
      };

      // Case 1: Already INDEXED -> skip completely
      const dbIndexed = {
        query: vi.fn().mockResolvedValueOnce([
          [
            {
              version_id: 10,
              approval_status: 'APPROVED',
              indexing_status: 'INDEXED',
              gemini_document_name: 'fileSearchStores/s1/documents/d10',
              stored_path: 'knowledge_document/a.pdf',
              mime_type: 'application/pdf',
            },
          ],
        ]),
      };
      const r1 = await indexKnowledgeVersion(10, { db: dbIndexed, geminiClient: mockGemini });
      expect(r1.skippedDuplicate).toBe(true);
      expect(mockUpload).not.toHaveBeenCalled();

      // Case 2: PROCESSING with existing operation -> poll instead of re-uploading
      const dbProcessing = {
        query: vi
          .fn()
          .mockResolvedValueOnce([
            [
              {
                version_id: 11,
                approval_status: 'APPROVED',
                indexing_status: 'PROCESSING',
                gemini_operation_name: 'operations/op-11',
                stored_path: 'knowledge_document/b.pdf',
                mime_type: 'application/pdf',
              },
            ],
          ])
          .mockResolvedValueOnce([{ affectedRows: 1 }]),
      };
      const r2 = await indexKnowledgeVersion(11, { db: dbProcessing, geminiClient: mockGemini });
      expect(r2.indexingStatus).toBe('INDEXED');
      expect(r2.documentName).toBe('fileSearchStores/s1/documents/d99');
      expect(mockUpload).not.toHaveBeenCalled();
      expect(mockPoll).toHaveBeenCalledTimes(1);
    });
  });

  describe('Railway Option A1 Single-Origin, Env Safety & Scheduler Lock', () => {
    it('fails fast in production for DEV_LOGIN_ENABLED=true or default SESSION_JWT_SECRET and supports Railway MYSQL* vars', () => {
      expect(() =>
        loadEnv({
          NODE_ENV: 'production',
          DEV_LOGIN_ENABLED: 'true',
          SESSION_JWT_SECRET: PROD_SECRET,
        })
      ).toThrowError(/DEV_LOGIN_ENABLED must be false/i);

      expect(() =>
        loadEnv({
          NODE_ENV: 'production',
          DEV_LOGIN_ENABLED: 'false',
          SESSION_JWT_SECRET: 'dev-only-secret-change-me-at-least-32-characters-long',
        })
      ).toThrowError(/unique production secret/i);

      const env = loadEnv({
        NODE_ENV: 'production',
        DEV_LOGIN_ENABLED: 'false',
        SESSION_JWT_SECRET: PROD_SECRET,
        EMAIL_MODE: 'resend',
        RESEND_API_KEY: 're_prod_test_key_123456',
        DB_HOST: '',
        DB_PORT: '',
        DB_USER: '',
        DB_NAME: '',
        MYSQLHOST: 'mysql.railway.internal',
        MYSQLPORT: '3307',
        MYSQLUSER: 'railway',
        MYSQLDATABASE: 'aau_prod',
      });
      expect(env.DB_HOST).toBe('mysql.railway.internal');
      expect(env.DB_PORT).toBe(3307);
      expect(env.DB_USER).toBe('railway');
      expect(env.DB_NAME).toBe('aau_prod');
      expect(env.serveFrontend).toBe(true);
    });

    it('sets GIS-compatible COOP header and serves SPA fallback while keeping /api/* JSON 404', async () => {
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aau-spa-'));
      await fs.writeFile(path.join(tmpDir, 'index.html'), '<!doctype html><html><body>AAU SPA</body></html>');

      try {
        const env = loadEnv({
          NODE_ENV: 'production',
          DEV_LOGIN_ENABLED: 'false',
          SESSION_JWT_SECRET: PROD_SECRET,
          EMAIL_MODE: 'resend',
          RESEND_API_KEY: 're_prod_test_key_123456',
          APP_BASE_URL: 'https://web-cms.app',
        });
        const app = createApp(env, { frontendDistDir: tmpDir });

        const spaRes = await request(app).get('/verify');
        expect(spaRes.status).toBe(200);
        expect(spaRes.text).toContain('AAU SPA');
        expect(spaRes.headers['cross-origin-opener-policy']).toBe('same-origin-allow-popups');

        const api404 = await request(app).get('/api/v1/does-not-exist');
        expect(api404.status).toBe(404);
        expect(api404.body.error.code).toBe('NOT_FOUND');
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    });

    it('skips scheduled sweep when MySQL advisory lock is already held', async () => {
      const fakeConn = {
        query: vi.fn().mockResolvedValueOnce([[{ acquired: 0 }]]),
        release: vi.fn(),
      };
      const fakeDb = { getConnection: vi.fn().mockResolvedValue(fakeConn) };

      const out = await runAllJobsWithLock({ db: fakeDb });
      expect(out).toEqual({ skipped: true, reason: 'DB_LOCK_HELD' });
      expect(fakeConn.release).toHaveBeenCalledTimes(1);
    });
  });

  describe('One-Time Audited System Admin Bootstrap', () => {
    it('rejects non-@aau.edu.et emails and refuses when an active System Admin already exists', async () => {
      await expect(
        bootstrapFirstSystemAdmin({ email: 'admin@gmail.com', fullName: 'Test Admin', dryRun: true })
      ).rejects.toThrowError(/exact @aau\.edu\.et/i);

      await expect(
        bootstrapFirstSystemAdmin({ email: 'admin@sub.aau.edu.et', fullName: 'Test Admin', dryRun: true })
      ).rejects.toThrowError(/exact @aau\.edu\.et/i);

      const dbWithExistingAdmin = {
        query: vi.fn().mockResolvedValueOnce([[{ user_id: 1, university_email: 'existing@aau.edu.et' }]]),
      };
      await expect(
        bootstrapFirstSystemAdmin(
          { email: 'new.admin@aau.edu.et', fullName: 'New Admin', dryRun: true },
          { db: dbWithExistingAdmin }
        )
      ).rejects.toThrowError(/already exists/i);
    });

    it('supports --dry-run with zero DB writes and executes live bootstrap in one transaction with audit_log', async () => {
      const dbDry = {
        query: vi
          .fn()
          .mockResolvedValueOnce([[]]) // no existing System Admin
          .mockResolvedValueOnce([[{ role_id: 14, default_title: 'System Administrator' }]])
          .mockResolvedValueOnce([[]]), // no existing user
      };
      const dryRes = await bootstrapFirstSystemAdmin(
        { email: 'First.Admin@AAU.EDU.ET', fullName: 'First Admin', dryRun: true },
        { db: dbDry }
      );
      expect(dryRes.dryRun).toBe(true);
      expect(dryRes.email).toBe('first.admin@aau.edu.et');
      expect(dryRes.action).toBe('CREATE_INVITED_USER_AND_ASSIGN_ROLE');
      expect(dbDry.query).toHaveBeenCalledTimes(3); // SELECTs only

      const txConn = {
        query: vi
          .fn()
          .mockResolvedValueOnce([[]]) // FOR UPDATE check
          .mockResolvedValueOnce([{ insertId: 42 }]) // INSERT user_account
          .mockResolvedValueOnce([{ insertId: 100 }]) // INSERT role_assignment
          .mockResolvedValueOnce([[{ last_seq: 0 }]]) // audit_log MAX seq
          .mockResolvedValueOnce([{ insertId: 1 }]), // INSERT audit_log
      };
      const dbLive = {
        query: vi
          .fn()
          .mockResolvedValueOnce([[]])
          .mockResolvedValueOnce([[{ role_id: 14, default_title: 'System Administrator' }]])
          .mockResolvedValueOnce([[]]),
      };
      const liveRes = await bootstrapFirstSystemAdmin(
        { email: 'first.admin@aau.edu.et', fullName: 'First Admin', dryRun: false },
        { db: dbLive, runInTx: (fn) => fn(txConn) }
      );
      expect(liveRes.dryRun).toBe(false);
      expect(liveRes.userId).toBe(42);
      expect(liveRes.roleCode).toBe('ROLE_SYSTEM_ADMIN');
      expect(liveRes.auditRef).toMatch(/^AUD-\d{4}-000001$/);
    });

    it('refuses to run demo seed script when NODE_ENV=production', async () => {
      const { runSeed } = await import('../../src/seed/run.js');
      const prevNodeEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        await expect(runSeed()).rejects.toThrowError(/Refusing to run demo seed script/i);
      } finally {
        if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = prevNodeEnv;
      }
    });
  });
});
