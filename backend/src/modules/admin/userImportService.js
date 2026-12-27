import { parse as parseCsv } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import {
  MODALITY,
  ROLE_CODE,
  SPONSORSHIP_STATUS,
  STUDY_LEVEL,
} from '../../config/constants.js';
import { getPool } from '../../db/pool.js';
import { withTransaction } from '../../db/tx.js';
import { writeAudit } from '../../services/auditService.js';
import { relativeDate, toMysqlDatetime } from '../../utils/dates.js';
import { Errors, ERROR_CODES } from '../../utils/errors.js';
import { assertNotLastActiveSystemAdmin, assertNotSelfTarget } from './usersService.js';

export const MAX_IMPORT_FILE_MB = 5;
export const MAX_IMPORT_FILE_BYTES = MAX_IMPORT_FILE_MB * 1024 * 1024;
export const MAX_IMPORT_ROWS = 1000;

const ALLOWED_EXTENSIONS = new Set(['.csv', '.xlsx']);
const AAU_EMAIL_RE = /^[^@\s]+@aau\.edu\.et$/i;
const VALID_ROLE_GROUPS = new Set(['STUDENT', 'OFFICER', 'COLLEGE_ADMIN', 'SYSTEM_ADMIN']);
const VALID_LEVELS = new Set(Object.values(STUDY_LEVEL));
const VALID_MODALITIES = new Set(Object.values(MODALITY));
const VALID_SPONSORSHIPS = new Set(Object.values(SPONSORSHIP_STATUS));
const VALID_ACADEMIC = new Set(['ACTIVE', 'DROPPED', 'WITHDRAWN', 'GRADUATED', 'LEFT']);
const VALID_USER_STATUS = new Set(['ACTIVE', 'INVITED', 'SUSPENDED', 'INACTIVE']);

const FIELD_ALIASES = {
  role: ['role', 'role_group', 'role_code', 'user_role', 'type'],
  fullName: ['full_name', 'fullname', 'name', 'student_name', 'staff_name'],
  email: ['email', 'university_email', 'aau_email', 'mail'],
  studentNumber: ['student_id', 'student_number', 'id_no', 'id_number', 'studentno'],
  collegeCode: ['college_code', 'college', 'faculty_code'],
  department: ['department', 'department_name', 'dept'],
  program: ['program', 'program_name', 'programme'],
  level: ['level', 'program_level', 'study_level'],
  modality: ['modality', 'study_modality'],
  yearClass: ['year_class', 'year', 'class_year'],
  sponsorshipStatus: ['sponsorship_status', 'sponsorship'],
  academicStatus: ['academic_status'],
  officeTitle: ['office_title', 'office', 'office_name'],
  phone: ['phone', 'phone_number', 'mobile'],
  status: ['status', 'account_status'],
};

function getExtension(fileName) {
  const lower = String(fileName || '').trim().toLowerCase();
  const idx = lower.lastIndexOf('.');
  return idx >= 0 ? lower.slice(idx) : '';
}

export function assertValidImportUpload(file) {
  if (!file) {
    throw Errors.validation('Import file (.csv or .xlsx) is required.', [
      { field: 'file', message: 'File is required.' },
    ]);
  }
  const ext = getExtension(file.originalname);
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw Errors.validation(
      `Unsupported file format "${ext || 'unknown'}". Only .csv and .xlsx files are accepted (macros like .xlsm are rejected).`,
      [{ field: 'file', message: 'Only .csv and .xlsx files are accepted.' }]
    );
  }
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw Errors.validation(
      `File exceeds the maximum allowed size of ${MAX_IMPORT_FILE_MB} MB.`,
      [{ field: 'file', message: `Max file size is ${MAX_IMPORT_FILE_MB} MB.` }]
    );
  }
  return ext;
}

function normalizeCellValue(val) {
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

export async function parseImportRows(fileName, buffer) {
  const ext = getExtension(fileName);
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw Errors.validation('Only .csv and .xlsx files are accepted.');
  }

  let headers = [];
  let rawRows = [];

  if (ext === '.csv') {
    let parsed;
    try {
      parsed = parseCsv(buffer.toString('utf8'), {
        columns: true,
        skip_empty_lines: true,
        trim: true,
        bom: true,
        relax_column_count: true,
      });
    } catch (err) {
      throw Errors.validation('CSV file could not be parsed.', [
        { field: 'file', message: err.message },
      ]);
    }
    rawRows = parsed;
    if (parsed.length > 0) {
      headers = Object.keys(parsed[0]);
    } else {
      const firstLine = buffer.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/)[0] || '';
      headers = firstLine
        .split(',')
        .map((h) => h.trim().replace(/^"|"$/g, ''))
        .filter(Boolean);
    }
  } else {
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
      const name = normalizeCellValue(cell.value);
      if (name) {
        headers.push(name);
        colIndexes.push({ colNumber, name });
      }
    });
    for (let r = 2; r <= sheet.rowCount; r += 1) {
      const row = sheet.getRow(r);
      const obj = {};
      let hasAnyValue = false;
      for (const { colNumber, name } of colIndexes) {
        const val = normalizeCellValue(row.getCell(colNumber).value);
        obj[name] = val;
        if (val !== '') hasAnyValue = true;
      }
      if (hasAnyValue) rawRows.push(obj);
    }
  }

  if (rawRows.length > MAX_IMPORT_ROWS) {
    throw Errors.validation(
      `File contains ${rawRows.length} rows, exceeding the ${MAX_IMPORT_ROWS}-row limit.`,
      [{ field: 'file', message: `Maximum ${MAX_IMPORT_ROWS} rows per import.` }]
    );
  }

  return { fileType: ext.slice(1).toUpperCase(), headers, rawRows };
}

export function autoMapColumns(headers = []) {
  const normalized = headers.map((h) => ({
    raw: h,
    key: String(h).trim().toLowerCase().replace(/[\s-]+/g, '_'),
  }));
  const mapping = {};
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    const match = normalized.find((h) => aliases.includes(h.key));
    if (match) mapping[field] = match.raw;
  }
  return mapping;
}

function normalizeRoleGroupValue(raw, fallbackRole = null) {
  const val = String(raw || fallbackRole || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (val === 'ROLE_STUDENT' || val === 'STUDENT') return 'STUDENT';
  if (val === 'ROLE_COLLEGE_ADMIN' || val === 'COLLEGE_ADMIN') return 'COLLEGE_ADMIN';
  if (val === 'ROLE_SYSTEM_ADMIN' || val === 'SYSTEM_ADMIN') return 'SYSTEM_ADMIN';
  if (val === 'OFFICER' || val.startsWith('ROLE_')) return 'OFFICER';
  return val;
}

export async function inspectUserImportFile({ fileName, buffer }) {
  const { fileType, headers, rawRows } = await parseImportRows(fileName, buffer);
  const suggestedMapping = autoMapColumns(headers);
  return {
    fileName,
    fileType,
    headers,
    totalRows: rawRows.length,
    sampleRows: rawRows.slice(0, 5),
    suggestedMapping,
    limits: {
      maxFileMb: MAX_IMPORT_FILE_MB,
      maxRows: MAX_IMPORT_ROWS,
      acceptedFormats: ['.csv', '.xlsx'],
    },
  };
}

/**
 * Pure validation engine for user import rows against reference lookups & existing accounts.
 * Never writes to user_account; testable without MySQL.
 */
export function validateMappedUserRows({
  rawRows,
  mapping = {},
  defaultRole = null,
  actorId = null,
  lookups,
  existingByEmail = new Map(),
  existingStudentNumbers = new Map(),
  activeSystemAdminIds = new Set(),
}) {
  const collegesByCode = new Map(
    (lookups.colleges || []).map((c) => [String(c.code).toUpperCase(), c])
  );
  const programsByExactKey = new Map();
  const programsByCollegeAndName = new Map();
  for (const p of lookups.programs || []) {
    const nameKey = `${p.collegeId}:${String(p.name).trim().toLowerCase()}`;
    if (!programsByCollegeAndName.has(nameKey)) programsByCollegeAndName.set(nameKey, []);
    programsByCollegeAndName.get(nameKey).push(p);
    const exactKey = `${nameKey}:${String(p.level || '').toUpperCase()}:${String(p.modality || '').toUpperCase()}`;
    programsByExactKey.set(exactKey, p);
  }
  const officesByLookup = new Map();
  const officeMatchesByTitle = new Map();
  for (const o of lookups.offices || []) {
    const titleKey = String(o.title).toLowerCase();
    officesByLookup.set(`${o.collegeId || 0}:${titleKey}`, o);
    if (!officeMatchesByTitle.has(titleKey)) officeMatchesByTitle.set(titleKey, []);
    officeMatchesByTitle.get(titleKey).push(o);
  }

  const getField = (raw, field) => {
    const col = mapping[field];
    if (col && raw[col] !== undefined) return String(raw[col]).trim();
    return '';
  };

  const seenEmails = new Set();
  const seenStudentIds = new Set();
  const evaluatedRows = [];
  let validCount = 0;
  let warningCount = 0;
  let errorCount = 0;
  let systemAdminRowCount = 0;

  rawRows.forEach((raw, idx) => {
    const rowNo = idx + 2;
    const errors = [];
    const warnings = [];

    const roleGroup = normalizeRoleGroupValue(getField(raw, 'role'), defaultRole);
    const fullName = getField(raw, 'fullName');
    const email = getField(raw, 'email').toLowerCase();
    const studentNumber = getField(raw, 'studentNumber');
    const collegeCode = getField(raw, 'collegeCode').toUpperCase();
    const department = getField(raw, 'department');
    const program = getField(raw, 'program');
    const level = (getField(raw, 'level') || 'UNDERGRADUATE').toUpperCase();
    const modality = (getField(raw, 'modality') || 'REGULAR').toUpperCase();
    const yearRaw = getField(raw, 'yearClass');
    const yearClass = yearRaw ? Number(yearRaw) : null;
    const sponsorshipStatus = (getField(raw, 'sponsorshipStatus') || 'GOVERNMENT_SPONSORED').toUpperCase();
    const academicStatus = (getField(raw, 'academicStatus') || 'ACTIVE').toUpperCase();
    const officeTitle = getField(raw, 'officeTitle');
    const phone = getField(raw, 'phone') || null;
    const requestedStatus = (getField(raw, 'status') || '').toUpperCase() || null;

    if (!roleGroup || !VALID_ROLE_GROUPS.has(roleGroup)) {
      errors.push('Invalid or missing role (use STUDENT, OFFICER, COLLEGE_ADMIN, or SYSTEM_ADMIN).');
    }
    if (!fullName) {
      errors.push('Full name is required.');
    }
    if (!email || !AAU_EMAIL_RE.test(email)) {
      errors.push('Invalid email (must end with @aau.edu.et).');
    } else if (seenEmails.has(email)) {
      errors.push('Duplicate email in file.');
    } else {
      seenEmails.add(email);
    }

    if (requestedStatus && !VALID_USER_STATUS.has(requestedStatus)) {
      errors.push('Invalid status (use ACTIVE, INVITED, SUSPENDED, or INACTIVE).');
    }

    let resolvedCollege = null;
    let resolvedProgram = null;
    let resolvedOffice = null;

    if (roleGroup === 'STUDENT' || roleGroup === 'COLLEGE_ADMIN') {
      if (!collegeCode) {
        errors.push('College code is required.');
      } else {
        resolvedCollege = collegesByCode.get(collegeCode) || null;
        if (!resolvedCollege) {
          errors.push(`Unknown college code "${collegeCode}".`);
        }
      }
    } else if (collegeCode) {
      resolvedCollege = collegesByCode.get(collegeCode) || null;
      if (!resolvedCollege) {
        errors.push(`Unknown college code "${collegeCode}".`);
      }
    }

    if (roleGroup === 'STUDENT') {
      if (!studentNumber) {
        errors.push('Student ID is required for students.');
      } else if (seenStudentIds.has(studentNumber)) {
        errors.push('Duplicate Student ID in file.');
      } else {
        seenStudentIds.add(studentNumber);
        const ownerEmail = existingStudentNumbers.get(studentNumber);
        if (ownerEmail && ownerEmail !== email) {
          errors.push(`Student ID "${studentNumber}" already belongs to another account.`);
        }
      }

      if (!VALID_LEVELS.has(level)) errors.push('Invalid level (UNDERGRADUATE or GRADUATE).');
      if (!VALID_MODALITIES.has(modality)) errors.push('Invalid modality (REGULAR or EVENING).');
      if (!VALID_SPONSORSHIPS.has(sponsorshipStatus)) errors.push('Invalid sponsorship_status.');
      if (!VALID_ACADEMIC.has(academicStatus)) errors.push('Invalid academic_status.');

      if (!program) {
        errors.push('Program name is required for students.');
      } else if (resolvedCollege) {
        const nameKey = `${resolvedCollege.collegeId}:${program.toLowerCase()}`;
        const exactKey = `${nameKey}:${level}:${modality}`;
        resolvedProgram = programsByExactKey.get(exactKey) || null;
        if (!resolvedProgram) {
          const sameNameOtherOffering = programsByCollegeAndName.get(nameKey) || [];
          if (sameNameOtherOffering.length > 0) {
            errors.push(
              `Program "${program}" in ${collegeCode} does not match level ${level} and modality ${modality}.`
            );
          } else {
            errors.push(
              `Unknown active program "${program}" (${level}, ${modality}) in ${collegeCode}.`
            );
          }
        }
      }
    }

    if (roleGroup === 'OFFICER') {
      if (!officeTitle) {
        errors.push('Office title is required for Officer rows.');
      } else {
        const titleKey = officeTitle.toLowerCase();
        if (resolvedCollege) {
          // Strict college scoping: accept ONLY an office belonging to the specified college
          // or a truly cross-college office (collegeId === null / 0). Never resolve another college's office.
          resolvedOffice =
            officesByLookup.get(`${resolvedCollege.collegeId}:${titleKey}`) ||
            officesByLookup.get(`0:${titleKey}`) ||
            null;
          if (!resolvedOffice) {
            const existsElsewhere = (officeMatchesByTitle.get(titleKey) || []).length > 0;
            errors.push(
              existsElsewhere
                ? `Office "${officeTitle}" does not belong to college ${resolvedCollege.code}.`
                : `Unknown active office "${officeTitle}".`
            );
          }
        } else if (!collegeCode) {
          // No college_code provided: allow cross-college office or unambiguous single match only
          const cross = officesByLookup.get(`0:${titleKey}`) || null;
          if (cross) {
            resolvedOffice = cross;
          } else {
            const candidates = officeMatchesByTitle.get(titleKey) || [];
            if (candidates.length === 1) {
              resolvedOffice = candidates[0];
            } else if (candidates.length > 1) {
              errors.push(
                `Office "${officeTitle}" exists in multiple colleges — specify college_code.`
              );
            } else {
              errors.push(`Unknown active office "${officeTitle}".`);
            }
          }
        }
      }
    }

    // Existing account check + self/last-admin safeguards
    const existing = email ? existingByEmail.get(email) || null : null;
    if (existing) {
      const existingIsSystemAdmin = existing.roleGroup === 'SYSTEM_ADMIN';
      if (actorId && Number(existing.userId) === Number(actorId)) {
        if (
          (requestedStatus && ['SUSPENDED', 'INACTIVE'].includes(requestedStatus)) ||
          (existingIsSystemAdmin && roleGroup !== 'SYSTEM_ADMIN')
        ) {
          errors.push('Self-protection: you cannot suspend, deactivate, or demote your own account via import.');
        }
      }
      if (
        existingIsSystemAdmin &&
        activeSystemAdminIds.size <= 1 &&
        activeSystemAdminIds.has(Number(existing.userId)) &&
        ((requestedStatus && ['SUSPENDED', 'INACTIVE'].includes(requestedStatus)) ||
          roleGroup !== 'SYSTEM_ADMIN')
      ) {
        errors.push('Last active System Admin cannot be suspended, deactivated, or demoted.');
      }
      if (errors.length === 0) {
        if (existing.roleGroup && existing.roleGroup !== roleGroup) {
          warnings.push(
            `Account already exists with role ${existing.roleGroup} — role change to ${roleGroup} will not be applied in UPDATE mode.`
          );
        } else if (
          roleGroup === 'OFFICER' &&
          resolvedOffice &&
          existing.officeId &&
          Number(existing.officeId) !== Number(resolvedOffice.officeId)
        ) {
          warnings.push(
            'Account already exists at a different office — office change will not be applied in UPDATE mode.'
          );
        } else if (
          roleGroup === 'COLLEGE_ADMIN' &&
          resolvedCollege &&
          existing.collegeId &&
          Number(existing.collegeId) !== Number(resolvedCollege.collegeId)
        ) {
          warnings.push(
            'Account already exists in a different college — college change will not be applied in UPDATE mode.'
          );
        } else {
          warnings.push('Account already exists — will be skipped or updated based on selected mode.');
        }
      }
    }

    const touchesSystemAdmin =
      roleGroup === 'SYSTEM_ADMIN' || (existing && existing.roleGroup === 'SYSTEM_ADMIN');
    if (touchesSystemAdmin && errors.length === 0) {
      warnings.push('Touches a System Administrator account (requires explicit confirmation).');
      systemAdminRowCount += 1;
    }

    let state = 'VALID';
    if (errors.length > 0) {
      state = 'ERROR';
      errorCount += 1;
    } else if (warnings.length > 0) {
      state = 'WARNING';
      warningCount += 1;
      validCount += 1; // warning rows are importable (skip/update or confirmed admin)
    } else {
      validCount += 1;
    }

    evaluatedRows.push({
      rowNo,
      state,
      errors,
      warnings,
      exists: Boolean(existing),
      existingUserId: existing ? Number(existing.userId) : null,
      touchesSystemAdmin,
      normalized: {
        roleGroup,
        fullName,
        email,
        studentNumber: studentNumber || null,
        collegeId: resolvedCollege ? Number(resolvedCollege.collegeId) : null,
        collegeCode: resolvedCollege?.code || collegeCode || null,
        department: department || null,
        departmentId: resolvedProgram?.departmentId ?? null,
        programId: resolvedProgram ? Number(resolvedProgram.programId) : null,
        programName: resolvedProgram?.name || program || null,
        level,
        modality,
        yearClass: Number.isFinite(yearClass) ? yearClass : null,
        sponsorshipStatus,
        academicStatus,
        officeId: resolvedOffice ? Number(resolvedOffice.officeId) : null,
        officeTitle: resolvedOffice?.title || officeTitle || null,
        officeScopeType: resolvedOffice?.scopeType || null,
        officeCollegeId: resolvedOffice?.collegeId ?? null,
        officeDefaultRoleId: resolvedOffice?.defaultRoleId ?? null,
        phone,
        status: requestedStatus,
      },
    });
  });

  return {
    summary: {
      totalRows: rawRows.length,
      validCount,
      warningCount,
      errorCount,
      systemAdminRowCount,
    },
    requiresSystemAdminConfirm: systemAdminRowCount > 0,
    rows: evaluatedRows,
  };
}

export async function validateUserImportBatch({
  fileName,
  buffer,
  mapping = null,
  defaultRole = null,
  actorId,
  lookups,
}) {
  const { headers, rawRows } = await parseImportRows(fileName, buffer);
  const resolvedMapping = mapping && Object.keys(mapping).length > 0 ? mapping : autoMapColumns(headers);

  const db = getPool();
  const [existingUsers] = await db.query(
    `SELECT u.user_id, u.university_email, u.status,
            (SELECT r.role_code
               FROM role_assignment ra JOIN role r ON r.role_id = ra.role_id
              WHERE ra.user_id = u.user_id AND ra.status = 'ACTIVE'
              ORDER BY FIELD(r.role_code, 'ROLE_SYSTEM_ADMIN', 'ROLE_COLLEGE_ADMIN', 'ROLE_STUDENT') DESC
              LIMIT 1) AS role_code,
            (SELECT ra.college_id
               FROM role_assignment ra JOIN role r ON r.role_id = ra.role_id
              WHERE ra.user_id = u.user_id AND ra.status = 'ACTIVE'
              ORDER BY FIELD(r.role_code, 'ROLE_SYSTEM_ADMIN', 'ROLE_COLLEGE_ADMIN', 'ROLE_STUDENT') DESC
              LIMIT 1) AS college_id,
            (SELECT ra.office_id
               FROM role_assignment ra JOIN role r ON r.role_id = ra.role_id
              WHERE ra.user_id = u.user_id AND ra.status = 'ACTIVE'
              ORDER BY FIELD(r.role_code, 'ROLE_SYSTEM_ADMIN', 'ROLE_COLLEGE_ADMIN', 'ROLE_STUDENT') DESC
              LIMIT 1) AS office_id
       FROM user_account u`
  );
  const existingByEmail = new Map();
  const activeSystemAdminIds = new Set();
  for (const u of existingUsers) {
    const grp =
      u.role_code === ROLE_CODE.SYSTEM_ADMIN
        ? 'SYSTEM_ADMIN'
        : u.role_code === ROLE_CODE.COLLEGE_ADMIN
          ? 'COLLEGE_ADMIN'
          : u.role_code === ROLE_CODE.STUDENT
            ? 'STUDENT'
            : u.role_code
              ? 'OFFICER'
              : null;
    existingByEmail.set(String(u.university_email).toLowerCase(), {
      userId: Number(u.user_id),
      status: u.status,
      roleGroup: grp,
      collegeId: u.college_id ? Number(u.college_id) : null,
      officeId: u.office_id ? Number(u.office_id) : null,
    });
    if (u.status === 'ACTIVE' && u.role_code === ROLE_CODE.SYSTEM_ADMIN) {
      activeSystemAdminIds.add(Number(u.user_id));
    }
  }

  const [studentNums] = await db.query(
    `SELECT sp.student_number, u.university_email
       FROM student_profile sp JOIN user_account u ON u.user_id = sp.user_id`
  );
  const existingStudentNumbers = new Map(
    studentNums.map((s) => [String(s.student_number), String(s.university_email).toLowerCase()])
  );

  const validation = validateMappedUserRows({
    rawRows,
    mapping: resolvedMapping,
    defaultRole,
    actorId,
    lookups,
    existingByEmail,
    existingStudentNumbers,
    activeSystemAdminIds,
  });

  const stagedPayload = JSON.stringify({
    fileName,
    rows: validation.rows,
    requiresSystemAdminConfirm: Boolean(validation.requiresSystemAdminConfirm),
  });

  const batchId = await withTransaction(async (conn) => {
    const [ins] = await conn.query(
      `INSERT INTO import_batch (dataset, file_name, status, total_rows, valid_rows, error_rows, staged_payload, imported_by)
       VALUES ('USERS', ?, 'VALIDATED', ?, ?, ?, ?, ?)`,
      [
        fileName,
        validation.summary.totalRows,
        validation.summary.validCount,
        validation.summary.errorCount,
        stagedPayload,
        actorId,
      ]
    );
    const id = Number(ins.insertId);
    for (const row of validation.rows) {
      if (row.errors.length > 0) {
        await conn.query(
          'INSERT INTO import_row_error (batch_id, row_no, field_name, message) VALUES (?, ?, ?, ?)',
          [id, row.rowNo, 'row', row.errors.join(' ').slice(0, 250)]
        );
      }
    }
    return id;
  });

  return {
    batchId,
    fileName,
    mapping: resolvedMapping,
    ...validation,
  };
}

export async function commitUserImportBatch(
  batchId,
  { onExisting = 'SKIP', confirmSystemAdminChanges = false },
  auth
) {
  const db = getPool();
  const [[batchRow]] = await db.query(
    `SELECT batch_id, status, file_name, staged_payload
       FROM import_batch
      WHERE batch_id = ? AND dataset = 'USERS'
      LIMIT 1`,
    [batchId]
  );
  if (!batchRow || batchRow.status !== 'VALIDATED' || !batchRow.staged_payload) {
    throw Errors.conflict(
      ERROR_CODES.IMPORT_NOT_VALID,
      'Import batch expired or already committed. Please validate the file again.'
    );
  }
  let cached;
  try {
    cached =
      typeof batchRow.staged_payload === 'string'
        ? JSON.parse(batchRow.staged_payload)
        : batchRow.staged_payload;
  } catch {
    throw Errors.conflict(
      ERROR_CODES.IMPORT_NOT_VALID,
      'Import batch payload could not be read. Please validate the file again.'
    );
  }
  if (!cached || !Array.isArray(cached.rows)) {
    throw Errors.conflict(
      ERROR_CODES.IMPORT_NOT_VALID,
      'Import batch expired or already committed. Please validate the file again.'
    );
  }
  if (cached.requiresSystemAdminConfirm && !confirmSystemAdminChanges) {
    throw Errors.validation(
      'Explicit confirmation is required before importing or modifying System Administrator accounts.',
      [{ field: 'confirmSystemAdminChanges', message: 'Check the confirmation box to proceed.' }]
    );
  }

  const mode = String(onExisting || 'SKIP').toUpperCase() === 'UPDATE' ? 'UPDATE' : 'SKIP';
  const [roles] = await db.query('SELECT role_id, role_code FROM role');
  const roleIdByCode = new Map(roles.map((r) => [r.role_code, Number(r.role_id)]));

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let failed = 0;
  const rowErrors = [];
  const notApplied = [];

  for (const row of cached.rows) {
    if (row.state === 'ERROR') {
      failed += 1;
      rowErrors.push({
        rowNo: row.rowNo,
        email: row.normalized.email,
        message: row.errors.join(' '),
      });
      continue;
    }

    const n = row.normalized;
    try {
      await withTransaction(async (conn) => {
        const [[existing]] = await conn.query(
          'SELECT user_id, status FROM user_account WHERE university_email = ? LIMIT 1',
          [n.email]
        );

        if (existing) {
          if (mode === 'SKIP') {
            skipped += 1;
            return;
          }

          // UPDATE mode with full self & last-admin safeguards
          const uid = Number(existing.user_id);
          const nextStatus = n.status || existing.status;
          if (nextStatus === 'SUSPENDED' || nextStatus === 'INACTIVE') {
            assertNotSelfTarget(auth.userId, uid, 'suspend or deactivate');
            await assertNotLastActiveSystemAdmin(conn, [uid]);
          }
          const [curAssignments] = await conn.query(
            `SELECT ra.assignment_id, ra.college_id, ra.office_id, ra.scope_type, r.role_code
               FROM role_assignment ra
               JOIN role r ON r.role_id = ra.role_id
              WHERE ra.user_id = ? AND ra.status = 'ACTIVE'`,
            [uid]
          );
          const curRoleCodes = curAssignments.map((r) => r.role_code);
          const currentRoleGroup = curRoleCodes.includes(ROLE_CODE.SYSTEM_ADMIN)
            ? 'SYSTEM_ADMIN'
            : curRoleCodes.includes(ROLE_CODE.COLLEGE_ADMIN)
              ? 'COLLEGE_ADMIN'
              : curRoleCodes.includes(ROLE_CODE.STUDENT)
                ? 'STUDENT'
                : curRoleCodes.length > 0
                  ? 'OFFICER'
                  : null;

          if (
            curRoleCodes.includes(ROLE_CODE.SYSTEM_ADMIN) &&
            n.roleGroup !== 'SYSTEM_ADMIN'
          ) {
            assertNotSelfTarget(auth.userId, uid, 'demote');
            await assertNotLastActiveSystemAdmin(conn, [uid]);
          }

          if (currentRoleGroup && currentRoleGroup !== n.roleGroup) {
            const err = new Error(
              `Role change from ${currentRoleGroup} to ${n.roleGroup} was not applied by bulk import. Use Change Role on the user detail page.`
            );
            err.notApplied = true;
            throw err;
          }

          if (n.roleGroup === 'OFFICER') {
            const activeOfficeIds = curAssignments
              .map((a) => (a.office_id ? Number(a.office_id) : null))
              .filter(Boolean);
            const activeCollegeIds = curAssignments
              .map((a) => (a.college_id ? Number(a.college_id) : null))
              .filter(Boolean);
            const officeChanged =
              n.officeId &&
              activeOfficeIds.length > 0 &&
              !activeOfficeIds.includes(Number(n.officeId));
            const targetOfficerCollegeId =
              n.officeScopeType === 'CROSS_COLLEGE' ? null : n.officeCollegeId ?? n.collegeId;
            const collegeChanged =
              targetOfficerCollegeId !== null &&
              activeCollegeIds.length > 0 &&
              !activeCollegeIds.includes(Number(targetOfficerCollegeId));
            if (officeChanged || collegeChanged) {
              const err = new Error(
                'Office or college change for an existing officer was not applied by bulk import. Reassign the officer in Office Management.'
              );
              err.notApplied = true;
              throw err;
            }
          } else if (n.roleGroup === 'COLLEGE_ADMIN') {
            const activeCaCollegeId = curAssignments.find(
              (a) => a.role_code === ROLE_CODE.COLLEGE_ADMIN
            )?.college_id;
            if (
              n.collegeId &&
              activeCaCollegeId &&
              Number(activeCaCollegeId) !== Number(n.collegeId)
            ) {
              const err = new Error(
                'College change for an existing College Administrator was not applied by bulk import. Update via College Management.'
              );
              err.notApplied = true;
              throw err;
            }
          }

          await conn.query(
            'UPDATE user_account SET full_name = ?, phone = COALESCE(?, phone), status = ? WHERE user_id = ?',
            [n.fullName, n.phone, nextStatus, uid]
          );

          if (n.roleGroup === 'STUDENT' && n.collegeId && n.programId) {
            await conn.query(
              `INSERT INTO student_profile
                 (user_id, student_number, college_id, program_id, department_id, modality, level,
                  is_foreign, sponsorship_status, academic_status, year_class, import_batch_id)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE
                 college_id = VALUES(college_id),
                 program_id = VALUES(program_id),
                 department_id = VALUES(department_id),
                 modality = VALUES(modality),
                 level = VALUES(level),
                 sponsorship_status = VALUES(sponsorship_status),
                 is_foreign = VALUES(is_foreign),
                 academic_status = VALUES(academic_status),
                 year_class = VALUES(year_class),
                 import_batch_id = VALUES(import_batch_id)`,
              [
                uid,
                n.studentNumber,
                n.collegeId,
                n.programId,
                n.departmentId,
                n.modality,
                n.level,
                n.sponsorshipStatus === SPONSORSHIP_STATUS.FOREIGN ? 1 : 0,
                n.sponsorshipStatus,
                n.academicStatus,
                n.yearClass,
                batchId,
              ]
            );
            // Keep ROLE_STUDENT assignment college_id in sync with student_profile.college_id
            const studentRoleId = roleIdByCode.get(ROLE_CODE.STUDENT);
            if (studentRoleId) {
              await conn.query(
                `UPDATE role_assignment
                    SET college_id = ?
                  WHERE user_id = ? AND role_id = ? AND status = 'ACTIVE'`,
                [n.collegeId, uid, studentRoleId]
              );
            }
          }
          updated += 1;
          return;
        }

        // Create new user (INVITED by default unless explicitly set)
        const initialStatus = n.status || 'INVITED';
        const [ins] = await conn.query(
          'INSERT INTO user_account (university_email, full_name, phone, status, language) VALUES (?, ?, ?, ?, ?)',
          [n.email, n.fullName, n.phone, initialStatus, 'en']
        );
        const uid = Number(ins.insertId);

        if (n.roleGroup === 'STUDENT') {
          await conn.query(
            `INSERT INTO student_profile
               (user_id, student_number, college_id, program_id, department_id, modality, level,
                is_foreign, sponsorship_status, academic_status, year_class, import_batch_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              uid,
              n.studentNumber,
              n.collegeId,
              n.programId,
              n.departmentId,
              n.modality,
              n.level,
              n.sponsorshipStatus === SPONSORSHIP_STATUS.FOREIGN ? 1 : 0,
              n.sponsorshipStatus,
              n.academicStatus,
              n.yearClass,
              batchId,
            ]
          );
          await conn.query(
            `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, valid_from, status, created_by)
             VALUES (?, ?, 'COLLEGE', ?, ?, 'ACTIVE', ?)`,
            [uid, roleIdByCode.get(ROLE_CODE.STUDENT), n.collegeId, relativeDate(0), auth.userId]
          );
        } else if (n.roleGroup === 'OFFICER') {
          const raScope = n.officeScopeType === 'CROSS_COLLEGE' ? 'CROSS_COLLEGE' : 'OFFICE';
          await conn.query(
            `INSERT INTO role_assignment
               (user_id, role_id, scope_type, college_id, office_id, valid_from, status, created_by)
             VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
            [
              uid,
              n.officeDefaultRoleId,
              raScope,
              raScope === 'CROSS_COLLEGE' ? null : n.officeCollegeId,
              n.officeId,
              relativeDate(0),
              auth.userId,
            ]
          );
        } else if (n.roleGroup === 'COLLEGE_ADMIN') {
          const [[existingCa]] = await conn.query(
            `SELECT ra.assignment_id FROM role_assignment ra
               JOIN role r ON r.role_id = ra.role_id
              WHERE ra.college_id = ? AND r.role_code = 'ROLE_COLLEGE_ADMIN' AND ra.status = 'ACTIVE' LIMIT 1`,
            [n.collegeId]
          );
          if (existingCa) {
            throw new Error(`College ${n.collegeCode} already has an active College Administrator (FR-010).`);
          }
          await conn.query(
            `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, valid_from, status, created_by)
             VALUES (?, ?, 'COLLEGE', ?, ?, 'ACTIVE', ?)`,
            [uid, roleIdByCode.get(ROLE_CODE.COLLEGE_ADMIN), n.collegeId, relativeDate(0), auth.userId]
          );
        } else if (n.roleGroup === 'SYSTEM_ADMIN') {
          await conn.query(
            `INSERT INTO role_assignment (user_id, role_id, scope_type, valid_from, status, created_by)
             VALUES (?, ?, 'GLOBAL', ?, 'ACTIVE', ?)`,
            [uid, roleIdByCode.get(ROLE_CODE.SYSTEM_ADMIN), relativeDate(0), auth.userId]
          );
        }

        created += 1;
      });
    } catch (err) {
      // Failed rows NEVER block valid rows
      failed += 1;
      const errEntry = {
        rowNo: row.rowNo,
        email: n.email,
        message: err.message || 'Row failed during import.',
        ...(err.notApplied ? { notApplied: true } : {}),
      };
      rowErrors.push(errEntry);
      if (err.notApplied) {
        notApplied.push(errEntry);
      }
      await db.query(
        'INSERT INTO import_row_error (batch_id, row_no, field_name, message) VALUES (?, ?, ?, ?)',
        [
          batchId,
          row.rowNo,
          err.notApplied ? 'not_applied' : 'commit',
          String(err.message || 'Commit error').slice(0, 250),
        ]
      );
    }
  }

  await db.query(
    "UPDATE import_batch SET status = 'IMPORTED', valid_rows = ?, error_rows = ?, staged_payload = NULL, imported_at = ? WHERE batch_id = ?",
    [created + updated, failed, toMysqlDatetime(new Date()), batchId]
  );

  await writeAudit({
    actorId: auth.userId,
    actorRoleCode: auth.primaryRoleCode,
    action: 'USER_IMPORT_COMMITTED',
    entityType: 'IMPORT_BATCH',
    entityId: batchId,
    detail: {
      fileName: cached.fileName,
      onExisting: mode,
      created,
      updated,
      skipped,
      failed,
    },
  });

  return {
    batchId,
    status: 'IMPORTED',
    created,
    updated,
    skipped,
    failed,
    notApplied,
    errors: rowErrors,
  };
}

export async function getImportBatchDetail(batchId) {
  const db = getPool();
  const [[batch]] = await db.query(
    `SELECT ib.*, u.full_name AS imported_by_name
       FROM import_batch ib
       JOIN user_account u ON u.user_id = ib.imported_by
      WHERE ib.batch_id = ?
      LIMIT 1`,
    [batchId]
  );
  if (!batch) throw Errors.notFound('Import batch not found.');

  const [errors] = await db.query(
    'SELECT error_id, row_no, field_name, message FROM import_row_error WHERE batch_id = ? ORDER BY row_no, error_id',
    [batchId]
  );

  return {
    batchId: Number(batch.batch_id),
    dataset: batch.dataset,
    fileName: batch.file_name,
    status: batch.status,
    totalRows: Number(batch.total_rows),
    validRows: Number(batch.valid_rows),
    errorRows: Number(batch.error_rows),
    importedByName: batch.imported_by_name,
    createdAt: new Date(batch.created_at).toISOString(),
    importedAt: batch.imported_at ? new Date(batch.imported_at).toISOString() : null,
    errors: errors.map((e) => ({
      errorId: Number(e.error_id),
      rowNo: Number(e.row_no),
      fieldName: e.field_name,
      message: e.message,
    })),
  };
}
