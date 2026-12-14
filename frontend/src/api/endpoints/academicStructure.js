import { apiRequest } from '../client.js';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

function buildQuery(params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== undefined && val !== null && val !== '' && val !== 'ALL') {
      qs.set(key, String(val));
    }
  });
  const str = qs.toString();
  return str ? `?${str}` : '';
}

// =========================================================================
// System Admin Academic Structure API
// =========================================================================

export function getAcademicOverview() {
  return apiRequest('/admin/academic-structure/overview');
}

export function listAcademicColleges(params = {}) {
  return apiRequest(`/admin/academic-structure/colleges${buildQuery(params)}`);
}

export function listAcademicDepartments(params = {}) {
  return apiRequest(`/admin/academic-structure/departments${buildQuery(params)}`);
}

export function listAcademicPrograms(params = {}) {
  return apiRequest(`/admin/academic-structure/programs${buildQuery(params)}`);
}

export function listAcademicModalities(params = {}) {
  return apiRequest(`/admin/academic-structure/modalities${buildQuery(params)}`);
}

export function getAcademicTree(params = {}) {
  return apiRequest(`/admin/academic-structure/tree${buildQuery(params)}`);
}

export function getAcademicDetail(entityType, entityId) {
  return apiRequest(`/admin/academic-structure/${encodeURIComponent(entityType)}/${entityId}`);
}

export function getAcademicExportUrl(params = {}) {
  return `${BASE_URL}/admin/academic-structure/export${buildQuery(params)}`;
}

export function updateCollegeEntity(collegeId, payload) {
  return apiRequest(`/admin/colleges/${collegeId}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function changeCollegeStatus(collegeId, payload) {
  return apiRequest(`/admin/colleges/${collegeId}/status`, {
    method: 'POST',
    body: payload,
  });
}

export function createDepartmentEntity(payload) {
  return apiRequest('/admin/departments', {
    method: 'POST',
    body: payload,
  });
}

export function updateDepartmentEntity(departmentId, payload) {
  return apiRequest(`/admin/departments/${departmentId}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function changeDepartmentStatus(departmentId, payload) {
  return apiRequest(`/admin/departments/${departmentId}/status`, {
    method: 'POST',
    body: payload,
  });
}

export function createProgramEntity(payload) {
  return apiRequest('/admin/programs', {
    method: 'POST',
    body: payload,
  });
}

export function updateProgramEntity(programId, payload) {
  return apiRequest(`/admin/programs/${programId}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function changeProgramStatus(programId, payload) {
  return apiRequest(`/admin/programs/${programId}/status`, {
    method: 'POST',
    body: payload,
  });
}

export function bulkChangeAcademicStatus(payload) {
  return apiRequest('/admin/academic-structure/bulk-status', {
    method: 'POST',
    body: payload,
  });
}

// =========================================================================
// College Admin Read-Only Academic Structure API (GET only, server-scoped)
// =========================================================================

export function getCollegeAcademicOverview() {
  return apiRequest('/college/academic-structure/overview');
}

export function listCollegeAcademicDepartments(params = {}) {
  return apiRequest(`/college/academic-structure/departments${buildQuery(params)}`);
}

export function listCollegeAcademicPrograms(params = {}) {
  return apiRequest(`/college/academic-structure/programs${buildQuery(params)}`);
}

export function listCollegeAcademicModalities() {
  return apiRequest('/college/academic-structure/modalities');
}

export function getCollegeAcademicTree(params = {}) {
  return apiRequest(`/college/academic-structure/tree${buildQuery(params)}`);
}

export function getCollegeAcademicDetail(entityType, entityId) {
  return apiRequest(`/college/academic-structure/${encodeURIComponent(entityType)}/${entityId}`);
}

export function getCollegeAcademicExportUrl(params = {}) {
  return `${BASE_URL}/college/academic-structure/export${buildQuery(params)}`;
}
