import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getEnv } from '../config/env.js';
import { getPool } from '../db/pool.js';
import { logger } from '../config/logger.js';
import { toMysqlDatetime } from '../utils/dates.js';

let cachedS3Client = null;
let cachedS3Key = null;

/**
 * Creates (or reuses) a private S3-compatible client (Railway Storage Buckets / Cloudflare R2).
 * Never logs or exposes access keys.
 */
export function getS3Client(env = getEnv()) {
  const key = `${env.S3_ENDPOINT}|${env.S3_REGION}|${env.S3_BUCKET}|${env.s3ForcePathStyle}`;
  if (cachedS3Client && cachedS3Key === key) {
    return cachedS3Client;
  }
  cachedS3Client = new S3Client({
    region: env.S3_REGION || 'auto',
    endpoint: env.S3_ENDPOINT || undefined,
    forcePathStyle: Boolean(env.s3ForcePathStyle),
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    },
  });
  cachedS3Key = key;
  return cachedS3Client;
}

async function streamToBuffer(body) {
  if (!body) return Buffer.alloc(0);
  if (Buffer.isBuffer(body)) return body;
  if (typeof body.transformToByteArray === 'function') {
    return Buffer.from(await body.transformToByteArray());
  }
  const chunks = [];
  for await (const chunk of body) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/**
 * Durable file storage adapter behind one interface (local volume, database blob, or private S3 bucket).
 * Designed so profile photos now — and completion PDFs, supporting documents, and payment evidence
 * in Fix 13 — all share the exact same S3-compatible storage driver.
 * Never imports Express.
 */
export function computeSha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function sanitizeFilename(name = 'upload') {
  return path.basename(name).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 180) || 'upload';
}

/**
 * Generic object writer honoring STORAGE_DRIVER ('s3' | 'database' | 'local').
 * Used by completion PDFs and any non-uploaded_file artifacts so they never bypass storage config.
 */
export async function putStorageObject(
  relPath,
  buffer,
  {
    mimeType = 'application/octet-stream',
    metadata = {},
    env = getEnv(),
    s3Client = null,
    db = null,
  } = {}
) {
  const driver = env.STORAGE_DRIVER || 'local';
  if (driver === 's3') {
    const client = s3Client || getS3Client(env);
    await client.send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: relPath,
        Body: buffer,
        ContentType: mimeType,
        Metadata: metadata,
      })
    );
    return { relPath, storageDriver: 's3' };
  }

  if (driver === 'database') {
    const pool = db || getPool();
    await pool.query(
      `INSERT INTO stored_object_blob (object_key, content)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE content = VALUES(content)`,
      [relPath, buffer]
    );
    return { relPath, storageDriver: 'database' };
  }

  const absPath = path.resolve(env.STORAGE_DIR, relPath);
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  await fs.writeFile(absPath, buffer);
  return { relPath, storageDriver: 'local' };
}

/**
 * Generic object reader honoring the record's own `storageDriver` (falling back to env.STORAGE_DRIVER).
 */
export async function getStorageObjectBytes(
  relPath,
  { storageDriver = null, env = getEnv(), s3Client = null, db = null } = {}
) {
  const driver = storageDriver || env.STORAGE_DRIVER || 'local';
  if (driver === 's3') {
    const client = s3Client || getS3Client(env);
    const out = await client.send(
      new GetObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: relPath,
      })
    );
    return streamToBuffer(out.Body);
  }

  if (driver === 'database') {
    const pool = db || getPool();
    const [[blob]] = await pool.query(
      'SELECT content FROM stored_object_blob WHERE object_key = ? LIMIT 1',
      [relPath]
    );
    if (!blob?.content) {
      throw Object.assign(new Error('Stored object blob not found'), { code: 'ENOENT' });
    }
    return Buffer.isBuffer(blob.content) ? blob.content : Buffer.from(blob.content);
  }

  const absPath = path.resolve(env.STORAGE_DIR, relPath);
  return fs.readFile(absPath);
}

export async function saveUploadedFile(
  {
    purpose,
    requestId = null,
    paymentId = null,
    requirementKey = null,
    uploadedBy,
    originalName,
    mimeType,
    buffer,
    replacesFileId = null,
  },
  { db = getPool(), env = getEnv(), s3Client = null } = {}
) {
  const checksum = computeSha256(buffer);
  const safeName = sanitizeFilename(originalName);
  const uniqueName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safeName}`;
  const subdir = purpose.toLowerCase();
  const relPath = path.posix.join(subdir, uniqueName);
  const driver = env.STORAGE_DRIVER || 'local';

  let versionNo = 1;
  if (replacesFileId) {
    const [[prev]] = await db.query(
      'SELECT version_no FROM uploaded_file WHERE file_id = ? LIMIT 1',
      [replacesFileId]
    );
    if (prev) versionNo = Number(prev.version_no) + 1;
    await db.query('UPDATE uploaded_file SET is_current = 0 WHERE file_id = ?', [replacesFileId]);
  }

  if (driver === 's3') {
    const client = s3Client || getS3Client(env);
    await client.send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: relPath,
        Body: buffer,
        ContentType: mimeType,
        Metadata: {
          sha256: checksum,
          purpose: String(purpose).toLowerCase(),
        },
      })
    );
  } else if (driver === 'local') {
    const absDir = path.resolve(env.STORAGE_DIR, subdir);
    await fs.mkdir(absDir, { recursive: true });
    await fs.writeFile(path.join(absDir, uniqueName), buffer);
  }

  let res;
  try {
    [res] = await db.query(
      `INSERT INTO uploaded_file
         (purpose, request_id, payment_id, requirement_key, uploaded_by, original_name,
          stored_path, storage_driver, mime_type, size_bytes, checksum_sha256, version_no, replaces_file_id, is_current)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        purpose,
        requestId,
        paymentId,
        requirementKey,
        uploadedBy,
        safeName,
        relPath,
        driver,
        mimeType,
        buffer.length,
        checksum,
        versionNo,
        replacesFileId,
      ]
    );
  } catch (err) {
    if (err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
    [res] = await db.query(
      `INSERT INTO uploaded_file
         (purpose, request_id, payment_id, requirement_key, uploaded_by, original_name,
          stored_path, mime_type, size_bytes, checksum_sha256, version_no, replaces_file_id, is_current)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        purpose,
        requestId,
        paymentId,
        requirementKey,
        uploadedBy,
        safeName,
        relPath,
        mimeType,
        buffer.length,
        checksum,
        versionNo,
        replacesFileId,
      ]
    );
  }

  const fileId = Number(res.insertId);
  if (driver === 'database') {
    await db.query(
      'INSERT INTO stored_file_blob (file_id, content) VALUES (?, ?)',
      [fileId, buffer]
    );
  }

  return {
    fileId,
    originalName: safeName,
    storedPath: relPath,
    storageDriver: driver,
    mimeType,
    sizeBytes: buffer.length,
    checksumSha256: checksum,
    versionNo,
    isCurrent: true,
    url: `/api/v1/files/${fileId}`,
  };
}

/**
 * Reads stored bytes using the file row's own `storage_driver` (falling back to env.STORAGE_DRIVER).
 * This ensures files saved on the mounted local Railway Volume before switching to S3
 * continue to load seamlessly after STORAGE_DRIVER=s3 is enabled.
 */
export async function readStoredFileBytes(
  fileRow,
  { db = getPool(), env = getEnv(), s3Client = null } = {}
) {
  const driver = fileRow.storage_driver || env.STORAGE_DRIVER || 'local';

  if (driver === 's3') {
    const client = s3Client || getS3Client(env);
    const out = await client.send(
      new GetObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: fileRow.stored_path,
      })
    );
    return streamToBuffer(out.Body);
  }

  if (driver === 'database') {
    const [[blob]] = await db.query(
      'SELECT content FROM stored_file_blob WHERE file_id = ? LIMIT 1',
      [fileRow.file_id]
    );
    if (blob?.content) return blob.content;
  }

  const absPath = path.resolve(env.STORAGE_DIR, fileRow.stored_path);
  return fs.readFile(absPath);
}

/**
 * Deletes an unused stored file (e.g., replaced or removed profile photo) from its backing store
 * and marks the uploaded_file row non-current + deleted_at.
 */
export async function deleteStoredFile(
  fileRow,
  { db = getPool(), env = getEnv(), s3Client = null } = {}
) {
  if (!fileRow) return { deleted: false };
  const driver = fileRow.storage_driver || env.STORAGE_DRIVER || 'local';

  try {
    if (driver === 's3' && fileRow.stored_path) {
      const client = s3Client || getS3Client(env);
      await client.send(
        new DeleteObjectCommand({
          Bucket: env.S3_BUCKET,
          Key: fileRow.stored_path,
        })
      );
    } else if (driver === 'local' && fileRow.stored_path) {
      const absPath = path.resolve(env.STORAGE_DIR, fileRow.stored_path);
      await fs.unlink(absPath).catch((err) => {
        if (err?.code !== 'ENOENT') throw err;
      });
    } else if (driver === 'database' && fileRow.file_id) {
      await db.query('DELETE FROM stored_file_blob WHERE file_id = ?', [fileRow.file_id]);
    }
  } catch (err) {
    logger.warn('Failed to delete backing stored object', {
      fileId: fileRow.file_id ?? null,
      driver,
      code: err?.code || err?.name || null,
    });
  }

  if (db && fileRow.file_id) {
    try {
      await db.query(
        'UPDATE uploaded_file SET is_current = 0, deleted_at = ? WHERE file_id = ?',
        [toMysqlDatetime(new Date()), fileRow.file_id]
      );
    } catch (err) {
      if (err?.code === 'ER_BAD_FIELD_ERROR') {
        await db.query('UPDATE uploaded_file SET is_current = 0 WHERE file_id = ?', [
          fileRow.file_id,
        ]);
      } else {
        throw err;
      }
    }
  }

  return { deleted: true, fileId: Number(fileRow.file_id) };
}

/**
 * Lists S3 bucket objects (capped safely for 0.5 GB RAM) and compares them against
 * active uploaded_file & completion_record rows to report total usage, 80% warning, and orphans.
 */
export async function getStorageSummaryAndOrphans({
  db = getPool(),
  env = getEnv(),
  s3Client = null,
} = {}) {
  const quotaBytes = Number(env.STORAGE_QUOTA_MB ?? 4096) * 1024 * 1024;
  const [purposeRows] = await db.query(
    `SELECT purpose, COALESCE(storage_driver, 'local') AS storage_driver,
            COUNT(*) AS file_count, COALESCE(SUM(size_bytes), 0) AS total_bytes
       FROM uploaded_file
      WHERE deleted_at IS NULL
      GROUP BY purpose, storage_driver`
  );

  let totalBytes = 0;
  let totalFiles = 0;
  const byPurpose = [];
  for (const r of purposeRows) {
    const bytes = Number(r.total_bytes ?? 0);
    const count = Number(r.file_count ?? 0);
    totalBytes += bytes;
    totalFiles += count;
    byPurpose.push({
      purpose: r.purpose,
      storageDriver: r.storage_driver,
      fileCount: count,
      totalBytes: bytes,
    });
  }

  const usedPct = quotaBytes > 0 ? Math.round((totalBytes / quotaBytes) * 1000) / 10 : 0;
  const nearQuota = usedPct >= 80;

  let orphans = [];
  let bucketChecked = false;
  if (env.STORAGE_DRIVER === 's3') {
    // Collect EVERY live object key from all file-referencing tables so live files can NEVER be deleted.
    const [activeFileRows] = await db.query(
      'SELECT stored_path FROM uploaded_file WHERE deleted_at IS NULL AND stored_path IS NOT NULL'
    );
    const [photoRefRows] = await db.query(
      `SELECT uf.stored_path
         FROM user_account u
         JOIN uploaded_file uf ON uf.file_id = u.photo_file_id
        WHERE uf.stored_path IS NOT NULL`
    );
    const [knowledgeRefRows] = await db.query(
      `SELECT uf.stored_path
         FROM knowledge_document_version kdv
         JOIN uploaded_file uf ON uf.file_id = kdv.original_file_id
        WHERE uf.stored_path IS NOT NULL`
    );
    const [pdfRows] = await db.query(
      'SELECT pdf_path FROM completion_document WHERE pdf_path IS NOT NULL'
    );
    const referenced = new Set([
      ...activeFileRows.map((r) => r.stored_path),
      ...photoRefRows.map((r) => r.stored_path),
      ...knowledgeRefRows.map((r) => r.stored_path),
      ...pdfRows.map((r) => r.pdf_path),
    ]);

    const client = s3Client || getS3Client(env);
    let continuationToken = undefined;
    let pages = 0;
    do {
      const list = await client.send(
        new ListObjectsV2Command({
          Bucket: env.S3_BUCKET,
          MaxKeys: 500,
          ContinuationToken: continuationToken,
        })
      );
      for (const obj of list.Contents || []) {
        if (obj.Key && !referenced.has(obj.Key)) {
          orphans.push({
            key: obj.Key,
            sizeBytes: Number(obj.Size ?? 0),
            lastModified: obj.LastModified ? new Date(obj.LastModified).toISOString() : null,
          });
        }
      }
      continuationToken = list.IsTruncated ? list.NextContinuationToken : undefined;
      pages += 1;
    } while (continuationToken && pages < 10);
    bucketChecked = true;
  }

  return {
    activeDriver: env.STORAGE_DRIVER || 'local',
    quotaMb: Number(env.STORAGE_QUOTA_MB ?? 4096),
    quotaBytes,
    totalFiles,
    totalBytes,
    usedPct,
    nearQuota,
    byPurpose,
    bucketChecked,
    orphanCount: orphans.length,
    orphanBytes: orphans.reduce((s, o) => s + o.sizeBytes, 0),
    orphans: orphans.slice(0, 100),
  };
}

/**
 * Safely deletes confirmed orphaned S3 objects older than minAgeMs (default 1 hour).
 * Never deletes any object referenced by uploaded_file, user_account.photo_file_id,
 * knowledge_document_version.original_file_id, or completion_document.pdf_path.
 */
export async function cleanupOrphanedBucketObjects({
  db = getPool(),
  env = getEnv(),
  s3Client = null,
  minAgeMs = 3600_000,
  nowMs = Date.now(),
  dryRun = false,
} = {}) {
  if (env.STORAGE_DRIVER !== 's3') {
    return {
      dryRun: Boolean(dryRun),
      deletedCount: 0,
      wouldDeleteCount: 0,
      skippedRecentCount: 0,
      deletedKeys: [],
      candidateKeys: [],
    };
  }
  const summary = await getStorageSummaryAndOrphans({ db, env, s3Client });
  const client = s3Client || getS3Client(env);
  const deletedKeys = [];
  const candidateKeys = [];
  let skippedRecentCount = 0;

  for (const orphan of summary.orphans) {
    const modifiedMs = orphan.lastModified ? new Date(orphan.lastModified).getTime() : 0;
    if (modifiedMs > 0 && nowMs - modifiedMs < minAgeMs) {
      skippedRecentCount += 1;
      continue;
    }
    candidateKeys.push(orphan.key);
    if (dryRun) {
      continue;
    }
    await client.send(
      new DeleteObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: orphan.key,
      })
    );
    deletedKeys.push(orphan.key);
  }

  return {
    dryRun: Boolean(dryRun),
    deletedCount: deletedKeys.length,
    wouldDeleteCount: candidateKeys.length,
    skippedRecentCount,
    deletedKeys,
    candidateKeys,
  };
}
