# HiFin Firestore schema — unified v3

The Cloudflare Worker is the only component that reads/writes these documents. Firestore client security rules intentionally deny direct browser and Android access.

## `admins/{firebaseAuthUid}`

```json
{
  "uid": "Firebase Auth UID",
  "email": "admin@example.com",
  "role": "super_admin",
  "active": true,
  "status": "active",
  "createdAt": "ISO-8601 string",
  "updatedAt": "ISO-8601 string"
}
```

The first Super Admin is initialized by `/api/admin/bootstrap`, which only accepts the UID configured in `SUPER_ADMIN_UID`.

## `apps/{appId}`

```json
{
  "name": "HiFin Inject",
  "packageName": "com.nikumods.esp",
  "enabled": true,
  "status": "active",
  "defaultDurationSeconds": 86400,
  "defaultMaxDevices": 1,
  "buttons": [
    { "id": "button-1", "text": "JOIN CHANNEL", "url": "https://example.com/channel", "enabled": true, "order": 1 }
  ],
  "createdAt": "ISO-8601 string",
  "updatedAt": "ISO-8601 string"
}
```

## `licenses/{licenseHash}`

Document ID is `SHA-256(LICENSE_HASH_SECRET + ':' + normalizedUppercaseKey)`. The original key is not stored. The secret must not be rotated after licenses are issued unless all hashes are migrated.

```json
{
  "appId": "APP001",
  "status": "ACTIVE",
  "keySuffix": "AB12CD",
  "startMode": "first_activation",
  "durationSeconds": 86400,
  "durationHours": 24,
  "expiryStartsOnActivation": true,
  "maxDevices": 1,
  "devices": [],
  "deviceCount": 0,
  "activatedAt": null,
  "expiresAt": null,
  "createdAt": "ISO-8601 string",
  "notes": "optional"
}
```

`startMode` is `first_activation` or `created`. Expiration uses Cloudflare Worker/server time. `devices` contains installation IDs that have activated the license.

## `auditLogs/{randomId}`

Records admin actions such as Super Admin bootstrap, app changes, license creation/status changes, button changes, and activation resets. There is not yet an audit-log viewer page.
