import {
  PAYMENT_CODE,
  PAYMENT_STATUS,
  REQUEST_STATUS,
  VERIFICATION_RESULT,
} from '../config/constants.js';
import { withTransaction } from '../db/tx.js';
import { configService } from '../services/configService.js';
import { saveUploadedFile } from '../services/fileStorage.js';
import { writeAudit } from '../services/auditService.js';
import { writeRequestHistory } from '../services/historyService.js';
import { notifyOfficeOfficers, notifyUser } from '../services/notificationService.js';
import { Errors, ERROR_CODES } from '../utils/errors.js';
import { resumeReturnedTask } from './taskLifecycle.js';

/**
 * Pure validation for Lost ID payment evidence payloads (BR-044, ck_pr_txn, ck_pr_station).
 * Rejects transactionId on WOREDA_POLICE and station on ID_REPLACEMENT.
 */
export function validatePaymentEvidencePayload(paymentCode, body = {}) {
  const details = [];
  if (paymentCode === PAYMENT_CODE.WOREDA_POLICE) {
    if (body.transactionId !== undefined && body.transactionId !== null && String(body.transactionId).trim() !== '') {
      details.push({
        field: 'transactionId',
        message: 'Transaction ID is not allowed on Woreda police cash receipts (ck_pr_txn).',
      });
    }
    if (!body.receiptNo || !String(body.receiptNo).trim()) {
      details.push({ field: 'receiptNo', message: 'Police receipt number is required.' });
    }
    if (!body.receiptDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(body.receiptDate))) {
      details.push({ field: 'receiptDate', message: 'Receipt date (YYYY-MM-DD) is required.' });
    }
    if (!body.station || !String(body.station).trim()) {
      details.push({ field: 'station', message: 'Woreda / Sub-city police station is required.' });
    }
    const amt = Number(body.amountEntered);
    if (!Number.isFinite(amt) || amt <= 0) {
      details.push({ field: 'amountEntered', message: 'Amount paid must be a positive number.' });
    }
  } else if (paymentCode === PAYMENT_CODE.ID_REPLACEMENT) {
    if (body.station !== undefined && body.station !== null && String(body.station).trim() !== '') {
      details.push({
        field: 'station',
        message: 'Police station is not allowed on ID replacement digital payments (ck_pr_station).',
      });
    }
    if (!body.transactionId || !String(body.transactionId).trim()) {
      details.push({ field: 'transactionId', message: 'Bank / digital transaction ID is required.' });
    }
    if (!body.paymentDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(body.paymentDate))) {
      details.push({ field: 'paymentDate', message: 'Payment date (YYYY-MM-DD) is required.' });
    }
    const amt = Number(body.amountEntered);
    if (!Number.isFinite(amt) || amt <= 0) {
      details.push({ field: 'amountEntered', message: 'Amount paid must be a positive number.' });
    }
  } else {
    details.push({ field: 'paymentCode', message: 'Unknown payment code.' });
  }
  return details;
}

/**
 * Pure BR-045 guard: WOREDA_POLICE is verified only by CAMPUS_POLICE;
 * ID_REPLACEMENT is verified only by REGISTRAR. No cross-verification counts.
 */
export function assertOfficerMatchesPayment(paymentCode, officeTypeCode) {
  if (paymentCode === PAYMENT_CODE.WOREDA_POLICE && officeTypeCode !== 'CAMPUS_POLICE') {
    throw Errors.forbidden(
      ERROR_CODES.FORBIDDEN,
      'Only Campus Police may verify the Woreda police receipt.'
    );
  }
  if (paymentCode === PAYMENT_CODE.ID_REPLACEMENT && officeTypeCode !== 'REGISTRAR') {
    throw Errors.forbidden(
      ERROR_CODES.FORBIDDEN,
      'Only the Registrar Office may verify the ID replacement fee.'
    );
  }
}

export function expectedPaymentCodeForOfficeType(officeTypeCode) {
  if (officeTypeCode === 'CAMPUS_POLICE') return PAYMENT_CODE.WOREDA_POLICE;
  if (officeTypeCode === 'REGISTRAR') return PAYMENT_CODE.ID_REPLACEMENT;
  return null;
}

export async function loadLostIdConfig(collegeId, db) {
  const [feeAmount, paymentAccount, instructionsEn, policeFeeHint] = await Promise.all([
    configService.get('lost_id.fee_amount', { collegeId, db }),
    configService.get('lost_id.payment_account', { collegeId, db }),
    configService.get('lost_id.payment_instructions_en', { collegeId, db }),
    configService.get('lost_id.police_fee_hint', { collegeId, db }),
  ]);
  return {
    feeAmount: Number(feeAmount ?? 200),
    paymentAccount: String(paymentAccount ?? 'Sample Bank 1000 0000 0000'),
    instructionsEn: String(
      instructionsEn ?? 'Pay the ID replacement fee digitally and upload the receipt with your transaction ID.'
    ),
    policeFeeHint: String(policeFeeHint ?? '300 ETB (cash, configurable)'),
  };
}

/**
 * Called during LOST_ID draft creation to open Payment 1 (WOREDA_POLICE) in AWAITING_EVIDENCE.
 */
export async function ensureDraftPolicePayment(conn, { requestId, formTypeId, collegeId }) {
  const [[pt]] = await conn.query(
    `SELECT payment_type_id FROM payment_type
      WHERE form_type_id = ? AND payment_code = 'WOREDA_POLICE' LIMIT 1`,
    [formTypeId]
  );
  if (!pt) return null;

  const cfg = await loadLostIdConfig(collegeId, conn);
  const policeAmount = Number(String(cfg.policeFeeHint).match(/\d+(\.\d+)?/)?.[0] ?? 300);

  await conn.query(
    `INSERT INTO payment_record
       (request_id, payment_type_id, payment_code, verification_status, expected_amount, expected_account)
     VALUES (?, ?, 'WOREDA_POLICE', 'AWAITING_EVIDENCE', ?, 'Woreda / Sub-city Police (Cash)')
     ON DUPLICATE KEY UPDATE expected_amount = expected_amount`,
    [requestId, pt.payment_type_id, policeAmount]
  );
  return { paymentCode: PAYMENT_CODE.WOREDA_POLICE, expectedAmount: policeAmount };
}

/**
 * Called during LOST_ID request submit: verifies WOREDA_POLICE evidence + receipt file exist
 * and moves it from AWAITING_EVIDENCE to SUBMITTED.
 */
export async function assertAndMarkPolicePaymentSubmitted(conn, requestId) {
  const [[pr]] = await conn.query(
    `SELECT * FROM payment_record
      WHERE request_id = ? AND payment_code = 'WOREDA_POLICE'
      LIMIT 1`,
    [requestId]
  );
  if (!pr || !pr.receipt_no || !pr.receipt_date || !pr.station || !pr.amount_entered) {
    throw Errors.validation('Upload your Woreda police payment receipt before submitting.', [
      { field: 'WOREDA_POLICE', message: 'Police receipt details and scan are required.' },
    ]);
  }
  const [[fileRow]] = await conn.query(
    `SELECT file_id FROM uploaded_file
      WHERE payment_id = ? AND purpose = 'PAYMENT_EVIDENCE' AND is_current = 1
      LIMIT 1`,
    [pr.payment_id]
  );
  if (!fileRow) {
    throw Errors.validation('Attach a scan or photo of your Woreda police receipt before submitting.', [
      { field: 'WOREDA_POLICE', message: 'Police receipt file is required.' },
    ]);
  }

  await conn.query(
    "UPDATE payment_record SET verification_status = 'SUBMITTED' WHERE payment_id = ?",
    [pr.payment_id]
  );
  await writeRequestHistory(
    {
      requestId,
      eventType: 'PAYMENT_SUBMITTED',
      detail: { paymentCode: PAYMENT_CODE.WOREDA_POLICE, receiptNo: pr.receipt_no },
    },
    { db: conn }
  );
}

/**
 * Called when the Registrar stage becomes PENDING on a LOST_ID request:
 * creates ID_REPLACEMENT in AWAITING_EVIDENCE with snapshotted fee & account (DC-05)
 * and notifies the student (PAYMENT_REQUIRED).
 */
export async function openIdReplacementPayment(
  conn,
  { requestId, formTypeId, collegeId, studentId, referenceNo }
) {
  const [[pt]] = await conn.query(
    `SELECT payment_type_id FROM payment_type
      WHERE form_type_id = ? AND payment_code = 'ID_REPLACEMENT' LIMIT 1`,
    [formTypeId]
  );
  if (!pt) return null;

  const cfg = await loadLostIdConfig(collegeId, conn);
  await conn.query(
    `INSERT INTO payment_record
       (request_id, payment_type_id, payment_code, verification_status, expected_amount, expected_account)
     VALUES (?, ?, 'ID_REPLACEMENT', 'AWAITING_EVIDENCE', ?, ?)
     ON DUPLICATE KEY UPDATE expected_amount = expected_amount`,
    [requestId, pt.payment_type_id, cfg.feeAmount, cfg.paymentAccount]
  );

  await notifyUser(
    {
      userId: studentId,
      requestId,
      type: 'PAYMENT_REQUIRED',
      title: `ID replacement payment required for ${referenceNo}`,
      body: `Campus Police approved your request. Pay ${cfg.feeAmount} ETB to ${cfg.paymentAccount} and upload your transaction ID.`,
      linkPath: `/student/requests/${requestId}/payment/ID_REPLACEMENT`,
    },
    { db: conn }
  );

  return {
    paymentCode: PAYMENT_CODE.ID_REPLACEMENT,
    expectedAmount: cfg.feeAmount,
    expectedAccount: cfg.paymentAccount,
  };
}

/**
 * Student enters or replaces payment evidence (multipart file + text fields).
 * Retains previous files via replaces_file_id + is_current = 0 (FR-071).
 */
export async function submitPaymentEvidence({
  requestId,
  studentId,
  paymentCode,
  payload = {},
  file,
}) {
  if (!file) {
    throw Errors.validation('A receipt image or PDF file is required.', [
      { field: 'file', message: 'Required.' },
    ]);
  }
  const validationErrors = validatePaymentEvidencePayload(paymentCode, payload);
  if (validationErrors.length > 0) {
    throw Errors.validation('Some payment fields need your attention.', validationErrors);
  }

  return withTransaction(async (conn) => {
    const [[reqRow]] = await conn.query(
      `SELECT cr.*, ft.type_code
         FROM clearance_request cr
         JOIN form_type ft ON ft.form_type_id = cr.form_type_id
        WHERE cr.request_id = ? AND cr.student_id = ?
        FOR UPDATE`,
      [requestId, studentId]
    );
    if (!reqRow || reqRow.type_code !== 'LOST_ID') throw Errors.notFound();

    const [[pr]] = await conn.query(
      `SELECT * FROM payment_record
        WHERE request_id = ? AND payment_code = ?
        FOR UPDATE`,
      [requestId, paymentCode]
    );
    if (!pr) {
      throw Errors.conflict(
        ERROR_CODES.PAYMENT_NOT_READY,
        'This payment is not yet open for evidence submission.'
      );
    }

    const isDraftPolice =
      paymentCode === PAYMENT_CODE.WOREDA_POLICE && reqRow.status === REQUEST_STATUS.DRAFT;
    const isReturnedReupload = pr.verification_status === PAYMENT_STATUS.RETURNED;
    const isOpenPayment2 =
      paymentCode === PAYMENT_CODE.ID_REPLACEMENT &&
      pr.verification_status === PAYMENT_STATUS.AWAITING_EVIDENCE;

    if (!isDraftPolice && !isReturnedReupload && !isOpenPayment2) {
      throw Errors.conflict(
        ERROR_CODES.PAYMENT_NOT_READY,
        'Payment evidence cannot be modified in its current state.'
      );
    }

    // Preserve previous file in evidence history (FR-071)
    const [[prevFile]] = await conn.query(
      `SELECT file_id, version_no FROM uploaded_file
        WHERE payment_id = ? AND purpose = 'PAYMENT_EVIDENCE' AND is_current = 1
        ORDER BY version_no DESC LIMIT 1`,
      [pr.payment_id]
    );
    if (prevFile) {
      await conn.query('UPDATE uploaded_file SET is_current = 0 WHERE file_id = ?', [
        prevFile.file_id,
      ]);
    }

    const stored = await saveUploadedFile({
      buffer: file.buffer,
      originalName: file.originalname,
      mimeType: file.mimetype,
      subDir: `payments/${requestId}`,
    });

    const nextVersion = Number(prevFile?.version_no ?? 0) + 1;
    const [fileRes] = await conn.query(
      `INSERT INTO uploaded_file
         (purpose, request_id, payment_id, requirement_key, uploaded_by, original_name,
          stored_path, mime_type, size_bytes, checksum_sha256, version_no, replaces_file_id, is_current)
       VALUES ('PAYMENT_EVIDENCE', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        requestId,
        pr.payment_id,
        paymentCode,
        studentId,
        stored.originalName,
        stored.storedPath,
        stored.mimeType,
        stored.sizeBytes,
        stored.checksumSha256,
        nextVersion,
        prevFile ? prevFile.file_id : null,
      ]
    );

    const nextPaymentStatus = isDraftPolice
      ? PAYMENT_STATUS.AWAITING_EVIDENCE
      : PAYMENT_STATUS.SUBMITTED;
    const nextRound = isReturnedReupload ? Number(pr.round_no) + 1 : Number(pr.round_no);

    if (paymentCode === PAYMENT_CODE.WOREDA_POLICE) {
      await conn.query(
        `UPDATE payment_record
            SET verification_status = ?, receipt_no = ?, receipt_date = ?, station = ?,
                amount_entered = ?, round_no = ?
          WHERE payment_id = ?`,
        [
          nextPaymentStatus,
          String(payload.receiptNo).trim(),
          payload.receiptDate,
          String(payload.station).trim(),
          Number(payload.amountEntered),
          nextRound,
          pr.payment_id,
        ]
      );
    } else {
      await conn.query(
        `UPDATE payment_record
            SET verification_status = ?, transaction_id = ?, payment_date = ?,
                amount_entered = ?, round_no = ?
          WHERE payment_id = ?`,
        [
          nextPaymentStatus,
          String(payload.transactionId).trim(),
          payload.paymentDate,
          Number(payload.amountEntered),
          nextRound,
          pr.payment_id,
        ]
      );
    }

    if (!isDraftPolice) {
      await writeRequestHistory(
        {
          requestId,
          eventType: 'PAYMENT_SUBMITTED',
          actorUserId: studentId,
          detail: { paymentCode, versionNo: nextVersion },
        },
        { db: conn }
      );
    }

    // If re-uploading after a payment return, resume the returned task back to PENDING + IN_REVIEW
    if (isReturnedReupload) {
      const [[returnedTask]] = await conn.query(
        `SELECT ct.*, ws.office_type_id
           FROM clearance_task ct
           JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
          WHERE ct.request_id = ? AND ct.task_status = 'RETURNED'
          LIMIT 1`,
        [requestId]
      );
      if (returnedTask) {
        await resumeReturnedTask(conn, returnedTask);
        await conn.query(
          "UPDATE clearance_request SET status = 'IN_REVIEW', current_task_id = ? WHERE request_id = ?",
          [returnedTask.task_id, requestId]
        );
        await notifyOfficeOfficers(
          {
            officeId: returnedTask.office_id,
            requestId,
            taskId: returnedTask.task_id,
            type: 'RESUBMITTED',
            title: `Payment evidence resubmitted: ${reqRow.reference_no}`,
            body: `Updated ${paymentCode} payment evidence is ready for verification.`,
            linkPath: `/office/tasks/${returnedTask.task_id}`,
          },
          { db: conn }
        );
      }
    } else if (isOpenPayment2) {
      // Notify Registrar office officers that Payment 2 evidence arrived
      const [[regTask]] = await conn.query(
        `SELECT ct.task_id, ct.office_id
           FROM clearance_task ct
           JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
           JOIN office_type ot ON ot.office_type_id = ws.office_type_id
          WHERE ct.request_id = ? AND ot.type_code = 'REGISTRAR'
          LIMIT 1`,
        [requestId]
      );
      if (regTask) {
        await notifyOfficeOfficers(
          {
            officeId: regTask.office_id,
            requestId,
            taskId: regTask.task_id,
            type: 'NEW_TASK',
            title: `ID replacement payment submitted: ${reqRow.reference_no}`,
            body: 'Student uploaded Payment 2 evidence with transaction ID for Registrar verification.',
            linkPath: `/office/tasks/${regTask.task_id}`,
          },
          { db: conn }
        );
      }
    }

    return {
      paymentId: Number(pr.payment_id),
      paymentCode,
      verificationStatus: nextPaymentStatus,
      fileId: Number(fileRes.insertId),
      versionNo: nextVersion,
    };
  });
}

/**
 * Verifies payment and marks it VERIFIED before the engine approves the task (Campus Police / Registrar).
 */
export async function verifyPaymentBeforeApprove(
  conn,
  { task, officerUserId, actorRoleCode, actorTitle, officeId, officeTypeCode }
) {
  const expectedCode = expectedPaymentCodeForOfficeType(officeTypeCode);
  if (!expectedCode) {
    throw Errors.forbidden(ERROR_CODES.FORBIDDEN, 'This office cannot verify payments.');
  }
  assertOfficerMatchesPayment(expectedCode, officeTypeCode);

  const [[pr]] = await conn.query(
    `SELECT * FROM payment_record
      WHERE request_id = ? AND payment_code = ?
      FOR UPDATE`,
    [task.request_id, expectedCode]
  );
  if (!pr || pr.verification_status !== PAYMENT_STATUS.SUBMITTED) {
    throw Errors.conflict(
      ERROR_CODES.PAYMENT_NOT_READY,
      'Payment evidence must be submitted by the student before verification.'
    );
  }

  await conn.query(
    `INSERT INTO payment_verification (payment_id, office_id, verified_by, result)
     VALUES (?, ?, ?, ?)`,
    [pr.payment_id, officeId, officerUserId, VERIFICATION_RESULT.VERIFIED]
  );
  await conn.query(
    "UPDATE payment_record SET verification_status = 'VERIFIED' WHERE payment_id = ?",
    [pr.payment_id]
  );

  await writeRequestHistory(
    {
      requestId: task.request_id,
      eventType: 'PAYMENT_VERIFIED',
      actorUserId: officerUserId,
      officeId,
      taskId: task.task_id,
      detail: { paymentCode: expectedCode },
    },
    { db: conn }
  );
  await writeAudit(
    {
      actorId: officerUserId,
      actorRoleCode,
      actorTitle,
      collegeId: task.college_id,
      action: 'PAYMENT_VERIFIED',
      entityType: 'PAYMENT_RECORD',
      entityId: pr.payment_id,
      requestId: task.request_id,
      detail: { paymentCode: expectedCode },
    },
    { db: conn }
  );
  await notifyUser(
    {
      userId: task.student_id,
      requestId: task.request_id,
      taskId: task.task_id,
      type: 'PAYMENT_RESULT',
      title: `Payment verified for ${task.reference_no}`,
      body: `Your ${expectedCode === PAYMENT_CODE.WOREDA_POLICE ? 'Woreda police receipt' : 'ID replacement payment'} was verified.`,
      linkPath: `/student/requests/${task.request_id}`,
    },
    { db: conn }
  );

  return pr;
}

/**
 * Returns payment evidence (Campus Police for Payment 1, Registrar for Payment 2).
 */
export async function returnPaymentBeforeTaskReturn(
  conn,
  { task, officerUserId, actorRoleCode, actorTitle, officeId, officeTypeCode, reason }
) {
  const expectedCode = expectedPaymentCodeForOfficeType(officeTypeCode);
  if (!expectedCode) {
    throw Errors.forbidden(ERROR_CODES.FORBIDDEN, 'This office cannot return payment evidence.');
  }
  assertOfficerMatchesPayment(expectedCode, officeTypeCode);

  const [[pr]] = await conn.query(
    `SELECT * FROM payment_record
      WHERE request_id = ? AND payment_code = ?
      FOR UPDATE`,
    [task.request_id, expectedCode]
  );
  if (!pr || pr.verification_status !== PAYMENT_STATUS.SUBMITTED) {
    throw Errors.conflict(
      ERROR_CODES.PAYMENT_NOT_READY,
      'Payment evidence is not in SUBMITTED status.'
    );
  }

  await conn.query(
    `INSERT INTO payment_verification (payment_id, office_id, verified_by, result, reason)
     VALUES (?, ?, ?, ?, ?)`,
    [pr.payment_id, officeId, officerUserId, VERIFICATION_RESULT.RETURNED, reason.trim()]
  );
  await conn.query(
    "UPDATE payment_record SET verification_status = 'RETURNED' WHERE payment_id = ?",
    [pr.payment_id]
  );

  await writeRequestHistory(
    {
      requestId: task.request_id,
      eventType: 'PAYMENT_RETURNED',
      actorUserId: officerUserId,
      officeId,
      taskId: task.task_id,
      detail: { paymentCode: expectedCode, reason: reason.trim() },
    },
    { db: conn }
  );
  await writeAudit(
    {
      actorId: officerUserId,
      actorRoleCode,
      actorTitle,
      collegeId: task.college_id,
      action: 'PAYMENT_RETURNED',
      entityType: 'PAYMENT_RECORD',
      entityId: pr.payment_id,
      requestId: task.request_id,
      detail: { paymentCode: expectedCode, reason: reason.trim() },
    },
    { db: conn }
  );
  await notifyUser(
    {
      userId: task.student_id,
      requestId: task.request_id,
      taskId: task.task_id,
      type: 'PAYMENT_RESULT',
      title: `Payment evidence returned for ${task.reference_no}`,
      body: reason.trim(),
      linkPath: `/student/requests/${task.request_id}/payment/${expectedCode}`,
    },
    { db: conn }
  );

  return pr;
}
