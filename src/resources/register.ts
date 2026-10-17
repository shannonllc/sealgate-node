import type { Http } from '../http';
import type {
  RegisterOptions,
  RegisterOptionsParams,
  RegisterResult,
  RegisterVerifyParams,
  RequestOptions,
} from '../types';

/** Passkey registration (`/v1/register/*`): start with `options()`, finish with `verify()`. */
export class Register {
  /** @internal */
  constructor(private readonly http: Http) {}

  /**
   * Starts a registration. Return the result to the browser SDK as is.
   * A user who already has a passkey needs `signed_in: true` or a `recovery_token` (403 `recovery_not_allowed`).
   * Not retried on a 5xx or a network error.
   */
  options(params: RegisterOptionsParams, options?: RequestOptions): Promise<RegisterOptions> {
    return this.http.request(
      { method: 'POST', path: '/v1/register/options', body: params, idempotent: false },
      options,
    );
  }

  /**
   * Verifies the authenticator's response and saves the passkey. The challenge is single use, so this is
   * not retried on a 5xx or a network error. Throws `VerificationError`, `PermissionError`
   * (`origin_not_allowed`) or `ChallengeExpiredError`.
   */
  verify(params: RegisterVerifyParams, options?: RequestOptions): Promise<RegisterResult> {
    return this.http.request(
      { method: 'POST', path: '/v1/register/verify', body: params, idempotent: false },
      options,
    );
  }
}
