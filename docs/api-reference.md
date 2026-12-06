# HiFin Verification API — unified v3

Base URL: `https://hifin-verification-api.ssuu9640.workers.dev`

## Health

- `GET /health` — returns service status and Firebase project ID.

## Android public endpoints

- `GET /api/config?appId=APP001&packageName=com.example.app` — app label and enabled HTTPS buttons.
- `POST /api/verify` — JSON `{ "appId", "packageName", "installationId", "key" }`. Returns a signed 12-hour `sessionToken` when the key is valid and the device is activated.
- `POST /api/session/check` — `Authorization: Bearer <sessionToken>` plus JSON `{ "appId", "packageName", "installationId" }`. Rechecks application state, license status, expiry, and device activation.

## Admin bootstrap and identity

All requests need `Authorization: Bearer <Firebase ID token>`.

- `POST /api/admin/bootstrap` — only the UID matching Worker variable `SUPER_ADMIN_UID` can initialize the Super Admin record.
- `GET /api/admin/me` — returns the current admin identity and role.

## Admin Panel routes

All require a valid Firebase ID token and an active `admins/{uid}` document with role `admin` or `super_admin`.

- `GET /admin/apps`
- `POST /admin/apps/save` — `{ appId, name, packageName, enabled, defaultDurationSeconds, defaultMaxDevices }`
- `GET /admin/dashboard?appId=APP001`
- `GET /admin/licenses?appId=APP001`
- `POST /admin/licenses/create` — `{ appId, keyType, customKey?, durationSeconds, startMode, maxDevices, notes }`
- `POST /admin/licenses/action` — `{ licenseId, action: "disable" | "enable" | "revoke" }`
- `POST /admin/activations/reset` — `{ licenseId }`
- `POST /admin/buttons/save` — `{ appId, buttons: [{ text, url, enabled }] }`; URLs must use HTTPS.

A newly created key is returned once in the create response. Save it securely.

## Backend A compatibility aliases

- `GET /api/apps`
- `POST /api/apps`
- `PATCH /api/apps/{appId}` — body `{ status: "active" | "disabled" }`
- `GET /api/licenses?appId=APP001`
- `POST /api/licenses` — `{ appId, durationHours, maxDevices, expiryStartsOnActivation, key? }`
- `PATCH /api/licenses/{licenseHash}` — body `{ status: "active" | "disabled" | "revoked" }`

The `LICENSE_HASH_SECRET` must remain stable after licenses have been created. Rotating it invalidates the hash lookup for existing keys unless the stored license documents are migrated.
