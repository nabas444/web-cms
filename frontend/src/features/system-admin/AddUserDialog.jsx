import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icons } from '../../design-system/icons.js';
import {
  Button,
  Dialog,
  Field,
  FormStepper,
  InfoBanner,
  Select,
  Toggle,
} from '../../design-system/components/index.js';

const STEPS = ['Role', 'Details', 'Review'];

const ROLE_CARDS = [
  {
    key: 'STUDENT',
    title: 'Student',
    subtitle: 'Assigned to a college, school, department, program, and verified modality.',
    icon: 'GraduationCap',
  },
  {
    key: 'OFFICER',
    title: 'Approving Officer',
    subtitle: 'Assigned to a clearing office (college or cross-college).',
    icon: 'Shield',
  },
  {
    key: 'COLLEGE_ADMIN',
    title: 'College Administrator',
    subtitle: 'Supervises one college (max 1 active per college).',
    icon: 'Building2',
  },
  {
    key: 'SYSTEM_ADMIN',
    title: 'System Administrator',
    subtitle: 'Global platform configuration and user governance.',
    icon: 'ShieldCheck',
  },
];

const INITIAL_FORM = {
  roleGroup: 'STUDENT',
  fullName: '',
  email: '',
  phone: '',
  sendInvite: false,
  studentNumber: '',
  collegeId: '',
  schoolUnitId: '',
  departmentId: '',
  level: '',
  qualificationCode: '',
  programId: '',
  deliveryModalityCode: '',
  scheduleCode: '',
  termCategoryCode: '',
  modality: 'REGULAR',
  yearClass: '1',
  sponsorshipStatus: 'GOVERNMENT_SPONSORED',
  studentPopulationCode: 'LOCAL_DOMESTIC',
  admissionPathwayCode: 'STANDARD',
  programArrangementCode: 'SINGLE_MAJOR',
  academicStatus: 'ACTIVE',
  officeId: '',
};

function formatUnitLabel(c) {
  const tag =
    c.unitType === 'INSTITUTE'
      ? ' · Institute'
      : c.unitType === 'SCHOOL'
        ? ' · Independent School'
        : '';
  return `${c.code} — ${c.name}${tag}`;
}

export function AddUserDialog({ open, onClose, lookups, onRefreshLookups, onCreate }) {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState(INITIAL_FORM);
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && typeof onRefreshLookups === 'function') {
      onRefreshLookups();
    }
  }, [open, onRefreshLookups]);

  const classifications = lookups?.classifications || {};

  // 1. Schools belonging to selected College
  const collegeSchools = useMemo(
    () => (lookups?.schools || []).filter((s) => String(s.collegeId) === String(form.collegeId)),
    [lookups?.schools, form.collegeId]
  );

  // 2. Departments belonging to selected College (and selected School if chosen)
  const filteredDepartments = useMemo(() => {
    const byCollege = (lookups?.departments || []).filter(
      (d) => String(d.collegeId) === String(form.collegeId)
    );
    if (!form.schoolUnitId) return byCollege;
    return byCollege.filter((d) => String(d.schoolUnitId) === String(form.schoolUnitId));
  }, [lookups?.departments, form.collegeId, form.schoolUnitId]);

  // 3. Qualification types filtered by selected Study Level
  const filteredQualifications = useMemo(() => {
    const all = classifications.qualificationTypes || [];
    if (!form.level) return all;
    return all.filter((q) => !q.studyLevelCode || q.studyLevelCode === form.level);
  }, [classifications.qualificationTypes, form.level]);

  // 4. Programs filtered by College -> School -> Department -> Study Level -> Qualification
  const collegePrograms = useMemo(() => {
    if (!form.collegeId) return [];
    return (lookups?.programs || []).filter((p) => String(p.collegeId) === String(form.collegeId));
  }, [lookups?.programs, form.collegeId]);

  const selectedQualification = useMemo(
    () =>
      (classifications.qualificationTypes || []).find((q) => q.code === form.qualificationCode) ||
      null,
    [classifications.qualificationTypes, form.qualificationCode]
  );

  const filteredPrograms = useMemo(() => {
    return collegePrograms.filter((p) => {
      if (form.schoolUnitId && String(p.schoolUnitId) !== String(form.schoolUnitId)) return false;
      if (form.departmentId && String(p.departmentId) !== String(form.departmentId)) return false;
      if (form.level && p.level !== form.level) return false;
      if (form.qualificationCode) {
        if (p.qualificationCode) {
          if (p.qualificationCode !== form.qualificationCode) return false;
        } else if (
          selectedQualification?.studyLevelCode &&
          p.level !== selectedQualification.studyLevelCode
        ) {
          return false;
        }
      }
      return true;
    });
  }, [
    collegePrograms,
    form.schoolUnitId,
    form.departmentId,
    form.level,
    form.qualificationCode,
    selectedQualification,
  ]);

  const hasOptionalProgramFilters = Boolean(
    form.schoolUnitId || form.departmentId || form.level || form.qualificationCode
  );

  const selectedProgram = useMemo(
    () => (lookups?.programs || []).find((p) => String(p.programId) === String(form.programId)) || null,
    [lookups?.programs, form.programId]
  );

  // 5. Modalities, schedules, and intake terms strictly restricted to the selected program's offerings
  const programOfferings = useMemo(
    () => selectedProgram?.offerings || [],
    [selectedProgram]
  );

  const availableModalities = useMemo(() => {
    if (programOfferings.length > 0) {
      const seen = new Map();
      for (const o of programOfferings) {
        if (!seen.has(o.deliveryModalityCode)) {
          seen.set(o.deliveryModalityCode, {
            code: o.deliveryModalityCode,
            label: o.deliveryModalityLabel,
            legacyModality: o.legacyModality,
          });
        }
      }
      return [...seen.values()];
    }
    return (classifications.deliveryModalities || []).filter((m) => m.isSelectable !== false);
  }, [programOfferings, classifications.deliveryModalities]);

  const availableSchedules = useMemo(() => {
    if (programOfferings.length > 0) {
      const scoped = form.deliveryModalityCode
        ? programOfferings.filter((o) => o.deliveryModalityCode === form.deliveryModalityCode)
        : programOfferings;
      const seen = new Map();
      for (const o of scoped) {
        if (!seen.has(o.scheduleCode)) {
          seen.set(o.scheduleCode, { code: o.scheduleCode, label: o.scheduleLabel });
        }
      }
      if (seen.size > 0) return [...seen.values()];
    }
    return classifications.studySchedules || [];
  }, [programOfferings, form.deliveryModalityCode, classifications.studySchedules]);

  const availableTermCategories = useMemo(() => {
    if (programOfferings.length > 0) {
      const scoped = form.deliveryModalityCode
        ? programOfferings.filter((o) => o.deliveryModalityCode === form.deliveryModalityCode)
        : programOfferings;
      const seen = new Map();
      for (const o of scoped) {
        if (!seen.has(o.termCategoryCode)) {
          seen.set(o.termCategoryCode, { code: o.termCategoryCode, label: o.termCategoryLabel });
        }
      }
      if (seen.size > 0) return [...seen.values()];
    }
    return classifications.academicTermCategories || [];
  }, [programOfferings, form.deliveryModalityCode, classifications.academicTermCategories]);

  function resetAndClose() {
    setStep(1);
    setForm(INITIAL_FORM);
    setErrors({});
    setSubmitError(null);
    onClose();
  }

  function handleCollegeChange(nextCollegeId) {
    setForm((prev) => ({
      ...prev,
      collegeId: nextCollegeId,
      schoolUnitId: '',
      departmentId: '',
      programId: '',
      deliveryModalityCode: '',
      scheduleCode: '',
      termCategoryCode: '',
    }));
  }

  function handleSchoolChange(nextSchoolId) {
    setForm((prev) => ({
      ...prev,
      schoolUnitId: nextSchoolId,
      departmentId: '',
      programId: '',
      deliveryModalityCode: '',
      scheduleCode: '',
      termCategoryCode: '',
    }));
  }

  function handleDepartmentChange(nextDeptId) {
    setForm((prev) => ({
      ...prev,
      departmentId: nextDeptId,
      programId: '',
      deliveryModalityCode: '',
      scheduleCode: '',
      termCategoryCode: '',
    }));
  }

  function handleLevelChange(nextLevel) {
    setForm((prev) => ({
      ...prev,
      level: nextLevel,
      qualificationCode: '',
      programId: '',
      deliveryModalityCode: '',
      scheduleCode: '',
      termCategoryCode: '',
    }));
  }

  function handleProgramChange(nextProgramId) {
    const prog = (lookups?.programs || []).find((p) => String(p.programId) === String(nextProgramId));
    const firstOffering = prog?.offerings?.[0] || null;
    setForm((prev) => ({
      ...prev,
      programId: nextProgramId,
      schoolUnitId: prog?.schoolUnitId ? String(prog.schoolUnitId) : prev.schoolUnitId,
      departmentId: prog?.departmentId ? String(prog.departmentId) : prev.departmentId,
      level: prog?.level || prev.level,
      qualificationCode: prog?.qualificationCode || prev.qualificationCode,
      deliveryModalityCode: firstOffering?.deliveryModalityCode || '',
      scheduleCode: firstOffering?.scheduleCode || '',
      termCategoryCode: firstOffering?.termCategoryCode || '',
      modality: firstOffering?.legacyModality || prog?.modality || 'REGULAR',
    }));
  }

  function handleModalityChange(nextDeliveryCode) {
    const match = programOfferings.find((o) => o.deliveryModalityCode === nextDeliveryCode);
    const refMod = (classifications.deliveryModalities || []).find((m) => m.code === nextDeliveryCode);
    setForm((prev) => ({
      ...prev,
      deliveryModalityCode: nextDeliveryCode,
      scheduleCode: match?.scheduleCode || prev.scheduleCode,
      termCategoryCode: match?.termCategoryCode || prev.termCategoryCode,
      modality: match?.legacyModality || refMod?.legacyModality || prev.modality,
    }));
  }

  function validateStep2() {
    const next = {};
    if (!form.fullName.trim() || form.fullName.trim().length < 2) {
      next.fullName = 'Full name is required.';
    }
    const email = form.email.trim().toLowerCase();
    if (!/^[^@\s]+@aau\.edu\.et$/.test(email)) {
      next.email = 'Must be an @aau.edu.et email address.';
    }
    if (form.roleGroup === 'STUDENT') {
      if (!form.studentNumber.trim()) next.studentNumber = 'Student ID is required.';
      if (!form.collegeId) next.collegeId = 'College or unit is required.';
      if (!form.programId) next.programId = 'Academic program is required.';
    } else if (form.roleGroup === 'OFFICER') {
      if (!form.officeId) next.officeId = 'Clearing office is required.';
    } else if (form.roleGroup === 'COLLEGE_ADMIN') {
      if (!form.collegeId) next.collegeId = 'College is required.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit() {
    setSaving(true);
    setSubmitError(null);
    try {
      const payload = {
        roleGroup: form.roleGroup,
        fullName: form.fullName.trim(),
        email: form.email.trim().toLowerCase(),
        phone: form.phone.trim() || null,
        sendInvite: form.sendInvite,
      };
      if (form.roleGroup === 'STUDENT') {
        payload.studentNumber = form.studentNumber.trim();
        payload.collegeId = Number(form.collegeId);
        payload.schoolUnitId = form.schoolUnitId ? Number(form.schoolUnitId) : null;
        payload.departmentId = form.departmentId ? Number(form.departmentId) : null;
        payload.programId = Number(form.programId);
        payload.level = form.level || selectedProgram?.level || 'UNDERGRADUATE';
        payload.qualificationCode = form.qualificationCode || selectedProgram?.qualificationCode || null;
        payload.modality = form.modality || 'REGULAR';
        payload.deliveryModalityCode = form.deliveryModalityCode || null;
        payload.scheduleCode = form.scheduleCode || null;
        payload.termCategoryCode = form.termCategoryCode || null;
        payload.studentPopulationCode = form.studentPopulationCode || null;
        payload.admissionPathwayCode = form.admissionPathwayCode || null;
        payload.programArrangementCode = form.programArrangementCode || null;
        payload.academicStatus = form.academicStatus || 'ACTIVE';
        payload.yearClass = form.yearClass ? Number(form.yearClass) : null;
        payload.sponsorshipStatus = form.sponsorshipStatus;
      } else if (form.roleGroup === 'OFFICER') {
        payload.officeId = Number(form.officeId);
      } else if (form.roleGroup === 'COLLEGE_ADMIN') {
        payload.collegeId = Number(form.collegeId);
      }

      await onCreate(payload);
      resetAndClose();
    } catch (err) {
      const map = {};
      for (const d of err.details || []) map[d.field] = d.message;
      setErrors(map);
      setSubmitError(err.message || 'Could not create user.');
      if (Object.keys(map).length > 0) setStep(2);
    } finally {
      setSaving(false);
    }
  }

  const selectedCollege = (lookups?.colleges || []).find((c) => String(c.collegeId) === String(form.collegeId));
  const selectedSchool = (lookups?.schools || []).find((s) => String(s.schoolUnitId) === String(form.schoolUnitId));
  const selectedOffice = (lookups?.offices || []).find((o) => String(o.officeId) === String(form.officeId));
  const selectedModalityLabel =
    availableModalities.find((m) => m.code === form.deliveryModalityCode)?.label || form.modality;

  return (
    <Dialog
      open={open}
      title="Add user"
      onClose={resetAndClose}
      footer={
        <>
          {step > 1 ? (
            <Button variant="secondary" onClick={() => setStep((s) => s - 1)} disabled={saving}>
              Back
            </Button>
          ) : (
            <Button variant="secondary" onClick={resetAndClose} disabled={saving}>
              Cancel
            </Button>
          )}
          {step === 1 && (
            <Button variant="primary" onClick={() => setStep(2)}>
              Next: Details
            </Button>
          )}
          {step === 2 && (
            <Button
              variant="primary"
              onClick={() => {
                if (validateStep2()) setStep(3);
              }}
            >
              Next: Review
            </Button>
          )}
          {step === 3 && (
            <Button variant="primary" loading={saving} onClick={handleSubmit}>
              Create account
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <FormStepper steps={STEPS} currentStep={step} />
        {submitError && <InfoBanner tone="danger">{submitError}</InfoBanner>}

        {step === 1 && (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {ROLE_CARDS.map((rc) => {
              const Icon = Icons[rc.icon] || Icons.User;
              const selected = form.roleGroup === rc.key;
              return (
                <button
                  key={rc.key}
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, roleGroup: rc.key }))}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                    selected
                      ? 'border-brand bg-brand-soft ring-2 ring-brand/25'
                      : 'border-border bg-surface-subtle hover:border-brand/40'
                  }`}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-brand-text">
                    <Icon aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-ink">{rc.title}</p>
                    <p className="mt-0.5 text-xs text-ink-muted">{rc.subtitle}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                id="add-user-name"
                label="Full name"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                error={errors.fullName}
                placeholder="e.g. Selamawit Bekele"
              />
              <Field
                id="add-user-email"
                label="AAU email (@aau.edu.et)"
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                error={errors.email}
                placeholder="name@aau.edu.et"
              />
            </div>

            <Field
              id="add-user-phone"
              label="Phone (optional)"
              type="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="+251 9XX XXX XXX"
            />

            {form.roleGroup === 'STUDENT' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  id="add-user-student-id"
                  label="Student ID"
                  required
                  value={form.studentNumber}
                  onChange={(e) => setForm({ ...form, studentNumber: e.target.value })}
                  error={errors.studentNumber}
                  placeholder="e.g. UGR/9001/16"
                />

                {/* 1. College / Institute / Independent School */}
                <Select
                  id="add-user-college"
                  label="College / Institute / School"
                  required
                  value={form.collegeId}
                  onChange={(e) => handleCollegeChange(e.target.value)}
                  error={errors.collegeId}
                  options={[
                    { value: '', label: 'Select academic unit…' },
                    ...(lookups?.colleges || []).map((c) => ({
                      value: String(c.collegeId),
                      label: formatUnitLabel(c),
                    })),
                  ]}
                />

                {/* 2. Dependent Constituent School */}
                <Select
                  id="add-user-school"
                  label="Constituent school"
                  value={form.schoolUnitId}
                  disabled={!form.collegeId || collegeSchools.length === 0}
                  onChange={(e) => handleSchoolChange(e.target.value)}
                  options={[
                    {
                      value: '',
                      label: !form.collegeId
                        ? 'Select college first…'
                        : collegeSchools.length === 0
                          ? 'No constituent schools'
                          : `All schools (${collegeSchools.length})`,
                    },
                    ...collegeSchools.map((s) => ({
                      value: String(s.schoolUnitId),
                      label: s.name,
                    })),
                  ]}
                />

                {/* 3. Dependent Department / Center */}
                <Select
                  id="add-user-dept"
                  label="Department / Center"
                  value={form.departmentId}
                  disabled={!form.collegeId || filteredDepartments.length === 0}
                  onChange={(e) => handleDepartmentChange(e.target.value)}
                  options={[
                    {
                      value: '',
                      label: !form.collegeId
                        ? 'Select college first…'
                        : filteredDepartments.length === 0
                          ? 'Direct under college/school'
                          : `All departments (${filteredDepartments.length})`,
                    },
                    ...filteredDepartments.map((d) => ({
                      value: String(d.departmentId),
                      label: d.name,
                    })),
                  ]}
                />

                {/* 4. Study Level (dynamic from DB) */}
                <Select
                  id="add-user-level"
                  label="Study level"
                  value={form.level}
                  onChange={(e) => handleLevelChange(e.target.value)}
                  options={[
                    { value: '', label: 'All study levels' },
                    ...(classifications.studyLevels || [
                      { code: 'UNDERGRADUATE', label: 'Undergraduate' },
                      { code: 'GRADUATE', label: 'Graduate' },
                    ]).map((l) => ({ value: l.code, label: l.label })),
                  ]}
                />

                {/* 5. Qualification Type (filtered by Study Level) */}
                <Select
                  id="add-user-qualification"
                  label="Qualification type"
                  value={form.qualificationCode}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      qualificationCode: e.target.value,
                      programId: '',
                    }))
                  }
                  options={[
                    { value: '', label: 'All qualifications' },
                    ...filteredQualifications.map((q) => ({ value: q.code, label: q.label })),
                  ]}
                />

                {/* 6. Dependent Academic Program */}
                <div className="space-y-2 sm:col-span-2">
                  <Select
                    id="add-user-program"
                    label={`Academic program${form.collegeId ? ` (${filteredPrograms.length} available)` : ''}`}
                    required
                    value={form.programId}
                    disabled={!form.collegeId || filteredPrograms.length === 0}
                    onChange={(e) => handleProgramChange(e.target.value)}
                    error={errors.programId}
                    options={[
                      {
                        value: '',
                        label: !form.collegeId
                          ? 'Select college first…'
                          : filteredPrograms.length === 0
                            ? collegePrograms.length === 0
                              ? 'No active programs in this college'
                              : 'No matching programs for current filters'
                            : 'Select academic program…',
                      },
                      ...filteredPrograms.map((p) => ({
                        value: String(p.programId),
                        label: `${p.name}${p.programCode ? ` [${p.programCode}]` : ''} (${p.level === 'GRADUATE' ? 'Graduate' : 'UG'}${p.offerings?.length > 1 ? ` · ${p.offerings.length} modes` : ''})`,
                      })),
                    ]}
                  />
                  {form.collegeId && filteredPrograms.length === 0 && (
                    <InfoBanner tone={collegePrograms.length === 0 ? 'warning' : 'info'}>
                      {collegePrograms.length === 0 ? (
                        <span>
                          This college has no active academic programs yet.{' '}
                          <Link
                            to="/admin/academic-structure"
                            onClick={resetAndClose}
                            className="font-semibold underline"
                          >
                            Create one in Academic structure
                          </Link>
                          .
                        </span>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            {collegePrograms.length} active program(s) exist in this college, hidden by optional filters.
                          </span>
                          {hasOptionalProgramFilters && (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                setForm((prev) => ({
                                  ...prev,
                                  schoolUnitId: '',
                                  departmentId: '',
                                  level: '',
                                  qualificationCode: '',
                                  programId: '',
                                }))
                              }
                            >
                              Clear optional filters
                            </Button>
                          )}
                        </div>
                      )}
                    </InfoBanner>
                  )}
                </div>

                {/* 7. Program-constrained Delivery Modality */}
                <Select
                  id="add-user-modality"
                  label="Delivery modality"
                  value={form.deliveryModalityCode}
                  disabled={!form.programId && availableModalities.length === 0}
                  onChange={(e) => handleModalityChange(e.target.value)}
                  options={[
                    { value: '', label: 'Select delivery mode…' },
                    ...availableModalities.map((m) => ({ value: m.code, label: m.label })),
                  ]}
                />

                {/* 8. Program-constrained Study Schedule */}
                <Select
                  id="add-user-schedule"
                  label="Study schedule"
                  value={form.scheduleCode}
                  onChange={(e) => setForm({ ...form, scheduleCode: e.target.value })}
                  options={[
                    { value: '', label: 'Select schedule…' },
                    ...availableSchedules.map((s) => ({ value: s.code, label: s.label })),
                  ]}
                />

                {/* 9. Academic Term / Intake Category */}
                <Select
                  id="add-user-term"
                  label="Academic term / intake"
                  value={form.termCategoryCode}
                  onChange={(e) => setForm({ ...form, termCategoryCode: e.target.value })}
                  options={[
                    { value: '', label: 'Select term / intake…' },
                    ...availableTermCategories.map((t) => ({ value: t.code, label: t.label })),
                  ]}
                />

                {/* 10. Student Population Category */}
                <Select
                  id="add-user-population"
                  label="Student population"
                  value={form.studentPopulationCode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      studentPopulationCode: e.target.value,
                      sponsorshipStatus:
                        e.target.value === 'INTERNATIONAL' ? 'FOREIGN' : form.sponsorshipStatus,
                    })
                  }
                  options={(
                    classifications.studentPopulations || [
                      { code: 'LOCAL_DOMESTIC', label: 'Local / Domestic Student' },
                      { code: 'INTERNATIONAL', label: 'International Student' },
                    ]
                  ).map((p) => ({ value: p.code, label: p.label }))}
                />

                {/* 11. Admission Pathway */}
                <Select
                  id="add-user-admission"
                  label="Admission pathway"
                  value={form.admissionPathwayCode}
                  onChange={(e) => setForm({ ...form, admissionPathwayCode: e.target.value })}
                  options={(
                    classifications.admissionPathways || [
                      { code: 'STANDARD', label: 'Standard Admission' },
                    ]
                  ).map((a) => ({ value: a.code, label: a.label }))}
                />

                {/* 12. Program Arrangement */}
                <Select
                  id="add-user-arrangement"
                  label="Program arrangement"
                  value={form.programArrangementCode}
                  onChange={(e) => setForm({ ...form, programArrangementCode: e.target.value })}
                  options={(
                    classifications.programArrangements || [
                      { code: 'SINGLE_MAJOR', label: 'Single Major / Single Degree' },
                    ]
                  ).map((a) => ({ value: a.code, label: a.label }))}
                />

                {/* 13. Academic Status (dynamic from DB) */}
                <Select
                  id="add-user-academic-status"
                  label="Academic status"
                  value={form.academicStatus}
                  onChange={(e) => setForm({ ...form, academicStatus: e.target.value })}
                  options={(
                    classifications.academicStatuses || [
                      { code: 'ACTIVE', label: 'Active' },
                      { code: 'GRADUATED', label: 'Graduated' },
                      { code: 'WITHDRAWN', label: 'Withdrawn' },
                    ]
                  ).map((s) => ({ value: s.code, label: s.label }))}
                />

                <Select
                  id="add-user-sponsorship"
                  label="Sponsorship"
                  value={form.sponsorshipStatus}
                  onChange={(e) => setForm({ ...form, sponsorshipStatus: e.target.value })}
                  options={[
                    { value: 'GOVERNMENT_SPONSORED', label: 'Government-sponsored' },
                    { value: 'SELF_SPONSORED', label: 'Self-sponsored' },
                    { value: 'FOREIGN', label: 'Foreign / International' },
                  ]}
                />

                <Field
                  id="add-user-year"
                  label="Year of study"
                  type="number"
                  min="1"
                  max="8"
                  value={form.yearClass}
                  onChange={(e) => setForm({ ...form, yearClass: e.target.value })}
                />
              </div>
            )}

            {form.roleGroup === 'OFFICER' && (
              <div className="space-y-2">
                <Select
                  id="add-user-office"
                  label="Clearing office"
                  required
                  value={form.officeId}
                  disabled={(lookups?.offices || []).length === 0}
                  onChange={(e) => setForm({ ...form, officeId: e.target.value })}
                  error={errors.officeId}
                  options={[
                    {
                      value: '',
                      label:
                        (lookups?.offices || []).length === 0
                          ? 'No active offices available'
                          : 'Select active office…',
                    },
                    ...(lookups?.offices || []).map((o) => ({
                      value: String(o.officeId),
                      label: o.collegeCode ? `${o.collegeCode} · ${o.title}` : `${o.title} (Cross-college)`,
                    })),
                  ]}
                />
                {(lookups?.offices || []).length === 0 && (
                  <InfoBanner tone="warning">
                    No active clearing offices exist yet.{' '}
                    <Link to="/offices" onClick={resetAndClose} className="font-semibold underline">
                      Create an office in Offices
                    </Link>
                    .
                  </InfoBanner>
                )}
              </div>
            )}

            {form.roleGroup === 'COLLEGE_ADMIN' && (
              <Select
                id="add-user-ca-college"
                label="College / Unit to administer"
                required
                value={form.collegeId}
                onChange={(e) => setForm({ ...form, collegeId: e.target.value })}
                error={errors.collegeId}
                options={[
                  { value: '', label: 'Select college or unit…' },
                  ...(lookups?.colleges || []).map((c) => ({
                    value: String(c.collegeId),
                    label: `${formatUnitLabel(c)} (${c.campus})`,
                  })),
                ]}
              />
            )}

            <div className="rounded-xl border border-border bg-surface-subtle px-3.5 py-2">
              <Toggle
                id="add-user-send-invite"
                label="Send AAU Google sign-in invite email (off by default — enable only for verified real @aau.edu.et mailboxes)"
                checked={form.sendInvite}
                onChange={(v) => setForm({ ...form, sendInvite: v })}
              />
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3">
            <p className="text-xs text-ink-muted">
              Confirm details before creating this account. Sign-in uses AAU Google OAuth.
            </p>
            <dl className="grid gap-2.5 text-sm sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">Role</dt>
                <dd className="font-semibold text-ink">{form.roleGroup}</dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">Full name</dt>
                <dd className="font-semibold text-ink">{form.fullName}</dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">AAU Email</dt>
                <dd className="truncate font-semibold text-ink">{form.email}</dd>
              </div>
              <div className="rounded-xl border border-border bg-surface-subtle p-3">
                <dt className="text-xs text-ink-subtle">Access delivery</dt>
                <dd className="font-semibold text-ink">
                  {form.sendInvite ? 'Pending invite (email sent)' : 'Active immediately'}
                </dd>
              </div>
              {form.roleGroup === 'STUDENT' && (
                <>
                  <div className="rounded-xl border border-border bg-surface-subtle p-3">
                    <dt className="text-xs text-ink-subtle">Student ID</dt>
                    <dd className="font-mono font-semibold text-ink">{form.studentNumber}</dd>
                  </div>
                  <div className="rounded-xl border border-border bg-surface-subtle p-3">
                    <dt className="text-xs text-ink-subtle">Unit &amp; School</dt>
                    <dd className="font-semibold text-ink">
                      {selectedCollege?.code}
                      {selectedSchool ? ` · ${selectedSchool.name}` : ''}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-border bg-surface-subtle p-3 sm:col-span-2">
                    <dt className="text-xs text-ink-subtle">Program &amp; Delivery</dt>
                    <dd className="font-semibold text-ink">
                      {selectedProgram?.name} ({form.level || selectedProgram?.level} · {selectedModalityLabel})
                    </dd>
                  </div>
                </>
              )}
              {form.roleGroup === 'OFFICER' && selectedOffice && (
                <div className="rounded-xl border border-border bg-surface-subtle p-3 sm:col-span-2">
                  <dt className="text-xs text-ink-subtle">Office</dt>
                  <dd className="font-semibold text-ink">
                    {selectedOffice.title} ({selectedOffice.campus})
                  </dd>
                </div>
              )}
              {form.roleGroup === 'COLLEGE_ADMIN' && selectedCollege && (
                <div className="rounded-xl border border-border bg-surface-subtle p-3 sm:col-span-2">
                  <dt className="text-xs text-ink-subtle">Academic Unit</dt>
                  <dd className="font-semibold text-ink">
                    {selectedCollege.name} ({selectedCollege.campus})
                  </dd>
                </div>
              )}
            </dl>
          </div>
        )}
      </div>
    </Dialog>
  );
}
