const BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';
const ACTING_ASSIGNMENT_STORAGE_KEY = 'aau-cms-acting-assignment';

let sessionExpiredHandler = null;
let inMemoryActingAssignmentId = null;

export function setSessionExpiredHandler(fn) {
  sessionExpiredHandler = fn;
}

export function getActingAssignmentId() {
  if (inMemoryActingAssignmentId) return inMemoryActingAssignmentId;
  try {
    const stored = window.localStorage?.getItem(ACTING_ASSIGNMENT_STORAGE_KEY);
    const num = Number(stored);
    if (Number.isInteger(num) && num > 0) {
      inMemoryActingAssignmentId = num;
      return num;
    }
  } catch {
    // Ignore storage failures
  }
  return null;
}

export function setActingAssignmentId(assignmentId) {
  const num = Number(assignmentId);
  if (Number.isInteger(num) && num > 0) {
    inMemoryActingAssignmentId = num;
    try {
      window.localStorage?.setItem(ACTING_ASSIGNMENT_STORAGE_KEY, String(num));
    } catch {
      // Ignore storage failures
    }
  } else {
    inMemoryActingAssignmentId = null;
    try {
      window.localStorage?.removeItem(ACTING_ASSIGNMENT_STORAGE_KEY);
    } catch {
      // Ignore storage failures
    }
  }
}

export class ApiError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiRequest(path, { method = 'GET', body, headers = {}, signal } = {}) {
  const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
  const actingAssignmentId = getActingAssignmentId();
  const requestHeaders = {
    Accept: 'application/json',
    ...(actingAssignmentId ? { 'X-Acting-Assignment': String(actingAssignmentId) } : {}),
    ...headers,
  };
  if (isMutating) {
    requestHeaders['X-Requested-With'] = 'aau-clearance';
  }

  let requestBody = body;
  if (body && !(body instanceof FormData)) {
    requestHeaders['Content-Type'] = 'application/json';
    requestBody = JSON.stringify(body);
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    credentials: 'include',
    headers: requestHeaders,
    body: requestBody,
    ...(signal ? { signal } : {}),
  });

  if (res.status === 204) return null;

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const err = data?.error || {};
    const code = err.code || 'INTERNAL_ERROR';
    if (res.status === 401 && (code === 'SESSION_EXPIRED' || code === 'SESSION_REVOKED') && sessionExpiredHandler) {
      sessionExpiredHandler({ code, message: err.message || null });
    }
    throw new ApiError(
      res.status,
      code,
      err.message || `Request failed (${res.status})`,
      err.details || []
    );
  }

  return data;
}
