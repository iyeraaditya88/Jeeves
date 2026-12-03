// Admin-only usage report: per-user totals, daily activity and recent sessions.
import { json, requireAdmin, env } from './_lib.js';
import { loadSessions, analyticsEnabled, IDLE_MS } from './_analytics.js';

const DAY = 86400000;

export default {
  fetch: requireAdmin(async (request) => {
    if (!analyticsEnabled()) {
      return json({ enabled: false, error: 'Analytics storage is not connected (no Blob store on this project).' });
    }
    const url = new URL(request.url);
    const days = Math.min(Math.max(parseInt(url.searchParams.get('days') || '30', 10) || 30, 1), 3650);
    const tz = url.searchParams.get('tz') || 'UTC';
    const now = Date.now();
    const since = now - days * DAY;

    const data = await loadSessions();
    const sessions = data.sessions.filter(s => s.last >= since);

    // Day key in the viewer's time zone.
    let fmt;
    try { fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }); }
    catch { fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }); }
    const dayKey = t => fmt.format(new Date(t));

    // Known users = configured logins, so people who never logged in still show up.
    const known = (process.env.USERS || '').split(',').map(e => e.split(':')[0].trim()).filter(Boolean);
    const users = new Map(known.map(u => [u.toLowerCase(), {
      user: u, logins: 0, sessions: 0, queries: 0, webSearches: 0, photos: 0, videoFrames: 0, documents: 0,
      errors: 0, activeMinutes: 0, lastSeen: null, firstSeen: null,
    }]));

    const daily = new Map();
    for (let t = now - (Math.min(days, 60) - 1) * DAY; t <= now; t += DAY) daily.set(dayKey(t), { queries: 0, users: new Set() });

    for (const s of sessions) {
      const k = String(s.user).toLowerCase();
      if (!users.has(k)) users.set(k, { user: s.user, logins: 0, sessions: 0, queries: 0, webSearches: 0, photos: 0,
        videoFrames: 0, documents: 0, errors: 0, activeMinutes: 0, lastSeen: null, firstSeen: null, removed: true });
      const u = users.get(k);
      if (s.via === 'login') u.logins += 1;
      if (s.queries > 0) u.sessions += 1;
      u.queries += s.queries; u.webSearches += s.webSearches; u.photos += s.photos;
      u.videoFrames += s.videoFrames; u.documents += s.documents; u.errors += s.errors || 0;
      u.activeMinutes += Math.round((s.last - s.start) / 60000);
      u.lastSeen = Math.max(u.lastSeen || 0, s.last);
      u.firstSeen = Math.min(u.firstSeen || Infinity, s.start);
      const d = daily.get(dayKey(s.start));
      if (d && s.queries > 0) { d.queries += s.queries; d.users.add(k); }
    }

    const perUser = [...users.values()].map(u => ({
      ...u, avgQueriesPerSession: u.sessions ? +(u.queries / u.sessions).toFixed(1) : 0,
    })).sort((a, b) => b.queries - a.queries || (b.lastSeen || 0) - (a.lastSeen || 0));

    const withQueries = sessions.filter(s => s.queries > 0);
    const totals = {
      activeUsers: perUser.filter(u => u.queries > 0).length,
      logins: sessions.filter(s => s.via === 'login').length,
      sessions: withQueries.length,
      queries: withQueries.reduce((n, s) => n + s.queries, 0),
      webSearches: withQueries.reduce((n, s) => n + s.webSearches, 0),
      attachments: withQueries.reduce((n, s) => n + s.photos + s.documents + (s.videoFrames ? 1 : 0), 0),
    };
    totals.avgQueriesPerSession = totals.sessions ? +(totals.queries / totals.sessions).toFixed(1) : 0;

    const latest = new Set(), seen = new Set();
    for (const s of sessions) { const k = String(s.user).toLowerCase(); if (!seen.has(k)) { seen.add(k); latest.add(s.sid); } }
    const recent = sessions.slice(0, 200).map(s => ({
      user: s.user, via: s.via, start: s.start, last: s.last,
      active: latest.has(s.sid) && now - s.last < IDLE_MS,
      minutes: Math.round((s.last - s.start) / 60000),
      queries: s.queries, webSearches: s.webSearches, photos: s.photos,
      videoFrames: s.videoFrames, documents: s.documents, errors: s.errors || 0,
    }));

    return json({
      enabled: true, days, generatedAt: now, idleMinutes: IDLE_MS / 60000, model: env.allowedModels.join(', '),
      totals, perUser,
      daily: [...daily.entries()].map(([day, d]) => ({ day, queries: d.queries, users: d.users.size })),
      recent, storedSessions: data.total,
    });
  }),
};
