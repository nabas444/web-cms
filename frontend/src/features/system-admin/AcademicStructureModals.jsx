import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listAcademicDepartments } from '../../api/endpoints/academicStructure.js';
import {
  Button,
  Checkbox,
  Dialog,
  Drawer,
  EmptyState,
  ErrorState,
  Field,
  InfoBanner,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  Timeline,
} from '../../design-system/components/index.js';
import { formatDateTime } from '../shared/formatters.js';

const ENTITY_LABEL = {
  college: 'College / School',
  department: 'Department',
  program: 'Program',
};

const AUDIT_ACTION_LABEL = {
  COLLEGE_CREATED: 'College created',
  COLLEGE_UPDATED: 'College updated',
  COLLEGE_RECODED: 'College code changed',
  COLLEGE_ACTIVATED: 'College activated',
  COLLEGE_DEACTIVATED: 'College deactivated',
  DEPARTMENT_CREATED: 'Department created',
  DEPARTMENT_UPDATED: 'Department updated',
  DEPARTMENT_ACTIVATED: 'Department activated',
  DEPARTMENT_DEACTIVATED: 'Department deactivated',
  PROGRAM_CREATED: 'Program created',
  PROGRAM_UPDATED: 'Program updated',
  PROGRAM_RECODED: 'Program code changed',
  PROGRAM_ACTIVATED: 'Program activated',
  PROGRAM_DEACTIVATED: 'Program deactivated',
};

function StatTile({ label, value }) {
  return (
    <div className="rounded-xl border border-border bg-surface-subtle/70 px-3 py-2.5">
      <p className="text-[11px] font-medium text-ink-muted">{label}</p>
      <p className="mt-0.5 text-lg font-bold text-ink tabular-nums">{value ?? 0}</p>
    </div>
  );
}

/**
 * Slide-over detail drawer for a College, Department, or Program.
 */
export function AcademicEntityDrawer({
  open,
  detailQuery,
  onClose,
  onEdit,
  onToggleStatus,
  readOnly = false,
}) {
  const { data, isLoading, error, refetch } = detailQuery;
  const title = data?.name || 'Details';
  const subtitle = data
    ? `${ENTITY_LABEL[data.entityType] || 'Entity'}${data.code ? ` · ${data.code}` : ''}`
    : null;

  const timelineItems = (data?.activity || []).map((ev) => ({
    id: ev.auditRef,
    title: AUDIT_ACTION_LABEL[ev.action] || ev.action,
    subtitle: [ev.actorName, ev.reason].filter(Boolean).join(' — '),
    timestamp: formatDateTime(ev.createdAt),
  }));

  return (
    <Drawer
      open={open}
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      footer={
        !readOnly && data ? (
          <>
            <Button variant="secondary" size="sm" onClick={() => onEdit(data)}>
              Edit
            </Button>
            <Button
              variant={data.status === 'ACTIVE' ? 'danger' : 'primary'}
              size="sm"
              onClick={() => onToggleStatus(data)}
            >
              {data.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
            </Button>
          </>
        ) : null
      }
    >
      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
          <Skeleton className="h-32 w-full" />
        </div>
      ) : error ? (
        <ErrorState message={error.message} onRetry={refetch} />
      ) : data ? (
        <div className="space-y-5">
          {/* Summary header */}
          <div className="rounded-xl border border-border bg-surface-subtle/50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge
                  tone={data.status === 'ACTIVE' ? 'success' : 'neutral'}
                  label={data.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                />
                {data.unitType && <StatusBadge tone="info" label={data.unitType} />}
                {data.level && (
                  <StatusBadge
                    tone={data.level === 'GRADUATE' ? 'warning' : 'info'}
                    label={data.level === 'GRADUATE' ? 'Graduate' : 'Undergraduate'}
                  />
                )}
                {data.modality && (
                  <StatusBadge
                    tone={data.modality === 'EVENING' ? 'info' : 'neutral'}
                    label={data.modality === 'EVENING' ? 'Evening' : 'Regular'}
                  />
                )}
              </div>
              {data.campus && <span className="text-xs font-medium text-ink-muted">{data.campus}</span>}
            </div>
            {data.parent && (
              <p className="mt-2 text-xs text-ink-muted">
                <span className="font-semibold text-ink">{data.parent.label}:</span> {data.parent.name}
              </p>
            )}
            {data.durationYears ? (
              <p className="mt-1 text-xs text-ink-muted">
                <span className="font-semibold text-ink">Duration:</span> {data.durationYears} year(s)
              </p>
            ) : null}
          </div>

          {/* Linked counts */}
          <div>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-muted">
              Linked records
            </h3>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {typeof data.counts?.departments === 'number' && (
                <StatTile label="Departments" value={data.counts.departments} />
              )}
              {typeof data.counts?.programs === 'number' && (
                <StatTile label="Programs" value={data.counts.programs} />
              )}
              {typeof data.counts?.students === 'number' && (
                <StatTile label="Students" value={data.counts.students} />
              )}
              {typeof data.counts?.offices === 'number' && (
                <StatTile label="Active offices" value={data.counts.offices} />
              )}
              {typeof data.counts?.openRequests === 'number' && (
                <StatTile label="Open requests" value={data.counts.openRequests} />
              )}
            </div>
          </div>

          {/* Entity-specific relations */}
          {data.entityType === 'college' && (
            <div className="space-y-3">
              <div>
                <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-ink-muted">
                  College Administrator
                </h3>
                {data.collegeAdmin ? (
                  <div className="rounded-xl border border-border px-3 py-2 text-xs">
                    <p className="font-semibold text-ink">{data.collegeAdmin.fullName}</p>
                    <p className="text-ink-muted">{data.collegeAdmin.email}</p>
                  </div>
                ) : (
                  <StatusBadge tone="warning" label="Unassigned" />
                )}
              </div>
              {data.offices?.length > 0 && (
                <div>
                  <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-ink-muted">
                    Active clearance offices
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {data.offices.map((o) => (
                      <span
                        key={o.officeId}
                        className="rounded-lg border border-border bg-surface-subtle px-2.5 py-1 text-xs font-medium text-ink"
                      >
                        {o.title}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {data.entityType === 'department' && (
            <div>
              <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-ink-muted">
                Department officer
              </h3>
              {data.departmentOfficers?.length > 0 ? (
                <ul className="space-y-1.5">
                  {data.departmentOfficers.map((off, idx) => (
                    <li
                      key={`${off.fullName}-${idx}`}
                      className="rounded-xl border border-border px-3 py-2 text-xs"
                    >
                      <p className="font-semibold text-ink">{off.fullName}</p>
                      <p className="text-ink-muted">{off.officeTitle}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <StatusBadge tone="neutral" label="No assigned officer" />
              )}
            </div>
          )}

          {data.entityType === 'program' && data.offerings?.length > 0 && (
            <div>
              <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-ink-muted">
                Verified delivery offerings
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {data.offerings.map((off, idx) => (
                  <span
                    key={`${off.modalityCode}-${idx}`}
                    className="rounded-lg border border-border bg-surface-subtle px-2.5 py-1 text-xs font-medium text-ink"
                  >
                    {off.modalityLabel} · {off.scheduleLabel}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Audit Timeline (System Admin) */}
          {!readOnly && (
            <div>
              <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-ink-muted">
                Recent activity
              </h3>
              {timelineItems.length > 0 ? (
                <Timeline items={timelineItems} />
              ) : (
                <EmptyState
                  title="No changes logged yet"
                  description="Edits and status changes appear here automatically."
                />
              )}
            </div>
          )}
        </div>
      ) : null}
    </Drawer>
  );
}

const QUALIFICATION_OPTIONS = [
  { code: 'BACHELORS', label: "Bachelor's Degree (BA / BSc / BEd / LLB)", level: 'UNDERGRADUATE' },
  { code: 'MD_DVM_PROFESSIONAL', label: 'Professional First Doctorate (MD / DDM / DVM)', level: 'UNDERGRADUATE' },
  { code: 'DIPLOMA', label: 'Diploma', level: 'UNDERGRADUATE' },
  { code: 'POSTGRADUATE_DIPLOMA', label: 'Postgraduate Diploma (PGDT)', level: 'GRADUATE' },
  { code: 'MASTERS', label: "Master's Degree (MA / MSc / MBA / MPH / LLM)", level: 'GRADUATE' },
  { code: 'PHD', label: 'Doctor of Philosophy (PhD)', level: 'GRADUATE' },
  { code: 'SPECIALTY_CERTIFICATE', label: 'Specialty Certificate (Health Sciences)', level: 'GRADUATE' },
  { code: 'SUBSPECIALTY_CERTIFICATE', label: 'Subspecialty Certificate / Fellowship', level: 'GRADUATE' },
];

function defaultQualificationForLevel(lvl) {
  return lvl === 'GRADUATE' ? 'MASTERS' : 'BACHELORS';
}

/**
 * Add / Edit Dialog for College, Department, or Program.
 */
export function AcademicEntityFormDialog({
  open,
  mode = 'create',
  entityType = 'college',
  initial = null,
  colleges = [],
  saving = false,
  error = null,
  onClose,
  onSubmit,
}) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [campus, setCampus] = useState('');
  const [unitType, setUnitType] = useState('COLLEGE');
  const [collegeId, setCollegeId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [programCode, setProgramCode] = useState('');
  const [level, setLevel] = useState('UNDERGRADUATE');
  const [qualificationCode, setQualificationCode] = useState('BACHELORS');
  const [modality, setModality] = useState('REGULAR');
  const [durationYears, setDurationYears] = useState('');
  const [confirmRecode, setConfirmRecode] = useState(false);
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!open) return;
    setConfirmRecode(false);
    setReason('');
    if (mode === 'edit' && initial) {
      setCode(initial.code || '');
      setName(initial.name || '');
      setCampus(initial.campus || '');
      setUnitType(initial.unitType || 'COLLEGE');
      setCollegeId(initial.collegeId ? String(initial.collegeId) : initial.parent?.collegeId ? String(initial.parent.collegeId) : '');
      setDepartmentId(initial.departmentId ? String(initial.departmentId) : '');
      setProgramCode(initial.programCode ?? initial.code ?? '');
      const initLevel = initial.level || 'UNDERGRADUATE';
      setLevel(initLevel);
      setQualificationCode(initial.qualificationCode || defaultQualificationForLevel(initLevel));
      setModality(initial.modality || 'REGULAR');
      setDurationYears(
        initial.durationYears !== null && initial.durationYears !== undefined
          ? String(initial.durationYears)
          : ''
      );
    } else {
      setCode('');
      setName('');
      setCampus('');
      setUnitType('COLLEGE');
      setCollegeId(colleges[0] ? String(colleges[0].collegeId) : '');
      setDepartmentId('');
      setProgramCode('');
      setLevel('UNDERGRADUATE');
      setQualificationCode('BACHELORS');
      setModality('REGULAR');
      setDurationYears('');
    }
  }, [open, mode, initial, entityType, colleges]);

  // Load departments for the chosen college when creating/editing a program
  const deptOptionsQuery = useQuery({
    queryKey: ['academic-form-departments', collegeId],
    queryFn: () => listAcademicDepartments({ collegeId, pageSize: 100 }),
    enabled: open && entityType === 'program' && Boolean(collegeId),
  });

  const deptItems = deptOptionsQuery.data?.items || [];

  const isCollegeRecode =
    mode === 'edit' &&
    entityType === 'college' &&
    Boolean(initial?.code) &&
    code.trim().toUpperCase() !== String(initial.code).toUpperCase();

  const isProgramRecode =
    mode === 'edit' &&
    entityType === 'program' &&
    Boolean(initial?.programCode || initial?.code) &&
    programCode.trim().toUpperCase() !== String(initial?.programCode || initial?.code || '').toUpperCase();

  const requiresRecodeConfirm = isCollegeRecode || isProgramRecode;
  const canSubmit =
    name.trim().length >= 2 &&
    (!requiresRecodeConfirm || confirmRecode) &&
    (entityType !== 'college' || (code.trim().length >= 2 && campus.trim().length >= 2)) &&
    (entityType === 'college' || Boolean(collegeId));

  function handleFormSubmit(e) {
    e.preventDefault();
    if (!canSubmit) return;
    if (entityType === 'college') {
      onSubmit({
        code: code.trim().toUpperCase(),
        name: name.trim(),
        campus: campus.trim(),
        unitType,
        ...(mode === 'edit' ? { confirmRecode, reason: reason.trim() || undefined } : {}),
      });
      return;
    }
    if (entityType === 'department') {
      onSubmit({
        collegeId: Number(collegeId),
        name: name.trim(),
        ...(mode === 'edit' ? { reason: reason.trim() || undefined } : {}),
      });
      return;
    }
    onSubmit({
      collegeId: Number(collegeId),
      departmentId: departmentId ? Number(departmentId) : null,
      name: name.trim(),
      programCode: programCode.trim() ? programCode.trim().toUpperCase() : null,
      level,
      qualificationCode: qualificationCode || defaultQualificationForLevel(level),
      modality,
      durationYears: durationYears !== '' ? Number(durationYears) : null,
      ...(mode === 'edit' ? { confirmRecode, reason: reason.trim() || undefined } : {}),
    });
  }

  const titlePrefix = mode === 'edit' ? 'Edit' : 'Add';

  return (
    <Dialog
      open={open}
      title={`${titlePrefix} ${ENTITY_LABEL[entityType] || ''}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={saving}
            disabled={!canSubmit}
            onClick={handleFormSubmit}
          >
            {mode === 'edit' ? 'Save changes' : `Create ${entityType}`}
          </Button>
        </>
      }
    >
      <form onSubmit={handleFormSubmit} className="space-y-3.5">
        {error && <InfoBanner tone="danger">{error}</InfoBanner>}

        {entityType === 'college' && (
          <>
            <Field
              id="as-col-code"
              label="Short code"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="e.g. CNCS"
              help="Unique institutional code used in imports and lookups."
            />
            <Field
              id="as-col-name"
              label="Official name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. College of Natural and Computational Sciences"
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                id="as-col-type"
                label="Unit type"
                value={unitType}
                onChange={(e) => setUnitType(e.target.value)}
                options={[
                  { value: 'COLLEGE', label: 'College' },
                  { value: 'INSTITUTE', label: 'Institute' },
                  { value: 'SCHOOL', label: 'Independent School' },
                ]}
              />
              <Field
                id="as-col-campus"
                label="Campus"
                required
                value={campus}
                onChange={(e) => setCampus(e.target.value)}
                placeholder="e.g. 6 Kilo or Arat Kilo"
              />
            </div>
          </>
        )}

        {entityType === 'department' && (
          <>
            <Select
              id="as-dept-college"
              label="College / School"
              required
              value={collegeId}
              onChange={(e) => setCollegeId(e.target.value)}
              options={[
                { value: '', label: 'Select college…' },
                ...colleges.map((c) => ({
                  value: String(c.collegeId),
                  label: `${c.code} — ${c.name}`,
                })),
              ]}
            />
            <Field
              id="as-dept-name"
              label="Department name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Department of Computer Science"
              help="Department officers are managed under Staff & Assignments."
            />
          </>
        )}

        {entityType === 'program' && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                id="as-prog-college"
                label="College / School"
                required
                value={collegeId}
                onChange={(e) => {
                  setCollegeId(e.target.value);
                  setDepartmentId('');
                }}
                options={[
                  { value: '', label: 'Select college…' },
                  ...colleges.map((c) => ({
                    value: String(c.collegeId),
                    label: `${c.code} — ${c.name}`,
                  })),
                ]}
              />
              <Select
                id="as-prog-dept"
                label="Department (optional)"
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                options={[
                  { value: '', label: 'College-level / none' },
                  ...deptItems.map((d) => ({
                    value: String(d.departmentId),
                    label: d.name,
                  })),
                ]}
              />
            </div>
            <Field
              id="as-prog-name"
              label="Program name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. BSc in Computer Science"
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                id="as-prog-code"
                label="Program code (optional)"
                value={programCode}
                onChange={(e) => setProgramCode(e.target.value)}
                placeholder="e.g. CS-BSC"
              />
              <Field
                id="as-prog-duration"
                label="Duration (years)"
                type="number"
                min="1"
                max="10"
                step="0.5"
                value={durationYears}
                onChange={(e) => setDurationYears(e.target.value)}
                placeholder="e.g. 4"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                id="as-prog-level"
                label="Study level"
                value={level}
                onChange={(e) => {
                  const nextLevel = e.target.value;
                  setLevel(nextLevel);
                  setQualificationCode(defaultQualificationForLevel(nextLevel));
                }}
                options={[
                  { value: 'UNDERGRADUATE', label: 'Undergraduate' },
                  { value: 'GRADUATE', label: 'Graduate' },
                ]}
              />
              <Select
                id="as-prog-qualification"
                label="Qualification type"
                value={qualificationCode}
                onChange={(e) => setQualificationCode(e.target.value)}
                options={QUALIFICATION_OPTIONS.filter((q) => q.level === level).map((q) => ({
                  value: q.code,
                  label: q.label,
                }))}
              />
            </div>
            <Select
              id="as-prog-modality"
              label="Workflow modality"
              value={modality}
              onChange={(e) => setModality(e.target.value)}
              options={[
                { value: 'REGULAR', label: 'Regular' },
                { value: 'EVENING', label: 'Evening' },
              ]}
            />
          </>
        )}

        {requiresRecodeConfirm && (
          <div className="space-y-2.5 rounded-xl border border-status-warning-border bg-status-warning-bg p-3">
            <p className="text-xs font-semibold text-status-warning-text">
              Changing a code affects future CSV imports and lookups. Completed clearance PDFs remain unchanged.
            </p>
            <Checkbox
              id="as-confirm-recode"
              label="I confirm changing this code"
              checked={confirmRecode}
              onChange={(e) => setConfirmRecode(e.target.checked)}
            />
          </div>
        )}

        {mode === 'edit' && (
          <Field
            id="as-edit-reason"
            label="Audit note (optional)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Short reason for this update"
          />
        )}
      </form>
    </Dialog>
  );
}

/**
 * Confirmation dialog for Single or Bulk Activate / Deactivate.
 */
export function AcademicStatusDialog({
  open,
  isBulk = false,
  entityType = 'college',
  targetName = '',
  count = 1,
  linkedCounts = null,
  nextStatus = 'INACTIVE',
  saving = false,
  error = null,
  onClose,
  onConfirm,
}) {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (open) setReason('');
  }, [open]);

  const isDeactivate = nextStatus === 'INACTIVE';
  const reasonValid = !isDeactivate || reason.trim().length >= 3;

  const title = isBulk
    ? `${isDeactivate ? 'Deactivate' : 'Activate'} ${count} ${entityType}(s)`
    : `${isDeactivate ? 'Deactivate' : 'Activate'} ${targetName}`;

  return (
    <Dialog
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={isDeactivate ? 'danger' : 'primary'}
            loading={saving}
            disabled={!reasonValid}
            onClick={() => onConfirm(reason.trim())}
          >
            {isDeactivate ? 'Confirm deactivate' : 'Confirm activate'}
          </Button>
        </>
      }
    >
      <div className="space-y-3.5">
        {error && <InfoBanner tone="danger">{error}</InfoBanner>}

        {isDeactivate ? (
          <InfoBanner tone="warning">
            Inactive items are hidden from new assignments. Existing students, open requests, and completed clearance records stay intact and visible.
          </InfoBanner>
        ) : (
          <InfoBanner tone="info">
            Activating restores availability in new student and office assignment dropdowns.
          </InfoBanner>
        )}

        {linkedCounts && isDeactivate && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {typeof linkedCounts.departments === 'number' && (
              <StatTile label="Departments" value={linkedCounts.departments} />
            )}
            {typeof linkedCounts.programs === 'number' && (
              <StatTile label="Programs" value={linkedCounts.programs} />
            )}
            {typeof linkedCounts.students === 'number' && (
              <StatTile label="Students" value={linkedCounts.students} />
            )}
            {typeof linkedCounts.offices === 'number' && (
              <StatTile label="Active offices" value={linkedCounts.offices} />
            )}
          </div>
        )}

        <Textarea
          id="as-status-reason"
          label={isDeactivate ? 'Reason for deactivation (required)' : 'Audit note (optional)'}
          required={isDeactivate}
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={
            isDeactivate
              ? 'Minimum 3 characters — recorded in the audit log'
              : 'Optional note recorded in the audit log'
          }
        />
      </div>
    </Dialog>
  );
}
