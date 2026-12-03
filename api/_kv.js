import crypto from 'node:crypto';

// Upstash Redis over its REST API (no SDK). Vercel's Upstash integration sets
// KV_REST_API_URL / KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL / _TOKEN), possibly with a custom prefix.
function creds() {
  const env = process.env;
  for (const k of Object.keys(env)) {
    const m = k.match(/^(.*?)(KV_REST_API|REDIS_REST)_URL$/);
    if (!m || !env[k]) continue;
    const tok = env[`${m[1]}${m[2]}_TOKEN`];
    if (tok) return { url: env[k].replace(/\/+$/, ''), tok };
  }
  return null;
}
export const kvEnabled = () => !!creds();

export async function kv(...cmd) {
  const c = creds(); if (!c) throw new Error('Redis not configured');
  const r = await fetch(c.url, { method: 'POST', headers: { Authorization: `Bearer ${c.tok}` }, body: JSON.stringify(cmd) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || `Redis HTTP ${r.status}`);
  return j.result;
}
export async function kvPipe(cmds) {
  const c = creds(); if (!c) throw new Error('Redis not configured');
  const r = await fetch(`${c.url}/pipeline`, { method: 'POST', headers: { Authorization: `Bearer ${c.tok}` }, body: JSON.stringify(cmds) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(j)) throw new Error(`Redis HTTP ${r.status}`);
  const bad = j.find(x => x && x.error); if (bad) throw new Error(bad.error);
  return j.map(x => x.result);
}

// ---------- encryption at rest ----------
// Values are sealed with AES-256-GCM using DATA_KEY (a Vercel env var), so the database host only
// ever stores ciphertext. Format: "enc:v1:" + base64(iv | ciphertext | tag).
let _key;
const dataKey = () => (_key ??= process.env.DATA_KEY ? crypto.createHash('sha256').update(process.env.DATA_KEY).digest() : null);
export const encryptionOn = () => !!dataKey();
export function seal(text) {
  const k = dataKey(); if (!k) return text;
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return 'enc:v1:' + Buffer.concat([iv, ct, c.getAuthTag()]).toString('base64');
}
export function unseal(v) {
  if (typeof v !== 'string' || !v.startsWith('enc:v1:')) return v;
  const k = dataKey(); if (!k) throw new Error('DATA_KEY is missing, so stored data cannot be read');
  const b = Buffer.from(v.slice(7), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', k, b.subarray(0, 12));
  d.setAuthTag(b.subarray(b.length - 16));
  return Buffer.concat([d.update(b.subarray(12, b.length - 16)), d.final()]).toString('utf8');
}
// Stable, unreadable stand-in for a username in key names.
export const userTag = user => {
  const k = dataKey(), u = String(user).toLowerCase();
  return k ? crypto.createHmac('sha256', k).update(u).digest('hex').slice(0, 24) : encodeURIComponent(u);
};
