const STATUS = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INVALID_STATE: 409,
  TOKEN_INVALID: 410,
  RATE_LIMITED: 429,
  INTEGRATION_FAILED: 502,
  INTERNAL: 500,
};

export class AppError extends Error {
  constructor(code, message, details) {
    super(message);
    this.code = code;
    this.status = STATUS[code] ?? 500;
    this.details = details;
  }

  static fromZod(error, part = 'body') {
    const details = error.issues.map((i) => ({
      path: [part, ...i.path].join('.'),
      message: i.message,
    }));
    return new AppError('VALIDATION_FAILED', 'Some fields are invalid', details);
  }
}

/** Thrown by job handlers when retrying cannot help. */
export class PermanentError extends Error {}
