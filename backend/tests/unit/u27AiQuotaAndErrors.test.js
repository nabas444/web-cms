import { describe, it, expect, vi } from 'vitest';
import { sendStudentChatMessage } from '../../src/modules/ai/studentService.js';

function createStatefulMockAiDb({ perMin = 2 } = {}) {
  const buckets = new Map();
  let nextUsageId = 1;
  let nextMsgId = 1;

  const query = vi.fn(async (sql, params = []) => {
    if (sql.includes('FROM system_configuration')) {
      if (params[0] === 'chatbot.per_student_per_minute') {
        return [[{ scope_type: 'PLATFORM', value_json: String(perMin) }]];
      }
      return [[]];
    }
    if (sql.includes('FROM chat_conversation')) {
      return [[{ conversation_id: 11 }]];
    }
    if (sql.includes('INSERT INTO rate_limit_bucket')) {
      const key = `${params[0]}::${params[1]}`;
      const next = (buckets.get(key) || 0) + 1;
      buckets.set(key, next);
      return [{ insertId: next, affectedRows: 1 }];
    }
    if (sql.includes('FROM chat_usage_log')) {
      return [[{ last_min: 0, today_cnt: 0 }]];
    }
    if (sql.includes('FROM knowledge_document_version')) {
      return [[
        {
          document_id: 1,
          version_id: 1,
          title: 'AAU Clearance Policy',
          display_name: 'AAU Clearance Policy (v1)',
          gemini_document_name: 'fileSearchStores/s/documents/d1',
        },
      ]];
    }
    if (sql.includes('INSERT INTO chat_usage_log')) {
      nextUsageId += 1;
      return [{ insertId: nextUsageId }];
    }
    if (sql.includes('MAX(seq_no)')) {
      return [[{ max_seq: 0 }]];
    }
    if (sql.includes('INSERT INTO chat_message')) {
      nextMsgId += 1;
      return [{ insertId: nextMsgId }];
    }
    return [{ affectedRows: 1 }];
  });

  const db = { query };
  const runTx = async (fn) => fn(db);
  return { db, runTx };
}

describe('U27 — Atomic AI quota enforcement, sanitized provider errors, and PII guard', () => {
  const testEnv = {
    GEMINI_API_KEY: 'test-gemini-key-12345',
    GEMINI_MODEL: 'gemini-3.5-flash-lite',
    GEMINI_FILE_SEARCH_STORE: 'fileSearchStores/test-store-123',
  };

  it('never leaks raw Gemini/provider error messages to the client', async () => {
    const { db, runTx } = createStatefulMockAiDb();
    const secretProviderError = new Error(
      'GoogleGenerativeAI Error: quota project 99887766 exceeded at generativelanguage.googleapis.com/v1beta internal stack'
    );
    secretProviderError.providerStatus = 500;

    const failingGemini = {
      models: {
        generateContent: vi.fn().mockRejectedValue(secretProviderError),
      },
    };

    let caught = null;
    try {
      await sendStudentChatMessage(5, 11, 'What offices clear graduating students?', {
        geminiClient: failingGemini,
        db,
        runTx,
        env: testEnv,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeTruthy();
    expect(caught.status).toBe(503);
    expect(caught.message).not.toContain('99887766');
    expect(caught.message).not.toContain('googleapis.com');
    expect(caught.message).toMatch(/temporarily unavailable/i);

    // Even a configuration error thrown before the Gemini retry loop must not leak internal env names
    let configCaught = null;
    try {
      await sendStudentChatMessage(5, 11, 'What offices clear graduating students?', {
        geminiClient: failingGemini,
        db,
        runTx,
        env: {
          GEMINI_API_KEY: 'test-gemini-key-12345',
          GEMINI_MODEL: 'gemini-3.5-flash-lite',
          GEMINI_FILE_SEARCH_STORE: '',
        },
      });
    } catch (err) {
      configCaught = err;
    }
    expect(configCaught).toBeTruthy();
    expect(configCaught.status).toBe(503);
    expect(configCaught.message).not.toContain('GEMINI_FILE_SEARCH_STORE');
    expect(configCaught.message).toMatch(/temporarily unavailable/i);
  });

  it('enforces per-student per-minute quota atomically under 5 simultaneous Promise.all requests', async () => {
    const { db, runTx } = createStatefulMockAiDb({ perMin: 2 });
    const slowGemini = {
      models: {
        generateContent: vi.fn(async () => {
          await new Promise((r) => setTimeout(r, 40));
          return {
            text: 'Library clearance is required.',
            candidates: [
              {
                groundingMetadata: {
                  groundingChunks: [
                    {
                      retrievedContext: {
                        title: 'AAU Clearance Policy (v1)',
                        uri: 'fileSearchStores/s/documents/d1',
                      },
                    },
                  ],
                },
              },
            ],
          };
        }),
      },
    };

    const settled = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) =>
        sendStudentChatMessage(5, 11, `Question ${i + 1} about library clearance?`, {
          geminiClient: slowGemini,
          db,
          runTx,
          env: testEnv,
        })
      )
    );

    const fulfilled = settled.filter((r) => r.status === 'fulfilled');
    const rejected = settled.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(2);
    expect(rejected).toHaveLength(3);
    expect(slowGemini.models.generateContent).toHaveBeenCalledTimes(2);
    for (const r of rejected) {
      expect(r.reason.status).toBe(429);
    }
  });

  it('blocks questions containing student IDs or emails before calling Gemini', async () => {
    const { db, runTx } = createStatefulMockAiDb();
    const geminiSpy = {
      models: { generateContent: vi.fn() },
    };

    const res1 = await sendStudentChatMessage(
      5,
      11,
      'My ID is UGR/4552/16, what documents do I submit?',
      { geminiClient: geminiSpy, db, runTx, env: testEnv }
    );
    expect(res1.assistantMessage.outcome).toBe('STATUS_REDIRECT');
    expect(geminiSpy.models.generateContent).not.toHaveBeenCalled();

    const res2 = await sendStudentChatMessage(
      5,
      11,
      'Send details to student.name@aau.edu.et please',
      { geminiClient: geminiSpy, db, runTx, env: testEnv }
    );
    expect(res2.assistantMessage.outcome).toBe('STATUS_REDIRECT');
    expect(geminiSpy.models.generateContent).not.toHaveBeenCalled();
  });
});
