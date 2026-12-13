import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { listForms } from '../../api/endpoints/forms.js';
import { Icons } from '../../design-system/icons.js';
import {
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
  StatusBadge,
} from '../../design-system/components/index.js';

const FORM_VISUALS = {
  UNDERGRAD: { icon: Icons.GraduationCap, tint: 'bg-brand-soft text-brand-text' },
  UNDERGRADUATE: { icon: Icons.GraduationCap, tint: 'bg-brand-soft text-brand-text' },
  EVENING: { icon: Icons.Clock, tint: 'bg-status-info-bg text-status-info-text' },
  GRADUATE: { icon: Icons.Award, tint: 'bg-status-success-bg text-status-success-text' },
  LOST_ID: { icon: Icons.CreditCard, tint: 'bg-status-warning-bg text-status-warning-text' },
};

/**
 * Student form chooser (/student/request, M-07).
 * Shows form number label (DC-06), resolved office count, and suggested form marker.
 */
export function ChooseFormPage() {
  const { data: forms, isLoading, error, refetch } = useQuery({
    queryKey: ['forms'],
    queryFn: listForms,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Start a Clearance Request"
        breadcrumbs={[
          { label: 'Home', to: '/student' },
          { label: 'Start Request' },
        ]}
        subtitle="Pick the clearance form matching your academic record."
      />

      {isLoading && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
        </div>
      )}

      {error && <ErrorState message={error.message} onRetry={refetch} />}

      {!isLoading && !error && (!forms || forms.length === 0) && (
        <EmptyState
          icon="FileText"
          title="No active forms available"
          description="Check back later or contact your college office."
        />
      )}

      {!isLoading && !error && forms?.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {forms.map((form) => {
            const visual = FORM_VISUALS[form.typeCode] || {
              icon: Icons.FileText,
              tint: 'bg-brand-soft text-brand-text',
            };
            const FormIcon = visual.icon;
            return (
              <div
                key={form.typeCode}
                className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-5 shadow-card transition hover:border-brand/40 hover:shadow-card-hover"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${visual.tint}`}
                      >
                        <FormIcon aria-hidden="true" className="h-5 w-5" />
                      </span>
                      <div>
                        <h2 className="text-sm font-bold text-ink">{form.name}</h2>
                        <p className="text-xs text-ink-subtle">{form.formNoLabel}</p>
                      </div>
                    </div>
                    {form.openRequestId ? (
                      <StatusBadge tone="warning" label="In progress" />
                    ) : form.suggested ? (
                      <StatusBadge tone="info" label="Suggested" />
                    ) : null}
                  </div>

                  {form.purpose && (
                    <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-ink-muted">
                      {form.purpose}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-surface-subtle px-2.5 py-1 font-medium text-ink">
                      <Icons.Building2 aria-hidden="true" className="h-3.5 w-3.5 text-ink-subtle" />
                      {form.officeCount} offices
                    </span>
                    {form.deadlineText && (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-status-warning-bg px-2.5 py-1 font-medium text-status-warning-text">
                        <Icons.Clock aria-hidden="true" className="h-3.5 w-3.5" />
                        {form.deadlineText}
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between gap-3 border-t border-border pt-3.5">
                  <span className="truncate text-xs text-ink-subtle">
                    {form.recordNote || 'Sequential online approval'}
                  </span>
                  <Link
                    to={
                      form.openRequestId
                        ? `/student/requests/${form.openRequestId}`
                        : `/student/request/${form.typeCode}`
                    }
                    className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-hover"
                  >
                    <span>{form.openRequestId ? 'Open request' : 'Start request'}</span>
                    <Icons.ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
