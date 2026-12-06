# Integration notes — unified v1.1

1. Replaced the older Worker A-only router and unused separate Worker B router with one unified Worker implementation in `worker/src/index.js`. A paste-ready copy is `hifin-worker-v3.js`.
2. Kept existing environment names: `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_WEB_API_KEY`, `LICENSE_HASH_SECRET`, and `SUPER_ADMIN_UID`. The Worker derives the Firebase project ID from the Service Account JSON.
3. Added `/api/admin/bootstrap` and `/api/admin/me`; bootstrap preserves compatibility with the existing admin document where `status: active` was written but `active: true` was not.
4. Retained Admin Panel endpoints `/admin/...` and Android endpoints `/api/config`, `/api/verify`, and `/api/session/check`. Retained Backend A aliases under `/api/apps` and `/api/licenses`.
5. Updated the Admin Panel Worker URL, fixed the trailing-slash/double-slash request issue, and added an admin-role check after Firebase login.
6. Updated Android Helper API base URL to the deployed Worker and set App ID `APP001`. The helper still needs to be built with Android SDK/D8; no DEX binary is claimed to be included.
7. Copied the updated Admin Panel into `firebase/public/index.html`.
8. Updated Firestore schema, API docs, Hosting instructions, and manifest merge notes.

The Worker and Admin Panel JavaScript passed Node syntax checks. This environment did not deploy to the user's Cloudflare account, access the user's Firebase data, or compile/install/test the Android APK.
