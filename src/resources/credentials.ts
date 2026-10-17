import type { Http } from '../http';
import type {
  Credential,
  CredentialRenameParams,
  CredentialRevokeResult,
  RequestOptions,
} from '../types';
import { id } from './path';

/** Passkeys by ID (`/v1/credentials/:id`). */
export class Credentials {
  /** @internal */
  constructor(private readonly http: Http) {}

  /** Renames a passkey. 404 when it is revoked. */
  rename(
    credentialId: string,
    params: CredentialRenameParams,
    options?: RequestOptions,
  ): Promise<Credential> {
    return this.http.request(
      {
        method: 'PATCH',
        path: `/v1/credentials/${id(credentialId)}`,
        body: params,
        idempotent: true,
      },
      options,
    );
  }

  /** Revokes one passkey. */
  revoke(credentialId: string, options?: RequestOptions): Promise<CredentialRevokeResult> {
    return this.http.request(
      { method: 'DELETE', path: `/v1/credentials/${id(credentialId)}`, idempotent: true },
      options,
    );
  }
}
