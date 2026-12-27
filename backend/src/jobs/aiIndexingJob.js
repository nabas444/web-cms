import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { getEnv } from '../config/env.js';
import { getPool } from '../db/pool.js';
import { configService } from '../services/configService.js';
import { readStoredFileBytes, sanitizeFilename } from '../services/fileStorage.js';
import {
  isConfiguredGeminiKey,
  isConfiguredStoreName,
  uploadToFileSearch,
  pollFileSearchOperation,
} from '../services/geminiService.js';
import { toMysqlDatetime } from '../utils/dates.js';

/**
 * Indexes an approved knowledge document version into Gemini File Search (FR-133, BR-075).
 * Transitions UPLOADED -> PROCESSING -> INDEXED (or FAILED).
 * Prevents duplicate indexing:
 * - Already INDEXED versions are skipped.
 * - PROCESSING versions with an existing gemini_operation_name poll that operation instead of re-uploading.
 */
export async function indexKnowledgeVersion(
  versionId,
  { db = getPool(), env = getEnv(), geminiClient = null, s3Client = null } = {}
) {
  const [[ver]] = await db.query(
    `SELECT kdv.*, uf.file_id, uf.stored_path, uf.storage_driver, uf.mime_type, uf.original_name
       FROM knowledge_document_version kdv
       JOIN uploaded_file uf ON uf.file_id = kdv.original_file_id
      WHERE kdv.version_id = ?
      LIMIT 1`,
    [versionId]
  );
  if (!ver || ver.approval_status !== 'APPROVED') return null;

  // Never re-index an already indexed version
  if (ver.indexing_status === 'INDEXED' && ver.gemini_document_name) {
    return {
      versionId: Number(versionId),
      indexingStatus: 'INDEXED',
      documentName: ver.gemini_document_name,
      skippedDuplicate: true,
    };
  }

  const now = toMysqlDatetime(new Date());

  // If already PROCESSING with a pending Gemini operation, poll it rather than re-uploading
  if (ver.indexing_status === 'PROCESSING' && ver.gemini_operation_name) {
    try {
      const polled = await pollFileSearchOperation(ver.gemini_operation_name, {
        env,
        client: geminiClient,
      });
      if (polled.error) throw new Error(polled.error);
      if (polled.done && polled.documentName) {
        const indexedAt = toMysqlDatetime(new Date());
        await db.query(
          `UPDATE knowledge_document_version
              SET indexing_status = 'INDEXED',
                  gemini_document_name = ?,
                  indexed_at = ?,
                  indexing_error = NULL
            WHERE version_id = ?`,
          [polled.documentName, indexedAt, versionId]
        );
        return {
          versionId: Number(versionId),
          indexingStatus: 'INDEXED',
          documentName: polled.documentName,
        };
      }
      return { versionId: Number(versionId), indexingStatus: 'PROCESSING' };
    } catch (err) {
      await db.query(
        `UPDATE knowledge_document_version
            SET indexing_status = 'FAILED', indexing_error = ?
          WHERE version_id = ?`,
        [String(err.message || 'Indexing poll failed').slice(0, 500), versionId]
      );
      return { versionId: Number(versionId), indexingStatus: 'FAILED', error: err.message };
    }
  }

  const driver = ver.storage_driver || env.STORAGE_DRIVER || 'local';
  let absPath = path.resolve(env.STORAGE_DIR, ver.stored_path);
  let tempFilePath = null;

  await db.query(
    `UPDATE knowledge_document_version
        SET indexing_status = 'PROCESSING',
            indexing_attempts = indexing_attempts + 1,
            indexing_started_at = COALESCE(indexing_started_at, ?),
            last_attempt_at = ?,
            indexing_error = NULL
      WHERE version_id = ?`,
    [now, now, versionId]
  );

  try {
    if (driver !== 'local') {
      const bytes = await readStoredFileBytes(
        {
          file_id: ver.file_id ?? ver.original_file_id,
          stored_path: ver.stored_path,
          storage_driver: driver,
        },
        { db, env, s3Client }
      );
      const safeOrig = sanitizeFilename(ver.original_name || path.basename(ver.stored_path || 'knowledge.bin'));
      tempFilePath = path.join(
        os.tmpdir(),
        `aau-kb-${versionId}-${crypto.randomBytes(6).toString('hex')}-${safeOrig}`
      );
      await fs.writeFile(tempFilePath, bytes);
      absPath = tempFilePath;
    }

    const uploadRes = await uploadToFileSearch(
      {
        filePath: absPath,
        displayName: ver.display_name,
        mimeType: ver.mime_type,
      },
      { env, client: geminiClient }
    );

    let done = uploadRes.done;
    let documentName = uploadRes.documentName;
    if (!done && uploadRes.operationName) {
      const polled = await pollFileSearchOperation(uploadRes.operationName, {
        env,
        client: geminiClient,
      });
      done = polled.done;
      if (polled.error) throw new Error(polled.error);
      if (polled.documentName) documentName = polled.documentName;
    }

    if (done && documentName) {
      const indexedAt = toMysqlDatetime(new Date());
      await db.query(
        `UPDATE knowledge_document_version
            SET indexing_status = 'INDEXED',
                gemini_store_name = ?,
                gemini_document_name = ?,
                gemini_operation_name = ?,
                indexed_at = ?,
                indexing_error = NULL
          WHERE version_id = ?`,
        [uploadRes.storeName, documentName, uploadRes.operationName, indexedAt, versionId]
      );
      return { versionId: Number(versionId), indexingStatus: 'INDEXED', documentName };
    }

    await db.query(
      `UPDATE knowledge_document_version
          SET gemini_store_name = ?, gemini_operation_name = ?
        WHERE version_id = ?`,
      [uploadRes.storeName, uploadRes.operationName, versionId]
    );
    return { versionId: Number(versionId), indexingStatus: 'PROCESSING' };
  } catch (err) {
    await db.query(
      `UPDATE knowledge_document_version
          SET indexing_status = 'FAILED', indexing_error = ?
        WHERE version_id = ?`,
      [String(err.message || 'Indexing failed').slice(0, 500), versionId]
    );
    return { versionId: Number(versionId), indexingStatus: 'FAILED', error: err.message };
  } finally {
    if (tempFilePath) {
      await fs.unlink(tempFilePath).catch(() => {});
    }
  }
}

export async function runAiIndexingSweep({ db = getPool(), env = getEnv(), geminiClient = null } = {}) {
  // Do not hit Gemini repeatedly from the scheduler if API key or File Search store is not configured
  if (!geminiClient && (!isConfiguredGeminiKey(env.GEMINI_API_KEY) || !isConfiguredStoreName(env.GEMINI_FILE_SEARCH_STORE))) {
    return [];
  }

  const maxRetries = Number((await configService.get('knowledge.index_retry_limit', { db })) ?? 3);
  const [rows] = await db.query(
    `SELECT version_id
       FROM knowledge_document_version
      WHERE approval_status = 'APPROVED'
        AND indexing_status IN ('UPLOADED','PROCESSING','FAILED')
        AND indexing_attempts < ?
      ORDER BY version_id ASC
      LIMIT 10`,
    [maxRetries]
  );

  const results = [];
  for (const r of rows) {
    results.push(await indexKnowledgeVersion(r.version_id, { db, env, geminiClient }));
  }
  return results;
}
