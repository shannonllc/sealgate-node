// Inputs and results of /v1 (as in the API reference at https://sealgate.jp/en/docs). Times are ISO 8601 strings.

/** Options accepted by every method as the last argument. */
export interface RequestOptions {
  /** Milliseconds per attempt. Overrides the client's `timeout`. */
  timeout?: number;
  /** Retries after the first attempt. Overrides the client's `maxRetries`. */
  maxRetries?: number;
  /** Aborts the request (and any wait before a retry). */
  signal?: AbortSignal;
}

/**
 * The JSON that the browser SDK (or `navigator.credentials`) produced, passed through as is
 * (`RegistrationResponseJSON` or `AuthenticationResponseJSON`).
 */
export type PasskeyResponseJSON = Record<string, unknown>;

export interface CredentialDescriptorJSON {
  type: 'public-key';
  /** base64url */
  id: string;
  transports?: string[];
}

/** WebAuthn `PublicKeyCredentialCreationOptions` as JSON. Hand it to the browser SDK unchanged. */
export interface CreationOptionsJSON {
  rp: { id?: string; name: string };
  user: { id: string; name: string; displayName: string };
  /** base64url */
  challenge: string;
  pubKeyCredParams: { type: 'public-key'; alg: number }[];
  timeout?: number;
  excludeCredentials?: CredentialDescriptorJSON[];
  authenticatorSelection?: {
    residentKey?: ResidentKey;
    userVerification?: UserVerification;
    authenticatorAttachment?: string;
    requireResidentKey?: boolean;
  };
  attestation?: string;
  [key: string]: unknown;
}

/** WebAuthn `PublicKeyCredentialRequestOptions` as JSON. Hand it to the browser SDK unchanged. */
export interface RequestOptionsJSON {
  /** base64url */
  challenge: string;
  rpId?: string;
  timeout?: number;
  allowCredentials?: CredentialDescriptorJSON[];
  userVerification?: UserVerification;
  [key: string]: unknown;
}

// Registration

export interface RegisterOptionsParams {
  /** Your user ID (up to 200 characters). Prefer an ID that does not identify a person (not an email address). */
  external_id: string;
  /** Name shown in the authenticator dialog (an email address or a nickname, up to 64 characters). */
  display_name: string;
  /**
   * `true` when adding a passkey for a user who already has one. Decide it from your server's session,
   * never from a value the browser sent.
   */
  signed_in?: boolean;
  /** Recovery token from `recovery.start()`, for a user who lost their device. */
  recovery_token?: string;
}

export interface RegisterOptions {
  /** Pass to `register.verify()`. Single use, expires in 5 minutes. */
  challenge_id: string;
  end_user_id: string;
  options: CreationOptionsJSON;
}

export interface RegisterVerifyParams {
  challenge_id: string;
  /** The `RegistrationResponseJSON` from the browser, as is. */
  response: PasskeyResponseJSON;
  /** Device name (up to 64 characters; longer names are cut). */
  name?: string;
}

export interface RegisterResult {
  credential_id: string;
  end_user_id: string;
}

// Login

export interface LoginOptionsParams {
  /** Allows only this user's passkeys. Leave it out to let the user pick a passkey saved on the device. */
  external_id?: string;
}

export interface LoginOptions {
  /** Pass to `login.verify()`. Single use, expires in 5 minutes. */
  challenge_id: string;
  options: RequestOptionsJSON;
}

export interface LoginVerifyParams {
  challenge_id: string;
  /** The `AuthenticationResponseJSON` from the browser, as is. */
  response: PasskeyResponseJSON;
}

export interface LoginResult {
  end_user_id: string;
  /** Your user ID. Start your own session for this user. */
  external_id: string;
  credential_id: string;
  user_verified: boolean;
  /** `false` after the app's `password_coexist_until`; `true` when there is none or it has not passed. */
  password_allowed: boolean;
}

// Users and passkeys

export interface Credential {
  id: string;
  /** Device name, or `null`. */
  name: string | null;
  transports: string[];
  /** As reported by the authenticator; not verified. */
  aaguid: string | null;
  backup_eligible: boolean;
  backed_up: boolean;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface CredentialList {
  end_user_id: string;
  data: Credential[];
}

export interface CredentialRenameParams {
  /** 1 to 64 characters. Surrounding spaces and control characters are removed. */
  name: string;
}

export interface CredentialRevokeResult {
  credential_id: string;
  revoked_at: string | null;
}

export interface UserRevokeResult {
  end_user_id: string;
  /** Number of passkeys revoked. */
  revoked: number;
}

export interface UserUpdateParams {
  /** 1 to 64 characters. */
  display_name: string;
}

export interface User {
  end_user_id: string;
  external_id: string;
  display_name: string;
}

export interface UserDeleteResult {
  end_user_id: string;
  deleted: true;
  credentials_deleted: number;
}

// Recovery

export interface RecoveryStartParams {
  external_id: string;
  /** Kept in the audit log (for example "identity checked at the counter"). Up to 200 characters. */
  reason?: string;
}

export interface RecoveryToken {
  /** Pass to `register.options({ recovery_token })`. Valid for 15 minutes, single use. */
  recovery_token: string;
  expires_at: string;
}

// App (environment)

export type ResidentKey = 'required' | 'preferred' | 'discouraged';
export type UserVerification = 'required' | 'preferred';

export interface App {
  id: string;
  name: string;
  rp_id: string;
  rp_name: string;
  origins: string[];
  resident_key: ResidentKey;
  user_verification: UserVerification;
  password_coexist_until: string | null;
  webhook_url: string | null;
}

/** Only these two can be changed with an API key. Pass one or both. */
export interface AppUpdateParams {
  resident_key?: ResidentKey;
  user_verification?: UserVerification;
}

export type AuditEvent =
  | 'register.started'
  | 'register.completed'
  | 'register.failed'
  | 'login.started'
  | 'login.succeeded'
  | 'login.failed'
  | 'credential.revoked'
  | 'credential.renamed'
  | 'user.revoked'
  | 'user.updated'
  | 'user.deleted'
  | 'recovery.issued'
  | 'recovery.used'
  | 'app.updated'
  | 'api_key.created'
  | 'api_key.renamed'
  | 'api_key.revoked';

export interface AuditListParams {
  /** Only this event. */
  event?: AuditEvent;
  /** Only entries at or after this time (a `Date` or an ISO 8601 string). */
  since?: Date | string;
  /** Number of entries (default 200, up to 1000). */
  limit?: number;
}

export interface AuditEntry {
  id: string;
  event: AuditEvent;
  ok: boolean;
  end_user_id: string | null;
  credential_id: string | null;
  /** Of the request SealGate received: your server for API calls, not the user's device. */
  ip: string | null;
  user_agent: string | null;
  detail: Record<string, unknown> | null;
  at: string;
}

/** Newest first. The API returns one list (no further pages); narrow it with `since` and `limit`. */
export interface AuditList {
  data: AuditEntry[];
}

export interface Stats {
  /** Last 6 months (UTC calendar months, oldest first; this month so far). */
  mau: { month: string; users: number }[];
  registrations: { month: string; count: number }[];
  /** Last 30 days. */
  logins: { succeeded: number; failed: number };
  users: { total: number; with_passkey: number };
  /** Active passkeys by transport, most first (`unknown` when none was reported). */
  transports: { name: string; count: number }[];
}
