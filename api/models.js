import { json, requireUser, lms, env, upstreamError } from './_lib.js';

export default {
  fetch: requireUser(async () => {
    let r;
    try { r = await lms('/v1/models'); } catch (e) { return upstreamError(e); }
    if (!r.ok) return json({ error: `LM Studio returned HTTP ${r.status}` }, 502);
    const data = await r.json();
    let ids = (data.data || []).map(m => m.id).filter(id => !/embed/i.test(id));
    const allowed = env.allowedModels;
    if (allowed.length) ids = allowed.filter(id => ids.includes(id));
    return json({ data: ids.map(id => ({ id })) });
  }),
};
