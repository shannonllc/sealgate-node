# Changelog

## 0.2.0 (2026-11-13)

- `users.update`: change the display name SealGate stores for a user (`PATCH /v1/users/:external_id`). Registering more passkeys does not change it.
- The `user.updated` webhook event and audit log event.

## 0.1.0 (2026-10-17)

- First release: passkey registration and login (`register.options` / `register.verify`, `login.options` / `login.verify`), users and passkeys (`users.*`, `credentials.*`), recovery tokens (`recovery.start`), the app settings, audit log and stats (`apps.*`), and webhook verification (`verifyWebhook`, `Webhook`).
