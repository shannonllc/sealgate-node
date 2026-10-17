// Retries, timeouts, error classes and client options.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRetryAfter } from '../src/errors';
import { backoff, MAX_RATE_LIMIT_WAIT_MS, rateLimitWait } from '../src/http';
import {
  ApiError,
  AuthenticationError,
  ChallengeExpiredError,
  ConnectionError,
  NotFoundError,
  PaymentRequiredError,
  PermissionError,
  RateLimitError,
  SealGate,
  SealGateError,
  TimeoutError,
  ValidationError,
  VERSION,
  VerificationError,
} from '../src/index';
import { apiError, client, fakeFetch, hang, json } from './helpers';

const APP = { id: 'app_1' };

/** Runs p to the end on fake timers (skipping the waits between retries). */
async function settle<T>(p: PromiseLike<T>): Promise<{ value?: T; error?: unknown }> {
  const out = Promise.resolve(p).then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  await vi.runAllTimersAsync();
  return out;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('client options', () => {
  it('sends Authorization, Accept and User-Agent with the SDK version; no body on GET', async () => {
    const f = fakeFetch(json(200, APP));
    await client(f.fn).apps.get('app_1');
    expect(f.calls[0]?.headers).toEqual({
      authorization: 'Bearer sk_test_abc',
      accept: 'application/json',
      'user-agent': `sealgate-node/${VERSION}`,
    });
    expect(f.calls[0]?.body).toBeUndefined();
  });

  it('sends JSON bodies with content-type', async () => {
    const f = fakeFetch(json(200, { challenge_id: 'chl_1', options: {} }));
    await client(f.fn).login.options({ external_id: 'u1' });
    expect(f.calls[0]?.headers['content-type']).toBe('application/json');
    expect(f.calls[0]?.body).toEqual({ external_id: 'u1' });
  });

  it('reads the API key from SEALGATE_API_KEY', async () => {
    vi.stubEnv('SEALGATE_API_KEY', 'sk_live_env');
    const f = fakeFetch(json(200, APP));
    await new SealGate(undefined, { fetch: f.fn }).apps.get('app_1');
    expect(f.calls[0]?.headers.authorization).toBe('Bearer sk_live_env');
  });

  it('throws without an API key', () => {
    vi.stubEnv('SEALGATE_API_KEY', '');
    expect(() => new SealGate()).toThrow(SealGateError);
    expect(() => new SealGate('')).toThrow(/SEALGATE_API_KEY/);
  });

  it('default base URL is https://api.sealgate.jp; trailing slashes are removed', async () => {
    const f = fakeFetch(json(200, APP));
    const sg = new SealGate('sk_test_x', { fetch: f.fn });
    expect(sg.baseUrl).toBe('https://api.sealgate.jp');
    await sg.apps.get('app_1');
    expect(f.calls[0]?.url.href).toBe('https://api.sealgate.jp/v1/apps/app_1');
    const local = new SealGate('sk_test_x', { baseUrl: 'http://localhost:3003//', fetch: f.fn });
    expect(local.baseUrl).toBe('http://localhost:3003');
  });

  it('uses globalThis.fetch by default, called without a this binding', async () => {
    const seen: unknown[] = [];
    vi.stubGlobal('fetch', function (this: unknown) {
      seen.push(this);
      return Promise.resolve(json(200, APP));
    });
    await new SealGate('sk_test_x').apps.get('app_1');
    expect(seen).toEqual([undefined]);
  });

  it('throws when fetch is not available', () => {
    vi.stubGlobal('fetch', undefined);
    expect(() => new SealGate('sk_test_x')).toThrow(/fetch is not available/);
  });

  it('an empty 2xx body resolves to undefined', async () => {
    const f = fakeFetch(new Response('', { status: 200 }));
    expect(await client(f.fn).apps.get('app_1')).toBeUndefined();
  });

  it('invalid JSON in a 2xx is an ApiError and is not retried', async () => {
    const f = fakeFetch(new Response('<html>', { status: 200 }));
    const e = (await client(f.fn)
      .apps.get('app_1')
      .catch((x) => x)) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status: 200, message: 'Invalid JSON in response (HTTP 200)' });
    expect(e.cause).toBeInstanceOf(SyntaxError);
    expect(f.calls).toHaveLength(1);
  });
});

describe('errors', () => {
  const cases: [number, string, new (...a: never[]) => SealGateError][] = [
    [400, 'invalid_request', ValidationError],
    [401, 'invalid_api_key', AuthenticationError],
    [401, 'verification_failed', VerificationError],
    [402, 'mau_limit', PaymentRequiredError],
    [403, 'credential_revoked', PermissionError],
    [403, 'origin_not_allowed', PermissionError],
    [403, 'recovery_not_allowed', PermissionError],
    [404, 'not_found', NotFoundError],
    [410, 'challenge_expired', ChallengeExpiredError],
    [418, 'teapot', ApiError],
  ];
  for (const [status, code, cls] of cases) {
    it(`${status} ${code} → ${cls.name}`, async () => {
      const f = fakeFetch(apiError(status, code));
      const e = (await client(f.fn)
        .login.verify({ challenge_id: 'chl_1', response: {} })
        .catch((x) => x)) as SealGateError;
      expect(e).toBeInstanceOf(cls);
      expect(e).toBeInstanceOf(SealGateError);
      expect(e.name).toBe(cls.name);
      expect(e).toMatchObject({ status, code, message: `m ${status}` });
      expect(f.calls).toHaveLength(1);
    });
  }

  it('a body that is not the API error shape falls back to HTTP <status>', async () => {
    const f = fakeFetch(
      new Response('<html>bad gateway</html>', { status: 502 }),
      new Response('null', { status: 400 }),
      json(401, { error: 'invalid_api_key', message: 'flat' }),
      json(404, { error: { code: 1, message: 2 } }),
    );
    const sg = client(f.fn, { maxRetries: 0 });
    const get = () => sg.apps.get('a').catch((x) => x as SealGateError);
    expect(await get()).toMatchObject({
      name: 'ApiError',
      status: 502,
      code: undefined,
      message: 'HTTP 502',
    });
    expect(await get()).toMatchObject({
      name: 'ValidationError',
      status: 400,
      message: 'HTTP 400',
    });
    expect(await get()).toMatchObject({
      name: 'AuthenticationError',
      code: undefined,
      message: 'HTTP 401',
    });
    expect(await get()).toMatchObject({
      name: 'NotFoundError',
      code: undefined,
      message: 'HTTP 404',
    });
  });
});

describe('retries', () => {
  it('retries GET on 5xx with backoff, then succeeds', async () => {
    vi.useFakeTimers();
    const f = fakeFetch(apiError(500, 'internal_error'), apiError(503, 'x'), json(200, APP));
    const r = await settle(client(f.fn).apps.get('app_1'));
    expect(r.value).toEqual(APP);
    expect(f.calls).toHaveLength(3);
  });

  it('gives up after maxRetries and throws the last error', async () => {
    vi.useFakeTimers();
    const f = fakeFetch(apiError(500, 'internal_error'));
    const r = await settle(client(f.fn, { maxRetries: 1 }).apps.get('app_1'));
    expect(r.error).toBeInstanceOf(ApiError);
    expect(f.calls).toHaveLength(2);
  });

  it('a per-request maxRetries overrides the client', async () => {
    vi.useFakeTimers();
    const f = fakeFetch(apiError(500, 'internal_error'));
    const r = await settle(client(f.fn).apps.get('app_1', { maxRetries: 0 }));
    expect(r.error).toBeInstanceOf(ApiError);
    expect(f.calls).toHaveLength(1);
  });

  it('does not retry POST on 5xx or a network error (the challenge is single use)', async () => {
    const f = fakeFetch(apiError(500, 'internal_error'));
    const e = await client(f.fn)
      .login.verify({ challenge_id: 'c', response: {} })
      .catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(f.calls).toHaveLength(1);
    const g = fakeFetch(new TypeError('fetch failed'));
    const e2 = await client(g.fn)
      .register.verify({ challenge_id: 'c', response: {} })
      .catch((x) => x);
    expect(e2).toBeInstanceOf(ConnectionError);
    expect((e2 as Error).message).toBe('Connection error: fetch failed');
    expect(g.calls).toHaveLength(1);
  });

  it('retries 429 even for POST, waiting retry-after', async () => {
    vi.useFakeTimers();
    const f = fakeFetch(
      apiError(429, 'rate_limited', 'slow', { 'retry-after': '2' }),
      json(201, { recovery_token: 'rt_1' }),
    );
    const p = client(f.fn).recovery.start({ external_id: 'u1' });
    await vi.advanceTimersByTimeAsync(1999);
    expect(f.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await p).recovery_token).toBe('rt_1');
    expect(f.calls).toHaveLength(2);
  });

  it('429 without retry-after uses backoff; after retries it is a RateLimitError', async () => {
    vi.useFakeTimers();
    const f = fakeFetch(apiError(429, 'rate_limited', 'slow', { 'retry-after': '3' }));
    const r = await settle(client(f.fn, { maxRetries: 1 }).apps.get('app_1'));
    expect(r.error).toBeInstanceOf(RateLimitError);
    expect((r.error as RateLimitError).retryAfter).toBe(3);
    const g = fakeFetch(apiError(429, 'rate_limited'), json(200, APP));
    expect((await settle(client(g.fn).apps.get('app_1'))).value).toEqual(APP);
    expect(g.calls).toHaveLength(2);
  });

  it('does not wait for a 429 longer than a minute', async () => {
    const f = fakeFetch(apiError(429, 'rate_limited', 'slow', { 'retry-after': '61' }));
    const e = (await client(f.fn)
      .apps.get('app_1')
      .catch((x) => x)) as RateLimitError;
    expect(e.retryAfter).toBe(61);
    expect(f.calls).toHaveLength(1);
  });

  it('retries a network error on GET', async () => {
    vi.useFakeTimers();
    const f = fakeFetch(new TypeError('socket hang up'), json(200, APP));
    expect((await settle(client(f.fn).apps.get('app_1'))).value).toEqual(APP);
  });

  it('a non-Error rejection is reported as a connection error', async () => {
    const f = fakeFetch(() => Promise.reject('boom'));
    const e = await client(f.fn, { maxRetries: 0 })
      .apps.get('a')
      .catch((x) => x);
    expect(e).toMatchObject({ name: 'ConnectionError', message: 'Connection error: boom' });
  });
});

describe('timeouts and abort', () => {
  it('times out each attempt and retries GET', async () => {
    vi.useFakeTimers();
    const f = fakeFetch(hang, json(200, APP));
    const p = settle(client(f.fn, { timeout: 100 }).apps.get('app_1'));
    expect((await p).value).toEqual(APP);
    expect(f.calls).toHaveLength(2);
  });

  it('TimeoutError is a ConnectionError; POST is not retried', async () => {
    vi.useFakeTimers();
    const f = fakeFetch(hang);
    const r = await settle(client(f.fn).login.options({}, { timeout: 50 }));
    expect(r.error).toBeInstanceOf(TimeoutError);
    expect(r.error).toBeInstanceOf(ConnectionError);
    expect((r.error as Error).message).toBe('Request timed out after 50 ms');
    expect(f.calls).toHaveLength(1);
  });

  it('an already aborted signal does not send', async () => {
    const f = fakeFetch(json(200, APP));
    const ctrl = new AbortController();
    ctrl.abort(new Error('stop'));
    const e = await client(f.fn)
      .apps.get('a', { signal: ctrl.signal })
      .catch((x) => x);
    expect(e).toMatchObject({ name: 'ConnectionError', message: 'Request was aborted' });
    expect(f.calls).toHaveLength(0);
  });

  it('aborting during a request stops without retrying', async () => {
    const f = fakeFetch(hang);
    const ctrl = new AbortController();
    const p = client(f.fn).apps.get('a', { signal: ctrl.signal });
    await vi.waitFor(() => expect(f.calls).toHaveLength(1));
    ctrl.abort();
    const e = await p.catch((x) => x);
    expect(e).toMatchObject({ name: 'ConnectionError', message: 'Request was aborted' });
    expect(f.calls).toHaveLength(1);
  });

  it('aborting while waiting to retry stops the wait', async () => {
    vi.useFakeTimers();
    const f = fakeFetch(apiError(500, 'internal_error'));
    const ctrl = new AbortController();
    const p = client(f.fn)
      .apps.get('a', { signal: ctrl.signal })
      .catch((x) => x);
    await vi.advanceTimersByTimeAsync(10);
    ctrl.abort();
    const e = await p;
    expect(e).toMatchObject({ name: 'ConnectionError', message: 'Request was aborted' });
    expect(f.calls).toHaveLength(1);
  });

  it('an abort after the last failure throws that failure', async () => {
    const ctrl = new AbortController();
    const f = fakeFetch(() => {
      ctrl.abort();
      return apiError(500, 'internal_error');
    });
    const e = await client(f.fn)
      .apps.get('a', { signal: ctrl.signal })
      .catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
  });
});

describe('helpers', () => {
  it('backoff doubles up to 8 s with ±25% jitter', () => {
    expect(backoff(0, () => 0.5)).toBe(500);
    expect(backoff(1, () => 0)).toBe(750);
    expect(backoff(2, () => 1)).toBe(2500);
    expect(backoff(10, () => 0.5)).toBe(8000);
    expect(backoff(0)).toBeGreaterThanOrEqual(375);
  });

  it('parseRetryAfter reads seconds and HTTP dates', () => {
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter(' ')).toBeUndefined();
    expect(parseRetryAfter('5')).toBe(5);
    expect(parseRetryAfter('-1')).toBe(0);
    const now = Date.parse('2026-10-17T00:00:00Z');
    expect(parseRetryAfter('Sat, 17 Oct 2026 00:00:10 GMT', now)).toBe(10);
    expect(parseRetryAfter('Sat, 17 Oct 2026 00:00:10 GMT', now + 20_000)).toBe(0);
    expect(parseRetryAfter('soon')).toBeUndefined();
    expect(parseRetryAfter('Sat, 17 Oct 2099 00:00:10 GMT')).toBeGreaterThan(0);
  });

  it('rateLimitWait is retry-after in milliseconds', () => {
    expect(rateLimitWait(new Headers({ 'retry-after': '1.5' }))).toBe(1500);
    expect(rateLimitWait(new Headers())).toBeUndefined();
    expect(MAX_RATE_LIMIT_WAIT_MS).toBe(60_000);
  });
});
