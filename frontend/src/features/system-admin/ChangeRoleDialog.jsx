import { useEffect, useMemo, useState } from 'react';
import { getAdminUserDetail } from '../../api/endpoints/admin.js';
import {
  Button,
  Dialog,
  Field,
  FormStepper,
  InfoBanner,
  Select,
  Skeleton,
} from '../../design-system/components/index.js';
import {
  INITIAL_ROLE_FIELDS,
  RoleFieldsSection,
  buildRolePayload,
  validateRoleFields,
} from './RoleFieldsSection.jsx';

const STEPS = ['Role & Details', 'Review'];

const ROLE_LABELS = {
  STUDENT: 'Student',
  OFFICER: 'Approving Officer',
  COLLEGE_ADMIN: 'College Administrator',
  SYSTEM_ADMIN: 'System Administrator',
};

export function ChangeRoleDialog({
  open,
  userRow,
  lookups,
  onRefreshLookups,
  onClose,
  onConfirm,
}) {
  const [step, setStep] = useState(1);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [form, setForm] = useState({
    roleGroup: 'OFFICER',
    ...INITIAL_ROLE_FIELDS,
    reason: '',
  });
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !userRow) return;
    let cancelled = false;
    setStep(1);
    setErrors({});
    setSubmitError(null);
    if (typeof onRefreshLookups === 'function') onRefreshLookups();

    const baseForm = {
      roleGroup: userRow.roleGroup || 'OFFICER',
      ...INITIAL_ROLE_FIELDS,
      collegeId: userRow.collegeId ? String(userRow.collegeId) : '',
      officeId: userRow.officeId ? String(userRow.officeId) : '',
      reason: '',
    };
    setForm(baseForm);

    setLoadingDetail(true);
    getAdminUserDetail(userRow.userId)
      .then((detail) => {
        if (cancelled || !detail) return;
        const sp = detail.studentProfile;
        setForm((prev) => ({
          ...prev,
          roleGroup: detail.roleGroup || prev.roleGroup,
          collegeId: sp?.collegeId
            ? String(sp.collegeId)
            : detail.collegeId
              ? String(detail.collegeId)
              : '',
          schoolUnitId: sp?.schoolUnitId ? String(sp.schoolUnitId) : '',
          departmentId: sp?.departmentId ? String(sp.departmentId) : '',
          programId: sp?.programId ? String(sp.programId) : '',
          studentNumber: sp?.studentNumber || '',
          level: sp?.level || '',
          qualificationCode: sp?.qualificationCode || '',
          modality: sp?.modality || 'REGULAR',
          deliveryModalityCode: sp?.deliveryModalityCode || '',
          scheduleCode: sp?.scheduleCode || '',
          termCategoryCode: sp?.termCategoryCode || '',
          studentPopulationCode: sp?.studentPopulationCode || 'LOCAL_DOMESTIC',
          admissionPathwayCode: sp?.admissionPathwayCode || 'STANDARD',
          programArrangementCode: sp?.programArrangementCode || 'SINGLE_MAJOR',
          academicStatus: sp?.academicStatus || 'ACTIVE',
          sponsorshipStatus: sp?.sponsorshipStatus || 'GOVERNMENT_SPONSORED',
          yearClass: sp?.yearClass ? String(sp.yearClass) : '1',
          officeId: detail.officeId ? String(detail.officeId) : '',
        }));
      })
      .catch(() => {
        // Keep base prefill from table row if detail fetch fails
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, userRow, onRefreshLookups]);

  useEffect(() => {
    if (!open || !form.officeId || !lookups?.offices?.length) return;
    const matched = lookups.offices.find((o) => String(o.officeId) === String(form.officeId));
    if (!matched) return;
    setForm((prev) => {
      if (prev.officeCollegeId || prev.officeTypeId || prev.officeScope !== 'ALL') return prev;
      return {
        ...prev,
        officeScope: matched.scopeType || 'ALL',
        officeCollegeId: matched.collegeId ? String(matched.collegeId) : '',
        officeTypeId: matched.officeTypeId ? String(matched.officeTypeId) : '',
        officeDepartmentId: matched.departmentId
          ? String(matched.departmentId)
          : matched.scopeType === 'COLLEGE'
            ? '__COLLEGE_WIDE__'
            : '',
      };
    });
  }, [open, form.officeId, lookups?.offices]);

  const selectedProgram = useMemo(
    () => (lookups?.programs || []).find((p) => String(p.programId) === String(form.programId)) || null,
    [lookups?.programs, form.programId]
  );
  const selectedCollege = useMemo(
    () => (lookups?.colleges || []).find((c) => String(c.collegeId) === String(form.collegeId)) || null,
    [lookups?.colleges, form.collegeId]
  );
  const selectedOffice = useMemo(
    () => (lookups?.offices || []).find((o) => String(o.officeId) === String(form.officeId)) || null,
    [lookups?.offices, form.officeId]
  );

  function handleNext() {
    const nextErrors = validateRoleFields(form);
    setErrors(nextErrors);
    setSubmitError(null);
    if (Object.keys(nextErrors).length === 0) {
      setStep(2);
    }
  }

  async function handleSubmit() {
    if (!userRow) return;
    setSaving(true);
    setSubmitError(null);
    try {
      const payload = {
        roleGroup: form.roleGroup,
        ...buildRolePayload(form, selectedProgram),
        reason: form.reason.trim() || null,
      };
      await onConfirm(userRow.userId, payload);
      onClose();
    } catch (err) {
      const map = {};
      for (const d of err.details || []) map[d.field] = d.message;
      setErrors(map);
      setSubmitError(err.message || 'Could not update role.');
      if (Object.keys(map).length > 0) setStep(1);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      title={userRow ? `Change role for ${userRow.fullName}` : 'Change role'}
      onClose={onClose}
      footer={
        <>
          {step === 2 ? (
            <Button variant="secondary" onClick={() => setStep(1)} disabled={saving}>
              Back
            </Button>
          ) : (
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
          )}
          {step === 1 ? (
            <Button variant="primary" onClick={handleNext} disabled={loadingDetail}>
              Next: Review
            </Button>
          ) : (
            <Button variant="primary" loading={saving} onClick={handleSubmit}>
              Confirm role change
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <FormStepper steps={STEPS} currentStep={step} />
        {submitError && <InfoBanner tone="danger">{submitError}</InfoBanner>}

        {loadingDetail ? (
          <div className="space-y-2.5">
            <Skeleton className="h-10 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
        ) : step === 1 ? (
          <div className="space-y-3">
            <Select
              id="change-role-group"
              label="Target role"
              required
              value={form.roleGroup}
              onChange={(e) => {
                setErrors({});
                setForm((prev) => ({ ...prev, roleGroup: e.target.value }));
              }}
              options={[
                { value: 'STUDENT', label: 'Student' },
                { value: 'OFFICER', label: 'Approving Officer' },
                { value: 'COLLEGE_ADMIN', label: 'College Administrator' },
                { value: 'SYSTEM_ADMIN', label: 'System Administrator' },
              ]}
            />

            <RoleFieldsSection
              idPrefix="change-role"
              form={form}
              setForm={setForm}
              errors={errors}
              lookups={lookups}
              onNavigateAway={onClose}
            />

            <Field
              id="change-role-reason"
              label="Reason (optional, recorded in Audit Log)"
              value={form.reason}
              onChange={(e) => setForm((prev) => ({ ...prev, reason: e.target.value }))}
              placeholder="e.g. Assigned as CNCS Campus Police officer"
            />
          </div>
        ) : (
          <div className="space-y-3">
            <InfoBanner tone="warning">
              Changing this role revokes previous role permissions and signs out all existing sessions for{' '}
              <strong>{userRow?.fullName}</strong> immediately.
            </InfoBanner>
            <dl className="grid gap-2.5 text-sm sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">Account</dt>
                <dd className="truncate font-semibold text-ink">{userRow?.email}</dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">Role transition</dt>
                <dd className="font-semibold text-ink">
                  {ROLE_LABELS[userRow?.roleGroup] || userRow?.primaryRoleTitle || 'Unassigned'} →{' '}
                  {ROLE_LABELS[form.roleGroup]}
                </dd>
              </div>
              {form.roleGroup === 'STUDENT' && (
                <>
                  <div className="rounded-xl border border-border bg-surface-subtle p-3">
                    <dt className="text-xs text-ink-subtle">Student ID</dt>
                    <dd className="font-mono font-semibold text-ink">{form.studentNumber}</dd>
                  </div>
                  <div className="rounded-xl border border-border bg-surface-subtle p-3">
                    <dt className="text-xs text-ink-subtle">College</dt>
                    <dd className="font-semibold text-ink">
                      {selectedCollege ? `${selectedCollege.code} — ${selectedCollege.name}` : '—'}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-border bg-surface-subtle p-3 sm:col-span-2">
                    <dt className="text-xs text-ink-subtle">Program &amp; Year</dt>
                    <dd className="font-semibold text-ink">
                      {selectedProgram?.name || '—'} ({form.level || selectedProgram?.level || 'UNDERGRADUATE'} · Year{' '}
                      {form.yearClass || '1'})
                    </dd>
                  </div>
                </>
              )}
              {form.roleGroup === 'OFFICER' && selectedOffice && (
                <div className="rounded-xl border border-border bg-surface-subtle p-3 sm:col-span-2">
                  <dt className="text-xs text-ink-subtle">Clearing office</dt>
                  <dd className="font-semibold text-ink">
                    {selectedOffice.title} ({selectedOffice.campus})
                  </dd>
                </div>
              )}
              {form.roleGroup === 'COLLEGE_ADMIN' && selectedCollege && (
                <div className="rounded-xl border border-border bg-surface-subtle p-3 sm:col-span-2">
                  <dt className="text-xs text-ink-subtle">College to administer</dt>
                  <dd className="font-semibold text-ink">
                    {selectedCollege.name} ({selectedCollege.campus})
                  </dd>
                </div>
              )}
              {form.reason.trim() && (
                <div className="rounded-xl border border-border bg-surface-subtle p-3 sm:col-span-2">
                  <dt className="text-xs text-ink-subtle">Audit reason</dt>
                  <dd className="font-medium text-ink">{form.reason.trim()}</dd>
                </div>
              )}
            </dl>
          </div>
        )}
      </div>
    </Dialog>
  );
}
