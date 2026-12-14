import { ROLE_CODE } from '../../config/constants.js';
import {
  findOfficeTypes,
  findPilotRoles,
  findActiveColleges,
  findSchoolsByCollege,
  findDepartmentsFiltered,
  findProgramsFiltered,
  findProgramOfferings,
  findAcademicReferenceClassifications,
} from './repo.js';

function resolveScopedCollegeId(auth, requestedCollegeId = null) {
  const isSysAdmin = auth.roleCodes.includes(ROLE_CODE.SYSTEM_ADMIN);
  if (isSysAdmin) {
    const n = Number(requestedCollegeId);
    return Number.isInteger(n) && n > 0 ? n : null;
  }
  return auth.primaryAssignment?.college_id ? Number(auth.primaryAssignment.college_id) : null;
}

export async function listOfficeTypes() {
  const rows = await findOfficeTypes();
  return rows.map((r) => ({
    typeCode: r.typeCode,
    defaultTitle: r.defaultTitle,
    defaultRoleCode: r.defaultRoleCode,
    isDepartmentScoped: Boolean(r.isDepartmentScoped),
  }));
}

export async function listRoles() {
  const rows = await findPilotRoles();
  return rows.map((r) => ({
    roleCode: r.roleCode,
    title: r.title,
    isApproving: Boolean(r.isApproving),
  }));
}

export async function listCollegesForAuth(auth) {
  const collegeId = resolveScopedCollegeId(auth, null);
  const rows = await findActiveColleges(collegeId);
  return rows.map((r) => ({
    collegeId: Number(r.collegeId),
    code: r.code,
    name: r.name,
    campus: r.campus,
    unitType: r.unitType || 'COLLEGE',
    verificationStatus: r.verificationStatus || 'OFFICIALLY_VERIFIED',
    sourceUrl: r.sourceUrl ?? null,
    schoolCount: Number(r.schoolCount ?? 0),
    departmentCount: Number(r.departmentCount ?? 0),
    programCount: Number(r.programCount ?? 0),
  }));
}

export async function listSchoolsForAuth(auth, query = {}) {
  const collegeId = resolveScopedCollegeId(auth, query.collegeId);
  const rows = await findSchoolsByCollege(collegeId);
  return rows.map((r) => ({
    schoolUnitId: Number(r.schoolUnitId),
    collegeId: Number(r.collegeId),
    name: r.name,
    campus: r.campus ?? null,
    verificationStatus: r.verificationStatus || 'OFFICIALLY_VERIFIED',
    sourceUrl: r.sourceUrl ?? null,
  }));
}

export async function listDepartmentsForAuth(auth, query = {}) {
  const collegeId = resolveScopedCollegeId(auth, query.collegeId);
  const schoolNum = Number(query.schoolUnitId);
  const schoolUnitId = Number.isInteger(schoolNum) && schoolNum > 0 ? schoolNum : null;
  const rows = await findDepartmentsFiltered({ collegeId, schoolUnitId });
  return rows.map((r) => ({
    departmentId: Number(r.departmentId),
    collegeId: Number(r.collegeId),
    schoolUnitId: r.schoolUnitId ? Number(r.schoolUnitId) : null,
    name: r.name,
    unitType: r.unitType || 'DEPARTMENT',
    verificationStatus: r.verificationStatus || 'OFFICIALLY_VERIFIED',
    sourceUrl: r.sourceUrl ?? null,
  }));
}

export async function listProgramsForAuth(auth, query = {}) {
  const collegeId = resolveScopedCollegeId(auth, query.collegeId);
  const schoolNum = Number(query.schoolUnitId);
  const deptNum = Number(query.departmentId);
  return findProgramsFiltered({
    collegeId,
    schoolUnitId: Number.isInteger(schoolNum) && schoolNum > 0 ? schoolNum : null,
    departmentId: Number.isInteger(deptNum) && deptNum > 0 ? deptNum : null,
    level: query.level || null,
    qualificationCode: query.qualificationCode || null,
  });
}

export async function listProgramOfferingsById(programId) {
  return findProgramOfferings(programId);
}

export async function getAcademicReferenceData() {
  return findAcademicReferenceClassifications();
}
