import { parse } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import {
  MODALITY,
  ROLE_CODE,
  SPONSORSHIP_STATUS,
  STUDY_LEVEL,
} from '../config/constants.js';
import { assertNoStudentStaffConflict } from './sessionService.js';
import { withTransaction } from '../db/tx.js';
import { writeAudit } from './auditService.js';
import { relativeDate, toMysqlDatetime } from '../utils/dates.js';
import { Errors, ERROR_CODES } from '../utils/errors.js';

const VALID_ACADEMIC_STATUS = new Set(['ACTIVE', 'DROPPED', 'WITHDRAWN', 'GRADUATED', 'LEFT']);
const VALID_SPONSORSHIP = new Set(Object.values(SPONSORSHIP_STATUS));
const VALID_LEVEL = new Set(Object.values(STUDY_LEVEL));
const VALID_MODALITY = new Set(Object.values(MODALITY));

function normalizeXlsxCell(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if (val.text !== undefined) return String(val.text).trim();
    if (val.result !== undefined) return String(val.result).trim();
    if (Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text || '').join('').trim();
    }
  }
  return String(val).trim();
}

async function parseXlsxRecords(buffer) {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch (err) {
    throw Errors.validation('XLSX spreadsheet could not be parsed.', [
      { field: 'file', message: err.message },
    ]);
  }
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount < 1) {
    throw Errors.validation('XLSX spreadsheet is empty.');
  }
  const headerRow = sheet.getRow(1);
  const colIndexes = [];
  headerRow.eachCell((cell, colNumber) => {
    const name = normalizeXlsxCell(cell.value);
    if (name) colIndexes.push({ colNumber, name });
  });
  const records = [];
  for (let r = 2; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    const obj = {};
    let hasAnyValue = false;
    for (const { colNumber, name } of colIndexes) {
      const val = normalizeXlsxCell(row.getCell(colNumber).value);
      obj[name] = val;
      if (val !== '') hasAnyValue = true;
    }
    if (hasAnyValue) records.push(obj);
  }
  return records;
}

export function validateDataImportRecords(dataset, records, { allowedDomain = 'aau.edu.et' } = {}) {
  const validRows = [];
  const errors = [];
  const seenKeys = new Set();
  const seenEmails = new Set();

  records.forEach((raw, idx) => {
    const rowNo = idx + 2; // header is row 1
    if (dataset === 'COLLEGES') {
      const code = String(raw.code || '').trim().toUpperCase();
      const nameEn = String(raw.name_en || raw.name || '').trim();
      const campus = String(raw.campus || '').trim();
      if (!code) errors.push({ rowNo, fieldName: 'code', message: 'College code is required.' });
      else if (seenKeys.has(code)) errors.push({ rowNo, fieldName: 'code', message: 'Duplicate college code in file.' });
      else if (!nameEn) errors.push({ rowNo, fieldName: 'name_en', message: 'College name is required.' });
      else if (!campus) errors.push({ rowNo, fieldName: 'campus', message: 'Campus is required.' });
      else {
        seenKeys.add(code);
        validRows.push({ rowNo, code, nameEn, campus });
      }
      return;
    }

    if (dataset === 'DEPARTMENTS') {
      const collegeCode = String(raw.college_code || '').trim().toUpperCase();
      const nameEn = String(raw.name_en || raw.name || '').trim();
      const deptKey = `${collegeCode}:${nameEn.toLowerCase()}`;
      if (!collegeCode) errors.push({ rowNo, fieldName: 'college_code', message: 'college_code is required.' });
      else if (!nameEn) errors.push({ rowNo, fieldName: 'name_en', message: 'Department name is required.' });
      else if (seenKeys.has(deptKey)) {
        errors.push({ rowNo, fieldName: 'name_en', message: 'Duplicate department in file for this college.' });
      } else {
        seenKeys.add(deptKey);
        validRows.push({ rowNo, collegeCode, nameEn });
      }
      return;
    }

    if (dataset === 'PROGRAMS') {
      const collegeCode = String(raw.college_code || '').trim().toUpperCase();
      const nameEn = String(raw.name_en || raw.name || '').trim();
      const level = String(raw.level || 'UNDERGRADUATE').trim().toUpperCase();
      const modality = String(raw.modality || 'REGULAR').trim().toUpperCase();
      const progKey = `${collegeCode}:${nameEn.toLowerCase()}:${level}:${modality}`;
      if (!collegeCode || !nameEn) {
        errors.push({ rowNo, fieldName: 'name_en', message: 'college_code and name_en are required.' });
      } else if (!VALID_LEVEL.has(level)) {
        errors.push({ rowNo, fieldName: 'level', message: 'Invalid level (UNDERGRADUATE or GRADUATE).' });
      } else if (!VALID_MODALITY.has(modality)) {
        errors.push({ rowNo, fieldName: 'modality', message: 'Invalid modality (REGULAR or EVENING).' });
      } else if (seenKeys.has(progKey)) {
        errors.push({ rowNo, fieldName: 'name_en', message: 'Duplicate program (college, name, level, modality) in file.' });
      } else {
        seenKeys.add(progKey);
        validRows.push({
          rowNo,
          collegeCode,
          departmentName: String(raw.department_name || '').trim() || null,
          nameEn,
          level,
          modality,
          track: String(raw.track || '').trim() || null,
        });
      }
      return;
    }

    if (dataset === 'STUDENTS') {
      const email = String(raw.university_email || raw.email || '').trim().toLowerCase();
      const fullName = String(raw.full_name || '').trim();
      const studentNumber = String(raw.student_number || '').trim();
      const collegeCode = String(raw.college_code || '').trim().toUpperCase();
      const programName = String(raw.program_name || raw.program || '').trim();
      const level = String(raw.level || 'UNDERGRADUATE').trim().toUpperCase();
      const modality = String(raw.modality || 'REGULAR').trim().toUpperCase();
      const sponsorship = String(raw.sponsorship_status || 'GOVERNMENT_SPONSORED')
        .trim()
        .toUpperCase();
      const academicStatus = String(raw.academic_status || 'ACTIVE').trim().toUpperCase();

      if (!email || !email.endsWith(`@${allowedDomain}`)) {
        errors.push({ rowNo, fieldName: 'university_email', message: `Domain not allowed (must be @${allowedDomain}).` });
      } else if (seenEmails.has(email)) {
        errors.push({ rowNo, fieldName: 'university_email', message: 'Duplicate university_email in file.' });
      } else if (!fullName) {
        errors.push({ rowNo, fieldName: 'full_name', message: 'full_name is required.' });
      } else if (!studentNumber) {
        errors.push({ rowNo, fieldName: 'student_number', message: 'student_number is required.' });
      } else if (seenKeys.has(studentNumber)) {
        errors.push({ rowNo, fieldName: 'student_number', message: 'Duplicate student_number in file.' });
      } else if (!collegeCode || !programName) {
        errors.push({ rowNo, fieldName: 'college_code', message: 'college_code and program_name are required.' });
      } else if (!VALID_LEVEL.has(level) || !VALID_MODALITY.has(modality)) {
        errors.push({ rowNo, fieldName: 'level', message: 'Invalid level or modality.' });
      } else if (!VALID_SPONSORSHIP.has(sponsorship)) {
        errors.push({ rowNo, fieldName: 'sponsorship_status', message: 'Invalid sponsorship_status.' });
      } else if (!VALID_ACADEMIC_STATUS.has(academicStatus)) {
        errors.push({ rowNo, fieldName: 'academic_status', message: 'Invalid academic_status.' });
      } else {
        seenKeys.add(studentNumber);
        seenEmails.add(email);
        validRows.push({
          rowNo,
          email,
          fullName,
          studentNumber,
          collegeCode,
          departmentName: String(raw.department_name || '').trim() || null,
          programName,
          level,
          modality,
          sponsorshipStatus: sponsorship,
          isForeign: sponsorship === SPONSORSHIP_STATUS.FOREIGN ? 1 : 0, // FR-053
          academicStatus,
          yearClass: raw.year_class ? Number(raw.year_class) : null,
          semester: raw.semester ? Number(raw.semester) : null,
        });
      }
    }
  });

  return {
    totalRows: records.length,
    validRows,
    errors,
  };
}

/**
 * Pure CSV parser and validator for System Admin Data Import (SA-20, FR-053, BR-052).
 * Never imports Express.
 */
export function parseAndValidateCsv(dataset, csvText, { allowedDomain = 'aau.edu.et' } = {}) {
  let records;
  try {
    records = parse(String(csvText || ''), {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      bom: true,
    });
  } catch (err) {
    throw Errors.validation('CSV file could not be parsed.', [
      { field: 'file', message: err.message },
    ]);
  }
  return validateDataImportRecords(dataset, records, { allowedDomain });
}

export async function createValidatedImportBatch({
  dataset,
  fileName,
  csvText = null,
  buffer = null,
  userId,
}) {
  const lowerName = String(fileName || '').trim().toLowerCase();
  let parsed;
  if (lowerName.endsWith('.xlsx') && buffer) {
    const records = await parseXlsxRecords(buffer);
    parsed = validateDataImportRecords(dataset, records);
  } else {
    const text = csvText !== null && csvText !== undefined ? csvText : buffer ? buffer.toString('utf8') : '';
    parsed = parseAndValidateCsv(dataset, text);
  }

  const result = await withTransaction(async (conn) => {
    // Check referential integrity against current database state so no row is silently skipped at commit
    const dbValidatedRows = [];
    const allErrors = [...parsed.errors];

    if (dataset === 'COLLEGES') {
      dbValidatedRows.push(...parsed.validRows);
    } else {
      const [colRows] = await conn.query('SELECT college_id, code FROM college');
      const collegeIdByCode = new Map(colRows.map((c) => [String(c.code).toUpperCase(), Number(c.college_id)]));

      if (dataset === 'DEPARTMENTS') {
        for (const r of parsed.validRows) {
          if (!collegeIdByCode.has(r.collegeCode)) {
            allErrors.push({
              rowNo: r.rowNo,
              fieldName: 'college_code',
              message: `Unknown college code "${r.collegeCode}". Import colleges first.`,
            });
          } else {
            dbValidatedRows.push(r);
          }
        }
      } else if (dataset === 'PROGRAMS') {
        const [deptRows] = await conn.query('SELECT department_id, college_id, name_en FROM department');
        const deptSet = new Set(
          deptRows.map((d) => `${Number(d.college_id)}:${String(d.name_en).trim().toLowerCase()}`)
        );
        for (const r of parsed.validRows) {
          const cid = collegeIdByCode.get(r.collegeCode);
          if (!cid) {
            allErrors.push({
              rowNo: r.rowNo,
              fieldName: 'college_code',
              message: `Unknown college code "${r.collegeCode}". Import colleges first.`,
            });
            continue;
          }
          if (r.departmentName && !deptSet.has(`${cid}:${r.departmentName.toLowerCase()}`)) {
            allErrors.push({
              rowNo: r.rowNo,
              fieldName: 'department_name',
              message: `Unknown department "${r.departmentName}" in college ${r.collegeCode}. Import departments first.`,
            });
            continue;
          }
          dbValidatedRows.push(r);
        }
      } else if (dataset === 'STUDENTS') {
        const [progRows] = await conn.query(
          'SELECT program_id, college_id, name_en, level, modality FROM program'
        );
        const progSet = new Set(
          progRows.map(
            (p) =>
              `${Number(p.college_id)}:${String(p.name_en).trim().toLowerCase()}:${String(p.level).toUpperCase()}:${String(p.modality).toUpperCase()}`
          )
        );
        const [staffRows] = await conn.query(
          `SELECT DISTINCT LOWER(u.university_email) AS email
             FROM user_account u
             JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
             JOIN role r ON r.role_id = ra.role_id
            WHERE r.role_code <> 'ROLE_STUDENT'`
        );
        const staffEmails = new Set(staffRows.map((s) => s.email));
        const [stuNumRows] = await conn.query(
          `SELECT sp.student_number, LOWER(u.university_email) AS email
             FROM student_profile sp
             JOIN user_account u ON u.user_id = sp.user_id`
        );
        const ownerByStudentNumber = new Map(
          stuNumRows.map((s) => [String(s.student_number), s.email])
        );

        for (const r of parsed.validRows) {
          const cid = collegeIdByCode.get(r.collegeCode);
          if (!cid) {
            allErrors.push({
              rowNo: r.rowNo,
              fieldName: 'college_code',
              message: `Unknown college code "${r.collegeCode}".`,
            });
            continue;
          }
          const progKey = `${cid}:${r.programName.toLowerCase()}:${r.level}:${r.modality}`;
          if (!progSet.has(progKey)) {
            allErrors.push({
              rowNo: r.rowNo,
              fieldName: 'program_name',
              message: `Unknown program "${r.programName}" (${r.level}, ${r.modality}) in college ${r.collegeCode}.`,
            });
            continue;
          }
          if (staffEmails.has(r.email)) {
            allErrors.push({
              rowNo: r.rowNo,
              fieldName: 'university_email',
              message: `Email "${r.email}" belongs to a staff or administrator account and cannot be imported as a student.`,
            });
            continue;
          }
          const ownerEmail = ownerByStudentNumber.get(r.studentNumber);
          if (ownerEmail && ownerEmail !== r.email) {
            allErrors.push({
              rowNo: r.rowNo,
              fieldName: 'student_number',
              message: `Student ID "${r.studentNumber}" already belongs to another account.`,
            });
            continue;
          }
          dbValidatedRows.push(r);
        }
      }
    }

    allErrors.sort((a, b) => a.rowNo - b.rowNo);
    const stagedPayload = JSON.stringify({ dataset, validRows: dbValidatedRows });

    const [ins] = await conn.query(
      `INSERT INTO import_batch (dataset, file_name, status, total_rows, valid_rows, error_rows, staged_payload, imported_by)
       VALUES (?, ?, 'VALIDATED', ?, ?, ?, ?, ?)`,
      [
        dataset,
        fileName,
        parsed.totalRows,
        dbValidatedRows.length,
        allErrors.length,
        stagedPayload,
        userId,
      ]
    );
    const id = Number(ins.insertId);
    for (const err of allErrors) {
      await conn.query(
        `INSERT INTO import_row_error (batch_id, row_no, field_name, message)
         VALUES (?, ?, ?, ?)`,
        [id, err.rowNo, err.fieldName, err.message]
      );
    }
    return { id, validCount: dbValidatedRows.length, errors: allErrors };
  });

  return {
    batchId: result.id,
    dataset,
    fileName,
    status: 'VALIDATED',
    totalRows: parsed.totalRows,
    validRows: result.validCount,
    errorRows: result.errors.length,
    errors: result.errors,
  };
}

export async function commitImportBatch(batchId, { actorId, actorRoleCode }) {
  return withTransaction(async (conn) => {
    const [[batch]] = await conn.query(
      'SELECT * FROM import_batch WHERE batch_id = ? FOR UPDATE',
      [batchId]
    );
    if (!batch || batch.status !== 'VALIDATED' || !batch.staged_payload) {
      throw Errors.conflict(
        ERROR_CODES.IMPORT_NOT_VALID,
        'Import batch payload expired or already committed. Please re-upload the CSV.'
      );
    }

    let cached;
    try {
      cached =
        typeof batch.staged_payload === 'string'
          ? JSON.parse(batch.staged_payload)
          : batch.staged_payload;
    } catch {
      throw Errors.conflict(
        ERROR_CODES.IMPORT_NOT_VALID,
        'Import batch payload could not be read. Please re-upload the CSV.'
      );
    }
    if (!cached || !Array.isArray(cached.validRows)) {
      throw Errors.conflict(
        ERROR_CODES.IMPORT_NOT_VALID,
        'Import batch payload expired or already committed. Please re-upload the CSV.'
      );
    }

    let committed = 0;
    const { dataset, validRows } = cached;

    if (dataset === 'COLLEGES') {
      for (const r of validRows) {
        await conn.query(
          `INSERT INTO college (code, name_en, campus, status)
           VALUES (?, ?, ?, 'ACTIVE')
           ON DUPLICATE KEY UPDATE name_en = VALUES(name_en), campus = VALUES(campus)`,
          [r.code, r.nameEn, r.campus]
        );
        committed += 1;
      }
    } else if (dataset === 'DEPARTMENTS') {
      for (const r of validRows) {
        const [[col]] = await conn.query('SELECT college_id FROM college WHERE code = ? LIMIT 1', [
          r.collegeCode,
        ]);
        if (!col) continue;
        await conn.query(
          `INSERT INTO department (college_id, name_en, status)
           VALUES (?, ?, 'ACTIVE')
           ON DUPLICATE KEY UPDATE status = 'ACTIVE'`,
          [col.college_id, r.nameEn]
        );
        committed += 1;
      }
    } else if (dataset === 'PROGRAMS') {
      for (const r of validRows) {
        const [[col]] = await conn.query('SELECT college_id FROM college WHERE code = ? LIMIT 1', [
          r.collegeCode,
        ]);
        if (!col) continue;
        let deptId = null;
        if (r.departmentName) {
          const [[d]] = await conn.query(
            'SELECT department_id FROM department WHERE college_id = ? AND name_en = ? LIMIT 1',
            [col.college_id, r.departmentName]
          );
          deptId = d?.department_id ?? null;
        }
        await conn.query(
          `INSERT INTO program (college_id, department_id, name_en, level, modality, track, status)
           VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE')
           ON DUPLICATE KEY UPDATE
             department_id = COALESCE(VALUES(department_id), department_id),
             track = COALESCE(VALUES(track), track),
             status = 'ACTIVE'`,
          [col.college_id, deptId, r.nameEn, r.level, r.modality, r.track]
        );
        committed += 1;
      }
    } else if (dataset === 'STUDENTS') {
      const [[studentRole]] = await conn.query(
        "SELECT role_id FROM role WHERE role_code = 'ROLE_STUDENT' LIMIT 1"
      );
      for (const r of validRows) {
        const [[col]] = await conn.query('SELECT college_id FROM college WHERE code = ? LIMIT 1', [
          r.collegeCode,
        ]);
        if (!col) continue;
        const [[prog]] = await conn.query(
          'SELECT program_id, department_id FROM program WHERE college_id = ? AND name_en = ? AND level = ? AND modality = ? LIMIT 1',
          [col.college_id, r.programName, r.level, r.modality]
        );
        if (!prog) continue;

        await conn.query(
          `INSERT INTO user_account (university_email, full_name, status, language)
           VALUES (?, ?, 'ACTIVE', 'en')
           ON DUPLICATE KEY UPDATE full_name = VALUES(full_name)`,
          [r.email, r.fullName]
        );
        const [[uRow]] = await conn.query(
          'SELECT user_id FROM user_account WHERE university_email = ? LIMIT 1',
          [r.email]
        );
        const [existingRoles] = await conn.query(
          `SELECT r.role_code
             FROM role_assignment ra
             JOIN role r ON r.role_id = ra.role_id
            WHERE ra.user_id = ? AND ra.status = 'ACTIVE'`,
          [uRow.user_id]
        );
        assertNoStudentStaffConflict(
          existingRoles.map((row) => row.role_code),
          ROLE_CODE.STUDENT
        );

        await conn.query(
          `INSERT INTO student_profile
             (user_id, student_number, college_id, program_id, department_id, modality, level,
              is_foreign, sponsorship_status, academic_status, year_class, semester, import_batch_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             sponsorship_status = VALUES(sponsorship_status),
             is_foreign = VALUES(is_foreign),
             academic_status = VALUES(academic_status),
             import_batch_id = VALUES(import_batch_id)`,
          [
            uRow.user_id,
            r.studentNumber,
            col.college_id,
            prog.program_id,
            prog.department_id,
            r.modality,
            r.level,
            r.isForeign,
            r.sponsorshipStatus,
            r.academicStatus,
            r.yearClass,
            r.semester,
            batchId,
          ]
        );
        if (studentRole) {
          const [[ra]] = await conn.query(
            "SELECT assignment_id FROM role_assignment WHERE user_id = ? AND role_id = ? AND status = 'ACTIVE' LIMIT 1",
            [uRow.user_id, studentRole.role_id]
          );
          if (!ra) {
            await conn.query(
              `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, valid_from, status)
               VALUES (?, ?, 'COLLEGE', ?, ?, 'ACTIVE')`,
              [uRow.user_id, studentRole.role_id, col.college_id, relativeDate(0)]
            );
          }
        }
        committed += 1;
      }
    }

    await conn.query(
      "UPDATE import_batch SET status = 'IMPORTED', staged_payload = NULL, imported_at = ? WHERE batch_id = ?",
      [toMysqlDatetime(new Date()), batchId]
    );
    await writeAudit(
      {
        actorId,
        actorRoleCode,
        action: 'DATA_IMPORT_COMMITTED',
        entityType: 'IMPORT_BATCH',
        entityId: batchId,
        detail: { dataset, committed },
      },
      { db: conn }
    );

    return { batchId, dataset, status: 'IMPORTED', committed };
  });
}
