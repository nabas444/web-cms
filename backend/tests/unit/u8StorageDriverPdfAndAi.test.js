import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import { persistCompletionPdf, verifyStoredPdfHash } from '../../src/services/pdfService.js';
import { indexKnowledgeVersion } from '../../src/jobs/aiIndexingJob.js';

function createFakeS3() {
  const objects = new Map();
  const client = {
    send: vi.fn(async (cmd) => {
      const name = cmd.constructor?.name || '';
      if (name === 'PutObjectCommand') {
        objects.set(cmd.input.Key, Buffer.from(cmd.input.Body));
        return {};
      }
      if (name === 'GetObjectCommand') {
        const body = objects.get(cmd.input.Key);
        if (!body) throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' });
        return { Body: body };
      }
      return {};
    }),
  };
  return { objects, client };
}

describe('U8 — Completion PDFs and AI indexing honor STORAGE_DRIVER (s3, database, local)', () => {
  it('stores and verifies completion PDFs in S3 when STORAGE_DRIVER=s3 without touching local disk', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'u8-s3-'));
    const { objects, client } = createFakeS3();
    const s3Env = {
      STORAGE_DRIVER: 's3',
      STORAGE_DIR: tmpDir,
      S3_BUCKET: 'test-bucket',
    };
    const pdfBytes = Buffer.from('%PDF-1.4\ncompletion-s3-test\n%%EOF');
    const hash = crypto.createHash('sha256').update(pdfBytes).digest('hex');

    try {
      const relPath = await persistCompletionPdf(
        { requestId: 99, buffer: pdfBytes },
        { env: s3Env, s3Client: client }
      );
      expect(objects.has(relPath)).toBe(true);
      expect(client.send).toHaveBeenCalledTimes(1);

      // Must NOT exist on local disk
      await expect(fs.access(path.resolve(tmpDir, relPath))).rejects.toThrow();

      // Verify hash reads from S3
      const verified = await verifyStoredPdfHash(relPath, hash, {
        storageDriver: 's3',
        env: s3Env,
        s3Client: client,
      });
      expect(verified.integrity).toBe('HASH_OK');
      expect(Buffer.compare(verified.bytes, pdfBytes)).toBe(0);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('stores and verifies completion PDFs in MySQL blob table when STORAGE_DRIVER=database', async () => {
    const blobs = new Map();
    const mockDb = {
      query: vi.fn(async (sql, params = []) => {
        if (sql.includes('INSERT INTO stored_object_blob')) {
          blobs.set(params[0], Buffer.from(params[1]));
          return [{ affectedRows: 1 }];
        }
        if (sql.includes('FROM stored_object_blob')) {
          const buf = blobs.get(params[0]);
          return [buf ? [{ content: buf }] : []];
        }
        return [[]];
      }),
    };
    const dbEnv = { STORAGE_DRIVER: 'database', STORAGE_DIR: os.tmpdir() };
    const pdfBytes = Buffer.from('%PDF-1.4\ncompletion-db-test\n%%EOF');
    const hash = crypto.createHash('sha256').update(pdfBytes).digest('hex');

    const relPath = await persistCompletionPdf(
      { requestId: 101, buffer: pdfBytes },
      { env: dbEnv, db: mockDb }
    );
    expect(blobs.has(relPath)).toBe(true);

    const verified = await verifyStoredPdfHash(relPath, hash, {
      storageDriver: 'database',
      env: dbEnv,
      db: mockDb,
    });
    expect(verified.integrity).toBe('HASH_OK');
    expect(Buffer.compare(verified.bytes, pdfBytes)).toBe(0);
  });

  it('indexes an S3-stored knowledge document by fetching bytes via storage driver into a cleaned temp file', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'u8-ai-'));
    const { objects, client: s3Client } = createFakeS3();
    const s3Key = 'knowledge_document/policy-v1.pdf';
    const docBytes = Buffer.from('%PDF-1.4\nAAU policy text\n%%EOF');
    objects.set(s3Key, docBytes);

    let capturedUploadFilePath = null;
    let uploadedBytesAtCallTime = null;

    const fakeGemini = {
      fileSearchStores: {
        uploadToFileSearchStore: vi.fn(async ({ file }) => {
          capturedUploadFilePath = file;
          uploadedBytesAtCallTime = await fs.readFile(file);
          return { done: true, response: { documentName: 'fileSearchStores/s/documents/doc-s3' } };
        }),
      },
    };

    const mockDb = {
      query: vi.fn(async (sql) => {
        if (sql.includes('FROM knowledge_document_version kdv')) {
          return [[
            {
              version_id: 5,
              document_id: 1,
              original_file_id: 42,
              file_id: 42,
              display_name: 'AAU Policy (v1)',
              stored_path: s3Key,
              storage_driver: 's3',
              mime_type: 'application/pdf',
              original_name: 'policy.pdf',
              approval_status: 'APPROVED',
              indexing_status: 'UPLOADED',
              gemini_document_name: null,
              gemini_operation_name: null,
            },
          ]];
        }
        return [{ affectedRows: 1 }];
      }),
    };

    try {
      const res = await indexKnowledgeVersion(5, {
        db: mockDb,
        env: {
          STORAGE_DRIVER: 's3',
          STORAGE_DIR: tmpDir,
          S3_BUCKET: 'test-bucket',
          GEMINI_API_KEY: 'test-gemini-key-12345',
          GEMINI_FILE_SEARCH_STORE: 'fileSearchStores/test-store-123',
        },
        geminiClient: fakeGemini,
        s3Client,
      });

      expect(res.indexingStatus).toBe('INDEXED');
      expect(uploadedBytesAtCallTime).toBeTruthy();
      expect(Buffer.compare(uploadedBytesAtCallTime, docBytes)).toBe(0);
      // Temp file must be deleted after indexing
      expect(capturedUploadFilePath).toBeTruthy();
      await expect(fs.access(capturedUploadFilePath)).rejects.toThrow();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
