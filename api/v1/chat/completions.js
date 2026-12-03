// OpenAI-compatible: POST /v1/chat/completions, proxied to LM Studio's /v1/chat/completions.
// The request is rebuilt from an allowlist; the LM Studio token stays on the server.
import { env, lms, OFFLINE_STATUSES, background } from '../../_lib.js';
import { checkKey, recordUsage, oaiError } from '../../_apikeys.js';

const PASS = ['temperature', 'top_p', 'stop', 'presence_penalty', 'frequency_penalty', 'seed', 'response_format', 'tools', 'tool_choice', 'logit_bias', 'n'];

export default {
  async fetch(request) {
    if (request.method !== 'POST') return oaiError(405, 'Use POST.');
    const k = await checkKey(request);
    if (k.status) return oaiError(k.status, k.message, k.type, k.code);
    let b; try { b = await request.json(); } catch { return oaiError(400, 'Body must be JSON.'); }
    if (!Array.isArray(b.messages) || !b.messages.length) return oaiError(400, '"messages" must be a non-empty array.');

    const allowed = env.allowedModels;
    const model = !b.model || b.model === 'alfred' ? allowed[0] : b.model;
    if (allowed.length && !allowed.includes(model)) return oaiError(404, `Model "${b.model}" isn't available. Use one of: ${allowed.join(', ')} (or "alfred").`, 'invalid_request_error', 'model_not_found');

    const body = { model, messages: b.messages, stream: b.stream === true };
    for (const p of PASS) if (b[p] !== undefined) body[p] = b[p];
    if (body.n !== undefined) body.n = 1;
    const want = parseInt(b.max_completion_tokens ?? b.max_tokens, 10);
    body.max_tokens = Math.min(Math.max(Number.isFinite(want) ? want : 2048, 1), env.maxOutputTokens);
    if (body.stream) body.stream_options = { include_usage: true };

    let up;
    try { up = await lms('/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: request.signal }); }
    catch { await background(recordUsage(k.user, k.id)); return oaiError(503, "Alfred's home PC is asleep or offline right now. Try again later.", 'service_unavailable'); }
    if (OFFLINE_STATUSES.includes(up.status)) { await background(recordUsage(k.user, k.id)); return oaiError(503, "Alfred's home PC is asleep or offline right now. Try again later.", 'service_unavailable'); }
    if (!up.ok) {
      let msg = await up.text(); try { const j = JSON.parse(msg); msg = j.error?.message || j.error || msg; } catch {}
      await background(recordUsage(k.user, k.id));
      return oaiError(up.status === 401 ? 502 : up.status, String(msg).slice(0, 500));
    }

    if (!body.stream) {
      const j = await up.json();
      await background(recordUsage(k.user, k.id, { input: j.usage?.prompt_tokens, output: j.usage?.completion_tokens }));
      return new Response(JSON.stringify(j), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }

    // Stream straight through, watching for the final usage chunk to count tokens.
    let usage = null, tail = '';
    const dec = new TextDecoder();
    const watch = new TransformStream({
      transform(chunk, ctl) {
        ctl.enqueue(chunk);
        tail = (tail + dec.decode(chunk, { stream: true })).slice(-4000);
        const m = tail.match(/"usage"\s*:\s*(\{[^{}]*\})/g);
        if (m) { try { usage = JSON.parse(m[m.length - 1].replace(/^"usage"\s*:\s*/, '')); } catch {} }
      },
      async flush() { await recordUsage(k.user, k.id, { input: usage?.prompt_tokens, output: usage?.completion_tokens }); },
    });
    return new Response(up.body.pipeThrough(watch), { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
  },
};
