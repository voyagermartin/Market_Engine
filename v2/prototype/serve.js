const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || 4173);
const ROOT = __dirname;
const V2_SRC_CORE = path.resolve(__dirname, '..', 'src', 'core');
const LIVE_SNAPSHOT_JSON = path.resolve(__dirname, '..', 'data', 'live', 'twii_live_snapshot.json');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  // Dynamic Live Snapshot endpoint — reads latest pipeline output directly from disk (no-store)
  if (urlPath === '/api/live/twii') {
    fs.readFile(LIVE_SNAPSHOT_JSON, 'utf8', (err, data) => {
      if (err) {
        res.writeHead(404, {
          'Content-Type': MIME['.json'],
          'Cache-Control': 'no-store'
        });
        res.end(JSON.stringify({ error: 'SNAPSHOT_NOT_FOUND', message: 'Live TWII snapshot file does not exist.' }));
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME['.json'],
        'Cache-Control': 'no-store'
      });
      res.end(data);
    });
    return;
  }

  // Serve shared Core modules directly from v2/src/core/
  if (urlPath === '/core/capabilityRegistry.js' || urlPath === '/core/twseCalendar.js') {
    const coreFile = path.basename(urlPath);
    const regPath = path.join(V2_SRC_CORE, coreFile);
    fs.readFile(regPath, (err, data) => {
      if (err) { res.writeHead(404); res.end('Not Found'); return; }
      res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' });
      res.end(data);
    });
    return;
  }

  const safePath = path.normalize(urlPath === '/' ? '/index.html' : urlPath).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(ROOT, safePath);

  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Market Engine 2.0 Prototype running at http://127.0.0.1:${PORT}`);
});
