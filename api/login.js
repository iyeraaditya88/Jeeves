import { json, verifyPassword, makeSessionCookie, configError, background } from './_lib.js';
import { recordLogin } from './_analytics.js';

export default {
  async fetch(request) {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const cfg = configError();
    if (cfg) return json({ error: cfg }, 500);
    let body = {};
    try { body = await request.json(); } catch {}
    const user = verifyPassword(body.username, body.password);
    if (!user) {
      await new Promise(r => setTimeout(r, 800)); // slow down password guessing
      return json({ error: 'Wrong username or password' }, 401);
    }
    await background(recordLogin(user));
    return json({ ok: true, user }, 200, { 'Set-Cookie': makeSessionCookie(user) });
  },
};
