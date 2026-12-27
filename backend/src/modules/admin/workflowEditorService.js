import { getPool } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { resolveWorkflowRoute } from '../../engine/routeResolver.js';
import { writeAudit } from '../../services/auditService.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';
import {
  computeWorkflowReadiness,
  diffWorkflowStages,
} from './workflowStudioService.js';

export const SUPPORTED_CONDITION_TYPES = Object.freeze(['ALWAYS', 'STUDENT_FLAG']);
export const SUPPORTED_STUDENT_FLAGS = Object.freeze([
  { field: 'is_foreign', label: 'Foreign students only', value: 'true' },
]);

function formatConditionLabel(stage) {
  if (!stage || stage.conditionType === 'ALWAYS' || stage.condition_type === 'ALWAYS') return 'Always';
  const field = stage.conditionField ?? stage.condition_field;
  const val = stage.conditionValue ?? stage.condition_value;
  if (field === 'is_foreign' && String(val).toLowerCase() === 'true') {
    return 'Foreign students only';
  }
  return `${field} = ${val}`;
}

/**
 * Pure server-side validator for workflow draft stages before saving/publishing.
 * Enforces:
 * - Non-empty steps
 * - No duplicate office types
 * - Permitted approving role per office type
 * - Only engine-supported condition types & fields
 * - Registrar locked as the final step (and no earlier step locked last)
 * - Lost ID keeps Campus Police (Payment 1) mandatory and strictly before Registrar (Payment 2)
 */
export function validateDraftStagesPure({
  formTypeCode,
  stages = [],
  officeTypesById,
  rolesById,
}) {
  const issues = [];
  if (!Array.isArray(stages) || stages.length === 0) {
    return { valid: false, issues: ['Workflow must contain at least one step.'] };
  }

  const seenOfficeTypes = new Set();
  const resolvedSteps = [];

  for (let i = 0; i < stages.length; i += 1) {
    const s = stages[i];
    const stepNo = i + 1;
    const ot = officeTypesById.get(Number(s.officeTypeId));
    const role = rolesById.get(Number(s.responsibleRoleId));

    if (!ot) {
      issues.push(`Step ${stepNo}: selected office type does not exist.`);
      continue;
    }
    if (seenOfficeTypes.has(Number(ot.office_type_id))) {
      issues.push(`Step ${stepNo}: duplicate office type "${ot.default_title_en}". Each office type may appear only once.`);
    }
    seenOfficeTypes.add(Number(ot.office_type_id));

    if (!role) {
      issues.push(`Step ${stepNo}: selected responsible role does not exist.`);
    } else if (!role.is_approving) {
      issues.push(
        `Step ${stepNo}: role "${role.default_title}" is not an approving officer role and cannot handle workflow tasks.`
      );
    } else if (Number(ot.default_role_id) !== Number(role.role_id)) {
      const expected = rolesById.get(Number(ot.default_role_id));
      issues.push(
        `Step ${stepNo}: role "${role.default_title}" is not permitted for "${ot.default_title_en}". Use "${expected?.default_title || 'the matching approving role'}".`
      );
    }

    const condType = s.conditionType || 'ALWAYS';
    if (!SUPPORTED_CONDITION_TYPES.includes(condType)) {
      issues.push(`Step ${stepNo}: unsupported condition type "${condType}".`);
    } else if (condType === 'STUDENT_FLAG') {
      if (s.conditionField !== 'is_foreign' || !['true', 'false'].includes(String(s.conditionValue))) {
        issues.push(
          `Step ${stepNo}: only the "is_foreign" student flag condition (true/false) is supported by the routing engine.`
        );
      }
    }

    if (i < stages.length - 1 && s.isLockedLast) {
      issues.push(`Step ${stepNo} ("${ot.default_title_en}") cannot be marked locked last because it is not the final step.`);
    }

    resolvedSteps.push({ ...s, officeTypeCode: ot.type_code, officeTypeTitle: ot.default_title_en });
  }

  const last = resolvedSteps[resolvedSteps.length - 1];
  if (!last || last.officeTypeCode !== 'REGISTRAR' || !last.isLockedLast) {
    issues.push('The final step of every workflow must be the Registrar Office and must be locked last.');
  }

  if (formTypeCode === 'LOST_ID') {
    const policeIdx = resolvedSteps.findIndex((s) => s.officeTypeCode === 'CAMPUS_POLICE');
    const registrarIdx = resolvedSteps.findIndex((s) => s.officeTypeCode === 'REGISTRAR');
    if (policeIdx === -1) {
      issues.push('Lost Student ID workflows must include Campus Police to verify the Woreda police receipt before the Registrar.');
    } else {
      if (resolvedSteps[policeIdx].conditionType !== 'ALWAYS') {
        issues.push('Campus Police must be an always-required step on Lost Student ID workflows.');
      }
      if (registrarIdx !== -1 && policeIdx >= registrarIdx) {
        issues.push('Campus Police payment verification must occur before the Registrar Office.');
      }
    }
  }

  return { valid: issues.length === 0, issues };
}

function checkIsStaleDraft(draftRow, activeRow) {
  if (!activeRow || Number(activeRow.workflow_id) === Number(draftRow.workflow_id)) {
    return false;
  }
  if (Number(activeRow.version_no) > Number(draftRow.version_no)) {
    return true;
  }
  if (activeRow.published_at && draftRow.created_at) {
    const pubMs = new Date(activeRow.published_at).getTime();
    const draftMs = new Date(draftRow.created_at).getTime();
    if (Number.isFinite(pubMs) && Number.isFinite(draftMs) && pubMs > draftMs) {
      return true;
    }
  }
  return false;
}

export async function createWorkflowDraft(auth, typeCode, { sourceWorkflowId = null } = {}) {
  return withTransaction(async (conn) => {
    const [[ft]] = await conn.query(
      'SELECT * FROM form_type WHERE type_code = ? FOR UPDATE',
      [typeCode]
    );
    if (!ft) throw Errors.notFound('Form type not found.');

    let sourceWf;
    if (sourceWorkflowId) {
      const [[row]] = await conn.query(
        'SELECT * FROM workflow_definition WHERE workflow_id = ? AND form_type_id = ? LIMIT 1',
        [sourceWorkflowId, ft.form_type_id]
      );
      sourceWf = row;
    } else {
      const [[row]] = await conn.query(
        "SELECT * FROM workflow_definition WHERE form_type_id = ? AND status = 'ACTIVE' ORDER BY version_no DESC LIMIT 1",
        [ft.form_type_id]
      );
      sourceWf = row;
    }
    if (!sourceWf) throw Errors.notFound('Source workflow version not found.');

    const [[maxRow]] = await conn.query(
      'SELECT COALESCE(MAX(version_no), 0) AS maxVer FROM workflow_definition WHERE form_type_id = ?',
      [ft.form_type_id]
    );
    const nextVersionNo = Number(maxRow?.maxVer ?? 0) + 1;
    const isRestore = sourceWf.status === 'RETIRED';
    const note = isRestore
      ? `Draft restored from v${sourceWf.version_no}`
      : `Draft copied from v${sourceWf.version_no}`;

    const [ins] = await conn.query(
      `INSERT INTO workflow_definition (form_type_id, version_no, status, change_note, created_by)
       VALUES (?, ?, 'DRAFT', ?, ?)`,
      [ft.form_type_id, nextVersionNo, note, auth.userId]
    );
    const newWorkflowId = Number(ins.insertId);

    const [sourceStages] = await conn.query(
      'SELECT * FROM workflow_stage WHERE workflow_id = ? ORDER BY sequence_no ASC',
      [sourceWf.workflow_id]
    );
    for (const s of sourceStages) {
      await conn.query(
        `INSERT INTO workflow_stage
           (workflow_id, sequence_no, office_type_id, responsible_role_id, condition_type,
            condition_field, condition_value, is_mandatory, is_locked_last, title_en, student_hint_en, visible_fields)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newWorkflowId,
          s.sequence_no,
          s.office_type_id,
          s.responsible_role_id,
          s.condition_type,
          s.condition_field,
          s.condition_value,
          s.is_mandatory,
          s.is_locked_last,
          s.title_en,
          s.student_hint_en,
          s.visible_fields ? (typeof s.visible_fields === 'string' ? s.visible_fields : JSON.stringify(s.visible_fields)) : null,
        ]
      );
    }

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action: isRestore ? 'WORKFLOW_VERSION_RESTORED_TO_DRAFT' : 'WORKFLOW_DRAFT_CREATED',
        entityType: 'WORKFLOW_DEFINITION',
        entityId: newWorkflowId,
        detail: {
          typeCode: ft.type_code,
          workflowId: newWorkflowId,
          versionNo: nextVersionNo,
          sourceWorkflowId: Number(sourceWf.workflow_id),
          sourceVersionNo: Number(sourceWf.version_no),
          sourceStatus: sourceWf.status,
        },
      },
      { db: conn }
    );

    return {
      workflowId: newWorkflowId,
      versionNo: nextVersionNo,
      status: 'DRAFT',
      sourceWorkflowId: Number(sourceWf.workflow_id),
      sourceVersionNo: Number(sourceWf.version_no),
      changeNote: note,
    };
  });
}

export async function updateWorkflowDraftStages(auth, workflowId, { stages }) {
  return withTransaction(async (conn) => {
    const [[wf]] = await conn.query(
      `SELECT wd.*, ft.type_code
         FROM workflow_definition wd
         JOIN form_type ft ON ft.form_type_id = wd.form_type_id
        WHERE wd.workflow_id = ?
        FOR UPDATE`,
      [workflowId]
    );
    if (!wf) throw Errors.notFound('Workflow version not found.');
    if (wf.status !== 'DRAFT') {
      throw Errors.conflict(
        ERROR_CODES.CONFLICT,
        'Only DRAFT workflow versions can be edited. Copy the active version to a new draft first.'
      );
    }

    const [[officeTypes], [roles], [beforeStages]] = await Promise.all([
      conn.query('SELECT office_type_id, type_code, default_title_en, default_role_id FROM office_type'),
      conn.query('SELECT role_id, role_code, default_title, is_approving FROM role'),
      conn.query(
        `SELECT ws.sequence_no, ot.type_code, r.role_code, ws.condition_type, ws.is_mandatory, ws.is_locked_last, ws.title_en
           FROM workflow_stage ws
           JOIN office_type ot ON ot.office_type_id = ws.office_type_id
           JOIN role r ON r.role_id = ws.responsible_role_id
          WHERE ws.workflow_id = ?
          ORDER BY ws.sequence_no ASC`,
        [workflowId]
      ),
    ]);

    const officeTypesById = new Map(officeTypes.map((o) => [Number(o.office_type_id), o]));
    const rolesById = new Map(roles.map((r) => [Number(r.role_id), r]));

    // Validate engine-supported office types, permitted approving roles, and supported conditions
    const check = validateDraftStagesPure({
      formTypeCode: wf.type_code,
      stages,
      officeTypesById,
      rolesById,
    });
    if (!check.valid) {
      throw Errors.validation(
        check.issues[0],
        check.issues.map((msg) => ({ field: 'stages', message: msg }))
      );
    }

    await conn.query('DELETE FROM workflow_stage WHERE workflow_id = ?', [workflowId]);

    const savedAfter = [];
    for (let i = 0; i < stages.length; i += 1) {
      const s = stages[i];
      const seq = i + 1;
      const condType = s.conditionType || 'ALWAYS';
      const condField = condType === 'STUDENT_FLAG' ? s.conditionField : null;
      const condVal = condType === 'STUDENT_FLAG' ? String(s.conditionValue) : null;
      const customTitle = s.customTitle ? String(s.customTitle).trim() || null : null;

      await conn.query(
        `INSERT INTO workflow_stage
           (workflow_id, sequence_no, office_type_id, responsible_role_id, condition_type,
            condition_field, condition_value, is_mandatory, is_locked_last, title_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          workflowId,
          seq,
          Number(s.officeTypeId),
          Number(s.responsibleRoleId),
          condType,
          condField,
          condVal,
          s.isMandatory === false ? 0 : 1,
          s.isLockedLast ? 1 : 0,
          customTitle,
        ]
      );

      const ot = officeTypesById.get(Number(s.officeTypeId));
      const r = rolesById.get(Number(s.responsibleRoleId));
      savedAfter.push({
        sequenceNo: seq,
        officeTypeCode: ot.type_code,
        roleCode: r.role_code,
        conditionType: condType,
        isMandatory: s.isMandatory !== false,
        isLockedLast: Boolean(s.isLockedLast),
        customTitle,
      });
    }

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action: 'WORKFLOW_DRAFT_UPDATED',
        entityType: 'WORKFLOW_DEFINITION',
        entityId: Number(workflowId),
        detail: {
          typeCode: wf.type_code,
          versionNo: Number(wf.version_no),
          before: beforeStages,
          after: savedAfter,
        },
      },
      { db: conn }
    );

    return { workflowId: Number(workflowId), versionNo: Number(wf.version_no), stages: savedAfter };
  });
}

export async function checkWorkflowDraftDetailed(workflowId, db = getPool()) {
  const [[wf]] = await db.query(
    `SELECT wd.*, ft.type_code, ft.name_en AS form_name
       FROM workflow_definition wd
       JOIN form_type ft ON ft.form_type_id = wd.form_type_id
      WHERE wd.workflow_id = ?
      LIMIT 1`,
    [workflowId]
  );
  if (!wf) throw Errors.notFound('Workflow version not found.');

  const [[draftRawStages], [officeTypes], [roles], [activeRows]] = await Promise.all([
    db.query(
      `SELECT ws.*, ot.type_code AS office_type_code, ot.default_title_en AS office_type_title,
              ot.default_title_en AS default_office_title, ot.is_department_scoped,
              r.role_code, r.default_title AS role_title, r.default_title AS default_role_title
         FROM workflow_stage ws
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
         JOIN role r ON r.role_id = ws.responsible_role_id
        WHERE ws.workflow_id = ?
        ORDER BY ws.sequence_no ASC`,
      [workflowId]
    ),
    db.query('SELECT office_type_id, type_code, default_title_en, default_role_id FROM office_type'),
    db.query('SELECT role_id, role_code, default_title, is_approving FROM role'),
    db.query(
      "SELECT * FROM workflow_definition WHERE form_type_id = ? AND status = 'ACTIVE' ORDER BY version_no DESC LIMIT 1",
      [wf.form_type_id]
    ),
  ]);

  const officeTypesById = new Map(officeTypes.map((o) => [Number(o.office_type_id), o]));
  const rolesById = new Map(roles.map((r) => [Number(r.role_id), r]));
  const activeWf = activeRows[0] || null;

  const draftMapped = draftRawStages.map((s) => ({
    stageId: Number(s.stage_id),
    sequenceNo: Number(s.sequence_no),
    officeTypeId: Number(s.office_type_id),
    officeTypeCode: s.office_type_code,
    officeTypeTitle: s.title_en || s.office_type_title,
    responsibleRoleId: Number(s.responsible_role_id),
    roleCode: s.role_code,
    roleTitle: s.role_title,
    conditionType: s.condition_type,
    conditionField: s.condition_field ?? null,
    conditionValue: s.condition_value ?? null,
    conditionLabel: formatConditionLabel(s),
    isMandatory: Boolean(s.is_mandatory),
    isLockedLast: Boolean(s.is_locked_last),
  }));

  const validation = validateDraftStagesPure({
    formTypeCode: wf.type_code,
    stages: draftMapped,
    officeTypesById,
    rolesById,
  });

  const issues = [...validation.issues];
  const isStale = wf.status === 'DRAFT' && checkIsStaleDraft(wf, activeWf);
  if (isStale) {
    issues.push(
      `A newer workflow version (v${activeWf.version_no}) was published after this draft was created. Create a fresh draft from v${activeWf.version_no} so you do not overwrite another administrator's changes.`
    );
  }

  let activeRawStages = [];
  if (activeWf) {
    const [rows] = await db.query(
      `SELECT ws.*, ot.type_code AS office_type_code, ot.default_title_en AS office_type_title,
              ot.default_title_en AS default_office_title, ot.is_department_scoped,
              r.role_code, r.default_title AS role_title, r.default_title AS default_role_title
         FROM workflow_stage ws
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
         JOIN role r ON r.role_id = ws.responsible_role_id
        WHERE ws.workflow_id = ?
        ORDER BY ws.sequence_no ASC`,
      [activeWf.workflow_id]
    );
    activeRawStages = rows;
  }

  const activeMapped = activeRawStages.map((s) => ({
    stageId: Number(s.stage_id),
    sequenceNo: Number(s.sequence_no),
    officeTypeId: Number(s.office_type_id),
    officeTypeCode: s.office_type_code,
    officeTypeTitle: s.title_en || s.office_type_title,
    responsibleRoleId: Number(s.responsible_role_id),
    roleCode: s.role_code,
    roleTitle: s.role_title,
    conditionType: s.condition_type,
    conditionField: s.condition_field ?? null,
    conditionValue: s.condition_value ?? null,
    conditionLabel: formatConditionLabel(s),
    isMandatory: Boolean(s.is_mandatory),
    isLockedLast: Boolean(s.is_locked_last),
  }));

  const diff = diffWorkflowStages(activeMapped, draftMapped);
  const readiness = await computeWorkflowReadiness({
    db,
    formTypeId: Number(wf.form_type_id),
    formTypeCode: wf.type_code,
    rawStages: draftRawStages,
  });

  // Compute affected colleges (whose resolved step sequence changes vs current ACTIVE version)
  const [[colleges], [offices], [ccs]] = await Promise.all([
    db.query("SELECT college_id, code, name_en, campus FROM college WHERE status = 'ACTIVE' ORDER BY code ASC"),
    db.query("SELECT * FROM office WHERE status = 'ACTIVE'"),
    db.query("SELECT * FROM cross_college_scope WHERE status = 'ACTIVE'"),
  ]);

  const affectedColleges = [];
  for (const col of colleges) {
    const stu = {
      college: { collegeId: Number(col.college_id), campus: col.campus || '' },
      departmentId: null,
      isForeign: false,
    };
    const beforeRoute = resolveWorkflowRoute({
      stages: activeRawStages,
      formTypeId: Number(wf.form_type_id),
      formTypeCode: wf.type_code,
      student: stu,
      offices,
      crossCollegeScopes: ccs,
    }).map((s) => `${s.sequenceNo}:${s.officeTypeCode}:${s.officeId ?? 'NONE'}`);

    const afterRoute = resolveWorkflowRoute({
      stages: draftRawStages,
      formTypeId: Number(wf.form_type_id),
      formTypeCode: wf.type_code,
      student: stu,
      offices,
      crossCollegeScopes: ccs,
    }).map((s) => `${s.sequenceNo}:${s.officeTypeCode}:${s.officeId ?? 'NONE'}`);

    if (beforeRoute.join('|') !== afterRoute.join('|')) {
      affectedColleges.push({
        collegeId: Number(col.college_id),
        collegeCode: col.code,
        collegeName: col.name_en,
        campus: col.campus ?? null,
      });
    }
  }

  return {
    workflowId: Number(wf.workflow_id),
    versionNo: Number(wf.version_no),
    status: wf.status,
    typeCode: wf.type_code,
    formName: wf.form_name,
    activeVersionNo: activeWf ? Number(activeWf.version_no) : null,
    valid: issues.length === 0,
    isStale,
    issues,
    diff,
    affectedColleges,
    unreadyColleges: readiness.unreadyColleges,
    stageReadiness: readiness.stageReadiness,
    requiresUnreadyConfirmation: readiness.unreadyColleges.length > 0,
  };
}

export async function publishWorkflowDraft(
  auth,
  workflowId,
  { changeNote, confirmUnreadyColleges = false }
) {
  const cleanNote = String(changeNote || '').trim();
  if (cleanNote.length < 5) {
    throw Errors.validation('Provide a clear change note (at least 5 characters) before publishing.', [
      { field: 'changeNote', message: 'Change note must be at least 5 characters.' },
    ]);
  }

  return withTransaction(async (conn) => {
    const [[wfHead]] = await conn.query(
      'SELECT workflow_id, form_type_id FROM workflow_definition WHERE workflow_id = ? LIMIT 1',
      [workflowId]
    );
    if (!wfHead) throw Errors.notFound('Workflow version not found.');

    // Serialize all publishes on the same clearance form
    await conn.query('SELECT form_type_id FROM form_type WHERE form_type_id = ? FOR UPDATE', [
      wfHead.form_type_id,
    ]);

    const [[draft]] = await conn.query(
      'SELECT * FROM workflow_definition WHERE workflow_id = ? FOR UPDATE',
      [workflowId]
    );
    if (!draft) throw Errors.notFound('Workflow version not found.');
    if (draft.status !== 'DRAFT') {
      throw Errors.conflict(
        ERROR_CODES.CONFLICT,
        `Version v${draft.version_no} is ${draft.status} and cannot be published.`
      );
    }

    const check = await checkWorkflowDraftDetailed(workflowId, conn);

    if (check.isStale) {
      throw Errors.conflict(
        ERROR_CODES.CONFLICT,
        check.issues.find((m) => /newer workflow version/i.test(m)) ||
          'A newer workflow version was published after this draft was created.'
      );
    }

    if (!check.valid) {
      throw Errors.validation(
        check.issues[0],
        check.issues.map((msg) => ({ field: 'stages', message: msg }))
      );
    }

    if (check.unreadyColleges.length > 0 && !confirmUnreadyColleges) {
      const codes = check.unreadyColleges.map((c) => c.collegeCode).join(', ');
      throw Errors.conflict(
        ERROR_CODES.WORKFLOW_INVALID,
        `Publishing would leave ${check.unreadyColleges.length} college(s) unable to submit (${codes}). Confirm explicitly to publish anyway.`,
        check.unreadyColleges.map((c) => ({
          field: c.collegeCode,
          message: c.missingOffices.map((m) => `${m.officeTitle} (${m.reason})`).join(', '),
        }))
      );
    }

    const [[oldActive]] = await conn.query(
      "SELECT workflow_id, version_no FROM workflow_definition WHERE form_type_id = ? AND status = 'ACTIVE' ORDER BY version_no DESC LIMIT 1",
      [draft.form_type_id]
    );

    // Atomically retire previous ACTIVE version(s) and publish this draft
    await conn.query(
      "UPDATE workflow_definition SET status = 'RETIRED' WHERE form_type_id = ? AND status = 'ACTIVE'",
      [draft.form_type_id]
    );
    await conn.query(
      `UPDATE workflow_definition
          SET status = 'ACTIVE',
              effective_from = CURDATE(),
              change_note = ?,
              published_by = ?,
              published_at = NOW(3)
        WHERE workflow_id = ?`,
      [cleanNote, auth.userId, workflowId]
    );

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action: 'WORKFLOW_PUBLISHED',
        entityType: 'WORKFLOW_DEFINITION',
        entityId: Number(workflowId),
        detail: {
          typeCode: check.typeCode,
          before: oldActive
            ? { workflowId: Number(oldActive.workflow_id), versionNo: Number(oldActive.version_no) }
            : null,
          after: { workflowId: Number(workflowId), versionNo: Number(draft.version_no) },
          changeNote: cleanNote,
          confirmUnreadyColleges: Boolean(confirmUnreadyColleges),
          unreadyCollegesCount: check.unreadyColleges.length,
          affectedCollegesCount: check.affectedColleges.length,
          diffSummary: check.diff.summary,
        },
      },
      { db: conn }
    );

    return {
      workflowId: Number(workflowId),
      versionNo: Number(draft.version_no),
      status: 'ACTIVE',
      retiredVersionNo: oldActive ? Number(oldActive.version_no) : null,
      changeNote: cleanNote,
      unreadyCollegesCount: check.unreadyColleges.length,
    };
  });
}

export async function discardWorkflowDraft(auth, workflowId) {
  return withTransaction(async (conn) => {
    const [[draft]] = await conn.query(
      `SELECT wd.*, ft.type_code
         FROM workflow_definition wd
         JOIN form_type ft ON ft.form_type_id = wd.form_type_id
        WHERE wd.workflow_id = ?
        FOR UPDATE`,
      [workflowId]
    );
    if (!draft) throw Errors.notFound('Workflow draft not found.');
    if (draft.status !== 'DRAFT') {
      throw Errors.conflict(ERROR_CODES.CONFLICT, 'Only unpublished DRAFT versions can be discarded.');
    }

    await conn.query('DELETE FROM workflow_stage WHERE workflow_id = ?', [workflowId]);
    await conn.query('DELETE FROM workflow_definition WHERE workflow_id = ?', [workflowId]);

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action: 'WORKFLOW_DRAFT_DISCARDED',
        entityType: 'WORKFLOW_DEFINITION',
        entityId: Number(workflowId),
        detail: { typeCode: draft.type_code, versionNo: Number(draft.version_no) },
      },
      { db: conn }
    );

    return { workflowId: Number(workflowId), discarded: true };
  });
}
