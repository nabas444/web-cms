import { getEnv } from '../config/env.js';
import { configService } from '../services/configService.js';
import { generateQrToken, buildVerifyUrl } from '../services/qrService.js';
import { buildCompletionPdfBuffer, persistCompletionPdf } from '../services/pdfService.js';
import { formatFormNoLabel } from '../modules/forms/service.js';

/**
 * Generates and stores the Completion Record PDF + QR token + SHA-256 hash
 * when a request reaches COMPLETED on Registrar final approval (BR-053, BR-061 to BR-063).
 */
export async function generateCompletionRecord(conn, requestId) {
  const [[reqRow]] = await conn.query(
    `SELECT cr.request_id, cr.reference_no, cr.completed_at,
            ft.name_en AS form_name, ft.official_form_no, ft.form_no_status,
            u.full_name AS student_name
       FROM clearance_request cr
       JOIN form_type ft ON ft.form_type_id = cr.form_type_id
       JOIN user_account u ON u.user_id = cr.student_id
      WHERE cr.request_id = ?
      LIMIT 1`,
    [requestId]
  );

  const [approvalRows] = await conn.query(
    `SELECT ct.sequence_no,
            COALESCE(ws.title_en, o.title_en, ot.default_title_en) AS office_title,
            u.full_name AS approver_name,
            ad.decided_at
       FROM clearance_task ct
       JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
       JOIN office_type ot ON ot.office_type_id = ws.office_type_id
       LEFT JOIN office o ON o.office_id = ct.office_id
       JOIN approval_decision ad ON ad.task_id = ct.task_id AND ad.decision_type = 'APPROVED'
       JOIN user_account u ON u.user_id = ad.decided_by
      WHERE ct.request_id = ? AND ct.task_status = 'APPROVED'
      ORDER BY ct.sequence_no`,
    [requestId]
  );

  const templateVersion = (await configService.get('pdf.template_version', { db: conn })) || 'v1';
  const qrToken = generateQrToken();
  const verifyUrl = buildVerifyUrl(qrToken);

  const snapshot = {
    referenceNo: reqRow.reference_no,
    formName: reqRow.form_name,
    formNoLabel: formatFormNoLabel(reqRow.official_form_no, reqRow.form_no_status),
    studentName: reqRow.student_name,
    completedAt: new Date(reqRow.completed_at || Date.now()).toISOString(),
    approvals: approvalRows.map((a) => ({
      sequenceNo: Number(a.sequence_no),
      officeTitle: a.office_title,
      approverName: a.approver_name, // DC-22: full name, never initials
      decidedAt: new Date(a.decided_at).toISOString(),
    })),
  };

  const env = getEnv();
  const storageDriver = env.STORAGE_DRIVER || 'local';
  const { buffer, pdfHash } = await buildCompletionPdfBuffer({ snapshot, verifyUrl });
  const pdfPath = await persistCompletionPdf({ requestId, buffer }, { env, db: conn });

  try {
    await conn.query(
      `INSERT INTO completion_document (request_id, pdf_path, storage_driver, pdf_hash, qr_token, template_version, snapshot)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE pdf_path = VALUES(pdf_path), storage_driver = VALUES(storage_driver), pdf_hash = VALUES(pdf_hash)`,
      [requestId, pdfPath, storageDriver, pdfHash, qrToken, templateVersion, JSON.stringify(snapshot)]
    );
  } catch (err) {
    if (err?.code !== 'ER_BAD_FIELD_ERROR') throw err;
    await conn.query(
      `INSERT INTO completion_document (request_id, pdf_path, pdf_hash, qr_token, template_version, snapshot)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE pdf_path = VALUES(pdf_path), pdf_hash = VALUES(pdf_hash)`,
      [requestId, pdfPath, pdfHash, qrToken, templateVersion, JSON.stringify(snapshot)]
    );
  }

  return { qrToken, verifyUrl, pdfHash, snapshot };
}
