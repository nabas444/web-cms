import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext.jsx';
import { getUserExportUrl } from '../../api/endpoints/admin.js';
import { useUsersAdmin } from '../../hooks/useUsersAdmin.js';
import { Icons } from '../../design-system/icons.js';
import {
  ActiveFilterChips,
  Avatar,
  Button,
  Card,
  DataTable,
  Dialog,
  DonutCard,
  ErrorState,
  Field,
  FilterBar,
  InfoBanner,
  KpiCard,
  KpiCardSkeleton,
  PageHeader,
  Pagination,
  Popover,
  Select,
  StatusBadge,
  Textarea,
  Toast,
  downloadCsv,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';
import { AddUserDialog } from './AddUserDialog.jsx';
import { ChangeRoleDialog } from './ChangeRoleDialog.jsx';

const STATUS_BADGE = {
  ACTIVE: { tone: 'success', label: 'Active' },
  INVITED: { tone: 'info', label: 'Pending invite' },
  SUSPENDED: { tone: 'warning', label: 'Suspended' },
  INACTIVE: { tone: 'neutral', label: 'Deactivated' },
  REMOVED: { tone: 'danger', label: 'Removed' },
};

const EMAIL_DELIVERY_BADGE = {
  FLAGGED_FAKE: { tone: 'warning', label: 'Email flagged' },
  BOUNCED: { tone: 'danger', label: 'Bounced' },
  COMPLAINED: { tone: 'danger', label: 'Complained' },
};

function formatEmailToast(baseMessage, delivery) {
  if (!delivery) return { tone: 'success', message: baseMessage };
  if (delivery.delivered && delivery.messageId) {
    return {
      tone: 'success',
      message: `${baseMessage} Email sent (ID: ${delivery.messageId}).`,
    };
  }
  if (delivery.queued) {
    return {
      tone: 'warning',
      message: `${baseMessage} Email queued (${delivery.errorMessage || 'sending limit reached — will retry automatically'}).`,
    };
  }
  if (delivery.skipped) {
    return {
      tone: 'warning',
      message: `${baseMessage} No email sent — address is marked undeliverable (${delivery.skippedReason}).`,
    };
  }
  return {
    tone: 'warning',
    message: `${baseMessage} Email was not sent (${delivery.errorMessage || delivery.errorCode || 'delivery failed'}). Retry from User detail.`,
  };
}

function UserRowActions({ row, isSelf, onAction }) {
  const [open, setOpen] = useState(false);

  function trigger(type) {
    setOpen(false);
    onAction(type, row);
  }

  return (
    <div className="relative inline-block">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Actions for ${row.fullName}`}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-border-strong bg-surface text-ink-muted transition hover:border-brand/40 hover:bg-surface-subtle hover:text-ink"
      >
        <Icons.ChevronDown aria-hidden="true" className="h-4 w-4" />
      </button>

      <Popover open={open} onClose={() => setOpen(false)} className="w-52 p-1.5">
        <div role="menu" className="space-y-0.5 text-xs">
          <Link
            to={`/admin/users/${row.userId}`}
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex min-h-[34px] items-center gap-2 rounded-lg px-2.5 font-medium text-ink hover:bg-surface-subtle"
          >
            <Icons.User aria-hidden="true" className="h-3.5 w-3.5 text-ink-subtle" />
            View profile
          </Link>
          {row.status === 'REMOVED' && (
            <button
              type="button"
              role="menuitem"
              onClick={() => trigger('restore')}
              className="flex min-h-[34px] w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium text-status-success-text hover:bg-status-success-bg"
            >
              <Icons.RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
              Restore account
            </button>
          )}
          {row.status !== 'REMOVED' && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => trigger('edit')}
                className="flex min-h-[34px] w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium text-ink hover:bg-surface-subtle"
              >
                <Icons.Settings aria-hidden="true" className="h-3.5 w-3.5 text-ink-subtle" />
                Edit details
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={isSelf && row.roleGroup === 'SYSTEM_ADMIN'}
                onClick={() => trigger('role')}
                className="flex min-h-[34px] w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium text-ink hover:bg-surface-subtle disabled:cursor-not-allowed disabled:text-ink-disabled"
              >
                <Icons.Shield aria-hidden="true" className="h-3.5 w-3.5 text-ink-subtle" />
                Change role
              </button>
              {row.status === 'ACTIVE' || row.status === 'INVITED' ? (
                <button
                  type="button"
                  role="menuitem"
                  disabled={isSelf}
                  onClick={() => trigger('suspend')}
                  className="flex min-h-[34px] w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium text-status-warning-text hover:bg-status-warning-bg disabled:cursor-not-allowed disabled:text-ink-disabled"
                >
                  <Icons.AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
                  Suspend
                </button>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => trigger('reactivate')}
                  className="flex min-h-[34px] w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium text-status-success-text hover:bg-status-success-bg"
                >
                  <Icons.CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                  Reactivate
                </button>
              )}
              {row.status !== 'INACTIVE' && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={isSelf}
                  onClick={() => trigger('deactivate')}
                  className="flex min-h-[34px] w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium text-status-danger-text hover:bg-status-danger-bg disabled:cursor-not-allowed disabled:text-ink-disabled"
                >
                  <Icons.XCircle aria-hidden="true" className="h-3.5 w-3.5" />
                  Deactivate
                </button>
              )}
              {row.status !== 'INACTIVE' && row.status !== 'SUSPENDED' && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => trigger('invite')}
                  className="flex min-h-[34px] w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium text-ink hover:bg-surface-subtle"
                >
                  <Icons.Mail aria-hidden="true" className="h-3.5 w-3.5 text-ink-subtle" />
                  Resend invite
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                disabled={isSelf}
                onClick={() => trigger('reset')}
                className="flex min-h-[34px] w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium text-ink hover:bg-surface-subtle disabled:cursor-not-allowed disabled:text-ink-disabled"
              >
                <Icons.RotateCcw aria-hidden="true" className="h-3.5 w-3.5 text-ink-subtle" />
                Reset access
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={isSelf}
                onClick={() => trigger('remove')}
                className="flex min-h-[34px] w-full items-center gap-2 rounded-lg px-2.5 text-left font-medium text-status-danger-text hover:bg-status-danger-bg disabled:cursor-not-allowed disabled:text-ink-disabled"
              >
                <Icons.Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                Remove account
              </button>
            </>
          )}
        </div>
      </Popover>
    </div>
  );
}

/**
 * System Admin User Management (/admin/users, FR-017 account-only).
 */
export function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [scope, setScope] = useState(() => searchParams.get('scope') || '');
  const [role, setRole] = useState(() => searchParams.get('role') || 'ALL');
  const [collegeId, setCollegeId] = useState(() => searchParams.get('collegeId') || 'ALL');
  const [campus, setCampus] = useState(() => searchParams.get('campus') || 'ALL');
  const [status, setStatus] = useState(() => searchParams.get('status') || 'ALL');
  const [page, setPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState([]);
  const [addOpen, setAddOpen] = useState(false);
  const [roleTarget, setRoleTarget] = useState(null);
  const [modal, setModal] = useState(null); // { type, row } | { type: 'bulk-suspend' | 'bulk-college' }
  const [reason, setReason] = useState('');
  const [confirmEmail, setConfirmEmail] = useState('');
  const [editForm, setEditForm] = useState({ fullName: '', phone: '' });
  const [bulkCollegeId, setBulkCollegeId] = useState('');
  const [modalErr, setModalErr] = useState(null);
  const [toast, setToast] = useState(null);

  const queryFilters = useMemo(
    () => ({
      q: q || undefined,
      scope: scope || undefined,
      role: role !== 'ALL' ? role : undefined,
      collegeId: collegeId !== 'ALL' ? collegeId : undefined,
      campus: campus !== 'ALL' ? campus : undefined,
      status: status !== 'ALL' ? status : undefined,
      page,
      pageSize: 15,
    }),
    [q, scope, role, collegeId, campus, status, page]
  );

  const {
    data,
    items,
    summary,
    lookups,
    refetchLookups,
    isLoading,
    error,
    refetch,
    createUser,
    updateUser,
    changeRole,
    changeStatus,
    removeAccount,
    restoreAccount,
    resendInvite,
    resetAccess,
    runBulkAction,
    isMutating,
  } = useUsersAdmin(queryFilters);

  const hasFilters =
    Boolean(q) ||
    Boolean(scope) ||
    role !== 'ALL' ||
    collegeId !== 'ALL' ||
    campus !== 'ALL' ||
    status !== 'ALL';

  const activeChips = useMemo(() => {
    const chips = [];
    const dropParam = (key) => {
      const next = new URLSearchParams(searchParams);
      next.delete(key);
      setSearchParams(next, { replace: true });
    };
    if (scope === 'staff') {
      chips.push({
        key: 'scope',
        label: 'Scope: Admins & Officers',
        onRemove: () => {
          setScope('');
          setPage(1);
          dropParam('scope');
        },
      });
    }
    if (role !== 'ALL') {
      chips.push({
        key: 'role',
        label: `Role: ${role}`,
        onRemove: () => {
          setRole('ALL');
          setPage(1);
          dropParam('role');
        },
      });
    }
    if (status !== 'ALL') {
      chips.push({
        key: 'status',
        label: `Status: ${STATUS_BADGE[status]?.label || status}`,
        onRemove: () => {
          setStatus('ALL');
          setPage(1);
          dropParam('status');
        },
      });
    }
    if (campus !== 'ALL') {
      chips.push({
        key: 'campus',
        label: `Campus: ${campus}`,
        onRemove: () => {
          setCampus('ALL');
          setPage(1);
          dropParam('campus');
        },
      });
    }
    if (collegeId !== 'ALL') {
      const col = (lookups.colleges || []).find((c) => String(c.collegeId) === String(collegeId));
      chips.push({
        key: 'collegeId',
        label: `College: ${col ? col.code : collegeId}`,
        onRemove: () => {
          setCollegeId('ALL');
          setPage(1);
          dropParam('collegeId');
        },
      });
    }
    return chips;
  }, [scope, role, status, campus, collegeId, lookups.colleges, searchParams, setSearchParams]);

  function toggleSelect(uid) {
    setSelectedIds((prev) => (prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]));
  }

  function toggleSelectAll() {
    if (selectedIds.length === items.length) setSelectedIds([]);
    else setSelectedIds(items.map((u) => u.userId));
  }

  function handleRowAction(type, row) {
    setModalErr(null);
    setReason('');
    setConfirmEmail('');
    if (type === 'invite') {
      resendInvite(row.userId)
        .then((res) =>
          setToast(formatEmailToast(`Invite processed for ${row.email}.`, res?.emailDelivery))
        )
        .catch((err) => setToast({ tone: 'danger', message: err.message }));
      return;
    }
    if (type === 'role') {
      setRoleTarget(row);
      return;
    }
    if (type === 'edit') {
      setEditForm({ fullName: row.fullName, phone: row.phone || '' });
    }
    setModal({ type, row });
  }

  async function handleConfirmModal() {
    if (!modal) return;
    setModalErr(null);
    try {
      if (modal.type === 'suspend' || modal.type === 'deactivate' || modal.type === 'reactivate') {
        const nextStatus =
          modal.type === 'suspend'
            ? 'SUSPENDED'
            : modal.type === 'deactivate'
              ? 'INACTIVE'
              : 'ACTIVE';
        if ((nextStatus === 'SUSPENDED' || nextStatus === 'INACTIVE') && reason.trim().length < 3) {
          setModalErr('Please enter a short reason (at least 3 characters).');
          return;
        }
        const res = await changeStatus({
          userId: modal.row.userId,
          payload: { status: nextStatus, reason: reason.trim() || null },
        });
        setToast(
          formatEmailToast(
            `Updated ${modal.row.fullName} to ${nextStatus}.`,
            res?.emailDelivery
          )
        );
      } else if (modal.type === 'reset') {
        if (reason.trim().length < 3) {
          setModalErr('A short reason is required to reset access.');
          return;
        }
        await resetAccess({ userId: modal.row.userId, reason: reason.trim() });
        setToast({ tone: 'success', message: `Google sign-in link reset for ${modal.row.fullName}.` });
      } else if (modal.type === 'edit') {
        await updateUser({
          userId: modal.row.userId,
          payload: { fullName: editForm.fullName.trim(), phone: editForm.phone.trim() || null },
        });
        setToast({ tone: 'success', message: `Updated details for ${modal.row.fullName}.` });
      } else if (modal.type === 'remove') {
        if (reason.trim().length < 5) {
          setModalErr('Please enter a reason (at least 5 characters).');
          return;
        }
        if (confirmEmail.trim().toLowerCase() !== String(modal.row.email).toLowerCase()) {
          setModalErr('Type the exact account email to confirm permanent removal.');
          return;
        }
        await removeAccount({
          userId: modal.row.userId,
          payload: { reason: reason.trim(), confirmEmail: confirmEmail.trim().toLowerCase() },
        });
        setToast({
          tone: 'success',
          message: `Removed account ${modal.row.fullName}. History preserved and email reserved.`,
        });
      } else if (modal.type === 'restore') {
        if (reason.trim().length < 5) {
          setModalErr('Please enter a reason (at least 5 characters) to restore this account.');
          return;
        }
        const res = await restoreAccount({
          userId: modal.row.userId,
          payload: { reason: reason.trim(), restorePreviousRole: true },
        });
        setToast({
          tone: res?.needsRoleAssignment ? 'warning' : 'success',
          message: res?.needsRoleAssignment
            ? `Restored ${modal.row.fullName}. Previous role could not be restored (${res.skippedRoleReason || 'assign a role via Change role'}).`
            : `Restored ${modal.row.fullName}${res?.restoredRoleTitle ? ` (${res.restoredRoleTitle})` : ''}.`,
        });
      } else if (modal.type === 'bulk-suspend') {
        if (reason.trim().length < 3) {
          setModalErr('A short reason is required for bulk suspend.');
          return;
        }
        const res = await runBulkAction({
          action: 'SUSPEND',
          userIds: selectedIds,
          reason: reason.trim(),
        });
        setSelectedIds([]);
        setToast({ tone: 'success', message: `Suspended ${res.updated} user(s).` });
      } else if (modal.type === 'bulk-college') {
        if (!bulkCollegeId) {
          setModalErr('Select a target college.');
          return;
        }
        const res = await runBulkAction({
          action: 'CHANGE_COLLEGE',
          userIds: selectedIds,
          collegeId: Number(bulkCollegeId),
        });
        setSelectedIds([]);
        setToast({ tone: 'success', message: `Updated college for ${res.updated} student(s).` });
      }
      setModal(null);
    } catch (err) {
      setModalErr(err.message || 'Action failed.');
    }
  }

  async function handleBulkReactivate() {
    try {
      const res = await runBulkAction({ action: 'REACTIVATE', userIds: selectedIds });
      setSelectedIds([]);
      const es = res?.emailSummary;
      if (es && (es.queued > 0 || es.failed > 0 || es.skipped > 0)) {
        const parts = [`${es.sent} sent`];
        if (es.queued > 0) parts.push(`${es.queued} queued (sending limit reached — will retry automatically)`);
        if (es.skipped > 0) parts.push(`${es.skipped} skipped (undeliverable)`);
        if (es.failed > 0) parts.push(`${es.failed} failed`);
        setToast({
          tone: 'warning',
          message: `Reactivated ${res.updated} user(s). Emails: ${parts.join(', ')}.`,
        });
      } else {
        setToast({ tone: 'success', message: `Reactivated ${res.updated} user(s).` });
      }
    } catch (err) {
      setToast({ tone: 'danger', message: err.message });
    }
  }

  function handleAuditedExport() {
    window.open(getUserExportUrl(queryFilters), '_blank', 'noopener,noreferrer');
  }

  function handleExportSelected() {
    const chosen = items.filter((u) => selectedIds.includes(u.userId));
    downloadCsv(
      'aau-selected-users.csv',
      [
        { key: 'fullName', label: 'Full Name' },
        { key: 'email', label: 'Email' },
        { key: 'primaryRoleTitle', label: 'Role' },
        { key: 'collegeCode', label: 'College' },
        { key: 'campus', label: 'Campus' },
        { key: 'status', label: 'Status' },
      ],
      chosen
    );
  }

  const columns = [
    {
      key: 'fullName',
      label: 'User',
      render: (r) => (
        <div className="flex items-center gap-2.5">
          <input
            type="checkbox"
            aria-label={`Select ${r.fullName}`}
            checked={selectedIds.includes(r.userId)}
            onChange={() => toggleSelect(r.userId)}
            className="h-4 w-4 rounded border-border-strong accent-brand"
          />
          <Avatar name={r.fullName} photoUrl={r.photoUrl} size="sm" />
          <div className="min-w-0">
            <Link
              to={`/admin/users/${r.userId}`}
              className="block truncate font-semibold text-ink hover:text-brand-text hover:underline"
            >
              {r.fullName}
            </Link>
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="truncate text-xs text-ink-subtle">{r.email}</p>
              {r.emailDeliveryStatus && EMAIL_DELIVERY_BADGE[r.emailDeliveryStatus] && (
                <StatusBadge
                  tone={EMAIL_DELIVERY_BADGE[r.emailDeliveryStatus].tone}
                  label={EMAIL_DELIVERY_BADGE[r.emailDeliveryStatus].label}
                />
              )}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'primaryRoleTitle',
      label: 'Role',
      render: (r) => <StatusBadge tone="info" label={r.primaryRoleTitle} />,
    },
    {
      key: 'collegeCode',
      label: 'College / Office',
      render: (r) => (
        <span className="block max-w-[180px] truncate text-xs font-medium text-ink">
          {r.officeTitle || r.collegeCode || 'University-wide'}
        </span>
      ),
    },
    {
      key: 'campus',
      label: 'Campus',
      render: (r) => <span className="text-xs text-ink-muted">{r.campus || '—'}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => {
        const badge = STATUS_BADGE[r.status] || STATUS_BADGE.INACTIVE;
        return <StatusBadge tone={badge.tone} label={badge.label} />;
      },
    },
    {
      key: 'lastSignInAt',
      label: 'Last active',
      render: (r) => (
        <span className="whitespace-nowrap text-xs text-ink-subtle tabular-nums">
          {r.lastSignInAt ? formatDateTime(r.lastSignInAt) : 'Never signed in'}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      sortable: false,
      render: (r) => (
        <UserRowActions
          row={r}
          isSelf={Number(currentUser?.userId) === Number(r.userId)}
          onAction={handleRowAction}
        />
      ),
    },
  ];

  if (error) return <ErrorState message={error.message} onRetry={refetch} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="User management"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'User management' }]}
        subtitle="Register accounts, manage roles and status, and run bulk imports."
        actions={
          <>
            <Link
              to="/admin/users/import"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border-strong bg-surface px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-surface-subtle"
            >
              <Icons.Upload aria-hidden="true" className="h-3.5 w-3.5" />
              Import users
            </Link>
            <Button variant="primary" size="sm" onClick={() => setAddOpen(true)}>
              <Icons.PlusCircle aria-hidden="true" className="h-3.5 w-3.5" />
              Add user
            </Button>
          </>
        }
      />

      {/* Row 1: 4 KPI Cards + Role Distribution Donut */}
      <section aria-label="User overview metrics" className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-8">
          {isLoading ? (
            Array.from({ length: 4 }).map((_, i) => <KpiCardSkeleton key={i} />)
          ) : (
            <>
              <KpiCard
                label="Total Users"
                value={summary?.total ?? 0}
                hint="All registered accounts"
                accent="cobalt"
                icon="Users"
              />
              <KpiCard
                label="Active"
                value={summary?.active ?? 0}
                hint="Signed in & enabled"
                accent="emerald"
                icon="CheckCircle2"
              />
              <KpiCard
                label="Pending Invite"
                value={summary?.pendingInvite ?? 0}
                hint="Awaiting first Google sign-in"
                accent="sky"
                icon="Mail"
              />
              <KpiCard
                label="Suspended"
                value={summary?.suspended ?? 0}
                hint="Access temporarily paused"
                accent="amber"
                icon="AlertTriangle"
              />
            </>
          )}
        </div>

        <div className="lg:col-span-4">
          <DonutCard
            title="Role Distribution"
            subtitle="Accounts by role group"
            centerValue={String(summary?.total ?? 0)}
            centerLabel="Users"
            valueUnit=""
            data={summary?.roleBreakdown || []}
            isLoading={isLoading}
          />
        </div>
      </section>

      {/* FilterBar */}
      <FilterBar
        ariaLabel="Filter users"
        searchValue={q}
        onSearchChange={(val) => {
          setQ(val);
          setPage(1);
        }}
        searchPlaceholder="Search name, email, or student ID…"
        selects={[
          {
            id: 'filter-user-role',
            ariaLabel: 'Filter by role',
            value: role,
            onChange: (v) => {
              setRole(v);
              setPage(1);
            },
            options: [
              { value: 'ALL', label: 'All roles' },
              { value: 'STUDENT', label: 'Students' },
              { value: 'OFFICER', label: 'Officers' },
              { value: 'COLLEGE_ADMIN', label: 'College Admins' },
              { value: 'SYSTEM_ADMIN', label: 'System Admins' },
            ],
          },
          {
            id: 'filter-user-college',
            ariaLabel: 'Filter by college',
            value: collegeId,
            onChange: (v) => {
              setCollegeId(v);
              setPage(1);
            },
            options: [
              { value: 'ALL', label: 'All colleges' },
              ...(lookups.colleges || []).map((c) => ({
                value: String(c.collegeId),
                label: c.code,
              })),
            ],
          },
          {
            id: 'filter-user-campus',
            ariaLabel: 'Filter by campus',
            value: campus,
            onChange: (v) => {
              setCampus(v);
              setPage(1);
            },
            options: [
              { value: 'ALL', label: 'All campuses' },
              ...(lookups.campuses || []).map((c) => ({ value: c, label: c })),
            ],
          },
          {
            id: 'filter-user-status',
            ariaLabel: 'Filter by status',
            value: status,
            onChange: (v) => {
              setStatus(v);
              setPage(1);
            },
            options: [
              { value: 'ALL', label: 'All statuses' },
              { value: 'ACTIVE', label: 'Active' },
              { value: 'INVITED', label: 'Pending invite' },
              { value: 'SUSPENDED', label: 'Suspended' },
              { value: 'INACTIVE', label: 'Deactivated' },
              { value: 'REMOVED', label: 'Removed' },
            ],
          },
        ]}
        hasActiveFilters={hasFilters}
        onReset={() => {
          setQ('');
          setScope('');
          setRole('ALL');
          setCollegeId('ALL');
          setCampus('ALL');
          setStatus('ALL');
          setPage(1);
          setSearchParams({}, { replace: true });
        }}
        onExport={handleAuditedExport}
      />

      <ActiveFilterChips
        chips={activeChips}
        onClearAll={() => {
          setQ('');
          setScope('');
          setRole('ALL');
          setCollegeId('ALL');
          setCampus('ALL');
          setStatus('ALL');
          setPage(1);
          setSearchParams({}, { replace: true });
        }}
      />

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand/30 bg-brand-soft px-4 py-3 text-xs">
          <span className="font-bold text-brand-text">{selectedIds.length} user(s) selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setReason('');
                setModalErr(null);
                setModal({ type: 'bulk-suspend' });
              }}
            >
              Suspend
            </Button>
            <Button size="sm" variant="secondary" loading={isMutating} onClick={handleBulkReactivate}>
              Reactivate
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setBulkCollegeId('');
                setModalErr(null);
                setModal({ type: 'bulk-college' });
              }}
            >
              Change college
            </Button>
            <Button size="sm" variant="secondary" onClick={handleExportSelected}>
              Export selected
            </Button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-2 font-semibold text-ink-muted hover:text-ink"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Users Table */}
      <Card
        title="University accounts"
        subtitle="Search, filter, and manage university user accounts."
        action={
          items.length > 0 ? (
            <button
              type="button"
              onClick={toggleSelectAll}
              className="text-xs font-semibold text-brand-text hover:underline"
            >
              {selectedIds.length === items.length ? 'Deselect page' : 'Select page'}
            </button>
          ) : null
        }
      >
        <DataTable
          columns={columns}
          rows={items}
          rowKey={(r) => r.userId}
          loading={isLoading}
          sortable
          defaultSortKey="fullName"
          mobileMode="scroll"
          emptyTitle="No matching accounts"
          emptyDescription="Adjust filters, add a user, or import your first users."
        />
        {data && (
          <div className="mt-4">
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              onPageChange={setPage}
            />
          </div>
        )}
      </Card>

      <AddUserDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        lookups={lookups}
        onRefreshLookups={refetchLookups}
        onCreate={async (payload) => {
          const res = await createUser(payload);
          setToast(formatEmailToast(`Created ${res.fullName}.`, res?.emailDelivery));
        }}
      />

      <ChangeRoleDialog
        open={Boolean(roleTarget)}
        userRow={roleTarget}
        lookups={lookups}
        onRefreshLookups={refetchLookups}
        onClose={() => setRoleTarget(null)}
        onConfirm={async (uid, payload) => {
          await changeRole({ userId: uid, payload });
          setToast({
            tone: 'success',
            message: `Updated role for ${roleTarget?.fullName}. Previous sessions signed out.`,
          });
        }}
      />

      {/* Action Confirmation & Edit Dialogs */}
      <Dialog
        open={Boolean(modal)}
        title={
          modal?.type === 'suspend'
            ? `Suspend ${modal.row.fullName}?`
            : modal?.type === 'deactivate'
              ? `Deactivate ${modal.row.fullName}?`
              : modal?.type === 'remove'
                ? `Remove account: ${modal.row.fullName}?`
                : modal?.type === 'restore'
                  ? `Restore account: ${modal.row.fullName}?`
                  : modal?.type === 'reactivate'
                  ? `Reactivate ${modal.row.fullName}?`
                  : modal?.type === 'reset'
                    ? `Reset Google access for ${modal.row.fullName}?`
                    : modal?.type === 'edit'
                      ? `Edit ${modal.row.fullName}`
                      : modal?.type === 'bulk-suspend'
                        ? `Suspend ${selectedIds.length} selected users?`
                        : modal?.type === 'bulk-college'
                          ? `Change college for ${selectedIds.length} selected students`
                          : ''
        }
        onClose={() => setModal(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal(null)}>
              Cancel
            </Button>
            <Button
              variant={
                modal?.type === 'deactivate' ||
                modal?.type === 'suspend' ||
                modal?.type === 'remove' ||
                modal?.type === 'bulk-suspend'
                  ? 'danger'
                  : 'primary'
              }
              loading={isMutating}
              onClick={handleConfirmModal}
            >
              {modal?.type === 'remove'
                ? 'Remove account'
                : modal?.type === 'restore'
                  ? 'Restore account'
                  : 'Confirm'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {modalErr && <InfoBanner tone="danger">{modalErr}</InfoBanner>}

          {(modal?.type === 'suspend' ||
            modal?.type === 'deactivate' ||
            modal?.type === 'reset' ||
            modal?.type === 'bulk-suspend') && (
            <>
              <p className="text-xs text-ink-muted">
                {modal.type === 'reset'
                  ? 'Unlinks the stored Google subject so the user re-links their @aau.edu.et account on next sign-in.'
                  : 'Existing sessions are rejected immediately. Historical clearance records remain intact.'}
              </p>
              <Textarea
                id="user-action-reason"
                label="Reason (required, recorded in Audit Log)"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="State the administrative reason…"
                rows={3}
              />
            </>
          )}

          {modal?.type === 'reactivate' && (
            <p className="text-sm text-ink-muted">
              This will restore sign-in access for <strong>{modal.row.fullName}</strong>.
            </p>
          )}

          {modal?.type === 'edit' && (
            <div className="space-y-3">
              <Field
                id="edit-user-name"
                label="Full name"
                required
                value={editForm.fullName}
                onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
              />
              <Field
                id="edit-user-phone"
                label="Phone number"
                value={editForm.phone}
                onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
              />
            </div>
          )}

          {modal?.type === 'restore' && (
            <div className="space-y-3">
              <InfoBanner tone="info">
                Restoring <strong>{modal.row.fullName}</strong> sets the account back to Active and
                reactivates their previous role assignment (if still valid). Google OAuth will re-link
                automatically on their next sign-in.
              </InfoBanner>
              <Textarea
                id="restore-user-reason"
                label="Reason (required, at least 5 characters — recorded in Audit Log)"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Account was removed by mistake during testing…"
                rows={3}
              />
            </div>
          )}

          {modal?.type === 'remove' && (
            <div className="space-y-3">
              <InfoBanner tone="danger">
                This permanently removes sign-in access for <strong>{modal.row.fullName}</strong>.
                Clearance and audit records remain preserved, and neither the email address nor Student ID can be reused.
              </InfoBanner>
              <Field
                id="remove-user-confirm-email"
                label={`Type ${modal.row.email} to confirm`}
                required
                value={confirmEmail}
                onChange={(e) => setConfirmEmail(e.target.value)}
                placeholder={modal.row.email}
              />
              <Textarea
                id="remove-user-reason"
                label="Reason (required, at least 5 characters)"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="State the administrative reason for removing this account…"
                rows={3}
              />
            </div>
          )}

          {modal?.type === 'bulk-college' && (
            <Select
              id="bulk-college-select"
              label="Target college (applies to selected Student accounts)"
              value={bulkCollegeId}
              onChange={(e) => setBulkCollegeId(e.target.value)}
              options={[
                { value: '', label: 'Select target college…' },
                ...(lookups.colleges || []).map((c) => ({
                  value: String(c.collegeId),
                  label: `${c.code} — ${c.name}`,
                })),
              ]}
            />
          )}
        </div>
      </Dialog>

      <Toast message={toast?.message} tone={toast?.tone || 'info'} onClose={() => setToast(null)} />
    </div>
  );
}
