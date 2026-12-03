# 🛎️ Alfred

A private, login-gated web chat for a model running in **LM Studio** on a home PC, deployed on **Vercel**.

```
Friend ──login──► Vercel (this repo) ──Bearer LMS_TOKEN──► https://<pc>.<tailnet>.ts.net ──► Tailscale Funnel ──► LM Studio :1234
```

- Friends sign in with a username + password you give them.
- The LM Studio token lives only in Vercel's encrypted env vars, never in the browser.
- Requests are rebuilt server-side from an allowlist: only allowed models, capped output, and only the
  configured web-search MCP tool (no arbitrary MCP servers, no forced context reloads).
- Features: streaming replies, 🌐 web search (Tavily via LM Studio MCP), photos / video frames,
  PDF / Word / PowerPoint attachments, export replies to PDF / Word / Markdown.

## Layout

| Path | What it is |
|---|---|
| `public/index.html`, `app.js`, `app.css` | Chat UI (responsive, light/dark, chat history on-device, installable) |
| `public/login.html` | Sign-in page |
| `api/login.js`, `api/logout.js`, `api/me.js` | Session handling (signed HttpOnly cookie) |
| `api/models.js` | Lists allowed models |
| `api/chat.js` | Streams `/api/v1/chat` from LM Studio |
| `api/extract.js` | Text from PDF / DOCX / PPTX |
| `api/export-docx.js` | Markdown → Word |
| `api/analytics.js`, `public/admin.html` | Usage analytics (admins only) |
| `scripts/hash-password.mjs` | Creates entries for `USERS` |
| `scripts/dev-server.mjs` | Local stand-in for Vercel |

## Environment variables (Vercel → Project → Settings → Environment Variables)

| Name | Example | Notes |
|---|---|---|
| `LMS_URL` | `https://ishu-aadi.tail1234.ts.net` | Your Tailscale Funnel URL, no trailing slash |
| `LMS_TOKEN` | `sk-lm-…` | LM Studio API token (needs plugin/MCP permission for web search) |
| `SESSION_SECRET` | 64 random hex chars | `openssl rand -hex 32`. Changing it signs everyone out |
| `USERS` | `alice:<salt>:<hash>,bob:<salt>:<hash>` | One entry per friend, from `npm run hash-password -- alice 'their-password'` |
| `ALLOWED_MODELS` | `qwen/qwen3.5-9b` | Comma-separated. Empty = any model LM Studio lists |
| `MAX_OUTPUT_TOKENS` | `8192` | Optional cap per reply |
| `LMS_SEARCH_PLUGIN` | `mcp/web-search` | Optional; name of the search server in LM Studio's `mcp.json` |
| `ADMINS` | `aadi-iyer` | Comma-separated usernames who can open `/admin.html` |
| `BLOB_READ_WRITE_TOKEN` | (set by Vercel) | Added automatically when a **private Blob store** is connected; enables analytics |

**Add / remove a friend:** edit `USERS` (or add another list as `USERS_2`, `USERS_3`, …) and redeploy. Removing someone revokes access immediately.

## Analytics

`/admin.html` (admins only, also linked from the chat sidebar) shows logins, sessions and queries per user,
queries per day and recent sessions. A session starts at login, or at the first query after 30 minutes idle;
its length is the number of queries. Only counts and timestamps are stored (in a private Vercel Blob store),
never message text. Without a connected Blob store, analytics is off and the app works normally.

## Run locally

```bash
npm install
LMS_URL=http://10.0.0.58:1234 LMS_TOKEN=$LMS_TOKEN SESSION_SECRET=dev \
USERS="$(npm run -s hash-password -- me test123)" ADMINS=me ANALYTICS_DIR=./.analytics node scripts/dev-server.mjs
# open http://localhost:3000 and sign in as me / test123
```

## Limits

- Your PC must be on, with LM Studio's server and Tailscale Funnel running.
- One GPU: with Parallel = 1, friends' messages queue behind each other.
- Vercel caps a request at ~4.5 MB, so the app limits each message (with attachments) to ~4.3 MB.
- Friends' web searches use your Tavily credits.
