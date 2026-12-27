import { getPool } from '../../db/pool.js';
import { resolveStageOffice, resolveWorkflowRoute } from '../../engine/routeResolver.js';
import { formatFormNoLabel } from '../forms/service.js';
import { Errors } from '../../utils/errors.js';

function formatConditionLabel(stage) {
  if (!stage || stage.condition_type === 'ALWAYS') return 'Always';
  if (stage.condition_type === 'STUDENT_FLAG') {
    if (stage.condition_field === 'is_foreign' && String(stage.condition_value).toLowerCase() === 'true') {
      return 'Foreign students only';
    }
    return `${stage.condition_field} = ${stage.condition_value}`;
  }
  return String(stage.condition_type || 'Always');
}

function mapStageRow(s) {
  return {
    stageId: Number(s.stage_id),
    sequenceNo: Number(s.sequence_no),
    officeTypeId: Number(s.office_type_id),
    officeTypeCode: s.office_type_code,
    officeTypeTitle: s.title_en || s.office_type_title,
    defaultOfficeTitle: s.office_type_title,
    customTitle: s.title_en ?? null,
    isDepartmentScoped: Boolean(s.is_department_scoped),
    responsibleRoleId: Number(s.responsible_role_id),
    roleCode: s.role_code,
    roleTitle: s.role_title,
    conditionType: s.condition_type,
    conditionField: s.condition_field ?? null,
    conditionValue: s.condition_value ?? null,
    conditionLabel: formatConditionLabel(s),
    isMandatory: Boolean(s.is_mandatory),
    isLockedLast: Boolean(s.is_locked_last),
  };
}

/**
 * Pure diff helper comparing two workflow versions' stage lists.
 */
export function diffWorkflowStages(fromStages = [], toStages = []) {
  const fromByCode = new Map(fromStages.map((s) => [s.officeTypeCode, s]));
  const toByCode = new Map(toStages.map((s) => [s.officeTypeCode, s]));

  const added = [];
  const removed = [];
  const changed = [];
  const unchanged = [];

  for (const s of fromStages) {
    if (!toByCode.has(s.officeTypeCode)) {
      removed.push(s);
    }
  }

  for (const next of toStages) {
    const prev = fromByCode.get(next.officeTypeCode);
    if (!prev) {
      added.push(next);
      continue;
    }
    const changes = [];
    if (prev.sequenceNo !== next.sequenceNo) {
      changes.push({ field: 'sequenceNo', label: 'Step order', from: prev.sequenceNo, to: next.sequenceNo });
    }
    if (prev.roleCode !== next.roleCode) {
      changes.push({ field: 'roleCode', label: 'Responsible role', from: prev.roleTitle, to: next.roleTitle });
    }
    if (prev.conditionLabel !== next.conditionLabel) {
      changes.push({ field: 'condition', label: 'Condition', from: prev.conditionLabel, to: next.conditionLabel });
    }
    if (prev.officeTypeTitle !== next.officeTypeTitle) {
      changes.push({ field: 'title', label: 'Display title', from: prev.officeTypeTitle, to: next.officeTypeTitle });
    }
    if (prev.isMandatory !== next.isMandatory) {
      changes.push({ field: 'isMandatory', label: 'Mandatory', from: prev.isMandatory, to: next.isMandatory });
    }
    if (prev.isLockedLast !== next.isLockedLast) {
      changes.push({ field: 'isLockedLast', label: 'Locked last', from: prev.isLockedLast, to: next.isLockedLast });
    }

    if (changes.length > 0) {
      changed.push({ officeTypeCode: next.officeTypeCode, from: prev, to: next, changes });
    } else {
      unchanged.push(next);
    }
  }

  return {
    added,
    removed,
    changed,
    unchanged,
    summary: {
      addedCount: added.length,
      removedCount: removed.length,
      changedCount: changed.length,
      unchangedCount: unchanged.length,
    },
  };
}

/**
 * Shared college-readiness computation for any workflow's stages (used by Phase 2 detail & Phase 3 publish).
 */
export async function computeWorkflowReadiness({
  db = getPool(),
  formTypeId,
  formTypeCode,
  rawStages,
}) {
  const [[colleges], [departments], [offices], [ccs], [officerCounts]] = await Promise.all([
    db.query("SELECT college_id, code, name_en, campus FROM college WHERE status = 'ACTIVE' ORDER BY code ASC"),
    db.query("SELECT department_id, college_id, name_en FROM department WHERE status = 'ACTIVE' ORDER BY name_en ASC"),
    db.query("SELECT * FROM office WHERE status = 'ACTIVE'"),
    db.query("SELECT * FROM cross_college_scope WHERE status = 'ACTIVE'"),
    db.query(
      `SELECT office_id, COUNT(DISTINCT user_id) AS officer_cnt
         FROM v_active_role_assignment
        WHERE is_approving = 1 AND office_id IS NOT NULL
        GROUP BY office_id`
    ),
  ]);

  const officersByOffice = new Map(
    officerCounts.map((r) => [Number(r.office_id), Number(r.officer_cnt || 0)])
  );
  const deptsByCollege = new Map();
  for (const d of departments) {
    const cid = Number(d.college_id);
    if (!deptsByCollege.has(cid)) deptsByCollege.set(cid, []);
    deptsByCollege.get(cid).push(d);
  }

  const totalColleges = colleges.length;
  const stageReadiness = [];
  const collegeIssuesMap = new Map();

  for (const stage of rawStages) {
    const stageUnready = [];
    const stageLabel = stage.title_en || stage.office_type_title || stage.default_office_title;

    for (const col of colleges) {
      const colId = Number(col.college_id);
      let issue = null;

      if (stage.is_department_scoped) {
        const colDepts = deptsByCollege.get(colId) || [];
        if (colDepts.length > 0) {
          const missingDeptNames = [];
          const unstaffedDeptNames = [];
          for (const dept of colDepts) {
            const { office } = resolveStageOffice({
              stage,
              formTypeId,
              formTypeCode,
              student: {
                college: { collegeId: colId, campus: col.campus || '' },
                departmentId: Number(dept.department_id),
              },
              offices,
              crossCollegeScopes: ccs,
            });
            if (!office) {
              missingDeptNames.push(dept.name_en);
            } else if ((officersByOffice.get(Number(office.office_id)) || 0) === 0) {
              unstaffedDeptNames.push(dept.name_en);
            }
          }
          if (missingDeptNames.length > 0) {
            issue = {
              reason: 'NO_ACTIVE_OFFICE',
              officeTitle: stageLabel,
              details: `Missing department office for: ${missingDeptNames.join(', ')}`,
            };
          } else if (unstaffedDeptNames.length > 0) {
            issue = {
              reason: 'NO_ACTIVE_OFFICER',
              officeTitle: stageLabel,
              details: `No active officer for: ${unstaffedDeptNames.join(', ')}`,
            };
          }
        } else {
          const { office } = resolveStageOffice({
            stage,
            formTypeId,
            formTypeCode,
            student: { college: { collegeId: colId, campus: col.campus || '' }, departmentId: null },
            offices,
            crossCollegeScopes: ccs,
          });
          if (!office) {
            issue = { reason: 'NO_ACTIVE_OFFICE', officeTitle: stageLabel, details: 'No active office configured' };
          } else if ((officersByOffice.get(Number(office.office_id)) || 0) === 0) {
            issue = {
              reason: 'NO_ACTIVE_OFFICER',
              officeTitle: office.title_en || stageLabel,
              officeId: Number(office.office_id),
              details: 'No active officer assigned',
            };
          }
        }
      } else {
        const { office } = resolveStageOffice({
          stage,
          formTypeId,
          formTypeCode,
          student: { college: { collegeId: colId, campus: col.campus || '' }, departmentId: null },
          offices,
          crossCollegeScopes: ccs,
        });
        const label = stage.title_en || office?.title_en || stageLabel;
        if (!office) {
          issue = {
            reason: 'NO_ACTIVE_OFFICE',
            officeTitle: label,
            details: 'No active office configured',
          };
        } else if ((officersByOffice.get(Number(office.office_id)) || 0) === 0) {
          issue = {
            reason: 'NO_ACTIVE_OFFICER',
            officeTitle: label,
            officeId: Number(office.office_id),
            details: 'No active officer assigned',
          };
        }
      }

      if (issue) {
        stageUnready.push({
          collegeId: colId,
          collegeCode: col.code,
          collegeName: col.name_en,
          campus: col.campus ?? null,
          reason: issue.reason,
          officeTitle: issue.officeTitle,
          officeId: issue.officeId ?? null,
          details: issue.details,
        });

        // For overall blocking unreadyColleges list, include ALWAYS mandatory stages
        if (stage.condition_type === 'ALWAYS') {
          if (!collegeIssuesMap.has(colId)) {
            collegeIssuesMap.set(colId, {
              collegeId: colId,
              collegeCode: col.code,
              collegeName: col.name_en,
              campus: col.campus ?? null,
              missingOffices: [],
            });
          }
          collegeIssuesMap.get(colId).missingOffices.push({
            officeTypeCode: stage.office_type_code,
            officeTitle: issue.officeTitle,
            ...(issue.officeId ? { officeId: issue.officeId } : {}),
            reason: issue.reason,
            details: issue.details,
          });
        }
      }
    }

    const readyCollegesCount = totalColleges - stageUnready.length;
    stageReadiness.push({
      stageId: Number(stage.stage_id),
      sequenceNo: Number(stage.sequence_no),
      officeTypeCode: stage.office_type_code,
      stageTitle: stageLabel,
      isDepartmentScoped: Boolean(stage.is_department_scoped),
      conditionType: stage.condition_type,
      readyCollegesCount,
      totalColleges,
      status:
        stageUnready.length === 0
          ? 'READY'
          : readyCollegesCount === 0
            ? 'BLOCKED'
            : 'PARTIAL',
      unreadyColleges: stageUnready,
    });
  }

  const unreadyColleges = [...collegeIssuesMap.values()].sort((a, b) =>
    a.collegeCode.localeCompare(b.collegeCode)
  );

  return {
    totalColleges,
    readyCollegesCount: totalColleges - unreadyColleges.length,
    stageReadiness,
    unreadyColleges,
  };
}

export async function listWorkflowsStudio(db = getPool()) {
  const [rows] = await db.query(
    `SELECT ft.form_type_id, ft.type_code, ft.name_en, ft.official_form_no, ft.form_no_status, ft.purpose_en,
            wd.workflow_id, wd.version_no, wd.status AS workflow_status, wd.effective_from,
            (SELECT COUNT(*) FROM workflow_stage ws WHERE ws.workflow_id = wd.workflow_id) AS stage_count,
            (SELECT COUNT(*) FROM workflow_definition wd2 WHERE wd2.form_type_id = ft.form_type_id) AS version_count,
            (SELECT wd3.workflow_id FROM workflow_definition wd3
              WHERE wd3.form_type_id = ft.form_type_id AND wd3.status = 'DRAFT'
              ORDER BY wd3.version_no DESC LIMIT 1) AS draft_workflow_id,
            (SELECT COUNT(*) FROM clearance_request cr
              WHERE cr.form_type_id = ft.form_type_id AND cr.status IN ('IN_REVIEW','RETURNED')) AS open_requests
       FROM form_type ft
       LEFT JOIN workflow_definition wd ON wd.form_type_id = ft.form_type_id AND wd.status = 'ACTIVE'
      ORDER BY ft.form_type_id ASC`
  );

  return rows.map((r) => ({
    formTypeId: Number(r.form_type_id),
    typeCode: r.type_code,
    name: r.name_en,
    purpose: r.purpose_en ?? null,
    formNoLabel: formatFormNoLabel(r.official_form_no, r.form_no_status),
    activeWorkflowId: r.workflow_id ? Number(r.workflow_id) : null,
    activeVersionNo: r.version_no ? Number(r.version_no) : null,
    draftWorkflowId: r.draft_workflow_id ? Number(r.draft_workflow_id) : null,
    stageCount: Number(r.stage_count ?? 0),
    versionCount: Number(r.version_count ?? 0),
    openRequestsCount: Number(r.open_requests ?? 0),
  }));
}

export async function getWorkflowStudioDetail(typeCode, db = getPool()) {
  const [[ft]] = await db.query('SELECT * FROM form_type WHERE type_code = ? LIMIT 1', [typeCode]);
  if (!ft) throw Errors.notFound('Form type not found.');

  const [versions] = await db.query(
    `SELECT wd.*,
            cu.full_name AS created_by_name,
            pu.full_name AS published_by_name
       FROM workflow_definition wd
       LEFT JOIN user_account cu ON cu.user_id = wd.created_by
       LEFT JOIN user_account pu ON pu.user_id = wd.published_by
      WHERE wd.form_type_id = ?
      ORDER BY wd.version_no DESC`,
    [ft.form_type_id]
  );

  // Per-office-type live queue metrics for this clearance form
  const [metricRows] = await db.query(
    `SELECT ws.office_type_id,
            SUM(CASE WHEN ct.task_status = 'PENDING' THEN 1 ELSE 0 END) AS pending_cnt,
            AVG(CASE WHEN ct.task_status = 'PENDING' AND ct.activated_at IS NOT NULL
                     THEN TIMESTAMPDIFF(MINUTE, ct.activated_at, UTC_TIMESTAMP()) / 60.0
                     ELSE NULL END) AS avg_pending_hours,
            AVG(CASE WHEN ct.task_status IN ('APPROVED','RETURNED')
                      AND ct.activated_at IS NOT NULL AND ct.decided_at IS NOT NULL
                     THEN TIMESTAMPDIFF(MINUTE, ct.activated_at, ct.decided_at) / 60.0
                     ELSE NULL END) AS avg_turnaround_hours,
            SUM(CASE WHEN ct.task_status IN ('APPROVED','RETURNED') THEN 1 ELSE 0 END) AS decided_cnt
       FROM clearance_task ct
       JOIN clearance_request cr ON cr.request_id = ct.request_id
       JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
      WHERE cr.form_type_id = ?
      GROUP BY ws.office_type_id`,
    [ft.form_type_id]
  );

  const metricsByOtId = new Map();
  for (const m of metricRows) {
    const pendingCount = Number(m.pending_cnt ?? 0);
    const avgPendingHours =
      m.avg_pending_hours !== null && m.avg_pending_hours !== undefined
        ? Math.round(Number(m.avg_pending_hours) * 10) / 10
        : null;
    const avgTurnaroundHours =
      m.avg_turnaround_hours !== null && m.avg_turnaround_hours !== undefined
        ? Math.round(Number(m.avg_turnaround_hours) * 10) / 10
        : null;
    const avgWaitingHours =
      pendingCount > 0 && avgPendingHours !== null ? avgPendingHours : avgTurnaroundHours;
    const avgWaitBasis =
      pendingCount > 0 && avgPendingHours !== null
        ? 'PENDING'
        : avgTurnaroundHours !== null
          ? 'HISTORICAL'
          : 'NONE';

    metricsByOtId.set(Number(m.office_type_id), {
      pendingCount,
      decidedCount: Number(m.decided_cnt ?? 0),
      avgPendingHours,
      avgTurnaroundHours,
      avgWaitingHours,
      avgWaitBasis,
    });
  }

  const enriched = [];
  let activeRawStages = [];
  for (const v of versions) {
    const [stages] = await db.query(
      `SELECT ws.*, ot.type_code AS office_type_code, ot.default_title_en AS office_type_title,
              ot.is_department_scoped, r.role_code, r.default_title AS role_title
         FROM workflow_stage ws
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
         JOIN role r ON r.role_id = ws.responsible_role_id
        WHERE ws.workflow_id = ?
        ORDER BY ws.sequence_no ASC`,
      [v.workflow_id]
    );
    if (v.status === 'ACTIVE' && activeRawStages.length === 0) {
      activeRawStages = stages;
    }

    enriched.push({
      workflowId: Number(v.workflow_id),
      versionNo: Number(v.version_no),
      status: v.status,
      effectiveFrom: v.effective_from ? String(v.effective_from).slice(0, 10) : null,
      publishedAt: v.published_at ? new Date(v.published_at).toISOString() : null,
      createdAt: v.created_at ? new Date(v.created_at).toISOString() : null,
      createdByName: v.created_by_name ?? null,
      publishedByName: v.published_by_name ?? null,
      changeNote: v.change_note ?? null,
      stages: stages.map((s) => {
        const mapped = mapStageRow(s);
        const metrics = metricsByOtId.get(mapped.officeTypeId) || {
          pendingCount: 0,
          decidedCount: 0,
          avgPendingHours: null,
          avgTurnaroundHours: null,
          avgWaitingHours: null,
          avgWaitBasis: 'NONE',
        };
        return { ...mapped, metrics };
      }),
    });
  }

  const readiness =
    activeRawStages.length > 0
      ? await computeWorkflowReadiness({
          db,
          formTypeId: Number(ft.form_type_id),
          formTypeCode: ft.type_code,
          rawStages: activeRawStages,
        })
      : { totalColleges: 0, readyCollegesCount: 0, stageReadiness: [], unreadyColleges: [] };

  const [[colleges], [departments], [programs], [officeTypes], [approvingRoles]] = await Promise.all([
    db.query("SELECT college_id, code, name_en, campus FROM college WHERE status = 'ACTIVE' ORDER BY code ASC"),
    db.query("SELECT department_id, college_id, name_en FROM department WHERE status = 'ACTIVE' ORDER BY name_en ASC"),
    db.query(
      "SELECT program_id, college_id, department_id, name_en, level, modality FROM program WHERE status = 'ACTIVE' ORDER BY name_en ASC"
    ),
    db.query(
      `SELECT ot.office_type_id, ot.type_code, ot.default_title_en, ot.default_role_id, ot.is_department_scoped,
              r.role_code AS default_role_code, r.default_title AS default_role_title
         FROM office_type ot
         JOIN role r ON r.role_id = ot.default_role_id
        ORDER BY ot.default_title_en ASC`
    ),
    db.query(
      'SELECT role_id, role_code, default_title FROM role WHERE is_approving = 1 ORDER BY default_title ASC'
    ),
  ]);

  return {
    formTypeId: Number(ft.form_type_id),
    typeCode: ft.type_code,
    name: ft.name_en,
    purpose: ft.purpose_en ?? null,
    formNoLabel: formatFormNoLabel(ft.official_form_no, ft.form_no_status),
    versions: enriched,
    totalColleges: readiness.totalColleges,
    readyCollegesCount: readiness.readyCollegesCount,
    stageReadiness: readiness.stageReadiness,
    unreadyColleges: readiness.unreadyColleges,
    previewLookups: {
      colleges: colleges.map((c) => ({
        collegeId: Number(c.college_id),
        code: c.code,
        name: c.name_en,
        campus: c.campus ?? null,
      })),
      departments: departments.map((d) => ({
        departmentId: Number(d.department_id),
        collegeId: Number(d.college_id),
        name: d.name_en,
      })),
      programs: programs.map((p) => ({
        programId: Number(p.program_id),
        collegeId: Number(p.college_id),
        departmentId: p.department_id ? Number(p.department_id) : null,
        name: p.name_en,
        level: p.level,
        modality: p.modality,
      })),
    },
    editorLookups: {
      officeTypes: officeTypes.map((ot) => ({
        officeTypeId: Number(ot.office_type_id),
        typeCode: ot.type_code,
        defaultTitle: ot.default_title_en,
        defaultRoleId: Number(ot.default_role_id),
        defaultRoleCode: ot.default_role_code,
        defaultRoleTitle: ot.default_role_title,
        isDepartmentScoped: Boolean(ot.is_department_scoped),
      })),
      approvingRoles: approvingRoles.map((r) => ({
        roleId: Number(r.role_id),
        roleCode: r.role_code,
        defaultTitle: r.default_title,
      })),
      conditions: [
        { key: 'ALWAYS', label: 'Always required', conditionType: 'ALWAYS', conditionField: null, conditionValue: null },
        {
          key: 'FOREIGN_ONLY',
          label: 'Foreign students only',
          conditionType: 'STUDENT_FLAG',
          conditionField: 'is_foreign',
          conditionValue: 'true',
        },
      ],
    },
  };
}

export async function compareWorkflowVersions(
  typeCode,
  { fromWorkflowId, toWorkflowId },
  db = getPool()
) {
  const [[ft]] = await db.query('SELECT form_type_id, type_code, name_en FROM form_type WHERE type_code = ? LIMIT 1', [
    typeCode,
  ]);
  if (!ft) throw Errors.notFound('Form type not found.');

  const loadVersion = async (wfId) => {
    const [[wf]] = await db.query(
      'SELECT * FROM workflow_definition WHERE workflow_id = ? AND form_type_id = ? LIMIT 1',
      [wfId, ft.form_type_id]
    );
    if (!wf) return null;
    const [stages] = await db.query(
      `SELECT ws.*, ot.type_code AS office_type_code, ot.default_title_en AS office_type_title,
              ot.is_department_scoped, r.role_code, r.default_title AS role_title
         FROM workflow_stage ws
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
         JOIN role r ON r.role_id = ws.responsible_role_id
        WHERE ws.workflow_id = ?
        ORDER BY ws.sequence_no ASC`,
      [wf.workflow_id]
    );
    return {
      workflowId: Number(wf.workflow_id),
      versionNo: Number(wf.version_no),
      status: wf.status,
      changeNote: wf.change_note ?? null,
      stages: stages.map(mapStageRow),
    };
  };

  const [fromVer, toVer] = await Promise.all([loadVersion(fromWorkflowId), loadVersion(toWorkflowId)]);
  if (!fromVer || !toVer) {
    throw Errors.notFound('One or both workflow versions were not found for this form.');
  }

  const diff = diffWorkflowStages(fromVer.stages, toVer.stages);
  return {
    typeCode: ft.type_code,
    formName: ft.name_en,
    fromVersion: {
      workflowId: fromVer.workflowId,
      versionNo: fromVer.versionNo,
      status: fromVer.status,
      changeNote: fromVer.changeNote,
    },
    toVersion: {
      workflowId: toVer.workflowId,
      versionNo: toVer.versionNo,
      status: toVer.status,
      changeNote: toVer.changeNote,
    },
    ...diff,
  };
}

/**
 * Pure read-only route preview (creates ZERO database rows).
 * Resolves exact offices using `resolveWorkflowRoute` for a hypothetical student context.
 */
export async function previewWorkflowRoute(
  typeCode,
  {
    collegeId,
    departmentId = null,
    programId = null,
    isForeign = false,
    sponsorshipStatus = null,
    workflowId = null,
  },
  db = getPool()
) {
  const [[ft]] = await db.query('SELECT * FROM form_type WHERE type_code = ? LIMIT 1', [typeCode]);
  if (!ft) throw Errors.notFound('Form type not found.');

  let wf;
  if (workflowId) {
    const [[row]] = await db.query(
      'SELECT * FROM workflow_definition WHERE workflow_id = ? AND form_type_id = ? LIMIT 1',
      [workflowId, ft.form_type_id]
    );
    wf = row;
  } else {
    const [[row]] = await db.query(
      "SELECT * FROM workflow_definition WHERE form_type_id = ? AND status = 'ACTIVE' ORDER BY version_no DESC LIMIT 1",
      [ft.form_type_id]
    );
    wf = row;
  }
  if (!wf) throw Errors.notFound('Workflow version not found.');

  const [[college]] = await db.query(
    "SELECT college_id, code, name_en, campus FROM college WHERE college_id = ? AND status = 'ACTIVE' LIMIT 1",
    [collegeId]
  );
  if (!college) {
    throw Errors.validation('Selected college was not found or is inactive.', [
      { field: 'collegeId', message: 'Select an active college.' },
    ]);
  }

  let department = null;
  if (departmentId) {
    const [[dept]] = await db.query(
      "SELECT department_id, name_en FROM department WHERE department_id = ? AND college_id = ? AND status = 'ACTIVE' LIMIT 1",
      [departmentId, collegeId]
    );
    if (!dept) {
      throw Errors.validation('Selected department does not belong to that college.', [
        { field: 'departmentId', message: 'Invalid department for selected college.' },
      ]);
    }
    department = dept;
  }

  let program = null;
  if (programId) {
    const [[prog]] = await db.query(
      "SELECT program_id, name_en, department_id, level, modality FROM program WHERE program_id = ? AND college_id = ? AND status = 'ACTIVE' LIMIT 1",
      [programId, collegeId]
    );
    if (!prog) {
      throw Errors.validation('Selected program does not belong to that college.', [
        { field: 'programId', message: 'Invalid program for selected college.' },
      ]);
    }
    program = prog;
    if (!department && prog.department_id) {
      const [[inferredDept]] = await db.query(
        'SELECT department_id, name_en FROM department WHERE department_id = ? LIMIT 1',
        [prog.department_id]
      );
      if (inferredDept) department = inferredDept;
    }
  }

  const [[stages], [offices], [ccs], [officerCounts]] = await Promise.all([
    db.query(
      `SELECT ws.*, ot.type_code AS office_type_code, ot.default_title_en AS default_office_title,
              ot.is_department_scoped, r.role_code, r.default_title AS default_role_title
         FROM workflow_stage ws
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
         JOIN role r ON r.role_id = ws.responsible_role_id
        WHERE ws.workflow_id = ?
        ORDER BY ws.sequence_no ASC`,
      [wf.workflow_id]
    ),
    db.query("SELECT * FROM office WHERE status = 'ACTIVE'"),
    db.query("SELECT * FROM cross_college_scope WHERE status = 'ACTIVE'"),
    db.query(
      `SELECT office_id, COUNT(DISTINCT user_id) AS officer_cnt
         FROM v_active_role_assignment
        WHERE is_approving = 1 AND office_id IS NOT NULL
        GROUP BY office_id`
    ),
  ]);

  const officersByOffice = new Map(
    officerCounts.map((r) => [Number(r.office_id), Number(r.officer_cnt || 0)])
  );
  const officeById = new Map(offices.map((o) => [Number(o.office_id), o]));

  const effectiveIsForeign = Boolean(isForeign) || sponsorshipStatus === 'FOREIGN';
  const studentContext = {
    college: {
      collegeId: Number(college.college_id),
      code: college.code,
      name: college.name_en,
      campus: college.campus || '',
    },
    departmentId: department ? Number(department.department_id) : null,
    programId: program ? Number(program.program_id) : null,
    level: program?.level || 'UNDERGRADUATE',
    modality: program?.modality || 'REGULAR',
    isForeign: effectiveIsForeign,
    sponsorshipStatus:
      sponsorshipStatus || (effectiveIsForeign ? 'FOREIGN' : 'GOVERNMENT_SPONSORED'),
  };

  const resolved = resolveWorkflowRoute({
    stages,
    formTypeId: Number(ft.form_type_id),
    formTypeCode: ft.type_code,
    student: studentContext,
    offices,
    crossCollegeScopes: ccs,
  });

  const stageMetaById = new Map(stages.map((s) => [Number(s.stage_id), s]));
  const blockers = [];

  const steps = resolved.map((step) => {
    const meta = stageMetaById.get(step.stageId);
    const officeObj = step.officeId ? officeById.get(step.officeId) : null;
    const activeOfficerCount = step.officeId ? officersByOffice.get(step.officeId) || 0 : 0;

    let readinessStatus = 'READY';
    if (!step.applies) {
      readinessStatus = 'SKIPPED';
    } else if (!step.officeId) {
      readinessStatus = 'NO_OFFICE';
      blockers.push(`Missing active office for step ${step.sequenceNo} (${step.officeTitle}).`);
    } else if (activeOfficerCount === 0) {
      readinessStatus = 'NO_OFFICER';
      blockers.push(
        `No active officer assigned to "${officeObj?.title_en || step.officeTitle}" (step ${step.sequenceNo}).`
      );
    }

    return {
      stageId: step.stageId,
      sequenceNo: step.sequenceNo,
      officeTypeCode: step.officeTypeCode,
      stageTitle: step.officeTitle,
      roleCode: meta?.role_code ?? null,
      roleTitle: step.roleTitle,
      applies: step.applies,
      conditionLabel: step.conditionLabel ?? 'Always',
      skipReason: step.skipReason ?? null,
      isMandatory: Boolean(meta?.is_mandatory),
      isLockedLast: Boolean(meta?.is_locked_last),
      officeId: step.officeId,
      resolvedOfficeTitle: officeObj?.title_en ?? null,
      scopeType: officeObj?.scope_type ?? null,
      isCrossCollege: Boolean(officeObj && officeObj.scope_type === 'CROSS_COLLEGE'),
      activeOfficerCount,
      readinessStatus,
    };
  });

  return {
    typeCode: ft.type_code,
    formName: ft.name_en,
    workflowId: Number(wf.workflow_id),
    versionNo: Number(wf.version_no),
    workflowStatus: wf.status,
    context: {
      collegeCode: college.code,
      collegeName: college.name_en,
      campus: college.campus ?? null,
      departmentName: department?.name_en ?? null,
      programName: program?.name_en ?? null,
      isForeign: effectiveIsForeign,
      sponsorshipStatus: studentContext.sponsorshipStatus,
    },
    canSubmit: blockers.length === 0,
    blockers,
    steps,
  };
}
