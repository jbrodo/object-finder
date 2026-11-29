// Local server for the web app: `npm run serve` (PORT=8080 npm run serve for another port).
// Every response says "no-store", so the browser always loads the current JavaScript modules
// instead of a cached copy. Listens only on 127.0.0.1 and serves only files inside web/.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT) || 8000;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

export function resolvePath(urlPath) {
  let path;
  try { path = decodeURIComponent(urlPath.split('?')[0]); } catch { return null; }
  if (path.endsWith('/')) path += 'index.html';
  const file = normalize(join(ROOT, path));
  // Stay inside web/ and skip hidden files and dependencies.
  if (!file.startsWith(ROOT) || file.split(sep).some(part => part.startsWith('.') || part === 'node_modules')) return null;
  return file;
}

const server = createServer(async (req, res) => {
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  const file = req.method === 'GET' || req.method === 'HEAD' ? resolvePath(req.url ?? '/') : null;
  try {
    if (!file || !(await stat(file)).isFile()) throw new Error('not found');
    const body = await readFile(file);
    res.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Non trovato');
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, '127.0.0.1', () => console.log(`Web app su http://127.0.0.1:${PORT} (Ctrl+C per fermare)`));
}
