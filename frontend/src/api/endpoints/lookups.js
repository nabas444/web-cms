import { apiRequest } from '../client.js';

function toQuery(params = {}) {
  const clean = Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
  );
  const qs = new URLSearchParams(clean).toString();
  return qs ? `?${qs}` : '';
}

export function getAcademicReference() {
  return apiRequest('/lookups/academic-reference');
}

export function listLookupColleges() {
  return apiRequest('/lookups/colleges');
}

export function listLookupSchools(collegeId) {
  return apiRequest(`/lookups/schools${toQuery({ collegeId })}`);
}

export function listLookupDepartments({ collegeId, schoolUnitId } = {}) {
  return apiRequest(`/lookups/departments${toQuery({ collegeId, schoolUnitId })}`);
}

export function listLookupPrograms({ collegeId, schoolUnitId, departmentId, level, qualificationCode } = {}) {
  return apiRequest(
    `/lookups/programs${toQuery({ collegeId, schoolUnitId, departmentId, level, qualificationCode })}`
  );
}

export function listProgramOfferings(programId) {
  return apiRequest(`/lookups/programs/${programId}/offerings`);
}
