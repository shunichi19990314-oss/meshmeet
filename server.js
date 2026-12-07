// Zero-dependency static file server for the MeshMeet production build.
// Serves dist/ with correct MIME types and an SPA fallback to index.html.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), 'dist');
const port = Number(process.env.PORT) || 8080;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

/* ------------------------------------------------------------------ */
/* GET /api/turn — ICE servers for the client                          */
/*                                                                     */
/* When TURN_KEY_ID and TURN_API_TOKEN are set, ask Cloudflare        */
/* Realtime TURN for short-lived relay credentials so peers on        */
/* UDP-blocked or symmetric-NAT networks can still connect. The       */
/* response is cached in memory for ~1 hour (credentials live 24h).   */
/* Without the env vars — or if Cloudflare is unreachable — the       */
/* client simply gets the default STUN servers. The API token is      */
/* only ever used in the outbound Authorization header, never logged  */
/* or returned.                                                       */
/* ------------------------------------------------------------------ */

const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

let turnCache = null; // { expiresAt: number, iceServers: object[] }

async function getIceServers() {
  const keyId = process.env.TURN_KEY_ID;
  const apiToken = process.env.TURN_API_TOKEN;
  if (!keyId || !apiToken) return DEFAULT_ICE_SERVERS;
  if (turnCache && turnCache.expiresAt > Date.now()) return turnCache.iceServers;
  try {
    const res = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: 86400 }),
      },
    );
    if (!res.ok) throw new Error(`TURN credential request failed with ${res.status}`);
    const data = await res.json();
    const turnServer = data && data.iceServers;
    if (!turnServer || !turnServer.urls) throw new Error('Unexpected TURN response shape');
    const iceServers = [...DEFAULT_ICE_SERVERS, turnServer];
    turnCache = { iceServers, expiresAt: Date.now() + 60 * 60 * 1000 };
    return iceServers;
  } catch {
    // Relay unavailable right now — STUN-only is still useful, never fail.
    return DEFAULT_ICE_SERVERS;
  }
}

async function tryFile(path) {
  try {
    const s = await stat(path);
    if (s.isFile()) return await readFile(path);
  } catch { /* fall through */ }
  return null;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname === '/api/turn') {
      const iceServers = await getIceServers();
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        // Bodies can carry short-lived TURN credentials — never cache them.
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify({ iceServers }));
      return;
    }
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const safe = normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    let body = await tryFile(join(root, safe));
    let type = MIME[extname(safe).toLowerCase()];
    if (body === null) {
      // SPA fallback: unknown paths get index.html
      body = await tryFile(join(root, 'index.html'));
      type = MIME['.html'];
    }
    if (body === null) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': type || 'application/octet-stream' });
    res.end(body);
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('Internal server error');
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`MeshMeet listening on http://0.0.0.0:${port}`);
});
