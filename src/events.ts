// Webhooks sent by SealGate ({ type, timestamp, data }). Narrow on `type` to get the typed `data`.

interface Base<T extends string, D> {
  type: T;
  /** ISO 8601. */
  timestamp: string;
  data: { app_id: string } & D;
}

export type RegisterCompletedEvent = Base<
  'register.completed',
  { end_user_id: string; credential_id: string }
>;
/** `code` is the API error code, mostly `verification_failed` (or `origin_not_allowed`). */
export type RegisterFailedEvent = Base<'register.failed', { code: string }>;
export type LoginSucceededEvent = Base<
  'login.succeeded',
  { end_user_id: string; external_id: string; credential_id: string }
>;
/** `code` is the API error code, such as `verification_failed`, `credential_revoked` or `mau_limit`. */
export type LoginFailedEvent = Base<'login.failed', { code: string }>;
export type CredentialRevokedEvent = Base<
  'credential.revoked',
  { end_user_id: string; credential_id: string }
>;
/** The new name is not included: read it from the user's passkey list. */
export type CredentialRenamedEvent = Base<
  'credential.renamed',
  { end_user_id: string; credential_id: string }
>;
export type UserRevokedEvent = Base<'user.revoked', { end_user_id: string; revoked: number }>;
/** The new display name is not included: read it from the user list. */
export type UserUpdatedEvent = Base<'user.updated', { end_user_id: string }>;
export type UserDeletedEvent = Base<
  'user.deleted',
  { end_user_id: string; credentials_deleted: number }
>;
export type RecoveryIssuedEvent = Base<
  'recovery.issued',
  { external_id: string; reason: string | null }
>;

export type SealGateEvent =
  | RegisterCompletedEvent
  | RegisterFailedEvent
  | LoginSucceededEvent
  | LoginFailedEvent
  | CredentialRevokedEvent
  | CredentialRenamedEvent
  | UserRevokedEvent
  | UserUpdatedEvent
  | UserDeletedEvent
  | RecoveryIssuedEvent;

export type SealGateEventType = SealGateEvent['type'];
