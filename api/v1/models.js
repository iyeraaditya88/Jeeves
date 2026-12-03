// OpenAI-compatible: GET /v1/models
import { env } from '../_lib.js';
import { checkKey, oaiError } from '../_apikeys.js';

export default {
  async fetch(request) {
    const k = await checkKey(request);
    if (k.status) return oaiError(k.status, k.message, k.type, k.code);
    const now = Math.floor(Date.now() / 1000);
    return new Response(JSON.stringify({ object: 'list', data: env.allowedModels.map(id => ({ id, object: 'model', created: now, owned_by: 'alfred' })) }),
      { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  },
};
