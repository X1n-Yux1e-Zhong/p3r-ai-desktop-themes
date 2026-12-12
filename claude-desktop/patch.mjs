// 用法: node patch.mjs [--probe] [--base <dir>] [--out <dir>]
// 基础目录 backup-current（只读），输出 out/。
//   ion-dist.asar：移除旧版静态主题引用和资源，3P 主题由主进程热加载。
//   app.asar：内容特征扫描 .vite/build/index.chunk-*.js，在官方 onHeadersReceived
//             注册点前链式挂上 __p3rMainInstall(u)，并追加纯视觉钩子；不改 CSP 以外代码
//   claude.exe：两个 asar 的头哈希原位替换
// --probe：3P 本地 CSP 额外临时放行 http://127.0.0.1:47329，正式版不要加。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { sha, readAsar, rebuildAsar, swapHash } from './lib/asar.mjs';
import {
  HOOK_MARKER, locateHeaderRegistration, locateCspChunk,
  ensureLegacyCsp, injectMainHookText, stripLegacyTheme
} from './lib/patch-core.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
let baseArg = 'backup-current';
let outArg = 'out';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--base') baseArg = args[++i];
  else if (args[i] === '--out') outArg = args[++i];
  else if (args[i] !== '--probe') throw new Error('Unknown patch argument: ' + args[i]);
}
const probe = args.includes('--probe');
const baseDir = path.resolve(here, baseArg);
const outDir = path.resolve(here, outArg);
const mainFile = path.join(here, 'src', 'p3r-main.js');

for (const [label, file] of [['main hook', mainFile],
  ['app.asar', path.join(baseDir, 'app.asar')], ['ion-dist.asar', path.join(baseDir, 'ion-dist.asar')],
  ['claude.exe', path.join(baseDir, 'claude.exe')]]) {
  if (!fs.existsSync(file)) throw new Error(`缺少${label}: ${file}（先运行 node build.mjs）`);
}
const snippet = fs.readFileSync(mainFile, 'utf8');

function count(text, needle) {
  let n = 0, at = 0;
  while ((at = text.indexOf(needle, at)) >= 0) { n++; at += needle.length; }
  return n;
}

// ---- 1. app.asar：3P CSP 兼容 + 官方 onHeadersReceived 链式钩子 ----------
const app = readAsar(fs.readFileSync(path.join(baseDir, 'app.asar')));
const registration = locateHeaderRegistration(app);
const cspChunk = locateCspChunk(app);
const appEdits = {};
let hookInfo;
if (registration.path === cspChunk.path) {
  const normalized = ensureLegacyCsp(registration.text, { probe });
  const injected = injectMainHookText(normalized, snippet, registration.path);
  appEdits[registration.path] = Buffer.from(injected.after, 'utf8');
  hookInfo = { path: registration.path, index: injected.index };
} else {
  const injected = injectMainHookText(registration.text, snippet, registration.path);
  appEdits[registration.path] = Buffer.from(injected.after, 'utf8');
  appEdits[cspChunk.path] = Buffer.from(ensureLegacyCsp(cspChunk.text, { probe }), 'utf8');
  hookInfo = { path: registration.path, index: injected.index };
}
const appOut = rebuildAsar(app, appEdits);

// ---- 2. ion-dist.asar：剥离旧版静态注入（幂等） -----------------------------
const ion = readAsar(fs.readFileSync(path.join(baseDir, 'ion-dist.asar')));
const html = ion.read('index.html').toString('utf8');
const cleanHtml = stripLegacyTheme(html);
const ionEdits = {};
if (cleanHtml !== html) ionEdits['index.html'] = Buffer.from(cleanHtml, 'utf8');
for (const name of ['p3r.css', 'p3r.js']) {
  if (ion.node(name)) ionEdits[name] = null;
}
const ionOut = rebuildAsar(ion, ionEdits);

// ---- 3. claude.exe：头哈希原位替换 ----------------------------------------
const exe = fs.readFileSync(path.join(baseDir, 'claude.exe'));
const atApp = swapHash(exe, appOut.oldHash, appOut.newHash, 'app.asar');
const atIon = swapHash(exe, ionOut.oldHash, ionOut.newHash, 'ion-dist.asar');

// ---- 4. 自检 ---------------------------------------------------------------
function verifyAsar(label, out, edited) {
  const parsed = readAsar(out.buf);
  if (parsed.headerHash !== out.newHash) throw new Error(`自检失败：${label} 头哈希不一致`);
  for (const file of edited) {
    const node = parsed.node(file);
    const data = parsed.read(file);
    if (!node || node.size !== data.length || sha(data) !== node.integrity.hash) {
      throw new Error(`自检失败：${label} / ${file}`);
    }
  }
  return parsed;
}

const appParsed = verifyAsar('app.asar', appOut, Object.keys(appEdits));
const appCode = appParsed.read(hookInfo.path).toString('utf8');
if (count(appCode, `${HOOK_MARKER}(`) !== 2) throw new Error('自检失败：主进程钩子标记数量异常');
if ((appCode.match(new RegExp(`function\\s+${HOOK_MARKER}\\s*\\(`, 'g')) || []).length !== 1) {
  throw new Error('自检失败：主进程钩子定义不唯一');
}
if (count(appCode, '.session.defaultSession.webRequest.onHeadersReceived(') !== 1) {
  throw new Error('自检失败：官方 onHeadersReceived 注册点数量异常');
}
new vm.Script(appCode, { filename: hookInfo.path });

const ionParsed = verifyAsar('ion-dist.asar', ionOut, Object.keys(ionEdits).filter((name) => ionEdits[name] !== null));
const ionHtml = ionParsed.read('index.html').toString('utf8');
if (/p3r-inject|p3r\.(?:css|js)/i.test(ionHtml) || ionParsed.node('p3r.css') || ionParsed.node('p3r.js')) {
  throw new Error('自检失败：ion-dist.asar 残留静态主题');
}

const exeText = exe.toString('latin1');
for (const [label, out] of [['app.asar', appOut], ['ion-dist.asar', ionOut]]) {
  if (count(exeText, out.newHash) !== 1) throw new Error(`自检失败：claude.exe 里 ${label} 新头哈希数量异常`);
  if (out.oldHash !== out.newHash && count(exeText, out.oldHash) !== 0) {
    throw new Error(`自检失败：claude.exe 里 ${label} 旧头哈希仍存在`);
  }
}

// ---- 5. 写出 ---------------------------------------------------------------
fs.mkdirSync(outDir, { recursive: true });
const sumFile = path.join(outDir, 'SHA256.txt');
const knownFile = path.join(here, 'known-p3r.txt');
if (fs.existsSync(sumFile)) {
  const known = new Set(fs.existsSync(knownFile)
    ? fs.readFileSync(knownFile, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => l.trim())
    : []);
  for (const line of fs.readFileSync(sumFile, 'utf8').split(/\r?\n/).filter(Boolean)) known.add(line.trim());
  fs.writeFileSync(knownFile, [...known].join('\r\n') + '\r\n');
}

const outputs = { 'app.asar': appOut.buf, 'claude.exe': exe, 'ion-dist.asar': ionOut.buf };
const sums = [];
for (const [name, buf] of Object.entries(outputs)) {
  fs.writeFileSync(path.join(outDir, name), buf);
  sums.push(`${sha(buf)} *${name}`);
}
fs.writeFileSync(sumFile, sums.join('\r\n') + '\r\n');
fs.writeFileSync(path.join(outDir, 'BUILD.txt'), [
  `mode=${probe ? 'probe' : 'theme'}`,
  `built=${new Date().toISOString()}`,
  `base=${baseDir}`,
  `main=${mainFile}`,
  `hookChunk=${hookInfo.path}`,
  `hookIndex=${hookInfo.index}`,
  ''
].join('\r\n'));

console.log(JSON.stringify({
  mode: probe ? 'probe' : 'theme',
  base: baseDir,
  hook: { chunk: hookInfo.path, index: hookInfo.index },
  app: { old: appOut.oldHash, new: appOut.newHash, exeOffset: atApp },
  ion: { old: ionOut.oldHash, new: ionOut.newHash, exeOffset: atIon },
  sums
}, null, 2));
