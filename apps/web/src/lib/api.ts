export interface ApiErrorBody {
  code: string;
  message: string;
  details?: { path: string; message: string; reason?: string }[];
  requestId?: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: ApiErrorBody,
  ) {
    super(body.message);
  }
  get code() {
    return this.body.code;
  }
  /** Server `VALIDATION_FAILED` details keyed by field path (without the `body.` prefix) for react-hook-form. */
  fieldErrors(): Record<string, string> {
    return Object.fromEntries(
      (this.body.details ?? []).map((d) => [
        d.path.replace(/^(body|query|params|answers)\./, ''),
        d.message,
      ]),
    );
  }
}

type Init = Omit<RequestInit, 'body'> & { body?: unknown; idempotencyKey?: string };

/** Signed-in calls: same-origin cookie, JSON, the CSRF header on every change, errors as ApiError. */
export async function api<T = unknown>(path: string, init: Init = {}): Promise<T> {
  const { body, idempotencyKey, headers, ...rest } = init;
  const method = (rest.method ?? 'GET').toUpperCase();
  const res = await fetch(`/api/v1${path}`, {
    ...rest,
    method,
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(method !== 'GET' ? { 'X-Requested-With': 'saf-web' } : {}),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new ApiError(
      res.status,
      json?.error ?? { code: 'INTERNAL', message: 'Something went wrong' },
    );
    // A 401 on /auth/me only means "nobody is signed in" (useMe turns it into null). Treating it as an expired session
    // clears the cache while that very request is running, and the page then waits forever instead of showing sign in.
    if (res.status === 401 && !path.startsWith('/auth/login') && path !== '/auth/me')
      window.dispatchEvent(new CustomEvent('saf:unauthenticated'));
    throw err;
  }
  return json as T;
}

/** Unwraps `{ data }`. */
export const get = async <T>(path: string) => (await api<{ data: T }>(path)).data;
export const send = async <T = unknown>(method: string, path: string, body?: unknown) =>
  // a 204 has no body (resend invite, delete…): nothing to unwrap
  (await api<{ data: T } | undefined>(path, { method, body }))?.data as T;

export const newIdempotencyKey = () => crypto.randomUUID();

/** Candidate upload: multipart with the upload session token. Resolves with the new file's id and name. */
export async function uploadPublicFile(
  file: File,
  uploadToken: string,
): Promise<{ id: string; name: string }> {
  const body = new FormData();
  body.append('file', file);
  const res = await fetch('/api/v1/public/files', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'saf-web', 'X-Upload-Token': uploadToken },
    body,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok)
    throw new ApiError(
      res.status,
      json?.error ?? { code: 'INTERNAL', message: 'Upload failed. Try again.' },
    );
  return { id: json.data.fileId, name: json.data.name };
}
