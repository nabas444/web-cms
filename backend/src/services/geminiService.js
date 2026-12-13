import { GoogleGenAI } from '@google/genai';
import { getEnv } from '../config/env.js';
import { Errors, ERROR_CODES } from '../utils/errors.js';

const DEFAULT_TIMEOUT_MS = 25_000;
const DEFAULT_UPLOAD_TIMEOUT_MS = 60_000;

/**
 * Checks whether a File Search store ID is genuinely configured (not blank or placeholder).
 */
export function isConfiguredStoreName(storeName) {
  const s = String(storeName || '').trim();
  if (!s) return false;
  if (s.includes('replace-with-store-id') || s.includes('your-store-id')) return false;
  return s.startsWith('fileSearchStores/');
}

/**
 * Checks whether GEMINI_API_KEY is genuinely configured (not blank or placeholder).
 */
export function isConfiguredGeminiKey(apiKey) {
  const s = String(apiKey || '').trim();
  if (!s) return false;
  if (s.startsWith('replace-with-') || s.startsWith('your-gemini-')) return false;
  return true;
}

/**
 * Gemini API & File Search service (FR-126 to FR-135, BR-072 to BR-077, NFR-012, NFR-013).
 * - Uses official @google/genai SDK strictly on the Express backend.
 * - Never logs GEMINI_API_KEY, headers, or stack traces.
 * - Never receives private student or clearance records (only question text or approved public docs).
 */
function createClient({ env = getEnv(), client = null } = {}) {
  if (client) return client;
  if (!isConfiguredGeminiKey(env.GEMINI_API_KEY)) {
    throw Errors.conflict(
      ERROR_CODES.AI_UNAVAILABLE,
      'AI service is not configured (GEMINI_API_KEY missing).'
    );
  }
  return new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
}

function isRetryableStatus(err) {
  const status = Number(err?.status ?? err?.statusCode ?? err?.code ?? 0);
  return status === 429 || status === 503;
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTimeout(promise, timeoutMs, label = 'Gemini request') {
  let timer = null;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`${label} timed out after ${timeoutMs}ms.`);
          err.isTimeout = true;
          err.status = 504;
          reject(err);
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Extracts deduplicated citations from a Gemini generateContent (or fallback Interactions) response.
 * Never fabricates citations when the API returns none.
 */
export function extractGroundings(response) {
  const candidates = Array.isArray(response?.candidates) ? response.candidates : [];
  const groundingChunks = candidates.flatMap(
    (c) => c?.groundingMetadata?.groundingChunks || []
  );

  const outputs = Array.isArray(response?.outputs) ? response.outputs : [];
  const legacyCitations = [
    ...(Array.isArray(response?.citations) ? response.citations : []),
    ...outputs.flatMap((o) => o?.citations || o?.grounding_metadata?.grounding_chunks || []),
  ];

  const allRaw = [...groundingChunks, ...legacyCitations];
  const seen = new Set();
  const citations = [];

  for (const raw of allRaw) {
    const rc = raw?.retrievedContext || raw?.retrieved_context || null;
    const title = String(
      rc?.title || raw?.title || raw?.document_name || raw?.documentName || ''
    ).trim();
    if (!title) continue;

    const sourceReference =
      rc?.uri ||
      rc?.fileSearchStore ||
      raw?.uri ||
      raw?.document_name ||
      raw?.documentName ||
      null;
    const pageNumber =
      rc?.pageNumber ?? rc?.page ?? raw?.pageNumber ?? raw?.page ?? null;

    const dedupeKey = `${title}::${sourceReference || ''}::${pageNumber ?? ''}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    citations.push({
      title,
      sourceReference,
      ...(pageNumber !== null && pageNumber !== undefined ? { pageNumber } : {}),
    });
  }

  return citations;
}

/**
 * Lists all File Search stores in the configured Gemini project (read-only).
 */
export async function listFileSearchStores({ env = getEnv(), client = null } = {}) {
  const ai = createClient({ env, client });
  const pager = await withTimeout(
    ai.fileSearchStores.list({ config: { pageSize: 20 } }),
    DEFAULT_TIMEOUT_MS,
    'List File Search stores'
  );
  const stores = [];
  for await (const s of pager) {
    stores.push({
      name: s.name,
      displayName: s.displayName || null,
      activeDocumentsCount: Number(s.activeDocumentsCount ?? 0),
      pendingDocumentsCount: Number(s.pendingDocumentsCount ?? 0),
      failedDocumentsCount: Number(s.failedDocumentsCount ?? 0),
      sizeBytes: Number(s.sizeBytes ?? 0),
      createTime: s.createTime || null,
    });
  }
  return stores;
}

/**
 * Inspects a specific File Search store by resource name.
 */
export async function getFileSearchStore(storeName = null, { env = getEnv(), client = null } = {}) {
  const target = storeName || env.GEMINI_FILE_SEARCH_STORE;
  if (!isConfiguredStoreName(target)) {
    return null;
  }
  const ai = createClient({ env, client });
  const s = await withTimeout(
    ai.fileSearchStores.get({ name: target }),
    DEFAULT_TIMEOUT_MS,
    'Get File Search store'
  );
  return {
    name: s.name,
    displayName: s.displayName || null,
    activeDocumentsCount: Number(s.activeDocumentsCount ?? 0),
    pendingDocumentsCount: Number(s.pendingDocumentsCount ?? 0),
    failedDocumentsCount: Number(s.failedDocumentsCount ?? 0),
    sizeBytes: Number(s.sizeBytes ?? 0),
    createTime: s.createTime || null,
  };
}

/**
 * Reuses an existing File Search store (by env ID or displayName) or creates a new empty store
 * only when explicitly requested. Never uploads or indexes any document.
 */
export async function ensureFileSearchStore(
  { displayName = 'AAU Clearance Knowledge Base', createIfMissing = false } = {},
  { env = getEnv(), client = null } = {}
) {
  const ai = createClient({ env, client });

  if (isConfiguredStoreName(env.GEMINI_FILE_SEARCH_STORE)) {
    try {
      const existing = await getFileSearchStore(env.GEMINI_FILE_SEARCH_STORE, { env, client: ai });
      if (existing) return { ...existing, created: false };
    } catch {
      // Fall through to search by displayName
    }
  }

  const stores = await listFileSearchStores({ env, client: ai });
  const matched = stores.find(
    (s) => String(s.displayName || '').toLowerCase() === displayName.toLowerCase()
  );
  if (matched) {
    return { ...matched, created: false };
  }

  if (!createIfMissing) {
    return null;
  }

  const created = await withTimeout(
    ai.fileSearchStores.create({ config: { displayName } }),
    DEFAULT_TIMEOUT_MS,
    'Create File Search store'
  );
  return {
    name: created.name,
    displayName: created.displayName || displayName,
    activeDocumentsCount: 0,
    pendingDocumentsCount: 0,
    failedDocumentsCount: 0,
    sizeBytes: 0,
    created: true,
  };
}

/**
 * Lists documents currently indexed inside a File Search store.
 */
export async function listStoreDocuments(storeName = null, { env = getEnv(), client = null } = {}) {
  const target = storeName || env.GEMINI_FILE_SEARCH_STORE;
  if (!isConfiguredStoreName(target)) return [];
  const ai = createClient({ env, client });
  const pager = await withTimeout(
    ai.fileSearchStores.documents.list({ parent: target, config: { pageSize: 20 } }),
    DEFAULT_TIMEOUT_MS,
    'List File Search documents'
  );
  const docs = [];
  for await (const d of pager) {
    docs.push({
      name: d.name,
      displayName: d.displayName || null,
      state: d.state || null,
      sizeBytes: Number(d.sizeBytes ?? 0),
      mimeType: d.mimeType || null,
      createTime: d.createTime || null,
    });
  }
  return docs;
}

export async function uploadToFileSearch(
  { filePath, displayName, mimeType, storeName = null, timeoutMs = DEFAULT_UPLOAD_TIMEOUT_MS },
  { env = getEnv(), client = null } = {}
) {
  const ai = createClient({ env, client });
  const targetStore = storeName || env.GEMINI_FILE_SEARCH_STORE;
  if (!isConfiguredStoreName(targetStore)) {
    throw Errors.conflict(
      ERROR_CODES.AI_UNAVAILABLE,
      'GEMINI_FILE_SEARCH_STORE is not configured.'
    );
  }

  const operation = await withTimeout(
    ai.fileSearchStores.uploadToFileSearchStore({
      file: filePath,
      fileSearchStoreName: targetStore,
      config: { displayName, mimeType },
    }),
    timeoutMs,
    'Upload document to File Search'
  );

  return {
    storeName: targetStore,
    operationName: operation?.name ?? null,
    done: Boolean(operation?.done),
    documentName:
      operation?.response?.documentName ||
      operation?.metadata?.documentName ||
      operation?.name ||
      null,
  };
}

export async function pollFileSearchOperation(
  operationOrName,
  { env = getEnv(), client = null, timeoutMs = DEFAULT_TIMEOUT_MS } = {}
) {
  const ai = createClient({ env, client });
  const opArg =
    typeof operationOrName === 'string'
      ? {
          name: operationOrName,
          _fromAPIResponse: ({ apiResponse }) => apiResponse,
        }
      : operationOrName;
  const op = await withTimeout(
    ai.operations.get({ operation: opArg }),
    timeoutMs,
    'Poll File Search indexing operation'
  );
  return {
    done: Boolean(op?.done),
    error: op?.error?.message ?? null,
    documentName: op?.response?.documentName || op?.metadata?.documentName || null,
  };
}

export async function deleteFromFileSearch(
  geminiDocumentName,
  { env = getEnv(), client = null, timeoutMs = DEFAULT_TIMEOUT_MS } = {}
) {
  if (!geminiDocumentName) return { deleted: false };
  const ai = createClient({ env, client });
  await withTimeout(
    ai.fileSearchStores.documents.delete({
      name: geminiDocumentName,
      config: { force: true },
    }),
    timeoutMs,
    'Delete document from File Search'
  );
  return { deleted: true };
}

/**
 * Generates an informational answer grounded strictly in Gemini File Search documents
 * using the official @google/genai models.generateContent API (FR-126 to FR-131, BR-073, BR-074).
 * Retries HTTP 429/503 with exponential backoff and enforces request timeout.
 */
export async function generateGroundedAnswer(
  { questionText, maxRetries = 2, baseDelayMs = 250, timeoutMs = DEFAULT_TIMEOUT_MS },
  { env = getEnv(), client = null } = {}
) {
  const ai = createClient({ env, client });
  const storeName = env.GEMINI_FILE_SEARCH_STORE;
  if (!isConfiguredStoreName(storeName)) {
    throw Errors.conflict(
      ERROR_CODES.AI_UNAVAILABLE,
      'Knowledge store is not configured yet. Please check the Help page or contact your college office.'
    );
  }

  const model = env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const systemInstruction = [
    'You are the Addis Ababa University Clearance Assistant.',
    'Answer in clear, concise English using ONLY the approved AAU clearance documents returned by File Search.',
    'You are informational only: never approve, return, submit, or decide eligibility for any clearance request.',
    'Never invent university policies, procedures, fees, deadlines, office responsibilities, or contact numbers.',
    'If the retrieved approved documents do not contain enough information to verify the answer, explicitly state that the information could not be verified from approved AAU clearance documents and direct the student to their Department Office, College Administrator, or the Office of the Registrar.',
  ].join(' ');

  let attempt = 0;
  let lastErr = null;
  while (attempt <= maxRetries) {
    try {
      let response;
      if (ai.models?.generateContent) {
        response = await withTimeout(
          ai.models.generateContent({
            model,
            contents: String(questionText).trim(),
            config: {
              systemInstruction,
              temperature: 0.2,
              maxOutputTokens: 1024,
              tools: [
                {
                  fileSearch: {
                    fileSearchStoreNames: [storeName],
                  },
                },
              ],
            },
          }),
          timeoutMs,
          'Gemini grounded generation'
        );
      } else if (ai.interactions?.create) {
        // Legacy test-mock compatibility path only
        response = await withTimeout(
          ai.interactions.create({
            model,
            system_instruction: systemInstruction,
            input: String(questionText).trim(),
            tools: [
              {
                type: 'file_search',
                file_search_store_names: [storeName],
              },
            ],
          }),
          timeoutMs,
          'Gemini grounded generation'
        );
      } else {
        throw new Error('Unsupported Gemini SDK client.');
      }

      const outputs = Array.isArray(response?.outputs) ? response.outputs : [];
      const legacyText = outputs
        .filter((o) => o?.type === 'text' && o?.text)
        .map((o) => o.text)
        .join('\n')
        .trim();
      const answerText = String(response?.text || legacyText || '').trim();
      const citations = extractGroundings(response);

      const usage = response?.usageMetadata || response?.usage || {};
      return {
        model,
        answerText,
        citations,
        inputTokens: usage.promptTokenCount ?? usage.input_tokens ?? null,
        outputTokens: usage.candidatesTokenCount ?? usage.output_tokens ?? null,
        totalTokens: usage.totalTokenCount ?? usage.total_tokens ?? null,
      };
    } catch (err) {
      lastErr = err;
      if (!isRetryableStatus(err) || attempt >= maxRetries) {
        break;
      }
      await sleep(baseDelayMs * Math.pow(2, attempt));
      attempt += 1;
    }
  }

  const providerStatus = Number(
    lastErr?.status ?? lastErr?.statusCode ?? (lastErr?.isTimeout ? 504 : 503)
  );
  const message =
    providerStatus === 429
      ? 'The AI Clearance Assistant is receiving too many requests right now. Please try again in a minute or visit the Help page.'
      : lastErr?.isTimeout
        ? 'The AI Clearance Assistant took too long to respond. Please try again or visit the Help page.'
        : 'The AI Clearance Assistant is temporarily unavailable. Please check the Help page or contact your college office.';

  const error = new Error(message);
  error.status = providerStatus === 429 ? 429 : 503;
  error.code =
    providerStatus === 429 ? ERROR_CODES.AI_QUOTA_EXCEEDED : ERROR_CODES.AI_UNAVAILABLE;
  error.providerStatus = providerStatus;
  error.isTimeout = Boolean(lastErr?.isTimeout);
  throw error;
}
