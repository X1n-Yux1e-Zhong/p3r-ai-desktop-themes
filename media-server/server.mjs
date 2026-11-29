import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOST = process.env.P3R_MEDIA_HOST || '127.0.0.1';
const PORT = Number(process.env.P3R_MEDIA_PORT || 47319);

// 优先顺序：环境变量 P3R_MEDIA_DIR -> 本目录 videos/ -> Antigravity 既有资产目录（兼容已部署用户）
const CANDIDATE_DIRS = [
  process.env.P3R_MEDIA_DIR,
  path.join(__dirname, 'videos'),
  path.join(os.homedir(), '.gemini', 'antigravity', 'theme-patch', 'user', 'assets', 'p3r-video')
].filter(Boolean);

const FILE_TYPES = {
  '/p3_intro.webm': { name: 'p3_intro.webm', type: 'video/webm' },
  '/p3_loop.webm':  { name: 'p3_loop.webm',  type: 'video/webm' }
};

function resolveAsset(filename) {
  for (const dir of CANDIDATE_DIRS) {
    const candidate = path.join(dir, filename);
    if (fs.existsSync(candidate)) return candidate;
  }
  return '';
}

const server = http.createServer((req, res) => {
  const cleanPath = String(req.url || '/').split('?')[0];
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Cache-Control': 'public, max-age=86400'
  };

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders);
    return res.end();
  }

  if (cleanPath === '/health') {
    const introReady = Boolean(resolveAsset('p3_intro.webm'));
    const loopReady = Boolean(resolveAsset('p3_loop.webm'));
    const body = JSON.stringify({ ok: true, introReady, loopReady });
    res.writeHead(200, {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body)
    });
    return res.end(req.method === 'HEAD' ? undefined : body);
  }

  const route = FILE_TYPES[cleanPath];
  const filePath = route ? resolveAsset(route.name) : '';
  if (!filePath) {
    res.writeHead(404, corsHeaders);
    return res.end('Not found');
  }

  const stat = fs.statSync(filePath);
  const baseHeaders = {
    ...corsHeaders,
    'Content-Type': route.type,
    'Accept-Ranges': 'bytes'
  };

  const range = req.headers.range;
  if (range) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (!match) {
      res.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${stat.size}` });
      return res.end();
    }
    const start = Math.min(parseInt(match[1], 10), Math.max(0, stat.size - 1));
    const end = match[2] ? Math.min(parseInt(match[2], 10), stat.size - 1) : stat.size - 1;
    if (start > end || Number.isNaN(start) || Number.isNaN(end)) {
      res.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${stat.size}` });
      return res.end();
    }
    res.writeHead(206, {
      ...baseHeaders,
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Content-Length': end - start + 1
    });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', () => res.destroy());
    return stream.pipe(res);
  }

  res.writeHead(200, { ...baseHeaders, 'Content-Length': stat.size });
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => res.destroy());
  return stream.pipe(res);
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    process.exit(0);
  }
  console.error('[p3r-media-server]', err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  if (process.stdout.isTTY) {
    console.log(`[p3r-media-server] listening on http://${HOST}:${PORT}`);
  }
});
