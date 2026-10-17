// Receiver-side verification of webhooks (Standard Webhooks).
import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SealGateError,
  type SealGateEvent,
  verifyWebhook,
  Webhook,
  WebhookVerificationError,
} from '../src/index';

const SECRET = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';
const OTHER = 'whsec_dGhpcyBpcyBhbm90aGVyIHNlY3JldCBrZXk=';
const NOW = 1790000000;

const event = JSON.stringify({
  type: 'login.succeeded',
  timestamp: '2026-09-22T00:00:00.000Z',
  data: { app_id: 'app_1', end_user_id: 'eu_1', external_id: 'user-123', credential_id: 'crd_1' },
});

function sig(secret: string, id: string, ts: number, body: string): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  return `v1,${createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest('base64')}`;
}

function headers(body = event, secret = SECRET, ts = NOW, id = 'msg_1') {
  return {
    'webhook-id': id,
    'webhook-timestamp': String(ts),
    'webhook-signature': sig(secret, id, ts, body),
  };
}

async function fails(p: Promise<unknown>, message: string) {
  const e = await p.catch((x) => x);
  expect(e).toBeInstanceOf(WebhookVerificationError);
  expect(e).toBeInstanceOf(SealGateError);
  expect((e as Error).message).toBe(message);
}

afterEach(() => vi.useRealTimers());

describe('Webhook.verify', () => {
  it('the Standard Webhooks spec vector', async () => {
    vi.useFakeTimers({ now: 1614265330 * 1000 });
    const h = {
      'webhook-id': 'msg_p5jXN8AQM9LWM0D4loKWxJek',
      'webhook-timestamp': '1614265330',
      'webhook-signature': 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
    };
    expect(await new Webhook(SECRET).verify('{"test": 2432232314}', h)).toEqual({
      test: 2432232314,
    });
  });

  it('accepts string, Buffer, Uint8Array and ArrayBuffer bodies, and Headers', async () => {
    vi.useFakeTimers({ now: NOW * 1000 });
    const wh = new Webhook(SECRET);
    const h = headers();
    const bytes = new TextEncoder().encode(event);
    for (const body of [event, Buffer.from(event), bytes, bytes.buffer]) {
      expect(await wh.verify(body, h)).toMatchObject({ type: 'login.succeeded' });
    }
    expect(await wh.verify(event, new Headers(h))).toMatchObject({ type: 'login.succeeded' });
    const upper = {
      'Webhook-Id': h['webhook-id'],
      'WEBHOOK-TIMESTAMP': [h['webhook-timestamp']],
      'webhook-signature': h['webhook-signature'],
    };
    expect(await wh.verify(event, upper)).toMatchObject({ type: 'login.succeeded' });
  });

  it('a raw secret without whsec_ and any of several secrets verify', async () => {
    vi.useFakeTimers({ now: NOW * 1000 });
    expect(await new Webhook(SECRET.slice(6)).verify(event, headers())).toBeTruthy();
    expect(await new Webhook([OTHER, SECRET]).verify(event, headers())).toBeTruthy();
    const both = `${sig(OTHER, 'msg_1', NOW, event)} ${headers()['webhook-signature']}`;
    expect(
      await new Webhook(SECRET).verify(event, { ...headers(), 'webhook-signature': both }),
    ).toBeTruthy();
  });

  it('rejects a changed body, a wrong secret and unusable signatures', async () => {
    vi.useFakeTimers({ now: NOW * 1000 });
    const wh = new Webhook(SECRET);
    await fails(wh.verify(`${event} `, headers()), 'No matching signature found');
    await fails(new Webhook(OTHER).verify(event, headers()), 'No matching signature found');
    for (const s of ['v2,abc', 'v1,', 'v1,***', 'nonsense']) {
      await fails(
        wh.verify(event, { ...headers(), 'webhook-signature': s }),
        'No matching signature found',
      );
    }
  });

  it('rejects missing headers and bad or out of range timestamps', async () => {
    vi.useFakeTimers({ now: NOW * 1000 });
    const wh = new Webhook(SECRET);
    await fails(wh.verify(event, {}), 'Missing required headers');
    await fails(wh.verify(event, new Headers()), 'Missing required headers');
    await fails(wh.verify(event, { ...headers(), 'webhook-id': '' }), 'Missing required headers');
    for (const ts of ['abc', '-1', '1.5', '99999999999999999999']) {
      await fails(
        wh.verify(event, { ...headers(), 'webhook-timestamp': ts }),
        'Invalid webhook-timestamp header',
      );
    }
    await fails(wh.verify(event, headers(event, SECRET, NOW - 301)), 'Message timestamp too old');
    await fails(wh.verify(event, headers(event, SECRET, NOW + 301)), 'Message timestamp too new');
    expect(await wh.verify(event, headers(event, SECRET, NOW - 300))).toBeTruthy();
    const loose = new Webhook(SECRET, { tolerance: 1000 });
    expect(await loose.verify(event, headers(event, SECRET, NOW - 900))).toBeTruthy();
  });

  it('rejects a parsed object and a body that is not JSON', async () => {
    vi.useFakeTimers({ now: NOW * 1000 });
    const wh = new Webhook(SECRET);
    await fails(
      wh.verify(JSON.parse(event) as never, headers()),
      'Payload must be the raw request body (string, Buffer, Uint8Array or ArrayBuffer), not a parsed object',
    );
    await fails(wh.verify('not json', headers('not json')), 'Payload is not valid JSON');
  });

  it('invalid secrets are usage errors, not verification failures', () => {
    expect(() => new Webhook('')).toThrow('Webhook secret is required');
    expect(() => new Webhook([])).toThrow('Webhook secret is required');
    expect(() => new Webhook([1 as never])).toThrow('Webhook secret is required');
    expect(() => new Webhook('whsec_***')).toThrow(/not valid base64/);
    try {
      new Webhook('whsec_***');
    } catch (e) {
      expect(e).not.toBeInstanceOf(WebhookVerificationError);
      expect(e).toBeInstanceOf(SealGateError);
    }
  });

  it('sign matches an HMAC computed by hand, with a Date or seconds', async () => {
    const wh = new Webhook(SECRET);
    expect(await wh.sign('msg_1', NOW, event)).toBe(sig(SECRET, 'msg_1', NOW, event));
    expect(await wh.sign('msg_1', new Date(NOW * 1000 + 999), event)).toBe(
      sig(SECRET, 'msg_1', NOW, event),
    );
  });
});

describe('verifyWebhook', () => {
  it('returns the typed event', async () => {
    vi.useFakeTimers({ now: NOW * 1000 });
    const ev: SealGateEvent = await verifyWebhook(event, headers(), SECRET);
    if (ev.type !== 'login.succeeded') throw new Error(ev.type);
    expect(ev.data.external_id).toBe('user-123');
    expect(await verifyWebhook(event, headers(), [OTHER, SECRET], { tolerance: 10 })).toEqual(
      JSON.parse(event),
    );
  });

  it('rejects a verified body that is not a SealGate event', async () => {
    vi.useFakeTimers({ now: NOW * 1000 });
    for (const body of [
      '[]',
      'null',
      '{"data":{}}',
      '{"type":1,"data":{}}',
      '{"type":"x"}',
      '{"type":"x","data":[]}',
    ]) {
      await fails(
        verifyWebhook(body, headers(body), SECRET),
        'Payload is not a SealGate event ({ type, timestamp, data })',
      );
    }
  });
});
