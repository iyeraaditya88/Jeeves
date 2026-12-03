// Streams a chat turn from LM Studio's /api/v1/chat back to the browser.
// The request is rebuilt from an allowlist so friends can't change server-side behaviour
// (e.g. attach arbitrary MCP servers, force huge context reloads, or use other models).
import { json, requireUser, lms, env, upstreamError, offlineError, OFFLINE_STATUSES, background } from './_lib.js';
import { recordQuery, describeInput } from './_analytics.js';

const ALLOWED_REASONING = new Set(['off', 'low', 'medium', 'high', 'on']);

export default {
  fetch: requireUser(async (request, user) => {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Bad request' }, 400); }

    const allowed = env.allowedModels;
    if (!b.model || (allowed.length && !allowed.includes(b.model))) {
      return json({ error: 'That model is not available here.' }, 400);
    }
    if (!(typeof b.input === 'string' || Array.isArray(b.input))) return json({ error: 'Missing input' }, 400);

    const body = {
      model: b.model,
      input: b.input,
      stream: true,
      max_output_tokens: Math.min(Math.max(parseInt(b.max_output_tokens, 10) || 4096, 1), env.maxOutputTokens),
    };
    if (typeof b.system_prompt === 'string') body.system_prompt = b.system_prompt.slice(0, 16000);
    if (Number.isFinite(b.temperature)) body.temperature = Math.min(Math.max(b.temperature, 0), 2);
    if (ALLOWED_REASONING.has(b.reasoning)) body.reasoning = b.reasoning;
    if (typeof b.previous_response_id === 'string' && /^resp_[A-Za-z0-9]+$/.test(b.previous_response_id)) {
      body.previous_response_id = b.previous_response_id;
    }
    // Web search: only ever the one search tool configured on the PC.
    if (b.web === true) {
      body.integrations = [{ type: 'plugin', id: env.searchPlugin, allowed_tools: ['tavily_search'] }];
    }

    const meta = describeInput(body.input, b.web === true);
    let upstream;
    try {
      upstream = await lms('/api/v1/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: request.signal,
      });
    } catch (e) { await background(recordQuery(user, { ...meta, ok: false })); return upstreamError(e); }

    if (!upstream.ok) {
      await background(recordQuery(user, { ...meta, ok: false }));
      if (OFFLINE_STATUSES.includes(upstream.status)) return offlineError();
      let msg = await upstream.text();
      try { msg = JSON.parse(msg).error.message || msg; } catch {}
      return json({ error: msg.slice(0, 600) }, upstream.status === 401 ? 502 : upstream.status);
    }
    await background(recordQuery(user, { ...meta, ok: true }));
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': upstream.headers.get('content-type') || 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      },
    });
  }),
};
