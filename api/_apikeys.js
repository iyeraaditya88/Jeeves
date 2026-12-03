// Personal API keys for the OpenAI-compatible endpoint (/v1/...).
// Keys look like "alf_<40 random chars>". Only an HMAC of the key is stored (in Redis, sealed),
// so a database leak can't be turned back into working keys. Usage is counted per key per day.
import crypto from 'node:crypto';
import { env, allUserEntries } from './_lib.js';
import { kv, kvPipe, kvEnabled, seal, unseal, userTag } from './_kv.js';

export const LIMITS = {
  get perMinute() { return parseInt(process.env.API_RATE_PER_MIN || '20', 10); },
  get perDay() { return parseInt(process.env.API_RATE_PER_DAY || '500', 10); },
  maxKeysPerUser: 5,
};
const hmac = s => crypto.createHmac('sha256', process.env.DATA_KEY || process.env.SESSION_SECRET || 'alfred').update(s).digest('hex');
const day = (d = new Date()) => d.toISOString().slice(0, 10).replace(/-/g, '');
const userKeysKey = user => `jv:apikeys:${userTag(user)}`;

export function apiAllowed(user) {   // API_USERS unset = every invited user; otherwise a comma list
  const list = (process.env.API_USERS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  return !list.length || list.includes(String(user).toLowerCase()) || env.admins.includes(String(user).toLowerCase());
}
export function userExists(user) {
  const u = String(user).toLowerCase();
  return allUserEntries().some(e => e.split(':')[0].trim().toLowerCase() === u);
}

export async function listKeys(user) {
  const h = await kv('HGETALL', userKeysKey(user)) || [];
  const keys = [];
  for (let i = 0; i < h.length; i += 2) { try { keys.push(JSON.parse(unseal(h[i + 1]))); } catch {} }
  keys.sort((a, b) => b.created - a.created);
  // usage: today + last 7 days
  const days = Array.from({ length: 7 }, (_, k) => day(new Date(Date.now() - k * 864e5)));
  const cmds = keys.flatMap(k => days.map(d => ['HGETALL', `jv:apiuse:${k.id}:${d}`]));
  const res = cmds.length ? await kvPipe(cmds) : [];
  keys.forEach((k, ki) => {
    const tot = { today: { req: 0, in: 0, out: 0 }, week: { req: 0, in: 0, out: 0 } };
    days.forEach((d, di) => {
      const arr = res[ki * days.length + di] || [], o = {};
      for (let i = 0; i < arr.length; i += 2) o[arr[i]] = +arr[i + 1] || 0;
      for (const f of ['req', 'in', 'out']) { tot.week[f] += o[f] || 0; if (di === 0) tot.today[f] += o[f] || 0; }
    });
    k.usage = tot; delete k.hash;
  });
  return keys;
}

export async function createKey(user, name) {
  const existing = await kv('HLEN', userKeysKey(user));
  if (existing >= LIMITS.maxKeysPerUser) throw Object.assign(new Error(`You can have up to ${LIMITS.maxKeysPerUser} keys. Revoke one first.`), { status: 400 });
  const raw = 'alf_' + crypto.randomBytes(30).toString('base64url');
  const id = crypto.randomBytes(8).toString('hex'), hash = hmac(raw);
  const meta = { id, name: String(name || 'My key').replace(/\s+/g, ' ').trim().slice(0, 40) || 'My key', prefix: raw.slice(0, 8), last4: raw.slice(-4), created: Date.now(), lastUsed: null, hash };
  await kvPipe([
    ['SET', `jv:apikey:${hash}`, seal(JSON.stringify({ id, user: String(user).toLowerCase() }))],
    ['HSET', userKeysKey(user), id, seal(JSON.stringify(meta))],
  ]);
  return { key: raw, meta: { ...meta, hash: undefined } };
}

export async function revokeKey(user, id) {
  const cur = await kv('HGET', userKeysKey(user), id); if (!cur) return false;
  const meta = JSON.parse(unseal(cur));
  await kvPipe([['DEL', `jv:apikey:${meta.hash}`], ['HDEL', userKeysKey(user), id]]);
  return true;
}

// Returns { user, id } for a valid key, or an error { status, message, type }.
export async function checkKey(request) {
  if (!kvEnabled()) return { status: 503, message: 'The API is not set up on this server.', type: 'service_unavailable' };
  const m = (request.headers.get('authorization') || '').match(/^Bearer\s+(alf_[A-Za-z0-9_-]{20,})\s*$/);
  if (!m) return { status: 401, message: 'Missing or malformed API key. Send "Authorization: Bearer alf_…".', type: 'invalid_request_error', code: 'invalid_api_key' };
  const v = await kv('GET', `jv:apikey:${hmac(m[1])}`);
  if (!v) return { status: 401, message: 'Invalid or revoked API key.', type: 'invalid_request_error', code: 'invalid_api_key' };
  const { id, user } = JSON.parse(unseal(v));
  if (!userExists(user) || !apiAllowed(user)) return { status: 403, message: 'This account no longer has API access.', type: 'permission_error' };
  // rate limits: per minute (sliding by clock minute) and per day
  const minuteKey = `jv:apirl:${id}:${Math.floor(Date.now() / 60000)}`;
  const [n, , dayReq] = await kvPipe([['INCR', minuteKey], ['EXPIRE', minuteKey, '90'], ['HGET', `jv:apiuse:${id}:${day()}`, 'req']]);
  if (n > LIMITS.perMinute) return { status: 429, message: `Rate limit: ${LIMITS.perMinute} requests per minute. Slow down a little.`, type: 'rate_limit_error' };
  if ((+dayReq || 0) >= LIMITS.perDay) return { status: 429, message: `Daily limit reached (${LIMITS.perDay} requests). It resets at midnight UTC.`, type: 'rate_limit_error' };
  return { user, id };
}

export async function recordUsage(user, id, { input = 0, output = 0 } = {}) {
  const k = `jv:apiuse:${id}:${day()}`;
  try {
    await kvPipe([['HINCRBY', k, 'req', '1'], ['HINCRBY', k, 'in', String(input | 0)], ['HINCRBY', k, 'out', String(output | 0)], ['EXPIRE', k, String(40 * 864e2)]]);
    const cur = await kv('HGET', userKeysKey(user), id);
    if (cur) { const meta = JSON.parse(unseal(cur)); meta.lastUsed = Date.now(); await kv('HSET', userKeysKey(user), id, seal(JSON.stringify(meta))); }
  } catch {}
}

export const oaiError = (status, message, type = 'invalid_request_error', code = null) =>
  new Response(JSON.stringify({ error: { message, type, code } }), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
