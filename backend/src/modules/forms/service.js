import { FORM_TYPE_CODE, MODALITY, STUDY_LEVEL } from '../../config/constants.js';
import { getStudent } from '../../services/studentRecord.js';
import { resolveWorkflowRoute } from '../../engine/routeResolver.js';
import { Errors } from '../../utils/errors.js';
import {
  findActiveFormTypes,
  findFormTypeByCode,
  findActiveWorkflowStages,
  findFormFields,
  findDocumentRequirements,
  findPaymentTypes,
  findOpenStudentRequests,
  findActiveOfficesAndScopes,
} from './repo.js';

export function formatFormNoLabel(officialFormNo, formNoStatus) {
  if (formNoStatus === 'CONFIRMED' && officialFormNo) return officialFormNo;
  if (formNoStatus === 'TO_CONFIRM' && officialFormNo) return `${officialFormNo} (to confirm)`;
  return 'No printed form number';
}

export function formatDeadlineText(returnLimitDays) {
  if (!returnLimitDays) return null;
  const weeks = Math.round(Number(returnLimitDays) / 7);
  if (Number(returnLimitDays) === 14) {
    return 'Return within 2 weeks after your last class attendance.';
  }
  return `Return within ${weeks > 0 ? `${weeks} weeks` : `${returnLimitDays} days`}.`;
}

export function suggestFormForContext({ level, modality }) {
  if (modality === MODALITY.EVENING) {
    return {
      typeCode: FORM_TYPE_CODE.EVENING,
      reason: 'Evening modality',
    };
  }
  if (level === STUDY_LEVEL.GRADUATE) {
    return {
      typeCode: FORM_TYPE_CODE.GRADUATE,
      reason: 'Graduate level',
    };
  }
  return {
    typeCode: FORM_TYPE_CODE.UNDERGRADUATE,
    reason: 'Undergraduate level · Regular modality',
  };
}

export async function listFormsForStudent(studentId) {
  const student = await getStudent(studentId);
  if (!student) throw Errors.notFound('Student record not found.');

  const [formTypes, openReqs, { offices, crossCollegeScopes }] = await Promise.all([
    findActiveFormTypes(),
    findOpenStudentRequests(studentId),
    findActiveOfficesAndScopes(),
  ]);

  const openByForm = new Map(openReqs.map((r) => [Number(r.form_type_id), Number(r.request_id)]));
  const suggestion = suggestFormForContext({ level: student.level, modality: student.modality });

  const summaries = [];
  for (const ft of formTypes) {
    const stages = await findActiveWorkflowStages(ft.form_type_id);
    const route = resolveWorkflowRoute({
      stages,
      formTypeId: ft.form_type_id,
      formTypeCode: ft.type_code,
      student,
      offices,
      crossCollegeScopes,
    });
    summaries.push({
      typeCode: ft.type_code,
      refCode: ft.ref_code,
      name: ft.name_en,
      officialFormNo: ft.official_form_no ?? null,
      formNoStatus: ft.form_no_status,
      formNoLabel: formatFormNoLabel(ft.official_form_no, ft.form_no_status),
      officeCount: route.filter((s) => s.applies).length,
      purpose: ft.purpose_en ?? null,
      deadlineText: formatDeadlineText(ft.return_limit_days),
      recordNote: ft.record_note_en ?? null,
      suggested: ft.type_code === suggestion.typeCode,
      openRequestId: openByForm.get(Number(ft.form_type_id)) ?? null,
    });
  }

  return summaries;
}

export async function getFormDefinitionForStudent(studentId, typeCode) {
  const student = await getStudent(studentId);
  if (!student) throw Errors.notFound('Student record not found.');

  const ft = await findFormTypeByCode(typeCode);
  if (!ft) throw Errors.notFound('Form type not found.');

  const [stages, fields, docs, payments, openReqs, { offices, crossCollegeScopes }] =
    await Promise.all([
      findActiveWorkflowStages(ft.form_type_id),
      findFormFields(ft.form_type_id),
      findDocumentRequirements(ft.form_type_id),
      findPaymentTypes(ft.form_type_id),
      findOpenStudentRequests(studentId),
      findActiveOfficesAndScopes(),
    ]);

  const route = resolveWorkflowRoute({
    stages,
    formTypeId: ft.form_type_id,
    formTypeCode: ft.type_code,
    student,
    offices,
    crossCollegeScopes,
  });

  const suggestion = suggestFormForContext({ level: student.level, modality: student.modality });
  const openReq = openReqs.find((r) => Number(r.form_type_id) === Number(ft.form_type_id));

  return {
    form: {
      typeCode: ft.type_code,
      refCode: ft.ref_code,
      name: ft.name_en,
      officialFormNo: ft.official_form_no ?? null,
      formNoStatus: ft.form_no_status,
      formNoLabel: formatFormNoLabel(ft.official_form_no, ft.form_no_status),
      officeCount: route.filter((s) => s.applies).length,
      purpose: ft.purpose_en ?? null,
      deadlineText: formatDeadlineText(ft.return_limit_days),
      recordNote: ft.record_note_en ?? null,
      suggested: ft.type_code === suggestion.typeCode,
      openRequestId: openReq ? Number(openReq.request_id) : null,
    },
    student,
    fields: fields.map((f) => ({
      fieldKey: f.field_key,
      section: f.section,
      sortOrder: Number(f.sort_order),
      label: f.label_en,
      inputType: f.input_type,
      source: f.source,
      recordAttribute: f.record_attribute ?? null,
      options: typeof f.options === 'string' ? JSON.parse(f.options) : f.options ?? null,
      isRequired: Boolean(f.is_required),
      requiredWhen:
        typeof f.required_when === 'string' ? JSON.parse(f.required_when) : f.required_when ?? null,
      maxLength: f.max_length ? Number(f.max_length) : null,
      showInReview: Boolean(f.show_in_review),
      help: f.help_en ?? null,
    })),
    documents: docs.map((d) => ({
      requirementKey: d.requirement_key,
      label: d.label_en,
      isRequired: Boolean(d.is_required),
    })),
    payments: payments.map((p) => ({
      paymentCode: p.payment_code,
      label: p.label_en,
      collectWhen: p.collect_when,
      verifyOfficeTypeCode: p.verify_office_type_code,
      evidenceFields:
        typeof p.evidence_fields === 'string' ? JSON.parse(p.evidence_fields) : p.evidence_fields,
      isRequired: Boolean(p.is_required),
    })),
    route: route.map((s) => ({
      sequenceNo: s.sequenceNo,
      officeTitle: s.officeTitle,
      roleTitle: s.roleTitle,
      applies: s.applies,
      conditionLabel: s.conditionLabel,
      state: s.state,
      taskId: s.taskId,
      decidedAt: s.decidedAt,
      isCrossCollege: s.isCrossCollege,
    })),
  };
}
