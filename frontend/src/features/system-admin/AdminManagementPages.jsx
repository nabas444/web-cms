import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  getRoleMatrix,
  listCrossCollegeScopes,
  listDisplayTitles,
  listGlobalAudit,
  listWorkflows,
  setDisplayTitle,
} from '../../api/endpoints/admin.js';
import {
  Button,
  Card,
  DataTable,
  Field,
  FilterBar,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  PageHeader,
  Pagination,
  StatusBadge,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

export { AdminUsersPage } from './AdminUsersPage.jsx';

export function AdminRolesPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-roles'],
    queryFn: getRoleMatrix,
  });

  const columns = [
    {
      key: 'roleCode',
      label: 'Role ID (immutable)',
      render: (r) => <span className="font-mono text-xs font-semibold text-brand-text">{r.roleCode}</span>,
    },
    {
      key: 'defaultTitle',
      label: 'Default title',
      render: (r) => <span className="font-semibold text-ink">{r.defaultTitle}</span>,
    },
    {
      key: 'isApproving',
      label: 'Approving',
      render: (r) => (
        <StatusBadge tone={r.isApproving ? 'info' : 'neutral'} label={r.isApproving ? 'Yes' : 'No'} />
      ),
    },
    {
      key: 'permissions',
      label: 'Permissions',
      sortable: false,
      render: (r) =>
        (r.permissions || []).length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {r.permissions.map((p) => (
              <span
                key={p.code}
                className="rounded-md border border-border bg-surface-subtle px-2 py-0.5 font-mono text-[11px] font-medium text-ink-muted"
              >
                {p.code}
              </span>
            ))}
          </div>
        ) : (
          <span className="text-xs text-ink-subtle">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Roles & Permissions"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Roles & Permissions' }]}
        subtitle="Read-only pilot role permission matrix (SA-10; matrix editor is post-pilot)."
        statusPills={<StatusBadge tone="neutral" label="Read-only in pilot" />}
      />

      <Card title="Pilot RBAC matrix">
        <DataTable
          columns={columns}
          rows={data || []}
          rowKey={(r) => r.roleId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          searchable
          searchPlaceholder="Search role code or title…"
          searchAriaLabel="Search roles"
          searchKeys={['roleCode', 'defaultTitle']}
          sortable
          defaultSortKey="roleCode"
          exportFilename="aau-role-matrix.csv"
          exportColumns={[
            { key: 'roleCode', label: 'Role ID' },
            { key: 'defaultTitle', label: 'Default Title' },
            { key: 'isApproving', label: 'Approving Role' },
          ]}
        />
      </Card>
    </div>
  );
}

export function AdminTitlesPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-titles'],
    queryFn: listDisplayTitles,
  });
  const [drafts, setDrafts] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [savedMsg, setSavedMsg] = useState(null);

  const columns = [
    {
      key: 'roleCode',
      label: 'Role code',
      render: (r) => <span className="font-mono text-xs font-semibold text-brand-text">{r.roleCode}</span>,
    },
    {
      key: 'defaultTitle',
      label: 'Default title',
      render: (r) => <span className="text-ink-muted">{r.defaultTitle}</span>,
    },
    {
      key: 'effectiveTitle',
      label: 'Display title (FR-119)',
      sortable: false,
      render: (r) => {
        const currentVal = drafts[r.roleId] ?? r.effectiveTitle;
        const isDirty = drafts[r.roleId] !== undefined && drafts[r.roleId].trim() !== r.effectiveTitle;
        return (
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-[200px] flex-1">
              <Field
                id={`title-${r.roleId}`}
                label=""
                aria-label={`Display title for ${r.roleCode}`}
                value={currentVal}
                onChange={(e) => setDrafts((prev) => ({ ...prev, [r.roleId]: e.target.value }))}
              />
            </div>
            <Button
              variant={isDirty ? 'primary' : 'secondary'}
              size="sm"
              loading={savingId === r.roleId}
              disabled={!currentVal.trim() || !isDirty}
              onClick={async () => {
                const val = currentVal.trim();
                if (!val) return;
                setSavingId(r.roleId);
                try {
                  await setDisplayTitle(r.roleId, val);
                  setSavedMsg(`Updated display title for ${r.roleCode}.`);
                  setDrafts((prev) => {
                    const next = { ...prev };
                    delete next[r.roleId];
                    return next;
                  });
                  await refetch();
                } finally {
                  setSavingId(null);
                }
              }}
            >
              Save
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Display Titles"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Display Titles' }]}
        subtitle="Update UI labels without altering role permissions or historical audit logs (FR-119, FR-120)."
      />
      {savedMsg && <InfoBanner tone="success">{savedMsg}</InfoBanner>}
      <Card title="Configurable office & role titles">
        <DataTable
          columns={columns}
          rows={data || []}
          rowKey={(r) => r.roleId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          searchable
          searchPlaceholder="Search role code or title…"
          searchAriaLabel="Search display titles"
          searchKeys={['roleCode', 'defaultTitle', 'effectiveTitle']}
          sortable
          defaultSortKey="roleCode"
        />
      </Card>
    </div>
  );
}

export function AdminWorkflowsPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-workflows'],
    queryFn: listWorkflows,
  });

  const columns = [
    {
      key: 'typeCode',
      label: 'Type code',
      render: (r) => <span className="font-mono text-xs font-semibold text-brand-text">{r.typeCode}</span>,
    },
    {
      key: 'name',
      label: 'Clearance form',
      render: (r) => <span className="font-semibold text-ink">{r.name}</span>,
    },
    {
      key: 'formNoLabel',
      label: 'Official form no. (DC-06)',
      render: (r) => <span className="text-ink-muted">{r.formNoLabel}</span>,
    },
    {
      key: 'activeVersionNo',
      label: 'Active version',
      render: (r) => <StatusBadge tone="info" label={`v${r.activeVersionNo || 1}`} />,
    },
    {
      key: 'stageCount',
      label: 'Stages',
      render: (r) => (
        <span className="font-semibold text-ink tabular-nums">{r.stageCount} sequential</span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Form Workflows"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Form Workflows' }]}
        subtitle="Versioned sequential workflows for AAU pilot clearance forms."
      />
      <InfoBanner
        tone="info"
        title="Sequential routing policy (BR-015)"
        details="Every active workflow runs sequentially and ends with the Registrar Office locked as the final approving stage."
      >
        Sequential routing with Registrar Office locked last.
      </InfoBanner>
      <Card title="Active clearance form definitions">
        <DataTable
          columns={columns}
          rows={data || []}
          rowKey={(r) => r.formTypeId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          sortable
          defaultSortKey="typeCode"
          exportFilename="aau-form-workflows.csv"
        />
      </Card>
    </div>
  );
}

export function AdminCrossCollegePage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-cross-college'],
    queryFn: listCrossCollegeScopes,
  });

  const columns = [
    {
      key: 'officeTitle',
      label: 'Cross-college office',
      render: (r) => <span className="font-semibold text-ink">{r.officeTitle}</span>,
    },
    { key: 'formName', label: 'Form' },
    {
      key: 'appliesTo',
      label: 'Rule scope',
      render: (r) => <StatusBadge tone="info" label={r.appliesTo} />,
    },
    {
      key: 'campus',
      label: 'Campus',
      render: (r) => <span className="text-ink-muted">{r.campus || 'All campuses'}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={r.status === 'ACTIVE' ? 'success' : 'neutral'} label={r.status} />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cross-College Offices"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Cross-College Offices' }]}
        subtitle="Kennedy Library local (6 Kilo) and university-wide (Graduate & Lost ID) routing rules (DC-12, SA-15)."
      />
      <Card title="Cross-college routing scopes">
        <DataTable
          columns={columns}
          rows={data || []}
          rowKey={(r) => r.scopeId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          searchable
          searchPlaceholder="Search office, form, or campus…"
          searchAriaLabel="Search cross-college offices"
          searchKeys={['officeTitle', 'formName', 'appliesTo', 'campus']}
          statusFilterKey="status"
          statusOptions={[
            { value: 'ACTIVE', label: 'Active' },
            { value: 'INACTIVE', label: 'Inactive' },
          ]}
          sortable
          defaultSortKey="officeTitle"
          exportFilename="aau-cross-college-offices.csv"
        />
      </Card>
    </div>
  );
}

export function AdminAuditPage() {
  const [page, setPage] = useState(1);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-audit', page],
    queryFn: () => listGlobalAudit({ page, pageSize: 25 }),
  });

  const items = useMemo(() => data?.items || [], [data]);
  const distinctActors = useMemo(
    () => new Set(items.map((r) => r.actorName).filter(Boolean)).size,
    [items]
  );

  const columns = [
    {
      key: 'occurredAt',
      label: 'Timestamp',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {formatDateTime(r.occurredAt)}
        </span>
      ),
    },
    {
      key: 'auditRef',
      label: 'Ref',
      render: (r) => <span className="font-mono text-xs font-semibold text-brand-text">{r.auditRef}</span>,
    },
    {
      key: 'collegeCode',
      label: 'Scope',
      render: (r) => <StatusBadge tone="neutral" label={r.collegeCode || 'PLATFORM'} />,
    },
    {
      key: 'actorName',
      label: 'Actor',
      render: (r) => <span className="font-medium text-ink">{r.actorName}</span>,
    },
    {
      key: 'action',
      label: 'Action',
      render: (r) => <StatusBadge tone="info" label={r.action} />,
    },
    {
      key: 'entityType',
      label: 'Entity',
      render: (r) => <span className="text-xs text-ink-muted">{r.entityType}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Global Audit Log"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Audit Log' }]}
        subtitle="Append-only university-wide governance and clearance audit log (SA-22, BR-067)."
        statusPills={<StatusBadge tone="info" label="Immutable ledger" />}
      />

      <section aria-label="Audit summary" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {isLoading ? (
          <>
            <KpiCardSkeleton />
            <KpiCardSkeleton />
            <KpiCardSkeleton />
          </>
        ) : (
          <>
            <KpiCard
              label="Total Audit Events"
              value={data?.total ?? items.length}
              hint="Append-only records"
              accent="cobalt"
              icon="BookOpen"
            />
            <KpiCard
              label="Events on Current Page"
              value={items.length}
              hint={`Page ${data?.page ?? 1}`}
              accent="sky"
              icon="ListChecks"
            />
            <KpiCard
              label="Active Actors (Page)"
              value={distinctActors}
              hint="Distinct staff/system actors"
              accent="indigo"
              icon="Shield"
            />
          </>
        )}
      </section>

      <Card title="Audit trail entries" subtitle="Search within loaded entries or export as CSV.">
        <DataTable
          columns={columns}
          rows={items}
          rowKey={(r) => r.auditId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          searchable
          searchPlaceholder="Search ref, actor, action, or entity…"
          searchAriaLabel="Search audit log"
          searchKeys={['auditRef', 'collegeCode', 'actorName', 'action', 'entityType']}
          sortable
          defaultSortKey="occurredAt"
          defaultSortDir="desc"
          exportFilename={`aau-global-audit-page-${page}.csv`}
          exportColumns={[
            { key: 'occurredAt', label: 'Timestamp' },
            { key: 'auditRef', label: 'Ref' },
            { key: 'collegeCode', label: 'Scope' },
            { key: 'actorName', label: 'Actor' },
            { key: 'action', label: 'Action' },
            { key: 'entityType', label: 'Entity' },
          ]}
        />
        {data && (
          <Pagination
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            onPageChange={setPage}
          />
        )}
      </Card>
    </div>
  );
}
