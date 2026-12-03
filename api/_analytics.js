// Usage analytics: who logs in and how many queries each session has.
// Stores counts and timestamps only, never message text.
//
// Layout (one small JSON file each):
//   analytics/current/<user>.json   -> { sid, last }  pointer to the user's active session
//   analytics/sessions/<sid>.json   -> the session record
//
// A session starts at login, or at the first query after 30 minutes without one.
// Storage: a private Vercel Blob store (BLOB_READ_WRITE_TOKEN), or a local folder
// (ANALYTICS_DIR) for development. With neither, analytics is silently off.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { kv, kvEnabled } from './_kv.js';

export const IDLE_MS = 30 * 60 * 1000;
const PREFIX = 'analytics/';

// ---------- storage adapter ----------
export function store() {
  // Preferred: Upstash Redis (generous free tier). Keys are prefixed "jv:" + path.
  if (kvEnabled()) {
    return {
      async get(p) {
        const v = await kv('GET', 'jv:' + p); if (v) return JSON.parse(v);
        // one-time carry-over of memory saved before Redis was connected
        if (p.startsWith('memory/') && (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)) {
          try {
            const { get } = await import('@vercel/blob');
            const r = await get(p, { access: 'private', useCache: false });
            if (r && r.statusCode === 200 && r.stream) { const t = await new Response(r.stream).text(); await kv('SET', 'jv:' + p, t); return JSON.parse(t); }
          } catch {}
        }
        return null;
      },
      async put(p, obj) { await kv('SET', 'jv:' + p, JSON.stringify(obj)); },
      async list(prefix) {
        const out = []; let cursor = '0';
        do {
          const [next, keys] = await kv('SCAN', cursor, 'MATCH', `jv:${prefix}*`, 'COUNT', '1000');
          out.push(...keys.map(k => k.slice(3))); cursor = String(next);
        } while (cursor !== '0' && out.length < 20000);
        return out;
      },
    };
  }
  if (process.env.ANALYTICS_DIR) {
    const root = process.env.ANALYTICS_DIR;
    return {
      async get(p) { try { return JSON.parse(await fs.readFile(path.join(root, p), 'utf8')); } catch { return null; } },
      async put(p, obj) { const f = path.join(root, p); await fs.mkdir(path.dirname(f), { recursive: true }); await fs.writeFile(f, JSON.stringify(obj)); },
      async list(prefix) {
        const dir = path.join(root, prefix);
        try { return (await fs.readdir(dir)).map(n => prefix + n); } catch { return []; }
      },
    };
  }
  if (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) {
    return {
      async get(p) {
        const { get } = await import('@vercel/blob');
        try {
          const r = await get(p, { access: 'private', useCache: false });
          if (!r || r.statusCode !== 200 || !r.stream) return null;
          return JSON.parse(await new Response(r.stream).text());
        } catch (e) {
          if (e && /not.?found/i.test(e.name + e.message)) return null;
          throw e;
        }
      },
      async put(p, obj) {
        const { put } = await import('@vercel/blob');
        await put(p, JSON.stringify(obj), {
          access: 'private', allowOverwrite: true, addRandomSuffix: false,
          contentType: 'application/json', cacheControlMaxAge: 60,
        });
      },
      async list(prefix) {
        const { list } = await import('@vercel/blob');
        const out = []; let cursor;
        do {
          const r = await list({ prefix, cursor, limit: 1000 });
          out.push(...r.blobs.map(b => b.pathname));
          cursor = r.hasMore ? r.cursor : undefined;
        } while (cursor && out.length < 5000);
        return out;
      },
    };
  }
  return null;
}

export const analyticsEnabled = () => !!store();
const keyUser = u => encodeURIComponent(String(u).toLowerCase());
const newSid = () => `${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}`;

function newSession(user, via, now) {
  return { sid: newSid(), user, via, start: now, last: now, queries: 0, webSearches: 0,
    photos: 0, videoFrames: 0, documents: 0, errors: 0 };
}

async function safe(fn) {
  try { await fn(); } catch (e) { console.error('[analytics]', e && e.message ? e.message : e); }
}

export function recordLogin(user) {
  return safe(async () => {
    const s = store(); if (!s) return;
    const now = Date.now();
    const sess = newSession(user, 'login', now);
    await s.put(`${PREFIX}sessions/${sess.sid}.json`, sess);
    await s.put(`${PREFIX}current/${keyUser(user)}.json`, { sid: sess.sid, last: now });
  });
}

// meta: { web, photos, videoFrames, documents, ok }
export function recordQuery(user, meta) {
  return safe(async () => {
    const s = store(); if (!s) return;
    const now = Date.now();
    const ptrPath = `${PREFIX}current/${keyUser(user)}.json`;
    const ptr = await s.get(ptrPath);
    let sess = ptr && now - ptr.last < IDLE_MS ? await s.get(`${PREFIX}sessions/${ptr.sid}.json`) : null;
    const isNew = !sess;
    if (isNew) sess = newSession(user, 'returning', now);
    sess.last = now;
    if (meta.ok) {
      sess.queries += 1;
      if (meta.web) sess.webSearches += 1;
      sess.photos += meta.photos || 0;
      sess.videoFrames += meta.videoFrames || 0;
      sess.documents += meta.documents || 0;
    } else {
      sess.errors += 1;
    }
    await s.put(`${PREFIX}sessions/${sess.sid}.json`, sess);
    await s.put(ptrPath, { sid: sess.sid, last: now });
  });
}

// What a chat request carried, for the counters. Looks at shapes only, never keeps text.
export function describeInput(input, web) {
  let photos = 0, documents = 0, videoFrames = 0;
  if (Array.isArray(input)) {
    const images = input.filter(x => x && x.type === 'image').length;
    const text = String((input.find(x => x && x.type === 'text') || {}).content || '');
    const vf = [...text.matchAll(/Video "[^"]*" \([^)]*\): (\d+) frames/g)].reduce((n, m) => n + +m[1], 0);
    videoFrames = Math.min(vf, images);
    photos = images - videoFrames;
    documents = (text.match(/===== Attached document: /g) || []).length;
  } else if (typeof input === 'string') {
    documents = (input.match(/===== Attached document: /g) || []).length;
  }
  return { web: !!web, photos, videoFrames, documents };
}

export async function loadSessions() {
  const s = store(); if (!s) return null;
  const paths = (await s.list(`${PREFIX}sessions/`)).filter(p => p.endsWith('.json'));
  // Newest first by the time encoded in the id; cap reads for big stores.
  paths.sort((a, b) => parseInt(path.basename(b), 36) - parseInt(path.basename(a), 36));
  const picked = paths.slice(0, 1500);
  const out = [];
  for (let i = 0; i < picked.length; i += 25) {
    const batch = await Promise.all(picked.slice(i, i + 25).map(p => s.get(p)));
    out.push(...batch.filter(Boolean));
  }
  return { sessions: out, total: paths.length };
}
