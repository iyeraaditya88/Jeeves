import { json, requireUser, lms, env, upstreamError, offlineError, OFFLINE_STATUSES } from './_lib.js';

export default {
  fetch: requireUser(async () => {
    let r;
    try { r = await lms('/v1/models', { signal: AbortSignal.timeout(9000) }); } catch (e) { return upstreamError(e); }
    if (OFFLINE_STATUSES.includes(r.status)) return offlineError();
    if (!r.ok) return json({ error: `LM Studio returned HTTP ${r.status}` }, 502);
    const data = await r.json();
    let ids = (data.data || []).map(m => m.id).filter(id => !/embed/i.test(id));
    const allowed = env.allowedModels;
    if (allowed.length) ids = allowed.filter(id => ids.includes(id));
    return json({ data: ids.map(id => ({ id })) });
  }),
};
