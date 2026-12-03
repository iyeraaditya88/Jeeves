// Per-user settings that should follow you across devices (for now: saved prompts).
// Stored encrypted in Redis (or Blob as a fallback) at prefs/<user-tag>.json.
import { json, requireUser } from './_lib.js';
import { store } from './_analytics.js';
import { userTag } from './_kv.js';

const file = user => `prefs/${userTag(user)}.json`;
const clean = (t, n) => String(t || '').replace(/\r/g, '').trim().slice(0, n);

export default {
  fetch: requireUser(async (request, user) => {
    const s = store();
    if (!s) return json({ prompts: [], sync: false });
    if (request.method === 'GET') {
      const p = (await s.get(file(user))) || {};
      return json({ prompts: Array.isArray(p.prompts) ? p.prompts : [], sync: true });
    }
    if (request.method !== 'PUT') return json({ error: 'Method not allowed' }, 405);
    let b; try { b = await request.json(); } catch { return json({ error: 'Bad JSON' }, 400); }
    const prompts = (Array.isArray(b.prompts) ? b.prompts : []).slice(0, 50)
      .map(p => ({ name: clean(p.name, 40).replace(/[^\w-]/g, '').toLowerCase(), text: clean(p.text, 2000) }))
      .filter(p => p.name && p.text);
    await s.put(file(user), { prompts });
    return json({ prompts, sync: true });
  }),
};
