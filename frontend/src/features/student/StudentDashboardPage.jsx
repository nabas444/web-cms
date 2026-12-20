import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/AuthContext.jsx';
import { Icons } from '../../design-system/icons.js';
import {
  Button,
  Card,
  CountdownCard,
  ErrorState,
  PageHeader,
  ProgressRing,
  Skeleton,
  StatusBadge,
} from '../../design-system/components/index.js';
import { useStudentDashboardData } from '../../hooks/useStudentDashboardData.js';
import { formatDateTime } from '../shared/formatters.js';
import { statusTone } from '../shared/statusMaps.js';

const FORM_VISUALS = {
  UNDERGRAD: { icon: Icons.GraduationCap, tint: 'bg-brand-soft text-brand-text' },
  UNDERGRADUATE: { icon: Icons.GraduationCap, tint: 'bg-brand-soft text-brand-text' },
  EVENING: { icon: Icons.Clock, tint: 'bg-status-info-bg text-status-info-text' },
  GRADUATE: { icon: Icons.Award, tint: 'bg-status-success-bg text-status-success-text' },
  LOST_ID: { icon: Icons.CreditCard, tint: 'bg-status-warning-bg text-status-warning-text' },
};

const STEP_STYLE = {
  APPROVED: {
    ring: 'bg-status-success-bg text-status-success-text border-status-success-border',
    icon: Icons.Check,
  },
  PENDING: {
    ring: 'bg-status-warning-bg text-status-warning-text border-status-warning-border',
    icon: Icons.Clock,
  },
  RETURNED: {
    ring: 'bg-status-danger-bg text-status-danger-text border-status-danger-border',
    icon: Icons.AlertCircle,
  },
  SKIPPED: {
    ring: 'bg-surface-subtle text-ink-subtle border-border',
    icon: Icons.X,
  },
  WAITING: {
    ring: 'bg-surface-subtle text-ink-subtle border-border',
    icon: Icons.ChevronRight,
  },
};

/**
 * Student Portal Dashboard (UI-01):
 * Progress-first, light & scannable. Hero progress ring + visual step timeline +
 * 1-line next step, deadline countdown card, recent activity & notices, AI Assistant entry,
 * and icon cards to start a request. Zero data tables, zero CSV export, zero system pills.
 */
export function StudentDashboardPage() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const {
    currentRequest,
    progress,
    deadline,
    recentActivity,
    announcements,
    forms,
    unreadNotices,
    isLoading,
    error,
    refetch,
  } = useStudentDashboardData();

  const firstName = user?.fullName ? user.fullName.split(' ')[0] : null;

  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title={firstName ? `Welcome, ${firstName}` : 'My Clearance'}
        breadcrumbs={[{ label: 'Home', to: '/student' }, { label: 'My Clearance' }]}
        subtitle="Your clearance progress, next step, and deadlines at a glance."
        actions={
          <>
            <Link
              to="/student/requests"
              className="inline-flex min-h-[38px] items-center rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
            >
              My requests
            </Link>
            <Link
              to={progress.ctaTo}
              className="inline-flex min-h-[38px] items-center rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
            >
              {progress.ctaLabel}
            </Link>
          </>
        }
      />

      {/* PRIMARY HERO: Clearance Progress Ring + Office Step Timeline + 1-Line Next Step */}
      {isLoading ? (
        <Skeleton className="h-56 w-full rounded-2xl" />
      ) : (
        <section
          aria-label="Current clearance progress"
          className="rounded-2xl border border-border bg-surface p-6 shadow-card"
        >
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center">
            {/* Ring + Status */}
            <div className="flex items-center gap-5">
              <ProgressRing
                percent={progress.percent}
                tone={progress.statusTone}
                approved={progress.approved}
                total={progress.total}
              />
              <div className="min-w-0 space-y-1.5">
                <StatusBadge tone={progress.statusTone} label={progress.statusLabel} />
                <h2 className="text-lg font-bold tracking-tight text-ink">
                  {currentRequest ? currentRequest.referenceNo : 'No active clearance yet'}
                </h2>
                <p className="text-xs font-medium text-ink-muted">{progress.nextStepLine}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Link
                    to={progress.ctaTo}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-brand px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
                  >
                    <span>{progress.ctaLabel}</span>
                    <Icons.ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                  </Link>
                  {currentRequest?.typeCode === 'LOST_ID' && (
                    <Link
                      to={`/student/requests/${currentRequest.requestId}/gate`}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition hover:bg-surface-subtle"
                    >
                      <Icons.ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 text-brand-text" />
                      <span>Gate display</span>
                    </Link>
                  )}
                </div>
              </div>
            </div>

            {/* Visual Step Timeline of Offices */}
            {currentRequest?.route?.length > 0 && (
              <div className="flex-1 border-t border-border pt-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                    Office approval steps
                  </p>
                  <span className="text-xs font-medium text-ink-muted tabular-nums">
                    {progress.approved} of {progress.total} approved
                  </span>
                </div>
                <ol
                  aria-label="Clearance office steps"
                  className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                >
                  {currentRequest.route.map((step) => {
                    const style = STEP_STYLE[step.state] || STEP_STYLE.WAITING;
                    const StepIcon = style.icon;
                    return (
                      <li
                        key={step.sequenceNo}
                        className="flex items-center gap-2.5 rounded-xl border border-border bg-surface-subtle px-3 py-2"
                      >
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${style.ring}`}
                        >
                          <StepIcon aria-hidden="true" className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-ink">
                            {step.sequenceNo}. {step.officeTitle}
                          </p>
                          <p className="text-[11px] text-ink-subtle">
                            {t(`status.${step.state}`, step.state)}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
          </div>
        </section>
      )}

      {/* SECONDARY ROW: Deadline Countdown + Recent Activity & Notices + Clearance Assistant */}
      <section
        aria-label="Deadlines, activity, and help"
        className="grid grid-cols-1 gap-4 lg:grid-cols-12"
      >
        <div className="lg:col-span-4">
          {isLoading ? (
            <Skeleton className="h-44 w-full rounded-2xl" />
          ) : deadline ? (
            <CountdownCard
              title={deadline.isReturnLimit ? 'Return limit' : 'Withdrawal deadline'}
              daysLeft={deadline.daysLeft}
              dateLabel={deadline.dateLabel}
              badgeLabel="Academic calendar"
              details={deadline.details}
              className="h-full"
            />
          ) : (
            <CountdownCard
              title="Clearance deadline"
              valueLabel="No active cutoff"
              helper="Check calendar notices for updates."
              tone="info"
              className="h-full"
            />
          )}
        </div>

        <div className="lg:col-span-5">
          <Card
            title="Recent activity & notices"
            action={
              <div className="flex items-center gap-2">
                {unreadNotices > 0 && (
                  <StatusBadge tone="info" label={`${unreadNotices} unread`} />
                )}
                <Link
                  to="/announcements"
                  className="text-xs font-semibold text-brand-text hover:underline"
                >
                  All notices
                </Link>
              </div>
            }
            className="h-full"
          >
            {isLoading ? (
              <div className="space-y-2.5">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : recentActivity.length === 0 && announcements.length === 0 ? (
              <p className="text-xs text-ink-subtle">
                Office decisions and university announcements will appear here.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {recentActivity.slice(0, 2).map((act) => (
                  <li key={act.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-status-success-bg text-status-success-text">
                        <Icons.CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-ink">{act.title}</p>
                        <p className="text-[11px] text-ink-subtle">
                          {formatDateTime(act.decidedAt)}
                        </p>
                      </div>
                    </div>
                    <StatusBadge
                      tone={statusTone(act.state)}
                      label={t(`status.${act.state}`, act.state)}
                    />
                  </li>
                ))}
                {announcements.slice(0, 2).map((notice) => (
                  <li key={notice.announcementId} className="flex items-start justify-between gap-3 py-2.5 last:pb-0">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className="relative mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand-text">
                        <Icons.Bell aria-hidden="true" className="h-3.5 w-3.5" />
                        {!notice.isRead && (
                          <span
                            aria-label="Unread"
                            className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-brand"
                          />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-xs font-semibold text-ink">{notice.title}</p>
                          {notice.isEdited && (
                            <StatusBadge tone="neutral" label="Edited" />
                          )}
                        </div>
                        <p className="line-clamp-1 text-[11px] text-ink-muted">{notice.body}</p>
                      </div>
                    </div>
                    {notice.publishedAt && (
                      <span className="shrink-0 text-[11px] text-ink-subtle tabular-nums">
                        {String(notice.publishedAt).slice(0, 10)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="lg:col-span-3">
          <Card className="flex h-full flex-col justify-between">
            <div>
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-brand-text">
                <Icons.Sparkles aria-hidden="true" className="h-5 w-5" />
              </span>
              <h2 className="mt-3 text-sm font-bold text-ink">Clearance Assistant</h2>
              <p className="mt-1 text-xs text-ink-muted">
                Quick answers on AAU forms, offices, and Lost ID rules.
              </p>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => window.dispatchEvent(new CustomEvent('aau:open-ai-assistant'))}
              >
                Ask assistant
              </Button>
              <Link
                to="/help"
                className="text-xs font-semibold text-brand-text hover:underline px-1.5"
              >
                Help guide
              </Link>
            </div>
          </Card>
        </div>
      </section>

      {/* BOTTOM SECTION: Icon Cards to Start a Clearance Request */}
      <section aria-label="Start a clearance request">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-ink">Start a clearance request</h2>
            <p className="text-xs text-ink-muted">Pick your clearance type to begin or continue.</p>
          </div>
          <Link to="/student/request" className="text-xs font-semibold text-brand-text hover:underline">
            Compare all forms
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {isLoading
            ? Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={idx} className="h-32 w-full rounded-2xl" />
              ))
            : forms.map((f) => {
                const visual = FORM_VISUALS[f.typeCode] || {
                  icon: Icons.FileText,
                  tint: 'bg-brand-soft text-brand-text',
                };
                const FormIcon = visual.icon;
                return (
                  <Link
                    key={f.typeCode}
                    to={
                      f.openRequestId
                        ? `/student/requests/${f.openRequestId}`
                        : `/student/request/${f.typeCode}`
                    }
                    className="group flex flex-col justify-between rounded-2xl border border-border bg-surface p-4 shadow-card transition-all hover:-translate-y-0.5 hover:border-brand/50 hover:shadow-card-hover focus:outline-none focus:ring-2 focus:ring-brand/40"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${visual.tint}`}
                      >
                        <FormIcon aria-hidden="true" className="h-5 w-5" />
                      </span>
                      {f.openRequestId ? (
                        <StatusBadge tone="warning" label="In progress" />
                      ) : f.suggested ? (
                        <StatusBadge tone="info" label="Suggested" />
                      ) : null}
                    </div>

                    <div className="mt-3">
                      <p className="text-sm font-bold text-ink group-hover:text-brand-text">
                        {f.name}
                      </p>
                      <p className="mt-0.5 text-xs text-ink-subtle">
                        {f.officeCount} offices · {f.formNoLabel}
                      </p>
                    </div>
                  </Link>
                );
              })}
        </div>
      </section>
    </div>
  );
}
