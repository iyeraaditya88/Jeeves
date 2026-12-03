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
