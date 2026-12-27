import { getPool } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { resolveStageOffice } from '../../engine/routeResolver.js';
import { writeAudit } from '../../services/auditService.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';

const STANDARD_KENNEDY_RULES = [
  { formTypeCode: 'GRADUATE', appliesTo: 'ALL_COLLEGES', campus: null },
  { formTypeCode: 'LOST_ID', appliesTo: 'ALL_COLLEGES', campus: null },
  { formTypeCode: 'UNDERGRADUATE', appliesTo: 'CAMPUS', campus: '6 Kilo' },
  { formTypeCode: 'EVENING', appliesTo: 'CAMPUS', campus: '6 Kilo' },
];

function normalizeScopeCampus(appliesTo, campus) {
  if (appliesTo === 'ALL_COLLEGES') return null;
  const trimmed = String(campus || '').trim();
  if (!trimmed) {
    throw Errors.validation('Campus is required when rule scope is set to a single campus.', [
      { field: 'campus', message: 'Select or enter a campus.' },
    ]);
  }
  return trimmed;
}

/**
 * Enforces that a cross-college routing rule's office is:
 * 1. Existing and ACTIVE
 * 2. scope_type = 'CROSS_COLLEGE'
 * 3. Matching the exact office_type_id of the rule
 */
async function validateRuleTargetOffice(conn, { officeId, officeTypeId }) {
  const [[office]] = await conn.query(
    `SELECT o.office_id, o.title_en, o.scope_type, o.status, o.office_type_id,
            ot.type_code AS office_type_code, ot.default_title_en AS office_type_title
       FROM office o
       JOIN office_type ot ON ot.office_type_id = o.office_type_id
      WHERE o.office_id = ?
      LIMIT 1`,
    [officeId]
  );
  if (!office) {
    throw Errors.validation('Selected office does not exist.', [
      { field: 'officeId', message: 'Office not found.' },
    ]);
  }
  if (office.status !== 'ACTIVE') {
    throw Errors.conflict(
      ERROR_CODES.CONFLICT,
      `Office "${office.title_en}" is inactive. Activate the office before assigning it to a routing rule.`,
      [{ field: 'officeId', message: 'Office must be active.' }]
    );
  }
  if (office.scope_type !== 'CROSS_COLLEGE') {
    throw Errors.validation(
      `Office "${office.title_en}" is a college-scoped office. Routing rules require a cross-college (university-wide) office.`,
      [{ field: 'officeId', message: 'Office must have cross-college scope.' }]
    );
  }
  if (Number(office.office_type_id) !== Number(officeTypeId)) {
    throw Errors.validation(
      `Office "${office.title_en}" has office type "${office.office_type_title}", which does not match the selected rule office type.`,
      [{ field: 'officeId', message: 'Office type must match the rule office type.' }]
    );
  }
  return office;
}

/**
 * Rejects any conflicting ACTIVE cross-college rule covering the exact same
 * (form_type_id, office_type_id, applies_to, campus) target.
 */
async function assertNoConflictingActiveRule(
  conn,
  { formTypeId, officeTypeId, appliesTo, campus, excludeScopeId = null }
) {
  const params = [formTypeId, officeTypeId, appliesTo, campus || ''];
  let excludeSql = '';
  if (excludeScopeId !== null) {
    excludeSql = ' AND ccs.scope_id <> ?';
    params.push(Number(excludeScopeId));
  }
  const [[conflict]] = await conn.query(
    `SELECT ccs.scope_id, o.title_en AS office_title, ft.name_en AS form_name, ccs.applies_to, ccs.campus
       FROM cross_college_scope ccs
       JOIN office o ON o.office_id = ccs.office_id
       JOIN form_type ft ON ft.form_type_id = ccs.form_type_id
      WHERE ccs.form_type_id = ?
        AND ccs.office_type_id = ?
        AND ccs.applies_to = ?
        AND COALESCE(ccs.campus, '') = ?
        AND ccs.status = 'ACTIVE'
        ${excludeSql}
      LIMIT 1`,
    params
  );
  if (conflict) {
    const scopeLabel =
      conflict.applies_to === 'ALL_COLLEGES' ? 'all colleges' : `${conflict.campus} campus`;
    throw Errors.conflict(
      ERROR_CODES.CONFLICT,
      `An active routing rule already exists for ${conflict.form_name} (${scopeLabel}) pointing to "${conflict.office_title}". Edit or deactivate it first.`
    );
  }
}

export async function listCrossCollegeScopesEnriched(db = getPool()) {
  const [[rows], [officerCounts], [crossOffices], [officeTypes], [forms], [campuses]] =
    await Promise.all([
      db.query(
        `SELECT ccs.scope_id, ccs.office_id, ccs.form_type_id, ccs.office_type_id,
                ccs.applies_to, ccs.campus, ccs.status,
                o.title_en AS office_title, o.status AS office_status, o.scope_type AS office_scope_type,
                ft.type_code, ft.name_en AS form_name,
                ot.type_code AS office_type_code, ot.default_title_en AS office_type_title
           FROM cross_college_scope ccs
           JOIN office o ON o.office_id = ccs.office_id
           JOIN form_type ft ON ft.form_type_id = ccs.form_type_id
           JOIN office_type ot ON ot.office_type_id = ccs.office_type_id
          ORDER BY (ccs.status = 'ACTIVE') DESC, ft.form_type_id ASC,
                   (ccs.applies_to = 'CAMPUS') DESC, ccs.campus ASC, ccs.scope_id ASC`
      ),
      db.query(
        `SELECT office_id, COUNT(DISTINCT user_id) AS officer_cnt
           FROM v_active_role_assignment
          WHERE is_approving = 1 AND office_id IS NOT NULL
          GROUP BY office_id`
      ),
      db.query(
        `SELECT o.office_id, o.title_en, o.status, o.scope_type, o.office_type_id,
                ot.type_code AS office_type_code, ot.default_title_en AS office_type_title
           FROM office o
           JOIN office_type ot ON ot.office_type_id = o.office_type_id
          WHERE o.scope_type = 'CROSS_COLLEGE'
          ORDER BY (o.status = 'ACTIVE') DESC, o.title_en ASC`
      ),
      db.query(
        'SELECT office_type_id, type_code, default_title_en FROM office_type ORDER BY default_title_en ASC'
      ),
      db.query(
        "SELECT form_type_id, type_code, name_en FROM form_type WHERE status = 'ACTIVE' ORDER BY form_type_id ASC"
      ),
      db.query(
        "SELECT DISTINCT campus FROM college WHERE status = 'ACTIVE' AND campus IS NOT NULL AND TRIM(campus) <> '' ORDER BY campus ASC"
      ),
    ]);

  const officersByOffice = new Map(
    officerCounts.map((r) => [Number(r.office_id), Number(r.officer_cnt || 0)])
  );

  const rules = rows.map((r) => {
    const oid = Number(r.office_id);
    const activeOfficerCount = officersByOffice.get(oid) || 0;
    const warnings = [];
    if (r.office_status !== 'ACTIVE') warnings.push('INACTIVE_OFFICE');
    if (r.office_scope_type !== 'CROSS_COLLEGE') warnings.push('NON_CROSS_COLLEGE_OFFICE');
    if (activeOfficerCount === 0) warnings.push('NO_ACTIVE_OFFICER');

    return {
      scopeId: Number(r.scope_id),
      officeId: oid,
      officeTitle: r.office_title,
      officeStatus: r.office_status,
      officeScopeType: r.office_scope_type,
      formTypeId: Number(r.form_type_id),
      typeCode: r.type_code,
      formName: r.form_name,
      officeTypeId: Number(r.office_type_id),
      officeTypeCode: r.office_type_code,
      officeTypeTitle: r.office_type_title,
      appliesTo: r.applies_to,
      campus: r.campus ?? null,
      status: r.status,
      activeOfficerCount,
      warnings,
    };
  });

  return {
    rules,
    lookups: {
      crossCollegeOffices: crossOffices.map((o) => ({
        officeId: Number(o.office_id),
        title: o.title_en,
        status: o.status,
        officeTypeId: Number(o.office_type_id),
        officeTypeCode: o.office_type_code,
        officeTypeTitle: o.office_type_title,
        activeOfficerCount: officersByOffice.get(Number(o.office_id)) || 0,
      })),
      officeTypes: officeTypes.map((ot) => ({
        officeTypeId: Number(ot.office_type_id),
        typeCode: ot.type_code,
        defaultTitle: ot.default_title_en,
      })),
      forms: forms.map((f) => ({
        formTypeId: Number(f.form_type_id),
        typeCode: f.type_code,
        name: f.name_en,
      })),
      campuses: campuses.map((c) => c.campus),
    },
  };
}

export async function createCrossCollegeRule(
  auth,
  { officeId, officeTypeId, formTypeId, appliesTo, campus = null }
) {
  const cleanCampus = normalizeScopeCampus(appliesTo, campus);
  return withTransaction(async (conn) => {
    const [[form]] = await conn.query(
      "SELECT form_type_id, type_code, name_en FROM form_type WHERE form_type_id = ? AND status = 'ACTIVE' LIMIT 1",
      [formTypeId]
    );
    if (!form) {
      throw Errors.validation('Selected clearance form does not exist or is inactive.', [
        { field: 'formTypeId', message: 'Invalid form.' },
      ]);
    }

    const office = await validateRuleTargetOffice(conn, { officeId, officeTypeId });
    await assertNoConflictingActiveRule(conn, {
      formTypeId,
      officeTypeId,
      appliesTo,
      campus: cleanCampus,
    });

    // If an identical INACTIVE row exists (uq_ccs), reactivate it cleanly instead of failing with ER_DUP_ENTRY
    const [[existingInactive]] = await conn.query(
      `SELECT scope_id, status
         FROM cross_college_scope
        WHERE office_id = ?
          AND form_type_id = ?
          AND office_type_id = ?
          AND applies_to = ?
          AND COALESCE(campus, '') = ?
        LIMIT 1`,
      [officeId, formTypeId, officeTypeId, appliesTo, cleanCampus || '']
    );

    let scopeId;
    if (existingInactive && existingInactive.status === 'INACTIVE') {
      scopeId = Number(existingInactive.scope_id);
      await conn.query("UPDATE cross_college_scope SET status = 'ACTIVE' WHERE scope_id = ?", [
        scopeId,
      ]);
    } else {
      const [ins] = await conn.query(
        `INSERT INTO cross_college_scope (office_id, form_type_id, office_type_id, applies_to, campus, status)
         VALUES (?, ?, ?, ?, ?, 'ACTIVE')`,
        [officeId, formTypeId, officeTypeId, appliesTo, cleanCampus]
      );
      scopeId = Number(ins.insertId);
    }

    const after = {
      scopeId,
      officeId: Number(officeId),
      officeTitle: office.title_en,
      officeTypeId: Number(officeTypeId),
      officeTypeCode: office.office_type_code,
      formTypeId: Number(formTypeId),
      typeCode: form.type_code,
      appliesTo,
      campus: cleanCampus,
      status: 'ACTIVE',
    };

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action: 'CROSS_COLLEGE_RULE_CREATED',
        entityType: 'CROSS_COLLEGE_SCOPE',
        entityId: scopeId,
        detail: { before: null, after },
      },
      { db: conn }
    );

    return after;
  });
}

export async function updateCrossCollegeRule(
  auth,
  scopeId,
  { officeId, officeTypeId, formTypeId, appliesTo, campus = null }
) {
  const cleanCampus = normalizeScopeCampus(appliesTo, campus);
  return withTransaction(async (conn) => {
    const [[existing]] = await conn.query(
      `SELECT ccs.*, o.title_en AS office_title, ft.type_code
         FROM cross_college_scope ccs
         JOIN office o ON o.office_id = ccs.office_id
         JOIN form_type ft ON ft.form_type_id = ccs.form_type_id
        WHERE ccs.scope_id = ?
        FOR UPDATE`,
      [scopeId]
    );
    if (!existing) throw Errors.notFound('Routing rule not found.');

    const [[form]] = await conn.query(
      "SELECT form_type_id, type_code, name_en FROM form_type WHERE form_type_id = ? AND status = 'ACTIVE' LIMIT 1",
      [formTypeId]
    );
    if (!form) {
      throw Errors.validation('Selected clearance form does not exist or is inactive.', [
        { field: 'formTypeId', message: 'Invalid form.' },
      ]);
    }

    const office = await validateRuleTargetOffice(conn, { officeId, officeTypeId });
    if (existing.status === 'ACTIVE') {
      await assertNoConflictingActiveRule(conn, {
        formTypeId,
        officeTypeId,
        appliesTo,
        campus: cleanCampus,
        excludeScopeId: scopeId,
      });
    }

    try {
      await conn.query(
        `UPDATE cross_college_scope
            SET office_id = ?, form_type_id = ?, office_type_id = ?, applies_to = ?, campus = ?
          WHERE scope_id = ?`,
        [officeId, formTypeId, officeTypeId, appliesTo, cleanCampus, scopeId]
      );
    } catch (err) {
      if (err?.code === 'ER_DUP_ENTRY') {
        throw Errors.conflict(
          ERROR_CODES.CONFLICT,
          'A routing rule with the exact same office, form, office type, and campus already exists.'
        );
      }
      throw err;
    }

    const before = {
      scopeId: Number(existing.scope_id),
      officeId: Number(existing.office_id),
      officeTitle: existing.office_title,
      officeTypeId: Number(existing.office_type_id),
      formTypeId: Number(existing.form_type_id),
      typeCode: existing.type_code,
      appliesTo: existing.applies_to,
      campus: existing.campus ?? null,
      status: existing.status,
    };
    const after = {
      scopeId: Number(scopeId),
      officeId: Number(officeId),
      officeTitle: office.title_en,
      officeTypeId: Number(officeTypeId),
      officeTypeCode: office.office_type_code,
      formTypeId: Number(formTypeId),
      typeCode: form.type_code,
      appliesTo,
      campus: cleanCampus,
      status: existing.status,
    };

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action: 'CROSS_COLLEGE_RULE_UPDATED',
        entityType: 'CROSS_COLLEGE_SCOPE',
        entityId: Number(scopeId),
        detail: { before, after },
      },
      { db: conn }
    );

    return after;
  });
}

export async function setCrossCollegeRuleStatus(auth, scopeId, { status }) {
  return withTransaction(async (conn) => {
    const [[existing]] = await conn.query(
      'SELECT * FROM cross_college_scope WHERE scope_id = ? FOR UPDATE',
      [scopeId]
    );
    if (!existing) throw Errors.notFound('Routing rule not found.');

    if (status === 'ACTIVE') {
      await validateRuleTargetOffice(conn, {
        officeId: Number(existing.office_id),
        officeTypeId: Number(existing.office_type_id),
      });
      await assertNoConflictingActiveRule(conn, {
        formTypeId: Number(existing.form_type_id),
        officeTypeId: Number(existing.office_type_id),
        appliesTo: existing.applies_to,
        campus: existing.campus ?? null,
        excludeScopeId: scopeId,
      });
    }

    await conn.query('UPDATE cross_college_scope SET status = ? WHERE scope_id = ?', [
      status,
      scopeId,
    ]);

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action:
          status === 'ACTIVE'
            ? 'CROSS_COLLEGE_RULE_ACTIVATED'
            : 'CROSS_COLLEGE_RULE_DEACTIVATED',
        entityType: 'CROSS_COLLEGE_SCOPE',
        entityId: Number(scopeId),
        detail: {
          before: { status: existing.status },
          after: { status },
        },
      },
      { db: conn }
    );

    return { scopeId: Number(scopeId), status };
  });
}

/**
 * Computes the Form x College coverage grid using the exact same `resolveStageOffice`
 * resolver used during real student submissions.
 */
export async function getCrossCollegeCoverageGrid(db = getPool()) {
  const [[forms], [colleges], [offices], [ccs], [officerCounts]] = await Promise.all([
    db.query(
      `SELECT ft.form_type_id, ft.type_code, ft.name_en, wd.workflow_id, wd.version_no
         FROM form_type ft
         JOIN workflow_definition wd ON wd.form_type_id = ft.form_type_id AND wd.status = 'ACTIVE'
        WHERE ft.status = 'ACTIVE'
        ORDER BY ft.form_type_id ASC`
    ),
    db.query("SELECT college_id, code, name_en, campus FROM college WHERE status = 'ACTIVE' ORDER BY code ASC"),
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

  const formGrids = [];
  for (const form of forms) {
    const [stages] = await db.query(
      `SELECT ws.*, ot.type_code AS office_type_code, ot.default_title_en AS default_office_title,
              ot.is_department_scoped
         FROM workflow_stage ws
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
        WHERE ws.workflow_id = ?
        ORDER BY ws.sequence_no ASC`,
      [form.workflow_id]
    );

    const stageRows = [];
    for (const stage of stages) {
      if (stage.is_department_scoped) continue;
      const cells = colleges.map((col) => {
        const resolved = resolveStageOffice({
          stage,
          formTypeId: form.form_type_id,
          formTypeCode: form.type_code,
          student: {
            college: { collegeId: Number(col.college_id), campus: col.campus || '' },
            departmentId: null,
          },
          offices,
          crossCollegeScopes: ccs,
        });
        const oid = resolved.office ? Number(resolved.office.office_id) : null;
        const activeOfficerCount = oid ? officersByOffice.get(oid) || 0 : 0;
        return {
          collegeId: Number(col.college_id),
          collegeCode: col.code,
          officeId: oid,
          officeTitle: resolved.office ? resolved.office.title_en : null,
          scopeType: resolved.office ? resolved.office.scope_type : null,
          isCrossCollege: Boolean(resolved.office && resolved.office.scope_type === 'CROSS_COLLEGE'),
          matchedScopeId: resolved.matchedScopeId ?? null,
          activeOfficerCount,
          warning: !oid ? 'NO_OFFICE' : activeOfficerCount === 0 ? 'NO_OFFICER' : null,
        };
      });

      stageRows.push({
        stageId: Number(stage.stage_id),
        sequenceNo: Number(stage.sequence_no),
        officeTypeId: Number(stage.office_type_id),
        officeTypeCode: stage.office_type_code,
        stageTitle: stage.title_en || stage.default_office_title,
        conditionType: stage.condition_type,
        cells,
      });
    }

    formGrids.push({
      formTypeId: Number(form.form_type_id),
      typeCode: form.type_code,
      name: form.name_en,
      versionNo: Number(form.version_no),
      stages: stageRows,
    });
  }

  return {
    colleges: colleges.map((c) => ({
      collegeId: Number(c.college_id),
      code: c.code,
      name: c.name_en,
      campus: c.campus ?? null,
    })),
    forms: formGrids,
  };
}

/**
 * Preview (dryRun=true) or apply (dryRun=false) the 4 standard Kennedy Library rules:
 * - Graduate & Lost ID -> ALL_COLLEGES
 * - Undergraduate & Evening -> 6 Kilo campus
 * Refuses if no active cross-college Library office exists (never creates one silently).
 * Shows exact per-college routing changes before applying; never modifies submitted requests.
 */
export async function setupStandardKennedyRules(
  auth,
  { dryRun = true, officeId = null } = {}
) {
  return withTransaction(async (conn) => {
    const [[libOt]] = await conn.query(
      "SELECT office_type_id, type_code, default_title_en FROM office_type WHERE type_code = 'LIBRARY' LIMIT 1"
    );
    if (!libOt) {
      throw Errors.conflict(ERROR_CODES.WORKFLOW_INVALID, 'Library office type is not configured.');
    }
    const libOtId = Number(libOt.office_type_id);

    let kennedyOffice = null;
    if (officeId) {
      kennedyOffice = await validateRuleTargetOffice(conn, {
        officeId: Number(officeId),
        officeTypeId: libOtId,
      });
    } else {
      const [crossLibs] = await conn.query(
        `SELECT office_id, title_en, scope_type, status, office_type_id
           FROM office
          WHERE office_type_id = ? AND scope_type = 'CROSS_COLLEGE' AND status = 'ACTIVE'
          ORDER BY (LOWER(title_en) LIKE '%kennedy%' OR LOWER(title_en) LIKE '%circulation%') DESC,
                   office_id ASC`,
        [libOtId]
      );
      kennedyOffice = crossLibs[0] || null;
    }

    if (!kennedyOffice) {
      throw Errors.conflict(
        ERROR_CODES.WORKFLOW_INVALID,
        'No active cross-college Kennedy Library office exists. Create an active cross-college Library office in Offices first — this setup will not create an office silently.'
      );
    }

    const kennedyId = Number(kennedyOffice.office_id);
    const [[officerRow]] = await conn.query(
      'SELECT COUNT(DISTINCT user_id) AS cnt FROM v_active_role_assignment WHERE office_id = ? AND is_approving = 1',
      [kennedyId]
    );
    const activeOfficerCount = Number(officerRow?.cnt ?? 0);

    const [[forms], [colleges], [offices], [currentCcs]] = await Promise.all([
      conn.query(
        `SELECT ft.form_type_id, ft.type_code, ft.name_en, wd.workflow_id
           FROM form_type ft
           JOIN workflow_definition wd ON wd.form_type_id = ft.form_type_id AND wd.status = 'ACTIVE'
          WHERE ft.status = 'ACTIVE' AND ft.type_code IN ('GRADUATE','LOST_ID','UNDERGRADUATE','EVENING')`
      ),
      dbQueryColleges(conn),
      conn.query("SELECT * FROM office WHERE status = 'ACTIVE'"),
      conn.query("SELECT * FROM cross_college_scope WHERE status = 'ACTIVE'"),
    ]);

    const formByCode = new Map(forms.map((f) => [f.type_code, f]));

    // Build planned rule list & simulated post-apply cross_college_scope list
    const plannedRules = [];
    let simulatedCcs = [...currentCcs];

    for (const spec of STANDARD_KENNEDY_RULES) {
      const form = formByCode.get(spec.formTypeCode);
      if (!form) continue;
      const ftId = Number(form.form_type_id);

      const existingSame = currentCcs.find(
        (c) =>
          Number(c.form_type_id) === ftId &&
          Number(c.office_type_id) === libOtId &&
          c.applies_to === spec.appliesTo &&
          String(c.campus || '') === String(spec.campus || '')
      );

      let action = 'CREATE';
      if (existingSame && Number(existingSame.office_id) === kennedyId) {
        action = 'ALREADY_ACTIVE';
      } else if (existingSame) {
        action = 'REPLACE_CONFLICT';
      }

      plannedRules.push({
        formTypeId: ftId,
        typeCode: form.type_code,
        formName: form.name_en,
        officeId: kennedyId,
        officeTitle: kennedyOffice.title_en,
        officeTypeId: libOtId,
        appliesTo: spec.appliesTo,
        campus: spec.campus,
        action,
      });

      // Update simulatedCcs for before/after college routing impact comparison
      simulatedCcs = simulatedCcs.filter(
        (c) =>
          !(
            Number(c.form_type_id) === ftId &&
            Number(c.office_type_id) === libOtId &&
            c.applies_to === spec.appliesTo &&
            String(c.campus || '') === String(spec.campus || '')
          )
      );
      simulatedCcs.push({
        scope_id: existingSame ? Number(existingSame.scope_id) : 999999,
        office_id: kennedyId,
        form_type_id: ftId,
        office_type_id: libOtId,
        applies_to: spec.appliesTo,
        campus: spec.campus,
        status: 'ACTIVE',
      });
    }

    // Compute exact per-college routing changes using resolveStageOffice
    const affectedColleges = [];
    for (const spec of STANDARD_KENNEDY_RULES) {
      const form = formByCode.get(spec.formTypeCode);
      if (!form) continue;
      const [[libStage]] = await conn.query(
        `SELECT ws.*, ot.type_code AS office_type_code, ot.default_title_en AS default_office_title,
                ot.is_department_scoped
           FROM workflow_stage ws
           JOIN office_type ot ON ot.office_type_id = ws.office_type_id
          WHERE ws.workflow_id = ? AND ot.type_code = 'LIBRARY'
          LIMIT 1`,
        [form.workflow_id]
      );
      if (!libStage) continue;

      for (const col of colleges) {
        const student = {
          college: { collegeId: Number(col.college_id), campus: col.campus || '' },
          departmentId: null,
        };
        const beforeRes = resolveStageOffice({
          stage: libStage,
          formTypeId: form.form_type_id,
          formTypeCode: form.type_code,
          student,
          offices,
          crossCollegeScopes: currentCcs,
        });
        const afterRes = resolveStageOffice({
          stage: libStage,
          formTypeId: form.form_type_id,
          formTypeCode: form.type_code,
          student,
          offices,
          crossCollegeScopes: simulatedCcs,
        });
        const beforeId = beforeRes.office ? Number(beforeRes.office.office_id) : null;
        const afterId = afterRes.office ? Number(afterRes.office.office_id) : null;
        if (beforeId !== afterId) {
          affectedColleges.push({
            formTypeCode: form.type_code,
            formName: form.name_en,
            collegeId: Number(col.college_id),
            collegeCode: col.code,
            collegeName: col.name_en,
            campus: col.campus ?? null,
            beforeOfficeTitle: beforeRes.office ? beforeRes.office.title_en : 'Unassigned',
            afterOfficeTitle: afterRes.office ? afterRes.office.title_en : 'Unassigned',
          });
        }
      }
    }

    const warnings = [];
    if (activeOfficerCount === 0) {
      warnings.push(
        `"${kennedyOffice.title_en}" currently has no active officer assigned. Assign an officer before students submit.`
      );
    }

    if (dryRun) {
      return {
        dryRun: true,
        kennedyOffice: {
          officeId: kennedyId,
          title: kennedyOffice.title_en,
          activeOfficerCount,
        },
        plannedRules,
        affectedColleges,
        warnings,
      };
    }

    // Apply changes in one transaction (deactivating conflicting office rules on same slot, never hard deleting)
    for (const rule of plannedRules) {
      if (rule.action === 'ALREADY_ACTIVE') continue;

      await conn.query(
        `UPDATE cross_college_scope
            SET status = 'INACTIVE'
          WHERE form_type_id = ?
            AND office_type_id = ?
            AND applies_to = ?
            AND COALESCE(campus, '') = ?
            AND status = 'ACTIVE'
            AND office_id <> ?`,
        [rule.formTypeId, libOtId, rule.appliesTo, rule.campus || '', kennedyId]
      );

      const [[existingRow]] = await conn.query(
        `SELECT scope_id
           FROM cross_college_scope
          WHERE office_id = ?
            AND form_type_id = ?
            AND office_type_id = ?
            AND applies_to = ?
            AND COALESCE(campus, '') = ?
          LIMIT 1`,
        [kennedyId, rule.formTypeId, libOtId, rule.appliesTo, rule.campus || '']
      );

      if (existingRow) {
        await conn.query("UPDATE cross_college_scope SET status = 'ACTIVE' WHERE scope_id = ?", [
          Number(existingRow.scope_id),
        ]);
      } else {
        await conn.query(
          `INSERT INTO cross_college_scope (office_id, form_type_id, office_type_id, applies_to, campus, status)
           VALUES (?, ?, ?, ?, ?, 'ACTIVE')`,
          [kennedyId, rule.formTypeId, libOtId, rule.appliesTo, rule.campus]
        );
      }
    }

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        action: 'KENNEDY_STANDARD_RULES_APPLIED',
        entityType: 'CROSS_COLLEGE_SCOPE',
        entityId: kennedyId,
        detail: {
          kennedyOfficeId: kennedyId,
          kennedyOfficeTitle: kennedyOffice.title_en,
          plannedRules,
          affectedColleges,
        },
      },
      { db: conn }
    );

    return {
      dryRun: false,
      kennedyOffice: {
        officeId: kennedyId,
        title: kennedyOffice.title_en,
        activeOfficerCount,
      },
      plannedRules,
      affectedColleges,
      warnings,
    };
  });
}

async function dbQueryColleges(conn) {
  return conn.query(
    "SELECT college_id, code, name_en, campus FROM college WHERE status = 'ACTIVE' ORDER BY code ASC"
  );
}
