// API errors ({ "error": { "code", "message" } }) as one class per kind.

export type ErrorOptions = {
  status?: number;
  code?: string;
  cause?: unknown;
};

/** Base class for every error thrown by the SDK. */
export class SealGateError extends Error {
  override name = 'SealGateError';
  /** HTTP status. Undefined when no response was received. */
  readonly status: number | undefined;
  /** API error code, such as `invalid_request`, `not_found` or `challenge_expired`. Branch on this, not on `message`. */
  readonly code: string | undefined;

  constructor(message: string, options: ErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.status = options.status;
    this.code = options.code;
  }
}

/** 400 `invalid_request`: a parameter is missing or malformed. */
export class ValidationError extends SealGateError {
  override name = 'ValidationError';
}

/** 401 `invalid_api_key`: the API key is missing, wrong or revoked. */
export class AuthenticationError extends SealGateError {
  override name = 'AuthenticationError';
}

/**
 * 401 `verification_failed`: the passkey response did not verify (a bad signature, a user and passkey that do
 * not match, or an rp_id that does not match).
 */
export class VerificationError extends SealGateError {
  override name = 'VerificationError';
}

/** 402 `mau_limit`: an organization without a payment method reached the monthly MAU limit. */
export class PaymentRequiredError extends SealGateError {
  override name = 'PaymentRequiredError';
}

/** 403: `credential_revoked`, `origin_not_allowed` or `recovery_not_allowed`. See `code`. */
export class PermissionError extends SealGateError {
  override name = 'PermissionError';
}

/** 404 `not_found`: the user, passkey or app does not exist for this API key. */
export class NotFoundError extends SealGateError {
  override name = 'NotFoundError';
}

/** 410 `challenge_expired`: the challenge expired (5 minutes), was already used, or is unknown. Start again. */
export class ChallengeExpiredError extends SealGateError {
  override name = 'ChallengeExpiredError';
}

/** 429 `rate_limited`: too many requests. Thrown after retries are used up. */
export class RateLimitError extends SealGateError {
  override name = 'RateLimitError';
  /** Seconds to wait before retrying, from `retry-after`. */
  readonly retryAfter: number | undefined;

  constructor(message: string, options: ErrorOptions & { retryAfter?: number }) {
    super(message, options);
    this.retryAfter = options.retryAfter;
  }
}

/** Any other error response, including 5xx (`internal_error`). */
export class ApiError extends SealGateError {
  override name = 'ApiError';
}

/** The request could not reach the API (DNS, TCP, TLS) or was aborted. */
export class ConnectionError extends SealGateError {
  override name = 'ConnectionError';
}

/** The request did not complete within `timeout`. */
export class TimeoutError extends ConnectionError {
  override name = 'TimeoutError';
}

/** Signature verification of an incoming webhook failed. */
export class WebhookVerificationError extends SealGateError {
  override name = 'WebhookVerificationError';
}

/** Seconds from `retry-after` (seconds or HTTP date). */
export function parseRetryAfter(
  value: string | null,
  now: number = Date.now(),
): number | undefined {
  if (value === null || value.trim() === '') return undefined;
  const n = Number(value);
  if (Number.isFinite(n)) return Math.max(0, n);
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, (at - now) / 1000);
}

/** Builds the error for a non-2xx response. `text` is the raw response body. */
export function errorFromResponse(status: number, text: string, headers: Headers): SealGateError {
  let err: { code?: unknown; message?: unknown } = {};
  try {
    const parsed: unknown = JSON.parse(text);
    const e = (parsed as { error?: unknown } | null)?.error;
    if (e && typeof e === 'object') err = e as typeof err;
  } catch {
    // HTML from a proxy, empty body, etc.
  }
  const code = typeof err.code === 'string' ? err.code : undefined;
  const message = typeof err.message === 'string' ? err.message : `HTTP ${status}`;
  const options: ErrorOptions = { status, code };
  switch (status) {
    case 400:
      return new ValidationError(message, options);
    case 401:
      return code === 'verification_failed'
        ? new VerificationError(message, options)
        : new AuthenticationError(message, options);
    case 402:
      return new PaymentRequiredError(message, options);
    case 403:
      return new PermissionError(message, options);
    case 404:
      return new NotFoundError(message, options);
    case 410:
      return new ChallengeExpiredError(message, options);
    case 429:
      return new RateLimitError(message, {
        ...options,
        retryAfter: parseRetryAfter(headers.get('retry-after')),
      });
    default:
      return new ApiError(message, options);
  }
}
