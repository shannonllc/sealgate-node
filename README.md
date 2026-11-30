# sealgate-server

Server SDK for [SealGate](https://sealgate.jp/), the passkey authentication API that adds passkey login to your existing login.

- No dependencies. Uses `fetch` and Web Crypto.
- Node.js 18+ and Deno (checked on each release). Other runtimes with `fetch` and Web Crypto should work but are not tested.
- ESM and CommonJS, with TypeScript types.

In the browser, use [sealgate-browser](https://www.npmjs.com/package/sealgate-browser). It runs the passkey dialog and posts to your server; your server relays to SealGate with this SDK. The API key stays on your server.

## Install

```sh
npm install sealgate-server
```

## Quick start

```ts
import { SealGate } from 'sealgate-server';

const sg = new SealGate('sk_live_...'); // or set SEALGATE_API_KEY

// Login, step 1: hand the result to the browser SDK as is
const start = await sg.login.options(); // or { external_id } to allow only that user's passkeys

// Login, step 2: verify what the browser SDK sent back, then start your own session
const result = await sg.login.verify({ challenge_id, response });
await createSession(result.external_id);
```

API keys belong to an environment: Live keys start with `sk_live_` and Test keys with `sk_test_` (Test environment users are not billed). Use the API key on your server only.

## Registration

```ts
// On a page where the user is logged in. Adding a second passkey needs signed_in: true:
// decide it from your session, never from a value the browser sent.
const start = await sg.register.options({ external_id: user.id, display_name: user.email, signed_in: true });

const done = await sg.register.verify({ challenge_id, response, name: 'iPhone' });
// done.credential_id, done.end_user_id
```

`external_id` is your user ID. SealGate stores it and `display_name`, so prefer an ID that does not identify a person (not an email address).

## Relaying the browser SDK

The browser SDK posts `{ kind: 'register' | 'login', ... }` to your `optionsUrl` and `verifyUrl`. Call the matching method and return the JSON as is. A full route is in [examples/server.ts](./examples/server.ts).

```ts
const json =
  step === 'options'
    ? body.kind === 'register'
      ? await sg.register.options({ external_id: user.id, display_name: user.email, signed_in: true })
      : await sg.login.options({ external_id: body.external_id })
    : body.kind === 'register'
      ? await sg.register.verify({ challenge_id: body.challenge_id, response: body.response, name: body.name })
      : await sg.login.verify({ challenge_id: body.challenge_id, response: body.response });
```

## Users, passkeys and recovery

```ts
const { data } = await sg.users.listCredentials('user-123'); // revoked ones have revoked_at
await sg.users.update('user-123', { display_name: 'taro' }); // the stored display name
await sg.users.renameCredential('user-123', 'crd_...', { name: 'MacBook' });
await sg.users.revokeCredential('user-123', 'crd_...'); // 404 unless the passkey is this user's
await sg.credentials.revoke('crd_...'); // one passkey
await sg.users.revoke('user-123'); // every passkey of the user (account takeover)
await sg.users.delete('user-123'); // the user and their passkeys; cannot be undone

// A user who lost their device: check who they are yourself, then
const { recovery_token } = await sg.recovery.start({ external_id: 'user-123', reason: 'checked at the counter' });
await sg.register.options({ external_id: 'user-123', display_name: 'taro', recovery_token });
```

## Webhooks

When you set a webhook URL in the dashboard's environment settings, SealGate POSTs events signed in the [Standard Webhooks](https://www.standardwebhooks.com/) format. The signing secret (`whsec_...`) is under the environment settings' delivery log and signing key. Pass the raw request body, not a parsed object.

```ts
import { verifyWebhook } from 'sealgate-server';

const event = await verifyWebhook(await req.text(), req.headers, process.env.SEALGATE_WEBHOOK_SECRET!);
switch (event.type) {
  case 'login.succeeded':
    console.log(event.data.external_id, event.data.credential_id);
    break;
  case 'user.deleted':
    console.log(event.data.end_user_id, event.data.credentials_deleted);
    break;
}
```

`verifyWebhook` throws `WebhookVerificationError` when the signature does not match or the timestamp is more than 5 minutes off (`{ tolerance: 300 }` as the fourth argument). Pass an array of secrets while you switch to a new one. A redelivery has the same `webhook-id` header, so use it to drop duplicates.

| Event | `data` (each also has `app_id`) |
|---|---|
| `register.completed` | `{ end_user_id, credential_id }` |
| `register.failed` | `{ code }` |
| `login.succeeded` | `{ end_user_id, external_id, credential_id }` |
| `login.failed` | `{ code }` |
| `credential.revoked` | `{ end_user_id, credential_id }` |
| `credential.renamed` | `{ end_user_id, credential_id }` |
| `user.revoked` | `{ end_user_id, revoked }` |
| `user.updated` | `{ end_user_id }` |
| `user.deleted` | `{ end_user_id, credentials_deleted }` |
| `recovery.issued` | `{ external_id, reason }` |

Express:

```ts
app.post('/webhooks/sealgate', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const event = await verifyWebhook(req.body, req.headers, secret);
    res.sendStatus(204);
  } catch {
    res.sendStatus(400);
  }
});
```

## API

| Method | Endpoint |
|---|---|
| `register.options({ external_id, display_name, signed_in?, recovery_token? })` | `POST /v1/register/options` |
| `register.verify({ challenge_id, response, name? })` | `POST /v1/register/verify` |
| `login.options({ external_id? })` | `POST /v1/login/options` |
| `login.verify({ challenge_id, response })` | `POST /v1/login/verify` |
| `users.listCredentials(externalId)` | `GET /v1/users/:external_id/credentials` |
| `users.update(externalId, { display_name })` | `PATCH /v1/users/:external_id` |
| `users.renameCredential(externalId, credentialId, { name })` | `PATCH /v1/users/:external_id/credentials/:id` |
| `users.revokeCredential(externalId, credentialId)` | `DELETE /v1/users/:external_id/credentials/:id` |
| `users.revoke(externalId)` | `POST /v1/users/:external_id/revoke` |
| `users.delete(externalId)` | `DELETE /v1/users/:external_id` |
| `credentials.rename(credentialId, { name })` | `PATCH /v1/credentials/:id` |
| `credentials.revoke(credentialId)` | `DELETE /v1/credentials/:id` |
| `recovery.start({ external_id, reason? })` | `POST /v1/recovery/start` |
| `apps.get(appId)` | `GET /v1/apps/:id` |
| `apps.update(appId, { resident_key?, user_verification? })` | `PATCH /v1/apps/:id` |
| `apps.audit(appId, { event?, since?, limit? })` | `GET /v1/apps/:id/audit` |
| `apps.stats(appId)` | `GET /v1/apps/:id/stats` |

Every method takes `{ timeout, maxRetries, signal }` as the last argument. `appId` (`app_...`) must be the API key's own app. The audit log is one list, newest first (up to 1000 entries); there are no further pages, so narrow it with `since` and `limit`.

## Errors

Every error extends `SealGateError` and has `status`, `code` (the API error code) and `message`. Branch on `code`.

| Class | When |
|---|---|
| `ValidationError` | 400 `invalid_request` |
| `AuthenticationError` | 401 `invalid_api_key` |
| `VerificationError` | 401 `verification_failed`: the passkey response did not verify |
| `PaymentRequiredError` | 402 `mau_limit` |
| `PermissionError` | 403 `credential_revoked`, `origin_not_allowed`, `recovery_not_allowed` |
| `NotFoundError` | 404 `not_found` |
| `ChallengeExpiredError` | 410 `challenge_expired`: start again from `options` |
| `RateLimitError` | 429 `rate_limited`, after retries. `retryAfter` in seconds |
| `ApiError` | other responses, including 5xx |
| `ConnectionError` / `TimeoutError` | no response, or `timeout` reached |
| `WebhookVerificationError` | `verifyWebhook` failed |

## Retries and timeouts

`new SealGate(key, { timeout: 30_000, maxRetries: 2 })` are the defaults. 429 is retried for every request, waiting `retry-after` (up to one minute). 5xx, timeouts and network errors are retried only for requests safe to repeat (GET, PATCH, DELETE), with exponential backoff from 0.5 s. POST requests (starting and finishing registration and login, revoking a user, issuing a recovery token) are not retried on those: a challenge can be used only once.

## Links

- API reference: https://sealgate.jp/en/docs
- Changelog: [CHANGELOG.md](./CHANGELOG.md)
- License: MIT
