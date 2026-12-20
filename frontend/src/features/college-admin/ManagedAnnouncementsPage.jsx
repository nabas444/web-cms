import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  createAnnouncement,
  deleteAnnouncementDraft,
  listManagedAnnouncements,
  publishAnnouncement,
  unpublishAnnouncement,
  updateAnnouncement,
} from '../../api/endpoints/manageAnnouncements.js';
import {
  Button,
  Card,
  Checkbox,
  DataTable,
  Dialog,
  Field,
  InfoBanner,
  PageHeader,
  Select,
  StatusBadge,
  Textarea,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

function toLocalDateTimeInputValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatAudienceLabel(row) {
  if (row.audienceStudents && row.audienceStaff) return 'Students & Staff';
  if (row.audienceStudents) return 'Students';
  if (row.audienceStaff) return 'Staff';
  return 'None';
}

function statusBadgeTone(status) {
  if (status === 'PUBLISHED') return 'success';
  if (status === 'SCHEDULED') return 'info';
  if (status === 'UNPUBLISHED') return 'warning';
  return 'neutral';
}

const EMPTY_FORM = {
  title: '',
  body: '',
  category: 'NOTICE',
  audienceStudents: true,
  audienceStaff: true,
  isPinned: false,
  timing: 'NOW', // 'NOW' | 'DRAFT' | 'SCHEDULE'
  publishAtLocal: '',
};

export function ManagedAnnouncementsPage({ scopeTitle = 'College Announcements' }) {
  const { pathname } = useLocation();
  const homePath = pathname.startsWith('/admin') ? '/admin' : '/college';

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRow, setEditingRow] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [actionError, setActionError] = useState(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['managed-announcements', scopeTitle],
    queryFn: listManagedAnnouncements,
  });

  function openCompose() {
    setEditingRow(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setDialogOpen(true);
  }

  function openEdit(row) {
    setEditingRow(row);
    setForm({
      title: row.title || '',
      body: row.body || '',
      category: row.category || 'NOTICE',
      audienceStudents: Boolean(row.audienceStudents),
      audienceStaff: Boolean(row.audienceStaff),
      isPinned: Boolean(row.isPinned),
      timing: row.status === 'SCHEDULED' ? 'SCHEDULE' : 'DRAFT',
      publishAtLocal: row.status === 'SCHEDULED' ? toLocalDateTimeInputValue(row.publishedAt) : '',
    });
    setFormError(null);
    setDialogOpen(true);
  }

  function closeDialog() {
    setDialogOpen(false);
    setEditingRow(null);
    setFormError(null);
  }

  async function handleSubmit(e) {
    if (e) e.preventDefault();
    setFormError(null);

    const trimmedTitle = form.title.trim();
    const trimmedBody = form.body.trim();
    if (trimmedTitle.length < 3) {
      setFormError('Title must be at least 3 characters.');
      return;
    }
    if (trimmedBody.length < 5) {
      setFormError('Message body must be at least 5 characters.');
      return;
    }
    if (!form.audienceStudents && !form.audienceStaff) {
      setFormError('Select at least one audience (Students or Staff).');
      return;
    }

    const isEditingPublished = editingRow?.status === 'PUBLISHED';
    let publishAtIso = null;
    if (!isEditingPublished && form.timing === 'SCHEDULE') {
      if (!form.publishAtLocal) {
        setFormError('Choose a future date and time to schedule this announcement.');
        return;
      }
      const parsed = new Date(form.publishAtLocal);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        setFormError('Scheduled publish time must be in the future.');
        return;
      }
      publishAtIso = parsed.toISOString();
    }

    setSaving(true);
    setActionError(null);
    try {
      if (editingRow) {
        const patchPayload = {
          title: trimmedTitle,
          body: trimmedBody,
          category: form.category,
          audienceStudents: form.audienceStudents,
          audienceStaff: form.audienceStaff,
          isPinned: form.isPinned,
        };
        if (!isEditingPublished) {
          patchPayload.publishAt = form.timing === 'SCHEDULE' ? publishAtIso : null;
        }
        await updateAnnouncement(editingRow.announcementId, patchPayload);
        setFeedback(
          isEditingPublished
            ? 'Published announcement updated and marked as Edited.'
            : 'Announcement updated.'
        );
      } else {
        await createAnnouncement({
          title: trimmedTitle,
          body: trimmedBody,
          category: form.category,
          audienceStudents: form.audienceStudents,
          audienceStaff: form.audienceStaff,
          isPinned: form.isPinned,
          publishNow: form.timing === 'NOW',
          publishAt: form.timing === 'SCHEDULE' ? publishAtIso : null,
        });
        setFeedback(
          form.timing === 'NOW'
            ? 'Announcement published.'
            : form.timing === 'SCHEDULE'
              ? 'Announcement scheduled.'
              : 'Draft saved.'
        );
      }
      closeDialog();
      await refetch();
    } catch (err) {
      setFormError(err?.message || 'Unable to save announcement.');
    } finally {
      setSaving(false);
    }
  }

  async function runRowAction(fn, successMessage) {
    setActionError(null);
    setFeedback(null);
    try {
      await fn();
      setFeedback(successMessage);
      await refetch();
    } catch (err) {
      setActionError(err?.message || 'Action failed.');
    }
  }

  const columns = [
    {
      key: 'title',
      label: 'Title',
      render: (r) => (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-ink">{r.title}</span>
            {r.isPinned && <StatusBadge tone="info" label="Pinned" />}
            {r.isEdited && (
              <StatusBadge
                tone="warning"
                label="Edited"
                title={r.editedAt ? `Edited ${formatDateTime(r.editedAt)}` : 'Edited'}
              />
            )}
          </div>
          {r.publisherName && (
            <p className="mt-0.5 text-[11px] text-ink-subtle">By {r.publisherName}</p>
          )}
        </div>
      ),
    },
    {
      key: 'audience',
      label: 'Audience',
      render: (r) => <span className="text-xs text-ink-muted">{formatAudienceLabel(r)}</span>,
    },
    {
      key: 'category',
      label: 'Category',
      render: (r) => (
        <StatusBadge
          tone={r.category === 'DEADLINE' ? 'warning' : 'neutral'}
          label={r.category === 'DEADLINE' ? 'Deadline' : 'Notice'}
        />
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={statusBadgeTone(r.status)} label={r.status} />,
    },
    {
      key: 'readCount',
      label: 'Reads',
      align: 'right',
      render: (r) => (
        <span className="text-xs font-medium text-ink-muted tabular-nums">
          {Number(r.readCount ?? 0)}
        </span>
      ),
    },
    {
      key: 'publishedAt',
      label: 'Publish date',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-muted tabular-nums">
          {r.publishedAt ? formatDateTime(r.publishedAt) : '—'}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex flex-wrap justify-end gap-1.5">
          <Button variant="secondary" size="sm" onClick={() => openEdit(r)}>
            Edit
          </Button>
          {r.status !== 'PUBLISHED' ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                runRowAction(
                  () => publishAnnouncement(r.announcementId),
                  'Announcement published.'
                )
              }
            >
              Publish
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                runRowAction(
                  () => unpublishAnnouncement(r.announcementId),
                  'Announcement unpublished.'
                )
              }
            >
              Unpublish
            </Button>
          )}
          {r.status === 'DRAFT' && (
            <Button
              variant="danger-outline"
              size="sm"
              onClick={() =>
                runRowAction(
                  () => deleteAnnouncementDraft(r.announcementId),
                  'Draft deleted.'
                )
              }
            >
              Delete
            </Button>
          )}
        </div>
      ),
    },
  ];

  const isEditingPublished = editingRow?.status === 'PUBLISHED';

  return (
    <div className="space-y-6">
      <PageHeader
        title={scopeTitle}
        breadcrumbs={[{ label: 'Home', to: homePath }, { label: scopeTitle }]}
        subtitle="Publish and schedule in-portal clearance notices and deadlines."
        actions={
          <Button variant="primary" onClick={openCompose}>
            Compose announcement
          </Button>
        }
      />

      {feedback && <InfoBanner tone="success">{feedback}</InfoBanner>}
      {actionError && <InfoBanner tone="danger">{actionError}</InfoBanner>}

      <Card
        title="Managed notices"
        subtitle="Filter by status, track read acknowledgements, or edit notices."
      >
        <DataTable
          columns={columns}
          rows={data || []}
          rowKey={(r) => r.announcementId}
          loading={isLoading}
          error={error?.message}
          onRetry={refetch}
          searchable
          searchPlaceholder="Search announcement title…"
          searchAriaLabel="Search announcements"
          searchKeys={['title', 'category', 'status']}
          statusFilterKey="status"
          statusOptions={[
            { value: 'PUBLISHED', label: 'Published' },
            { value: 'SCHEDULED', label: 'Scheduled' },
            { value: 'DRAFT', label: 'Draft' },
            { value: 'UNPUBLISHED', label: 'Unpublished' },
          ]}
          sortable
          defaultSortKey="publishedAt"
          defaultSortDir="desc"
          pageSize={10}
          exportFilename="aau-announcements.csv"
          emptyTitle="No announcements yet"
          emptyDescription="Compose your first announcement above."
        />
      </Card>

      <Dialog
        open={dialogOpen}
        title={editingRow ? 'Edit announcement' : 'Compose announcement'}
        onClose={closeDialog}
        footer={
          <>
            <Button variant="secondary" onClick={closeDialog}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleSubmit}>
              {editingRow
                ? 'Save changes'
                : form.timing === 'NOW'
                  ? 'Publish now'
                  : form.timing === 'SCHEDULE'
                    ? 'Schedule'
                    : 'Save draft'}
            </Button>
          </>
        }
      >
        <form onSubmit={handleSubmit} className="space-y-3">
          {formError && <InfoBanner tone="danger">{formError}</InfoBanner>}
          {isEditingPublished && (
            <InfoBanner tone="warning">
              Editing a published announcement marks it as Edited for readers.
            </InfoBanner>
          )}

          <Field
            id="ann-title"
            label="Title"
            required
            value={form.title}
            onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
            placeholder="e.g. Semester II Clearance Window"
          />

          <Select
            id="ann-category"
            label="Category"
            value={form.category}
            onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
            options={[
              { value: 'NOTICE', label: 'General notice' },
              { value: 'DEADLINE', label: 'Clearance deadline' },
            ]}
          />

          <Textarea
            id="ann-body"
            label="Message body"
            required
            value={form.body}
            onChange={(e) => setForm((prev) => ({ ...prev, body: e.target.value }))}
            rows={4}
            placeholder="Write the official clearance announcement details…"
          />

          <fieldset className="space-y-1.5 rounded-xl border border-border bg-surface-subtle p-3">
            <legend className="px-1 text-xs font-semibold text-ink">
              Target audience (select at least one)
            </legend>
            <div className="flex flex-wrap gap-4">
              <Checkbox
                id="ann-aud-students"
                label="Students"
                checked={form.audienceStudents}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, audienceStudents: e.target.checked }))
                }
              />
              <Checkbox
                id="ann-aud-staff"
                label="Staff"
                checked={form.audienceStaff}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, audienceStaff: e.target.checked }))
                }
              />
            </div>
          </fieldset>

          <Checkbox
            id="ann-pinned"
            label="Pin at top of announcements"
            checked={form.isPinned}
            onChange={(e) => setForm((prev) => ({ ...prev, isPinned: e.target.checked }))}
          />

          {!isEditingPublished && (
            <div className="space-y-2.5">
              <Select
                id="ann-timing"
                label="Publication timing"
                value={form.timing}
                onChange={(e) => setForm((prev) => ({ ...prev, timing: e.target.value }))}
                options={[
                  ...(!editingRow ? [{ value: 'NOW', label: 'Publish immediately' }] : []),
                  { value: 'DRAFT', label: 'Save as draft' },
                  { value: 'SCHEDULE', label: 'Schedule for later' },
                ]}
              />

              {form.timing === 'SCHEDULE' && (
                <Field
                  id="ann-publish-at"
                  type="datetime-local"
                  label="Scheduled publish date & time"
                  required
                  value={form.publishAtLocal}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, publishAtLocal: e.target.value }))
                  }
                />
              )}
            </div>
          )}
        </form>
      </Dialog>
    </div>
  );
}
