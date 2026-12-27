import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listDisplayTitles, setDisplayTitle } from '../../api/endpoints/admin.js';
import {
  Button,
  Card,
  DataTable,
  Field,
  InfoBanner,
  InfoIcon,
  PageHeader,
} from '../../design-system/components/index.js';

export { AdminUsersPage } from './AdminUsersPage.jsx';
export { AdminRolesPage } from './AdminRolesPage.jsx';

export function AdminTitlesPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-titles'],
    queryFn: listDisplayTitles,
  });
  const [drafts, setDrafts] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [savedMsg, setSavedMsg] = useState(null);
  const [saveError, setSaveError] = useState(null);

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
      label: 'Display title',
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
                setSavedMsg(null);
                setSaveError(null);
                try {
                  await setDisplayTitle(r.roleId, val);
                  setSavedMsg(`Updated display title for ${r.roleCode}.`);
                  setDrafts((prev) => {
                    const next = { ...prev };
                    delete next[r.roleId];
                    return next;
                  });
                  await refetch();
                } catch (err) {
                  setSaveError(err?.message || 'Could not update display title. Please try again.');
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
      />
      {savedMsg && <InfoBanner tone="success">{savedMsg}</InfoBanner>}
      {saveError && <InfoBanner tone="danger">{saveError}</InfoBanner>}
      <Card
        title={
          <span className="inline-flex items-center gap-1.5">
            Role &amp; office titles
            <InfoIcon
              label="About display titles"
              text="Changing a title updates its label without affecting permissions or past records."
            />
          </span>
        }
      >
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
