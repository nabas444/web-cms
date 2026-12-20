import { apiRequest } from '../client.js';

function toQuery(params = {}) {
  const clean = Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
  );
  const qs = new URLSearchParams(clean).toString();
  return qs ? `?${qs}` : '';
}

export function getCollegeDashboard(params = {}, { signal } = {}) {
  return apiRequest(`/college/dashboard${toQuery(params)}`, { signal });
}

export function listCollegeRequests(params = {}) {
  return apiRequest(`/college/requests${toQuery(params)}`);
}

export function getCollegeRequest(requestId) {
  return apiRequest(`/college/requests/${requestId}`);
}

export function listOverdueTasks() {
  return apiRequest('/college/overdue');
}

export function remindOffice(taskId, note = null) {
  return apiRequest(`/college/tasks/${taskId}/remind`, { method: 'POST', body: { note } });
}

export function reassignTask(taskId, { officerUserId, note = null }) {
  return apiRequest(`/college/tasks/${taskId}/reassign`, {
    method: 'POST',
    body: { officerUserId, note },
  });
}

export function listUnassignedTasks() {
  return apiRequest('/college/tasks/unassigned');
}

export function listCollegeDepartments() {
  return apiRequest('/college/departments');
}

export function listCollegeOffices() {
  return apiRequest('/college/offices');
}

export function createCollegeOffice(payload) {
  return apiRequest('/college/offices', { method: 'POST', body: payload });
}

export function updateCollegeOffice(officeId, payload) {
  return apiRequest(`/college/offices/${officeId}`, { method: 'PATCH', body: payload });
}

export function deactivateCollegeOffice(officeId, reason) {
  return apiRequest(`/college/offices/${officeId}/deactivate`, {
    method: 'POST',
    body: { reason },
  });
}

export function reactivateCollegeOffice(officeId) {
  return apiRequest(`/college/offices/${officeId}/reactivate`, { method: 'POST' });
}

export function listCollegeStaff() {
  return apiRequest('/college/staff');
}

export function listEligibleCollegeOfficers() {
  return apiRequest('/college/staff/eligible-officers');
}

export function assignExistingCollegeOfficer(payload) {
  return apiRequest('/college/staff/assignments', { method: 'POST', body: payload });
}

export function removeCollegeOfficerAssignment(
  assignmentId,
  { reason = null, replacementUserId = null } = {}
) {
  return apiRequest(`/college/staff/assignments/${assignmentId}/remove`, {
    method: 'POST',
    body: {
      reason,
      ...(replacementUserId ? { replacementUserId: Number(replacementUserId) } : {}),
    },
  });
}

export function moveCollegeOfficerAssignment(assignmentId, payload) {
  return apiRequest(`/college/staff/assignments/${assignmentId}/move`, {
    method: 'POST',
    body: payload,
  });
}

export function listCollegeProposals(params = {}) {
  return apiRequest(`/college/proposals${toQuery(params)}`);
}

export function createCollegeProposal(payload) {
  return apiRequest('/college/proposals', { method: 'POST', body: payload });
}

export function withdrawCollegeProposal(proposalId) {
  return apiRequest(`/college/proposals/${proposalId}/withdraw`, { method: 'POST' });
}

export function createCollegeOfficer(payload) {
  return apiRequest('/college/staff', { method: 'POST', body: payload });
}

export function deactivateCollegeOfficer(userId) {
  return apiRequest(`/college/staff/${userId}/deactivate`, { method: 'POST' });
}

export function listCollegeRecords(params = {}) {
  return apiRequest(`/college/records${toQuery(params)}`);
}

export function getCollegeRecord(recordId) {
  return apiRequest(`/college/records/${recordId}`);
}

export function markRecordFiled(recordId) {
  return apiRequest(`/college/records/${recordId}/file`, { method: 'POST' });
}

export function getCollegeSettings() {
  return apiRequest('/college/settings');
}

export function updateCollegeSettings(payload) {
  return apiRequest('/college/settings', { method: 'PATCH', body: payload });
}

export function listCollegeAudit(params = {}) {
  return apiRequest(`/college/audit${toQuery(params)}`);
}

export function listOfficeTypesLookup() {
  return apiRequest('/lookups/office-types');
}

export function getCollegePeople(params = {}) {
  return apiRequest(`/college/people${toQuery(params)}`);
}

export function getCollegePersonDetail(userId) {
  return apiRequest(`/college/people/${userId}`);
}

export function getCollegePeopleExportUrl(params = {}) {
  return `/api/v1/college/people/export${toQuery(params)}`;
}
