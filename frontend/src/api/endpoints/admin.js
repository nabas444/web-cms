import { apiRequest } from '../client.js';

function toQuery(params = {}) {
  const clean = Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
  );
  const qs = new URLSearchParams(clean).toString();
  return qs ? `?${qs}` : '';
}

export function getAdminDashboard(params = {}, { signal } = {}) {
  return apiRequest(`/admin/dashboard${toQuery(params)}`, { signal });
}

export function getAdminWaitingQueues(params = {}, { signal } = {}) {
  return apiRequest(`/admin/dashboard/waiting-queues${toQuery(params)}`, { signal });
}

export function getAdminClearanceSummary(params = {}, { signal } = {}) {
  return apiRequest(`/admin/clearance-summary${toQuery(params)}`, { signal });
}

export function getStorageSummary() {
  return apiRequest('/admin/storage/summary');
}

export function cleanupOrphanedStorage() {
  return apiRequest('/admin/storage/cleanup-orphans', { method: 'POST' });
}

export function listColleges(params = {}) {
  return apiRequest(`/admin/colleges${toQuery(params)}`);
}

export function createCollege(payload) {
  return apiRequest('/admin/colleges', { method: 'POST', body: payload });
}

export function getCollegeDetail(collegeId) {
  return apiRequest(`/admin/colleges/${collegeId}`);
}

export function createCollegeAdministrator(collegeId, payload) {
  return apiRequest(`/admin/colleges/${collegeId}/administrator`, {
    method: 'POST',
    body: payload,
  });
}

export function listStaffUsers(params = {}) {
  return apiRequest(`/admin/users${toQuery(params)}`);
}

export function listUsers(params = {}) {
  return apiRequest(`/admin/users${toQuery(params)}`);
}

export function getUserLookups() {
  return apiRequest('/admin/users/lookups');
}

export function getUserExportUrl(params = {}) {
  return `/api/v1/admin/users/export${toQuery(params)}`;
}

export function getAdminUserDetail(userId) {
  return apiRequest(`/admin/users/${userId}`);
}

export function createAdminUser(payload) {
  return apiRequest('/admin/users', { method: 'POST', body: payload });
}

export function updateAdminUser(userId, payload) {
  return apiRequest(`/admin/users/${userId}`, { method: 'PATCH', body: payload });
}

export function changeAdminUserRole(userId, payload) {
  return apiRequest(`/admin/users/${userId}/role`, { method: 'PUT', body: payload });
}

export function changeAdminUserStatus(userId, payload) {
  return apiRequest(`/admin/users/${userId}/status`, { method: 'POST', body: payload });
}

export function removeAdminUserAccount(userId, payload) {
  return apiRequest(`/admin/users/${userId}/remove`, { method: 'POST', body: payload });
}

export function restoreAdminUserAccount(userId, payload) {
  return apiRequest(`/admin/users/${userId}/restore`, { method: 'POST', body: payload });
}

export function resendAdminUserInvite(userId) {
  return apiRequest(`/admin/users/${userId}/resend-invite`, { method: 'POST' });
}

export function resetAdminUserAccess(userId, reason) {
  return apiRequest(`/admin/users/${userId}/reset-access`, {
    method: 'POST',
    body: { reason },
  });
}

export function updateAdminUserEmailDeliverability(userId, payload) {
  return apiRequest(`/admin/users/${userId}/email-deliverability`, {
    method: 'POST',
    body: payload,
  });
}

export function listAdminUserEmailLogs(userId) {
  return apiRequest(`/admin/users/${userId}/email-logs`);
}

export function resendAdminEmailLog(emailLogId) {
  return apiRequest(`/admin/email-logs/${emailLogId}/resend`, { method: 'POST' });
}

export function bulkAdminUserAction(payload) {
  return apiRequest('/admin/users/bulk', { method: 'POST', body: payload });
}

export function inspectUserImport(file) {
  const form = new FormData();
  form.append('file', file);
  return apiRequest('/admin/users/import/inspect', { method: 'POST', body: form });
}

export function validateUserImport(file, { mapping = null, defaultRole = null } = {}) {
  const form = new FormData();
  form.append('file', file);
  if (mapping) form.append('mapping', JSON.stringify(mapping));
  if (defaultRole) form.append('defaultRole', defaultRole);
  return apiRequest('/admin/users/import/validate', { method: 'POST', body: form });
}

export function commitUserImport(batchId, payload) {
  return apiRequest(`/admin/users/import/${batchId}/commit`, { method: 'POST', body: payload });
}

export function getImportBatchDetail(batchId) {
  return apiRequest(`/admin/imports/${batchId}`);
}

export function deactivateUser(userId) {
  return apiRequest(`/admin/users/${userId}/deactivate`, { method: 'POST' });
}

export function getRoleMatrix() {
  return apiRequest('/admin/roles');
}

export function updateRolePermissions(roleId, payload) {
  return apiRequest(`/admin/roles/${roleId}/permissions`, {
    method: 'PUT',
    body: payload,
  });
}

export function resetRolePermissions(roleId, payload) {
  return apiRequest(`/admin/roles/${roleId}/permissions/reset`, {
    method: 'POST',
    body: payload,
  });
}

export function listDisplayTitles() {
  return apiRequest('/admin/display-titles');
}

export function setDisplayTitle(roleId, title) {
  return apiRequest(`/admin/display-titles/${roleId}`, { method: 'PUT', body: { title } });
}

export function listWorkflows() {
  return apiRequest('/admin/workflows');
}

export function getWorkflowDetail(typeCode) {
  return apiRequest(`/admin/workflows/${typeCode}`);
}

export function compareWorkflowVersions(typeCode, { from, to }) {
  return apiRequest(`/admin/workflows/${typeCode}/compare${toQuery({ from, to })}`);
}

export function previewWorkflowRoute(typeCode, payload) {
  return apiRequest(`/admin/workflows/${typeCode}/preview`, { method: 'POST', body: payload });
}

export function createWorkflowDraft(typeCode, payload = {}) {
  return apiRequest(`/admin/workflows/${typeCode}/drafts`, { method: 'POST', body: payload });
}

export function updateWorkflowDraftStages(workflowId, stages) {
  return apiRequest(`/admin/workflows/versions/${workflowId}/stages`, {
    method: 'PUT',
    body: { stages },
  });
}

export function checkWorkflowDraft(workflowId) {
  return apiRequest(`/admin/workflows/versions/${workflowId}/check`, { method: 'POST' });
}

export function publishWorkflowDraft(workflowId, payload) {
  return apiRequest(`/admin/workflows/versions/${workflowId}/publish`, {
    method: 'POST',
    body: payload,
  });
}

export function discardWorkflowDraft(workflowId) {
  return apiRequest(`/admin/workflows/versions/${workflowId}`, { method: 'DELETE' });
}

export function listCrossCollegeScopes() {
  return apiRequest('/admin/cross-college-scopes');
}

export function getCrossCollegeCoverage() {
  return apiRequest('/admin/cross-college-scopes/coverage');
}

export function createCrossCollegeRule(payload) {
  return apiRequest('/admin/cross-college-scopes', { method: 'POST', body: payload });
}

export function updateCrossCollegeRule(scopeId, payload) {
  return apiRequest(`/admin/cross-college-scopes/${scopeId}`, { method: 'PATCH', body: payload });
}

export function setCrossCollegeRuleStatus(scopeId, status) {
  return apiRequest(`/admin/cross-college-scopes/${scopeId}/status`, {
    method: 'PATCH',
    body: { status },
  });
}

export function setupStandardKennedyRules(payload) {
  return apiRequest('/admin/cross-college-scopes/kennedy-standard', {
    method: 'POST',
    body: payload,
  });
}

export function listAdminOffices(params = {}) {
  return apiRequest(`/admin/offices${toQuery(params)}`);
}

export function getAdminOfficeLookups() {
  return apiRequest('/admin/offices/lookups');
}

export function createAdminOffice(payload) {
  return apiRequest('/admin/offices', { method: 'POST', body: payload });
}

export function moveAdminOfficeOfficer(assignmentId, payload) {
  return apiRequest(`/admin/offices/assignments/${assignmentId}/move`, {
    method: 'POST',
    body: payload,
  });
}

export function getAdminProposalsSummary() {
  return apiRequest('/admin/proposals/summary');
}

export function listAdminProposals(params = {}) {
  return apiRequest(`/admin/proposals${toQuery(params)}`);
}

export function getAdminProposalDetail(proposalId) {
  return apiRequest(`/admin/proposals/${proposalId}`);
}

export function decideAdminProposal(proposalId, payload) {
  return apiRequest(`/admin/proposals/${proposalId}/decide`, {
    method: 'POST',
    body: payload,
  });
}

export function updateAdminOffice(officeId, payload) {
  return apiRequest(`/admin/offices/${officeId}`, { method: 'PATCH', body: payload });
}

export function deactivateAdminOffice(officeId, reason) {
  return apiRequest(`/admin/offices/${officeId}/deactivate`, {
    method: 'POST',
    body: { reason },
  });
}

export function reactivateAdminOffice(officeId) {
  return apiRequest(`/admin/offices/${officeId}/reactivate`, { method: 'POST' });
}

export function assignOfficerToAdminOffice(officeId, payload) {
  return apiRequest(`/admin/offices/${officeId}/assignments`, {
    method: 'POST',
    body: payload,
  });
}

export function removeAdminOfficerAssignment(assignmentId, payload = null) {
  const body =
    typeof payload === 'string'
      ? { reason: payload }
      : {
          reason: payload?.reason || null,
          ...(payload?.replacementUserId
            ? { replacementUserId: Number(payload.replacementUserId) }
            : {}),
        };
  return apiRequest(`/admin/offices/assignments/${assignmentId}/remove`, {
    method: 'POST',
    body,
  });
}

export function getPlatformSettings() {
  return apiRequest('/admin/settings');
}

export function updatePlatformSettings(payload) {
  return apiRequest('/admin/settings', { method: 'PATCH', body: payload });
}

export function listImports() {
  return apiRequest('/admin/imports');
}

export function uploadImportCsv(dataset, file) {
  const form = new FormData();
  form.append('dataset', dataset);
  form.append('file', file);
  return apiRequest('/admin/imports', { method: 'POST', body: form });
}

export function commitImportBatch(batchId) {
  return apiRequest(`/admin/imports/${batchId}/commit`, { method: 'POST' });
}

export function listGlobalAudit(params = {}) {
  return apiRequest(`/admin/audit${toQuery(params)}`);
}

// AI Knowledge Management (Phase 10, droppable first)
export function listKnowledgeDocuments() {
  return apiRequest('/admin/knowledge-documents');
}

export function getKnowledgeDocument(documentId) {
  return apiRequest(`/admin/knowledge-documents/${documentId}`);
}

export function createKnowledgeDocument(fields, file) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields || {})) {
    if (v !== undefined && v !== null && v !== '') form.append(k, String(v));
  }
  form.append('file', file);
  return apiRequest('/admin/knowledge-documents', { method: 'POST', body: form });
}

export function approveKnowledgeVersion(documentId, versionId, approvalReference) {
  return apiRequest(`/admin/knowledge-documents/${documentId}/versions/${versionId}/approve`, {
    method: 'POST',
    body: { approvalReference },
  });
}

export function retryKnowledgeIndexing(documentId, versionId) {
  return apiRequest(`/admin/knowledge-documents/${documentId}/versions/${versionId}/retry-index`, {
    method: 'POST',
  });
}

export function retireKnowledgeVersion(documentId, versionId) {
  return apiRequest(`/admin/knowledge-documents/${documentId}/versions/${versionId}/retire`, {
    method: 'POST',
  });
}

export function getAiUsageSummary() {
  return apiRequest('/admin/ai-usage');
}
