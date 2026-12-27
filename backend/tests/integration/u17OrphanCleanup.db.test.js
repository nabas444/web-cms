import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { getPool, closePool } from '../../src/db/pool.js';
import {
  getStorageSummaryAndOrphans,
  cleanupOrphanedBucketObjects,
} from '../../src/services/fileStorage.js';
import { isDatabaseAvailable, ensureSeededTestDatabase } from '../helpers/dbTestHelper.js';

const dbReady = await isDatabaseAvailable();

describe.skipIf(!dbReady)('U17: Storage orphan summary & cleanup uses real schema and protects all live files (DB)', () => {
  const insertedFileIds = [];
  let insertedCompDocId = null;

  beforeAll(async () => {
    await ensureSeededTestDatabase();
  });

  afterAll(async () => {
    const pool = getPool();
    if (insertedCompDocId) {
      await pool.query('DELETE FROM completion_document WHERE document_id = ?', [insertedCompDocId]).catch(() => {});
    }
    if (insertedFileIds.length > 0) {
      await pool.query('DELETE FROM uploaded_file WHERE file_id IN (?)', [insertedFileIds]).catch(() => {});
    }
    await closePool();
  });

  it('queries completion_document (not missing completion_record) and never deletes live photos, docs, or PDFs', async () => {
    const pool = getPool();
    const [[user]] = await pool.query('SELECT user_id FROM user_account LIMIT 1');
    const [[reqRow]] = await pool.query(
      `SELECT cr.request_id
         FROM clearance_request cr
         LEFT JOIN completion_document cd ON cd.request_id = cr.request_id
        WHERE cd.document_id IS NULL
        LIMIT 1`
    );

    const livePhotoKey = `user_photo/u17-live-${Date.now()}.webp`;
    const liveReceiptKey = `payment_evidence/u17-live-${Date.now()}.png`;
    const livePdfKey = `pdfs/u17-live-${Date.now()}.pdf`;
    const oldOrphanKey = `user_photo/u17-old-orphan-${Date.now()}.webp`;
    const recentOrphanKey = `user_photo/u17-recent-orphan-${Date.now()}.webp`;

    const [f1] = await pool.query(
      `INSERT INTO uploaded_file
         (purpose, uploaded_by, original_name, stored_path, storage_driver, mime_type, size_bytes, checksum_sha256, version_no, is_current)
       VALUES ('USER_PHOTO', ?, 'live.webp', ?, 's3', 'image/webp', 1200, ?, 1, 1)`,
      [user.user_id, livePhotoKey, 'a'.repeat(64)]
    );
    insertedFileIds.push(Number(f1.insertId));

    const [f2] = await pool.query(
      `INSERT INTO uploaded_file
         (purpose, uploaded_by, original_name, stored_path, storage_driver, mime_type, size_bytes, checksum_sha256, version_no, is_current)
       VALUES ('PAYMENT_EVIDENCE', ?, 'receipt.png', ?, 's3', 'image/png', 2400, ?, 1, 1)`,
      [user.user_id, liveReceiptKey, 'b'.repeat(64)]
    );
    insertedFileIds.push(Number(f2.insertId));

    if (reqRow) {
      const [cdIns] = await pool.query(
        `INSERT INTO completion_document
           (request_id, pdf_path, storage_driver, pdf_hash, qr_token, template_version, snapshot)
         VALUES (?, ?, 's3', ?, ?, 'v1', JSON_OBJECT('referenceNo', '2026-UG-999999'))`,
        [reqRow.request_id, livePdfKey, 'c'.repeat(64), `u17-qr-${Date.now()}`]
      );
      insertedCompDocId = Number(cdIns.insertId);
    }

    const nowMs = Date.now();
    const twoHoursAgo = new Date(nowMs - 2 * 3600_000);
    const fiveMinAgo = new Date(nowMs - 5 * 60_000);

    const bucketObjects = new Map([
      [livePhotoKey, { Key: livePhotoKey, Size: 1200, LastModified: twoHoursAgo }],
      [liveReceiptKey, { Key: liveReceiptKey, Size: 2400, LastModified: twoHoursAgo }],
      ...(reqRow ? [[livePdfKey, { Key: livePdfKey, Size: 8000, LastModified: twoHoursAgo }]] : []),
      [oldOrphanKey, { Key: oldOrphanKey, Size: 500, LastModified: twoHoursAgo }],
      [recentOrphanKey, { Key: recentOrphanKey, Size: 500, LastModified: fiveMinAgo }],
    ]);

    const fakeS3 = {
      send: vi.fn(async (cmd) => {
        const name = cmd.constructor?.name || '';
        if (name === 'ListObjectsV2Command') {
          return { Contents: [...bucketObjects.values()], IsTruncated: false };
        }
        if (name === 'DeleteObjectCommand') {
          bucketObjects.delete(cmd.input.Key);
          return {};
        }
        return {};
      }),
    };

    const s3Env = {
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'u17-test-bucket',
      STORAGE_QUOTA_MB: 100,
    };

    const summary = await getStorageSummaryAndOrphans({ db: pool, env: s3Env, s3Client: fakeS3 });
    const orphanKeys = summary.orphans.map((o) => o.key);
    expect(orphanKeys).toContain(oldOrphanKey);
    expect(orphanKeys).toContain(recentOrphanKey);
    expect(orphanKeys).not.toContain(livePhotoKey);
    expect(orphanKeys).not.toContain(liveReceiptKey);
    if (reqRow) {
      expect(orphanKeys).not.toContain(livePdfKey);
    }

    // Dry run deletes nothing
    const dryRes = await cleanupOrphanedBucketObjects({
      db: pool,
      env: s3Env,
      s3Client: fakeS3,
      nowMs,
      dryRun: true,
    });
    expect(dryRes.deletedCount).toBe(0);
    expect(dryRes.wouldDeleteCount).toBe(1);
    expect(bucketObjects.has(oldOrphanKey)).toBe(true);

    // Live cleanup deletes ONLY oldOrphanKey; all live files + recent orphan survive
    const cleanRes = await cleanupOrphanedBucketObjects({
      db: pool,
      env: s3Env,
      s3Client: fakeS3,
      nowMs,
    });
    expect(cleanRes.deletedCount).toBe(1);
    expect(cleanRes.deletedKeys).toEqual([oldOrphanKey]);
    expect(cleanRes.skippedRecentCount).toBe(1);
    expect(bucketObjects.has(livePhotoKey)).toBe(true);
    expect(bucketObjects.has(liveReceiptKey)).toBe(true);
    if (reqRow) {
      expect(bucketObjects.has(livePdfKey)).toBe(true);
    }
    expect(bucketObjects.has(recentOrphanKey)).toBe(true);
    expect(bucketObjects.has(oldOrphanKey)).toBe(false);
  });
});
