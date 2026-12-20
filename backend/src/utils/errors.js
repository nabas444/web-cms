// Error codes from docs/04_openapi.yaml Conventions.

export const ERROR_CODES = Object.freeze({
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  SESSION_REVOKED: 'SESSION_REVOKED',
  FORBIDDEN: 'FORBIDDEN',
  CSRF_REJECTED: 'CSRF_REJECTED',
  NO_ROLE: 'NO_ROLE',
  ROLE_INVALID: 'ROLE_INVALID',
  ROLE_INCOMPLETE: 'ROLE_INCOMPLETE',
  ROLE_CONFLICT: 'ROLE_CONFLICT',
  DOMAIN_NOT_ALLOWED: 'DOMAIN_NOT_ALLOWED',
  ACCOUNT_INACTIVE: 'ACCOUNT_INACTIVE',
  ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  ACCOUNT_REMOVED: 'ACCOUNT_REMOVED',
  SELF_ACTION_NOT_ALLOWED: 'SELF_ACTION_NOT_ALLOWED',
  LAST_ADMIN_PROTECTED: 'LAST_ADMIN_PROTECTED',
  NOT_ELIGIBLE_FOR_FORM: 'NOT_ELIGIBLE_FOR_FORM',
  NOT_FOUND: 'NOT_FOUND',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  UNSUPPORTED_FILE_TYPE: 'UNSUPPORTED_FILE_TYPE',
  RATE_LIMITED: 'RATE_LIMITED',
  AI_QUOTA_EXCEEDED: 'AI_QUOTA_EXCEEDED',
  AI_UNAVAILABLE: 'AI_UNAVAILABLE',
  OPEN_REQUEST_EXISTS: 'OPEN_REQUEST_EXISTS',
  REQUEST_NOT_EDITABLE: 'REQUEST_NOT_EDITABLE',
  CANCEL_NOT_ALLOWED: 'CANCEL_NOT_ALLOWED',
  TASK_NOT_PENDING: 'TASK_NOT_PENDING',
  PAYMENT_VERIFICATION_REQUIRED: 'PAYMENT_VERIFICATION_REQUIRED',
  PAYMENT_NOT_READY: 'PAYMENT_NOT_READY',
  WORKFLOW_INVALID: 'WORKFLOW_INVALID',
  OFFICE_HAS_OPEN_TASKS: 'OFFICE_HAS_OPEN_TASKS',
  COLLEGE_HAS_OPEN_REQUESTS: 'COLLEGE_HAS_OPEN_REQUESTS',
  DUPLICATE_CODE: 'DUPLICATE_CODE',
  ROLE_COMBINATION_NOT_ALLOWED: 'ROLE_COMBINATION_NOT_ALLOWED',
  ADMIN_ALREADY_EXISTS: 'ADMIN_ALREADY_EXISTS',
  IMPORT_NOT_VALID: 'IMPORT_NOT_VALID',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
});

export class AppError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  toEnvelope() {
    return {
      error: {
        code: this.code,
        message: this.message,
        details: this.details,
      },
    };
  }
}

export const Errors = {
  validation: (message = 'Some fields need your attention.', details = []) =>
    new AppError(422, ERROR_CODES.VALIDATION_FAILED, message, details),
  unauthenticated: (code = ERROR_CODES.UNAUTHENTICATED, message = 'Sign in required.') =>
    new AppError(401, code, message),
  forbidden: (code = ERROR_CODES.FORBIDDEN, message = 'You do not have permission for this action.') =>
    new AppError(403, code, message),
  notFound: (message = 'Not found.') => new AppError(404, ERROR_CODES.NOT_FOUND, message),
  conflict: (code, message, details = []) => new AppError(409, code, message, details),
};
