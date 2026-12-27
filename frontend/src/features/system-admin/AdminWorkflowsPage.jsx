import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { listWorkflows } from '../../api/endpoints/admin.js';
import {
  Button,
  Card,
  DataTable,
  InfoBanner,
  PageHeader,
  StatusBadge,
} from '../../design-system/components/index.js';

export function AdminWorkflowsPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-workflows'],
    queryFn: listWorkflows,
  });

  const columns = [
    {
      key: 'name',
      label: 'Clearance form',
      render: (r) => (
        <div>
          <Link
            to={`/admin/workflows/${r.typeCode}`}
            className="font-semibold text-brand-text hover:underline"
          >
            {r.name}
          </Link>
          <div className="font-mono text-xs text-ink-muted">{r.typeCode}</div>
        </div>
      ),
    },
    {
      key: 'formNoLabel',
      label: 'Official form no.',
      render: (r) => <span className="text-ink-muted">{r.formNoLabel}</span>,
    },
    {
      key: 'activeVersionNo',
      label: 'Active version',
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge tone="info" label={`v${r.activeVersionNo || 1}`} />
          {r.draftWorkflowId && <StatusBadge tone="warning" label="Draft" />}
        </div>
      ),
    },
    {
      key: 'stageCount',
      label: 'Steps',
      render: (r) => (
        <span className="font-semibold text-ink tabular-nums">{r.stageCount} sequential</span>
      ),
    },
    {
      key: 'openRequestsCount',
      label: 'Open requests',
      render: (r) => (
        <span className="font-semibold text-ink tabular-nums">{r.openRequestsCount ?? 0}</span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      sortable: false,
      render: (r) => (
        <Link to={`/admin/workflows/${r.typeCode}`}>
          <Button size="sm" variant="secondary">
            Inspect workflow
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Form Workflows"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Form Workflows' }]}
        subtitle="Inspect sequential approval steps, college readiness, version history, and live route previews for each clearance form."
      />
      <InfoBanner tone="info" title="Sequential routing policy">
        Every active workflow runs strictly in sequence and ends with the Registrar Office locked as
        the final approving step. Select any form below to view its step diagram, readiness,
        metrics, version history, and route preview.
      </InfoBanner>
      <Card title="Clearance form workflows">
        <DataTable
          columns={columns}
          rows={data || []}
          rowKey={(r) => r.formTypeId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          searchable
          searchPlaceholder="Search form name or code…"
          searchAriaLabel="Search form workflows"
          searchKeys={['name', 'typeCode', 'formNoLabel']}
          sortable
          defaultSortKey="name"
          exportFilename="aau-form-workflows.csv"
        />
      </Card>
    </div>
  );
}
