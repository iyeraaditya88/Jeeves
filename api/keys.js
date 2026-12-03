// The API console's backend: list, create and revoke your own API keys (cookie login required).
import { json, requireUser, env } from './_lib.js';
import { kvEnabled } from './_kv.js';
import { listKeys, createKey, revokeKey, apiAllowed, LIMITS } from './_apikeys.js';

export default {
  fetch: requireUser(async (request, user) => {
    if (!kvEnabled()) return json({ error: 'The API needs the Redis database to be connected.' }, 503);
    if (!apiAllowed(user)) return json({ error: 'API access isn’t enabled for your account. Ask the person who invited you.' }, 403);
    const url = new URL(request.url);
    try {
      if (request.method === 'GET') {
        return json({ keys: await listKeys(user), limits: { perMinute: LIMITS.perMinute, perDay: LIMITS.perDay, maxKeys: LIMITS.maxKeysPerUser, maxTokens: env.maxOutputTokens }, models: env.allowedModels });
      }
      if (request.method === 'POST') {
        let b = {}; try { b = await request.json(); } catch {}
        return json(await createKey(user, b.name));
      }
      if (request.method === 'DELETE') {
        const ok = await revokeKey(user, url.searchParams.get('id') || '');
        return ok ? json({ ok: true }) : json({ error: 'Key not found' }, 404);
      }
    } catch (e) { return json({ error: e.message || 'Something went wrong' }, e.status || 500); }
    return json({ error: 'Method not allowed' }, 405);
  }),
};
