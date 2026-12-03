// Read-only share links for a chat. Anyone with the link can view the snapshot (GET, no login);
// creating and removing one needs the owner's login. Snapshots are stored encrypted like everything else.
import crypto from 'node:crypto';
import { json, getUser } from './_lib.js';
import { store } from './_analytics.js';
import { userTag } from './_kv.js';

const MAX_BYTES = 2_500_000;
const okId = id => /^[A-Za-z0-9_-]{16,32}$/.test(String(id || ''));
const path = id => `share/${id}.json`;

export default {
  async fetch(request) {
    const s = store();
    if (!s) return json({ error: 'Sharing is not set up on this server.' }, 503);
    const url = new URL(request.url), id = url.searchParams.get('id');

    if (request.method === 'GET') {
      if (!okId(id)) return json({ error: 'Not found' }, 404);
      const v = await s.get(path(id));
      if (!v || v.revoked) return json({ error: 'This shared chat was removed, or the link is wrong.' }, 404);
      return json({ title: v.title, created: v.created, messages: v.messages }, 200, { 'X-Robots-Tag': 'noindex' });
    }

    const user = getUser(request);
    if (!user) return json({ error: 'Signed out' }, 401);

    if (request.method === 'POST') {
      const text = await request.text();
      if (text.length > MAX_BYTES) return json({ error: 'This chat is too large to share (photos make it big). Try sharing a shorter chat.' }, 413);
      let b; try { b = JSON.parse(text); } catch { return json({ error: 'Bad JSON' }, 400); }
      const messages = (Array.isArray(b.messages) ? b.messages : []).slice(0, 400).map(m => ({
        role: m.role === 'user' ? 'user' : 'bot',
        text: String(m.text || '').slice(0, 200_000),
        atts: (Array.isArray(m.atts) ? m.atts : []).slice(0, 10).map(a => ({ kind: String(a.kind || ''), name: String(a.name || '').slice(0, 200), thumb: /^data:image\/(jpeg|png|webp);base64,/.test(a.thumb || '') ? a.thumb : undefined })),
      })).filter(m => m.text || m.atts.length);
      if (!messages.length) return json({ error: 'Nothing to share yet.' }, 400);
      const newId = crypto.randomBytes(15).toString('base64url');
      await s.put(path(newId), { title: String(b.title || 'Shared chat').slice(0, 120), created: Date.now(), owner: userTag(user), messages });
      return json({ id: newId });
    }

    if (request.method === 'DELETE') {
      if (!okId(id)) return json({ error: 'Not found' }, 404);
      const v = await s.get(path(id));
      if (!v || v.owner !== userTag(user)) return json({ error: 'Not found' }, 404);
      await s.put(path(id), { revoked: true, owner: v.owner, created: v.created });
      return json({ ok: true });
    }
    return json({ error: 'Method not allowed' }, 405);
  },
};
