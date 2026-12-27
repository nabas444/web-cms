import { ROLE_CODE } from '../../config/constants.js';
import { getPool } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { writeAudit } from '../../services/auditService.js';
import { notifySystemAdmins, notifyUser } from '../../services/notificationService.js';
import {
  assertOfficeNotStranded,
  releaseOfficerOpenTasksToPool,
} from '../../services/officeAssignmentRules.js';
import { revokeAllUserSessions } from '../../services/userSessionService.js';
import { toMysqlDatetime } from '../../utils/dates.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';
import { parsePagination } from '../../utils/pagination.js';

function getCallerCollegeId(auth) {
  const cid = auth.primaryAssignment?.college_id ?? auth.activeAssignment?.collegeId;
  if (!cid) {
    throw Errors.forbidden(
      ERROR_CODES.FORBIDDEN,
      'Your College Administrator account is not scoped to a college.'
    );
  }
  return Number(cid);
}

const PROPOSAL_TYPE_LABELS = {
  USER_DEACTIVATION: 'Account deactivation',
  OFFICE_DEACTIVATION: 'Office deactivation',
  STUDENT_REPORT: 'Student report',
};

function mapProposalRow(r) {
  return {
    proposalId: Number(r.proposal_id),
    proposalType: r.proposal_type,
    proposalTypeLabel: PROPOSAL_TYPE_LABELS[r.proposal_type] || r.proposal_type,
    status: r.status,
    collegeId: Number(r.college_id),
    collegeCode: r.college_code || null,
    collegeName: r.college_name || null,
    targetUserId: r.target_user_id ? Number(r.target_user_id) : null,
    targetUserName: r.target_user_name || null,
    targetUserEmail: r.target_user_email || null,
    targetUserStatus: r.target_user_status || null,
    targetStudentNumber: r.target_student_number || null,
    targetOfficeId: r.target_office_id ? Number(r.target_office_id) : null,
    targetOfficeTitle: r.target_office_title || null,
    targetOfficeStatus: r.target_office_status || null,
    targetOfficeOpenTasks:
      r.target_office_open_tasks !== undefined && r.target_office_open_tasks !== null
        ? Number(r.target_office_open_tasks)
        : null,
    category: r.category || null,
    reason: r.reason,
    proposedBy: Number(r.proposed_by),
    proposedByName: r.proposed_by_name || null,
    proposedByEmail: r.proposed_by_email || null,
    decidedBy: r.decided_by ? Number(r.decided_by) : null,
    decidedByName: r.decided_by_name || null,
    decisionNote: r.decision_note || null,
    decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
  };
}

const BASE_SELECT = `
  SELECT gp.*,
         c.code AS college_code,
         c.name_en AS college_name,
         tu.full_name AS target_user_name,
         tu.university_email AS target_user_email,
         tu.status AS target_user_status,
         sp.student_number AS target_student_number,
         o.title_en AS target_office_title,
         o.status AS target_office_status,
         CASE
           WHEN gp.target_office_id IS NOT NULL THEN (
             SELECT COUNT(*) FROM clearance_task ct
              WHERE ct.office_id = gp.target_office_id
                AND ct.task_status IN ('PENDING','WAITING')
           )
           ELSE NULL
         END AS target_office_open_tasks,
         pu.full_name AS proposed_by_name,
         pu.university_email AS proposed_by_email,
         du.full_name AS decided_by_name
    FROM governance_proposal gp
    JOIN college c ON c.college_id = gp.college_id
    JOIN user_account pu ON pu.user_id = gp.proposed_by
    LEFT JOIN user_account tu ON tu.user_id = gp.target_user_id
    LEFT JOIN student_profile sp ON sp.user_id = gp.target_user_id
    LEFT JOIN office o ON o.office_id = gp.target_office_id
    LEFT JOIN user_account du ON du.user_id = gp.decided_by
`;

/**
 * College Admin: list own college's proposals and student reports.
 */
export async function listCollegeProposals(auth, query = {}) {
  const collegeId = getCallerCollegeId(auth);
  const db = getPool();
  const where = ['gp.college_id = ?'];
  const params = [collegeId];

  if (query.type && ['USER_DEACTIVATION', 'OFFICE_DEACTIVATION', 'STUDENT_REPORT'].includes(query.type)) {
    where.push('gp.proposal_type = ?');
    params.push(query.type);
  }
  if (query.status && ['PENDING', 'APPROVED', 'DECLINED', 'WITHDRAWN'].includes(query.status)) {
    where.push('gp.status = ?');
    params.push(query.status);
  }

  const { page, pageSize, offset } = parsePagination(query, {
    defaultPageSize: 50,
    maxPageSize: 100,
  });

  const [[{ total }], [rows], [[counts]]] = await Promise.all([
    db.query(`SELECT COUNT(*) AS total FROM governance_proposal gp WHERE ${where.join(' AND ')}`, params).then(([r]) => r),
    db.query(
      `${BASE_SELECT}
        WHERE ${where.join(' AND ')}
        ORDER BY gp.status = 'PENDING' DESC, gp.created_at DESC
        LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    ),
    db.query(
      `SELECT SUM(status = 'PENDING') AS pending,
              SUM(status = 'APPROVED') AS approved,
              SUM(status = 'DECLINED') AS declined,
              SUM(proposal_type = 'STUDENT_REPORT') AS studentReports
         FROM governance_proposal
        WHERE college_id = ?`,
      [collegeId]
    ),
  ]);

  return {
    page,
    pageSize,
    total: Number(total ?? 0),
    kpis: {
      pending: Number(counts?.pending ?? 0),
      approved: Number(counts?.approved ?? 0),
      declined: Number(counts?.declined ?? 0),
      studentReports: Number(counts?.studentReports ?? 0),
    },
    items: rows.map(mapProposalRow),
  };
}

/**
 * College Admin: submit a USER_DEACTIVATION, OFFICE_DEACTIVATION, or STUDENT_REPORT proposal.
 * Strictly server-scoped to caller's own college (404 on cross-college target).
 * Concurrency-safe: MySQL UNIQUE KEY uq_gp_pending_target guarantees at most one PENDING
 * proposal per target even under simultaneous requests.
 */
export async function createCollegeProposal(
  auth,
  { proposalType, targetUserId = null, targetOfficeId = null, category = null, reason }
) {
  const collegeId = getCallerCollegeId(auth);
  let targetSummary = '';

  const created = await withTransaction(async (conn) => {
    let resolvedUserId = null;
    let resolvedOfficeId = null;
    let resolvedCategory = proposalType === 'STUDENT_REPORT' ? category : null;

    if (proposalType === 'USER_DEACTIVATION') {
      resolvedUserId = Number(targetUserId);
      if (resolvedUserId === Number(auth.userId)) {
        throw Errors.validation('You cannot propose deactivation of your own account.');
      }
      const [[officer]] = await conn.query(
        `SELECT u.user_id, u.full_name, u.university_email, u.status
           FROM user_account u
          WHERE u.user_id = ?
            AND EXISTS (
              SELECT 1 FROM role_assignment ra
               WHERE ra.user_id = u.user_id
                 AND ra.college_id = ?
                 AND ra.scope_type = 'OFFICE'
            )
            AND NOT EXISTS (
              SELECT 1 FROM role_assignment ra_sys
                JOIN role r_sys ON r_sys.role_id = ra_sys.role_id
               WHERE ra_sys.user_id = u.user_id
                 AND ra_sys.status = 'ACTIVE'
                 AND r_sys.role_code = 'ROLE_SYSTEM_ADMIN'
            )
          LIMIT 1`,
        [resolvedUserId, collegeId]
      );
      if (!officer) {
        throw Errors.notFound('Officer account not found in your college.');
      }
      if (officer.status === 'INACTIVE' || officer.status === 'REMOVED') {
        throw Errors.conflict(ERROR_CODES.CONFLICT, 'This account is already inactive.');
      }
      targetSummary = `${officer.full_name} (${officer.university_email})`;
    } else if (proposalType === 'STUDENT_REPORT') {
      resolvedUserId = Number(targetUserId);
      const [[student]] = await conn.query(
        `SELECT u.user_id, u.full_name, u.university_email, sp.student_number
           FROM user_account u
           JOIN student_profile sp ON sp.user_id = u.user_id
          WHERE u.user_id = ?
            AND sp.college_id = ?
          LIMIT 1`,
        [resolvedUserId, collegeId]
      );
      if (!student) {
        throw Errors.notFound('Student not found in your college.');
      }
      targetSummary = `${student.full_name} (${student.student_number})`;
    } else if (proposalType === 'OFFICE_DEACTIVATION') {
      resolvedOfficeId = Number(targetOfficeId);
      const [[office]] = await conn.query(
        `SELECT office_id, title_en, status
           FROM office
          WHERE office_id = ? AND college_id = ? AND scope_type = 'COLLEGE'
          LIMIT 1`,
        [resolvedOfficeId, collegeId]
      );
      if (!office) {
        throw Errors.notFound('Office not found in your college.');
      }
      if (office.status === 'INACTIVE') {
        throw Errors.conflict(ERROR_CODES.CONFLICT, 'This office is already inactive.');
      }
      targetSummary = office.title_en;
    }

    let proposalId;
    try {
      const [ins] = await conn.query(
        `INSERT INTO governance_proposal
           (proposal_type, status, college_id, target_user_id, target_office_id, category, reason, proposed_by)
         VALUES (?, 'PENDING', ?, ?, ?, ?, ?, ?)`,
        [
          proposalType,
          collegeId,
          resolvedUserId,
          resolvedOfficeId,
          resolvedCategory,
          reason.trim(),
          auth.userId,
        ]
      );
      proposalId = Number(ins.insertId);
    } catch (err) {
      if (err?.code === 'ER_DUP_ENTRY' || err?.errno === 1062) {
        throw Errors.conflict(
          ERROR_CODES.CONFLICT,
          'A pending proposal or report already exists for this target.'
        );
      }
      throw err;
    }

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'PROPOSAL_SUBMITTED',
        entityType: 'GOVERNANCE_PROPOSAL',
        entityId: proposalId,
        detail: {
          proposalType,
          targetUserId: resolvedUserId,
          targetOfficeId: resolvedOfficeId,
          category: resolvedCategory,
          reason: reason.trim(),
        },
      },
      { db: conn }
    );

    const [[row]] = await conn.query(`${BASE_SELECT} WHERE gp.proposal_id = ? LIMIT 1`, [
      proposalId,
    ]);
    return mapProposalRow(row);
  });

  // Notify System Admins (in-app + email) outside the transaction
  try {
    const typeLabel = PROPOSAL_TYPE_LABELS[proposalType] || proposalType;
    await notifySystemAdmins({
      type: 'SYSTEM',
      title: `New ${typeLabel.toLowerCase()}: ${targetSummary}`,
      body: `${created.proposedByName || 'A College Administrator'} (${created.collegeCode || 'College'}) submitted a ${typeLabel.toLowerCase()} for ${targetSummary}. Reason: ${created.reason}`,
      linkPath: '/admin/proposals',
    });
  } catch {
    // Non-fatal: proposal is committed and visible in the inbox
  }

  return created;
}

/**
 * College Admin: withdraw own college's PENDING proposal.
 */
export async function withdrawCollegeProposal(auth, proposalId) {
  const collegeId = getCallerCollegeId(auth);

  return withTransaction(async (conn) => {
    const [[row]] = await conn.query(
      `SELECT proposal_id, proposal_type, status, college_id, target_user_id, target_office_id
         FROM governance_proposal
        WHERE proposal_id = ? AND college_id = ?
        LIMIT 1
        FOR UPDATE`,
      [proposalId, collegeId]
    );
    if (!row) throw Errors.notFound('Proposal not found in your college.');
    if (row.status !== 'PENDING') {
      throw Errors.conflict(
        ERROR_CODES.CONFLICT,
        `Only pending proposals can be withdrawn (current status: ${row.status}).`
      );
    }

    await conn.query(
      "UPDATE governance_proposal SET status = 'WITHDRAWN', decided_at = ? WHERE proposal_id = ?",
      [toMysqlDatetime(new Date()), proposalId]
    );

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId,
        action: 'PROPOSAL_WITHDRAWN',
        entityType: 'GOVERNANCE_PROPOSAL',
        entityId: Number(proposalId),
        detail: {
          proposalType: row.proposal_type,
          targetUserId: row.target_user_id ? Number(row.target_user_id) : null,
          targetOfficeId: row.target_office_id ? Number(row.target_office_id) : null,
          before: { status: 'PENDING' },
          after: { status: 'WITHDRAWN' },
        },
      },
      { db: conn }
    );

    const [[updated]] = await conn.query(`${BASE_SELECT} WHERE gp.proposal_id = ? LIMIT 1`, [
      proposalId,
    ]);
    return mapProposalRow(updated);
  });
}

/**
 * System Admin: lightweight pending count for sidebar badge.
 */
export async function getAdminProposalsSummary() {
  const db = getPool();
  const [[row]] = await db.query(
    `SELECT COUNT(*) AS pendingCount,
            SUM(proposal_type = 'USER_DEACTIVATION') AS userDeactivations,
            SUM(proposal_type = 'OFFICE_DEACTIVATION') AS officeDeactivations,
            SUM(proposal_type = 'STUDENT_REPORT') AS studentReports
       FROM governance_proposal
      WHERE status = 'PENDING'`
  );
  return {
    pendingCount: Number(row?.pendingCount ?? 0),
    byType: {
      USER_DEACTIVATION: Number(row?.userDeactivations ?? 0),
      OFFICE_DEACTIVATION: Number(row?.officeDeactivations ?? 0),
      STUDENT_REPORT: Number(row?.studentReports ?? 0),
    },
  };
}

/**
 * System Admin: list all proposals & student reports with filters and pagination.
 */
export async function listAdminProposals(query = {}) {
  const db = getPool();
  const where = [];
  const params = [];

  if (query.type && ['USER_DEACTIVATION', 'OFFICE_DEACTIVATION', 'STUDENT_REPORT'].includes(query.type)) {
    where.push('gp.proposal_type = ?');
    params.push(query.type);
  }
  if (query.status && ['PENDING', 'APPROVED', 'DECLINED', 'WITHDRAWN'].includes(query.status)) {
    where.push('gp.status = ?');
    params.push(query.status);
  }
  if (query.collegeId && query.collegeId !== 'ALL') {
    where.push('gp.college_id = ?');
    params.push(Number(query.collegeId));
  }
  if (query.q && String(query.q).trim()) {
    const like = `%${String(query.q).trim()}%`;
    where.push(
      '(tu.full_name LIKE ? OR tu.university_email LIKE ? OR sp.student_number LIKE ? OR o.title_en LIKE ? OR gp.reason LIKE ? OR c.name_en LIKE ? OR c.code LIKE ?)'
    );
    params.push(like, like, like, like, like, like, like);
  }

  const page = Math.max(1, Number(query.page || 1));
  const pageSize = Math.min(50, Math.max(1, Number(query.pageSize || 15)));
  const offset = (page - 1) * pageSize;
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [[countRow]] = await db.query(
    `SELECT COUNT(*) AS total
       FROM governance_proposal gp
       JOIN college c ON c.college_id = gp.college_id
       LEFT JOIN user_account tu ON tu.user_id = gp.target_user_id
       LEFT JOIN student_profile sp ON sp.user_id = gp.target_user_id
       LEFT JOIN office o ON o.office_id = gp.target_office_id
      ${whereSql}`,
    params
  );

  const [rows] = await db.query(
    `${BASE_SELECT}
      ${whereSql}
      ORDER BY gp.status = 'PENDING' DESC, gp.created_at DESC
      LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const [[kpisRow]] = await db.query(
    `SELECT SUM(status = 'PENDING') AS pending,
            SUM(status = 'APPROVED') AS approved,
            SUM(status = 'DECLINED') AS declined,
            SUM(proposal_type = 'STUDENT_REPORT' AND status = 'PENDING') AS openStudentReports
       FROM governance_proposal`
  );

  const [colleges] = await db.query(
    "SELECT college_id, code, name_en FROM college WHERE status = 'ACTIVE' ORDER BY code ASC"
  );

  return {
    kpis: {
      pending: Number(kpisRow?.pending ?? 0),
      approved: Number(kpisRow?.approved ?? 0),
      declined: Number(kpisRow?.declined ?? 0),
      openStudentReports: Number(kpisRow?.openStudentReports ?? 0),
    },
    colleges: colleges.map((c) => ({
      collegeId: Number(c.college_id),
      code: c.code,
      name: c.name_en,
    })),
    total: Number(countRow?.total ?? 0),
    page,
    pageSize,
    items: rows.map(mapProposalRow),
  };
}

/**
 * System Admin: fetch single proposal detail.
 */
export async function getAdminProposalDetail(proposalId) {
  const db = getPool();
  const [[row]] = await db.query(`${BASE_SELECT} WHERE gp.proposal_id = ? LIMIT 1`, [proposalId]);
  if (!row) throw Errors.notFound('Proposal not found.');
  return mapProposalRow(row);
}

/**
 * System Admin: approve or decline a PENDING proposal in one atomic transaction.
 */
export async function decideAdminProposal(auth, proposalId, { decision, note = null }) {
  const cleanNote = note ? String(note).trim() : null;

  const result = await withTransaction(async (conn) => {
    const [[row]] = await conn.query(
      `SELECT gp.*
         FROM governance_proposal gp
        WHERE gp.proposal_id = ?
        LIMIT 1
        FOR UPDATE`,
      [proposalId]
    );
    if (!row) throw Errors.notFound('Proposal not found.');
    if (row.status !== 'PENDING') {
      throw Errors.conflict(
        ERROR_CODES.CONFLICT,
        `This item has already been ${row.status.toLowerCase()}.`
      );
    }

    const nowSql = toMysqlDatetime(new Date());

    if (decision === 'APPROVED') {
      if (row.proposal_type === 'USER_DEACTIVATION') {
        const targetUserId = Number(row.target_user_id);
        if (targetUserId === Number(auth.userId)) {
          throw Errors.conflict(ERROR_CODES.CONFLICT, 'You cannot deactivate your own account.');
        }

        const [[targetUser]] = await conn.query(
          'SELECT user_id, university_email, full_name, status FROM user_account WHERE user_id = ? LIMIT 1 FOR UPDATE',
          [targetUserId]
        );
        if (!targetUser) throw Errors.notFound('Target user not found.');

        // Guard: never deactivate the last active System Admin
        const [[sysRole]] = await conn.query(
          `SELECT COUNT(*) AS cnt
             FROM role_assignment ra
             JOIN role r ON r.role_id = ra.role_id
            WHERE ra.user_id = ? AND ra.status = 'ACTIVE' AND r.role_code = ?`,
          [targetUserId, ROLE_CODE.SYSTEM_ADMIN]
        );
        if (Number(sysRole?.cnt ?? 0) > 0) {
          const [[otherAdmins]] = await conn.query(
            `SELECT COUNT(DISTINCT ra.user_id) AS cnt
               FROM role_assignment ra
               JOIN role r ON r.role_id = ra.role_id
               JOIN user_account u ON u.user_id = ra.user_id
              WHERE r.role_code = ? AND ra.status = 'ACTIVE' AND u.status = 'ACTIVE' AND ra.user_id <> ?`,
            [ROLE_CODE.SYSTEM_ADMIN, targetUserId]
          );
          if (Number(otherAdmins?.cnt ?? 0) === 0) {
            throw Errors.conflict(
              ERROR_CODES.CONFLICT,
              'Cannot deactivate the last active System Administrator.'
            );
          }
        }

        // Strand guard on every active office this user holds
        const [activeOffices] = await conn.query(
          `SELECT DISTINCT office_id
             FROM role_assignment
            WHERE user_id = ? AND status = 'ACTIVE' AND office_id IS NOT NULL`,
          [targetUserId]
        );
        for (const oRow of activeOffices) {
          await assertOfficeNotStranded(conn, Number(oRow.office_id), {
            excludingUserId: targetUserId,
          });
        }

        // Release any open tasks directly assigned to this officer back to the office pool
        const releasedTasks = await releaseOfficerOpenTasksToPool(conn, { userId: targetUserId });

        await conn.query(
          `UPDATE user_account
              SET status = 'INACTIVE',
                  sessions_revoked_before = ?
            WHERE user_id = ?`,
          [nowSql, targetUserId]
        );
        await conn.query(
          "UPDATE role_assignment SET status = 'INACTIVE' WHERE user_id = ? AND status = 'ACTIVE'",
          [targetUserId]
        );
        await revokeAllUserSessions(targetUserId, {
          db: conn,
          reason: 'Account deactivated via approved proposal',
        });

        await writeAudit(
          {
            actorId: auth.userId,
            actorRoleCode: auth.primaryRoleCode,
            collegeId: Number(row.college_id),
            action: 'USER_STATUS_CHANGED',
            entityType: 'USER_ACCOUNT',
            entityId: targetUserId,
            detail: {
              proposalId: Number(proposalId),
              email: targetUser.university_email,
              before: { status: targetUser.status },
              after: { status: 'INACTIVE' },
              reason: cleanNote || row.reason,
              releasedTasksToPool: releasedTasks,
            },
          },
          { db: conn }
        );
      } else if (row.proposal_type === 'OFFICE_DEACTIVATION') {
        const targetOfficeId = Number(row.target_office_id);
        const [[office]] = await conn.query(
          'SELECT office_id, college_id, title_en, status, is_locked_by_admin FROM office WHERE office_id = ? LIMIT 1 FOR UPDATE',
          [targetOfficeId]
        );
        if (!office) throw Errors.notFound('Target office not found.');

        const [[openRow]] = await conn.query(
          "SELECT COUNT(*) AS cnt FROM clearance_task WHERE office_id = ? AND task_status IN ('PENDING','WAITING')",
          [targetOfficeId]
        );
        if (Number(openRow?.cnt ?? 0) > 0) {
          throw Errors.conflict(
            ERROR_CODES.OFFICE_HAS_OPEN_TASKS,
            'Cannot approve office deactivation while open clearance tasks remain in this office. Complete or reassign those tasks first.'
          );
        }

        const reasonText = (cleanNote || row.reason || 'Approved deactivation proposal').slice(0, 255);
        await conn.query(
          "UPDATE office SET status = 'INACTIVE', is_locked_by_admin = 1, deactivated_by = ?, deactivated_reason = ? WHERE office_id = ?",
          [auth.userId, reasonText, targetOfficeId]
        );

        await writeAudit(
          {
            actorId: auth.userId,
            actorRoleCode: auth.primaryRoleCode,
            collegeId: office.college_id ? Number(office.college_id) : null,
            action: 'OFFICE_DEACTIVATED',
            entityType: 'OFFICE',
            entityId: targetOfficeId,
            detail: {
              proposalId: Number(proposalId),
              reason: reasonText,
              before: {
                title: office.title_en,
                status: office.status,
                isLockedByAdmin: Boolean(office.is_locked_by_admin),
              },
              after: {
                title: office.title_en,
                status: 'INACTIVE',
                isLockedByAdmin: true,
                deactivatedReason: reasonText,
              },
            },
          },
          { db: conn }
        );
      }
      // STUDENT_REPORT: approving marks it resolved/acknowledged without silently mutating student data
    }

    await conn.query(
      `UPDATE governance_proposal
          SET status = ?,
              decided_by = ?,
              decision_note = ?,
              decided_at = ?
        WHERE proposal_id = ?`,
      [decision, auth.userId, cleanNote, nowSql, proposalId]
    );

    await writeAudit(
      {
        actorId: auth.userId,
        actorRoleCode: auth.primaryRoleCode,
        collegeId: Number(row.college_id),
        action: decision === 'APPROVED' ? 'PROPOSAL_APPROVED' : 'PROPOSAL_DECLINED',
        entityType: 'GOVERNANCE_PROPOSAL',
        entityId: Number(proposalId),
        detail: {
          proposalType: row.proposal_type,
          targetUserId: row.target_user_id ? Number(row.target_user_id) : null,
          targetOfficeId: row.target_office_id ? Number(row.target_office_id) : null,
          before: { status: 'PENDING' },
          after: { status: decision, decisionNote: cleanNote },
        },
      },
      { db: conn }
    );

    const [[updated]] = await conn.query(`${BASE_SELECT} WHERE gp.proposal_id = ? LIMIT 1`, [
      proposalId,
    ]);
    return mapProposalRow(updated);
  });

  // Notify the proposing College Admin (in-app + email) outside the transaction
  try {
    const typeLabel = PROPOSAL_TYPE_LABELS[result.proposalType] || result.proposalType;
    const statusWord = decision === 'APPROVED' ? 'approved' : 'declined';
    const targetName =
      result.targetUserName || result.targetOfficeTitle || `#${result.proposalId}`;
    await notifyUser({
      userId: result.proposedBy,
      type: 'SYSTEM',
      title: `${typeLabel} ${statusWord}: ${targetName}`,
      body: cleanNote
        ? `Your ${typeLabel.toLowerCase()} for ${targetName} was ${statusWord}. Note: ${cleanNote}`
        : `Your ${typeLabel.toLowerCase()} for ${targetName} was ${statusWord} by the System Administrator.`,
      linkPath: '/college/proposals',
    });
  } catch {
    // Non-fatal
  }

  return result;
}
