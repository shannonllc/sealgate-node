import type { Http } from '../http';
import type { RecoveryStartParams, RecoveryToken, RequestOptions } from '../types';

/** Recovery for a user who lost their device (`/v1/recovery/start`). */
export class Recovery {
  /** @internal */
  constructor(private readonly http: Http) {}

  /**
   * Issues a recovery token (15 minutes, single use) for `register.options({ recovery_token })`.
   * SealGate does not check who the user is: do that yourself first. Not retried on a 5xx or a network error.
   */
  start(params: RecoveryStartParams, options?: RequestOptions): Promise<RecoveryToken> {
    return this.http.request(
      { method: 'POST', path: '/v1/recovery/start', body: params, idempotent: false },
      options,
    );
  }
}
