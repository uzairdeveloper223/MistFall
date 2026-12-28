#!/usr/bin/env node
// Tiny static server for the voice recorder — the microphone needs http://localhost (not file://).
//   node making-of/voice/serve.mjs        →  http://localhost:8787/
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.json': 'application/json' };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.resolve(DIR, '.' + rel);
  if (!file.startsWith(DIR + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
    return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});
server.on('error', (err) => {
  console.error(`Could not start on port ${PORT}: ${err.message}. Try PORT=8788 node making-of/voice/serve.mjs`);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`MistFall voice recorder → http://localhost:${PORT}/`);
  console.log('Leave this running while you record, then press Ctrl+C to stop.');
});
