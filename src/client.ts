import { SealGateError } from './errors';
import { type Fetch, Http } from './http';
import { Apps } from './resources/apps';
import { Credentials } from './resources/credentials';
import { Login } from './resources/login';
import { Recovery } from './resources/recovery';
import { Register } from './resources/register';
import { Users } from './resources/users';
import { readEnv } from './runtime';

export const DEFAULT_BASE_URL = 'https://api.sealgate.jp';
export const DEFAULT_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_RETRIES = 2;
export const API_KEY_ENV = 'SEALGATE_API_KEY';

export interface ClientOptions {
  /** Default `https://api.sealgate.jp`. */
  baseUrl?: string;
  /** Milliseconds per attempt. Default 30000. */
  timeout?: number;
  /** Retries after the first attempt. Default 2. `0` disables retries. */
  maxRetries?: number;
  /** Custom `fetch`. Default `globalThis.fetch`. */
  fetch?: Fetch;
}

/** Client for the SealGate API (`/v1`). Use it on your server only: never ship the API key to a browser or an app. */
export class SealGate {
  readonly register: Register;
  readonly login: Login;
  readonly users: Users;
  readonly credentials: Credentials;
  readonly recovery: Recovery;
  readonly apps: Apps;
  readonly baseUrl: string;

  /**
   * @param apiKey `sk_live_…` or `sk_test_…`. Defaults to the `SEALGATE_API_KEY` environment variable.
   */
  constructor(apiKey?: string, options: ClientOptions = {}) {
    const key = apiKey ?? readEnv(API_KEY_ENV);
    if (!key) {
      throw new SealGateError(
        `Missing API key. Pass it to new SealGate('sk_…') or set ${API_KEY_ENV}.`,
      );
    }
    const f = options.fetch ?? (globalThis as { fetch?: Fetch }).fetch;
    if (!f) {
      throw new SealGateError(
        'fetch is not available. Use Node.js 18 or later, or pass options.fetch.',
      );
    }
    const http = new Http({
      apiKey: key,
      baseUrl: (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, ''),
      timeout: options.timeout ?? DEFAULT_TIMEOUT_MS,
      maxRetries: options.maxRetries ?? DEFAULT_MAX_RETRIES,
      // Calling the global fetch without its this throws "Illegal invocation" on some runtimes
      fetch: options.fetch ?? ((input, init) => f(input, init)),
    });
    this.baseUrl = http.config.baseUrl;
    this.register = new Register(http);
    this.login = new Login(http);
    this.users = new Users(http);
    this.credentials = new Credentials(http);
    this.recovery = new Recovery(http);
    this.apps = new Apps(http);
  }
}
