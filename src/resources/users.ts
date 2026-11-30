import type { Http } from '../http';
import type {
  Credential,
  CredentialList,
  CredentialRenameParams,
  CredentialRevokeResult,
  RequestOptions,
  User,
  UserDeleteResult,
  UserRevokeResult,
  UserUpdateParams,
} from '../types';
import { id } from './path';

/** Users by your `external_id` (`/v1/users/:external_id`). */
export class Users {
  /** @internal */
  constructor(private readonly http: Http) {}

  /** Lists the user's passkeys, revoked ones included (`revoked_at`). */
  listCredentials(externalId: string, options?: RequestOptions): Promise<CredentialList> {
    return this.http.request(
      { method: 'GET', path: `/v1/users/${id(externalId)}/credentials`, idempotent: true },
      options,
    );
  }

  /**
   * Changes the display name SealGate stores for the user. Registering more passkeys does not change it.
   * The name already saved with passkeys on the user's devices does not change. 404 when the user does not exist.
   */
  update(externalId: string, params: UserUpdateParams, options?: RequestOptions): Promise<User> {
    return this.http.request(
      { method: 'PATCH', path: `/v1/users/${id(externalId)}`, body: params, idempotent: true },
      options,
    );
  }

  /** Renames one of the user's passkeys. 404 when it is revoked or belongs to another user. */
  renameCredential(
    externalId: string,
    credentialId: string,
    params: CredentialRenameParams,
    options?: RequestOptions,
  ): Promise<Credential> {
    return this.http.request(
      {
        method: 'PATCH',
        path: `/v1/users/${id(externalId)}/credentials/${id(credentialId)}`,
        body: params,
        idempotent: true,
      },
      options,
    );
  }

  /** Revokes one of the user's passkeys. 404 when it is already revoked or belongs to another user. */
  revokeCredential(
    externalId: string,
    credentialId: string,
    options?: RequestOptions,
  ): Promise<CredentialRevokeResult> {
    return this.http.request(
      {
        method: 'DELETE',
        path: `/v1/users/${id(externalId)}/credentials/${id(credentialId)}`,
        idempotent: true,
      },
      options,
    );
  }

  /**
   * Revokes all of the user's passkeys (for example after an account takeover). The user and the audit log
   * stay. Not retried on a 5xx or a network error.
   */
  revoke(externalId: string, options?: RequestOptions): Promise<UserRevokeResult> {
    return this.http.request(
      { method: 'POST', path: `/v1/users/${id(externalId)}/revoke`, idempotent: false },
      options,
    );
  }

  /**
   * Deletes the user (passkeys, challenges, recovery tokens and the display name). The audit log keeps counts
   * and times only. Cannot be undone; registering the same `external_id` again makes a new user.
   */
  delete(externalId: string, options?: RequestOptions): Promise<UserDeleteResult> {
    return this.http.request(
      { method: 'DELETE', path: `/v1/users/${id(externalId)}`, idempotent: true },
      options,
    );
  }
}
