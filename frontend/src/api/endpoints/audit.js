import { apiRequest } from '../client.js';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

function buildQuery(params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== 'ALL') {
      qs.set(k, String(v));
    }
  });
  const s = qs.toString();
  return s ? `?${s}` : '';
}

// Per-user "My activity" (all 4 roles, server-scoped to session user)
export function getMyActivitySummary() {
  return apiRequest('/me/activity/summary');
}

export function listMyActivity(params = {}) {
  return apiRequest(`/me/activity${buildQuery(params)}`);
}

export function getMyActivityExportUrl(params = {}) {
  return `${BASE_URL}/me/activity/export${buildQuery(params)}`;
}

// System Admin Global Audit Log (append-only)
export function getGlobalAuditOverview() {
  return apiRequest('/admin/audit/overview');
}

export function listGlobalAudit(params = {}) {
  return apiRequest(`/admin/audit${buildQuery(params)}`);
}

export function getGlobalAuditDetail(auditId) {
  return apiRequest(`/admin/audit/${auditId}`);
}

export function getGlobalAuditExportUrl(params = {}) {
  return `${BASE_URL}/admin/audit/export${buildQuery(params)}`;
}
