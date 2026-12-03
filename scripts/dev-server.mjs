// Local stand-in for Vercel: serves public/ and runs api/*.js handlers.
// Usage: LMS_URL=... LMS_TOKEN=... SESSION_SECRET=... USERS=... node scripts/dev-server.mjs
// Note: cookies are marked Secure; browsers still accept them on http://localhost.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORT = +(process.env.PORT || 3000);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname.startsWith('/v1/')) url.pathname = '/api' + url.pathname;   // mirrors the vercel.json rewrite
  try {
    if (url.pathname.startsWith('/api/')) {
      const name = url.pathname.slice(5).replace(/[^\w/-]/g, '').replace(/\/+$/, '');
      const file = path.join(root, 'api', `${name}.js`);
      if (!name || name.split('/').some(p => !p || p.startsWith('_')) || !fs.existsSync(file)) { res.writeHead(404).end('not found'); return; }
      const mod = await import(file);
      const ac = new AbortController();
      res.on('close', () => ac.abort());
      const hasBody = !['GET', 'HEAD'].includes(req.method);
      const request = new Request(url, {
        method: req.method, headers: req.headers, signal: ac.signal,
        body: hasBody ? Readable.toWeb(req) : undefined, duplex: hasBody ? 'half' : undefined,
      });
      const response = await mod.default.fetch(request);
      const headers = {};
      response.headers.forEach((v, k) => { headers[k] = v; });
      res.writeHead(response.status, headers);
      if (response.body) for await (const chunk of response.body) res.write(chunk);
      res.end();
      return;
    }
    let p = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = path.join(root, 'public', path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    if (!fs.existsSync(file)) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(500);
    res.end(String(e));
  }
}).listen(PORT, () => console.log(`Dev server on http://localhost:${PORT}`));
