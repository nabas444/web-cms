import { evaluateStageCondition } from './conditions.js';
import { TASK_STATUS } from '../config/constants.js';
import { toRouteDotState } from './displayState.js';

/**
 * Pure route resolver (DC-12, DC-13, BR-024, BR-034 to BR-036):
 * 1. Check active `cross_college_scope` matching (formTypeId, officeTypeId, ALL_COLLEGES or student college campus).
 * 2. Otherwise match active office in student's own college (and student's department if department-scoped).
 */
export function resolveStageOffice({
  stage,
  formTypeId,
  formTypeCode = null,
  student,
  offices,
  crossCollegeScopes,
}) {
  const campus = student.college?.campus || '';

  const ccsMatch = crossCollegeScopes.find(
    (ccs) =>
      ccs.status === 'ACTIVE' &&
      Number(ccs.form_type_id) === Number(formTypeId) &&
      Number(ccs.office_type_id) === Number(stage.office_type_id) &&
      (ccs.applies_to === 'ALL_COLLEGES' ||
        (ccs.applies_to === 'CAMPUS' && ccs.campus === campus))
  );

  if (ccsMatch) {
    const crossOffice = offices.find(
      (o) => Number(o.office_id) === Number(ccsMatch.office_id) && o.status === 'ACTIVE'
    );
    if (crossOffice) {
      return {
        office: crossOffice,
        isCrossCollege: ccsMatch.applies_to === 'ALL_COLLEGES',
      };
    }
  }

  // Lost ID Library stage always routes to the cross-college / university-wide Library
  // (e.g., Kennedy Library / Library Chief of Circulation), never to a college-only library.
  if (formTypeCode === 'LOST_ID' && stage.office_type_code === 'LIBRARY') {
    const crossLibrary = offices.find(
      (o) =>
        o.status === 'ACTIVE' &&
        o.scope_type === 'CROSS_COLLEGE' &&
        Number(o.office_type_id) === Number(stage.office_type_id)
    );
    if (crossLibrary) {
      return { office: crossLibrary, isCrossCollege: true };
    }
    return { office: null, isCrossCollege: false };
  }

  const collegeId = Number(student.college?.collegeId ?? student.collegeId);
  const deptId = student.departmentId ? Number(student.departmentId) : null;

  if (stage.is_department_scoped && deptId) {
    const deptOffice = offices.find(
      (o) =>
        o.status === 'ACTIVE' &&
        Number(o.college_id) === collegeId &&
        Number(o.office_type_id) === Number(stage.office_type_id) &&
        Number(o.department_id) === deptId
    );
    if (deptOffice) {
      return { office: deptOffice, isCrossCollege: false };
    }
  }

  const localOffice = offices.find(
    (o) =>
      o.status === 'ACTIVE' &&
      Number(o.college_id) === collegeId &&
      Number(o.office_type_id) === Number(stage.office_type_id) &&
      o.department_id === null
  );
  if (localOffice) {
    return { office: localOffice, isCrossCollege: false };
  }

  // Fallback: match an active university-wide (CROSS_COLLEGE) office of the same office type
  const globalOffice = offices.find(
    (o) =>
      o.status === 'ACTIVE' &&
      o.scope_type === 'CROSS_COLLEGE' &&
      Number(o.office_type_id) === Number(stage.office_type_id)
  );
  if (globalOffice) {
    return { office: globalOffice, isCrossCollege: true };
  }

  return { office: null, isCrossCollege: false };
}

export function resolveWorkflowRoute({
  stages,
  formTypeId,
  formTypeCode = null,
  student,
  offices,
  crossCollegeScopes,
}) {
  const ordered = [...stages].sort((a, b) => Number(a.sequence_no) - Number(b.sequence_no));

  return ordered.map((stage) => {
    const { applies, conditionLabel, skipReason } = evaluateStageCondition(stage, student);
    const { office, isCrossCollege } = applies
      ? resolveStageOffice({ stage, formTypeId, formTypeCode, student, offices, crossCollegeScopes })
      : { office: null, isCrossCollege: false };

    const initialTaskStatus = applies ? TASK_STATUS.WAITING : TASK_STATUS.SKIPPED;

    return {
      stageId: Number(stage.stage_id),
      sequenceNo: Number(stage.sequence_no),
      officeTypeId: Number(stage.office_type_id),
      officeTypeCode: stage.office_type_code,
      officeId: office ? Number(office.office_id) : null,
      officeTitle: stage.title_en || office?.title_en || stage.default_office_title,
      roleTitle: stage.role_title || stage.default_role_title,
      applies,
      conditionLabel,
      skipReason,
      initialTaskStatus,
      state: toRouteDotState(initialTaskStatus),
      taskId: null,
      decidedAt: null,
      isCrossCollege,
    };
  });
}
