import type { Http } from '../http';
import type {
  LoginOptions,
  LoginOptionsParams,
  LoginResult,
  LoginVerifyParams,
  RequestOptions,
} from '../types';

/** Passkey login (`/v1/login/*`): start with `options()`, finish with `verify()`, then start your session. */
export class Login {
  /** @internal */
  constructor(private readonly http: Http) {}

  /**
   * Starts a login. Without `external_id` the user picks a passkey saved on the device (also for autofill).
   * Not retried on a 5xx or a network error.
   */
  options(params: LoginOptionsParams = {}, options?: RequestOptions): Promise<LoginOptions> {
    return this.http.request(
      { method: 'POST', path: '/v1/login/options', body: params, idempotent: false },
      options,
    );
  }

  /**
   * Verifies the signature and returns the user. The challenge is single use, so this is not retried on a
   * 5xx or a network error. Throws `VerificationError`, `PermissionError` (`credential_revoked`,
   * `origin_not_allowed`), `PaymentRequiredError` (`mau_limit`) or `ChallengeExpiredError`.
   */
  verify(params: LoginVerifyParams, options?: RequestOptions): Promise<LoginResult> {
    return this.http.request(
      { method: 'POST', path: '/v1/login/verify', body: params, idempotent: false },
      options,
    );
  }
}
