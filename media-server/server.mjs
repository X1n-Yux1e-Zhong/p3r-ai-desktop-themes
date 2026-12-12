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

// ---------- 跨重启状态落盘 ----------
// Antigravity 每次重启都会换渲染页的随机端口，渲染页的 localStorage 是按 origin 隔离的，
// 换端口就读不到上一个抽屉 —— 所以设置要另外落到这个固定端口上的一个文件里。
const STATE_FILE = process.env.P3R_STATE_FILE || path.join(__dirname, 'p3r-state.json');
const STATE_CLIENT_RE = /^[a-z0-9_-]{1,32}$/i;
const STATE_MAX_BYTES = 16 * 1024;

function readStateFile() {
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch (_) { /* 文件不存在或半截：当空状态，别让服务起不来 */ }
  return {};
}

// tmp → rename：读的一方永远读不到半截文件
function writeStateFileAtomic(obj) {
  const tmp = `${STATE_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, STATE_FILE);
}

function jsonReply(res, status, headers, payload, isHead) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { ...headers, 'Content-Length': Buffer.byteLength(body) });
  return res.end(isHead ? undefined : body);
}

const server = http.createServer((req, res) => {
  const cleanPath = String(req.url || '/').split('?')[0];
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    // Chromium 的 Private Network Access：https://127.0.0.1:<随机端口> 访问 http://127.0.0.1:47319 要它点头
    'Access-Control-Allow-Private-Network': 'true',
    'Access-Control-Max-Age': '600',
    'Cache-Control': 'public, max-age=86400'
  };

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders);
    return res.end();
  }

  if (cleanPath === '/state') {
    const stateHeaders = { ...corsHeaders, 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' };
    let client = '';
    try { client = new URL(req.url || '/', `http://${HOST}:${PORT}`).searchParams.get('client') || ''; } catch (_) {}
    if (!STATE_CLIENT_RE.test(client)) {
      return jsonReply(res, 400, stateHeaders, { ok: false, error: 'invalid client' }, req.method === 'HEAD');
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      const data = readStateFile()[client] ?? null;
      return jsonReply(res, 200, stateHeaders, { ok: true, data }, req.method === 'HEAD');
    }
    if (req.method === 'POST') {
      const chunks = [];
      let size = 0;
      let tooBig = false;
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > STATE_MAX_BYTES) { tooBig = true; return; }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (tooBig) return jsonReply(res, 413, stateHeaders, { ok: false, error: 'payload too large' }, false);
        let parsed;
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
        catch (_) { return jsonReply(res, 400, stateHeaders, { ok: false, error: 'invalid json' }, false); }
        try {
          const all = readStateFile();
          all[client] = parsed;
          writeStateFileAtomic(all);
          return jsonReply(res, 200, stateHeaders, { ok: true, data: parsed }, false);
        } catch (_) {
          return jsonReply(res, 500, stateHeaders, { ok: false, error: 'write failed' }, false);
        }
      });
      return;
    }
    return jsonReply(res, 405, stateHeaders, { ok: false, error: 'method not allowed' }, false);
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
