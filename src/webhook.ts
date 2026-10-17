// Verifying webhooks on the receiving side (Standard Webhooks).
//   webhook-id / webhook-timestamp (seconds) / webhook-signature: "v1,<base64>" (several, space-separated, during a rotation)
//   The signed content is `${id}.${timestamp}.${body}`; the key is the base64-decoded part after whsec_.
import { SealGateError, WebhookVerificationError } from './errors';
import type { SealGateEvent } from './events';
import { webCrypto } from './runtime';

/** Headers as a `Headers` object or a plain object (Node's `req.headers`). Names are case-insensitive. */
export type WebhookHeaders =
  | { get(name: string): string | null }
  | Record<string, string | string[] | undefined>;

/** Raw request body. `Buffer` is a `Uint8Array`. */
export type WebhookPayload = string | Uint8Array | ArrayBuffer;

export interface WebhookOptions {
  /** Allowed clock difference in seconds, both ways. Default 300. */
  tolerance?: number;
}

const PREFIX = 'whsec_';
const enc = new TextEncoder();
const dec = new TextDecoder();

function base64Decode(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function base64Encode(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function header(headers: WebhookHeaders, name: string): string | undefined {
  if (typeof headers.get === 'function') {
    return (headers as { get(name: string): string | null }).get(name) ?? undefined;
  }
  for (const [k, v] of Object.entries(headers as Record<string, string | string[] | undefined>)) {
    if (k.toLowerCase() === name) return Array.isArray(v) ? v[0] : v;
  }
  return undefined;
}

function bytesOf(payload: WebhookPayload): Uint8Array {
  if (typeof payload === 'string') return enc.encode(payload);
  if (payload instanceof Uint8Array) return payload;
  if (payload instanceof ArrayBuffer) return new Uint8Array(payload);
  throw new WebhookVerificationError(
    'Payload must be the raw request body (string, Buffer, Uint8Array or ArrayBuffer), not a parsed object',
  );
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(a.length + b.length));
  out.set(a);
  out.set(b, a.length);
  return out;
}

function keyOf(secret: string): Uint8Array<ArrayBuffer> {
  if (typeof secret !== 'string' || secret === '') {
    throw new SealGateError('Webhook secret is required');
  }
  try {
    return base64Decode(secret.startsWith(PREFIX) ? secret.slice(PREFIX.length) : secret);
  } catch (e) {
    throw new SealGateError('Webhook secret is not valid base64 (expected whsec_…)', { cause: e });
  }
}

/** Verifies webhooks signed in the Standard Webhooks format. Most code can use `verifyWebhook()` instead. */
export class Webhook {
  private readonly keys: Uint8Array<ArrayBuffer>[];
  private readonly tolerance: number;
  private cryptoKeys: Promise<CryptoKey[]> | undefined;

  /**
   * @param secret The signing secret (`whsec_…`). Pass several while you switch to a new secret: any of them verifies.
   */
  constructor(secret: string | readonly string[], options: WebhookOptions = {}) {
    const list: string[] = Array.isArray(secret)
      ? [...(secret as readonly string[])]
      : [secret as string];
    if (!list.length) throw new SealGateError('Webhook secret is required');
    this.keys = list.map(keyOf);
    this.tolerance = options.tolerance ?? 300;
  }

  private importKeys(): Promise<CryptoKey[]> {
    this.cryptoKeys ??= webCrypto().then((c) =>
      Promise.all(
        this.keys.map((k) =>
          c.subtle.importKey('raw', k, { name: 'HMAC', hash: 'SHA-256' }, false, [
            'sign',
            'verify',
          ]),
        ),
      ),
    );
    return this.cryptoKeys;
  }

  /**
   * Verifies the signature and timestamp, then returns the parsed body.
   * Throws `WebhookVerificationError` when verification fails.
   * @param payload The raw request body, exactly as received.
   */
  async verify<T = unknown>(payload: WebhookPayload, headers: WebhookHeaders): Promise<T> {
    const id = header(headers, 'webhook-id');
    const timestamp = header(headers, 'webhook-timestamp');
    const signature = header(headers, 'webhook-signature');
    if (!id || !timestamp || !signature) {
      throw new WebhookVerificationError('Missing required headers');
    }

    const ts = Number(timestamp);
    if (!/^\d+$/.test(timestamp) || !Number.isSafeInteger(ts)) {
      throw new WebhookVerificationError('Invalid webhook-timestamp header');
    }
    const now = Math.floor(Date.now() / 1000);
    if (now - ts > this.tolerance) throw new WebhookVerificationError('Message timestamp too old');
    if (ts - now > this.tolerance) throw new WebhookVerificationError('Message timestamp too new');

    const body = bytesOf(payload);
    const signed = concat(enc.encode(`${id}.${timestamp}.`), body);
    const keys = await this.importKeys();
    const subtle = (await webCrypto()).subtle;
    for (const part of signature.split(' ')) {
      const [version, sig] = part.split(',');
      if (version !== 'v1' || !sig) continue;
      let expected: Uint8Array<ArrayBuffer>;
      try {
        expected = base64Decode(sig);
      } catch {
        continue;
      }
      for (const key of keys) {
        // subtle.verify compares in constant time
        if (await subtle.verify('HMAC', key, expected, signed)) {
          try {
            return JSON.parse(dec.decode(body)) as T;
          } catch (e) {
            throw new WebhookVerificationError('Payload is not valid JSON', { cause: e });
          }
        }
      }
    }
    throw new WebhookVerificationError('No matching signature found');
  }

  /**
   * Computes the `webhook-signature` value (`v1,<base64>`) with the first secret. Useful for tests.
   * @param timestamp A `Date` or Unix seconds.
   */
  async sign(msgId: string, timestamp: Date | number, payload: WebhookPayload): Promise<string> {
    const ts = timestamp instanceof Date ? Math.floor(timestamp.getTime() / 1000) : timestamp;
    const signed = concat(enc.encode(`${msgId}.${ts}.`), bytesOf(payload));
    const [key] = await this.importKeys();
    const sig = await (await webCrypto()).subtle.sign('HMAC', key as CryptoKey, signed);
    return `v1,${base64Encode(new Uint8Array(sig))}`;
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Verifies a webhook sent by SealGate (`login.succeeded`, `credential.revoked` and others) and returns the event.
 * Narrow on `event.type` to get the typed `data`. Use the `webhook-id` header to spot redeliveries.
 * @param payload The raw request body, exactly as received (not a parsed object).
 * @param secret The signing secret (`whsec_…`) shown under the environment settings' delivery log and signing
 *   key, or several while switching.
 */
export async function verifyWebhook(
  payload: WebhookPayload,
  headers: WebhookHeaders,
  secret: string | readonly string[],
  options?: WebhookOptions,
): Promise<SealGateEvent> {
  const body = await new Webhook(secret, options).verify(payload, headers);
  if (!isObject(body) || typeof body.type !== 'string' || !isObject(body.data)) {
    throw new WebhookVerificationError(
      'Payload is not a SealGate event ({ type, timestamp, data })',
    );
  }
  return body as unknown as SealGateEvent;
}
