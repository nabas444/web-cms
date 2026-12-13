import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  createChatConversation,
  sendChatMessage,
} from '../../api/endpoints/ai.js';
import { Icons } from '../../design-system/icons.js';
import { Button, InfoBanner } from '../../design-system/components/index.js';

/**
 * Student AI Clearance Assistant Panel (UI-10, UC-50, UC-51, FR-126 to FR-131, Report Figure 6).
 * - English only in pilot, informational only, never reads personal clearance records.
 * - Docked floating launcher positioned above footer & mobile bottom nav so it never overlaps links.
 */
export function AiAssistantPanel({ defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const [conversationId, setConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [unavailableError, setUnavailableError] = useState(null);

  useEffect(() => {
    function onOpenEvent() {
      setOpen(true);
    }
    window.addEventListener('aau:open-ai-assistant', onOpenEvent);
    return () => window.removeEventListener('aau:open-ai-assistant', onOpenEvent);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  async function handleSend(e) {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;

    setSending(true);
    setUnavailableError(null);
    try {
      let convId = conversationId;
      if (!convId) {
        const created = await createChatConversation(text.slice(0, 80));
        convId = created.conversationId;
        setConversationId(convId);
      }

      const res = await sendChatMessage(convId, text);
      setInput('');
      setMessages((prev) => [
        ...prev,
        res.userMessage,
        { ...res.assistantMessage, redirectPath: res.redirectPath },
      ]);
    } catch (err) {
      setUnavailableError(
        err.message ||
          'The AI Clearance Assistant is temporarily unavailable. Visit the Help page or contact your college office.'
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open AAU Clearance Assistant"
          className="fixed bottom-20 right-4 z-40 inline-flex min-h-[42px] items-center gap-2 rounded-full border border-brand/30 bg-brand px-4 py-2 text-xs font-semibold text-white shadow-card-hover transition hover:bg-brand-hover focus:outline-none focus:ring-2 focus:ring-brand/40 md:bottom-16 md:right-6"
        >
          <Icons.Sparkles aria-hidden="true" className="h-4 w-4" />
          <span>Clearance Assistant</span>
        </button>
      )}

      {open && (
        <aside
          role="dialog"
          aria-label="AAU Clearance Assistant"
          className="fixed bottom-0 right-0 z-50 flex h-[85vh] w-full max-w-md flex-col border-l border-t border-border-strong bg-surface shadow-tooltip sm:bottom-16 sm:right-6 sm:h-[560px] sm:rounded-2xl sm:border"
        >
          <header className="flex items-center justify-between border-b border-border bg-brand px-4 py-3 text-white sm:rounded-t-2xl">
            <div className="flex items-center gap-2">
              <Icons.Sparkles aria-hidden="true" className="h-4 w-4" />
              <h2 className="text-sm font-semibold">AAU Clearance Assistant (English)</h2>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close Clearance Assistant"
              className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-surface/15 focus:outline-none focus:ring-2 focus:ring-white/50"
            >
              <Icons.X aria-hidden="true" className="h-4 w-4" />
            </button>
          </header>

          <div className="border-b border-border bg-surface-subtle px-3.5 py-2 text-xs text-ink-muted">
            <strong className="text-ink">Informational only:</strong> Answers come from approved AAU
            documents and never read or change personal clearance records.
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-4 text-sm">
            {messages.length === 0 && (
              <p className="text-xs text-ink-muted">
                Ask about AAU clearance forms, offices, deadlines, or Lost ID procedures.
              </p>
            )}

            {messages.map((m) => (
              <div
                key={m.messageId}
                className={`rounded-xl p-3 ${
                  m.role === 'USER'
                    ? 'ml-8 bg-brand text-white'
                    : 'mr-4 border border-border bg-surface-subtle text-ink'
                }`}
              >
                <p className="whitespace-pre-wrap">{m.content}</p>
                {m.citations?.length > 0 && (
                  <div className="mt-2 border-t border-border pt-1.5 text-xs text-ink-muted">
                    <span className="font-semibold text-ink">Sources: </span>
                    {m.citations.map((c, idx) => (
                      <span key={`${c.title}-${idx}`}>
                        {idx > 0 ? ', ' : ''}
                        {c.title}
                        {c.pageNumber ? ` (p. ${c.pageNumber})` : ''}
                      </span>
                    ))}
                  </div>
                )}
                {m.redirectPath && (
                  <div className="mt-2">
                    <Link
                      to={m.redirectPath}
                      onClick={() => setOpen(false)}
                      className="inline-flex items-center rounded-xl bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-hover"
                    >
                      Open Status Tracking
                    </Link>
                  </div>
                )}
              </div>
            ))}

            {unavailableError && (
              <InfoBanner tone="warning" title="Assistant unavailable">
                <span>{unavailableError}</span>{' '}
                <Link
                  to="/help"
                  onClick={() => setOpen(false)}
                  className="font-semibold text-brand-text underline"
                >
                  Open Help &amp; Contact Offices
                </Link>
              </InfoBanner>
            )}
          </div>

          <form onSubmit={handleSend} className="flex gap-2 border-t border-border p-3">
            <label htmlFor="ai-question-input" className="sr-only">
              Ask a clearance question
            </label>
            <input
              id="ai-question-input"
              type="text"
              maxLength={1000}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about clearance rules or documents…"
              className="min-h-[42px] flex-1 rounded-xl border border-border-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-placeholder focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
            />
            <Button type="submit" variant="primary" loading={sending} disabled={!input.trim()}>
              Ask
            </Button>
          </form>
        </aside>
      )}
    </>
  );
}
