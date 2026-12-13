import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/AuthContext.jsx';
import { listOfficeTasks } from '../../api/endpoints/office.js';
import {
  Card,
  DataTable,
  FilterChips,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  StatusBadge,
  Tabs,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';
import { statusTone } from '../shared/statusMaps.js';

export function OfficeQueuePage() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const [tab, setTab] = useState('PENDING');
  const [q, setQ] = useState('');
  const [scopeTag, setScopeTag] = useState('');
  const [owningCollegeId, setOwningCollegeId] = useState('');
  const [page, setPage] = useState(1);

  const isRegistrar = user?.roleCodes?.includes('ROLE_REGISTRAR_OFFICER');
  const isLibrary = user?.office?.officeTypeCode === 'LIBRARY';

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['office-tasks', tab, q, scopeTag, owningCollegeId, page],
    queryFn: () =>
      listOfficeTasks({
        tab,
        q,
        scopeTag: scopeTag || undefined,
        owningCollegeId: owningCollegeId || undefined,
        page,
        pageSize: 20,
      }),
  });

  const isCrossCollege = data?.officeScopeType === 'CROSS_COLLEGE';

  const counts = data?.counts || {};
  const tabItems = [
    { key: 'PENDING', label: 'Pending', count: counts.pending },
    { key: 'OVERDUE', label: 'Overdue', count: counts.overdue },
    { key: 'RESUBMITTED', label: 'Resubmitted', count: counts.resubmitted },
    ...(isRegistrar
      ? [
          { key: 'PAYMENT_2', label: 'Payment 2' },
          { key: 'WAITING', label: 'Waiting', count: counts.waiting },
        ]
      : []),
    { key: 'RETURNED', label: 'Returned', count: counts.returned },
    { key: 'DECIDED', label: 'Decided', count: counts.decided },
  ];

  const columns = [
    {
      key: 'referenceNo',
      label: 'Reference',
      render: (r) => (
        <Link
          to={`/office/tasks/${r.taskId}`}
          className="font-mono text-xs font-semibold text-brand-text hover:underline"
        >
          {r.referenceNo}
        </Link>
      ),
    },
    {
      key: 'studentName',
      label: 'Student',
      render: (r) => (
        <div>
          <p className="font-semibold text-ink">{r.studentName}</p>
          <p className="text-xs text-ink-subtle">
            {r.studentNumber} · {r.collegeCode}
          </p>
        </div>
      ),
    },
    { key: 'formName', label: 'Form' },
    ...(isCrossCollege
      ? [
          {
            key: 'scopeTag',
            label: 'Scope',
            render: (r) => (
              <StatusBadge
                tone={r.scopeTag === 'CROSS_COLLEGE' ? 'info' : 'neutral'}
                label={r.scopeTag === 'CROSS_COLLEGE' ? 'Cross-college' : 'Local'}
              />
            ),
          },
        ]
      : []),
    {
      key: 'displayState',
      label: 'Status',
      render: (r) => (
        <StatusBadge
          tone={statusTone(r.displayState)}
          label={t(`status.${r.displayState}`, r.displayState)}
        />
      ),
    },
    {
      key: 'roundNo',
      label: 'Round',
      render: (r) => <span className="text-xs text-ink-muted">Round {r.roundNo}</span>,
    },
    {
      key: 'activatedAt',
      label: 'Activated',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {formatDateTime(r.activatedAt)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={isLibrary ? 'Library Queue' : 'Task Queue'}
        breadcrumbs={[
          { label: 'Home', to: '/office' },
          { label: isLibrary ? 'Library Queue' : 'Task Queue' },
        ]}
        subtitle="Review pending clearance requests sequentially and record your office decision."
      />

      <Card title="Queue tasks" subtitle="Filter by workflow status, scope, or student details.">
        <div className="space-y-4">
          <Tabs
            items={tabItems}
            activeKey={tab}
            onChange={(next) => {
              setTab(next);
              setPage(1);
            }}
            ariaLabel="Task queue status filters"
          />

          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full max-w-md">
              <SearchInput
                value={q}
                onChange={(val) => {
                  setQ(val);
                  setPage(1);
                }}
                placeholder="Search reference, form no., student name or ID…"
              />
            </div>

            {isCrossCollege && (
              <>
                <FilterChips
                  ariaLabel="Kennedy Library scope filter"
                  value={scopeTag}
                  onChange={(val) => {
                    setScopeTag(val);
                    setPage(1);
                  }}
                  options={[
                    { value: '', label: 'All scopes' },
                    { value: 'LOCAL', label: 'Local (6 Kilo)' },
                    { value: 'CROSS_COLLEGE', label: 'Cross-college' },
                  ]}
                />
                {data?.owningColleges?.length > 0 && (
                  <div className="w-56">
                    <Select
                      id="owning-college-filter"
                      label="Owning college"
                      value={owningCollegeId}
                      onChange={(e) => {
                        setOwningCollegeId(e.target.value);
                        setPage(1);
                      }}
                      options={[
                        { value: '', label: 'All colleges' },
                        ...data.owningColleges.map((c) => ({
                          value: String(c.collegeId),
                          label: `${c.code} — ${c.name}`,
                        })),
                      ]}
                    />
                  </div>
                )}
              </>
            )}
          </div>

          <DataTable
            columns={columns}
            rows={data?.items || []}
            rowKey={(r) => r.taskId}
            loading={isLoading}
            error={error?.message}
            onRetry={refetch}
            sortable
            defaultSortKey="activatedAt"
            emptyTitle="No tasks in this tab"
            emptyDescription="Switch tabs or adjust your search query."
          />

          {data && (
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              onPageChange={setPage}
            />
          )}
        </div>
      </Card>
    </div>
  );
}
