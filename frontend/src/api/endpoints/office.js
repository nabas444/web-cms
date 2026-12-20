import { apiRequest } from '../client.js';

function toQuery(params = {}) {
  const clean = Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
  );
  const qs = new URLSearchParams(clean).toString();
  return qs ? `?${qs}` : '';
}

export function getOfficeDashboard(params = {}, { signal } = {}) {
  return apiRequest(`/office/dashboard${toQuery(params)}`, { signal });
}

export function listOfficeTasks(params = {}) {
  return apiRequest(`/office/tasks${toQuery(params)}`);
}

export function getNextTask() {
  return apiRequest('/office/tasks/next');
}

export function getTaskReview(taskId) {
  return apiRequest(`/office/tasks/${taskId}`);
}

export function approveTask(taskId, { internalNote = null } = {}) {
  return apiRequest(`/office/tasks/${taskId}/approve`, {
    method: 'POST',
    body: { internalNote },
  });
}

export function returnTask(taskId, { reasonCategoryId = null, reason, internalNote = null, correctItemIds }) {
  return apiRequest(`/office/tasks/${taskId}/return`, {
    method: 'POST',
    body: { reasonCategoryId, reason, internalNote, correctItemIds },
  });
}

export function listMyDecisions(params = {}) {
  return apiRequest(`/office/decisions${toQuery(params)}`);
}

export function listRegistrarRecords(params = {}) {
  return apiRequest(`/office/records${toQuery(params)}`);
}

export function getRegistrarRecord(requestId) {
  return apiRequest(`/office/records/${requestId}`);
}

export function getReturnOptions(taskId) {
  return apiRequest(`/lookups/return-options${toQuery({ taskId })}`);
}

export function verifyPaymentAndApprove(taskId, { internalNote = null } = {}) {
  return apiRequest(`/office/tasks/${taskId}/payment-verification/approve`, {
    method: 'POST',
    body: { internalNote },
  });
}

export function returnPaymentEvidence(
  taskId,
  { reasonCategoryId = null, reason, internalNote = null, correctItemIds }
) {
  return apiRequest(`/office/tasks/${taskId}/payment-verification/return`, {
    method: 'POST',
    body: { reasonCategoryId, reason, internalNote, correctItemIds },
  });
}

export function listMyAccessLog(params = {}) {
  return apiRequest(`/office/access-log${toQuery(params)}`);
}
