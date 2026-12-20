const BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

let sessionExpiredHandler = null;

export function setSessionExpiredHandler(fn) {
  sessionExpiredHandler = fn;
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
  const requestHeaders = {
    Accept: 'application/json',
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
