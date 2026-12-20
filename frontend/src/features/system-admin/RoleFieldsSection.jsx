import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Button, Field, InfoBanner, Select } from '../../design-system/components/index.js';

export const INITIAL_ROLE_FIELDS = {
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
  officeScope: 'ALL',
  officeCollegeId: '',
  officeTypeId: '',
  officeDepartmentId: '',
  officeId: '',
};

export function formatUnitLabel(c) {
  const tag =
    c.unitType === 'INSTITUTE'
      ? ' · Institute'
      : c.unitType === 'SCHOOL'
        ? ' · Independent School'
        : '';
  return `${c.code} — ${c.name}${tag}`;
}

export function validateRoleFields(form) {
  const next = {};
  if (form.roleGroup === 'STUDENT') {
    if (!String(form.studentNumber || '').trim()) next.studentNumber = 'Student ID is required.';
    if (!form.collegeId) next.collegeId = 'College or unit is required.';
    if (!form.programId) next.programId = 'Academic program is required.';
  } else if (form.roleGroup === 'OFFICER') {
    if (!form.officeId) next.officeId = 'Clearing office is required.';
  } else if (form.roleGroup === 'COLLEGE_ADMIN') {
    if (!form.collegeId) next.collegeId = 'College is required.';
  }
  return next;
}

export function buildRolePayload(form, selectedProgram = null) {
  if (form.roleGroup === 'STUDENT') {
    return {
      studentNumber: String(form.studentNumber || '').trim(),
      collegeId: Number(form.collegeId),
      schoolUnitId: form.schoolUnitId ? Number(form.schoolUnitId) : null,
      departmentId: form.departmentId ? Number(form.departmentId) : null,
      programId: Number(form.programId),
      level: form.level || selectedProgram?.level || 'UNDERGRADUATE',
      qualificationCode: form.qualificationCode || selectedProgram?.qualificationCode || null,
      modality: form.modality || 'REGULAR',
      deliveryModalityCode: form.deliveryModalityCode || null,
      scheduleCode: form.scheduleCode || null,
      termCategoryCode: form.termCategoryCode || null,
      studentPopulationCode: form.studentPopulationCode || null,
      admissionPathwayCode: form.admissionPathwayCode || null,
      programArrangementCode: form.programArrangementCode || null,
      academicStatus: form.academicStatus || 'ACTIVE',
      yearClass: form.yearClass ? Number(form.yearClass) : null,
      sponsorshipStatus: form.sponsorshipStatus,
    };
  }
  if (form.roleGroup === 'OFFICER') {
    return { officeId: Number(form.officeId) };
  }
  if (form.roleGroup === 'COLLEGE_ADMIN') {
    return { collegeId: Number(form.collegeId) };
  }
  return {};
}

/**
 * Shared role-specific form fields for Student, Officer, College Admin, and System Admin.
 * Reused by both AddUserDialog and ChangeRoleDialog so validation and dependent dropdowns match.
 */
export function RoleFieldsSection({
  idPrefix = 'add-user',
  form,
  setForm,
  errors = {},
  lookups,
  onNavigateAway,
}) {
  const classifications = lookups?.classifications || {};

  const collegeSchools = useMemo(
    () => (lookups?.schools || []).filter((s) => String(s.collegeId) === String(form.collegeId)),
    [lookups?.schools, form.collegeId]
  );

  const filteredDepartments = useMemo(() => {
    const byCollege = (lookups?.departments || []).filter(
      (d) => String(d.collegeId) === String(form.collegeId)
    );
    if (!form.schoolUnitId) return byCollege;
    return byCollege.filter((d) => String(d.schoolUnitId) === String(form.schoolUnitId));
  }, [lookups?.departments, form.collegeId, form.schoolUnitId]);

  const filteredQualifications = useMemo(() => {
    const all = classifications.qualificationTypes || [];
    if (!form.level) return all;
    return all.filter((q) => !q.studyLevelCode || q.studyLevelCode === form.level);
  }, [classifications.qualificationTypes, form.level]);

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

  // Officer office cascading filters (mirrors Create Office hierarchy)
  const allOffices = useMemo(() => lookups?.offices || [], [lookups?.offices]);

  const officeTypeOptions = useMemo(() => {
    if (Array.isArray(lookups?.officeTypes) && lookups.officeTypes.length > 0) {
      return lookups.officeTypes;
    }
    const seen = new Map();
    for (const o of allOffices) {
      const key = o.officeTypeId ? String(o.officeTypeId) : o.officeTypeCode;
      if (key && !seen.has(key)) {
        seen.set(key, {
          officeTypeId: o.officeTypeId || o.officeTypeCode,
          typeCode: o.officeTypeCode,
          defaultTitle: o.officeTypeTitle || o.defaultRoleTitle || o.officeTypeCode,
        });
      }
    }
    return [...seen.values()];
  }, [lookups?.officeTypes, allOffices]);

  const officerDepartments = useMemo(() => {
    if (!form.officeCollegeId) return [];
    return (lookups?.departments || []).filter(
      (d) => String(d.collegeId) === String(form.officeCollegeId)
    );
  }, [lookups?.departments, form.officeCollegeId]);

  const filteredOffices = useMemo(() => {
    return allOffices.filter((o) => {
      const scope = form.officeScope || 'ALL';
      if (scope === 'COLLEGE' && o.scopeType !== 'COLLEGE') return false;
      if (scope === 'CROSS_COLLEGE' && o.scopeType !== 'CROSS_COLLEGE') return false;
      if (scope !== 'CROSS_COLLEGE' && form.officeCollegeId) {
        if (String(o.collegeId) !== String(form.officeCollegeId)) return false;
      }
      if (form.officeTypeId) {
        const matchId = o.officeTypeId && String(o.officeTypeId) === String(form.officeTypeId);
        const matchCode = o.officeTypeCode && String(o.officeTypeCode) === String(form.officeTypeId);
        if (!matchId && !matchCode) return false;
      }
      if (scope !== 'CROSS_COLLEGE' && form.officeDepartmentId) {
        if (form.officeDepartmentId === '__COLLEGE_WIDE__') {
          if (o.departmentId) return false;
        } else if (String(o.departmentId) !== String(form.officeDepartmentId)) {
          return false;
        }
      }
      return true;
    });
  }, [
    allOffices,
    form.officeScope,
    form.officeCollegeId,
    form.officeTypeId,
    form.officeDepartmentId,
  ]);

  const selectedOffice = useMemo(
    () => allOffices.find((o) => String(o.officeId) === String(form.officeId)) || null,
    [allOffices, form.officeId]
  );

  const hasOfficeFilters = Boolean(
    (form.officeScope && form.officeScope !== 'ALL') ||
      form.officeCollegeId ||
      form.officeTypeId ||
      form.officeDepartmentId
  );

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

  if (form.roleGroup === 'STUDENT') {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          id={`${idPrefix}-student-id`}
          label="Student ID"
          required
          value={form.studentNumber}
          onChange={(e) => setForm((prev) => ({ ...prev, studentNumber: e.target.value }))}
          error={errors.studentNumber}
          placeholder="e.g. UGR/9001/16"
        />

        <Select
          id={`${idPrefix}-college`}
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

        <Select
          id={`${idPrefix}-school`}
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

        <Select
          id={`${idPrefix}-dept`}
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

        <Select
          id={`${idPrefix}-level`}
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

        <Select
          id={`${idPrefix}-qualification`}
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

        <div className="space-y-2 sm:col-span-2">
          <Select
            id={`${idPrefix}-program`}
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
                    onClick={onNavigateAway}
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

        <Select
          id={`${idPrefix}-modality`}
          label="Delivery modality"
          value={form.deliveryModalityCode}
          disabled={!form.programId && availableModalities.length === 0}
          onChange={(e) => handleModalityChange(e.target.value)}
          options={[
            { value: '', label: 'Select delivery mode…' },
            ...availableModalities.map((m) => ({ value: m.code, label: m.label })),
          ]}
        />

        <Select
          id={`${idPrefix}-schedule`}
          label="Study schedule"
          value={form.scheduleCode}
          onChange={(e) => setForm((prev) => ({ ...prev, scheduleCode: e.target.value }))}
          options={[
            { value: '', label: 'Select schedule…' },
            ...availableSchedules.map((s) => ({ value: s.code, label: s.label })),
          ]}
        />

        <Select
          id={`${idPrefix}-term`}
          label="Academic term / intake"
          value={form.termCategoryCode}
          onChange={(e) => setForm((prev) => ({ ...prev, termCategoryCode: e.target.value }))}
          options={[
            { value: '', label: 'Select term / intake…' },
            ...availableTermCategories.map((t) => ({ value: t.code, label: t.label })),
          ]}
        />

        <Select
          id={`${idPrefix}-population`}
          label="Student population"
          value={form.studentPopulationCode}
          onChange={(e) =>
            setForm((prev) => ({
              ...prev,
              studentPopulationCode: e.target.value,
              sponsorshipStatus:
                e.target.value === 'INTERNATIONAL' ? 'FOREIGN' : prev.sponsorshipStatus,
            }))
          }
          options={(
            classifications.studentPopulations || [
              { code: 'LOCAL_DOMESTIC', label: 'Local / Domestic Student' },
              { code: 'INTERNATIONAL', label: 'International Student' },
            ]
          ).map((p) => ({ value: p.code, label: p.label }))}
        />

        <Select
          id={`${idPrefix}-admission`}
          label="Admission pathway"
          value={form.admissionPathwayCode}
          onChange={(e) => setForm((prev) => ({ ...prev, admissionPathwayCode: e.target.value }))}
          options={(
            classifications.admissionPathways || [{ code: 'STANDARD', label: 'Standard Admission' }]
          ).map((a) => ({ value: a.code, label: a.label }))}
        />

        <Select
          id={`${idPrefix}-arrangement`}
          label="Program arrangement"
          value={form.programArrangementCode}
          onChange={(e) => setForm((prev) => ({ ...prev, programArrangementCode: e.target.value }))}
          options={(
            classifications.programArrangements || [
              { code: 'SINGLE_MAJOR', label: 'Single Major / Single Degree' },
            ]
          ).map((a) => ({ value: a.code, label: a.label }))}
        />

        <Select
          id={`${idPrefix}-academic-status`}
          label="Academic status"
          value={form.academicStatus}
          onChange={(e) => setForm((prev) => ({ ...prev, academicStatus: e.target.value }))}
          options={(
            classifications.academicStatuses || [
              { code: 'ACTIVE', label: 'Active' },
              { code: 'GRADUATED', label: 'Graduated' },
              { code: 'WITHDRAWN', label: 'Withdrawn' },
            ]
          ).map((s) => ({ value: s.code, label: s.label }))}
        />

        <Select
          id={`${idPrefix}-sponsorship`}
          label="Sponsorship"
          value={form.sponsorshipStatus}
          onChange={(e) => setForm((prev) => ({ ...prev, sponsorshipStatus: e.target.value }))}
          options={[
            { value: 'GOVERNMENT_SPONSORED', label: 'Government-sponsored' },
            { value: 'SELF_SPONSORED', label: 'Self-sponsored' },
            { value: 'FOREIGN', label: 'Foreign / International' },
          ]}
        />

        <Field
          id={`${idPrefix}-year`}
          label="Year of study"
          type="number"
          min="1"
          max="8"
          value={form.yearClass}
          onChange={(e) => setForm((prev) => ({ ...prev, yearClass: e.target.value }))}
        />
      </div>
    );
  }

  if (form.roleGroup === 'OFFICER') {
    const scope = form.officeScope || 'ALL';
    return (
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            id={`${idPrefix}-office-scope`}
            label="Office scope"
            value={scope}
            onChange={(e) => {
              const nextScope = e.target.value;
              setForm((prev) => ({
                ...prev,
                officeScope: nextScope,
                officeCollegeId: nextScope === 'CROSS_COLLEGE' ? '' : prev.officeCollegeId,
                officeDepartmentId: nextScope === 'CROSS_COLLEGE' ? '' : prev.officeDepartmentId,
                officeId: '',
              }));
            }}
            options={[
              { value: 'ALL', label: 'All scopes' },
              { value: 'COLLEGE', label: 'College office' },
              { value: 'CROSS_COLLEGE', label: 'University-wide (Cross-college)' },
            ]}
          />
          <Select
            id={`${idPrefix}-office-type`}
            label="Office type"
            value={form.officeTypeId || ''}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                officeTypeId: e.target.value,
                officeId: '',
              }))
            }
            options={[
              { value: '', label: 'All office types' },
              ...officeTypeOptions.map((ot) => ({
                value: String(ot.officeTypeId),
                label: ot.defaultTitle,
              })),
            ]}
          />
        </div>

        {scope !== 'CROSS_COLLEGE' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              id={`${idPrefix}-office-college`}
              label="College / Institute / School"
              value={form.officeCollegeId || ''}
              onChange={(e) => {
                const nextCid = e.target.value;
                setForm((prev) => ({
                  ...prev,
                  officeScope: nextCid ? 'COLLEGE' : prev.officeScope,
                  officeCollegeId: nextCid,
                  officeDepartmentId: '',
                  officeId: '',
                }));
              }}
              options={[
                { value: '', label: 'All colleges & units' },
                ...(lookups?.colleges || []).map((c) => ({
                  value: String(c.collegeId),
                  label: formatUnitLabel(c),
                })),
              ]}
            />
            <Select
              id={`${idPrefix}-office-department`}
              label="Department / Center"
              value={form.officeDepartmentId || ''}
              disabled={!form.officeCollegeId}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  officeDepartmentId: e.target.value,
                  officeId: '',
                }))
              }
              options={[
                {
                  value: '',
                  label: form.officeCollegeId
                    ? 'All offices in college'
                    : 'Select a college first…',
                },
                ...(form.officeCollegeId
                  ? [{ value: '__COLLEGE_WIDE__', label: 'College-wide offices only' }]
                  : []),
                ...officerDepartments.map((d) => ({
                  value: String(d.departmentId),
                  label: d.name,
                })),
              ]}
            />
          </div>
        )}

        <Select
          id={`${idPrefix}-office`}
          label={`Clearing office (${filteredOffices.length} available)`}
          required
          value={form.officeId}
          disabled={filteredOffices.length === 0}
          onChange={(e) => {
            const nextOfficeId = e.target.value;
            const picked = allOffices.find((o) => String(o.officeId) === String(nextOfficeId));
            setForm((prev) => ({
              ...prev,
              officeId: nextOfficeId,
              ...(picked
                ? {
                    officeScope: picked.scopeType || prev.officeScope,
                    officeCollegeId: picked.collegeId ? String(picked.collegeId) : '',
                    officeTypeId: picked.officeTypeId ? String(picked.officeTypeId) : prev.officeTypeId,
                    officeDepartmentId: picked.departmentId
                      ? String(picked.departmentId)
                      : picked.scopeType === 'COLLEGE'
                        ? '__COLLEGE_WIDE__'
                        : '',
                  }
                : {}),
            }));
          }}
          error={errors.officeId}
          options={[
            {
              value: '',
              label:
                allOffices.length === 0
                  ? 'No active offices available'
                  : filteredOffices.length === 0
                    ? 'No offices match the selected filters'
                    : 'Select active office…',
            },
            ...filteredOffices.map((o) => {
              const scopeTag = o.collegeCode
                ? o.departmentName
                  ? `${o.collegeCode} · ${o.departmentName}`
                  : o.collegeCode
                : 'University-wide';
              return {
                value: String(o.officeId),
                label: `${scopeTag} — ${o.title}`,
              };
            }),
          ]}
        />

        {selectedOffice && (
          <div className="rounded-xl border border-border bg-surface-subtle px-3.5 py-2.5 text-xs text-ink-muted">
            Assigned role:{' '}
            <strong className="font-semibold text-ink">
              {selectedOffice.defaultRoleTitle || selectedOffice.officeTypeTitle}
            </strong>
            {selectedOffice.collegeCode ? ` · ${selectedOffice.collegeCode}` : ' · University-wide'}
            {selectedOffice.departmentName ? ` · ${selectedOffice.departmentName}` : ''}
          </div>
        )}

        {allOffices.length === 0 ? (
          <InfoBanner tone="warning">
            No active clearing offices exist yet.{' '}
            <Link to="/offices" onClick={onNavigateAway} className="font-semibold underline">
              Create an office in Offices
            </Link>
            .
          </InfoBanner>
        ) : filteredOffices.length === 0 && hasOfficeFilters ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-subtle px-3.5 py-2.5 text-xs text-ink-muted">
            <span>
              No active offices match these filters.{' '}
              <Link to="/offices" onClick={onNavigateAway} className="font-semibold text-brand-text underline">
                Create one in Offices
              </Link>
              .
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  officeScope: 'ALL',
                  officeCollegeId: '',
                  officeTypeId: '',
                  officeDepartmentId: '',
                  officeId: '',
                }))
              }
            >
              Reset filters
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  if (form.roleGroup === 'COLLEGE_ADMIN') {
    return (
      <Select
        id={`${idPrefix}-ca-college`}
        label="College / Unit to administer"
        required
        value={form.collegeId}
        onChange={(e) => setForm((prev) => ({ ...prev, collegeId: e.target.value }))}
        error={errors.collegeId}
        options={[
          { value: '', label: 'Select college or unit…' },
          ...(lookups?.colleges || []).map((c) => ({
            value: String(c.collegeId),
            label: `${formatUnitLabel(c)} (${c.campus})`,
          })),
        ]}
      />
    );
  }

  return (
    <InfoBanner tone="info">
      Global System Administrator access across all colleges, academic units, offices, and user accounts.
    </InfoBanner>
  );
}
