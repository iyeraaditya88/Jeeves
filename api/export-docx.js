import { json, requireUser } from './_lib.js';
import { markdownToDocx } from './_docs.js';

export default {
  fetch: requireUser(async (request) => {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    let b = {};
    try { b = await request.json(); } catch {}
    try {
      const bytes = markdownToDocx(String(b.markdown || '').slice(0, 200000));
      return new Response(bytes, {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'Cache-Control': 'no-store',
        },
      });
    } catch (e) {
      return json({ error: `Word export failed: ${e.message}` }, 500);
    }
  }),
};
