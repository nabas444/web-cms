import { describe, it, expect, vi } from 'vitest';
import { sendStudentChatMessage } from '../../src/modules/ai/studentService.js';

function buildMockAiEnv({ approvedDocs = [] } = {}) {
  const insertedMessages = [];
  let nextMsgId = 10;

  const query = vi.fn(async (sql, params = []) => {
    if (sql.includes('FROM system_config')) {
      return [[]];
    }
    if (sql.includes('FROM chat_conversation') && sql.includes('FOR UPDATE')) {
      return [[{ conversation_id: 42 }]];
    }
    if (sql.includes('FROM chat_conversation')) {
      return [[{ conversation_id: 42 }]];
    }
    if (sql.includes('FROM chat_usage_log')) {
      return [[{ last_min: 0, today_cnt: 0 }]];
    }
    if (sql.includes('FROM knowledge_document_version')) {
      return [approvedDocs];
    }
    if (sql.includes('INSERT INTO chat_usage_log')) {
      return [{ insertId: 77 }];
    }
    if (sql.includes('MAX(seq_no)')) {
      return [[{ max_seq: 0 }]];
    }
    if (sql.includes('INSERT INTO chat_message')) {
      nextMsgId += 1;
      insertedMessages.push({ sql, params });
      return [{ insertId: nextMsgId }];
    }
    if (sql.includes('UPDATE chat_conversation')) {
      return [{ affectedRows: 1 }];
    }
    return [[]];
  });

  const db = { query };
  const runTx = async (fn) => fn(db);
  return { db, runTx, insertedMessages };
}

describe('U6 — AI assistant never returns or stores uncited answers (BR-073 / BR-075)', () => {
  it('replaces an uncited LLM answer with fixed NO_SUPPORT text and never persists the uncited answer', async () => {
    const { db, runTx, insertedMessages } = buildMockAiEnv({
      approvedDocs: [
        {
          document_id: 1,
          version_id: 10,
          title: 'AAU Clearance Policy',
          display_name: 'AAU Clearance Policy (v1)',
          gemini_document_name: 'fileSearchStores/store/documents/doc-1',
        },
      ],
    });

    const hallucinated = 'You do not need library clearance if you graduate in June.';
    const fakeGemini = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: hallucinated,
          candidates: [{ groundingMetadata: { groundingChunks: [] } }],
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 15, totalTokenCount: 25 },
        }),
      },
    };

    const result = await sendStudentChatMessage(5, 42, 'Do I need library clearance?', {
      geminiClient: fakeGemini,
      db,
      runTx,
      env: {
        GEMINI_API_KEY: 'test-gemini-key-12345',
        GEMINI_MODEL: 'gemini-3.5-flash-lite',
        GEMINI_FILE_SEARCH_STORE: 'fileSearchStores/test-store-123',
      },
    });

    expect(result.assistantMessage.outcome).toBe('NO_SUPPORT');
    expect(result.assistantMessage.citations).toEqual([]);
    expect(result.assistantMessage.content).not.toContain(hallucinated);
    expect(result.assistantMessage.content).toMatch(/No approved AAU clearance document/i);

    const persistedAssistant = insertedMessages.find((m) => m.sql.includes("'ASSISTANT'"));
    expect(persistedAssistant).toBeTruthy();
    expect(String(persistedAssistant.params[2])).not.toContain(hallucinated);
  });

  it('rejects citations that do not map to an APPROVED and INDEXED knowledge document version', async () => {
    const { db, runTx } = buildMockAiEnv({
      approvedDocs: [
        {
          document_id: 1,
          version_id: 10,
          title: 'AAU Clearance Policy',
          display_name: 'AAU Clearance Policy (v1)',
          gemini_document_name: 'fileSearchStores/store/documents/approved-1',
        },
      ],
    });

    const unapprovedAnswer = 'According to a retired draft, skip Registrar sign-off.';
    const fakeGemini = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: unapprovedAnswer,
          candidates: [
            {
              groundingMetadata: {
                groundingChunks: [
                  {
                    retrievedContext: {
                      title: 'Unapproved Retired Draft (v9)',
                      uri: 'fileSearchStores/store/documents/retired-99',
                    },
                  },
                ],
              },
            },
          ],
        }),
      },
    };

    const result = await sendStudentChatMessage(5, 42, 'Can I skip Registrar?', {
      geminiClient: fakeGemini,
      db,
      runTx,
      env: {
        GEMINI_API_KEY: 'test-gemini-key-12345',
        GEMINI_MODEL: 'gemini-3.5-flash-lite',
        GEMINI_FILE_SEARCH_STORE: 'fileSearchStores/test-store-123',
      },
    });

    expect(result.assistantMessage.outcome).toBe('NO_SUPPORT');
    expect(result.assistantMessage.citations).toEqual([]);
    expect(result.assistantMessage.content).not.toContain(unapprovedAnswer);
  });

  it('returns the grounded answer with verified citations when matched to an APPROVED + INDEXED doc', async () => {
    const { db, runTx } = buildMockAiEnv({
      approvedDocs: [
        {
          document_id: 1,
          version_id: 10,
          title: 'AAU Clearance Policy',
          display_name: 'AAU Clearance Policy (v1)',
          gemini_document_name: 'fileSearchStores/store/documents/approved-1',
        },
      ],
    });

    const groundedText = 'All graduating students must clear the university library before Registrar approval.';
    const fakeGemini = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: groundedText,
          candidates: [
            {
              groundingMetadata: {
                groundingChunks: [
                  {
                    retrievedContext: {
                      title: 'AAU Clearance Policy (v1)',
                      uri: 'fileSearchStores/store/documents/approved-1',
                    },
                  },
                ],
              },
            },
          ],
        }),
      },
    };

    const result = await sendStudentChatMessage(5, 42, 'What is the library clearance rule?', {
      geminiClient: fakeGemini,
      db,
      runTx,
      env: {
        GEMINI_API_KEY: 'test-gemini-key-12345',
        GEMINI_MODEL: 'gemini-3.5-flash-lite',
        GEMINI_FILE_SEARCH_STORE: 'fileSearchStores/test-store-123',
      },
    });

    expect(result.assistantMessage.outcome).toBe('ANSWERED');
    expect(result.assistantMessage.content).toBe(groundedText);
    expect(result.assistantMessage.citations).toHaveLength(1);
    expect(result.assistantMessage.citations[0].documentId).toBe(1);
    expect(result.assistantMessage.citations[0].versionId).toBe(10);
  });
});
