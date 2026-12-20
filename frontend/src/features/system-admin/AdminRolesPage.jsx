import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getRoleMatrix,
  resetRolePermissions,
  updateRolePermissions,
} from '../../api/endpoints/admin.js';
import {
  Button,
  Card,
  Dialog,
  Drawer,
  EmptyState,
  ErrorState,
  Field,
  InfoBanner,
  PageHeader,
  SearchInput,
  Skeleton,
  StatusBadge,
  Toast,
} from '../../design-system/components/index.js';
import { Icons } from '../../design-system/icons.js';

const APPROVING_CODES = new Set(['APPROVE_RETURN_TASK', 'VERIFY_PAYMENT_1', 'VERIFY_PAYMENT_2']);
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function neutralizeCsvCell(value) {
  if (value === null || value === undefined) return '';
  const raw = String(value);
  const safe = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildRolesCsv(roles) {
  const headers = [
    'Role Title',
    'Role ID',
    'Role Family',
    'Approving',
    'Permission Count',
    'Permissions',
  ];
  const lines = [headers.map(neutralizeCsvCell).join(',')];
  for (const r of roles) {
    const permNames = (r.permissions || []).map((p) => p.label || p.code).join('; ');
    lines.push(
      [
        r.displayTitle || r.defaultTitle,
        r.roleCode,
        r.familyLabel,
        r.isApproving ? 'Yes' : 'No',
        (r.permissions || []).length,
        permNames,
      ]
        .map(neutralizeCsvCell)
        .join(',')
    );
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

function downloadRolesCsv(roles) {
  const csv = buildRolesCsv(roles);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'aau-roles-permissions.csv';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function setsEqual(aList, bList) {
  if (aList.length !== bList.length) return false;
  const bSet = new Set(bList);
  return aList.every((item) => bSet.has(item));
}

function PermissionSummaryChips({ permissions = [], onExpand }) {
  if (permissions.length === 0) {
    return <span className="text-xs text-ink-subtle">No permissions assigned</span>;
  }
  const visible = permissions.slice(0, 3);
  const overflowCount = permissions.length - visible.length;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {visible.map((p) => {
        const notYet = p.availability === 'NOT_YET_AVAILABLE';
        const tooltip = notYet
          ? `${p.description} (${p.code}) — Not yet available`
          : `${p.description} (${p.code})`;
        return (
          <span
            key={p.code}
            title={tooltip}
            className={`inline-flex max-w-[210px] items-center gap-1 truncate rounded-lg border px-2 py-0.5 text-xs font-medium ${
              notYet
                ? 'border-border bg-surface-subtle/70 text-ink-subtle'
                : 'border-border bg-surface-subtle text-ink'
            }`}
          >
            <span className="truncate">{p.label}</span>
            {notYet && (
              <span className="shrink-0 text-[10px] font-semibold text-ink-subtle">
                · Not yet available
              </span>
            )}
          </span>
        );
      })}
      {overflowCount > 0 && (
        <button
          type="button"
          onClick={onExpand}
          className="inline-flex items-center rounded-lg border border-brand/30 bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-text transition hover:border-brand focus:outline-none focus:ring-2 focus:ring-brand/40"
        >
          +{overflowCount} more
        </button>
      )}
    </div>
  );
}

function CopyRoleIdButton({ roleCode, copiedCode, onCopy }) {
  const isCopied = copiedCode === roleCode;
  return (
    <button
      type="button"
      onClick={() => onCopy(roleCode)}
      aria-label={`Copy role ID ${roleCode}`}
      title={isCopied ? 'Copied' : `Copy ${roleCode}`}
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-subtle transition hover:bg-surface-hover hover:text-ink focus:outline-none focus:ring-2 focus:ring-brand/40"
    >
      {isCopied ? (
        <Icons.Check aria-hidden="true" className="h-3.5 w-3.5 text-status-success-text" />
      ) : (
        <Icons.Copy aria-hidden="true" className="h-3.5 w-3.5" />
      )}
    </button>
  );
}

function PermissionMultiSelect({
  role,
  allPermissions,
  categories,
  selectedCodes,
  onChange,
  disabled = false,
}) {
  const [dropdownOpen, setDropdownOpen] = useState(true);
  const [permQuery, setPermQuery] = useState('');
  const listId = useId();
  const searchInputId = useId();
  const searchRef = useRef(null);

  const lockedMap = useMemo(() => {
    const map = new Map();
    for (const item of role?.constraints?.lockedPermissions || []) {
      map.set(item.code, item.reason);
    }
    return map;
  }, [role]);

  const allowedSet = useMemo(
    () => new Set(role?.constraints?.allowedPermissionCodes || []),
    [role]
  );

  const selectedSet = useMemo(() => new Set(selectedCodes), [selectedCodes]);

  const permByCode = useMemo(() => {
    const map = new Map();
    for (const p of allPermissions) map.set(p.code, p);
    for (const p of role?.permissions || []) {
      if (!map.has(p.code)) map.set(p.code, p);
    }
    return map;
  }, [allPermissions, role]);

  // Show permissions eligible for this role, plus any read-only permissions already on it
  const relevantPermissions = useMemo(() => {
    return allPermissions.filter(
      (p) => allowedSet.has(p.code) || selectedSet.has(p.code)
    );
  }, [allPermissions, allowedSet, selectedSet]);

  const filteredPermissions = useMemo(() => {
    const q = permQuery.trim().toLowerCase();
    if (!q) return relevantPermissions;
    return relevantPermissions.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q) ||
        (p.categoryLabel || '').toLowerCase().includes(q)
    );
  }, [relevantPermissions, permQuery]);

  const groupedOptions = useMemo(() => {
    const byCat = new Map();
    for (const p of filteredPermissions) {
      const list = byCat.get(p.category) || [];
      list.push(p);
      byCat.set(p.category, list);
    }
    return categories
      .map((cat) => ({ ...cat, items: byCat.get(cat.key) || [] }))
      .filter((g) => g.items.length > 0);
  }, [filteredPermissions, categories]);

  const togglePermission = useCallback(
    (code) => {
      if (disabled) return;
      const perm = permByCode.get(code);
      if (perm?.availability === 'NOT_YET_AVAILABLE') return;
      const isSelected = selectedSet.has(code);
      if (isSelected && lockedMap.has(code)) return;
      if (!isSelected && !allowedSet.has(code)) return;

      const next = isSelected
        ? selectedCodes.filter((c) => c !== code)
        : [...selectedCodes, code].sort();
      onChange(next);
    },
    [disabled, permByCode, selectedSet, lockedMap, allowedSet, selectedCodes, onChange]
  );

  const selectedItems = useMemo(() => {
    return selectedCodes
      .map((code) => permByCode.get(code))
      .filter(Boolean)
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [selectedCodes, permByCode]);

  return (
    <div className="space-y-3">
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
            Selected permissions ({selectedItems.length})
          </span>
          {!disabled && (
            <button
              type="button"
              aria-expanded={dropdownOpen}
              aria-controls={listId}
              onClick={() => setDropdownOpen((o) => !o)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-brand-text transition hover:bg-brand-soft focus:outline-none focus:ring-2 focus:ring-brand/40"
            >
              <span>{dropdownOpen ? 'Hide options' : 'Choose permissions'}</span>
              {dropdownOpen ? (
                <Icons.ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
              ) : (
                <Icons.ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5 rounded-xl border border-border bg-surface-subtle/50 p-2.5">
          {selectedItems.length === 0 ? (
            <span className="text-xs text-ink-subtle">No permissions selected.</span>
          ) : (
            selectedItems.map((p) => {
              const lockReason = lockedMap.get(p.code);
              const notYet = p.availability === 'NOT_YET_AVAILABLE';
              const cannotRemove = disabled || Boolean(lockReason) || notYet;
              return (
                <span
                  key={p.code}
                  title={lockReason || `${p.description} (${p.code})`}
                  className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    notYet
                      ? 'border-border bg-surface text-ink-subtle'
                      : lockReason
                        ? 'border-status-info-border bg-status-info-bg text-status-info-text'
                        : 'border-brand/30 bg-brand-soft text-brand-text'
                  }`}
                >
                  {lockReason && !notYet && (
                    <Icons.Lock aria-hidden="true" className="h-3 w-3 shrink-0" />
                  )}
                  <span className="truncate">{p.label}</span>
                  {notYet && (
                    <span className="shrink-0 text-[10px] font-semibold">· Not yet available</span>
                  )}
                  {!cannotRemove && (
                    <button
                      type="button"
                      onClick={() => togglePermission(p.code)}
                      aria-label={`Remove ${p.label}`}
                      className="ml-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded hover:bg-surface/40 focus:outline-none focus:ring-2 focus:ring-brand/40"
                    >
                      <Icons.X aria-hidden="true" className="h-3 w-3" />
                    </button>
                  )}
                </span>
              );
            })
          )}
        </div>
      </div>

      {dropdownOpen && (
        <div
          id={listId}
          className="overflow-hidden rounded-xl border border-border-strong bg-surface"
        >
          <div className="border-b border-border bg-surface-subtle/50 p-2.5">
            <div className="relative">
              <label htmlFor={searchInputId} className="sr-only">
                Search permissions
              </label>
              <Icons.Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle"
              />
              <input
                ref={searchRef}
                id={searchInputId}
                type="search"
                value={permQuery}
                onChange={(e) => setPermQuery(e.target.value)}
                placeholder="Search permissions by name or code…"
                className="min-h-[38px] w-full rounded-lg border border-border-strong bg-surface py-1.5 pl-9 pr-3 text-sm text-ink placeholder:text-ink-placeholder focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
              />
            </div>
          </div>

          <div
            role="group"
            aria-label="Available permissions"
            className="max-h-[360px] divide-y divide-border overflow-y-auto"
          >
            {groupedOptions.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-ink-subtle">
                No matching permissions found.
              </div>
            ) : (
              groupedOptions.map((group) => (
                <div key={group.key} className="py-2">
                  <div className="sticky top-0 z-10 bg-surface-subtle/95 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-subtle backdrop-blur-sm">
                    {group.label} ({group.items.length})
                  </div>
                  <div className="divide-y divide-border/50">
                    {group.items.map((perm) => {
                      const checked = selectedSet.has(perm.code);
                      const lockReason = lockedMap.get(perm.code);
                      const notYet = perm.availability === 'NOT_YET_AVAILABLE';
                      const optionDisabled =
                        disabled || notYet || (checked && Boolean(lockReason)) || (!checked && !allowedSet.has(perm.code));
                      const checkboxId = `perm-opt-${role.roleId}-${perm.code}`;

                      return (
                        <label
                          key={perm.code}
                          htmlFor={checkboxId}
                          className={`flex items-start gap-3 px-3.5 py-2.5 transition ${
                            optionDisabled
                              ? 'cursor-not-allowed bg-surface-subtle/30 opacity-80'
                              : 'cursor-pointer hover:bg-surface-hover/50'
                          }`}
                        >
                          <input
                            id={checkboxId}
                            type="checkbox"
                            checked={checked}
                            disabled={optionDisabled}
                            onChange={() => togglePermission(perm.code)}
                            className="mt-0.5 h-4 w-4 shrink-0 rounded border-border-strong text-brand focus:ring-2 focus:ring-brand/40 disabled:cursor-not-allowed"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-medium text-ink">{perm.label}</span>
                              {notYet && (
                                <StatusBadge tone="neutral" label="Not yet available" />
                              )}
                              {lockReason && !notYet && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-status-info-border bg-status-info-bg px-2 py-0.5 text-[10px] font-semibold text-status-info-text">
                                  <Icons.Lock aria-hidden="true" className="h-2.5 w-2.5" />
                                  Protected
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-ink-muted">{perm.description}</p>
                            <p className="mt-0.5 font-mono text-[11px] text-ink-subtle">
                              {perm.code}
                            </p>
                            {lockReason && (
                              <p className="mt-1 rounded-lg border border-status-warning-border bg-status-warning-bg px-2 py-1 text-xs font-medium text-status-warning-text">
                                {lockReason}
                              </p>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ConfirmSaveDialog({
  open,
  role,
  addedItems,
  removedItems,
  nextIsApproving,
  reason,
  onReasonChange,
  saving,
  error,
  onCancel,
  onConfirm,
}) {
  if (!role) return null;
  const approvingChanged = Boolean(role.isApproving) !== Boolean(nextIsApproving);

  return (
    <Dialog
      open={open}
      title={`Review permission changes — ${role.displayTitle}`}
      onClose={saving ? undefined : onCancel}
      dismissible={!saving}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={saving}>
            Back to editor
          </Button>
          <Button variant="primary" onClick={onConfirm} loading={saving}>
            Confirm and save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-ink-muted">
          These changes will take effect for accounts acting as{' '}
          <strong className="font-semibold text-ink">{role.displayTitle}</strong> and will be
          recorded in the audit log.
        </p>

        {error && <InfoBanner tone="danger">{error}</InfoBanner>}

        {addedItems.length > 0 && (
          <div className="rounded-xl border border-status-success-border bg-status-success-bg/50 p-3">
            <div className="text-xs font-bold uppercase tracking-wide text-status-success-text">
              Added ({addedItems.length})
            </div>
            <ul className="mt-2 space-y-1">
              {addedItems.map((p) => (
                <li key={p.code} className="flex items-center justify-between gap-2 text-xs text-ink">
                  <span className="font-medium">+ {p.label}</span>
                  <span className="font-mono text-[11px] text-ink-subtle">{p.code}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {removedItems.length > 0 && (
          <div className="rounded-xl border border-status-warning-border bg-status-warning-bg/50 p-3">
            <div className="text-xs font-bold uppercase tracking-wide text-status-warning-text">
              Removed ({removedItems.length})
            </div>
            <ul className="mt-2 space-y-1">
              {removedItems.map((p) => (
                <li key={p.code} className="flex items-center justify-between gap-2 text-xs text-ink">
                  <span className="font-medium">− {p.label}</span>
                  <span className="font-mono text-[11px] text-ink-subtle">{p.code}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {approvingChanged && (
          <InfoBanner tone="info">
            Approving status will change from{' '}
            <strong>{role.isApproving ? 'Yes' : 'No'}</strong> to{' '}
            <strong>{nextIsApproving ? 'Yes' : 'No'}</strong>.
          </InfoBanner>
        )}

        <Field
          id="role-perm-reason"
          label="Change note (optional)"
          help="Recorded alongside this update in the global audit log."
        >
          <input
            id="role-perm-reason"
            type="text"
            maxLength={500}
            value={reason}
            onChange={(e) => onReasonChange(e.target.value)}
            placeholder="e.g. Align permissions with updated registrar policy"
            className="min-h-[40px] w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-placeholder focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
          />
        </Field>
      </div>
    </Dialog>
  );
}

function ConfirmResetDialog({
  open,
  role,
  toRestoreItems,
  toRemoveItems,
  saving,
  error,
  onCancel,
  onConfirm,
}) {
  if (!role) return null;

  return (
    <Dialog
      open={open}
      title={`Reset to default — ${role.displayTitle}`}
      onClose={saving ? undefined : onCancel}
      dismissible={!saving}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={onConfirm} loading={saving}>
            Reset to default
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-ink-muted">
          Restore <strong className="font-semibold text-ink">{role.displayTitle}</strong> to its
          standard default permissions. This change is recorded in the audit log.
        </p>

        {error && <InfoBanner tone="danger">{error}</InfoBanner>}

        {toRestoreItems.length > 0 && (
          <div className="rounded-xl border border-status-success-border bg-status-success-bg/50 p-3">
            <div className="text-xs font-bold uppercase tracking-wide text-status-success-text">
              Will be restored ({toRestoreItems.length})
            </div>
            <ul className="mt-1.5 space-y-1 text-xs text-ink">
              {toRestoreItems.map((p) => (
                <li key={p.code}>+ {p.label}</li>
              ))}
            </ul>
          </div>
        )}

        {toRemoveItems.length > 0 && (
          <div className="rounded-xl border border-status-warning-border bg-status-warning-bg/50 p-3">
            <div className="text-xs font-bold uppercase tracking-wide text-status-warning-text">
              Will be removed ({toRemoveItems.length})
            </div>
            <ul className="mt-1.5 space-y-1 text-xs text-ink">
              {toRemoveItems.map((p) => (
                <li key={p.code}>− {p.label}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function AdminRolesPage() {
  const queryClient = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-roles'],
    queryFn: getRoleMatrix,
  });

  const [search, setSearch] = useState('');
  const [familyFilter, setFamilyFilter] = useState('ALL');
  const [approvingFilter, setApprovingFilter] = useState('ALL');
  const [copiedCode, setCopiedCode] = useState(null);
  const [toast, setToast] = useState(null);

  // Drawer editor state
  const [editingRoleId, setEditingRoleId] = useState(null);
  const [draftCodes, setDraftCodes] = useState([]);
  const [editError, setEditError] = useState(null);
  const [conflictDetected, setConflictDetected] = useState(false);

  // Confirmation dialogs
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [saveReason, setSaveReason] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const roles = useMemo(() => data?.roles || [], [data]);
  const allPermissions = useMemo(() => data?.permissions || [], [data]);
  const families = useMemo(() => data?.families || [], [data]);
  const categories = useMemo(() => data?.categories || [], [data]);

  const permByCode = useMemo(() => {
    const map = new Map();
    for (const p of allPermissions) map.set(p.code, p);
    return map;
  }, [allPermissions]);

  const editingRole = useMemo(
    () => roles.find((r) => r.roleId === editingRoleId) || null,
    [roles, editingRoleId]
  );

  const originalCodes = useMemo(
    () => (editingRole ? (editingRole.permissions || []).map((p) => p.code).sort() : []),
    [editingRole]
  );

  const hasUnsavedChanges = useMemo(
    () => Boolean(editingRole) && !setsEqual(originalCodes, draftCodes),
    [editingRole, originalCodes, draftCodes]
  );

  const draftAddedCodes = useMemo(() => {
    const origSet = new Set(originalCodes);
    return draftCodes.filter((c) => !origSet.has(c)).sort();
  }, [originalCodes, draftCodes]);

  const draftRemovedCodes = useMemo(() => {
    const draftSet = new Set(draftCodes);
    return originalCodes.filter((c) => !draftSet.has(c)).sort();
  }, [originalCodes, draftCodes]);

  const draftIsApproving = useMemo(
    () => draftCodes.some((c) => APPROVING_CODES.has(c)),
    [draftCodes]
  );

  // Warn before browser tab refresh/navigation when unsaved edits exist
  useEffect(() => {
    if (!hasUnsavedChanges) return undefined;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const showToast = useCallback((message, tone = 'success') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const handleCopyRoleCode = useCallback(
    async (roleCode) => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(roleCode);
        }
        setCopiedCode(roleCode);
        showToast(`Copied ${roleCode} to clipboard.`, 'info');
        setTimeout(() => {
          setCopiedCode((prev) => (prev === roleCode ? null : prev));
        }, 1800);
      } catch {
        showToast('Could not copy role ID automatically.', 'warning');
      }
    },
    [showToast]
  );

  const openEditor = useCallback((role) => {
    setEditingRoleId(role.roleId);
    setDraftCodes((role.permissions || []).map((p) => p.code).sort());
    setEditError(null);
    setConflictDetected(false);
    setSaveReason('');
    setConfirmSaveOpen(false);
    setConfirmResetOpen(false);
    setConfirmDiscardOpen(false);
  }, []);

  const closeEditorImmediately = useCallback(() => {
    setEditingRoleId(null);
    setDraftCodes([]);
    setEditError(null);
    setConflictDetected(false);
    setSaveReason('');
    setConfirmSaveOpen(false);
    setConfirmResetOpen(false);
    setConfirmDiscardOpen(false);
  }, []);

  const requestCloseEditor = useCallback(() => {
    if (hasUnsavedChanges) {
      setConfirmDiscardOpen(true);
    } else {
      closeEditorImmediately();
    }
  }, [hasUnsavedChanges, closeEditorImmediately]);

  const saveMutation = useMutation({
    mutationFn: ({ roleId, permissions, permissionsVersion, reason }) =>
      updateRolePermissions(roleId, { permissions, permissionsVersion, reason }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['admin-roles'] });
      const title = res?.role?.displayTitle || editingRole?.displayTitle || 'role';
      closeEditorImmediately();
      showToast(`Permissions updated for ${title}.`, 'success');
    },
    onError: (err) => {
      const msg = err?.message || 'Could not update role permissions.';
      setEditError(msg);
      if (err?.code === 'ROLE_VERSION_CONFLICT' || (err?.status === 409 && /another administrator/i.test(msg))) {
        setConflictDetected(true);
        setConfirmSaveOpen(false);
      }
    },
  });

  const resetMutation = useMutation({
    mutationFn: ({ roleId, permissionsVersion }) =>
      resetRolePermissions(roleId, { permissionsVersion }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['admin-roles'] });
      const title = res?.role?.displayTitle || editingRole?.displayTitle || 'role';
      closeEditorImmediately();
      showToast(`Permissions reset to default for ${title}.`, 'success');
    },
    onError: (err) => {
      const msg = err?.message || 'Could not reset role permissions.';
      setEditError(msg);
      if (err?.code === 'ROLE_VERSION_CONFLICT' || (err?.status === 409 && /another administrator/i.test(msg))) {
        setConflictDetected(true);
        setConfirmResetOpen(false);
      }
    },
  });

  const handleReloadLatest = useCallback(async () => {
    const refreshed = await refetch();
    const freshRole = (refreshed.data?.roles || []).find((r) => r.roleId === editingRoleId);
    if (freshRole) {
      setDraftCodes((freshRole.permissions || []).map((p) => p.code).sort());
      setEditError(null);
      setConflictDetected(false);
      setConfirmSaveOpen(false);
      setConfirmResetOpen(false);
      showToast('Loaded the latest permissions for this role.', 'info');
    }
  }, [refetch, editingRoleId, showToast]);

  const filteredRoles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return roles.filter((r) => {
      if (familyFilter !== 'ALL' && r.family !== familyFilter) return false;
      if (approvingFilter === 'YES' && !r.isApproving) return false;
      if (approvingFilter === 'NO' && r.isApproving) return false;
      if (!q) return true;
      const inTitle = (r.displayTitle || '').toLowerCase().includes(q);
      const inDefault = (r.defaultTitle || '').toLowerCase().includes(q);
      const inCode = (r.roleCode || '').toLowerCase().includes(q);
      const inPerms = (r.permissions || []).some(
        (p) =>
          (p.label || '').toLowerCase().includes(q) ||
          (p.code || '').toLowerCase().includes(q) ||
          (p.description || '').toLowerCase().includes(q)
      );
      return inTitle || inDefault || inCode || inPerms;
    });
  }, [roles, search, familyFilter, approvingFilter]);

  const groupedRoles = useMemo(() => {
    const byFamily = new Map();
    for (const r of filteredRoles) {
      const list = byFamily.get(r.family) || [];
      list.push(r);
      byFamily.set(r.family, list);
    }
    return families
      .map((fam) => ({ ...fam, items: byFamily.get(fam.key) || [] }))
      .filter((g) => g.items.length > 0);
  }, [filteredRoles, families]);

  const hasActiveFilters = search.trim() !== '' || familyFilter !== 'ALL' || approvingFilter !== 'ALL';

  const resetDiffItems = useMemo(() => {
    if (!editingRole) return { toRestore: [], toRemove: [] };
    const currentSet = new Set(originalCodes);
    const defaultList = editingRole.defaultPermissions || [];
    const defaultSet = new Set(defaultList);
    return {
      toRestore: defaultList
        .filter((c) => !currentSet.has(c))
        .map((c) => permByCode.get(c) || { code: c, label: c }),
      toRemove: originalCodes
        .filter((c) => !defaultSet.has(c))
        .map((c) => permByCode.get(c) || { code: c, label: c }),
    };
  }, [editingRole, originalCodes, permByCode]);

  const addedItems = useMemo(
    () => draftAddedCodes.map((c) => permByCode.get(c) || { code: c, label: c }),
    [draftAddedCodes, permByCode]
  );
  const removedItems = useMemo(
    () => draftRemovedCodes.map((c) => permByCode.get(c) || { code: c, label: c }),
    [draftRemovedCodes, permByCode]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Roles & Permissions"
        breadcrumbs={[{ label: 'Home', to: '/admin' }, { label: 'Roles & Permissions' }]}
        subtitle="Manage what each university role is allowed to do across the clearance system."
        actions={
          <Link
            to="/admin/titles"
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-border-strong bg-surface px-4 py-2 text-sm font-semibold text-ink transition hover:bg-surface-subtle focus:outline-none focus:ring-2 focus:ring-brand/40"
          >
            <Icons.Pencil aria-hidden="true" className="h-4 w-4 text-ink-muted" />
            <span>Display titles</span>
          </Link>
        }
      />

      {data?.enforcementMode === 'legacy' && (
        <InfoBanner tone="info" title="Permission control is not active yet">
          Changes you save here are recorded but do not change what people can do yet. They will
          take effect when permission control is switched on.
        </InfoBanner>
      )}

      <Card className="overflow-hidden !p-0">
        {/* Single aligned toolbar */}
        <div className="flex flex-col gap-3 border-b border-border bg-surface-subtle/40 px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
            <SearchInput
              id="roles-search"
              value={search}
              onChange={setSearch}
              placeholder="Search role title, role ID, or permission…"
              label="Search roles and permissions"
              className="w-full sm:max-w-xs sm:flex-1"
            />

            <select
              aria-label="Filter by role family"
              value={familyFilter}
              onChange={(e) => setFamilyFilter(e.target.value)}
              className="min-h-[40px] w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink transition focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 sm:w-auto sm:min-w-[175px]"
            >
              <option value="ALL">All role families</option>
              {families.map((fam) => (
                <option key={fam.key} value={fam.key}>
                  {fam.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by approving status"
              value={approvingFilter}
              onChange={(e) => setApprovingFilter(e.target.value)}
              className="min-h-[40px] w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-ink transition focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30 sm:w-auto sm:min-w-[155px]"
            >
              <option value="ALL">Approving: All</option>
              <option value="YES">Approving: Yes</option>
              <option value="NO">Approving: No</option>
            </select>

            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setFamilyFilter('ALL');
                  setApprovingFilter('ALL');
                }}
              >
                Clear filters
              </Button>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 lg:justify-end">
            <span className="text-xs font-medium text-ink-subtle tabular-nums">
              {filteredRoles.length} of {roles.length} roles
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={isLoading || filteredRoles.length === 0}
              onClick={() => downloadRolesCsv(filteredRoles)}
            >
              <Icons.Download aria-hidden="true" className="h-4 w-4" />
              <span>Export CSV</span>
            </Button>
          </div>
        </div>

        {/* Loading / Error / Empty / Data */}
        {isLoading ? (
          <div className="space-y-3 p-5" aria-busy="true" aria-label="Loading roles and permissions">
            {[1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="grid grid-cols-12 items-center gap-4 py-2">
                <Skeleton className="col-span-4 h-9" />
                <Skeleton className="col-span-2 h-6" />
                <Skeleton className="col-span-4 h-7" />
                <Skeleton className="col-span-2 h-9" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="p-5">
            <ErrorState
              title="Could not load roles and permissions"
              message={error.message || 'Please try again.'}
              onRetry={refetch}
            />
          </div>
        ) : groupedRoles.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon="Shield"
              title="No matching roles"
              description="No roles matched your search or filter criteria."
              action={
                hasActiveFilters ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearch('');
                      setFamilyFilter('ALL');
                      setApprovingFilter('ALL');
                    }}
                  >
                    Clear filters
                  </Button>
                ) : null
              }
            />
          </div>
        ) : (
          <>
            {/* Desktop & tablet table (md+) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full table-fixed border-collapse text-left">
                <thead className="sticky top-0 z-10 border-b border-border bg-surface-subtle/95 backdrop-blur-sm">
                  <tr>
                    <th
                      scope="col"
                      className="w-[30%] px-5 py-3 text-xs font-semibold uppercase tracking-wider text-ink-subtle"
                    >
                      Role
                    </th>
                    <th
                      scope="col"
                      className="w-[12%] px-4 py-3 text-xs font-semibold uppercase tracking-wider text-ink-subtle"
                    >
                      Approving
                    </th>
                    <th
                      scope="col"
                      className="w-[42%] px-4 py-3 text-xs font-semibold uppercase tracking-wider text-ink-subtle"
                    >
                      Permissions
                    </th>
                    <th
                      scope="col"
                      className="w-[16%] px-5 py-3 text-right text-xs font-semibold uppercase tracking-wider text-ink-subtle"
                    >
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {groupedRoles.map((group) => (
                    <Fragment key={group.key}>
                      <tr className="bg-surface-subtle/60">
                        <td
                          colSpan={4}
                          className="px-5 py-2 text-xs font-bold uppercase tracking-wider text-ink-subtle"
                        >
                          <div className="flex items-center gap-2">
                            <span>{group.label}</span>
                            <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] font-semibold text-ink-muted tabular-nums">
                              {group.items.length}
                            </span>
                          </div>
                        </td>
                      </tr>
                      {group.items.map((role) => (
                        <tr
                          key={role.roleId}
                          className="transition hover:bg-surface-hover/40"
                        >
                          <td className="px-5 py-3.5 align-middle">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span
                                  title={role.displayTitle}
                                  className="truncate text-sm font-semibold text-ink"
                                >
                                  {role.displayTitle}
                                </span>
                                {role.isCustomized && (
                                  <StatusBadge tone="info" label="Customized" />
                                )}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1">
                                <span
                                  title={role.roleCode}
                                  className="truncate font-mono text-xs text-ink-muted"
                                >
                                  {role.roleCode}
                                </span>
                                <CopyRoleIdButton
                                  roleCode={role.roleCode}
                                  copiedCode={copiedCode}
                                  onCopy={handleCopyRoleCode}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-middle">
                            <StatusBadge
                              tone={role.isApproving ? 'success' : 'neutral'}
                              label={role.isApproving ? 'Yes' : 'No'}
                            />
                          </td>
                          <td className="px-4 py-3.5 align-middle">
                            <PermissionSummaryChips
                              permissions={role.permissions}
                              onExpand={() => openEditor(role)}
                            />
                          </td>
                          <td className="px-5 py-3.5 text-right align-middle">
                            <Button
                              variant={role.constraints?.isEditable ? 'secondary' : 'ghost'}
                              size="sm"
                              onClick={() => openEditor(role)}
                            >
                              {role.constraints?.isEditable ? 'Edit permissions' : 'View'}
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile stacked cards (< md, 390px friendly) */}
            <div className="divide-y divide-border md:hidden">
              {groupedRoles.map((group) => (
                <section key={group.key} aria-label={group.label}>
                  <div className="flex items-center justify-between bg-surface-subtle/60 px-4 py-2 text-xs font-bold uppercase tracking-wider text-ink-subtle">
                    <span>{group.label}</span>
                    <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] font-semibold text-ink-muted tabular-nums">
                      {group.items.length}
                    </span>
                  </div>
                  <div className="divide-y divide-border">
                    {group.items.map((role) => (
                      <div key={role.roleId} className="space-y-3 px-4 py-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="truncate text-sm font-semibold text-ink">
                                {role.displayTitle}
                              </h3>
                              {role.isCustomized && (
                                <StatusBadge tone="info" label="Customized" />
                              )}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1">
                              <span className="truncate font-mono text-xs text-ink-muted">
                                {role.roleCode}
                              </span>
                              <CopyRoleIdButton
                                roleCode={role.roleCode}
                                copiedCode={copiedCode}
                                onCopy={handleCopyRoleCode}
                              />
                            </div>
                          </div>
                          <div className="shrink-0">
                            <StatusBadge
                              tone={role.isApproving ? 'success' : 'neutral'}
                              label={role.isApproving ? 'Approving: Yes' : 'Approving: No'}
                            />
                          </div>
                        </div>

                        <PermissionSummaryChips
                          permissions={role.permissions}
                          onExpand={() => openEditor(role)}
                        />

                        <Button
                          variant={role.constraints?.isEditable ? 'secondary' : 'ghost'}
                          size="sm"
                          className="w-full"
                          onClick={() => openEditor(role)}
                        >
                          {role.constraints?.isEditable ? 'Edit permissions' : 'View permissions'}
                        </Button>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </>
        )}
      </Card>

      {/* Side Drawer Permission Editor */}
      <Drawer
        open={Boolean(editingRole)}
        title={editingRole ? editingRole.displayTitle : 'Edit permissions'}
        subtitle={editingRole ? `${editingRole.familyLabel} · Role permissions` : null}
        onClose={requestCloseEditor}
        footer={
          editingRole ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              {editingRole.constraints?.isEditable ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!editingRole.isCustomized || saveMutation.isPending || resetMutation.isPending}
                  onClick={() => {
                    setEditError(null);
                    setConfirmResetOpen(true);
                  }}
                >
                  <Icons.RotateCcw aria-hidden="true" className="h-4 w-4" />
                  <span>Reset to default</span>
                </Button>
              ) : (
                <span className="text-xs text-ink-subtle">Read-only role</span>
              )}

              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={requestCloseEditor}
                  disabled={saveMutation.isPending || resetMutation.isPending}
                >
                  {editingRole.constraints?.isEditable ? 'Cancel' : 'Close'}
                </Button>
                {editingRole.constraints?.isEditable && (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!hasUnsavedChanges || saveMutation.isPending || resetMutation.isPending}
                    onClick={() => {
                      setEditError(null);
                      setConfirmSaveOpen(true);
                    }}
                  >
                    Save changes
                  </Button>
                )}
              </div>
            </div>
          ) : null
        }
      >
        {editingRole && (
          <div className="space-y-5">
            {/* Role summary metadata */}
            <div className="rounded-xl border border-border bg-surface-subtle/50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate font-mono text-xs font-semibold text-ink">
                    {editingRole.roleCode}
                  </span>
                  <CopyRoleIdButton
                    roleCode={editingRole.roleCode}
                    copiedCode={copiedCode}
                    onCopy={handleCopyRoleCode}
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusBadge
                    tone={draftIsApproving ? 'success' : 'neutral'}
                    label={draftIsApproving ? 'Approving: Yes' : 'Approving: No'}
                  />
                  {hasUnsavedChanges && (
                    <StatusBadge
                      tone="warning"
                      label={`Unsaved (+${draftAddedCodes.length} / −${draftRemovedCodes.length})`}
                    />
                  )}
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                <span>
                  {editingRole.activeUserCount}{' '}
                  {editingRole.activeUserCount === 1 ? 'active account' : 'active accounts'}
                  {editingRole.activeWorkflowCount > 0
                    ? ` · ${editingRole.activeWorkflowCount} active ${
                        editingRole.activeWorkflowCount === 1 ? 'workflow' : 'workflows'
                      }`
                    : ''}
                  {editingRole.openTaskCount > 0
                    ? ` · ${editingRole.openTaskCount} open ${
                        editingRole.openTaskCount === 1 ? 'task' : 'tasks'
                      }`
                    : ''}
                </span>
                <Link
                  to="/admin/titles"
                  className="font-semibold text-brand-text hover:underline"
                >
                  Edit display title
                </Link>
              </div>
            </div>

            {!editingRole.constraints?.isEditable && editingRole.constraints?.readOnlyReason && (
              <InfoBanner tone="info">{editingRole.constraints.readOnlyReason}</InfoBanner>
            )}

            {editError && (
              <InfoBanner tone="danger">
                <div className="flex flex-col gap-2">
                  <span>{editError}</span>
                  {conflictDetected && (
                    <div>
                      <Button variant="secondary" size="sm" onClick={handleReloadLatest}>
                        Reload latest permissions
                      </Button>
                    </div>
                  )}
                </div>
              </InfoBanner>
            )}

            <PermissionMultiSelect
              role={editingRole}
              allPermissions={allPermissions}
              categories={categories}
              selectedCodes={draftCodes}
              onChange={(next) => {
                setDraftCodes(next);
                setEditError(null);
              }}
              disabled={!editingRole.constraints?.isEditable}
            />
          </div>
        )}
      </Drawer>

      {/* Review & confirm save dialog */}
      <ConfirmSaveDialog
        open={confirmSaveOpen}
        role={editingRole}
        addedItems={addedItems}
        removedItems={removedItems}
        nextIsApproving={draftIsApproving}
        reason={saveReason}
        onReasonChange={setSaveReason}
        saving={saveMutation.isPending}
        error={editError}
        onCancel={() => setConfirmSaveOpen(false)}
        onConfirm={() => {
          if (!editingRole) return;
          saveMutation.mutate({
            roleId: editingRole.roleId,
            permissions: draftCodes,
            permissionsVersion: editingRole.permissionsVersion,
            reason: saveReason.trim() || null,
          });
        }}
      />

      {/* Reset to default confirmation dialog */}
      <ConfirmResetDialog
        open={confirmResetOpen}
        role={editingRole}
        toRestoreItems={resetDiffItems.toRestore}
        toRemoveItems={resetDiffItems.toRemove}
        saving={resetMutation.isPending}
        error={editError}
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={() => {
          if (!editingRole) return;
          resetMutation.mutate({
            roleId: editingRole.roleId,
            permissionsVersion: editingRole.permissionsVersion,
          });
        }}
      />

      {/* Unsaved changes discard guard */}
      <Dialog
        open={confirmDiscardOpen}
        title="Discard unsaved changes?"
        onClose={() => setConfirmDiscardOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDiscardOpen(false)}>
              Keep editing
            </Button>
            <Button variant="danger" onClick={closeEditorImmediately}>
              Discard changes
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-muted">
          You have unsaved permission changes for{' '}
          <strong className="font-semibold text-ink">{editingRole?.displayTitle}</strong>. Leaving
          now will discard those edits.
        </p>
      </Dialog>

      <Toast message={toast?.message} tone={toast?.tone} onClose={() => setToast(null)} />
    </div>
  );
}
