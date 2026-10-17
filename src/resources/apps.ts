import type { Http } from '../http';
import type {
  App,
  AppUpdateParams,
  AuditList,
  AuditListParams,
  RequestOptions,
  Stats,
} from '../types';
import { id } from './path';

/** The API key's app (environment), by its ID `app_…` (`/v1/apps/:id`). Another app's ID is 404. */
export class Apps {
  /** @internal */
  constructor(private readonly http: Http) {}

  get(appId: string, options?: RequestOptions): Promise<App> {
    return this.http.request(
      { method: 'GET', path: `/v1/apps/${id(appId)}`, idempotent: true },
      options,
    );
  }

  /**
   * Changes `resident_key` and `user_verification` (the only settings an API key can change).
   * rp_id, origins, the webhook URL and `password_coexist_until` are changed in the dashboard.
   */
  update(appId: string, params: AppUpdateParams, options?: RequestOptions): Promise<App> {
    return this.http.request(
      { method: 'PATCH', path: `/v1/apps/${id(appId)}`, body: params, idempotent: true },
      options,
    );
  }

  /** Lists audit log entries, newest first (up to `limit`, at most 1000). */
  audit(appId: string, params: AuditListParams = {}, options?: RequestOptions): Promise<AuditList> {
    const since = params.since instanceof Date ? params.since.toISOString() : params.since;
    return this.http.request(
      {
        method: 'GET',
        path: `/v1/apps/${id(appId)}/audit`,
        query: { event: params.event, since, limit: params.limit },
        idempotent: true,
      },
      options,
    );
  }

  /** MAU and registrations for the last 6 months, logins for the last 30 days, users and transports. */
  stats(appId: string, options?: RequestOptions): Promise<Stats> {
    return this.http.request(
      { method: 'GET', path: `/v1/apps/${id(appId)}/stats`, idempotent: true },
      options,
    );
  }
}
