import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { verifyRecord } from '../../api/endpoints/public.js';
import { Stripe } from '../../app-shell/Stripe.jsx';
import { Footer } from '../../app-shell/Footer.jsx';
import { Icons } from '../../design-system/icons.js';
import {
  Button,
  Card,
  Field,
  InfoBanner,
  Skeleton,
  StatusBadge,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

export function VerifyPage() {
  const { qrToken } = useParams();
  const navigate = useNavigate();
  const [tokenInput, setTokenInput] = useState(qrToken || '');

  const { data, isLoading, error } = useQuery({
    queryKey: ['public-verify', qrToken],
    queryFn: () => verifyRecord(qrToken),
    enabled: Boolean(qrToken),
    retry: false,
  });

  function handleSubmit(e) {
    e.preventDefault();
    const cleaned = tokenInput.trim();
    if (cleaned) navigate(`/verify/${encodeURIComponent(cleaned)}`);
  }

  const isNotFound = error?.status === 404;

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <Stripe />
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <img
              src="/aau-logo.jpg"
              alt="Addis Ababa University seal"
              className="h-10 w-10 rounded-full object-cover ring-1 ring-border"
            />
            <div>
              <p className="text-sm font-bold text-ink">Addis Ababa University</p>
              <p className="text-xs text-ink-muted">Public Clearance Verification</p>
            </div>
          </div>
          <Link
            to="/signin"
            className="inline-flex min-h-[36px] items-center rounded-xl border border-border-strong bg-surface px-3.5 py-1.5 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
          >
            Sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Verify a Clearance Record</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Scan a completion QR code or paste the verification token — no sign-in required.
          </p>
        </div>

        <Card>
          <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Field
                id="qr-token-input"
                label="Verification token"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Paste verification token from QR link"
              />
            </div>
            <Button type="submit" variant="primary">
              Verify record
            </Button>
          </form>
        </Card>

        {qrToken && isLoading && <Skeleton className="h-56 w-full rounded-2xl" />}

        {qrToken && isNotFound && (
          <InfoBanner tone="danger" title="Record not found">
            No valid AAU Student Clearance Completion Record matches this token.
          </InfoBanner>
        )}

        {qrToken && error && !isNotFound && (
          <InfoBanner tone="danger" title="Verification error">
            {error.message}
          </InfoBanner>
        )}

        {data?.valid && (
          <div className="space-y-5">
            {data.integrity === 'HASH_OK' ? (
              <InfoBanner
                tone="success"
                title="Valid AAU Clearance Completion Record"
                details="The stored completion document matches its SHA-256 cryptographic fingerprint (HASH_OK)."
              >
                SHA-256 document integrity verified (HASH_OK).
              </InfoBanner>
            ) : (
              <InfoBanner
                tone="danger"
                title="Document integrity warning (HASH_MISMATCH)"
                details="The record exists, but the PDF file on disk did not match its recorded SHA-256 fingerprint. Contact the AAU Registrar Office before accepting this document."
              >
                PDF fingerprint mismatch — contact the Registrar Office.
              </InfoBanner>
            )}

            <Card
              title={data.referenceNo}
              subtitle={`${data.formName} · ${data.formNoLabel}`}
              action={
                <StatusBadge
                  tone={data.integrity === 'HASH_OK' ? 'success' : 'danger'}
                  label={data.integrity === 'HASH_OK' ? 'Verified' : 'Integrity mismatch'}
                />
              }
            >
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="rounded-xl border border-border bg-surface-subtle p-3.5">
                  <dt className="text-xs font-medium text-ink-subtle">Student name</dt>
                  <dd className="mt-0.5 font-semibold text-ink">{data.studentName}</dd>
                </div>
                <div className="rounded-xl border border-border bg-surface-subtle p-3.5">
                  <dt className="text-xs font-medium text-ink-subtle">Completed at</dt>
                  <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                    {formatDateTime(data.completedAt)}
                  </dd>
                </div>
              </dl>

              <div className="mt-5 border-t border-border pt-4">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                  Recorded approvals
                </h2>
                <ol className="mt-2.5 divide-y divide-border text-sm">
                  {(data.approvals || []).map((a) => (
                    <li
                      key={`${a.sequenceNo}-${a.officeTitle}`}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-status-success-bg text-status-success-text">
                          <Icons.Check aria-hidden="true" className="h-3.5 w-3.5" />
                        </span>
                        <span className="font-semibold text-ink">
                          {a.sequenceNo}. {a.officeTitle}
                        </span>
                      </div>
                      <span className="text-xs text-ink-muted tabular-nums">
                        {a.approverName} · {formatDateTime(a.decidedAt)}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            </Card>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
