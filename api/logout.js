import { json, clearSessionCookie } from './_lib.js';

export default {
  async fetch() {
    return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie() });
  },
};
