// Chat sync across devices, per user, in Upstash Redis.
//   jv:chats:<user>        HASH  chatId -> {id,title,updated,deleted?}   (the index)
//   jv:chat:<user>:<id>    STRING full chat JSON
// Last write wins per chat, by its `updated` time. Without Redis, sync is off and chats stay on each device.
import { json, requireUser } from './_lib.js';
import { kv, kvPipe, kvEnabled, seal, unseal, userTag } from './_kv.js';

const MAX_BYTES = 3_000_000;
const u = user => userTag(user);
const idx = user => `jv:chats:${u(user)}`;
const body = (user, id) => `jv:chat:${u(user)}:${id}`;
const okId = id => /^[\w-]{1,64}$/.test(String(id || ''));

export default {
  fetch: requireUser(async (request, user) => {
    if (!kvEnabled()) return json({ sync: false });
    const url = new URL(request.url), id = url.searchParams.get('id');

    if (request.method === 'GET' && !id) {
      const h = await kv('HGETALL', idx(user)) || [];
      const chats = [];
      for (let i = 0; i < h.length; i += 2) { try { chats.push(JSON.parse(unseal(h[i + 1]))); } catch {} }
      return json({ sync: true, chats });
    }
    if (request.method === 'GET') {
      if (!okId(id)) return json({ error: 'Bad id' }, 400);
      const v = await kv('GET', body(user, id));
      return v ? new Response(unseal(v), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }) : json({ error: 'Not found' }, 404);
    }
    if (request.method === 'PUT') {
      const text = await request.text();
      if (text.length > MAX_BYTES) return json({ error: 'Chat too large to sync' }, 413);
      let c; try { c = JSON.parse(text); } catch { return json({ error: 'Bad JSON' }, 400); }
      if (!okId(c.id) || !Array.isArray(c.messages)) return json({ error: 'Bad chat' }, 400);
      const cur = await kv('HGET', idx(user), c.id);
      const meta0 = cur ? JSON.parse(unseal(cur)) : null;
      if (meta0 && meta0.updated > (+c.updated || 0)) return json({ ok: false, stale: true, server: meta0 }, 409);
      const meta = { id: c.id, title: String(c.title || 'Chat').slice(0, 80), updated: +c.updated || Date.now() };
      await kvPipe([['SET', body(user, c.id), seal(text)], ['HSET', idx(user), c.id, seal(JSON.stringify(meta))]]);
      return json({ ok: true, meta });
    }
    if (request.method === 'DELETE') {
      const all = url.searchParams.get('all') === '1';
      const now = Date.now();
      let ids = all ? [] : [id];
      if (all) { const h = await kv('HGETALL', idx(user)) || []; for (let i = 0; i < h.length; i += 2) ids.push(h[i]); }
      ids = ids.filter(okId);
      if (!ids.length) return json({ ok: true });
      const cmds = ids.flatMap(x => [['DEL', body(user, x)], ['HSET', idx(user), x, seal(JSON.stringify({ id: x, deleted: true, updated: now }))]]);
      await kvPipe(cmds);
      return json({ ok: true, deleted: ids.length });
    }
    return json({ error: 'Method not allowed' }, 405);
  }),
};
