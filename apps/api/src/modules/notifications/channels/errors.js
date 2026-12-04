import { PermanentError } from '../../../lib/errors.js';

export class RetryableError extends Error {}
export { PermanentError };

/** HTTP status → retry policy (08 §9): 429 and 5xx retry, other 4xx are permanent. */
export const classifyHttp = (status, message) =>
  status === 429 || status >= 500 ? new RetryableError(message) : new PermanentError(message);
