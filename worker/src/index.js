/* HiFin Verification API — unified v3
 * Uses the existing Cloudflare Worker secrets:
 * FIREBASE_SERVICE_ACCOUNT_JSON, LICENSE_HASH_SECRET
 * and variable SUPER_ADMIN_UID.
 * FIREBASE_WEB_API_KEY may remain configured for the existing project setup;
 * Firebase ID tokens are verified cryptographically with Google's public keys.
 */

let googleTokenCache = null;
let googleTokenExpiresAt = 0;
let firebaseJwksCache = null;
let firebaseJwksExpiresAt = 0;
const textEncoder = new TextEncoder();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const configuredOrigin = env.ADMIN_ORIGIN || '*';
    const cors = {
      'Access-Control-Allow-Origin': configuredOrigin === '*' ? '*' : (origin === configuredOrigin ? origin : 'null'),
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization',
      'Access-Control-Max-Age': '86400',
      'Cache-Control': 'no-store',
      'Vary': 'Origin'
    };

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    try {
      if (url.pathname === '/health' && request.method === 'GET') {
        let project = null;
        try { project = getProjectId(env); } catch { /* Health remains available while configuration is being corrected. */ }
        return json({ success: true, service: 'HiFin Verification API', status: 'online', project }, 200, cors);
      }

      // One-time / repeat-safe registration of the configured Super Admin UID.
      if (url.pathname === '/api/admin/bootstrap' && request.method === 'POST') {
        return await bootstrapSuperAdmin(request, env, cors);
      }
      if (url.pathname === '/api/admin/me' && request.method === 'GET') {
        const result = await requireAdmin(request, env);
        if (!result.ok) return json({ ok: false, error: result.error }, result.status, cors);
        return json({ ok: true, uid: result.user.uid, email: result.user.email, role: result.user.role, status: 'active' }, 200, cors);
      }

      // Android public endpoints. App/package identity is checked, but it is not
      // cryptographic attestation; a repackaged client can imitate these strings.
      if (url.pathname === '/api/config' && request.method === 'GET') return await publicConfig(url, env, cors);
      if (url.pathname === '/api/verify' && request.method === 'POST') return await verifyKey(request, env, cors);
      if (url.pathname === '/api/session/check' && request.method === 'POST') return await checkSession(request, env, cors);

      // All management endpoints require a valid Firebase ID token and active admin record.
      const adminRoutes = url.pathname.startsWith('/admin/') || url.pathname.startsWith('/api/apps') || url.pathname.startsWith('/api/licenses');
      if (adminRoutes) {
        const admin = await requireAdmin(request, env);
        if (!admin.ok) return json({ ok: false, error: admin.error }, admin.status, cors);
        const ctx = { env, admin: admin.user };

        // Admin panel routes retained from the starter UI.
        if (url.pathname === '/admin/apps' && request.method === 'GET') return await listApps(ctx, cors);
        if (url.pathname === '/admin/apps/save' && request.method === 'POST') return await saveApp(request, ctx, cors);
        if (url.pathname === '/admin/licenses' && request.method === 'GET') return await listLicenses(url, ctx, cors);
        if (url.pathname === '/admin/licenses/create' && request.method === 'POST') return await createLicense(request, ctx, cors);
        if (url.pathname === '/admin/licenses/action' && request.method === 'POST') return await licenseAction(request, ctx, cors);
        if (url.pathname === '/admin/buttons/save' && request.method === 'POST') return await saveButtons(request, ctx, cors);
        if (url.pathname === '/admin/activations/reset' && request.method === 'POST') return await resetActivations(request, ctx, cors);
        if (url.pathname === '/admin/dashboard' && request.method === 'GET') return await dashboard(url, ctx, cors);

        // Compatibility aliases for the earlier Backend A /api route family.
        if (url.pathname === '/api/apps' && request.method === 'GET') return await listApps(ctx, cors);
        if (url.pathname === '/api/apps' && request.method === 'POST') return await saveApp(request, ctx, cors);
        const appMatch = url.pathname.match(/^\/api\/apps\/([A-Za-z0-9_-]{3,80})$/);
        if (appMatch && request.method === 'PATCH') return await changeAppStatus(appMatch[1], request, ctx, cors);
        if (url.pathname === '/api/licenses' && request.method === 'GET') return await listLicenses(url, ctx, cors);
        if (url.pathname === '/api/licenses' && request.method === 'POST') return await createLicenseFromBackendA(request, ctx, cors);
        const licenseMatch = url.pathname.match(/^\/api\/licenses\/([a-f0-9]{64})$/);
        if (licenseMatch && request.method === 'PATCH') return await changeLicenseStatus(licenseMatch[1], request, ctx, cors);
      }

      return json({ ok: false, error: 'NOT_FOUND' }, 404, cors);
    } catch (error) {
      console.error('HiFin API error:', error?.stack || error);
      const safeMessage = error?.message || 'Unexpected server error';
      return json({ ok: false, error: 'INTERNAL_ERROR', message: safeMessage }, 500, cors);
    }
  }
};

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }
  });
}

function getServiceAccount(env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON secret belum diatur');
  let account;
  try { account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON); }
  catch { throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON bukan JSON yang valid'); }
  if (!account.project_id || !account.client_email || !account.private_key) throw new Error('Service Account harus memiliki project_id, client_email, dan private_key');
  return account;
}

function getProjectId(env) { return getServiceAccount(env).project_id; }

async function readBody(request) {
  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > 32_000) throw new Error('REQUEST_TOO_LARGE');
  const raw = await request.text();
  if (!raw || raw.length > 32_000) throw new Error('EMPTY_OR_TOO_LARGE_BODY');
  const body = JSON.parse(raw);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('INVALID_JSON');
  return body;
}

function cleanString(value, max = 300) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function normalizeKey(value) { return cleanString(value, 160).replace(/\s+/g, '').toUpperCase(); }
function normalizeStatus(value) { return String(value || '').toUpperCase(); }
function toIso(ms) { return new Date(ms).toISOString(); }
function pathSegment(value) { return encodeURIComponent(value); }

function base64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function unbase64url(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function licenseDigest(key, env) {
  const secret = env.LICENSE_HASH_SECRET;
  if (!secret || secret.length < 32) throw new Error('LICENSE_HASH_SECRET harus berisi minimal 32 karakter');
  // Same derivation as the already-installed Backend A, so existing A-format
  // license documents remain discoverable as long as the hash secret is unchanged.
  return sha256Hex(`${secret}:${normalizeKey(key)}`);
}

function encodeValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === 'object') {
    if (value.__timestamp) return { timestampValue: value.__timestamp };
    const fields = {};
    for (const [key, item] of Object.entries(value)) fields[key] = encodeValue(item);
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

function decodeValue(value) {
  if (!value) return null;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('nullValue' in value) return null;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decodeValue);
  if ('mapValue' in value) return decodeFields(value.mapValue.fields || {});
  return null;
}

function decodeFields(fields) {
  const result = {};
  for (const [key, value] of Object.entries(fields || {})) result[key] = decodeValue(value);
  return result;
}

async function googleAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (googleTokenCache && googleTokenExpiresAt > now + 60) return googleTokenCache;
  const sa = getServiceAccount(env);
  const header = base64url(textEncoder.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = base64url(textEncoder.encode(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3500
  })));
  const unsigned = `${header}.${claim}`;
  const pem = sa.private_key.replace(/\\n/g, '\n').replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  const key = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), c => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, textEncoder.encode(unsigned));
  const assertion = `${unsigned}.${base64url(new Uint8Array(signature))}`;
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
  });
  const payload = await response.json();
  if (!response.ok || !payload.access_token) throw new Error(`Google OAuth gagal: ${payload.error || response.status}`);
  googleTokenCache = payload.access_token;
  googleTokenExpiresAt = now + Number(payload.expires_in || 3500);
  return googleTokenCache;
}

function firestoreRoot(env) {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(getProjectId(env))}/databases/(default)/documents`;
}

async function firestoreFetch(path, env, options = {}) {
  const token = await googleAccessToken(env);
  const response = await fetch(`${firestoreRoot(env)}/${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const bodyText = await response.text();
  const body = bodyText ? (() => { try { return JSON.parse(bodyText); } catch { return {}; } })() : {};
  if (!response.ok) {
    const error = new Error(body?.error?.message || `Firestore HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return body;
}

async function getDoc(path, env) {
  try {
    const raw = await firestoreFetch(path, env);
    return { exists: true, updateTime: raw.updateTime, data: decodeFields(raw.fields || {}) };
  } catch (error) {
    if (error.status === 404) return { exists: false, updateTime: null, data: null };
    throw error;
  }
}

async function patchDoc(path, data, env, condition = {}) {
  const fields = {};
  for (const [key, value] of Object.entries(data)) fields[key] = encodeValue(value);
  const params = new URLSearchParams();
  for (const key of Object.keys(data)) params.append('updateMask.fieldPaths', key);
  if (condition.updateTime) params.set('currentDocument.updateTime', condition.updateTime);
  if (condition.exists === false) params.set('currentDocument.exists', 'false');
  return firestoreFetch(`${path}?${params.toString()}`, env, { method: 'PATCH', body: JSON.stringify({ fields }) });
}

async function listDocs(collection, env, limit = 200) {
  let token = '';
  const all = [];
  do {
    const params = new URLSearchParams({ pageSize: String(Math.max(1, Math.min(100, limit - all.length))) });
    if (token) params.set('pageToken', token);
    const result = await firestoreFetch(`${collection}?${params.toString()}`, env);
    for (const doc of result.documents || []) {
      const id = doc.name.split('/').pop();
      all.push({ id, ...decodeFields(doc.fields || {}) });
    }
    token = result.nextPageToken || '';
  } while (token && all.length < limit);
  return all;
}

async function audit(env, actor, action, details = {}) {
  const id = crypto.randomUUID();
  await patchDoc(`auditLogs/${id}`, {
    actorUid: actor?.uid || 'system', actorEmail: actor?.email || '', action,
    details, createdAt: { __timestamp: new Date().toISOString() }
  }, env, { exists: false });
}

async function getFirebaseJwks() {
  const now = Date.now();
  if (firebaseJwksCache && firebaseJwksExpiresAt > now) return firebaseJwksCache;
  const response = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
  if (!response.ok) throw new Error('Tidak dapat mengambil signing keys Firebase');
  firebaseJwksCache = await response.json();
  firebaseJwksExpiresAt = now + 30 * 60 * 1000;
  return firebaseJwksCache;
}

async function verifyFirebaseIdToken(token, env) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('INVALID_AUTH_TOKEN');
  let header, claims;
  try {
    header = JSON.parse(new TextDecoder().decode(unbase64url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(unbase64url(parts[1])));
  } catch { throw new Error('INVALID_AUTH_TOKEN'); }
  if (header.alg !== 'RS256' || !header.kid) throw new Error('INVALID_AUTH_TOKEN');
  const jwks = await getFirebaseJwks();
  const jwk = (jwks.keys || []).find(item => item.kid === header.kid);
  if (!jwk) throw new Error('INVALID_AUTH_TOKEN');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, unbase64url(parts[2]), textEncoder.encode(`${parts[0]}.${parts[1]}`));
  const now = Math.floor(Date.now() / 1000);
  const project = getProjectId(env);
  if (!valid || claims.aud !== project || claims.iss !== `https://securetoken.google.com/${project}` ||
      !claims.sub || claims.sub.length > 128 || !claims.exp || claims.exp <= now ||
      !claims.iat || claims.iat > now + 60 || !claims.auth_time || claims.auth_time > now + 60) {
    throw new Error('INVALID_AUTH_TOKEN');
  }
  return claims;
}

async function getBearerClaims(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || '';
  if (!token) return null;
  return verifyFirebaseIdToken(token, env);
}

async function bootstrapSuperAdmin(request, env, cors) {
  if (!env.SUPER_ADMIN_UID) return json({ ok: false, error: 'SUPER_ADMIN_UID_NOT_CONFIGURED' }, 500, cors);
  let claims;
  try { claims = await getBearerClaims(request, env); }
  catch { return json({ ok: false, error: 'INVALID_AUTH_TOKEN' }, 401, cors); }
  if (!claims) return json({ ok: false, error: 'AUTH_REQUIRED' }, 401, cors);
  if (claims.sub !== env.SUPER_ADMIN_UID) return json({ ok: false, error: 'NOT_SUPER_ADMIN_UID' }, 403, cors);
  const path = `admins/${pathSegment(claims.sub)}`;
  const prior = await getDoc(path, env);
  const now = toIso(Date.now());
  const data = {
    uid: claims.sub,
    email: cleanString(claims.email, 254),
    role: 'super_admin',
    active: true,
    status: 'active',
    createdAt: prior.exists ? (prior.data.createdAt || now) : now,
    updatedAt: now
  };
  await patchDoc(path, data, env, prior.exists ? { updateTime: prior.updateTime } : { exists: false });
  await audit(env, { uid: claims.sub, email: claims.email || '' }, 'SUPER_ADMIN_BOOTSTRAPPED', { uid: claims.sub });
  return json({ ok: true, success: true, message: 'Super Admin terdaftar', uid: claims.sub, role: 'super_admin' }, 200, cors);
}

async function requireAdmin(request, env) {
  try {
    const claims = await getBearerClaims(request, env);
    if (!claims) return { ok: false, status: 401, error: 'AUTH_REQUIRED' };
    const adminDoc = await getDoc(`admins/${pathSegment(claims.sub)}`, env);
    const record = adminDoc.data || {};
    const isActive = typeof record.active === 'boolean' ? record.active : String(record.status || '').toLowerCase() === 'active';
    if (!adminDoc.exists || !isActive || !['admin', 'super_admin'].includes(record.role)) {
      return { ok: false, status: 403, error: 'ADMIN_ACCESS_DENIED' };
    }
    return { ok: true, user: { uid: claims.sub, email: claims.email || '', role: record.role } };
  } catch (error) {
    console.error('Admin auth:', error?.message || error);
    return { ok: false, status: 401, error: 'INVALID_AUTH_TOKEN' };
  }
}

function appEnabled(data) {
  if (typeof data.enabled === 'boolean') return data.enabled;
  return String(data.status || '').toLowerCase() === 'active';
}

async function publicConfig(url, env, cors) {
  const appId = cleanString(url.searchParams.get('appId'), 80);
  const packageName = cleanString(url.searchParams.get('packageName'), 180);
  if (!appId || !packageName) return json({ ok: false, error: 'MISSING_APP_ID_OR_PACKAGE' }, 400, cors);
  const app = await getDoc(`apps/${pathSegment(appId)}`, env);
  if (!app.exists || !appEnabled(app.data) || app.data.packageName !== packageName) {
    return json({ ok: false, error: 'APPLICATION_NOT_AVAILABLE' }, 403, cors);
  }
  const buttons = (Array.isArray(app.data.buttons) ? app.data.buttons : [])
    .filter(button => button && button.enabled === true && /^https:\/\//i.test(button.url || ''))
    .sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
    .map(button => ({ text: cleanString(button.text, 60), url: cleanString(button.url, 800), order: Number(button.order || 0) }));
  return json({ ok: true, app: { appId, name: app.data.name || appId }, buttons }, 200, cors);
}

async function verifyKey(request, env, cors) {
  const body = await readBody(request);
  const appId = cleanString(body.appId, 80);
  const packageName = cleanString(body.packageName, 180);
  const installationId = cleanString(body.installationId, 100);
  const key = normalizeKey(body.key);
  if (!appId || !packageName || !installationId || !key) return json({ ok: false, error: 'MISSING_FIELDS' }, 400, cors);
  const app = await getDoc(`apps/${pathSegment(appId)}`, env);
  if (!app.exists || !appEnabled(app.data)) return json({ ok: false, error: 'APPLICATION_DISABLED' }, 403, cors);
  if (app.data.packageName !== packageName) return json({ ok: false, error: 'PACKAGE_MISMATCH' }, 403, cors);

  const licenseId = await licenseDigest(key, env);
  const path = `licenses/${licenseId}`;
  let finalLicense;
  for (let attempt = 0; attempt < 5; attempt++) {
    const snapshot = await getDoc(path, env);
    if (!snapshot.exists) return json({ ok: false, error: 'KEY_NOT_FOUND' }, 404, cors);
    const license = snapshot.data;
    if (license.appId !== appId) return json({ ok: false, error: 'KEY_WRONG_APPLICATION' }, 403, cors);
    const status = normalizeStatus(license.status);
    if (status !== 'ACTIVE') return json({ ok: false, error: status === 'REVOKED' ? 'KEY_REVOKED' : 'KEY_DISABLED' }, 403, cors);
    const now = Date.now();
    const expiry = license.expiresAt ? Date.parse(license.expiresAt) : null;
    if (expiry && expiry <= now) return json({ ok: false, error: 'KEY_EXPIRED' }, 403, cors);
    const devices = Array.isArray(license.devices) ? license.devices : [];
    const known = devices.includes(installationId);
    const maxDevices = Number(license.maxDevices || 1);
    if (!known && devices.length >= maxDevices) return json({ ok: false, error: 'DEVICE_LIMIT_REACHED' }, 403, cors);

    const changes = {};
    if (!known) {
      changes.devices = [...devices, installationId];
      changes.deviceCount = devices.length + 1;
    }
    if (!license.activatedAt) {
      changes.activatedAt = toIso(now);
      const startMode = license.startMode || (license.expiryStartsOnActivation === false ? 'created' : 'first_activation');
      if (startMode === 'first_activation') {
        const durationSeconds = Number(license.durationSeconds || (Number(license.durationHours || 1) * 3600));
        changes.expiresAt = toIso(now + durationSeconds * 1000);
      }
    }
    if (Object.keys(changes).length === 0) { finalLicense = license; break; }
    try {
      await patchDoc(path, changes, env, { updateTime: snapshot.updateTime });
      finalLicense = { ...license, ...changes };
      break;
    } catch (error) {
      if ((error.status === 409 || error.status === 412) && attempt < 4) continue;
      throw error;
    }
  }
  if (!finalLicense) return json({ ok: false, error: 'TRY_AGAIN' }, 409, cors);
  if (finalLicense.expiresAt && Date.parse(finalLicense.expiresAt) <= Date.now()) return json({ ok: false, error: 'KEY_EXPIRED' }, 403, cors);
  const token = await createSessionToken({ licenseId, appId, packageName, installationId }, env);
  return json({ ok: true, message: 'VERIFICATION_SUCCESS', sessionToken: token, expiresAt: finalLicense.expiresAt || null }, 200, cors);
}

async function createSessionToken(claims, env) {
  const secret = env.LICENSE_HASH_SECRET;
  if (!secret || secret.length < 32) throw new Error('LICENSE_HASH_SECRET harus berisi minimal 32 karakter');
  const now = Math.floor(Date.now() / 1000);
  const head = base64url(textEncoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payload = base64url(textEncoder.encode(JSON.stringify({ ...claims, iat: now, exp: now + 12 * 60 * 60 })));
  const input = `${head}.${payload}`;
  const key = await crypto.subtle.importKey('raw', textEncoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(input));
  return `${input}.${base64url(new Uint8Array(sig))}`;
}

async function verifySessionToken(token, env) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const header = JSON.parse(new TextDecoder().decode(unbase64url(parts[0])));
    const claims = JSON.parse(new TextDecoder().decode(unbase64url(parts[1])));
    if (header.alg !== 'HS256' || !claims.exp || claims.exp <= Math.floor(Date.now() / 1000)) return null;
    const secret = env.LICENSE_HASH_SECRET || '';
    if (secret.length < 32) return null;
    const key = await crypto.subtle.importKey('raw', textEncoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('HMAC', key, unbase64url(parts[2]), textEncoder.encode(`${parts[0]}.${parts[1]}`));
    return ok ? claims : null;
  } catch { return null; }
}

async function checkSession(request, env, cors) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || '';
  const body = await readBody(request);
  const claims = token ? await verifySessionToken(token, env) : null;
  if (!claims || claims.appId !== body.appId || claims.packageName !== body.packageName || claims.installationId !== body.installationId) {
    return json({ ok: false, error: 'SESSION_INVALID' }, 401, cors);
  }
  const app = await getDoc(`apps/${pathSegment(claims.appId)}`, env);
  const license = await getDoc(`licenses/${pathSegment(claims.licenseId)}`, env);
  if (!app.exists || !appEnabled(app.data) || app.data.packageName !== claims.packageName || !license.exists || normalizeStatus(license.data.status) !== 'ACTIVE') {
    return json({ ok: false, error: 'LICENSE_INACTIVE' }, 403, cors);
  }
  if (license.data.expiresAt && Date.parse(license.data.expiresAt) <= Date.now()) return json({ ok: false, error: 'KEY_EXPIRED' }, 403, cors);
  if (!(license.data.devices || []).includes(claims.installationId)) return json({ ok: false, error: 'DEVICE_NOT_ACTIVATED' }, 403, cors);
  return json({ ok: true, valid: true }, 200, cors);
}

async function listApps(ctx, cors) {
  const docs = await listDocs('apps', ctx.env, 200);
  const apps = docs.map(a => ({
    appId: a.id, name: a.name, packageName: a.packageName, enabled: appEnabled(a),
    status: appEnabled(a) ? 'active' : 'disabled',
    defaultDurationSeconds: Number(a.defaultDurationSeconds || (Number(a.defaultDurationHours || 24) * 3600)),
    defaultMaxDevices: Number(a.defaultMaxDevices || 1), buttons: Array.isArray(a.buttons) ? a.buttons : []
  }));
  return json({ ok: true, apps }, 200, cors);
}

async function saveApp(request, ctx, cors) {
  const body = await readBody(request);
  const appId = cleanString(body.appId, 80);
  const name = cleanString(body.name, 100);
  const packageName = cleanString(body.packageName, 180);
  if (!appId || !/^[A-Z0-9_-]{3,80}$/i.test(appId) || !name || !/^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)+$/.test(packageName)) {
    return json({ ok: false, error: 'INVALID_APP_FIELDS' }, 400, cors);
  }
  const prior = await getDoc(`apps/${pathSegment(appId)}`, ctx.env);
  if (prior.exists && prior.data.packageName !== packageName) return json({ ok: false, error: 'PACKAGE_NAME_IMMUTABLE' }, 409, cors);
  const defaultDurationSeconds = Number(body.defaultDurationSeconds ?? prior.data?.defaultDurationSeconds ?? 86400);
  const defaultMaxDevices = Number(body.defaultMaxDevices ?? prior.data?.defaultMaxDevices ?? 1);
  if (!Number.isSafeInteger(defaultDurationSeconds) || defaultDurationSeconds < 3600 || defaultDurationSeconds > 365 * 24 * 3600 ||
      !Number.isSafeInteger(defaultMaxDevices) || defaultMaxDevices < 1 || defaultMaxDevices > 50) {
    return json({ ok: false, error: 'INVALID_APP_DEFAULTS' }, 400, cors);
  }
  const enabled = typeof body.enabled === 'boolean' ? body.enabled : String(body.status || 'active').toLowerCase() !== 'disabled';
  const data = {
    name, packageName, enabled, status: enabled ? 'active' : 'disabled',
    defaultDurationSeconds, defaultMaxDevices,
    buttons: prior.exists && Array.isArray(prior.data.buttons) ? prior.data.buttons : [],
    updatedAt: toIso(Date.now())
  };
  if (!prior.exists) data.createdAt = toIso(Date.now());
  await patchDoc(`apps/${pathSegment(appId)}`, data, ctx.env, prior.exists ? { updateTime: prior.updateTime } : { exists: false });
  await audit(ctx.env, ctx.admin, 'APP_SAVED', { appId, packageName, enabled: data.enabled });
  return json({ ok: true, appId, message: prior.exists ? 'Aplikasi diperbarui' : 'Aplikasi dibuat' }, prior.exists ? 200 : 201, cors);
}

async function changeAppStatus(appId, request, ctx, cors) {
  const body = await readBody(request);
  const doc = await getDoc(`apps/${pathSegment(appId)}`, ctx.env);
  if (!doc.exists) return json({ ok: false, error: 'APP_NOT_FOUND' }, 404, cors);
  const status = String(body.status || '').toLowerCase();
  if (!['active', 'disabled'].includes(status)) return json({ ok: false, error: 'INVALID_STATUS' }, 400, cors);
  const enabled = status === 'active';
  await patchDoc(`apps/${pathSegment(appId)}`, { enabled, status, updatedAt: toIso(Date.now()) }, ctx.env, { updateTime: doc.updateTime });
  await audit(ctx.env, ctx.admin, 'APP_STATUS_CHANGED', { appId, status });
  return json({ ok: true, appId, status }, 200, cors);
}

async function listLicenses(url, ctx, cors) {
  const appId = cleanString(url.searchParams.get('appId'), 80);
  const docs = (await listDocs('licenses', ctx.env, 500)).filter(item => !appId || item.appId === appId);
  const licenses = docs.map(item => ({
    id: item.id, suffix: item.keySuffix || item.keyHint || item.id.slice(-6), status: normalizeStatus(item.status),
    createdAt: item.createdAt, activatedAt: item.activatedAt || null, expiresAt: item.expiresAt || null,
    maxDevices: Number(item.maxDevices || 1), activeDevices: Array.isArray(item.devices) ? item.devices.length : Number(item.deviceCount || 0),
    startMode: item.startMode || (item.expiryStartsOnActivation === false ? 'created' : 'first_activation'), notes: item.notes || ''
  }));
  return json({ ok: true, licenses }, 200, cors);
}

function generateRandomKey() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const chars = [...bytes].map(byte => alphabet[byte % alphabet.length]);
  return `HIFIN-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}-${chars.slice(12).join('')}`;
}

async function createLicenseRecord(body, ctx, cors) {
  const appId = cleanString(body.appId, 80);
  const type = body.keyType === 'custom' ? 'custom' : 'random';
  const key = normalizeKey(type === 'custom' ? body.customKey : generateRandomKey());
  if (!appId || !key || key.length < 6 || !/^[A-Z0-9-]{6,64}$/.test(key)) return json({ ok: false, error: 'INVALID_LICENSE_INPUT' }, 400, cors);
  const app = await getDoc(`apps/${pathSegment(appId)}`, ctx.env);
  if (!app.exists) return json({ ok: false, error: 'APP_NOT_FOUND' }, 404, cors);
  if (!appEnabled(app.data)) return json({ ok: false, error: 'APPLICATION_DISABLED' }, 409, cors);
  const duration = Number(body.durationSeconds);
  if (!Number.isSafeInteger(duration) || duration < 3600 || duration > 365 * 24 * 3600) return json({ ok: false, error: 'INVALID_DURATION' }, 400, cors);
  const maxDevices = Number(body.maxDevices || 1);
  if (!Number.isSafeInteger(maxDevices) || maxDevices < 1 || maxDevices > 50) return json({ ok: false, error: 'INVALID_MAX_DEVICES' }, 400, cors);
  const startMode = body.startMode === 'created' ? 'created' : 'first_activation';
  const now = Date.now();
  const licenseId = await licenseDigest(key, ctx.env);
  const exists = await getDoc(`licenses/${licenseId}`, ctx.env);
  if (exists.exists) return json({ ok: false, error: 'KEY_ALREADY_EXISTS' }, 409, cors);
  const data = {
    appId, status: 'ACTIVE', keySuffix: key.slice(-6), startMode,
    durationSeconds: duration, durationHours: duration / 3600,
    expiryStartsOnActivation: startMode === 'first_activation',
    maxDevices, devices: [], deviceCount: 0, activatedAt: null,
    expiresAt: startMode === 'created' ? toIso(now + duration * 1000) : null,
    createdAt: toIso(now), notes: cleanString(body.notes, 200), createdBy: ctx.admin.uid
  };
  try { await patchDoc(`licenses/${licenseId}`, data, ctx.env, { exists: false }); }
  catch (error) {
    if (error.status === 409 || error.status === 412) return json({ ok: false, error: 'KEY_ALREADY_EXISTS' }, 409, cors);
    throw error;
  }
  await audit(ctx.env, ctx.admin, 'LICENSE_CREATED', { appId, suffix: key.slice(-6), durationSeconds: duration, maxDevices });
  return json({ ok: true, key, license: { id: licenseId, suffix: key.slice(-6), expiresAt: data.expiresAt, startMode } }, 201, cors);
}

async function createLicense(request, ctx, cors) {
  return createLicenseRecord(await readBody(request), ctx, cors);
}

async function createLicenseFromBackendA(request, ctx, cors) {
  const body = await readBody(request);
  const durationHours = Number(body.durationHours);
  if (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 8760) return json({ ok: false, error: 'INVALID_DURATION' }, 400, cors);
  return createLicenseRecord({
    appId: body.appId,
    keyType: body.key ? 'custom' : 'random',
    customKey: body.key,
    durationSeconds: durationHours * 3600,
    startMode: body.expiryStartsOnActivation === false ? 'created' : 'first_activation',
    maxDevices: body.maxDevices,
    notes: body.notes
  }, ctx, cors);
}

async function licenseAction(request, ctx, cors) {
  const body = await readBody(request);
  const id = cleanString(body.licenseId, 100);
  const action = cleanString(body.action, 30).toLowerCase();
  const doc = await getDoc(`licenses/${pathSegment(id)}`, ctx.env);
  if (!doc.exists) return json({ ok: false, error: 'LICENSE_NOT_FOUND' }, 404, cors);
  let status = normalizeStatus(doc.data.status);
  if (action === 'disable') status = 'DISABLED';
  else if (action === 'enable') {
    if (status === 'REVOKED') return json({ ok: false, error: 'REVOKED_KEY_CANNOT_BE_REACTIVATED' }, 409, cors);
    if (doc.data.expiresAt && Date.parse(doc.data.expiresAt) <= Date.now()) return json({ ok: false, error: 'KEY_EXPIRED' }, 409, cors);
    status = 'ACTIVE';
  } else if (action === 'revoke') status = 'REVOKED';
  else return json({ ok: false, error: 'INVALID_ACTION' }, 400, cors);
  await patchDoc(`licenses/${pathSegment(id)}`, { status, updatedAt: toIso(Date.now()), deviceCount: Array.isArray(doc.data.devices) ? doc.data.devices.length : Number(doc.data.deviceCount || 0) }, ctx.env, { updateTime: doc.updateTime });
  await audit(ctx.env, ctx.admin, `LICENSE_${status}`, { licenseSuffix: doc.data.keySuffix || doc.data.keyHint || id.slice(-6), appId: doc.data.appId });
  return json({ ok: true, status }, 200, cors);
}

async function changeLicenseStatus(id, request, ctx, cors) {
  const body = await readBody(request);
  const requested = normalizeStatus(body.status);
  if (!['ACTIVE', 'DISABLED', 'REVOKED'].includes(requested)) return json({ ok: false, error: 'INVALID_STATUS' }, 400, cors);
  const doc = await getDoc(`licenses/${pathSegment(id)}`, ctx.env);
  if (!doc.exists) return json({ ok: false, error: 'LICENSE_NOT_FOUND' }, 404, cors);
  if (requested === 'ACTIVE' && normalizeStatus(doc.data.status) === 'REVOKED') return json({ ok: false, error: 'REVOKED_KEY_CANNOT_BE_REACTIVATED' }, 409, cors);
  await patchDoc(`licenses/${pathSegment(id)}`, { status: requested, updatedAt: toIso(Date.now()) }, ctx.env, { updateTime: doc.updateTime });
  await audit(ctx.env, ctx.admin, `LICENSE_${requested}`, { appId: doc.data.appId, suffix: doc.data.keySuffix || id.slice(-6) });
  return json({ ok: true, status: requested }, 200, cors);
}

async function saveButtons(request, ctx, cors) {
  const body = await readBody(request);
  const appId = cleanString(body.appId, 80);
  if (!appId || !Array.isArray(body.buttons) || body.buttons.length > 10) return json({ ok: false, error: 'INVALID_BUTTONS' }, 400, cors);
  const app = await getDoc(`apps/${pathSegment(appId)}`, ctx.env);
  if (!app.exists) return json({ ok: false, error: 'APP_NOT_FOUND' }, 404, cors);
  const buttons = body.buttons.map((b, index) => ({
    id: cleanString(b.id, 60) || crypto.randomUUID(),
    text: cleanString(b.text, 60), url: cleanString(b.url, 800),
    enabled: b.enabled === true, order: index + 1
  }));
  if (buttons.some(b => !b.text || !/^https:\/\//i.test(b.url))) return json({ ok: false, error: 'BUTTON_TEXT_AND_HTTPS_URL_REQUIRED' }, 400, cors);
  await patchDoc(`apps/${pathSegment(appId)}`, { buttons, updatedAt: toIso(Date.now()) }, ctx.env, { updateTime: app.updateTime });
  await audit(ctx.env, ctx.admin, 'BUTTONS_UPDATED', { appId, count: buttons.length });
  return json({ ok: true, count: buttons.length }, 200, cors);
}

async function resetActivations(request, ctx, cors) {
  const body = await readBody(request);
  const id = cleanString(body.licenseId, 100);
  const doc = await getDoc(`licenses/${pathSegment(id)}`, ctx.env);
  if (!doc.exists) return json({ ok: false, error: 'LICENSE_NOT_FOUND' }, 404, cors);
  if (normalizeStatus(doc.data.status) === 'REVOKED') return json({ ok: false, error: 'LICENSE_REVOKED' }, 409, cors);
  await patchDoc(`licenses/${pathSegment(id)}`, { devices: [], deviceCount: 0, updatedAt: toIso(Date.now()) }, ctx.env, { updateTime: doc.updateTime });
  await audit(ctx.env, ctx.admin, 'ACTIVATIONS_RESET', { appId: doc.data.appId, suffix: doc.data.keySuffix || id.slice(-6) });
  return json({ ok: true }, 200, cors);
}

async function dashboard(url, ctx, cors) {
  const appId = cleanString(url.searchParams.get('appId'), 80);
  const apps = await listDocs('apps', ctx.env, 200);
  const licenses = await listDocs('licenses', ctx.env, 500);
  const scoped = appId ? licenses.filter(l => l.appId === appId) : licenses;
  const now = Date.now();
  const stats = {
    apps: apps.length,
    totalKeys: scoped.length,
    activeKeys: scoped.filter(l => normalizeStatus(l.status) === 'ACTIVE' && (!l.expiresAt || Date.parse(l.expiresAt) > now)).length,
    expiredKeys: scoped.filter(l => l.expiresAt && Date.parse(l.expiresAt) <= now).length,
    disabledKeys: scoped.filter(l => ['DISABLED', 'REVOKED'].includes(normalizeStatus(l.status))).length
  };
  return json({ ok: true, stats }, 200, cors);
}
