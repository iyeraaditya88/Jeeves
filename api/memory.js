// Per-user long-term memory: short facts the user shared, kept in the private Blob store
// at memory/<user>.json. Each user only ever reads or changes their own file.
import { json, requireUser } from './_lib.js';
import { store } from './_analytics.js';
import { userTag } from './_kv.js';

const MAX_FACTS = 80, MAX_LEN = 300;
const fileFor = user => `memory/${userTag(user)}.json`;
const legacyFile = user => `memory/${encodeURIComponent(String(user).toLowerCase())}.json`;
const clean = t => String(t || '').replace(/\s+/g, ' ').trim().slice(0, MAX_LEN);
const norm = t => clean(t).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '');

async function load(s, user) {
  let m = await s.get(fileFor(user));
  if (!m && fileFor(user) !== legacyFile(user)) {   // carry over memory saved under the old name / in Blob
    m = await s.get(legacyFile(user));
    if (m) await s.put(fileFor(user), m);
  }
  m ||= {};
  return { facts: Array.isArray(m.facts) ? m.facts : [], next: m.next || 1 };
}

export default {
  fetch: requireUser(async (request, user) => {
    const s = store();
    if (!s) return json({ error: 'Memory needs the Blob store to be connected.' }, 503);
    const mem = await load(s, user);
    if (request.method === 'GET') return json({ facts: mem.facts });
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

    let b; try { b = await request.json(); } catch { return json({ error: 'Bad JSON' }, 400); }
    const added = [], removed = [];
    if (b.clear === true) { removed.push(...mem.facts); mem.facts = []; }
    // forget: by id (m12) or by matching text
    for (const r of [].concat(b.remove || []).slice(0, 20)) {
      const key = String(r).trim(), nk = norm(key);
      const hit = mem.facts.filter(f => f.id === key || (nk.length > 3 && (norm(f.text) === nk || norm(f.text).includes(nk))));
      for (const f of hit) { removed.push(f); mem.facts = mem.facts.filter(x => x !== f); }
    }
    // remember: skip duplicates; a fact that "replaces" an id updates it
    for (const a of [].concat(b.add || []).slice(0, 10)) {
      const text = clean(typeof a === 'string' ? a : a?.text); if (text.length < 3) continue;
      const repl = typeof a === 'object' && a?.replaces ? mem.facts.find(f => f.id === a.replaces) : null;
      if (repl) { removed.push({ ...repl }); repl.text = text; repl.ts = Date.now(); added.push(repl); continue; }
      if (mem.facts.some(f => norm(f.text) === norm(text))) continue;
      const f = { id: `m${mem.next++}`, text, ts: Date.now() };
      mem.facts.push(f); added.push(f);
    }
    if (mem.facts.length > MAX_FACTS) mem.facts = mem.facts.slice(-MAX_FACTS);
    if (added.length || removed.length) await s.put(fileFor(user), mem);
    return json({ facts: mem.facts, added, removed });
  }),
};
