import { json, requireUser } from './_lib.js';
import { extractDocument, UserError } from './_docs.js';

export default {
  fetch: requireUser(async (request) => {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const name = new URL(request.url).searchParams.get('name') || 'file';
    const buf = await request.arrayBuffer();
    if (!buf.byteLength) return json({ error: 'Empty file' }, 400);
    try {
      return json(await extractDocument(name, buf));
    } catch (e) {
      return json({ error: e instanceof UserError ? e.message : `Could not read this file (${e.name || 'error'}).` }, 422);
    }
  }),
};
