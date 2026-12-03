// Shared helpers for the API functions. Files starting with "_" are not deployed as routes.
import crypto from 'node:crypto';

export const env = {
  get lmsUrl() { return (process.env.LMS_URL || '').replace(/\/+$/, ''); },
  get lmsToken() { return process.env.LMS_TOKEN || ''; },
  get sessionSecret() { return process.env.SESSION_SECRET || ''; },
  get searchPlugin() { return process.env.LMS_SEARCH_PLUGIN || 'mcp/web-search'; },
  get maxOutputTokens() { return parseInt(process.env.MAX_OUTPUT_TOKENS || '8192', 10); },
  get allowedModels() {
    return (process.env.ALLOWED_MODELS || '').split(',').map(s => s.trim()).filter(Boolean);
  },
  get sessionDays() { return parseInt(process.env.SESSION_DAYS || '30', 10); },
  get admins() { return (process.env.ADMINS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean); },
};

export const isAdmin = user => !!user && env.admins.includes(String(user).toLowerCase());

// Run work after the response is sent (Vercel keeps the function alive for it).
export async function background(promise) {
  try {
    const { waitUntil } = await import('@vercel/functions');
    waitUntil(promise);
  } catch {
    promise.catch(() => {});
  }
}

export const COOKIE = 'lms_session';

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}

export function configError() {
  const missing = ['LMS_URL', 'LMS_TOKEN', 'SESSION_SECRET', 'USERS'].filter(k => !process.env[k]);
  return missing.length ? `Server is missing settings: ${missing.join(', ')}` : null;
}

// ---------- Users: USERS="alice:<salt>:<hash>,bob:<salt>:<hash>" (see scripts/hash-password.mjs) ----------
// Extra lists in USERS_<anything> (e.g. USERS_2) are merged in, so a friend can be added
// without rewriting USERS (whose value Vercel won't show again once saved as sensitive).
export function allUserEntries() {
  return Object.keys(process.env).filter(k => /^USERS(_[A-Z0-9_]+)?$/.test(k)).sort()
    .flatMap(k => (process.env[k] || '').split(',')).map(e => e.trim()).filter(Boolean);
}
function loadUsers() {
  const map = new Map();
  for (const entry of allUserEntries()) {
    const [name, salt, hash] = entry.trim().split(':');
    if (name && salt && hash) map.set(name.toLowerCase(), { name, salt, hash });
  }
  return map;
}

export function verifyPassword(username, password) {
  const user = loadUsers().get(String(username || '').trim().toLowerCase());
  // Always run scrypt so timing doesn't reveal whether the user exists.
  const salt = user ? user.salt : 'x'.repeat(32);
  const expected = Buffer.from(user ? user.hash : '0'.repeat(128), 'hex');
  const actual = crypto.scryptSync(String(password || ''), salt, 64);
  const ok = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  return ok && user ? user.name : null;
}

// ---------- Signed session cookie: base64url(user).expiry.hmac ----------
function sign(value) {
  return crypto.createHmac('sha256', env.sessionSecret).update(value).digest('base64url');
}

export function makeSessionCookie(username) {
  const exp = Date.now() + env.sessionDays * 86400 * 1000;
  const payload = `${Buffer.from(username).toString('base64url')}.${exp}`;
  const token = `${payload}.${sign(payload)}`;
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${env.sessionDays * 86400}`;
}

export function clearSessionCookie() {
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function getUser(request) {
  if (!env.sessionSecret) return null;
  const raw = (request.headers.get('cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(COOKIE + '='));
  if (!raw) return null;
  const parts = raw.slice(COOKIE.length + 1).split('.');
  if (parts.length !== 3) return null;
  const [u, exp, sig] = parts;
  const expected = sign(`${u}.${exp}`);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  if (!(Number(exp) > Date.now())) return null;
  const name = Buffer.from(u, 'base64url').toString();
  // A user removed from USERS loses access immediately, even with a valid cookie.
  return loadUsers().has(name.toLowerCase()) ? name : null;
}

// Wraps a handler so it only runs for signed-in users.
export function requireUser(handler) {
  return async (request) => {
    const cfg = configError();
    if (cfg) return json({ error: cfg }, 500);
    const user = getUser(request);
    if (!user) return json({ error: 'Not signed in' }, 401);
    return handler(request, user);
  };
}

export function requireAdmin(handler) {
  return requireUser(async (request, user) =>
    isAdmin(user) ? handler(request, user) : json({ error: 'Admins only' }, 403));
}

// Calls LM Studio through the tunnel with the secret token added here, server-side.
export function lms(path, init = {}) {
  return fetch(env.lmsUrl + path, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: `Bearer ${env.lmsToken}` },
  });
}

export function upstreamError(e) {
  const hint = 'Could not reach LM Studio. Is the PC on, with LM Studio and Tailscale Funnel running?';
  return json({ error: `${hint} (${e && e.message ? e.message : e})`, offline: true }, 503);
}
// Tailscale Funnel answers 502/503/504 when the PC behind it is asleep or offline.
export const OFFLINE_STATUSES = [502, 503, 504, 521, 522, 523, 524];
export function offlineError() {
  return json({ error: "Alfred's home PC is asleep or offline right now.", offline: true }, 503);
}
