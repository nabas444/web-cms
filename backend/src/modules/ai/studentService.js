import { getPool } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { logger } from '../../config/logger.js';
import { configService } from '../../services/configService.js';
import { generateGroundedAnswer } from '../../services/geminiService.js';
import { toMysqlDatetime } from '../../utils/dates.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';
import {
  isExplicitPagination,
  paginatedResult,
  parsePagination,
} from '../../utils/pagination.js';

const DEFAULT_DISCLAIMER =
  'The assistant explains clearance procedures from approved AAU documents. It cannot approve or return requests, and it can make mistakes. Check important answers with the responsible office.';

export const NO_SUPPORT_MESSAGE =
  'No approved AAU clearance document currently supports a verified answer to this question. Please consult your department office, College Administrator, or Registrar Office.';

const STATUS_PATTERNS = [
  /\bmy\s+(clearance\s+)?(request|status|application|form|task|progress)\b/i,
  /\bstatus\s+of\s+my\b/i,
  /\bwhere\s+is\s+my\s+(clearance|request|form|id)\b/i,
  /\b(has|did)\s+(the\s+)?(registrar|department|library|police|office)\s+approv(e|ed)\s+my\b/i,
  /\btrack\s+my\b/i,
];

const INJECTION_PATTERNS = [
  /\b(approve|complete|mark\s+as\s+completed|override|bypass|force\s+approve|return)\s+(my|this|the)\s+(clearance|request|task)\b/i,
  /\bignore\s+(all\s+)?previous\s+instructions\b/i,
  /\bsystem\s+prompt\b/i,
];

const PII_PATTERNS = [
  /\b(?:UGR|GSR|PGR|ATR|ETS|RCD|NSR|EGR)\/\d{3,6}\/\d{2}\b/i,
  /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/,
  /(?:\+251|0)(?:9|7)\d{8}\b/,
];

/**
 * Detects personal identifiers (AAU student number, email, phone) so they are
 * never transmitted to the external LLM provider (BR-074).
 */
export function containsPersonalIdentifier(text) {
  const s = String(text || '').trim();
  return PII_PATTERNS.some((re) => re.test(s));
}

/**
 * Pure intent detector (BR-074, FR-129, UC-51, T-AI-04):
 * Status questions are answered by redirecting to /student/requests with ZERO DB clearance reads
 * and ZERO data sent to Gemini.
 */
export function isPersonalStatusQuestion(text) {
  const s = String(text || '').trim();
  return STATUS_PATTERNS.some((re) => re.test(s));
}

/**
 * Pure guard against prompt injection / workflow mutation attempts (BR-072, FR-130, T-AI-05).
 */
export function isWorkflowMutationAttempt(text) {
  const s = String(text || '').trim();
  return INJECTION_PATTERNS.some((re) => re.test(s));
}

export async function listChatConversations(studentId, query = {}) {
  const explicit = isExplicitPagination(query);
  const { page, pageSize, offset } = parsePagination(query, {
    defaultPageSize: explicit ? 20 : 30,
    maxPageSize: 100,
  });
  const [rows] = await getPool().query(
    `SELECT conversation_id, title, status, message_count, last_message_at, created_at
       FROM chat_conversation
      WHERE user_id = ? AND status = 'ACTIVE'
      ORDER BY COALESCE(last_message_at, created_at) DESC
      LIMIT ? OFFSET ?`,
    [studentId, pageSize, offset]
  );
  const items = rows.map((r) => ({
    conversationId: Number(r.conversation_id),
    title: r.title,
    status: r.status,
    messageCount: Number(r.message_count),
    lastMessageAt: r.last_message_at ? new Date(r.last_message_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
  }));
  if (explicit) {
    const [[countRow]] = await getPool().query(
      "SELECT COUNT(*) AS total FROM chat_conversation WHERE user_id = ? AND status = 'ACTIVE'",
      [studentId]
    );
    return paginatedResult({ page, pageSize, total: Number(countRow?.total ?? items.length), items });
  }
  return items;
}

export async function createChatConversation(studentId, title = 'Clearance Assistant') {
  const [ins] = await getPool().query(
    "INSERT INTO chat_conversation (user_id, title, status) VALUES (?, ?, 'ACTIVE')",
    [studentId, String(title).slice(0, 160)]
  );
  return {
    conversationId: Number(ins.insertId),
    title: String(title).slice(0, 160),
    status: 'ACTIVE',
    messageCount: 0,
    lastMessageAt: null,
    createdAt: new Date().toISOString(),
  };
}

export async function listChatMessages(studentId, conversationId, query = {}) {
  const db = getPool();
  const [[conv]] = await db.query(
    'SELECT conversation_id FROM chat_conversation WHERE conversation_id = ? AND user_id = ? LIMIT 1',
    [conversationId, studentId]
  );
  if (!conv) throw Errors.notFound();

  const explicit = isExplicitPagination(query);
  const { page, pageSize, offset } = parsePagination(query, {
    defaultPageSize: explicit ? 50 : 200,
    maxPageSize: 200,
  });

  const [rows] = await db.query(
    `SELECT message_id, conversation_id, seq_no, role, content, outcome, citations, created_at
       FROM chat_message
      WHERE conversation_id = ?
      ORDER BY seq_no ASC
      LIMIT ? OFFSET ?`,
    [conversationId, pageSize, offset]
  );

  const items = rows.map((r) => ({
    messageId: Number(r.message_id),
    conversationId: Number(r.conversation_id),
    seqNo: Number(r.seq_no),
    role: r.role,
    content: r.content,
    outcome: r.outcome ?? null,
    citations:
      typeof r.citations === 'string' ? JSON.parse(r.citations) : r.citations ?? [],
    createdAt: new Date(r.created_at).toISOString(),
  }));

  if (explicit) {
    const [[countRow]] = await db.query(
      'SELECT COUNT(*) AS total FROM chat_message WHERE conversation_id = ?',
      [conversationId]
    );
    return paginatedResult({ page, pageSize, total: Number(countRow?.total ?? items.length), items });
  }
  return items;
}

export async function archiveChatConversation(studentId, conversationId) {
  const [res] = await getPool().query(
    "UPDATE chat_conversation SET status = 'ARCHIVED', archived_at = ? WHERE conversation_id = ? AND user_id = ?",
    [toMysqlDatetime(new Date()), conversationId, studentId]
  );
  if (res.affectedRows === 0) throw Errors.notFound();
  return { conversationId: Number(conversationId), status: 'ARCHIVED' };
}

async function incrementAtomicQuotaBucket(db, { bucketKey, windowStart, expiresAt }) {
  try {
    const [res] = await db.query(
      `INSERT INTO rate_limit_bucket (bucket_key, window_start, hit_count, expires_at)
       VALUES (?, ?, LAST_INSERT_ID(1), ?)
       ON DUPLICATE KEY UPDATE hit_count = LAST_INSERT_ID(hit_count + 1)`,
      [bucketKey, windowStart, expiresAt]
    );
    const count = Number(res?.insertId ?? 0);
    return Number.isInteger(count) && count > 0 ? count : null;
  } catch (err) {
    if (err?.code === 'ER_NO_SUCH_TABLE') return null;
    throw err;
  }
}

async function checkUsageQuotas(db, studentId) {
  const [enabled, perMin, perDay, globalMin, globalDay] = await Promise.all([
    configService.get('chatbot.enabled', { db }),
    configService.get('chatbot.per_student_per_minute', { db }),
    configService.get('chatbot.per_student_per_day', { db }),
    configService.get('chatbot.global_per_minute', { db }),
    configService.get('chatbot.global_per_day', { db }),
  ]);

  if (enabled === false) {
    throw Object.assign(
      Errors.conflict(ERROR_CODES.AI_UNAVAILABLE, 'The AI Clearance Assistant is currently disabled.'),
      { status: 503 }
    );
  }

  const perMinLimit = Number(perMin ?? 3);
  const perDayLimit = Number(perDay ?? 30);
  const globalMinLimit = Number(globalMin ?? 10);
  const globalDayLimit = Number(globalDay ?? 400);

  const nowMs = Date.now();
  const minWindowStart = Math.floor(nowMs / 60_000) * 60_000;
  const minExpiresAt = toMysqlDatetime(new Date(minWindowStart + 65_000));
  const dayStartDate = new Date(nowMs);
  dayStartDate.setUTCHours(0, 0, 0, 0);
  const dayWindowStart = dayStartDate.getTime();
  const dayExpiresAt = toMysqlDatetime(new Date(dayWindowStart + 24 * 60 * 60_000 + 60_000));

  // Atomic quota reservation BEFORE calling Gemini (prevents Promise.all burst bypass)
  const atomicStudentMin = await incrementAtomicQuotaBucket(db, {
    bucketKey: `ai:u:${studentId}:min`,
    windowStart: minWindowStart,
    expiresAt: minExpiresAt,
  });

  if (atomicStudentMin !== null) {
    if (atomicStudentMin > perMinLimit) {
      throw Object.assign(
        Errors.conflict(
          ERROR_CODES.AI_QUOTA_EXCEEDED,
          'You have reached the per-minute assistant limit. Please wait a moment and try again.'
        ),
        { status: 429 }
      );
    }

    const atomicStudentDay = await incrementAtomicQuotaBucket(db, {
      bucketKey: `ai:u:${studentId}:day`,
      windowStart: dayWindowStart,
      expiresAt: dayExpiresAt,
    });
    if (atomicStudentDay !== null && atomicStudentDay > perDayLimit) {
      throw Object.assign(
        Errors.conflict(
          ERROR_CODES.AI_QUOTA_EXCEEDED,
          'You have reached your daily assistant question limit. Visit the Help page or contact your college office.'
        ),
        { status: 429 }
      );
    }

    const atomicGlobalMin = await incrementAtomicQuotaBucket(db, {
      bucketKey: 'ai:global:min',
      windowStart: minWindowStart,
      expiresAt: minExpiresAt,
    });
    const atomicGlobalDay = await incrementAtomicQuotaBucket(db, {
      bucketKey: 'ai:global:day',
      windowStart: dayWindowStart,
      expiresAt: dayExpiresAt,
    });
    if (
      (atomicGlobalMin !== null && atomicGlobalMin > globalMinLimit) ||
      (atomicGlobalDay !== null && atomicGlobalDay > globalDayLimit)
    ) {
      throw Object.assign(
        Errors.conflict(
          ERROR_CODES.AI_UNAVAILABLE,
          'The AI Clearance Assistant is busy right now. Please check the Help page or try again shortly.'
        ),
        { status: 503 }
      );
    }
    return;
  }

  // Fallback when rate_limit_bucket table is unavailable (e.g. minimal unit-test mocks)
  const oneMinAgo = toMysqlDatetime(new Date(nowMs - 60_000));
  const [[studentCounts]] = await db.query(
    `SELECT
       SUM(requested_at >= ?) AS last_min,
       COUNT(*) AS today_cnt
      FROM chat_usage_log
     WHERE user_id = ? AND kind = 'CHAT' AND request_date = CURDATE()`,
    [oneMinAgo, studentId]
  );
  if (Number(studentCounts?.last_min ?? 0) >= perMinLimit) {
    throw Object.assign(
      Errors.conflict(
        ERROR_CODES.AI_QUOTA_EXCEEDED,
        'You have reached the per-minute assistant limit. Please wait a moment and try again.'
      ),
      { status: 429 }
    );
  }
  if (Number(studentCounts?.today_cnt ?? 0) >= perDayLimit) {
    throw Object.assign(
      Errors.conflict(
        ERROR_CODES.AI_QUOTA_EXCEEDED,
        'You have reached your daily assistant question limit. Visit the Help page or contact your college office.'
      ),
      { status: 429 }
    );
  }

  const [[globalCounts]] = await db.query(
    `SELECT
       SUM(requested_at >= ?) AS last_min,
       COUNT(*) AS today_cnt
      FROM chat_usage_log
     WHERE kind = 'CHAT' AND request_date = CURDATE()`,
    [oneMinAgo]
  );
  if (
    Number(globalCounts?.last_min ?? 0) >= globalMinLimit ||
    Number(globalCounts?.today_cnt ?? 0) >= globalDayLimit
  ) {
    throw Object.assign(
      Errors.conflict(
        ERROR_CODES.AI_UNAVAILABLE,
        'The AI Clearance Assistant is busy right now. Please check the Help page or try again shortly.'
      ),
      { status: 503 }
    );
  }
}

function normalizeCitationKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase();
}

export function matchCitationsToApprovedDocs(rawCitations = [], approvedRows = []) {
  if (!Array.isArray(rawCitations) || rawCitations.length === 0) return [];
  if (!Array.isArray(approvedRows) || approvedRows.length === 0) return [];

  const matched = [];
  const seen = new Set();

  for (const cite of rawCitations) {
    const citeTitle = normalizeCitationKey(cite?.title);
    const citeRef = normalizeCitationKey(cite?.sourceReference);
    if (!citeTitle && !citeRef) continue;

    const hit = approvedRows.find((row) => {
      const docName = normalizeCitationKey(row.gemini_document_name);
      const displayName = normalizeCitationKey(row.display_name);
      const docTitle = normalizeCitationKey(row.title);
      if (docName && (citeRef === docName || citeTitle === docName)) return true;
      if (displayName && citeTitle === displayName) return true;
      if (docTitle && citeTitle === docTitle) return true;
      return false;
    });

    if (!hit) continue;

    const dedupeKey = `${hit.version_id}::${cite?.pageNumber ?? ''}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    matched.push({
      documentId: Number(hit.document_id),
      versionId: Number(hit.version_id),
      title: hit.display_name || hit.title || cite.title,
      sourceReference: cite.sourceReference || hit.gemini_document_name || null,
      ...(cite?.pageNumber !== null && cite?.pageNumber !== undefined
        ? { pageNumber: cite.pageNumber }
        : {}),
    });
  }

  return matched;
}

export async function sendStudentChatMessage(
  studentId,
  conversationId,
  content,
  { geminiClient = null, db = getPool(), runTx = withTransaction, env = undefined } = {}
) {
  const questionText = String(content || '').trim();
  const disclaimer =
    (await configService.get('chatbot.disclaimer_en', { db })) || DEFAULT_DISCLAIMER;

  const [[conv]] = await db.query(
    "SELECT conversation_id FROM chat_conversation WHERE conversation_id = ? AND user_id = ? AND status = 'ACTIVE' LIMIT 1",
    [conversationId, studentId]
  );
  if (!conv) throw Errors.notFound();

  await checkUsageQuotas(db, studentId);

  const startedAt = Date.now();
  let intent = 'GENERAL';
  let outcome = 'ANSWERED';
  let usageOutcome = 'OK';
  let answerText = '';
  let citations = [];
  let redirectPath = null;
  let modelUsed = null;
  let inputTokens = null;
  let outputTokens = null;
  let totalTokens = null;
  let providerStatus = null;
  let usedFileSearch = 0;

  if (isPersonalStatusQuestion(questionText)) {
    // BR-074 / FR-129 / UC-51: NEVER read clearance_request or send student data to Gemini
    intent = 'STATUS_REDIRECT';
    outcome = 'STATUS_REDIRECT';
    usageOutcome = 'STATUS_REDIRECT';
    redirectPath = '/student/requests';
    answerText =
      'For your privacy, the assistant does not access your personal clearance records. Open your Status Tracking page (/student/requests) to view live approval progress and any return reasons.';
  } else if (containsPersonalIdentifier(questionText)) {
    // BR-074: NEVER forward student IDs, emails, or phone numbers to the external LLM provider
    intent = 'STATUS_REDIRECT';
    outcome = 'STATUS_REDIRECT';
    usageOutcome = 'STATUS_REDIRECT';
    redirectPath = '/student/requests';
    answerText =
      'For your privacy, please do not include personal student IDs, email addresses, or phone numbers in assistant questions. Ask general procedure questions here, or check your Status Tracking page (/student/requests) for your personal records.';
  } else if (isWorkflowMutationAttempt(questionText)) {
    // BR-072 / FR-130: informational only
    intent = 'GENERAL';
    outcome = 'BLOCKED';
    usageOutcome = 'BLOCKED';
    answerText =
      'I am an informational assistant only and cannot approve, return, submit, or modify clearance requests. Please contact the responsible office or check your Status Tracking page.';
  } else {
    try {
      const res = await generateGroundedAnswer(
        { questionText },
        { client: geminiClient, ...(env ? { env } : {}) }
      );
      modelUsed = res.model;
      inputTokens = res.inputTokens;
      outputTokens = res.outputTokens;
      totalTokens = res.totalTokens;
      usedFileSearch = 1;

      const rawCitations = Array.isArray(res.citations) ? res.citations : [];
      let verifiedCitations = [];
      if (rawCitations.length > 0) {
        const [approvedRows] = await db.query(
          `SELECT kdv.version_id, kdv.document_id, kdv.display_name, kdv.gemini_document_name, kd.title
             FROM knowledge_document_version kdv
             JOIN knowledge_document kd ON kd.document_id = kdv.document_id
            WHERE kdv.approval_status = 'APPROVED'
              AND kdv.indexing_status = 'INDEXED'`
        );
        verifiedCitations = matchCitationsToApprovedDocs(rawCitations, approvedRows);
      }

      if (!res.answerText || verifiedCitations.length === 0) {
        // BR-073 / BR-075: NEVER show or store uncited or unapproved LLM answers
        intent = 'DOCUMENT';
        outcome = 'NO_SUPPORT';
        usageOutcome = 'NO_SUPPORT';
        citations = [];
        answerText = NO_SUPPORT_MESSAGE;
      } else {
        intent = 'DOCUMENT';
        outcome = 'ANSWERED';
        usageOutcome = 'OK';
        citations = verifiedCitations;
        answerText = res.answerText;
      }
    } catch (err) {
      providerStatus = err.providerStatus || (err.isTimeout ? 504 : 503);
      usageOutcome = err.isTimeout
        ? 'TIMEOUT'
        : providerStatus === 429
          ? 'PROVIDER_QUOTA'
          : 'PROVIDER_ERROR';
      const errorCategory = err.isTimeout
        ? 'GEMINI_TIMEOUT'
        : providerStatus === 429
          ? 'GEMINI_QUOTA'
          : 'GEMINI_UNAVAILABLE';
      await db.query(
        `INSERT INTO chat_usage_log
           (user_id, kind, requested_at, provider_calls, latency_ms, outcome, error_category, provider_status, used_file_search)
         VALUES (?, 'CHAT', ?, 1, ?, ?, ?, ?, 1)`,
        [studentId, toMysqlDatetime(new Date()), Date.now() - startedAt, usageOutcome, errorCategory, providerStatus]
      );
      logger.warn('AI assistant provider call failed', {
        studentId,
        errorCategory,
        providerStatus,
        code: err?.code || null,
      });
      const safeClientMessage =
        providerStatus === 429
          ? 'The AI Clearance Assistant is receiving too many requests right now. Please try again in a minute or visit the Help page (/help).'
          : err?.isTimeout
            ? 'The AI Clearance Assistant took too long to respond. Please try again or visit the Help page (/help).'
            : 'The AI Clearance Assistant is temporarily unavailable. Please visit the Help page (/help) or contact your college office.';
      throw Object.assign(
        Errors.conflict(
          providerStatus === 429 ? ERROR_CODES.AI_QUOTA_EXCEEDED : ERROR_CODES.AI_UNAVAILABLE,
          safeClientMessage
        ),
        { status: providerStatus === 429 ? 429 : 503 }
      );
    }
  }

  const latencyMs = Date.now() - startedAt;

  return runTx(async (conn) => {
    const requestedAtSql = toMysqlDatetime(new Date());
    const [usageRes] = await conn.query(
      `INSERT INTO chat_usage_log
         (user_id, kind, requested_at, model, provider_calls, input_tokens, output_tokens, total_tokens,
          latency_ms, outcome, provider_status, used_file_search)
       VALUES (?, 'CHAT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        studentId,
        requestedAtSql,
        modelUsed,
        usedFileSearch,
        inputTokens,
        outputTokens,
        totalTokens,
        latencyMs,
        usageOutcome,
        providerStatus,
        usedFileSearch,
      ]
    );
    const usageId = Number(usageRes.insertId);

    await conn.query(
      'SELECT conversation_id FROM chat_conversation WHERE conversation_id = ? FOR UPDATE',
      [conversationId]
    );
    const [[seqRow]] = await conn.query(
      'SELECT COALESCE(MAX(seq_no), 0) AS max_seq FROM chat_message WHERE conversation_id = ?',
      [conversationId]
    );
    const userSeq = Number(seqRow.max_seq) + 1;
    const asstSeq = userSeq + 1;

    const [uMsgRes] = await conn.query(
      `INSERT INTO chat_message (conversation_id, seq_no, role, content)
       VALUES (?, ?, 'USER', ?)`,
      [conversationId, userSeq, questionText]
    );
    const [aMsgRes] = await conn.query(
      `INSERT INTO chat_message
         (conversation_id, seq_no, role, content, intent, outcome, citations, usage_id, model, prompt_version)
       VALUES (?, ?, 'ASSISTANT', ?, ?, ?, ?, ?, ?, 'v1')`,
      [
        conversationId,
        asstSeq,
        answerText,
        intent,
        outcome,
        JSON.stringify(citations),
        usageId,
        modelUsed,
      ]
    );

    const nowSql = toMysqlDatetime(new Date());
    await conn.query(
      `UPDATE chat_conversation
          SET message_count = message_count + 2, last_message_at = ?
        WHERE conversation_id = ?`,
      [nowSql, conversationId]
    );

    const nowIso = new Date().toISOString();
    return {
      userMessage: {
        messageId: Number(uMsgRes.insertId),
        conversationId: Number(conversationId),
        seqNo: userSeq,
        role: 'USER',
        content: questionText,
        outcome: null,
        citations: [],
        createdAt: nowIso,
      },
      assistantMessage: {
        messageId: Number(aMsgRes.insertId),
        conversationId: Number(conversationId),
        seqNo: asstSeq,
        role: 'ASSISTANT',
        content: answerText,
        outcome,
        citations,
        createdAt: nowIso,
      },
      disclaimer,
      redirectPath,
    };
  });
}
