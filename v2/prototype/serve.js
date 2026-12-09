const http = require('http');
const fs = require('fs');
const path = require('path');
const {
  BriefingStore,
  DEFAULT_DATA_DIR,
  DEFAULT_STATIC_MIRROR_DIR
} = require('../src/briefing/briefingStore');

const PORT = Number(process.env.PORT || 4173);
const ROOT = __dirname;
const V2_SRC_CORE = path.resolve(__dirname, '..', 'src', 'core');
const V2_SRC_BRIEFING = path.resolve(__dirname, '..', 'src', 'briefing');
const LIVE_SNAPSHOT_JSON = path.resolve(__dirname, '..', 'data', 'live', 'twii_live_snapshot.json');

const briefingStore = new BriefingStore({
  dataDir: DEFAULT_DATA_DIR,
  staticMirrorDir: DEFAULT_STATIC_MIRROR_DIR
});

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': MIME['.json'],
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(payload));
}

function readRequestBody(req, maxBytes = 512 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      body += chunk.toString('utf8');
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function createServer(customStore = briefingStore) {
  return http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    const method = req.method || 'GET';

    // Dynamic Live Snapshot endpoint — reads latest pipeline output directly from disk (no-store)
    if (urlPath === '/api/live/twii' && method === 'GET') {
      fs.readFile(LIVE_SNAPSHOT_JSON, 'utf8', (err, data) => {
        if (err) {
          sendJson(res, 404, { error: 'SNAPSHOT_NOT_FOUND', message: 'Live TWII snapshot file does not exist.' });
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

    // AI Daily Briefing API: list historical reports
    if (urlPath === '/api/briefings' && method === 'GET') {
      try {
        const reports = customStore.listReports();
        sendJson(res, 200, { count: reports.length, reports });
      } catch (err) {
        sendJson(res, 500, { error: 'BRIEFING_LIST_ERROR', message: err.message });
      }
      return;
    }

    // AI Daily Briefing API: create & persist new report (enforces schema + policy guard)
    if (urlPath === '/api/briefings' && method === 'POST') {
      try {
        const raw = await readRequestBody(req);
        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch {
          sendJson(res, 400, { error: 'INVALID_JSON', message: 'Request body must be valid JSON.' });
          return;
        }
        const saved = customStore.saveReport(parsed, { allowOverwrite: false });
        sendJson(res, 201, saved);
      } catch (err) {
        if (err.code === 'POLICY_VIOLATION' || err.code === 'SCHEMA_VALIDATION_ERROR') {
          sendJson(res, 422, { error: err.code, message: err.message, details: err.details || [] });
        } else if (err.code === 'DUPLICATE_REPORT_ID') {
          sendJson(res, 409, { error: err.code, message: err.message });
        } else {
          sendJson(res, 500, { error: 'BRIEFING_SAVE_ERROR', message: err.message });
        }
      }
      return;
    }

    // AI Daily Briefing API: latest report
    if (urlPath === '/api/briefings/latest' && method === 'GET') {
      try {
        const latest = customStore.getLatestReport();
        if (!latest) {
          sendJson(res, 404, { error: 'BRIEFING_NOT_FOUND', message: 'No published briefing reports found.' });
          return;
        }
        sendJson(res, 200, latest);
      } catch (err) {
        sendJson(res, 500, { error: 'BRIEFING_READ_ERROR', message: err.message });
      }
      return;
    }

    // AI Daily Briefing API: get report by id
    if (urlPath.startsWith('/api/briefings/') && method === 'GET') {
      const reportId = decodeURIComponent(urlPath.slice('/api/briefings/'.length));
      try {
        const report = customStore.getReportById(reportId);
        if (!report) {
          sendJson(res, 404, { error: 'BRIEFING_NOT_FOUND', message: `Report "${reportId}" not found.` });
          return;
        }
        sendJson(res, 200, report);
      } catch (err) {
        sendJson(res, 400, { error: 'INVALID_BRIEFING_ID', message: err.message });
      }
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

    // Serve shared Briefing modules directly from v2/src/briefing/
    if (urlPath === '/briefing/briefingSchema.js' || urlPath === '/briefing/policyGuard.js') {
      const bFile = path.basename(urlPath);
      const bPath = path.join(V2_SRC_BRIEFING, bFile);
      fs.readFile(bPath, (err, data) => {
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
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Market Engine 2.0 Prototype running at http://127.0.0.1:${PORT}`);
  });
}

module.exports = { createServer };
