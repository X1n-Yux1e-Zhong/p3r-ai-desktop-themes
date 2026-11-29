// 用法: node patch.mjs <p3r.css> <p3r.js> [--probe]
// 输入固定取 backup-current（带汉化、未打 P3R 的原件），结果写到 out\，不修改任何输入文件。
//   ion-dist.asar：index.html 引入 /p3r.css、/p3r.js
//   app.asar：界面 CSP 的 media-src / connect-src 仅追加 http://127.0.0.1:47319（不移除 CSP）
//   claude.exe：两个 asar 的头哈希原位替换
// --probe：connect-src 额外临时放行 http://127.0.0.1:47329，供一次性探针上报；正式版不要加。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha, readAsar, rebuildAsar, swapHash } from './lib/asar.mjs';

const args = process.argv.slice(2);
const probe = args.includes('--probe');
const [cssFile, jsFile] = args.filter((a) => !a.startsWith('--'));
if (!jsFile) throw new Error('参数不足，见文件头部用法');

const here = path.dirname(fileURLToPath(import.meta.url));
const BAK = path.join(here, 'backup-current');
const OUT = path.join(here, 'out');
const MEDIA = 'http://127.0.0.1:47319';
const PROBE = 'http://127.0.0.1:47329';
const CSP_CHUNK = '.vite/build/index.chunk-CCkEi--u.js';

function once(text, from, to, label) {
  const at = text.indexOf(from);
  if (at < 0) throw new Error('替换未命中: ' + label);
  if (text.indexOf(from, at + 1) >= 0) throw new Error('替换目标出现多次: ' + label);
  return text.slice(0, at) + to + text.slice(at + from.length);
}

// 1. ion-dist.asar
const ion = readAsar(fs.readFileSync(path.join(BAK, 'ion-dist.asar')));
const MARK = '<!-- p3r-inject -->';
let html = ion.read('index.html').toString('utf8');
if (html.includes(MARK)) throw new Error('backup-current 的 index.html 已含 P3R 注入，备份不干净');
html = once(html, '</head>', MARK + '<link rel="stylesheet" href="/p3r.css"><script src="/p3r.js" defer></script></head>', 'index.html </head>');
const ionOut = rebuildAsar(ion, {
  'p3r.css': fs.readFileSync(cssFile),
  'p3r.js': fs.readFileSync(jsFile),
  'index.html': Buffer.from(html, 'utf8'),
});

// 2. app.asar（替换内容全是 ASCII，用 latin1 读写保证其余字节原样不动）
const app = readAsar(fs.readFileSync(path.join(BAK, 'app.asar')));
let code = app.read(CSP_CHUNK).toString('latin1');
const connect = [MEDIA, ...(probe ? [PROBE] : [])].map((u) => JSON.stringify(u)).join(',');
code = once(code, '"connect-src":[]', `"connect-src":[${connect}]`, 'CSP connect-src');
// media-src：追加 http://127.0.0.1:47319 和 blob:（后者用于 fetch→blob 降级播放）
code = once(code, `["media-src","'self'"]`, `["media-src","'self'",${JSON.stringify(MEDIA)},"blob:"]`, 'CSP media-src');
// 移除 upgrade-insecure-requests（否则 http://127.0.0.1 视频请求被强升 https 失败）
// 该指令在列表中以独立数组形式出现：["upgrade-insecure-requests"]
const beforeRemove = code;
code = code.replace(/,\["upgrade-insecure-requests"\]/, '');
if (code === beforeRemove) throw new Error('upgrade-insecure-requests 未命中，请检查 app.asar 源码');
const appOut = rebuildAsar(app, { [CSP_CHUNK]: Buffer.from(code, 'latin1') });

// 3. claude.exe
const exe = fs.readFileSync(path.join(BAK, 'claude.exe'));
const atApp = swapHash(exe, appOut.oldHash, appOut.newHash, 'app.asar');
const atIon = swapHash(exe, ionOut.oldHash, ionOut.newHash, 'ion-dist.asar');

// 4. 自检：重新解析输出，核对头哈希与改动文件的完整性
for (const [name, out, files] of [['ion-dist.asar', ionOut, ['index.html', 'p3r.css', 'p3r.js']], ['app.asar', appOut, [CSP_CHUNK]]]) {
  const a = readAsar(out.buf);
  if (a.headerHash !== out.newHash) throw new Error('自检失败：头哈希不一致 ' + name);
  for (const f of files) if (sha(a.read(f)) !== a.node(f).integrity.hash) throw new Error('自检失败：' + name + ' / ' + f);
}

// 5. 写出前，把上一版 out 的校验和记入 known-p3r.txt，安装脚本据此识别“旧版 P3R”并允许覆盖
fs.mkdirSync(OUT, { recursive: true });
const sumFile = path.join(OUT, 'SHA256.txt');
const knownFile = path.join(here, 'known-p3r.txt');
if (fs.existsSync(sumFile)) {
  const known = new Set(fs.existsSync(knownFile) ? fs.readFileSync(knownFile, 'utf8').split(/\r?\n/).filter(Boolean) : []);
  for (const l of fs.readFileSync(sumFile, 'utf8').split(/\r?\n/).filter(Boolean)) known.add(l.trim());
  fs.writeFileSync(knownFile, [...known].join('\r\n') + '\r\n');
}
const outputs = { 'app.asar': appOut.buf, 'claude.exe': exe, 'ion-dist.asar': ionOut.buf };
const sums = [];
for (const [name, buf] of Object.entries(outputs)) {
  fs.writeFileSync(path.join(OUT, name), buf);
  sums.push(`${sha(buf)} *${name}`);
}
fs.writeFileSync(sumFile, sums.join('\r\n') + '\r\n');
fs.writeFileSync(path.join(OUT, 'BUILD.txt'), `mode=${probe ? 'probe' : 'theme'}\r\nbuilt=${new Date().toISOString()}\r\ncss=${path.resolve(cssFile)}\r\njs=${path.resolve(jsFile)}\r\n`);

console.log(JSON.stringify({ mode: probe ? 'probe' : 'theme', app: { old: appOut.oldHash, new: appOut.newHash, exeOffset: atApp },
  ion: { old: ionOut.oldHash, new: ionOut.newHash, exeOffset: atIon }, sums }, null, 2));
