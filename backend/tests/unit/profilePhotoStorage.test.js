import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import {
  detectImageMimeFromMagicBytes,
  MAX_PROCESSED_PHOTO_BYTES,
  processProfilePhoto,
} from '../../src/services/imageProcessor.js';
import {
  cleanupOrphanedBucketObjects,
  computeSha256,
  deleteStoredFile,
  getStorageSummaryAndOrphans,
  readStoredFileBytes,
  saveUploadedFile,
} from '../../src/services/fileStorage.js';
import { loadAuthorizedFile } from '../../src/modules/files/service.js';

function createInMemoryS3Mock() {
  const objects = new Map();
  return {
    objects,
    client: {
      send: vi.fn(async (cmd) => {
        const name = cmd.constructor.name;
        if (name === 'PutObjectCommand') {
          objects.set(cmd.input.Key, {
            body: Buffer.from(cmd.input.Body),
            contentType: cmd.input.ContentType,
            lastModified: new Date(),
          });
          return {};
        }
        if (name === 'GetObjectCommand') {
          const hit = objects.get(cmd.input.Key);
          if (!hit) {
            const err = new Error('NoSuchKey');
            err.name = 'NoSuchKey';
            throw err;
          }
          return {
            Body: {
              transformToByteArray: async () => new Uint8Array(hit.body),
            },
          };
        }
        if (name === 'DeleteObjectCommand') {
          objects.delete(cmd.input.Key);
          return {};
        }
        if (name === 'ListObjectsV2Command') {
          return {
            IsTruncated: false,
            Contents: [...objects.entries()].map(([Key, val]) => ({
              Key,
              Size: val.body.length,
              LastModified: val.lastModified,
            })),
          };
        }
        throw new Error(`Unexpected S3 command: ${name}`);
      }),
    },
  };
}

describe('Fix 5: Profile Photo Processing, S3/Local Storage Coexistence & Visibility Policy', () => {
  it('validates real magic bytes, rejects fake extensions and oversized files, and resizes to <=512px WebP <300KB', async () => {
    const pngBuf = await sharp({
      create: { width: 900, height: 700, channels: 3, background: { r: 16, g: 71, b: 154 } },
    })
      .png()
      .toBuffer();

    expect(detectImageMimeFromMagicBytes(pngBuf)).toBe('image/png');

    const processed = await processProfilePhoto(pngBuf);
    expect(processed.mimeType).toBe('image/webp');
    expect(processed.sizeBytes).toBeLessThanOrEqual(MAX_PROCESSED_PHOTO_BYTES);
    const meta = await sharp(processed.buffer).metadata();
    expect(meta.width).toBeLessThanOrEqual(512);
    expect(meta.height).toBeLessThanOrEqual(512);

    // Fake .jpg (plain text / SVG / PDF bytes) rejected with 415
    const fakeJpg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(detectImageMimeFromMagicBytes(fakeJpg)).toBeNull();
    await expect(processProfilePhoto(fakeJpg)).rejects.toMatchObject({
      status: 415,
      code: 'UNSUPPORTED_FILE_TYPE',
    });

    // Oversized (> 2 MB) rejected with 413
    const hugeBuf = Buffer.alloc(2 * 1024 * 1024 + 100, 0xff);
    await expect(processProfilePhoto(hugeBuf)).rejects.toMatchObject({
      status: 413,
      code: 'FILE_TOO_LARGE',
    });
  });

  it('keeps STORAGE_DRIVER=local working in production and only fails startup when STORAGE_DRIVER=s3 misses credentials', () => {
    const validProdSecret = 'a-very-strong-unique-production-session-secret-64-chars-minimum-12345';

    // Local fallback remains safe in production
    const localProd = loadEnv({
      NODE_ENV: 'production',
      DEV_LOGIN_ENABLED: 'false',
      SESSION_JWT_SECRET: validProdSecret,
      EMAIL_MODE: 'resend',
      RESEND_API_KEY: 're_test_valid_key',
      STORAGE_DRIVER: 'local',
      STORAGE_DIR: '/app/storage',
    });
    expect(localProd.STORAGE_DRIVER).toBe('local');

    // Explicit s3 without credentials fails fast
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DEV_LOGIN_ENABLED: 'false',
        SESSION_JWT_SECRET: validProdSecret,
        EMAIL_MODE: 'resend',
        RESEND_API_KEY: 're_test_valid_key',
        STORAGE_DRIVER: 's3',
        S3_BUCKET: '',
        S3_ENDPOINT: '',
        S3_ACCESS_KEY_ID: '',
        S3_SECRET_ACCESS_KEY: '',
      })
    ).toThrow(/STORAGE_DRIVER=s3 requires missing environment variable/i);
  });

  it('proves (1) S3 photo survives local dir wipe/redeploy and (2) pre-existing local-volume file still loads after switching to S3', async () => {
    const tmpLocalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aau-fix5-vol-'));
    const s3 = createInMemoryS3Mock();
    const mockDb = {
      query: vi.fn(async () => [{ insertId: 101, affectedRows: 1 }]),
    };

    try {
      // (2) Save an existing file on the local volume BEFORE switching to s3
      const localBytes = Buffer.from('existing-local-volume-pdf-bytes');
      const localEnv = loadEnv({ STORAGE_DRIVER: 'local', STORAGE_DIR: tmpLocalDir });
      const savedLocal = await saveUploadedFile(
        {
          purpose: 'SUPPORTING_DOCUMENT',
          uploadedBy: 1,
          originalName: 'doc.pdf',
          mimeType: 'application/pdf',
          buffer: localBytes,
        },
        { db: mockDb, env: localEnv }
      );
      expect(savedLocal.storageDriver).toBe('local');

      // Switch to S3 driver
      const s3Env = loadEnv({
        STORAGE_DRIVER: 's3',
        STORAGE_DIR: tmpLocalDir,
        S3_BUCKET: 'aau-private-bucket',
        S3_ENDPOINT: 'https://t3.storageapi.dev',
        S3_REGION: 'auto',
        S3_ACCESS_KEY_ID: 'key-id',
        S3_SECRET_ACCESS_KEY: 'secret-key',
      });

      // (1) Upload a photo after switching to s3
      const photoBytes = await sharp({
        create: { width: 120, height: 120, channels: 3, background: { r: 2, g: 72, b: 210 } },
      })
        .webp()
        .toBuffer();
      const savedS3 = await saveUploadedFile(
        {
          purpose: 'USER_PHOTO',
          uploadedBy: 10,
          originalName: 'avatar-10.webp',
          mimeType: 'image/webp',
          buffer: photoBytes,
        },
        { db: mockDb, env: s3Env, s3Client: s3.client }
      );
      expect(savedS3.storageDriver).toBe('s3');
      expect(s3.objects.has(savedS3.storedPath)).toBe(true);

      // Existing local volume file STILL loads when env is now STORAGE_DRIVER=s3
      const readBackLocal = await readStoredFileBytes(
        { file_id: savedLocal.fileId, stored_path: savedLocal.storedPath, storage_driver: 'local' },
        { db: mockDb, env: s3Env, s3Client: s3.client }
      );
      expect(computeSha256(readBackLocal)).toBe(computeSha256(localBytes));

      // Simulate container redeploy (completely different/empty local STORAGE_DIR) -> S3 photo STILL loads
      const emptyPostRedeployEnv = { ...s3Env, STORAGE_DIR: path.join(tmpLocalDir, 'nonexistent-fresh-container') };
      const readBackS3 = await readStoredFileBytes(
        { file_id: savedS3.fileId, stored_path: savedS3.storedPath, storage_driver: 's3' },
        { db: mockDb, env: emptyPostRedeployEnv, s3Client: s3.client }
      );
      expect(computeSha256(readBackS3)).toBe(computeSha256(photoBytes));

      // Replacing / removing deletes the backing S3 object
      await deleteStoredFile(
        { file_id: savedS3.fileId, stored_path: savedS3.storedPath, storage_driver: 's3' },
        { db: mockDb, env: s3Env, s3Client: s3.client }
      );
      expect(s3.objects.has(savedS3.storedPath)).toBe(false);
    } finally {
      await fs.rm(tmpLocalDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('enforces Photo Visibility Policy across Student, Officer, College Admin, and System Admin', async () => {
    const photoRow = {
      file_id: 500,
      purpose: 'USER_PHOTO',
      stored_path: 'user_photo/avatar-10.webp',
      storage_driver: 's3',
      mime_type: 'image/webp',
      original_name: 'avatar-10.webp',
      deleted_at: null,
    };
    const fakeBytes = Buffer.from('webp-bytes');
    const baseDeps = {
      findFileWithRequest: async () => photoRow,
      findPhotoOwnerScope: async () => ({ userId: 10, isSystemAdmin: false, collegeIds: [1] }),
      readStoredFileBytes: async () => fakeBytes,
      officeHasTaskForStudent: async (officeIds, studentId) =>
        officeIds.includes(77) && studentId === 10,
    };

    // 1. Owner (Student #10) -> allowed
    const own = await loadAuthorizedFile(
      500,
      { userId: 10, roleCodes: [ROLE_CODE.STUDENT], assignments: [] },
      baseDeps
    );
    expect(own.bytes).toEqual(fakeBytes);

    // 2. Another Student (#11) -> 404
    await expect(
      loadAuthorizedFile(500, { userId: 11, roleCodes: [ROLE_CODE.STUDENT], assignments: [] }, baseDeps)
    ).rejects.toMatchObject({ status: 404 });

    // 3. System Admin -> allowed for USER_PHOTO
    const sys = await loadAuthorizedFile(
      500,
      { userId: 1, roleCodes: [ROLE_CODE.SYSTEM_ADMIN], assignments: [] },
      baseDeps
    );
    expect(sys.bytes).toEqual(fakeBytes);

    // 4. College Admin of college #1 -> allowed; College Admin of college #2 -> 404
    const ownCa = await loadAuthorizedFile(
      500,
      { userId: 2, roleCodes: [ROLE_CODE.COLLEGE_ADMIN], primaryAssignment: { college_id: 1 }, assignments: [] },
      baseDeps
    );
    expect(ownCa.bytes).toEqual(fakeBytes);

    await expect(
      loadAuthorizedFile(
        500,
        { userId: 3, roleCodes: [ROLE_CODE.COLLEGE_ADMIN], primaryAssignment: { college_id: 2 }, assignments: [] },
        baseDeps
      )
    ).rejects.toMatchObject({ status: 404 });

    // 5. Officer assigned to student's task (office #77) -> allowed; unrelated officer (#88) -> 404
    const assignedOff = await loadAuthorizedFile(
      500,
      { userId: 4, roleCodes: [ROLE_CODE.DEPARTMENT_OFFICER], assignments: [{ office_id: 77 }] },
      baseDeps
    );
    expect(assignedOff.bytes).toEqual(fakeBytes);

    await expect(
      loadAuthorizedFile(
        500,
        { userId: 5, roleCodes: [ROLE_CODE.LIBRARY_OFFICER], assignments: [{ office_id: 88 }] },
        baseDeps
      )
    ).rejects.toMatchObject({ status: 404 });

    // 6. System Admin is STILL blocked (404) from private PAYMENT_EVIDENCE files
    await expect(
      loadAuthorizedFile(
        501,
        { userId: 1, roleCodes: [ROLE_CODE.SYSTEM_ADMIN], assignments: [] },
        {
          ...baseDeps,
          findFileWithRequest: async () => ({
            ...photoRow,
            file_id: 501,
            purpose: 'PAYMENT_EVIDENCE',
            request_id: 9,
            student_id: 10,
          }),
        }
      )
    ).rejects.toMatchObject({ status: 404 });
  });

  it('reports storage usage with 80% warning and safely cleans only old unreferenced S3 orphans', async () => {
    const s3 = createInMemoryS3Mock();
    const oldTime = new Date(Date.now() - 2 * 3600_000);
    const recentTime = new Date(Date.now() - 5 * 60_000);
    s3.objects.set('user_photo/live.webp', { body: Buffer.alloc(100), lastModified: oldTime });
    s3.objects.set('user_photo/old-orphan.webp', { body: Buffer.alloc(200), lastModified: oldTime });
    s3.objects.set('user_photo/recent-orphan.webp', { body: Buffer.alloc(300), lastModified: recentTime });

    const s3Env = loadEnv({
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'aau-private-bucket',
      S3_ENDPOINT: 'https://t3.storageapi.dev',
      S3_REGION: 'auto',
      S3_ACCESS_KEY_ID: 'key-id',
      S3_SECRET_ACCESS_KEY: 'secret-key',
      STORAGE_QUOTA_MB: 10,
    });

    const mockDb = {
      query: vi.fn(async (sql) => {
        if (sql.includes('GROUP BY purpose')) {
          // 8.5 MB of 10 MB = 85% -> nearQuota: true
          return [[{ purpose: 'USER_PHOTO', storage_driver: 's3', file_count: 1, total_bytes: 8.5 * 1024 * 1024 }]];
        }
        if (sql.includes('FROM uploaded_file')) {
          return [[{ stored_path: 'user_photo/live.webp' }]];
        }
        return [[]];
      }),
    };

    const summary = await getStorageSummaryAndOrphans({ db: mockDb, env: s3Env, s3Client: s3.client });
    expect(summary.nearQuota).toBe(true);
    expect(summary.usedPct).toBe(85);
    expect(summary.orphanCount).toBe(2);

    const cleaned = await cleanupOrphanedBucketObjects({ db: mockDb, env: s3Env, s3Client: s3.client });
    expect(cleaned.deletedCount).toBe(1);
    expect(cleaned.deletedKeys).toEqual(['user_photo/old-orphan.webp']);
    expect(cleaned.skippedRecentCount).toBe(1);
    expect(s3.objects.has('user_photo/live.webp')).toBe(true);
    expect(s3.objects.has('user_photo/old-orphan.webp')).toBe(false);
    expect(s3.objects.has('user_photo/recent-orphan.webp')).toBe(true);
  });
});
