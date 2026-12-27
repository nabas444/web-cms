import { DEMO_COLLEGES } from './scenario.js';

export async function seedOrganisation(conn, dates) {
  const [otRows] = await conn.query('SELECT office_type_id, type_code, default_title_en FROM office_type');
  const officeTypeByCode = new Map(otRows.map((r) => [r.type_code, r]));

  const collegeIds = new Map();
  const deptIds = new Map();
  const programIds = new Map();
  const officeIds = new Map();

  for (const col of DEMO_COLLEGES) {
    await conn.query(
      `INSERT INTO college (code, name_en, campus, status)
       VALUES (?, ?, ?, 'ACTIVE')
       ON DUPLICATE KEY UPDATE name_en = VALUES(name_en), campus = VALUES(campus)`,
      [col.code, col.nameEn, col.campus]
    );
    const [[cRow]] = await conn.query('SELECT college_id FROM college WHERE code = ?', [col.code]);
    collegeIds.set(col.code, Number(cRow.college_id));

    for (const deptName of col.departments) {
      await conn.query(
        `INSERT INTO department (college_id, name_en, status)
         VALUES (?, ?, 'ACTIVE')
         ON DUPLICATE KEY UPDATE status = 'ACTIVE'`,
        [cRow.college_id, deptName]
      );
      const [[dRow]] = await conn.query(
        'SELECT department_id FROM department WHERE college_id = ? AND name_en = ?',
        [cRow.college_id, deptName]
      );
      deptIds.set(`${col.code}:${deptName}`, Number(dRow.department_id));
    }

    for (const prog of col.programs) {
      const deptId = deptIds.get(`${col.code}:${prog.department}`) ?? null;
      await conn.query(
        `INSERT INTO program (college_id, department_id, name_en, level, modality, track, status)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE')
         ON DUPLICATE KEY UPDATE department_id = VALUES(department_id), track = VALUES(track)`,
        [cRow.college_id, deptId, prog.nameEn, prog.level, prog.modality, prog.track]
      );
      const [[pRow]] = await conn.query(
        'SELECT program_id FROM program WHERE college_id = ? AND name_en = ? AND level = ? AND modality = ?',
        [cRow.college_id, prog.nameEn, prog.level, prog.modality]
      );
      programIds.set(`${col.code}:${prog.nameEn}:${prog.level}:${prog.modality}`, Number(pRow.program_id));
    }
  }

  // Cross-college Kennedy Library
  const libOt = officeTypeByCode.get('LIBRARY');
  const [kenExisting] = await conn.query(
    `SELECT office_id FROM office WHERE scope_type = 'CROSS_COLLEGE' AND office_type_id = ? AND title_en = 'Kennedy Library'`,
    [libOt.office_type_id]
  );
  let kennedyId;
  if (kenExisting.length) {
    kennedyId = Number(kenExisting[0].office_id);
  } else {
    const [res] = await conn.query(
      `INSERT INTO office (college_id, office_type_id, scope_type, title_en, status, effective_from)
       VALUES (NULL, ?, 'CROSS_COLLEGE', 'Kennedy Library', 'ACTIVE', ?)`,
      [libOt.office_type_id, dates.effectiveFrom]
    );
    kennedyId = Number(res.insertId);
  }
  officeIds.set('KENNEDY_LIBRARY', kennedyId);

  // College-scoped offices
  const collegeOfficeTypes = {
    CNCS: [
      'FACULTY_ADVISOR',
      'ASSOCIATE_DEAN',
      'DEAN_OF_STUDENTS',
      'STUDENT_SERVICES',
      'LIBRARY',
      'FINANCIAL_SERVICES',
      'FINANCIAL_INFORMATION_CENTER',
      'BOOKSTORE',
      'PROPERTY_STORES',
      'STUDENT_BUSINESS_AFFAIRS',
      'CAMPUS_POLICE',
      'REGISTRAR',
    ],
    CSS: ['DEAN_OF_STUDENTS', 'STUDENT_SERVICES', 'FINANCIAL_SERVICES', 'CAMPUS_POLICE', 'REGISTRAR'],
    LAW: ['STUDENT_SERVICES', 'REGISTRAR'],
  };

  for (const col of DEMO_COLLEGES) {
    const colId = collegeIds.get(col.code);

    // Department-scoped offices
    const deptOt = officeTypeByCode.get('DEPARTMENT');
    for (const deptName of col.departments) {
      const deptId = deptIds.get(`${col.code}:${deptName}`);
      const title = `Department Office · ${deptName}`;
      const [existing] = await conn.query(
        'SELECT office_id FROM office WHERE college_id = ? AND office_type_id = ? AND department_id = ?',
        [colId, deptOt.office_type_id, deptId]
      );
      let offId;
      if (existing.length) {
        offId = Number(existing[0].office_id);
      } else {
        const [res] = await conn.query(
          `INSERT INTO office (college_id, office_type_id, department_id, scope_type, title_en, status, effective_from)
           VALUES (?, ?, ?, 'COLLEGE', ?, 'ACTIVE', ?)`,
          [colId, deptOt.office_type_id, deptId, title, dates.effectiveFrom]
        );
        offId = Number(res.insertId);
      }
      officeIds.set(`${col.code}:DEPARTMENT:${deptName}`, offId);
    }

    for (const otCode of collegeOfficeTypes[col.code] || []) {
      const ot = officeTypeByCode.get(otCode);
      const title = otCode === 'LIBRARY' ? 'College Library Office' : ot.default_title_en;
      const [existing] = await conn.query(
        'SELECT office_id FROM office WHERE college_id = ? AND office_type_id = ? AND department_id IS NULL',
        [colId, ot.office_type_id]
      );
      let offId;
      if (existing.length) {
        offId = Number(existing[0].office_id);
      } else {
        const [res] = await conn.query(
          `INSERT INTO office (college_id, office_type_id, scope_type, title_en, status, effective_from)
           VALUES (?, ?, 'COLLEGE', ?, 'ACTIVE', ?)`,
          [colId, ot.office_type_id, title, dates.effectiveFrom]
        );
        offId = Number(res.insertId);
      }
      officeIds.set(`${col.code}:${otCode}`, offId);
    }
  }

  return { collegeIds, deptIds, programIds, officeIds, officeTypeByCode };
}
